// The stroopwafel case (DESIGN.md, The stroopwafel case): Junior Village's whodunit, a tray of
// stroopwafels gone from Café Localhost's counter, solved with grep on Otto's laptop and ended with
// accuse <name>. Played in the simulator on the real content.

import { describe, expect, it } from 'vitest';
import type { QuestEntry } from '../../src/content/types';
import { questKey } from '../../src/content/types';
import { run, type Session } from '../../src/sim/session';
import { content, session, sh } from '../helpers';

const quest = (): QuestEntry => {
  const q = content().quests.find((x) => x.id === 'stroopwafel-case');
  if (!q?.scenario) throw new Error('no terminal quest stroopwafel-case');
  return q;
};
const open = (): Session => session(quest().scenario!);

describe('stroopwafel-case: the Junior whodunit', () => {
  it('is a Junior quest in Café Localhost, open from the start, given by Otto, in both languages', () => {
    const q = quest();
    expect(q.quest).toMatchObject({
      stage: 'junior',
      requires: [],
      giver: 'otto',
      start: { map: 'cafe-localhost', object: 'case-laptop' },
    });
    expect(q.npc?.spawn).toMatchObject({ map: 'cafe-localhost', slot: 'npc-9' });
    expect(q.scenario?.par).toBe(5);
    expect(q.scenario?.challenge?.goal).toBe('challenge.goal');
    for (const l of ['en', 'nl'] as const) {
      for (const k of ['title', 'summary', 'done.1', 'challenge.goal', 'hint.holds']) expect(content().locales[l][questKey('stroopwafel-case', k)], `${l} ${k}`).toBeTruthy();
    }
  });

  it('the short way: the minute, the device at the counter, its owner, the name', () => {
    const s = open();
    expect(sh(s, 'grep EMPTY scale.log')).toBe('15:11:40 scale-01 tray EMPTY');
    const counter = sh(s, 'grep ap-counter wifi.log');
    expect(counter).toMatch(/15:10:47 ap-counter join phone-a6f3\n15:12:30 ap-counter leave phone-a6f3/);
    expect(sh(s, 'grep phone-a6f3 devices.csv')).toBe('phone-a6f3,Ilse,');
    const r = run(s, 'accuse Ilse');
    expect(r.out[0]).toMatch(/Ilse: proven/);
    expect(r.won).toBe(true);
    expect(s.state.counters.commands).toBe(4);
  });

  it('the time-window way: awk on the minutes around the drop, then cut the owner', () => {
    const s = open();
    expect(sh(s, 'grep change scale.log')).toMatch(/15:11:38 scale-01 change -690 g/);
    const window = sh(s, 'awk \'$1 >= "15:05" && $1 <= "15:15"\' wifi.log');
    expect(window.split('\n')).toHaveLength(4);
    expect(sh(s, 'grep a6f3 devices.csv | cut -d, -f2')).toBe('Ilse');
    expect(run(s, 'accuse ilse').won).toBe(true);
  });

  it('the red herrings are not proven, cost nothing, and never reveal; the hints point the way', () => {
    const s = open();
    for (const l of ['cat README.txt', 'cat scale.log', 'cat wifi.log', 'cat devices.csv', 'cat statements.txt']) run(s, l);
    // Max never left the window; Dewi's phone sat on its charger; Joep came before the tray, Bert after
    expect(sh(s, 'grep -c ap-counter wifi.log')).toBe('7');
    expect(sh(s, "grep -E '88e4|19d0' wifi.log | grep -c ap-window")).toBe('4');
    for (const name of ['Max', 'Dewi', 'Joep', 'Bert', 'Tabitha']) {
      const r = run(s, `accuse ${name}`);
      expect(r.out.join('\n'), name).toMatch(/not proven/);
      expect(r.out.join('\n'), name).not.toMatch(/Ilse/);
      expect(r.won).toBe(false);
    }
    expect(sh(s, 'accuse Otto')).toMatch(/no one called 'Otto' in this case/);
    expect(s.state.case?.count).toBe(5);
    expect(s.state.shownHints).toContain('holds');
    expect(run(s, 'accuse Ilse').won).toBe(true);
    expect(sh(s, 'accuse Max')).toMatch(/this case is closed/);
  });

  it('naming Ilse too early does not hold until the files back it up', () => {
    const s = open();
    expect(run(s, 'accuse Ilse').won).toBe(false);
    sh(s, 'grep EMPTY scale.log');
    sh(s, 'grep ap-counter wifi.log');
    expect(run(s, 'accuse Ilse').won).toBe(false);
    sh(s, 'grep a6f3 devices.csv');
    expect(run(s, 'accuse Ilse').won).toBe(true);
  });

  it('the counting way: devices per access point with sort and uniq', () => {
    const s = open();
    const lines = sh(s, "grep join wifi.log | cut -d' ' -f2 | sort | uniq -c").split('\n');
    expect(lines.map((l) => l.trim())).toEqual(['4 ap-counter', '8 ap-tables', '4 ap-window']);
  });
});
