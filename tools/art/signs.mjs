// The sign tileset (assets/tiles/nines-signs.png): building name plates with pixel-font labels in
// English and Dutch, rack labels, a notice board and a poster. Shared by tools/art/draw-art.mjs
// (which draws it) and tools/maps/build-maps.mjs (which places it), so both agree on where every
// tile is. Labels come from content/locales (`sign.<id>.label`) and are drawn with the game's own
// pixel font (src/game/ui/glyphs.json), so a plate says exactly what the dialogue box says.
//
// Layout, 8 tiles per row:
//   0 notice board  1 poster  2..17 rack labels A1..A8, B1..B8  18..23 six more posters for the
//   streets (a café flyer, a job ad, a meetup, a CTF night, a building site, a tear-off flyer)
//   then every facade plate in English (`width` tiles each, left to right), padded to a full row,
//   then the same plates in Dutch at the same offsets. An English plate tile carries the tile
//   property `nl` with the id of its Dutch twin; WorldScene swaps them when the game speaks Dutch.

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

export const SIGNS_FILE = 'assets/tiles/nines-signs.png';
export const SIGN_COLUMNS = 8;

/** Building name plates, in the order they are drawn. The label is the locale key sign.<id>.label. */
export const FACADES = ['server-room', 'office', 'homelab-store', 'career-office', 'the-stack', 'grachtgarant', 'bakery', 'cafe-localhost', 'library',
  // Senior Metropolis (DESIGN.md, Senior Metropolis)
  'stuiverstroom', 'rackwerf', 'datacenter-mx', 'soc', 'kernel-koffie', 'conflictmarker', 'arcade', 'prompt-tower',
  // Kraakwijk (DESIGN.md, Kraakwijk)
  'lighthouse', 'hackerspace'];

/** Street posters (DESIGN.md, A livelier world), after the rack labels: art only, the words are in the locales. */
export const POSTERS = ['cafe', 'hiring', 'meetup', 'ctf', 'site', 'tearoff'];

/** Rack labels: <row><rack>, rows A and B, eight racks each (DESIGN.md, Racks and hosts). */
export const RACK_LABELS = ['A', 'B'].flatMap((row) => Array.from({ length: 8 }, (_, i) => `${row}${i + 1}`));

/** The game's pixel font, from the same data as src/game/ui/font.ts. */
export const GLYPHS = (() => {
  const data = JSON.parse(readFileSync(join(ROOT, 'src', 'game', 'ui', 'glyphs.json'), 'utf8'));
  const out = new Map();
  for (const [ch, src] of Object.entries(data)) {
    const rows = src.split(' ');
    const width = Math.max(...rows.map((r) => r.length));
    out.set(ch, { width, pixels: rows.map((r) => [...r.padEnd(width, '.')].map((c) => c === '#')) });
  }
  return out;
})();

const glyph = (ch) => {
  const g = GLYPHS.get(ch);
  if (!g) throw new Error(`the pixel font has no glyph for "${ch}"`);
  return g;
};

/** Width in pixels of a line in the pixel font (1 px between glyphs). */
export function measure(text) {
  let w = 0;
  for (const ch of text) w += glyph(ch).width + 1;
  return Math.max(0, w - 1);
}

/** Draw text with its capitals' top at (x, y); `dot(x, y)` sets one pixel. */
export function drawText(text, x, y, dot) {
  let cx = x;
  for (const ch of text) {
    const g = glyph(ch);
    g.pixels.forEach((row, r) => row.forEach((on, c) => on && dot(cx + c, y + r)));
    cx += g.width + 1;
  }
}

/** content/locales/{en,nl}.yaml: the global strings. */
export function readLocales() {
  return Object.fromEntries(['en', 'nl'].map((l) => [l, parse(readFileSync(join(ROOT, 'content', 'locales', `${l}.yaml`), 'utf8'))]));
}

/** Where everything is in the sign tileset, for these locale strings. */
export function signLayout(locales = readLocales()) {
  const label = (id, l) => {
    const s = locales[l][`sign.${id}.label`];
    if (typeof s !== 'string') throw new Error(`content/locales/${l}.yaml has no sign.${id}.label`);
    return s;
  };
  const racks = Object.fromEntries(RACK_LABELS.map((r, i) => [r, 2 + i]));
  const first = 2 + RACK_LABELS.length;
  const start = Math.ceil(first / SIGN_COLUMNS) * SIGN_COLUMNS;
  const facades = {};
  let at = 0;
  for (const id of FACADES) {
    const text = { en: label(id, 'en'), nl: label(id, 'nl') };
    // 3 px of plate each side of the text, at least two tiles
    const width = Math.max(2, Math.ceil((Math.max(measure(text.en), measure(text.nl)) + 8) / 16));
    facades[id] = { width, text, en: start + at };
    at += width;
  }
  const block = Math.ceil(at / SIGN_COLUMNS) * SIGN_COLUMNS;
  for (const f of Object.values(facades)) f.nl = f.en + block;
  const tilecount = start + 2 * block;
  // the six posters fill the rest of the rack labels' row, so the sheet keeps its size
  const posters = Object.fromEntries(POSTERS.map((p, i) => [p, first + i]));
  if (first + POSTERS.length > start) throw new Error('the posters do not fit in the row after the rack labels');
  return { board: 0, poster: 1, racks, posters, facades, tilecount, columns: SIGN_COLUMNS, rows: tilecount / SIGN_COLUMNS };
}
