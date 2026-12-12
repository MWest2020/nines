// The new-game intro (release flag newGameIntro, src/core/flags.ts; DESIGN.md, The new-game intro). Pure:
// the three answers the mentor asks for (name, boy/girl/rather not say, age), how they are cleaned and kept
// in the save, who waits downstairs (decided by the age and the gender, never asked), and where the intro
// stands.
//
// The answers stay in the save on the device, like the language or the outfit; nothing here is sent
// anywhere, and the mentor hint (src/game/hints/) never reads them.

import type { Outfit } from './drip';
import type { GameState } from './save';

export type Gender = 'boy' | 'girl' | 'unsaid';
/** Who waits downstairs (Mark, 12 Dec 2026): mom under 18; from 18 a boy's wife or a girl's husband; mom for
 *  "rather not say" at any age, the kid's version of the story. */
export type Household = 'mom' | 'wife' | 'husband';
/** new: a new game that has not seen the intro; home: answered, the morning talk downstairs still to
 *  come; done: past the intro, or a save from before it (save format 13). */
export type IntroStage = 'new' | 'home' | 'done';

export interface Profile {
  /** what the game calls the player: "Nines" unless they typed another name */
  name: string;
  gender: Gender;
  /** in whole years */
  age: number;
  household: Household;
}

export interface IntroAnswers {
  name: string;
  gender: Gender;
  age: number;
}

/** The player's name until they type another: the name the game always had. */
export const DEFAULT_NAME = 'Nines';
/** Long enough for most first names, short enough for the dialogue box's name tab. */
export const NAME_MAX = 12;
export const ADULT_AGE = 18;
export const AGE_MIN = 1;
export const AGE_MAX = 120;
export const GENDERS: readonly Gender[] = ['boy', 'girl', 'unsaid'];
export const HOUSEHOLDS: readonly Household[] = ['mom', 'wife', 'husband'];

/** The maps of the player's home (content/maps, release newGameIntro) and the spawn a new game wakes at. */
export const HOME_MAPS: readonly string[] = ['home-upstairs', 'home-downstairs'];
/** The street the home stands on (release newGameIntro), next to Junior Village, with the neighbours. */
export const HOME_STREET = 'loopback-lane';
export const HOME_START = { map: 'home-upstairs', point: 'home-start' } as const;
/** Downstairs, where the morning talk starts on arrival. */
export const DOWNSTAIRS = 'home-downstairs';
/** The NPC (content/npcs/home-<who>) who stands downstairs for each answer; their `appears` says which. */
export const HOUSEHOLD_NPC: Readonly<Record<Household, string>> = { mom: 'home-mom', wife: 'home-wife', husband: 'home-husband' };

/**
 * The letters a name may use: what the pixel font draws (src/game/ui/glyphs.json), without braces or
 * anything that reads as markup or a placeholder. Everything else is left out as it is typed.
 */
const NAME_CHAR = /[A-Za-z0-9 .'_\-éèëêáàäíïóöúüçñ]/;

/** Accented capitals the pixel font has no glyph for: written without the accent (É becomes E). */
const UPPER_ACCENTED = /[ÉÈËÊÁÀÄÍÏÓÖÚÜÇÑ]/;

/** A typed name made safe: allowed characters only, spaces evened out, at most NAME_MAX; empty is "Nines". */
export function cleanName(raw: unknown): string {
  if (typeof raw !== 'string') return DEFAULT_NAME;
  const folded = [...raw.normalize('NFC')].map((c) => (UPPER_ACCENTED.test(c) ? c.normalize('NFD')[0]! : c));
  const kept = folded.filter((c) => NAME_CHAR.test(c)).join('');
  const name = kept.replace(/\s+/g, ' ').trim().slice(0, NAME_MAX).trim();
  return name === '' ? DEFAULT_NAME : name;
}

/** A typed age as whole years, or null when it is not one (empty, a fraction, out of range). */
export function parseAge(raw: unknown): number | null {
  const n = typeof raw === 'number' ? raw : typeof raw === 'string' && /^\s*\d{1,3}\s*$/.test(raw) ? Number(raw.trim()) : NaN;
  return Number.isInteger(n) && n >= AGE_MIN && n <= AGE_MAX ? n : null;
}

export const isAdult = (age: number): boolean => age >= ADULT_AGE;

/**
 * Who waits downstairs (Mark's mail of 12 Dec 2026: "the spouse is opposite gender [...] Otherwise just the
 * kid"): under 18 mom; from 18 a boy's wife and a girl's husband; "rather not say" keeps the kid's version,
 * mom downstairs, at any age. Never asked: the age and the gender decide.
 */
export function householdFor(age: number, gender: Gender): Household {
  if (!isAdult(age)) return 'mom';
  if (gender === 'boy') return 'wife';
  if (gender === 'girl') return 'husband';
  return 'mom';
}

/**
 * The starting look for the answer (DESIGN.md, Drip): short hair for a boy, long hair for a girl, the
 * default look for "rather not say". Only the hair changes, never a lock: the wardrobe changes
 * anything, for anyone, from the first minute.
 */
export function introLook(outfit: Outfit, gender: Gender): Outfit {
  if (gender === 'boy') return outfit.hair === 'short' ? outfit : { ...outfit, hair: 'short' };
  if (gender === 'girl') return outfit.hair === 'long' ? outfit : { ...outfit, hair: 'long' };
  return outfit;
}

/** The answers as they are kept: cleaned, the household decided by the age and the gender. */
export function profileOf(answers: IntroAnswers): Profile {
  const age = parseAge(answers.age) ?? ADULT_AGE;
  const gender = GENDERS.includes(answers.gender) ? answers.gender : 'unsaid';
  return { name: cleanName(answers.name), gender, age, household: householdFor(age, gender) };
}

/**
 * Does this game open with the intro? Only in a build with the flag, only a new game (intro "new") that
 * has entered no map yet, or only its home (the page was reloaded before the questions were answered): a
 * save from before (format 12 and older, migrated to "done") and a game started while the flag was off
 * and played since never see it.
 */
export function needsIntro(game: Pick<GameState, 'intro' | 'ticks' | 'player'>, on: boolean): boolean {
  return on && game.intro === 'new' && (game.ticks === 0 || HOME_MAPS.includes(game.player.map));
}

/**
 * The answers given: kept in the save, the intro at "home" (the morning talk downstairs comes next). A
 * new game also gets the look for the answer; a replay keeps the outfit the player chose since.
 */
export function withProfile(game: GameState, answers: IntroAnswers, replay = false): GameState {
  const profile = profileOf(answers);
  const outfit = replay ? game.outfit : introLook(game.outfit, profile.gender);
  return { ...game, profile, intro: 'home', outfit };
}

/** The morning talk downstairs was had: the intro is done. */
export function finishIntro(game: GameState): GameState {
  return game.intro === 'done' ? game : { ...game, intro: 'done' };
}

/** What the game calls the player. */
export function playerName(game: Pick<GameState, 'profile'>): string {
  return game.profile?.name ?? DEFAULT_NAME;
}

/** Who waits downstairs, or null before the questions were answered. */
export function householdOf(game: Pick<GameState, 'profile'>): Household | null {
  return game.profile?.household ?? null;
}

/** A stored intro stage; anything else is "done" (no intro rather than one shown again by surprise). */
export function repairIntroStage(v: unknown): IntroStage {
  return v === 'new' || v === 'home' ? v : 'done';
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * A stored profile, checked: the name cleaned, a known gender (else "rather not say"), a whole age in
 * range (else no profile at all), and the household decided again by the rule (householdFor), whatever was
 * stored. That is also the migration of the first intro's saves, which asked an adult who was at home: a
 * stored "partner" (or a wife or husband that no longer fits the gender) becomes what the rule says, so
 * an adult who would rather not say gets mom, the kid's version. No format change: it runs on every load.
 */
export function repairProfile(v: unknown): Profile | null {
  if (!isObj(v)) return null;
  const age = parseAge(v['age']);
  if (age === null) return null;
  const gender = GENDERS.includes(v['gender'] as Gender) ? (v['gender'] as Gender) : 'unsaid';
  return { name: cleanName(v['name']), gender, age, household: householdFor(age, gender) };
}
