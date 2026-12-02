// Café Localhost (DESIGN.md, The meme café): the captive portal played in the simulator on the
// real content, the café's people in their room, the meme board and the jukebox's tunes.

import { describe, expect, it } from 'vitest';
import { parseNotes, schedule } from '../../src/core/chiptune';
import { conversation } from '../../src/core/talk';
import { newGame } from '../../src/core/save';
import { createSession, run, saveFile } from '../../src/sim/session';
import { readMap } from '../../src/world/grid';
import { content, t } from '../helpers';

const portal = () => content().quests.find((q) => q.id === 'captive-portal')!;
const open = () => createSession(portal().scenario!, { t });
const CONF = '/etc/wifi-portal/portal.conf';
const fixed = (s: string) => s.replace('after_accept = /terms', 'after_accept = /welcome').replace('session_minutes = 0', 'session_minutes = 120');
const confOf = (s: ReturnType<typeof open>) => run(s, `cat ${CONF}`).out.join('\n') + '\n';

describe('the café Wi-Fi (captive-portal)', () => {
  it('is won by fixing both lines and restarting the portal', () => {
    const s = open();
    expect(run(s, 'cat ~/NOTE.txt').out.join('\n')).toMatch(/wifi-portal/);
    expect(run(s, 'systemctl status wifi-portal').out.join('\n')).toMatch(/sent to \/terms \(after_accept\)/);
    saveFile(s, CONF, fixed(confOf(s)));
    const r = run(s, 'systemctl restart wifi-portal');
    expect(r.objectives.every((o) => o.done)).toBe(true);
    expect(r.justWon).toBe(true);
  });
  it('a restart before the fix fails and the portal stays down until it is fixed and restarted', () => {
    const s = open();
    let r = run(s, 'systemctl restart wifi-portal');
    expect(r.objectives.find((o) => o.id === 'running')?.done).toBe(false);
    expect(run(s, 'systemctl status wifi-portal').out.join('\n')).toMatch(/config check failed/);
    // only one line fixed: still refused
    saveFile(s, CONF, confOf(s).replace('after_accept = /terms', 'after_accept = /welcome'));
    r = run(s, 'systemctl restart wifi-portal');
    expect(r.won).toBe(false);
    saveFile(s, CONF, fixed(confOf(s)));
    expect(run(s, 'systemctl restart wifi-portal').won).toBe(true);
  });
  it('fixing the file without a restart is not enough: the running portal has the old config', () => {
    const s = open();
    const r = saveFile(s, CONF, fixed(confOf(s)));
    expect(r.objectives.map((o) => o.done)).toEqual([true, true, false]);
  });
  it('deleting the config costs money and puts the machine back', () => {
    const s = open();
    const r = run(s, `rm ${CONF}`);
    expect(r.events.map((e) => [e.id, e.money])).toEqual([['config-gone', -20]]);
    expect(run(s, `cat ${CONF}`).out.join('\n')).toMatch(/after_accept = \/terms/);
  });
});

describe('the café', () => {
  it('has the six meme regulars, Dewi, Tabitha and Otto in its room', () => {
    const cafe = readMap('cafe-localhost', content().maps.find((m) => m.id === 'cafe-localhost')!.map);
    const here = [...content().npcs, ...content().quests.flatMap((q) => (q.npc ? [q.npc] : []))].filter((n) => n.spawn.map === 'cafe-localhost').map((n) => n.id).sort();
    expect(here).toEqual(['ari', 'bert', 'cora', 'dewi', 'ilse', 'joep', 'max', 'otto', 'tabitha']);
    expect(cafe.objects.filter((o) => ['board', 'jukebox'].includes(o.type)).map((o) => o.type).sort()).toEqual(['board', 'jukebox']);
  });
  it('the cert hunter talks, and notices when the Wi-Fi is fixed', () => {
    const before = conversation(newGame('en'), content(), 'cora')!;
    expect(before.lines.map((k) => t(k)).join(' ')).toMatch(/certificates/i);
    const after = conversation({ ...newGame('en'), quests: { 'captive-portal': 'done' } }, content(), 'cora')!;
    expect(after.lines.map((k) => t(k)).join(' ')).toMatch(/Wi-Fi/);
  });
  it('the senior answers with "it depends"', () => {
    const c = conversation(newGame('en'), content(), 'ilse')!;
    expect(c.lines.map((k) => t(k)).join(' ')).toMatch(/[Ii]t depends/);
  });
  it('the meme board and the jukebox are data: memes in both languages, tunes that parse', () => {
    const { cafe, locales } = content();
    expect(cafe.memes.length).toBeGreaterThanOrEqual(10);
    for (const m of cafe.memes) for (const k of [m.title, ...m.panels.map((p) => p.text)]) expect(locales.nl[k], k).toBeTruthy();
    for (const tr of cafe.tracks) {
      const { notes, duration } = schedule(parseNotes(tr.notes), tr.tempo);
      expect(notes.length, tr.id).toBeGreaterThan(8);
      expect(duration, tr.id).toBeLessThan(20); // a short bleep, not a soundtrack
    }
    expect(() => parseNotes('C4 rm -rf')).toThrow(/not a note/);
  });
});
