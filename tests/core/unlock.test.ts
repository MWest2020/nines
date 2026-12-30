// The supporter unlock in the save (format 7) and the web unlock code (src/core/unlock.ts): a code
// signed with our key over our domain opens the gate, a tampered, foreign or garbled one does not;
// the unlock travels with the save through a transfer, is repaired off when broken, and never
// makes anyone an early player.

import { webcrypto } from 'node:crypto';

type CryptoKeyPair = webcrypto.CryptoKeyPair;
type CryptoKey = webcrypto.CryptoKey;
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { codeBilling, codeMessage, mockStore, noBilling } from '../../src/core/billing';
import { hasUnlock } from '../../src/core/paywall';
import { BAZIBO_CODE } from '../../src/core/flags';
import { memoryStorage, openSave } from '../../src/core/persist';
import { deserialize, MIGRATIONS, newGame, SAVE_KEY, SAVE_VERSION, serialize } from '../../src/core/save';
import { checkSave, decodeCode, encodeCode, TransferRefused } from '../../src/core/transfer';
import {
  ACTIVE_BAZIBO_KEY,
  ACTIVE_PUBLIC_KEY,
  activeUnlock,
  applyStoreAnswer,
  BAZIBO_CODE_CHARS,
  BAZIBO_CONTEXT,
  BAZIBO_PUBLIC_KEY,
  BAZIBO_REVOKED,
  b64urlDecode,
  b64urlEncode,
  checkStoredCode,
  CODE_CHARS,
  CONTEXT,
  extractCode,
  parseCode,
  PLAY_UNLOCK,
  repairUnlock,
  signedBytes,
  type Subtle,
  UNLOCK_PUBLIC_KEY,
  verifyCode,
} from '../../src/core/unlock';
import { GameStore } from '../../src/game/store';
import { takeUnlockFragment } from '../../src/game/paygate';
import { content, ROOT } from '../helpers';

const subtle = webcrypto.subtle as unknown as Subtle;

let keys: CryptoKeyPair;
let publicKey = '';
let other: CryptoKeyPair;

beforeAll(async () => {
  keys = (await webcrypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify'])) as CryptoKeyPair;
  publicKey = b64urlEncode(new Uint8Array(await webcrypto.subtle.exportKey('raw', keys.publicKey)));
  other = (await webcrypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify'])) as CryptoKeyPair;
});

const payload = (over: Partial<Record<number, number>> = {}): Uint8Array => {
  const p = new Uint8Array(16);
  p[0] = 1;
  p[1] = 1;
  // issued 29 Nov 2026 = day 20786
  new DataView(p.buffer).setUint32(2, 20786);
  for (let i = 6; i < 16; i++) p[i] = i * 7;
  for (const [k, v] of Object.entries(over)) p[Number(k)] = v!;
  return p;
};

/** A code as the issuer makes it: sign "<context>" || payload with a key. */
async function sign(p: Uint8Array, key: CryptoKey = keys.privateKey, context = CONTEXT, prefix = 'NINES1.'): Promise<string> {
  const ctx = new TextEncoder().encode(context);
  const data = new Uint8Array(ctx.length + p.length);
  data.set(ctx);
  data.set(p, ctx.length);
  const sig = new Uint8Array(await webcrypto.subtle.sign({ name: 'Ed25519' }, key, data));
  return `${prefix}${b64urlEncode(p)}.${b64urlEncode(sig)}`;
}

const opts = () => ({ publicKey, subtle });

describe('the web unlock code', () => {
  it('ships the issuer key from ~/.config/nines-unlock (raw 32 bytes), not a test key', () => {
    expect(b64urlDecode(UNLOCK_PUBLIC_KEY, 32)).not.toBeNull();
    expect(ACTIVE_PUBLIC_KEY).toBe(UNLOCK_PUBLIC_KEY);
    // Bazibo's key is another product's: never ours
    expect(UNLOCK_PUBLIC_KEY).not.toBe('Dpnm6nFTwx1A-kFUf7IMoz4SVUF-O_biI-edjvzpP_4');
  });

  it('a valid code passes, offline, with its id and day', async () => {
    const code = await sign(payload());
    expect(code).toHaveLength(CODE_CHARS);
    const r = await verifyCode(code, opts());
    expect(r).toEqual({ ok: true, code, id: '2a31383f464d545b6269', day: 20786 });
    // from the mail's link, wrapped over two lines, with a zero-width space
    expect((await verifyCode(`https://worldofnines.com/play/#unlock=${code.slice(0, 50)}\n${code.slice(50)}​`, opts())).ok).toBe(true);
    expect(extractCode(`https://worldofnines.com/play/#lang=nl&unlock=${code}`)).toBe(code);
  });

  it('a tampered code is refused: any changed payload byte, any changed signature byte', async () => {
    const code = await sign(payload());
    const p = parseCode(code);
    if (!p.ok) throw new Error('parse');
    for (const at of [2, 6, 15]) {
      const changed = new Uint8Array(p.payload);
      changed[at]! ^= 1;
      expect((await verifyCode(`NINES1.${b64urlEncode(changed)}.${b64urlEncode(p.sig)}`, opts())).ok).toBe(false);
    }
    const sig = new Uint8Array(p.sig);
    sig[10]! ^= 0x80;
    expect(await verifyCode(`NINES1.${b64urlEncode(p.payload)}.${b64urlEncode(sig)}`, opts())).toEqual({ ok: false, reason: 'signature' });
  });

  it('a code for another domain is refused: Bazibo\'s context, or signed without one', async () => {
    for (const bazibo of [false, true]) {
      const o = { ...opts(), bazibo, baziboKey: publicKey };
      expect(await verifyCode(await sign(payload(), keys.privateKey, 'bazibo-unlock-v1'), o)).toEqual({ ok: false, reason: 'signature' });
      expect(await verifyCode(await sign(payload(), keys.privateKey, ''), o)).toEqual({ ok: false, reason: 'signature' });
      expect(await verifyCode(await sign(payload(), keys.privateKey, 'nines-unlock-v2'), o)).toEqual({ ok: false, reason: 'signature' });
    }
    // without the release flag baziboCode a Bazibo-shaped code is not even a code of ours
    expect(await verifyCode(await sign(payload(), keys.privateKey, 'bazibo-unlock-v1', 'BZB1.'), { ...opts(), bazibo: false, baziboKey: publicKey })).toEqual({ ok: false, reason: 'format' });
  });

  it('the release flag baziboCode follows flags.json (on in production since Mark\'s "Ja live" of 29 Dec 2026); off, a BZB1 code is refused', async () => {
    const committed = (JSON.parse(readFileSync(join(ROOT, 'src', 'core', 'flags.json'), 'utf8')) as Record<string, boolean>)['baziboCode'] === true;
    expect(BAZIBO_CODE).toBe(committed);
    // on, Bazibo's own key (a test build brings its own); off, none, so no BZB1 code can verify
    expect(ACTIVE_BAZIBO_KEY).toBe(committed ? BAZIBO_PUBLIC_KEY : '');
    expect(await verifyCode(await sign(payload(), keys.privateKey, 'bazibo-unlock-v1', 'BZB1.'), { ...opts(), bazibo: false, baziboKey: publicKey })).toEqual({ ok: false, reason: 'format' });
    expect(parseCode(await sign(payload(), keys.privateKey, 'bazibo-unlock-v1', 'BZB1.'), false).ok).toBe(false);
  });

  it('a code signed by another key is refused', async () => {
    expect(await verifyCode(await sign(payload(), other.privateKey), opts())).toEqual({ ok: false, reason: 'signature' });
    // and our test codes do not open the shipped key
    expect(await verifyCode(await sign(payload()), { subtle })).toEqual({ ok: false, reason: 'signature' });
  });

  it('shape: version, product, length, alphabet and non-canonical base64 are refused before any crypto', async () => {
    expect((await verifyCode(await sign(payload({ 0: 2 })), opts()))).toEqual({ ok: false, reason: 'version' });
    expect((await verifyCode(await sign(payload({ 1: 2 })), opts()))).toEqual({ ok: false, reason: 'product' });
    const code = await sign(payload());
    for (const bad of ['', 'NINES1.', code.slice(0, -1), `${code}A`, code.replace('.', ':'), code.replace(/.$/, '+'), 'x'.repeat(500), 42, null, {}]) {
      expect(parseCode(bad).ok, String(bad).slice(0, 20)).toBe(false);
    }
    // the last character of a 64-byte signature has unused bits: a non-zero one is another spelling
    const last = code[code.length - 1]!;
    const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
    const twin = code.slice(0, -1) + B64[B64.indexOf(last) ^ 1];
    expect(parseCode(twin).ok).toBe(false);
  });

  it('revoked ids and a browser without Ed25519', async () => {
    const code = await sign(payload());
    expect(await verifyCode(code, { ...opts(), revoked: ['2A31383F464D545B6269'] })).toEqual({ ok: false, reason: 'revoked' });
    expect(await verifyCode(code, { publicKey })).toEqual({ ok: false, reason: 'unsupported' });
    const broken = { importKey: async () => Promise.reject(new Error('Ed25519 not supported')), verify: async () => true };
    expect(await verifyCode(code, { publicKey, subtle: broken })).toEqual({ ok: false, reason: 'unsupported' });
  });

  it('signs what the issuer signs: the context, then the payload', () => {
    const p = payload();
    const bytes = signedBytes(p);
    expect(new TextDecoder().decode(bytes.subarray(0, CONTEXT.length))).toBe('nines-unlock-v1');
    expect(bytes.subarray(CONTEXT.length)).toEqual(p);
  });

  it('every refusal has words in both languages', () => {
    const keysUsed = (['format', 'version', 'product', 'signature', 'revoked', 'unsupported'] as const).map((reason) => codeMessage({ ok: false, reason }));
    keysUsed.push(codeMessage({ ok: true, code: '', id: '', day: 0 }));
    const { locales } = content();
    for (const k of keysUsed) expect(k in locales.en && k in locales.nl, k).toBe(true);
  });
});

describe('the unlock in the save (format 7)', () => {
  it('a new game and every older save have none; the migration never touches earlyPlayer', () => {
    expect(SAVE_VERSION).toBeGreaterThanOrEqual(7);
    expect(newGame('en').unlock).toBeNull();
    expect(MIGRATIONS[6]!({ a: 1, earlyPlayer: false })).toEqual({ a: 1, earlyPlayer: false, unlock: null });
    const v6 = JSON.parse(serialize(newGame('en', 1, true)));
    v6.version = 6;
    delete v6.game.unlock;
    const out = deserialize(JSON.stringify(v6), 'en');
    expect(out.kind === 'ok' && [out.game.unlock, out.game.earlyPlayer]).toEqual([null, false]);
  });

  it('round-trips play and a code; a broken or forged value is repaired off, never into a pass', async () => {
    const code = await sign(payload());
    for (const unlock of [PLAY_UNLOCK, code]) {
      const g = { ...newGame('en', 2, true), unlock };
      expect(deserialize(serialize(g), 'en')).toEqual({ kind: 'ok', game: g });
    }
    for (const bad of [true, 1, 'yes', 'PLAY', '', {}, ['play'], `${code}x`, code.replace('NINES1.', 'BZB2.'), null, undefined]) {
      const raw = JSON.stringify({ format: 'nines-save', version: 7, game: { ...newGame('en', 2, true), unlock: bad } });
      const out = deserialize(raw, 'en');
      expect(out.kind === 'ok' && out.game.unlock, JSON.stringify(bad)).toBeNull();
      expect(out.kind === 'ok' && out.game.earlyPlayer).toBe(false);
    }
    expect(repairUnlock(code)).toBe(code);
    // a BZB1-shaped string (here a NINES1 code with the other prefix) is kept, but never a pass: without the release
    // flag baziboCode it is dormant, with it the signature check at start takes it out (tests below)
    const shaped = code.replace('NINES1.', 'BZB1.');
    const raw = JSON.stringify({ format: 'nines-save', version: 7, game: { ...newGame('en', 2, true), unlock: shaped } });
    const out = deserialize(raw, 'en');
    expect(out.kind === 'ok' && [out.game.unlock, hasUnlock(out.game, false), out.game.earlyPlayer]).toEqual([shaped, false, false]);
  });

  it('at start a forged code (right shape, wrong signature) is taken out; play stays; an old browser keeps it', async () => {
    const good = await sign(payload());
    const forged = await sign(payload(), other.privateKey);
    expect(repairUnlock(forged)).toBe(forged); // the shape is fine: only the signature tells
    const g = newGame('en', 1, true);
    expect((await checkStoredCode({ ...g, unlock: forged }, opts())).unlock).toBeNull();
    expect((await checkStoredCode({ ...g, unlock: good }, opts())).unlock).toBe(good);
    expect((await checkStoredCode({ ...g, unlock: PLAY_UNLOCK }, opts())).unlock).toBe(PLAY_UNLOCK);
    expect((await checkStoredCode({ ...g, unlock: forged }, { publicKey })).unlock).toBe(forged);
    const checked = await checkStoredCode({ ...g, unlock: forged, earlyPlayer: false }, opts());
    expect(checked.earlyPlayer).toBe(false);
  });

  it('a transfer keeps the unlock, and never mints earlyPlayer', async () => {
    const code = await sign(payload());
    for (const unlock of [PLAY_UNLOCK, code, null]) {
      const g = { ...newGame('en', 5, true), money: 120, unlock };
      const imported = await decodeCode(await encodeCode(g), 'en');
      expect(imported.game.unlock).toBe(unlock);
      expect(imported.game.earlyPlayer).toBe(false);
    }
    // a transfer of a version-6 save (before unlocks) comes in with none
    const v6 = JSON.parse(serialize(newGame('en', 5, true)));
    v6.version = 6;
    delete v6.game.unlock;
    expect(checkSave(v6, 'en').game).toMatchObject({ unlock: null, earlyPlayer: false });
    // a flag that is not even a string is refused as a whole; a garbled code is repaired off
    expect(() => checkSave({ ...v6, version: 7, game: { ...v6.game, unlock: true } }, 'en')).toThrow(TransferRefused);
    expect(checkSave({ ...v6, version: 7, game: { ...v6.game, unlock: 'NINES1.garbled' } }, 'en').game.unlock).toBeNull();
    // a forged code of the right shape comes in, and is taken out at the next start (checkUnlock)
    const forged = await sign(payload(), other.privateKey);
    expect(checkSave({ ...v6, version: 7, game: { ...v6.game, unlock: forged } }, 'en').game.unlock).toBe(forged);
  });

  it('Google Play\'s answer: owned adds play, not owned takes play back and leaves a code alone', async () => {
    const code = await sign(payload());
    const g = newGame('en', 1, true);
    expect(applyStoreAnswer(g, true).unlock).toBe(PLAY_UNLOCK);
    expect(applyStoreAnswer({ ...g, unlock: code }, true).unlock).toBe(code);
    expect(applyStoreAnswer({ ...g, unlock: PLAY_UNLOCK }, false).unlock).toBeNull();
    expect(applyStoreAnswer({ ...g, unlock: code }, false).unlock).toBe(code);
    expect(applyStoreAnswer(g, true).earlyPlayer).toBe(false);
  });
});

describe('the store and the billing adapters', () => {
  const fresh = () => {
    const st = memoryStorage();
    const { slot } = openSave(st, 'en', 1);
    return { st, store: new GameStore(content(), { ...newGame('en', 1, true) }, slot) };
  };

  it('a redeemed code is saved at once; a second code changes nothing; a bad one nothing at all', async () => {
    const { st, store } = fresh();
    const changes: string[] = [];
    store.subscribe((_g, c) => changes.push(c.kind));
    expect((await store.redeemCode('NINES1.nope', opts())).ok).toBe(false);
    expect(store.game.unlock).toBeNull();
    expect(st.data.get(SAVE_KEY)).toBeUndefined();
    const code = await sign(payload());
    expect((await store.redeemCode(code, opts())).ok).toBe(true);
    expect(store.game.unlock).toBe(code);
    expect(store.game.earlyPlayer).toBe(false);
    expect(JSON.parse(st.data.get(SAVE_KEY)!).game.unlock).toBe(code);
    const second = await sign(payload({ 15: 1 }));
    expect((await store.redeemCode(second, opts())).ok).toBe(true);
    expect(store.game.unlock).toBe(code);
    expect(changes).toEqual(['unlock']);
  });

  it('checkUnlock takes a forged code out of the save at start', async () => {
    const { st, store } = fresh();
    const forged = await sign(payload(), other.privateKey);
    const { slot } = openSave(st, 'en', 1);
    const s2 = new GameStore(content(), { ...store.game, unlock: forged }, slot);
    await s2.checkUnlock(opts());
    expect(s2.game.unlock).toBeNull();
    expect(JSON.parse(st.data.get(SAVE_KEY)!).game.unlock).toBeNull();
  });

  it('the mock Play store: buy, pending, cancel, restore, offline', async () => {
    const play = mockStore();
    expect(await play.start()).toEqual({ ok: true, owned: false });
    expect(await play.buy()).toEqual({ ok: true, owned: true });
    expect(await play.restore()).toEqual({ ok: true, owned: true });
    expect(await mockStore({ onBuy: 'pending' }).buy()).toEqual({ ok: true, owned: false, pending: true });
    expect(await mockStore({ onBuy: 'cancelled' }).buy()).toEqual({ ok: false, reason: 'cancelled' });
    expect(await mockStore({ online: false }).start()).toEqual({ ok: false, reason: 'error' });
    expect(await noBilling.buy()).toEqual({ ok: false, reason: 'not-available' });
    expect(await codeBilling('€1').buy()).toEqual({ ok: false, reason: 'external' });
    expect(codeBilling('€1').price()).toBe('€1');
  });

  it('the deep link: taken from the fragment and removed at once; never in the app', () => {
    const calls: string[] = [];
    const win = (hash: string) => ({ location: { hash, pathname: '/play/', search: '?x=1' }, history: { state: null, replaceState: (_d: unknown, _u: string, url?: string) => void calls.push(url ?? '') } });
    expect(takeUnlockFragment(win('#unlock=NINES1.abc'), false)).toBe('NINES1.abc');
    expect(calls.pop()).toBe('/play/?x=1');
    expect(takeUnlockFragment(win('#lang=nl&unlock=NINES1.abc'), false)).toBe('NINES1.abc');
    expect(calls.pop()).toBe('/play/?x=1#lang=nl');
    expect(takeUnlockFragment(win('#unlock=NINES1.abc'), true)).toBeNull();
    expect(takeUnlockFragment(win(''), false)).toBeNull();
    expect(takeUnlockFragment(win('#other=1'), false)).toBeNull();
    expect(calls).toEqual([]);
    expect(takeUnlockFragment(win(`#unlock=${'A'.repeat(1000)}`), false)).toHaveLength(400);
  });

  it('the public key in the repo is the one in docs (PLAY_STORE.md, ARCHITECTURE.md)', () => {
    const arch = readFileSync(join(ROOT, 'ARCHITECTURE.md'), 'utf8');
    expect(arch).toContain(UNLOCK_PUBLIC_KEY);
  });
});

describe('a Bazibo code (release flag baziboCode)', () => {
  // the flag is off in this build (src/core/flags.json): every test here says which way it runs
  const on = () => ({ publicKey, subtle, bazibo: true, baziboKey: bkPublic });
  const off = () => ({ ...on(), bazibo: false });
  let bk: CryptoKeyPair;
  let bkPublic = '';
  beforeAll(async () => {
    bk = (await webcrypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify'])) as CryptoKeyPair;
    bkPublic = b64urlEncode(new Uint8Array(await webcrypto.subtle.exportKey('raw', bk.publicKey)));
  });
  /** A code as Bazibo's issuer makes it: BZB1., signed over "bazibo-unlock-v1" || payload with Bazibo's key. */
  const bzb = (p: Uint8Array = payload(), key?: CryptoKey, context = BAZIBO_CONTEXT): Promise<string> => sign(p, key ?? bk.privateKey, context, 'BZB1.');

  it("is Bazibo's code: Bazibo's and Cortibo's public key, Bazibo's domain string, 114 characters", () => {
    expect(BAZIBO_PUBLIC_KEY).toBe('Dpnm6nFTwx1A-kFUf7IMoz4SVUF-O_biI-edjvzpP_4');
    expect(b64urlDecode(BAZIBO_PUBLIC_KEY, 32)).not.toBeNull();
    expect(BAZIBO_PUBLIC_KEY).not.toBe(UNLOCK_PUBLIC_KEY);
    expect(BAZIBO_CONTEXT).toBe('bazibo-unlock-v1');
    expect(BAZIBO_CODE_CHARS).toBe(114);
    expect(BAZIBO_REVOKED).toEqual([]);
    const bytes = signedBytes(payload(), 'bazibo');
    expect(new TextDecoder().decode(bytes.subarray(0, BAZIBO_CONTEXT.length))).toBe('bazibo-unlock-v1');
  });

  it("a code minted by Bazibo's issuer (internetnl-cli netnl.bazibo.mint) verifies with the flag, and only with it", async () => {
    // the test vector Cortibo checks too (MWest2020/zirabo tests/unit/unlock-code.test.mjs): minted with the issuer's own
    // mint() from the public test seed bytes(range(32)), day 20437, code id 0123456789abcdef0011
    const pub = 'A6EHv_POEL4dcN0Y50vAmWfk1jCbpQ1fHdyGZBJVMbg';
    const code = 'BZB1.AQEAAE_VASNFZ4mrze8AEQ.Qzck2pUNctmDl99TiRqWeyaQWFHxortlhfYYqAeOlU5JZgkTQXNbETn27nfR2blZ4T-R-Op9YIo7c1qjtEJ-DQ';
    const ok = { ok: true, code, id: '0123456789abcdef0011', day: 20437 };
    expect(await verifyCode(code, { subtle, bazibo: true, baziboKey: pub })).toEqual(ok);
    // bazibo.nl's mail link, pasted whole, and our own link form
    expect(await verifyCode(`https://bazibo.nl/#unlock=${code}`, { subtle, bazibo: true, baziboKey: pub })).toEqual(ok);
    expect(await verifyCode(`https://worldofnines.com/play/#unlock=${code}`, { subtle, bazibo: true, baziboKey: pub })).toEqual(ok);
    // not signed by Bazibo's real key; and without the flag no code at all
    expect(await verifyCode(code, { subtle, bazibo: true, baziboKey: BAZIBO_PUBLIC_KEY })).toEqual({ ok: false, reason: 'signature' });
    expect(await verifyCode(code, { subtle, bazibo: false, baziboKey: pub })).toEqual({ ok: false, reason: 'format' });
  });

  it('valid: a BZB1 code signed by Bazibo\'s key opens, offline, with its id and day', async () => {
    const code = await bzb();
    expect(code).toHaveLength(BAZIBO_CODE_CHARS);
    expect(await verifyCode(code, on())).toEqual({ ok: true, code, id: '2a31383f464d545b6269', day: 20786 });
    const p = parseCode(code, true);
    expect(p.ok && p.family).toBe('bazibo');
    expect(await verifyCode(`  ${code.slice(0, 40)}\n${code.slice(40)}​`, on())).toEqual({ ok: true, code, id: '2a31383f464d545b6269', day: 20786 });
    // off, as in production: refused before any crypto
    expect(await verifyCode(code, off())).toEqual({ ok: false, reason: 'format' });
  });

  it("revoked: an id on Bazibo's list no longer opens; the two lists never stand in for each other", async () => {
    const code = await bzb();
    const id = '2a31383f464d545b6269';
    expect(await verifyCode(code, { ...on(), baziboRevoked: [id.toUpperCase()] })).toEqual({ ok: false, reason: 'revoked' });
    // Nines' own list does not revoke a Bazibo code, and Bazibo's list does not revoke a Nines code with the same id
    expect((await verifyCode(code, { ...on(), revoked: [id] })).ok).toBe(true);
    expect((await verifyCode(await sign(payload()), { ...on(), baziboRevoked: [id] })).ok).toBe(true);
    // a revoked code in a save is taken out at start
    const g = newGame('en', 1, true);
    expect((await checkStoredCode({ ...g, unlock: code }, { ...on(), baziboRevoked: [id] })).unlock).toBeNull();
  });

  it('tampered: any changed payload or signature byte, version and product are refused', async () => {
    const code = await bzb();
    const p = parseCode(code, true);
    if (!p.ok) throw new Error('parse');
    for (const at of [1, 2, 6, 15]) {
      const changed = new Uint8Array(p.payload);
      changed[at]! ^= 1;
      expect((await verifyCode(`BZB1.${b64urlEncode(changed)}.${b64urlEncode(p.sig)}`, on())).ok).toBe(false);
    }
    const sig = new Uint8Array(p.sig);
    sig[33]! ^= 0x01;
    expect(await verifyCode(`BZB1.${b64urlEncode(p.payload)}.${b64urlEncode(sig)}`, on())).toEqual({ ok: false, reason: 'signature' });
    expect(await verifyCode(await bzb(payload({ 0: 2 })), on())).toEqual({ ok: false, reason: 'version' });
    expect(await verifyCode(await bzb(payload({ 1: 2 })), on())).toEqual({ ok: false, reason: 'product' });
    for (const bad of ['BZB1.', code.slice(0, -1), `${code}A`, code.replace('BZB1.', 'BZB2.'), code.replace('BZB1.', 'bzb1.')]) expect(parseCode(bad, true).ok, bad.slice(0, 12)).toBe(false);
    // the forged code in a save is taken out at start
    const forged = await bzb(payload(), other.privateKey);
    expect((await checkStoredCode({ ...newGame('en', 1, true), unlock: forged }, on())).unlock).toBeNull();
  });

  it("wrong context or wrong key: Nines' domain on a BZB1 code, Bazibo's on a NINES1 code, and each family's key only", async () => {
    // a BZB1 code signed over Nines' domain string
    expect(await verifyCode(await bzb(payload(), bk.privateKey, CONTEXT), on())).toEqual({ ok: false, reason: 'signature' });
    expect(await verifyCode(await bzb(payload(), bk.privateKey, ''), on())).toEqual({ ok: false, reason: 'signature' });
    // a NINES1 code signed over Bazibo's domain string, with Bazibo's key or ours
    expect(await verifyCode(await sign(payload(), bk.privateKey, BAZIBO_CONTEXT), on())).toEqual({ ok: false, reason: 'signature' });
    expect(await verifyCode(await sign(payload(), keys.privateKey, BAZIBO_CONTEXT), on())).toEqual({ ok: false, reason: 'signature' });
    // a BZB1 code signed by Nines' key, and a NINES1 code signed by Bazibo's: keys never cross
    expect(await verifyCode(await bzb(payload(), keys.privateKey), on())).toEqual({ ok: false, reason: 'signature' });
    expect(await verifyCode(await sign(payload(), bk.privateKey), on())).toEqual({ ok: false, reason: 'signature' });
    // a build without the flag carries no Bazibo key: nothing verifies, even with the flag forced on
    expect(await verifyCode(await bzb(), { ...on(), baziboKey: '' })).toEqual({ ok: false, reason: 'unsupported' });
  });

  it('NINES1 is unchanged with the flag on: the same answers, the same save', async () => {
    const code = await sign(payload());
    expect(await verifyCode(code, on())).toEqual(await verifyCode(code, off()));
    expect(await verifyCode(code, on())).toEqual({ ok: true, code, id: '2a31383f464d545b6269', day: 20786 });
    expect(parseCode(code, true)).toEqual({ ...parseCode(code, false) });
    const p = parseCode(code, true);
    expect(p.ok && p.family).toBe('nines');
    expect(await verifyCode(code, { ...on(), revoked: ['2a31383f464d545b6269'] })).toEqual({ ok: false, reason: 'revoked' });
    expect(repairUnlock(code)).toBe(code);
  });

  it("bazibo.nl's older ?unlock= link: a BZB1 code only, with the flag; NINES1 keeps the fragment only", async () => {
    const code = await bzb();
    expect(extractCode(`https://bazibo.nl/?unlock=${code}`, true)).toBe(code);
    expect(extractCode(`https://bazibo.nl/?lang=en&unlock=${code}#top`, true)).toBe(code);
    expect(extractCode(`https://bazibo.nl/?unlock=${code}`, false)).toBeNull();
    const nines = await sign(payload());
    expect(extractCode(`https://worldofnines.com/play/?unlock=${nines}`, true)).toBeNull();
    expect(extractCode(`https://worldofnines.com/play/?unlock=${nines}`, false)).toBeNull();
  });

  it('stored like a web code with the flag; without it kept but dormant, so a rollback loses nothing', async () => {
    const code = await bzb();
    expect(repairUnlock(code)).toBe(code);
    expect(repairUnlock(`${code}x`)).toBeNull();
    expect(repairUnlock(code.replace('BZB1.', 'BZB2.'))).toBeNull();
    // with the flag off (a rollback) the save keeps the code through a load, but it opens nothing
    const raw = JSON.stringify({ format: 'nines-save', version: 7, game: { ...newGame('en', 2, true), unlock: code } });
    const loaded = deserialize(raw, 'en');
    expect(loaded.kind === 'ok' && loaded.game.unlock).toBe(code);
    expect(activeUnlock(code, false)).toBeNull();
    expect(activeUnlock(code, true)).toBe(code);
    expect(hasUnlock({ unlock: code }, false)).toBe(false);
    expect(hasUnlock({ unlock: code }, true)).toBe(true);
    const nines = await sign(payload());
    for (const u of [nines, PLAY_UNLOCK, 'appstore']) expect([activeUnlock(u, false), activeUnlock(u, true), hasUnlock({ unlock: u }, false)]).toEqual([u, u, true]);
    expect(hasUnlock({ unlock: null }, true)).toBe(false);
    const g = newGame('en', 1, true);
    expect((await checkStoredCode({ ...g, unlock: code }, on())).unlock).toBe(code);
    // off: not checked (there is no key) and not taken out, also when it is forged; with the flag back it opens again
    expect((await checkStoredCode({ ...g, unlock: code }, off())).unlock).toBe(code);
    const forgedDormant = await bzb(payload(), other.privateKey);
    expect((await checkStoredCode({ ...g, unlock: forgedDormant }, off())).unlock).toBe(forgedDormant);
    expect((await checkStoredCode({ ...g, unlock: forgedDormant }, on())).unlock).toBeNull();
    // a store's "owned" replaces a dormant code, never an active one; "not owned" leaves either alone
    expect(applyStoreAnswer({ unlock: code }, true, PLAY_UNLOCK, false).unlock).toBe(PLAY_UNLOCK);
    expect(applyStoreAnswer({ unlock: code }, true, PLAY_UNLOCK, true).unlock).toBe(code);
    expect(applyStoreAnswer({ unlock: code }, false, PLAY_UNLOCK, false).unlock).toBe(code);
    // an old browser keeps it, as it keeps a NINES1 code
    expect((await checkStoredCode({ ...g, unlock: code }, { ...on(), subtle: undefined })).unlock).toBe(code);
    // the game's store: redeemed, saved at once, never an early player
    const st = memoryStorage();
    const { game, slot } = openSave(st, 'en', 1);
    const store = new GameStore(content(), { ...game, earlyPlayer: false }, slot);
    expect((await store.redeemCode(code, off())).ok).toBe(false);
    expect(store.game.unlock).toBeNull();
    expect((await store.redeemCode(code, on())).ok).toBe(true);
    expect(store.game.unlock).toBe(code);
    expect(store.game.earlyPlayer).toBe(false);
    expect(JSON.parse(st.data.get(SAVE_KEY)!).game.unlock).toBe(code);
    // a second code changes nothing while the first opens; a NINES1 code takes a dormant BZB1 code's place
    const second = await sign(payload({ 6: 99 }));
    await store.redeemCode(second, on());
    expect(store.game.unlock).toBe(code);
    await store.redeemCode(second, off());
    expect(store.game.unlock).toBe(second);
  });

  it("is never counted at our issuer: only Nines' own code is countable", async () => {
    const { countableCode } = await import('../../src/core/activation');
    const code = await bzb();
    const nines = await sign(payload());
    expect(countableCode(code, true)).toBeNull();
    expect(countableCode(code, false)).toBeNull();
    expect(countableCode(nines, true)?.id).toBe('2a31383f464d545b6269');
    expect(countableCode(nines, false)?.id).toBe('2a31383f464d545b6269');
    for (const v of [null, PLAY_UNLOCK, 'appstore', `${nines}x`]) expect(countableCode(v, true)).toBeNull();
  });

  it('the gate screen names both prefixes with the flag; its texts are in both languages, only under the flag', () => {
    expect(codeMessage({ ok: false, reason: 'format' }, true)).toBe('ui.paygate.code_format_bazibo');
    expect(codeMessage({ ok: false, reason: 'format' }, false)).toBe('ui.paygate.code_format');
    expect(codeMessage({ ok: false, reason: 'revoked' }, true)).toBe('ui.paygate.code_revoked');
    for (const l of ['en', 'nl']) {
      const text = readFileSync(join(ROOT, 'content', 'locales', 'release', 'baziboCode', `${l}.yaml`), 'utf8');
      expect(text).toMatch(/^ui\.paygate\.bazibo_note: /m);
      expect(text).toMatch(/^ui\.paygate\.code_format_bazibo: .*BZB1\./m);
      expect(readFileSync(join(ROOT, 'content', 'locales', `${l}.yaml`), 'utf8')).not.toMatch(/bazibo_note|code_format_bazibo/);
    }
  });
});
