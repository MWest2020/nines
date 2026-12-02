// Par on terminal quests (DESIGN.md, Par; docs/explanation/learning-games-analysis.md, top 10 #2):
// a scenario may give a `par`, the commands a good play types. The win card says "4 commands,
// par 3", and the save keeps the fewest commands per quest (`par`, format 11). A cosmetic score:
// it never costs anything, never pays anything and never blocks anything. Pure.

import type { Translate } from './i18n';
import type { GameState } from './save';

/** The fewest commands this save solved the quest in, or null when it never recorded one. */
export const bestRun = (game: GameState, quest: string): number | null => (Object.hasOwn(game.par, quest) ? game.par[quest]! : null);

/** A won run's command count is kept when it beats the best; `prev` is the best before this run. */
export function recordRun(game: GameState, quest: string, commands: number): { game: GameState; prev: number | null } {
  const prev = bestRun(game, quest);
  if (!Number.isInteger(commands) || commands < 0) return { game, prev };
  if (prev !== null && commands >= prev) return { game, prev };
  return { game: { ...game, par: { ...game.par, [quest]: commands } }, prev };
}

/**
 * The win card's par line: "4 commands, par 3." ("On par." or "Under par!" when it is), and when
 * the run was recorded "New best." or "Your best: 3." A run that records nothing (the test route)
 * gets no best.
 */
export function parLine(t: Translate, run: { commands: number; par: number; recorded: boolean; prev: number | null }): string {
  const parts = [t(run.commands === 1 ? 'ui.par.line_one' : 'ui.par.line', { count: run.commands, par: run.par })];
  if (run.commands < run.par) parts.push(t('ui.par.under'));
  else if (run.commands === run.par) parts.push(t('ui.par.on'));
  if (run.recorded && run.prev !== null) {
    if (run.commands < run.prev) parts.push(t('ui.par.new_best'));
    else if (run.prev < run.commands) parts.push(t('ui.par.best', { best: run.prev }));
  }
  return parts.join(' ');
}
