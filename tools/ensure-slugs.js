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

const APPLY = process.argv.includes('--apply');
const BASE = process.cwd();
const FILES = [
  path.join(BASE, 'source', '_data', 'breaches.json'),
  path.join(BASE, 'source', 'data', 'breaches.json')
];

function slugify(text) {
  const s = String(text || '')
    .replace(/fuite du [\d\-]{6,}/gi, ' ') // retire « fuite du 2026-12-24 » des noms
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return s || 'fuite';
}

function normDate(s) {
  const m = String(s || '').match(/(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (!m) return null;
  return m[1] + '-' + String(+m[2]).padStart(2, '0') + '-' + String(+m[3]).padStart(2, '0');
}

function canonicalSlug(b) {
  const d = normDate(b.BreachDate);
  return slugify(b.Name || b.Title) + (d ? '-' + d : '');
}

for (const file of FILES) {
  if (!fs.existsSync(file)) continue;
  const data = JSON.parse(fs.readFileSync(file, 'utf8'));
  const breaches = data.breaches || [];

  const used = new Set();
  let changed = 0;
  const examples = [];

  for (const b of breaches) {
    const base = canonicalSlug(b);
    let candidate = base;
    let i = 2;
    while (used.has(candidate)) {
      candidate = base + '-' + i;
      i++;
    }
    used.add(candidate);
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
