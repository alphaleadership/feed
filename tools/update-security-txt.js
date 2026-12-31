/**
 * Met a jour le champ Expires des fichiers security.txt (RFC 9116) :
 *   - source/.well-known/security.txt  (emplacement canonique)
 *   - source/security.txt              (copie racine pour les scanners legacy)
 *
 * Expires est recalcule a chaque build : date du jour + 30 jours, a minuit UTC.
 * Comme la granularite est le JOUR, le fichier ne change qu'une fois par jour :
 * la CI (node.js.yml, cron toutes les 15 min) le repousse donc quotidiennement
 * sans creer de commits inutiles entre-temps. Sans cette mise a jour reguliere,
 * le champ Expires finirait par expirer et les scanners signaleraient le
 * security.txt comme perime.
 *
 * Le reste des fichiers (commentaires, autres champs, fins de ligne) est
 * preserve tel quel : seule la ligne "Expires:" est remplacee.
 *
 * Usage : node tools/update-security-txt.js   (ajoute a la chaine de build)
 */
'use strict';
const fs = require('fs');
const path = require('path');

const BASE = process.cwd();
const FILES = [
  path.join(BASE, 'source', '.well-known', 'security.txt'),
  path.join(BASE, 'source', 'security.txt')
];

// Date d'expiration : aujourd'hui + 30 jours, a 00:00:00.000 UTC.
// Format ISO identique a celui deja present dans les fichiers.
function computeExpires(now) {
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 30));
  return d.toISOString(); // YYYY-MM-DDT00:00:00.000Z
}

function updateFile(file, expires) {
  if (!fs.existsSync(file)) {
    console.log('⚠️  Fichier absent, ignore : ' + path.relative(BASE, file));
    return false;
  }
  const raw = fs.readFileSync(file, 'utf8');
  const eol = raw.includes('\r\n') ? '\r\n' : '\n';
  const lines = raw.split(eol);
  const idx = lines.findIndex(l => /^Expires:/i.test(l.trim()));
  if (idx === -1) {
    console.log('⚠️  Aucune ligne Expires: dans ' + path.relative(BASE, file));
    return false;
  }
  const newLine = 'Expires: ' + expires;
  if (lines[idx].trim() === newLine) return false; // deja a jour (meme jour)
  lines[idx] = newLine;
  fs.writeFileSync(file, lines.join(eol));
  console.log('✅ ' + path.relative(BASE, file) + ' : Expires -> ' + expires);
  return true;
}

const expires = computeExpires(new Date());
let changed = 0;
for (const f of FILES) {
  if (updateFile(f, expires)) changed++;
}
if (changed === 0) {
  console.log('ℹ️  security.txt deja a jour pour aujourd\'hui (Expires: ' + expires + ')');
}
