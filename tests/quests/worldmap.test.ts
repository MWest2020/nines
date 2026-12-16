// The world map's first road (release flag worldMap; docs/explanation/world-map.md): Uplink Road's two
// encounters and Hanneke, Junior Village's Ops Leader, as the bundle of a build with the flag has them, and
// nothing of them in a build without it.

import { describe, expect, it } from 'vitest';
import type { BattleRound, QuestEntry } from '../../src/content/types';
import { answerRound, compileBattle, startBattle } from '../../src/battle/engine';
import { commandGrade, perfectAnswer, worstAnswer } from '../../src/battle/score';
import { isTurnBased, simulate, turnRulesOf } from '../../src/battle/turns';
import { releaseFlags } from '../../src/core/flags';
import { stateOf } from '../../src/core/game';
import { newGame } from '../../src/core/save';
import { conversation } from '../../src/core/talk';
import { loadContent } from '../../tools/content/load';
import { CONTENT_DIR, contentWith, SCHEMA_DIR } from '../helpers';

const bundle = () => contentWith(['worldMap']);
const quest = (id: string): QuestEntry => bundle().quests.find((q) => q.id === id)!;
const IDS = ['uplink-tijs', 'uplink-saar', 'uplink-leader'];

/** Play a battle with one answer per round; the status and how many rounds it took. */
function play(id: string, pick: (r: BattleRound) => string[]) {
  const b = compileBattle(id, quest(id).battle!);
  let s = startBattle(b);
  let n = 0;
  while (s.status === 'active') {
    s = answerRound(b, s, pick(b.spec.rounds[s.round]!)).state;
    n++;
  }
  return { status: s.status, rounds: n, confidence: s.confidence, pressure: s.pressure };
}

describe('Uplink Road in a build with worldMap', () => {
  it('has the road, its three people and their quests; the encounters open from the start, Hanneke after three village quests', () => {
    expect(bundle().maps.some((m) => m.id === 'uplink-road')).toBe(true);
    for (const id of IDS) expect(quest(id).quest.release).toBe('worldMap');
    for (const id of ['uplink-tijs', 'uplink-saar']) expect(stateOf(newGame('en', 1), bundle(), id)).toBe('available');
    // since M2 she guards the road to Medior City, in Ingrid's place, after the quests Ingrid asked for
    expect(stateOf(newGame('en', 1), bundle(), 'uplink-leader')).toBe('locked');
    const ready = { ...newGame('en', 1), quests: { 'disk-full': 'done' as const, 'service-down': 'done' as const, 'broken-pipeline': 'done' as const } };
    expect(stateOf(ready, bundle(), 'uplink-leader')).toBe('available');
    expect(conversation(ready, bundle(), 'hanneke')?.offer).toBe('uplink-leader');
  });

  it('makes Hanneke a Tech Leader: a knock-out in round 6 for a perfect play, lost after four misses', () => {
    const spec = quest('uplink-leader').battle!;
    expect(spec.kind).toBe('leader');
    expect(spec.leader?.retreat).toEqual({ map: 'junior-village', point: 'uplink-road' });
    expect(spec.rounds.filter((r) => r.type === 'command')).toHaveLength(3);
    // without the turn layer (her moves: tests/battle/turns.test.ts); Confidence 160 since M2
    expect(play('uplink-leader', perfectAnswer)).toMatchObject({ status: 'won', rounds: 6, confidence: 160, pressure: 0 });
    expect(play('uplink-leader', worstAnswer)).toMatchObject({ status: 'lost', rounds: 6, confidence: 0 });
  });

  it('forgives two misses and not three, wherever they fall', () => {
    const rounds = quest('uplink-leader').battle!.rounds.length;
    for (let a = 0; a < rounds; a++) {
      for (let b = a + 1; b < rounds; b++) {
        const two = (r: BattleRound) => {
          const i = quest('uplink-leader').battle!.rounds.indexOf(r);
          return i === a || i === b ? worstAnswer(r) : perfectAnswer(r);
        };
        // two misses in the first six rounds push the knock-out to round 8; later ones never come
        expect(play('uplink-leader', two).status, `misses in rounds ${a + 1} and ${b + 1}`).toBe('won');
        for (let c = b + 1; c < Math.min(rounds, 6); c++) {
          const three = (r: BattleRound) => {
            const i = quest('uplink-leader').battle!.rounds.indexOf(r);
            return i === a || i === b || i === c ? worstAnswer(r) : perfectAnswer(r);
          };
          expect(play('uplink-leader', three).status, `misses in rounds ${a + 1}, ${b + 1} and ${c + 1}`).toBe('lost');
        }
      }
    }
  });

  it('accepts the ways people really type the commands, and half of the near misses', () => {
    const round = (q: string, id: string) => quest(q).battle!.rounds.find((r) => r.id === id)! as Extract<BattleRound, { type: 'command' }>;
    expect(commandGrade(round('uplink-leader', 'journal'), 'sudo journalctl -u nginx.service -n 50')).toBe('best');
    expect(commandGrade(round('uplink-leader', 'journal'), 'journalctl -u nginx')).toBe('fair');
    expect(commandGrade(round('uplink-leader', 'reload'), 'sudo systemctl reload nginx')).toBe('best');
    expect(commandGrade(round('uplink-leader', 'reload'), 'sudo systemctl restart nginx')).toBe('fair');
    expect(commandGrade(round('uplink-leader', 'port'), 'sudo ss -pnlt')).toBe('best');
    expect(commandGrade(round('uplink-leader', 'port'), 'sudo lsof -i :8080')).toBe('best');
    expect(commandGrade(round('uplink-leader', 'port'), 'ss -tln')).toBe('fair');
    expect(commandGrade(round('uplink-tijs', 'dfh'), 'df -Th')).toBe('best');
    expect(commandGrade(round('uplink-saar', 'addr'), 'ip address show')).toBe('best');
    expect(commandGrade(round('uplink-saar', 'addr'), 'ip route')).toBe('weak');
  });

  it('plays the two encounters as street battles: three rounds, won right, lost wrong', () => {
    for (const id of ['uplink-tijs', 'uplink-saar']) {
      expect(quest(id).battle!.kind).toBe('stakeholder');
      expect(play(id, perfectAnswer)).toMatchObject({ status: 'won', rounds: 3 });
      expect(play(id, worstAnswer)).toMatchObject({ status: 'lost' });
    }
  });

  it('plays the five short fights of 16 Dec 2026 on the battle scene: optional, three rounds, one typed command, turn by turn fair', () => {
    // Mark, 16 Dec 2026: "Wel moeten er daarna ook wat meer van deze korte gevechten komen her en der"
    const where: Record<string, string> = { 'uplink-wout': 'uplink-road', 'uplink-nienke': 'uplink-road', 'village-mirthe': 'junior-village', 'medior-stijn': 'medior-city', 'medior-bregje': 'medior-city' };
    for (const [id, map] of Object.entries(where)) {
      const q = quest(id);
      expect(q.quest.release).toBe('worldMap');
      expect(q.quest.start.map).toBe(map);
      expect(q.quest.requires).toEqual([]);
      expect(q.quest.reward.money).toBeLessThanOrEqual(60);
      const spec = q.battle!;
      expect(spec.kind).toBe('stakeholder');
      expect(spec.trigger.kind).toBe('npc');
      expect(isTurnBased(spec)).toBe(true);
      expect(spec.rounds.filter((r) => !r.extra)).toHaveLength(3);
      expect(spec.rounds.filter((r) => r.type === 'command')).toHaveLength(1);
      expect(spec.turns!.moves.every((m) => m.power === 0 && m.status !== 'fatigue')).toBe(true);
      expect(play(id, perfectAnswer)).toMatchObject({ status: 'won', rounds: 3 });
      expect(play(id, worstAnswer)).toMatchObject({ status: 'lost' });
      const rules = turnRulesOf(id, spec)!;
      const c = compileBattle(id, spec);
      expect(simulate(rules, c, startBattle(c), (r) => perfectAnswer(r)).status).toBe('won');
      expect(simulate(rules, c, startBattle(c), (r) => worstAnswer(r)).status).toBe('lost');
    }
    // the village and the road are open from the start; Medior City's two wait behind the city's own gate
    for (const id of ['uplink-wout', 'uplink-nienke', 'village-mirthe']) expect(stateOf(newGame('en', 1), bundle(), id)).toBe('available');
  });

  it('accepts the usual ways of typing the short fights\' commands', () => {
    const round = (q: string, id: string) => quest(q).battle!.rounds.find((r) => r.id === id)! as Extract<BattleRound, { type: 'command' }>;
    expect(commandGrade(round('uplink-wout', 'list'), 'crontab -l')).toBe('best');
    expect(commandGrade(round('uplink-wout', 'list'), 'crontab -e')).toBe('fair');
    expect(commandGrade(round('uplink-nienke', 'enable'), 'sudo systemctl enable --now nestcam')).toBe('best');
    expect(commandGrade(round('uplink-nienke', 'enable'), 'systemctl enable nestcam')).toBe('fair');
    expect(commandGrade(round('uplink-nienke', 'enable'), 'systemctl start nestcam')).toBe('weak');
    expect(commandGrade(round('village-mirthe', 'grep'), 'grep -in error /var/log/pets/app.log')).toBe('best');
    expect(commandGrade(round('village-mirthe', 'grep'), 'grep error /var/log/pets/app.log')).toBe('fair');
    expect(commandGrade(round('medior-stijn', 'previous'), 'kubectl logs -p menu-board')).toBe('best');
    expect(commandGrade(round('medior-stijn', 'previous'), 'kubectl logs menu-board')).toBe('fair');
    expect(commandGrade(round('medior-bregje', 'left'), 'git status -s')).toBe('best');
    expect(commandGrade(round('medior-bregje', 'left'), 'git diff')).toBe('fair');
  });

  it('gives the Village Operator badge for the win (Mark, 15 Dec 2026, #160), no title', () => {
    expect(bundle().badges?.leaders?.find((t) => t.quest === 'uplink-leader')).toMatchObject({ id: 'village-operator', seal: 7 });
    expect(bundle().badges?.titles.some((t) => t.quest === 'uplink-leader')).toBe(false);
  });
});

describe('a build without worldMap', () => {
  it('has none of it: no road, no people, no quests, no title, no door out of the lane', () => {
    const off = loadContent(CONTENT_DIR, SCHEMA_DIR, { release: releaseFlags([]) });
    expect(off.errors).toEqual([]);
    const text = JSON.stringify(off.bundle);
    expect(text).not.toMatch(/uplink|hanneke|tijs|\bwout\b|nienke|mirthe|stijn|bregje|village-operator|Dorpsoperator|marloes|medior-leader|release-captain|coffee-counter|"dirk"/i);
  });
});
