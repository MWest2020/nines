// A terminal session kept between visits (Mark, 30 Nov 2026, #58: "progress in terminal work
// should not be reset on accidental exit / cancel. A pop-up or statefulness would be better").
// Pure: no DOM and no storage; the overlay reads and writes the JSON under keepKey(quest).
//
// What is kept, per quest, until the quest is completed on that machine or the player picks
// "Start over": the whole machine (files, history, installed packages, cwd, variables: SimState),
// the clock it started with, the hints it unlocked, the input line's history, the last lines on
// the screen and an editor that was open, with its unsaved text. It lives beside the save, not in
// it (the save format stays at its version, and Transfer progress does not carry it), and it is
// refused when the scenario or the machine's shape has changed since, so a content update never
// strands a player on a half-finished machine: the terminal starts fresh instead.

import type { ScenarioSpec } from '../content/types';
import { hash32 } from '../battle/seed';
import { createSession, type Session } from './session';
import type { SimState } from './state';
import type { SimClock } from './time';

export const KEEP_FORMAT = 'nines-terminal';
export const KEEP_VERSION = 1;
/** Lines of the screen kept for the redraw on resume. */
export const KEEP_LINES = 200;
/** A kept session larger than this (characters of JSON) is not written: the terminal starts fresh next time. */
export const KEEP_MAX = 1_500_000;

/** The localStorage key of a quest's kept terminal. */
export const keepKey = (quest: string): string => `nines.terminal.${quest}`;

/** An editor that was open: the built-in one (its text and the text it opened with), or vim or nano (their whole state). */
export type KeptEditor = { kind: 'edit'; path: string; text: string; original: string } | { kind: 'vim' | 'nano'; path: string; state: unknown };

export interface KeptTerminal {
  format: typeof KEEP_FORMAT;
  version: number;
  quest: string;
  /** the scenario as the bundle has it, hashed: a changed scenario refuses the kept machine */
  fingerprint: string;
  state: SimState;
  /** the run was a practice run (the quest was done when it started) */
  practice: boolean;
  /** hint locale keys unlocked so far, oldest first */
  hints: string[];
  /** the input line's history, oldest first */
  history: string[];
  /** the last lines on the screen, as text */
  screen: string[];
  /** what was typed on the input line and not yet run */
  input: string;
  editor: KeptEditor | null;
  /** the save it belongs to (the game's seed): a kept machine never crosses into another save */
  save: number;
  /** a certificate exam's deadline (epoch ms): the clock keeps running while the player is away */
  examEnds: number | null;
}

/** The scenario's fingerprint: a hash of its JSON as the bundle has it. */
export function fingerprint(spec: ScenarioSpec): string {
  // par and the challenge's goal are the win card's and the panel's, not the machine: changing
  // either keeps a half-done machine
  const { par: _par, challenge: _challenge, ...machine } = spec;
  return hash32(JSON.stringify(machine)).toString(16).padStart(8, '0');
}

export interface KeepParts {
  practice: boolean;
  hints: readonly string[];
  history: readonly string[];
  screen: readonly string[];
  input: string;
  editor: KeptEditor | null;
  save: number;
  examEnds: number | null;
}

/** What to keep of a session now. `raw` is the scenario as the bundle has it (before times resolve). */
export function keep(quest: string, raw: ScenarioSpec, session: Session, parts: KeepParts): KeptTerminal {
  return {
    format: KEEP_FORMAT,
    version: KEEP_VERSION,
    quest,
    fingerprint: fingerprint(raw),
    state: session.state,
    practice: parts.practice,
    hints: [...parts.hints],
    history: [...parts.history],
    screen: parts.screen.slice(-KEEP_LINES),
    input: parts.input,
    editor: parts.editor,
    save: parts.save,
    examEnds: parts.examEnds,
  };
}

/** The JSON to store, or null when it is too large to keep. */
export function keepJson(k: KeptTerminal): string | null {
  const json = JSON.stringify(k);
  return json.length <= KEEP_MAX ? json : null;
}

const strings = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === 'string');
const isObject = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v);

/**
 * A kept terminal read back, or null when there is none or it cannot be trusted: another format
 * or version, another quest, a changed scenario, or a machine whose shape differs from what this
 * version of the game builds (`fresh`, the starting state of the same scenario).
 */
export function readKept(json: string | null, quest: string, raw: ScenarioSpec, fresh: SimState): KeptTerminal | null {
  if (json === null) return null;
  let v: unknown;
  try {
    v = JSON.parse(json);
  } catch {
    return null;
  }
  if (!isObject(v) || v['format'] !== KEEP_FORMAT || v['version'] !== KEEP_VERSION || v['quest'] !== quest) return null;
  if (v['fingerprint'] !== fingerprint(raw)) return null;
  const st = v['state'];
  if (!isObject(st) || !isObject(st['fs']) || typeof st['cwd'] !== 'string' || !isObject(st['clock'])) return null;
  // the same parts as a machine this game builds, each of the same kind
  const kind = (x: unknown) => (x === null ? 'null' : Array.isArray(x) ? 'array' : typeof x);
  const want = Object.keys(fresh).sort();
  if (want.join() !== Object.keys(st).sort().join()) return null;
  for (const k of want) if (kind((fresh as unknown as Record<string, unknown>)[k]) !== kind(st[k]) && kind((fresh as unknown as Record<string, unknown>)[k]) !== 'null' && kind(st[k]) !== 'null') return null;
  if (typeof v['practice'] !== 'boolean' || !strings(v['hints']) || !strings(v['history']) || !strings(v['screen']) || typeof v['input'] !== 'string' || typeof v['save'] !== 'number') return null;
  if (v['examEnds'] !== null && (typeof v['examEnds'] !== 'number' || !Number.isFinite(v['examEnds']))) return null;
  const e = v['editor'];
  let editor: KeptEditor | null = null;
  if (isObject(e)) {
    if (e['kind'] === 'edit' && typeof e['path'] === 'string' && typeof e['text'] === 'string' && typeof e['original'] === 'string') editor = { kind: 'edit', path: e['path'], text: e['text'], original: e['original'] };
    else if ((e['kind'] === 'vim' || e['kind'] === 'nano') && typeof e['path'] === 'string' && isObject(e['state']) && strings(e['state']['lines'])) editor = { kind: e['kind'], path: e['path'], state: e['state'] };
  }
  return {
    format: KEEP_FORMAT,
    version: KEEP_VERSION,
    quest,
    fingerprint: v['fingerprint'] as string,
    state: st as unknown as SimState,
    practice: v['practice'],
    hints: v['hints'],
    history: v['history'].slice(-100),
    screen: v['screen'].slice(-KEEP_LINES),
    input: v['input'],
    editor,
    save: v['save'],
    examEnds: v['examEnds'] as number | null,
  };
}

/**
 * The session back as it was: the same scenario, started on the kept clock (so its times resolve
 * as they did), with the kept machine in place. A question that was open (sudo's password) is
 * not; the prompt comes back instead.
 */
export function resumeSession(
  raw: ScenarioSpec,
  kept: KeptTerminal,
  opts: Omit<Parameters<typeof createSession>[1], 'clock'>,
): Session {
  const session = createSession(raw, { ...opts, clock: kept.state.clock as SimClock });
  session.state = structuredClone(kept.state);
  return session;
}
