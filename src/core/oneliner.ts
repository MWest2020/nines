// The arcade's typed cabinets (DESIGN.md, Senior Metropolis, The arcade): One-liner and Reverse.
// One engine for both. One-liner gives a task in words; Reverse shows an input file and the output
// of a hidden pipeline. Either way the player types one command line, the simulator runs it on the
// game's small file tree (content/arcade.yaml) and its output is compared with the expected output.
//
// A pass needs the same output twice: on the tree the player can see, and on the same tree with the
// game's `twin` files laid over it (other contents, same shape). The second output is not written
// down anywhere: it is what the puzzle's own answer prints there. So a line that only echoes the
// expected text does not pass, and a line that works on any input does. Spacing is not graded
// (lines are trimmed and runs of spaces count as one), so `uniq -c`'s padding never matters.
//
// Scoring: a pass scores 100, plus 50 on the first run (looking at files with cat does not count), plus 25 when the line is no longer than
// the shortest one the content knows. A skip scores nothing and shows the answers. Nothing times
// out. Pure and seeded: the same key deals the same puzzles.

import type { PackageCatalog, ScenarioSpec, TypedGameSpec, TypedPuzzleSpec } from '../content/types';
import type { Translate } from './i18n';
import { shuffle } from '../battle/seed';
import { createSession, run } from '../sim/session';

export const HOME = '/home/player';
export const PASS_POINTS = 100;
export const FIRST_RUN_BONUS = 50;
export const SHORT_BONUS = 25;
/** Output lines kept for the screen: enough for any puzzle, never a flood. */
export const MAX_SHOWN = 60;

export interface Machine {
  t: Translate;
  packages?: PackageCatalog;
}

/** The cabinet's machine: one user, one folder of files, nothing else. */
export function machineSpec(files: Record<string, string>): ScenarioSpec {
  const fs: Record<string, string> = {};
  for (const [path, text] of Object.entries(files)) fs[`${HOME}/${path}`] = text;
  return {
    schema: 1,
    host: 'cabinet',
    user: 'player',
    home: HOME,
    motd: '',
    mounts: [{ path: '/', device: '/dev/sda1', size: '1G', base_used: '100M' }],
    files: fs,
    objectives: [],
  };
}

/** The files of the unseen second run: the tree with the twin laid over it. */
export const twinFiles = (game: TypedGameSpec): Record<string, string> => ({ ...game.tree, ...game.twin });

/** Run one line on a fresh machine with these files: what it printed (stdout and errors, as a
 *  terminal shows them) and its exit status. A fresh machine each time: nothing a line writes stays. */
export function runOn(files: Record<string, string>, line: string, m: Machine): { out: string[]; exit: number } {
  const session = createSession(machineSpec(files), { t: m.t, ...(m.packages ? { packages: m.packages } : {}) });
  // a question (sudo's password, apt's [Y/n]) is not an answer: the line ends there
  const r = run(session, line);
  return { out: r.out, exit: r.exit };
}

/** Output as it is graded: each line trimmed, runs of spaces and tabs as one, no trailing empty lines. */
export function normalize(lines: readonly string[]): string[] {
  const out = lines.map((l) => l.replace(/[ \t]+/g, ' ').trim());
  while (out.length > 0 && out[out.length - 1] === '') out.pop();
  return out;
}

/** Text from content (a YAML block) as lines. */
export const expectedLines = (text: string): string[] => normalize(text.replace(/\n$/, '').split('\n'));

export const sameOutput = (a: readonly string[], b: readonly string[]): boolean => {
  const x = normalize(a);
  const y = normalize(b);
  return x.length === y.length && x.every((l, i) => l === y[i]);
};

export type Verdict = 'pass' | 'differs' | 'twin' | 'empty';

export interface LineCheck {
  verdict: Verdict;
  /** what the line printed on the tree, at most MAX_SHOWN lines */
  out: string[];
  /** more lines were printed than are shown */
  cut: boolean;
}

/** Run the player's line on the tree and on the twin, and say whether it passes. */
export function checkLine(game: TypedGameSpec, puzzle: TypedPuzzleSpec, line: string, m: Machine): LineCheck {
  if (line.trim() === '') return { verdict: 'empty', out: [], cut: false };
  const here = runOn(game.tree, line, m);
  const shown = { out: here.out.slice(0, MAX_SHOWN), cut: here.out.length > MAX_SHOWN };
  if (!sameOutput(here.out, expectedLines(puzzle.expect))) return { verdict: 'differs', ...shown };
  const files = twinFiles(game);
  const want = runOn(files, puzzle.answer, m).out;
  const got = runOn(files, line, m).out;
  return { verdict: sameOutput(got, want) ? 'pass' : 'twin', ...shown };
}

/** The shortest line the content knows for a puzzle (its answer and the others), in characters. */
export const shortest = (p: TypedPuzzleSpec): number => Math.min(...[p.answer, ...(p.also ?? [])].map((l) => l.trim().length));

/** Points for a pass after `runs` runs (this one included) with this line. */
export function passPoints(runs: number, line: string, p: TypedPuzzleSpec): number {
  return PASS_POINTS + (runs <= 1 ? FIRST_RUN_BONUS : 0) + (line.trim().length <= shortest(p) ? SHORT_BONUS : 0);
}

/** Other ways to do it, shown after a pass or a skip: the answer and the others, without the
 *  player's own line, at most three. */
export function otherWays(p: TypedPuzzleSpec, line: string): string[] {
  const mine = line.trim().replace(/\s+/g, ' ');
  return [p.answer, ...(p.also ?? [])].filter((l) => l.trim().replace(/\s+/g, ' ') !== mine).slice(0, 3);
}

export interface TypedRun {
  game: string;
  /** puzzle ids in the order dealt */
  puzzles: string[];
  /** the puzzle on screen (puzzles.length when the run is over) */
  at: number;
  /** runs on the puzzle on screen so far */
  runs: number;
  score: number;
  solved: number;
  results: { puzzle: string; solved: boolean; points: number; line: string }[];
}

/** A new run: `rounds` puzzles dealt from the game's, seeded by `key` (the save's seed and the run number). */
export function newTypedRun(game: TypedGameSpec, key: string): TypedRun {
  const ids = shuffle(
    game.puzzles.map((p) => p.id),
    `${key}/deal`,
  ).slice(0, Math.min(game.rounds, game.puzzles.length));
  return { game: game.id, puzzles: ids, at: 0, runs: 0, score: 0, solved: 0, results: [] };
}

export const typedFinished = (r: TypedRun): boolean => r.at >= r.puzzles.length;
export const currentPuzzle = (game: TypedGameSpec, r: TypedRun): TypedPuzzleSpec | undefined => game.puzzles.find((p) => p.id === r.puzzles[r.at]);

/** A line that only looks at files (cat, head, tail, less or ls on paths, no pipe or redirection):
 *  it costs no run, so reading the files is free (the One-liner screen lists only their names). */
export const isLook = (line: string): boolean => /^\s*(cat|head|tail|less|ls)(\s+[^|;&<>$`()]*)?$/.test(line);

/** Try a line on the puzzle on screen. A pass scores and moves on; anything else counts a run,
 *  unless it only looked at files. */
export function tryLine(game: TypedGameSpec, r: TypedRun, line: string, m: Machine): { run: TypedRun; check: LineCheck; points: number } {
  const p = currentPuzzle(game, r);
  if (!p) return { run: r, check: { verdict: 'empty', out: [], cut: false }, points: 0 };
  const check = checkLine(game, p, line, m);
  if (check.verdict === 'empty') return { run: r, check, points: 0 };
  const runs = r.runs + 1;
  if (check.verdict !== 'pass') return { run: isLook(line) ? r : { ...r, runs }, check, points: 0 };
  const points = passPoints(runs, line, p);
  return {
    check,
    points,
    run: { ...r, at: r.at + 1, runs: 0, score: r.score + points, solved: r.solved + 1, results: [...r.results, { puzzle: p.id, solved: true, points, line: line.trim() }] },
  };
}

/** Give up on the puzzle on screen: no points, on to the next. */
export function skipPuzzle(r: TypedRun): TypedRun {
  const id = r.puzzles[r.at];
  if (id === undefined) return r;
  return { ...r, at: r.at + 1, runs: 0, results: [...r.results, { puzzle: id, solved: false, points: 0, line: '' }] };
}

/** The tree as a listing for the screen: every file's path, folders first by name. */
export function treeListing(game: TypedGameSpec): string[] {
  return Object.keys(game.tree).sort((a, b) => a.localeCompare(b, 'en'));
}

/** A file's text for the screen (Reverse's input), as lines. */
export const fileText = (game: TypedGameSpec, path: string): string[] => (game.tree[path] ?? '').replace(/\n$/, '').split('\n');
