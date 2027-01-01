'use strict';

// Pour les fuites frenchbreaches.com à PwnCount=0 sans correspondance RSS :
// retrouve l'article via le sitemap.xml, le fetch, et extrait le nombre de victimes.
// Usage: node tools/scrape-frenchbreaches-articles.js [--apply] [--limit N] [--delay ms]

const fs = require('fs');
const path = require('path');
const { getBreachesDB } = require('../scripts/db');
const { extractVictimCountFromText } = require('../scripts/parse-count');

const APPLY = process.argv.includes('--apply');
const limitArg = process.argv.indexOf('--limit');
const LIMIT = limitArg > -1 ? parseInt(process.argv[limitArg + 1], 10) : Infinity;
const delayArg = process.argv.indexOf('--delay');
const DELAY = delayArg > -1 ? parseInt(process.argv[delayArg + 1], 10) : 300;

const SITEMAP_URL = 'https://frenchbreaches.com/sitemap.xml';
const UA = { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120 Safari/537.36' };

function slugify(text) {
    return String(text || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
        .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}

function normalizeName(s) {
    return String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
        .replace(/[.,\/#!$%\^&\*;:{}=\-_`~()']/g, '').replace(/\s+/g, ' ').trim();
}

const sleep = (ms) => new Promise(r => setTimeout(r, ms));

async function fetchSitemap() {
    console.log('Téléchargement du sitemap...');
    const res = await fetch(SITEMAP_URL, { signal: AbortSignal.timeout(30000), headers: UA });
    if (!res.ok) throw new Error(`Sitemap HTTP ${res.status}`);
    const xml = await res.text();
    const urls = [...xml.matchAll(/<loc>(https:\/\/frenchbreaches\.com\/alertes\/[^<]+)<\/loc>/g)].map(m => m[1]);
    console.log(`${urls.length} articles d'alertes dans le sitemap.`);
    return urls;
}

// Extrait le "core" du slug d'article pour matcher avec un nom de fuite
function articleCore(url) {
    const slug = url.split('/alertes/')[1]?.replace(/\/$/, '') || '';
    // Enlever le suffixe id aléatoire (ex: -myc8d8ds6x3oo0mc2dl)
    return slug.replace(/-[a-z0-9]{10,}$/, '');
}

async function fetchArticle(url) {
    const res = await fetch(url, { signal: AbortSignal.timeout(20000), headers: UA });
    if (!res.ok) return null;
    return await res.text();
}

async function main() {
    const db = await getBreachesDB();
    const breaches = db.data.breaches || [];
    const targets = breaches.filter(b =>
        (!b.PwnCount || b.PwnCount === 0) && (b.source || '').includes('frenchbreaches')
    );
    console.log(`Fuites frenchbreaches à PwnCount=0: ${targets.length}`);

    const sitemapUrls = await fetchSitemap();
    // Index: core slug -> url
    const byCore = new Map();
    for (const u of sitemapUrls) {
        const core = articleCore(u);
        if (core && !byCore.has(core)) byCore.set(core, u);
    }

    // Matcher chaque fuite avec un article du sitemap
    const matches = [];
    const unmatched = [];
    for (const b of targets) {
        const nameSlug = slugify(b.Name);
        const titleSlug = slugify(b.Title);
        // Cherche un core qui contient le slug du nom (ex: "alptis-cyberattaque..." contient "alptis")
        let found = null;
        for (const [core, url] of byCore) {
            if (core.includes(nameSlug) || (titleSlug.length > 3 && core.includes(titleSlug))) {
                found = url;
                break;
            }
        }
        if (found) matches.push({ breach: b, url: found });
        else unmatched.push(b);
    }
    console.log(`Matchés via sitemap: ${matches.length} | non matchés: ${unmatched.length}`);

    let done = 0, filled = 0, errors = 0;
    const samples = [];
    const toProcess = matches.slice(0, LIMIT);
    for (const { breach, url } of toProcess) {
        if (done > 0) await sleep(DELAY);
        done++;
        try {
            const html = await fetchArticle(url);
            if (!html) { errors++; continue; }
            // Nettoyer scripts/styles avant extraction (évite les faux IDs à 9 chiffres)
            const cleanHtml = html
                .replace(/<script[\s\S]*?<\/script>/gi, ' ')
                .replace(/<style[\s\S]*?<\/style>/gi, ' ')
                .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ');
            const count = extractVictimCountFromText(cleanHtml);
            if (count && count >= 100) {
                breach.PwnCount = count;
                if (!breach.lien) { breach.lien = url; breach.path = url; }
                filled++;
                if (samples.length < 20) samples.push(`${breach.Name} => ${count} (${url.split('/alertes/')[1]?.substring(0, 50)})`);
            }
        } catch (e) { errors++; }
        if (done % 50 === 0) console.log(`  ... ${done}/${toProcess.length} traités, ${filled} remplis, ${errors} erreurs`);
    }

    console.log(`\nTerminé: ${done} articles fetchés, ${filled} PwnCount remplis, ${errors} erreurs${APPLY ? '' : ' (dry-run, --apply pour sauvegarder)'}`);
    samples.forEach(s => console.log('  ' + s));

    if (APPLY && filled > 0) {
        await db.save();
        const publicDataFile = path.join(process.cwd(), 'source', 'data', 'breaches.json');
        if (fs.existsSync(path.dirname(publicDataFile))) {
            fs.writeFileSync(publicDataFile, JSON.stringify(db.data, null, 2));
        }
        const remaining = (db.data.breaches || []).filter(b => !b.PwnCount || b.PwnCount === 0).length;
        console.log(`Sauvegardé. PwnCount=0 restants: ${remaining}`);
    }
}

main().catch(e => { console.error(e); process.exit(1); });
