/**
 * Corrige les liens HIBP de la base breaches.json :
 * - lien HIBP dont le slug correspond exactement à un breach officiel : conservé ;
 * - slug ne correspondant qu'après normalisation (casse/accents/espaces) :
 *   remplacé par la vraie URL officielle ;
 * - lien HIBP fabriqué (aucun breach officiel ne correspond, ni par slug ni
 *   par nom de fiche) : SUPPRIMÉ (lien mort 404) ;
 * - fiche sans lien dont le nom correspond à un breach officiel : lien ajouté.
 *
 * La liste officielle HIBP est mise en cache dans hibp-official-cache.json
 * (racine du repo) pour que tools/resort-breaches.js puisse s'en servir
 * sans réseau. Utiliser --refresh pour forcer le rafraîchissement.
 *
 * Usage : node tools/fix-fabricated-links.js [--apply] [--refresh]
 * Sans --apply : dry-run.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const https = require('https');

const APPLY = process.argv.includes('--apply');
const REFRESH = process.argv.includes('--refresh');
const BASE = process.cwd();
const CACHE = path.join(BASE, 'hibp-official-cache.json');
const FILES = [
  path.join(BASE, 'source', '_data', 'breaches.json'),
  path.join(BASE, 'source', 'data', 'breaches.json')
];

// Corrections manuelles de liens par slug, appliquées APRÈS la logique basée sur
// la liste officielle (elles priment donc même sur un slug HIBP exact) : cas où
// la fiche désigne un incident DISTINCT du breach HIBP portant le même nom.
// Valeur '' = lien à vider.
const LIEN_OVERRIDES = {
  // La Poste Mobile 2026 : incident distinct du breach HIBP LaPosteMobile (2022),
  // survenu chez le prestataire INFFLUX (confirmé utilisateur). Vrai article
  // frenchbreaches récupéré depuis leur flux RSS.
  'la-poste-mobile-2026-10-21': 'https://frenchbreaches.com/alertes/la-poste-mobile-cyberattaque-fuite-donnees-clients-infflux-my4njlxbqteyw7tk76m',
  // Décider Paris (Ville de Paris) 2026-12-30 : la fiche n'avait aucun lien.
  // Vrai article frenchbreaches (URL vérifiée HTTP 200, titre correspondant).
  'ville-de-paris-decider-paris-2026-12-30': 'https://frenchbreaches.com/alertes/ville-paris-piratage-decider-paris-budget-participatif-fuite-donnees-myadi1agogclbnqzdt'
};

function norm(s) {
  return String(s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '')
    .trim();
}

function fetchOfficial() {
  return new Promise((resolve, reject) => {
    const req = https.get(
      'https://haveibeenpwned.com/api/v3/breaches',
      { headers: { 'User-Agent': 'Mozilla/5.0' }, timeout: 20000 },
      (res) => {
        let data = '';
        res.on('data', (c) => (data += c));
        res.on('end', () => {
          try {
            const parsed = JSON.parse(data);
            if (!Array.isArray(parsed)) return reject(new Error('Réponse HIBP inattendue'));
            resolve(parsed);
          } catch (e) {
            reject(e);
          }
        });
      }
    );
    req.on('error', reject);
    req.on('timeout', () => { req.destroy(); reject(new Error('timeout HIBP')); });
  });
}

async function loadOfficial() {
  if (!REFRESH && fs.existsSync(CACHE)) {
    try {
      // Cache de plus de 24 h : on rafraîchit (HIBP ajoute des breaches
      // régulièrement — un cache périmé fait passer des liens légitimes
      // pour des liens « fabriqués »).
      const ageMs = Date.now() - fs.statSync(CACHE).mtimeMs;
      if (ageMs < 24 * 3600 * 1000) {
        const cached = JSON.parse(fs.readFileSync(CACHE, 'utf8'));
        if (Array.isArray(cached) && cached.length > 0) {
          console.log('Liste HIBP officielle chargée depuis le cache (' + cached.length + ' breaches, age < 24 h).');
          return cached;
        }
      }
      console.log('Cache HIBP de plus de 24 h — rafraîchissement...');
    } catch (e) { /* cache illisible -> on refetch */ }
  }
  console.log('Récupération de la liste HIBP officielle...');
  const list = await fetchOfficial();
  fs.writeFileSync(CACHE, JSON.stringify(list));
  console.log('Cache écrit : ' + list.length + ' breaches officiels.');
  return list;
}

async function main() {
  const list = await loadOfficial();
  const exact = new Set(list.map((b) => b.Name));
  const byNorm = new Map(list.map((b) => [norm(b.Name), b.Name]));

  for (const file of FILES) {
    if (!fs.existsSync(file)) continue;
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    const stats = { kept: 0, fixed: 0, cleared: 0, added: 0, other: 0, overridden: 0 };
    const examples = { fixed: [], cleared: [], added: [] };

    for (const b of data.breaches || []) {
      // Override manuel par slug : prioritaire sur toute la logique automatique
      const slugKey = String(b.slug || '');
      if (Object.prototype.hasOwnProperty.call(LIEN_OVERRIDES, slugKey)) {
        const target = LIEN_OVERRIDES[slugKey];
        if (String(b.lien || '') !== target) {
          stats.overridden++;
          if (APPLY) b.lien = target;
        } else {
          stats.kept++;
        }
        continue;
      }
      const lien = String(b.lien || '').trim();
      if (lien.includes('haveibeenpwned.com/Breach/')) {
        let slug;
        try {
          slug = decodeURIComponent(lien.split('/Breach/')[1] || '');
        } catch (e) {
          slug = lien.split('/Breach/')[1] || '';
        }
        if (exact.has(slug)) { stats.kept++; continue; }
        const real = byNorm.get(norm(slug));
        if (real) {
          stats.fixed++;
          if (examples.fixed.length < 20) examples.fixed.push(b.Name + ' : ' + slug + ' -> ' + real);
          if (APPLY) b.lien = 'https://haveibeenpwned.com/Breach/' + real;
          continue;
        }
        // Lien fabriqué : aucun breach officiel ne correspond
        stats.cleared++;
        if (examples.cleared.length < 20) examples.cleared.push('[' + (b.source || '?') + '] ' + b.Name);
        if (APPLY) b.lien = '';
      } else if (!lien) {
        const real = byNorm.get(norm(b.Name || b.Title));
        if (real) {
          stats.added++;
          if (examples.added.length < 20) examples.added.push(b.Name + ' -> ' + real);
          if (APPLY) b.lien = 'https://haveibeenpwned.com/Breach/' + real;
        }
      } else {
        stats.other++;
      }
    }

    const rel = path.relative(BASE, file);
    console.log('\n=== ' + rel);
    console.log('  conservés (exacts)      : ' + stats.kept);
    console.log('  overrides manuels       : ' + stats.overridden);
    console.log('  corrigés (vraie URL)    : ' + stats.fixed);
    console.log('  supprimés (fabriqués)   : ' + stats.cleared);
    console.log('  ajoutés (fiche sans lien): ' + stats.added);
    console.log('  autres liens (non HIBP) : ' + stats.other);
    if (examples.fixed.length) {
      console.log('  -- exemples corrigés :'); examples.fixed.forEach((e) => console.log('     ' + e));
    }
    if (examples.cleared.length) {
      console.log('  -- exemples supprimés :'); examples.cleared.forEach((e) => console.log('     ' + e));
    }
    if (examples.added.length) {
      console.log('  -- exemples ajoutés :'); examples.added.forEach((e) => console.log('     ' + e));
    }

    if (APPLY) {
      fs.writeFileSync(file, JSON.stringify(data));
      console.log('  -> fichier écrit');
    } else {
      console.log('  (dry-run, rien écrit — relancer avec --apply)');
    }
  }
}

main().catch((err) => {
  console.error('Erreur fatale:', err.message);
  process.exit(1);
});
