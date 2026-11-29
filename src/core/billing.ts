// How the supporter unlock is bought (core/paywall.ts, PLAY_STORE.md, In-app product). Pure: an
// adapter answers, the game writes the answer into the save (core/unlock.ts) and saves.
//
//   the app (Android)  Google Play Billing, one non-consumable product SUPPORTER_PRODUCT_ID. The
//                      plugin is not in this build: it comes with the pull request that switches
//                      the gate on (PLAY_STORE.md: adding it puts com.android.vending.BILLING in the
//                      manifest and "Contains in-app purchases" on the listing). Until then the app
//                      uses noBilling, and tests use mockStore.
//   the website        a web unlock code (codeBilling): bought through Stripe, mailed, entered or
//                      opened from the mail's link, checked offline. Never offered in the app
//                      (Google Play's payments policy: no other way to pay for digital goods in an
//                      app from Play).
//
// Nothing is faked: "owned" only comes from the store's answer or from a code whose signature
// checks out.

import { type Verified } from './unlock';

export type BillingKind = 'store' | 'code' | 'none';

export type BillingReason = 'not-available' | 'cancelled' | 'pending' | 'error' | 'external' | 'no-product';

/** start and restore: `owned` is the store's definitive answer (absent when it could not answer). */
export type StoreAnswer = { ok: true; owned: boolean } | { ok: false; reason: BillingReason };
/** buy: `pending` when Play holds the payment (a slow method); it is owned once Play says so. */
export type BuyAnswer = { ok: true; owned: boolean; pending?: boolean } | { ok: false; reason: BillingReason };

export interface Billing {
  readonly kind: BillingKind;
  /** Ask the store once at start; offline or failing: no answer (the save keeps what it has). */
  start(): Promise<StoreAnswer>;
  buy(): Promise<BuyAnswer>;
  restore(): Promise<StoreAnswer>;
  /** The price as the store shows it ('' until it is known). */
  price(): string;
}

/** No store and no code (the app before the billing plugin; a build with the gate off). */
export const noBilling: Billing = {
  kind: 'none',
  start: async () => ({ ok: false, reason: 'not-available' }),
  buy: async () => ({ ok: false, reason: 'not-available' }),
  restore: async () => ({ ok: false, reason: 'not-available' }),
  price: () => '',
};

/**
 * A pretend Google Play for tests and for the interface's design (the real adapter comes with the
 * billing plugin): it owns the product when told so, and a buy makes it owned (or pending, or
 * cancelled, as asked). Never used by the game itself.
 */
export function mockStore({ owned = false, price = '€4.99', onBuy = 'owned' as 'owned' | 'pending' | 'cancelled' | 'error', online = true } = {}): Billing & { owned: boolean } {
  const state = { owned };
  return {
    kind: 'store',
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

/** What a player sees after entering a code: the locale key of the answer. */
export function codeMessage(r: Verified): string {
  if (r.ok) return 'ui.paygate.code_ok';
  switch (r.reason) {
    case 'unsupported':
      return 'ui.paygate.code_unsupported';
    case 'revoked':
      return 'ui.paygate.code_revoked';
    case 'signature':
      return 'ui.paygate.code_signature';
    default:
      return 'ui.paygate.code_format';
  }
}
