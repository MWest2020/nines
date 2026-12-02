// The arcade's Shell Sprint (core/arcade.ts, DESIGN.md, Senior Metropolis, The arcade): a seeded
// deal, scoring with a speed bonus that never times out, the best score in the save (format 9),
// and the cards in content/arcade.yaml.

import { describe, expect, it } from 'vitest';
import { answer, BASE_POINTS, bestScore, current, finished, MAX_BONUS, newRun, points, READ_MS, recordScore } from '../../src/core/arcade';
import { newGame } from '../../src/core/save';
import { type ArcadeGameSpec } from '../../src/content/types';
import { content } from '../helpers';

const game = () => content().arcade.games.find((g) => g.id === 'shell-sprint') as ArcadeGameSpec;

describe('Shell Sprint', () => {
  it('deals the same cards for the same key, and another hand for another key', () => {
    const a = newRun(game(), '7/3/1');
    expect(newRun(game(), '7/3/1')).toEqual(a);
    expect(newRun(game(), '7/3/2').cards.map((c) => c.id)).not.toEqual(a.cards.map((c) => c.id));
    expect(a.cards).toHaveLength(game().rounds);
    expect(new Set(a.cards.map((c) => c.id)).size).toBe(a.cards.length);
    for (const c of a.cards) {
      const spec = game().cards.find((x) => x.id === c.id)!;
      expect(c.options).toHaveLength(4);
      expect(new Set(c.options).size).toBe(4);
      expect(c.options[c.answer]).toBe(spec.answer);
      for (const o of c.options) expect([spec.answer, ...spec.decoys]).toContain(o);
    }
  });
  it('the right command is not always on the same button', () => {
    const slots = new Set<number>();
    for (let n = 0; n < 20; n++) for (const c of newRun(game(), `s/${n}`).cards) slots.add(c.answer);
    expect([...slots].sort()).toEqual([0, 1, 2, 3]);
  });
  it('scores 100 plus a speed bonus for a right pick, nothing for a wrong one, and never times out', () => {
    expect(points(true, 0)).toBe(BASE_POINTS + MAX_BONUS);
    // a few seconds to read the task cost nothing
    expect(points(true, READ_MS)).toBe(BASE_POINTS + MAX_BONUS);
    expect(points(true, READ_MS + 2_500)).toBe(BASE_POINTS + MAX_BONUS - 25);
    expect(points(true, 60_000)).toBe(BASE_POINTS);
    expect(points(true, Number.NaN)).toBe(BASE_POINTS + MAX_BONUS);
    expect(points(false, 0)).toBe(0);
  });
  it('plays a run to the end: right and wrong picks, the score and the count', () => {
    let run = newRun(game(), 'play');
    let expected = 0;
    let right = 0;
    while (!finished(run)) {
      const card = current(run)!;
      const wrong = run.at % 2 === 1;
      const pick = wrong ? (card.answer + 1) % 4 : card.answer;
      const r = answer(run, pick, 1_000);
      expect(r.correct).toBe(!wrong);
      expected += wrong ? 0 : 200;
      right += wrong ? 0 : 1;
      run = r.run;
    }
    expect(run.score).toBe(expected);
    expect(run.right).toBe(right);
    expect(run.results).toHaveLength(game().rounds);
    // a finished run stays as it is
    expect(answer(run, 0, 0).run).toBe(run);
  });
  it('keeps the best score in the save, and only a better one replaces it', () => {
    const g = newGame('en', 1);
    expect(bestScore(g, 'shell-sprint')).toBe(0);
    const first = recordScore(g, 'shell-sprint', 900);
    expect(first.best).toBe(true);
    expect(bestScore(first.game, 'shell-sprint')).toBe(900);
    expect(recordScore(first.game, 'shell-sprint', 850)).toEqual({ game: first.game, best: false });
    expect(recordScore(first.game, 'shell-sprint', 1_200).game.arcade).toEqual({ 'shell-sprint': 1_200 });
    // nothing odd gets in
    expect(recordScore(g, 'shell-sprint', -5).best).toBe(false);
    expect(recordScore(g, 'shell-sprint', 1.5).best).toBe(false);
  });
});

describe('the cards in content/arcade.yaml', () => {
  it('each task has one right command and real look-alikes, in both languages', () => {
    const { locales } = content();
    expect(game().cards.length).toBeGreaterThanOrEqual(game().rounds);
    for (const c of game().cards) {
      expect(locales.en[c.task], c.id).toBeTruthy();
      expect(locales.nl[c.task], c.id).toBeTruthy();
      expect(c.decoys).not.toContain(c.answer);
      expect(c.decoys.length).toBeGreaterThanOrEqual(3);
    }
  });
});
