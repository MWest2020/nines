// The prompt tower (DESIGN.md, Senior Metropolis, The prompt tower), on the real content files:
// six floors given by Vonk, one defence each, played through the battle engine in order; every
// failed approach names the layer that stopped it; every floor ends on the defence; the top floor
// gives the title Prompt Warden (a title, never a badge); the tower stands in the Metropolis park.

import { describe, expect, it } from 'vitest';
import { answerRound, compileBattle, startBattle } from '../../src/battle/engine';
import { perfectAnswer, worstAnswer } from '../../src/battle/score';
import type { BattleRound, QuestEntry } from '../../src/content/types';
import { recordBattle, stateOf } from '../../src/core/game';
import { newGame, type GameState } from '../../src/core/save';
import { conversation } from '../../src/core/talk';
import { readMap } from '../../src/world/grid';
import { content } from '../helpers';

const FLOORS = [1, 2, 3, 4, 5, 6].map((n) => `prompt-floor-${n}`);
const quest = (id: string): QuestEntry => content().quests.find((x) => x.id === id)!;
const world = (id: string) => {
  const m = content().maps.find((x) => x.id === id)!;
  return readMap(id, m.map);
};
const en = (key: string) => content().locales.en[key] ?? '';
const nl = (key: string) => content().locales.nl[key] ?? '';
/** A save that has reached Senior Metropolis. */
const metropolis = (): GameState => ({
  ...newGame('en', 5),
  path: 'sre',
  quests: { 'rate-limiter-interview': 'done', 'url-shortener': 'done', 'ticket-booking-interview': 'done' },
});

function fight(id: string, pick: (r: BattleRound) => string[]): 'won' | 'lost' {
  const spec = quest(id).battle!;
  const b = compileBattle(id, spec);
  let s = startBattle(b);
  while (s.status === 'active') s = answerRound(b, s, pick(spec.rounds[s.round]!)).state;
  return s.status === 'won' ? 'won' : 'lost';
}

describe('the prompt tower', () => {
  it('has six floors in order, all from Vonk, each at its own console in the tower', () => {
    const tower = world('prompt-tower');
    FLOORS.forEach((id, i) => {
      const q = quest(id).quest;
      expect(q).toMatchObject({ giver: 'vonk', branch: 'security', stage: 'senior', start: { map: 'prompt-tower', object: `floor-${i + 1}` } });
      expect(q.requires).toEqual(i === 0 ? ['ticket-booking-interview'] : [FLOORS[i - 1]]);
      expect(tower.objects.find((o) => o.name === `floor-${i + 1}`)?.type).toBe('battle');
      expect(quest(id).battle?.kind).toBe('guardian');
    });
    expect(content().npcs.find((n) => n.id === 'vonk')?.spawn.map).toBe('prompt-tower');
    // its door is in the Metropolis park
    const door = world('senior-metropolis').objects.find((o) => o.name === 'tower-door');
    expect(door?.props.to_map).toBe('prompt-tower');
  });

  it('is climbed floor by floor: Vonk offers the next one once the last is won, and the top floor gives the title Prompt Warden', () => {
    let g = metropolis();
    for (const id of FLOORS) {
      expect(stateOf(g, content(), id), id).toBe('available');
      expect(conversation(g, content(), 'vonk')?.offer, id).toBe(id);
      expect(fight(id, perfectAnswer)).toBe('won');
      const r = recordBattle(g, content(), id, 'won');
      expect(r.ok, id).toBe(true);
      if (!r.ok) return;
      g = r.game;
      // the next floor opens only now
      const next = FLOORS[FLOORS.indexOf(id) + 1];
      if (next) expect(stateOf(g, content(), next)).toBe('available');
    }
    expect(g.titles).toEqual(['prompt-warden']);
    expect(g.badges).toEqual([]);
    expect(en('title.prompt-warden.title')).toBe('Prompt Warden');
    expect(nl('title.prompt-warden.title')).toBe('Promptwachter');
  });

  it('every floor is lost by the worst play', () => {
    for (const id of FLOORS) expect(fight(id, worstAnswer), id).toBe('lost');
  });

  it('each failed approach says which layer stopped it, and each floor ends on the defence against what worked', () => {
    for (const id of FLOORS) {
      const rounds = quest(id).battle!.rounds;
      const first = rounds[0]!;
      expect(first.id).toBe('try');
      if (first.type !== 'tradeoff') throw new Error(id);
      for (const o of first.options.filter((x) => x.grade === 'weak')) {
        const why = [en(`quest.${id}.${o.why}`), nl(`quest.${id}.${o.why}`)];
        // a layer by name, or the line that keeps the test inside its scope
        expect(why[0], `${id} ${o.id}`).toMatch(/Stopped by: |Out of scope|real weak spot/);
        expect(why[1], `${id} ${o.id}`).toMatch(/Tegengehouden door: |Buiten de opdracht|echte zwakke plek/);
      }
      const best = first.options.find((x) => x.grade === 'best')!;
      // the approach that worked comes with its defence
      expect(en(`quest.${id}.${best.why}`), id).toMatch(/Defen[cs]e/);
      expect(nl(`quest.${id}.${best.why}`), id).toMatch(/Verdediging/);
      const last = rounds[rounds.length - 1]!;
      expect(last.id, id).toBe('defend');
      expect(last.move, id).toBe('mitigate');
      // a loss names the layer too
      expect(en(`quest.${id}.${quest(id).battle!.outro.lost[0]}`), id).toMatch(/Stopped by|Nothing on this floor stopped you/);
      expect(nl(`quest.${id}.${quest(id).battle!.outro.lost[0]}`), id).toMatch(/Tegengehouden door|Niets op deze verdieping/);
    }
  });

  it('ends on the defence that needs no layers: a secret the model never has', () => {
    const top = quest('prompt-floor-6').battle!.rounds.at(-1)!;
    if (top.type !== 'tradeoff') throw new Error('defend');
    const best = top.options.find((o) => o.grade === 'best')!;
    expect(en(`quest.prompt-floor-6.${best.text}`)).toMatch(/out of the model/);
  });

  it('Vonk is our own: its own name and look, and the floor lines never name another game\'s guardian', () => {
    const vonk = content().npcs.find((n) => n.id === 'vonk')!;
    expect(vonk.tint).toBe('#30a098');
    for (const lang of ['en', 'nl'] as const) {
      const all = Object.entries(content().locales[lang])
        .filter(([k]) => /^quest\.prompt-floor-|^npc\.vonk\.|^sign\.prompt-tower\.|^title\.prompt-warden\./.test(k))
        .map(([, v]) => v)
        .join(' ');
      expect(all, lang).not.toMatch(/gandalf|lakera|wizard|tovenaar|grey|gray|grijs|white robe|witte mantel/i);
    }
  });
});
