// The world map's M2 in the core (docs/explanation/world-map.md; release flag worldMap): save format 14 (the last
// town, the towns visited, the backpack) and its migration, a road walked staying open, coffee in the backpack,
// and the Tech Leaders' badges.

import { describe, expect, it } from 'vitest';
import { badgeCase, fitBadges, grant } from '../../src/core/badges';
import { arrive, buy, canBuy, roadOpen, townOfMap, useBagItem } from '../../src/core/game';
import { BAG_MAX, deserialize, type GameState, MIGRATIONS, newGame, SAVE_VERSION, serialize } from '../../src/core/save';
import { content, contentWith } from '../helpers';

const v13 = (game: Record<string, unknown>) => {
  const g = { ...newGame('en', 3), ...game } as Record<string, unknown>;
  delete g['lastTown'];
  delete g['visited'];
  delete g['bag'];
  return JSON.stringify({ format: 'nines-save', version: 13, game: g });
};

describe('save format 14', () => {
  it('is the current format; a new game stands in Junior Village with an empty backpack', () => {
    expect(SAVE_VERSION).toBe(14);
    expect(newGame('en', 1)).toMatchObject({ lastTown: 'junior', visited: ['junior'], bag: {} });
  });

  it('migrates a version-13 save: the town it stands in, the roads it opened, nothing carried, nothing else changed', () => {
    const fresh = deserialize(v13({}), 'en');
    expect(fresh.kind === 'ok' && fresh.game).toMatchObject({ lastTown: 'junior', visited: ['junior'], bag: {} });
    // Ingrid's gate won: Medior City stays open when Hanneke takes over its gate
    const city = deserialize(v13({ quests: { 'rate-limiter-interview': 'done' }, player: { map: 'medior-city', x: 3, y: 15, facing: 'down' } }), 'en');
    expect(city.kind === 'ok' && city.game).toMatchObject({ lastTown: 'medior', visited: ['junior', 'medior'] });
    const senior = deserialize(v13({ quests: { 'rate-limiter-interview': 'done', 'ticket-booking-interview': 'done' }, player: { map: 'kernel-koffie', x: 1, y: 1, facing: 'down' } }), 'en');
    expect(senior.kind === 'ok' && senior.game).toMatchObject({ lastTown: 'junior', visited: ['junior', 'medior', 'senior'] });
    // the step itself adds three fields and touches nothing else
    expect(MIGRATIONS[13]!({ a: 1 })).toEqual({ a: 1, lastTown: 'junior', visited: ['junior'], bag: {} });
    // and a round trip keeps them
    const g = { ...newGame('en', 2), lastTown: 'medior', visited: ['junior', 'medior'], bag: { coffee: 3 } };
    const back = deserialize(serialize(g), 'en');
    expect(back.kind === 'ok' && back.game).toEqual(g);
  });

  it('repairs a broken backpack, last town or visited list without a gift', () => {
    const raw = JSON.stringify({ format: 'nines-save', version: 14, game: { ...newGame('en', 1), lastTown: 7, visited: 'medior', bag: { coffee: 2.5, tea: -1, cake: BAG_MAX + 1, ok: 2 } } });
    const out = deserialize(raw, 'en');
    expect(out.kind === 'ok' && out.game).toMatchObject({ lastTown: 'junior', visited: ['junior'], bag: { ok: 2 } });
  });
});

describe('towns walked into', () => {
  const c = content();
  it('knows the town of a town map and no other', () => {
    expect(townOfMap(c, 'medior-city')).toBe('medior');
    expect(townOfMap(c, 'byte-bakery')).toBeNull();
  });

  it('makes a town map the last town and visits it once its road is open; another map changes nothing', () => {
    const g = newGame('en', 1);
    expect(arrive(g, c, 'cafe-localhost')).toBe(g);
    expect(arrive(g, c, 'junior-village')).toBe(g);
    // Medior City's road is shut: the last town, but not visited (no road is opened by a jump)
    const shut = arrive(g, c, 'medior-city');
    expect(shut).toMatchObject({ lastTown: 'medior', visited: ['junior'] });
    const open = { ...g, quests: { 'rate-limiter-interview': 'done' as const } };
    expect(arrive(open, c, 'medior-city')).toMatchObject({ lastTown: 'medior', visited: ['junior', 'medior'] });
  });

  it('keeps a career town open once visited, whoever guards its gate now (Hanneke under worldMap)', () => {
    const w = contentWith(['worldMap']);
    const g = { ...newGame('en', 1), quests: { 'rate-limiter-interview': 'done' as const } };
    // under worldMap Ingrid's interview is no gate any more: Hanneke's fight is
    expect(w.quests.find((q) => q.id === 'rate-limiter-interview')!.battle!.trigger.kind).toBe('npc');
    expect(w.quests.find((q) => q.id === 'uplink-leader')!.battle!.trigger).toEqual({ kind: 'gate', town: 'medior' });
    expect(roadOpen(g, w, 'medior')).toBe(false);
    expect(roadOpen({ ...g, visited: ['junior', 'medior'] }, w, 'medior')).toBe(true);
    expect(roadOpen({ ...g, quests: { 'uplink-leader': 'done' } }, w, 'medior')).toBe(true);
    // in production Ingrid still guards it, as before
    expect(content().quests.find((q) => q.id === 'rate-limiter-interview')!.battle!.trigger).toEqual({ kind: 'gate', town: 'medior' });
    expect(roadOpen(g, content(), 'medior')).toBe(true);
  });
});

describe('coffee in the backpack', () => {
  const w = contentWith(['worldMap']);
  it('is sold at the cafés only in a build with the world map', () => {
    expect(w.shop.items.find((i) => i.id === 'coffee')).toMatchObject({ bag: true, at: ['cafe', 'bakery', 'koffie'] });
    expect(content().shop.items.some((i) => i.id === 'coffee')).toBe(false);
    expect(content().shop.shops.some((s) => s.id === 'cafe')).toBe(false);
  });

  it('is bought again and again up to five, and used one at a time', () => {
    let g = { ...newGame('en', 1), money: 200 };
    for (let i = 1; i <= BAG_MAX; i++) {
      const r = buy(g, w, 'coffee');
      expect(r.ok).toBe(true);
      g = r.game;
      expect(g.bag['coffee']).toBe(i);
    }
    expect(canBuy(g, w, 'coffee')).toEqual({ ok: false, reason: 'full' });
    expect(g.money).toBe(200 - 15 * BAG_MAX);
    g = useBagItem(g, 'coffee');
    expect(g.bag['coffee']).toBe(BAG_MAX - 1);
    let empty: GameState = { ...g, bag: { coffee: 1 } };
    empty = useBagItem(empty, 'coffee');
    expect(empty.bag).toEqual({});
    expect(useBagItem(empty, 'coffee')).toBe(empty);
  });
});

describe('the Tech Leaders badges', () => {
  const w = contentWith(['worldMap']);
  it('are granted by beating the leader, once, and fitted to a save whose leader is beaten', () => {
    const g = newGame('en', 1);
    expect(grant(g, w, 'uplink-leader')).toMatchObject({ badge: 'village-operator', title: null });
    expect(grant(g, w, 'medior-leader').badge).toBe('release-captain');
    const done = { ...g, quests: { 'uplink-leader': 'done' as const } };
    expect(fitBadges(done, w).badges).toEqual(['village-operator']);
    // the leader's badge sits in its town's row
    const row = badgeCase({ ...g, badges: ['village-operator'] }, w).stages.find((s) => s.stage === 'junior')!;
    expect(row.badges.at(-1)).toMatchObject({ id: 'village-operator', earned: true, leader: true });
  });

  it('are not in a build without the world map', () => {
    expect(content().badges.leaders ?? []).toEqual([]);
    expect(content().badges.titles.some((t) => t.id === 'village-operator')).toBe(false);
  });
});
