// How a battle is presented as a fight (DESIGN.md, Battles: the fight). Pure: no DOM. The
// engine (engine.ts) and its meters stay exactly as they are; this module only decides what the
// fight screen calls things: the opponent's name, meter label and opening line, the label on
// each answer card (its move), and what kind of hit an answer was. Every field content may set
// (battle.yaml: opponent, a round's attack and move, an option's move and crit) has a default
// here, so a battle written before the fight screen existed shows as a fight unchanged.

import { type BattleKind, type BattleRound, type BattleSpec, type MoveType, questKey } from '../content/types';
import { WILD_ENCOUNTERS } from '../core/flags';
import type { RoundResult } from './engine';

export const MOVE_TYPES: readonly MoveType[] = [
  'diagnose',
  'mitigate',
  'escalate',
  'communicate',
  'negotiate',
  'document',
  'design',
  'ask',
  'estimate',
  'review',
  'plan',
];

/** The locale key of a move's label. */
export const moveKey = (m: MoveType): string => `ui.battle.move.${m}`;

/**
 * The move a round's cards get when content names none: what the round asks for. A trade-off
 * is a design choice in an interview and a negotiation in a meeting; in an incident it can be
 * anything (diagnose, mitigate, escalate), so it stays unlabelled rather than mislabelled.
 */
export function derivedMove(kind: BattleKind, round: BattleRound): MoveType | null {
  switch (round.type) {
    case 'clarify':
      return 'ask';
    case 'estimate':
      return 'estimate';
    case 'flaw':
      return 'review';
    case 'order':
      return 'plan';
    case 'tradeoff':
      // a guardian of the prompt tower is talked to: every approach is something you ask it; a
      // Tech Leader asks about anything, so like an incident's its cards stay unlabelled
      return kind === 'design' ? 'design' : kind === 'stakeholder' ? 'negotiate' : kind === 'guardian' ? 'ask' : null;
    case 'command':
      // a typed line has no card to label
      return null;
  }
}

/** The label on one card: its own move, else the round's, else the derived one (or none). */
export function moveOf(kind: BattleKind, round: BattleRound, id: string): MoveType | null {
  if (round.type === 'command') return null;
  const card = round.type === 'order' ? round.items.find((i) => i.id === id) : round.options.find((o) => o.id === id);
  return card?.move ?? round.move ?? derivedMove(kind, round);
}

/** What stands in the war room: a person, or for an incident the wall screen with the failing system. */
export const lookOf = (kind: BattleKind): 'person' | 'screen' => (kind === 'incident' ? 'screen' : 'person');

export interface OpponentKeys {
  /** full locale key of the name on the plate, or null for the giver's own name (the game knows it) */
  name: string | null;
  /** full locale key of the opponent's meter label */
  meter: string;
  /** full locale key of the opening line; a default takes {name} */
  encounter: string;
}

/** The locale key of a battle's flagged opening line (content/wild-encounters.yaml). */
export const wildKey = (quest: string): string => `wild.${quest}`;

/**
 * The opponent's keys, with the defaults filled in. `wild` lists the battles that have a flagged
 * "A wild ... appeared!" line (the bundle's `wild`, src/core/flags.ts); while the release flag is
 * on, such a battle opens with it instead of its own line. With the flag off, nothing changes.
 */
export function opponentOf(quest: string, spec: BattleSpec, wild: readonly string[] = [], wildOn: boolean = WILD_ENCOUNTERS): OpponentKeys {
  const o = spec.opponent ?? {};
  const own = o.encounter !== undefined ? questKey(quest, o.encounter) : `ui.battle.encounter.${spec.kind}`;
  return {
    name: o.name !== undefined ? questKey(quest, o.name) : spec.kind === 'incident' ? questKey(quest, spec.attacker) : null,
    meter: o.meter !== undefined ? questKey(quest, o.meter) : `ui.battle.pressure.${spec.kind}`,
    encounter: wildOn && wild.includes(quest) ? wildKey(quest) : own,
  };
}

/** The opponent's line this turn, as a full key: the round's attack, else its question. */
export const attackOf = (quest: string, round: BattleRound): string => questKey(quest, round.attack ?? round.prompt[round.prompt.length - 1]!);

/**
 * What kind of hit an answer was. A perfect answer hits (a critical hit where content marks
 * one), a half-right answer lands partly and also costs some Confidence, a wrong one misses
 * and costs Confidence. The words and numbers come from the result; this only names it.
 */
export type HitKind = 'crit' | 'hit' | 'partial' | 'miss';

export function hitOf(r: Pick<RoundResult, 'quality' | 'crit'>): HitKind {
  if (r.quality >= 1) return r.crit ? 'crit' : 'hit';
  return r.quality > 0 ? 'partial' : 'miss';
}

/** The locale key of the line on the opponent when the battle is won (no one faints: the work is done). */
export const stampKey = (kind: BattleKind): string => `ui.battle.stamp.${kind}`;

/** The opponent's meter after each answer so far, from its maximum: the incident screen draws it as a graph. */
export function trail(max: number, deltas: readonly number[]): number[] {
  const out = [max];
  for (const d of deltas) out.push(Math.max(0, Math.min(max, out[out.length - 1]! + d)));
  return out;
}
