/**
 * Source unique de verite pour les slugs canoniques `<nom-slugifie>-<AAAA-MM-JJ>`.
 *
 * Utilise par :
 *   - tools/ensure-slugs.js        (recalcul en fin de build, dry-run / --apply)
 *   - add-breach.js                (creation manuelle d'une fiche)
 *   - import-remote-breaches.js    (import des sources distantes)
 *   - tools/import.js              (import de fichiers front-matter)
 *   - index.js                     (ajout des nouveaux breaches HIBP)
 *
 * Ainsi le slug est date DES LA CREATION de la fiche, plus seulement en fin de build.
 * La logique de slugify/normDate/canonicalSlug doit rester IDENTIQUE a celle
 * historiquement utilisee par tools/ensure-slugs.js pour ne changer aucun slug existant.
 */
'use strict';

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
  // gray-matter / js-yaml peuvent fournir un objet Date : on le convertit en ISO
  // (sans effet sur les chaines deja presentent dans breaches.json).
  if (s instanceof Date && !isNaN(s)) s = s.toISOString();
  const m = String(s || '').match(/(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (!m) return null;
  return m[1] + '-' + String(+m[2]).padStart(2, '0') + '-' + String(+m[3]).padStart(2, '0');
}

/**
 * Slug canonique d'une fiche : <nom>-<AAAA-MM-JJ> (sans suffixe si pas de date).
 * @param {{Name?:string, Title?:string, BreachDate?:string|Date}} b
 */
function canonicalSlug(b) {
  b = b || {};
  const d = normDate(b.BreachDate);
  return slugify(b.Name || b.Title) + (d ? '-' + d : '');
}

/**
 * Retourne un slug unique en ajoutant -2, -3... en cas de collision,
 * et l'enregistre dans le set `used`.
 */
function uniqueSlug(base, used) {
  let candidate = base;
  let i = 2;
  while (used.has(candidate)) {
    candidate = base + '-' + i;
    i++;
  }
  used.add(candidate);
  return candidate;
}

module.exports = { slugify, normDate, canonicalSlug, uniqueSlug };
