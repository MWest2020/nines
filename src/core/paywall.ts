// The paywall that does not exist yet. Mark, 28 Nov 2026: Nines goes to Google Play free first,
// with no paywall ("oftewel kosteloos eerst"). If one comes, it sits at the Medior gate (the road
// from Junior Village to Medior City), and everyone who played before it existed keeps playing
// for free: the save marks them as early players (`earlyPlayer`, save format 5,
// ARCHITECTURE.md, Saves, which also lists the marker's limits a paywall must handle). This file is where that rule lives, so the pull request that adds a
// paywall changes PAYWALL_ENABLED and calls mayPassMediorGate, and its tests still hold.
// The taxi (core/taxi.ts) and the road both ask core/game.ts townOpen: a paywall must gate that
// rule (or both), never only the road, or the taxi becomes a way round it.

import type { GameState } from './save';

/** False until Mark decides otherwise. While false every new game is an early player. */
export const PAYWALL_ENABLED = false;

/**
 * May this game take the road to Medior City without paying? Always while there is no paywall;
 * with one, early players and players who paid pass. A future paywall must call this and never
 * ask an early player to pay.
 */
export function mayPassMediorGate(game: Pick<GameState, 'earlyPlayer'>, paid: boolean, enabled: boolean = PAYWALL_ENABLED): boolean {
  return !enabled || game.earlyPlayer || paid;
}
