// The supporter unlock at the Medior gate: switched on (Mark, 2 Dec 2026: "junior town zo leuk
// mogelijk maken en de full unlock er gewoon opzetten"), with no countdown notice first.
//
// Mark, 28 Nov 2026: Nines goes to Google Play free first ("oftewel kosteloos eerst"). Mark, 29 Nov
// 2026 ("klinkt goed" on the proposal, DESIGN.md, Free first): everything stays free until Senior
// Metropolis is ready; the gate is built now and left off, so switching it on is one flag. It sits
// at the Medior gate: every town after Junior Village is behind it, Junior Village, the Career
// Trail and the terminal stay free. One supporter unlock, once: no subscription, no ads. Its price
// is €1 for now, an introductory price (Mark, 3 Dec 2026: "1 euro is een betere prijs voorlopig. Bij
// unlocking vermelden dat het tijdelijk is"; it was €4.99 at first).
// Every early player (the save's `earlyPlayer`, save format 5, ARCHITECTURE.md, Saves) passes
// for free, and so does a save that holds an unlock (`unlock`, save format 7, core/unlock.ts).
//
// The flags live in paywall.json (also read by the website's build, web/build.mjs):
//   enabled       the gate: on since 2 Dec 2026. Every save made before then holds
//                 `earlyPlayer: true` (a new game had it while this flag was off), so nobody who
//                 played before the switch-on meets the gate (tests/core/paygate.test.ts).
//   announce      the short in-game and site notice a week before the gate goes on (with
//                 announceDate, the day it goes on, in each language).
//   price         the website's price; the app shows Google Play's own, localised price.
//   introPrice    the price is an introductory one, for now: the gate screen says so next to the
//                 price (whichever price it shows). Set it to false when the price changes for good.
//   iosPurchase   the iOS app sells the unlock through the App Store (#98, docs/how-to/ios.md): the
//                 same product id, a Non-Consumable in App Store Connect (made on 18 Dec 2026 with
//                 tools/store/app_store.py, on for the first App Review). Off, the iOS app has no
//                 store at all (the gate says buying is not available in this version) and it must
//                 not go to App Review like that.
// A build may override both for a test build only: NINES_PAYGATE=on|off and NINES_PAYGATE_ANNOUNCE=
// on|off (vite.config.ts turns them into the constants below). Production builds never set them.
//
// The gate is one rule, townOpen in core/game.ts: the road and the taxi both ask it (the taxi
// would otherwise be a way round the road), and so do the Career Trail's later stones and the
// world's "is this map reachable" check. Battles that open a gate (the rate-limiter interview)
// stay free: they ask gateWon, not townOpen.

import { BAZIBO_CODE } from './flags';
import flags from './paywall.json';
import type { GameState } from './save';
import { activeUnlock } from './unlock';

// Replaced by vite.config.ts `define` ('on', 'off' or ''); absent when this file runs without Vite.
declare const __NINES_PAYGATE__: string | undefined;
declare const __NINES_PAYGATE_ANNOUNCE__: string | undefined;

const override = (v: string | undefined, fallback: boolean): boolean => (v === 'on' ? true : v === 'off' ? false : fallback);

/** The flag as committed in paywall.json: true since 2 Dec 2026. */
export const PAYWALL_DEFAULT: boolean = flags.enabled === true;
/** Is the gate on in this build? paywall.json, unless a test build overrides it. While false every
 *  new game is an early player and nothing of the gate is shown. */
export const PAYWALL_ENABLED: boolean = override(typeof __NINES_PAYGATE__ === 'string' ? __NINES_PAYGATE__ : '', PAYWALL_DEFAULT);
/** The notice a week before the gate goes on, as committed. */
export const ANNOUNCE_DEFAULT: boolean = flags.announce === true;
/** Is the notice on in this build? Only while the gate itself is still off. */
export const PAYWALL_ANNOUNCED: boolean = override(typeof __NINES_PAYGATE_ANNOUNCE__ === 'string' ? __NINES_PAYGATE_ANNOUNCE__ : '', ANNOUNCE_DEFAULT) && !PAYWALL_ENABLED;
/** The day the gate goes on, as the notice says it (empty while there is no date). */
export const ANNOUNCE_DATE: { en: string; nl: string } = { en: flags.announceDate.en, nl: flags.announceDate.nl };
/** The web price (Stripe); in the app Google Play shows its own, localised price. */
export const SUPPORTER_PRICE: string = flags.price;
/** Is the price an introductory one, for now? The gate screen says so; only this label is fixed,
 *  the price itself comes from the store (or SUPPORTER_PRICE on the website). */
export const INTRO_PRICE: boolean = flags.introPrice === true;
/** The one in-app product in Google Play Console: a one-time, non-consumable product. */
export const SUPPORTER_PRODUCT_ID: string = flags.productId;
/** Does the iOS app sell the unlock (the App Store product exists)? */
export const IOS_PURCHASE: boolean = flags.iosPurchase === true;

/**
 * May this game take the road to Medior City (and every town after it)? Always while there is no
 * gate; with one, early players and players with an unlock pass. Never asks an early player to pay.
 */
export function mayPassMediorGate(game: Pick<GameState, 'earlyPlayer'>, paid: boolean, enabled: boolean = PAYWALL_ENABLED): boolean {
  return !enabled || game.earlyPlayer || paid;
}

/** Does this save hold a supporter unlock (a Play purchase or a web code; core/unlock.ts checks
 *  its shape on load and the code's signature at start)? A BZB1 code counts only with the release flag
 *  baziboCode (core/unlock.ts activeUnlock). */
export const hasUnlock = (game: Pick<GameState, 'unlock'>, bazibo: boolean = BAZIBO_CODE): boolean => activeUnlock(game.unlock, bazibo) !== null;

/** Is this town behind the gate? Every town after the first on the road (Junior Village). An
 *  unknown town is not (townOpen shuts it anyway). */
export function behindGate(towns: readonly { id: string }[], town: string): boolean {
  return towns.findIndex((t) => t.id === town) > 0;
}

/** May this game enter this town as far as the gate is concerned (the road itself aside)? */
export function gateAllows(game: Pick<GameState, 'earlyPlayer' | 'unlock'>, towns: readonly { id: string }[], town: string, enabled: boolean = PAYWALL_ENABLED): boolean {
  return !behindGate(towns, town) || mayPassMediorGate(game, hasUnlock(game), enabled);
}

/**
 * The gate screen's price line: the price as the store (or the website) gives it, with the
 * introductory-price label while INTRO_PRICE is set. No countdown, no end date: "for now" is all
 * that is promised. An empty price is one the store has not given yet.
 */
export function priceLine(price: string, intro: boolean = INTRO_PRICE): { key: string; params: Record<string, string> } {
  if (price === '') return { key: intro ? 'ui.paygate.price_unknown_intro' : 'ui.paygate.price_unknown', params: {} };
  return { key: intro ? 'ui.paygate.price_intro' : 'ui.paygate.price', params: { price } };
}
