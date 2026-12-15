// The turn layer (Mark, 15 Dec 2026, #160; src/battle/turns.ts, src/battle/haiku.ts): speed order, the
// opponent's moves with their modifier, the statuses, coffee, the haiku hint, the screen's act phase, and the
// content's two Tech Leaders played turn by turn (fair as the validator holds them).

import { describe, expect, it } from 'vitest';
import type { BattleRound, BattleSpec, CommandRound, OrderRound } from '../../src/content/types';
import { compileBattle, startBattle } from '../../src/battle/engine';
import { haikuFor, haikuKey } from '../../src/battle/haiku';
import { perfectAnswer, worstAnswer } from '../../src/battle/score';
import * as S from '../../src/battle/screen';
import * as T from '../../src/battle/turns';
import { newGame } from '../../src/core/save';
import { hintOffer, takeHint } from '../../src/core/tokens';
import { contentWith } from '../helpers';

const opt = (id: string, grade: 'best' | 'fair' | 'weak') => ({ id, grade, text: `${id}.t`, why: `${id}.w` });
const trade = (id: string): BattleRound => ({ id, type: 'tradeoff', prompt: ['p'], stakes: 20, cost: 30, options: [opt('a', 'best'), opt('b', 'fair'), opt('c', 'weak')] });

const LEADER: BattleSpec = {
  schema: 1,
  kind: 'leader',
  attacker: 'attacker',
  intro: ['intro'],
  trigger: { kind: 'npc' },
  meters: { confidence: 160, pressure: 120 },
  leader: { retreat: { map: 'junior-village', point: 'uplink-road' }, phases: [{ at: 50, line: 'phase.1' }] },
  turns: {
    speed: 5,
    moves: [
      { id: 'hit', name: 'm.hit', line: 'm.hit.l', power: 8 },
      { id: 'curve', name: 'm.curve', line: 'm.curve.l', power: 0, status: 'rattled' },
      { id: 'tired', name: 'm.tired', line: 'm.tired.l', power: 4, status: 'fatigue' },
      { id: 'late', name: 'm.late', line: 'm.late.l', power: 8, phase: 2 },
    ],
  },
  rounds: ['r1', 'r2', 'r3', 'r4', 'r5', 'r6', 'r7', 'r8'].map(trade),
  outro: { won: ['won'], lost: ['lost'] },
};

const INTERVIEW: BattleSpec = { ...LEADER, kind: 'design', leader: undefined, turns: undefined, meters: undefined, rounds: ['r1', 'r2', 'r3', 'r4'].map(trade) };

const setup = (spec: BattleSpec = LEADER) => {
  const b = compileBattle('q', spec);
  return { b, rules: T.turnRulesOf('q', spec)!, s: startBattle(b) };
};

describe('the opponent of a turn-based fight', () => {
  it('uses the battle own moves with its own keys, or the kind defaults with global ones; others have none', () => {
    expect(T.turnRulesOf('q', LEADER)!.moves[0]).toMatchObject({ name: 'quest.q.m.hit', line: 'quest.q.m.hit.l', power: 8 });
    const interview = T.turnRulesOf('q', INTERVIEW)!;
    expect(interview.moves.every((m) => m.power === 0)).toBe(true);
    expect(interview.moves[0]!.name).toBe('ui.battle.turn.move.listen');
    expect(T.turnRulesOf('q', { ...LEADER, kind: 'incident', leader: undefined, turns: undefined })).toBeNull();
    expect(T.isTurnBased({ ...LEADER, kind: 'exam', leader: undefined, turns: undefined })).toBe(false);
  });

  it('acts after a quicker player and before a slower one (on-call fatigue makes the player slower)', () => {
    const { rules } = setup();
    const ts = T.startTurns();
    expect(T.playerSpeed(ts)).toBe(T.PLAYER_SPEED);
    expect(T.foeIsFaster(rules, ts)).toBe(false);
    const tired: T.TurnState = { ...ts, statuses: [{ id: 'fatigue', turns: 3 }] };
    expect(T.playerSpeed(tired)).toBe(T.PLAYER_SPEED - 2);
    expect(T.foeIsFaster(rules, tired)).toBe(true);
    // ties go to the player
    expect(T.foeIsFaster({ ...rules, speed: T.PLAYER_SPEED }, ts)).toBe(false);
  });

  it('uses its moves in turn, hits for power times the modifier, and the later phase adds moves and hits harder', () => {
    const { b, rules, s } = setup();
    let ts = T.startTurns();
    const first = T.foeAct(rules, b, s, ts);
    expect(first.event).toMatchObject({ confidence: -8, mod: 1 });
    expect(first.event!.move.id).toBe('hit');
    // once it acted this turn it waits for the next
    expect(T.foeAct(rules, b, first.state, first.turns).event).toBeNull();
    ts = { ...first.turns, foeDone: false };
    expect(T.nextMove(rules, b, first.state, ts)!.id).toBe('curve');
    // past the phase line (Resolve 60 of 120): the late move joins and everything hits 1.5 times as hard
    const late = { ...s, pressure: 60 };
    expect(T.phaseOf(b, late)).toBe(2);
    const r = T.foeAct(rules, b, late, { ...T.startTurns(), acts: 3 });
    expect(r.event!.move.id).toBe('late');
    expect(r.event).toMatchObject({ confidence: -12, mod: 1.5 });
    // knocking the player out ends the fight
    expect(T.foeAct(rules, b, { ...s, confidence: 5 }, T.startTurns()).state.status).toBe('lost');
  });

  it('puts statuses on the player: a curveball makes the next miss cost half again, once', () => {
    const { b, rules, s } = setup();
    const r = T.foeAct(rules, b, s, { ...T.startTurns(), acts: 1 });
    expect(r.turns.statuses).toEqual([{ id: 'rattled', turns: 1 }]);
    const a = T.answerTurn(b, r.state, r.turns, ['c']);
    expect(a.result.confidence).toBe(-45);
    expect(a.turns.statuses).toEqual([]);
    // an ordinary miss
    expect(T.answerTurn(b, s, T.startTurns(), ['c']).result.confidence).toBe(-30);
  });

  it('drains on-call fatigue at the end of each turn for three turns; coffee ends it, heals and makes the player quicker', () => {
    const { b, s } = setup();
    let ts: T.TurnState = { ...T.startTurns(), statuses: [{ id: 'fatigue', turns: 3 }] };
    let st = s;
    const drained: number[] = [];
    for (let i = 0; i < 4; i++) {
      const e = T.endTurn(st, ts);
      drained.push(e.drained);
      st = e.state;
      ts = e.turns;
    }
    expect(drained).toEqual([-4, -4, -4, 0]);
    const tired: T.TurnState = { ...T.startTurns(), statuses: [{ id: 'fatigue', turns: 2 }] };
    const c = T.drinkCoffee(b, { ...s, confidence: 100 }, tired);
    expect(c).toMatchObject({ healed: T.COFFEE_HEAL, cured: true });
    expect(c.turns.statuses).toEqual([{ id: 'focused', turns: 3 }]);
    expect(T.playerSpeed(c.turns)).toBe(T.PLAYER_SPEED + 2);
    // never above full
    expect(T.drinkCoffee(b, { ...s, confidence: 150 }, T.startTurns()).healed).toBe(10);
  });

  it('plays a fixture leader fairly: a perfect play wins, the worst loses, two misses anywhere are forgiven', () => {
    const { b, rules, s } = setup();
    expect(T.simulate(rules, b, s, (r) => perfectAnswer(r)).status).toBe('won');
    expect(T.simulate(rules, b, s, (r) => worstAnswer(r)).status).toBe('lost');
    for (let x = 0; x < 8; x++) for (let y = x + 1; y < 8; y++) expect(T.simulate(rules, b, s, (r, i) => (i === x || i === y ? worstAnswer(r) : perfectAnswer(r))).status).toBe('won');
  });

  it('keeps an interview passable: its moves cost no Confidence, so a perfect play keeps all of it', () => {
    const { b, rules, s } = setup(INTERVIEW);
    expect(T.simulate(rules, b, s, (r) => perfectAnswer(r))).toMatchObject({ status: 'won', confidence: 100 });
    expect(T.simulate(rules, b, s, (r) => worstAnswer(r)).status).toBe('lost');
  });
});

describe('the haiku hint', () => {
  it('strikes a weak card, sets an order first step, names a command tool, and gives nothing it cannot', () => {
    expect(haikuFor(trade('r'), ['a', 'b', 'c'])).toEqual({ kind: 'strike', card: 'c' });
    const onlyFair: BattleRound = { ...trade('r'), options: [opt('a', 'best'), opt('b', 'fair')] } as BattleRound;
    expect(haikuFor(onlyFair, ['b', 'a'])).toEqual({ kind: 'strike', card: 'b' });
    const order: OrderRound = { id: 'o', type: 'order', prompt: ['p'], stakes: 20, items: [{ id: 'x', text: 'x', why: 'x' }, { id: 'y', text: 'y', why: 'y' }] };
    expect(haikuFor(order, ['y', 'x'])).toEqual({ kind: 'first', card: 'x' });
    expect(haikuFor({ ...order, items: order.items.map((i) => ({ ...i, rank: 1 })) }, ['y', 'x'])).toBeNull();
    const cmd: CommandRound = { id: 'c', type: 'command', prompt: ['p'], stakes: 20, accept: ['sudo journalctl -u nginx -n 50'], why: 'w' };
    expect(haikuFor(cmd, [])).toEqual({ kind: 'tool', word: 'journalctl' });
  });

  it('is paid like any hint of the quest: one token, under its own key', () => {
    const content = contentWith(['worldMap']);
    const key = haikuKey('journal');
    const game = { ...newGame('en', 1), tokens: 2 };
    expect(hintOffer(game, content, 'uplink-leader', key)).toMatchObject({ kind: 'ask', cost: 1 });
    const r = takeHint(game, content, 'uplink-leader', key);
    expect(r.ok && r.game.tokens).toBe(1);
    expect(takeHint(game, content, 'uplink-leader', haikuKey('no-such-round')).ok).toBe(false);
  });
});

describe('the screen of a turn-based fight', () => {
  const open = (bag: Record<string, number> = {}) => {
    const { b, rules } = setup();
    return S.openScreen(b, { seed: 1, turns: rules, bag });
  };

  it('opens on the act phase with the question on the table and says who is quicker', () => {
    const s = open();
    expect(s.phase).toBe('act');
    expect(s.transcript.some((e) => e.kind === 'turn' && e.n === 1 && !e.foeFirst)).toBe(true);
    expect(s.transcript.at(-1)).toMatchObject({ kind: 'attacker' });
    // a battle without the turn layer opens on its cards as before
    expect(S.openScreen(compileBattle('q', LEADER), { seed: 1 }).phase).toBe('answer');
  });

  it('answers, lets the slower opponent move after, and starts the next turn on Continue', () => {
    let s = S.choose(open(), 'answer');
    expect(s.phase).toBe('answer');
    s = S.toggle(s, 'a');
    s = S.send(s);
    expect(s.phase).toBe('review');
    expect(s.state.pressure).toBe(100);
    const foe = s.transcript.filter((e) => e.kind === 'foe');
    expect(foe).toHaveLength(1);
    expect(s.state.confidence).toBe(152);
    expect(s.turns!.foe!.move.id).toBe('hit');
    s = S.next(s);
    expect(s.phase).toBe('act');
    expect(s.turns!.ts.turn).toBe(2);
    expect(s.view!.round.id).toBe('r2');
  });

  it('goes back from the cards to the actions and from the backpack to the actions', () => {
    let s = S.choose(open(), 'answer');
    s = S.back(s);
    expect(s.phase).toBe('act');
    s = S.choose(s, 'items');
    expect(s.turns!.menu).toBe('items');
    expect(S.back(s).turns!.menu).toBe('actions');
  });

  it('spends a coffee (the action), keeps the question, and refuses one the backpack does not hold', () => {
    expect(S.useCoffee(open())).toEqual(open());
    let s = open({ coffee: 2 });
    s = { ...s, state: { ...s.state, confidence: 100 } };
    s = S.useCoffee(s);
    expect(s.phase).toBe('review');
    expect(S.carried(s, T.COFFEE)).toBe(1);
    expect(s.transcript.some((e) => e.kind === 'item' && e.confidence === 30)).toBe(true);
    // the opponent still moved this turn
    expect(s.state.confidence).toBe(100 + 30 - 8);
    s = S.next(s);
    expect(s.phase).toBe('act');
    expect(s.view!.round.id).toBe('r1');
    expect(s.state.log).toHaveLength(0);
    // quicker for the two turns after the coffee's own
    expect(T.playerSpeed(s.turns!.ts)).toBe(T.PLAYER_SPEED + 2);
    s = S.next(S.send(S.toggle(S.choose(s, 'answer'), 'a')));
    expect(T.playerSpeed(s.turns!.ts)).toBe(T.PLAYER_SPEED + 2);
    s = S.next(S.send(S.toggle(S.choose(s, 'answer'), 'a')));
    expect(s.turns!.ts.statuses.some((x) => x.id === 'focused')).toBe(false);
  });

  it('a haiku strikes a card that can no longer be picked, once a round, without spending the action', () => {
    let s = open();
    expect(S.canHaiku(s)).toBe(true);
    s = S.useHaiku(s);
    expect(s.phase).toBe('answer');
    expect(S.struck(s, 'c')).toBe(true);
    expect(S.toggle(s, 'c')).toBe(s);
    expect(S.canHaiku(s)).toBe(false);
    expect(s.transcript.at(-1)).toMatchObject({ kind: 'haiku', text: 'quest.q.c.t' });
    // the next round has a haiku of its own again
    s = S.next(S.send(S.toggle(s, 'a')));
    expect(S.canHaiku(s)).toBe(true);
  });

  it('keeps the backpack across a retry and starts the turns over', () => {
    let s = open({ coffee: 1 });
    s = S.next(S.useCoffee(s));
    const r = S.retry(s);
    expect(r.turns!.ts.turn).toBe(1);
    expect(S.carried(r, T.COFFEE)).toBe(0);
  });
});

describe('the content Tech Leaders, turn by turn', () => {
  const content = contentWith(['worldMap']);
  for (const id of ['uplink-leader', 'medior-leader']) {
    it(`${id}: a perfect play wins without items, the worst loses, two misses anywhere are forgiven, three are not`, () => {
      const q = content.quests.find((x) => x.id === id)!;
      const b = compileBattle(id, q.battle!);
      const rules = T.turnRulesOf(id, q.battle!)!;
      expect(q.battle!.turns).toBeDefined();
      expect(T.simulate(rules, b, startBattle(b), (r) => perfectAnswer(r)).status).toBe('won');
      expect(T.simulate(rules, b, startBattle(b), (r) => worstAnswer(r)).status).toBe('lost');
      const n = b.spec.rounds.length;
      let three = 0;
      for (let x = 0; x < n; x++) {
        for (let y = x + 1; y < n; y++) {
          expect(T.simulate(rules, b, startBattle(b), (r, i) => (i === x || i === y ? worstAnswer(r) : perfectAnswer(r))).status, `misses ${x + 1}, ${y + 1}`).toBe('won');
          for (let z = y + 1; z < n; z++) if (T.simulate(rules, b, startBattle(b), (r, i) => (i === x || i === y || i === z ? worstAnswer(r) : perfectAnswer(r))).status === 'won') three++;
        }
      }
      expect(three).toBe(0);
    });
  }
});
