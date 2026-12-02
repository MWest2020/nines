// Sanne's Thursday CTF night in Kraakwijk (DESIGN.md, Kraakwijk, The CTF board). Pure.
//
// The board is a grid: a column per category, a square per challenge, by points. A square is a
// terminal quest with `ctf: {category, points}` whose machine has a flag (scenario `ctf.flag`, our own
// NINES{...} format); handing it in with `flag submit` wins it. A won square is taken; the score is
// the points of the taken squares. Nothing here moves money or karma: the quests do that, as any
// quest does.

import type { QuestEntry } from '../content/types';
import { questState } from './progress';
import type { GameState } from './save';

/** The board's columns, left to right; a square's `ctf.category` is one of these (the validator
 *  checks), its title the locale key `ctf.category.<id>`. */
export const CTF_CATEGORIES = ['shell', 'encodings', 'logs', 'web'] as const;
export type CtfCategory = (typeof CTF_CATEGORIES)[number];

export interface CtfSquare {
  quest: string;
  points: number;
  taken: boolean;
}

export interface CtfBoard {
  columns: { id: CtfCategory; squares: CtfSquare[] }[];
  score: number;
  total: number;
  taken: number;
  squares: number;
}

/** The board as the save has it: each column's squares by points (then by id), taken or not. */
export function ctfBoard(game: GameState, quests: readonly QuestEntry[]): CtfBoard {
  const specs = quests.map((q) => q.quest);
  const columns = CTF_CATEGORIES.map((id) => ({
    id,
    squares: quests
      .filter((q) => q.quest.ctf?.category === id)
      .map((q) => ({ quest: q.id, points: q.quest.ctf!.points, taken: questState(game, specs, q.id) === 'done' }))
      .sort((a, b) => a.points - b.points || a.quest.localeCompare(b.quest)),
  }));
  const all = columns.flatMap((c) => c.squares);
  return {
    columns,
    score: all.filter((s) => s.taken).reduce((sum, s) => sum + s.points, 0),
    total: all.reduce((sum, s) => sum + s.points, 0),
    taken: all.filter((s) => s.taken).length,
    squares: all.length,
  };
}
