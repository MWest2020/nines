// Challenge mode (DESIGN.md, Challenge mode; docs/explanation/learning-games-analysis.md, top 10
// #6, after the idea of challenge labs that drop the step-by-step instructions; nothing of theirs is
// used). A done terminal quest whose scenario has `challenge: {goal: <key>}` can be played again with
// only that goal sentence: no objectives list, no free-text notes, no quick commands, no hints and
// no AI. Winning one puts a star in the save (`stars`, format 12). A star is cosmetic: it never
// pays, costs or unlocks anything. Pure.

import { questKey, type ContentBundle, type QuestEntry } from '../content/types';
import type { Translate } from './i18n';
import type { GameState } from './save';

/** Has this quest a challenge mode? */
export const hasChallenge = (quest: QuestEntry): boolean => quest.scenario?.challenge !== undefined;

/** The goal sentence's full locale key, or null without a challenge. */
export const goalKey = (quest: QuestEntry): string | null => (quest.scenario?.challenge ? questKey(quest.id, quest.scenario.challenge.goal) : null);

/** Did this save win the quest's challenge? */
export const hasStar = (game: GameState, quest: string): boolean => game.stars.includes(quest);

/** A won challenge: the star is kept once; `first` says whether this win earned it. */
export function recordStar(game: GameState, quest: string): { game: GameState; first: boolean } {
  if (hasStar(game, quest)) return { game, first: false };
  return { game: { ...game, stars: [...game.stars, quest] }, first: true };
}

/** The panel's one line in a challenge: done once every objective that counts is done. */
export function goalDone(objectives: readonly { done: boolean; skipped?: true }[]): boolean {
  const counted = objectives.filter((o) => !o.skipped);
  return counted.length > 0 && counted.every((o) => o.done);
}

/** The win card's star line: a new star, one already had, or (the test route) none kept. */
export function starLine(t: Translate, run: { recorded: boolean; first: boolean }): string {
  if (!run.recorded) return t('ui.challenge.star_route');
  return t(run.first ? 'ui.challenge.star_new' : 'ui.challenge.star_again');
}

export type StarState = 'star' | 'open' | 'locked';

export interface StarRow {
  quest: string;
  /** the quest's title (a full locale key) */
  title: string;
  /** star: won in challenge mode; open: the quest is done, the challenge waits; locked: finish the quest first */
  state: StarState;
  /** the goal sentence (a full locale key) */
  goal: string;
}

/** Every quest with a challenge, in content order, and how this save stands on each (the Stars tab). */
export function starRows(game: GameState, content: Pick<ContentBundle, 'quests'>): { rows: StarRow[]; earned: number; total: number } {
  const rows = content.quests.flatMap((q): StarRow[] => {
    const goal = goalKey(q);
    if (goal === null) return [];
    const state: StarState = hasStar(game, q.id) ? 'star' : game.quests[q.id] === 'done' ? 'open' : 'locked';
    return [{ quest: q.id, title: questKey(q.id, q.quest.title), state, goal }];
  });
  return { rows, earned: rows.filter((r) => r.state === 'star').length, total: rows.length };
}
