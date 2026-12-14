// A Tech Leader's fight and the typed command (docs/explanation/world-map.md; release flag worldMap): the
// command round's grading by words, the knock-out rules, the fairness rule, phases, the way back to town,
// and the screen's typed answers. The content's own leader is played in tests/quests/worldmap.test.ts.

import { describe, expect, it } from 'vitest';
import type { BattleSpec, CommandRound } from '../../src/content/types';
import { answerRound, compileBattle, isLeader, leaderSlack, mayRunLong, presentRound, startBattle } from '../../src/battle/engine';
import { answerProblem, commandGrade, commandWords, explanations, perfectAnswer, quality, sameCommand, worstAnswer } from '../../src/battle/score';
import * as S from '../../src/battle/screen';
import { derivedMove, moveOf } from '../../src/battle/fight';

const CMD: CommandRound = {
  id: 'cmd',
  type: 'command',
  prompt: ['p'],
  stakes: 20,
  cost: 30,
  accept: ['journalctl -u nginx -n 50', 'journalctl -n 50 -u nginx'],
  fair: ['journalctl -u nginx'],
  why: 'cmd.why',
  fair_why: 'cmd.fair',
};

const opt = (id: string, grade: 'best' | 'fair' | 'weak') => ({ id, grade, text: `${id}.t`, why: `${id}.w` });
const trade = (id: string) => ({ id, type: 'tradeoff' as const, prompt: ['p'], stakes: 20, cost: 30, options: [opt('a', 'best'), opt('b', 'fair'), opt('c', 'weak')] });

const LEADER: BattleSpec = {
  schema: 1,
  kind: 'leader',
  attacker: 'attacker',
  intro: ['intro'],
  trigger: { kind: 'npc' },
  meters: { confidence: 100, pressure: 120 },
  leader: { retreat: { map: 'junior-village', point: 'uplink-road' }, phases: [{ at: 50, line: 'phase.1' }] },
  rounds: [trade('r1'), { ...CMD, id: 'r2' }, trade('r3'), trade('r4'), trade('r5'), trade('r6'), trade('r7'), trade('r8')],
  outro: { won: ['won'], lost: ['lost'] },
};

describe('a typed command is graded by its words, never run', () => {
  it('ignores spacing, a leading sudo, a trailing semicolon, quotes and the order of options', () => {
    expect(sameCommand('df -h', '  df   -h ')).toBe(true);
    expect(sameCommand('df -h', 'sudo df -h;')).toBe(true);
    expect(sameCommand('ls -la', 'ls -al')).toBe(true);
    expect(sameCommand('ls -la', 'ls -l -a')).toBe(true);
    expect(sameCommand('ss -tlnp', 'ss -pnlt')).toBe(true);
    expect(sameCommand('grep "nginx" log', 'grep nginx log')).toBe(true);
    expect(sameCommand('journalctl -u nginx --no-pager', 'journalctl --no-pager -u nginx')).toBe(true);
  });
  it('keeps the command, its arguments and their order', () => {
    expect(sameCommand('df -h', 'du -h')).toBe(false);
    expect(sameCommand('systemctl restart nginx', 'systemctl nginx restart')).toBe(false);
    expect(sameCommand('cp a b', 'cp b a')).toBe(false);
    expect(sameCommand('df -h', 'df -H')).toBe(false);
    expect(sameCommand('', '')).toBe(false);
    expect(commandWords('   ')).toEqual([]);
  });
  it('keeps each option with its values, as a shell reads them (agy review of #159)', () => {
    // values stay with their option, in any order of options
    expect(sameCommand('journalctl -u nginx -n 50', 'journalctl -n 50 -u nginx')).toBe(true);
    expect(sameCommand('journalctl -u nginx -n 50', 'journalctl -n 50 -u nginx --no-pager')).toBe(false);
    expect(sameCommand('journalctl -u nginx -n 50 --no-pager', 'journalctl -n 50 -u nginx --no-pager')).toBe(true);
    expect(sameCommand('journalctl -u nginx -n 50', 'journalctl -n nginx -u 50')).toBe(false);
    expect(sameCommand('journalctl --lines=50 -u nginx', 'journalctl -u nginx --lines 50')).toBe(true);
    expect(sameCommand('journalctl -n50 -u nginx', 'journalctl -u nginx -n 50')).toBe(true);
    expect(sameCommand('lsof -i:8080', 'lsof -i :8080')).toBe(true);
    // a bundle gives its value to the last letter, as getopt does
    expect(sameCommand('journalctl -eu nginx -n 50', 'journalctl -n 50 -e -u nginx')).toBe(true);
    expect(sameCommand('journalctl -eu nginx', 'journalctl -ue nginx')).toBe(false);
    // quotes hold a phrase together, and a pipe inside them is no pipe
    expect(sameCommand("ss -tlnp 'sport = :8080'", 'sudo ss -tlnp "sport = :8080"')).toBe(true);
    expect(sameCommand("ss -tlnp 'sport = :8080'", 'ss -tlnp sport = :8080')).toBe(false);
    expect(commandWords("grep 'a|b' log").includes('\u0000|')).toBe(false);
    // a bundle with a glued value, a negative number as a value, and -- ending the options (second agy pass)
    expect(sameCommand('lsof -nPi:8080', 'lsof -nP -i :8080')).toBe(true);
    expect(sameCommand('journalctl -en50 -u nginx', 'journalctl -u nginx -e -n 50')).toBe(true);
    expect(sameCommand('head -n -50 f', 'head -n -50 f')).toBe(true);
    expect(sameCommand('head -n -50 f', 'head -50 -n f')).toBe(false);
    expect(sameCommand('grep -- -v file', 'grep -v -- file')).toBe(false);
    expect(sameCommand('cmd -a -- -b -c', 'cmd -a -- -c -b')).toBe(false);
    expect(sameCommand('grep -- -v -c', 'grep -- -c -v')).toBe(false);
    expect(sameCommand('grep -- -ab', 'grep -- -ba')).toBe(false);
    expect(sameCommand('grep -- -v file', 'grep -- -v file')).toBe(true);
    // no command: a lone sudo, an empty stage, an open quote
    expect(commandWords('sudo')).toEqual([]);
    expect(commandWords('df -h |')).toEqual([]);
    expect(commandWords("grep 'oops")).toEqual([]);
    expect(sameCommand('sudo', 'sudo')).toBe(false);
  });
  it('compares a pipeline command by command', () => {
    expect(sameCommand('ss -tlnp | grep 8080', 'ss -pltn|grep 8080')).toBe(true);
    expect(sameCommand('ss -tlnp | grep 8080', 'grep 8080 | ss -tlnp')).toBe(false);
    // the options of one command never mix with the next one's
    expect(sameCommand('a -x | b -y', 'a -y | b -x')).toBe(false);
  });
  it('grades accept lines best, fair lines half and anything else nothing', () => {
    expect(commandGrade(CMD, 'sudo journalctl -n 50 -u nginx')).toBe('best');
    expect(commandGrade(CMD, 'journalctl -u nginx')).toBe('fair');
    expect(commandGrade(CMD, 'cat /var/log/syslog')).toBe('weak');
    expect(quality(CMD, ['journalctl -u nginx -n 50'])).toBe(1);
    expect(quality(CMD, ['journalctl -u nginx'])).toBe(0.5);
    expect(quality(CMD, [''])).toBe(0);
  });
  it('takes one line of at most 200 characters, and explains every answer', () => {
    expect(answerProblem(CMD, ['df -h'])).toBeNull();
    expect(answerProblem(CMD, [])).not.toBeNull();
    expect(answerProblem(CMD, ['a', 'b'])).not.toBeNull();
    expect(answerProblem(CMD, ['x'.repeat(201)])).not.toBeNull();
    expect(perfectAnswer(CMD)).toEqual(['journalctl -u nginx -n 50']);
    expect(worstAnswer(CMD)).toEqual(['']);
    expect(explanations(CMD, ['journalctl -u nginx -n 50'])).toEqual(['cmd.why']);
    expect(explanations(CMD, ['journalctl -u nginx'])).toEqual(['cmd.fair', 'cmd.why']);
    expect(explanations(CMD, ['ls'])).toEqual(['cmd.why']);
  });
  it('has no card to label', () => {
    expect(derivedMove('leader', CMD)).toBeNull();
    expect(moveOf('stakeholder', CMD, 'x')).toBeNull();
  });
});

describe('a Tech Leader fight is a knock-out (docs/explanation/world-map.md)', () => {
  const b = compileBattle('leader', LEADER);
  const play = (answers: ('best' | 'weak' | 'fair')[]) => {
    let s = startBattle(b);
    const results = [];
    for (const a of answers) {
      if (s.status !== 'active') break;
      const r = b.spec.rounds[s.round]!;
      const ids = r.type === 'command' ? [a === 'best' ? r.accept[0]! : a === 'fair' ? r.fair![0]! : 'nope'] : [a === 'best' ? 'a' : a === 'fair' ? 'b' : 'c'];
      const out = answerRound(b, s, ids);
      s = out.state;
      results.push(out.result);
    }
    return { s, results };
  };
  it('is a leader, may run long and forgives two misses', () => {
    expect(isLeader(LEADER)).toBe(true);
    expect(mayRunLong(LEADER)).toBe(true);
    expect(leaderSlack(LEADER.rounds, 120)).toBe(0);
    expect(leaderSlack(LEADER.rounds.slice(1), 120)).toBeLessThan(0);
  });
  it('is won the moment the leader is at 0: a perfect play in round 6', () => {
    const { s, results } = play(Array(8).fill('best'));
    expect(s.status).toBe('won');
    expect(results).toHaveLength(6);
    expect(s.pressure).toBe(0);
    expect(s.confidence).toBe(100);
  });
  it('still wins after two misses, in the last round', () => {
    const { s, results } = play(['weak', 'best', 'weak', 'best', 'best', 'best', 'best', 'best']);
    expect(s.status).toBe('won');
    expect(results).toHaveLength(8);
    expect(s.confidence).toBe(40);
  });
  it('is lost when the rounds run out with the leader standing: three misses', () => {
    const { s, results } = play(['weak', 'weak', 'weak', 'best', 'best', 'best', 'best', 'best']);
    expect(s.status).toBe('lost');
    expect(results).toHaveLength(8);
    expect(s.confidence).toBe(10);
    expect(s.pressure).toBe(20);
  });
  it('is lost at once when Confidence is out: four misses', () => {
    const { s, results } = play(['weak', 'weak', 'weak', 'weak', 'best']);
    expect(s.status).toBe('lost');
    expect(results).toHaveLength(4);
    expect(s.confidence).toBe(0);
  });
  it('has no pass mark: a battle that would pass at 80% Confidence still needs the knock-out', () => {
    const { s } = play(['best', 'best', 'best', 'best', 'fair', 'fair', 'fair', 'fair']);
    // 4 x 20 + 4 x 10 = 120: exactly the knock-out, in the last round
    expect(s.status).toBe('won');
    const nearly = play(['best', 'best', 'best', 'fair', 'fair', 'fair', 'fair', 'fair']).s;
    expect(nearly.pressure).toBe(10);
    expect(nearly.confidence).toBe(25);
    expect(nearly.status).toBe('lost');
  });
  it('says the phase line once, as the leader falls past half', () => {
    const { results } = play(Array(8).fill('best'));
    expect(results.map((r) => r.phase ?? null)).toEqual([null, null, 'phase.1', null, null, null]);
    // one answer that jumps past it says it too; a miss never does
    const misses = play(['weak', 'weak', 'weak']).results;
    expect(misses.every((r) => r.phase === undefined)).toBe(true);
  });
});

describe('the screen of a leader fight and a command round', () => {
  const b = compileBattle('uplink-leader', LEADER);
  it('takes a typed line and sends it trimmed, as typed text, with a right line after a miss', () => {
    let s = S.openScreen(b);
    s = S.next(S.send(S.toggle(s, presentRound(b, s.state)!.cards[0]!)));
    expect(s.view?.round.type).toBe('command');
    expect(S.interactionOf(s.view!.round)).toBe('type');
    expect(S.instructionOf(s.view!).key).toBe('ui.battle.type_command');
    expect(S.canSend(s)).toBe(false);
    expect(S.canSend(S.typeLine(s, '   '))).toBe(false);
    s = S.typeLine(s, '  cat /var/log/nginx/access.log ');
    expect(S.canSend(s)).toBe(true);
    s = S.send(s);
    const answer = s.transcript.find((e) => e.kind === 'answer' && e.round === 'r2');
    expect(answer).toMatchObject({ texts: ['cat /var/log/nginx/access.log'], typed: true });
    const note = s.transcript.find((e) => e.kind === 'note' && e.round === 'r2');
    expect(note).toMatchObject({ grade: 'weak', shown: 'journalctl -u nginx -n 50', explanations: ['quest.uplink-leader.cmd.why'] });
    expect(s.debrief.at(-1)).toMatchObject({ typed: true, answer: ['cat /var/log/nginx/access.log'], shown: 'journalctl -u nginx -n 50' });
  });
  it('shows no pass mark, says how it ended and where a lost fight goes', () => {
    let s = S.openScreen(b);
    expect(S.hasPassMark(s)).toBe(false);
    for (let n = 0; n < 4; n++) {
      const v = s.view!;
      s = v.round.type === 'command' ? S.typeLine(s, 'nope') : S.toggle(s, 'c');
      s = S.send(s);
      if (!S.finished(s)) s = S.next(s);
    }
    expect(s.state.status).toBe('lost');
    expect(S.scoreLine(s)?.key).toBe('ui.battle.leader.out');
    expect(S.retreatOf(s)).toEqual({ map: 'junior-village', point: 'uplink-road' });
  });
  it('puts the phase line in the transcript', () => {
    let s = S.openScreen(b);
    for (let n = 0; n < 3; n++) {
      const v = s.view!;
      s = v.round.type === 'command' ? S.typeLine(s, (v.round as CommandRound).accept[0]!) : S.toggle(s, 'a');
      s = S.send(s);
      s = S.next(s);
    }
    expect(s.transcript.filter((e) => e.kind === 'phase').map((e) => (e as { text: string }).text)).toEqual(['quest.uplink-leader.phase.1']);
  });
  it('never sends a practice try back to town: after a win in this sitting, or the long version', () => {
    const s = S.openScreen(b);
    const lost = { ...s, state: { ...s.state, status: 'lost' as const } };
    expect(S.retreatOf(lost)).not.toBeNull();
    expect(S.retreatOf({ ...lost, state: { ...lost.state, wins: 1 } })).toBeNull();
    expect(S.retreatOf({ ...lost, battle: { ...lost.battle, practice: true } })).toBeNull();
  });
  it('leaves every other battle as it was: a pass mark, no way back', () => {
    const other = compileBattle('x', { ...LEADER, kind: 'stakeholder', leader: undefined as never });
    const s = S.openScreen(other);
    expect(S.hasPassMark(s)).toBe(true);
    expect(S.retreatOf({ ...s, state: { ...s.state, status: 'lost' } })).toBeNull();
  });
});
