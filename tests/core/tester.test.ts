// The hidden test route (src/core/tester.ts, docs/how-to/test-route.md): the switch outside the
// save, the list from content/tester.yaml, its pages, and the validator's checks of that file.

import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { memoryStorage } from '../../src/core/persist';
import { newGame, SAVE_KEY } from '../../src/core/save';
import { PAGE_SIZE, setTester, TEST_ROUTE_BUILD, TESTER_KEY, testerEntries, testerOn, testerPage } from '../../src/core/tester';
import { loadContent } from '../../tools/content/load';
import { CONTENT_DIR, content, ROOT, SCHEMA_DIR } from '../helpers';

describe('the switch', () => {
  it('is off by default, turns on and off, and lives outside the save', () => {
    const s = memoryStorage({ [SAVE_KEY]: '{"keep":"me"}' });
    expect(testerOn(s)).toBe(false);
    expect(setTester(s, true)).toBe(true);
    expect(testerOn(s)).toBe(true);
    expect(s.data.get(TESTER_KEY)).toBe('1');
    expect(s.data.get(SAVE_KEY)).toBe('{"keep":"me"}');
    setTester(s, false);
    expect(testerOn(s)).toBe(false);
  });
  it('is in test builds only (issue #68): a build without it ignores the stored switch and refuses to set it', () => {
    // vitest runs as a dev server, which has the route (vite.config.ts, NINES_TEST_ROUTE)
    expect(TEST_ROUTE_BUILD).toBe(true);
    const s = memoryStorage({ [TESTER_KEY]: '1' });
    expect(testerOn(s)).toBe(true);
    expect(testerOn(s, false)).toBe(false);
    expect(setTester(s, false, false)).toBe(false);
    expect(s.data.get(TESTER_KEY)).toBe('1');
    expect(testerOn(s, false)).toBe(false);
  });
  it('the build config: vite.config.ts turns it on for a build only with NINES_TEST_ROUTE=on (tests/e2e/tester_smoke.py checks the built dist/)', () => {
    const cfg = readFileSync(join(ROOT, 'vite.config.ts'), 'utf8');
    expect(cfg).toContain("const on = testRoute === 'on' || (testRoute === '' && env.command === 'serve');");
    // and never into the website's dist/ (an app build says so in the menu and Gradle checks it)
    expect(cfg).toContain("if (intoDist && testRoute === 'on' && versionCode === '')");
    expect(readFileSync(join(ROOT, 'android', 'app', 'build.gradle'), 'utf8')).toContain("project.hasProperty('ninesTestRoute')");
  });
  it('stays off when storage throws, and says so', () => {
    const broken = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
    };
    expect(testerOn(broken)).toBe(false);
    expect(setTester(broken, true)).toBe(false);
  });
  it('is no field of the save: a new game knows nothing of it', () => {
    expect(Object.keys(newGame('en'))).not.toContain('tester');
  });
});

describe('the list', () => {
  it('lists the places first, then the features, each with one action', () => {
    const entries = testerEntries(content().tester);
    expect(entries.length).toBe(content().tester.places.length + content().tester.features.length);
    expect(entries[0]!.action).toEqual({ kind: 'travel', map: 'junior-village', point: 'taxi-stand' });
    expect(entries.find((e) => e.id === 'shell-sprint')!.action).toEqual({ kind: 'arcade', game: 'shell-sprint' });
  });
  it('turns a quest feature into a practice run of that quest', () => {
    const entries = testerEntries({ schema: 1, places: [], features: [{ id: 'x', title: 'x', quest: 'disk-full' }] });
    expect(entries).toEqual([{ id: 'x', title: 'x', action: { kind: 'quest', quest: 'disk-full' } }]);
  });
  it('opens a challenge entry in challenge mode', () => {
    const entries = testerEntries({ schema: 1, places: [], features: [{ id: 'x', title: 'x', quest: 'disk-full', challenge: true }] });
    expect(entries).toEqual([{ id: 'x', title: 'x', action: { kind: 'quest', quest: 'disk-full', challenge: true } }]);
    const route = testerEntries(content().tester).find((e) => e.id === 'challenge-disk-full')!;
    expect(route.action).toEqual({ kind: 'quest', quest: 'disk-full', challenge: true });
  });
  it('shows a page at a time and wraps round', () => {
    const many = Array.from({ length: PAGE_SIZE * 2 + 1 }, (_, i) => i);
    expect(testerPage(many, 0)).toEqual({ items: many.slice(0, PAGE_SIZE), more: true });
    expect(testerPage(many, 2).items).toEqual([PAGE_SIZE * 2]);
    expect(testerPage(many, 3).items).toEqual(many.slice(0, PAGE_SIZE));
    expect(testerPage([1, 2], 5)).toEqual({ items: [1, 2], more: false });
    expect(testerPage([], 0)).toEqual({ items: [], more: false });
  });
  it('fits the choice panel: a page, "more", "off" and "close" are at most nine rows', () => {
    expect(PAGE_SIZE + 3).toBeLessThanOrEqual(9);
  });
});

describe('the validator checks content/tester.yaml', () => {
  const made: string[] = [];
  afterEach(() => {
    for (const d of made.splice(0)) rmSync(d, { recursive: true, force: true });
  });
  const errorsAfter = (fn: (s: string) => string): string => {
    const dir = mkdtempSync(join(tmpdir(), 'nines-tester-'));
    made.push(dir);
    cpSync(CONTENT_DIR, dir, { recursive: true });
    const p = join(dir, 'tester.yaml');
    writeFileSync(p, fn(readFileSync(p, 'utf8')));
    return loadContent(dir, SCHEMA_DIR, { root: ROOT }).errors.join('\n');
  };
  it('a place is a spawn point on a map', () => {
    expect(errorsAfter((s) => s.replace('map: medior-city, point: taxi-stand', 'map: medior-towm, point: taxi-stand'))).toMatch(/place "medior": no map "medior-towm"/);
    expect(errorsAfter((s) => s.replace('map: medior-city, point: taxi-stand', 'map: medior-city, point: nowhere'))).toMatch(/map "medior-city" has no spawn point "nowhere"/);
  });
  it('a feature opens a quest with a terminal or a battle, or an arcade game', () => {
    const add = (line: string) => (s: string) => s + `  - ${line}\n`;
    expect(errorsAfter(add('{id: x, title: tester.feature.shell-sprint, quest: no-such-quest}'))).toMatch(/feature "x": no quest "no-such-quest"/);
    expect(errorsAfter(add('{id: x, title: tester.feature.shell-sprint, arcade: pong}'))).toMatch(/feature "x": no arcade game "pong"/);
    expect(errorsAfter(add('{id: x, title: tester.feature.shell-sprint, quest: disk-full}'))).toBe('');
    expect(errorsAfter(add('{id: x, title: tester.feature.shell-sprint, quest: disk-full, arcade: shell-sprint}'))).toMatch(/feature "x": either a quest or an arcade game, not both/);
    expect(errorsAfter(add('{id: x, title: tester.feature.shell-sprint, quest: disk-full, arcade: shell-sprint, challenge: true}'))).toMatch(/feature "x": either a quest or an arcade game, not both/);
    // a release flag (src/core/flags.ts) is the one more property an entry may carry; while that flag
    // is off the entry is left out (here it would be a duplicate of nothing, so it is simply not listed)
    expect(errorsAfter(add('{id: x, title: tester.feature.shell-sprint, quest: no-such-quest, challenge: true, release: observatory}'))).toBe('');
    expect(errorsAfter(add('{id: x, title: tester.feature.shell-sprint, quest: disk-full, arcade: shell-sprint, challenge: true, release: observatory}'))).toMatch(/must NOT have more than 5 properties/);
    // challenge mode (src/core/challenge.ts) rides with a quest that has one
    expect(errorsAfter(add('{id: x, title: tester.feature.shell-sprint, quest: service-down, challenge: true}'))).toBe('');
    expect(errorsAfter(add('{id: x, title: tester.feature.shell-sprint, arcade: reverse, challenge: true}'))).toMatch(/must have property quest when property challenge is present/);
    expect(errorsAfter(add('{id: x, title: tester.feature.shell-sprint, quest: disk-full, challenge: false}'))).toMatch(/must be equal to constant/);
  });
  it('titles are locale keys and ids are unique', () => {
    expect(errorsAfter((s) => s.replace('title: tester.place.medior', 'title: tester.place.mediorr'))).toMatch(/unknown locale key "tester\.place\.mediorr"/);
    expect(errorsAfter((s) => s.replace('{id: medior,', '{id: junior,'))).toMatch(/duplicate entry "junior"/);
  });
});
