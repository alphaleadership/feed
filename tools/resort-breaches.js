'use strict';

const fs = require('fs');
const path = require('path');
const { NSFWDetector } = require('../nsfw-detector');

const { getBreachesDB } = require('../scripts/db');

const baseDir = process.cwd();

// Liste officielle HIBP en cache (écrite par tools/fix-fabricated-links.js).
// Sert à ne JAMAIS fabriquer de lien HIBP : on n'en pose un que si le nom
// de la fiche correspond à un breach officiel de la liste.
const HIBP_CACHE = path.join(baseDir, 'hibp-official-cache.json');
const hibpOfficialByNorm = new Map();
const normName = (s) => String(s || '').toLowerCase().normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '').trim();
if (fs.existsSync(HIBP_CACHE)) {
  try {
    const list = JSON.parse(fs.readFileSync(HIBP_CACHE, 'utf8'));
    list.forEach((b) => hibpOfficialByNorm.set(normName(b.Name), b.Name));
    console.log('Cache HIBP officiel chargé : ' + list.length + ' breaches.');
  } catch (e) {
    console.error('Cache HIBP illisible, aucun lien HIBP ne sera ajouté :', e.message);
  }
}

/**
 * Safely extract the hostname from a URL string.
 * Returns an empty string if the URL is invalid or cannot be parsed.
 */
function getHostnameFromUrl(urlString) {
  if (typeof urlString !== 'string' || urlString.trim() === '') {
    return '';
  }
  try {
    // Support both absolute and protocol-relative URLs by ensuring a scheme.
    const hasScheme = /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(urlString);
    const normalized = hasScheme ? urlString : 'https://' + urlString;
    const parsed = new URL(normalized);
    return parsed.hostname.toLowerCase();
  } catch (e) {
    return '';
  }
}

// Initialize the NSFWDetector
const nsfwDetector = new NSFWDetector(
  path.join(baseDir, '.kiro', 'specs', 'nsfw-detection-system', 'config.json'),
  path.join(baseDir, '.kiro', 'specs', 'nsfw-detection-system', 'terms.json')
);



// Fonction pour vérifier un lien HIBP de manière asynchrone
// SUPPRIMÉE : elle renvoyait l'URL fabriquée même quand l'API répondait 404.
// La validation des liens HIBP est assurée par tools/fix-fabricated-links.js
// (comparaison avec la liste officielle des breaches).

// Fonction principale asynchrone
async function processBreaches() {
  console.log('Chargement des données...');
  const dbInstance = await getBreachesDB();
  const db = dbInstance.data;

  console.log(`Nombre de fuites avant tri: ${db.breaches.length}`);

  // Trier par ancienneté: la plus vieille fuite aura l'index 0
  db.breaches.sort((a, b) => {
    const dateA = a.BreachDate ? new Date(a.BreachDate) : new Date(0);
    const dateB = b.BreachDate ? new Date(b.BreachDate) : new Date(0);
    return dateA - dateB;
  });

// Charger les domaines bloqués
  const blockedFile = path.join(baseDir, 'blocked_domains.json');
  let blockedDomains = new Map();
  if (fs.existsSync(blockedFile)) {
    try {
      const blockedDataRaw = JSON.parse(fs.readFileSync(blockedFile, 'utf-8'));
      const blockedData = Array.isArray(blockedDataRaw) ? blockedDataRaw : (blockedDataRaw.domains || []);
      blockedData.forEach(d => {
        if (d.domain) {
          blockedDomains.set(d.domain.toLowerCase(), d.notes || '');
        }
      });
      console.log(`${blockedDomains.size} domaines bloqués chargés.`);
    } catch (err) {
      console.error('Erreur lors de la lecture des domaines bloqués:', err);
    }
  }

  function getBlockedNote(domain) {
    if (!domain) return null;
    domain = domain.toLowerCase().trim();
    domain = domain.replace(/^https?:\/\//, '').split('/')[0];
    
    let parts = domain.split('.');
    while (parts.length >= 2) {
      let current = parts.join('.');
      if (blockedDomains.has(current)) {
        return blockedDomains.get(current);
      }
      parts.shift();
    }
    return null;
  }

  let i = -1;
  const invalidcategory = ["hygiène numérique", "sécurité", "cybersécurité", "cybercriminalité", "cyberguerre"];
  
  // Première passe: traiter les données de base
  db.breaches.forEach((breach) => {
    if (breach == null) {
      return;
    }
    
    // Vérification domaine bloqué
    const blockedNote = getBlockedNote(breach.Domain);
    breach.isBlocked = !!blockedNote;
    breach.blockedNote = blockedNote || null;

    // Normalisation des dates et noms
    if (!breach.BreachDate) {
      if (breach.Title && breach.Title.toLowerCase().includes("fuite du ")) {
        const parts = breach.Title.split("fuite du ");
        if (parts[1]) {
          const d = new Date(parts[1]);
          breach.BreachDate = isNaN(d.getTime()) ? '1970-01-01' : parts[1];
        }
      }
      // Repli sur la date 0 si toujours pas de date
      if (!breach.BreachDate) {
        breach.BreachDate = '1970-01-01';
      }
    }

    if (breach.Name) {
      // Décodage et nettoyage du nom
      try {
        let cleanName = decodeURI(breach.Name);
        if (cleanName.toLowerCase().includes("france")) {
          breach.Name = cleanName;
        } else {
          breach.Name = cleanName.split("fuite")[0].trim();
        }
      } catch (e) {
        // Garder le nom tel quel si erreur de décodage
      }
    }
  
    
    
    if (!breach.Name || breach.Name.trim() === '') {
      breach.Name = breach.slug || 'Unknown';
    }

    if (!breach.Title || breach.Title.trim() === '') {
      breach.Title = breach.Name;
    }

    // Détermination de la source
    if (!breach.source) {
      if (breach.path && breach.path.includes('breaches/')) {
        breach.source = 'Have I Been Pwned';
      } else if (breach.lien) {
        const host = getHostnameFromUrl(breach.lien);
        const allowedZatazHosts = ['zataz.com', 'www.zataz.com'];
        if (allowedZatazHosts.includes(host)) {
          breach.source = 'Zataz';
        } else {
          breach.source = 'Manuel';
        }
      } else {
        breach.source = 'Manuel';
      }
    }

    // Correction des liens pour les sources manuelles
    if (breach.source.toLowerCase() === 'manuel' && breach.path) {
      breach.lien = `${breach.path}`;
    }

    // Correction des liens HIBP


    if (!(breach.categories && Array.isArray(breach.categories))) {
      breach.categories = [];
    } else {
      const category = breach.categories[0] || "";
      if (!isNaN(parseInt(category))) {
        invalidcategory.push(category);
      }
      if (invalidcategory.includes(category.toLowerCase())) {
        breach.IsRetired = true;
      }
    }

    if (!breach.Description || breach.Description.trim() === '') {
      breach.Description = "Aucune description disponible pour cette fuite de données.";
    }
    breach.content = breach.Description;

    // Détection automatique NSFW basée sur la description
    if (!breach.manualNSFWOverride) { // Only run detector if not manually overridden
      breach.isNSFW = false; // Default to false
      breach.nsfwConfidence = 0; // Default confidence

      if (breach.Description || breach.Title) {
        let textToAnalyze = "";
        if (breach.Title) {
          textToAnalyze += breach.Title.replaceAll("[", "").replaceAll("]", "") + ". ";
        }
        if (breach.Description) {
          textToAnalyze += breach.Description.replaceAll("[", "").replaceAll("]", "");
        }
        
        try {
          const analysisResult = nsfwDetector.analyze(textToAnalyze);
          breach.isNSFW = analysisResult.isNSFW;
          breach.nsfwConfidence = analysisResult.confidence;
        } catch (error) {
          console.error(`Error analyzing NSFW for breach ${breach.Name || breach.slug}: ${error.message}`);
          // Continue with default isNSFW = false and confidence = 0 on error
        }
      }
    }
    

    // Ne jamais fabriquer de lien HIBP à partir du nom : on n'en pose un que
    // si le nom correspond à un breach officiel (cache hibp-official-cache.json).
    if (!Object.keys(breach).includes("lien") || breach.lien === null || String(breach.lien).includes('undefined') || String(breach.lien).trim() === '') {
      breach.lien = '';
      const officialName = hibpOfficialByNorm.get(normName(breach.Name || breach.Title));
      if (officialName) {
        breach.lien = 'https://haveibeenpwned.com/Breach/' + officialName;
      }
    }

    if (breach?.validated) {
      breach.IsRetired = false;
    }
  });

  // Filtrer et indexer
  db.breaches = db.breaches.filter(breach => !breach.IsRetired);
  
  db.breaches.forEach((breach) => {
    if (!breach.IsRetired) {
      i++;
    }
    breach.oldindex = breach.index;
    breach.index = i;
    breach.title = breach.Title;
  });

  db.lastUpdated = new Date().toISOString();

  await dbInstance.save();

  console.log('Données mises à jour avec succès!');
}

// Exécuter la fonction principale
processBreaches().catch(err => {
  console.error('Erreur fatale:', err);
  process.exit(1);
});
