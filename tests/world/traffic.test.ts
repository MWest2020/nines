// Ambient traffic (src/world/traffic.ts, DESIGN.md, A livelier world): cars on the towns' lanes,
// fully on their lane at the start, fading in and out at the ends, keeping a gap, and stopping for
// the player instead of driving through them. Nobody is ever blocked by a car: cars are no part of
// the walking grid.

import { describe, expect, it } from 'vitest';
import { canEnter, readMap, TILE, type WorldMap } from '../../src/world/grid';
import { CAR_GAP, CAR_LENGTH, carView, laneLength, type Lane, lanesOf, MAX_CARS, startCars, stepTraffic } from '../../src/world/traffic';
import { content } from '../helpers';

const world = (id: string): WorldMap => {
  const m = content().maps.find((x) => x.id === id)!;
  return readMap(id, m.map);
};
const lane = (over: Partial<Lane> = {}): Lane => ({ name: 'test', x: 0, y: 5, w: 20, dir: 'right', cars: 1, ...over });
/** Run the traffic for `ms` in frames of 16 ms. */
function run(lanes: Lane[], cars = startCars(lanes), ms = 1000, player: { x: number; y: number } | null = null) {
  let c = cars;
  for (let t = 0; t < ms; t += 16) c = stepTraffic(lanes, c, 16, player);
  return c;
}

describe('ambient traffic', () => {
  it('drives in the three career towns, prioritising Junior Village, a few cars per town', () => {
    for (const id of ['junior-village', 'medior-city', 'senior-metropolis']) {
      const lanes = lanesOf(world(id));
      expect(lanes.length, id).toBeGreaterThanOrEqual(2);
      const cars = lanes.reduce((n, l) => n + l.cars, 0);
      expect(cars, id).toBeGreaterThanOrEqual(3);
      expect(cars, id).toBeLessThanOrEqual(6); // a phone draws a handful of sprites, no more
      // both ways
      expect(new Set(lanes.map((l) => l.dir)), id).toEqual(new Set(['left', 'right']));
    }
    // and a lane never blocks anyone: every lane tile stays walkable
    for (const id of ['junior-village', 'medior-city', 'senior-metropolis']) {
      const w = world(id);
      for (const l of lanesOf(w)) for (let x = l.x; x < l.x + l.w; x++) expect(canEnter(w, x, l.y), `${id} ${l.name} (${x},${l.y})`).toBe(true);
    }
  });

  it('starts the same every time, every car fully on its lane, with a gap to the next', () => {
    const lanes = lanesOf(world('medior-city'));
    expect(startCars(lanes)).toEqual(startCars(lanes));
    for (const car of startCars(lanes)) {
      const l = lanes[car.lane]!;
      const v = carView(l, car);
      expect(v.alpha).toBe(1);
      expect(v.x).toBeGreaterThanOrEqual(l.x * TILE);
      expect(v.x + CAR_LENGTH).toBeLessThanOrEqual((l.x + l.w) * TILE);
      expect(v.flip).toBe(l.dir === 'left');
    }
  });

  it('drives on, fades out at the end of its lane and comes back in at the start', () => {
    const l = lane({ w: 9 });
    let cars = startCars([l]);
    const start = cars[0]!.front;
    cars = stepTraffic([l], cars, 100, null);
    expect(cars[0]!.front).toBeGreaterThan(start);
    // on and on: past the end it wraps to the start, faded out
    let wrapped = false;
    let prev = cars[0]!.front;
    for (let t = 0; t < 20000 && !wrapped; t += 16) {
      cars = stepTraffic([l], cars, 16, null);
      if (cars[0]!.front < prev) wrapped = true;
      prev = cars[0]!.front;
    }
    expect(wrapped).toBe(true);
    expect(carView(l, { front: CAR_LENGTH }).alpha).toBe(0);
    expect(carView(l, { front: laneLength(l) }).alpha).toBe(0);
    expect(carView(l, { front: CAR_LENGTH * 1.5 }).alpha).toBe(0.5);
  });

  it('never leaves its lane: every car stays on the lane\'s own tiles, both ways, the whole time', () => {
    for (const dir of ['left', 'right'] as const) {
      const l = lane({ x: 4, w: 20, cars: 3, dir });
      let cars = startCars([l]);
      for (let t = 0; t < 60000; t += 16) {
        cars = stepTraffic([l], cars, 16, null);
        for (const c of cars) {
          const v = carView(l, c);
          expect(v.x).toBeGreaterThanOrEqual(l.x * TILE);
          expect(v.x + CAR_LENGTH).toBeLessThanOrEqual((l.x + l.w) * TILE);
        }
      }
    }
  });

  it('a player at the start of a lane holds up only the car coming in there, never the cars at the far end', () => {
    // Medior City's lane east, with the player standing where the road from the village arrives
    const l = lanesOf(world('medior-city')).find((x) => x.name === 'lane-east')!;
    const player = { x: 2, y: l.y };
    let cars = startCars([l]);
    for (let t = 0; t < 120000; t += 16) cars = stepTraffic([l], cars, 16, player);
    for (const c of cars) {
      const v = carView(l, c);
      // a car you can see either drives or waits right in front of the player
      if (v.alpha > 0 && c.waiting) expect(v.x).toBeLessThanOrEqual((player.x + 1) * TILE);
    }
  });

  it('moves the same way both directions: a left lane runs from its right end', () => {
    const r = lane({ dir: 'right' });
    const lft = lane({ dir: 'left' });
    expect(carView(r, { front: CAR_LENGTH }).x).toBe(0);
    expect(carView(lft, { front: CAR_LENGTH }).x).toBe(r.w * TILE - CAR_LENGTH);
  });

  it('stops for the player in front of it, waits, and drives on once the way is clear', () => {
    const l = lane();
    const cars = startCars([l]);
    const v = carView(l, cars[0]!);
    // the player stands on the tile just ahead of the car's nose
    const ahead = { x: Math.floor((v.x + CAR_LENGTH) / TILE) + 1, y: l.y };
    const waited = run([l], cars, 3000, ahead);
    expect(waited[0]!.waiting).toBe(true);
    const nose = carView(l, waited[0]!).x + CAR_LENGTH;
    expect(nose).toBeLessThanOrEqual(ahead.x * TILE); // it never drove into the player's tile
    // the player steps off the lane: it drives on
    const after = run([l], waited, 500, { x: ahead.x, y: l.y + 1 });
    expect(after[0]!.waiting).toBe(false);
    expect(after[0]!.front).toBeGreaterThan(waited[0]!.front);
  });

  it('never drives through a player who walks into it: it waits until they are gone', () => {
    const l = lane();
    const cars = startCars([l]);
    const v = carView(l, cars[0]!);
    const inside = { x: Math.floor(v.x / TILE) + 1, y: l.y };
    const still = run([l], cars, 2000, inside);
    expect(still[0]!.front).toBe(cars[0]!.front);
    expect(still[0]!.waiting).toBe(true);
    // a player on another row is no reason to wait
    expect(run([l], cars, 500, { x: inside.x, y: l.y - 1 })[0]!.front).toBeGreaterThan(cars[0]!.front);
  });

  it('keeps a gap to the car ahead, even when that car waits', () => {
    const l = lane({ w: 24, cars: 3 });
    const cars = startCars([l]);
    // the leading car waits for the player; the others close up but keep their gap
    const lead = cars.reduce((a, b) => (b.front > a.front ? b : a));
    const v = carView(l, lead);
    const player = { x: Math.floor((v.x + CAR_LENGTH) / TILE) + 1, y: l.y };
    const after = run([l], cars, 20000, player);
    const fronts = after.map((c) => c.front).sort((a, b) => a - b);
    for (let i = 1; i < fronts.length; i++) expect(fronts[i]! - fronts[i - 1]!).toBeGreaterThanOrEqual(CAR_LENGTH + CAR_GAP - 1);
    expect(after.every((c) => c.waiting)).toBe(true);
  });

  it('does not jump after a long frame (a tab in the background)', () => {
    const l = lane();
    const cars = startCars([l]);
    const once = stepTraffic([l], cars, 60000, null);
    expect(once[0]!.front - cars[0]!.front).toBeLessThanOrEqual(cars[0]!.speed * 0.1 + 1e-9);
  });

  it('reads only good lanes from a map: a direction, 1 to 4 cars, one row', () => {
    const base = { name: 'l', type: 'lane' as const, x: 0, y: 0, w: 10, h: 1 };
    const w = { objects: [{ ...base, props: { dir: 'right', cars: '2' } }, { ...base, props: { dir: 'up', cars: '1' } }, { ...base, props: { dir: 'left', cars: String(MAX_CARS + 1) } }, { ...base, h: 2, props: { dir: 'left', cars: '1' } }] };
    expect(lanesOf(w).map((l) => [l.dir, l.cars])).toEqual([['right', 2]]);
  });
});
