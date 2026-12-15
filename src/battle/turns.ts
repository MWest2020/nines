// The turn layer (Mark, 15 Dec 2026, issue #160: "I want the interviews, the terminal, and the tech leader
// battles to be quite like a [classic monster-RPG] battle"; docs/explanation/world-map.md, The fight is
// turn-based). Pure: no DOM, no clock, no random numbers. It wraps the engine (engine.ts), which still grades
// every answer, moves the meters and decides won or lost; this module adds what a turn is.
//
// A turn: the player picks one action, and the opponent uses one move. Who goes first is speed: the
// opponent's (content: `turns.speed`) against the player's (PLAYER_SPEED, changed by statuses). Ties go to
// the player.
//
//   Answer     answer the round on the table (cards, or a typed command): a right answer is damage
//   Backpack   use an item: coffee heals Confidence and ends on-call fatigue (it takes the action); a haiku
//              hint (one AI token, the hint path of core/tokens.ts) strikes a wrong card or names the tool,
//              and costs no action
//   Walk away  leave the fight: nothing is recorded, nothing is lost (the game closes the overlay)
//
// The opponent's moves come in turn from its list (`turns.moves`), the ones of later phases only once the
// leader's meter has fallen past a phase line. A move costs Confidence: power times the modifier (1, or
// PHASE_BOOST in a leader's second phase) and may put a status on the player:
//
//   rattled   (a curveball) the next answer's miss costs half again; gone after that answer
//   fatigue   (on-call fatigue) 4 Confidence at the end of each turn and 2 less speed, for 3 turns; coffee ends it
//   focused   (coffee) 2 more speed for the next 2 turns
//
// Everything is deterministic: the same save sees the same fight, and the content validator plays every
// leader's fight through (simulate) to check that it is fair: a perfect play wins, the worst one loses, and a
// leader forgives two complete misses wherever they fall, all without items.

import type { BattleSpec, BattleTurns, MoveStatus, OpponentMove } from '../content/types';
import { questKey } from '../content/types';
import { answerRound, type BattleState, type CompiledBattle, currentRound, isLeader, type RoundResult } from './engine';

/** The player's speed before statuses. */
export const PLAYER_SPEED = 6;
/** A leader's moves hit harder from the second phase on (after the first phase line). */
export const PHASE_BOOST = 1.5;
/** Confidence a coffee gives back. */
export const COFFEE_HEAL = 30;
/** The items the backpack knows; coffee is carried (GameState.bag), the haiku hint is paid with a token. */
export const COFFEE = 'coffee';
/** The shop items that go into the backpack (content/shop.yaml `bag: true`). */
export const BAG_ITEMS: readonly string[] = [COFFEE];

export type StatusId = MoveStatus | 'focused';

export interface StatusRule {
  /** how many ends of turn it lasts; rattled lasts until the next answer instead */
  turns: number;
  /** Confidence lost at each end of turn */
  drain?: number;
  /** added to the player's speed */
  speed?: number;
  /** multiplies what a miss costs */
  costMod?: number;
  /** removed by the player's next answer (not by the end of a turn) */
  untilAnswer?: boolean;
}

export const STATUSES: Readonly<Record<StatusId, StatusRule>> = {
  rattled: { turns: 1, costMod: 1.5, untilAnswer: true },
  fatigue: { turns: 3, drain: 4, speed: -2 },
  // three ends of turn: the coffee's own turn, then two quicker turns
  focused: { turns: 3, speed: 2 },
};

/** The locale key of a status's name. */
export const statusKey = (id: StatusId): string => `ui.battle.status.${id}`;

/** A move with its locale keys resolved (full keys: the quest's own, or the defaults' global ones). */
export interface Move extends Omit<OpponentMove, 'name' | 'line'> {
  name: string;
  line: string;
}

export interface TurnRules {
  speed: number;
  moves: Move[];
}

/**
 * The defaults, for a leader or an interview whose battle.yaml has no `turns` block. An interviewer's moves
 * cost no Confidence (an interview is still passed at 80%: a perfect play must keep 100%); a curveball only
 * makes the next miss cost more. A leader's push.
 */
const DEFAULT_TURNS: Readonly<Partial<Record<BattleSpec['kind'], BattleTurns>>> = {
  design: {
    speed: 4,
    moves: [
      { id: 'listen', name: 'listen', line: 'listen.line', power: 0 },
      { id: 'curveball', name: 'curveball', line: 'curveball.line', power: 0, status: 'rattled' },
      { id: 'notes', name: 'notes', line: 'notes.line', power: 0 },
    ],
  },
  leader: {
    speed: 5,
    moves: [
      { id: 'incident', name: 'incident', line: 'incident.line', power: 8 },
      { id: 'curveball', name: 'curveball', line: 'curveball.line', power: 0, status: 'rattled' },
      { id: 'pressure', name: 'pressure', line: 'pressure.line', power: 4, status: 'fatigue' },
    ],
  },
};

/** Is this a turn-based fight when the turn layer is on: a Tech Leader's, an interview, or any with a `turns` block? */
export const isTurnBased = (spec: BattleSpec): boolean => spec.turns !== undefined || DEFAULT_TURNS[spec.kind] !== undefined;

/** The opponent of a turn-based fight, with full locale keys; null for a battle that is not turn-based. */
export function turnRulesOf(quest: string, spec: BattleSpec): TurnRules | null {
  const own = spec.turns;
  const base = own ?? DEFAULT_TURNS[spec.kind];
  if (!base) return null;
  const key = (k: string) => (own ? questKey(quest, k) : `ui.battle.turn.move.${k}`);
  return { speed: base.speed, moves: base.moves.map((m) => ({ ...m, name: key(m.name), line: key(m.line) })) };
}

/** The turn layer's own state, next to the engine's BattleState. */
export interface TurnState {
  /** 1-based */
  turn: number;
  /** the opponent's moves used so far: the next one is the next in its list */
  acts: number;
  /** the player's statuses, with the ends of turn each has left */
  statuses: { id: StatusId; turns: number }[];
  /** did the opponent act first this turn (it was faster when the turn began)? */
  foeFirst: boolean;
  /** has the opponent used its move this turn? */
  foeDone: boolean;
}

export const startTurns = (): TurnState => ({ turn: 1, acts: 0, statuses: [], foeFirst: false, foeDone: false });

const has = (ts: TurnState, id: StatusId): boolean => ts.statuses.some((x) => x.id === id);

/** The player's speed now. */
export const playerSpeed = (ts: TurnState): number => ts.statuses.reduce((v, x) => v + (STATUSES[x.id].speed ?? 0), PLAYER_SPEED);

/** Does the opponent act before the player this turn? Ties go to the player. */
export const foeIsFaster = (rules: TurnRules, ts: TurnState): boolean => rules.speed > playerSpeed(ts);

/** A leader's phase now: 1, plus one for every phase line its meter has fallen past. Always 1 for others. */
export function phaseOf(b: CompiledBattle, s: BattleState): number {
  if (!isLeader(b.spec)) return 1;
  return 1 + (b.spec.leader?.phases ?? []).filter((p) => s.pressure * 100 <= p.at * b.max.pressure).length;
}

/** The move the opponent uses next. */
export function nextMove(rules: TurnRules, b: CompiledBattle, s: BattleState, ts: TurnState): Move | null {
  const phase = phaseOf(b, s);
  const open = rules.moves.filter((m) => (m.phase ?? 1) <= phase);
  return open.length === 0 ? null : open[ts.acts % open.length]!;
}

/** What a move does: Confidence lost (power times the modifier), the status it brought. */
export interface FoeEvent {
  move: Move;
  /** change to Confidence, after clamping (zero or negative) */
  confidence: number;
  /** the modifier the power was multiplied by */
  mod: number;
  status?: StatusId;
}

const withStatus = (ts: TurnState, id: StatusId): TurnState => ({
  ...ts,
  statuses: [...ts.statuses.filter((x) => x.id !== id), { id, turns: STATUSES[id].turns }],
});

/** The opponent uses its move. A battle that is over, or a turn in which it acted, stays as it is. */
export function foeAct(rules: TurnRules, b: CompiledBattle, s: BattleState, ts: TurnState): { state: BattleState; turns: TurnState; event: FoeEvent | null } {
  if (s.status !== 'active' || ts.foeDone) return { state: s, turns: ts, event: null };
  const move = nextMove(rules, b, s, ts);
  if (!move) return { state: s, turns: { ...ts, foeDone: true }, event: null };
  // a move that costs nothing is not boosted (a curveball stays a curveball)
  const mod = move.power > 0 && phaseOf(b, s) > 1 ? PHASE_BOOST : 1;
  const confidence = Math.max(0, s.confidence - Math.round(move.power * mod));
  const state: BattleState = { ...s, confidence, status: confidence === 0 ? 'lost' : s.status };
  let turns: TurnState = { ...ts, acts: ts.acts + 1, foeDone: true };
  if (move.status) turns = withStatus(turns, move.status);
  return { state, turns, event: { move, confidence: confidence - s.confidence, mod, ...(move.status ? { status: move.status } : {}) } };
}

/** The start of a turn: who is faster, and the opponent's move when it is. */
export function beginTurn(rules: TurnRules, b: CompiledBattle, s: BattleState, ts: TurnState): { state: BattleState; turns: TurnState; event: FoeEvent | null } {
  const fresh: TurnState = { ...ts, foeFirst: foeIsFaster(rules, ts), foeDone: false };
  return fresh.foeFirst ? foeAct(rules, b, s, fresh) : { state: s, turns: fresh, event: null };
}

/** What a miss costs now: half again while rattled. */
export const costModOf = (ts: TurnState): number => ts.statuses.reduce((m, x) => m * (STATUSES[x.id].costMod ?? 1), 1);

/** The player answers: the engine grades it with the statuses' cost modifier; an answer ends rattled. */
export function answerTurn(b: CompiledBattle, s: BattleState, ts: TurnState, ids: readonly string[]): { state: BattleState; turns: TurnState; result: RoundResult } {
  const { state, result } = answerRound(b, s, ids, { costMod: costModOf(ts) });
  return { state, turns: { ...ts, statuses: ts.statuses.filter((x) => !STATUSES[x.id].untilAnswer) }, result };
}

/** A coffee: Confidence back (up to full), on-call fatigue gone, and focused for two turns. */
export function drinkCoffee(b: CompiledBattle, s: BattleState, ts: TurnState): { state: BattleState; turns: TurnState; healed: number; cured: boolean } {
  const confidence = Math.min(b.max.confidence, s.confidence + COFFEE_HEAL);
  const cured = has(ts, 'fatigue');
  const turns = withStatus({ ...ts, statuses: ts.statuses.filter((x) => x.id !== 'fatigue') }, 'focused');
  return { state: { ...s, confidence }, turns, healed: confidence - s.confidence, cured };
}

/** The end of a turn: fatigue drains, statuses count down, the next turn begins. Nothing drains once the fight is over. */
export function endTurn(s: BattleState, ts: TurnState): { state: BattleState; turns: TurnState; drained: number } {
  if (s.status !== 'active') return { state: s, turns: ts, drained: 0 };
  const drain = ts.statuses.reduce((d, x) => d + (STATUSES[x.id].drain ?? 0), 0);
  const confidence = Math.max(0, s.confidence - drain);
  const statuses = ts.statuses.flatMap((x) => (STATUSES[x.id].untilAnswer ? [x] : x.turns > 1 ? [{ ...x, turns: x.turns - 1 }] : []));
  return {
    state: { ...s, confidence, status: confidence === 0 ? 'lost' : s.status },
    // a drain that ends the fight leaves the turn as played (the review shows it)
    turns: { ...ts, turn: confidence === 0 ? ts.turn : ts.turn + 1, statuses, foeDone: false },
    drained: confidence - s.confidence,
  };
}

/**
 * One whole turn of answering, for tests and the content validator: the opponent first when it is faster,
 * the answer, the opponent after when the player was faster, the end of the turn.
 */
export function playTurn(rules: TurnRules, b: CompiledBattle, s: BattleState, ts: TurnState, pick: (s: BattleState) => readonly string[]): { state: BattleState; turns: TurnState } {
  let r = beginTurn(rules, b, s, ts);
  let state = r.state;
  let turns = r.turns;
  if (state.status === 'active') {
    const a = answerTurn(b, state, turns, pick(state));
    state = a.state;
    turns = a.turns;
  }
  if (!turns.foeFirst) {
    r = foeAct(rules, b, state, turns);
    state = r.state;
    turns = r.turns;
  }
  const e = endTurn(state, turns);
  return { state: e.state, turns: e.turns };
}

/** Play a fight to its end with one answer per round, no items (the validator's fairness check). */
export function simulate(rules: TurnRules, b: CompiledBattle, s: BattleState, pick: (round: NonNullable<ReturnType<typeof currentRound>>, index: number) => readonly string[]): { status: BattleState['status']; turns: number; confidence: number; pressure: number } {
  let state = s;
  let turns = startTurns();
  let n = 0;
  while (state.status === 'active' && n < 100) {
    const r = playTurn(rules, b, state, turns, (st) => pick(currentRound(b, st)!, st.round));
    state = r.state;
    turns = r.turns;
    n++;
  }
  return { status: state.status, turns: n, confidence: state.confidence, pressure: state.pressure };
}
