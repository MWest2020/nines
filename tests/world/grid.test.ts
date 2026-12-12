// The world grid on the real maps: where the player starts, what blocks, what doors do.

import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  acrossCounter,
  ahead,
  approach,
  approachNpc,
  approachArea,
  canEnter,
  covers,
  closedGates,
  doorTiles,
  type Facing,
  facingOf,
  findPath,
  isCounter,
  isNpcSlot,
  isSolid,
  objectArea,
  objectNamed,
  objectsAt,
  objectTile,
  openMaps,
  rackOf,
  readMap,
  reachable,
  usableAt,
  type WorldMap,
} from '../../src/world/grid';
import { DOOR_TILES, dutchTiles, signGids } from '../../src/world/signs';
import { content, ROOT } from '../helpers';

const world = (id: string): WorldMap => {
  const m = content().maps.find((x) => x.id === id);
  if (!m) throw new Error(`no map ${id}`);
  return readMap(id, m.map);
};

describe('the world grid', () => {
  it('the maps are in the bundle at the sizes DESIGN.md gives', () => {
    expect(content().maps.map((m) => m.id).sort()).toEqual([
      'byte-bakery',
      'cafe-localhost',
      'career-office',
      'conflictmarker',
      'datacenter-mx',
      'exit-0-arcade',
      'grachtgarant-lobby',
      'hackerspace',
      // the player's home and its street (the new-game intro, release flag newGameIntro, on since 12 Dec 2026)
      'home-downstairs',
      'home-upstairs',
      'homelab-store',
      'junior-village',
      'kernel-koffie',
      'kraakwijk',
      'lane-harm',
      'lane-rik',
      'library',
      'lighthouse',
      'loopback-lane',
      'medior-city',
      'prompt-tower',
      'rackwerf-office',
      'senior-metropolis',
      'server-room',
      'soc-uilenwacht',
      'stuiverstroom-office',
      'the-stack',
      'village-office',
    ]);
    const v = world('junior-village');
    const r = world('server-room');
    expect([v.width, v.height]).toEqual([40, 37]);
    expect([world('library').width, world('library').height]).toEqual([15, 10]);
    expect([r.width, r.height]).toEqual([15, 10]);
    expect([world('medior-city').width, world('medior-city').height]).toEqual([44, 34]);
    expect([world('kraakwijk').width, world('kraakwijk').height]).toEqual([32, 24]);
    expect([world('the-stack').width, world('the-stack').height]).toEqual([20, 12]);
    expect([world('cafe-localhost').width, world('cafe-localhost').height]).toEqual([15, 10]);
    expect([world('senior-metropolis').width, world('senior-metropolis').height]).toEqual([52, 40]);
    expect([world('datacenter-mx').width, world('datacenter-mx').height]).toEqual([20, 14]);
    for (const id of ['stuiverstroom-office', 'rackwerf-office', 'soc-uilenwacht', 'kernel-koffie', 'conflictmarker', 'exit-0-arcade']) expect([world(id).width, world(id).height], id).toEqual([15, 10]);
  });

  it('the player starts on open ground in Junior Village, facing down', () => {
    const v = world('junior-village');
    const start = objectNamed(v, 'player-start')!;
    expect(isSolid(v, start.x, start.y)).toBe(false);
    expect(facingOf(start.props)).toBe('down');
  });

  it('walls, buildings and the map edge block; NPCs block the tile they stand on', () => {
    const v = world('junior-village');
    expect(isSolid(v, -1, 5)).toBe(true);
    expect(isSolid(v, 40, 5)).toBe(true);
    expect(isSolid(v, 0, 0)).toBe(true); // the woods
    expect(isSolid(v, 5, 8)).toBe(true); // the data centre's roof
    const femke = objectNamed(v, 'npc-1')!;
    expect(canEnter(v, femke.x, femke.y)).toBe(true);
    expect(canEnter(v, femke.x, femke.y, new Set([`${femke.x},${femke.y}`]))).toBe(false);
  });

  it('the data centre door leads into the server room and back out', () => {
    const v = world('junior-village');
    const r = world('server-room');
    const door = objectNamed(v, 'server-room-door')!;
    expect(door.type).toBe('door');
    expect(door.props).toMatchObject({ to_map: 'server-room', to_point: 'entrance' });
    const entrance = objectNamed(r, 'entrance')!;
    const exit = objectNamed(r, 'exit')!;
    expect(exit.props).toMatchObject({ to_map: 'junior-village', to_point: 'server-room-exit' });
    // arriving never lands on a door, so a door cannot bounce the player straight back
    expect(objectsAt(r, entrance.x, entrance.y).some((o) => o.type === 'door')).toBe(false);
    const back = objectNamed(v, 'server-room-exit')!;
    expect(objectsAt(v, back.x, back.y).some((o) => o.type === 'door')).toBe(false);
    // walking down from the entrance reaches the exit mat
    expect(ahead(entrance.x, entrance.y, 'down')).toEqual({ x: exit.x, y: exit.y });
  });

  it('the server room racks are terminals: the server-room quests\' (the Kubernetes jump host too) and two spare cameo racks, reachable from the entrance', () => {
    const r = world('server-room');
    const racks = r.objects.filter((o) => o.type === 'terminal').map((o) => o.name).sort();
    expect(racks).toEqual(['cameo-rack-1', 'cameo-rack-2', 'rack-app-01', 'rack-bakery-01', 'rack-bank-01', 'rack-k8s-01', 'rack-web-01']);
    // more quests may start here (a cameo claims a spare rack), but not on a machine that is not there
    const starts = content().quests.filter((q) => q.quest.start.map === 'server-room').map((q) => q.quest.start.object);
    expect(starts).toEqual(expect.arrayContaining(['rack-app-01', 'rack-bakery-01', 'rack-bank-01', 'rack-k8s-01', 'rack-web-01']));
    for (const s of starts) expect(racks).toContain(s);
    const seen = reachable(r, [objectNamed(r, 'entrance')!]);
    for (const name of racks) {
      const o = objectNamed(r, name)!;
      expect(isSolid(r, o.x, o.y)).toBe(true); // a rack is furniture: you face it, you do not stand on it
      expect(seen[(o.y + 1) * r.width + o.x], `${name} from below`).toBe(1);
    }
  });

  it('every content NPC stands on a spawn slot of its map', () => {
    // NPCs on a planned map (roadmap.yaml names it, content/maps has no file yet) wait for it
    const built = new Set(content().maps.map((m) => m.id));
    const all = [...content().npcs, ...content().quests.flatMap((q) => (q.npc ? [q.npc] : []))];
    const npcs = all.filter((n) => built.has(n.spawn.map));
    // at least these; a guest cameo adds its own
    expect(npcs.map((n) => n.id)).toEqual(expect.arrayContaining(['bas', 'daan', 'femke', 'ingrid', 'ravi']));
    const planned = new Set(content().roadmap.towns.flatMap((t) => (t.map ? [t.map] : [])));
    for (const n of all) if (!built.has(n.spawn.map)) expect(planned.has(n.spawn.map), n.id).toBe(true);
    for (const n of npcs) {
      const slot = objectNamed(world(n.spawn.map), n.spawn.slot);
      expect(slot?.type, n.id).toBe('spawn');
      expect(isNpcSlot(n.spawn.slot), n.id).toBe(true);
    }
  });

  it('object tiles come from the object centre, for points and rectangles', () => {
    expect(objectTile({ x: 24, y: 40 })).toEqual({ x: 1, y: 2 });
    expect(objectTile({ x: 16, y: 32, width: 16, height: 16 })).toEqual({ x: 1, y: 2 });
  });
});

/** Walk a path step by step, checking every tile on the way can be entered. */
function walk(w: WorldMap, from: { x: number; y: number }, steps: readonly Facing[], occupied = new Set<string>()): { x: number; y: number } {
  let at = from;
  for (const f of steps) {
    at = ahead(at.x, at.y, f);
    expect(canEnter(w, at.x, at.y, occupied), `step onto ${at.x},${at.y}`).toBe(true);
  }
  return at;
}

describe('tap to walk: paths on the grid', () => {
  it('finds the shortest walk between two open tiles, and [] for no walk at all', () => {
    const r = world('server-room');
    const entrance = objectNamed(r, 'entrance')!;
    expect(findPath(r, entrance, entrance)).toEqual([]);
    const goal = { x: entrance.x, y: entrance.y - 3 };
    const path = findPath(r, entrance, goal)!;
    expect(path).toEqual(['up', 'up', 'up']);
    expect(walk(r, entrance, path)).toEqual(goal);
  });

  it('refuses a solid goal, an occupied goal and a goal that cannot be reached', () => {
    const v = world('junior-village');
    const start = objectNamed(v, 'player-start')!;
    expect(findPath(v, start, { x: 0, y: 0 })).toBeNull(); // the woods
    const femke = objectNamed(v, 'npc-1')!;
    expect(findPath(v, start, femke, new Set([`${femke.x},${femke.y}`]))).toBeNull();
    expect(findPath(v, start, { x: -1, y: 3 })).toBeNull();
  });

  it('walks around NPCs and never through a door unless the door is the goal', () => {
    const v = world('junior-village');
    const start = objectNamed(v, 'player-start')!;
    const door = objectNamed(v, 'server-room-door')!;
    const doors = doorTiles(v);
    expect(doors.has(`${door.x},${door.y}`)).toBe(true);
    const occupied = new Set(['npc-1', 'npc-2', 'npc-3', 'npc-4'].map((n) => objectNamed(v, n)!).map((o) => `${o.x},${o.y}`));
    const toDoor = findPath(v, start, door, occupied, doors)!;
    expect(walk(v, start, toDoor, occupied)).toEqual({ x: door.x, y: door.y });
    // a walk past the door to the tile just outside it does not step on the door
    const exit = objectNamed(v, 'server-room-exit')!;
    const toExit = findPath(v, start, exit, occupied, doors)!;
    let at = { x: start.x, y: start.y };
    for (const f of toExit) {
      at = ahead(at.x, at.y, f);
      expect(doors.has(`${at.x},${at.y}`)).toBe(false);
    }
    expect(at).toEqual({ x: exit.x, y: exit.y });
  });

  it('walks up to a terminal, an NPC and the shop counter and faces it', () => {
    const v = world('junior-village');
    const start = objectNamed(v, 'player-start')!;
    const doors = doorTiles(v);
    const occupied = new Set(['npc-1', 'npc-2', 'npc-3', 'npc-4'].map((n) => objectNamed(v, n)!).map((o) => `${o.x},${o.y}`));
    for (const name of ['ravi-laptop', 'npc-1']) {
      const target = objectNamed(v, name)!;
      const a = approach(v, start, target, occupied, doors);
      expect(a, name).not.toBeNull();
      const at = walk(v, start, a!.path, occupied);
      expect(ahead(at.x, at.y, a!.facing), name).toEqual({ x: target.x, y: target.y });
    }
    // standing next to it already: no steps, only the facing
    const r = world('server-room');
    const rack = objectNamed(r, 'rack-web-01')!;
    expect(approach(r, { x: rack.x, y: rack.y + 1 }, rack)).toEqual({ path: [], facing: 'up' });
    // the shop counter is inside the Homelab Store
    const store = world('homelab-store');
    const counter = objectNamed(store, 'counter')!;
    const inside = objectNamed(store, 'entrance')!;
    const c = approach(store, inside, counter)!;
    const by = walk(store, inside, c.path);
    expect(ahead(by.x, by.y, c.facing)).toEqual({ x: counter.x, y: counter.y });
  });

  it('walks up to a name plate and reads it from the street, never from its door', () => {
    const v = world('junior-village');
    const plate = objectNamed(v, 'sign-office')!;
    expect([plate.type, plate.w, plate.h]).toEqual(['sign', 3, 2]);
    const start = objectNamed(v, 'player-start')!;
    const a = approachArea(v, start, plate, new Set(), doorTiles(v))!;
    const at = walk(v, start, a.path);
    const faced = ahead(at.x, at.y, a.facing);
    expect(covers(plate, faced.x, faced.y)).toBe(true);
    expect(usableAt(v, faced.x, faced.y)?.name).toBe('sign-office');
    // the office's door lies under the plate, but a door is walked through, not read
    const door = objectNamed(v, 'office-door-1')!;
    expect(covers(plate, door.x, door.y)).toBe(true);
    expect(usableAt(v, door.x, door.y)).toBeUndefined();
  });
});

describe('signs, doors and racks', () => {
  it('a sign is a rectangle of tiles; every other object one tile', () => {
    expect(objectArea({ type: 'sign', x: 80, y: 176, width: 80, height: 32 })).toEqual({ x: 5, y: 11, w: 5, h: 2 });
    expect(objectArea({ type: 'door', x: 120, y: 200, width: 0, height: 0 })).toEqual({ x: 7, y: 12, w: 1, h: 1 });
  });

  it('a terminal in a rack opens its host; a rack without one reads its label', () => {
    const r = world('server-room');
    const web = objectNamed(r, 'rack-web-01')!;
    expect(usableAt(r, web.x, web.y)?.name).toBe('rack-web-01');
    const rack = rackOf(r, web)!;
    expect([rack.props.rack, rack.props.hosts, web.props.host]).toEqual(['JV-A3', 'web-01', 'web-01']);
    // A1 holds no quest's machine: using it reads the rack's label
    const a1 = objectNamed(r, 'rack-jv-a1')!;
    expect(usableAt(r, a1.x, a1.y + 1)?.props.hosts).toBe('db-01, db-02');
    expect(rackOf(r, { x: 7, y: 4 })).toBeUndefined();
  });

  it('every interior door leads back out in front of the door that led in', () => {
    const worlds = content().maps.map((m) => readMap(m.id, m.map));
    for (const w of worlds) {
      for (const d of w.objects.filter((o) => o.type === 'door' && !o.props.town)) {
        const there = worlds.find((x) => x.id === d.props.to_map)!;
        const back = there.objects.filter((o) => o.type === 'door' && o.props.to_map === w.id);
        const spots = back.map((o) => objectNamed(w, o.props.to_point!)!);
        expect(spots.some((s) => Math.abs(s.x - d.x) <= 2 && Math.abs(s.y - d.y) <= 2), `${w.id}/${d.name}`).toBe(true);
      }
    }
  });

  it('the doors smoke test walks through the same door tiles the validator knows', () => {
    const py = readFileSync(join(ROOT, 'tests', 'e2e', 'doors_smoke.py'), 'utf8');
    const table = py.slice(py.indexOf('DOOR_TILES = {'), py.indexOf('}\n', py.indexOf('DOOR_TILES = {')) + 1);
    const fromPy = Object.fromEntries([...table.matchAll(/"([^"]+)": \{([\d, ]+)\}/g)].map((m) => [m[1]!, m[2]!.split(',').map((n) => Number(n.trim()))]));
    expect(fromPy).toEqual(Object.fromEntries(Object.entries(DOOR_TILES).map(([k, v]) => [k, [...v]])));
  });

  it('the Dutch name plates are the English ones swapped tile for tile', () => {
    const v = content().maps.find((m) => m.id === 'junior-village')!.map;
    const nl = dutchTiles(v);
    const props = v.layers.find((l) => l.name === 'props')! as { data: number[] };
    const plates = props.data.filter((g) => nl.has(g));
    expect(plates.length).toBe(5 + 3 + 5 + 4 + 4); // Server room, Office, Homelab Store, Localhost (the café), Library
    expect(new Set(plates.map((g) => nl.get(g))).size).toBe(plates.length);
    expect(signGids(v).has(plates[0]!)).toBe(true);
  });
});

describe('own art', () => {
  it('the committed PNGs are what tools/art/draw-art.mjs draws', () => {
    expect(() => execFileSync(process.execPath, [join(ROOT, 'tools', 'art', 'draw-art.mjs'), '--check'], { stdio: 'pipe' })).not.toThrow();
  });
});

describe('the gate to Medior City', () => {
  const allWorlds = () => content().maps.map((m) => readMap(m.id, m.map));
  it('is two doors on the village road, shut until the road to Medior City is open', () => {
    const w = world('junior-village');
    const gates = w.objects.filter((o) => o.type === 'door' && o.props.town === 'medior');
    expect(gates.map((g) => [g.name, g.x, g.y, g.props.to_map])).toEqual([
      ['road-to-medior-1', 39, 14, 'medior-city'],
      ['road-to-medior-2', 39, 15, 'medior-city'],
    ]);
    expect([...closedGates(w, () => false)].sort()).toEqual(['39,14', '39,15']);
    expect(closedGates(w, () => true).size).toBe(0);
    // shut: no walk reaches the road east, and no step onto it
    const occupied = new Set([...closedGates(w, () => false)]);
    expect(findPath(w, objectNamed(w, 'player-start')!, { x: 39, y: 15 }, occupied, doorTiles(w))).toBeNull();
    expect(canEnter(w, 39, 14, occupied)).toBe(false);
    // the rest of the road is a wall: the gate is the only way east
    for (const y of [13, 16]) expect(isSolid(w, 39, y)).toBe(true);
    // open: a walk from the start reaches the gate door
    expect(findPath(w, objectNamed(w, 'player-start')!, { x: 39, y: 15 }, new Set(), doorTiles(w))).not.toBeNull();
  });
  // Junior Village with its buildings, and the player's home on Loopback Lane next to it (the new-game intro)
  const JUNIOR_REACH = ['cafe-localhost', 'home-downstairs', 'home-upstairs', 'homelab-store', 'junior-village', 'lane-harm', 'lane-rik', 'library', 'loopback-lane', 'server-room', 'village-office'];
  it('keeps Medior City and its interior out of reach while shut, and lets a save back in once open', () => {
    expect([...openMaps(allWorlds(), () => false)].sort()).toEqual(JUNIOR_REACH);
    // Junior Village is open (it has no gate), Medior City not, and so neither is anything after it
    // (core/game.ts townOpen follows the road): neither the road nor the taxi goes there
    expect([...openMaps(allWorlds(), (t) => t === 'junior')].sort()).toEqual(JUNIOR_REACH);
    // and the way back from Senior Metropolis is a door with town: medior, so even a ride to the
    // Metropolis with Medior City shut (no real save can) would not reach the city
    expect(openMaps(allWorlds(), (t) => t !== 'medior').has('medior-city')).toBe(false);
    expect([...openMaps(allWorlds(), () => true)].sort()).toEqual([
      'byte-bakery',
      'cafe-localhost',
      'career-office',
      'conflictmarker',
      'datacenter-mx',
      'exit-0-arcade',
      'grachtgarant-lobby',
      'hackerspace',
      // the player's home and its street (the new-game intro, release flag newGameIntro, on since 12 Dec 2026)
      'home-downstairs',
      'home-upstairs',
      'homelab-store',
      'junior-village',
      'kernel-koffie',
      'kraakwijk',
      'lane-harm',
      'lane-rik',
      'library',
      'lighthouse',
      'loopback-lane',
      'medior-city',
      'prompt-tower',
      'rackwerf-office',
      'senior-metropolis',
      'server-room',
      'soc-uilenwacht',
      'stuiverstroom-office',
      'the-stack',
      'village-office',
    ]);
  });
  it('has a way back: the city road leads to the village, next to the gate', () => {
    const city = world('medior-city');
    const back = city.objects.filter((o) => o.type === 'door' && o.props.to_map === 'junior-village');
    expect(back.length).toBeGreaterThan(0);
    for (const d of back) expect(d.props.town).toBeUndefined();
    const exit = objectNamed(world('junior-village'), back[0]!.props.to_point!)!;
    expect([exit.x, exit.y]).toEqual([38, 15]);
  });
});

describe('talking across a counter (Mark, 30 Nov 2026, #58)', () => {
  // everyone who works behind a counter, a desk or a bar, and the tile in front of it
  const BEHIND: [string, string, { x: number; y: number }][] = [
    ['byte-bakery', 'npc-1', { x: 7, y: 4 }], // Lotte, the baker
    ['career-office', 'npc-1', { x: 7, y: 4 }], // Fatima
    ['conflictmarker', 'npc-1', { x: 4, y: 4 }], // Sjoerd, behind the bar
    ['datacenter-mx', 'npc-1', { x: 3, y: 12 }], // Joost, at the security desk
    ['grachtgarant-lobby', 'npc-1', { x: 6, y: 5 }], // Ruud, at reception
    ['library', 'npc-2', { x: 12, y: 8 }], // Ans, at the library desk
    ['rackwerf-office', 'npc-1', { x: 5, y: 4 }], // Kees
    ['stuiverstroom-office', 'npc-1', { x: 7, y: 4 }], // Anouk
  ];
  for (const [map, slot, front] of BEHIND) {
    it(`${map}: ${slot} is talked to from the customer side, facing up across the counter`, () => {
      const w = world(map);
      const o = objectNamed(w, slot)!;
      expect(isCounter(w, o.x, o.y + 1)).toBe(true);
      expect(canEnter(w, front.x, front.y)).toBe(true);
      expect(acrossCounter(w, front.x, front.y, 'up')).toEqual({ x: o.x, y: o.y });
      // a tap on them walks to the front of the counter when that is the shorter way
      const occupied = new Set(w.objects.filter((x) => isNpcSlot(x.name)).map((x) => `${x.x},${x.y}`));
      const a = approachNpc(w, front, { x: o.x, y: o.y }, occupied, doorTiles(w));
      expect(a).toEqual({ path: [], facing: 'up' });
    });
  }
  it('walls, racks and shelves are no counters: nobody is talked to through a wall', () => {
    const w = world('byte-bakery');
    expect(isCounter(w, 0, 0)).toBe(false);
    expect(acrossCounter(w, 7, 5, 'up')).toBeNull(); // open floor ahead
    // a rack is no counter: nobody is talked to through the servers
    const room = world('server-room');
    for (const rack of room.objects.filter((o) => o.props['rack'] !== undefined)) for (let y = rack.y; y < rack.y + rack.h; y++) expect(isCounter(room, rack.x, y), rack.name).toBe(false);
  });
  it('a person in the open is still approached next to them', () => {
    const w = world('junior-village');
    const iris = objectNamed(w, 'npc-4')!;
    const start = objectNamed(w, 'player-start')!;
    expect(approachNpc(w, start, iris)).toEqual(approach(w, start, iris));
  });
});
