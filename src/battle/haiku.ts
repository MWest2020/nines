// The haiku hint (the turn layer's backpack, src/battle/turns.ts): a hint in three short lines that points
// the way without giving the answer (AGENTS.md: a hint must be worth its token). It is paid like any hint,
// one AI token through core/tokens.ts, under the key haikuKey(round), so it scales the reward down the same
// way and a round's haiku paid once stays paid. Pure: what it does is decided here, the words are locale keys.
//
//   cards (pick one, pick many, a range)  one wrong card is struck out
//   an order                              the first step is put in its place
//   a typed command                       the tool (the command's first word) is named

import type { BattleRound } from '../content/types';

/** The hint key a round's haiku is paid under (core/tokens.ts counts it like a battle's own hints). */
export const haikuKey = (round: string): string => `haiku:${round}`;

export type Haiku = { kind: 'strike'; card: string } | { kind: 'first'; card: string } | { kind: 'tool'; word: string };

/** The three lines of each kind of haiku, as locale keys. */
export const HAIKU_LINES: Readonly<Record<Haiku['kind'], readonly string[]>> = {
  strike: ['ui.battle.haiku.strike.1', 'ui.battle.haiku.strike.2', 'ui.battle.haiku.strike.3'],
  first: ['ui.battle.haiku.first.1', 'ui.battle.haiku.first.2', 'ui.battle.haiku.first.3'],
  tool: ['ui.battle.haiku.tool.1', 'ui.battle.haiku.tool.2', 'ui.battle.haiku.tool.3'],
};

/** What a haiku does for this round, with its cards in the order shown; null when it has nothing to give. */
export function haikuFor(round: BattleRound, cards: readonly string[]): Haiku | null {
  if (round.type === 'command') {
    const words = (round.accept[0] ?? '').trim().split(/\s+/);
    const word = words[0] === 'sudo' ? words[1] : words[0];
    return word ? { kind: 'tool', word } : null;
  }
  if (round.type === 'order') {
    const first = round.items[0];
    // equal ranks may come in either order: then no step is "the" first one
    if (!first || (round.items[1] && first.rank !== undefined && round.items[1].rank === first.rank)) return null;
    return { kind: 'first', card: first.id };
  }
  const grade = (id: string) => round.options.find((o) => o.id === id)?.grade;
  // a weak card first; a pick-one round with none strikes a half-right one (never the best)
  const weak = cards.find((id) => grade(id) === 'weak');
  if (weak) return { kind: 'strike', card: weak };
  const pickOne = round.type !== 'clarify' || (round.pick ?? 1) === 1;
  const fair = pickOne ? cards.find((id) => grade(id) === 'fair') : undefined;
  return fair ? { kind: 'strike', card: fair } : null;
}
