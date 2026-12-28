/**
 * Génère les pages de récap annuel des fuites :
 * - source/recap/index.md      -> index de toutes les années (layout recap)
 * - source/recap/<ANNEE>.md     -> une page par année présente dans la base
 *
 * Les pages utilisent le layout themes/freemind/layout/recap.ejs qui calcule
 * les statistiques au rendu à partir de site.data.breaches.
 * Idempotent : ne réécrit que si le contenu change.
 *
 * Usage : node tools/generate-recap-pages.js [--apply]
 * Sans --apply : dry-run (liste ce qui serait créé/mis à jour).
 */
'use strict';
const fs = require('fs');
const path = require('path');

const APPLY = process.argv.includes('--apply');
const BASE = process.cwd();
const DATA_FILE = path.join(BASE, 'source', '_data', 'breaches.json');
const OUT_DIR = path.join(BASE, 'source', 'recap');

function yearOf(b) {
  const m = String(b.BreachDate || '').match(/(\d{4})/);
  return m ? parseInt(m[1], 10) : null;
}

function frontMatch(content, key) {
  const m = content.match(new RegExp('^' + key + ':\\s*(.+)$', 'm'));
  return m ? m[1].trim() : null;
}

function main() {
  const data = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
  const years = new Set();
  const stats = {}; // année -> { count, victims }
  for (const b of data.breaches || []) {
    if (!b || b.IsRetired) continue;
    const y = yearOf(b);
    if (y === null || y < 2000 || y > 2100) continue;
    years.add(y);
    if (!stats[y]) stats[y] = { count: 0, victims: 0 };
    stats[y].count++;
    stats[y].victims += (b.PwnCount || 0);
  }
  const sorted = [...years].sort((a, b) => b - a);
  console.log('Années détectées : ' + sorted.join(', '));

  const fmt = (n) => (n || 0).toLocaleString('fr-FR');
  const oldest = sorted[sorted.length - 1];
  const newest = sorted[0];

  if (!fs.existsSync(OUT_DIR)) {
    if (APPLY) fs.mkdirSync(OUT_DIR, { recursive: true });
    console.log((APPLY ? 'Créé' : 'À créer') + ' : ' + path.relative(BASE, OUT_DIR));
  }

  const pages = [];
  // Index
  pages.push({
    file: path.join(OUT_DIR, 'index.md'),
    content: '---\n'
      + 'title: "Récapitulatifs annuels des fuites"\n'
      + 'layout: "recap"\n'
      + 'description: "Récapitulatifs annuels des fuites de données : '
      + sorted.length + ' années couvertes (' + oldest + '-' + newest + '), volumes, victimes cumulées et principales fuites par année."\n'
      + '---\n'
  });
  // Une page par année
  for (const y of sorted) {
    const s = stats[y];
    pages.push({
      file: path.join(OUT_DIR, y + '.md'),
      content: '---\n'
        + 'title: "Récap fuites ' + y + ' : synthèse annuelle"\n'
        + 'layout: "recap"\n'
        + 'year: ' + y + '\n'
        + 'description: "Récap fuites ' + y + ' : ' + fmt(s.count) + ' incidents recensés, '
        + fmt(s.victims) + ' victimes cumulées. Synthèse des fuites de données de l\'année '
        + y + ' : sévérités, données compromises, top fuites et sources."\n'
        + '---\n'
    });
  }

  let created = 0, updated = 0, unchanged = 0;
  for (const p of pages) {
    const rel = path.relative(BASE, p.file);
    if (fs.existsSync(p.file)) {
      const current = fs.readFileSync(p.file, 'utf8');
      if (current.replace(/\r\n/g, '\n') === p.content) { unchanged++; continue; }
      updated++;
      console.log('MAJ      : ' + rel);
      if (APPLY) fs.writeFileSync(p.file, p.content);
    } else {
      created++;
      console.log('CRÉATION : ' + rel);
      if (APPLY) fs.writeFileSync(p.file, p.content);
    }
  }
  console.log('\n' + created + ' créée(s), ' + updated + ' mise(s) à jour, ' + unchanged + ' inchangée(s)');
  if (!APPLY) console.log('(dry-run — relancer avec --apply)');
}

main();
