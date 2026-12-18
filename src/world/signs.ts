// Signs, doors, racks and hosts on a map (pure: no Phaser, no DOM). The content validator uses
// these lists to hold every map to two rules (DESIGN.md, Signs and doors):
//
//   1. every sign is readable: a tile from SIGN_TILES lies inside a `sign` object with a text;
//   2. every door can be entered: a tile from DOOR_TILES has a `door` object leading into a map
//      whose way out lands in front of that door.
//
// The lists are per tileset image, so they hold for any map that uses the same sheet, whatever
// the tileset is called. A new sign or door tile goes here, in the same pull request that first
// uses it.

import type { TiledMap } from '../content/types';

/** Tile ids (local to their sheet) that carry text or a picture to read: signs, boards, posters. */
export const SIGN_TILES: Readonly<Record<string, readonly number[] | 'all'>> = {
  // street name sign, bus stop sign, blue sign, the round sign on a pole; the P of a car park
  'assets/kenney/rpg-urban-pack/tilemap_packed.png': [166, 167, 168, 190, 442],
  // the wooden signpost
  'assets/kenney/tiny-town/tilemap_packed.png': [83],
  // the whiteboard, the café's meme board (read on its own screen: a board object) and its neon sign
  'assets/tiles/nines-tiles.png': [10, 21, 25, 32, 35, 36, 39],
  // name plates, rack labels, the notice board and the poster (tools/art/signs.mjs)
  'assets/tiles/nines-signs.png': 'all',
  // the observatory (tools/art/observatory.mjs): the four wall screens, the telescope, the cinema
  // screen and the name plate (rows 9 and 10, wherever its tiles end)
  'assets/tiles/observatory.png': [48, 49, 50, 51, 52, 53, 56, 57, 58, 64, 65, 66, ...Array.from({ length: 16 }, (_, i) => 72 + i)],
  // the status tower (tools/art/statustower.mjs): the four screens, the stairs up and their sign, the uptime board and the name
  // plate (rows 10 and 11, wherever its tiles end)
  'assets/tiles/statustower.png': [70, 71, 72, 73, 74, 75, 76, 80, 81, 82, 83, 90, 91, 92, 93, ...Array.from({ length: 20 }, (_, i) => 100 + i)],
  // the home of a new game (tools/art/home.mjs HOME_SIGN_TILES, release flag newGameIntro): desk, PC, consoles,
  // bed, posters, fridge, coffee machine, router, TV, photo, game shelf, pizza box, the homelab; on Loopback
  // Lane a broken console, a dial-up modem, a gaming desk, energy drink cans and a garden gnome
  'assets/tiles/home.png': [5, 6, 7, 8, 9, 12, 13, 14, 15, 28, 29, 30, 31, 33, 34, 36, 37, 38, 39, 43, 44, 45, 46, 47],
};

/** Tile ids (local to their sheet) that look like a door or a doorway. */
export const DOOR_TILES: Readonly<Record<string, readonly number[]>> = {
  // wooden, double, glass, grey double doors; a door ajar, an open double doorway, a dark double
  // door; sliding doors shut and open; arched and plain doors
  'assets/kenney/rpg-urban-pack/tilemap_packed.png': [283, 284, 285, 310, 311, 312, 339, 366, 412, 413, 414, 415, 417, 418, 419],
  // open doorways, house doors and double doors, gates and arches
  'assets/kenney/tiny-town/tilemap_packed.png': [74, 78, 85, 86, 87, 89, 90, 91, 111, 112, 113, 114],
  // the exit mat inside a building
  'assets/tiles/nines-tiles.png': [13],
};

/** Door tiles that are a building's way out (the exit mat inside): they need no name plate. */
export const EXIT_TILES: Readonly<Record<string, readonly number[]>> = {
  'assets/tiles/nines-tiles.png': [13],
};

/** Server rack tiles (both LED states, top and bottom): each lies inside a rack sign. */
export const RACK_TILES: Readonly<Record<string, readonly number[]>> = {
  'assets/tiles/nines-tiles.png': [1, 2, 3, 4],
};

/** A tileset image as the lists name it: relative to the repository, from the map's relative path. */
export function sheetOf(image: string): string {
  const parts: string[] = [];
  for (const p of `content/maps/${image}`.split('/')) {
    if (p === '..') parts.pop();
    else if (p !== '.' && p !== '') parts.push(p);
  }
  return parts.join('/');
}

function gidsOf(map: TiledMap, table: Readonly<Record<string, readonly number[] | 'all'>>): Set<number> {
  const out = new Set<number>();
  for (const ts of map.tilesets) {
    const ids = table[sheetOf(ts.image)];
    if (ids === undefined) continue;
    if (ids === 'all') for (let i = 0; i < ts.tilecount; i++) out.add(ts.firstgid + i);
    else for (const i of ids) out.add(ts.firstgid + i);
  }
  return out;
}

/** Global tile ids of the map's sign tiles. */
export const signGids = (map: TiledMap): Set<number> => gidsOf(map, SIGN_TILES);

/** Global tile ids of the map's door tiles. */
export const doorGids = (map: TiledMap): Set<number> => gidsOf(map, DOOR_TILES);

/** Global tile ids of the map's exit mats (a door tile that leads out of a building). */
export const exitGids = (map: TiledMap): Set<number> => gidsOf(map, EXIT_TILES);

/** Global tile ids of the map's server rack tiles. */
export const rackGids = (map: TiledMap): Set<number> => gidsOf(map, RACK_TILES);

/** A string tile property per global tile id (rack_label: which rack a label tile names). */
export function tileStrings(map: TiledMap, name: string): Map<number, string> {
  const out = new Map<number, string>();
  for (const ts of map.tilesets) {
    for (const t of ts.tiles ?? []) for (const p of t.properties) if (p.name === name && typeof p.value === 'string') out.set(ts.firstgid + t.id, p.value);
  }
  return out;
}

/**
 * Global tile id swaps for Dutch: an English name plate's tile carries `nl`, the id of its Dutch
 * twin in the same tileset (tools/art/signs.mjs).
 */
export function dutchTiles(map: TiledMap): Map<number, number> {
  const out = new Map<number, number>();
  for (const ts of map.tilesets) {
    for (const t of ts.tiles ?? []) for (const p of t.properties) if (p.name === 'nl' && typeof p.value === 'number') out.set(ts.firstgid + t.id, ts.firstgid + p.value);
  }
  return out;
}

// ---- racks and hosts (DESIGN.md, Racks and hosts)

/** A rack: <site>-<row><n>, e.g. JV-A3 (site JV or MC, row A, rack 3). Scales to rows A-Z. */
export const RACK_ID = /^[A-Z]{2,3}-[A-Z][0-9]{1,2}$/;

/** A server's host name: <role>-<nn>, e.g. web-01, db-02, pb-staging-02. */
export const HOST_NAME = /^[a-z][a-z0-9]*(-[a-z0-9]+)*-[0-9]{2}$/;

/** The hosts a rack sign lists ("web-01, web-02"). */
export const hostList = (hosts: string): string[] =>
  hosts
    .split(',')
    .map((h) => h.trim())
    .filter((h) => h !== '');
