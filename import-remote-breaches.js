const fs = require('fs');
const path = require('path');
const Fuse = require('fuse.js');
const Parser = require('rss-parser');
const { getBreachesDB } = require('./scripts/db');
const { tagIABreaches } = require('./scripts/tag-ia-auto');

const DATE_FILE = path.join(process.cwd(), 'source', '_data', 'last_import_date.json');
const bad=new Set(fs.readFileSync(path.join(process.cwd(), 'slugs-a-supprimer.txt'), 'utf8').split("\n").filter(slug => slug.trim() !== '').map(slug => slug.trim().replace(/\r/g, '')));
const { SOURCES, normalizeSource } = require('./scripts/sources');
const { canonicalSlug } = require('./scripts/slug');

// --- Utility Functions ---
function readLastImportDate() {
    if (fs.existsSync(DATE_FILE)) {
        try {
            const data = fs.readFileSync(DATE_FILE, 'utf-8');
            return new Date(JSON.parse(data).lastImport);
        } catch (error) {
            console.warn("Avertissement: Impossible de lire le fichier de date.", error.message);
            return new Date(0);
        }
    }
    return new Date(0);
}

function writeNewImportDate() {
    const twoYearsAgo = new Date();
    twoYearsAgo.setFullYear(twoYearsAgo.getFullYear() - 7);
    const data = {
        lastImport: twoYearsAgo.toISOString(),
    };
    fs.writeFileSync(DATE_FILE, JSON.stringify(data, null, 2));
}

function slugify(text) {
    if (!text) return 'unknown';
    return text.toString().toLowerCase()
        .replace(/\s+/g, '-').replace(/[^\w\-]+/g, '').replace(/\-\-+/g, '-')
        .replace(/^-+/, '').replace(/-+$/, '');
}

function getBreachName(breach) {
    return (breach.Name || breach.name || breach.Title || breach.title || '').toLowerCase();
}

// --- Domain Extraction Functions ---
function extractDomainFromUrl(url) {
    if (!url) return null;
    try {
        let cleanUrl = url.replace(/^(https?:\/\/)?(www\.)?/, '').split('/')[0].split(':')[0].split('?')[0];
        return cleanUrl.toLowerCase();
    } catch (err) {
        return null;
    }
}

function extractDomainFromName(name) {
    if (!name) return null;
    const domainPattern = /([a-zA-Z0-9]([a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?\.)+[a-zA-Z]{2,}/g;
    const matches = name.match(domainPattern);
    return matches && matches.length > 0 ? matches[0].toLowerCase() : null;
}

function extractMissingDomains(breaches) {
    console.log('\nExtraction des domaines manquants...');
    let updatedCount = 0;
    let missingCount = 0;
    
    breaches.forEach((breach) => {
        if (!breach || breach.IsRetired || breach.Domain) return;
        
        missingCount++;
        let extractedDomain = null;
        
        if (breach.lien && !breach.lien.includes('haveibeenpwned') && !breach.lien.includes('bonjourlafuite')) {
            extractedDomain = extractDomainFromUrl(breach.lien);
        }
        
        if (!extractedDomain && breach.source && !breach.source.includes('Manuel')) {
            extractedDomain = extractDomainFromUrl(breach.source);
        }
        
        if (!extractedDomain) {
            extractedDomain = extractDomainFromName(breach.Name || breach.Title);
        }
        
        if (extractedDomain) {
            breach.Domain = extractedDomain;
            updatedCount++;
        }
    });
    
    if (updatedCount > 0) {
        console.log(`  ✓ ${updatedCount}/${missingCount} domaines extraits et mis à jour`);
    }
}

// --- Deduplication Function ---
function deduplicate(breaches) {
    console.log("\nLancement du processus de déduplication...");
    const originalCount = breaches.length;

    const fuse = new Fuse(breaches, { keys: ['Name'], threshold: 0.15, includeScore: true });
    const fuzzyDuplicateGroups = [];
    const processedIndices = new Set();

    breaches.forEach((breach, index) => {

        if (processedIndices.has(index)) return;
        const searchResults = fuse.search(getBreachName(breach));
        const similarItems = searchResults.filter(result => result.score < 0.15 && result.refIndex !== index);
        if (similarItems.length === 0) return;

        const mainDate = new Date(breach.BreachDate);
        const group = [{ index, item: breach }];
        processedIndices.add(index);

        similarItems.forEach(match => {
            if (processedIndices.has(match.refIndex)) return;
            const matchDate = new Date(match.item.BreachDate);
            const timeDiff = Math.abs(mainDate.getTime() - matchDate.getTime());
            const diffDays = Math.ceil(timeDiff / (1000 * 3600 * 24));
            if (diffDays <= 90) {
                group.push({ index: match.refIndex, item: match.item });
                processedIndices.add(match.refIndex);
            }
        });

        if (group.length > 1) fuzzyDuplicateGroups.push(group);
    });

    if (fuzzyDuplicateGroups.length === 0) {
        return breaches;
    }

    const indicesToRemove = new Set();
    fuzzyDuplicateGroups.forEach(group => {
        group.sort((a, b) => (b.item.PwnCount || 0) - (a.item.PwnCount || 0));
        const goldenRecordIndex = group[0].index;
        const duplicates = group.slice(1);

        duplicates.forEach(dupInfo => {
            const goldenRecord = breaches[goldenRecordIndex];
            const duplicateRecord = dupInfo.item;
            
            const goldenClasses = Array.isArray(goldenRecord.DataClasses) ? goldenRecord.DataClasses : [];
            const duplicateClasses = Array.isArray(duplicateRecord.DataClasses) ? duplicateRecord.DataClasses : [];
            goldenRecord.DataClasses = Array.from(new Set([...goldenClasses, ...duplicateClasses]));
            
            indicesToRemove.add(dupInfo.index);
        });
    });

    const finalBreaches = breaches.filter((_, index) => !indicesToRemove.has(index));
    console.log(`Déduplication terminée: ${originalCount - finalBreaches.length} doublon(s) supprimé(s).`);
    
    return finalBreaches;
}

// --- Main Function ---
async function runImport() {
    console.log("Démarrage du cycle d'importation multi-sources...");
    
    const db = await getBreachesDB();
    let existingBreaches = db.data.breaches || [];
    const lastLaunchDate = readLastImportDate();
    
    console.log(`${existingBreaches.length} fuites existentes. Date de réf : ${lastLaunchDate.toISOString()}`);

    let totalAdded = 0;

    for (const source of SOURCES) {
        if (source.enabled === false) { console.log(`--- Source désactivée, ignorée : ${source.name} ---`); continue; }
        console.log(`\n--- Importation depuis : ${source.name} ---`);
        try {
            let rawData;
            if (source.type === 'rss') {
                const parser = new Parser();
                rawData = await parser.parseURL(source.url);
            } else {
                const response = await fetch(source.url, {
                    headers: { 'User-Agent': 'DataBreachFeed-Bot/1.0' }
                });
                
                if (!response.ok) {
                    console.error(`Erreur HTTP ${response.status} pour ${source.name}`);
                    continue;
                }
                rawData = await response.json();
            }
            const remoteData = source.selector(rawData);
            console.log(`${remoteData.length} fuites trouvées.`);

            let addedFromSource = 0;
            const importFuse = new Fuse(existingBreaches, { keys: ['Name'], threshold: 0.2 });

            for (const rawRemote of remoteData) {
                //console.log(rawRemote)
                const remote = source.mapper(rawRemote);
                const rName = getBreachName(remote);
                console
.log("Traitement de :", rName)
                if (!rName) continue;

                // Vérification existence exacte
                if (existingBreaches.some(b => getBreachName(b) === rName)) continue;

                const remoteDate = new Date(remote.BreachDate);
                const validDate = isNaN(remoteDate.getTime()) ? new Date(0) : remoteDate;

                // Filtre par date
                console.log(validDate <= lastLaunchDate)
                if (validDate <= lastLaunchDate) continue;

                // Vérification floue (doublons proches dans le temps)
                const fuzzyMatches = importFuse.search(rName);
                if (fuzzyMatches.some(m => {
                    const mDate = new Date(m.item.BreachDate);
                    return !isNaN(mDate.getTime()) && Math.abs(validDate - mDate) / (1000 * 3600 * 24) <= 7;
                })) {
                    console.log("doublon")
                    continue};

                // Création de l'entrée finale
                const newBreach = {
                    ...remote,
                    AddedDate: new Date().toISOString(),
                    ModifiedDate: new Date().toISOString(),
                    slug: canonicalSlug(remote),
                };

                // Vérifier si le slug est dans la liste de suppression
                // Le slug est desormais date (canonicalSlug) : on verifie AUSSI l'ancien
                // format dans slugs-a-supprimer.txt pour continuer a bloquer les entrees listees.
                if (bad.has(newBreach.slug) || bad.has(slugify(remote.Name || remote.Title))) {
                    console.log(`  ⊘ Ignorée (dans slugs-a-supprimer) : ${newBreach.Name} (slug: ${newBreach.slug})`);
                    continue;
                }

                existingBreaches.push(newBreach);
                addedFromSource++;
            }
            console.log(`${addedFromSource} nouvelles fuites ajoutées depuis cette source.`);
            totalAdded += addedFromSource;

        } catch (err) {
            console.error(`Erreur lors de l'import ${source.name}:`, err.message);
        }
    }

    if (totalAdded >= 0) {
        existingBreaches = deduplicate(existingBreaches);
        
        // Filtre final : supprimer les brèches avec des slugs à supprimer
        const beforeFilter = existingBreaches.length;
        existingBreaches = existingBreaches.filter(breach => {
            if (bad.has(breach.slug)) {
                console.log(`  ⊘ Filtre final : ${breach.Name} (slug: ${breach.slug})`);
                return false;
            }
            return true;
        });
        if (existingBreaches.length < beforeFilter) {
            console.log(`Filtre final : ${beforeFilter - existingBreaches.length} brèche(s) supprimée(s)`);
        }
        
        existingBreaches.sort((a, b) => new Date(b.BreachDate) - new Date(a.BreachDate));
        
        db.data.breaches = existingBreaches;
        db.data.totalBreaches = existingBreaches.length;
        db.data.lastUpdated = new Date().toISOString();
        
        await db.save();
        console.log(`\nSauvegarde terminée : ${existingBreaches.length} enregistrements au total.`);
        writeNewImportDate();
        
        // Appliquer le tagging IA automatique
        console.log('\nApplication du tagging IA automatique...');
        await tagIABreaches();
        
        // Extraire les domaines manquants
        extractMissingDomains(db.data.breaches);
        await db.save();
    } else {
        console.log("\nAucune nouvelle fuite trouvée sur l'ensemble des sources.");
    }
}

runImport().catch(err => {
    console.error('Erreur fatale lors de l\'import:', err);
    process.exit(1);
});

