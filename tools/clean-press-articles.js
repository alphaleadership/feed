/**
 * Supprime les articles de presse déguisés en fuites de la base breaches.json.
 *
 * Règles :
 * - Sources 100 % presse (bing news, databreaches.net) : toutes leurs entrées sont supprimées.
 * - Sources blacklistées (préfixe "blacklisted:") : toutes leurs entrées sont supprimées.
 * - zataz.com : seules les fiches au nom propre (ZATAZ_KEEP) sont conservées,
 *   le reste est des titres d'articles.
 * - Règle globale (toutes sources) : nom vide, URL dans le nom, nom de plus de
 *   80 caractères, plus de 10 mots, ou slug d'article (minuscules + tirets) -> supprimé.
 *
 * Usage : node tools/clean-press-articles.js [--apply]
 * Sans --apply : dry-run, affiche ce qui serait supprimé sans écrire.
 */
const fs = require('fs');
const path = require('path');

const APPLY = process.argv.includes('--apply');
const FILES = [
  path.join(process.cwd(), 'source', '_data', 'breaches.json'),
  path.join(process.cwd(), 'source', 'data', 'breaches.json')
];

// Sources qui ne produisent que des articles de presse : on supprime tout.
const PRESS_ONLY_SOURCES = new Set([
  'bing.com/news (fuite de données)',
  'bing.com/news (ransomware)',
  'databreaches.net'
]);

// Fiches zataz au nom propre (vraies fuites) : conservées. Tout le reste = titres d'articles.
const ZATAZ_KEEP = new Set([
  'MaQuestionMedicale', 'Telegram', 'Leboncoin', 'Auchan et Waltio',
  'Paramount', 'Luxor', 'Infoblox', 'Bitget', 'Maersk', 'Expedia', 'Quantum Systems'
]);

function isArticleSlug(name) {
  // slug d'article : minuscules + tirets, au moins 4 segments, 30+ caractères
  return name.length >= 30 && /^[a-z0-9]+(?:-[a-z0-9]+){3,}$/.test(name);
}

function junkReason(b) {
  const n = String(b.Name || '').trim();
  if (!n) return 'nom vide';
  if (n.toLowerCase().includes('http')) return 'URL dans le nom';
  if (n.length > 80) return 'nom > 80 caractères';
  if (n.split(' ').filter(Boolean).length > 10) return 'nom > 10 mots';
  if (isArticleSlug(n)) return 'slug d\'article';
  return null;
}

function removeReason(b) {
  const src = String(b.source || '');
  if (src.startsWith('blacklisted:')) return 'source blacklistée';
  if (PRESS_ONLY_SOURCES.has(src)) return 'source 100 % presse (' + src + ')';
  if (src === 'zataz.com' && !ZATAZ_KEEP.has(String(b.Name || '').trim())) {
    return 'titre d\'article zataz';
  }
  return junkReason(b);
}

for (const file of FILES) {
  if (!fs.existsSync(file)) continue;
  const data = JSON.parse(fs.readFileSync(file, 'utf8'));
  const breaches = data.breaches || [];
  const before = breaches.length;

  const removed = [];
  const kept = [];
  for (const b of breaches) {
    const reason = removeReason(b);
    if (reason) removed.push({ b, reason });
    else kept.push(b);
  }

  // Statistiques par raison
  const byReason = {};
  for (const r of removed) byReason[r.reason] = (byReason[r.reason] || 0) + 1;

  const rel = path.relative(process.cwd(), file);
  console.log('\n=== ' + rel + ' : ' + before + ' -> ' + kept.length + ' (-' + removed.length + ')');
  for (const [reason, count] of Object.entries(byReason).sort((a, b) => b[1] - a[1])) {
    console.log('  ' + count + '\t' + reason);
  }
  // Échantillon des suppressions hors sources presse (pour revue en dry-run)
  const others = removed.filter(r =>
    !r.reason.startsWith('source 100 % presse') &&
    r.reason !== 'source blacklistée' &&
    r.reason !== 'titre d\'article zataz');
  if (others.length > 0) {
    console.log('  -- suppressions "règle globale" (échantillon) :');
    others.slice(0, 25).forEach(r => console.log('     [' + r.b.source + '] ' + JSON.stringify(String(r.b.Name || '').slice(0, 70)) + ' (' + r.reason + ')'));
    if (others.length > 25) console.log('     ... et ' + (others.length - 25) + ' autres');
  }

  if (APPLY) {
    let c = -1;
    kept.forEach(x => { if (!x.IsRetired) c++; x.index = c; });
    data.breaches = kept;
    data.totalBreaches = kept.length;
    fs.writeFileSync(file, JSON.stringify(data));
    console.log('  -> fichier écrit (' + kept.length + ' entrées, réindexées)');
  } else {
    console.log('  (dry-run, rien écrit — relancer avec --apply)');
  }
}
