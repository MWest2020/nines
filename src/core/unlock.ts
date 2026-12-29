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
// passes as a Nines code; it opens Nines only as a Bazibo code, with the release flag baziboCode, below):
//   code    = "NINES1." + b64url(payload) + "." + b64url(sig)          (base64url, no padding)
//   payload = 16 bytes: [0] version 1, [1] product 1 (supporter unlock), [2..5] issued day
//             (uint32 BE, days since 1970-01-01 UTC), [6..15] 10 random bytes: the code id
//   sig     = Ed25519 over "nines-unlock-v1" || payload                 (64 bytes)
// The mail will link to worldofnines.com/play/#unlock=<code> (the fragment never reaches
// a web server's log). The issuer (Stripe -> signed code -> mail) is a later pull request in
// internetnl-cli, next to Bazibo's; until then no code exists that this key signed.
//
// A Bazibo code (release flag baziboCode, src/core/flags.ts; Mark's mail of 29 Dec 2026: "Nines ook op website
// en tussen bazibo unlock"): while the flag is on, the one-time Bazibo unlock that already opens Bazibo and
// Cortibo opens Nines too. It is Bazibo's code, unchanged, checked offline exactly as Cortibo checks it
// (MWest2020/zirabo public/js/klassiek/unlock-code.js, itself Bazibo's web/js/unlock-code.js):
//   code    = "BZB1." + b64url(payload) + "." + b64url(sig)
//   payload = the same 16 bytes as above: version 1, product 1 (the full version), issued day, code id
//   sig     = Ed25519 over "bazibo-unlock-v1" || payload, Bazibo's own key (BAZIBO_PUBLIC_KEY)
// Its own revocation list (BAZIBO_REVOKED, a copy of Bazibo's web/js/revoked.js, as Cortibo keeps one): a NINES1
// id never revokes a BZB1 code, nor the other way round. Nothing is sent: a BZB1 code is never counted at our
// issuer (core/activation.ts countableCode), so the flag adds no request. With the flag off a BZB1 code is not a
// code here at all ('format'), as before; one already in a save stays there but opens nothing (dormant: activeUnlock),
// so turning the flag off and on again loses no unlock.

import { BAZIBO_CODE } from './flags';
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
/** A Bazibo code (release flag baziboCode): the prefix, its length and its domain string. */
export const BAZIBO_PREFIX = 'BZB1.';
export const BAZIBO_CODE_CHARS = BAZIBO_PREFIX.length + PAYLOAD_CHARS + 1 + SIG_CHARS; // 114
const BAZIBO_RE = /^BZB1\.([A-Za-z0-9_-]{22})\.([A-Za-z0-9_-]{86})$/;
export const BAZIBO_CONTEXT = 'bazibo-unlock-v1';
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

// Replaced by vite.config.ts `define`: a test build's own Bazibo key (NINES_BAZIBO_TEST_KEY, only with
// NINES_PAYGATE set), '' otherwise.
declare const __NINES_BAZIBO_KEY__: string | undefined;

/** Bazibo's issuer key (raw 32 bytes, base64url): the same as Bazibo's and Cortibo's UNLOCK_PUBLIC_KEY. */
export const BAZIBO_PUBLIC_KEY = 'Dpnm6nFTwx1A-kFUf7IMoz4SVUF-O_biI-edjvzpP_4';
/** The Bazibo key this build checks BZB1 codes against: '' in a build without the flag (which then carries no
 *  Bazibo key, so no BZB1 code can verify), a test build's own key, or BAZIBO_PUBLIC_KEY. */
export const ACTIVE_BAZIBO_KEY: string = !BAZIBO_CODE ? '' : typeof __NINES_BAZIBO_KEY__ === 'string' && __NINES_BAZIBO_KEY__ !== '' ? __NINES_BAZIBO_KEY__ : BAZIBO_PUBLIC_KEY;
/**
 * Bazibo code ids (hex) that no longer open Nines. Keep it in step with Bazibo's list (MWest2020/bazibo
 * web/js/revoked.js) and Cortibo's copy (MWest2020/zirabo public/js/klassiek/revoked.js): a code revoked there
 * is added here in the same week, in a pull request of its own, with the date and why. Offline: it ships with
 * the game, nothing is fetched.
 */
export const BAZIBO_REVOKED: readonly string[] = Object.freeze([
  // 'a1b2c3d4e5f60718293a', // 2026-12-01: shared on a forum
]);

/** Which issuer a code is from: Nines' own (NINES1.) or Bazibo's (BZB1., release flag baziboCode). */
export type CodeFamily = 'nines' | 'bazibo';
/** The family of a string with a code's prefix (no other check). */
export const familyOf = (code: string): CodeFamily => (code.startsWith(BAZIBO_PREFIX) ? 'bazibo' : 'nines');

/**
 * The save's unlock as far as this build honours it: a BZB1 code in a build without the release flag baziboCode is
 * dormant (kept in the save, so a rollback of the flag loses nothing, but it opens nothing: null here); every other
 * value as it is. The gate, the HUD and a new code ask this, never `unlock !== null` itself.
 */
export function activeUnlock(unlock: string | null, bazibo: boolean = BAZIBO_CODE): string | null {
  return unlock !== null && !bazibo && unlock.startsWith(BAZIBO_PREFIX) ? null : unlock;
}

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
export function extractCode(input: unknown, bazibo: boolean = BAZIBO_CODE): string | null {
  if (typeof input !== 'string' || input.length > MAX_INPUT) return null;
  const text = input.replace(/[\s​-‍⁠﻿]+/g, '');
  // a Bazibo code, or bazibo.nl's mail link with #unlock=BZB1.…, only with the flag
  const isCode = (c: string): boolean => c.startsWith(CODE_PREFIX) || (bazibo && c.startsWith(BAZIBO_PREFIX));
  if (isCode(text)) return text;
  const at = text.indexOf('#');
  if (/^https?:\/\//i.test(text) && at > 0) {
    const code = new URLSearchParams(text.slice(at + 1)).get('unlock');
    if (typeof code === 'string' && isCode(code)) return code;
  }
  // bazibo.nl's older mail link, with ?unlock= (Bazibo's own verifier takes it): a BZB1 code only, NINES1 as before
  const q = text.indexOf('?');
  if (bazibo && /^https?:\/\//i.test(text) && q > 0) {
    const code = new URLSearchParams(text.slice(q + 1, at > q ? at : undefined)).get('unlock');
    if (typeof code === 'string' && code.startsWith(BAZIBO_PREFIX)) return code;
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
  /** Nines' own code or Bazibo's (only with the flag) */
  family: CodeFamily;
}

/** The shape of a code, no signature yet: a NINES1 code, and with `bazibo` (the release flag baziboCode) a
 *  BZB1 code too. Never throws. */
export function parseCode(input: unknown, bazibo: boolean = BAZIBO_CODE): ParsedCode | { ok: false; reason: 'format' | 'version' | 'product' } {
  const code = extractCode(input, bazibo);
  if (!code) return { ok: false, reason: 'format' };
  const family = familyOf(code);
  if (code.length !== (family === 'bazibo' ? BAZIBO_CODE_CHARS : CODE_CHARS)) return { ok: false, reason: 'format' };
  const m = (family === 'bazibo' ? BAZIBO_RE : CODE_RE).exec(code);
  if (!m) return { ok: false, reason: 'format' };
  const payload = b64urlDecode(m[1]!, PAYLOAD_BYTES);
  const sig = b64urlDecode(m[2]!, SIG_BYTES);
  if (!payload || !sig) return { ok: false, reason: 'format' };
  if (payload[0] !== 1) return { ok: false, reason: 'version' };
  if (payload[1] !== 1) return { ok: false, reason: 'product' };
  const day = ((payload[2]! << 24) | (payload[3]! << 16) | (payload[4]! << 8) | payload[5]!) >>> 0;
  return { ok: true, code, payload, sig, id: hex(payload.subarray(6)), day, family };
}

/** The bytes a code's signature covers: the domain string (Nines' own, or Bazibo's for a BZB1 code), then
 *  the payload. */
export function signedBytes(payload: Uint8Array, family: CodeFamily = 'nines'): Uint8Array {
  const context = new TextEncoder().encode(family === 'bazibo' ? BAZIBO_CONTEXT : CONTEXT);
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
  /** Take a Bazibo code too (the release flag baziboCode; BAZIBO_CODE unless a test says otherwise). */
  bazibo?: boolean;
  /** The key a BZB1 code is checked against (ACTIVE_BAZIBO_KEY unless a test brings its own). */
  baziboKey?: string;
  /** Bazibo code ids that no longer open anything (BAZIBO_REVOKED unless a test brings its own). */
  baziboRevoked?: readonly string[];
}

export type Verified = { ok: true; code: string; id: string; day: number } | { ok: false; reason: CodeRefusal };

/**
 * Parse and verify a code offline: signed by our key over our domain, and not revoked; with `bazibo` (the
 * release flag) a BZB1 code signed by Bazibo's key over Bazibo's domain, and not on Bazibo's revocation list.
 * 'unsupported' means this browser has no Ed25519 in WebCrypto (or no WebCrypto): the code may be
 * fine, it cannot be checked here. Never throws.
 */
export async function verifyCode(input: unknown, { publicKey = ACTIVE_PUBLIC_KEY, revoked = REVOKED, subtle, bazibo = BAZIBO_CODE, baziboKey = ACTIVE_BAZIBO_KEY, baziboRevoked = BAZIBO_REVOKED }: VerifyOptions = {}): Promise<Verified> {
  const p = parseCode(input, bazibo);
  if (!p.ok) return p;
  // each family has its own key, domain and revocation list: one never stands in for the other
  const fromBazibo = p.family === 'bazibo';
  const raw = b64urlDecode(fromBazibo ? baziboKey : publicKey, 32);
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
    good = await subtle.verify({ name: 'Ed25519' }, key as never, p.sig, signedBytes(p.payload, p.family));
  } catch {
    good = false;
  }
  if (!good) return { ok: false, reason: 'signature' };
  if (new Set((fromBazibo ? baziboRevoked : revoked).map((id) => String(id).toLowerCase())).has(p.id)) return { ok: false, reason: 'revoked' };
  return { ok: true, code: p.code, id: p.id, day: p.day };
}

// ---------- the save's unlock ----------

/**
 * The save's `unlock` as loaded (core/save.ts deserialize): 'play', or a string with the shape of a
 * code (a BZB1 code too, in every build: without the release flag baziboCode it is kept but dormant); anything else (true, a number, a garbled or foreign code, an object) is repaired to null:
 * never a free pass. The signature is checked later, at start (checkStoredCode), because WebCrypto
 * is asynchronous.
 */
export function repairUnlock(value: unknown): string | null {
  if (isStoreUnlock(value)) return value;
  if (typeof value !== 'string' || !(value.startsWith(CODE_PREFIX) || value.startsWith(BAZIBO_PREFIX))) return null;
  // a BZB1 code's shape is kept in every build: without the flag it is dormant (activeUnlock), never deleted
  const p = parseCode(value, true);
  return p.ok && p.code === value ? value : null;
}

/**
 * At start: a code in the save is checked against our key. A forged, garbled or revoked code is
 * taken out (unlock null); a browser that cannot check Ed25519 keeps it for a newer browser. Never
 * touches anything but `unlock`.
 */
export async function checkStoredCode<G extends Pick<GameState, 'unlock'>>(game: G, options: VerifyOptions): Promise<G> {
  if (game.unlock === null || isStoreUnlock(game.unlock)) return game;
  // a dormant BZB1 code (no flag in this build, so no key to check it with) is left as it is: it opens nothing
  if (activeUnlock(game.unlock, options.bazibo ?? BAZIBO_CODE) === null) return game;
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
export function applyStoreAnswer<G extends Pick<GameState, 'unlock'>>(game: G, owned: boolean, store: StoreUnlock = PLAY_UNLOCK, bazibo: boolean = BAZIBO_CODE): G {
  // a dormant BZB1 code opens nothing here, so the store's own unlock takes its place
  if (owned) return activeUnlock(game.unlock, bazibo) === null ? { ...game, unlock: store } : game;
  return game.unlock === store ? { ...game, unlock: null } : game;
}
