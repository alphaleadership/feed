/**
 * Garantit que chaque fiche de breaches.json possede un slug unique et stable.
 * Les slugs existants ne sont JAMAIS modifies (stabilite des URL /fuites/?id=<slug>).
 * Les fiches sans slug recoivent un slug derive de leur nom ; en cas de collision,
 * un suffixe -2, -3... est ajoute.
 *
 * Usage : node tools/ensure-slugs.js [--apply]
 * Sans --apply : dry-run.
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
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
  return s || 'fuite';
}

for (const file of FILES) {
  if (!fs.existsSync(file)) continue;
  const data = JSON.parse(fs.readFileSync(file, 'utf8'));
  const breaches = data.breaches || [];

  const used = new Set();
  for (const b of breaches) {
    const s = String(b.slug || '').trim();
    if (s && s !== 'undefined') used.add(s);
  }

  let generated = 0;
  const examples = [];
  for (const b of breaches) {
    const s = String(b.slug || '').trim();
    if (s && s !== 'undefined') continue;
    const base = slugify(b.Name || b.Title);
    let candidate = base;
    let i = 2;
    while (used.has(candidate)) {
      candidate = base + '-' + i;
      i++;
    }
    used.add(candidate);
    generated++;
    if (examples.length < 10) examples.push((b.Name || b.Title) + ' -> ' + candidate);
    if (APPLY) b.slug = candidate;
  }

  const rel = path.relative(BASE, file);
  console.log('=== ' + rel + ' : ' + breaches.length + ' fiches, ' + generated + ' slugs generes');
  examples.forEach((e) => console.log('   ' + e));
  if (APPLY) {
    fs.writeFileSync(file, JSON.stringify(data));
    console.log('  -> fichier ecrit');
  } else {
    console.log('  (dry-run, rien ecrit — relancer avec --apply)');
  }
}
