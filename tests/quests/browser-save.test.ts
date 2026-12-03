// Where did my save go? (DESIGN.md, Where did my save go?): Junior Village's frontend quest. Truus,
// the foreman of the building site, lost 41 levels of a browser game; the save is in Firefox's
// localStorage for the game's origin. Played in the simulator on the real content.

import { describe, expect, it } from 'vitest';
import type { QuestEntry } from '../../src/content/types';
import { questKey } from '../../src/content/types';
import { completeQuest, startQuest } from '../../src/core/game';
import { newGame } from '../../src/core/save';
import { conversation } from '../../src/core/talk';
import { run, type Session } from '../../src/sim/session';
import { content, session, sh } from '../helpers';

const quest = (): QuestEntry => {
  const q = content().quests.find((x) => x.id === 'browser-save');
  if (!q?.scenario) throw new Error('no terminal quest browser-save');
  return q;
};
const open = (): Session => session(quest().scenario!);
const USB = '/media/usb/numbers-save.json';
const file = (s: Session, p: string): string | undefined => {
  const n = s.state.fs[p];
  return n?.type === 'file' ? n.content : undefined;
};

describe('browser-save: where a web game keeps its save', () => {
  it('is a Junior quest at the building site by the start, open from the start, given by Truus, in both languages', () => {
    const q = quest();
    expect(q.quest).toMatchObject({
      stage: 'junior',
      requires: [],
      giver: 'truus',
      branch: 'design',
      roadmap_node: 'design-browser-storage',
      start: { map: 'junior-village', object: 'site-laptop' },
    });
    expect(q.npc?.spawn).toMatchObject({ map: 'junior-village', slot: 'npc-12' });
    expect(q.scenario?.par).toBe(5);
    expect(q.scenario?.challenge?.goal).toBe('challenge.goal');
    for (const l of ['en', 'nl'] as const) {
      for (const k of ['title', 'summary', 'offer.1', 'done.1', 'done.3', 'npc.after.1', 'npc.built', 'challenge.goal', 'hint.which', 'event.save_gone']) {
        expect(content().locales[l][questKey('browser-save', k)], `${l} ${k}`).toBeTruthy();
      }
    }
    // Truus stands a few steps from where a new game starts, nearer than any other quest giver
    const map = content().maps.find((m) => m.id === 'junior-village')!.map;
    const objects = map.layers.flatMap((l) => (l.type === 'objectgroup' ? l.objects : []));
    const at = (name: string) => {
      const o = objects.find((x) => x.name === name)!;
      return { x: Math.floor(o.x / 16), y: Math.floor(o.y / 16) };
    };
    const start = at('player-start');
    const truus = at('npc-12');
    expect(Math.abs(truus.x - start.x) + Math.abs(truus.y - start.y)).toBeLessThanOrEqual(10);
    const laptop = at('site-laptop');
    expect(Math.abs(laptop.x - truus.x) + Math.abs(laptop.y - truus.y)).toBe(1);
  });

  it('the literal solution: the script, the overview, the real save onto the stick', () => {
    const s = open();
    expect(sh(s, 'cat README.txt')).toMatch(/41 levels/);
    expect(sh(s, 'cat numbers/js/save.js')).toMatch(/const KEY = 'numbers\.save';[\s\S]*localStorage\.setItem\(KEY, JSON\.stringify\(game\)\)/);
    const overview = sh(s, 'storage');
    expect(overview).toMatch(/firefox\n {2}https:\/\/numbers\.invalid +2 keys[\s\S]*https:\/\/beta\.numbers\.invalid +2 keys[\s\S]*chromium\n {2}https:\/\/numbers\.invalid +1 key /);
    const r = run(s, 'storage get numbers.save --origin numbers.invalid > /media/usb/numbers-save.json');
    expect(r.won).toBe(true);
    expect(file(s, USB)).toMatch(/^\{"format":"numbers-save","version":3,"level":41,/);
    expect(s.state.counters.commands).toBe(4);
  });

  it('the wrong saves do not win: the beta origin and the other browser each have their own', () => {
    const s = open();
    run(s, 'cat numbers/js/save.js');
    expect(sh(s, 'storage get numbers.save')).toMatch(/more than one origin/);
    expect(sh(s, 'storage get numbers.save -o beta.numbers.invalid')).toMatch(/"level":3,/);
    expect(sh(s, 'storage get numbers.save -o numbers.invalid -b chromium')).toMatch(/"level":1,/);
    expect(run(s, 'storage get numbers.save -o beta.numbers.invalid > /media/usb/numbers-save.json').won).toBeFalsy();
    expect(run(s, 'storage get numbers.save -b chromium > /media/usb/numbers-save.json').won).toBeFalsy();
    const objectives = run(s, 'pwd').objectives;
    expect(objectives.map((o) => o.done)).toEqual([true, false, false]);
    // pretty-printed through jq counts too
    expect(run(s, 'storage get numbers.save -o https://numbers.invalid | jq . > /media/usb/numbers-save.json').won).toBe(true);
  });

  it('clearing the real save before it is on the stick: gone, and the laptop comes back from Truus\'s disk image', () => {
    const s = open();
    run(s, 'storage clear --origin numbers.invalid');
    const r = run(s, 'y');
    expect(r.out.join('\n')).toMatch(/Cleared localStorage for firefox · https:\/\/numbers\.invalid: keys gone: 2/);
    expect(r.events.map((e) => e.id)).toContain('save-gone');
    expect(sh(s, 'storage get numbers.save -o numbers.invalid')).toMatch(/"level":41,/);
  });

  it('the hints point the way without printing the answer', () => {
    const s = open();
    run(s, 'ls');
    expect(run(s, 'ls numbers').hints).toEqual(['hint.script']);
    run(s, 'cat numbers/js/save.js');
    expect(run(s, 'storage').hints).toEqual(['hint.which']);
  });

  it('Truus: the offer, and after it the honest line about where saves live until the server is finished', () => {
    const c = content();
    let game = newGame('en', 7);
    const offer = conversation(game, c, 'truus')!;
    expect(offer.offer).toBe('browser-save');
    game = startQuest(game, c, 'browser-save').game;
    expect(conversation(game, c, 'truus')!.lines).toEqual([questKey('browser-save', 'active.1')]);
    game = completeQuest(game, c, 'browser-save').game;
    const after = conversation(game, c, 'truus')!;
    expect(after.lines).toEqual([questKey('browser-save', 'npc.after.1'), questKey('browser-save', 'npc.after.2')]);
    expect(c.locales.en[after.lines[0]!]).toMatch(/Until this server is finished, your save lives on your own device/);
    expect(c.locales.en[questKey('browser-save', 'done.3')]).toMatch(/Transfer progress/);
    expect(c.locales.nl[questKey('browser-save', 'done.3')]).toMatch(/Voortgang overzetten/);
  });
});
