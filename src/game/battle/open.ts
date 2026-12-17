// Opening a battle from the world: compile it, hold the UI while the overlay is open, record
// each finished try (a win pays once, a loss costs nothing), and after the overlay closes let
// the quest giver say their "done" lines. A gate battle into a town that has no map yet says on
// its end screen that the town opens later. Tries are counted per battle while the game runs,
// so a battle closed after a loss and opened again shows its hints and a new card order. The bridge (src/game/bridge.ts) calls this for an NPC talk, a
// battle object and the pager.

import type Phaser from 'phaser';
import { compileBattle, isLeader } from '../../battle/engine';
import { turnRulesOf } from '../../battle/turns';
import { BATTLE_LINKS, BATTLE_STAGE, WORLD_MAP } from '../../core/flags';
import { inLinkVisit } from '../linkvisit';
import { outfitSpec } from '../../core/drip';
import { playerName } from '../../core/intro';
import { attemptsAfter, openScreen, retreatOf } from '../../battle/screen';
import { townNotBuilt } from '../../battle/triggers';
import { type QuestEntry, questKey } from '../../content/types';
import type { Reward } from '../../core/game';
import { findNpc } from '../../core/talk';
import { duckLine } from '../ui/duck';
import type { GameApi } from '../api';
import { saveNow } from '../autosave';
import { allNpcs, PLAYER_KEY, standFrame } from '../world/sprites';
import { runBattle } from './BattleOverlay';

/** The battle scene's module (DESIGN.md, The battle scene): only in a build with the world map (a build-time constant). */
const loadStage = BATTLE_STAGE ? () => import('./stage/StageBattle') : null;

let open = false;
/** Tries per battle while the game runs (not saved, like battle sessions): hints grow with them. */
const attempts = new Map<string, number>();

/** Is a battle overlay open now? */
export const battleOpen = (): boolean => open;

/**
 * A head-only portrait of the NPC from its sheet's standing-down frame: the top of the frame,
 * scaled up crisply into a small canvas, for the transcript (the war room shows the whole figure).
 */
function portraitOf(game: Phaser.Game, api: GameApi, npcId: string | undefined): () => HTMLCanvasElement | null {
  const entry = npcId ? allNpcs(api.store.content).find((n) => n.npc.id === npcId) : undefined;
  return headOf(game, entry?.textureKey);
}

/** The head of a sheet's standing-down frame, crisply scaled into a small canvas. */
function headOf(game: Phaser.Game, textureKey: string | undefined): () => HTMLCanvasElement | null {
  return () => {
    if (!textureKey || !game.textures.exists(textureKey)) return null;
    const frame = game.textures.getFrame(textureKey, standFrame('down'));
    if (!frame) return null;
    const src = frame.source.image as CanvasImageSource;
    // the head: the top 9/16 of the frame, the middle 12/16 of its width
    const w = Math.round((frame.cutWidth * 12) / 16);
    const h = Math.round((frame.cutHeight * 9) / 16);
    const x = frame.cutX + Math.round((frame.cutWidth - w) / 2);
    const c = document.createElement('canvas');
    c.width = w * 4;
    c.height = h * 4;
    const ctx = c.getContext('2d');
    if (!ctx) return null;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(src, x, frame.cutY, w, h, 0, 0, c.width, c.height);
    return c;
  };
}

/**
 * The opponent standing in the war room (DESIGN.md, Battles: the fight): the NPC's whole
 * standing-down frame, scaled up crisply. One figure facing the player across the table; the
 * player is never drawn opposite it.
 */
function figureOf(game: Phaser.Game, api: GameApi, npcId: string | undefined): () => HTMLCanvasElement | null {
  const entry = npcId ? allNpcs(api.store.content).find((n) => n.npc.id === npcId) : undefined;
  const key = entry?.textureKey;
  return () => {
    if (!key || !game.textures.exists(key)) return null;
    const frame = game.textures.getFrame(key, standFrame('down'));
    if (!frame) return null;
    // whole pixels: 16 px frames at 4x, 32 px cameo frames at 2x, so both stand 64 px tall
    const k = Math.max(1, Math.round(64 / frame.cutHeight));
    const c = document.createElement('canvas');
    c.width = frame.cutWidth * k;
    c.height = frame.cutHeight * k;
    const ctx = c.getContext('2d');
    if (!ctx) return null;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(frame.source.image as CanvasImageSource, frame.cutX, frame.cutY, frame.cutWidth, frame.cutHeight, 0, 0, c.width, c.height);
    return c;
  };
}

/** The lines under the verdict: what a win paid, or that it was won before. */
function rewardLines(api: GameApi, reward: Reward | null): string[] {
  const { t, store } = api;
  if (!reward) return [t('ui.battle.no_reward')];
  const branch = store.content.roadmap.branches.find((b) => b.id === reward.branch);
  const lines = [t('ui.toast.reward', { money: reward.money, xp: reward.xp, branch: branch ? t(branch.title) : reward.branch })];
  if (reward.income > 0) lines.push(t('ui.toast.income', { amount: reward.income }));
  if (reward.hints > 0) lines.push(t(reward.hints === 1 ? 'ui.reward.hints_one' : 'ui.reward.hints_many', { hints: reward.hints, percent: reward.percent }));
  return lines;
}

/** The town a gate battle opens, when that town has no map yet: the "opens later" line's params. */
export function gateLater(api: GameApi, entry: QuestEntry): { town: string } | null {
  const town = townNotBuilt(entry.battle?.trigger, api.store.content.maps);
  if (!town) return null;
  const spec = api.store.content.roadmap.towns.find((x) => x.id === town);
  return { town: spec ? api.t(spec.title) : town };
}

/** Where a lost Tech Leader fight sends the player (docs/explanation/world-map.md, Losing; Mark, 15 Dec 2026,
 *  #160: "be transferred to the local cafe and have someone say it happens to the best"): the café of the last
 *  town walked into, and who there says so; a town without a café, the leader's own retreat point. */
export interface Retreat {
  map: string;
  point: string;
  /** the town's title as a locale key, or the map id when no town has that map */
  town: string;
  /** the café's host, who says it happens to the best of us: the name's locale key; none without a café */
  host?: string;
}

/** The café of the last town walked into, or the leader's own retreat point when that town has none. */
export function retreatTo(api: GameApi, back: { map: string; point: string }): Retreat {
  const towns = api.store.content.roadmap.towns;
  const last = towns.find((x) => x.id === api.store.game.lastTown);
  const host = last?.cafe ? findNpc(api.store.content, last.cafe.host) : null;
  if (last?.cafe && api.store.content.maps.some((m) => m.id === last.cafe!.map)) {
    return { map: last.cafe.map, point: last.cafe.point, town: last.title, ...(host ? { host: host.key(host.spec.name) } : {}) };
  }
  return { ...back, town: towns.find((x) => x.map === back.map)?.title ?? back.map };
}

/** The player's first fight of this kind: no battle with the same rule (a pass mark, or a Tech Leader's knock-out)
 *  won yet. Only then does the fight say its rule at the start (Mark, 17 Dec 2026: "a player should find out
 *  themselves a bit here, not spoonfeed with every battle"). */
export function firstOfItsKind(api: Pick<GameApi, 'store'>, entry: QuestEntry): boolean {
  const leader = entry.battle !== undefined && isLeader(entry.battle);
  return !api.store.content.quests.some((q) => q.battle !== undefined && isLeader(q.battle) === leader && api.store.questState(q.id) === 'done');
}

/**
 * Open the battle of a quest and resolve when it is closed and the giver has had their say.
 * `tester` (the test route, src/core/tester.ts): a practice fight whatever the quest's state;
 * nothing is recorded or paid, hints are free, and the giver says nothing after. `backdrop`: the battle scene's
 * backdrop instead of the fight's own (a fight from the address, src/game/battlelink.ts). Resolves with the
 * way back to town when a Tech Leader's fight was lost (never on the test route), else null.
 */
export async function openBattle(game: Phaser.Game, api: GameApi, questId: string, opts: { tester?: boolean; backdrop?: string } = {}): Promise<Retreat | null> {
  const entry = api.store.content.quests.find((q) => q.id === questId);
  if (!entry?.battle || open) return null;
  open = true;
  let retreat: Retreat | null = null;
  const release = api.hold();
  const result: { paid: Reward | null } = { paid: null };
  const later = gateLater(api, entry);
  try {
    // a battle won before is fought again in its long version, extra rounds included (#58)
    const battle = compileBattle(entry.id, entry.battle, { practice: opts.tester === true || api.store.questState(entry.id) === 'done' });
    const npc = findNpc(api.store.content, entry.quest.giver);
    const attacker = api.t(questKey(entry.id, entry.battle.attacker));
    // the turn layer (release flag worldMap): a Tech Leader's fight and an interview are turn-based, with the
    // player's backpack; on the test route the backpack is what the save carries and is not spent
    const turns = WORLD_MAP ? turnRulesOf(entry.id, entry.battle) : null;
    // the battle scene (DESIGN.md, The battle scene): every turn-based fight plays on it; a build without the world
    // map has none of it (BATTLE_STAGE is a build-time constant, the module comes with import())
    const stage = loadStage && turns ? await loadStage() : null;
    const scene = { npc: npc?.spec.id, you: playerName(api.store.game), xp: api.store.game.xp, outfit: outfitSpec(api.store.game.outfit, api.store.content.wardrobe), ...(opts.backdrop ? { backdrop: opts.backdrop } : {}) };
    const run: typeof runBattle = stage ? (o) => stage.runStageBattle({ ...o, ...scene }) : runBattle;
    const last = await run({
      t: api.t,
      screen: openScreen(battle, { seed: api.store.game.seed, hintBoost: api.hintBoost(), attempt: attempts.get(entry.id) ?? 0, turns, bag: api.store.game.bag }),
      useItem: (item) => {
        if (!opts.tester) api.store.useBagItem(item);
      },
      attacker,
      speaker: npc ? api.t(npc.key(npc.spec.name)) : attacker,
      portrait: portraitOf(game, api, npc?.spec.id),
      figure: figureOf(game, api, npc?.spec.id),
      wild: api.store.content.wild,
      // the player's own sheet is composed from their outfit, so the portrait wears it too
      myPortrait: headOf(game, PLAYER_KEY),
      // a fight from the address plays on a save "a little way into the game": its player has fought before
      explainRule: opts.tester !== true && !(BATTLE_LINKS && inLinkVisit()) && firstOfItsKind(api, entry),
      // a leader beaten before (the quest is done) is practice: a loss never sends anyone back
      retreat: opts.tester !== true && api.store.questState(entry.id) !== 'done',
      hints: opts.tester
        ? { offer: () => ({ kind: 'free' }), ask: () => true, flavour: () => duckLine(api) }
        : { offer: (key) => api.hintOffer(entry.id, key), ask: (key) => api.askHint(entry.id, key), flavour: () => duckLine(api) },
      record: (outcome) => {
        if (opts.tester) return [api.t('ui.tester.no_record')];
        const reward = api.recordBattle(entry.id, outcome);
        if (outcome === 'lost') return [];
        result.paid ??= reward;
        return [...rewardLines(api, reward), ...(later ? [api.t('ui.battle.gate_later', later)] : [])];
      },
    });
    // a test-route fight leaves the real one's hints and card order as they were
    if (!opts.tester) attempts.set(entry.id, attemptsAfter(last));
    const back = opts.tester || api.store.questState(entry.id) === 'done' ? null : retreatOf(last);
    if (back) retreat = WORLD_MAP ? retreatTo(api, back) : { ...back, town: api.store.content.roadmap.towns.find((x) => x.map === back.map)?.title ?? back.map };
  } finally {
    open = false;
    // a battle's end (won, lost or left): the save is written now (src/game/autosave.ts)
    saveNow(api.store);
    release();
  }
  // the end screen already said that a gate's town opens later
  if (result.paid) await api.showQuestDone(result.paid);
  return retreat;
}

/**
 * One round of a battle on its own, every card of it on screen: for the browser check that every
 * choice is readable at every size (tests/e2e/cards_smoke.py; Mark, 30 Nov 2026, #58: "choices
 * should always be readable"). Nothing is recorded or paid; Escape closes it. Exposed only with
 * localStorage nines.debug = 1 (src/main.ts), like the unknown-commands list.
 */
export async function previewRound(game: Phaser.Game, api: GameApi, questId: string, index: number): Promise<void> {
  const entry = api.store.content.quests.find((q) => q.id === questId);
  const round = entry?.battle?.rounds[index];
  if (!entry?.battle || !round || open) return;
  open = true;
  const release = api.hold();
  try {
    const battle = compileBattle(entry.id, { ...entry.battle, rounds: [{ ...round, extra: false }] });
    const npc = findNpc(api.store.content, entry.quest.giver);
    const attacker = api.t(questKey(entry.id, entry.battle.attacker));
    await runBattle({
      t: api.t,
      screen: openScreen(battle, { seed: api.store.game.seed }),
      attacker,
      speaker: npc ? api.t(npc.key(npc.spec.name)) : attacker,
      portrait: portraitOf(game, api, npc?.spec.id),
      figure: figureOf(game, api, npc?.spec.id),
      wild: api.store.content.wild,
      myPortrait: headOf(game, PLAYER_KEY),
      record: () => [],
    });
  } finally {
    open = false;
    release();
  }
}

/** Every battle and how many rounds it has, extra rounds included (for previewRound). */
export const battleRounds = (api: GameApi): Record<string, number> =>
  Object.fromEntries(api.store.content.quests.flatMap((q) => (q.battle ? [[q.id, q.battle.rounds.length] as const] : [])));
