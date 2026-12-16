// Roads that connect (Mark, 16 Dec 2026: "I saw not connected roads"): every way off a map's edge leads somewhere
// that leads back, and a road or path runs up to the edge on both sides, so the player never walks off a road
// into grass, or out of a town and back into another one. Checked for the production build (the committed
// flags) and for a build with every release flag on (the hints preview has most of them).

import { describe, expect, it } from 'vitest';
import type { ContentBundle, TiledMap } from '../../src/content/types';
import FLAGS from '../../src/core/flags.json';
import { readMap, type WorldMap, type WorldObject } from '../../src/world/grid';
import { contentWith } from '../helpers';

/** Kenney Tiny Town's three plain grass tiles (tools/maps/build-maps.mjs TT(0), TT(1), TT(2)): no road. */
const GRASS = new Set([487, 488, 489]);

/** At a map's edge: on its border, or one tile in (a trail that starts under the woods' top row). */
const onEdge = (w: WorldMap, o: Pick<WorldObject, 'x' | 'y'>): boolean => o.x <= 1 || o.y <= 1 || o.x >= w.width - 2 || o.y >= w.height - 2;

interface Built {
  worlds: Map<string, WorldMap>;
  tiled: Map<string, TiledMap>;
}

/** The outdoor maps (towns, roads, hills): the ones with grass. An interior's way out is a door, not a road. */
function build(b: ContentBundle): Built {
  const outdoor = b.maps.filter((m) => {
    const layer = m.map.layers.find((l) => l.type === 'tilelayer' && l.name === 'ground') as { data: number[] } | undefined;
    return (layer?.data ?? []).some((g) => GRASS.has(g & 0x0fffffff));
  });
  return { worlds: new Map(outdoor.map((m) => [m.id, readMap(m.id, m.map)])), tiled: new Map(outdoor.map((m) => [m.id, m.map])) };
}

function ground(t: TiledMap, x: number, y: number): number {
  const layer = t.layers.find((l) => l.type === 'tilelayer' && l.name === 'ground') as { data: number[] } | undefined;
  return (layer?.data[y * t.width + x] ?? 0) & 0x0fffffff;
}

/** The edge doors of every map: [map, door, the map and spawn point it leads to]. */
function edgeDoors(m: Built): { from: string; door: WorldObject; to: string; point: string }[] {
  const out: { from: string; door: WorldObject; to: string; point: string }[] = [];
  for (const [id, w] of m.worlds) {
    for (const o of w.objects) {
      // a way between two outdoor maps, off this one's edge
      if (o.type !== 'door' || !onEdge(w, o) || !m.worlds.has(o.props['to_map'] ?? '')) continue;
      out.push({ from: id, door: o, to: o.props['to_map'] ?? '', point: o.props['to_point'] ?? '' });
    }
  }
  return out;
}

const builds: [string, () => Built][] = [
  ['production', () => build(contentWith([]))],
  ['every release flag on', () => build(contentWith(Object.keys(FLAGS)))],
];

describe.each(builds)('roads across map edges (%s)', (_name, get) => {
  it('finds the outdoor maps and their ways off the edge (never passes on nothing)', () => {
    const m = get();
    for (const id of ['junior-village', 'medior-city', 'senior-metropolis']) expect(m.worlds.has(id), id).toBe(true);
    const ways = edgeDoors(m).map((d) => `${d.from}>${d.to}`);
    expect(ways).toContain('medior-city>senior-metropolis');
    expect(ways.length).toBeGreaterThan(6);
  });

  it('every way off an edge lands on a spawn point, and the way next to it leads back', () => {
    const m = get();
    const problems: string[] = [];
    for (const { from, door, to, point } of edgeDoors(m)) {
      const there = m.worlds.get(to);
      const spot = there?.objects.find((o) => o.type === 'spawn' && o.name === point);
      if (!there || !spot) {
        problems.push(`${from} ${door.name}: leads to ${to}/${point}, which is not there`);
        continue;
      }
      // the edge door nearest to where the player arrives is the way back
      const back = there.objects
        .filter((o) => o.type === 'door' && onEdge(there, o))
        .map((o) => ({ o, d: Math.abs(o.x - spot.x) + Math.abs(o.y - spot.y) }))
        .sort((a, b) => a.d - b.d)[0];
      if (!back || back.d > 3) problems.push(`${from} ${door.name}: arrives at ${to}/${point}, with no way back at the edge beside it`);
      else if (back.o.props['to_map'] !== from) problems.push(`${from} ${door.name}: arrives at ${to}/${point}, but the way back beside it (${back.o.name}) leads to ${back.o.props['to_map']}, not ${from}`);
    }
    expect(problems).toEqual([]);
  });

  it('a road or path runs up to every way off an edge, and on from where the player arrives', () => {
    const m = get();
    const problems: string[] = [];
    for (const { from, door, to, point } of edgeDoors(m)) {
      const under = ground(m.tiled.get(from)!, door.x, door.y);
      if (under === 0 || GRASS.has(under)) problems.push(`${from} ${door.name}: the way off the edge at ${door.x},${door.y} is grass, not a road`);
      const spot = m.worlds.get(to)?.objects.find((o) => o.type === 'spawn' && o.name === point);
      const landing = spot ? ground(m.tiled.get(to)!, spot.x, spot.y) : -1;
      if (spot && (landing === 0 || GRASS.has(landing))) problems.push(`${to} ${point}: the player arrives from ${from} on grass at ${spot.x},${spot.y}, not on a road`);
    }
    expect(problems).toEqual([]);
  });
});
