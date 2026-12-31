/**
 * Dédoublonne la base breaches.json avec des règles à haute précision.
 *
 * Principes de sécurité (issus de la revue du dry-run) :
 * - Jamais de fusion par inclusion de nom entre deux fiches "proper" :
 *   « Le Point (via OPPER) » et « L'Express (via OPPER) » sont des victimes
 *   DISTICTES d'un même prestataire, idem « France Travail (Dump #2/#3/KYC) »
 *   qui sont des incidents distincts. Ces cas sont préservés.
 * - Fusion uniquement si :
 *   R1 : clés normalisées égales (casse/accents/ponctuation/espaces ignorés)
 *        ET dates à moins de 90 jours ;
 *   R2 : clés égales ET même lien (URL) non vide, quelle que soit la date ;
 *   R3 (stubs uniquement) : une entrée au nom « … fuite du <date> » (généré
 *        automatiquement) s'attache à UNE SEULE fiche candidate (même jour
 *        prioritaire, sinon à moins de 90 jours, préfixe de clé compatible),
 *        choisie par jour exact puis complétude. Ne relie jamais deux fiches
 *        proper entre elles.
 *
 * Dans chaque groupe, la fiche « golden » (la plus complète) est conservée ;
 * les autres y sont fusionnées (PwnCount max, DataClasses union, description
 * la plus longue, champs manquants complétés) puis supprimées.
 *
 * Usage : node tools/dedup-breaches.js [--apply]
 * Sans --apply : dry-run, affiche les groupes sans écrire.
 */
const fs = require('fs');
const path = require('path');

const APPLY = process.argv.includes('--apply');
const FILES = [
  path.join(process.cwd(), 'source', '_data', 'breaches.json'),
  path.join(process.cwd(), 'source', 'data', 'breaches.json')
];
const DAY_MS = 24 * 3600 * 1000;
const CLOSE_MS = 90 * DAY_MS;

// Fusions manuelles explicites (revues humainement) : paires de slugs
// désignant le même incident mais que les règles automatiques ne détectent pas.
// keep = slug de la fiche conservée (son URL /fuites/?id=<slug> reste valide),
// merge = slug de la fiche absorbée puis supprimée.
const MANUAL_MERGES = [
  {
    keep: 'amendes-gouv-fr-dgfip-antai-2026-12-24',
    merge: 'agence-nationale-de-traitement-automatise-des-infractions-an-2026-12-24',
    note: 'ANTAI 2026-12-24 : même incident (fuite frenchbreaches + fiche Manuel franceinfo)',
    overrides: { Domain: 'amendes.gouv.fr', LogoPath: '' }
  },
  {
    keep: 'sport2000-2024-04-18',
    merge: 'sport-2000-2024-12-19',
    note: 'Sport 2000 : même incident confirmé par l utilisateur — on garde la fiche HIBP officielle (2024-04-18, 3,19 M comptes) et on absorbe le stub frenchbreaches (2024-12-19)'
  }
];

// Paires à ne JAMAIS fusionner (décisions humaines actées).
// La Poste Mobile : incidents DISTINCTS confirmés par l'utilisateur —
//   - la-poste-mobile-2026-10-21 : revendication NoName057(16) (2026, ~25 000 clients),
//     lien = vrai article frenchbreaches (LIEN_OVERRIDES dans fix-fabricated-links.js) ;
//   - lapostemobile-2022-07-04 : ransomware LockBit (2022, 533 886 comptes HIBP).
// Ne jamais fusionner ces deux fiches.
const MANUAL_EXCLUDE = [
  ['la-poste-mobile-2026-10-21', 'lapostemobile-2022-07-04']
];
const excludedKey = (a, b) => [String(a || ''), String(b || '')].sort().join('|');
const EXCLUDED_PAIRS = new Set(MANUAL_EXCLUDE.map(([a, b]) => excludedKey(a, b)));

// Liens corrigés manuellement (vérifiés par curl) : les liens HIBP « alternatifs »
// importés par frenchbreaches/fuitesinfos/xposedornot sont souvent fabriqués (404).
// name -> nouveau lien ('' = lien mort supprimé, aucun lien valide trouvé).
const LIEN_FIX = {
  'Star’s Music': 'https://bonjourlafuite.eu.org/img/stars-music.png', // HIBP/Star’s Music = 404
  'Bébé 9': 'https://bonjourlafuite.eu.org/img/bebe9.png',             // HIBP/Bébé 9 = 404
  'Gîtes de France': 'https://haveibeenpwned.com/Breach/GitesDeFrance', // slug réel vérifié 200
  'E-Pal': 'https://haveibeenpwned.com/Breach/EPal',                    // slug réel vérifié 200
  'KM.RU': 'https://haveibeenpwned.com/Breach/KMRU',                    // slug réel vérifié 200
  'Osmose / Résana': '',                                                // aucun slug HIBP valide (404)
  'France-Casse': 'https://bonjourlafuite.eu.org/img/france-casse.png' // HIBP/France-Casse = 404
};

const STUB_RE = /fuite du [\d\-]{6,}/i;
function isStub(name) { return STUB_RE.test(String(name || '')); }
function stripJunk(name) { return String(name || '').replace(/fuite du [\d\-]{6,}/gi, ' '); }
function norm(name) {
  return stripJunk(name)
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}
function key(name) { return norm(name).replace(/ /g, ''); }
function dayOf(b) {
  const m = String(b.BreachDate || '').match(/(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (!m) return null;
  return Date.UTC(+m[1], +m[2] - 1, +m[3]);
}
function completeness(b) {
  let s = 0;
  if (b.PwnCount > 0) s += 3;
  if (b.Description && String(b.Description).length > 50) s += 2;
  if (Array.isArray(b.DataClasses) && b.DataClasses.length) s += 1;
  if (b.Domain) s += 1;
  if (b.lien) s += 1;
  if (b.LogoPath) s += 1;
  if (!isStub(b.Name) && !/^[a-z0-9]+(?:-[a-z0-9]+){2,}$/.test(String(b.Name || ''))) s += 2;
  return s;
}

function findGroups(breaches) {
  const n = breaches.length;
  const info = breaches.map(b => ({
    key: key(b.Name || b.Title),
    day: dayOf(b),
    lien: String(b.lien || '').trim(),
    stub: isStub(b.Name)
  }));
  const parent = Array.from({ length: n }, (_, i) => i);
  const find = i => { while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; } return i; };
  const union = (i, j) => { const a = find(i), b = find(j); if (a !== b) parent[a] = b; };

  // Phase 1 : R1/R2 entre fiches PROPER uniquement (les stubs sont exclus :
  // les relier entre eux par clé égale chaînerait des incidents distincts).
  for (let i = 0; i < n; i++) {
    const A = info[i];
    if (!A.key || A.stub) continue;
    for (let j = i + 1; j < n; j++) {
      const B = info[j];
      if (!B.key || B.stub || A.key !== B.key) continue;
      const close = A.day !== null && B.day !== null && Math.abs(A.day - B.day) <= CLOSE_MS;
      const sameLien = A.lien && A.lien === B.lien;
      if (EXCLUDED_PAIRS.has(excludedKey(breaches[i].slug, breaches[j].slug))) continue;
      if (close || sameLien) union(i, j);
    }
  }

  // Phase 2 : R3 — chaque stub s'attache à AU PLUS UNE fiche proper candidate :
  // - clé strictement égale ET dates à moins de 90 jours, ou
  // - préfixe de clé compatible ET même jour exact.
  // Jour exact / clé égale prioritaires, puis complétude. Ne relie jamais deux
  // fiches proper entre elles ; un stub sans candidate reste seul.
  const stubAttach = new Map(); // index stub -> index candidat choisi
  for (let i = 0; i < n; i++) {
    if (!info[i].stub || !info[i].key) continue;
    const A = info[i];
    let best = -1, bestRank = null;
    for (let j = 0; j < n; j++) {
      if (i === j || info[j].stub || !info[j].key) continue;
      if (EXCLUDED_PAIRS.has(excludedKey(breaches[i].slug, breaches[j].slug))) continue;
      const B = info[j];
      if (A.day === null || B.day === null) continue;
      const diff = Math.abs(A.day - B.day);
      const keyEq = A.key === B.key;
      const prefix = (A.key.length >= 4 && B.key.startsWith(A.key)) ||
                     (B.key.length >= 4 && A.key.startsWith(B.key));
      let rank = null;
      if (keyEq && diff <= CLOSE_MS) rank = [0, -completeness(breaches[j]), diff];
      else if (prefix && diff === 0) rank = [1, -completeness(breaches[j]), diff];
      if (!rank) continue;
      if (!bestRank || rank[0] < bestRank[0] ||
          (rank[0] === bestRank[0] && rank[1] < bestRank[1]) ||
          (rank[0] === bestRank[0] && rank[1] === bestRank[1] && rank[2] < bestRank[2])) {
        best = j; bestRank = rank;
      }
    }
    if (best !== -1) {
      stubAttach.set(i, best);
      union(i, best);
    }
  }

  // Fusions manuelles explicites (par slugs)
  for (const m of MANUAL_MERGES) {
    const ki = breaches.findIndex(b => String(b.slug || '') === m.keep);
    const mi = breaches.findIndex(b => String(b.slug || '') === m.merge);
    if (ki !== -1 && mi !== -1 && ki !== mi) union(ki, mi);
  }

  const groups = new Map();
  for (let i = 0; i < n; i++) {
    const r = find(i);
    if (!groups.has(r)) groups.set(r, []);
    groups.get(r).push(i);
  }
  return { groups: [...groups.values()].filter(g => g.length > 1), stubAttach, info };
}

function mergeGroup(breaches, indices, forcedKeepSlug, overrides) {
  let sorted;
  if (forcedKeepSlug) {
    const ki = indices.find(i => String(breaches[i].slug || '') === forcedKeepSlug);
    sorted = ki !== undefined ? [ki, ...indices.filter(i => i !== ki)] : [...indices];
  } else {
    sorted = [...indices].sort((a, b) =>
      completeness(breaches[b]) - completeness(breaches[a]) ||
      (breaches[b].PwnCount || 0) - (breaches[a].PwnCount || 0));
  }
  const golden = breaches[sorted[0]];
  const removed = sorted.slice(1).map(i => breaches[i]);

  // Le lien de la fiche au PwnCount le plus élevé (record autoritaire type HIBP)
  // est privilégié : les liens « alternatifs » sont parfois fabriqués (404).
  let maxPwn = golden;
  for (const i of sorted) {
    if ((breaches[i].PwnCount || 0) > (maxPwn.PwnCount || 0)) maxPwn = breaches[i];
  }
  if (maxPwn !== golden && maxPwn.lien) golden.lien = maxPwn.lien;

  for (const b of removed) {
    golden.PwnCount = Math.max(golden.PwnCount || 0, b.PwnCount || 0);
    golden.DataClasses = [...new Set([...(golden.DataClasses || []), ...(b.DataClasses || [])])];
    if (b.Description && String(b.Description).length > String(golden.Description || '').length) {
      golden.Description = b.Description;
    }
    for (const f of ['Domain', 'lien', 'LogoPath', 'Title', 'path']) {
      if (!golden[f] && b[f]) golden[f] = b[f];
    }
    if (b.IsRetired === false) golden.IsRetired = false;
    golden.mergedFrom = [...new Set([...(golden.mergedFrom || []), b.source || 'inconnu'])];
  }
  if (overrides) Object.assign(golden, overrides);
  return { golden, removed };
}

for (const file of FILES) {
  if (!fs.existsSync(file)) continue;
  const data = JSON.parse(fs.readFileSync(file, 'utf8'));
  const breaches = data.breaches || [];
  const before = breaches.length;

  const { groups, stubAttach } = findGroups(breaches);
  const removeIdx = new Set();
  const rel = path.relative(process.cwd(), file);
  console.log('\n=== ' + rel + ' : ' + before + ' entrées, ' + groups.length + ' groupes de doublons');

  for (const g of groups) {
    const manual = MANUAL_MERGES.find(m => g.some(i => String(breaches[i].slug || '') === m.keep));
    const { golden, removed } = mergeGroup(breaches, g, manual ? manual.keep : null, manual ? manual.overrides : null);
    console.log('--- groupe de ' + g.length + ' -> garde « ' + golden.Name + ' » [' + golden.source + ']' + (manual ? ' (fusion manuelle : ' + manual.note + ')' : ''));
    for (const b of removed) {
      console.log('    supprimé : « ' + b.Name + ' » [' + b.source + '] PwnCount=' + (b.PwnCount || 0) + ' date=' + String(b.BreachDate).slice(0, 10));
      removeIdx.add(breaches.indexOf(b));
    }
  }
  console.log('  stubs attachés : ' + stubAttach.size);

  if (APPLY) {
    const kept = breaches.filter((b, i) => !removeIdx.has(i));
    // Correction des liens fabriqués (vérifiés manuellement par curl)
    let lienFixes = 0;
    for (const b of kept) {
      if (Object.prototype.hasOwnProperty.call(LIEN_FIX, b.Name) && b.lien !== LIEN_FIX[b.Name]) {
        b.lien = LIEN_FIX[b.Name];
        lienFixes++;
      }
    }
    let c = -1;
    kept.forEach(x => { if (!x.IsRetired) c++; x.index = c; });
    data.breaches = kept;
    data.totalBreaches = kept.length;
    fs.writeFileSync(file, JSON.stringify(data));
    console.log('  -> écrit : ' + kept.length + ' entrées (-' + removeIdx.size + '), réindexées, ' + lienFixes + ' lien(s) corrigé(s)');
  } else {
    console.log('  (dry-run : ' + removeIdx.size + ' suppressions simulées, rien écrit)');
  }
}
