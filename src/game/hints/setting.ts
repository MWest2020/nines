// The mentor hint's device setting (docs/plans/claude-hints.md, section 5): unset until the player has
// answered the one-time notice, then on or off. Next to the save, never in it, like the controls
// setting: it is about this device and is never transferred. Turning it off also deletes the random id.
// Only a build with the release flag mentorHints carries this file (src/core/flags.ts).

import { browserStorage } from '../storage';

const KEY = 'nines.hints.mentor';
const ID_KEY = 'nines.hints.id';

export type MentorSetting = 'on' | 'off' | 'ask';

let storage: ReturnType<typeof browserStorage> | null = null;
const store = () => (storage ??= browserStorage());
/** Remove a key (localStorage), or blank it (the memory fallback has no removeItem). */
const forget = (key: string): void => {
  const s = store();
  if ('removeItem' in s && typeof s.removeItem === 'function') (s as Storage).removeItem(key);
  else s.setItem(key, '');
};

export function mentorSetting(): MentorSetting {
  const v = store().getItem(KEY);
  return v === 'on' || v === 'off' ? v : 'ask';
}

/** The player's answer to the notice, or the menu's choice. Off forgets the random id. */
export function setMentor(value: MentorSetting): void {
  try {
    if (value === 'ask') forget(KEY);
    else store().setItem(KEY, value);
    if (value !== 'on') forget(ID_KEY);
  } catch {
    // storage refused: the setting lasts until the page closes (the memory fallback)
  }
}

/** The menu's row: on to off, and off (or not yet answered) to "ask me", so turning it back on always
 *  shows the notice again before anything is sent. */
export function cycleMentor(): MentorSetting {
  const next: MentorSetting = mentorSetting() === 'on' ? 'off' : 'ask';
  setMentor(next);
  return next;
}

/** The random id for the Worker's caps: made once, at opt-in, from 16 random bytes. */
export function mentorId(make: () => string): string {
  const v = store().getItem(ID_KEY);
  if (v && /^[0-9a-f]{32}$/.test(v)) return v;
  const id = make();
  try {
    store().setItem(ID_KEY, id);
  } catch {
    // no storage: a new id each visit, which only makes the caps count per visit
  }
  return id;
}

/** The menu row's texts, in the code on purpose: content/ ships in every build, this only with the flag. */
export const MENTOR_MENU = {
  en: { label: 'Mentor hints', on: 'on', off: 'off', ask: 'ask me' },
  nl: { label: 'Mentor-hints', on: 'aan', off: 'uit', ask: 'vraag het' },
} as const;
