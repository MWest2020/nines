// Encodings: base64 (the Lighthouse's first floor; DESIGN.md, Kraakwijk). Text in, text out: a file's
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

export const CODEC_COMMANDS: Record<string, Command> = { base64 };
