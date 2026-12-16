// The world as a grid (pure: no Phaser, no DOM). WorldScene renders it; the content validator
// uses the same code to check that every NPC, terminal and door can be reached.

import type { MapObjectType, TiledMap, TiledObject, TiledObjectLayer, TiledTileLayer } from '../content/types';
import { own, setOwn } from '../rules/own';

export const TILE = 16;

export type Facing = 'up' | 'down' | 'left' | 'right';
export const FACINGS: readonly Facing[] = ['down', 'left', 'right', 'up'];
export const STEP: Record<Facing, { dx: number; dy: number }> = {
  up: { dx: 0, dy: -1 },
  down: { dx: 0, dy: 1 },
  left: { dx: -1, dy: 0 },
  right: { dx: 1, dy: 0 },
};
export const OPPOSITE: Record<Facing, Facing> = { up: 'down', down: 'up', left: 'right', right: 'left' };

/** Tiled stores flips in the top bits of a tile id. */
export const GID_MASK = 0x0fffffff;

export interface WorldObject {
  name: string;
  type: MapObjectType;
  /** the tile it stands on; for a sign, the top-left tile of its rectangle */
  x: number;
  y: number;
  /** tiles covered: 1 x 1, except a sign, a parked taxi or a lane, which cover a rectangle of tiles */
  w: number;
  h: number;
  props: Record<string, string>;
}

export interface WorldMap {
  id: string;
  width: number;
  height: number;
  /** 1 where the collision layer blocks the tile */
  solid: Uint8Array;
  /** 1 where a tile of any layer is furniture the player talks across (a counter, a desk, a bar) */
  counter: Uint8Array;
  objects: WorldObject[];
}

export const isFacing = (s: unknown): s is Facing => typeof s === 'string' && (FACINGS as readonly string[]).includes(s);

/** NPC slots: an NPC may stand on these, so they are not free to walk through. */
export const isNpcSlot = (name: string): boolean => /^(npc|cameo)-[0-9]+$|^gate-[a-z0-9-]+$/.test(name);

export function tileLayer(map: TiledMap, name: string): TiledTileLayer | undefined {
  return map.layers.find((l): l is TiledTileLayer => l.type === 'tilelayer' && l.name === name);
}

export function objectLayer(map: TiledMap): TiledObjectLayer | undefined {
  return map.layers.find((l): l is TiledObjectLayer => l.type === 'objectgroup');
}

/** The tile an object stands on: its centre, so points and rectangles both work. */
export function objectTile(o: Pick<TiledObject, 'x' | 'y' | 'width' | 'height'>): { x: number; y: number } {
  return { x: Math.floor((o.x + (o.width ?? 0) / 2) / TILE), y: Math.floor((o.y + (o.height ?? 0) / 2) / TILE) };
}

/** Objects drawn as a rectangle over whole tiles: a sign, a parked taxi (its car), a lane of road. */
const AREAS: ReadonlySet<string> = new Set(['sign', 'cab', 'lane']);

/**
 * The tiles an object covers. A sign is a rectangle over its tiles (a name plate several tiles
 * wide, a rack two high), and so are a parked taxi (its car, two tiles long) and a lane of road;
 * every other object is the one tile under its centre.
 */
export function objectArea(o: Pick<TiledObject, 'type' | 'x' | 'y' | 'width' | 'height'>): { x: number; y: number; w: number; h: number } {
  if (AREAS.has(o.type) && (o.width ?? 0) > 0 && (o.height ?? 0) > 0) {
    const x = Math.floor(o.x / TILE);
    const y = Math.floor(o.y / TILE);
    return { x, y, w: Math.max(1, Math.ceil((o.x + o.width!) / TILE) - x), h: Math.max(1, Math.ceil((o.y + o.height!) / TILE) - y) };
  }
  return { ...objectTile(o), w: 1, h: 1 };
}

/** Does the object cover tile (x, y)? */
export const covers = (o: Pick<WorldObject, 'x' | 'y' | 'w' | 'h'>, x: number, y: number): boolean => x >= o.x && y >= o.y && x < o.x + o.w && y < o.y + o.h;

/** Tile ids (global) whose tile has the bool property `name` set: collides, counter. */
function gidsWith(map: TiledMap, name: string): Set<number> {
  const out = new Set<number>();
  for (const ts of map.tilesets) {
    for (const t of ts.tiles ?? []) {
      if (t.properties.some((p) => p.name === name && p.value === true)) out.add(ts.firstgid + t.id);
    }
  }
  return out;
}

/** Tile ids (global) whose tile has collides: true. */
export const collidingGids = (map: TiledMap): Set<number> => gidsWith(map, 'collides');

/** Tile ids (global) whose tile has counter: true: furniture the player talks across. */
export const counterGids = (map: TiledMap): Set<number> => gidsWith(map, 'counter');

export function readMap(id: string, map: TiledMap): WorldMap {
  const solid = new Uint8Array(map.width * map.height);
  const collides = collidingGids(map);
  const layer = tileLayer(map, 'collision');
  layer?.data.forEach((gid, i) => {
    if (collides.has(gid & GID_MASK)) solid[i] = 1;
  });
  // a counter is furniture on any visible layer, and solid (the player stands in front of it)
  const counter = new Uint8Array(map.width * map.height);
  const counters = counterGids(map);
  for (const l of map.layers) {
    if (l.type !== 'tilelayer' || l.name === 'collision') continue;
    l.data.forEach((gid, i) => {
      if (counters.has(gid & GID_MASK) && solid[i] === 1) counter[i] = 1;
    });
  }
  const objects = (objectLayer(map)?.objects ?? []).map((o) => {
    const props: Record<string, string> = {};
    for (const p of o.properties ?? []) if (typeof p.value === 'string') setOwn(props, p.name, p.value);
    return { name: o.name, type: o.type, ...objectArea(o), props };
  });
  return { id, width: map.width, height: map.height, solid, counter, objects };
}

export const inside = (w: WorldMap, x: number, y: number): boolean => x >= 0 && y >= 0 && x < w.width && y < w.height;

export const isSolid = (w: WorldMap, x: number, y: number): boolean => !inside(w, x, y) || w.solid[y * w.width + x] === 1;

/** Is (x, y) a counter, a desk or a bar: furniture the player talks across? */
export const isCounter = (w: WorldMap, x: number, y: number): boolean => inside(w, x, y) && w.counter[y * w.width + x] === 1;

/** Can the player talk across (x, y)? A counter with nothing on it to use (a laptop's terminal, the shop's till is used instead). */
export const talksAcross = (w: WorldMap, x: number, y: number): boolean => isCounter(w, x, y) && usableAt(w, x, y) === undefined;

/**
 * Talking across a counter (Mark, 30 Nov 2026, #58: "We should be able to speak to people from
 * before the counter, not have to walk behind them"): standing at (x, y) and facing a counter,
 * the tile beyond it, where the person behind the counter stands. Null when the tile ahead is no
 * counter. The shop counter works this way already, through its shop object.
 */
export function acrossCounter(w: WorldMap, x: number, y: number, facing: Facing): { x: number; y: number } | null {
  const a = ahead(x, y, facing);
  return talksAcross(w, a.x, a.y) ? ahead(a.x, a.y, facing) : null;
}

export function objectNamed(w: WorldMap, name: string): WorldObject | undefined {
  return w.objects.find((o) => o.name === name);
}

export function objectsAt(w: WorldMap, x: number, y: number): WorldObject[] {
  return w.objects.filter((o) => covers(o, x, y));
}

/**
 * What using the tile at (x, y) does: a terminal, battle, shop, mirror (wardrobe), meme board, jukebox,
 * taxi stand, parked taxi, study desk, bookcase or magazine table there first, else a sign that
 * covers it. A sign is read only from a solid tile (a plate, a board, a rack), never from a floor
 * or a door you could step on.
 */
/** Objects that do something when used; a sign is read only when nothing of these is on the tile. */
const USED: ReadonlySet<string> = new Set(['terminal', 'battle', 'shop', 'wardrobe', 'board', 'jukebox', 'taxi', 'study', 'bookcase', 'magazines', 'arcade', 'ctf', 'cab']);

export function usableAt(w: WorldMap, x: number, y: number): WorldObject | undefined {
  const here = objectsAt(w, x, y);
  return here.find((o) => USED.has(o.type)) ?? (isSolid(w, x, y) ? here.find((o) => o.type === 'sign') : undefined);
}

/** The rack sign around a terminal, if it stands in a server rack (DESIGN.md, Racks and hosts). */
export function rackOf(w: WorldMap, o: Pick<WorldObject, 'x' | 'y'>): WorldObject | undefined {
  return w.objects.find((s) => s.type === 'sign' && own(s.props, 'rack') !== undefined && covers(s, o.x, o.y));
}

export function ahead(x: number, y: number, facing: Facing): { x: number; y: number } {
  return { x: x + STEP[facing].dx, y: y + STEP[facing].dy };
}

/** Can the player step onto (x, y)? `occupied` holds "x,y" keys of tiles where someone stands. */
export function canEnter(w: WorldMap, x: number, y: number, occupied: ReadonlySet<string> = new Set()): boolean {
  return !isSolid(w, x, y) && !occupied.has(`${x},${y}`);
}

/** Tiles reachable on foot from the starts, as a 0/1 grid. */
export function reachable(w: WorldMap, starts: readonly { x: number; y: number }[], occupied: ReadonlySet<string> = new Set()): Uint8Array {
  const seen = new Uint8Array(w.width * w.height);
  const queue: [number, number][] = [];
  for (const s of starts) {
    if (inside(w, s.x, s.y) && !seen[s.y * w.width + s.x]) {
      seen[s.y * w.width + s.x] = 1;
      queue.push([s.x, s.y]);
    }
  }
  while (queue.length > 0) {
    const [x, y] = queue.shift()!;
    for (const f of FACINGS) {
      const n = ahead(x, y, f);
      if (canEnter(w, n.x, n.y, occupied) && !seen[n.y * w.width + n.x]) {
        seen[n.y * w.width + n.x] = 1;
        queue.push([n.x, n.y]);
      }
    }
  }
  return seen;
}

/** Facing from a property value, or the fallback. */
export function facingOf(props: Record<string, string>, fallback: Facing = 'down'): Facing {
  const f = own(props, 'facing');
  return isFacing(f) ? f : fallback;
}

const key = (x: number, y: number): string => `${x},${y}`;

/** Door tiles of a map, as "x,y" keys: a walk only steps on one when it is the goal. */
export function doorTiles(w: WorldMap): Set<string> {
  return new Set(w.objects.filter((o) => o.type === 'door').map((o) => key(o.x, o.y)));
}

/**
 * Gate doors that are still shut, as "x,y" keys: a door with a `town` property is the road to that
 * town and stays closed (a wall, for walking and for tap paths) until `open(town)` says the road
 * is open, which is when its gate battle has been won (core/game.ts townOpen). A door with a
 * `release` property (the trail to a map behind a release flag that is on; tools/content/load.ts)
 * is open, unless `locked` says a preview's password still keeps it shut (src/core/previewgate.ts);
 * one with `barrier: none` (a way with no barrier, Loopback Lane's) is always open.
 */
export function closedGates(w: WorldMap, open: (town: string) => boolean, locked = false): Set<string> {
  const out = new Set<string>();
  for (const o of w.objects) {
    if (o.type !== 'door') continue;
    const town = own(o.props, 'town');
    // a release door with barrier: none (tools/content/load.ts) has no barrier for a password to keep shut
    if ((town !== undefined && !open(town)) || (locked && own(o.props, 'release') !== undefined && own(o.props, 'barrier') !== 'none')) out.add(key(o.x, o.y));
  }
  return out;
}

/** The spawn point where the new-game intro wakes the player (core/intro.ts HOME_START): a second start. */
export const HOME_START_POINT = 'home-start';

/**
 * The maps the player can reach: from the map with `player-start` (and the home with `home-start`), through every door except
 * shut gates, and by taxi (core/taxi.ts) to every other taxi stand whose town is open, the same
 * rule as the road. A save that stands on a map outside this set (hand-edited, or from a newer
 * game) is put back at the start, so no save skips a gate, on foot or by taxi. `shut` closes more doors (a fight
 * from the address keeps the preview's barrier shut that way: src/core/battlelink.ts beforeBarrier).
 */
export function openMaps(worlds: readonly WorldMap[], open: (town: string) => boolean, shut: (w: WorldMap, o: WorldObject) => boolean = () => false): Set<string> {
  // the map with player-start, and the player's home where the new-game intro wakes them (home-start,
  // only in a build with the release flag newGameIntro; its stairs and front door lead on from there)
  const starts = worlds.filter((w) => w.objects.some((o) => o.name === 'player-start' || o.name === HOME_START_POINT));
  const seen = new Set<string>(starts.map((w) => w.id));
  const queue = [...starts];
  // a stand's line (core/taxi.ts): Ctrl+Cab without one; a ride stays on its line
  const lineOf = (o: WorldObject) => own(o.props, 'line') ?? 'taxi';
  const stands = worlds.flatMap((w) => w.objects.filter((o) => o.type === 'taxi' && own(o.props, 'town') !== undefined).map((o) => ({ map: w.id, town: own(o.props, 'town')!, line: lineOf(o) })));
  const visit = (id: string | undefined) => {
    const next = id !== undefined && !seen.has(id) ? worlds.find((x) => x.id === id) : undefined;
    if (next) {
      seen.add(next.id);
      queue.push(next);
    }
  };
  while (queue.length > 0) {
    const w = queue.shift()!;
    const gates = closedGates(w, open);
    for (const o of w.objects) {
      if (o.type === 'door' && !gates.has(key(o.x, o.y)) && !shut(w, o)) visit(own(o.props, 'to_map'));
      // a taxi stand: a ride to every other stand whose town is open, from a town that is open
      const here = o.type === 'taxi' ? own(o.props, 'town') : undefined;
      if (here !== undefined && open(here)) for (const s of stands) if (s.map !== w.id && s.line === lineOf(o) && open(s.town)) visit(s.map);
    }
  }
  return seen;
}

/**
 * The shortest walk from one tile to another (tap to walk): the steps to take, [] when already
 * there, null when it cannot be reached. Breadth-first over the four directions, so it is
 * deterministic. Tiles in `occupied` (NPCs) never take a step; tiles in `avoid` (doors) only
 * when they are the goal, so a walk never leaves the map by accident.
 */
export function findPath(
  w: WorldMap,
  from: { x: number; y: number },
  to: { x: number; y: number },
  occupied: ReadonlySet<string> = new Set(),
  avoid: ReadonlySet<string> = new Set(),
): Facing[] | null {
  if (from.x === to.x && from.y === to.y) return [];
  if (!canEnter(w, to.x, to.y, occupied)) return null;
  const prev = new Map<string, { from: string; dir: Facing }>();
  const start = key(from.x, from.y);
  const goal = key(to.x, to.y);
  const seen = new Set([start]);
  const queue: [number, number][] = [[from.x, from.y]];
  while (queue.length > 0) {
    const [x, y] = queue.shift()!;
    for (const f of FACINGS) {
      const n = ahead(x, y, f);
      const k = key(n.x, n.y);
      if (seen.has(k) || !canEnter(w, n.x, n.y, occupied) || (avoid.has(k) && k !== goal)) continue;
      seen.add(k);
      prev.set(k, { from: key(x, y), dir: f });
      if (k === goal) {
        const steps: Facing[] = [];
        for (let at = goal; at !== start; ) {
          const p = prev.get(at)!;
          steps.push(p.dir);
          at = p.from;
        }
        return steps.reverse();
      }
      queue.push([n.x, n.y]);
    }
  }
  return null;
}

/**
 * How to walk up to a tile and face it (tap an NPC, a terminal or the shop counter): the
 * shortest walk to a free neighbour, and the facing that looks at the target from there. Null
 * when no neighbour can be reached.
 */
export function approach(
  w: WorldMap,
  from: { x: number; y: number },
  target: { x: number; y: number },
  occupied: ReadonlySet<string> = new Set(),
  avoid: ReadonlySet<string> = new Set(),
): { path: Facing[]; facing: Facing } | null {
  let best: { path: Facing[]; facing: Facing } | null = null;
  for (const facing of FACINGS) {
    // stand one step back from the target, looking towards it
    const spot = { x: target.x - STEP[facing].dx, y: target.y - STEP[facing].dy };
    if (avoid.has(key(spot.x, spot.y))) continue;
    const path = findPath(w, from, spot, occupied, avoid);
    if (path && (!best || path.length < best.path.length)) best = { path, facing };
  }
  return best;
}

/**
 * How to walk up to a person and face them (tap an NPC): next to them, or in front of the counter,
 * desk or bar they stand behind (acrossCounter), whichever walk is shorter. Null when neither can
 * be reached.
 */
export function approachNpc(
  w: WorldMap,
  from: { x: number; y: number },
  target: { x: number; y: number },
  occupied: ReadonlySet<string> = new Set(),
  avoid: ReadonlySet<string> = new Set(),
): { path: Facing[]; facing: Facing } | null {
  let best = approach(w, from, target, occupied, avoid);
  for (const facing of FACINGS) {
    const { dx, dy } = STEP[facing];
    if (!talksAcross(w, target.x - dx, target.y - dy)) continue;
    const spot = { x: target.x - 2 * dx, y: target.y - 2 * dy };
    if (avoid.has(key(spot.x, spot.y))) continue;
    const path = findPath(w, from, spot, occupied, avoid);
    if (path && (!best || path.length < best.path.length)) best = { path, facing };
  }
  return best;
}

/**
 * How to walk up to a sign and face it (tap a name plate, a board or a rack): the shortest
 * approach to any solid tile it covers, since a sign is read from a solid tile (usableAt).
 */
export function approachArea(
  w: WorldMap,
  from: { x: number; y: number },
  o: Pick<WorldObject, 'x' | 'y' | 'w' | 'h'>,
  occupied: ReadonlySet<string> = new Set(),
  avoid: ReadonlySet<string> = new Set(),
): { path: Facing[]; facing: Facing } | null {
  // read it where using the tile reads this sign; a rack whose only face is its machine's
  // terminal (the terminal's header names the rack) is approached at that terminal instead
  const tiles: { x: number; y: number }[] = [];
  for (let y = o.y; y < o.y + o.h; y++) for (let x = o.x; x < o.x + o.w; x++) if (isSolid(w, x, y)) tiles.push({ x, y });
  const reads = tiles.filter((t) => usableAt(w, t.x, t.y)?.type === 'sign');
  const r = readableFrom(w, from, o, reads, occupied, avoid);
  return r ?? readableFrom(w, from, o, tiles, occupied, avoid);
}

function readableFrom(
  w: WorldMap,
  from: { x: number; y: number },
  o: Pick<WorldObject, 'x' | 'y' | 'w' | 'h'>,
  tiles: readonly { x: number; y: number }[],
  occupied: ReadonlySet<string>,
  avoid: ReadonlySet<string>,
): { path: Facing[]; facing: Facing } | null {
  let best: { path: Facing[]; facing: Facing } | null = null;
  for (const { x, y } of tiles) {
    const a = approach(w, from, { x, y }, occupied, avoid);
    // standing on a tile of the sign itself (a door under a name plate) does not count
    const end = a && a.path.reduce((p, f) => ahead(p.x, p.y, f), { x: from.x, y: from.y });
    if (a && end && !covers(o, end.x, end.y) && (!best || a.path.length < best.path.length)) best = a;
  }
  return best;
}

/** The spawn point preview-<flag> and its map, for a preview build's new game (src/core/flags.ts PREVIEW). */
export function previewPoint(maps: readonly { id: string; map: TiledMap }[], flag: string): { map: string; point: string } | null {
  return spawnPoint(maps, `preview-${flag}`);
}

/** The map with the spawn point `point`, or null: `preview-gate`, where a preview with a password starts. */
export function spawnPoint(maps: readonly { id: string; map: TiledMap }[], point: string): { map: string; point: string } | null {
  for (const m of maps) if (readMap(m.id, m.map).objects.some((o) => o.type === 'spawn' && o.name === point)) return { map: m.id, point };
  return null;
}
