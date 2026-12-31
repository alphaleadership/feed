const fs = require('fs');

const data = fs.readFileSync('data.txt', 'utf8');
const lines = data.split('\n').filter(line => line.trim() !== '');

const seenSlugs = new Set();
const duplicateSlugs = [];

for (const line of lines) {
    const parts = line.split(':');
    if (parts.length < 2) continue;
    
    const slug = parts.slice(1).join(':').trim(); // Gère les cas où il y a plusieurs ":"
    
    if (slug === 'undefined' || slug === '') continue;

    if (seenSlugs.has(slug)) {
        duplicateSlugs.push(slug);
    } else {
        seenSlugs.add(slug);
    }
}

// SECURITE : ne PLUS ecrire dans slugs-a-supprimer.txt (faux positifs possibles).
// Analyse affichee uniquement.
if (duplicateSlugs.length > 0) {
    const result = duplicateSlugs.filter(s=>!s.includes('france'));
    console.log(`${result.length} slug(s) en double (NON ajoutes a la liste — verification manuelle requise) :`);
    console.log('Doublons trouvés:', result);
} else {
    console.log('Aucun doublon trouvé.');
}
