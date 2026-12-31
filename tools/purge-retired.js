/**
 * Purge les fiches marquees IsRetired=true des deux fichiers breaches.json.
 *
 * Ces fiches sont invisibles sur le site (filtrees cote client) mais
 * s'accumulaient a chaque cycle d'import (plus de 100 fiches, ~7 Mo de JSON
 * servi a chaque visiteur). Desormais les entrees bloquees sont ignorees a
 * l'import (tools/import.js) : cette purge nettoie l'existant et garde le
 * JSON leger.
 *
 * Usage : node tools/purge-retired.js [--apply]
 * Sans --apply : dry-run (compte seulement).
 */
'use strict';
const fs = require('fs');
const path = require('path');

const APPLY = process.argv.includes('--apply');
const BASE = process.cwd();
const FILES = [
  path.join(BASE, 'source', '_data', 'breaches.json'),
  path.join(BASE, 'source', 'data', 'breaches.json')
];

for (const file of FILES) {
  if (!fs.existsSync(file)) continue;
  const data = JSON.parse(fs.readFileSync(file, 'utf8'));
  const breaches = data.breaches || [];
  const before = breaches.length;
  const retired = breaches.filter((b) => b.IsRetired);
  const kept = breaches.filter((b) => !b.IsRetired);

  const rel = path.relative(BASE, file);
  console.log('=== ' + rel + ' : ' + before + ' fiches, ' + retired.length + ' retired a purger');
  retired.slice(0, 5).forEach((b) => console.log('   - ' + b.slug + ' | ' + b.Name));

  if (APPLY && retired.length > 0) {
    let c = -1;
    kept.forEach((x) => { if (!x.IsRetired) c++; x.index = c; });
    data.breaches = kept;
    data.totalBreaches = kept.length;
    fs.writeFileSync(file, JSON.stringify(data));
    console.log('  -> ecrit : ' + kept.length + ' fiches (-' + retired.length + '), reindexees');
  } else if (!APPLY) {
    console.log('  (dry-run, rien ecrit — relancer avec --apply)');
  }
}
