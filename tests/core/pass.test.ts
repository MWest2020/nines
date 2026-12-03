// The pass marks (src/core/pass.ts; Mark, 3 Dec 2026): a quest's battle is won at 80% Confidence,
// an exam (a badge exam, a certificate's hands-on exam) passes at 75%. The percentage is rounded
// down and the same number is shown and checked, so 79.9% shows as 79% and fails.

import { describe, expect, it } from 'vitest';
import type { BattleSpec } from '../../src/content/types';
import { PASS_MARK, passes, percentOf } from '../../src/core/pass';
import { answerRound, battleScore, compileBattle, startBattle } from '../../src/battle/engine';
import { openScreen, scoreLine, scoreOf } from '../../src/battle/screen';

const opt = (id: string, grade: 'best' | 'fair' | 'weak') => ({ id, grade, text: `${id}.t`, why: `${id}.w` });

/** One round, Confidence 1000: a half-right answer costs round(cost / 2). */
const oneRound = (kind: BattleSpec['kind'], cost: number): BattleSpec => ({
  schema: 1,
  kind,
  attacker: 'attacker',
  intro: ['intro'],
  trigger: { kind: 'npc' },
  meters: { confidence: 1000 },
  rounds: [{ id: 'r', type: 'tradeoff', prompt: ['p'], stakes: 100, cost, options: [opt('a', 'best'), opt('b', 'fair'), opt('c', 'weak')] }],
  outro: { won: ['won'], lost: ['lost'] },
});

/** Play the one round half right: the end state and the score. */
function halfRight(kind: BattleSpec['kind'], cost: number) {
  const b = compileBattle('t', oneRound(kind, cost));
  const s = answerRound(b, startBattle(b), ['b']).state;
  return { status: s.status, confidence: s.confidence, score: battleScore(b, s), need: b.need };
}

describe('the pass marks', () => {
  it('are 80% for a quest and 75% for an exam, in one place', () => {
    expect(PASS_MARK).toEqual({ quest: 80, exam: 75 });
  });
  it('a percentage is whole and rounded down, so what is shown is what is checked', () => {
    expect(percentOf(799, 1000)).toBe(79);
    expect(percentOf(800, 1000)).toBe(80);
    expect(percentOf(95, 100)).toBe(95);
    expect(percentOf(64, 80)).toBe(80);
    expect(percentOf(6, 7)).toBe(85);
    expect(percentOf(5, 7)).toBe(71);
    expect([percentOf(-3, 10), percentOf(12, 10), percentOf(1, 0)]).toEqual([0, 100, 0]);
    expect([passes(79, 80), passes(80, 80), passes(74, 75), passes(75, 75)]).toEqual([false, true, false, true]);
  });
  it('a quest battle: 79.9% Confidence fails, 80% passes', () => {
    expect(halfRight('design', 401)).toEqual({ status: 'lost', confidence: 799, score: 79, need: 80 });
    expect(halfRight('design', 400)).toEqual({ status: 'won', confidence: 800, score: 80, need: 80 });
    expect(halfRight('incident', 402)).toMatchObject({ status: 'lost', score: 79 });
  });
  it('an exam battle: 74.9% Confidence fails, 75% passes', () => {
    expect(halfRight('exam', 501)).toEqual({ status: 'lost', confidence: 749, score: 74, need: 75 });
    expect(halfRight('exam', 500)).toEqual({ status: 'won', confidence: 750, score: 75, need: 75 });
  });
  it('a battle knocked to 0 Confidence before the last round is lost at 0%', () => {
    const spec = oneRound('design', 2000);
    const b = compileBattle('t', { ...spec, rounds: [spec.rounds[0]!, { ...spec.rounds[0]!, id: 'r2' }] });
    const s = answerRound(b, startBattle(b), ['c']).state;
    expect([s.status, battleScore(b, s)]).toEqual(['lost', 0]);
  });
  it('the end screen says the score beside the pass mark, from the same number', () => {
    const b = compileBattle('t', oneRound('design', 40));
    const won = answerRound(b, startBattle(b), ['b']).state;
    expect(scoreLine({ battle: b, state: won })).toEqual({ key: 'ui.battle.score_passed', vars: { score: 98, need: 80 } });
    const lost = compileBattle('t', oneRound('exam', 600));
    const l = answerRound(lost, startBattle(lost), ['b']).state;
    expect(scoreLine({ battle: lost, state: l })).toEqual({ key: 'ui.battle.score_failed', vars: { score: 70, need: 75 } });
    // while the battle runs there is no verdict, only the score on the plate
    const fresh = openScreen(b, {});
    expect(scoreLine(fresh)).toBeNull();
    expect(scoreOf(fresh)).toEqual({ score: 100, need: 80 });
  });
});
