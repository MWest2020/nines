// Par on terminal quests (src/core/par.ts, DESIGN.md, Par): the best run kept in the save (format
// 11), the win card's line, and the migration that brings older saves along.

import { describe, expect, it } from 'vitest';
import { bestRun, parLine, recordRun } from '../../src/core/par';
import { deserialize, MIGRATIONS, newGame, SAVE_VERSION } from '../../src/core/save';
import { t } from '../helpers';
import { createTranslator } from '../../src/core/i18n';
import { content } from '../helpers';

describe('the best run per quest', () => {
  it('keeps the fewest commands; a worse or equal run changes nothing', () => {
    let g = newGame('en', 1);
    expect(bestRun(g, 'disk-full')).toBeNull();
    let r = recordRun(g, 'disk-full', 5);
    expect(r.prev).toBeNull();
    g = r.game;
    expect(bestRun(g, 'disk-full')).toBe(5);
    r = recordRun(g, 'disk-full', 7);
    expect(r).toEqual({ game: g, prev: 5 });
    r = recordRun(g, 'disk-full', 5);
    expect(r.game).toBe(g);
    r = recordRun(g, 'disk-full', 2);
    expect(r.prev).toBe(5);
    expect(r.game.par).toEqual({ 'disk-full': 2 });
    // never money, never anything else
    expect({ ...r.game, par: {}, stars: [] }).toEqual({ ...g, par: {}, stars: [] });
  });
  it('ignores a broken count and never reads Object.prototype', () => {
    const g = newGame('en', 1);
    expect(recordRun(g, 'x', -1).game).toBe(g);
    expect(recordRun(g, 'x', 2.5).game).toBe(g);
    expect(bestRun(g, 'constructor')).toBeNull();
    expect(bestRun(g, '__proto__')).toBeNull();
  });
});

describe('the win card line', () => {
  const nl = createTranslator(content().locales, 'nl');
  it('says the count against par, on or under par, and the best', () => {
    expect(parLine(t, { commands: 4, par: 3, recorded: true, prev: null })).toBe('4 commands, par 3.');
    expect(parLine(t, { commands: 3, par: 3, recorded: true, prev: null })).toBe('3 commands, par 3. On par.');
    expect(parLine(t, { commands: 1, par: 3, recorded: true, prev: 4 })).toBe('1 command, par 3. Under par! New best.');
    expect(parLine(t, { commands: 6, par: 3, recorded: true, prev: 4 })).toBe('6 commands, par 3. Your best: 4.');
    expect(parLine(t, { commands: 4, par: 3, recorded: true, prev: 4 })).toBe('4 commands, par 3.');
    expect(parLine(nl, { commands: 6, par: 3, recorded: true, prev: 4 })).toBe("6 commando's, par 3. Je beste: 4.");
    expect(parLine(nl, { commands: 2, par: 3, recorded: true, prev: 5 })).toBe("2 commando's, par 3. Onder par! Nieuw record.");
  });
  it('a run that records nothing (the test route) shows the count and par, no best', () => {
    expect(parLine(t, { commands: 6, par: 3, recorded: false, prev: null })).toBe('6 commands, par 3.');
  });
});

describe('save format 11', () => {
  it('adds an empty par to a version-10 save and nothing else', () => {
    expect(SAVE_VERSION).toBeGreaterThanOrEqual(11);
    expect(MIGRATIONS[10]!({ a: 1 })).toEqual({ a: 1, par: {} });
    const v10 = { ...newGame('en', 3) } as Record<string, unknown>;
    delete v10['par'];
    const out = deserialize(JSON.stringify({ format: 'nines-save', version: 10, game: v10 }), 'en');
    expect(out).toEqual({ kind: 'ok', game: { ...v10, par: {}, stars: [], intro: 'done', profile: null, lastTown: 'junior', visited: ['junior'], bag: {} } });
  });
  it('keeps whole, non-negative counts and drops broken ones', () => {
    const game = { ...newGame('en', 3), par: { 'disk-full': 3, 'service-down': -1, 'its-always-dns': 2.5, x: 'four', y: 0 } };
    const out = deserialize(JSON.stringify({ format: 'nines-save', version: 11, game }), 'en');
    expect(out.kind === 'ok' && out.game.par).toEqual({ 'disk-full': 3, y: 0 });
  });
});
