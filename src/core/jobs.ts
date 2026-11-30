// Jobs (DESIGN.md, Senior Metropolis): the companies in Senior Metropolis hire the player. A
// company's interview is an ordinary battle quest; winning it puts the company in the save's `jobs`
// (format 9), which gives the player its job title and opens its assignments (their available_when
// asks hired("<id>")). A player may work for several companies: each hire is kept, in order.
// Pure: every function takes a GameState and returns a new one.

import type { CompaniesSpec, CompanySpec } from '../content/types';
import type { GameState } from './save';

export type JobsContent = { companies: CompaniesSpec };

const companies = (c: Partial<JobsContent>): readonly CompanySpec[] => c.companies?.companies ?? [];

/** The company whose hiring interview is this quest, if any. */
export const companyOfInterview = (content: Partial<JobsContent>, questId: string): CompanySpec | undefined =>
  companies(content).find((c) => c.interview === questId);

/**
 * What finishing this quest hires the player for: the company whose interview it is, once.
 * core/game.ts pay() calls this, so a won interview is paid and hired in one step.
 */
export function hire(game: GameState, content: Partial<JobsContent>, questId: string): { game: GameState; job: string | null } {
  const c = companyOfInterview(content, questId);
  if (!c || game.jobs.includes(c.id)) return { game, job: null };
  return { game: { ...game, jobs: [...game.jobs, c.id] }, job: c.id };
}

/**
 * A loaded save, fitted to the content: a won interview always shows its job (a hand-edited save,
 * or one from a build that paid before hiring), in the companies' order. A company the content no
 * longer has stays in the save and is ignored, like a quest that is gone.
 */
export function fitJobs(game: GameState, content: Partial<JobsContent>): GameState {
  const missing = companies(content).filter((c) => game.quests[c.interview] === 'done' && !game.jobs.includes(c.id));
  return missing.length === 0 ? game : { ...game, jobs: [...game.jobs, ...missing.map((c) => c.id)] };
}

/** The jobs the player holds, as the Certificates screen shows them: a title and a company, each a locale key. */
export function jobsHeld(game: GameState, content: Partial<JobsContent>): { company: string; name: string; title: string }[] {
  return game.jobs.flatMap((id) => {
    const c = companies(content).find((x) => x.id === id);
    return c ? [{ company: c.id, name: c.name, title: c.title }] : [];
  });
}
