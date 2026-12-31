/**
 * Genere le favicon du site : themes/freemind/source/favicon.png (64x64).
 * Çar te graphique ambre/noir : disque ambre + lettre « F » sombre.
 * Encodeur PNG pur (zlib de Node), aucune dependance.
 * Usage : node tools/make-favicon.js
 */
'use strict';
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const W = 64, H = 64;
const C = {
  bg: [0x0f, 0x0d, 0x0a],     // noir chaud
  accent: [0xf5, 0x9e, 0x0b], // ambre
  dark: [0x0f, 0x0d, 0x0a]    // lettre (meme noir que le fond)
};

const FONT_F = ['11111', '10000', '10000', '11110', '10000', '10000', '10000'];

const img = Buffer.alloc(W * H * 3);
function setPx(x, y, c) {
  if (x < 0 || y < 0 || x >= W || y >= H) return;
  const i = (y * W + x) * 3;
  img[i] = c[0]; img[i + 1] = c[1]; img[i + 2] = c[2];
}
function fillRect(x, y, w, h, c) {
  for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) setPx(i, j, c);
}
function fillCircle(cx, cy, r, c) {
  for (let y = -r; y <= r; y++) {
    for (let x = -r; x <= r; x++) {
      if (x * x + y * y <= r * r) setPx(cx + x, cy + y, c);
    }
  }
}
function drawGlyph(g, x, y, scale, c) {
  for (let row = 0; row < 7; row++) {
    for (let col = 0; col < 5; col++) {
      if (g[row][col] === '1') fillRect(x + col * scale, y + row * scale, scale, scale, c);
    }
  }
}

// Fond
fillRect(0, 0, W, H, C.bg);
// Disque ambre
fillCircle(32, 32, 27, C.accent);
// Lettre F sombre, centree (glyph 5x7 a l echelle 5 -> 25x35)
const scale = 5;
const gw = 5 * scale, gh = 7 * scale;
drawGlyph(FONT_F, Math.round(32 - gw / 2) + 1, Math.round(32 - gh / 2), scale, C.dark);

// --- Encodage PNG (meme encodeur que make-og-image.js) ---
const crcTable = (() => {
  const t = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c;
  }
  return t;
})();
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(W, 0); ihdr.writeUInt32BE(H, 4);
ihdr[8] = 8; ihdr[9] = 2; // 8 bits, RGB
const raw = Buffer.alloc(H * (1 + W * 3));
for (let y = 0; y < H; y++) {
  raw[y * (1 + W * 3)] = 0;
  img.copy(raw, y * (1 + W * 3) + 1, y * W * 3, (y + 1) * W * 3);
}
const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  chunk('IHDR', ihdr),
  chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
  chunk('IEND', Buffer.alloc(0))
]);

const out = path.join(process.cwd(), 'themes', 'freemind', 'source', 'favicon.png');
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, png);
console.log('Favicon ecrit : ' + out + ' (' + W + 'x' + H + ', ' + png.length + ' octets)');
