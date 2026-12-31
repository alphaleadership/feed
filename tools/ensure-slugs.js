/**
 * Garantit que chaque fiche de breaches.json possede un slug unique, stable
 * et contenant la DATE de la fuite : <nom-slugifie>-<AAAA-MM-JJ>
 *   ex. « Amendes.gouv.fr (DGFiP / ANTAI) » du 2026-12-24
 *     -> amendesgouvfr-dgfip-antai-2026-12-24
 *
 * Le slug canonique est recalcule pour TOUTES les fiches (pas seulement les
 * manquantes) afin que le format soit homogène. En cas de collision
 * (même nom + même date), un suffixe -2, -3... est ajoute.
 * Les mentions « fuite du <date> » presentes dans certains noms sont retirees
 * avant slugification pour eviter les doubles dates.
 *
 * Usage : node tools/ensure-slugs.js [--apply]
 * Sans --apply : dry-run (affiche les changements sans ecrire).
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { canonicalSlug, uniqueSlug } = require('../scripts/slug');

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

  const used = new Set();
  let changed = 0;
  const examples = [];

  for (const b of breaches) {
    const candidate = uniqueSlug(canonicalSlug(b), used);
    const old = String(b.slug || '');
    if (old !== candidate) {
      changed++;
      if (examples.length < 8) examples.push(old + '  ->  ' + candidate);
      if (APPLY) b.slug = candidate;
    }
  }

  const rel = path.relative(BASE, file);
  console.log('=== ' + rel + ' : ' + breaches.length + ' fiches, ' + changed + ' slug(s) mis au format nom+date');
  examples.forEach((e) => console.log('   ' + e));
  // Vérification unicité
  console.log('   slugs uniques : ' + used.size + ' / ' + breaches.length);
  if (APPLY) {
    fs.writeFileSync(file, JSON.stringify(data));
    console.log('  -> fichier ecrit');
  } else {
    console.log('  (dry-run, rien ecrit — relancer avec --apply)');
  }
}
