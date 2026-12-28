/**
 * Génère le champ `resume` de chaque fiche : un mini résumé court (<= 200
 * caractères) destiné à être posté sur Twitter/X avec le lien de la fiche.
 *
 * Source : la Description (nettoyée des entités HTML, placeholder retiré),
 * tronquée au dernier mot complet. À défaut, un résumé est construit à partir
 * du nom, de la date et des classes de données.
 *
 * Idempotent et déterministe. Usage : node tools/generate-summaries.js [--apply]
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
const MAX_LEN = 200;
const PLACEHOLDER = 'Aucune description disponible';

function cleanText(s) {
  return String(s || '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;|&apos;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function truncate(s, max) {
  if (s.length <= max) return s;
  const cut = s.slice(0, max);
  const lastSpace = cut.lastIndexOf(' ');
  return (lastSpace > max * 0.6 ? cut.slice(0, lastSpace) : cut).replace(/[\s,;:.…-]+$/, '') + '…';
}

function normDate(s) {
  const m = String(s || '').match(/(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (!m) return '';
  return m[1] + '-' + String(+m[2]).padStart(2, '0') + '-' + String(+m[3]).padStart(2, '0');
}

function buildResume(b) {
  const name = cleanText(b.Title || b.Name || 'Fuite de données');
  let desc = cleanText(b.Description || b.content || '');
  if (desc.startsWith(PLACEHOLDER)) desc = '';

  if (desc) {
    return truncate(desc, MAX_LEN);
  }
  // Repli : résumé construit à partir des métadonnées
  const parts = ['Fuite de données chez ' + name];
  const d = normDate(b.BreachDate);
  if (d) parts.push('détectée le ' + d);
  if (b.PwnCount > 0) parts.push((b.PwnCount || 0).toLocaleString('fr-FR') + ' comptes concernés');
  const classes = (b.DataClasses || []).slice(0, 4).map(cleanText).filter(Boolean);
  if (classes.length) parts.push('données : ' + classes.join(', '));
  return truncate(parts.join(' — ') + '.', MAX_LEN);
}

for (const file of FILES) {
  if (!fs.existsSync(file)) continue;
  const data = JSON.parse(fs.readFileSync(file, 'utf8'));
  const breaches = data.breaches || [];

  let generated = 0, unchanged = 0, fromDesc = 0, fallback = 0;
  const examples = [];
  for (const b of breaches) {
    const resume = buildResume(b);
    const hadDesc = cleanText(b.Description || b.content || '').replace(PLACEHOLDER, '').trim().length > 0;
    if (hadDesc) fromDesc++; else fallback++;
    if (b.resume === resume) { unchanged++; continue; }
    generated++;
    if (examples.length < 5) examples.push((b.Name || '').slice(0, 40) + ' => ' + resume.slice(0, 90) + (resume.length > 90 ? '…' : ''));
    if (APPLY) b.resume = resume;
  }

  const rel = path.relative(BASE, file);
  console.log('=== ' + rel + ' : ' + breaches.length + ' fiches');
  console.log('   résumés depuis description : ' + fromDesc + ' | repli métadonnées : ' + fallback);
  console.log('   ' + generated + ' généré(s)/modifié(s), ' + unchanged + ' inchangé(s)');
  examples.forEach((e) => console.log('   ' + e));
  if (APPLY) {
    fs.writeFileSync(file, JSON.stringify(data));
    console.log('  -> fichier ecrit');
  } else {
    console.log('  (dry-run, rien ecrit — relancer avec --apply)');
  }
}
