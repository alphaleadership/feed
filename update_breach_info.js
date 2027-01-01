const { getBreachesDB } = require('./scripts/db');

const URL_TO_SCRAPE = 'https://bonjourlafuite.eu.org/';

// Normalisation pour matcher les noms (accents, ponctuation, casse)
const normalizeString = (str) => {
    if (!str) return '';
    return String(str)
        .toLowerCase()
        .normalize("NFD")
        .replace(/[̀-ͯ]/g, "")
        .replace(/[.,\/#!$%\^&\*;:{}=\-_`~()']/g, "")
        .replace(/\s+/g, ' ')
        .trim();
};

// Parse un texte de volume ("leak-volume") et retourne un nombre de victimes ou null.
// Gère : "10 000 à 46 000 transactions", "2.7 millions de...", "433 490 contacts",
// "6 % des utilisateurs" (ignoré), "1.7 To de données" (ignoré), "nombre inconnu" (ignoré).
function parseVictimCount(text) {
    if (!text) return null;
    let t = String(text).replace(/ /g, ' ').trim().toLowerCase();

    // Ignorer les pourcentages seuls
    if (/^\d+(\.\d+)?\s*%/.test(t)) return null;
    // Ignorer "nombre inconnu" sans vrai nombre
    if (/inconnu/.test(t) && !/\d{4,}/.test(t)) return null;

    const hasMillion = /millions?|milliards?/.test(t);
    const mult = /milliards?/.test(t) ? 1e9 : (hasMillion ? 1e6 : 1);

    // Plage "X à Y" (eviter les années type 2005-2018) -> prendre le max (Y)
    const rangeMatch = t.match(/(\d[\d\s.,]*)\s*(?:à|-)\s*(\d[\d\s.,]*)/);
    if (rangeMatch) {
        const x = parseNumber(rangeMatch[1]);
        const y = parseNumber(rangeMatch[2]);
        const isYearRange = x >= 1900 && x <= 2100 && y >= 1900 && y <= 2100;
        if (!isYearRange) {
            const best = (y !== null && (x === null || y >= x)) ? y : x;
            if (best !== null) return Math.round(best * mult);
        }
    }

    // "X millions" / "X milliard(s)" : nombre directement suivi de l'unite
    const millionMatch = t.match(/(\d+(?:[.,]\d+)?)\s*(millions?|milliards?)/);
    if (millionMatch) {
        const n = parseFloat(millionMatch[1].replace(',', '.'));
        const m = /milliard/.test(millionMatch[2]) ? 1e9 : 1e6;
        return Math.round(n * m);
    }

    // Sinon : premier nombre significatif, en ignorant les volumes de données (suivis de Go/To)
    // et les annees seules (1900-2100)
    const numMatches = [...t.matchAll(/(\d[\d\s.,]*\d|\d)(\s*(?:to|go|mb|ko|gb|tb)\b)?/g)];
    for (const mm of numMatches) {
        if (mm[2]) continue; // suivi d'une unite de stockage -> volume de données, pas des victimes
        const n = parseNumber(mm[1]);
        if (n === null) continue;
        if (n >= 1900 && n <= 2100 && numMatches.length === 1) continue; // probablement une année seule
        return Math.round(n * mult);
    }

    return null;
}

// Parse un nombre au format FR : espaces/insécables comme séparateurs de milliers,
// virgule ou point comme décimale. "2.7" seul = 2.7 ; "433 490" = 433490.
function parseNumber(s) {
    if (!s) return null;
    let str = String(s).replace(/[\s ]/g, '').replace(',', '.');
    // "433.490" -> si 3 chiffres après le point et plus de 3 chiffres avant, c'est des milliers
    const m = str.match(/^(\d+)\.(\d{3})$/);
    if (m && m[1].length >= 1) {
        // "433.490" = 433490 (séparateur de milliers), "2.7" reste 2.7
        str = m[1] + m[2];
    }
    const n = parseFloat(str);
    if (isNaN(n)) return null;
    return Math.round(n);
}

// Scrape bonjourlafuite.eu.org et retourne une Map nomNormalisé -> { count, raw }
async function scrapeVictimCounts() {
    console.log(`Fetching data from ${URL_TO_SCRAPE}...`);
    const res = await fetch(URL_TO_SCRAPE, { signal: AbortSignal.timeout(30000) });
    if (!res.ok) throw new Error(`HTTP ${res.status} sur ${URL_TO_SCRAPE}`);
    const html = await res.text();

    const scraped = new Map();
    // Chaque entrée : data-title="..." suivi (dans le même bloc) d'un leak-volume
    const entryRe = /class="timeline-entry[^"]*"[^>]*data-title="([^"]+)"[\s\S]{0,4000}?<div class="leak-volume[^"]*">\s*<i[^>]*><\/i>\s*([^<]+)<\/div>/g;
    let m;
    while ((m = entryRe.exec(html)) !== null) {
        const rawTitle = m[1].replace(/&#39;/g, "'").replace(/&amp;/g, '&').replace(/&quot;/g, '"').trim();
        const volumeText = m[2].trim();
        const count = parseVictimCount(volumeText);
        if (count !== null) {
            scraped.set(normalizeString(rawTitle), { count, raw: volumeText, title: rawTitle });
        }
    }
    console.log(`Found ${scraped.size} breaches with victim counts on ${URL_TO_SCRAPE}.`);
    return scraped;
}

const run = async () => {
    try {
        const scrapedData = await scrapeVictimCounts();

        console.log('Loading local data...');
        const db = await getBreachesDB();
        const localData = db.data;

        let updatedCount = 0;
        let pwnCountFilled = 0;
        localData.breaches.forEach(breach => {
            const keys = [normalizeString(breach.Name), normalizeString(breach.Title)].filter(Boolean);
            const entry = keys.map(k => scrapedData.get(k)).find(Boolean);
            if (!entry) return;

            breach.pwnCountFr = entry.count;
            breach.sourceFr = URL_TO_SCRAPE;
            breach.victimTextFr = entry.raw;
            updatedCount++;

            // Remplit PwnCount si absent/zero
            if (!breach.PwnCount || breach.PwnCount === 0) {
                breach.PwnCount = entry.count;
                pwnCountFilled++;
            }
        });

        console.log(`Updated ${updatedCount} records (pwnCountFr), filled PwnCount on ${pwnCountFilled} records.`);

        console.log('Saving updated data...');
        await db.save();
        console.log('Update complete!');
    } catch (error) {
        console.error('An error occurred:', error.message);
        process.exitCode = 1;
    }
};

run();
