// The test route (Mark, 2 Dec 2026, after the learning-games analysis: "laat maar weten per feature
// wat ik kan testen. (ik denk ook handig dan de weg ernaartoe vrij te hebben)"). Pure.
//
// Hidden: holding the version number in the menu for LONG_PRESS_MS turns it on or off
// (docs/how-to/test-route.md). The switch lives in its own storage key, never in the save, so it
// survives a new game and an import, and the save's format does not change. While it is on, the
// menu has a row "Test route" that lists content/tester.yaml:
//
//   - places: a jump to a spawn point on any map, also behind a gate that is still shut;
//   - features: a quest opened as a practice run (nothing paid, no money or karma from its events,
//     hints free), or in challenge mode (only the goal, no hints; no star kept), or an arcade game.
//
// Nothing the route does itself changes progress: no quest is started or finished, no gate opens, no
// money moves. Only the player's position changes, as with any walk (what the player then does in a
// town reached that way is real play); a position behind a shut gate is put back at the start by the
// world once the route is off again (WorldScene, a hand-edited save).
//
// Test builds only (Mark's issue #68, with the supporter gate switched on, 2 Dec 2026): the route
// jumps past every gate, the supporter gate too, so a production build has none of it: no hold on
// the version number, no menu row, no jump, whatever `nines.tester` says. It is in a dev server and
// in a build made with NINES_TEST_ROUTE=on (vite.config.ts: an internal-testing app build or a test
// copy, never the website).

import type { TesterSpec } from '../content/types';
import type { KeyValueStorage } from './persist';

// Replaced by vite.config.ts `define` (true or false); absent when this file runs without Vite.
declare const __NINES_TEST_ROUTE__: boolean | undefined;

/** Is the test route in this build at all? False unless Vite says so. */
export const TEST_ROUTE_BUILD: boolean = typeof __NINES_TEST_ROUTE__ === 'boolean' ? __NINES_TEST_ROUTE__ : false;

export const TESTER_KEY = 'nines.tester';
/** How long the version number is held to switch the route on or off. */
export const LONG_PRESS_MS = 1000;
/** Rows per page of the route's list: the choice panel fits nine rows, three go to "more", "off" and "close". */
export const PAGE_SIZE = 6;

/** Is the test route on? Never in a build without it (`build`, TEST_ROUTE_BUILD); off when storage
 *  cannot be read. */
export function testerOn(storage: Pick<KeyValueStorage, 'getItem'>, build: boolean = TEST_ROUTE_BUILD): boolean {
  if (!build) return false;
  try {
    return storage.getItem(TESTER_KEY) === '1';
  } catch {
    return false;
  }
}

/** Switch it; false when storage refused (a private window), so the menu can say so, and in a
 *  build without the route. */
export function setTester(storage: Pick<KeyValueStorage, 'setItem'>, on: boolean, build: boolean = TEST_ROUTE_BUILD): boolean {
  if (!build) return false;
  try {
    storage.setItem(TESTER_KEY, on ? '1' : '0');
    return true;
  } catch {
    return false;
  }
}

/** `challenge`: the quest's practice run opens in challenge mode (core/challenge.ts). */
export type TesterAction = { kind: 'travel'; map: string; point: string } | { kind: 'quest'; quest: string; challenge?: true } | { kind: 'arcade'; game: string };

export interface TesterEntry {
  id: string;
  /** locale key */
  title: string;
  action: TesterAction;
}

/** Everything on the route, places first, in file order. */
export function testerEntries(spec: TesterSpec): TesterEntry[] {
  const places = spec.places.map((p): TesterEntry => ({ id: p.id, title: p.title, action: { kind: 'travel', map: p.map, point: p.point } }));
  const features = spec.features.flatMap((f): TesterEntry[] => {
    if (f.quest !== undefined) return [{ id: f.id, title: f.title, action: { kind: 'quest', quest: f.quest, ...(f.challenge ? { challenge: true as const } : {}) } }];
    if (f.arcade !== undefined) return [{ id: f.id, title: f.title, action: { kind: 'arcade', game: f.arcade } }];
    return [];
  });
  return [...places, ...features];
}

/** One page of the list, and whether there is a next one (the last page wraps to the first). */
export function testerPage<T>(entries: readonly T[], page: number): { items: T[]; more: boolean } {
  const pages = Math.max(1, Math.ceil(entries.length / PAGE_SIZE));
  const p = ((Math.trunc(page) % pages) + pages) % pages;
  return { items: entries.slice(p * PAGE_SIZE, (p + 1) * PAGE_SIZE), more: pages > 1 };
}
