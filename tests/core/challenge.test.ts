// Challenge mode (src/core/challenge.ts, DESIGN.md, Challenge mode): the star kept in the save
// (format 12), the panel's one goal line, the win card's line, the Stars tab's rows, the content
// that opts in, and the validator's checks of it.

import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { goalDone, goalKey, hasChallenge, hasStar, recordStar, starLine, starRows } from '../../src/core/challenge';
import { createTranslator } from '../../src/core/i18n';
import { deserialize, MIGRATIONS, newGame, SAVE_VERSION } from '../../src/core/save';
import { fingerprint } from '../../src/sim/keep';
import { loadContent } from '../../tools/content/load';
import { CONTENT_DIR, content, SCHEMA_DIR, session, steps, t } from '../helpers';

const quest = (id: string) => content().quests.find((q) => q.id === id)!;

describe('the star', () => {
  it('is kept once per quest and changes nothing else', () => {
    const g = newGame('en', 1);
    expect(hasStar(g, 'disk-full')).toBe(false);
    const r = recordStar(g, 'disk-full');
    expect(r.first).toBe(true);
    expect(r.game.stars).toEqual(['disk-full']);
    expect({ ...r.game, stars: [] }).toEqual(g);
    const again = recordStar(r.game, 'disk-full');
    expect(again).toEqual({ game: r.game, first: false });
    expect(recordStar(r.game, 'service-down').game.stars).toEqual(['disk-full', 'service-down']);
  });
});

describe('the goal line', () => {
  it('is done once every objective that counts is done', () => {
    expect(goalDone([{ done: true }, { done: false }])).toBe(false);
    expect(goalDone([{ done: true }, { done: true }])).toBe(true);
    expect(goalDone([{ done: true }, { done: false, skipped: true }])).toBe(true);
    expect(goalDone([])).toBe(false);
  });
  it('the win card says whether the star is new, had, or (the test route) not kept', () => {
    const nl = createTranslator(content().locales, 'nl');
    expect(starLine(t, { recorded: true, first: true })).toBe('★ A star for this challenge. See Badges, Stars.');
    expect(starLine(t, { recorded: true, first: false })).toBe('★ You had this star already.');
    expect(starLine(t, { recorded: false, first: false })).toBe('★ Challenge won. Test route: no star kept.');
    expect(starLine(nl, { recorded: true, first: true })).toBe('★ Een ster voor deze uitdaging. Zie Badges, Sterren.');
  });
});

describe('the content', () => {
  const opted = () => content().quests.filter(hasChallenge);
  it('a good handful of terminal quests opt in, each with its own goal in both languages', () => {
    const ids = opted().map((q) => q.id);
    expect(ids.length).toBeGreaterThanOrEqual(6);
    for (const id of ['disk-full', 'service-down', 'its-always-dns', 'crashloop-config', 'service-selector', 'readiness-probe', 'oom-killed', 'broken-pipeline']) expect(ids).toContain(id);
    const nl = createTranslator(content().locales, 'nl');
    const goals = new Set<string>();
    for (const q of opted()) {
      const key = goalKey(q)!;
      expect(content().locales.en[key], key).toBeTruthy();
      expect(content().locales.nl[key], key).toBeTruthy();
      expect(nl(key)).not.toBe(t(key));
      goals.add(t(key));
      // never a certificate's exam or a hustle
      expect(q.scenario!.exam).toBeUndefined();
      expect(q.quest.kind ?? 'job').not.toBe('hustle');
    }
    expect(goals.size).toBe(opted().length);
  });
  it('every opted-in quest can still be won: the challenge is the same machine', () => {
    // the scenario is unchanged by the flag, so the quests' own play-throughs hold; here one is
    // played again and the fingerprint (a kept machine) ignores the goal
    const q = quest('disk-full');
    const s = q.scenario!;
    const { challenge: _c, ...plain } = s;
    expect(fingerprint(s)).toBe(fingerprint(plain));
    expect(steps(session(s), 'rm /var/log/shop/debug.log').won).toBe(true);
  });
});

describe('the Stars tab', () => {
  it('lists every quest with a challenge: a star, open (the quest is done) or not yet', () => {
    const g = { ...newGame('en', 1), quests: { 'disk-full': 'done' as const, 'service-down': 'done' as const }, stars: ['disk-full'] };
    const view = starRows(g, content());
    expect(view.total).toBe(content().quests.filter(hasChallenge).length);
    expect(view.earned).toBe(1);
    const by = Object.fromEntries(view.rows.map((r) => [r.quest, r.state]));
    expect(by['disk-full']).toBe('star');
    expect(by['service-down']).toBe('open');
    expect(by['oom-killed']).toBe('locked');
    const row = view.rows.find((r) => r.quest === 'disk-full')!;
    expect(t(row.title)).toBe('Disk full');
    expect(t(row.goal)).toMatch(/80%/);
  });
  it('a star for a quest the content no longer has is shown nowhere', () => {
    const g = { ...newGame('en', 1), stars: ['gone-quest'] };
    expect(starRows(g, content()).earned).toBe(0);
  });
});

describe('save format 12', () => {
  it('adds no stars to a version-11 save and nothing else', () => {
    expect(SAVE_VERSION).toBeGreaterThanOrEqual(12);
    expect(MIGRATIONS[11]!({ a: 1 })).toEqual({ a: 1, stars: [] });
    const v11 = { ...newGame('en', 3), par: { 'disk-full': 3 } } as Record<string, unknown>;
    delete v11['stars'];
    const out = deserialize(JSON.stringify({ format: 'nines-save', version: 11, game: v11 }), 'en');
    expect(out).toEqual({ kind: 'ok', game: { ...v11, stars: [], intro: 'done', profile: null, lastTown: 'junior', visited: ['junior'], bag: {} } });
  });
  it('keeps quest ids as strings, each once, and drops the rest', () => {
    const game = { ...newGame('en', 3), stars: ['disk-full', 4, 'disk-full', null, 'service-down'] };
    const out = deserialize(JSON.stringify({ format: 'nines-save', version: 12, game }), 'en');
    expect(out.kind === 'ok' && out.game.stars).toEqual(['disk-full', 'service-down']);
    const broken = deserialize(JSON.stringify({ format: 'nines-save', version: 12, game: { ...newGame('en', 3), stars: 'disk-full' } }), 'en');
    expect(broken.kind === 'ok' && broken.game.stars).toEqual([]);
  });
});

describe('the validator', () => {
  let dir: string | null = null;
  afterEach(() => {
    if (dir) rmSync(dir, { recursive: true, force: true });
    dir = null;
  });
  /** A copy of the content with one file changed, loaded. */
  const withFile = (rel: string, change: (text: string) => string) => {
    dir = mkdtempSync(join(tmpdir(), 'nines-challenge-'));
    cpSync(CONTENT_DIR, dir, { recursive: true });
    const p = join(dir, rel);
    writeFileSync(p, change(readFileSync(p, 'utf8')));
    return loadContent(dir, SCHEMA_DIR);
  };
  it('needs the goal in the quest locales', () => {
    const r = withFile('quests/disk-full/scenario.yaml', (s) => s.replace('challenge: {goal: challenge.goal}', 'challenge: {goal: challenge.nothing}'));
    expect(r.errors.join('\n')).toMatch(/unknown locale key "challenge.nothing"/);
  });
  it('refuses a challenge on a certificate exam and on a hustle', () => {
    const exam = content().quests.find((q) => q.scenario?.exam)!;
    const r = withFile(`quests/${exam.id}/scenario.yaml`, (s) => `${s}\nchallenge: {goal: motd}\n`);
    expect(r.errors.join('\n')).toMatch(/an exam is its own test/);
    const hustle = content().quests.find((q) => q.quest.kind === 'hustle' && q.scenario)!;
    const h = withFile(`quests/${hustle.id}/scenario.yaml`, (s) => `${s}\nchallenge: {goal: motd}\n`);
    expect(h.errors.join('\n')).toMatch(/a hustle has no challenge mode/);
  });
  it('refuses a challenge on a quest with procedure objectives', () => {
    const q = content().quests.find((x) => x.scenario?.objectives.some((o) => o.procedure) && x.quest.kind !== 'hustle' && !x.scenario.exam)!;
    const r = withFile(`quests/${q.id}/scenario.yaml`, (s) => `${s}\nchallenge: {goal: motd}\n`);
    expect(r.errors.join('\n')).toMatch(/procedure objectives are steps/);
  });
  it('the test route opens a challenge only for a quest that has one', () => {
    const r = withFile('tester.yaml', (s) => s.replace('quest: disk-full, challenge: true', 'quest: bakery-hotfix, challenge: true'));
    expect(r.errors.join('\n')).toMatch(/quest "bakery-hotfix" has no challenge mode/);
    const arcade = withFile('tester.yaml', (s) => s.replace('quest: disk-full, challenge: true', 'arcade: reverse, challenge: true'));
    expect(arcade.bundle).toBeNull();
  });
});
