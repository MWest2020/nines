// Google Play Billing in the app (src/game/billing-native.ts), against a pretend cordova-plugin-purchase:
// what start, buy and restore answer, that a purchase is acknowledged, that only "owned" is ever
// pushed later, and that the plugin missing (the website, or a slow start) is "not available".

import { describe, expect, it } from 'vitest';
import { applyStoreAnswer } from '../../src/core/unlock';
import { type CdvPurchaseLike, type NativeEnv, nativeBilling } from '../../src/game/billing-native';

const CANCELLED = 6777006;

/** A pretend plugin: the product, whether it is owned, what an order does, and what was called. */
function fakePlugin(opts: { owned?: boolean; order?: 'owned' | 'pending' | 'cancelled' | 'error'; initErrors?: boolean; product?: boolean; loadsOnUpdate?: boolean; restoreOwned?: boolean; ios?: boolean } = {}) {
  const st = { owned: opts.owned ?? false, finished: 0, registered: [] as { id: string; type: string; platform: string }[], initialized: 0, updated: 0, product: opts.product !== false, listeners: 0, initArgs: [] as unknown[] };
  const pf = opts.ios ? 'ios-appstore' : 'android-playstore';
  type Tx = { finish(): void };
  const cb: { approved?: (t: Tx) => void; finished?: (t: Tx) => void; receipt?: (r: unknown) => void } = {};
  const offer = { id: 'buy' };
  const product = { getOffer: () => offer, pricing: { price: '€ 1,00' } };
  const when = {
    approved(f: (t: Tx) => void) {
      cb.approved = f;
      return when;
    },
    finished(f: (t: Tx) => void) {
      cb.finished = f;
      return when;
    },
    receiptUpdated(f: (r: unknown) => void) {
      cb.receipt = f;
      return when;
    },
  };
  /** Play approves a purchase: the adapter acknowledges it, then the plugin says finished. */
  const approve = () => {
    cb.approved!({
      finish: () => {
        st.finished++;
        st.owned = true;
        cb.finished!({ finish: () => undefined });
      },
    });
  };
  const plugin: CdvPurchaseLike = {
    Platform: { GOOGLE_PLAY: 'android-playstore', APPLE_APPSTORE: 'ios-appstore' },
    ProductType: { NON_CONSUMABLE: 'non consumable' },
    ErrorCode: { PAYMENT_CANCELLED: CANCELLED },
    LogLevel: { WARNING: 2 },
    store: {
      verbosity: 0,
      register: (p) => void st.registered.push(...p),
      when: () => {
        st.listeners++;
        return when;
      },
      minTimeBetweenUpdates: 600000,
      // like the plugin: initialize runs once per app run; a second call does nothing
      initialize: async (platforms) => {
        st.initArgs.push(...platforms);
        st.initialized++;
        if (st.initialized > 1) return [];
        return opts.initErrors ? [{ code: 1 }] : [];
      },
      update: async () => {
        st.updated++;
        if (opts.loadsOnUpdate) st.product = true;
      },
      get: (id, platform) => (!st.product || id !== 'supporter_unlock' || platform !== pf ? undefined : product),
      owned: (p) => p.id === 'supporter_unlock' && st.owned,
      order: async () => {
        if (opts.order === 'cancelled') return { code: CANCELLED };
        if (opts.order === 'error') return { code: 1 };
        if (opts.order !== 'pending') approve();
        return undefined;
      },
      restorePurchases: async () => {
        if (opts.restoreOwned !== undefined) st.owned = opts.restoreOwned;
        return undefined;
      },
    },
  };
  return { plugin, st, approve, cb };
}

const env = (plugin: CdvPurchaseLike | undefined): NativeEnv => ({ plugin: () => plugin, onReady: () => undefined, wait: async () => undefined });

describe('Google Play Billing (cordova-plugin-purchase)', () => {
  it('registers the one non-consumable product once, on Google Play, and reads its price', async () => {
    const { plugin, st } = fakePlugin();
    const b = nativeBilling(env(plugin));
    expect(b.kind).toBe('store');
    expect(b.price()).toBe('');
    expect(await b.start()).toEqual({ ok: true, owned: false });
    await b.start();
    await b.restore();
    expect(st.registered).toEqual([{ id: 'supporter_unlock', type: 'non consumable', platform: 'android-playstore' }]);
    expect(st.initialized).toBe(1);
    expect(st.listeners).toBe(1);
    expect(b.price()).toBe('€ 1,00');
  });

  it('start says owned when Play holds the purchase', async () => {
    expect(await nativeBilling(env(fakePlugin({ owned: true }).plugin)).start()).toEqual({ ok: true, owned: true });
  });

  it('buy: Play approves, the adapter acknowledges, the save gets the unlock', async () => {
    const { plugin, st } = fakePlugin({ order: 'owned' });
    const b = nativeBilling(env(plugin));
    const r = await b.buy();
    expect(r).toEqual({ ok: true, owned: true });
    expect(st.finished).toBe(1); // acknowledged: Play refunds what is not acknowledged in three days
    expect(applyStoreAnswer({ unlock: null }, true)).toEqual({ unlock: 'play' });
  });

  it('buy: an owned product is not bought twice', async () => {
    const { plugin, st } = fakePlugin({ owned: true, order: 'error' });
    expect(await nativeBilling(env(plugin)).buy()).toEqual({ ok: true, owned: true });
    expect(st.finished).toBe(0);
  });

  it('buy: cancelled, an error, no product', async () => {
    expect(await nativeBilling(env(fakePlugin({ order: 'cancelled' }).plugin)).buy()).toEqual({ ok: false, reason: 'cancelled' });
    expect(await nativeBilling(env(fakePlugin({ order: 'error' }).plugin)).buy()).toEqual({ ok: false, reason: 'error' });
    // no product (not in Play yet, or offline): no answer at all, never "not owned"
    expect(await nativeBilling(env(fakePlugin({ product: false }).plugin)).buy()).toEqual({ ok: false, reason: 'error' });
    expect(await nativeBilling(env(fakePlugin({ product: false, owned: true }).plugin)).restore()).toEqual({ ok: false, reason: 'error' });
  });

  it('buy: a slow payment is pending, and onOwned says so once Play approves it', async () => {
    const { plugin, approve } = fakePlugin({ order: 'pending' });
    const b = nativeBilling(env(plugin));
    let heard = 0;
    const off = b.onOwned!(() => heard++);
    expect(await b.buy()).toEqual({ ok: true, owned: false, pending: true });
    expect(heard).toBe(0);
    approve();
    expect(heard).toBe(1);
    off();
    approve();
    expect(heard).toBe(1);
  });

  it('onOwned never reports "not owned", and nothing before the store is up', async () => {
    const { plugin, st, cb } = fakePlugin();
    const b = nativeBilling(env(plugin));
    let heard = 0;
    b.onOwned!(() => heard++);
    const started = b.start();
    // owned, but the store is still starting: no call yet
    st.owned = true;
    cb.receipt?.({});
    expect(heard).toBe(0);
    st.owned = false;
    await started;
    // a receipt update while not owned (a refund, a half-loaded store): no call
    cb.receipt!({});
    expect(heard).toBe(0);
    st.owned = true;
    cb.receipt!({});
    expect(heard).toBe(1);
  });

  it('restore: Play answers owned or not', async () => {
    expect(await nativeBilling(env(fakePlugin({ restoreOwned: true }).plugin)).restore()).toEqual({ ok: true, owned: true });
    expect(await nativeBilling(env(fakePlugin({ owned: true, restoreOwned: false }).plugin)).restore()).toEqual({ ok: true, owned: false });
  });

  it('no plugin (the website, or the app before Cordova is ready): not available, and tried again later', async () => {
    let plugin: CdvPurchaseLike | undefined;
    const b = nativeBilling({ plugin: () => plugin, onReady: () => undefined, wait: async () => undefined });
    expect(await b.start()).toEqual({ ok: false, reason: 'not-available' });
    expect(await b.buy()).toEqual({ ok: false, reason: 'not-available' });
    plugin = fakePlugin({ owned: true }).plugin;
    expect(await b.start()).toEqual({ ok: true, owned: true });
  });

  it('a store that starts offline is an error, and later tried again with update(), never a second setup', async () => {
    const { plugin, st } = fakePlugin({ initErrors: true, product: false, loadsOnUpdate: true, owned: true });
    const b = nativeBilling(env(plugin));
    expect(await b.start()).toEqual({ ok: false, reason: 'error' });
    expect(st.updated).toBe(0);
    // online again: the product loads through update(), and the purchase is there
    expect(await b.restore()).toEqual({ ok: true, owned: true });
    expect(st.initialized).toBe(1);
    expect(st.updated).toBe(1);
    expect(st.registered).toHaveLength(1);
    expect(st.listeners).toBe(1);
    expect(plugin.store.minTimeBetweenUpdates).toBeLessThan(600000);
  });

  it('a finish that throws is not passed on to the plugin', async () => {
    const { plugin, cb } = fakePlugin();
    await nativeBilling(env(plugin)).start();
    expect(() => cb.approved!({ finish: () => { throw new Error('no'); } })).not.toThrow();
  });
});

describe('the App Store in the iOS app (#98)', () => {
  it('registers the same product on the App Store, without waiting for an app receipt', async () => {
    const { plugin, st } = fakePlugin({ ios: true });
    const b = nativeBilling(env(plugin), 'ios');
    expect(b.store).toBe('appstore');
    expect(await b.start()).toEqual({ ok: true, owned: false });
    expect(st.registered).toEqual([{ id: 'supporter_unlock', type: 'non consumable', platform: 'ios-appstore' }]);
    expect(st.initArgs).toEqual([{ platform: 'ios-appstore', options: { needAppReceipt: false } }]);
    expect(b.price()).toBe('€ 1,00');
  });

  it('buys and finishes on the device; the save gets the App Store marker', async () => {
    const { plugin, st } = fakePlugin({ ios: true, order: 'owned' });
    const b = nativeBilling(env(plugin), 'ios');
    expect(await b.buy()).toEqual({ ok: true, owned: true });
    expect(st.finished).toBe(1);
    expect(applyStoreAnswer({ unlock: null }, true, b.store)).toEqual({ unlock: 'appstore' });
  });

  it('Restore purchases is the App Store answer, owned or not', async () => {
    expect(await nativeBilling(env(fakePlugin({ ios: true, restoreOwned: true }).plugin), 'ios').restore()).toEqual({ ok: true, owned: true });
    expect(await nativeBilling(env(fakePlugin({ ios: true, restoreOwned: false }).plugin), 'ios').restore()).toEqual({ ok: true, owned: false });
  });

  it('Android stays on Google Play with the play marker', async () => {
    const { plugin, st } = fakePlugin();
    const b = nativeBilling(env(plugin));
    await b.start();
    expect(b.store).toBe('play');
    expect(st.initArgs).toEqual(['android-playstore']);
  });
});
