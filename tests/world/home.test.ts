// The player's home in the new-game intro (release flag newGameIntro; DESIGN.md, The new-game intro): a
// bedroom and a downstairs, left out of a build without the flag; with it, a second start point, the
// stairs between the two, the front door onto Junior Village, and one household member at a time.

import { describe, expect, it } from 'vitest';
import type { ContentBundle } from '../../src/content/types';
import { releaseFlags } from '../../src/core/flags';
import { HOME_START, HOUSEHOLD_NPC, withProfile } from '../../src/core/intro';
import { progressEnv } from '../../src/core/progress';
import { newGame } from '../../src/core/save';
import { compile, test } from '../../src/rules/expr';
import { PROGRESS_FACTS } from '../../src/rules/registries';
import { canEnter, objectNamed, openMaps, readMap } from '../../src/world/grid';
import { loadContent } from '../../tools/content/load';
import { CONTENT_DIR, SCHEMA_DIR } from '../helpers';

const bundles = new Map<boolean, ContentBundle>();
const load = (flag: boolean): ContentBundle => {
  if (!bundles.has(flag)) {
    const r = loadContent(CONTENT_DIR, SCHEMA_DIR, { release: releaseFlags(flag ? ['newGameIntro'] : []) });
    if (!r.bundle) throw new Error(r.errors.join('\n'));
    bundles.set(flag, r.bundle);
  }
  return bundles.get(flag)!;
};
const world = (b: ContentBundle, id: string) => readMap(id, b.maps.find((m) => m.id === id)!.map);

describe("the player's home", () => {
  it('ships nothing while the flag is off: no home maps, no household, no home sheet, the village reached as before', () => {
    const b = load(false);
    expect(b.maps.map((m) => m.id)).not.toContain('home-upstairs');
    expect(b.maps.map((m) => m.id)).not.toContain('home-downstairs');
    expect(b.npcs.map((n) => n.id).filter((id) => id.startsWith('home-'))).toEqual([]);
    expect(JSON.stringify(b.maps)).not.toMatch(/home\.png/);
    expect(Object.keys(b.locales.en).filter((k) => k.startsWith('intro.'))).toEqual([]);
    const free = openMaps(b.maps.map((m) => readMap(m.id, m.map)), () => false);
    expect(free.has('junior-village')).toBe(true);
  });

  it('with the flag: the bedroom has home-start, the stairs lead down and up, the front door to player-start', () => {
    const b = load(true);
    const up = world(b, 'home-upstairs');
    const down = world(b, 'home-downstairs');
    const start = objectNamed(up, HOME_START.point)!;
    expect(start).toBeTruthy();
    expect(canEnter(up, start.x, start.y)).toBe(true);
    const doors = (w: ReturnType<typeof world>) => w.objects.filter((o) => o.type === 'door').map((o) => [o.props.to_map, o.props.to_point]);
    expect(doors(up)).toEqual([['home-downstairs', 'stairs-landing']]);
    expect(doors(down).sort()).toEqual([
      ['home-upstairs', 'stairs-top'],
      ['junior-village', 'player-start'],
    ]);
    expect(objectNamed(down, 'stairs-landing')).toBeTruthy();
    expect(objectNamed(up, 'stairs-top')).toBeTruthy();
    expect(objectNamed(down, 'npc-1')).toBeTruthy();
    // the home is a start of its own: reachable, and the village and its interiors from there
    const free = openMaps(b.maps.map((m) => readMap(m.id, m.map)), () => false);
    for (const id of ['home-upstairs', 'home-downstairs', 'junior-village', 'server-room']) expect(free.has(id)).toBe(true);
  });

  it('the bedroom and the kitchen have things to read (signs in EN and NL)', () => {
    const b = load(true);
    for (const id of ['home-upstairs', 'home-downstairs']) {
      const signs = world(b, id).objects.filter((o) => o.type === 'sign');
      expect(signs.length).toBeGreaterThan(1);
      for (const s of signs) {
        expect(b.locales.en[s.props.text!]).toBeTruthy();
        expect(b.locales.nl[s.props.text!]).toBeTruthy();
      }
    }
  });

  it('one household member at a time stands downstairs, by the answers; none before them', () => {
    const b = load(true);
    const home = b.npcs.filter((n) => n.id.startsWith('home-'));
    expect(home.map((n) => n.id).sort()).toEqual(Object.values(HOUSEHOLD_NPC).sort());
    const standing = (g: ReturnType<typeof newGame>) =>
      home.filter((n) => test(compile(n.appears!, PROGRESS_FACTS), progressEnv(g, []))).map((n) => n.id);
    expect(standing(newGame('en'))).toEqual([]);
    expect(standing(withProfile(newGame('en'), { name: 'A', gender: 'girl', age: 12 }))).toEqual(['home-mom']);
    expect(standing(withProfile(newGame('en'), { name: 'A', gender: 'boy', age: 30, spouse: 'wife' }))).toEqual(['home-wife']);
    expect(standing(withProfile(newGame('en'), { name: 'A', gender: 'girl', age: 30, spouse: 'husband' }))).toEqual(['home-husband']);
    expect(standing(withProfile(newGame('en'), { name: 'A', gender: 'unsaid', age: 30 }))).toEqual(['home-partner']);
    for (const n of home) expect(n.spawn).toMatchObject({ map: 'home-downstairs', slot: 'npc-1' });
  });

  it('every intro string has a Dutch twin, and the morning talk names the player and the first quest giver', () => {
    const b = load(true);
    const keys = Object.keys(b.locales.en).filter((k) => k.startsWith('intro.'));
    expect(keys.length).toBeGreaterThan(20);
    for (const k of keys) expect(b.locales.nl[k]).toBeTruthy();
    for (const id of Object.values(HOUSEHOLD_NPC)) {
      const en = b.locales.en;
      expect(en[`npc.${id}.morning.1`]).toContain('{player}');
      expect(en[`npc.${id}.morning.3`]).toMatch(/Femke/);
      expect(en[`npc.${id}.morning.3`]).toMatch(/start taking jobs/);
    }
  });
});
