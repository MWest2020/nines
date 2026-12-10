// The mentor hint's pure part (docs/plans/claude-hints.md; release flag mentorHints, src/core/flags.ts):
// what the game sends for a hint, and what it accepts back. The request carries only what the Worker
// needs: the quest, the language, the hint's number and key, the terminal's last 40 lines after the
// secret stripper (each at most 200 characters), and the player's random id for the caps. Anything else
// the Worker refuses, and anything but a plain hint back is the static hint.

import { redactLines } from './redact';

export const MAX_LINES = 40;
export const MAX_LINE = 200;
const MAX_HINT = 400;

export interface MentorRequest {
  quest: string;
  lang: 'en' | 'nl';
  /** the hint's number in this quest: 1 for the first one unlocked */
  level: number;
  /** the static hint's locale key (hint.status), which the Worker knows */
  hint: string;
  lines: string[];
  id: string;
}

/** The last lines of the screen, as the Worker takes them: no trailing blanks, secrets stripped, 40 at most. */
export function screenLines(screen: readonly string[]): string[] {
  const lines = [...screen];
  while (lines.length > 0 && lines[lines.length - 1]!.trim() === '') lines.pop();
  return redactLines(lines.slice(-MAX_LINES)).map((l) => (l.length > MAX_LINE ? l.slice(0, MAX_LINE) : l));
}

/** The request for one hint; null when something is off (then the static hint, and nothing is sent). */
export function mentorRequest(r: { quest: string; lang: string; level: number; hint: string; screen: readonly string[]; id: string }): MentorRequest | null {
  if (r.lang !== 'en' && r.lang !== 'nl') return null;
  if (!/^[a-z0-9-]{1,48}$/.test(r.quest) || !/^[0-9a-f]{32}$/.test(r.id)) return null;
  if (!Number.isInteger(r.level) || r.level < 1 || !/^[a-z0-9._-]{1,64}$/.test(r.hint)) return null;
  return { quest: r.quest, lang: r.lang, level: Math.min(r.level, 9), hint: r.hint, lines: screenLines(r.screen), id: r.id };
}

/** The hint in the Worker's answer, or null for anything that is not one plain hint. */
export function mentorAnswer(status: number, body: unknown): string | null {
  if (status !== 200 || body === null || typeof body !== 'object') return null;
  const hint = (body as { hint?: unknown }).hint;
  if (typeof hint !== 'string') return null;
  const text = hint.replace(/[\u0000-\u001F\u007F-\u009F\u200B-\u200F\u2028-\u202E\u2066-\u2069]/g, ' ').replace(/\s+/g, ' ').trim();
  return text === '' || text.length > MAX_HINT ? null : text;
}

/** 128 random bits as hex, from 16 random bytes (the game layer supplies them). */
export function playerId(bytes: Uint8Array): string {
  if (bytes.length !== 16) throw new Error('playerId: 16 bytes');
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}
