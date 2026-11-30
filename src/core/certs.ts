// Certificates (DESIGN.md, Certificates and the library): in-world certificates with our own names,
// themed on real exam topics. Each has a short study, read at a study desk, and an exam, which is an
// ordinary battle quest: the study opens the exam (its `available_when` asks `studied("<id>")`), and
// winning the exam grants the certificate. The local boss's quest grants a title the same way.
// Pure: every function takes a GameState and returns a new one.

import type { CertificateSpec, CertificatesSpec, ContentBundle, Stage, TitleSpec } from '../content/types';
import type { GameState } from './save';

export type CertsContent = { certificates: CertificatesSpec };

const certs = (c: Partial<CertsContent>): readonly CertificateSpec[] => c.certificates?.certificates ?? [];
const titles = (c: Partial<CertsContent>): readonly TitleSpec[] => c.certificates?.titles ?? [];

/** The certificate whose exam is this quest, if any. */
export const certOfExam = (content: Partial<CertsContent>, questId: string): CertificateSpec | undefined => certs(content).find((c) => c.exam === questId);

/** The title this quest grants, if any. */
export const titleOfQuest = (content: Partial<CertsContent>, questId: string): TitleSpec | undefined => titles(content).find((t) => t.quest === questId);

export type StudyRefusal = 'unknown';

/**
 * The study of a certificate was read to its last page: its exam is offered from now on. Reading it
 * again changes nothing (the same state comes back, so nothing is saved twice).
 */
export function study(game: GameState, content: CertsContent, certId: string): { ok: true; game: GameState; first: boolean } | { ok: false; game: GameState; reason: StudyRefusal } {
  if (!certs(content).some((c) => c.id === certId)) return { ok: false, game, reason: 'unknown' };
  if (game.studied.includes(certId)) return { ok: true, game, first: false };
  return { ok: true, game: { ...game, studied: [...game.studied, certId] }, first: true };
}

/**
 * What finishing this quest grants: the certificate it examines and the title it carries, each once.
 * core/game.ts pay() calls this when a quest is done, so a won exam is paid (money, XP) and certified
 * in one step.
 */
export function grant(game: GameState, content: Partial<CertsContent>, questId: string): { game: GameState; cert: string | null; title: string | null } {
  const c = certOfExam(content, questId);
  const t = titleOfQuest(content, questId);
  const cert = c && !game.certs.includes(c.id) ? c.id : null;
  const title = t && !game.titles.includes(t.id) ? t.id : null;
  if (!cert && !title) return { game, cert: null, title: null };
  return {
    game: {
      ...game,
      ...(cert ? { certs: [...game.certs, cert] } : {}),
      ...(title ? { titles: [...game.titles, title] } : {}),
    },
    cert,
    title,
  };
}

/**
 * A loaded save, fitted to the content: an exam (or the boss) that is done grants what it grants, so
 * a save never shows a won exam without its certificate (a hand-edited save, a save from a build that
 * paid before granting). A certificate the content no longer has stays in the save and is ignored,
 * like a quest that is gone; a study of one that is earned needs no keeping but does no harm either.
 */
export function fitCerts(game: GameState, content: Pick<ContentBundle, 'certificates'>): GameState {
  let next = game;
  for (const c of certs(content)) if (game.quests[c.exam] === 'done' && !next.certs.includes(c.id)) next = { ...next, certs: [...next.certs, c.id] };
  for (const t of titles(content)) if (game.quests[t.quest] === 'done' && !next.titles.includes(t.id)) next = { ...next, titles: [...next.titles, t.id] };
  return next;
}

/** One certificate as the Certificates screen shows it. */
export interface CertCard {
  id: string;
  title: string;
  description: string;
  where: string;
  seal: number;
  stage: Stage;
  earned: boolean;
  studied: boolean;
}

export interface CaseView {
  /** per stage that has certificates, in stage order */
  stages: { stage: Stage; certs: CertCard[] }[];
  /** titles are words, not seals */
  titles: { id: string; title: string; description: string; where: string; earned: boolean }[];
  earned: number;
  total: number;
}

const STAGES: readonly Stage[] = ['junior', 'medior', 'senior'];

/** Everything the Certificates screen draws, from the save and the content. */
export function certCase(game: GameState, content: CertsContent): CaseView {
  const card = (c: CertificateSpec): CertCard => ({
    id: c.id,
    title: c.title,
    description: c.description,
    where: c.where,
    seal: c.seal,
    stage: c.stage,
    earned: game.certs.includes(c.id),
    studied: game.studied.includes(c.id),
  });
  const stages = STAGES.map((stage) => ({ stage, certs: certs(content).filter((c) => c.stage === stage).map(card) })).filter((s) => s.certs.length > 0);
  const all = stages.flatMap((s) => s.certs);
  return {
    stages,
    titles: titles(content).map((t) => ({ id: t.id, title: t.title, description: t.description, where: t.where, earned: game.titles.includes(t.id) })),
    earned: all.filter((c) => c.earned).length,
    total: all.length,
  };
}
