// Moving progress to another device, with no server: the save as a code the player carries over
// themselves, as a .nines file, as QR codes (one screen to another camera) or as text to paste.
// This file makes the code and checks everything that comes back; src/game/ui/TransferOverlay.ts
// only shows it. Pure: no DOM, no clock, no randomness. ARCHITECTURE.md, Saves, Moving progress.
//
// The code (all in the QR "alphanumeric" alphabet, so the QR codes stay small):
//   blob  = [format 1][flags: bit 0 = deflated][CRC-32 of the save JSON, 4 bytes][body]
//   code  = 'NINES:' + base45(blob)                                   (RFC 9285)
//   parts = 'N9' + set id (4 hex) + part (2 digits) + of (2 digits) + ':' + a slice of base45(blob)
// The save JSON is serialize(game) (src/core/save.ts): the versioned save document itself. A file
// holds the code; a QR code holds one part. A receiver collects the parts of one set in any order.
// Everything that comes in is checked (size, format, checksum, version, the shape of every value)
// before it can become a save, and it is migrated forward like any stored save.
//
// The checksum finds a damaged or mixed-up code. It is not a signature: somebody who edits the
// JSON by hand and recomputes it gets their edit in. On the web that is no more than editing the
// stored save; in the Android app it is a new way to edit it (ARCHITECTURE.md, Saves, early-player
// limits). What a genuine code can never do is make a save better than its own JSON says (below,
// the early-player marker).

import { MIGRATIONS, newGame, SAVE_VERSION, serialize, type GameState, deserialize } from './save';
import type { LocaleId } from '../content/types';

export const FORMAT = 1;
/** The oldest save format a transfer code may carry. The codes exist since format 5, so an older
 *  one was never made by the game: refusing it means no import runs MIGRATIONS[4], which would
 *  make any save an early player (src/core/paywall.ts). */
export const MIN_SAVE_VERSION = 5;
export const CODE_PREFIX = 'NINES:';
/** Characters per QR code: a multiple of 3 (a base45 group). With the 11-character header that is
 *  611 alphanumeric characters, a version-13 QR code at error correction L (69 x 69 modules),
 *  which a phone camera reads easily from another screen. */
export const PART_CHARS = 600;
/** What a receiver accepts per part (room for other part sizes later). */
export const MAX_CHUNK = 1200;
export const MAX_PARTS = 30;
/** The longest code accepted (a file or pasted text), in characters. */
export const MAX_CODE = MAX_PARTS * MAX_CHUNK + CODE_PREFIX.length;
/** The most a code may unpack to: a "zip bomb" stops here. A real save is a few kilobytes. */
export const MAX_JSON = 256 * 1024;

const PART_RE = /^N9([0-9A-F]{4})(\d{2})(\d{2}):([0-9A-Z $%*+\-./:]+)$/;
const B45_RE = /^[0-9A-Z $%*+\-./:]+$/;

/** Why a code was refused; each has a message in the locale files (ui.transfer.err.<reason>).
 *  'checksum' is any damage found after a good header: broken deflate data or a CRC mismatch. */
export type TransferError = 'format' | 'checksum' | 'too_big' | 'version' | 'newer' | 'content';

export class TransferRefused extends Error {
  constructor(readonly reason: TransferError) {
    super(reason);
  }
}
const refuse = (reason: TransferError): never => {
  throw new TransferRefused(reason);
};

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

// ---------- base45 (RFC 9285) ----------

const B45 = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ $%*+-./:';

export function base45Encode(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 2) {
    if (i + 1 < bytes.length) {
      let x = bytes[i]! * 256 + bytes[i + 1]!;
      const c = x % 45;
      x = (x - c) / 45;
      const d = x % 45;
      out += B45[c]! + B45[d]! + B45[(x - d) / 45]!;
    } else {
      const x = bytes[i]!;
      out += B45[x % 45]! + B45[Math.floor(x / 45)]!;
    }
  }
  return out;
}

export function base45Decode(text: string): Uint8Array {
  const val = (ch: string): number => {
    const v = B45.indexOf(ch);
    if (v < 0) throw new Error('bad character');
    return v;
  };
  const out = new Uint8Array(Math.floor(text.length / 3) * 2 + (text.length % 3 === 2 ? 1 : 0));
  let at = 0;
  for (let i = 0; i < text.length; i += 3) {
    const rest = text.length - i;
    if (rest >= 3) {
      const x = val(text[i]!) + val(text[i + 1]!) * 45 + val(text[i + 2]!) * 2025;
      if (x > 0xffff) throw new Error('bad triple');
      out[at++] = x >> 8;
      out[at++] = x & 0xff;
    } else if (rest === 2) {
      const x = val(text[i]!) + val(text[i + 1]!) * 45;
      if (x > 0xff) throw new Error('bad pair');
      out[at++] = x;
    } else throw new Error('bad length');
  }
  return out;
}

// ---------- CRC-32 ----------

let CRC_TABLE: Uint32Array | null = null;
export function crc32(bytes: Uint8Array): number {
  if (!CRC_TABLE) {
    CRC_TABLE = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      CRC_TABLE[n] = c >>> 0;
    }
  }
  let crc = 0xffffffff;
  for (const b of bytes) crc = CRC_TABLE[(crc ^ b) & 0xff]! ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

// ---------- deflate: CompressionStream where there is one, else fflate (loaded only then) ----------

/** Tests pass `native: false` to run the fallback that browsers without the streams get. */
export interface CodecOptions {
  native?: boolean;
}

const hasStreams = (opts: CodecOptions): boolean =>
  opts.native !== false && typeof globalThis.CompressionStream === 'function' && typeof globalThis.DecompressionStream === 'function';

async function deflate(bytes: Uint8Array, opts: CodecOptions): Promise<Uint8Array> {
  if (!hasStreams(opts)) {
    const { zlibSync } = await import('fflate');
    return zlibSync(bytes, { level: 9 });
  }
  const stream = new Blob([new Uint8Array(bytes)]).stream().pipeThrough(new CompressionStream('deflate'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** Unpack, but never more than `limit` bytes: a hostile code cannot fill the memory. */
async function inflate(bytes: Uint8Array, limit: number, opts: CodecOptions): Promise<Uint8Array> {
  if (!hasStreams(opts)) {
    const { unzlibSync } = await import('fflate');
    // into a fixed buffer one byte larger than the limit: fflate stops writing at its end
    const out = unzlibSync(bytes, { out: new Uint8Array(limit + 1) });
    if (out.length > limit) refuse('too_big');
    return out;
  }
  const reader = new Blob([new Uint8Array(bytes)]).stream().pipeThrough(new DecompressionStream('deflate')).getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > limit) {
      reader.cancel().catch(() => {});
      refuse('too_big');
    }
    chunks.push(value);
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.length;
  }
  return out;
}

// ---------- making a code ----------

/** The game as base45 text (without the prefix): what the parts slice up. */
/**
 * Format 14's fields while they hold a new game's values (the world map's last town, towns visited and
 * backpack): left out of a code, so a new game's save still fits one QR code, and put back by checkSave
 * before anything is checked. Only these three, only at those values.
 */
const COMPACT: Readonly<Record<string, string>> = { lastTown: '"junior"', visited: '["junior"]', bag: '{}' };

function compact(game: GameState): GameState {
  const out: Record<string, unknown> = { ...game };
  for (const [k, v] of Object.entries(COMPACT)) if (JSON.stringify(out[k]) === v) delete out[k];
  return out as unknown as GameState;
}

async function encodeBody(game: GameState, opts: CodecOptions): Promise<string> {
  const json = new TextEncoder().encode(serialize(compact(game)));
  let flags = 0;
  let body: Uint8Array = json;
  const packed = await deflate(json, opts);
  if (packed.length < json.length) {
    flags = 1;
    body = packed;
  }
  const crc = crc32(json);
  const blob = new Uint8Array(6 + body.length);
  blob[0] = FORMAT;
  blob[1] = flags;
  blob[2] = crc >>> 24;
  blob[3] = (crc >>> 16) & 0xff;
  blob[4] = (crc >>> 8) & 0xff;
  blob[5] = crc & 0xff;
  blob.set(body, 6);
  return base45Encode(blob);
}

/** The game as one code: the content of a .nines file, or text to paste. */
export async function encodeCode(game: GameState, opts: CodecOptions = {}): Promise<string> {
  return CODE_PREFIX + (await encodeBody(game, opts));
}

/** The set id of a code: from its own bytes, so the same save always gives the same parts. */
const setId = (body: string): string => (crc32(new TextEncoder().encode(body)) & 0xffff).toString(16).toUpperCase().padStart(4, '0');

/** Base45 text as numbered QR parts. Throws TransferRefused('too_big') past MAX_PARTS. */
export function splitParts(body: string, size = PART_CHARS): string[] {
  if (size % 3 !== 0 || size < 3 || size > MAX_CHUNK) throw new Error('part size must be a multiple of 3 up to MAX_CHUNK');
  const n = Math.max(1, Math.ceil(body.length / size));
  if (n > MAX_PARTS) refuse('too_big');
  const id = setId(body);
  const parts: string[] = [];
  for (let i = 0; i < n; i++) parts.push(`N9${id}${String(i + 1).padStart(2, '0')}${String(n).padStart(2, '0')}:${body.slice(i * size, (i + 1) * size)}`);
  return parts;
}

/** The game as QR parts (one per code). */
export async function encodeParts(game: GameState, opts: CodecOptions & { size?: number } = {}): Promise<string[]> {
  return splitParts(await encodeBody(game, opts), opts.size);
}

// ---------- collecting parts ----------

export interface Part {
  id: string;
  i: number;
  n: number;
  chunk: string;
}

/** Read one part; null when the text is not a part of ours. */
export function parsePart(text: string): Part | null {
  const s = String(text ?? '').trim();
  if (s.length > MAX_CHUNK + 16) return null;
  const m = PART_RE.exec(s);
  if (!m) return null;
  const i = Number(m[2]);
  const n = Number(m[3]);
  if (n < 1 || n > MAX_PARTS || i < 1 || i > n || m[4]!.length > MAX_CHUNK) return null;
  return { id: m[1]!, i, n, chunk: m[4]! };
}

export type AddResult = 'not-ours' | 'other-set' | 'dup' | 'added' | 'complete';

export interface Collector {
  /** Add one scanned or pasted part. A part of another set is ignored ('other-set'). */
  add(text: string): AddResult;
  readonly have: number;
  readonly total: number;
  /** the part numbers still missing, 1-based */
  missing(): number[];
  /** the joined base45 text once every part is in, else null */
  text(): string | null;
  reset(): void;
}

/** Collects the parts of one set, in any order. */
export function createCollector(): Collector {
  let id: string | null = null;
  let n = 0;
  const chunks = new Map<number, string>();
  return {
    add(text) {
      const p = parsePart(text);
      if (!p) return 'not-ours';
      if (id === null) {
        id = p.id;
        n = p.n;
      } else if (p.id !== id || p.n !== n) return 'other-set';
      if (chunks.has(p.i)) return 'dup';
      chunks.set(p.i, p.chunk);
      return chunks.size === n ? 'complete' : 'added';
    },
    get have() {
      return chunks.size;
    },
    get total() {
      return n;
    },
    missing() {
      const out: number[] = [];
      for (let i = 1; i <= n; i++) if (!chunks.has(i)) out.push(i);
      return out;
    },
    text() {
      if (!n || chunks.size !== n) return null;
      let s = '';
      for (let i = 1; i <= n; i++) s += chunks.get(i)!;
      return s;
    },
    reset() {
      id = null;
      n = 0;
      chunks.clear();
    },
  };
}

/**
 * Pasted text or a file's content: one whole code ('NINES:...') gives its base45 body; one or more
 * parts (one per line, or run together) give a collector, complete or not (its missing() says
 * which parts are still needed). Throws TransferRefused: 'too_big' past MAX_CODE, 'format' for
 * anything else, also for parts of two different sets.
 */
export function readText(text: string): { body: string } | { collector: Collector } {
  const s = String(text ?? '');
  if (s.length > MAX_CODE + 64 * MAX_PARTS) refuse('too_big');
  const trimmed = s.trim();
  if (trimmed.startsWith(CODE_PREFIX)) {
    // a code wrapped over lines by a mail or chat app: line breaks are not in the alphabet
    const body = trimmed.slice(CODE_PREFIX.length).replace(/[\r\n\t]+/g, '');
    if (body.length > MAX_CODE || !B45_RE.test(body)) refuse(body.length > MAX_CODE ? 'too_big' : 'format');
    return { body };
  }
  const collector = createCollector();
  let any = false;
  for (const line of trimmed.split(/[\r\n]+/)) {
    // a part header starts a new part, also mid-line (fixed-width lookahead only)
    for (const piece of line.split(/(?=N9[0-9A-F]{4}\d{4}:)/)) {
      const p = piece.trim();
      if (!p) continue;
      const r = collector.add(p);
      if (r === 'not-ours' || r === 'other-set') refuse('format');
      any = true;
    }
  }
  if (!any) refuse('format');
  return { collector };
}

// ---------- reading a code back ----------

export interface Imported {
  /** the game, migrated to SAVE_VERSION and checked: ready to store */
  game: GameState;
  /** the save format the code carried */
  version: number;
}

/** Base45 text (a whole code without its prefix, or joined parts) back to a checked game. */
export async function decodeBody(body: string, fallbackLocale: LocaleId, opts: CodecOptions = {}): Promise<Imported> {
  if (body.length > MAX_CODE) refuse('too_big');
  let blob: Uint8Array;
  try {
    blob = base45Decode(body);
  } catch {
    return refuse('format');
  }
  if (blob.length < 7) refuse('format');
  if (blob[0] !== FORMAT) refuse('version');
  const flags = blob[1]!;
  if (flags & ~1) refuse('format');
  const want = ((blob[2]! << 24) | (blob[3]! << 16) | (blob[4]! << 8) | blob[5]!) >>> 0;
  let json = blob.subarray(6);
  if (flags & 1) {
    try {
      json = await inflate(json, MAX_JSON, opts);
    } catch (e) {
      // a well-formed header over broken deflate data: a damaged code, like a checksum mismatch
      refuse(e instanceof TransferRefused ? e.reason : 'checksum');
    }
  } else if (json.length > MAX_JSON) refuse('too_big');
  if (crc32(json) !== want) refuse('checksum');
  let doc: unknown;
  try {
    doc = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(json));
  } catch {
    return refuse('format');
  }
  return checkSave(doc, fallbackLocale);
}

/** A whole code ('NINES:...', a file's content) back to a checked game. */
export async function decodeCode(text: string, fallbackLocale: LocaleId, opts: CodecOptions = {}): Promise<Imported> {
  const r = readText(text);
  if ('body' in r) return decodeBody(r.body, fallbackLocale, opts);
  const body = r.collector.text();
  if (body === null) return refuse('format');
  return decodeBody(body, fallbackLocale, opts);
}

// ---------- checking what came in ----------

// never a name that Object.prototype already has (__proto__, constructor, toString...)
const NOT_KEYS = new Set([...Object.getOwnPropertyNames(Object.prototype), 'prototype']);
const KEY_RE = /^[A-Za-z0-9][A-Za-z0-9_.:/\-]{0,79}$/;
const MAX_STRING = 200;
const MAX_ENTRIES = 1000;
const MAX_NODES = 20000;
const MAX_NUMBER = 1e12;

/**
 * Sizes and shapes only, before anything else looks at the values: plain JSON of at most four
 * levels under the game, every key a short plain name (never __proto__ and friends), every string
 * short, every number finite and of a sane size, no more than MAX_ENTRIES per list or map and
 * MAX_NODES values in all.
 */
function checkShape(value: unknown): void {
  let nodes = 0;
  const walk = (v: unknown, depth: number): void => {
    if (++nodes > MAX_NODES) refuse('too_big');
    if (v === null || typeof v === 'boolean') return;
    if (typeof v === 'number') {
      if (!Number.isFinite(v) || Math.abs(v) > MAX_NUMBER) refuse('content');
      return;
    }
    if (typeof v === 'string') {
      if (v.length > MAX_STRING) refuse('content');
      return;
    }
    if (depth >= 4) refuse('content');
    if (Array.isArray(v)) {
      if (v.length > MAX_ENTRIES) refuse('too_big');
      for (const x of v) walk(x, depth + 1);
      return;
    }
    if (!isObj(v)) return refuse('content');
    const entries = Object.entries(v);
    if (entries.length > MAX_ENTRIES) refuse('too_big');
    for (const [k, x] of entries) {
      if (!KEY_RE.test(k) || NOT_KEYS.has(k)) refuse('content');
      walk(x, depth + 1);
    }
  };
  walk(value, 0);
}

type Kind = 'number' | 'string' | 'boolean' | 'null' | 'array' | 'object';
const kindOf = (v: unknown): Kind => (v === null ? 'null' : Array.isArray(v) ? 'array' : (typeof v as Kind));

/** Fields that are null in a new game and an object once filled in: the intro's answers (core/intro.ts),
 *  checked and cleaned by deserialize like any stored save. */
const NULL_OR_OBJECT = new Set(['profile']);

/**
 * Every field a new game has must be there, with the same kind of value (a field that is null in
 * a new game, the career path, may also be a string; the intro's answers an object). Fields of nested objects with fixed keys
 * (the player's position, ...) are checked the same way, one level down. Unknown fields are
 * dropped later by deserialize.
 */
function checkFields(game: Record<string, unknown>, template: Record<string, unknown>, depth = 0): void {
  for (const [key, want] of Object.entries(template)) {
    if (!(key in game)) refuse('content');
    const got = game[key];
    const kw = kindOf(want);
    const kg = kindOf(got);
    if (kw === 'null' ? kg !== 'null' && kg !== 'string' && !(kg === 'object' && NULL_OR_OBJECT.has(key)) : kg !== kw) refuse('content');
    if (kw === 'object' && depth < 2 && Object.keys(want as object).length > 0) checkFields(got as Record<string, unknown>, want as Record<string, unknown>, depth + 1);
  }
}

/**
 * A parsed save document from a code to a game that may be stored: the right format, a version
 * this game knows and may import (MIN_SAVE_VERSION up to SAVE_VERSION; newer means "update the
 * game"), sane sizes, migrated forward with MIGRATIONS, every field of the right kind, then
 * deserialize's repairs (src/core/save.ts) as for any stored save.
 *
 * The early-player marker stays the save's own: a code carries format 5 or newer, so no import
 * runs MIGRATIONS[4], and deserialize keeps `earlyPlayer` only when the save says `true`. Nothing
 * of the receiving device's save is mixed in.
 */
export function checkSave(doc: unknown, fallbackLocale: LocaleId): Imported {
  if (!isObj(doc) || doc['format'] !== 'nines-save') return refuse('content');
  const version = doc['version'];
  if (typeof version !== 'number' || !Number.isInteger(version)) return refuse('content');
  if (version > SAVE_VERSION) refuse('newer');
  if (version < MIN_SAVE_VERSION) refuse('version');
  let game = doc['game'];
  if (!isObj(game)) return refuse('content');
  checkShape(game);
  // a code leaves out format 14's fields at a new game's values (compact): put them back first, so every
  // later migration sees a whole format-14 game
  if (version >= 14) for (const [k, v] of Object.entries(COMPACT)) if (!(k in (game as object))) game = { ...(game as object), [k]: JSON.parse(v) as unknown };
  for (let v = version; v < SAVE_VERSION; v++) {
    const step = MIGRATIONS[v];
    if (!step) return refuse('version');
    game = step(game as Record<string, unknown>);
  }
  checkFields(game as Record<string, unknown>, newGame(fallbackLocale) as unknown as Record<string, unknown>);
  const out = deserialize(JSON.stringify({ format: 'nines-save', version: SAVE_VERSION, game }), fallbackLocale);
  if (out.kind !== 'ok') return refuse('content');
  return { game: out.game, version };
}

// ---------- what the confirmation shows ----------

export interface SaveSummary {
  questsDone: number;
  money: number;
  xp: number;
}

export function summarize(game: GameState): SaveSummary {
  return {
    questsDone: Object.values(game.quests).filter((s) => s === 'done').length,
    money: Math.round(game.money),
    xp: Object.values(game.xp).reduce((a, b) => a + (Number.isFinite(b) ? b : 0), 0),
  };
}

/** Whether a game has progress worth a warning before it is replaced. */
export function hasProgress(game: GameState): boolean {
  return Object.keys(game.quests).length > 0 || game.money > 0 || game.items.length > 0 || Object.keys(game.xp).length > 0;
}
