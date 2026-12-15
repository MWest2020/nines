// The save game: one JSON document in localStorage, versioned, migrated forward step by step.
// Nothing leaves the device. Terminal sessions are not saved; a quest's machine starts fresh
// whenever its terminal is opened again.

import type { LocaleId } from '../content/types';
import { DEFAULT_OUTFIT, type Outfit, repairOutfit } from './drip';
import { type IntroStage, type Profile, repairIntroStage, repairProfile } from './intro';
import { clampKarma } from './karma';
import { PAYWALL_ENABLED } from './paywall';
import { repairUnlock } from './unlock';

export const SAVE_KEY = 'nines.save';
/** Unreadable saves are kept as nines.save.unreadable.1, .2, ...: never overwritten. */
export const BACKUP_PREFIX = 'nines.save.unreadable.';
/** The save as it was before an import replaced it (src/core/transfer.ts): nines.save.before-import.1,
 *  .2, ...: never overwritten (on the web an import can be undone by hand in devtools). */
export const IMPORT_BACKUP_PREFIX = 'nines.save.before-import.';
/** Changed by every import: a slot that sees a mark it did not open with stops writing, so a second
 *  tab never saves its old game over an import made in another tab. */
export const IMPORT_MARK_KEY = 'nines.save.import';
export const SAVE_VERSION = 14;
/** AI tokens in a new game, and what a version-2 save is given when it moves to version 3. */
export const START_TOKENS = 3;

export type QuestState = 'active' | 'done';

export interface GameState {
  locale: LocaleId;
  money: number;
  /** XP per roadmap branch */
  xp: Record<string, number>;
  /** quests the player has started or finished; absent = not started */
  quests: Record<string, QuestState>;
  items: string[];
  flags: Record<string, boolean>;
  tech_debt: number;
  /** fixes this save's card orders and pager rolls (battle/seed.ts); chosen once, at a new game */
  seed: number;
  /** pager ticks counted so far (map changes); with the seed it makes pager rolls repeatable */
  ticks: number;
  /** one-off rewards already paid, as "<quest>/<event>", so replaying a terminal never pays twice */
  claimed: string[];
  /** AI tokens: each hint taken costs one (core/tokens.ts) */
  tokens: number;
  /** hints already paid for, per quest, as the hint's locale key: shown free from then on, and
   *  their number scales that quest's reward down */
  hints: Record<string, string[]>;
  /** the career path chosen at Medior City; null until then */
  path: string | null;
  /** -100..100, starts at 0 (core/karma.ts): hustles lower it, pentests and community service raise it */
  karma: number;
  /** times caught on a hustle since the last community service; two strikes is an arrest */
  strikes: number;
  /** times caught on a hustle, ever: with the seed it makes the next risk roll repeatable */
  caught: number;
  /** arrested or questioned by the agency: clearance jobs (bank, enterprise) stay shut until
   *  community service is done */
  probation: boolean;
  /** works as an independent contractor: skips procedures, earns more, pays for damage */
  contractor: boolean;
  /** started before any paywall existed (core/paywall.ts): such a player never pays to pass the
   *  Medior gate. True for every save from before format 5 and for every new game while
   *  PAYWALL_ENABLED is false; true only when stored as `true`. */
  earlyPlayer: boolean;
  /** the supporter unlock (core/unlock.ts): null, 'play' (Google Play), 'appstore' (the App Store) or a web
   *  unlock code. Passes the gate like `earlyPlayer`, but is never turned into it. Repaired to null
   *  when broken; a code's signature is checked at start. */
  unlock: string | null;
  /** what the player wears (core/drip.ts, DESIGN.md, Drip): free looks and owned pieces */
  outfit: Outfit;
  /** badges earned (content/badges.yaml ids; core/badges.ts, DESIGN.md, Badges, certificates and
   *  the library): an exam battle won grants its badge, once. Format 8 and 9 called them `certs`. */
  badges: string[];
  /** certificates earned: hands-on terminal exams modelled on real exams' objectives (since format
   *  10; empty until the exams arrive, in the second part of wave B, #58) */
  certs: string[];
  /** badges whose study the player read to the end: their exam is offered from then on */
  studied: string[];
  /** titles earned (badges.yaml titles): the local boss's, shown with the badges */
  titles: string[];
  /** the player's own shell configuration (DESIGN.md, Your own shell): file name in the home
   *  directory (".bashrc", ".zshrc") -> its text, written into every terminal's home at start */
  dotfiles: Record<string, string>;
  /** the login shell the player chose with chsh (bash until then); zsh where a machine has it */
  shell: 'bash' | 'zsh';
  /** companies that hired the player (content/companies.yaml ids; core/jobs.ts, DESIGN.md, Senior
   *  Metropolis), in the order they did: a won interview hires once and gives the job title */
  jobs: string[];
  /** the arcade's best score per game (content/arcade.yaml ids; core/arcade.ts) */
  arcade: Record<string, number>;
  /** the fewest commands a terminal quest was won in, per quest id (core/par.ts, DESIGN.md, Par;
   *  since format 11): a cosmetic score, never a cost or a reward */
  par: Record<string, number>;
  /** the terminal quests won in challenge mode, a star each (core/challenge.ts, DESIGN.md, Challenge
   *  mode; since format 12): cosmetic, never a cost or a reward */
  stars: string[];
  /** the new-game intro (core/intro.ts, DESIGN.md, The new-game intro; since format 13): "new" for a new
   *  game, "home" once the questions are answered, "done" after the morning talk and for every older save */
  intro: IntroStage;
  /** the intro's answers (name, boy/girl/rather not say, age, and who waits downstairs, which they decide); null until answered. On the
   *  device only, like the rest of the save */
  profile: Profile | null;
  /** the last town walked (or ridden) into: a lost Tech Leader fight sends the player to its café
   *  (docs/explanation/world-map.md, Losing; since format 14). A town id of content/roadmap.yaml */
  lastTown: string;
  /** towns reached at least once (since format 14): a road walked stays open (core/game.ts roadOpen) */
  visited: string[];
  /** what the player carries for a fight (the turn layer's backpack; since format 14): item id -> how
   *  many, each 1 to BAG_MAX. Coffee is bought at a café's counter (content/shop.yaml, `bag: true`) */
  bag: Record<string, number>;
  player: { map: string; x: number; y: number; facing: 'up' | 'down' | 'left' | 'right' };
}

/** How many of one item the backpack holds. */
export const BAG_MAX = 5;

export interface SaveFile {
  format: 'nines-save';
  version: number;
  game: GameState;
}

/** `seed` comes from the game layer (the pure core has no randomness); tests pass a fixed one.
 *  `paywall` is PAYWALL_ENABLED; tests pass true to see a game started after a paywall. */
export function newGame(locale: LocaleId, seed = 0, paywall: boolean = PAYWALL_ENABLED): GameState {
  return {
    locale,
    money: 0,
    xp: {},
    quests: {},
    items: [],
    flags: {},
    tech_debt: 0,
    seed,
    ticks: 0,
    claimed: [],
    tokens: START_TOKENS,
    hints: {},
    path: null,
    karma: 0,
    strikes: 0,
    caught: 0,
    probation: false,
    contractor: false,
    earlyPlayer: !paywall,
    unlock: null,
    outfit: { ...DEFAULT_OUTFIT },
    badges: [],
    certs: [],
    studied: [],
    titles: [],
    dotfiles: {},
    shell: 'bash',
    jobs: [],
    arcade: {},
    par: {},
    stars: [],
    intro: 'new',
    profile: null,
    lastTown: 'junior',
    visited: ['junior'],
    bag: {},
    player: { map: 'junior-village', x: 7, y: 6, facing: 'down' },
  };
}

/** The career towns' maps a version-13 save could stand on, for its migration (a snapshot: content may
 *  change later, a migration never does). */
const TOWN_MAPS_13: Readonly<Record<string, string>> = { 'junior-village': 'junior', 'medior-city': 'medior', 'senior-metropolis': 'senior', kraakwijk: 'kraakwijk' };

/** Migrations: MIGRATIONS[n] turns a version-n game into version n+1. */
export const MIGRATIONS: Record<number, (game: Record<string, unknown>) => Record<string, unknown>> = {
  // 2 (MVP build): a seed for battles and pager rolls (derived from the old save, so each save
  // keeps its own), a pager tick count and the one-off rewards already paid. A version-1 save
  // never paid an event reward, so the list starts empty.
  1: (game) => ({ ...game, seed: seedFrom(JSON.stringify(game)), ticks: 0, claimed: [] }),
  // 3 (paths and tokens, 27 Nov 2026): hints now cost AI tokens. A version-2 player took every
  // hint for free so far; they start with the same tokens as a new game and no hint is counted
  // against a quest, done or not. No path is chosen yet (Medior City has no map).
  2: (game) => ({ ...game, tokens: START_TOKENS, hints: {}, path: null }),
  // 4 (karma, 27 Nov 2026): a version-3 player never did a shady job, so they start where a new
  // game starts: karma 0, a clean record, and employed (not a contractor).
  3: (game) => ({ ...game, karma: 0, strikes: 0, caught: 0, probation: false, contractor: false }),
  // 5 (free on Google Play, 28 Nov 2026): every save older than format 5 was made before any
  // paywall existed, so its player is an early player and passes a future paywall at the Medior
  // gate for free (core/paywall.ts). Never change this step when a paywall comes: a version-4
  // save opened years later is still an early player's.
  4: (game) => ({ ...game, earlyPlayer: true }),
  // 6 (drip, 28 Nov 2026): the player's outfit. An older save wears the default outfit, which is
  // the player's look from before drip, pixel for pixel, so nobody changes clothes by updating.
  5: (game) => ({ ...game, outfit: { ...DEFAULT_OUTFIT } }),
  // 7 (the supporter unlock, built switched off, 29 Nov 2026): nobody had an unlock before, so an
  // older save has none. It never touches `earlyPlayer`: an unlock is not an early player.
  6: (game) => ({ ...game, unlock: null }),
  // 8 (certificates and the library, 29 Nov 2026): no exam existed before, so an older save has
  // studied nothing and earned no certificate or title. A save whose exam quests are somehow done
  // gets their certificates from the store (core/badges.ts fitBadges), never from here.
  7: (game) => ({ ...game, certs: [], studied: [], titles: [] }),
  // 9 (Senior Metropolis, 30 Nov 2026): no company hired anyone before and the arcade did not
  // exist, so an older save holds no job and no score. A save whose interviews are somehow done
  // gets its jobs from the store (core/jobs.ts fitJobs), never from here.
  8: (game) => ({ ...game, jobs: [], arcade: {} }),
  // 10 (badges and certificates, 30 Nov 2026, Mark: "Right now, what certificates are, should be
  // badges"): what format 8 and 9 called certificates are badges now, so `certs` moves to `badges`
  // as it is, and the new certificates (hands-on exams) start empty. Nobody had dotfiles before.
  9: (game) => ({ ...game, badges: Array.isArray(game['certs']) ? game['certs'] : [], certs: [], dotfiles: {}, shell: 'bash' }),
  // 11 (par on terminal quests, 2 Dec 2026): no run was counted before, so an older save has no
  // best; its next win of each quest sets one. Nothing else changes: par never pays or costs.
  10: (game) => ({ ...game, par: {} }),
  // 12 (challenge mode, 2 Dec 2026): nobody could play a challenge before, so an older save has no
  // star. Nothing else changes: a star never pays or costs.
  11: (game) => ({ ...game, stars: [] }),
  // 13 (the new-game intro, 12 Dec 2026, behind the release flag newGameIntro): an older save is past the
  // start of the game, so it skips the intro and has no answers; its player stays "Nines".
  12: (game) => ({ ...game, intro: 'done', profile: null }),
  // 14 (the world map's M2, 15 Dec 2026, behind the release flag worldMap; docs/explanation/world-map.md): the
  // last town is the town of the map the save stands on (Junior Village on any other map: home, a road, an
  // interior). Visited are Junior Village, that town, and every town whose gate interview the save has won
  // (Ingrid's for Medior City, Noor's for Senior Metropolis), so a road that was open stays open when a Tech
  // Leader takes over its gate. Nobody carried anything for a fight before: the backpack is empty.
  13: (game) => {
    const player = isObj(game['player']) ? game['player'] : {};
    const here = typeof player['map'] === 'string' && Object.hasOwn(TOWN_MAPS_13, player['map']) ? TOWN_MAPS_13[player['map']]! : 'junior';
    const quests = isObj(game['quests']) ? game['quests'] : {};
    const won = (q: string) => Object.hasOwn(quests, q) && quests[q] === 'done';
    const visited = [...new Set(['junior', here, ...(won('rate-limiter-interview') ? ['medior'] : []), ...(won('ticket-booking-interview') ? ['senior'] : [])])];
    return { ...game, lastTown: here, visited, bag: {} };
  },
};

/**
 * Quests whose id changed, old -> new. A save keeps its progress under the new id: the quest's state,
 * its hints, its par, its star and the one-off rewards keyed by it (`claimed`: "lesson/<id>",
 * "service/<id>", "<id>/<event>"). Applied on every load, whatever the version, so it needs no format
 * bump and runs again harmlessly: an id that is already new stays as it is.
 * - terra-drift -> tofu-drift (3 Dec 2026, Mark: the real tool, OpenTofu, instead of our own terra).
 */
export const QUEST_RENAMES: Readonly<Record<string, string>> = { 'terra-drift': 'tofu-drift' };

const renamed = (id: string): string => (Object.hasOwn(QUEST_RENAMES, id) ? QUEST_RENAMES[id]! : id);
const renamedKey = (key: string): string => key.split('/').map(renamed).join('/');

/** A record keyed by quest id with the old ids moved to the new ones (a value already under the new
 *  id wins: it is the newer progress). */
function renameKeys<T>(rec: Record<string, T>): Record<string, T> {
  const out: Record<string, T> = {};
  const put = (k: string, v: T) => Object.defineProperty(out, k, { value: v, writable: true, enumerable: true, configurable: true });
  for (const [k, v] of Object.entries(rec)) if (renamed(k) === k) put(k, v);
  for (const [k, v] of Object.entries(rec)) if (renamed(k) !== k && !Object.hasOwn(out, renamed(k))) put(renamed(k), v);
  return out;
}

/** The dotfiles a save may carry, and how big each may be (a shell file the shell writes is at most
 *  1 MiB; a dotfile is far smaller, and a save stays small). */
export const DOTFILES = ['.bashrc', '.zshrc', '.bash_aliases', '.profile', '.vimrc', '.nanorc'] as const;
export const DOTFILE_MAX = 16 * 1024;

/** Only known dotfile names, only strings, each at most DOTFILE_MAX characters. */
export function repairDotfiles(v: unknown): Record<string, string> {
  if (!isObj(v)) return {};
  const out: Record<string, string> = {};
  for (const name of DOTFILES) {
    const x = Object.prototype.hasOwnProperty.call(v, name) ? v[name] : undefined;
    if (typeof x === 'string' && x.length <= DOTFILE_MAX) out[name] = x;
  }
  return out;
}

/**
 * The player's shell configuration after a terminal changed it (DESIGN.md, Your own shell): each
 * changed dotfile with its new text (null: deleted), and the login shell chsh chose. Unknown names
 * and oversized files are left out, as repairDotfiles would. The same game comes back when nothing
 * changed, so nothing is saved twice.
 */
export function withShell(game: GameState, change: { dotfiles: Record<string, string | null>; shell?: 'bash' | 'zsh' }): GameState {
  let dotfiles = game.dotfiles;
  for (const name of DOTFILES) {
    if (!Object.prototype.hasOwnProperty.call(change.dotfiles, name)) continue;
    const text = change.dotfiles[name];
    if (text === null) {
      if (name in dotfiles) {
        const { [name]: _gone, ...rest } = dotfiles;
        dotfiles = rest;
      }
    } else if (typeof text === 'string' && text.length <= DOTFILE_MAX && dotfiles[name] !== text) dotfiles = { ...dotfiles, [name]: text };
  }
  const shell = change.shell ?? game.shell;
  if (dotfiles === game.dotfiles && shell === game.shell) return game;
  return { ...game, dotfiles, shell };
}

/** A seed derived from text (FNV-1a), for saves that predate the seed: pure and repeatable. */
export function seedFrom(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193) >>> 0;
  return h >>> 0;
}

export function serialize(game: GameState): string {
  const file: SaveFile = { format: 'nines-save', version: SAVE_VERSION, game };
  return JSON.stringify(file);
}

/**
 * - empty: start a new game.
 * - ok: play on.
 * - unreadable: the raw data has been backed up; start a new game and tell the player.
 * - newer: made by a newer version of the game. Do not autosave over it; tell the player to
 *   update. The caller may offer a new game that is kept in memory only.
 */
export type LoadOutcome =
  | { kind: 'empty' }
  | { kind: 'ok'; game: GameState }
  | { kind: 'unreadable'; reason: string }
  | { kind: 'newer'; version: number };

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

export function deserialize(raw: string | null, fallbackLocale: LocaleId): LoadOutcome {
  if (raw === null || raw === '') return { kind: 'empty' };
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return { kind: 'unreadable', reason: 'not JSON' };
  }
  if (!isObj(data) || data['format'] !== 'nines-save' || typeof data['version'] !== 'number') {
    return { kind: 'unreadable', reason: 'not a Nines save' };
  }
  let version = data['version'];
  if (!Number.isInteger(version) || version < 1) return { kind: 'unreadable', reason: 'bad version' };
  // Before the shape check: a newer format may shape its game differently, and must be kept.
  if (version > SAVE_VERSION) return { kind: 'newer', version };
  if (!isObj(data['game'])) return { kind: 'unreadable', reason: 'not a Nines save' };
  let game = data['game'];
  while (version < SAVE_VERSION) {
    const step = MIGRATIONS[version];
    if (!step) return { kind: 'unreadable', reason: `no migration from version ${version}` };
    game = step(game);
    version++;
  }
  // Fill anything missing from a fresh game, and drop values of the wrong type.
  const base = newGame(fallbackLocale);
  const count = (v: unknown) => (Number.isInteger(v) && (v as number) >= 0 ? (v as number) : 0);
  const num = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
  const rec = <T>(v: unknown, ok: (x: unknown) => x is T): Record<string, T> =>
    isObj(v) ? Object.fromEntries(Object.entries(v).filter(([, x]) => ok(x))) as Record<string, T> : {};
  const strings = (v: unknown): string[] =>
    Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === 'string'))] : [];
  const player = isObj(game['player']) ? game['player'] : {};
  const facing = ['up', 'down', 'left', 'right'].includes(player['facing'] as string)
    ? (player['facing'] as GameState['player']['facing'])
    : base.player.facing;
  // quests that changed id keep their progress under the new id (QUEST_RENAMES)
  const isRec = (v: unknown): v is Record<string, unknown> => isObj(v);
  for (const k of ['quests', 'hints', 'par'] as const) if (isRec(game[k])) game = { ...game, [k]: renameKeys(game[k] as Record<string, unknown>) };
  for (const k of ['stars', 'claimed'] as const) if (Array.isArray(game[k])) game = { ...game, [k]: (game[k] as unknown[]).map((x) => (typeof x === 'string' ? renamedKey(x) : x)) };
  return {
    kind: 'ok',
    game: {
      locale: game['locale'] === 'nl' || game['locale'] === 'en' ? game['locale'] : base.locale,
      money: Math.max(0, num(game['money'], 0)),
      xp: rec(game['xp'], (x): x is number => typeof x === 'number'),
      quests: rec(game['quests'], (x): x is QuestState => x === 'active' || x === 'done'),
      items: strings(game['items']),
      flags: rec(game['flags'], (x): x is boolean => typeof x === 'boolean'),
      tech_debt: num(game['tech_debt'], 0),
      seed: Number.isInteger(game['seed']) ? (game['seed'] as number) >>> 0 : seedFrom(raw),
      ticks: Number.isInteger(game['ticks']) && (game['ticks'] as number) >= 0 ? (game['ticks'] as number) : 0,
      claimed: strings(game['claimed']),
      // a broken count repairs to 0, never to a gift (MIGRATIONS[2] gives a version-2 save its 3)
      tokens: Number.isInteger(game['tokens']) && (game['tokens'] as number) >= 0 ? (game['tokens'] as number) : 0,
      hints: Object.fromEntries(
        Object.entries(isObj(game['hints']) ? game['hints'] : {})
          .map(([q, v]) => [q, strings(v)] as const)
          .filter(([, v]) => v.length > 0),
      ),
      path: typeof game['path'] === 'string' && game['path'] !== '' ? game['path'] : null,
      // karma is clamped and rounded; a broken value is a clean 0, not a gift or a curse
      karma: typeof game['karma'] === 'number' && Number.isFinite(game['karma']) ? clampKarma(game['karma']) : 0,
      strikes: count(game['strikes']),
      caught: count(game['caught']),
      probation: game['probation'] === true,
      contractor: game['contractor'] === true,
      // only a stored `true` counts: a missing or broken value is no free pass
      earlyPlayer: game['earlyPlayer'] === true,
      // 'play', 'appstore' or a code of the right shape; anything else is no unlock (core/unlock.ts)
      unlock: repairUnlock(game['unlock']),
      // shape only: which pieces the player owns is checked by the store (core/drip.ts fitOutfit)
      outfit: repairOutfit(game['outfit']),
      // ids as strings, each once; which ones the content knows is the store's check (core/badges.ts
      // fitBadges; the certificates get theirs with the exams)
      badges: strings(game['badges']),
      certs: strings(game['certs']),
      studied: strings(game['studied']),
      titles: strings(game['titles']),
      dotfiles: repairDotfiles(game['dotfiles']),
      shell: game['shell'] === 'zsh' ? 'zsh' : 'bash',
      // ids as strings, each once; which companies exist is the store's check (core/jobs.ts fitJobs)
      jobs: strings(game['jobs']),
      // whole, non-negative scores only: a broken one is dropped, never rounded into a record
      arcade: rec(game['arcade'], (x): x is number => Number.isInteger(x) && (x as number) >= 0),
      // whole, non-negative counts only: a broken one is dropped, never turned into a record
      par: rec(game['par'], (x): x is number => Number.isInteger(x) && (x as number) >= 0 && (x as number) <= 10_000),
      // quest ids as strings, each once; a star for a quest the content no longer has is shown nowhere
      stars: strings(game['stars']),
      // a broken stage is "done" (no intro by surprise); answers checked and cleaned (core/intro.ts)
      // waiting for the morning talk without answers (a broken profile) could never end: done
      intro: repairIntroStage(game['intro']) === 'home' && repairProfile(game['profile']) === null ? 'done' : repairIntroStage(game['intro']),
      profile: repairProfile(game['profile']),
      // an id; which towns exist is the store's check
      lastTown: typeof game['lastTown'] === 'string' && game['lastTown'] !== '' ? game['lastTown'] : base.lastTown,
      visited: strings(game['visited']).length > 0 ? strings(game['visited']) : base.visited,
      // whole counts from 1 to BAG_MAX; anything else is dropped, never rounded into a gift
      bag: rec(game['bag'], (x): x is number => Number.isInteger(x) && (x as number) >= 1 && (x as number) <= BAG_MAX),
      player: {
        map: typeof player['map'] === 'string' ? player['map'] : base.player.map,
        x: num(player['x'], base.player.x),
        y: num(player['y'], base.player.y),
        facing,
      },
    },
  };
}

/** The small part that touches the browser. Storage is passed in so tests need no DOM. */
export function loadFrom(storage: Pick<Storage, 'getItem' | 'setItem'>, fallbackLocale: LocaleId): LoadOutcome {
  const raw = storage.getItem(SAVE_KEY);
  const out = deserialize(raw, fallbackLocale);
  if (out.kind === 'unreadable' && raw !== null) {
    let n = 1;
    while (storage.getItem(BACKUP_PREFIX + n) !== null) n++;
    storage.setItem(BACKUP_PREFIX + n, raw);
  }
  return out;
}

export function saveTo(storage: Pick<Storage, 'setItem'>, game: GameState): void {
  storage.setItem(SAVE_KEY, serialize(game));
}
