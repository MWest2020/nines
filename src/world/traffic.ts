// Ambient traffic (DESIGN.md, A livelier world). Pure: no Phaser, no DOM. A map may have lanes,
// objects of type `lane`: one row of road tiles, a direction (`dir: left | right`) and a number of
// cars (`cars`, 1 to 4). Cars drive along their lane, fade in over its first two tiles and out over
// its last two, and come back in at the start once the start is clear. A car never leaves its lane,
// so it never touches a tile the validator did not check. They are decoration: nobody is ever
// blocked by one. A car stops for the player instead (it waits while the player stands in front of
// it or in its way), and keeps a small gap to the car ahead on the lane. The validator keeps lanes
// off solid tiles, doors and NPC slots, so only the player can stand in a car's way.
//
// WorldScene draws the cars and calls stepTraffic every frame; with reduced motion it draws none.

import { own } from '../rules/own';
import { TILE, type WorldMap } from './grid';

/** A car is two tiles long (assets/sprites/cars.png, 32 x 16). */
export const CAR_LENGTH = 2 * TILE;
/** The gap a car keeps to the car ahead and to the player, in pixels. */
export const CAR_GAP = 6;
/** Pixels per second: the slowest and fastest car (the player walks 64). */
export const CAR_SPEED = { min: 22, max: 38 } as const;
/** A frame longer than this (a tab in the background) moves the cars no further. */
const MAX_STEP_MS = 100;
/** Car looks in the sheet: five colours and Ctrl+Cab on a fare (tools/art/draw-art.mjs CARS). */
export const CAR_LOOKS = 6;
export const MAX_CARS = 4;
/** A lane is at least this many tiles, plus three per car (room to fade in and out, and a gap). */
export const LANE_BASE = 6;

export interface Lane {
  name: string;
  /** the lane's first tile (left end) and its length in tiles; one row high */
  x: number;
  y: number;
  w: number;
  dir: 'left' | 'right';
  cars: number;
}

export interface Car {
  lane: number;
  /** how far the car's front has come from the lane's entry edge, in pixels: CAR_LENGTH (just in)
   *  to the lane's length (at the far end, faded out, waiting to come back in at the start) */
  front: number;
  /** pixels per second */
  speed: number;
  /** which look (frame of the car sheet) */
  look: number;
  /** waiting for the player or the car ahead */
  waiting: boolean;
}

/** The lanes on a map, in map order. A lane with a bad dir or cars is left out (the validator says why). */
export function lanesOf(w: Pick<WorldMap, 'objects'>): Lane[] {
  return w.objects.flatMap((o) => {
    if (o.type !== 'lane' || o.h !== 1) return [];
    const dir = own(o.props, 'dir');
    const cars = Number(own(o.props, 'cars') ?? '1');
    if ((dir !== 'left' && dir !== 'right') || !Number.isInteger(cars) || cars < 1 || cars > MAX_CARS) return [];
    return [{ name: o.name, x: o.x, y: o.y, w: o.w, dir, cars }];
  });
}

/** The lane's length in pixels: a car's front runs from CAR_LENGTH to here. */
export const laneLength = (lane: Pick<Lane, 'w'>): number => lane.w * TILE;

/** A small deterministic hash, so a map always starts with the same cars. */
function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** The cars at the start: spread evenly along each lane, fully on it, each with its own speed and look. */
export function startCars(lanes: readonly Lane[]): Car[] {
  return lanes.flatMap((lane, i) => {
    // fully visible: past the fade-in at the start, before the fade-out at the end
    const room = laneLength(lane) - 3 * CAR_LENGTH;
    return Array.from({ length: lane.cars }, (_, k) => {
      const h = hash(`${lane.name}:${k}`);
      return {
        lane: i,
        front: 2 * CAR_LENGTH + Math.floor((room * (k + 0.5)) / lane.cars),
        speed: CAR_SPEED.min + (h % (CAR_SPEED.max - CAR_SPEED.min + 1)),
        look: (h >>> 8) % CAR_LOOKS,
        waiting: false,
      };
    });
  });
}

/** Where a car is drawn: its left edge and top in world pixels, mirrored when it drives left, and how opaque. */
export function carView(lane: Lane, car: Pick<Car, 'front'>): { x: number; y: number; flip: boolean; alpha: number } {
  const len = laneLength(lane);
  const x = lane.dir === 'right' ? lane.x * TILE + car.front - CAR_LENGTH : lane.x * TILE + len - car.front;
  // fades in over its own length as it comes in at the start, and out over the last stretch
  const alpha = Math.max(0, Math.min(1, (car.front - CAR_LENGTH) / CAR_LENGTH, (len - car.front) / CAR_LENGTH));
  return { x, y: lane.y * TILE, flip: lane.dir === 'left', alpha };
}

/** A car at the far end of its lane: faded out, waiting to come back in at the start. */
export const gone = (lane: Lane, car: Pick<Car, 'front'>): boolean => car.front >= laneLength(lane);

/** The span a car covers on its row, in world pixels [from, to), and the stretch just ahead of it. */
function span(lane: Lane, front: number): { from: number; to: number; ahead: [number, number] } {
  const { x } = carView(lane, { front });
  return lane.dir === 'right' ? { from: x, to: x + CAR_LENGTH, ahead: [x + CAR_LENGTH, x + CAR_LENGTH + CAR_GAP] } : { from: x, to: x + CAR_LENGTH, ahead: [x - CAR_GAP, x] };
}

/** Does the player's tile overlap the car or the gap ahead of it? */
function playerInWay(lane: Lane, front: number, player: { x: number; y: number } | null): boolean {
  if (!player || player.y !== lane.y) return false;
  const s = span(lane, front);
  const from = Math.min(s.from, s.ahead[0]);
  const to = Math.max(s.to, s.ahead[1]);
  const px = player.x * TILE;
  return px < to && px + TILE > from;
}

/**
 * Move the cars on by `ms` milliseconds. A car waits while the player stands in it or in the gap
 * ahead of it (so it stops for them and never drives through them), and closes up no nearer than
 * a gap to the car ahead on the lane (never counting round the end: a car just back at the start
 * holds up nobody at the far end). At the far end it fades out and comes back in at the start
 * once nothing is there, the player included.
 */
export function stepTraffic(lanes: readonly Lane[], cars: readonly Car[], ms: number, player: { x: number; y: number } | null): Car[] {
  const dt = Math.max(0, Math.min(ms, MAX_STEP_MS)) / 1000;
  const out = [...cars];
  out.forEach((car, i) => {
    const lane = lanes[car.lane];
    if (!lane) return;
    const len = laneLength(lane);
    const others = out.filter((o, j) => j !== i && o.lane === car.lane && !gone(lane, o));
    if (gone(lane, car)) {
      // back in at the start when the start is clear: no car there, the player not in the way
      const clear = others.every((o) => o.front - CAR_LENGTH >= CAR_LENGTH + CAR_GAP) && !playerInWay(lane, CAR_LENGTH, player);
      out[i] = clear ? { ...car, front: CAR_LENGTH, waiting: false } : { ...car, waiting: true };
      return;
    }
    // how far it may go: its speed, up to the lane's end, and no nearer than a gap to the car ahead
    const ahead = Math.min(...others.filter((o) => o.front > car.front).map((o) => o.front - CAR_LENGTH - CAR_GAP), len);
    const next = Math.max(car.front, Math.min(car.front + car.speed * dt, ahead));
    if (playerInWay(lane, car.front, player) || playerInWay(lane, next, player)) {
      out[i] = { ...car, waiting: true };
      return;
    }
    out[i] = { ...car, front: next, waiting: next === car.front };
  });
  return out;
}
