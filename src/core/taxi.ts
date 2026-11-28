// The taxi between the towns (DESIGN.md, Taxi). Pure. Every town map may have one taxi stand (a
// map object of type taxi with a `town` property naming its own town) and a spawn point
// `taxi-stand` where a ride arrives. From a stand the driver goes to every other stand whose town
// is open: the same rule as the road (core/game.ts townOpen), so a taxi never skips a gate. A
// third town only needs a stand on its map.
//
// The fare is small, and free when the player cannot pay it: nobody is ever stuck in a town.

import type { WorldMap } from '../world/grid';
import { type Rules, townOpen } from './game';
import type { GameState } from './save';

export const TAXI_FARE = 5;
/** The spawn point a ride arrives at, next to the stand. */
export const TAXI_ARRIVAL = 'taxi-stand';

export interface TaxiStand {
  map: string;
  town: string;
}

/** Every taxi stand in the maps, in map order. */
export function taxiStands(worlds: readonly Pick<WorldMap, 'id' | 'objects'>[]): TaxiStand[] {
  return worlds.flatMap((w) => w.objects.filter((o) => o.type === 'taxi' && o.props['town'] !== undefined).map((o) => ({ map: w.id, town: o.props['town']! })));
}

/** What a ride costs now: the fare, or nothing when the player has less than the fare. */
export const fareFor = (game: Pick<GameState, 'money'>): number => (game.money >= TAXI_FARE ? TAXI_FARE : 0);

export interface Destination extends TaxiStand {
  /** the road to this town is open (its gate is won) */
  open: boolean;
}

/** Where a taxi from this map can go: every other stand, and whether its town is open. */
export function destinations(game: GameState, rules: Pick<Rules, 'quests' | 'roadmap'>, stands: readonly TaxiStand[], from: string): Destination[] {
  return stands.filter((s) => s.map !== from).map((s) => ({ ...s, open: townOpen(game, rules, s.town) }));
}

export type RideRefusal = 'unknown' | 'same' | 'closed';

/** Take a taxi from one stand's map to another's: refused to a town whose road is shut. */
export function rideTaxi(
  game: GameState,
  rules: Pick<Rules, 'quests' | 'roadmap'>,
  stands: readonly TaxiStand[],
  from: string,
  to: string,
): { ok: true; game: GameState; fare: number } | { ok: false; game: GameState; reason: RideRefusal } {
  const a = stands.find((s) => s.map === from);
  const b = stands.find((s) => s.map === to);
  if (!a || !b) return { ok: false, game, reason: 'unknown' };
  if (a.map === b.map) return { ok: false, game, reason: 'same' };
  // the road's own rule: both ends must be open, so no ride starts behind a gate either
  if (!townOpen(game, rules, b.town) || !townOpen(game, rules, a.town)) return { ok: false, game, reason: 'closed' };
  const fare = fareFor(game);
  return { ok: true, fare, game: { ...game, money: game.money - fare } };
}
