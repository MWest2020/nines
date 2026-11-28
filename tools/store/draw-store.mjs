// Draws Nines' Google Play graphics into store/: the 512 x 512 icon (the launcher icon's art,
// tools/art/draw-art.mjs) and the 1024 x 500 feature graphic per language, in the game's own
// pixel style: Junior Village rendered from its Tiled map with the CC0 Kenney tiles the game uses,
// our own characters, our pixel font (src/game/ui/font.ts) and a terminal. Every pixel is drawn
// at a whole-number scale, so it stays square. Re-running this script rebuilds the same pixels.
//
//   node tools/store/draw-store.mjs            write store/icon-512.png and store/feature-graphic-{en,nl}.png
//   node tools/store/draw-store.mjs --check    exit 1 when a committed file differs from this script
//
// The phone screenshots come from the real game instead: tools/store/screenshots.py.

import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CHARACTERS, drawCharacter, drawIcons, PALETTE as P } from '../art/draw-art.mjs';
import { decodeAnyPng, encodePng } from '../art/png.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const T = 16;

// ---- images

export function image(width, height) {
  return { width, height, data: new Uint8Array(width * height * 4) };
}

function rgba(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** Paint a pixel, blending by alpha (0..255) over what is there. */
export function put(img, x, y, [r, g, b], a = 255) {
  if (x < 0 || y < 0 || x >= img.width || y >= img.height || a === 0) return;
  const i = (y * img.width + x) * 4;
  const d = img.data;
  if (a === 255) {
    d[i] = r;
    d[i + 1] = g;
    d[i + 2] = b;
    d[i + 3] = 255;
    return;
  }
  const k = a / 255;
  d[i] = Math.round(r * k + d[i] * (1 - k));
  d[i + 1] = Math.round(g * k + d[i + 1] * (1 - k));
  d[i + 2] = Math.round(b * k + d[i + 2] * (1 - k));
  d[i + 3] = 255;
}

export function rect(img, x, y, w, h, hex, a = 255) {
  const c = rgba(hex);
  for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) put(img, i, j, c, a);
}

/** Copy src (or a part of it) onto dst at (dx, dy), each source pixel a scale x scale block. */
export function blit(dst, src, dx, dy, scale = 1, sx = 0, sy = 0, sw = src.width, sh = src.height) {
  for (let y = 0; y < sh; y++) {
    for (let x = 0; x < sw; x++) {
      const i = ((sy + y) * src.width + sx + x) * 4;
      const a = src.data[i + 3];
      if (a === 0) continue;
      const c = [src.data[i], src.data[i + 1], src.data[i + 2]];
      for (let j = 0; j < scale; j++) for (let k = 0; k < scale; k++) put(dst, dx + x * scale + k, dy + y * scale + j, c, a);
    }
  }
}

const sheets = new Map();
function sheet(path) {
  if (!sheets.has(path)) sheets.set(path, decodeAnyPng(readFileSync(join(ROOT, path))));
  return sheets.get(path);
}

// ---- Junior Village from its Tiled map (the same layers and tiles the game draws)

export function renderMap(mapId, layers = ['ground', 'detail', 'props', 'above']) {
  const mapPath = join(ROOT, 'content', 'maps', `${mapId}.json`);
  const map = JSON.parse(readFileSync(mapPath, 'utf8'));
  const img = image(map.width * T, map.height * T);
  const sets = map.tilesets.map((ts) => ({ ...ts, png: sheet(join('content', 'maps', ts.image).replace(/^content\/maps\/\.\.\/\.\.\//, '')) }));
  for (const name of layers) {
    const layer = map.layers.find((l) => l.name === name);
    if (!layer) continue;
    layer.data.forEach((raw, idx) => {
      if (!raw) return;
      const flipH = (raw & 0x80000000) !== 0;
      const flipV = (raw & 0x40000000) !== 0;
      const flipD = (raw & 0x20000000) !== 0;
      const gid = raw & 0x1fffffff;
      const ts = [...sets].reverse().find((s) => gid >= s.firstgid);
      const id = gid - ts.firstgid;
      const sx = (id % ts.columns) * (T + ts.spacing);
      const sy = Math.floor(id / ts.columns) * (T + ts.spacing);
      const ox = (idx % map.width) * T;
      const oy = Math.floor(idx / map.width) * T;
      for (let y = 0; y < T; y++) {
        for (let x = 0; x < T; x++) {
          let u = x;
          let v = y;
          if (flipD) [u, v] = [v, u];
          if (flipH) u = T - 1 - u;
          if (flipV) v = T - 1 - v;
          const i = ((sy + v) * ts.png.width + sx + u) * 4;
          const d = ts.png.data;
          put(img, ox + x, oy + y, [d[i], d[i + 1], d[i + 2]], d[i + 3]);
        }
      }
    });
  }
  return img;
}

/** One 16 x 16 frame of a character sheet: column 1 (standing), row by facing. */
export function standing(spec, facing = 'down') {
  const s = drawCharacter(spec);
  const row = { down: 0, left: 1, right: 2, up: 3 }[facing];
  const f = image(T, T);
  blit(f, s, 0, 0, 1, T, row * T, T, T);
  return f;
}

// ---- our pixel font, read from src/game/ui/font.ts (the same glyphs the game draws)

export const GLYPHS = (() => {
  const src = readFileSync(join(ROOT, 'src', 'game', 'ui', 'font.ts'), 'utf8');
  const map = new Map();
  // keys are bare (A, $, _), 'quoted' (with \\ escapes) or "quoted"; values are rows of . and #
  for (const m of src.matchAll(/^\s+(?:'((?:\\.|[^'\\])+)'|"([^"]+)"|([A-Za-z0-9$_]))\s*:\s*'([.# ]+)',?$/gmu)) {
    const ch = m[1] !== undefined ? m[1].replace(/\\(.)/g, '$1') : (m[2] ?? m[3]);
    map.set(ch, m[4].split(' '));
  }
  if (map.size < 60) throw new Error(`read only ${map.size} glyphs from font.ts`);
  return map;
})();

function glyphWidth(ch) {
  const g = GLYPHS.get(ch) ?? GLYPHS.get('?');
  return Math.max(...g.map((r) => r.length));
}

export function textWidth(text, scale = 1) {
  let w = 0;
  for (const ch of text) w += glyphWidth(ch) + 1;
  return Math.max(0, w - 1) * scale;
}

/** Draw text with its top-left at (x, y); `shadow` adds a 1-pixel drop shadow (in font pixels). */
export function text(img, x, y, str, hex, scale = 1, shadow = null) {
  if (shadow) text(img, x + scale, y + scale, str, shadow, scale);
  let cx = x;
  for (const ch of str) {
    const g = GLYPHS.get(ch);
    if (!g) throw new Error(`the pixel font has no "${ch}"`);
    g.forEach((row, r) => [...row].forEach((c, i) => c === '#' && rect(img, cx + i * scale, y + r * scale, scale, scale, hex)));
    cx += (glyphWidth(ch) + 1) * scale;
  }
}

// ---- the feature graphic

export const FEATURE = { width: 1024, height: 500 };
// line 1 is the brand line, the same in both languages (Mark, 28 Nov 2026); line 2 the angle
export const TAGLINE = {
  en: ['A terminal-powered RPG', 'Keep your skills sharp.'],
  nl: ['A terminal-powered RPG', 'Houd je skills scherp.'],
};
// the part of Junior Village behind the art (in map pixels), drawn at 3x: the office, the
// Homelab Store and the road between the band's edge and the right side
const CROP = { x: 64, y: 84, scale: 3 };
const BAND = 496; // the night-blue band on the left that carries the words and the terminal

/** A terminal window in the game's colours, with a few lines of a disk-full session. */
export function terminal(img, x, y, s) {
  const lines = [
    ['$ df -h /', P.phosphor],
    ['/dev/sda1  100%  /', P.orange],
    ['$ du -sh /var/log/*', P.phosphor],
    ['9.8G  /var/log/app', P.paper],
    ['$ _', P.phosphor],
  ];
  const w = (Math.max(...lines.map(([l]) => textWidth(l))) + 10) * s;
  const h = (13 + lines.length * 10 + 2) * s;
  rect(img, x + 2 * s, y + 2 * s, w, h, P.ink); // shadow
  rect(img, x, y, w, h, P.slate);
  rect(img, x + s, y + s, w - 2 * s, 9 * s, P.shadow);
  [P.clay, P.gold, P.leaf].forEach((c, i) => rect(img, x + (4 + i * 6) * s, y + 4 * s, 3 * s, 3 * s, c));
  text(img, x + 24 * s, y + 2 * s, 'web-01', P.mist, s);
  rect(img, x + s, y + 10 * s, w - 2 * s, h - 11 * s, P.screen);
  lines.forEach(([l, c], i) => text(img, x + 5 * s, y + (13 + i * 10) * s, l, c, s));
}

export function featureGraphic(locale) {
  const img = image(FEATURE.width, FEATURE.height);
  rect(img, 0, 0, FEATURE.width, FEATURE.height, P.ink); // opaque everywhere: Play wants no alpha
  const village = renderMap('junior-village');
  // the village fills the picture
  blit(img, village, 0, 0, CROP.scale, CROP.x, CROP.y, Math.ceil(FEATURE.width / CROP.scale), Math.ceil(FEATURE.height / CROP.scale));
  // characters standing in front of the office (map tiles -> picture pixels)
  const at = (tx, ty) => [(tx * T - CROP.x) * CROP.scale, (ty * T - CROP.y) * CROP.scale];
  for (const [spec, facing, tx, ty] of [
    [CHARACTERS.ravi, 'right', 17, 13],
    [CHARACTERS.player, 'down', 19, 13],
    [CHARACTERS.femke, 'left', 21, 13],
  ]) {
    const [x, y] = at(tx, ty);
    blit(img, standing(spec, facing), x, y, CROP.scale);
  }
  // the band, with a stepped pixel edge (no gradients: pixel style)
  const px = 8;
  for (let y = 0; y < FEATURE.height; y += px) {
    const step = [0, 1, 2, 1][(y / px) % 4] * px;
    rect(img, 0, y, BAND + step, px, P.night);
    rect(img, BAND + step, y, px, px, P.ink);
  }
  // the title, the tagline and a terminal, as the game opens one
  const s = 10;
  text(img, 40, 32, 'Nines', P.gold, s, P.ink);
  const [l1, l2] = TAGLINE[locale];
  const ts = 4;
  const ty = 32 + 7 * s + 26;
  text(img, 40, ty, l1, P.paper, ts, P.ink);
  text(img, 40, ty + 10 * ts + 2, l2, P.gold, ts, P.ink);
  terminal(img, 40, 260, 3);
  return img;
}

export function storeArt() {
  const icon = drawIcons().find(([f]) => f === 'store/icon-512.png');
  if (!icon) throw new Error('tools/art/draw-art.mjs no longer draws store/icon-512.png');
  // the icon is a 32-bit PNG (Play: 32-bit PNG); the feature graphic 24-bit, no alpha (Play's rule)
  return [
    [...icon, true],
    ['store/feature-graphic-en.png', featureGraphic('en'), false],
    ['store/feature-graphic-nl.png', featureGraphic('nl'), false],
  ];
}

const sameImage = (a, b) => a.width === b.width && a.height === b.height && Buffer.from(a.data).equals(Buffer.from(b.data));

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  if (process.argv.includes('--map')) {
    // a preview of a whole map, for choosing CROP: node tools/store/draw-store.mjs --map <id> <out.png>
    const i = process.argv.indexOf('--map');
    writeFileSync(process.argv[i + 2], encodePng(renderMap(process.argv[i + 1])));
    process.exit(0);
  }
  const check = process.argv.includes('--check');
  let bad = 0;
  for (const [file, img, alpha] of storeArt()) {
    const path = join(ROOT, file);
    if (check) {
      let ok = false;
      try {
        ok = sameImage(decodeAnyPng(readFileSync(path)), img);
      } catch {
        ok = false;
      }
      if (!ok) {
        console.error(`${file} differs from tools/store/draw-store.mjs; run: node tools/store/draw-store.mjs`);
        bad++;
      }
    } else {
      writeFileSync(path, encodePng(img, { alpha }));
      console.log(`wrote ${file} (${img.width} x ${img.height})`);
    }
  }
  process.exit(bad > 0 ? 1 : 0);
}
