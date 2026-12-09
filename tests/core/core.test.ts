import { describe, expect, it } from 'vitest';
import { createTranslator, defaultLocale, interpolate } from '../../src/core/i18n';
import { progressEnv, questState } from '../../src/core/progress';
import { parsePreviewEnv, parsePreviewPassword, parseReleaseEnv, releaseFlags } from '../../src/core/flags';
import { BACKUP_PREFIX, deserialize, loadFrom, newGame, SAVE_KEY, SAVE_VERSION, saveTo, serialize } from '../../src/core/save';
import { compile, test } from '../../src/rules/expr';
import { PROGRESS_FACTS } from '../../src/rules/registries';

describe('i18n', () => {
  const t = createTranslator({ en: { a: 'Hello {name}', only_en: 'en' }, nl: { a: 'Hallo {name}' } }, 'nl');
  it('translates, interpolates, falls back to English, shows unknown keys', () => {
    expect(t('a', { name: 'Mark' })).toBe('Hallo Mark');
    expect(t('only_en')).toBe('en');
    expect(t('missing')).toBe('missing');
    expect(interpolate('{a} {b}', { a: 1 })).toBe('1 {b}');
  });
  it('picks Dutch for a Dutch device', () => {
    expect(defaultLocale(['nl-NL', 'en'])).toBe('nl');
    expect(defaultLocale(['en-GB'])).toBe('en');
    expect(defaultLocale([])).toBe('en');
  });
});

describe('save', () => {
  const memory = () => {
    const m = new Map<string, string>();
    return { m, getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
  };
  it('round-trips', () => {
    const g = { ...newGame('nl'), money: 150, quests: { 'disk-full': 'done' as const }, items: ['raspberry-pi'] };
    expect(deserialize(serialize(g), 'en')).toEqual({ kind: 'ok', game: g });
    const st = memory();
    saveTo(st, g);
    expect(JSON.parse(st.m.get(SAVE_KEY)!)).toMatchObject({ format: 'nines-save', version: SAVE_VERSION });
    expect(loadFrom(st, 'en')).toEqual({ kind: 'ok', game: g });
  });
  it('an empty store is a new game; garbage is backed up, never thrown away', () => {
    const st = memory();
    expect(loadFrom(st, 'en')).toEqual({ kind: 'empty' });
    st.setItem(SAVE_KEY, '{not json');
    expect(loadFrom(st, 'en').kind).toBe('unreadable');
    expect(st.m.get(`${BACKUP_PREFIX}1`)).toBe('{not json');
    st.setItem(SAVE_KEY, 'second');
    loadFrom(st, 'en');
    expect(st.m.get(`${BACKUP_PREFIX}1`)).toBe('{not json');
    expect(st.m.get(`${BACKUP_PREFIX}2`)).toBe('second');
  });
  it('refuses saves from the future and repairs wrong types', () => {
    expect(deserialize(JSON.stringify({ format: 'nines-save', version: 99, game: {} }), 'en')).toEqual({ kind: 'newer', version: 99 });
    const out = deserialize(JSON.stringify({ format: 'nines-save', version: 1, game: { money: 'lots', quests: { a: 'done', b: 'hacked' }, locale: 'fr' } }), 'nl');
    expect(out).toMatchObject({ kind: 'ok', game: { money: 0, quests: { a: 'done' }, locale: 'nl' } });
  });
});

describe('save: quests that changed id keep their progress', () => {
  it('terra-drift is tofu-drift now (3 Dec 2026): state, hints, par, star and its one-off rewards move with it', () => {
    const old = { ...newGame('en', 5), quests: { 'terra-drift': 'done', 'public-bucket': 'done' }, hints: { 'terra-drift': ['start', 'read'] }, par: { 'terra-drift': 7 }, stars: ['terra-drift'], claimed: ['terra-drift/shrunk', 'lesson/terra-drift', 'public-bucket/x'] };
    // an old format moves its quests too (par and stars came later and start empty there)
    const v1 = deserialize(JSON.stringify({ format: 'nines-save', version: 1, game: { quests: { 'terra-drift': 'active' } } }), 'en');
    expect(v1.kind === 'ok' && v1.game.quests).toEqual({ 'tofu-drift': 'active' });
    for (const version of [SAVE_VERSION]) {
      const out = deserialize(JSON.stringify({ format: 'nines-save', version, game: old }), 'en');
      expect(out.kind).toBe('ok');
      if (out.kind !== 'ok') continue;
      expect(out.game.quests).toEqual({ 'tofu-drift': 'done', 'public-bucket': 'done' });
      expect(out.game.hints).toEqual({ 'tofu-drift': ['start', 'read'] });
      expect(out.game.par).toEqual({ 'tofu-drift': 7 });
      expect(out.game.stars).toEqual(['tofu-drift']);
      expect(out.game.claimed).toEqual(['tofu-drift/shrunk', 'lesson/tofu-drift', 'public-bucket/x']);
      // loading the result again changes nothing
      expect(deserialize(serialize(out.game), 'en')).toEqual(out);
    }
  });
  it('progress already under the new id wins over the old one', () => {
    const g = { ...newGame('en', 5), quests: { 'terra-drift': 'active', 'tofu-drift': 'done' } };
    const out = deserialize(JSON.stringify({ format: 'nines-save', version: SAVE_VERSION, game: g }), 'en');
    expect(out.kind === 'ok' && out.game.quests).toEqual({ 'tofu-drift': 'done' });
  });
});

describe('progress facts', () => {
  const quests = [
    { id: 'a', requires: [] },
    { id: 'b', requires: ['a'] },
  ] as never[];
  it('derives quest states', () => {
    const g = newGame('en');
    expect(questState(g, quests, 'a')).toBe('available');
    expect(questState(g, quests, 'b')).toBe('locked');
    g.quests['a'] = 'done';
    expect(questState(g, quests, 'b')).toBe('available');
  });
  it('release() reads the release flags of this build (src/core/flags.json)', () => {
    const env = progressEnv(newGame('en', 1), []);
    expect(test(compile('release("cloudSave")', PROGRESS_FACTS), env)).toBe(false);
    expect(test(compile('release("wildEncounters")', PROGRESS_FACTS), env)).toBe(true);
    expect(test(compile('release("toString")', PROGRESS_FACTS), env)).toBe(false);
    // the observatory (docs/plans/grafana-observatory.md) is off until Grafana Labs' OK and Mark's go
    expect(test(compile('release("observatory")', PROGRESS_FACTS), env)).toBe(false);
  });
  it('NINES_RELEASE turns release flags on for one build: known names only, none twice', () => {
    expect(parseReleaseEnv('')).toEqual([]);
    expect(parseReleaseEnv(' observatory ')).toEqual(['observatory']);
    expect(parseReleaseEnv('observatory,cloudSave')).toEqual(['observatory', 'cloudSave']);
    expect(() => parseReleaseEnv('observatorium')).toThrow(/not a release flag/);
    expect(() => parseReleaseEnv('observatory,observatory')).toThrow(/twice/);
    expect(() => parseReleaseEnv('toString')).toThrow(/not a release flag/);
    expect(releaseFlags(['observatory'])).toMatchObject({ observatory: true, cloudSave: false, wildEncounters: true });
    expect(releaseFlags([]).observatory).toBe(false);
  });
  it('NINES_PREVIEW names one flag that NINES_RELEASE turns on, or nothing', () => {
    expect(parsePreviewEnv('', [])).toBe('');
    expect(parsePreviewEnv('observatory', ['observatory'])).toBe('observatory');
    expect(() => parsePreviewEnv('observatory', [])).toThrow(/NINES_RELEASE turns on/);
    expect(() => parsePreviewEnv('cloudSave', ['observatory'])).toThrow(/NINES_RELEASE turns on/);
  });
  it('NINES_PREVIEW_PASSWORD is a plain word for a preview build only, kept in upper case', () => {
    expect(parsePreviewPassword('', '')).toBe('');
    expect(parsePreviewPassword(' faith ', 'observatory')).toBe('FAITH');
    expect(() => parsePreviewPassword('faith', '')).toThrow(/preview build only/);
    expect(() => parsePreviewPassword('no spaces', 'observatory')).toThrow(/letters and digits/);
    expect(() => parsePreviewPassword('ab', 'observatory')).toThrow(/letters and digits/);
  });
  it('answers dialogue conditions', () => {
    const g = { ...newGame('en'), money: 300, items: ['raspberry-pi'] };
    g.quests['a'] = 'done';
    const env = progressEnv(g, quests);
    expect(test(compile('quest("a") == "done" && money >= 200 && has_item("raspberry-pi")', PROGRESS_FACTS), env)).toBe(true);
    expect(test(compile('xp("linux") > 0 || flag("x") || tech_debt > 0', PROGRESS_FACTS), env)).toBe(false);
  });
});
