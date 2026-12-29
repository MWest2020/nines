// Counting a web code once per browser (release flag codeActivation, src/core/activation.ts; issue #50):
// offline first, one ask, one more try, and only an explicit limit or revoked takes the code out.

import { describe, expect, it } from 'vitest';
import { afterAnswer, answerOf, dropMessage, isDeviceId, parseStates, shouldAsk } from '../../src/core/activation';
import { CODE_ACTIVATION, codeActivationOn, WEB_SHOP, WEBSHOP_LINK, webShopLink, webShopOn } from '../../src/core/flags';
import flags from '../../src/core/flags.json';

describe('the answer', () => {
  it('counts only ok, limit and revoked; everything else is no answer', () => {
    expect(answerOf(200, { status: 'ok' })).toBe('ok');
    expect(answerOf(409, { error: 'limit' })).toBe('limit');
    expect(answerOf(410, { error: 'revoked' })).toBe('revoked');
    expect(answerOf(403, { error: 'revoked' })).toBe('revoked');
    for (const [status, body] of [
      [200, null],
      [200, { status: 'nope' }],
      [503, { error: 'off' }],
      [403, { error: 'origin' }],
      [429, { error: 'rate' }],
      [400, { error: 'invalid' }],
      [404, 'not found'],
      [500, { error: 'limit' }],
      [409, { error: 'revoked' }],
    ] as const) expect(answerOf(status, body), `${status} ${JSON.stringify(body)}`).toBe('none');
  });
});

describe('when to ask, and what an answer does', () => {
  it('asks once at start (a transferred code too), once more when pending, never after activated or retried', () => {
    expect(shouldAsk(undefined, false)).toBe(true);
    expect(shouldAsk('pending', false)).toBe(true);
    expect(shouldAsk('retried', false)).toBe(false);
    expect(shouldAsk('activated', false)).toBe(false);
    // a code the player just entered is asked about unless this device counted it already
    expect(shouldAsk(undefined, true)).toBe(true);
    expect(shouldAsk('retried', true)).toBe(true);
    expect(shouldAsk('activated', true)).toBe(false);
  });

  it('ok is remembered; no answer is pending, then retried; limit and revoked drop the code', () => {
    expect(afterAnswer(undefined, 'ok')).toBe('activated');
    expect(afterAnswer('pending', 'ok')).toBe('activated');
    expect(afterAnswer(undefined, 'none')).toBe('pending');
    expect(afterAnswer('pending', 'none')).toBe('retried');
    expect(afterAnswer('retried', 'none')).toBe('retried');
    expect(afterAnswer(undefined, 'limit')).toBe('drop');
    expect(afterAnswer('pending', 'revoked')).toBe('drop');
    expect(dropMessage('limit')).toBe('ui.paygate.code_limit');
    expect(dropMessage('revoked')).toBe('ui.paygate.code_revoked');
  });

  it('reads only well-formed states and device ids', () => {
    expect(parseStates(null)).toEqual({});
    expect(parseStates('nope')).toEqual({});
    expect(parseStates('[1]')).toEqual({});
    expect(parseStates(JSON.stringify({ ['a'.repeat(20)]: 'activated', ['b'.repeat(20)]: 'pending', x: 'activated', ['c'.repeat(20)]: 'owned' }))).toEqual({
      ['a'.repeat(20)]: 'activated',
      ['b'.repeat(20)]: 'pending',
    });
    expect(isDeviceId('0123456789abcdef0123456789abcdef')).toBe(true);
    expect(isDeviceId('0123456789ABCDEF0123456789abcdef')).toBe(false);
    expect(isDeviceId('')).toBe(false);
  });
});

describe('the release flags', () => {
  it('ship off: production counts nothing and sells nothing on the website', () => {
    expect(flags.codeActivation).toBe(false);
    expect(flags.webShop).toBe(false);
    expect(CODE_ACTIVATION).toBe(false);
    expect(WEB_SHOP).toBe(false);
    expect(WEBSHOP_LINK).toBe('');
    expect(codeActivationOn([])).toBe(false);
    expect(codeActivationOn(['codeActivation'])).toBe(true);
    expect(webShopOn(['webShop'])).toBe(true);
  });

  it("a preview opens Stripe's test-mode link, production the live one, and a build without a link refuses", () => {
    const links = { live: '', test: 'https://buy.stripe.com/test_abc123' };
    expect(webShopLink([], links)).toBe('');
    expect(webShopLink(['webShop'], links)).toBe(links.test);
    expect(() => webShopLink(['webShop'], { live: 'https://buy.stripe.com/live', test: '' })).toThrow(/no Stripe Payment Link/);
    expect(() => webShopLink(['webShop'], { live: '', test: 'https://evil.example/pay' })).toThrow(/no Stripe Payment Link/);
  });
});

describe("the issuer's codes", () => {
  it('a code minted by internetnl-cli (netnl.bazibo.mint with the NINES format) verifies here, with its id and day', async () => {
    const { verifyCode } = await import('../../src/core/unlock');
    // test vector: seed bytes 100..131, day 20437, code id 0102030405060708090a (internetnl-cli#29)
    const publicKey = 'C7w0aldmfDgBIL2cf9flHSxf3-o3zS9b9AWyxr9vLXg';
    const code = 'NINES1.AQEAAE_VAQIDBAUGBwgJCg.ORKdan7tHV2G5uH0UeKsESjVqiIutFkjcB_RVMFmnpZ2pUyTFGMk-VUzU5c-qC0AYXmUnlIpa16AFa5gK14HBg';
    const r = await verifyCode(code, { publicKey, revoked: [], subtle: globalThis.crypto.subtle as never });
    expect(r).toEqual({ ok: true, code, id: '0102030405060708090a', day: 20437 });
  });
});

describe('the privacy page', () => {
  it('has the count and the shop sections only in a build with their flags, in English and Dutch', async () => {
    const { readFileSync } = await import('node:fs');
    const { join } = await import('node:path');
    const { releaseSections } = await import('../../tools/vite-plugin-site');
    const { ROOT } = await import('../helpers');
    const html = readFileSync(join(ROOT, 'site', 'privacy.html'), 'utf8');
    const base = { mentorHints: false, newGameIntro: false, codeActivation: false, webShop: false, baziboCode: false };
    const off = releaseSections(html, base);
    expect(off).not.toMatch(/api\.westerweel\.work|Stripe|BZB1|Bazibo/);
    // a Bazibo code (release flag baziboCode) sends nothing: its section only says so
    const bazibo = releaseSections(html, { ...base, baziboCode: true });
    expect(bazibo).toContain('<h3>A code you already have</h3>');
    expect(bazibo).toContain('<h3>Een code die je al hebt</h3>');
    // the page ships inside the apps: no other app and no place to buy named (Bazibo's store compliance note, rule 6)
    expect(releaseSections(html, base).length).toBeLessThan(bazibo.length);
    const section = bazibo.slice(bazibo.indexOf('<h3>A code you already have</h3>'), bazibo.indexOf('</p>', bazibo.indexOf('<h3>A code you already have</h3>')));
    expect(section).not.toMatch(/Bazibo|BZB1|Stripe|€|buy/i);
    expect(bazibo).toContain('The apps never send a code.');
    expect(bazibo).toContain('De apps versturen nooit een code.');
    expect(bazibo).toContain('It is sent nowhere');
    expect(bazibo).toContain('Hij wordt nergens heen gestuurd');
    expect(bazibo).not.toMatch(/api\.westerweel\.work|Stripe/);
    const on = releaseSections(html, { ...base, codeActivation: true, webShop: true });
    expect(on).toContain('A supporter code is checked once (website only)');
    expect(on).toContain('Een supportercode wordt één keer gecontroleerd (alleen op de website)');
    expect(on).toContain('Buying the unlock on the website');
    expect(on).toContain('De unlock kopen op de website');
  });
});
