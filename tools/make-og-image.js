/**
 * Génère l'image de partage social par défaut (Open Graph / Twitter Card) :
 * source/images/og-default.png — 1200x630 (ratio 1.91:1, optimal pour
 * summary_large_image), aux couleurs de la charte du site.
 *
 * Encodeur PNG pur (zlib de Node) + police bitmap 5x7 intégrée :
 * aucune dépendance externe. Usage : node tools/make-og-image.js
 */
'use strict';
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const W = 1200, H = 630;
const C = {
  bg: [0x0f, 0x0d, 0x0a],       // noir chaud
  grid: [0x24, 0x1d, 0x14],
  card: [0x1a, 0x16, 0x11],
  border: [0x3d, 0x31, 0x20],
  text: [0xfa, 0xf5, 0xec],      // blanc chaud
  sub: [0xbf, 0xae, 0x8e],       // gris chaud
  accent: [0xf5, 0x9e, 0x0b],    // ambre
  accent2: [0xfb, 0x92, 0x3c]    // orange (dégradé)
};

// Police bitmap 5x7 (classique), '#' = pixel allumé
const FONT = {
  'A': ['01110','10001','10001','11111','10001','10001','10001'],
  'B': ['11110','10001','10001','11110','10001','10001','11110'],
  'C': ['01110','10001','10000','10000','10000','10001','01110'],
  'D': ['11110','10001','10001','10001','10001','10001','11110'],
  'E': ['11111','10000','10000','11110','10000','10000','11111'],
  'F': ['11111','10000','10000','11110','10000','10000','10000'],
  'G': ['01110','10001','10000','10111','10001','10001','01111'],
  'H': ['10001','10001','10001','11111','10001','10001','10001'],
  'I': ['11111','00100','00100','00100','00100','00100','11111'],
  'J': ['00111','00010','00010','00010','00010','10010','01100'],
  'K': ['10001','10010','10100','11000','10100','10010','10001'],
  'L': ['10000','10000','10000','10000','10000','10000','11111'],
  'M': ['10001','11011','10101','10101','10001','10001','10001'],
  'N': ['10001','11001','10101','10011','10001','10001','10001'],
  'O': ['01110','10001','10001','10001','10001','10001','01110'],
  'P': ['11110','10001','10001','11110','10000','10000','10000'],
  'Q': ['01110','10001','10001','10001','10101','10010','01101'],
  'R': ['11110','10001','10001','11110','10100','10010','10001'],
  'S': ['01111','10000','10000','01110','00001','00001','11110'],
  'T': ['11111','00100','00100','00100','00100','00100','00100'],
  'U': ['10001','10001','10001','10001','10001','10001','01110'],
  'V': ['10001','10001','10001','10001','10001','01010','00100'],
  'W': ['10001','10001','10001','10101','10101','11011','10001'],
  'X': ['10001','10001','01010','00100','01010','10001','10001'],
  'Y': ['10001','10001','01010','00100','00100','00100','00100'],
  'Z': ['11111','00001','00010','00100','01000','10000','11111'],
  '0': ['01110','10001','10011','10101','11001','10001','01110'],
  '1': ['00100','01100','00100','00100','00100','00100','01110'],
  '2': ['01110','10001','00001','00010','00100','01000','11111'],
  '3': ['11111','00010','00100','00010','00001','10001','01110'],
  '4': ['00010','00110','01010','10010','11111','00010','00010'],
  '5': ['11111','10000','11110','00001','00001','10001','01110'],
  '6': ['00110','01000','10000','11110','10001','10001','01110'],
  '7': ['11111','00001','00010','00100','01000','01000','01000'],
  '8': ['01110','10001','10001','01110','10001','10001','01110'],
  '9': ['01110','10001','10001','01111','00001','00010','01100'],
  ' ': ['00000','00000','00000','00000','00000','00000','00000'],
  '-': ['00000','00000','00000','11111','00000','00000','00000'],
  '.': ['00000','00000','00000','00000','00000','01100','01100'],
  '/': ['00001','00010','00010','00100','01000','01000','10000'],
  ':': ['00000','01100','01100','00000','01100','01100','00000'],
  'É': ['00100','01000','11111','10000','11110','10000','11111'],
  'È': ['01000','00100','11111','10000','11110','10000','11111']
};

// Image RGB
const img = Buffer.alloc(W * H * 3);
function setPx(x, y, c) {
  if (x < 0 || y < 0 || x >= W || y >= H) return;
  const i = (y * W + x) * 3;
  img[i] = c[0]; img[i + 1] = c[1]; img[i + 2] = c[2];
}
function fillRect(x, y, w, h, c) {
  for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) setPx(i, j, c);
}
function strokeRect(x, y, w, h, c, t) {
  fillRect(x, y, w, t, c); fillRect(x, y + h - t, w, t, c);
  fillRect(x, y, t, h, c); fillRect(x + w - t, y, t, h, c);
}
function textWidth(text, scale) {
  return String(text).length * 6 * scale - scale;
}
function drawText(text, x, y, scale, c) {
  let cx = x;
  for (const ch of String(text).toUpperCase()) {
    const g = FONT[ch] || FONT[' '];
    for (let row = 0; row < 7; row++) {
      for (let col = 0; col < 5; col++) {
        if (g[row][col] === '1') fillRect(cx + col * scale, y + row * scale, scale, scale, c);
      }
    }
    cx += 6 * scale;
  }
}

// --- Fond + grille discrète ---
fillRect(0, 0, W, H, C.bg);
for (let x = 0; x < W; x += 60) fillRect(x, 0, 1, H, C.grid);
for (let y = 0; y < H; y += 60) fillRect(0, y, W, 1, C.grid);

// --- Halo décoratif (cercles concentriques approximés) ---
for (let r = 420; r > 0; r -= 6) {
  const alpha = r / 420;
  const c = [
    Math.round(C.bg[0] + (C.accent[0] - C.bg[0]) * 0.10 * alpha),
    Math.round(C.bg[1] + (C.accent[1] - C.bg[1]) * 0.10 * alpha),
    Math.round(C.bg[2] + (C.accent[2] - C.bg[2]) * 0.10 * alpha)
  ];
  const cx = 1050, cy = 60;
  for (let a = 0; a < 360; a += 2) {
    const rad = a * Math.PI / 180;
    setPx(Math.round(cx + r * Math.cos(rad)), Math.round(cy + r * Math.sin(rad)), c);
    setPx(Math.round(cx + r * Math.cos(rad)) + 1, Math.round(cy + r * Math.sin(rad)), c);
  }
}

// --- Contenu ---
const X = 80;
drawText('VEILLE CYBERSECURITE', X, 92, 4, C.accent);
drawText('FUITES DE', X, 170, 12, C.text);
drawText('DONNÉES', X, 170 + 7 * 12 + 24, 12, C.accent);
drawText('INCIDENTS - VICTIMES - SEVERITES', X, 430, 3, C.sub);
drawText('FICHES DETAILLEES - RECAPS ANNUELS', X, 430 + 7 * 3 + 14, 3, C.sub);

// --- Bas : URL + badge ---
drawText('feed-blush.vercel.app', X, 540, 3, C.sub);
const badge = 'FUITES - RECAPS - STATS';
const bw = textWidth(badge, 3) + 48;
strokeRect(W - 80 - bw, 528, bw, 56, C.border, 2);
fillRect(W - 80 - bw + 2, 530, bw - 4, 52, C.card);
drawText(badge, W - 80 - bw + 24, 528 + 17, 3, C.accent);

// --- Barre dégradée en bas ---
fillRect(0, H - 10, Math.round(W * 0.55), 10, C.accent);
fillRect(Math.round(W * 0.55), H - 10, Math.round(W * 0.25), 10, C.accent2);
fillRect(Math.round(W * 0.80), H - 10, W - Math.round(W * 0.80), 10, C.border);

// --- Encodage PNG ---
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
  raw[y * (1 + W * 3)] = 0; // filtre None
  img.copy(raw, y * (1 + W * 3) + 1, y * W * 3, (y + 1) * W * 3);
}
const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  chunk('IHDR', ihdr),
  chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
  chunk('IEND', Buffer.alloc(0))
]);

const out = path.join(process.cwd(), 'source', 'images', 'og-default.png');
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, png);
console.log('Image écrite : ' + out + ' (' + W + 'x' + H + ', ' + png.length + ' octets)');
