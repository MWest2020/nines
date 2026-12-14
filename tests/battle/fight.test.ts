// The fight presentation (src/battle/fight.ts) and what it adds to the engine and the screen:
// critical hits that change nothing but the look, move labels with their defaults, the
// opponent's defaults, attack lines in the transcript, and every battle in content checked as
// a fight.

import { describe, expect, it } from 'vitest';
import { answerRound, compileBattle, startBattle } from '../../src/battle/engine';
import * as F from '../../src/battle/fight';
import { isCrit, perfectAnswer, worstAnswer } from '../../src/battle/score';
import * as S from '../../src/battle/screen';
import type { BattleRound, BattleSpec } from '../../src/content/types';
import { content } from '../helpers';

const opt = (id: string, grade: 'best' | 'fair' | 'weak', extra: Record<string, unknown> = {}) => ({ id, grade, text: `${id}.t`, why: `${id}.w`, ...extra });

const SPEC: BattleSpec = {
  schema: 1,
  kind: 'incident',
  attacker: 'attacker',
  intro: ['intro.1'],
  trigger: { kind: 'npc' },
  rounds: [
    { id: 'first', type: 'tradeoff', attack: 'first.attack', prompt: ['first.ctx', 'first.q'], stakes: 40, options: [opt('ack', 'best', { crit: true }), opt('dig', 'fair'), opt('wait', 'weak')] },
    { id: 'look', type: 'tradeoff', move: 'diagnose', prompt: ['look.q'], stakes: 30, options: [opt('deploys', 'best'), opt('cpu', 'fair'), opt('social', 'weak')] },
    {
      id: 'steps',
      type: 'order',
      crit: true,
      prompt: ['steps.q'],
      stakes: 30,
      items: [
        { id: 's1', text: 's1.t', why: 's1.w' },
        { id: 's2', text: 's2.t', why: 's2.w' },
        { id: 's3', text: 's3.t', why: 's3.w' },
      ],
    },
    { id: 'after', type: 'tradeoff', prompt: ['after.q'], stakes: 20, options: [opt('watch', 'best', { move: 'communicate' }), opt('bed', 'weak', { move: 'document' }), opt('redo', 'weak', { move: 'mitigate' })] },
  ],
  outro: { won: ['won'], lost: ['lost'] },
};
const B = compileBattle('fixture', SPEC);
const round = (id: string) => SPEC.rounds.find((r) => r.id === id)! as BattleRound;

describe('critical hits', () => {
  it('only a perfect answer that content marks lands as one', () => {
    expect(isCrit(round('first'), ['ack'])).toBe(true);
    expect(isCrit(round('first'), ['dig'])).toBe(false);
    expect(isCrit(round('look'), ['deploys'])).toBe(false); // perfect, but not marked
    expect(isCrit(round('steps'), ['s1', 's2', 's3'])).toBe(true); // a marked order round, in order
    expect(isCrit(round('steps'), ['s2', 's1', 's3'])).toBe(false);
  });
  it('look only: the meters move exactly as without the mark', () => {
    const plain = compileBattle('plain', { ...SPEC, rounds: SPEC.rounds.map((r) => (r.type === 'order' ? { ...r, crit: false } : r.type === 'tradeoff' ? { ...r, options: r.options.map(({ crit: _c, ...o }) => o) } : r)) });
    let a = startBattle(B);
    let b = startBattle(plain);
    for (const r of SPEC.rounds) {
      const ra = answerRound(B, a, perfectAnswer(r));
      const rb = answerRound(plain, b, perfectAnswer(r));
      expect({ ...ra.result, crit: false }).toEqual(rb.result);
      expect(ra.state).toEqual({ ...rb.state, id: 'fixture' });
      a = ra.state;
      b = rb.state;
    }
    expect(a.status).toBe('won');
  });
  it('names each answer as a hit: crit, hit, partial or miss', () => {
    const s = startBattle(B);
    expect(F.hitOf(answerRound(B, s, ['ack']).result)).toBe('crit');
    expect(F.hitOf(answerRound(B, s, ['dig']).result)).toBe('partial');
    expect(F.hitOf(answerRound(B, s, ['wait']).result)).toBe('miss');
    expect(F.hitOf({ quality: 1, crit: false })).toBe('hit');
  });
});

describe('move labels', () => {
  it('a card\'s own move, else the round\'s, else one derived from the round', () => {
    expect(F.moveOf('incident', round('after'), 'bed')).toBe('document');
    expect(F.moveOf('incident', round('look'), 'cpu')).toBe('diagnose');
    expect(F.moveOf('incident', round('steps'), 's2')).toBe('plan');
    expect(F.moveOf('incident', round('first'), 'ack')).toBeNull(); // an incident trade-off: no guess
  });
  it('derived moves follow what the round asks for', () => {
    const r = (type: BattleRound['type']) => ({ ...round('first'), type }) as BattleRound;
    expect(F.derivedMove('design', r('clarify'))).toBe('ask');
    expect(F.derivedMove('design', r('estimate'))).toBe('estimate');
    expect(F.derivedMove('design', r('flaw'))).toBe('review');
    expect(F.derivedMove('design', r('tradeoff'))).toBe('design');
    expect(F.derivedMove('stakeholder', r('tradeoff'))).toBe('negotiate');
    expect(F.derivedMove('incident', r('tradeoff'))).toBeNull();
    // the prompt tower's guardian is asked things (DESIGN.md, The prompt tower)
    expect(F.derivedMove('guardian', r('tradeoff'))).toBe('ask');
    expect(F.derivedMove('guardian', r('flaw'))).toBe('review');
  });
  it('every kind has its header, meter and opening line in both languages', () => {
    const { en, nl } = content().locales;
    for (const kind of Object.keys(S.KIND_KEY) as (keyof typeof S.KIND_KEY)[]) {
      for (const key of [S.KIND_KEY[kind], S.PRESSURE_KEY[kind], `ui.battle.encounter.${kind}`, F.stampKey(kind)]) {
        expect(en[key], key).toBeTruthy();
        expect(nl[key], key).toBeTruthy();
      }
    }
  });
  it('every move has a label in both languages', () => {
    const { en, nl } = content().locales;
    for (const m of F.MOVE_TYPES) {
      expect(en[F.moveKey(m)], m).toBeTruthy();
      expect(nl[F.moveKey(m)], m).toBeTruthy();
    }
  });
});

describe('the opponent', () => {
  it('defaults by kind: the giver for a person, the attacker for an incident', () => {
    expect(F.opponentOf('q', { ...SPEC, kind: 'stakeholder' })).toEqual({ name: null, meter: 'ui.battle.pressure.stakeholder', encounter: 'ui.battle.encounter.stakeholder' });
    expect(F.opponentOf('q', SPEC).name).toBe('quest.q.attacker');
    expect(F.lookOf('incident')).toBe('screen');
    expect(F.lookOf('design')).toBe('person');
    expect(F.lookOf('guardian')).toBe('person');
    expect(F.opponentOf('q', { ...SPEC, kind: 'guardian' })).toEqual({ name: null, meter: 'ui.battle.pressure.guardian', encounter: 'ui.battle.encounter.guardian' });
  });
  it('takes the battle\'s own name, meter label and opening line', () => {
    const spec = { ...SPEC, opponent: { name: 'opponent.name', meter: 'opponent.meter', encounter: 'opponent.encounter' } };
    expect(F.opponentOf('q', spec)).toEqual({ name: 'quest.q.opponent.name', meter: 'quest.q.opponent.meter', encounter: 'quest.q.opponent.encounter' });
  });
  it('release flag wildEncounters: on, a listed battle opens with its flagged line; off, as before', () => {
    const spec = { ...SPEC, opponent: { name: 'opponent.name', encounter: 'opponent.encounter' } };
    expect(F.opponentOf('q', spec, ['q'], true).encounter).toBe('wild.q');
    expect(F.wildKey('q')).toBe('wild.q');
    // off: exactly what a battle without a flagged line gets
    expect(F.opponentOf('q', spec, ['q'], false)).toEqual(F.opponentOf('q', spec));
    expect(F.opponentOf('q', spec, ['q'], false).encounter).toBe('quest.q.opponent.encounter');
    // on, but this battle has no flagged line: its own line (or the kind's default)
    expect(F.opponentOf('q', spec, ['other'], true).encounter).toBe('quest.q.opponent.encounter');
    expect(F.opponentOf('q', SPEC, ['other'], true).encounter).toBe('ui.battle.encounter.incident');
    // the name and meter never change
    expect(F.opponentOf('q', spec, ['q'], true).name).toBe('quest.q.opponent.name');
  });
  it('attacks with the round\'s attack line, else with its question', () => {
    expect(F.attackOf('q', round('first'))).toBe('quest.q.first.attack');
    expect(F.attackOf('q', round('look'))).toBe('quest.q.look.q');
  });
  it('the incident screen\'s graph follows the meter, clamped', () => {
    expect(F.trail(100, [-30, 0, -50, -40])).toEqual([100, 70, 70, 20, 0]);
  });
});

describe('the screen', () => {
  it('puts the opponent\'s move in the transcript before the question', () => {
    const s = S.openScreen(B);
    const lines = s.transcript.filter((e) => e.kind === 'attack' || e.kind === 'attacker').map((e) => `${e.kind}:${e.text}`);
    expect(lines).toEqual(['attack:quest.fixture.first.attack', 'attacker:quest.fixture.first.ctx', 'attacker:quest.fixture.first.q']);
  });
  it('marks a critical hit in the note and the debrief', () => {
    let s = S.send(S.toggle(S.openScreen(B), 'ack'));
    const note = s.transcript.at(-1)!;
    expect(note.kind === 'note' && note.crit).toBe(true);
    expect(s.debrief[0]!.crit).toBe(true);
    s = S.send(S.toggle(S.next(s), 'deploys'));
    expect(s.debrief[1]!.crit).toBe(false);
  });
});

describe('every battle in content, as a fight', () => {
  const battles = content().quests.filter((q) => q.battle);
  const { en, nl } = content().locales;
  it('has an opponent with words in both languages, defaults included', () => {
    for (const q of battles) {
      const o = F.opponentOf(q.id, q.battle!);
      for (const key of [o.meter, o.encounter, ...(o.name ? [o.name] : [])]) {
        expect(en[key], `${q.id}: ${key}`).toBeTruthy();
        expect(nl[key], `${q.id}: ${key}`).toBeTruthy();
      }
      for (const r of q.battle!.rounds) expect(en[F.attackOf(q.id, r)], `${q.id}/${r.id}`).toBeTruthy();
    }
  });
  it('never lets a move label single out the best answer', () => {
    for (const q of battles) {
      for (const r of q.battle!.rounds) {
        if (r.type === 'order' || r.type === 'command') continue;
        const moves = r.options.map((o) => F.moveOf(q.battle!.kind, r, o.id));
        const best = new Set(perfectAnswer(r).map((id) => F.moveOf(q.battle!.kind, r, id)));
        const others = new Set(r.options.filter((o) => !perfectAnswer(r).includes(o.id)).map((o) => F.moveOf(q.battle!.kind, r, o.id)));
        if (new Set(moves).size === 1) continue;
        for (const m of best) expect(others.has(m), `${q.id}/${r.id}: only the best answer is "${m}"`).toBe(true);
      }
    }
  });
  it('a crit never lands on the worst play', () => {
    for (const q of battles) {
      for (const practice of [false, true]) {
        const b = compileBattle(q.id, q.battle!, { practice });
        let s = startBattle(b);
        for (const r of b.spec.rounds) {
          if (s.status !== 'active') break;
          const { state, result } = answerRound(b, s, worstAnswer(r));
          expect(result.crit, `${q.id}/${r.id}`).toBe(false);
          s = state;
        }
      }
    }
  });
});

describe('the release flag wildEncounters in content (Mark, 30 Nov 2026, #46)', () => {
  const { en, nl } = content().locales;
  it('the flagged battles have a line in both languages, and only battles', () => {
    const wild = content().wild;
    expect(wild.length).toBeGreaterThanOrEqual(3);
    expect(wild.length).toBeLessThanOrEqual(5);
    for (const id of wild) {
      expect(content().quests.find((q) => q.id === id)?.battle, id).toBeTruthy();
      expect(en[F.wildKey(id)], id).toMatch(/^A wild .+ appeared!/);
      expect(nl[F.wildKey(id)], id).toMatch(/^Een wilde? .+ verschijnt!/);
    }
  });
  it('on: those battles open with it; off: every battle opens with its own line, as before', () => {
    const wild = content().wild;
    for (const q of content().quests.filter((x) => x.battle)) {
      const own = F.opponentOf(q.id, q.battle!).encounter;
      const on = F.opponentOf(q.id, q.battle!, wild, true).encounter;
      const off = F.opponentOf(q.id, q.battle!, wild, false).encounter;
      expect(off, q.id).toBe(own);
      expect(on, q.id).toBe(wild.includes(q.id) ? F.wildKey(q.id) : own);
      // a battle's own opening line never says it
      expect(en[off] ?? '', q.id).not.toMatch(/^A wild/i);
    }
  });
});
