'use strict';

// Rafraîchit les fiches existantes venant de sources RSS (frenchbreaches.com) :
// Domain (victime), lien, PwnCount, Description — depuis le contenu RSS actuel.
// Usage: node tools/refresh-rss-breaches.js [--apply]

const fs = require('fs');
const path = require('path');
const Parser = require('rss-parser');
const { getBreachesDB } = require('../scripts/db');
const { extractVictimCountFromText } = require('../scripts/parse-count');

const APPLY = process.argv.includes('--apply');
const RSS_SOURCES = ['frenchbreaches.com'];

function extractVictimDomainFromHtml(html, sourceId) {
    const links = [...String(html || '').matchAll(/href="https?:\/\/(www\.)?([^"/]+)/g)].map(m => m[2].toLowerCase());
    const sourceDomain = sourceId.replace(/^https?:\/\//, '').split('/')[0];
    const skip = ['wikipedia', 'twitter', 'x.com', 'facebook', 'linkedin', 'instagram', 'youtube', 't.co'];
    for (const l of links) {
        const bare = l.startsWith('www.') ? l.slice(4) : l;
        if (!bare.includes(sourceDomain) && !skip.some(s => bare.includes(s))) return bare;
    }
    return '';
}

function normalizeName(s) {
    return String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
        .replace(/[.,\/#!$%\^&\*;:{}=\-_`~()']/g, '').replace(/\s+/g, ' ').trim();
}

async function main() {
    const parser = new Parser();
    const feed = await parser.parseURL('https://frenchbreaches.com/feed.xml');
    const rssMap = new Map();
    for (const item of feed.items || []) {
        rssMap.set(normalizeName(item.title), item);
    }
    console.log(`RSS: ${rssMap.size} articles`);

    const db = await getBreachesDB();
    const breaches = db.data.breaches || [];
    const rssBreaches = breaches.filter(b => RSS_SOURCES.some(s => (b.source || '').includes(s)));
    console.log(`Fiches RSS à rafraîchir: ${rssBreaches.length}`);

    let updated = 0;
    const samples = [];
    for (const b of rssBreaches) {
        const item = rssMap.get(normalizeName(b.Name)) || rssMap.get(normalizeName(b.Title));
        if (!item) continue;
        const html = item['content:encoded'] || '';
        const plainDesc = String(item.contentSnippet || item.content || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
        const count = extractVictimCountFromText(html) || 0;
        const domain = extractVictimDomainFromHtml(html, 'frenchbreaches.com') || b.Domain;

        const changes = {};
        if (domain && domain !== 'frenchbreaches.com' && b.Domain !== domain) { changes.Domain = [b.Domain, domain]; b.Domain = domain; }
        if (item.link && b.lien !== item.link) { changes.lien = [b.lien, item.link]; b.lien = item.link; b.path = item.link; }
        if (count > 0) {
            // Écrase même une valeur existante (corrige les faux positifs passés)
            if (b.PwnCount !== count) { changes.PwnCount = [b.PwnCount, count]; b.PwnCount = count; }
        } else if (b.PwnCount && (b.PwnCount < 100 || (b.PwnCount >= 1900 && b.PwnCount <= 2100))) {
            // Faux positif passé (année ou petit nombre) -> remet à 0
            changes.PwnCount = [b.PwnCount, 0]; b.PwnCount = 0;
        }
        if (plainDesc && plainDesc.length > (b.Description || '').length) b.Description = plainDesc;
        if (Object.keys(changes).length > 0) {
            updated++;
            if (samples.length < 15) samples.push(`${b.Name}: ${JSON.stringify(changes)}`);
        }
    }

    console.log(`\n${updated} fiches mises à jour${APPLY ? '' : ' (dry-run, --apply pour sauvegarder)'}`);
    samples.forEach(s => console.log('  ' + s));

    if (APPLY && updated > 0) {
        await db.save();
        // Sync copie servie
        const publicDataFile = path.join(process.cwd(), 'source', 'data', 'breaches.json');
        if (fs.existsSync(path.dirname(publicDataFile))) {
            fs.writeFileSync(publicDataFile, JSON.stringify(db.data, null, 2));
        }
        console.log('Sauvegardé + source/data/breaches.json synchronisé.');
    }
}

main().catch(e => { console.error(e); process.exit(1); });
