// Loopback Lane (release flag newGameIntro; DESIGN.md, The new-game intro; Mark's mail of 12 Dec 2026: "we
// will need the house build lol. And some other houses with people"): the player's home as a real house on
// a street west of Junior Village, its front door into the living room and back out onto the street, and
// two neighbours' houses with four people. With the flag off the village is exactly as it was.

import { describe, expect, it } from 'vitest';
import type { ContentBundle, TiledMap, TiledObjectLayer, TiledTileLayer } from '../../src/content/types';
import { releaseFlags } from '../../src/core/flags';
import { HOME_STREET } from '../../src/core/intro';
import { closedGates, doorTiles, findPath, objectNamed, openMaps, readMap } from '../../src/world/grid';
import { loadContent } from '../../tools/content/load';
import { juniorVillage, toTiled } from '../../tools/maps/build-maps.mjs';
import { barrierFlags } from '../../tools/preview/barrier';
import { CONTENT_DIR, SCHEMA_DIR } from '../helpers';

const bundles = new Map<boolean, ContentBundle>();
const load = (flag: boolean): ContentBundle => {
  if (!bundles.has(flag)) {
    // the flag set either way, whatever src/core/flags.json has (on in production since 12 Dec 2026)
    const r = loadContent(CONTENT_DIR, SCHEMA_DIR, { release: { ...releaseFlags([]), newGameIntro: flag } });
    if (!r.bundle) throw new Error(r.errors.join('\n'));
    bundles.set(flag, r.bundle);
  }
  return bundles.get(flag)!;
};
const tiled = (b: ContentBundle, id: string): TiledMap => b.maps.find((m) => m.id === id)!.map;
const world = (b: ContentBundle, id: string) => readMap(id, tiled(b, id));
const doors = (w: ReturnType<typeof world>) => w.objects.filter((o) => o.type === 'door');
const NEIGHBOURS = { 'lane-hennie': 'loopback-lane', 'lane-kai': 'loopback-lane', 'lane-rik': 'lane-rik', 'lane-harm': 'lane-harm' };

describe('Loopback Lane, flag off', () => {
  it('ships nothing: no street, no neighbours, no texts', () => {
    const b = load(false);
    const ids = b.maps.map((m) => m.id);
    for (const id of [HOME_STREET, 'lane-harm', 'lane-rik']) expect(ids).not.toContain(id);
    expect(b.npcs.map((n) => n.id).filter((id) => id.startsWith('lane-'))).toEqual([]);
    expect(Object.keys(b.locales.en).filter((k) => k.startsWith('sign.lane'))).toEqual([]);
    expect(JSON.stringify(b.maps)).not.toMatch(/loopback/i);
  });

  it('leaves Junior Village exactly as it was: every tile, and every object but the flagged ones', () => {
    const loaded = tiled(load(false), 'junior-village');
    const before = toTiled(juniorVillage({ withLane: false })) as TiledMap;
    const tiles = (m: TiledMap) => m.layers.filter((l): l is TiledTileLayer => l.type === 'tilelayer').map((l) => [l.name, l.data] as const);
    const objects = (m: TiledMap) => m.layers.filter((l): l is TiledObjectLayer => l.type === 'objectgroup').flatMap((l) => l.objects.map((o) => [o.name, o.type, o.x, o.y, o.properties ?? []]));
    // the loader changes only what it always changed: the observatory's trail and, since 14 Dec 2026, the hedge
    // at the library lane's end onto Uplink Road (release flag worldMap), shut while their own flags are off
    const shut = objects(before)
      .filter((o) => (o[4] as { name: string; value: string }[]).some((p) => p.name === 'release' && (p.value === 'observatory' || p.value === 'worldMap') && o[1] === 'door'))
      // (not a twin of a door marked `unless` on the same tile, the main street's way onto Uplink Road: that door stays)
      .filter((o) => !objects(before).some((x) => x !== o && x[2] === o[2] && x[3] === o[3] && (x[4] as { name: string }[]).some((p) => p.name === 'unless')))
      .map((o) => Math.floor((o[3] as number) / 16) * before.width + Math.floor((o[2] as number) / 16));
    expect(shut.length).toBe(4);
    const [now, was] = [tiles(loaded), tiles(before)];
    expect(now.map((l) => l[0])).toEqual(was.map((l) => l[0]));
    now.forEach(([name, data], k) => {
      const differ = data.flatMap((g, i) => (g !== was[k]![1][i] ? [i] : []));
      expect(differ.every((i) => name === 'collision' && shut.includes(i)), name).toBe(true);
    });
    expect(objects(loaded)).toEqual(objects(before).filter((o) => !(o[4] as { name: string }[]).some((p) => p.name === 'release')));
    // and the committed map differs from the village without the lane only by objects marked with the flag
    const committed = toTiled(juniorVillage()) as TiledMap;
    expect(tiles(committed)).toEqual(tiles(before));
    const extra = objects(committed).filter((o) => !objects(before).some((p) => p[0] === o[0]));
    expect(extra.length).toBe(3);
    for (const o of extra) expect(o[4]).toContainEqual({ name: 'release', type: 'string', value: 'newGameIntro' });
    // the west end of the main street is walkable grass, as before, and leads nowhere
    const w = world(load(false), 'junior-village');
    for (const y of [13, 14, 15, 16]) expect(doorTiles(w).has(`0,${y}`)).toBe(false);
  });
});

describe('Loopback Lane, flag on', () => {
  it("the home is a house on the street: its door leads into the living room, the front door back out in front of it", () => {
    const b = load(true);
    const lane = world(b, HOME_STREET);
    const down = world(b, 'home-downstairs');
    const houseDoor = objectNamed(lane, 'home-front-door')!;
    expect(houseDoor.props).toMatchObject({ to_map: 'home-downstairs', to_point: 'front-hall' });
    const front = objectNamed(down, 'front-door')!;
    expect(front.props).toMatchObject({ to_map: HOME_STREET, to_point: 'home-door' });
    // the front door no longer jumps to the village's main street
    expect(doors(down).map((d) => d.props.to_map)).not.toContain('junior-village');
    const step = objectNamed(lane, 'home-door')!;
    expect([step.x, step.y]).toEqual([houseDoor.x, houseDoor.y + 1]);
    const hall = objectNamed(down, 'front-hall')!;
    expect([hall.x, hall.y]).toEqual([front.x, front.y - 1]);
  });

  it('the street leads into the west end of the main street and back, with no barrier, also in a preview with a password', () => {
    const b = load(true);
    const lane = world(b, HOME_STREET);
    const village = world(b, 'junior-village');
    const out = doors(lane).filter((d) => d.props.to_map === 'junior-village');
    expect(out.length).toBe(3);
    for (const d of out) expect(d.props.to_point).toBe('loopback-lane');
    const into = doors(village).filter((d) => d.props.to_map === HOME_STREET);
    expect(into.map((d) => [d.x, d.y])).toEqual([[0, 13], [0, 14]]);
    for (const d of into) expect(d.props).toMatchObject({ to_point: 'village-road', release: 'newGameIntro', barrier: 'none' });
    expect(objectNamed(village, 'loopback-lane')).toBeTruthy();
    expect(closedGates(village, () => false, true).has('0,14')).toBe(false);
    // the preview's barrier is still the observatory's trail, never this way
    expect(barrierFlags(b.maps.map((m) => m.map))).not.toContain('newGameIntro');
    // from the doorstep to the village on foot, past the neighbours
    const step = objectNamed(lane, 'home-door')!;
    expect(findPath(lane, step, out[1]!, new Set(), doorTiles(lane))).not.toBeNull();
    const arrive = objectNamed(village, 'loopback-lane')!;
    const femke = objectNamed(village, 'npc-1')!;
    expect(findPath(village, arrive, { x: femke.x, y: femke.y - 1 }, new Set(), doorTiles(village))).not.toBeNull();
    const free = openMaps(b.maps.map((m) => readMap(m.id, m.map)), () => false);
    for (const id of [HOME_STREET, 'lane-harm', 'lane-rik', 'junior-village']) expect(free.has(id)).toBe(true);
  });

  it('has neighbours: four people with one to three lines each in EN and NL, two of them indoors, no quests', () => {
    const b = load(true);
    for (const [id, map] of Object.entries(NEIGHBOURS)) {
      const n = b.npcs.find((x) => x.id === id);
      expect(n, id).toBeTruthy();
      expect(n!.spawn.map).toBe(map);
      expect(objectNamed(world(b, map), n!.spawn.slot)).toBeTruthy();
      const lines = n!.dialogue.flatMap((d) => d.lines);
      expect(lines.length).toBeGreaterThanOrEqual(1);
      expect(lines.length).toBeLessThanOrEqual(3);
      for (const l of [...lines, 'npc.name']) {
        expect(b.locales.en[`npc.${id}.${l}`], `${id} ${l} en`).toBeTruthy();
        expect(b.locales.nl[`npc.${id}.${l}`], `${id} ${l} nl`).toBeTruthy();
      }
      expect(b.quests.some((q) => q.quest.giver === id)).toBe(false);
    }
    // the two neighbours' houses: a door each into their own room and back out in front of it
    const lane = world(b, HOME_STREET);
    for (const [door, inside, step] of [['harm-front-door', 'lane-harm', 'harm-door'], ['rik-front-door', 'lane-rik', 'rik-door']] as const) {
      expect(objectNamed(lane, door)!.props).toMatchObject({ to_map: inside, to_point: 'entrance' });
      expect(objectNamed(world(b, inside), 'exit')!.props).toMatchObject({ to_map: HOME_STREET, to_point: step });
    }
  });

  it('every sign on the street and in the houses reads in EN and NL', () => {
    const b = load(true);
    for (const id of [HOME_STREET, 'lane-harm', 'lane-rik']) {
      const signs = world(b, id).objects.filter((o) => o.type === 'sign');
      expect(signs.length).toBeGreaterThan(0);
      for (const s of signs) for (const k of [s.props.text, s.props.title].filter((x): x is string => x !== undefined)) {
        expect(b.locales.en[k], k).toBeTruthy();
        expect(b.locales.nl[k], k).toBeTruthy();
      }
    }
  });
});
