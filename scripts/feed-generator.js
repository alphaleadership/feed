/* global hexo */
'use strict';

// Générateur Atom personnalisé — lit directement source/_data/breaches.json
// pour être robuste au pipeline CI (indépendant de locals.data).

const fs = require('fs');
const path = require('path');

function escapeXml(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function loadBreaches(hexo) {
  const file = path.join(hexo.base_dir, 'source', '_data', 'breaches.json');
  try {
    const raw = JSON.parse(fs.readFileSync(file, 'utf-8'));
    const breaches = (raw.breaches || [])
      .filter(b => !b.IsRetired)
      .filter(b => !b.Name || !b.Name.toLowerCase().includes('cve'));
    return { breaches, lastUpdated: raw.lastUpdated || null };
  } catch (e) {
    hexo.log.warn('feed-generator: impossible de lire breaches.json', e.message);
    return { breaches: [], lastUpdated: null };
  }
}

function generateAtom(hexo) {
  const { breaches, lastUpdated } = loadBreaches(hexo);
  const config = hexo.config;
  const baseUrl = (config.url || '').replace(/\/$/, '') + '/';

  breaches.sort((a, b) => new Date(b.AddedDate || b.BreachDate) - new Date(a.AddedDate || a.BreachDate));

  const updated = lastUpdated ? new Date(lastUpdated).toISOString() : new Date().toISOString();

  const entries = breaches.map(b => {
    const title = escapeXml(b.Title || b.Name || 'Fuite de données');
    const id = baseUrl + 'fuites?id=' + (b.index != null ? b.index : encodeURIComponent(b.slug || b.Name || ''));
    const link = id;
    const published = b.BreachDate ? new Date(b.BreachDate).toISOString() : new Date(b.AddedDate).toISOString();
    const modified = b.ModifiedDate ? new Date(b.ModifiedDate).toISOString() : published;
    const summary = escapeXml((b.Description || b.resume || '').substring(0, 300));
    const content = escapeXml(b.Description || b.resume || '');
    return `  <entry>
    <title>${title}</title>
    <id>${escapeXml(id)}</id>
    <link href="${escapeXml(link)}"/>
    <published>${published}</published>
    <updated>${modified}</updated>
    <summary>${summary}</summary>
    <content type="html">${content}</content>
    <author><name>${escapeXml(config.author || '')}</name></author>
  </entry>`;
  }).join('\n');

  return `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <title>${escapeXml(config.title || '')}</title>
  <subtitle>${escapeXml(config.subtitle || config.description || '')}</subtitle>
  <id>${escapeXml(baseUrl)}</id>
  <link href="${escapeXml(baseUrl)}" rel="alternate"/>
  <link href="${escapeXml(baseUrl + 'atom.xml')}" rel="self"/>
  <updated>${updated}</updated>
  <author><name>${escapeXml(config.author || '')}</name></author>
  <generator uri="https://hexo.io/">Hexo</generator>
${entries}
</feed>
`;
}

hexo.extend.generator.register('atom', function() {
  return {
    path: 'atom.xml',
    data: generateAtom(this)
  };
});
