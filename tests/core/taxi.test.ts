// The taxi between the towns (DESIGN.md, Taxi): never past a shut gate, a small fare, free when
// the player is short, both directions, and the stands in the real maps.

import { describe, expect, it } from 'vitest';
import { cabStand, destinations, fareFor, parkedCabs, rideTaxi, TAXI_ARRIVAL, TAXI_FARE, taxiStands } from '../../src/core/taxi';
import { usableAt } from '../../src/world/grid';
import { newGame } from '../../src/core/save';
import { readMap } from '../../src/world/grid';
import { content } from '../helpers';

const stands = () => taxiStands(content().maps.map((m) => readMap(m.id, m.map)));
// an early player (started before the supporter gate): this is about the road, not the gate (tests/core/paygate.test.ts)
const gateWon = (money = 100) => ({ ...newGame('en', 2, false), money, quests: { 'rate-limiter-interview': 'done' as const } });

describe('the taxi', () => {
  it('has a stand in Junior Village, Medior City and Senior Metropolis, each with a spawn point to arrive at', () => {
    expect(stands()).toEqual([
      { map: 'junior-village', town: 'junior' },
      { map: 'medior-city', town: 'medior' },
      { map: 'senior-metropolis', town: 'senior' },
    ]);
    for (const s of stands()) {
      const w = readMap(s.map, content().maps.find((m) => m.id === s.map)!.map);
      expect(w.objects.find((o) => o.name === TAXI_ARRIVAL)?.type, s.map).toBe('spawn');
    }
  });
  it('never drives past the gate: no ride to Medior City before the rate-limiter interview is won', () => {
    const g = { ...newGame('en'), money: 100 };
    expect(destinations(g, content(), stands(), 'junior-village')).toEqual([
      { map: 'medior-city', town: 'medior', open: false, paywalled: false },
      { map: 'senior-metropolis', town: 'senior', open: false, paywalled: false },
    ]);
    expect(rideTaxi(g, content(), stands(), 'junior-village', 'medior-city')).toMatchObject({ ok: false, reason: 'closed', game: g });
    // an active (not won) interview is not enough either
    const trying = { ...g, quests: { 'rate-limiter-interview': 'active' as const } };
    expect(rideTaxi(trying, content(), stands(), 'junior-village', 'medior-city').ok).toBe(false);
  });
  it('once the gate is won: Junior to Medior and back, for the fare', () => {
    const g = gateWon(100);
    expect(destinations(g, content(), stands(), 'junior-village')).toEqual([
      { map: 'medior-city', town: 'medior', open: true, paywalled: false },
      { map: 'senior-metropolis', town: 'senior', open: false, paywalled: false },
    ]);
    const there = rideTaxi(g, content(), stands(), 'junior-village', 'medior-city');
    expect(there).toMatchObject({ ok: true, fare: TAXI_FARE });
    if (!there.ok) return;
    expect(there.game.money).toBe(100 - TAXI_FARE);
    const back = rideTaxi(there.game, content(), stands(), 'medior-city', 'junior-village');
    expect(back).toMatchObject({ ok: true, fare: TAXI_FARE });
    expect(back.ok && back.game.money).toBe(100 - 2 * TAXI_FARE);
  });
  it('is free when the player cannot pay: nobody is stuck in a town', () => {
    expect(TAXI_FARE).toBe(5);
    expect(fareFor({ money: 4 })).toBe(0);
    expect(fareFor({ money: 5 })).toBe(5);
    const broke = gateWon(3);
    const r = rideTaxi(broke, content(), stands(), 'medior-city', 'junior-village');
    expect(r).toMatchObject({ ok: true, fare: 0 });
    expect(r.ok && r.game.money).toBe(3);
  });
  it('refuses a ride to the same stand or to a map without one', () => {
    const g = gateWon();
    expect(rideTaxi(g, content(), stands(), 'junior-village', 'junior-village')).toMatchObject({ ok: false, reason: 'same' });
    expect(rideTaxi(g, content(), stands(), 'junior-village', 'the-stack')).toMatchObject({ ok: false, reason: 'unknown' });
    expect(rideTaxi(g, content(), stands(), 'server-room', 'medior-city')).toMatchObject({ ok: false, reason: 'unknown' });
  });
  it("drives to Senior Metropolis once Noor's interview, its gate, is won, and from there to both towns", () => {
    const g = gateWon();
    expect(destinations(g, content(), stands(), 'medior-city')).toEqual([
      { map: 'junior-village', town: 'junior', open: true, paywalled: false },
      { map: 'senior-metropolis', town: 'senior', open: false, paywalled: false },
    ]);
    expect(rideTaxi(g, content(), stands(), 'medior-city', 'senior-metropolis')).toMatchObject({ ok: false, reason: 'closed' });
    const won = { ...g, quests: { ...g.quests, 'url-shortener': 'done' as const, 'ticket-booking-interview': 'done' as const } };
    expect(rideTaxi(won, content(), stands(), 'medior-city', 'senior-metropolis').ok).toBe(true);
    expect(rideTaxi(won, content(), stands(), 'junior-village', 'senior-metropolis').ok).toBe(true);
    expect(destinations(won, content(), stands(), 'senior-metropolis').map((d) => [d.map, d.open])).toEqual([
      ['junior-village', true],
      ['medior-city', true],
    ]);
    // Noor's interview won but the Medior gate not (a hand-edited save): the road is still shut
    const odd = { ...newGame('en', 2, false), money: 100, quests: { 'ticket-booking-interview': 'done' as const } };
    expect(rideTaxi(odd, content(), stands(), 'junior-village', 'senior-metropolis').ok).toBe(false);
  });
});

// Mark, 3 Dec 2026: "every taxi standing still should be able to transport you"
describe('parked taxis', () => {
  const worlds = () => content().maps.map((m) => readMap(m.id, m.map));
  const cabs = () => parkedCabs(worlds());
  it('stand in every town with a taxi stand: a few in each, and none where there is no stand', () => {
    const per = (map: string) => cabs().filter((c) => c.map === map).length;
    expect(per('junior-village')).toBeGreaterThanOrEqual(2);
    expect(per('medior-city')).toBeGreaterThanOrEqual(3);
    expect(per('senior-metropolis')).toBeGreaterThanOrEqual(3);
    for (const c of cabs()) expect(cabStand(stands(), c), c.name).toBeDefined();
    expect(cabStand(stands(), { map: 'kraakwijk' })).toBeUndefined();
  });
  it('are used like the stand: facing either tile of the car opens it, and every orange cab on a town street is one', () => {
    for (const w of worlds()) {
      for (const o of w.objects.filter((x) => x.type === 'cab')) {
        expect([o.w, o.h], o.name).toEqual([2, 1]);
        for (const x of [o.x, o.x + 1]) expect(usableAt(w, x, o.y)?.name, `${w.id} ${o.name}`).toBe(o.name);
      }
    }
    // the orange taxis parked in the towns (Kenney's cab, tiles 420 and 421) all take you somewhere
    for (const entry of content().maps.filter((m) => stands().some((s) => s.map === m.id))) {
      const w = readMap(entry.id, entry.map);
      const urban = entry.map.tilesets.find((t) => t.name === 'kenney-rpg-urban')!.firstgid;
      const detail = entry.map.layers.find((l) => l.name === 'detail' && l.type === 'tilelayer') as { data: number[] };
      detail.data.forEach((gid, i) => {
        if (gid !== urban + 420) return;
        const x = i % entry.map.width;
        const y = Math.floor(i / entry.map.width);
        expect(usableAt(w, x, y)?.type, `${entry.id} (${x},${y})`).toBe('cab');
      });
    }
  });
  it('ride exactly like their stand: the same places, the gate, the fare, free when short', () => {
    const early = { ...newGame('en'), money: 100 };
    for (const c of cabs()) {
      const from = cabStand(stands(), c)!;
      for (const g of [early, gateWon(100), gateWon(3)]) {
        expect(destinations(g, content(), stands(), c.map), c.name).toEqual(destinations(g, content(), stands(), from.map));
      }
    }
    // a parked taxi in Junior Village before the interview: no ride to Medior City
    const jv = cabs().find((c) => c.map === 'junior-village')!;
    expect(rideTaxi(early, content(), stands(), jv.map, 'medior-city')).toMatchObject({ ok: false, reason: 'closed', game: early });
    expect(rideTaxi(gateWon(100), content(), stands(), jv.map, 'medior-city')).toMatchObject({ ok: true, fare: TAXI_FARE });
  });
});
