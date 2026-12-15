// Save format 5: the early-player marker (Mark, 28 Nov 2026: free on Google Play first, no
// paywall yet). Everyone who played before the paywall existed is an early player and passes the
// paywall at the Medior gate without paying (src/core/paywall.ts), now that it is on (2 Dec 2026).

import { describe, expect, it } from 'vitest';
import { mayPassMediorGate, PAYWALL_ENABLED } from '../../src/core/paywall';
import { memoryStorage, openSave } from '../../src/core/persist';
import { DEFAULT_OUTFIT } from '../../src/core/drip';
import { deserialize, MIGRATIONS, newGame, SAVE_KEY, SAVE_VERSION, serialize } from '../../src/core/save';

const v4 = {
  format: 'nines-save',
  version: 4,
  game: {
    locale: 'nl', money: 640, xp: { linux: 40, cicd: 25 }, quests: { 'disk-full': 'done', 'rate-limiter-interview': 'done' }, items: ['raspberry-pi'],
    flags: {}, tech_debt: 1, seed: 77, ticks: 9, claimed: ['disk-full/tidy'], tokens: 1, hints: { 'disk-full': ['hint.df'] }, path: 'sre',
    karma: -15, strikes: 1, caught: 1, probation: false, contractor: true, player: { map: 'medior-city', x: 3, y: 4, facing: 'left' },
  },
};

describe('save format 5: the early player', () => {
  it('the paywall is on (2 Dec 2026)', () => {
    expect(PAYWALL_ENABLED).toBe(true);
    expect(SAVE_VERSION).toBeGreaterThanOrEqual(5);
  });

  it('migrates every version-4 save to an early player and keeps everything else', () => {
    expect(MIGRATIONS[4]!({ a: 1 })).toEqual({ a: 1, earlyPlayer: true });
    expect(deserialize(JSON.stringify(v4), 'en')).toEqual({ kind: 'ok', game: { ...v4.game, earlyPlayer: true, unlock: null, outfit: DEFAULT_OUTFIT, badges: [], certs: [], studied: [], titles: [], dotfiles: {}, shell: 'bash', jobs: [], arcade: {}, par: {}, stars: [], intro: 'done', profile: null, lastTown: 'medior', visited: ['junior', 'medior'], bag: {} } });
  });

  it('a version-4 save stays an early player even when a paywall exists by the time it is opened', () => {
    // the migration does not look at PAYWALL_ENABLED: a format-4 save can only predate the paywall
    expect(MIGRATIONS[4]!.toString()).not.toContain('PAYWALL');
    const out = deserialize(JSON.stringify(v4), 'en');
    expect(out.kind === 'ok' && mayPassMediorGate(out.game, false, true)).toBe(true);
  });

  it('every older save walks the chain to an early player', () => {
    for (const version of [1, 2, 3]) {
      const out = deserialize(JSON.stringify({ format: 'nines-save', version, game: { locale: 'en', money: 10 } }), 'en');
      expect(out.kind === 'ok' && out.game.earlyPlayer).toBe(true);
    }
  });

  it('a new game was an early player while there was no paywall, and is not now that there is one', () => {
    expect(newGame('en', 1, false).earlyPlayer).toBe(true);
    expect(newGame('en', 1).earlyPlayer).toBe(false);
    expect(newGame('en', 1, true).earlyPlayer).toBe(false);
  });

  it('with the paywall off, a new game in an empty or unreadable slot was an early player and saved as one', () => {
    const empty = memoryStorage();
    const first = openSave(empty, 'nl', 5, false);
    expect(first.slot.status).toBe('new');
    expect(first.game.earlyPlayer).toBe(true);
    expect(first.slot.save(first.game)).toBe(true);
    expect(JSON.parse(empty.data.get(SAVE_KEY)!)).toMatchObject({ version: SAVE_VERSION, game: { earlyPlayer: true } });
    const broken = openSave(memoryStorage({ [SAVE_KEY]: '{not json' }), 'nl', 6, false);
    expect(broken.slot.status).toBe('recovered');
    expect(broken.game.earlyPlayer).toBe(true);
  });

  it('with the paywall on, a new game in an empty slot is not an early player', () => {
    const empty = memoryStorage();
    const first = openSave(empty, 'nl', 5);
    expect(first.slot.status).toBe('new');
    expect(first.game.earlyPlayer).toBe(false);
    // a slot whose text says nothing about an early player is no proof either
    expect(openSave(memoryStorage({ [SAVE_KEY]: '{not json' }), 'nl', 6).game.earlyPlayer).toBe(false);
  });

  it('opening a version-4 save writes it back in the current format with the marker', () => {
    const st = memoryStorage({ [SAVE_KEY]: JSON.stringify(v4) });
    const { game, slot } = openSave(st, 'en', 1);
    expect(slot.status).toBe('loaded');
    expect(slot.save(game)).toBe(true);
    expect(JSON.parse(st.data.get(SAVE_KEY)!)).toMatchObject({ version: SAVE_VERSION, game: { earlyPlayer: true, money: 640, path: 'sre' } });
  });

  it('round-trips both values; only a stored true counts', () => {
    const early = newGame('en', 3);
    const late = newGame('en', 3, true);
    expect(deserialize(serialize(early), 'en')).toEqual({ kind: 'ok', game: early });
    expect(deserialize(serialize(late), 'en')).toEqual({ kind: 'ok', game: late });
    for (const bad of [undefined, 'true', 1, null, {}]) {
      const raw = JSON.stringify({ format: 'nines-save', version: 5, game: { ...v4.game, earlyPlayer: bad } });
      const out = deserialize(raw, 'en');
      expect(out.kind === 'ok' && out.game.earlyPlayer).toBe(false);
    }
  });

  it('the Medior gate: free without a paywall; with one, early players and payers pass, nobody else', () => {
    expect(mayPassMediorGate({ earlyPlayer: false }, false)).toBe(false);
    expect(mayPassMediorGate({ earlyPlayer: true }, false)).toBe(true);
    expect(mayPassMediorGate({ earlyPlayer: false }, false, false)).toBe(true);
    expect(mayPassMediorGate({ earlyPlayer: true }, false, true)).toBe(true);
    expect(mayPassMediorGate({ earlyPlayer: false }, true, true)).toBe(true);
    expect(mayPassMediorGate({ earlyPlayer: false }, false, true)).toBe(false);
  });
});
