// What the world tells the rest of the game. WorldScene emits these on `game.events`; the later
// pieces (dialogue, the terminal overlay, battles, the shop, saves) listen.
//
// A talk or use event hands over control: the world stops taking input until the listener
// calls `done()`. When nobody listens yet, WorldScene shows a placeholder dialogue box instead,
// so the world can be walked and tested on its own.

import type { NpcSpec, QuestEntry } from '../../content/types';
import type { Facing } from '../../world/grid';

export const WORLD_EVENTS = {
  /** the player talks to an NPC: TalkEvent */
  talk: 'world:talk',
  /** the player uses a terminal, a battle object, a shop counter, a mirror, the meme board, the jukebox, a taxi, a study desk, a bookcase, the magazine table, an arcade cabinet or a parked taxi, or reads a sign: UseEvent */
  use: 'world:use',
  /** the world shows a map, at the start and after every door: EnterEvent */
  enter: 'world:enter',
  /** the player walks into (or uses) a gate whose road is open but which the supporter gate keeps
   *  shut (core/paywall.ts): PaygateEvent. Never emitted while the gate is off. */
  paygate: 'world:paygate',
} as const;

/** The test route's jump (src/core/tester.ts): emitted on game.events with a WorldStart; the world
 *  fades to that spawn point while the route is on. */
export const TESTER_TRAVEL = 'tester:travel';

export interface PaygateEvent {
  /** the town behind the gate */
  town: string;
  done: () => void;
}

export interface TalkEvent {
  map: string;
  npc: NpcSpec;
  /** locale key prefix for the NPC's strings: `quest.<id>.` or `npc.<id>.` */
  keyPrefix: string;
  /** quests this NPC gives, in content order */
  quests: QuestEntry[];
  /** leave for another map (a lost Tech Leader fight sends the player back to town) */
  travel?: (to: WorldStart) => void;
  /** give control back to the world */
  done: () => void;
}

export interface UseEvent {
  map: string;
  /** the object's name in the map, e.g. rack-web-01 */
  object: string;
  kind: UsableKind;
  /** the object's properties (a shop counter's `shop`, a taxi stand's `town`) */
  props: Record<string, string>;
  /** the quest whose start is this object, if any */
  quest?: QuestEntry;
  /** a sign: what it says (locale keys), or the rack and hosts it labels */
  sign?: { text?: string; title?: string; rack?: string; hosts?: string };
  /** a terminal in a server rack: that rack's id (JV-A3), for the terminal's header */
  rack?: string;
  /** take the player to another map (the taxi); the world fades and restarts there */
  travel: (to: WorldStart) => void;
  done: () => void;
}

/** The map objects the player can use (face them and press use, or tap them). */
export const USABLE = ['terminal', 'battle', 'shop', 'sign', 'wardrobe', 'board', 'jukebox', 'taxi', 'study', 'bookcase', 'magazines', 'arcade', 'ctf', 'cab'] as const;
export type UsableKind = (typeof USABLE)[number];
export const isUsable = (type: string): type is UsableKind => (USABLE as readonly string[]).includes(type);

export interface EnterEvent {
  map: string;
  x: number;
  y: number;
  facing: Facing;
}

/** Where WorldScene starts: a saved position, or a map's player-start / door arrival. */
export interface WorldStart {
  map?: string;
  x?: number;
  y?: number;
  /** a spawn point by name; used by doors */
  point?: string;
  facing?: Facing;
}
