// The supporter unlock as the save holds it, and the web unlock code (core/paywall.ts, DESIGN.md,
// Free first). Pure: no clock, no randomness, no storage; WebCrypto's `subtle` is passed in.
//
// The save's `unlock` (format 7) is null, 'play' (bought through Google Play Billing in the Android
// app), 'appstore' (bought through the App Store in the iOS app, #98) or a web unlock code (bought on the website, checked offline here). It travels with the save, so
// moving progress (core/transfer.ts) keeps it. It is never a way to become an early player:
// nothing here touches `earlyPlayer`. What it is worth is plainly limited (ARCHITECTURE.md, Saves):
// a code is checked against our public key, so a forged code is refused, but one genuine code can
// be shared, and 'play' is honoured as written on the web (there is no account or server to ask);
// in the app Google Play's own answer can take it back. Web-honour level, like the early-player
// marker.
//
// The code, format v1 (the issuer's FORMAT.md beside the private key, never in a repo; the same
// design as Bazibo's web code, with its own domain string and its own key, so a Bazibo code never
// opens Nines):
//   code    = "NINES1." + b64url(payload) + "." + b64url(sig)          (base64url, no padding)
//   payload = 16 bytes: [0] version 1, [1] product 1 (supporter unlock), [2..5] issued day
//             (uint32 BE, days since 1970-01-01 UTC), [6..15] 10 random bytes: the code id
//   sig     = Ed25519 over "nines-unlock-v1" || payload                 (64 bytes)
// The mail will link to worldofnines.com/play/#unlock=<code> (the fragment never reaches
// a web server's log). The issuer (Stripe -> signed code -> mail) is a later pull request in
// internetnl-cli, next to Bazibo's; until then no code exists that this key signed.

import type { GameState } from './save';

export const CODE_PREFIX = 'NINES1.';
export const PAYLOAD_BYTES = 16;
export const SIG_BYTES = 64;
const PAYLOAD_CHARS = 22; // 16 bytes in base64url without padding
const SIG_CHARS = 86; // 64 bytes
export const CODE_CHARS = CODE_PREFIX.length + PAYLOAD_CHARS + 1 + SIG_CHARS; // 116
/** The most text looked at (a code wrapped in a mail line, or its link); longer is refused. */
export const MAX_INPUT = 400;
const CODE_RE = /^NINES1\.([A-Za-z0-9_-]{22})\.([A-Za-z0-9_-]{86})$/;
/** The domain string signed before the payload: a signature for another product never fits. */
export const CONTEXT = 'nines-unlock-v1';
/** The unlock bought through Google Play, as the save writes it. */
export const PLAY_UNLOCK = 'play';
/** The unlock bought through the App Store in the iOS app (#98), as the save writes it. A game built
 *  before the iOS app repairs it to null (no unlock): only builds from this one on know it. */
export const APPSTORE_UNLOCK = 'appstore';
/** A store's unlock: which store answers for it (Google Play in the Android app, the App Store in the
 *  iOS app). Each app takes back only its own store's marker; the other is honoured as written. */
export type StoreUnlock = typeof PLAY_UNLOCK | typeof APPSTORE_UNLOCK;
const isStoreUnlock = (v: unknown): v is StoreUnlock => v === PLAY_UNLOCK || v === APPSTORE_UNLOCK;

// Replaced by vite.config.ts `define`: a test build's own public key (NINES_UNLOCK_TEST_KEY, only
// with NINES_PAYGATE set, so a production build never carries one); '' otherwise.
declare const __NINES_UNLOCK_KEY__: string | undefined;

/** The issuer's public key (raw 32 bytes, base64url). The private key never comes near this repo. */
export const UNLOCK_PUBLIC_KEY = 'koZHTaYkA56WOIELtNgP_oli-QsGaAoL8b0u61-qPsw';
/** The key codes are checked against in this build: UNLOCK_PUBLIC_KEY, unless a test build says
 *  otherwise (tools/check-dist.mjs refuses a production dist/ without UNLOCK_PUBLIC_KEY). */
export const ACTIVE_PUBLIC_KEY: string = typeof __NINES_UNLOCK_KEY__ === 'string' && __NINES_UNLOCK_KEY__ !== '' ? __NINES_UNLOCK_KEY__ : UNLOCK_PUBLIC_KEY;
/** Code ids (hex) that no longer open anything: a refund, a leaked code. */
export const REVOKED: readonly string[] = [];

// ---------- base64url, strict ----------

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

export function b64urlEncode(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const n = (bytes[i]! << 16) | ((bytes[i + 1] ?? 0) << 8) | (bytes[i + 2] ?? 0);
    out += B64[(n >> 18) & 63]! + B64[(n >> 12) & 63]!;
    if (i + 1 < bytes.length) out += B64[(n >> 6) & 63]!;
    if (i + 2 < bytes.length) out += B64[n & 63]!;
  }
  return out;
}

/** base64url without padding to exactly `bytes` bytes; null for anything else, also when the unused
 *  bits are not zero (so one code has one spelling and every changed character changes the bytes). */
export function b64urlDecode(text: string, bytes: number): Uint8Array | null {
  if (typeof text !== 'string' || text.length !== Math.ceil((bytes * 4) / 3)) return null;
  const out = new Uint8Array(bytes);
  let acc = 0;
  let bits = 0;
  let at = 0;
  for (const ch of text) {
    const v = B64.indexOf(ch);
    if (v < 0) return null;
    acc = (acc << 6) | v;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      if (at < bytes) out[at++] = (acc >> bits) & 0xff;
      acc &= (1 << bits) - 1;
    }
  }
  if (at !== bytes || acc !== 0) return null;
  return out;
}

const hex = (bytes: Uint8Array): string => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');

// ---------- parsing ----------

/**
 * The code out of what a player pasted: the bare code, or a link with `#unlock=<code>`. Spaces,
 * line breaks and zero-width characters inside are dropped (a mail may wrap the line). Null when
 * it is neither.
 */
export function extractCode(input: unknown): string | null {
  if (typeof input !== 'string' || input.length > MAX_INPUT) return null;
  const text = input.replace(/[\s​-‍⁠﻿]+/g, '');
  if (text.startsWith(CODE_PREFIX)) return text;
  const at = text.indexOf('#');
  if (/^https?:\/\//i.test(text) && at > 0) {
    const code = new URLSearchParams(text.slice(at + 1)).get('unlock');
    return typeof code === 'string' && code.startsWith(CODE_PREFIX) ? code : null;
  }
  return null;
}

export type CodeRefusal = 'format' | 'version' | 'product' | 'signature' | 'revoked' | 'unsupported';

export interface ParsedCode {
  ok: true;
  code: string;
  payload: Uint8Array;
  sig: Uint8Array;
  /** the code id, hex */
  id: string;
  /** issued, days since 1970-01-01 UTC */
  day: number;
}

/** The shape of a code, no signature yet. Never throws. */
export function parseCode(input: unknown): ParsedCode | { ok: false; reason: 'format' | 'version' | 'product' } {
  const code = extractCode(input);
  if (!code || code.length !== CODE_CHARS) return { ok: false, reason: 'format' };
  const m = CODE_RE.exec(code);
  if (!m) return { ok: false, reason: 'format' };
  const payload = b64urlDecode(m[1]!, PAYLOAD_BYTES);
  const sig = b64urlDecode(m[2]!, SIG_BYTES);
  if (!payload || !sig) return { ok: false, reason: 'format' };
  if (payload[0] !== 1) return { ok: false, reason: 'version' };
  if (payload[1] !== 1) return { ok: false, reason: 'product' };
  const day = ((payload[2]! << 24) | (payload[3]! << 16) | (payload[4]! << 8) | payload[5]!) >>> 0;
  return { ok: true, code, payload, sig, id: hex(payload.subarray(6)), day };
}

/** The bytes a code's signature covers: the domain string, then the payload. */
export function signedBytes(payload: Uint8Array): Uint8Array {
  const context = new TextEncoder().encode(CONTEXT);
  const data = new Uint8Array(context.length + payload.length);
  data.set(context);
  data.set(payload, context.length);
  return data;
}

/** The two WebCrypto calls used (globalThis.crypto.subtle in a browser and in Node), typed here so
 *  the pure core needs no DOM types. */
export interface Subtle {
  importKey(format: 'raw', keyData: Uint8Array, algorithm: { name: string }, extractable: boolean, usages: ['verify']): Promise<unknown>;
  verify(algorithm: { name: string }, key: never, signature: Uint8Array, data: Uint8Array): Promise<boolean>;
}

export interface VerifyOptions {
  publicKey?: string;
  revoked?: readonly string[];
  /** WebCrypto (the game passes globalThis.crypto.subtle; tests their own) */
  subtle?: Subtle | undefined;
}

export type Verified = { ok: true; code: string; id: string; day: number } | { ok: false; reason: CodeRefusal };

/**
 * Parse and verify a code offline: signed by our key over our domain, and not revoked.
 * 'unsupported' means this browser has no Ed25519 in WebCrypto (or no WebCrypto): the code may be
 * fine, it cannot be checked here. Never throws.
 */
export async function verifyCode(input: unknown, { publicKey = ACTIVE_PUBLIC_KEY, revoked = REVOKED, subtle }: VerifyOptions = {}): Promise<Verified> {
  const p = parseCode(input);
  if (!p.ok) return p;
  const raw = b64urlDecode(publicKey, 32);
  if (!raw) return { ok: false, reason: 'unsupported' };
  let key: unknown;
  try {
    if (!subtle?.importKey || !subtle?.verify) throw new Error('no WebCrypto');
    key = await subtle.importKey('raw', raw, { name: 'Ed25519' }, false, ['verify']);
  } catch {
    return { ok: false, reason: 'unsupported' };
  }
  let good = false;
  try {
    good = await subtle.verify({ name: 'Ed25519' }, key as never, p.sig, signedBytes(p.payload));
  } catch {
    good = false;
  }
  if (!good) return { ok: false, reason: 'signature' };
  if (new Set(revoked.map((id) => String(id).toLowerCase())).has(p.id)) return { ok: false, reason: 'revoked' };
  return { ok: true, code: p.code, id: p.id, day: p.day };
}

// ---------- the save's unlock ----------

/**
 * The save's `unlock` as loaded (core/save.ts deserialize): 'play', or a string with the shape of a
 * code; anything else (true, a number, a garbled or foreign code, an object) is repaired to null:
 * never a free pass. The signature is checked later, at start (checkStoredCode), because WebCrypto
 * is asynchronous.
 */
export function repairUnlock(value: unknown): string | null {
  if (isStoreUnlock(value)) return value;
  if (typeof value !== 'string' || !value.startsWith(CODE_PREFIX)) return null;
  const p = parseCode(value);
  return p.ok && p.code === value ? value : null;
}

/**
 * At start: a code in the save is checked against our key. A forged, garbled or revoked code is
 * taken out (unlock null); a browser that cannot check Ed25519 keeps it for a newer browser. Never
 * touches anything but `unlock`.
 */
export async function checkStoredCode<G extends Pick<GameState, 'unlock'>>(game: G, options: VerifyOptions): Promise<G> {
  if (game.unlock === null || isStoreUnlock(game.unlock)) return game;
  const r = await verifyCode(game.unlock, options);
  if (r.ok || r.reason === 'unsupported') return game;
  return { ...game, unlock: null };
}

/**
 * A store's answer about the supporter product (the app, at start, after a purchase or a restore):
 * Google Play's in the Android app ('play'), the App Store's in the iOS app ('appstore'). Owned: the
 * save gets that store's marker unless it already holds an unlock. Not owned (a refund, or a save
 * brought from another account's device): that store's own marker is taken back; the other store's
 * marker and a web code stay (this store cannot know about them). Never touches anything but `unlock`.
 */
export function applyStoreAnswer<G extends Pick<GameState, 'unlock'>>(game: G, owned: boolean, store: StoreUnlock = PLAY_UNLOCK): G {
  if (owned) return game.unlock === null ? { ...game, unlock: store } : game;
  return game.unlock === store ? { ...game, unlock: null } : game;
}
