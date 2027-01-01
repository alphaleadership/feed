'use strict';

// Remplit PwnCount des fuites à 0 en extrayant un nombre depuis Description/resume.
// Usage: node tools/fill-pwncount.js [--apply]

const fs = require('fs');
const path = require('path');
const { getBreachesDB } = require('../scripts/db');
const { extractVictimCountFromText } = require('../scripts/parse-count');

const APPLY = process.argv.includes('--apply');

async function main() {
    const db = await getBreachesDB();
    const breaches = db.data.breaches || [];
    // Fuites à 0 OU avec un PwnCount suspect (année 1900-2100 ou < 100)
    const targets = breaches.filter(b => {
        const p = b.PwnCount || 0;
        return p === 0 || (p >= 1900 && p <= 2100) || p < 100;
    });
    console.log(`Fuites à PwnCount=0 ou suspect: ${targets.length}`);

    let filled = 0, fixed = 0;
    const samples = [];
    for (const b of targets) {
        const text = (b.Description || '') + ' ' + (b.resume || '');
        const c = extractVictimCountFromText(text);
        const old = b.PwnCount || 0;
        if (c && c >= 100) {
            b.PwnCount = c;
            filled++;
            if (samples.length < 25) samples.push(`${b.Name}: ${old} => ${c}`);
        } else if (old !== 0) {
            // Faux positif confirmé (année ou petit nombre sans meilleur candidat)
            b.PwnCount = 0;
            fixed++;
            if (samples.length < 25) samples.push(`${b.Name}: ${old} => 0 (faux positif)`);
        }
    }

    console.log(`\n${filled} remplies, ${fixed} faux positifs corrigés${APPLY ? '' : ' (dry-run, --apply pour sauvegarder)'}`);
    samples.forEach(s => console.log('  ' + s));

    if (APPLY && (filled > 0 || fixed > 0)) {
        await db.save();
        const publicDataFile = path.join(process.cwd(), 'source', 'data', 'breaches.json');
        if (fs.existsSync(path.dirname(publicDataFile))) {
            fs.writeFileSync(publicDataFile, JSON.stringify(db.data, null, 2));
        }
        const remaining = (db.data.breaches || []).filter(b => !b.PwnCount || b.PwnCount === 0).length;
        const withCount = (db.data.breaches || []).filter(b => b.PwnCount > 0).length;
        console.log(`Sauvegardé. PwnCount>0: ${withCount}, PwnCount=0 restants: ${remaining}`);
    }
}

main().catch(e => { console.error(e); process.exit(1); });
