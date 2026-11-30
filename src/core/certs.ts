// Certificates (DESIGN.md, Badges, certificates and the library): hands-on terminal exams modelled
// on real exams' public objectives, under our own names (CK8A, CK8D, FCSA, FCE; Mark, 1 Dec 2026).
// Passing a certificate's exam quest grants it, once; the Certificates tab shows each with its small
// "modelled on" line. Pure: every function takes a GameState and returns a new one.

import type { CertificateSpec, ContentBundle } from '../content/types';
import type { GameState } from './save';

export type CertsContent = Partial<Pick<ContentBundle, 'certificates' | 'quests'>>;

const list = (c: CertsContent): readonly CertificateSpec[] => c.certificates?.certificates ?? [];

/** The certificate whose exam is this quest, if any. */
export const certOfExam = (content: CertsContent, questId: string): CertificateSpec | undefined => list(content).find((c) => c.exam === questId);

/** What finishing this quest grants: the certificate it examines, once. */
export function grantCert(game: GameState, content: CertsContent, questId: string): { game: GameState; cert: string | null } {
  const c = certOfExam(content, questId);
  if (!c || game.certs.includes(c.id)) return { game, cert: null };
  return { game: { ...game, certs: [...game.certs, c.id] }, cert: c.id };
}

/** A loaded save, fitted to the content: an exam that is done always shows its certificate. */
export function fitCerts(game: GameState, content: CertsContent): GameState {
  let next = game;
  for (const c of list(content)) if (game.quests[c.exam] === 'done' && !next.certs.includes(c.id)) next = { ...next, certs: [...next.certs, c.id] };
  return next;
}

export type CertState = 'earned' | 'open' | 'locked';

export interface CertCard {
  id: string;
  name: string;
  fullName: string;
  modelledOn: { exam: string; owner: string };
  description: string;
  domains: string;
  where: string;
  state: CertState;
}

/** Everything the Certificates tab draws. `examState` says whether an exam quest is open yet. */
export function certCards(game: GameState, content: CertsContent, examState: (questId: string) => string): { cards: CertCard[]; earned: number; total: number } {
  const cards = list(content).map((c): CertCard => ({
    id: c.id,
    name: c.name,
    fullName: c.full_name,
    modelledOn: c.modelled_on,
    description: c.description,
    domains: c.domains,
    where: c.where,
    state: game.certs.includes(c.id) ? 'earned' : examState(c.exam) === 'locked' ? 'locked' : 'open',
  }));
  return { cards, earned: cards.filter((c) => c.state === 'earned').length, total: cards.length };
}
