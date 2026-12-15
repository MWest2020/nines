// One battle: someone questions the player over a few rounds. Pure: no DOM, no Phaser, no
// clock, no unseeded random numbers. Card order comes from a seeded shuffle (seed.ts), so the
// same save sees the same battle and tests can play it end to end.
//
// Two meters. The player's Confidence starts full and drops by a round's `cost` times how
// wrong the answer was. The attacker's Pressure starts full and drops by the round's `stakes`
// times how right it was. Both stay between 0 and their maximum.
//
// Every round is played (so the player meets every question and its explanation), unless
// Confidence hits 0, which loses at once. After the last round the battle is won when
// Confidence is at the pass mark or above (src/core/pass.ts: 80% of full, 75% in an exam) and
// lost otherwise; Pressure only shows how the argument went. The score is the Confidence
// percentage the player's plate shows (battleScore), so what is shown is what is checked.
// Either way the player may retry at once, as often as they like; nothing is taken away for
// losing.
//
// A Tech Leader's fight (kind leader, a `leader` block; docs/explanation/world-map.md, release flag
// worldMap) is a knock-out instead: an answer is damage, the fight is won the moment the leader's
// meter reaches 0, and lost when Confidence does or the rounds run out with the leader standing.
// There is no pass mark. As the leader's meter falls past a phase's share, the round's result carries
// the leader's phase line. A lost leader fight sends the player back to the last town (the game layer
// reads `leader.retreat`); the engine only decides.

import type { BattleRound, BattleSpec, Grade } from '../content/types';
import { compile, type Compiled, type Env, test } from '../rules/expr';
import { BATTLE_FACTS } from '../rules/registries';
import { PASS_MARK, passes, percentOf } from '../core/pass';
import { answerProblem, explanations, gradeOf, isCrit, perfectAnswer, pickCount, quality } from './score';
import { shuffle } from './seed';

export const DEFAULT_METERS = { confidence: 100, pressure: 100 } as const;

/**
 * Street, NPC and quest battles have at most this many rounds (Mark, 30 Nov 2026, #58: "think
 * 5-6 questions would do better ... A user walking on street often just is curious"). Exams and
 * bosses may run longer. Rounds marked `extra` do not count: they wait for the long version.
 */
export const MAX_ROUNDS = 6;

/** May this battle run longer than MAX_ROUNDS? Exams (the certificate tests) and boss fights. */
export const mayRunLong = (spec: BattleSpec): boolean => spec.kind === 'exam' || spec.kind === 'leader' || spec.boss === true;

/** Is this a Tech Leader's knock-out fight (won at the leader's meter 0, no pass mark)? */
export const isLeader = (spec: BattleSpec): boolean => spec.kind === 'leader' && spec.leader !== undefined;

/**
 * The fairness rule of a leader fight (docs/explanation/world-map.md, Fair by construction): the
 * stakes of the rounds add up to at least the leader's meter plus the two biggest stakes, so two
 * answers that miss completely can still be made up for. 0 or more when it holds.
 */
export function leaderSlack(rounds: readonly BattleRound[], pressure: number): number {
  const stakes = rounds.map((r) => r.stakes).sort((a, b) => b - a);
  return stakes.reduce((x, y) => x + y, 0) - pressure - (stakes[0] ?? 0) - (stakes[1] ?? 0);
}

/** The rounds of the first fight: every round not marked extra. */
export const mainRounds = (spec: BattleSpec): BattleRound[] => spec.rounds.filter((r) => r.extra !== true);

/** The battle's pass mark in percent of full Confidence: an exam's, or every other battle's. */
export const passMarkOf = (spec: BattleSpec): number => (spec.kind === 'exam' ? PASS_MARK.exam : PASS_MARK.quest);

/** Does the battle have a long version (rounds marked extra) to practise after a win? */
export const hasPractice = (spec: BattleSpec): boolean => spec.rounds.some((r) => r.extra === true);

export type BattleStatus = 'active' | 'won' | 'lost';

export interface BattleState {
  id: string;
  /** the game's seed; with the id, attempt and round it fixes the order of the cards */
  seed: number;
  /** the homelab's hint_boost: hints treat attempts and misses as this much higher */
  hintBoost: number;
  /** tries finished (or conceded) before this one */
  attempt: number;
  /** index of the current round */
  round: number;
  confidence: number;
  pressure: number;
  status: BattleStatus;
  /** answers in this try that were not the best */
  misses: number;
  /** this try's answers */
  log: { round: string; ids: string[]; quality: number }[];
  /** how many tries were won, over all tries */
  wins: number;
}

export interface CompiledBattle {
  id: string;
  /** the spec with the rounds this fight plays: the main rounds, or all of them for practice */
  spec: BattleSpec;
  /** the long version, with the extra rounds (after a win; no reward) */
  practice: boolean;
  max: { confidence: number; pressure: number };
  /** the pass mark: the Confidence percentage (battleScore) a finished battle needs to be won */
  need: number;
  hints: { id: string; round?: string; text: string; when: Compiled }[];
}

export interface RoundView {
  round: BattleRound;
  /** 1-based, for "Round 2/6" */
  number: number;
  of: number;
  /** option or item ids in the order to show them */
  cards: string[];
  /** how many cards to pick; for an order round, all of them */
  pick: number;
  /** hint locale keys that apply now */
  hints: string[];
}

export interface RoundResult {
  round: string;
  quality: number;
  grade: Grade;
  /** a perfect answer that content marks as a critical hit (looks only: the meters are the same) */
  crit: boolean;
  /** change to the meters, after clamping (zero or negative) */
  confidence: number;
  pressure: number;
  /** locale keys, never empty: why the answer is good or not, and what was best */
  explanations: string[];
  /** a perfect answer to this round, for the debrief: the player's own when it was perfect */
  best: string[];
  status: BattleStatus;
  /** a leader fight: the phase line (a locale key of the quest) the leader says now, as their
   *  meter falls past a phase's share; the last one passed when one answer passes several */
  phase?: string;
}

export class BattleError extends Error {
  override name = 'BattleError';
}

/**
 * Compile a battle's hint conditions. Throws on bad content (the validator runs this too).
 *
 * The first fight plays the main rounds. With `practice` (the long version, after a win) it plays
 * every round, extra ones included, and both meters grow by the share the extra rounds add, so
 * the long version is balanced like the short one: a perfect play wins, the worst play loses.
 */
export function compileBattle(id: string, spec: BattleSpec, opts: { practice?: boolean } = {}): CompiledBattle {
  const practice = opts.practice === true && hasPractice(spec);
  const main = mainRounds(spec);
  const rounds = practice || main.length === spec.rounds.length ? spec.rounds : main;
  const sum = (rs: BattleRound[], f: (r: BattleRound) => number) => rs.reduce((x, r) => x + f(r), 0);
  const grow = (f: (r: BattleRound) => number) => (practice ? sum(spec.rounds, f) / Math.max(1, sum(main, f)) : 1);
  const confidence = spec.meters?.confidence ?? DEFAULT_METERS.confidence;
  const pressure = spec.meters?.pressure ?? DEFAULT_METERS.pressure;
  return {
    id,
    spec: rounds === spec.rounds ? spec : { ...spec, rounds },
    practice,
    max: {
      confidence: Math.round(confidence * grow((r) => r.cost ?? r.stakes)),
      pressure: Math.round(pressure * grow((r) => r.stakes)),
    },
    need: passMarkOf(spec),
    hints: (spec.hints ?? []).map((h) => ({
      id: h.id,
      ...(h.round !== undefined ? { round: h.round } : {}),
      text: h.text,
      when: compile(h.when, BATTLE_FACTS),
    })),
  };
}

export function startBattle(b: CompiledBattle, opts: { seed?: number; hintBoost?: number } = {}): BattleState {
  return {
    id: b.id,
    seed: opts.seed ?? 0,
    hintBoost: opts.hintBoost ?? 0,
    attempt: 0,
    round: 0,
    confidence: b.max.confidence,
    pressure: b.max.pressure,
    status: 'active',
    misses: 0,
    log: [],
    wins: 0,
  };
}

/** A fresh try, from any state: the meters refill, attempts go up, wins are kept. */
export function retryBattle(b: CompiledBattle, s: BattleState): BattleState {
  return { ...startBattle(b, { seed: s.seed, hintBoost: s.hintBoost }), attempt: s.attempt + 1, wins: s.wins };
}

/** The score: Confidence as a whole percentage of full, rounded down. The plate shows it, the
 *  end screen says it beside the pass mark, and the last round's result is decided by it. */
export const battleScore = (b: CompiledBattle, s: Pick<BattleState, 'confidence'>): number => percentOf(s.confidence, b.max.confidence);

export const currentRound = (b: CompiledBattle, s: BattleState): BattleRound | null =>
  s.status === 'active' ? (b.spec.rounds[s.round] ?? null) : null;

function battleEnv(b: CompiledBattle, s: BattleState, boost: number): Env {
  return {
    vars: {
      attempts: () => s.attempt + boost,
      misses: () => s.misses + boost,
      round: () => Math.min(s.round, b.spec.rounds.length - 1) + 1,
      confidence: () => s.confidence,
      pressure: () => s.pressure,
    },
    funcs: {},
  };
}

/** Hints that apply now: battle-wide ones and those for the current round. */
export function hintsFor(b: CompiledBattle, s: BattleState): string[] {
  const here = b.spec.rounds[Math.min(s.round, b.spec.rounds.length - 1)]!.id;
  const env = battleEnv(b, s, s.hintBoost);
  return b.hints.filter((h) => (h.round === undefined || h.round === here) && test(h.when, env)).map((h) => h.text);
}

/** The cards in the order to show them. An order round never starts out solved. */
export function cardsFor(b: CompiledBattle, s: BattleState, round: BattleRound): string[] {
  if (round.type === 'command') return []; // a line is typed, no cards
  if (round.type === 'estimate') return round.options.map((o) => o.id); // ranges stay ascending
  const ids = round.type === 'order' ? round.items.map((i) => i.id) : round.options.map((o) => o.id);
  const cards = shuffle(ids, `${b.id}/${s.seed}/${s.attempt}/${round.id}`);
  if (round.type === 'order' && quality(round, cards) === 1) cards.push(cards.shift()!);
  return cards;
}

export function presentRound(b: CompiledBattle, s: BattleState): RoundView | null {
  const round = currentRound(b, s);
  if (!round) return null;
  return {
    round,
    number: s.round + 1,
    of: b.spec.rounds.length,
    cards: cardsFor(b, s, round),
    pick: pickCount(round),
    hints: hintsFor(b, s),
  };
}

const clamp = (x: number, max: number) => Math.min(max, Math.max(0, x));

/**
 * Answer the current round with option ids (or, for an order round, all item ids in order).
 * `costMod` (the turn layer, src/battle/turns.ts: rattled after a curveball) multiplies the Confidence a
 * miss costs; 1 for every battle without it.
 */
export function answerRound(b: CompiledBattle, s: BattleState, ids: readonly string[], opts: { costMod?: number } = {}): { state: BattleState; result: RoundResult } {
  const round = currentRound(b, s);
  if (!round) throw new BattleError(`battle ${b.id} is ${s.status}; retry it to play again`);
  const problem = answerProblem(round, ids);
  if (problem) throw new BattleError(`round ${round.id}: ${problem}`);

  const q = quality(round, ids);
  const stakes = round.stakes;
  const cost = round.cost ?? round.stakes;
  const pressure = clamp(s.pressure - Math.round(stakes * q), b.max.pressure);
  const confidence = clamp(s.confidence - Math.round(cost * (1 - q) * (opts.costMod ?? 1)), b.max.confidence);
  const next = s.round + 1;
  const last = next >= b.spec.rounds.length;
  const ko = isLeader(b.spec);
  const status: BattleStatus =
    confidence === 0 ? 'lost' : ko && pressure === 0 ? 'won' : last ? (!ko && passes(battleScore(b, { confidence }), b.need) ? 'won' : 'lost') : 'active';
  // a leader's phase line: the last phase whose share the meter fell past with this answer
  const passed = ko && status === 'active' ? (b.spec.leader?.phases ?? []).filter((p) => pressure * 100 <= p.at * b.max.pressure && s.pressure * 100 > p.at * b.max.pressure) : [];
  const phase = passed.length > 0 ? passed.reduce((a, p) => (p.at < a.at ? p : a)).line : undefined;

  const state: BattleState = {
    ...s,
    round: status === 'active' ? next : s.round,
    confidence,
    pressure,
    status,
    misses: s.misses + (q < 1 ? 1 : 0),
    log: [...s.log, { round: round.id, ids: [...ids], quality: q }],
    wins: s.wins + (status === 'won' ? 1 : 0),
  };
  return {
    state,
    result: {
      round: round.id,
      quality: q,
      grade: gradeOf(q),
      crit: isCrit(round, ids),
      confidence: confidence - s.confidence,
      pressure: pressure - s.pressure,
      explanations: explanations(round, ids),
      best: q === 1 ? [...ids] : perfectAnswer(round),
      status,
      ...(phase !== undefined ? { phase } : {}),
    },
  };
}
