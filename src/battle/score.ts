// Scoring one answer to one round. Pure; the engine (engine.ts) applies the result to the
// meters. Every round type turns an answer into a quality from 0 (fully wrong) to 1 (perfect).
//
//   tradeoff, flaw, estimate  pick one option; its grade decides: best 1, fair 0.5, weak 0
//   clarify                   pick `pick` options; the sum of their grades over the best sum
//                             that many picks could reach
//   order                     the share of pairs (with different ranks) in the right order,
//                             rescaled so that a random order scores about 0 and the reverse 0
//   command                   one typed line (the answer is [line]): an `accept` line 1, a `fair`
//                             line 0.5, anything else 0, compared as words (commandWords), never run

import type { BattleRound, CommandRound, Grade, OrderRound } from '../content/types';

export const GRADE_SCORE: Readonly<Record<Grade, number>> = { best: 1, fair: 0.5, weak: 0 };

/** The longest line a command round takes. */
export const MAX_COMMAND = 200;

/**
 * A typed command as words to compare (docs/explanation/world-map.md, Questions and tasks). Nothing is ever
 * run or evaluated. The line is split like a shell splits it: at spaces and at `|` outside quotes, with the
 * quotes taken away ('sport = :8080' is one word). A trailing `;` and a leading `sudo` are dropped. Per command
 * of a pipeline: the command and the words before its first option, in order; then each option with the words
 * that follow it (its values, in order: `-u nginx`, `--lines=50` = `--lines 50`, `-n50` = `-n 50`, `-i:8080` =
 * `-i :8080`), in any order; options without a value (`-h`, `--no-pager`, a bundle like `-tlnp`) as a set of
 * flags, a bundle split into letters. A bundle followed by a value gives the value to its last letter, as
 * getopt does (`-eu nginx` is `-e` and `-u nginx`). An empty command (a lone `sudo`, `df |`) makes the line no
 * command at all: [].
 */
export function commandWords(line: string): string[] {
  const commands = shellSplit(line.trim().replace(/;+$/, ''));
  if (commands === null || commands.length === 0) return [];
  const out: string[] = [];
  for (const [i, words] of commands.entries()) {
    const w = words[0] === 'sudo' ? words.slice(1) : words;
    if (w.length === 0) return [];
    if (i > 0) out.push('\u0000|');
    out.push(...commandKey(w));
  }
  return out;
}

/** A line as commands of words, split at unquoted spaces and pipes, quotes removed; null on an open quote. */
function shellSplit(text: string): string[][] | null {
  const commands: string[][] = [[]];
  let word: string | null = null;
  let quote: string | null = null;
  for (const c of text) {
    if (quote !== null) {
      if (c === quote) quote = null;
      else word += c;
    } else if (c === '"' || c === "'") {
      quote = c;
      word ??= '';
    } else if (/\s/.test(c) || c === '|') {
      if (word !== null) commands.at(-1)!.push(word);
      word = null;
      if (c === '|') commands.push([]);
    } else word = (word ?? '') + c;
  }
  if (quote !== null) return null;
  if (word !== null) commands.at(-1)!.push(word);
  return commands;
}

/** An option: -x or --name; a negative number (-50) is a value or an argument, `--` ends the options. */
const isOption = (w: string): boolean => /^-[A-Za-z]|^--[A-Za-z]/.test(w);

/** One command's words as a key: the command and its leading words, the options with values sorted, the flags sorted. */
function commandKey(words: string[]): string[] {
  const head: string[] = [];
  let i = 0;
  while (i < words.length && !isOption(words[i]!) && words[i] !== '--') head.push(words[i++]!);
  const withValues: string[] = [];
  const flags: string[] = [];
  let rest: string[] = [];
  while (i < words.length) {
    let opt = words[i++]!;
    // `--`: no options after it; what follows stays in order
    if (opt === '--') {
      rest = ['--', ...words.slice(i)];
      break;
    }
    const values: string[] = [];
    // --name=value and -n50 / -i:8080 / -nPi:8080 carry their value in the same word
    const long = /^(--[^=]+)=(.*)$/.exec(opt);
    const glued = /^(-[A-Za-z]+)([^A-Za-z].*)$/.exec(opt);
    if (long) [opt, values[0]] = [long[1]!, long[2]!];
    else if (glued) [opt, values[0]] = [glued[1]!, glued[2]!];
    while (i < words.length && !isOption(words[i]!) && words[i] !== '--') values.push(words[i++]!);
    // a bundle of short options: every letter a flag, the last one taking the values (as getopt does)
    let letters = /^-[A-Za-z]{2,}$/.test(opt) ? [...opt.slice(1)].map((c) => `-${c}`) : [opt];
    if (values.length > 0) {
      withValues.push([letters.at(-1)!, ...values].join('\u0001'));
      letters = letters.slice(0, -1);
    }
    flags.push(...letters);
  }
  return [...head, '\u0000', ...withValues.sort(), '\u0000', ...flags.sort(), ...rest];
}

/** Do two command lines say the same thing (commandWords)? */
export const sameCommand = (a: string, b: string): boolean => {
  const x = commandWords(a);
  const y = commandWords(b);
  return x.length > 0 && x.length === y.length && x.every((w, i) => w === y[i]);
};

/** How a typed line grades in a command round. */
export function commandGrade(round: CommandRound, line: string): Grade {
  if (round.accept.some((a) => sameCommand(a, line))) return 'best';
  if ((round.fair ?? []).some((f) => sameCommand(f, line))) return 'fair';
  return 'weak';
}

/** How many options the player picks in this round (order rounds: all items, in order). */
export function pickCount(round: BattleRound): number {
  if (round.type === 'order') return round.items.length;
  if (round.type === 'command') return 1;
  return round.type === 'clarify' ? (round.pick ?? 1) : 1;
}

const rankOf = (round: OrderRound, i: number): number => round.items[i]!.rank ?? i + 1;

/** The answer ids in a correct order (order rounds) or the best picks (other rounds). */
export function perfectAnswer(round: BattleRound): string[] {
  if (round.type === 'command') return [round.accept[0]!];
  if (round.type === 'order') {
    return round.items
      .map((it, i) => ({ id: it.id, r: rankOf(round, i), i }))
      .sort((a, b) => a.r - b.r || a.i - b.i)
      .map((x) => x.id);
  }
  return [...round.options]
    .map((o, i) => ({ o, i }))
    .sort((a, b) => GRADE_SCORE[b.o.grade] - GRADE_SCORE[a.o.grade] || a.i - b.i)
    .slice(0, pickCount(round))
    .map((x) => x.o.id);
}

/** The worst possible answer: the reverse order, or the lowest-graded picks. */
export function worstAnswer(round: BattleRound): string[] {
  if (round.type === 'command') return [''];
  if (round.type === 'order') {
    return round.items
      .map((it, i) => ({ id: it.id, r: rankOf(round, i), i }))
      .sort((a, b) => b.r - a.r || a.i - b.i)
      .map((x) => x.id);
  }
  return [...round.options]
    .map((o, i) => ({ o, i }))
    .sort((a, b) => GRADE_SCORE[a.o.grade] - GRADE_SCORE[b.o.grade] || a.i - b.i)
    .slice(0, pickCount(round))
    .map((x) => x.o.id);
}

/** Why an answer is not acceptable for this round, or null when it is. */
export function answerProblem(round: BattleRound, ids: readonly string[]): string | null {
  if (round.type === 'command') {
    if (ids.length !== 1 || typeof ids[0] !== 'string') return 'type exactly one line';
    return ids[0].length > MAX_COMMAND ? `a line of at most ${MAX_COMMAND} characters` : null;
  }
  const known = round.type === 'order' ? round.items.map((i) => i.id) : round.options.map((o) => o.id);
  if (new Set(ids).size !== ids.length) return 'an id is given twice';
  const unknown = ids.find((id) => !known.includes(id));
  if (unknown !== undefined) return `unknown id "${unknown}"`;
  const n = pickCount(round);
  if (ids.length !== n) return round.type === 'order' ? `order all ${n} items` : `pick exactly ${n}`;
  return null;
}

/** Quality of an answer from 0 to 1. The answer must be acceptable (answerProblem is null). */
export function quality(round: BattleRound, ids: readonly string[]): number {
  if (round.type === 'command') return GRADE_SCORE[commandGrade(round, ids[0] ?? '')];
  if (round.type === 'order') {
    const pos = new Map(ids.map((id, i) => [id, i]));
    let right = 0;
    let wrong = 0;
    for (let a = 0; a < round.items.length; a++) {
      for (let b = a + 1; b < round.items.length; b++) {
        const ra = rankOf(round, a);
        const rb = rankOf(round, b);
        if (ra === rb) continue; // interchangeable steps: either order is fine
        const before = pos.get(round.items[a]!.id)! < pos.get(round.items[b]!.id)!;
        if (before === ra < rb) right++;
        else wrong++;
      }
    }
    const share = right + wrong === 0 ? 1 : right / (right + wrong);
    return Math.max(0, 2 * share - 1);
  }
  const score = (id: string) => GRADE_SCORE[round.options.find((o) => o.id === id)!.grade];
  const best = perfectAnswer(round).reduce((sum, id) => sum + score(id), 0);
  const got = ids.reduce((sum, id) => sum + score(id), 0);
  return best === 0 ? 0 : got / best;
}

/**
 * Does this answer land as a critical hit? Only a perfect answer can, and only where content
 * marks one: a picked option with `crit`, or an order round with `crit`. Looks only: the meters
 * move exactly as for any perfect answer (DESIGN.md, Battles: Hits).
 */
export function isCrit(round: BattleRound, ids: readonly string[]): boolean {
  if (quality(round, ids) < 1) return false;
  if (round.type === 'command') return false;
  if (round.type === 'order') return round.crit === true;
  return ids.some((id) => round.options.find((o) => o.id === id)?.crit === true);
}

/** The grade an answer of this quality earns, for the debrief and for counting misses. */
export const gradeOf = (q: number): Grade => (q >= 1 ? 'best' : q >= 0.5 ? 'fair' : 'weak');

/**
 * The explanations to show after an answer, as locale keys, never empty: what the player
 * chose and why it is good or not, then, unless the answer was already perfect, what the best
 * answer was and why.
 */
export function explanations(round: BattleRound, ids: readonly string[]): string[] {
  if (round.type === 'command') {
    // a half-right line says why it is half first; the round's reason always follows
    const fair = commandGrade(round, ids[0] ?? '') === 'fair' && round.fair_why !== undefined;
    return fair ? [round.fair_why!, round.why] : [round.why];
  }
  if (round.type === 'order') {
    // Every step in its right place, with the reason it goes there.
    return perfectAnswer(round).map((id) => round.items.find((i) => i.id === id)!.why);
  }
  const chosen = ids.map((id) => round.options.find((o) => o.id === id)!.why);
  const perfect = quality(round, ids) === 1;
  const best = (perfect ? [] : perfectAnswer(round))
    .filter((id) => !ids.includes(id))
    .map((id) => round.options.find((o) => o.id === id)!.why);
  return [...chosen, ...best, ...(round.type === 'estimate' ? [round.working] : [])];
}
