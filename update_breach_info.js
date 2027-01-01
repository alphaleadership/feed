const { getBreachesDB } = require('./scripts/db');
const { parseVictimCount } = require('./scripts/parse-count');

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

        // Synchroniser la copie servie sur /data/breaches.json (utilisée par fuites-page.js)
        const fs = require('fs');
        const path = require('path');
        const publicDataFile = path.join(process.cwd(), 'source', 'data', 'breaches.json');
        if (fs.existsSync(path.dirname(publicDataFile))) {
            fs.writeFileSync(publicDataFile, JSON.stringify(db.data, null, 2));
            console.log('Copie servie synchronisée: source/data/breaches.json');
        }
        console.log('Update complete!');
    } catch (error) {
        console.error('An error occurred:', error.message);
        process.exitCode = 1;
    }
};

run();
