// The arcade's Shell Sprint (DESIGN.md, Senior Metropolis, The arcade): a task in words ("show
// disk usage per file system") and four commands; pick the one that does it. A run is a few cards
// drawn from content/arcade.yaml; a right pick scores 100 plus a speed bonus, a wrong one scores
// nothing and shows the right command. Nothing times out: a slow player scores less, never fails.
// The best score per game is kept in the save (`arcade`, format 9). Pure and seeded: the same save
// and run number deal the same cards in the same order; the clock is passed in.

import type { ArcadeGameSpec } from '../content/types';
import { shuffle } from '../battle/seed';
import type { GameState } from './save';

/** Points for a right pick, and the most a fast one adds on top. */
export const BASE_POINTS = 100;
export const MAX_BONUS = 100;
/** Reading time: the bonus starts to drop only after the first READ_MS of a card. */
export const READ_MS = 4_000;
/** Then it drops by one point every BONUS_STEP_MS: gone ten seconds later. */
export const BONUS_STEP_MS = 100;

export interface ArcadeCard {
  id: string;
  /** locale key */
  task: string;
  /** the four commands on the buttons, shuffled; `answer` is the index of the right one */
  options: string[];
  answer: number;
}

export interface ArcadeRun {
  game: string;
  cards: ArcadeCard[];
  /** the card on screen (cards.length when the run is over) */
  at: number;
  score: number;
  right: number;
  /** what each answered card scored, in order */
  results: { card: string; picked: number; correct: boolean; points: number }[];
}

/** Points for a pick: nothing when wrong; 100 plus a bonus that shrinks with the time it took after
 *  a few seconds to read the task. */
export function points(correct: boolean, ms: number): number {
  if (!correct) return 0;
  const t = Number.isFinite(ms) && ms > 0 ? ms : 0;
  return BASE_POINTS + Math.max(0, MAX_BONUS - Math.floor(Math.max(0, t - READ_MS) / BONUS_STEP_MS));
}

/**
 * A new run: `spec.rounds` cards drawn from the game's cards, each with three of its decoys and the
 * answer in a shuffled order. `key` makes it repeatable (the save's seed and the number of runs).
 */
export function newRun(spec: ArcadeGameSpec, key: string): ArcadeRun {
  const picked = shuffle(spec.cards, `${key}/deal`).slice(0, Math.min(spec.rounds, spec.cards.length));
  const cards = picked.map((c): ArcadeCard => {
    const decoys = shuffle(c.decoys, `${key}/${c.id}/decoys`).slice(0, 3);
    const options = shuffle([c.answer, ...decoys], `${key}/${c.id}/order`);
    return { id: c.id, task: c.task, options, answer: options.indexOf(c.answer) };
  });
  return { game: spec.id, cards, at: 0, score: 0, right: 0, results: [] };
}

export const current = (run: ArcadeRun): ArcadeCard | undefined => run.cards[run.at];
export const finished = (run: ArcadeRun): boolean => run.at >= run.cards.length;

/** Answer the card on screen with the option at `picked`, `ms` after it appeared. A finished run stays as it is. */
export function answer(run: ArcadeRun, picked: number, ms: number): { run: ArcadeRun; correct: boolean; points: number } {
  const card = current(run);
  if (!card) return { run, correct: false, points: 0 };
  const correct = picked === card.answer;
  const p = points(correct, ms);
  return {
    correct,
    points: p,
    run: {
      ...run,
      at: run.at + 1,
      score: run.score + p,
      right: run.right + (correct ? 1 : 0),
      results: [...run.results, { card: card.id, picked, correct, points: p }],
    },
  };
}

/** The best score kept for a game (0 when never played). */
export const bestScore = (game: GameState, gameId: string): number => (Object.hasOwn(game.arcade, gameId) ? game.arcade[gameId]! : 0);

/** A finished run's score is kept when it beats the best; `best` says whether it did. */
export function recordScore(game: GameState, gameId: string, score: number): { game: GameState; best: boolean } {
  const s = Number.isInteger(score) && score > 0 ? score : 0;
  if (s <= bestScore(game, gameId)) return { game, best: false };
  return { game: { ...game, arcade: { ...game.arcade, [gameId]: s } }, best: true };
}
