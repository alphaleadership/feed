/**
 * Genere les fichiers SEO statiques dans source/ (copies tels quels dans public/ par Hexo) :
 *   - source/sitemap.xml : toutes les pages du site (pages source + /archives/)
 *   - source/robots.txt  : autorisation complete + reference au sitemap
 *
 * Les URLs de fiches (/fuites/?id=<slug>) sont volontairement exclues :
 * ce sont des URLs a parametre, mal indexees ; les pages de fond sont prioritaire.
 *
 * Usage : node tools/generate-seo.js   (ajoute a la chaine de build)
 */
'use strict';
const fs = require('fs');
const path = require('path');
const yaml = require('js-yaml');

const BASE = process.cwd();
const config = yaml.load(fs.readFileSync(path.join(BASE, '_config.yml'), 'utf8'));
const SITE = String(config.url || 'https://feed-blush.vercel.app').replace(/\/+$/, '');

// --- Collecte des URLs a partir des pages source ---
function collectPages(dir, prefix) {
  const urls = [];
  if (!fs.existsSync(dir)) return urls;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === '_posts' || entry.name.startsWith('_') || entry.name === 'data') continue;
      urls.push(...collectPages(full, prefix + entry.name + '/'));
    } else if (entry.name.endsWith('.md')) {
      const rel = prefix + entry.name;
      if (rel === 'index.md') {
        urls.push('/');
      } else if (rel.endsWith('/index.md')) {
        urls.push('/' + rel.slice(0, -'/index.md'.length) + '/');
      } else {
        // cleanUrls : /foo.md -> /foo/ (trailingSlash)
        urls.push('/' + rel.replace(/\.md$/, '') + '/');
      }
    }
  }
  return urls;
}

const urls = new Set(collectPages(path.join(BASE, 'source'), ''));
urls.add('/archives/'); // page generee par hexo-generator-archive
const sorted = [...urls].sort();

// --- sitemap.xml ---
const xml = '<?xml version="1.0" encoding="UTF-8"?>\n'
  + '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
  + sorted.map((u) => '  <url><loc>' + SITE + u + '</loc></url>').join('\n')
  + '\n</urlset>\n';
fs.writeFileSync(path.join(BASE, 'source', 'sitemap.xml'), xml);

// --- robots.txt ---
const robots = 'User-agent: *\nAllow: /\n\nSitemap: ' + SITE + '/sitemap.xml\n';
fs.writeFileSync(path.join(BASE, 'source', 'robots.txt'), robots);

console.log('sitemap.xml : ' + sorted.length + ' URLs');
console.log('robots.txt  : OK (Sitemap: ' + SITE + '/sitemap.xml)');
