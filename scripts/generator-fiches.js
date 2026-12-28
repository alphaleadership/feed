'use strict';
/* global hexo */
/**
 * Générateur Hexo : une page statique par fiche de fuite, avec les meta tags
 * nécessaires aux aperçus de liens (Twitter/X, Facebook, LinkedIn…) :
 *   /fuites/<slug>/index.html
 *
 * Pourquoi : la vue détail /fuites/?id=<slug> est rendue côté client, invisible
 * pour les robots des réseaux sociaux. Ces pages statiques portent og:description
 * et twitter:description = le mini résumé (champ `resume`) de la fiche.
 *
 * Le cœur (collectRoutes/buildFicheHtml) est exporté pour être testable hors Hexo.
 */
const fs = require('fs');
const path = require('path');

function escapeHtml(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function normDate(s) {
  const m = String(s || '').match(/(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (!m) return '';
  return m[1] + '-' + String(+m[2]).padStart(2, '0') + '-' + String(+m[3]).padStart(2, '0');
}

function fmtNum(n) {
  return (n || 0).toLocaleString('fr-FR');
}

function buildFicheHtml(b, baseUrl) {
  const slug = String(b.slug || b.index);
  const name = escapeHtml(b.Title || b.Name || 'Fuite de données');
  const date = normDate(b.BreachDate);
  const resume = escapeHtml(b.resume || b.Description || 'Fuite de données recensée sur veille.');
  const pageUrl = baseUrl + '/fuites/' + encodeURIComponent(slug) + '/';
  const fullUrl = '/fuites/?id=' + encodeURIComponent(slug);
  const year = date ? date.slice(0, 4) : '';
  const title = name + (date ? ' — fuite du ' + date : '') + ' | veille';
  const ogTitle = name + (date ? ' — fuite de données (' + date + ')' : ' — fuite de données');

  const metaRows = [];
  if (b.PwnCount > 0) metaRows.push('<li><span>Victimes</span><strong>' + fmtNum(b.PwnCount) + ' comptes</strong></li>');
  if (b.SeverityLevel) metaRows.push('<li><span>Sévérité</span><strong>' + escapeHtml(b.SeverityLevel) + '</strong></li>');
  if (b.source) metaRows.push('<li><span>Source</span><strong>' + escapeHtml(b.source) + '</strong></li>');
  if (b.Domain) metaRows.push('<li><span>Domaine</span><strong>' + escapeHtml(b.Domain) + '</strong></li>');

  return `<!DOCTYPE html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<meta name="description" content="${resume}">
<link rel="canonical" href="${pageUrl}">
<meta property="og:type" content="article">
<meta property="og:site_name" content="veille">
<meta property="og:title" content="${ogTitle}">
<meta property="og:description" content="${resume}">
<meta property="og:url" content="${pageUrl}">
<meta name="twitter:card" content="summary">
<meta name="twitter:title" content="${ogTitle}">
<meta name="twitter:description" content="${resume}">
<meta name="twitter:url" content="${pageUrl}">
<style>
  :root { --bg:#0c1022; --card:#161c36; --border:#2a3358; --text:#eef2ff; --sub:#b6c2dd; --accent:#a3e635; }
  * { box-sizing: border-box; }
  body { margin:0; background:var(--bg); color:var(--text); font-family:'Inter',system-ui,-apple-system,sans-serif; }
  main { max-width: 720px; margin: 0 auto; padding: 3em 1.2em; }
  .kicker { color:var(--accent); text-transform:uppercase; letter-spacing:.08em; font-size:.8em; font-weight:600; margin:0 0 .6em; }
  h1 { font-size:1.9em; line-height:1.25; margin:0 0 .8em; }
  .resume { color:var(--sub); font-size:1.05em; line-height:1.7; background:var(--card); border:1px solid var(--border); border-radius:10px; padding:1.2em; }
  ul.meta { list-style:none; padding:0; margin:1.4em 0; display:grid; grid-template-columns:repeat(auto-fit,minmax(160px,1fr)); gap:.8em; }
  ul.meta li { background:var(--card); border:1px solid var(--border); border-radius:8px; padding:.8em 1em; display:flex; flex-direction:column; gap:.25em; }
  ul.meta span { color:var(--sub); font-size:.75em; text-transform:uppercase; letter-spacing:.05em; }
  ul.meta strong { font-size:1.05em; }
  .btn { display:inline-block; background:var(--accent); color:#0c1022; font-weight:600; text-decoration:none; padding:.8em 1.4em; border-radius:8px; margin-top:.6em; }
  .btn:hover { filter:brightness(1.1); }
  .back { margin-top:1.6em; font-size:.9em; }
  .back a { color:var(--sub); }
</style>
</head>
<body>
<main>
  <p class="kicker">Fuite de données${date ? ' · ' + date : ''}</p>
  <h1>${name}</h1>
  <p class="resume">${resume}</p>
  <ul class="meta">${metaRows.join('')}</ul>
  <a class="btn" href="${fullUrl}">Voir la fiche complète →</a>
  <p class="back">
    ${year ? '<a href="/recap/' + year + '/">Récap ' + year + '</a> · ' : ''}
    <a href="/fuites/">Toutes les fuites</a> · <a href="/recap/">Récaps annuels</a>
  </p>
</main>
</body>
</html>`;
}

function collectRoutes(breaches, baseUrl) {
  const routes = [];
  const seen = new Set();
  for (const b of breaches || []) {
    if (!b || b.IsRetired) continue;
    const slug = String(b.slug || b.index || '').trim();
    if (!slug) continue;
    const routePath = 'fuites/' + slug + '/index.html';
    if (seen.has(routePath)) continue;
    seen.add(routePath);
    routes.push({ path: routePath, data: buildFicheHtml(b, baseUrl) });
  }
  return routes;
}

if (typeof hexo !== 'undefined' && hexo.extend && hexo.extend.generator) {
  hexo.extend.generator.register('fiches-statiques', function () {
    let breaches = [];
    try {
      const dataFile = path.join(hexo.base_dir || process.cwd(), 'source', '_data', 'breaches.json');
      const data = JSON.parse(fs.readFileSync(dataFile, 'utf8'));
      breaches = data.breaches || [];
    } catch (e) {
      hexo.log.error('generator fiches-statiques: lecture breaches.json impossible: ' + e.message);
      return [];
    }
    const baseUrl = String(hexo.config.url || 'https://feed-blush.vercel.app').replace(/\/+$/, '');
    const routes = collectRoutes(breaches, baseUrl);
    hexo.log.info('generator fiches-statiques: ' + routes.length + ' pages générées.');
    return routes;
  });
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { collectRoutes, buildFicheHtml, escapeHtml, normDate };
}
