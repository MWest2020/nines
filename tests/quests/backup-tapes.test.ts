// The tape case (DESIGN.md, The tape case): Grachtgarant's backup tapes, solved with text tools
// on Hester's laptop and ended with accuse <name>. Played in the simulator on the real content.

import { describe, expect, it } from 'vitest';
import type { QuestEntry } from '../../src/content/types';
import { questKey } from '../../src/content/types';
import { run, type Session } from '../../src/sim/session';
import { content, session, sh } from '../helpers';

const quest = (): QuestEntry => {
  const q = content().quests.find((x) => x.id === 'backup-tapes');
  if (!q?.scenario) throw new Error('no terminal quest backup-tapes');
  return q;
};
const open = (): Session => session(quest().scenario!);

describe('backup-tapes: the tape case', () => {
  it('is a Medior observability quest in Grachtgarant, given by Hester, in both languages', () => {
    const q = quest();
    expect(q.quest).toMatchObject({
      stage: 'medior',
      branch: 'observability',
      roadmap_node: 'observability-evidence',
      requires: ['rate-limiter-interview'],
      giver: 'hester',
      start: { map: 'grachtgarant-lobby', object: 'case-laptop' },
    });
    expect(q.npc?.spawn).toMatchObject({ map: 'grachtgarant-lobby', slot: 'npc-2' });
    for (const l of ['en', 'nl'] as const) expect(content().locales[l][questKey('backup-tapes', 'title')]).toBeTruthy();
  });

  it('the short way: the time, a window on the door log, the badge, the name', () => {
    const s = open();
    expect(sh(s, 'grep mailslot tapes.log')).toMatch(/23:05:37 tl-01 mailslot: 8 cartridges removed/);
    const window = sh(s, 'awk \'$2 >= "22:50" && $2 <= "23:20"\' doors.log');
    expect(window).toMatch(/22:56:12 GARAGE in 3307 granted/);
    expect(window).toMatch(/23:08:05 GARAGE out 3307 granted/);
    expect(window.split('\n')).toHaveLength(5);
    expect(sh(s, "awk -F, '$1 == 3307 {print $2}' staff.csv")).toBe('Lennart Bos');
    const r = run(s, 'accuse Lennart Bos');
    expect(r.out[0]).toMatch(/Lennart Bos: proven/);
    expect(r.won).toBe(true);
    expect(s.state.counters.commands).toBe(4);
  });

  it('the car park way: a plate shared by two, the statements decide', () => {
    const s = open();
    sh(s, 'grep -i "mailslot" tapes.log');
    expect(sh(s, 'awk \'$2 > "23:00" && $2 < "23:30"\' garage.log')).toMatch(/23:10:22 OUT HN-482-B$/);
    expect(sh(s, 'grep HN-482-B staff.csv | cut -d, -f2')).toBe('Lennart Bos\nFenna Bos');
    // ambiguous by last name, not proven without the statements, never saying who
    expect(sh(s, 'accuse Bos')).toMatch(/could be Lennart Bos, Fenna Bos/);
    const early = run(s, 'accuse Lennart');
    expect(early.out[0]).toMatch(/Lennart Bos: not proven/);
    expect(early.won).toBe(false);
    sh(s, 'grep -i "went out" statements.txt');
    expect(run(s, 'accuse lennart bos').won).toBe(true);
  });

  it('the red herrings are not proven, cost nothing, and never reveal; the hints point the way', () => {
    const s = open();
    for (const l of ['cat README.txt', 'cat tapes.log', 'cat doors.log', 'cat staff.csv', 'cat statements.txt']) run(s, l);
    // Freek was refused at the door at 20:41; Okke left at 22:52; Ton was at the desk with a coffee
    expect(sh(s, 'grep 2216 doors.log')).toMatch(/20:41:19 LOBBY in 2216 denied/);
    expect(sh(s, "awk -F, '$3 == 1102' vending.csv")).toMatch(/23:03,1102,lobby,coffee/);
    for (const name of ['Freek Brouwer', 'Okke Mulder', 'Ton', 'Fenna Bos', 'Desi Martens']) {
      const r = run(s, `accuse ${name}`);
      expect(r.out.join('\n'), name).toMatch(/not proven/);
      expect(r.out.join('\n'), name).not.toMatch(/Lennart/);
      expect(r.events).toEqual([]);
      expect(r.won).toBe(false);
    }
    expect(sh(s, 'accuse Sherlock')).toMatch(/no one called 'Sherlock' in this case/);
    expect(s.state.case?.count).toBe(5);
    expect(s.state.shownHints).toContain('holds');
    expect(run(s, 'accuse Lennart Bos').won).toBe(true);
    expect(sh(s, 'accuse Freek Brouwer')).toMatch(/this case is closed/);
  });

  it('the counting way: who used a door last night, with sort and uniq', () => {
    const s = open();
    const lines = sh(s, "awk '$2 > \"22:00\" {print $5}' doors.log | sort | uniq -c").split('\n');
    expect(lines.length).toBeGreaterThan(3);
    expect(lines.some((l) => /\s2 3307$/.test(l))).toBe(true);
    expect(sh(s, 'grep -c GARAGE doors.log')).toBe('18');
    expect(sh(s, 'wc -l staff.csv')).toBe('14 staff.csv');
  });
});
