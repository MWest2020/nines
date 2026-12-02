// Encodings: base64 (the Lighthouse's floor 1; DESIGN.md, Kraakwijk) and xxd (hex) for the CTF board's
// encodings squares; rot13 is tr's (src/sim/shell/text.ts). Text in, text out: a file's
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

export const CODEC_COMMANDS: Record<string, Command> = { base64, xxd };
