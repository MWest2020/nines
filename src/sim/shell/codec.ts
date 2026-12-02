// Encodings: base64 (the Lighthouse's first floor; DESIGN.md, Kraakwijk), xxd (hex) and tr (rot13 and
// friends) for the CTF board's encodings squares. Text in, text out: a file's
// content or what came through the pipe, as bytes in UTF-8.

import { abs, type Command, fail, flags, isResult, ok } from './util';

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

export function toBase64(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const [a, b, c] = [bytes[i]!, bytes[i + 1], bytes[i + 2]];
    const n = (a << 16) | ((b ?? 0) << 8) | (c ?? 0);
    out += ALPHABET[(n >> 18) & 63]! + ALPHABET[(n >> 12) & 63]! + (b === undefined ? '=' : ALPHABET[(n >> 6) & 63]!) + (c === undefined ? '=' : ALPHABET[n & 63]!);
  }
  return out;
}

/** The bytes, or null when the text is not base64 (whitespace and line breaks are skipped). */
export function fromBase64(text: string): Uint8Array | null {
  const clean = text.replace(/\s+/g, '');
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(clean) || clean.length % 4 === 1) return null;
  const body = clean.replace(/=+$/, '');
  const out: number[] = [];
  let bits = 0;
  let acc = 0;
  for (const ch of body) {
    acc = (acc << 6) | ALPHABET.indexOf(ch);
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out.push((acc >> bits) & 0xff);
    }
  }
  return Uint8Array.from(out);
}

/** What a command reads: the named file, or the pipe (lines joined, with the newline echo adds). */
function input(ctx: Parameters<Command>[0], file: string | undefined, stdin: string[] | null, cmd: string): string | { error: string } {
  if (file === undefined || file === '-') return stdin === null ? '' : stdin.map((l) => `${l}\n`).join('');
  const n = ctx.s.fs[abs(ctx, file)];
  if (!n) return { error: `${cmd}: ${file}: No such file or directory` };
  if (n.type === 'dir') return { error: `${cmd}: ${file}: Is a directory` };
  const p = abs(ctx, file);
  if (!ctx.s.opened.includes(p)) ctx.s.opened.push(p);
  return n.content ?? '';
}

/** Text to lines for the screen: the last newline ends the last line, it does not add one. */
const lines = (text: string): string[] => (text === '' ? [] : text.replace(/\n$/, '').split('\n'));

/** base64 [-d] [-w N] [file]: encode, or with -d decode. */
const base64: Command = (ctx, args, stdin) => {
  const r = flags(ctx, 'base64', args, { bool: 'di', value: 'w', long: { decode: 'bool', 'ignore-garbage': 'bool', wrap: 'value' } });
  if (isResult(r)) return r;
  const text = input(ctx, r.rest[0], stdin, 'base64');
  if (typeof text !== 'string') return fail([text.error]);
  if (r.f['d'] || r.f['decode']) {
    const bytes = fromBase64(r.f['i'] || r.f['ignore-garbage'] ? text.replace(/[^A-Za-z0-9+/=]/g, '') : text);
    if (!bytes) return fail(['base64: invalid input']);
    return ok(lines(new TextDecoder().decode(bytes)));
  }
  const wrap = Number((r.f['w'] ?? r.f['wrap'] ?? '76') as string);
  if (!Number.isInteger(wrap) || wrap < 0) return fail([`base64: invalid wrap size: '${String(r.f['w'] ?? r.f['wrap'])}'`]);
  const enc = toBase64(new TextEncoder().encode(text));
  if (enc === '') return ok([]);
  if (wrap === 0) return ok([enc]);
  const out: string[] = [];
  for (let i = 0; i < enc.length; i += wrap) out.push(enc.slice(i, i + wrap));
  return ok(out);
};

const HEX = /^[0-9a-fA-F]$/;

/** xxd [-p] [-r] [file]: a hex dump (offset, hex in pairs of bytes, the text), plain hex with -p,
 *  and with -r -p plain hex back to text. */
const xxd: Command = (ctx, args, stdin) => {
  // xxd spells its long options with one dash: -ps, -plain, -postscript, -revert
  const norm = args.map((a) => (a === '-ps' || a === '-plain' || a === '-postscript' ? '-p' : a === '-revert' ? '-r' : a));
  const r = flags(ctx, 'xxd', norm, { bool: 'pr', long: { ps: 'bool', plain: 'bool', postscript: 'bool', revert: 'bool' } });
  if (isResult(r)) return r;
  const text = input(ctx, r.rest[0], stdin, 'xxd');
  if (typeof text !== 'string') return fail([text.error.replace(/^xxd: (.*): No such file or directory$/, 'xxd: $1: No such file or directory')], 2);
  const plain = Boolean(r.f['p'] || r.f['ps'] || r.f['plain']);
  if (r.f['r'] || r.f['revert']) {
    if (!plain) return fail(['xxd: this terminal reverts plain hex only: xxd -r -p'], 1);
    const digits = [...text].filter((c) => HEX.test(c));
    const bytes: number[] = [];
    for (let i = 0; i + 1 < digits.length; i += 2) bytes.push(parseInt(digits[i]! + digits[i + 1]!, 16));
    return ok(lines(new TextDecoder().decode(Uint8Array.from(bytes))));
  }
  const bytes = new TextEncoder().encode(text);
  const hex = [...bytes].map((b) => b.toString(16).padStart(2, '0'));
  if (plain) {
    const out: string[] = [];
    for (let i = 0; i < hex.length; i += 30) out.push(hex.slice(i, i + 30).join(''));
    return ok(out);
  }
  const out: string[] = [];
  for (let off = 0; off < bytes.length; off += 16) {
    const row = hex.slice(off, off + 16);
    const groups: string[] = [];
    for (let i = 0; i < 16; i += 2) groups.push((row[i] ?? '  ') + (row[i + 1] ?? '  '));
    const shown = [...bytes.slice(off, off + 16)].map((b) => (b >= 32 && b < 127 ? String.fromCharCode(b) : '.')).join('');
    out.push(`${off.toString(16).padStart(8, '0')}: ${groups.join(' ')}  ${shown}`);
  }
  return ok(out);
};

const UPPER = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const LOWER = 'abcdefghijklmnopqrstuvwxyz';
const DIGIT = '0123456789';
const CLASSES: Record<string, string> = {
  '[:upper:]': UPPER,
  '[:lower:]': LOWER,
  '[:digit:]': DIGIT,
  '[:alpha:]': UPPER + LOWER,
  '[:alnum:]': UPPER + LOWER + DIGIT,
  '[:xdigit:]': DIGIT + 'ABCDEFabcdef',
  '[:punct:]': '!"#$%&\'()*+,-./:;<=>?@[\\]^_`{|}~',
  '[:space:]': ' \t\n\r\v\f',
};

/** A tr set: characters, ranges (a-z), classes ([:upper:]) and \n, \t, \\; a string saying what
 *  is wrong otherwise (tr's own words). */
export function trSet(spec: string): string[] | string {
  const out: string[] = [];
  let i = 0;
  while (i < spec.length) {
    const cls = Object.keys(CLASSES).find((k) => spec.startsWith(k, i));
    if (cls) {
      out.push(...CLASSES[cls]!);
      i += cls.length;
      continue;
    }
    const unknown = /^\[:([a-z]+):\]/.exec(spec.slice(i));
    if (unknown) return `tr: invalid character class '${unknown[1]}'`;
    let c = spec[i]!;
    if (c === '\\' && i + 1 < spec.length) {
      const n = spec[i + 1]!;
      c = n === 'n' ? '\n' : n === 't' ? '\t' : n;
      i += 2;
    } else i++;
    if (spec[i] === '-' && i + 1 < spec.length) {
      const end = spec[i + 1]!;
      const a = c.charCodeAt(0);
      const b = end.charCodeAt(0);
      if (b < a) return `tr: range-endpoints of '${c}-${end}' are in reverse collating sequence order`;
      if (b - a > 1000) return `tr: range '${c}-${end}' is too wide for this terminal`;
      for (let k = a; k <= b; k++) out.push(String.fromCharCode(k));
      i += 2;
    } else out.push(c);
  }
  return out;
}

/** tr SET1 SET2 | tr -d SET1: translate or delete characters of what comes through the pipe
 *  (rot13 is tr 'A-Za-z' 'N-ZA-Mn-za-m'). */
const tr: Command = (ctx, args, stdin) => {
  const r = flags(ctx, 'tr', args, { bool: 'ds', long: { delete: 'bool', 'squeeze-repeats': 'bool' } });
  if (isResult(r)) return r;
  const del = Boolean(r.f['d'] || r.f['delete']);
  const squeezeOnly = Boolean(r.f['s'] || r.f['squeeze-repeats']) && !del && r.rest.length === 1;
  if (r.rest.length === 0 || (!del && !squeezeOnly && r.rest.length < 2)) return fail(["tr: missing operand", "Try 'tr --help' for more information."]);
  if (r.rest.length > (del || squeezeOnly ? 1 : 2)) return fail([`tr: extra operand '${r.rest[del ? 1 : 2]}'`, "Try 'tr --help' for more information."]);
  const from = trSet(r.rest[0]!);
  const to = del ? [] : squeezeOnly ? from : trSet(r.rest[1]!);
  if (typeof from === 'string') return fail([from]);
  if (typeof to === 'string') return fail([to]);
  const text = stdin === null ? '' : stdin.map((l) => `${l}\n`).join('');
  const map = new Map<string, string>();
  from.forEach((c, i) => {
    if (!map.has(c)) map.set(c, to[Math.min(i, to.length - 1)] ?? '');
  });
  let out = '';
  for (const c of text) {
    if (del) {
      if (!map.has(c)) out += c;
    } else out += map.has(c) ? map.get(c)! : c;
  }
  if (r.f['s'] || r.f['squeeze-repeats']) {
    const squeeze = new Set(del ? [] : to);
    out = [...out].filter((c, i, all) => !(i > 0 && all[i - 1] === c && squeeze.has(c))).join('');
  }
  return ok(lines(out));
};

export const CODEC_COMMANDS: Record<string, Command> = { base64, xxd, tr };
