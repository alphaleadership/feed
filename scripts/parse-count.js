'use strict';

// Parsing de nombres de victimes au format FR, partagé entre tous les scrapers.
// Gère : "10 000 à 46 000 transactions", "2.7 millions de...", "433 490 contacts",
// "6 % des utilisateurs" (ignoré), "1.7 To de données" (ignoré), années seules (ignorées).

// Parse un nombre au format FR : espaces/insécables = séparateurs de milliers,
// virgule ou point = décimale. "433.490" (3 chiffres après le point) = 433490.
function parseNumber(s) {
    if (!s) return null;
    let str = String(s).replace(/[\s ]/g, '').replace(',', '.');
    const m = str.match(/^(\d+)\.(\d{3})$/);
    if (m && m[1].length >= 1) str = m[1] + m[2];
    const n = parseFloat(str);
    if (isNaN(n)) return null;
    return Math.round(n);
}

// Parse un texte libre et retourne un nombre de victimes ou null.
function parseVictimCount(text) {
    if (!text) return null;
    let t = String(text).replace(/ /g, ' ').trim().toLowerCase();
    // Supprimer les dates (évite "2026-12-29" -> 2026)
    t = t.replace(/\d{4}-\d{1,2}-\d{1,2}/g, ' ').replace(/\d{1,2}\/\d{1,2}\/\d{2,4}/g, ' ');

    // Ignorer les pourcentages seuls
    if (/^\d+(\.\d+)?\s*%/.test(t)) return null;
    // Ignorer "nombre inconnu" sans vrai nombre
    if (/inconnu/.test(t) && !/\d{4,}/.test(t)) return null;

    const hasMillion = /millions?|milliards?/.test(t);
    const mult = /milliards?/.test(t) ? 1e9 : (hasMillion ? 1e6 : 1);

    // Plage "X à Y" (éviter les années type 2005-2018) -> prendre le max (Y)
    const rangeMatch = t.match(/(\d[\d\s.,]*)\s*(?:à|-)\s*(\d[\d\s.,]*)/);
    if (rangeMatch) {
        const x = parseNumber(rangeMatch[1]);
        const y = parseNumber(rangeMatch[2]);
        const isYearRange = x >= 1900 && x <= 2100 && y >= 1900 && y <= 2100;
        // "2026 à 14h21" (année suivie d'une heure) n'est pas une plage de victimes
        const isYearToSmall = x >= 1900 && x <= 2100 && y !== null && y < 100;
        if (!isYearRange && !isYearToSmall) {
            const best = (y !== null && (x === null || y >= x)) ? y : x;
            if (best !== null) return Math.round(best * mult);
        }
    }

    // "X millions" / "X milliard(s)" : nombre directement suivi de l'unité
    const millionMatch = t.match(/(\d+(?:[.,]\d+)?)\s*(millions?|milliards?)/);
    if (millionMatch) {
        const n = parseFloat(millionMatch[1].replace(',', '.'));
        const m = /milliard/.test(millionMatch[2]) ? 1e9 : 1e6;
        return Math.round(n * m);
    }

    // Quantificateurs flous : "dizaines de milliers" -> 50000, "milliers" -> 5000, etc.
    const fuzzyMatch = t.match(/(dizaines? de milliers|centaines de milliers|millions? de|milliers|centaines|dizaines)/);
    if (fuzzyMatch) {
        const q = fuzzyMatch[1];
        if (/dizaines? de milliers/.test(q)) return 50000;
        if (/centaines de milliers/.test(q)) return 500000;
        if (/milliers/.test(q)) return 5000;
        if (/centaines/.test(q)) return 500;
        if (/dizaines/.test(q)) return 50;
    }

    // Sinon : premier nombre significatif, en ignorant les volumes de données (suivis de Go/To),
    // les jours de mois ("27 décembre") et les années seules (1900-2100)
    const monthsRe = 'janvier|février|fevrier|mars|avril|mai|juin|juillet|août|aout|septembre|octobre|novembre|décembre|decembre';
    const numMatches = [...t.matchAll(new RegExp('(\\d[\\d\\s.,]*\\d|\\d)(\\s*(?:to|go|mb|ko|gb|tb)\\b|\\s*(?:' + monthsRe + ')\\b)?', 'gi'))];
    for (const mm of numMatches) {
        if (mm[2]) continue; // suivi d'une unité de stockage ou d'un mois -> pas un nb de victimes
        const n = parseNumber(mm[1]);
        if (n === null) continue;
        if (n >= 1900 && n <= 2100) continue; // année (ex: 2026) -> jamais un nb de victimes
        if (n < 100) continue; // trop petit pour être un nb de victimes en fallback (le direct match gère les unités)
        if (n * mult > 1e9) continue; // > 1 milliard : probablement un ID ou une erreur de parsing
        return Math.round(n * mult);
    }

    return null;
}

// Mois français à exclure (évite "27 décembre" pris pour un nombre de victimes)
const MONTHS_RE = '(?:janvier|février|fevrier|mars|avril|mai|juin|juillet|août|aout|septembre|octobre|novembre|décembre|decembre)';

// Extrait le nombre de victimes d'un texte HTML/description : cherche d'abord
// un motif "N victimes/personnes/...", sinon applique parseVictimCount sur le texte brut.
function extractVictimCountFromText(text) {
    if (!text) return null;
    const clean = String(text).replace(/<[^>]+>/g, ' ')
        .replace(/\d{4}-\d{1,2}-\d{1,2}/g, ' ')
        .replace(/\d{1,2}\/\d{1,2}\/\d{2,4}/g, ' ')
        .replace(/\s+/g, ' ');
    // Motif direct : "N victimes" / "N personnes" / "N comptes" etc. (pas un mois après)
    const directRe = new RegExp('(\\d[\\d\\s .,]{1,})\\s*(?:victimes?|personnes?|comptes?|utilisateurs?|enregistrements?|fiches?|lignes|membres|clients|agents|contacts|élèves|dossiers|assurés|patients|employés|salariés)(?!\\s*' + MONTHS_RE + ')', 'i');
    const direct = clean.match(directRe);
    if (direct) {
        const n = parseNumber(direct[1]);
        if (n !== null && n > 0 && !(n >= 1900 && n <= 2100)) return n; // exclure les années
    }
    // Sinon parser général
    return parseVictimCount(clean);
}

module.exports = { parseNumber, parseVictimCount, extractVictimCountFromText };
