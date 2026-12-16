// A fight straight from the address, in a preview build only (Mark's mail of 16 Dec 2026: "Ik ga het graag
// testen/spelen. [...] Kun je mij een directe preview geven naar 1 gevecht?"; docs/how-to/preview.md, A fight
// from the address). Pure: which fight an address asks for, and the test save it is played with.
//
//   <the preview's address>/?battle=hanneke                Hanneke's Tech Leader fight
//   <the preview's address>/?battle=uplink-leader          the same, by the quest's id
//   <the preview's address>/?battle=selin&backdrop=deploy  Selin's review in front of another backdrop
//
// The test save lives in memory only (src/game/battlelink.ts opens it on a memory storage): the player's own
// save on that device is never read or written, so a fight from the address can be played as often as wanted
// and a reload starts it fresh. It is a save "a little way into the game": the intro done, the fight's own
// requirements done, every career town's road walked, some XP, money, AI tokens and two coffees in the backpack,
// the fight's quest taken on, and the player standing next to the opponent. Nothing here is in a build without
// the link (BATTLE_LINKS, src/core/flags.ts; the module is only imported behind it).
//
// No password (Mark, 16 Dec 2026: "For now, just leave the passwords. Tech leaders are not a secret."): a link opens
// its fight on any device. What the preview's barrier keeps stays behind it: a test save never stands the player
// past the barrier while it is shut on this device (beforeBarrier), and src/game/battlelink.ts keeps the mentor hint
// and the save's transfer out of a fight from the address.

import type { BattleSpec, ContentBundle, QuestEntry } from '../content/types';
import { own } from '../rules/own';
import { canEnter, type Facing, facingOf, isNpcSlot, objectNamed, openMaps, OPPOSITE, readMap, STEP, type WorldMap, type WorldObject } from '../world/grid';
import { townOpen } from './game';
import type { GameState } from './save';

/** The address's parameters: ?battle=<npc or quest id>[&backdrop=<backdrop id>]. */
export const BATTLE_PARAM = 'battle';
export const BACKDROP_PARAM = 'backdrop';

const ID = /^[a-z0-9][a-z0-9-]{0,47}$/;

export interface BattleLinkAsk {
  /** an NPC's id (hanneke) or a battle quest's id (uplink-leader) */
  battle: string;
  /** a backdrop to try the fight in front of (BACKDROPS), instead of its own */
  backdrop?: string;
}

/** What an address asks for, or null: no ?battle, or a value that is no id. Lower case is assumed. */
export function parseBattleLink(search: string): BattleLinkAsk | null {
  const q = new URLSearchParams(search);
  const battle = (q.get(BATTLE_PARAM) ?? '').trim().toLowerCase();
  if (!ID.test(battle)) return null;
  const backdrop = (q.get(BACKDROP_PARAM) ?? '').trim().toLowerCase();
  return { battle, ...(ID.test(backdrop) ? { backdrop } : {}) };
}

/** Is this battle turn-based (a Tech Leader's fight, an interview, a road battle with moves)? Those play on the
 *  battle scene; the rest in the war room. Mirrors src/battle/turns.ts isTurnBased without importing the turn
 *  layer here. */
const onStage = (b: BattleSpec): boolean => b.turns !== undefined || b.kind === 'leader' || b.kind === 'design';

/** The battle quest an id names: the quest itself, or the one its NPC gives (a turn-based one first). */
export function battleQuest(content: Pick<ContentBundle, 'quests'>, id: string): QuestEntry | null {
  const byId = content.quests.find((q) => q.id === id && q.battle);
  if (byId) return byId;
  const given = content.quests.filter((q) => q.battle && q.quest.giver === id);
  return given.find((q) => onStage(q.battle!)) ?? given[0] ?? null;
}

/** Every fight an address can open, one per opponent: [npc id, quest id], turn-based ones first. */
export function battleLinks(content: Pick<ContentBundle, 'quests'>): [string, string][] {
  const seen = new Set<string>();
  const out: [string, string][] = [];
  const quests = [...content.quests.filter((q) => q.battle && onStage(q.battle)), ...content.quests.filter((q) => q.battle && !onStage(q.battle))];
  for (const q of quests) {
    if (seen.has(q.quest.giver)) continue;
    seen.add(q.quest.giver);
    out.push([q.quest.giver, q.id]);
  }
  return out;
}

/** The quest and everything it requires, the requirements' requirements too. */
function requirements(content: Pick<ContentBundle, 'quests'>, id: string): string[] {
  const out = new Set<string>();
  const walk = (q: string): void => {
    for (const r of content.quests.find((x) => x.id === q)?.quest.requires ?? []) {
      if (out.has(r)) continue;
      out.add(r);
      walk(r);
    }
  };
  walk(id);
  return [...out];
}

/** Where the player stands: next to the opponent's spot (the quest's start object), facing them. */
function standBeside(content: Pick<ContentBundle, 'maps'>, quest: QuestEntry, facing: Facing | undefined): GameState['player'] | null {
  const { map, object } = quest.quest.start;
  const entry = content.maps.find((m) => m.id === map);
  if (!entry) return null;
  const w = readMap(entry.id, entry.map);
  const spot = objectNamed(w, object);
  if (!spot) return null;
  // never on someone else's spot
  const occupied = new Set(w.objects.filter((o) => isNpcSlot(o.name)).map((o) => `${o.x},${o.y}`));
  // in front of the opponent first (where it looks), then below, beside and above it
  const order: Facing[] = [...(facing ? [facing] : []), 'down', 'left', 'right', 'up'];
  for (const dir of order) {
    const x = spot.x + STEP[dir].dx;
    const y = spot.y + STEP[dir].dy;
    if (canEnter(w, x, y, occupied)) return { map, x, y, facing: OPPOSITE[dir] };
  }
  return null;
}

/** Test XP: enough for a level of a few on the scene's box (src/battle/stage.ts playerLevel), in the fight's branch. */
export const TEST_XP = 300;
export const TEST_MONEY = 150;
export const TEST_TOKENS = 5;
export const TEST_COFFEE = 2;

/** The spawn point in front of the preview's barrier, where a new preview game starts while the barrier is shut
 *  (src/game/BootScene.ts; tools/preview/barrier.ts). */
export const GATE_POINT = 'preview-gate';
/** How near that spawn point the barrier's doors stand, in tiles (tools/preview/barrier.ts NEAR, the same rule). */
const BARRIER_NEAR = 4;

/** Is this door the preview's barrier: a release door (not one with barrier: none) right by the spawn point
 *  preview-gate? The same doors as tools/preview/barrier.ts barrierFlags (tests/battle/backdrop.test.ts checks). */
export function isBarrierDoor(w: WorldMap, o: WorldObject): boolean {
  if (o.type !== 'door' || own(o.props, 'release') === undefined || own(o.props, 'barrier') === 'none') return false;
  const gate = objectNamed(w, GATE_POINT);
  return gate !== undefined && Math.abs(gate.x - o.x) + Math.abs(gate.y - o.y) <= BARRIER_NEAR;
}

/**
 * Where the player of a test save stands while the preview's barrier is shut on this device: where the test save
 * says, unless that map is reachable only past the barrier (Stella in the observatory); then in front of the
 * barrier, where a new preview game starts, or else at a new game's start. The fight opens all the same.
 */
export function beforeBarrier(content: Pick<ContentBundle, 'quests' | 'maps' | 'roadmap'>, game: GameState, start: GameState['player']): GameState['player'] {
  const worlds = content.maps.map((m) => readMap(m.id, m.map));
  // every door of the barrier's release flags is shut, wherever it stands (a second way in stays shut too)
  const flags = new Set(worlds.flatMap((w) => w.objects.filter((o) => isBarrierDoor(w, o)).map((o) => own(o.props, 'release')!)));
  const shut = (_: WorldMap, o: WorldObject): boolean => o.type === 'door' && own(o.props, 'barrier') !== 'none' && flags.has(own(o.props, 'release') ?? '');
  const reach = openMaps(worlds, (town) => townOpen(game, content, town), shut);
  if (reach.has(game.player.map)) return game.player;
  for (const w of worlds) {
    const gate = objectNamed(w, GATE_POINT);
    if (gate && reach.has(w.id)) return { map: w.id, x: gate.x, y: gate.y, facing: facingOf(gate.props, 'up') };
  }
  return start;
}

/**
 * The test save for a fight from the address, from a new game: a player a little way into the game who has
 * taken on this fight. With `barrierShut` (a preview whose password this device has not given) the player never
 * stands past the barrier (beforeBarrier). Pure; the caller keeps it in memory only.
 */
export function testSave(content: Pick<ContentBundle, 'quests' | 'maps' | 'roadmap' | 'npcs'>, base: GameState, quest: QuestEntry, opts: { barrierShut?: boolean } = {}): GameState {
  const quests: GameState['quests'] = { ...base.quests };
  for (const r of requirements(content, quest.id)) quests[r] = 'done';
  quests[quest.id] = 'active';
  const npc = content.npcs.find((n) => n.id === quest.quest.giver);
  const beside = standBeside(content, quest, npc?.spawn?.facing) ?? base.player;
  const towns = content.roadmap.towns;
  const branch = quest.quest.branch;
  const game: GameState = {
    ...base,
    quests,
    // the intro is behind us, and a game that has moved on (ticks) starts where the save stands (BootScene)
    intro: 'done',
    ticks: Math.max(1, base.ticks),
    // every career town's road walked, so the world around the fight is open (core/game.ts roadOpen)
    visited: [...new Set([...base.visited, ...towns.filter((t) => t.from === undefined).map((t) => t.id)])],
    lastTown: base.lastTown,
    // no supporter gate in a try-out
    earlyPlayer: true,
    xp: { ...base.xp, [branch]: (base.xp[branch] ?? 0) + TEST_XP },
    money: Math.max(base.money, TEST_MONEY),
    tokens: Math.max(base.tokens, TEST_TOKENS),
    bag: { ...base.bag, coffee: Math.max(base.bag['coffee'] ?? 0, TEST_COFFEE) },
    player: beside,
  };
  const player = opts.barrierShut ? beforeBarrier(content, game, base.player) : beside;
  return { ...game, player, lastTown: towns.find((t) => t.map === player.map)?.id ?? base.lastTown };
}
