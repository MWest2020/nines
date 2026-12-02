// Google Play Billing in the Android app (core/billing.ts; PLAY_STORE.md, In-app product), through
// cordova-plugin-purchase (MIT), the plugin Bazibo ships with the same toolchain. Its JavaScript is
// put in by the native shell (Capacitor's Cordova layer), never bundled into dist/: on the website
// there is no `CdvPurchase` and the game never builds this adapter (game/paygate.ts billingFor).
//
// One non-consumable product, SUPPORTER_PRODUCT_ID. No receipt server and no request of ours: Play's
// own purchase record, read on the device, is the truth. A purchase is acknowledged (`finish`) on
// the device as soon as Play approves it; Play refunds one that is not acknowledged in three days.
//
// What it answers (the game writes it into the save, core/unlock.ts applyStoreAnswer):
//   start    whether Play holds the purchase. game/paygate.ts takes only "owned" from it: a store
//            that has not loaded every purchase yet must never take a paid unlock out of the save,
//            so a refund is taken back only through Restore purchase.
//   buy      owned, pending (a slow payment; onOwned tells the game when it goes through),
//            cancelled or an error.
//   restore  Play's answer, owned or not.

import type { Billing, BuyAnswer, StoreAnswer } from '../core/billing';
import { SUPPORTER_PRODUCT_ID } from '../core/paywall';

/** The few parts of cordova-plugin-purchase's `CdvPurchase` namespace this adapter uses. */
export interface CdvPurchaseLike {
  store: CdvStore;
  Platform: { GOOGLE_PLAY: string };
  ProductType: { NON_CONSUMABLE: string };
  ErrorCode: { PAYMENT_CANCELLED: number };
  LogLevel: { WARNING: number };
}

interface CdvError {
  code: number;
  message?: string;
}

interface CdvOffer {
  readonly id: string;
}

interface CdvProduct {
  getOffer(id?: string): CdvOffer | undefined;
  readonly pricing?: { price?: string } | undefined;
}

interface CdvTransaction {
  finish(): Promise<void> | void;
}

interface CdvWhen {
  approved(cb: (t: CdvTransaction) => void): CdvWhen;
  finished(cb: (t: CdvTransaction) => void): CdvWhen;
  receiptUpdated(cb: (r: unknown) => void): CdvWhen;
}

export interface CdvStore {
  verbosity: number;
  register(products: { id: string; type: string; platform: string }[]): void;
  when(): CdvWhen;
  initialize(platforms: string[]): Promise<CdvError[] | undefined>;
  get(id: string, platform?: string): CdvProduct | undefined;
  owned(product: { id: string; platform?: string }): boolean;
  order(offer: CdvOffer): Promise<CdvError | undefined>;
  restorePurchases(): Promise<CdvError | undefined>;
}

/** Where the plugin shows up: `window.CdvPurchase` once Cordova's `deviceready` has fired. */
export interface NativeEnv {
  plugin(): CdvPurchaseLike | undefined;
  /** Calls back once the native layer is ready (Cordova's deviceready), or at once when it already is. */
  onReady(cb: () => void): void;
  /** Waits ms milliseconds (a timer). */
  wait(ms: number): Promise<void>;
}

/** The browser's: `window.CdvPurchase` and `document`'s deviceready. */
export const browserEnv: NativeEnv = {
  plugin: () => (globalThis as unknown as { CdvPurchase?: CdvPurchaseLike }).CdvPurchase,
  onReady: (cb) => (globalThis as unknown as { document?: { addEventListener(t: string, f: () => void, o: { once: boolean }): void } }).document?.addEventListener('deviceready', cb, { once: true }),
  wait: (ms) => new Promise((r) => setTimeout(r, ms)),
};

/** How long start waits for the plugin before it says "not available" (and tries again later). */
export const PLUGIN_WAIT_MS = 8000;

/** The plugin, as soon as it is there (or undefined after PLUGIN_WAIT_MS). */
async function pluginReady(env: NativeEnv): Promise<CdvPurchaseLike | undefined> {
  const now = env.plugin();
  if (now?.store) return now;
  let ready = false;
  env.onReady(() => {
    ready = true;
  });
  const step = 250;
  for (let waited = 0; waited < PLUGIN_WAIT_MS && !ready && !env.plugin()?.store; waited += step) await env.wait(step);
  const p = env.plugin();
  return p?.store ? p : undefined;
}

export function nativeBilling(env: NativeEnv = browserEnv): Billing {
  let C: CdvPurchaseLike | undefined;
  let platform = '';
  let ready = false;
  let starting: Promise<StoreAnswer> | null = null;
  const listeners = new Set<() => void>();

  const owned = (): boolean => C !== undefined && C.store.owned({ id: SUPPORTER_PRODUCT_ID, platform });
  const product = (): CdvProduct | undefined => C?.store.get(SUPPORTER_PRODUCT_ID, platform);
  // only once initialize has finished, and only "owned": a half-loaded store never relocks
  const emit = (): void => {
    if (!ready || !owned()) return;
    for (const fn of [...listeners]) fn();
  };

  function start(): Promise<StoreAnswer> {
    if (starting) return starting;
    starting = (async (): Promise<StoreAnswer> => {
      const plugin = await pluginReady(env);
      if (!plugin) {
        starting = null; // try again at the next buy or restore
        return { ok: false, reason: 'not-available' };
      }
      C = plugin;
      const store = plugin.store;
      store.verbosity = plugin.LogLevel.WARNING;
      platform = plugin.Platform.GOOGLE_PLAY;
      store.register([{ id: SUPPORTER_PRODUCT_ID, type: plugin.ProductType.NON_CONSUMABLE, platform }]);
      store
        .when()
        // no receipt server: deliver on the device, then acknowledge (Play refunds a purchase that
        // is not acknowledged within three days)
        .approved((t) => void Promise.resolve(t.finish()).catch(() => undefined))
        .finished(emit)
        .receiptUpdated(emit);
      let errors: CdvError[] | undefined;
      try {
        errors = await store.initialize([platform]);
      } catch {
        errors = [{ code: -1 }];
      }
      if (errors?.length && !product()) {
        starting = null;
        return { ok: false, reason: 'error' };
      }
      ready = true;
      return { ok: true, owned: owned() };
    })();
    return starting;
  }

  return {
    kind: 'store',
    start,
    async buy(): Promise<BuyAnswer> {
      const s = await start();
      if (!s.ok) return s;
      if (owned()) return { ok: true, owned: true };
      const offer = product()?.getOffer();
      if (!offer || !C) return { ok: false, reason: 'no-product' };
      let err: CdvError | undefined;
      try {
        err = await C.store.order(offer);
      } catch {
        return { ok: false, reason: 'error' };
      }
      if (err) return { ok: false, reason: err.code === C.ErrorCode.PAYMENT_CANCELLED ? 'cancelled' : 'error' };
      const o = owned();
      return o ? { ok: true, owned: true } : { ok: true, owned: false, pending: true };
    },
    async restore(): Promise<StoreAnswer> {
      const s = await start();
      if (!s.ok) return s;
      if (!C) return { ok: false, reason: 'error' };
      let err: CdvError | undefined;
      try {
        err = await C.store.restorePurchases();
      } catch {
        return { ok: false, reason: 'error' };
      }
      if (err) return { ok: false, reason: 'error' };
      return { ok: true, owned: owned() };
    },
    price(): string {
      return product()?.pricing?.price ?? '';
    },
    onOwned(fn: () => void): () => void {
      listeners.add(fn);
      return () => void listeners.delete(fn);
    },
  };
}
