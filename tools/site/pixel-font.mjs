// Turns the game's own pixel font (src/game/ui/glyphs.json, glyphs as rows of . and #) into a font
// file for the website: a TrueType font wrapped as WOFF 1.0, built here with no dependency, so
// the site self-hosts its pixel font and nothing is fetched from a font CDN.
//
// Every lit pixel becomes a square; the squares of a glyph are merged into outlines by tracing
// the edges between lit and unlit cells, so the font has no seams between pixels. One font pixel
// is 128 units and the em is 1024 units (8 pixels): at a font-size of 16, 24, 32 ... CSS px each
// font pixel is a whole number of CSS pixels. Line height 10 pixels (1.25 em), as in the game.
//
//   node tools/site/pixel-font.mjs out.woff     write the font (the site build calls woff())

import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';
import { GLYPHS } from '../store/draw-store.mjs';

export const FAMILY = 'Nines Pixel';
const PX = 128;
const EM = 8 * PX;
const ASCENT = 8 * PX; // one pixel above a capital (7 rows): room for accents
const DESCENT = 2 * PX; // descenders: rows 7 and 8
const BASE_ROW = 7; // the baseline is under row 6

/** Outlines of a glyph: closed contours of [x, y] points, clockwise, in font units (y up). */
export function outlines(rows) {
  const lit = (c, r) => r >= 0 && r < rows.length && rows[r][c] === '#';
  // directed edges with the lit cell on the right (TrueType: outer contours run clockwise)
  const edges = new Map(); // "x,y" -> list of [x2, y2]
  const add = (x1, y1, x2, y2) => {
    const k = `${x1},${y1}`;
    if (!edges.has(k)) edges.set(k, []);
    edges.get(k).push([x2, y2]);
  };
  rows.forEach((row, r) => {
    [...row].forEach((ch, c) => {
      if (ch !== '#') return;
      const top = BASE_ROW - r;
      const bottom = top - 1;
      if (!lit(c - 1, r)) add(c, bottom, c, top); // left edge, upwards
      if (!lit(c, r - 1)) add(c, top, c + 1, top); // top edge, rightwards
      if (!lit(c + 1, r)) add(c + 1, top, c + 1, bottom); // right edge, downwards
      if (!lit(c, r + 1)) add(c + 1, bottom, c, bottom); // bottom edge, leftwards
    });
  });
  const contours = [];
  for (;;) {
    const startKey = [...edges.keys()].sort()[0];
    if (startKey === undefined) break;
    const pts = [];
    let key = startKey;
    let prev = null;
    for (;;) {
      const [x, y] = key.split(',').map(Number);
      const outs = edges.get(key);
      if (!outs) throw new Error(`open contour at ${key}`);
      // where two cells touch at a corner, turn the sharpest way right, so a contour never crosses
      let i = 0;
      if (outs.length > 1 && prev) {
        const dir = [x - prev[0], y - prev[1]];
        const right = [dir[1], -dir[0]];
        i = Math.max(0, outs.findIndex(([nx, ny]) => nx - x === right[0] && ny - y === right[1]));
      }
      const [next] = outs.splice(i, 1);
      if (outs.length === 0) edges.delete(key);
      pts.push([x, y]);
      prev = [x, y];
      key = `${next[0]},${next[1]}`;
      if (key === startKey) break; // the loop is closed
    }
    // drop the points in the middle of a straight run
    const n = pts.length;
    const kept = pts.filter((p, j) => {
      const a = pts[(j + n - 1) % n];
      const b = pts[(j + 1) % n];
      return (p[0] - a[0]) * (b[1] - p[1]) - (p[1] - a[1]) * (b[0] - p[0]) !== 0;
    });
    contours.push(kept.map(([x, y]) => [x * PX, y * PX]));
  }
  return contours;
}

const widthOf = (rows) => Math.max(...rows.map((r) => r.length));

// ---- binary helpers

class Buf {
  constructor() {
    this.bytes = [];
  }
  u8(v) {
    this.bytes.push(v & 255);
    return this;
  }
  u16(v) {
    return this.u8(v >> 8).u8(v);
  }
  i16(v) {
    return this.u16(v < 0 ? v + 0x10000 : v);
  }
  u32(v) {
    return this.u16((v >>> 16) & 0xffff).u16(v & 0xffff);
  }
  tag(s) {
    for (const ch of s) this.u8(ch.charCodeAt(0));
    return this;
  }
  raw(b) {
    for (const v of b) this.u8(v);
    return this;
  }
  get buffer() {
    return Buffer.from(this.bytes);
  }
}

const pad4 = (b) => (b.length % 4 === 0 ? b : Buffer.concat([b, Buffer.alloc(4 - (b.length % 4))]));

function checksum(b) {
  const p = pad4(b);
  let sum = 0;
  for (let i = 0; i < p.length; i += 4) sum = (sum + p.readUInt32BE(i)) >>> 0;
  return sum;
}

// ---- the font

/** The TrueType font as a Buffer. */
export function ttf() {
  const chars = [...GLYPHS.keys()].filter((ch) => [...ch].length === 1).sort((a, b) => a.codePointAt(0) - b.codePointAt(0));
  // glyph 0 is .notdef: a hollow box
  const notdef = ['#####', '#...#', '#...#', '#...#', '#...#', '#...#', '#####'];
  const glyphs = [{ code: null, rows: notdef }, ...chars.map((ch) => ({ code: ch.codePointAt(0), rows: GLYPHS.get(ch) }))];

  let maxPoints = 0;
  let maxContours = 0;
  let xMinAll = 0;
  let yMinAll = 0;
  let xMaxAll = 0;
  let yMaxAll = 0;
  const glyf = [];
  const metrics = [];
  for (const g of glyphs) {
    const advance = (widthOf(g.rows) + 1) * PX;
    const contours = outlines(g.rows);
    if (contours.length === 0) {
      glyf.push(Buffer.alloc(0));
      metrics.push([advance, 0]);
      continue;
    }
    const all = contours.flat();
    const xs = all.map((p) => p[0]);
    const ys = all.map((p) => p[1]);
    const [xMin, xMax, yMin, yMax] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    xMinAll = Math.min(xMinAll, xMin);
    yMinAll = Math.min(yMinAll, yMin);
    xMaxAll = Math.max(xMaxAll, xMax);
    yMaxAll = Math.max(yMaxAll, yMax);
    maxPoints = Math.max(maxPoints, all.length);
    maxContours = Math.max(maxContours, contours.length);
    const b = new Buf().i16(contours.length).i16(xMin).i16(yMin).i16(xMax).i16(yMax);
    let end = -1;
    for (const c of contours) b.u16((end += c.length));
    b.u16(0); // no instructions
    for (let i = 0; i < all.length; i++) b.u8(0x01); // on curve, full 16-bit deltas
    let last = 0;
    for (const [x] of all) b.i16(x - last), (last = x);
    last = 0;
    for (const [, y] of all) b.i16(y - last), (last = y);
    glyf.push(pad4(b.buffer));
    metrics.push([advance, xMin]);
  }
  const glyfTable = Buffer.concat(glyf);
  const loca = new Buf();
  let off = 0;
  for (const g of glyf) loca.u32(off), (off += g.length);
  loca.u32(off);

  const numGlyphs = glyphs.length;
  const advMax = Math.max(...metrics.map((m) => m[0]));
  const head = new Buf()
    .u32(0x00010000).u32(0x00010000).u32(0).u32(0x5f0f3cf5)
    .u16(0x000b).u16(EM)
    .u32(0).u32(0xe0000000).u32(0).u32(0xe0000000) // created and modified: fixed, so builds repeat
    .i16(xMinAll).i16(yMinAll).i16(xMaxAll).i16(yMaxAll)
    .u16(0).u16(8).i16(2).i16(1).i16(0);
  const hhea = new Buf()
    .u32(0x00010000).i16(ASCENT).i16(-DESCENT).i16(0).u16(advMax)
    .i16(0).i16(0).i16(xMaxAll).i16(1).i16(0).i16(0)
    .i16(0).i16(0).i16(0).i16(0).i16(0).u16(numGlyphs);
  const maxp = new Buf().u32(0x00010000).u16(numGlyphs).u16(maxPoints).u16(maxContours).u16(0).u16(0).u16(2)
    .u16(0).u16(0).u16(0).u16(0).u16(0).u16(0).u16(0).u16(0);
  const hmtx = new Buf();
  for (const [adv, lsb] of metrics) hmtx.u16(adv).i16(lsb);
  const codes = glyphs.slice(1).map((g) => g.code);
  const avg = Math.round(metrics.reduce((s, m) => s + m[0], 0) / numGlyphs);
  const os2 = new Buf()
    .u16(4).i16(avg).u16(400).u16(5).u16(0)
    .i16(5 * PX).i16(5 * PX).i16(0).i16(PX).i16(5 * PX).i16(5 * PX).i16(0).i16(4 * PX)
    .i16(PX).i16(3 * PX).i16(0)
    .raw([2, 0, 6, 9, 0, 0, 0, 0, 0, 0]) // panose: Latin text, monospaced-ish pixel
    .u32(0x00000003).u32(0).u32(0).u32(0) // Basic Latin, Latin-1 Supplement
    .tag('NINE')
    .u16(0x00c0) // REGULAR, USE_TYPO_METRICS
    .u16(Math.min(...codes)).u16(Math.min(0xffff, Math.max(...codes)))
    .i16(ASCENT).i16(-DESCENT).i16(0).u16(ASCENT).u16(DESCENT)
    .u32(0x00000001).u32(0)
    .i16(5 * PX).i16(7 * PX).u16(0).u16(32).u16(1);
  // cmap: format 4, one segment per character, then the 0xFFFF end segment
  const segs = codes.map((c, i) => [c, c, i + 1]);
  const segCount = segs.length + 1;
  const searchRange = 2 * 2 ** Math.floor(Math.log2(segCount));
  const f4 = new Buf();
  f4.u16(4).u16(16 + segCount * 8).u16(0).u16(segCount * 2).u16(searchRange).u16(Math.log2(searchRange / 2)).u16(segCount * 2 - searchRange);
  for (const [, end] of segs) f4.u16(end);
  f4.u16(0xffff).u16(0);
  for (const [start] of segs) f4.u16(start);
  f4.u16(0xffff);
  for (const [start, , gid] of segs) f4.u16((gid - start + 0x10000) & 0xffff);
  f4.u16(1);
  for (let i = 0; i < segCount; i++) f4.u16(0);
  const cmap = new Buf().u16(0).u16(2).u16(0).u16(3).u32(20).u16(3).u16(1).u32(20).raw(f4.bytes);
  const names = [
    [0, 'Drawn for Nines (github.com/MWest2020/nines), CC0 1.0'],
    [1, FAMILY],
    [2, 'Regular'],
    [3, `${FAMILY} Regular 1.0`],
    [4, FAMILY],
    [5, 'Version 1.000'],
    [6, 'NinesPixel-Regular'],
  ];
  const strings = names.map(([, s]) => Buffer.from(s, 'utf16le').swap16());
  const name = new Buf().u16(0).u16(names.length).u16(6 + names.length * 12);
  let so = 0;
  names.forEach(([id], i) => {
    name.u16(3).u16(1).u16(0x0409).u16(id).u16(strings[i].length).u16(so);
    so += strings[i].length;
  });
  for (const s of strings) name.raw(s);
  const post = new Buf().u32(0x00030000).u32(0).i16(-PX).i16(PX).u32(0).u32(0).u32(0).u32(0).u32(0);

  const tables = { 'OS/2': os2.buffer, cmap: cmap.buffer, glyf: glyfTable, head: head.buffer, hhea: hhea.buffer, hmtx: hmtx.buffer, loca: loca.buffer, maxp: maxp.buffer, name: name.buffer, post: post.buffer };
  const tags = Object.keys(tables).sort();
  const n = tags.length;
  const sr = 16 * 2 ** Math.floor(Math.log2(n));
  const dir = new Buf().u32(0x00010000).u16(n).u16(sr).u16(Math.log2(sr / 16)).u16(n * 16 - sr);
  let offset = 12 + 16 * n;
  const body = [];
  for (const t of tags) {
    const data = tables[t];
    dir.tag(t).u32(checksum(data)).u32(offset).u32(data.length);
    body.push(pad4(data));
    offset += pad4(data).length;
  }
  const font = Buffer.concat([dir.buffer, ...body]);
  // head.checkSumAdjustment
  const headOffset = font.readUInt32BE(12 + 16 * tags.indexOf('head') + 8);
  font.writeUInt32BE((0xb1b0afba - checksum(font)) >>> 0, headOffset + 8);
  return font;
}

/** The same font as WOFF 1.0 (each table zlib-compressed when that is smaller). */
export function woff(font = ttf()) {
  const n = font.readUInt16BE(4);
  const entries = [];
  for (let i = 0; i < n; i++) {
    const at = 12 + i * 16;
    const tag = font.subarray(at, at + 4).toString('latin1');
    const sum = font.readUInt32BE(at + 4);
    const off = font.readUInt32BE(at + 8);
    const len = font.readUInt32BE(at + 12);
    const orig = font.subarray(off, off + len);
    const comp = deflateSync(orig, { level: 9 });
    entries.push({ tag, sum, orig, data: comp.length < len ? comp : orig });
  }
  const headerLen = 44 + 20 * n;
  let offset = headerLen;
  const dir = new Buf();
  for (const e of entries) {
    dir.tag(e.tag).u32(offset).u32(e.data.length).u32(e.orig.length).u32(e.sum);
    offset += pad4(e.data).length;
  }
  const total = offset;
  const sfntSize = 12 + 16 * n + entries.reduce((s, e) => s + pad4(e.orig).length, 0);
  const header = new Buf().tag('wOFF').u32(0x00010000).u32(total).u16(n).u16(0).u32(sfntSize).u16(1).u16(0)
    .u32(0).u32(0).u32(0).u32(0).u32(0);
  return Buffer.concat([header.buffer, dir.buffer, ...entries.map((e) => pad4(e.data))]);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const out = process.argv[2] ?? 'nines-pixel.woff';
  writeFileSync(out, out.endsWith('.ttf') ? ttf() : woff());
  console.log(`wrote ${out}`);
}
