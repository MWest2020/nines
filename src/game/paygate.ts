// The supporter gate's browser side (core/paywall.ts): which way of paying this build has, the web
// code from the mail's link, the check of a code kept in the save, and the notice a week before
// the gate goes on. The gate is on since 2 Dec 2026 (switched on without a notice); a build with
// the gate off has none of it: only a code already in a save is checked.

import { type Billing, codeBilling, codeMessage, noBilling } from '../core/billing';
import { browserEnv, nativeBilling } from './billing-native';
import { BAZIBO_CODE, CODE_ACTIVATION } from '../core/flags';
import { ANNOUNCE_DATE, IOS_PURCHASE, PAYWALL_ANNOUNCED, PAYWALL_ENABLED, SUPPORTER_PRICE } from '../core/paywall';
import { type NativePlatform, nativePlatform } from './native';
import { ACTIVE_PUBLIC_KEY, APPSTORE_UNLOCK, MAX_INPUT, type Subtle, type VerifyOptions } from '../core/unlock';
import { checkActivation } from './activation';
import type { GameApi } from './api';
import type { GameStore } from './store';

/** The app, Android or iOS (Capacitor; game/native.ts says which). */
export const inApp = (): boolean => 'Capacitor' in globalThis;

/** Codes are checked against this build's key with the browser's WebCrypto. */
export function verifyOptions(): VerifyOptions {
  return { publicKey: ACTIVE_PUBLIC_KEY, subtle: globalThis.crypto?.subtle as Subtle | undefined };
}

/** One adapter per app run (the plugin sets up once), kept per store. */
const native: Partial<Record<NativePlatform, Billing>> = {};
/** The iOS app while IOS_PURCHASE is off: no store, the App Store's texts. */
const IOS_NO_STORE: Billing = { ...noBilling, store: APPSTORE_UNLOCK };

/**
 * How this build sells the unlock. The website: a code (core/unlock.ts; a web shop for codes comes
 * later). The Android app: Google Play Billing; the iOS app: the App Store, only while IOS_PURCHASE is
 * on (game/billing-native.ts), one adapter for the whole app, so the plugin is set up once. With the
 * gate off: nothing anywhere. The iOS app never gets the website's code billing (App Review Guideline 3.1.1); a code
 * the player already has comes in through appCodeEntry (release flag baziboCode), below.
 */
export function billingFor(app: boolean, enabled: boolean = PAYWALL_ENABLED, shell: NativePlatform | null = nativePlatform(), iosOn: boolean = IOS_PURCHASE): Billing {
  if (!enabled) return noBilling;
  if (!app) return codeBilling(SUPPORTER_PRICE);
  // no store yet, but the gate's texts are the App Store's, never Google Play's
  if (shell === 'ios' && !iosOn) return IOS_NO_STORE;
  const target: NativePlatform = shell === 'ios' ? 'ios' : 'android';
  return (native[target] ??= nativeBilling(browserEnv, target));
}

/**
 * Does this app take a code the player already has (release flag baziboCode; Mark's mail of 29 Dec 2026, "ja, ook in
 * de apps. doen", AGENTS.md rule 3)? As Cortibo's and Bazibo's apps do: a NINES1 or BZB1 code bought elsewhere is
 * checked offline and opens the same supporter unlock that the store sells (Google Play's payments policy section 4;
 * App Store Review Guideline 3.1.3(b), multiplatform services). Where:
 *   'android'  on the gate screen under Buy and Restore, and as the menu's "Have a code?"
 *   'ios'      the menu's "Have a code?" only: never under Apple's buy button (as Cortibo's iOS app)
 *   null       the website (it has its own field), or a build without the flag: no code entry in an app
 * Never a price, a link or the website in it, and never a request: the app only redeems.
 */
export function appCodeEntry(app: boolean, shell: NativePlatform | null = nativePlatform(), flag: boolean = BAZIBO_CODE, enabled: boolean = PAYWALL_ENABLED, iosOn: boolean = IOS_PURCHASE): 'android' | 'ios' | null {
  if (!flag || !app || !enabled) return null;
  // 3.1.3(b): a code only while the same unlock is for sale as the in-app purchase
  if (shell === 'ios') return iosOn ? 'ios' : null;
  return 'android';
}

/** The key of the one-time notice, next to the save (never in it: it is about this device). */
export const NOTICE_KEY = 'nines.notice.paygate';

/**
 * The website's deep link: `#unlock=<code>`. Takes the code and removes it from the address at once
 * (history.replaceState; the rest of the fragment stays). Null when there is none, and always in
 * the app, where codes are never taken. Never logs the code.
 */
export interface AddressBar {
  location: { hash: string; pathname: string; search: string };
  history: { state: unknown; replaceState(data: unknown, unused: string, url?: string): void };
}

export function takeUnlockFragment(win: AddressBar, app: boolean): string | null {
  if (app) return null;
  const hash = win.location.hash.replace(/^#/, '');
  if (hash === '') return null;
  const params = new URLSearchParams(hash);
  if (!params.has('unlock')) return null;
  const code = params.get('unlock') ?? '';
  params.delete('unlock');
  const rest = params.toString().replace(/=(?=&|$)/g, '');
  try {
    win.history.replaceState(win.history.state, '', `${win.location.pathname}${win.location.search}${rest ? `#${rest}` : ''}`);
  } catch {
    /* no history: the code is still taken */
  }
  return code.slice(0, MAX_INPUT);
}

/** At start, after the game is up. */
export async function startPaygate(store: GameStore, api: GameApi): Promise<void> {
  // a forged, garbled or revoked code in the save is taken out; no save has one today
  await store.checkUnlock(verifyOptions());
  const app = inApp();
  if (PAYWALL_ENABLED) {
    const billing = billingFor(app);
    if (billing.kind === 'store') {
      // a purchase that goes through later (a slow payment) opens the gate when Play says so
      billing.onOwned?.(() => store.storeAnswer(true, billing.store));
      const r = await billing.start();
      // only "owned" counts at start: a store that has not loaded every purchase yet must never
      // take a paid unlock out of the save (a refund is taken back by Restore purchase)
      if (r.ok && r.owned) store.storeAnswer(true, billing.store);
    }
  }
  // the mail's link, at start and when pasted into an open tab; removed from the address even while
  // the gate is off (then nothing is redeemed: there is nothing to unlock)
  if (!app) {
    /** true when a code came in through the link (and was counted, or tried) */
    const take = async (): Promise<boolean> => {
      const code = takeUnlockFragment(globalThis as unknown as AddressBar, app);
      if (code === null || !PAYWALL_ENABLED) return false;
      const r = await store.redeemCode(code, verifyOptions());
      api.toast(codeMessage(r));
      // counted once on this device (release flag codeActivation); the unlock is already in
      if (CODE_ACTIVATION && r.ok) await checkActivation(store, api, true).catch(() => undefined);
      return r.ok;
    };
    (globalThis as unknown as { addEventListener?: (type: string, fn: () => void) => void }).addEventListener?.('hashchange', () => void take().catch(() => undefined));
    const fromLink = await take();
    // a code already in the save (one entered offline, or one that came with Transfer progress): counted
    // once, or tried once more (release flag codeActivation; nothing in a build without it). Not right
    // after the link's own ask: its "pending" waits for a later start
    if (CODE_ACTIVATION && PAYWALL_ENABLED && !fromLink) void checkActivation(store, api, false).catch(() => undefined);
  }
  if (!PAYWALL_ENABLED && PAYWALL_ANNOUNCED) showNotice(store, api, app);
}

/** The notice's dialogue line. In the app it never names the website's price (Google Play shows
 *  its own, localised one; PLAY_STORE.md, Payments policy). */
export function noticeLine(early: boolean, app: boolean, date: string): { speaker: string; text: string; params: Record<string, string> } {
  if (app) return { speaker: 'ui.paygate.title', text: early ? 'ui.paygate.announce_early_app' : 'ui.paygate.announce_app', params: { date } };
  return { speaker: 'ui.paygate.title', text: early ? 'ui.paygate.announce_early' : 'ui.paygate.announce', params: { date, price: SUPPORTER_PRICE } };
}

/** The notice a week before the gate goes on: once per device, when nothing else is open. */
function showNotice(store: GameStore, api: GameApi, app: boolean): void {
  try {
    if (globalThis.localStorage.getItem(NOTICE_KEY) === '1' || api.isBusy()) return;
    globalThis.localStorage.setItem(NOTICE_KEY, '1');
  } catch {
    return; // storage refused: better no notice than one at every start
  }
  const date = ANNOUNCE_DATE[store.game.locale];
  void api.showDialogue([noticeLine(store.game.earlyPlayer, app, date)]);
}
