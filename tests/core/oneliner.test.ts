// The arcade's typed cabinets, One-liner and Reverse (core/oneliner.ts; DESIGN.md, Senior
// Metropolis, The arcade): a line runs on the tree and the twin, spacing is not graded, an echo of
// the expected text fails, scoring and skipping, the seeded deal, and every puzzle in content.

import { describe, expect, it } from 'vitest';
import { type TypedGameSpec } from '../../src/content/types';
import { checkLine, isLook, MAX_SHOWN, currentPuzzle, FIRST_RUN_BONUS, newTypedRun, normalize, otherWays, PASS_POINTS, passPoints, runOn, SHORT_BONUS, skipPuzzle, treeListing, tryLine, typedFinished } from '../../src/core/oneliner';
import { content, t } from '../helpers';

const game = (id: string) => content().arcade.games.find((g) => g.id === id) as TypedGameSpec;
const oneLiner = () => game('one-liner');
const reverse = () => game('reverse');
const m = () => ({ t, packages: content().packages });
const puzzle = (g: TypedGameSpec, id: string) => g.puzzles.find((p) => p.id === id)!;

describe('a line on the cabinet', () => {
  it('runs on a fresh machine with the tree in the home folder', () => {
    expect(runOn(oneLiner().tree, 'pwd', m()).out).toEqual(['/home/player']);
    expect(runOn(oneLiner().tree, 'cat todo.txt | head -n 1', m()).out).toEqual(['[x] renew the certificate']);
    // nothing a line writes stays for the next one
    runOn(oneLiner().tree, 'rm todo.txt', m());
    expect(runOn(oneLiner().tree, 'wc -l < todo.txt', m()).out).toEqual(['5']);
  });
  it('grades output with spacing evened out', () => {
    expect(normalize(['      4 10.0.0.7', 'a\tb  c ', '', ''])).toEqual(['4 10.0.0.7', 'a b c']);
  });
  it('passes a line that prints the expected output here and the answer\'s output on the twin', () => {
    const g = oneLiner();
    expect(checkLine(g, puzzle(g, 'count-errors'), 'grep ERROR logs/app.log | wc -l', m()).verdict).toBe('pass');
    expect(checkLine(g, puzzle(g, 'per-address'), "cut -d ' ' -f1 logs/access.log|sort|uniq -c|sort -rn", m()).verdict).toBe('pass');
    expect(checkLine(g, puzzle(g, 'count-errors'), 'grep -c WARN logs/app.log', m())).toMatchObject({ verdict: 'differs', out: ['1'] });
    expect(checkLine(g, puzzle(g, 'count-errors'), '   ', m()).verdict).toBe('empty');
  });
  it('fails a line that only echoes the expected text, or fits only these files', () => {
    const g = oneLiner();
    expect(checkLine(g, puzzle(g, 'count-errors'), 'echo 3', m()).verdict).toBe('twin');
    expect(checkLine(g, puzzle(g, 'new-port'), "sed 's/8080/9090/' config/app.conf", m()).verdict).toBe('twin');
    const r = reverse();
    expect(checkLine(r, puzzle(r, 'dupes'), 'echo bram; echo noor', m()).verdict).toBe('twin');
    expect(checkLine(r, puzzle(r, 'dupes'), 'sort names.txt | uniq -d', m()).verdict).toBe('pass');
  });
  it('shows errors as a terminal would, and caps a flood of output', () => {
    const g = oneLiner();
    expect(checkLine(g, puzzle(g, 'words'), 'wc -w nope.txt', m()).out.join('\n')).toMatch(/nope.txt/);
    // seq is not here, but a pipe of repeats is: well over 60 lines
    const many = checkLine(g, puzzle(g, 'words'), 'cat logs/access.log logs/access.log logs/access.log logs/access.log logs/access.log logs/access.log logs/access.log logs/access.log logs/access.log', m());
    expect(many.out).toHaveLength(MAX_SHOWN);
    expect(many.cut).toBe(true);
  });
});

describe('scoring and a run', () => {
  it('scores 100, 50 more on the first run, 25 more for a line as short as the shortest known', () => {
    const p = puzzle(oneLiner(), 'words');
    expect(passPoints(1, 'wc -w < notes.txt', p)).toBe(PASS_POINTS + FIRST_RUN_BONUS + SHORT_BONUS);
    expect(passPoints(2, 'wc -w < notes.txt', p)).toBe(PASS_POINTS + SHORT_BONUS);
    expect(passPoints(3, 'cat notes.txt   | wc -w', p)).toBe(PASS_POINTS);
  });
  it('deals the same puzzles for the same key, and a run plays to the end with passes, misses and skips', () => {
    const g = oneLiner();
    const a = newTypedRun(g, '7/3/1');
    expect(newTypedRun(g, '7/3/1')).toEqual(a);
    expect(a.puzzles).toHaveLength(g.rounds);
    expect(new Set(a.puzzles).size).toBe(g.rounds);
    let run = a;
    let n = 0;
    while (!typedFinished(run)) {
      const p = currentPuzzle(g, run)!;
      if (n === 1) run = skipPuzzle(run);
      else {
        if (n === 2) {
          const miss = tryLine(g, run, 'echo nope', m());
          expect(miss.check.verdict).not.toBe('pass');
          expect(miss.run.at).toBe(run.at);
          run = miss.run;
        }
        const r = tryLine(g, run, p.answer, m());
        expect(r.check.verdict).toBe('pass');
        // the second run on a puzzle earns no first-run bonus
        expect(r.points).toBe(passPoints(n === 2 ? 2 : 1, p.answer, p));
        expect(r.points >= PASS_POINTS + FIRST_RUN_BONUS).toBe(n !== 2);
        run = r.run;
      }
      n++;
    }
    expect(run.solved).toBe(g.rounds - 1);
    expect(run.results.filter((x) => !x.solved)).toHaveLength(1);
    expect(run.score).toBe(run.results.reduce((s, x) => s + x.points, 0));
    // a finished run stays as it is
    expect(skipPuzzle(run)).toBe(run);
  });
  it('looking at a file costs no run, so the first-run bonus survives reading the files', () => {
    const g = oneLiner();
    const p = puzzle(g, 'count-errors');
    let run = { ...newTypedRun(g, 'look'), puzzles: ['count-errors'] };
    expect(isLook('cat logs/app.log')).toBe(true);
    expect(isLook('head -n 3 logs/app.log')).toBe(true);
    expect(isLook('cat logs/app.log | grep ERROR')).toBe(false);
    run = tryLine(g, run, 'cat logs/app.log', m()).run;
    expect(run.runs).toBe(0);
    run = tryLine(g, run, 'grep -c WARN logs/app.log', m()).run;
    expect(run.runs).toBe(1);
    expect(tryLine(g, run, p.answer, m()).points).toBe(passPoints(2, p.answer, p));
  });
  it('shows other ways to do it without the player\'s own line', () => {
    const p = puzzle(oneLiner(), 'count-errors');
    expect(otherWays(p, 'grep  -c ERROR logs/app.log')).toEqual(p.also);
    expect(otherWays(p, 'echo 3')).toEqual([p.answer, ...p.also!].slice(0, 3));
  });
});

describe('the puzzles in content/arcade.yaml', () => {
  it('every answer and every other line passes its own puzzle, in both cabinets', () => {
    for (const g of [oneLiner(), reverse()]) {
      expect(g.puzzles.length).toBeGreaterThanOrEqual(g.rounds);
      for (const p of g.puzzles) for (const line of [p.answer, ...(p.also ?? [])]) expect(checkLine(g, p, line, m()).verdict, `${g.id}/${p.id}: ${line}`).toBe('pass');
    }
  });
  it('One-liner tasks and the cabinet texts exist in both languages; Reverse shows files of its tree', () => {
    const { locales } = content();
    for (const g of [oneLiner(), reverse()]) for (const k of [g.title, g.intro, ...g.puzzles.flatMap((p) => (p.task ? [p.task] : []))]) {
      expect(locales.en[k], k).toBeTruthy();
      expect(locales.nl[k], k).toBeTruthy();
    }
    for (const p of reverse().puzzles) for (const f of p.show!) expect(Object.keys(reverse().tree)).toContain(f);
    expect(treeListing(oneLiner())).toContain('logs/app.log');
  });
});

// One-liner Junior (DESIGN.md, The meme café): the same engine with an easy set of its own, on a
// cabinet in Café Localhost, reachable from the start (no gate in front of it).
describe('One-liner Junior in Café Localhost', () => {
  const junior = () => game('one-liner-junior');
  it('is a One-liner cabinet with its own easy puzzles: one tool or one pipe each, every line passing', () => {
    const g = junior();
    expect(g.mode).toBe('oneliner');
    expect(g.puzzles.length).toBeGreaterThanOrEqual(g.rounds);
    const senior = new Set(oneLiner().puzzles.map((p) => p.id));
    for (const p of g.puzzles) {
      expect(senior.has(p.id), p.id).toBe(false);
      expect(p.answer.split('|').length, `${p.id}: at most one pipe`).toBeLessThanOrEqual(2);
      for (const line of [p.answer, ...(p.also ?? [])]) expect(checkLine(g, p, line, m()).verdict, `${p.id}: ${line}`).toBe('pass');
    }
    for (const k of [g.title, g.intro, ...g.puzzles.map((p) => p.task!)]) {
      expect(content().locales.en[k], k).toBeTruthy();
      expect(content().locales.nl[k], k).toBeTruthy();
    }
  });
  it('teaches by its misses: the file name from wc, a capital M, a line that fits only these files', () => {
    const g = junior();
    expect(checkLine(g, puzzle(g, 'jr-guest-lines'), 'wc -l guests.txt', m()).verdict).toBe('differs');
    expect(checkLine(g, puzzle(g, 'jr-meetup'), 'grep meetup board.txt', m()).verdict).toBe('differs');
    expect(checkLine(g, puzzle(g, 'jr-last-order'), 'grep cola orders.log', m()).verdict).toBe('twin');
    expect(checkLine(g, puzzle(g, 'jr-flat-whites'), 'echo 3', m()).verdict).toBe('twin');
    expect(checkLine(g, puzzle(g, 'jr-meetup'), 'grep Thursday board.txt', m()).verdict).toBe('twin');
  });
  it('a run scores and its best goes in the save like any cabinet', () => {
    const g = junior();
    let r = newTypedRun(g, 'seed/1');
    expect(r.puzzles).toHaveLength(6);
    while (!typedFinished(r)) r = tryLine(g, r, currentPuzzle(g, r)!.answer, m()).run;
    expect(r.solved).toBe(6);
    expect(r.score).toBeGreaterThanOrEqual(6 * (PASS_POINTS + FIRST_RUN_BONUS));
  });
});
