// How the supporter unlock is bought (core/paywall.ts, PLAY_STORE.md, In-app product). Pure: an
// adapter answers, the game writes the answer into the save (core/unlock.ts) and saves.
//
//   the app (Android)  Google Play Billing, one non-consumable product SUPPORTER_PRODUCT_ID,
//                      through cordova-plugin-purchase (game/billing-native.ts; it puts
//                      com.android.vending.BILLING in the manifest). No receipt server: Play's own
//                      purchase record, read on the device, is the answer. Tests use mockStore.
//   the app (iOS)      the App Store, the same product id, through the same plugin (StoreKit; #98,
//                      docs/how-to/ios.md), while core/paywall.ts IOS_PURCHASE is on. Its unlock is
//                      'appstore' in the save, Google Play's 'play'. No web price or link to
//                      buying elsewhere in it (App Review Guideline 3.1.1); a code the player already
//                      has only in Settings, behind baziboCode (game/paygate.ts appCodeEntry).
//   the website        a web unlock code (codeBilling): bought through Stripe, mailed, entered or
//                      opened from the mail's link, checked offline. Never offered in the app
//                      (Google Play's payments policy: no other way to pay for digital goods in an
//                      app from Play).
//
// Nothing is faked: "owned" only comes from the store's answer or from a code whose signature
// checks out.

import { BAZIBO_CODE } from './flags';
import { APPSTORE_UNLOCK, PLAY_UNLOCK, type StoreUnlock, type Verified } from './unlock';

export type BillingKind = 'store' | 'code' | 'none';

export type BillingReason = 'not-available' | 'cancelled' | 'pending' | 'error' | 'external' | 'no-product';

/** start and restore: `owned` is the store's definitive answer (absent when it could not answer). */
export type StoreAnswer = { ok: true; owned: boolean } | { ok: false; reason: BillingReason };
/** buy: `pending` when Play holds the payment (a slow method); it is owned once Play says so. */
export type BuyAnswer = { ok: true; owned: boolean; pending?: boolean } | { ok: false; reason: BillingReason };

export interface Billing {
  readonly kind: BillingKind;
  /** a store's: the unlock its answers write into the save, and take back ('play' or 'appstore') */
  readonly store?: StoreUnlock;
  /** Ask the store once at start; offline or failing: no answer (the save keeps what it has). */
  start(): Promise<StoreAnswer>;
  buy(): Promise<BuyAnswer>;
  restore(): Promise<StoreAnswer>;
  /** The price as the store shows it ('' until it is known). */
  price(): string;
  /** Called when the store learns later that the product is owned (a slow payment that went
   *  through after buy() said pending). Only ever reports owned; returns the unsubscribe. */
  onOwned?(fn: () => void): () => void;
}

/** No store and no code (a build with the gate off; the app when the plugin is missing). */
export const noBilling: Billing = {
  kind: 'none',
  start: async () => ({ ok: false, reason: 'not-available' }),
  buy: async () => ({ ok: false, reason: 'not-available' }),
  restore: async () => ({ ok: false, reason: 'not-available' }),
  price: () => '',
};

/**
 * A pretend Google Play for tests and for the interface's design (the real adapter is
 * game/billing-native.ts): it owns the product when told so, and a buy makes it owned (or pending, or
 * cancelled, as asked). Never used by the game itself.
 */
export function mockStore({ owned = false, price = '€1', onBuy = 'owned' as 'owned' | 'pending' | 'cancelled' | 'error', online = true, store = PLAY_UNLOCK as StoreUnlock } = {}): Billing & { owned: boolean } {
  const state = { owned };
  return {
    kind: 'store',
    store,
    get owned() {
      return state.owned;
    },
    set owned(v: boolean) {
      state.owned = v;
    },
    start: async () => (online ? { ok: true, owned: state.owned } : { ok: false, reason: 'error' }),
    restore: async () => (online ? { ok: true, owned: state.owned } : { ok: false, reason: 'error' }),
    buy: async () => {
      if (!online || onBuy === 'error') return { ok: false, reason: 'error' };
      if (onBuy === 'cancelled') return { ok: false, reason: 'cancelled' };
      if (onBuy === 'pending') return { ok: true, owned: false, pending: true };
      state.owned = true;
      return { ok: true, owned: true };
    },
    price: () => (online ? price : ''),
  };
}

/** The website: a code. start/restore have nothing to ask (the code in the save is checked at
 *  start by core/unlock.ts checkStoredCode); buying happens on the website, in Stripe. */
export function codeBilling(price: string): Billing {
  return {
    kind: 'code',
    start: async () => ({ ok: false, reason: 'external' }),
    restore: async () => ({ ok: false, reason: 'external' }),
    buy: async () => ({ ok: false, reason: 'external' }),
    price: () => price,
  };
}

/** What a player sees after entering a code: the locale key of the answer. With the release flag baziboCode
 *  "not a code" names both prefixes (its text ships only with the flag). */
export function codeMessage(r: Verified, bazibo: boolean = BAZIBO_CODE, app: 'android' | 'ios' | null = null): string {
  if (r.ok) return 'ui.paygate.code_ok';
  switch (r.reason) {
    case 'unsupported':
      // in an app the WebView is the browser: Android System WebView 137+, or iOS 17+ (as Bazibo and Cortibo say)
      if (bazibo && app === 'android') return 'ui.paygate.code_unsupported_android';
      if (bazibo && app === 'ios') return 'ui.paygate.code_unsupported_ios';
      return 'ui.paygate.code_unsupported';
    case 'revoked':
      return 'ui.paygate.code_revoked';
    case 'signature':
      return 'ui.paygate.code_signature';
    default:
      return bazibo ? 'ui.paygate.code_format_bazibo' : 'ui.paygate.code_format';
  }
}

/** The gate screen's texts that name Google Play, and the iOS app's own that name the App Store
 *  (literal, so the guards see every key). */
const APP_STORE_TEXT: Readonly<Record<string, string>> = {
  'ui.paygate.price_unknown': 'ui.paygate.price_unknown_ios',
  'ui.paygate.price_unknown_intro': 'ui.paygate.price_unknown_intro_ios',
  'ui.paygate.restore_none': 'ui.paygate.restore_none_ios',
  'ui.paygate.buy_pending': 'ui.paygate.buy_pending_ios',
  'ui.paygate.buy_error': 'ui.paygate.buy_error_ios',
};

/** The locale key for this store: the App Store's text in the iOS app, else the key itself. */
export function storeText(key: string, store: StoreUnlock | undefined): string {
  return store === APPSTORE_UNLOCK ? (APP_STORE_TEXT[key] ?? key) : key;
}
