// Badges (DESIGN.md, Badges, certificates and the library): in-world badges with our own names,
// themed on real exam topics (they were called certificates until Mark's playtest of 30 Nov 2026).
// Each has a short study, read at a study desk, and an exam, which is an ordinary battle quest: the
// study opens the exam (its `available_when` asks `studied("<id>")`), and winning the exam grants the
// badge. The local boss's quest grants a title the same way.
// Pure: every function takes a GameState and returns a new one.

import type { BadgeSpec, BadgesSpec, ContentBundle, LeaderBadgeSpec, Stage, TitleSpec } from '../content/types';
import type { GameState } from './save';

export type BadgesContent = { badges: BadgesSpec };

const badges = (c: Partial<BadgesContent>): readonly BadgeSpec[] => c.badges?.badges ?? [];
const titles = (c: Partial<BadgesContent>): readonly TitleSpec[] => c.badges?.titles ?? [];
const leaders = (c: Partial<BadgesContent>): readonly LeaderBadgeSpec[] => c.badges?.leaders ?? [];

/** The Tech Leader's badge this quest grants, if any (Mark, 15 Dec 2026, #160; release flag worldMap). */
export const badgeOfLeader = (content: Partial<BadgesContent>, questId: string): LeaderBadgeSpec | undefined => leaders(content).find((c) => c.quest === questId);

/** A badge of either kind by id: a desk's (its exam) or a Tech Leader's. */
export const anyBadge = (content: Partial<BadgesContent>, id: string): { title: string } | undefined => badges(content).find((c) => c.id === id) ?? leaders(content).find((c) => c.id === id);

/** The badge whose exam is this quest, if any. */
export const badgeOfExam = (content: Partial<BadgesContent>, questId: string): BadgeSpec | undefined => badges(content).find((c) => c.exam === questId);

/** The title this quest grants, if any. */
export const titleOfQuest = (content: Partial<BadgesContent>, questId: string): TitleSpec | undefined => titles(content).find((t) => t.quest === questId);

export type StudyRefusal = 'unknown';

/**
 * The study of a badge was read to its last page: its exam is offered from now on. Reading it
 * again changes nothing (the same state comes back, so nothing is saved twice).
 */
export function study(game: GameState, content: BadgesContent, badgeId: string): { ok: true; game: GameState; first: boolean } | { ok: false; game: GameState; reason: StudyRefusal } {
  if (!badges(content).some((c) => c.id === badgeId)) return { ok: false, game, reason: 'unknown' };
  if (game.studied.includes(badgeId)) return { ok: true, game, first: false };
  return { ok: true, game: { ...game, studied: [...game.studied, badgeId] }, first: true };
}

/**
 * What finishing this quest grants: the badge it examines and the title it carries, each once.
 * core/game.ts pay() calls this when a quest is done, so a won exam is paid (money, XP) and badged
 * in one step.
 */
export function grant(game: GameState, content: Partial<BadgesContent>, questId: string): { game: GameState; badge: string | null; title: string | null } {
  const c = badgeOfExam(content, questId) ?? badgeOfLeader(content, questId);
  const t = titleOfQuest(content, questId);
  const badge = c && !game.badges.includes(c.id) ? c.id : null;
  const title = t && !game.titles.includes(t.id) ? t.id : null;
  if (!badge && !title) return { game, badge: null, title: null };
  return {
    game: {
      ...game,
      ...(badge ? { badges: [...game.badges, badge] } : {}),
      ...(title ? { titles: [...game.titles, title] } : {}),
    },
    badge,
    title,
  };
}

/**
 * A loaded save, fitted to the content: an exam (or the boss) that is done grants what it grants, so
 * a save never shows a won exam without its badge (a hand-edited save, a save from a build that
 * paid before granting). A badge the content no longer has stays in the save and is ignored,
 * like a quest that is gone; a study of one that is earned needs no keeping but does no harm either.
 */
export function fitBadges(game: GameState, content: Pick<ContentBundle, 'badges'>): GameState {
  let next = game;
  for (const c of badges(content)) if (game.quests[c.exam] === 'done' && !next.badges.includes(c.id)) next = { ...next, badges: [...next.badges, c.id] };
  for (const t of titles(content)) if (game.quests[t.quest] === 'done' && !next.titles.includes(t.id)) next = { ...next, titles: [...next.titles, t.id] };
  for (const c of leaders(content)) if (game.quests[c.quest] === 'done' && !next.badges.includes(c.id)) next = { ...next, badges: [...next.badges, c.id] };
  return next;
}

/** One badge as the Badges screen shows it. */
export interface BadgeCard {
  id: string;
  title: string;
  description: string;
  where: string;
  seal: number;
  stage: Stage;
  earned: boolean;
  studied: boolean;
  /** a Tech Leader's badge: earned by beating the leader, never studied */
  leader?: boolean;
}

export interface CaseView {
  /** per stage that has badges, in stage order */
  stages: { stage: Stage; badges: BadgeCard[] }[];
  /** titles are words, not seals */
  titles: { id: string; title: string; description: string; where: string; earned: boolean }[];
  earned: number;
  total: number;
}

const STAGES: readonly Stage[] = ['junior', 'medior', 'senior'];

/** Everything the Badges screen draws, from the save and the content. */
export function badgeCase(game: GameState, content: BadgesContent): CaseView {
  const card = (c: BadgeSpec): BadgeCard => ({
    id: c.id,
    title: c.title,
    description: c.description,
    where: c.where,
    seal: c.seal,
    stage: c.stage,
    earned: game.badges.includes(c.id),
    studied: game.studied.includes(c.id),
  });
  const leaderCard = (c: LeaderBadgeSpec): BadgeCard => ({ id: c.id, title: c.title, description: c.description, where: c.where, seal: c.seal, stage: c.stage, earned: game.badges.includes(c.id), studied: false, leader: true });
  // a town's row: its desks' badges, then its Tech Leader's
  const stages = STAGES.map((stage) => ({ stage, badges: [...badges(content).filter((c) => c.stage === stage).map(card), ...leaders(content).filter((c) => c.stage === stage).map(leaderCard)] })).filter((s) => s.badges.length > 0);
  const all = stages.flatMap((s) => s.badges);
  return {
    stages,
    titles: titles(content).map((t) => ({ id: t.id, title: t.title, description: t.description, where: t.where, earned: game.titles.includes(t.id) })),
    earned: all.filter((c) => c.earned).length,
    total: all.length,
  };
}
