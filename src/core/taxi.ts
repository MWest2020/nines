// The taxi between the towns (DESIGN.md, Taxi). Pure. Every town map may have one taxi stand (a
// map object of type taxi with a `town` property naming its own town) and a spawn point
// `taxi-stand` where a ride arrives. From a stand the driver goes to every other stand whose town
// is open: the same rule as the road (core/game.ts townOpen), so a taxi never skips a gate. A
// third town only needs a stand on its map.
//
// The supporter gate (core/paywall.ts) is part of townOpen, so the taxi never drives round it: a
// town whose road is open but which the gate keeps shut is refused as 'paywall', and the driver
// sends the player to the gate screen instead.
//
// The fare is small, and free when the player cannot pay it: nobody is ever stuck in a town.
//
// Lines (DESIGN.md, Kraakwijk): a stand may name a `line`; without one it is Ctrl+Cab's. A ride goes
// only between stands of the same line, so the night bus from Medior City to Kraakwijk is a second
// line with its own stops, fare, arrival point and driver, on the same rules.

import type { WorldMap } from '../world/grid';
import { paywalled, roadOpen, type Rules, townOpen } from './game';
import { PAYWALL_ENABLED } from './paywall';
import type { GameState } from './save';

export const TAXI_FARE = 5;
/** The spawn point a ride arrives at, next to the stand. */
export const TAXI_ARRIVAL = 'taxi-stand';
/** The line a stand without `line` is on: Ctrl+Cab. */
export const TAXI_LINE = 'taxi';

/** Every line: its fare, the spawn point a ride arrives at, and the name its driver's lines go by
 *  (`ui.<say>.driver`, `ui.<say>.hello.1` to 4, `.to`, `.to_free`, `.stay`, `.closed`, `.ride`,
 *  `.ride_free`, `.paywall` in content/locales). */
export const LINES: Readonly<Record<string, { fare: number; arrival: string; say: string }>> = {
  taxi: { fare: TAXI_FARE, arrival: TAXI_ARRIVAL, say: 'taxi' },
  // the night bus from Medior City to Kraakwijk (DESIGN.md, Kraakwijk)
  'night-bus': { fare: 2, arrival: 'night-bus-stop', say: 'bus' },
};

/** The line a stand object is on. */
export const lineOf = (props: Readonly<Record<string, string>>): string => (Object.prototype.hasOwnProperty.call(props, 'line') ? props['line']! : TAXI_LINE);

/**
 * Parked taxis (Mark, 3 Dec 2026: "every taxi standing still should be able to transport you"): a
 * map object of type `cab` over a parked car, always Ctrl+Cab's. It is no stand of its own: it rides
 * exactly like Ctrl+Cab's stand on the same map (the same destinations, the same gate, the same
 * supporter gate, the same fare), so it opens no road the stand does not. The validator refuses a
 * cab on a map without a stand. Its driver is another of Ctrl+Cab's (`ui.taxi.cab.driver`,
 * `ui.taxi.cab.hello.1` to 4).
 */
export interface ParkedCab {
  map: string;
  name: string;
}

/** Every parked taxi in the maps, in map order. */
export function parkedCabs(worlds: readonly Pick<WorldMap, 'id' | 'objects'>[]): ParkedCab[] {
  return worlds.flatMap((w) => w.objects.filter((o) => o.type === 'cab').map((o) => ({ map: w.id, name: o.name })));
}

/** The stand a parked taxi rides from: Ctrl+Cab's stand on its own map (from taxiStands), or undefined. */
export const cabStand = (stands: readonly TaxiStand[], cab: Pick<ParkedCab, 'map'>): TaxiStand | undefined => stands.find((s) => s.map === cab.map);

export interface TaxiStand {
  map: string;
  town: string;
}

/** Every stand of a line (Ctrl+Cab's by default) in the maps, in map order. */
export function taxiStands(worlds: readonly Pick<WorldMap, 'id' | 'objects'>[], line: string = TAXI_LINE): TaxiStand[] {
  return worlds.flatMap((w) => w.objects.filter((o) => o.type === 'taxi' && o.props['town'] !== undefined && lineOf(o.props) === line).map((o) => ({ map: w.id, town: o.props['town']! })));
}

/** What a ride costs now: the line's fare, or nothing when the player has less than the fare. */
export const fareFor = (game: Pick<GameState, 'money'>, line: string = TAXI_LINE): number => {
  const fare = LINES[line]?.fare ?? TAXI_FARE;
  return game.money >= fare ? fare : 0;
};

export interface Destination extends TaxiStand {
  /** the player may go there: its gate is won and the supporter gate lets them through */
  open: boolean;
  /** the road is open, but the supporter gate keeps this player out (core/paywall.ts) */
  paywalled: boolean;
}

/** Where a taxi from this map can go: every other stand, and whether its town is open. */
export function destinations(game: GameState, rules: Pick<Rules, 'quests' | 'roadmap'>, stands: readonly TaxiStand[], from: string, paywall: boolean = PAYWALL_ENABLED): Destination[] {
  return stands.filter((s) => s.map !== from).map((s) => ({ ...s, open: townOpen(game, rules, s.town, paywall), paywalled: paywalled(game, rules, s.town, paywall) }));
}

export type RideRefusal = 'unknown' | 'same' | 'closed' | 'paywall';

/** Take a taxi from one stand's map to another's: refused to a town whose road is shut. */
export function rideTaxi(
  game: GameState,
  rules: Pick<Rules, 'quests' | 'roadmap'>,
  stands: readonly TaxiStand[],
  from: string,
  to: string,
  paywall: boolean = PAYWALL_ENABLED,
  line: string = TAXI_LINE,
): { ok: true; game: GameState; fare: number } | { ok: false; game: GameState; reason: RideRefusal } {
  const a = stands.find((s) => s.map === from);
  const b = stands.find((s) => s.map === to);
  if (!a || !b) return { ok: false, game, reason: 'unknown' };
  if (a.map === b.map) return { ok: false, game, reason: 'same' };
  // the road's own rule: both ends must be open, so no ride starts behind a gate either. The
  // supporter gate holds for the destination only: leaving a town is never a way round it (a player
  // whose unlock was taken out while in Medior City rides home like anyone else)
  if (!townOpen(game, rules, b.town, paywall) || !roadOpen(game, rules, a.town)) {
    return { ok: false, game, reason: paywalled(game, rules, b.town, paywall) ? 'paywall' : 'closed' };
  }
  const fare = fareFor(game, line);
  return { ok: true, fare, game: { ...game, money: game.money - fare } };
}
