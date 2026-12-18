// Writes the first versions of the Tiled maps in content/maps/ from the layouts below, so the
// maps are reproducible and reviewable as text. The JSON files are ordinary Tiled maps: open
// them in Tiled (https://www.mapeditor.org) to change them. If you edit a map in Tiled, update
// the layout here too or delete it from MAPS, so the next run does not undo your edit.
//
//   node tools/maps/build-maps.mjs           write content/maps/*.json
//   node tools/maps/build-maps.mjs --check   exit 1 when a committed map differs from this script
//
// Map rules (ARCHITECTURE.md, The Phaser layer; checked by tools/content/load.ts):
//   tile layers ground, detail, props, above (drawn over the player) and collision (hidden;
//   tiles whose tile has the property collides: true), plus one object layer "objects" with
//   named objects: spawn points (player-start, npc-n, cameo-n, gate-<town>, door arrivals),
//   terminals and battles (named as a quest's start.object), doors (to_map, to_point), shops (shop),
//   wardrobes (a mirror), the meme board, the jukebox, taxi stands (town; arrival: taxi-stand),
//   signs (rectangles over sign art: text, title, or rack and hosts for a server rack), parked taxis
//   (cab: a rectangle over the car) and lanes of ambient traffic (lane: one row, dir, cars).
//
// Signs and doors (DESIGN.md, Signs and doors; the validator enforces both):
//   every sign tile (src/world/signs.ts) lies inside a sign object whose text is in the locales;
//   every door tile has a door object into an interior, whose way out lands in front of it.

import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SIGNS_FILE, signLayout } from '../art/signs.mjs';
import { blockTile, OBS_FILE, obsLayout } from '../art/observatory.mjs';
import { TOWER_FILE, towerLayout, towerTile } from '../art/statustower.mjs';
import { HOME, HOME_FILE, HOME_RUG, homeLayout } from '../art/home.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const T = 16;
const SIGNS = signLayout();

/** A furniture tile the player talks across (src/world/grid.ts, isCounter). */
function counterTile(id) {
  return { id, properties: [{ name: 'counter', type: 'bool', value: true }] };
}

// ---- tilesets, embedded in every map (same firstgids everywhere)
const TILESETS = [
  { name: 'kenney-rpg-urban', image: '../../assets/kenney/rpg-urban-pack/tilemap_packed.png', imagewidth: 432, imageheight: 288, columns: 27, tilecount: 486, spacing: 0 },
  { name: 'kenney-tiny-town', image: '../../assets/kenney/tiny-town/tilemap_packed.png', imagewidth: 192, imageheight: 176, columns: 12, tilecount: 132, spacing: 0 },
  // counter: true marks furniture the player talks across, as at a shop counter (Mark, 30 Nov
  // 2026, #58: "speak to people from before the counter"): the kitchen counters, the tables and
  // desks of Roguelike Indoors, and our own desk and bar tiles
  { name: 'kenney-roguelike-indoors', image: '../../assets/kenney/roguelike-indoors/roguelikeIndoor_transparent.png', imagewidth: 458, imageheight: 305, columns: 27, tilecount: 486, spacing: 1, tiles: [7, 324, 325, 326].map(counterTile) },
  {
    name: 'nines-tiles',
    image: '../../assets/tiles/nines-tiles.png',
    imagewidth: 128,
    imageheight: 80,
    columns: 8,
    tilecount: 40,
    spacing: 0,
    tiles: [{ id: 0, properties: [{ name: 'collides', type: 'bool', value: true }] }, counterTile(27), counterTile(38)],
  },
  {
    name: 'nines-signs',
    image: `../../${SIGNS_FILE}`,
    imagewidth: SIGNS.columns * 16,
    imageheight: SIGNS.rows * 16,
    columns: SIGNS.columns,
    tilecount: SIGNS.tilecount,
    spacing: 0,
    // a rack label says which rack it is; an English name plate names its Dutch twin
    tiles: [
      ...Object.entries(SIGNS.racks).map(([label, id]) => ({ id, properties: [{ name: 'rack_label', type: 'string', value: label }] })),
      ...Object.values(SIGNS.facades).flatMap((f) => Array.from({ length: f.width }, (_, k) => ({ id: f.en + k, properties: [{ name: 'nl', type: 'int', value: f.nl + k }] }))),
    ].sort((a, b) => a.id - b.id),
  },
];
{
  let gid = 1;
  for (const ts of TILESETS) {
    ts.firstgid = gid;
    gid += ts.tilecount;
  }
}
// the observatory's own sheet (tools/art/observatory.mjs), only in its two maps, after the shared ones
const OBS = obsLayout();
const OBS_TILESET = {
  name: 'observatory',
  image: `../../${OBS_FILE}`,
  imagewidth: OBS.columns * 16,
  imageheight: OBS.rows * 16,
  columns: OBS.columns,
  tilecount: OBS.tilecount,
  spacing: 0,
  firstgid: TILESETS.at(-1).firstgid + TILESETS.at(-1).tilecount,
  // a Dutch plate only when the name differs (it does not: Grafana® Observatory in both languages)
  ...(OBS.plate.nl !== OBS.plate.en ? { tiles: Array.from({ length: OBS.plate.width }, (_, k) => ({ id: OBS.plate.en + k, properties: [{ name: 'nl', type: 'int', value: OBS.plate.nl + k }] })) } : {}),
};
const OB = (i) => OBS_TILESET.firstgid + i; // the observatory's tiles
// the status tower's own sheet (tools/art/statustower.mjs), only in its two maps, after the shared ones
const TOWER = towerLayout();
const TOWER_TILESET = {
  name: 'statustower',
  image: `../../${TOWER_FILE}`,
  imagewidth: TOWER.columns * 16,
  imageheight: TOWER.rows * 16,
  columns: TOWER.columns,
  tilecount: TOWER.tilecount,
  spacing: 0,
  firstgid: TILESETS.at(-1).firstgid + TILESETS.at(-1).tilecount,
  ...(TOWER.plate.nl !== TOWER.plate.en ? { tiles: Array.from({ length: TOWER.plate.width }, (_, k) => ({ id: TOWER.plate.en + k, properties: [{ name: 'nl', type: 'int', value: TOWER.plate.nl + k }] })) } : {}),
};
const TW = (i) => TOWER_TILESET.firstgid + i; // the status tower's tiles
// the home's own sheet (tools/art/home.mjs), only in the two home maps of a new game's intro (release
// flag newGameIntro), after the shared ones
const HOME_SHEET = homeLayout();
const HOME_TILESET = {
  name: 'home',
  image: `../../${HOME_FILE}`,
  imagewidth: HOME_SHEET.columns * 16,
  imageheight: HOME_SHEET.rows * 16,
  columns: HOME_SHEET.columns,
  tilecount: HOME_SHEET.tilecount,
  spacing: 0,
  firstgid: TILESETS.at(-1).firstgid + TILESETS.at(-1).tilecount,
};
const HM = (name) => {
  if (!Object.hasOwn(HOME, name)) throw new Error(`no home tile "${name}" in tools/art/home.mjs`);
  return HOME_TILESET.firstgid + HOME[name];
}; // the home's tiles, by name
const U = (i) => TILESETS[0].firstgid + i; // RPG Urban Pack
const TT = (i) => TILESETS[1].firstgid + i; // Tiny Town
const IN = (i) => TILESETS[2].firstgid + i; // Roguelike Indoors
const N = (i) => TILESETS[3].firstgid + i; // our own tiles (tools/art/draw-art.mjs)
const S = (i) => TILESETS[4].firstgid + i; // our own signs (tools/art/signs.mjs)
const COLLIDE = N(0);

// 3 x 3 border sets: [top-left, top, top-right, left, centre, right, bottom-left, bottom, bottom-right]
const SIDEWALK = [8, 9, 10, 35, 36, 37, 62, 63, 64].map(U);
const ROOF_SLATE = [81, 82, 83, 108, 109, 110, 135, 136, 137].map(U);
const ROOF_SAND = [89, 90, 91, 116, 117, 118, 143, 144, 145].map(U);
const PATH = [12, 13, 14, 24, 25, 26, 36, 37, 38].map(TT);
const WATER = [170, 171, 172, 197, 198, 199, 224, 225, 226].map(U);

const WALLS = {
  brick: { top: [17, 18, 19].map(U), bottom: [98, 99, 100].map(U) },
  clay: { top: [124 + 1, 124 + 2, 124 + 3].map(U), bottom: [205 + 1, 205 + 2, 205 + 3].map(U) },
};

function mapBuilder(width, height) {
  const layer = () => new Array(width * height).fill(0);
  // tilesets: the shared ones; a flagged map adds its own. release: a release flag (src/core/flags.ts)
  // that the whole map belongs to (tools/content/load.ts leaves it out while the flag is off)
  const m = { width, height, ground: layer(), detail: layer(), props: layer(), above: layer(), collision: layer(), objects: [], tilesets: TILESETS, release: undefined };
  m.put = (name, x, y, gid, solid = false) => {
    if (x < 0 || y < 0 || x >= width || y >= height) throw new Error(`(${x},${y}) is outside the map`);
    m[name][y * width + x] = gid;
    if (solid) m.collision[y * width + x] = COLLIDE;
  };
  m.solid = (x, y, on = true) => {
    m.collision[y * width + x] = on ? COLLIDE : 0;
  };
  m.fill = (name, x0, y0, w, h, gid, solid = false) => {
    for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) m.put(name, x, y, gid, solid);
  };
  m.blob = (name, x0, y0, w, h, set, solid = false) => {
    for (let y = y0; y < y0 + h; y++) {
      for (let x = x0; x < x0 + w; x++) {
        const col = x === x0 ? 0 : x === x0 + w - 1 ? 2 : 1;
        const row = y === y0 ? 0 : y === y0 + h - 1 ? 2 : 1;
        m.put(name, x, y, set[row * 3 + col], solid);
      }
    }
  };
  m.object = (name, type, x, y, properties = {}) => {
    m.objects.push({ name, type, x, y, properties });
  };
  /** A rectangle over whole tiles of any type (a parked taxi, a lane). */
  m.area = (name, type, x, y, w, h, properties = {}) => {
    m.objects.push({ name, type, x, y, w, h, properties });
  };
  /** A sign: a rectangle of tiles; facing any solid tile in it and pressing use reads it. */
  m.sign = (name, x, y, w, h, properties) => {
    m.objects.push({ name, type: 'sign', x, y, w, h, properties });
  };
  return m;
}

/** A building's name plate (tools/art/signs.mjs), `rows` tiles above the street front, readable from the street. */
function facadeSign(m, id, x, y, rows) {
  const f = SIGNS.facades[id];
  if (!f) throw new Error(`no name plate "${id}" in tools/art/signs.mjs`);
  for (let k = 0; k < f.width; k++) m.put('props', x + k, y, S(f.en + k));
  m.sign(`sign-${id}`, x, y, f.width, rows, { title: `sign.${id}.label`, text: `sign.${id}.text` });
}

/** A sign tile with its sign object (1 x h tiles, so a wall sign above a solid tile reads from below). */
function signAt(m, name, layer, x, y, gid, text, h = 1) {
  m.put(layer, x, y, gid, true);
  m.sign(name, x, y, 1, h, { text });
}

/**
 * Server racks (DESIGN.md, Racks and hosts): two tiles high, a label with its row and number on
 * top, and a sign object naming the rack <site>-<row><n> and the hosts in it.
 */
function rack(m, x, y, site, label, hosts) {
  m.put('detail', x, y, N(1), true);
  m.put('detail', x, y + 1, N(3), true);
  m.put('props', x, y, S(SIGNS.racks[label]));
  m.sign(`rack-${site.toLowerCase()}-${label.toLowerCase()}`, x, y, 1, 2, { rack: `${site}-${label}`, hosts: hosts.join(', ') });
}

/**
 * An interior, 15 x 10 (one screen): the back wall two tiles high, dark edges, a floor, the exit
 * mat in the middle of the bottom edge with the door back out, and the spawn just inside it.
 */
function interior(floor, back) {
  const W = 15;
  const H = 10;
  const m = mapBuilder(W, H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) m.put('ground', x, y, floor(x, y));
  for (let x = 0; x < W; x++) {
    m.put('ground', x, 0, N(8), true);
    m.put('ground', x, 1, N(9), true);
    m.put('ground', x, H - 1, N(11), true);
  }
  for (let y = 0; y < H; y++) {
    m.put('ground', 0, y, N(11), true);
    m.put('ground', W - 1, y, N(11), true);
  }
  m.put('ground', 7, H - 1, N(13)); // the way out
  m.solid(7, H - 1, false);
  m.object('entrance', 'spawn', 7, H - 2, { facing: 'up' });
  m.object('exit', 'door', 7, H - 1, back);
  return m;
}
const WOOD = () => IN(24);

/** A building: a roof (roofRows high) over a two-row front wall. Everything is solid. */
function building(m, x0, y0, w, roofRows, roof, wall) {
  m.blob('ground', x0, y0, w, roofRows, roof, true);
  const wy = y0 + roofRows;
  for (let x = x0; x < x0 + w; x++) {
    const i = x === x0 ? 0 : x === x0 + w - 1 ? 2 : 1;
    m.put('ground', x, wy, wall.top[i], true);
    m.put('ground', x, wy + 1, wall.bottom[i], true);
  }
}

/** A tall tree: trunk solid, crown drawn over the player. */
function tree(m, x, y, kind = 'green') {
  const [top, bottom] = kind === 'green' ? [TT(4), TT(16)] : [TT(3), TT(15)];
  if (y > 0) m.put('above', x, y - 1, top);
  m.put('detail', x, y, bottom, true);
}

/** A street lamp: post solid, head drawn over the player. */
function lamp(m, x, y) {
  m.put('above', x, y - 1, U(164));
  m.put('detail', x, y, U(191), true);
}

// ---- Junior Village: 40 x 37 (the library's lane in the south since 29 Nov 2026). withLane: false builds
// it without Loopback Lane's flagged objects (tests/world/lane.test.ts: the lane adds no tile to the village);
// withRoad: false without Uplink Road's (release flag worldMap; docs/explanation/world-map.md)
const JV_H = 37;
/** The library lane's two rows (the lane runs on east to the map's edge, onto Uplink Road). */
const JV_LANE = 33;
export function juniorVillage({ withLane = true, withRoad = true } = {}) {
  const H = JV_H;
  const m = mapBuilder(40, H);
  m.fill('ground', 0, 0, 40, H, TT(0));
  // a little texture in the grass
  for (let y = 0; y < H; y++) for (let x = 0; x < 40; x++) {
    const h = (x * 73 + y * 151) % 17;
    if (h === 0) m.put('ground', x, y, TT(1));
    else if (h === 5) m.put('ground', x, y, TT(2));
  }

  // the woods around the village; the road east to Medior City stays open
  for (let x = 0; x < 40; x++) {
    tree(m, x, 1, x % 3 === 1 ? 'orange' : 'green');
    tree(m, x, H - 1, x % 4 === 2 ? 'orange' : 'green');
    m.solid(x, 0);
    m.put('detail', x, 0, x % 2 ? TT(4) : TT(3), true);
  }
  for (let y = 2; y < H - 1; y++) {
    if (y >= 13 && y <= 16) continue;
    tree(m, 0, y, y % 3 === 0 ? 'orange' : 'green');
    // the library lane runs out of the village at its east end (Uplink Road, release flag worldMap)
    if (y !== JV_LANE && y !== JV_LANE + 1) tree(m, 39, y, y % 4 === 1 ? 'orange' : 'green');
  }
  for (let y = 3; y < H - 2; y += 2) {
    if (y >= 11 && y <= 17) continue;
    tree(m, 1, y, 'green');
    if (y !== JV_LANE) tree(m, 38, y, 'green');
  }

  // the main street, west to east, and the road out to Medior City; open at both ends, so the pavement runs on
  // to the map's edge in the west too, where Loopback Lane joins it (Mark, 16 Dec 2026: "I saw not connected
  // roads"; tests/world/roads.test.ts)
  m.blob('ground', 0, 13, 40, 4, SIDEWALK);
  m.fill('ground', 38, 13, 2, 4, SIDEWALK[4]);
  m.fill('ground', 0, 13, 2, 4, SIDEWALK[4]);

  // north side: the data centre (server room), the office, the Homelab Store
  building(m, 4, 7, 7, 4, ROOF_SAND, WALLS.clay);
  m.put('detail', 5, 11, U(443));
  m.put('detail', 9, 11, U(443));
  m.put('detail', 7, 12, U(285)); // the data centre's glass door
  m.solid(7, 12, false);
  facadeSign(m, 'server-room', 5, 11, 2);
  m.put('above', 6, 7, U(333)); // a rooftop unit
  m.put('above', 8, 8, U(334));

  building(m, 13, 6, 10, 5, ROOF_SLATE, WALLS.brick);
  for (const x of [14, 16, 20, 22]) m.put('detail', x, 11, U(362));
  for (const x of [14, 22]) m.put('detail', x, 12, U(362));
  m.put('detail', 17, 12, U(284)); // the office's double door, into the office and its meeting room
  m.put('detail', 18, 12, U(284));
  m.solid(17, 12, false);
  m.solid(18, 12, false);
  facadeSign(m, 'office', 16, 11, 2);
  signAt(m, 'office-window', 'detail', 21, 11, N(10), 'sign.village.office-window', 2); // whiteboard in the window
  m.put('detail', 15, 12, U(305), true); // mailbox

  building(m, 26, 7, 8, 4, ROOF_SAND, WALLS.brick);
  for (let x = 26; x < 34; x++) m.put('detail', x, 11, x === 26 ? U(328) : x === 33 ? U(332) : U(329)); // awning
  m.put('detail', 27, 12, U(386));
  m.put('detail', 28, 12, U(387));
  m.put('detail', 29, 12, U(285)); // the store's door, the counter is inside
  m.solid(29, 12, false);
  facadeSign(m, 'homelab-store', 27, 10, 3);
  m.put('detail', 30, 12, U(387));
  m.put('detail', 31, 12, U(388));
  m.put('detail', 32, 12, N(12)); // a Raspberry Pi in the window

  // the building site between the office and the Homelab Store (DESIGN.md, Where did my save go?):
  // the save server for "a game about numbers" going up behind a site fence, a half-built wall
  // with a ladder, a crate of parts and the site sign; Truus, the foreman, at its gate with the site
  // laptop on a crate. The lane along the office (x 23) stays open: it is the way round the back.
  m.fill('ground', 24, 6, 2, 5, PATH[4]); // dug-up ground
  m.put('detail', 24, 6, U(383), true); // the hoarding at the back
  m.put('detail', 25, 6, U(384), true);
  m.put('detail', 24, 7, WALLS.brick.top[0], true); // the walls going up
  m.put('detail', 25, 7, WALLS.brick.top[2], true);
  m.put('detail', 24, 8, WALLS.brick.bottom[0], true);
  m.put('detail', 25, 8, WALLS.brick.bottom[2], true);
  m.put('props', 25, 7, IN(264)); // a ladder against them
  m.put('props', 25, 8, IN(318));
  signAt(m, 'site-sign', 'detail', 24, 9, TT(83), 'sign.village.site'); // read from the lane
  m.put('detail', 25, 9, U(273), true); // a crate of server parts
  m.put('detail', 24, 10, U(356), true); // the site fence along the street
  m.put('detail', 25, 10, U(357), true);
  m.put('detail', 25, 11, U(273), true); // the site laptop, on a crate
  m.put('props', 25, 11, N(5));

  // street furniture
  for (const x of [3, 12, 24, 35]) lamp(m, x, 13);
  for (const x of [8, 20, 31]) lamp(m, x, 17);
  m.put('detail', 31, 13, U(280), true); // bin (moved off the trail's mouth, 9 Dec 2026)
  m.put('detail', 25, 13, U(301), true); // planter
  m.put('detail', 34, 13, U(302), true);
  m.put('detail', 23, 16, U(270), true); // bench
  m.put('detail', 13, 16, U(271), true);

  // the trail north to Observatory Hill (docs/plans/grafana-observatory.md), between the data centre
  // and the office: a path through the trees to a barrier at the edge of the woods. The way through is
  // two doors with release: observatory: while that release flag is off (src/core/flags.ts) they are
  // left out and the barrier stays shut, with no name on it; while it is on, it lifts
  // (tools/content/load.ts)
  m.fill('ground', 11, 2, 2, 11, PATH[4]);
  for (const x of [11, 12]) {
    m.put('detail', x, 1, 0); // the trunks give way; their crowns still meet overhead
    m.solid(x, 1, false);
    m.put('ground', x, 1, PATH[4]);
    m.put('props', x, 1, U(222)); // the barrier, lifted while the observatory is open
  }

  // the road to Medior City is closed until the interview: the two barriers on the road itself
  // are the gate (doors with town: medior), drawn on the props layer, which the world clears
  // once the road is open (WorldScene, src/world/grid.ts closedGates)
  for (const y of [13, 16]) m.put('detail', 38, y, U(221), true);
  m.put('detail', 39, 13, U(222), true);
  m.put('props', 39, 14, U(222));
  m.put('props', 39, 15, U(222));
  m.put('detail', 39, 16, U(222), true);

  // south side: paths from the street
  m.fill('ground', 6, 17, 2, 2, PATH[4]);
  m.fill('ground', 18, 17, 3, 2, PATH[4]);
  m.fill('ground', 27, 17, 2, 2, PATH[4]);

  // the café terrace, where Ravi works on his laptop
  m.blob('ground', 3, 19, 10, 6, SIDEWALK);
  for (const [x, y] of [[5, 21], [9, 21], [5, 23]]) {
    m.put('detail', x, y, IN(7), true); // round table
  }
  m.put('props', 9, 21, N(5)); // Ravi's laptop
  m.put('detail', 6, 21, IN(83), true); // chairs
  m.put('detail', 4, 23, IN(82), true);
  m.put('detail', 12, 19, U(291), true); // potted tree
  m.put('detail', 3, 19, U(292), true);

  // the pond in the park
  m.blob('ground', 15, 20, 7, 5, WATER, true);
  tree(m, 23, 22);
  tree(m, 14, 26);
  tree(m, 21, 26, 'orange');
  m.put('detail', 18, 19, U(381), true); // a bench by the pond

  // the on-call corner: a picnic table with the on-call laptop
  m.blob('ground', 25, 19, 7, 5, PATH);
  m.put('detail', 28, 21, IN(7), true);
  m.put('props', 28, 21, N(5));
  signAt(m, 'on-call-signpost', 'detail', 30, 20, TT(83), 'sign.village.signpost');
  tree(m, 33, 20, 'orange');
  tree(m, 34, 24);
  tree(m, 5, 27);
  tree(m, 9, 26, 'orange');
  m.put('detail', 32, 25, TT(5), true); // bush
  m.put('detail', 11, 26, TT(5), true);

  // behind the office, out of sight of the street: Vince's corner, a crate with a laptop and a
  // bin (DESIGN.md, Side hustles)
  m.put('detail', 20, 4, IN(7), true);
  m.put('props', 20, 4, N(5));
  m.put('detail', 16, 4, U(280), true);
  // the Repair Café's stall in the park, where community service happens (DESIGN.md, Karma)
  m.put('detail', 26, 25, IN(7), true);
  m.put('props', 26, 25, N(5));
  m.put('detail', 27, 25, IN(83), true);
  // the cloud corner, east of the on-call corner: Priya's laptop (a public bucket) and Sem's (a bill)
  m.put('detail', 35, 18, IN(7), true);
  m.put('props', 35, 18, N(5));
  m.put('detail', 37, 22, IN(7), true);
  m.put('props', 37, 22, N(5));

  // Café Localhost, the meme internet café, on the east corner (DESIGN.md, The meme café)
  building(m, 34, 7, 4, 4, ROOF_SLATE, WALLS.clay);
  facadeSign(m, 'cafe-localhost', 34, 10, 3); // its name plate
  m.put('detail', 36, 12, U(285)); // its glass door
  m.solid(36, 12, false);
  // the swag stand on the grass south of the main street, by the café terrace, with a mirror
  // (DESIGN.md, Swag shop)
  m.put('detail', 13, 18, N(23), true); // a clothes rail
  m.put('detail', 14, 18, N(24), true); // the stall
  m.put('detail', 15, 18, N(19), true); // the mirror
  // the taxi stand: Ctrl+Cab waits at the kerb by the road east (DESIGN.md, Taxi)
  m.put('detail', 35, 16, N(16), true);
  m.put('detail', 36, 16, N(17), true);

  // the library and study hall, south of the park on its own lane (DESIGN.md, Certificates and the
  // library): a quiet building facing the lane, its name plate over the door
  building(m, 13, 28, 9, 3, ROOF_SLATE, WALLS.brick);
  for (const x of [14, 15, 19, 20]) m.put('detail', x, 31, U(362)); // windows
  for (const x of [14, 20]) m.put('detail', x, 32, U(362));
  m.put('detail', 17, 32, U(285)); // the library's glass door
  m.solid(17, 32, false);
  facadeSign(m, 'library', 16, 31, 2);
  m.put('above', 15, 28, U(333)); // a rooftop unit
  // the lane, east to the map's edge since 14 Dec 2026: with the release flag worldMap it runs on as Uplink
  // Road (docs/explanation/world-map.md); without it, the edge of the village is where it ends
  m.blob('ground', 3, JV_LANE, 37, 2, SIDEWALK); // the lane, ending in a hedge at the village's edge (Uplink Road, below)
  // and running on under the hedge to the edge, where Uplink Road's pavement takes over (no kerb across the lane)
  m.put('ground', 39, JV_LANE, SIDEWALK[1]);
  m.put('ground', 39, JV_LANE + 1, SIDEWALK[7]);
  for (const x of [11, 23]) lamp(m, x, 33);
  m.put('detail', 9, 33, U(270), true); // a bench on the lane
  m.put('detail', 25, 34, U(301), true); // a planter
  tree(m, 6, 31);
  tree(m, 28, 31, 'orange');
  tree(m, 32, 30);
  // a signpost on the main street: the way to the library
  signAt(m, 'library-signpost', 'detail', 22, 18, TT(83), 'sign.village.library-signpost');

  // spawn points and objects
  m.object('player-start', 'spawn', 19, 15, { facing: 'down' });
  m.object('npc-1', 'spawn', 9, 14); // Femke, by the data centre
  m.object('npc-2', 'spawn', 10, 21); // Ravi, at his laptop
  m.object('npc-3', 'spawn', 28, 22); // Bas, at the on-call corner
  m.object('npc-4', 'spawn', 20, 13); // Daan, by the office
  m.object('gate-medior', 'spawn', 37, 14); // Ingrid, on the road to Medior City
  m.object('cameo-1', 'spawn', 12, 23);
  m.object('cameo-2', 'spawn', 33, 22);
  m.object('npc-5', 'spawn', 24, 17); // Mila, on the square
  m.object('npc-6', 'spawn', 18, 4); // Vince, behind the office
  m.object('npc-7', 'spawn', 15, 14); // Sanne, the pentester, in front of the office
  m.object('npc-9', 'spawn', 36, 19); // Priya, cloud engineer, in the cloud corner
  m.object('npc-10', 'spawn', 36, 22); // Sem, the startup founder with the bill
  m.object('npc-11', 'spawn', 21, 16); // the learning-branches board on the main street
  m.object('npc-12', 'spawn', 24, 11, { facing: 'down' }); // Truus, the foreman, at the building site's gate
  m.object('site-laptop', 'terminal', 25, 11, { host: 'site-laptop' });
  m.object('building-site', 'spawn', 23, 11, { facing: 'right' }); // the test route's Go to: The building site
  m.object('cloud-laptop-bucket', 'terminal', 35, 18, { host: 'priya-laptop' });
  m.object('cloud-laptop-bill', 'terminal', 37, 22, { host: 'sem-laptop' });
  m.object('npc-8', 'spawn', 24, 25); // Henk, at the Repair Café stall
  m.object('server-room-exit', 'spawn', 7, 13, { facing: 'down' });
  m.object('medior-road-exit', 'spawn', 38, 15, { facing: 'left' }); // back from Medior City
  // with the world map the main street's east end joins Uplink Road instead (below): `unless` leaves these out then
  const notWithRoad = withRoad ? { unless: 'worldMap' } : {};
  m.object('road-to-medior-1', 'door', 39, 14, { to_map: 'medior-city', to_point: 'village-road', town: 'medior', ...notWithRoad });
  m.object('road-to-medior-2', 'door', 39, 15, { to_map: 'medior-city', to_point: 'village-road', town: 'medior', ...notWithRoad });
  m.object('server-room-door', 'door', 7, 12, { to_map: 'server-room', to_point: 'entrance' });
  m.object('office-exit', 'spawn', 17, 13, { facing: 'down' });
  m.object('office-door-1', 'door', 17, 12, { to_map: 'village-office', to_point: 'entrance' });
  m.object('office-door-2', 'door', 18, 12, { to_map: 'village-office', to_point: 'entrance' });
  m.object('store-exit', 'spawn', 29, 13, { facing: 'down' });
  m.object('store-door', 'door', 29, 12, { to_map: 'homelab-store', to_point: 'entrance' });
  m.object('ravi-laptop', 'terminal', 9, 21, { host: 'build-01' });
  m.object('back-alley-laptop', 'terminal', 20, 4, { host: 'kiosk-07' });
  m.object('repair-cafe-laptop', 'terminal', 26, 25, { host: 'repaircafe-pc' });
  m.object('on-call-laptop', 'battle', 28, 21);
  m.object('cafe-door', 'door', 36, 12, { to_map: 'cafe-localhost', to_point: 'entrance' });
  m.object('cafe-exit', 'spawn', 36, 13, { facing: 'down' });
  m.object('swag-stand', 'shop', 14, 18, { shop: 'stand' });
  m.object('stand-mirror', 'wardrobe', 15, 18);
  m.object('taxi', 'taxi', 35, 16, { town: 'junior' });
  m.object('taxi-stand', 'spawn', 35, 15, { facing: 'down' });
  m.object('library-door', 'door', 17, 32, { to_map: 'library', to_point: 'entrance' });
  m.object('observatory-trail-1', 'door', 11, 1, { to_map: 'observatory-hill', to_point: 'village-trail', release: 'observatory' });
  m.object('observatory-trail-2', 'door', 12, 1, { to_map: 'observatory-hill', to_point: 'village-trail', release: 'observatory' });
  m.object('observatory-trail', 'spawn', 11, 2, { facing: 'down' }); // back from Observatory Hill
  m.object('preview-gate', 'spawn', 11, 3, { facing: 'up' }); // a preview with a password starts here, facing the barrier (src/game/previewgate.ts)
  m.object('library-exit', 'spawn', 17, 33, { facing: 'down' });

  // a livelier village (DESIGN.md, A livelier world): posters on the walls, two more Ctrl+Cabs
  // parked (each rides like the stand), and cars on the main street that stop for you
  poster(m, 'jv-rules', 10, 12, 'poster'); // the data centre
  poster(m, 'jv-hiring', 13, 12, 'hiring'); // the office
  poster(m, 'jv-ctf', 19, 12, 'ctf');
  poster(m, 'jv-site', 24, 10, 'site'); // on the building site's fence
  poster(m, 'jv-repair', 26, 12, 'poster'); // the Homelab Store
  poster(m, 'jv-cafe', 33, 12, 'cafe'); // next door to the café
  poster(m, 'jv-duck', 31, 17, 'tearoff'); // on a lamp post by the on-call corner
  poster(m, 'jv-library', 15, 32, 'meetup'); // the library
  parkedCab(m, 'cab-west', 3, 16, 'ctrl'); // where the main street begins
  parkedCab(m, 'cab-library', 30, 34, 'ctrl'); // on the library lane
  lane(m, 'lane-east', 0, 37, 15, 'right', 2);
  lane(m, 'lane-west', 16, 36, 14, 'left', 1);
  // Loopback Lane, the street of the player's home (release flag newGameIntro): the west end of the main
  // street leads on to it. Objects only, every one marked with the flag, and no tile changes: while the flag
  // is off the loader leaves them all out and the village is exactly as it was (barrier: none, a way with no
  // barrier drawn, tools/content/load.ts). The tiles at the edge were walkable grass before and stay so.
  if (withLane) {
    // rows 13 and 14: row 15 is where the main street's cars come in (lane-east)
    for (const y of [13, 14]) m.object(`loopback-lane-${y - 12}`, 'door', 0, y, { to_map: 'loopback-lane', to_point: 'village-road', release: 'newGameIntro', barrier: 'none' });
    m.object('loopback-lane', 'spawn', 1, 14, { facing: 'right', release: 'newGameIntro' }); // back from Loopback Lane
  }
  // Uplink Road, the world map's first road (release flag worldMap; docs/explanation/world-map.md): the
  // library lane's east end leads on to it, through a hedge across the lane (the doors' barrier on the props
  // layer): while the flag is off the loader leaves the doors out and the hedge stands, solid, the woods'
  // edge as before; while it is on, the hedge is lifted and the lane runs on
  for (const y of [JV_LANE, JV_LANE + 1]) m.put('props', 39, y, TT(5));
  if (withRoad) {
    for (const y of [JV_LANE, JV_LANE + 1]) m.object(`uplink-road-${y - JV_LANE + 1}`, 'door', 39, y, { to_map: 'uplink-road', to_point: 'village-lane', release: 'worldMap' });
    m.object('uplink-road', 'spawn', 38, JV_LANE, { facing: 'left', release: 'worldMap' }); // back from Uplink Road, and after a lost leader fight
    // a short road battle at the lane's end (Mirthe, walking her dog; Mark, 16 Dec 2026)
    m.object('npc-13', 'spawn', 36, 31, { facing: 'down', release: 'worldMap' });
    // the main street's east end joins Uplink Road too, so no road leads past it straight into Medior City (whose
    // way back west is Uplink Road as well): one road network, Mark's "not connected roads" of 16 Dec 2026
    // (a release door with the gate's barricade on the props layer, which the world lifts; without the flag the old
    // door on its tile stays, and the loader leaves the tile walkable)
    for (const y of [14, 15]) m.object(`road-to-uplink-${y - 13}`, 'door', 39, y, { to_map: 'uplink-road', to_point: 'village-lane', release: 'worldMap' });
  }
  return m;
}

// ---- Uplink Road (release flag worldMap; docs/explanation/world-map.md): the world map's first road, 40 x 12,
// east of Junior Village's library lane. A dirt road through the woods with two people on it who stop you
// for a quick question (Tijs on a bench with his laptop, Saar with her courier bike and a scanner that will
// not connect), and at the east end the relay hut, where Hanneke, the village's Ops Leader, waits. Past
// her the road runs on to Medior City (M2), behind a barrier that lifts once she is beaten.
const ROAD_W = 40;
const ROAD_H = 12;
const ROAD_Y = 5; // the road's top row; two rows wide
function uplinkRoad() {
  const W = ROAD_W;
  const H = ROAD_H;
  const m = mapBuilder(W, H);
  m.release = 'worldMap';
  m.fill('ground', 0, 0, W, H, TT(0));
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const h = (x * 41 + y * 113) % 19;
    if (h === 0) m.put('ground', x, y, TT(1));
    else if (h === 7) m.put('ground', x, y, TT(2));
  }
  // the woods along both sides; open in the west, where the lane comes in from the village
  for (let x = 0; x < W; x++) {
    m.put('detail', x, 0, x % 2 ? TT(3) : TT(4), true);
    tree(m, x, 1, x % 5 === 3 ? 'orange' : 'green');
    tree(m, x, H - 1, x % 3 === 1 ? 'orange' : 'green');
  }
  for (let y = 2; y < H - 1; y++) {
    if (y < ROAD_Y || y > ROAD_Y + 1) tree(m, 0, y, y % 3 === 0 ? 'orange' : 'green');
    // open in the east too since M2: the road runs on to Medior City
    if (y < ROAD_Y || y > ROAD_Y + 1) tree(m, W - 1, y, y % 4 === 2 ? 'orange' : 'green');
  }
  // the road: the lane's pavement for a few steps, then a dirt road with a bend round a pond
  m.blob('ground', 0, ROAD_Y, 4, 2, SIDEWALK);
  // open to the west, with the lane's kerbs: the village's library lane runs on into it
  m.fill('ground', 0, ROAD_Y, 2, 1, SIDEWALK[1]);
  m.fill('ground', 0, ROAD_Y + 1, 2, 1, SIDEWALK[7]);
  m.blob('ground', 4, ROAD_Y, 14, 2, PATH);
  m.blob('ground', 16, ROAD_Y + 1, 2, 3, PATH); // down round the pond
  m.blob('ground', 16, ROAD_Y + 2, 14, 2, PATH);
  m.blob('ground', 28, ROAD_Y, 2, 4, PATH); // and up again
  m.blob('ground', 28, ROAD_Y, 10, 2, PATH);
  m.fill('ground', 4, ROAD_Y, 1, 2, PATH[4]);
  m.fill('ground', 16, ROAD_Y + 1, 2, 2, PATH[4]);
  m.fill('ground', 28, ROAD_Y + 1, 2, 2, PATH[4]);
  // the bends' sides, so the road keeps its edge where it turns (no notch, no open side onto the grass)
  m.put('ground', 17, ROAD_Y + 1, PATH[5]);
  m.put('ground', 16, ROAD_Y + 2, PATH[3]);
  m.put('ground', 28, ROAD_Y + 1, PATH[3]);
  m.put('ground', 29, ROAD_Y + 2, PATH[5]);
  m.put('ground', 28, ROAD_Y + 3, PATH[7]);
  m.blob('ground', 20, 2, 6, 3, WATER, true); // a pond north of the bend
  tree(m, 8, 3, 'orange');
  tree(m, 12, 9);
  tree(m, 33, 9, 'orange');
  m.put('detail', 14, 3, TT(5), true); // bushes
  m.put('detail', 26, 9, TT(5), true);
  m.put('detail', 6, 8, TT(5), true);
  // the road's signpost, just out of the village
  signAt(m, 'uplink-signpost', 'detail', 3, ROAD_Y - 1, TT(83), 'sign.uplink.signpost');
  // Tijs's bench by the road, his laptop on it
  m.put('detail', 10, ROAD_Y + 2, U(270), true);
  m.put('props', 10, ROAD_Y + 2, N(5));
  m.object('npc-1', 'spawn', 11, ROAD_Y + 2, { facing: 'up' }); // Tijs, at his bench
  // Saar's courier bike, parked on the verge of the bend
  m.put('detail', 22, ROAD_Y + 4, U(273), true); // her crate of parcels
  m.object('npc-2', 'spawn', 23, ROAD_Y + 4, { facing: 'up' }); // Saar, by her crate
  // the relay hut at the east end: a small brick hut with a rooftop unit, a window and a laptop on a crate
  building(m, 31, 1, 5, 2, ROOF_SLATE, WALLS.brick);
  m.put('above', 33, 1, U(333)); // the relay on the roof
  m.put('detail', 34, 4, U(362));
  signAt(m, 'relay-hut', 'detail', 32, 4, N(10), 'sign.uplink.hut', 1); // a note in the window, read from the road
  m.object('npc-3', 'spawn', 33, ROAD_Y, { facing: 'down' }); // Hanneke, the Ops Leader, in front of her hut
  // past her, the road on to Medior City (M2): a gate (doors with town: medior), its barrier on the props layer,
  // which the world lifts once the road is open: once Hanneke is beaten (her fight guards the road under worldMap)
  m.blob('ground', 36, ROAD_Y, 4, 2, SIDEWALK);
  m.fill('ground', 38, ROAD_Y, 2, 1, SIDEWALK[1]);
  m.fill('ground', 38, ROAD_Y + 1, 2, 1, SIDEWALK[7]);
  for (const y of [ROAD_Y, ROAD_Y + 1]) m.put('props', W - 1, y, U(222));
  signAt(m, 'road-works', 'detail', W - 3, ROAD_Y - 1, TT(83), 'sign.uplink.works');
  for (const y of [ROAD_Y, ROAD_Y + 1]) m.object(`to-medior-${y - ROAD_Y + 1}`, 'door', W - 1, y, { to_map: 'medior-city', to_point: 'village-road', town: 'medior' });
  // back to the village
  for (const y of [ROAD_Y, ROAD_Y + 1]) m.object(`village-lane-${y - ROAD_Y + 1}`, 'door', 0, y, { to_map: 'junior-village', to_point: 'uplink-road' });
  m.object('village-lane', 'spawn', 1, ROAD_Y, { facing: 'right' }); // in from Junior Village
  // two short road battles (Mark, 16 Dec 2026: "wat meer van deze korte gevechten her en der"): Wout the surveyor
  // north of the road, Nienke the birdwatcher south of the bend
  m.object('npc-4', 'spawn', 17, 3, { facing: 'down' });
  m.object('npc-5', 'spawn', 28, 8, { facing: 'up' });
  m.object('medior-road', 'spawn', W - 2, ROAD_Y, { facing: 'left' }); // back from Medior City
  return m;
}

// ---- Observatory Hill (docs/plans/grafana-observatory.md): 20 x 10, north of Junior Village, behind
// the release flag observatory. The dome on the crest, the trail down to the village in the south. Ten
// rows, so the whole dome and the trail fit on one screen (9 Dec 2026, from the review screenshots).
function observatoryHill() {
  const W = 20;
  const H = 10;
  const m = mapBuilder(W, H);
  m.tilesets = [...TILESETS, OBS_TILESET];
  m.release = 'observatory';
  m.fill('ground', 0, 0, W, H, TT(0));
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const h = (x * 41 + y * 113) % 19;
    if (h === 0) m.put('ground', x, y, TT(1));
    else if (h === 7) m.put('ground', x, y, TT(2));
  }
  // the woods all round, behind the dome in the north, open in the south where the trail comes up
  for (let x = 0; x < W; x++) {
    m.put('detail', x, 0, x % 2 ? TT(4) : TT(3), true);
    if (x < 5 || x > 14) tree(m, x, 1, x % 3 === 0 ? 'orange' : 'green');
    if (x !== 9 && x !== 10) tree(m, x, H - 1, x % 4 === 1 ? 'orange' : 'green');
  }
  for (let y = 2; y < H - 1; y++) {
    tree(m, 0, y, y % 3 === 0 ? 'orange' : 'green');
    if (y < 7) tree(m, W - 1, y, y % 4 === 2 ? 'orange' : 'green');
  }
  // the observatory: the dome over a stone drum, the glass door in the middle, the plate above it
  for (let y = 0; y < OBS.dome.height; y++) for (let x = 0; x < OBS.dome.width; x++) m.put('detail', 6 + x, 1 + y, OB(blockTile(OBS.dome.first, x, y)), true);
  for (let y = 0; y < OBS.drum.height; y++) for (let x = 0; x < OBS.drum.width; x++) m.put('detail', 6 + x, 5 + y, OB(blockTile(OBS.drum.first, x, y)), true);
  m.put('detail', 10, 6, U(285)); // the glass door
  m.solid(10, 6, false);
  const px = 6 + Math.floor((OBS.dome.width - OBS.plate.width) / 2);
  for (let k = 0; k < OBS.plate.width; k++) m.put('props', px + k, 5, OB(OBS.plate.en + k));
  m.sign('sign-observatory', px, 5, OBS.plate.width, 2, { title: 'sign.observatory.label', text: 'sign.observatory.text' });
  // the trail from the door down to the woods' edge
  m.fill('ground', 10, 7, 1, 1, PATH[4]);
  m.fill('ground', 9, 8, 2, 2, PATH[4]);
  lamp(m, 8, 8);
  m.put('detail', 12, 7, U(270), true); // a bench with a view of the dome
  signAt(m, 'hill-signpost', 'detail', 13, 7, TT(83), 'sign.observatory-hill.signpost');
  // the trail east to Tower Ridge and the status tower, past the signpost: two doors with release:
  // statustower at the woods' edge, a shut barrier with no name while that flag is off
  m.fill('ground', 11, 8, 9, 1, PATH[4]);
  m.fill('ground', 18, 7, 2, 1, PATH[4]);
  for (const y of [7, 8]) m.put('props', W - 1, y, U(222)); // the barrier, lifted while the tower is open
  m.object('ridge-trail-1', 'door', W - 1, 7, { to_map: 'tower-ridge', to_point: 'hill-trail', release: 'statustower' });
  m.object('ridge-trail-2', 'door', W - 1, 8, { to_map: 'tower-ridge', to_point: 'hill-trail', release: 'statustower' });
  m.object('ridge-trail', 'spawn', W - 2, 8, { facing: 'left' }); // back from Tower Ridge
  tree(m, 3, 4);
  tree(m, 16, 4, 'orange');
  tree(m, 3, 7, 'orange');
  tree(m, 16, 7);
  m.put('detail', 5, 8, TT(5), true); // bushes
  m.put('detail', 15, 2, TT(5), true);
  m.object('village-trail', 'spawn', 9, 8, { facing: 'up' }); // up from Junior Village
  m.object('preview-observatory', 'spawn', 10, 8, { facing: 'up' }); // a preview build's new game (NINES_PREVIEW)
  m.object('observatory-exit', 'spawn', 10, 7, { facing: 'down' });
  m.object('observatory-door', 'door', 10, 6, { to_map: 'observatory', to_point: 'entrance' });
  m.object('trail-down-1', 'door', 9, 9, { to_map: 'junior-village', to_point: 'observatory-trail' });
  m.object('trail-down-2', 'door', 10, 9, { to_map: 'junior-village', to_point: 'observatory-trail' });
  return m;
}

// ---- the observatory: the dome's hall, 15 x 10. Wall screens with dashboard-like panels on the back
// wall, the telescope in the middle, the lobby's cinema screen, Stella the keeper by the door and four
// desks (the quests' terminals, docs/plans/grafana-observatory.md section 3)
function observatory() {
  const m = interior(WOOD, { to_map: 'observatory-hill', to_point: 'observatory-exit' });
  m.tilesets = [...TILESETS, OBS_TILESET];
  m.release = 'observatory';
  signAt(m, 'screen-latency', 'detail', 2, 1, OB(OBS.screens.latency), 'sign.observatory.screen-latency');
  signAt(m, 'screen-traffic', 'detail', 3, 1, OB(OBS.screens.traffic), 'sign.observatory.screen-traffic');
  signAt(m, 'screen-uptime', 'detail', 4, 1, OB(OBS.screens.uptime), 'sign.observatory.screen-uptime');
  signAt(m, 'screen-logs', 'detail', 5, 1, OB(OBS.screens.logs), 'sign.observatory.screen-logs');
  // the cinema screen on the back wall, right of the telescope
  for (let y = 0; y < OBS.cinema.height; y++) for (let x = 0; x < OBS.cinema.width; x++) m.put('detail', 10 + x, y, OB(blockTile(OBS.cinema.first, x, y)), true);
  m.sign('cinema', 10, 0, OBS.cinema.width, OBS.cinema.height, { text: 'sign.observatory.cinema' });
  // the telescope under the slit
  m.put('detail', 7, 3, OB(OBS.telescope.top), true);
  m.put('detail', 7, 4, OB(OBS.telescope.bottom), true);
  m.sign('telescope', 7, 3, 1, 2, { text: 'sign.observatory.telescope' });
  // four desks with a monitor each: the quests' terminals (First light, Reading the stars, Logs in the
  // dark, Night watch)
  for (const [name, x, y, host] of [['desk-dashboard', 2, 4, 'dash-01'], ['desk-queries', 4, 4, 'lb-01'], ['desk-logs', 10, 5, 'checkout-01'], ['desk-alerts', 12, 5, 'mon-02']]) {
    table(m, x, y, { chair: false });
    m.put('props', x, y, N(14));
    m.object(name, 'terminal', x, y, { host });
  }
  m.put('detail', 13, 8, IN(17), true); // a plant by the door
  m.object('npc-1', 'spawn', 5, 7, { facing: 'right' }); // Stella, the keeper, by the door
  return m;
}

// ---- Tower Ridge: 20 x 10, east of Observatory Hill, behind the release flag statustower (REVIEW-
// betterstack.md). The status tower on its base on the crest, the trail in from the hill in the west.
function towerRidge() {
  const W = 20;
  const H = 10;
  const m = mapBuilder(W, H);
  m.tilesets = [...TILESETS, TOWER_TILESET];
  m.release = 'statustower';
  m.fill('ground', 0, 0, W, H, TT(0));
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const h = (x * 37 + y * 101) % 19;
    if (h === 0) m.put('ground', x, y, TT(1));
    else if (h === 9) m.put('ground', x, y, TT(2));
  }
  // the woods all round, open in the west where the trail comes in
  for (let x = 0; x < W; x++) {
    m.put('detail', x, 0, x % 2 ? TT(4) : TT(3), true);
    if (x < 4 || x > 15) tree(m, x, 1, x % 3 === 1 ? 'orange' : 'green');
    tree(m, x, H - 1, x % 4 === 2 ? 'orange' : 'green');
  }
  for (let y = 2; y < H - 1; y++) {
    tree(m, W - 1, y, y % 3 === 1 ? 'orange' : 'green');
    if (y < 7) tree(m, 0, y, y % 4 === 3 ? 'orange' : 'green');
  }
  // the tower over its base, the glass door in the middle of the base, the plate above the door
  const bx = 5;
  for (let y = 0; y < TOWER.tower.height; y++) for (let x = 0; x < TOWER.tower.width; x++) m.put('detail', bx + 3 + x, y, TW(towerTile(TOWER.tower.first, x, y)), true);
  for (let y = 0; y < TOWER.base.height; y++) for (let x = 0; x < TOWER.base.width; x++) m.put('detail', bx + x, 5 + y, TW(towerTile(TOWER.base.first, x, y)), true);
  m.put('detail', bx + 5, 6, U(285)); // the glass door
  m.solid(bx + 5, 6, false);
  const px = bx + Math.floor((TOWER.base.width - TOWER.plate.width) / 2);
  for (let k = 0; k < TOWER.plate.width; k++) m.put('props', px + k, 5, TW(TOWER.plate.en + k));
  m.sign('sign-statustower', px, 5, TOWER.plate.width, 2, { title: 'sign.statustower.label', text: 'sign.statustower.text' });
  // the path from the door down and west to the woods' edge
  m.fill('ground', bx + 5, 7, 1, 1, PATH[4]);
  m.fill('ground', 0, 8, bx + 6, 1, PATH[4]);
  m.fill('ground', 0, 7, 2, 1, PATH[4]);
  lamp(m, 3, 7);
  signAt(m, 'ridge-signpost', 'detail', 13, 8, TT(83), 'sign.tower-ridge.signpost');
  m.put('detail', 16, 4, TT(5), true); // bushes
  m.put('detail', 2, 3, TT(5), true);
  tree(m, 17, 6, 'orange');
  m.object('hill-trail', 'spawn', 1, 8, { facing: 'right' }); // in from Observatory Hill
  m.object('preview-statustower', 'spawn', bx + 5, 8, { facing: 'up' }); // a preview build's new game (NINES_PREVIEW)
  m.object('tower-exit', 'spawn', bx + 5, 7, { facing: 'down' });
  m.object('tower-door', 'door', bx + 5, 6, { to_map: 'status-tower', to_point: 'entrance' });
  m.object('trail-west-1', 'door', 0, 7, { to_map: 'observatory-hill', to_point: 'ridge-trail' });
  m.object('trail-west-2', 'door', 0, 8, { to_map: 'observatory-hill', to_point: 'ridge-trail' });
  return m;
}

// ---- the status tower: its hall, 15 x 10. The uptime board on the back wall, the status page screen,
// the pager and the heartbeat line beside it, the stairs up in the corner, Uma the keeper by the door and
// three desks (the quests' terminals: Red light, Needle in the logs, The honest page)
function statusTower() {
  const m = interior(WOOD, { to_map: 'tower-ridge', to_point: 'tower-exit' });
  m.tilesets = [...TILESETS, TOWER_TILESET];
  m.release = 'statustower';
  for (let y = 0; y < TOWER.board.height; y++) for (let x = 0; x < TOWER.board.width; x++) m.put('detail', 5 + x, y, TW(towerTile(TOWER.board.first, x, y)), true);
  m.sign('uptime-board', 5, 0, TOWER.board.width, TOWER.board.height, { text: 'sign.statustower.board' });
  signAt(m, 'screen-page', 'detail', 2, 1, TW(TOWER.screens.page), 'sign.statustower.screen-page');
  signAt(m, 'screen-pager', 'detail', 11, 1, TW(TOWER.screens.pager), 'sign.statustower.screen-pager');
  signAt(m, 'screen-heartbeat', 'detail', 12, 1, TW(TOWER.screens.heartbeat), 'sign.statustower.screen-heartbeat');
  for (const [name, x, y, host] of [['desk-monitors', 3, 4, 'mon-01'], ['desk-logs', 7, 4, 'shop-01'], ['desk-oncall', 11, 4, 'oncall-01']]) {
    table(m, x, y, { chair: false });
    m.put('props', x, y, N(14));
    m.object(name, 'terminal', x, y, { host });
  }
  m.put('detail', 1, 8, IN(17), true); // a plant by the door
  // the stairs up in the back-right corner, to a floor that is not open yet, and the standing sign in front of
  // them that says what comes there (Klara's copy of 16 Dec 2026): stairs and sign read the same text
  m.put('detail', 13, 1, TW(TOWER.stairs.upper), true);
  m.put('detail', 13, 2, TW(TOWER.stairs.lower), true);
  m.put('detail', 13, 3, TW(TOWER.stairs.sign), true);
  m.sign('stairs-up', 13, 1, 1, 3, { text: 'sign.statustower.stairs' });
  m.object('npc-1', 'spawn', 9, 7, { facing: 'left' }); // Uma, the keeper, by the door
  return m;
}

// ---- the server room: 15 x 10, one screen
function serverRoom() {
  const m = mapBuilder(15, 10);
  for (let y = 0; y < 10; y++) for (let x = 0; x < 15; x++) m.put('ground', x, y, (x + y) % 5 === 0 ? N(7) : N(6));
  for (let x = 0; x < 15; x++) {
    m.put('ground', x, 0, N(8), true);
    m.put('ground', x, 1, N(9), true);
    m.put('ground', x, 9, N(11), true);
  }
  for (let y = 0; y < 10; y++) {
    m.put('ground', 0, y, N(11), true);
    m.put('ground', 14, y, N(11), true);
  }
  m.put('ground', 7, 9, N(13)); // the way out
  m.solid(7, 9, false);
  signAt(m, 'rack-plan', 'detail', 7, 0, N(10), 'sign.server-room.whiteboard', 2); // the rack plan, above the aisle
  m.put('detail', 11, 1, N(14)); // a dashboard on the wall

  // two rows of racks with an aisle down the middle: row A along the back wall, row B by the door
  // (DESIGN.md, Racks and hosts). The hosts of a terminal rack are its quest's machine.
  rack(m, 2, 2, 'JV', 'A1', ['db-01', 'db-02']);
  rack(m, 3, 2, 'JV', 'A2', ['web-02', 'web-03']);
  rack(m, 4, 2, 'JV', 'A3', ['web-01']);
  rack(m, 5, 2, 'JV', 'A4', ['bakery-01']);
  rack(m, 9, 2, 'JV', 'A5', ['pb-staging-02']);
  rack(m, 10, 2, 'JV', 'A6', ['app-01']);
  rack(m, 11, 2, 'JV', 'A7', ['k8s-01', 'k8s-02']);
  rack(m, 12, 2, 'JV', 'A8', ['jump-01']);
  rack(m, 2, 5, 'JV', 'B1', ['backup-01']);
  rack(m, 3, 5, 'JV', 'B2', ['api-02']);
  rack(m, 4, 5, 'JV', 'B3', ['mail-01']);
  rack(m, 10, 5, 'JV', 'B4', ['log-01']);
  rack(m, 11, 5, 'JV', 'B5', ['api-03']);
  rack(m, 12, 5, 'JV', 'B6', ['mon-01']);

  // the admin desk
  m.put('detail', 1, 8, IN(324), true);
  m.put('detail', 2, 8, IN(326), true);
  m.put('props', 1, 8, N(14));
  m.put('detail', 13, 8, IN(16), true); // plant
  m.put('detail', 13, 2, IN(17), true);

  m.object('entrance', 'spawn', 7, 8, { facing: 'up' });
  m.object('exit', 'door', 7, 9, { to_map: 'junior-village', to_point: 'server-room-exit' });
  m.object('rack-web-01', 'terminal', 4, 3, { host: 'web-01' });
  m.object('rack-app-01', 'terminal', 10, 3, { host: 'app-01' });
  m.object('cameo-rack-1', 'terminal', 3, 6, { host: 'api-02' }); // spare racks: a guest quest uses this host
  m.object('cameo-rack-2', 'terminal', 11, 6, { host: 'api-03' });
  m.object('rack-k8s-01', 'terminal', 12, 3, { host: 'jump-01' }); // the Kubernetes jump host
  m.object('rack-bank-01', 'terminal', 9, 3, { host: 'pb-staging-02' }); // Polderbank's staging server, for the pentest
  m.object('rack-bakery-01', 'terminal', 5, 3, { host: 'bakery-01' }); // the bakery's web shop, for the contractor hotfix
  // the village website's server, for the expired certificate (release flag certQuest: with it off the loader
  // leaves the object out, and the rack is a rack like its neighbours)
  m.object('rack-web-02', 'terminal', 3, 3, { host: 'web-02', release: 'certQuest' });
  return m;
}

/** A tower: a flat roof over `floors` rows of brick wall with windows, the bottom row the street front. */
function tower(m, x0, y0, w, roofRows, floors, roof) {
  m.blob('ground', x0, y0, w, roofRows, roof, true);
  const rows = [[17, 18, 19], ...Array.from({ length: floors - 2 }, (_, i) => (i === 0 ? [44, 45, 46] : [71, 72, 73])), [98, 99, 100]];
  rows.forEach((tiles, r) => {
    const y = y0 + roofRows + r;
    for (let x = x0; x < x0 + w; x++) {
      const i = x === x0 ? 0 : x === x0 + w - 1 ? 2 : 1;
      m.put('ground', x, y, U(tiles[i]), true);
      // windows on every floor but the street front, every other column
      if (r > 0 && r < rows.length - 1 && x > x0 && x < x0 + w - 1 && (x - x0) % 2 === 1) m.put('detail', x, y, U(362));
    }
  });
}

/** A parked car seen from the side: two tiles wide, solid. */
function taxi(m, x, y) {
  m.put('detail', x, y, U(420), true);
  m.put('detail', x + 1, y, U(421), true);
}

/**
 * A parked taxi that takes you somewhere (Mark, 3 Dec 2026: "every taxi standing still should be
 * able to transport you"): the car, and a cab object over it that rides like the map's Ctrl+Cab
 * stand (src/core/taxi.ts parkedCabs). `look` is 'kenney' (the orange cab) or 'ctrl' (Ctrl+Cab's gold).
 */
function parkedCab(m, name, x, y, look = 'kenney') {
  if (look === 'ctrl') {
    m.put('detail', x, y, N(16), true);
    m.put('detail', x + 1, y, N(17), true);
  } else taxi(m, x, y);
  m.area(name, 'cab', x, y, 2, 1);
}

/** A lane of ambient traffic (src/world/traffic.ts): one row of road from x0 to x1, cars driving `dir`. */
function lane(m, name, x0, x1, y, dir, cars) {
  m.area(name, 'lane', x0, y, x1 - x0 + 1, 1, { dir, cars: String(cars) });
}

/**
 * A poster on a wall (DESIGN.md, A livelier world): its art on the props layer over the wall, so
 * the wall stays, and a sign that says what it says (sign.poster.<id>.title and .text). `art` is a
 * poster of tools/art/signs.mjs POSTERS, or 'poster' for the plain one.
 */
function poster(m, id, x, y, art) {
  m.put('props', x, y, S(art === 'poster' ? SIGNS.poster : SIGNS.posters[art]), true);
  m.sign(`poster-${id}`, x, y, 1, 1, { title: `sign.poster.${id}.title`, text: `sign.poster.${id}.text` });
}

/** The night bus (DESIGN.md, Kraakwijk): Kenney's green van, two tiles long. */
function nightBus(m, x, y) {
  m.put('detail', x, y, U(453), true);
  m.put('detail', x + 1, y, U(454), true);
}

// ---- Medior City: 44 x 34, a bigger, busier town east of the village (DESIGN.md, Medior City)
function mediorCity() {
  const W = 44;
  const H = 34;
  const m = mapBuilder(W, H);
  const PAVE = SIDEWALK[4];
  m.fill('ground', 0, 0, W, H, PAVE);

  // the edge of town: trees to the north, south and east; the road west to Junior Village open
  for (let x = 0; x < W; x++) {
    m.put('detail', x, 0, x % 2 ? TT(4) : TT(3), true);
    tree(m, x, 1, x % 3 === 0 ? 'orange' : 'green');
    tree(m, x, H - 1, x % 4 === 1 ? 'orange' : 'green');
  }
  for (let y = 2; y < H - 1; y++) {
    if (y < 13 || y > 16) tree(m, 0, y, y % 3 === 0 ? 'orange' : 'green');
    if (y < 13 || y > 17) tree(m, W - 1, y, y % 4 === 2 ? 'orange' : 'green');
  }
  // the back alley behind the buildings (y 2 and 3) is paved; the north trees close it off
  for (let x = 1; x < W - 1; x++) m.put('ground', x, 1, TT(0));

  // the boulevard: three lanes of asphalt west to east, sidewalks on both sides
  m.fill('ground', 0, 14, W, 3, U(406));
  for (let x = 1; x < W - 1; x += 2) m.put('ground', x, 15, U(433)); // the centre line
  for (const x of [15, 16]) for (let y = 14; y <= 16; y++) m.put('ground', x, y, U(432)); // a zebra crossing
  for (const x of [33, 34]) for (let y = 14; y <= 16; y++) m.put('ground', x, y, U(432));
  m.fill('ground', 1, 13, W - 2, 1, SIDEWALK[7]);
  m.fill('ground', 1, 17, W - 2, 1, SIDEWALK[1]);
  parkedCab(m, 'cab-boulevard', 22, 16); // parked taxis: each rides like the stand
  parkedCab(m, 'cab-bakery', 37, 14);
  m.put('detail', 8, 16, U(426), true); // a van, nose first
  // the road east to Senior Metropolis is closed until Noor's interview: the barriers across the
  // boulevard are the gate (doors with town: senior), drawn on the props layer, which the world
  // clears once the road is open (WorldScene, src/world/grid.ts closedGates)
  m.put('detail', W - 1, 13, U(221), true);
  m.put('detail', W - 1, 17, U(221), true);
  for (const y of [14, 15, 16]) m.put('props', W - 1, y, U(222));
  signAt(m, 'metropolis-sign', 'detail', W - 3, 13, TT(83), 'sign.city.metropolis-sign'); // a signpost: Senior Metropolis

  // north side, west to east: the Career Office, The Stack (co-working and colocation), the
  // Grachtgarant tower, the Byte Bakery
  building(m, 3, 5, 8, 4, ROOF_SAND, WALLS.clay);
  for (let x = 3; x < 11; x++) m.put('detail', x, 9, x === 3 ? U(328) : x === 10 ? U(332) : U(329)); // awning
  m.put('detail', 4, 10, U(386));
  m.put('detail', 5, 10, U(387));
  m.put('detail', 6, 10, U(284)); // the Career Office's double door
  m.put('detail', 7, 10, U(284));
  m.solid(6, 10, false);
  m.solid(7, 10, false);
  m.put('detail', 8, 10, U(387));
  m.put('detail', 9, 10, U(388));
  facadeSign(m, 'career-office', 4, 8, 3);

  building(m, 12, 4, 11, 5, ROOF_SLATE, WALLS.brick);
  for (const x of [13, 15, 19, 21]) m.put('detail', x, 9, U(362));
  for (const x of [13, 14, 15]) m.put('detail', x, 10, U(359 + (x - 13)));
  for (const x of [19, 20, 21]) m.put('detail', x, 10, U(359 + (x - 19)));
  m.put('detail', 17, 10, U(285)); // The Stack's glass door
  m.solid(17, 10, false);
  m.put('above', 14, 4, U(333)); // rooftop units
  m.put('above', 20, 5, U(334));
  m.put('detail', 18, 10, N(14)); // a status screen in the window
  facadeSign(m, 'the-stack', 16, 9, 2);

  tower(m, 25, 4, 8, 2, 5, ROOF_SLATE);
  m.put('detail', 28, 10, U(285)); // the insurer's lobby
  m.put('detail', 29, 10, U(285));
  m.solid(28, 10, false);
  m.solid(29, 10, false);
  m.put('detail', 26, 10, U(305), true); // mailbox
  facadeSign(m, 'grachtgarant', 26, 9, 2);

  building(m, 35, 6, 6, 3, ROOF_SAND, WALLS.brick);
  for (let x = 35; x < 41; x++) m.put('detail', x, 9, x === 35 ? U(328) : x === 40 ? U(332) : U(330));
  m.put('detail', 36, 10, U(386));
  m.put('detail', 37, 10, U(283)); // the bakery door
  m.solid(37, 10, false);
  m.put('detail', 38, 10, U(387));
  m.put('detail', 39, 10, U(388));
  facadeSign(m, 'bakery', 35, 8, 3);

  // the gap between The Stack and the tower leads to the back alley
  m.put('detail', 23, 3, U(280), true); // bins in the alley
  m.put('detail', 24, 2, U(279), true);
  m.put('detail', 11, 3, U(278), true);
  // Mo's corner, behind the tower: a crate with a laptop
  m.put('detail', 31, 2, U(250), true);

  // street furniture on the north sidewalk
  for (const x of [2, 11, 24, 34, 41]) lamp(m, x, 12);
  m.put('detail', 14, 12, U(270), true); // bench
  m.put('detail', 32, 12, U(301), true); // planter
  signAt(m, 'bus-stop', 'detail', 22, 12, U(166), 'sign.city.bus-stop');

  // south side: the plaza with its fountain, west
  m.blob('ground', 2, 19, 20, 12, SIDEWALK);
  m.blob('ground', 9, 23, 5, 4, WATER, true);
  for (const [x, y] of [[4, 20], [19, 20], [4, 29], [19, 29]]) tree(m, x, y, (x + y) % 2 ? 'green' : 'orange');
  m.put('detail', 11, 22, U(270), true); // benches round the fountain
  m.put('detail', 11, 27, U(271), true);
  m.put('detail', 8, 24, U(381), true);
  m.put('detail', 14, 24, U(381), true);
  // the café terrace on the plaza, where Lars reviews code
  for (const [x, y] of [[6, 21], [16, 21]]) m.put('detail', x, y, IN(7), true);
  m.put('props', 6, 21, N(5));
  m.put('detail', 16, 21, IN(7), true);
  m.put('detail', 7, 21, IN(83), true);
  m.put('detail', 17, 21, IN(82), true);
  // Hugo's whiteboard on the plaza
  signAt(m, 'hugo-whiteboard', 'detail', 6, 28, N(10), 'sign.city.whiteboard');
  m.put('detail', 16, 28, U(291), true); // potted trees
  m.put('detail', 3, 25, U(292), true);

  // trees and a bench along the south sidewalk
  for (const x of [3, 12, 26, 38]) lamp(m, x, 18);
  m.put('detail', 22, 18, U(270), true);
  m.put('detail', 9, 18, U(302), true);
  m.put('detail', 30, 18, U(301), true);

  // the car park, south-east, with its pay station
  m.blob('ground', 24, 19, 18, 7, SIDEWALK);
  for (let x = 26; x < 40; x += 2) {
    m.put('ground', x, 20, U(437));
    m.put('ground', x + 1, 20, U(438));
  }
  signAt(m, 'car-park-sign', 'detail', 25, 20, U(442), 'sign.city.parking'); // P
  parkedCab(m, 'cab-car-park', 28, 20);
  parkedCab(m, 'cab-car-park-2', 30, 20, 'ctrl');
  m.put('detail', 34, 20, U(427), true); // a van, from behind
  m.put('detail', 33, 23, U(282), true); // the pay station
  m.put('props', 33, 23, N(5));

  // the park, south-east: grass and trees
  m.fill('ground', 23, 27, 20, 6, TT(0));
  for (let y = 27; y < 33; y++) for (let x = 23; x < 43; x++) {
    const h = (x * 31 + y * 17) % 13;
    if (h === 0) m.put('ground', x, y, TT(1));
    else if (h === 6) m.put('ground', x, y, TT(2));
  }
  for (const [x, y] of [[25, 29], [29, 31], [36, 28], [40, 31], [33, 30]]) tree(m, x, y, (x + y) % 3 ? 'green' : 'orange');
  m.put('detail', 38, 29, TT(5), true);
  m.put('detail', 27, 28, U(381), true);

  // the swag shop on the car park's east side, its counter in the shop window, a mirror on the wall
  // (DESIGN.md, Swag shop)
  building(m, 36, 19, 6, 3, ROOF_SAND, WALLS.brick);
  for (let x = 36; x < 42; x++) m.put('detail', x, 22, x === 36 ? U(328) : x === 41 ? U(332) : U(329)); // awning
  m.put('detail', 37, 23, N(23)); // a clothes rail in the window
  m.put('detail', 38, 23, U(387)); // the shop window, where the counter is (no door: nothing to walk into)
  m.put('detail', 40, 23, N(19)); // the mirror
  // the taxi stand on the boulevard by the Career Office (DESIGN.md, Taxi)
  m.put('detail', 5, 14, N(16), true);
  m.put('detail', 6, 14, N(17), true);
  // the night bus to Kraakwijk waits at the bus stop (DESIGN.md, Kraakwijk): a small green bus in
  // the north lane
  nightBus(m, 19, 14);

  // spawn points and objects
  m.object('village-road', 'spawn', 2, 15, { facing: 'right' });
  // west to the village's main street; with the world map, west is Uplink Road (below), the way the player came
  m.object('back-to-village-1', 'door', 0, 14, { to_map: 'junior-village', to_point: 'medior-road-exit', unless: 'worldMap' });
  m.object('back-to-village-2', 'door', 0, 15, { to_map: 'junior-village', to_point: 'medior-road-exit', unless: 'worldMap' });
  m.object('stack-exit', 'spawn', 17, 11, { facing: 'down' });
  m.object('stack-door', 'door', 17, 10, { to_map: 'the-stack', to_point: 'entrance' });
  m.object('career-exit', 'spawn', 7, 11, { facing: 'down' });
  m.object('career-door-1', 'door', 6, 10, { to_map: 'career-office', to_point: 'entrance' });
  m.object('career-door-2', 'door', 7, 10, { to_map: 'career-office', to_point: 'entrance' });
  m.object('grachtgarant-exit', 'spawn', 28, 11, { facing: 'down' });
  m.object('grachtgarant-door-1', 'door', 28, 10, { to_map: 'grachtgarant-lobby', to_point: 'entrance' });
  m.object('grachtgarant-door-2', 'door', 29, 10, { to_map: 'grachtgarant-lobby', to_point: 'entrance' });
  m.object('bakery-exit', 'spawn', 37, 11, { facing: 'down' });
  m.object('bakery-door', 'door', 37, 10, { to_map: 'byte-bakery', to_point: 'entrance' });
  m.object('npc-1', 'spawn', 8, 12); // Petra, the career coach, at the Career Office
  m.object('npc-2', 'spawn', 6, 22); // Lars, at the café terrace
  m.object('npc-3', 'spawn', 17, 24); // Amara, by the fountain
  m.object('npc-4', 'spawn', 20, 26); // Kim, on the plaza
  m.object('npc-5', 'spawn', 7, 28); // Hugo, at his whiteboard
  m.object('npc-6', 'spawn', 30, 12); // Marieke, in front of the Grachtgarant tower
  m.object('npc-7', 'spawn', 30, 2); // Mo, in the back alley
  m.object('cameo-1', 'spawn', 38, 12);
  m.object('cameo-2', 'spawn', 31, 29);
  m.object('npc-8', 'spawn', 4, 12); // the learning-branches board, where the road from the village comes in
  m.object('npc-9', 'spawn', 36, 17); // Selin, network engineer, on the boulevard
  m.object('garage-pay-station', 'terminal', 33, 23, { host: 'pay-03' });
  m.object('swag-shop', 'shop', 38, 23, { shop: 'swag' });
  m.object('swag-mirror', 'wardrobe', 40, 23);
  m.object('taxi', 'taxi', 5, 14, { town: 'medior' });
  m.object('taxi-stand', 'spawn', 5, 13, { facing: 'down' });
  m.object('night-bus', 'taxi', 19, 14, { town: 'medior', line: 'night-bus' });
  m.object('night-bus-stop', 'spawn', 20, 13, { facing: 'down' });
  // the gate to Senior Metropolis (DESIGN.md, Senior Metropolis): Noor, and the road back from it
  m.object('gate-senior', 'spawn', W - 2, 13, { facing: 'down' });
  // the world map's M2 (release flag worldMap; docs/explanation/world-map.md): Ingrid's interview moved into
  // the city, on the plaza; Marloes, the Delivery Leader, in front of The Stack
  m.object('npc-10', 'spawn', 12, 20, { facing: 'down', release: 'worldMap' }); // Ingrid, at a whiteboard on the plaza
  m.object('npc-11', 'spawn', 20, 12, { facing: 'down', release: 'worldMap' }); // Marloes, the Delivery Leader
  m.object('metropolis-road-exit', 'spawn', W - 2, 15, { facing: 'left' });
  for (const y of [14, 15, 16]) m.object(`road-to-metropolis-${y - 13}`, 'door', W - 1, y, { to_map: 'senior-metropolis', to_point: 'city-road', town: 'senior' });

  // a livelier city (DESIGN.md, A livelier world): posters on the north side, cars on the boulevard
  poster(m, 'mc-career', 10, 10, 'poster'); // the Career Office
  poster(m, 'mc-dns', 22, 10, 'meetup'); // The Stack
  poster(m, 'mc-grachtgarant', 31, 10, 'hiring'); // the Grachtgarant tower
  poster(m, 'mc-bakery', 40, 10, 'cafe'); // the Byte Bakery
  lane(m, 'lane-east', 1, 42, 15, 'right', 3);
  lane(m, 'lane-west', 24, 42, 16, 'left', 1);
  // the world map (release flag worldMap): two short road battles in town (Stijn at his food truck, Bregje on a
  // bench), and the way west back onto Uplink Road, where the road from the village comes in
  m.object('npc-12', 'spawn', 40, 27, { facing: 'left', release: 'worldMap' });
  m.object('npc-13', 'spawn', 14, 29, { facing: 'up', release: 'worldMap' });
  for (const y of [14, 15]) m.object(`back-to-uplink-${y - 13}`, 'door', 0, y, { to_map: 'uplink-road', to_point: 'medior-road', release: 'worldMap', barrier: 'none' });
  return m;
}

// ---- The Stack: co-working desks on the left, a small colocation floor on the right. 20 x 12
function theStack() {
  const W = 20;
  const H = 12;
  const m = mapBuilder(W, H);
  // wooden boards under the desks, the raised floor of the colocation room on the right
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) m.put('ground', x, y, x >= 13 ? ((x + y) % 5 === 0 ? N(7) : N(6)) : IN(24));
  for (let x = 0; x < W; x++) {
    m.put('ground', x, 0, N(8), true);
    m.put('ground', x, 1, N(9), true);
    m.put('ground', x, H - 1, N(11), true);
  }
  for (let y = 0; y < H; y++) {
    m.put('ground', 0, y, N(11), true);
    m.put('ground', W - 1, y, N(11), true);
  }
  // the glass wall of the colocation floor, with a door gap
  for (let y = 2; y < H - 1; y++) if (y !== 6) m.put('ground', 12, y, N(11), true);
  m.put('ground', 9, H - 1, N(13)); // the way out
  m.solid(9, H - 1, false);
  signAt(m, 'desk-booking', 'detail', 3, 0, N(10), 'sign.the-stack.whiteboard', 2); // a whiteboard
  m.put('detail', 8, 1, N(14)); // a dashboard

  // desks: a table with a laptop, a chair
  const desk = (x, y, laptop = true) => {
    m.put('detail', x, y, IN(7), true);
    if (laptop) m.put('props', x, y, N(5));
  };
  desk(3, 3);
  desk(7, 3);
  desk(3, 7);
  desk(7, 7);
  desk(10, 4); // the cloud desk (Bram's drift)
  desk(10, 8); // the billing team's second jump host (an OOMKilled worker)
  desk(5, 9); // the platform desk (a Service without endpoints)
  m.put('detail', 4, 3, IN(83), true);
  m.put('detail', 8, 3, IN(83), true);
  m.put('detail', 4, 7, IN(83), true);
  m.put('detail', 1, 9, IN(16), true); // plants
  m.put('detail', 11, 9, IN(17), true);
  m.put('detail', 1, 2, IN(16), true);

  // the colocation floor: two rows of racks (DESIGN.md, Racks and hosts)
  rack(m, 14, 3, 'MC', 'A1', ['fs-01']);
  rack(m, 15, 3, 'MC', 'A2', ['fs-02']);
  rack(m, 16, 3, 'MC', 'A3', ['backup-02']);
  rack(m, 17, 3, 'MC', 'A4', ['db-03']);
  rack(m, 14, 7, 'MC', 'B1', ['web-04', 'web-05']);
  rack(m, 15, 7, 'MC', 'B2', ['cache-01']);
  rack(m, 17, 7, 'MC', 'B3', ['portal-01']);
  m.put('detail', 18, 10, IN(16), true);

  m.object('entrance', 'spawn', 9, 10, { facing: 'up' });
  m.object('exit', 'door', 9, 11, { to_map: 'medior-city', to_point: 'stack-exit' });
  m.object('npc-1', 'spawn', 6, 4); // Ruben, DevOps
  m.object('npc-2', 'spawn', 2, 7); // Esra, the pentester
  m.object('npc-3', 'spawn', 9, 6); // Jesse, the app team lead
  m.object('npc-4', 'spawn', 16, 6); // Wim, systems, on the colocation floor
  m.object('stack-desk-ci', 'terminal', 7, 3, { host: 'ci-02' }); // Ruben's pipeline
  m.object('stack-desk-pentest', 'terminal', 3, 7, { host: 'shop-stg-01' }); // the assessment laptop
  m.object('stack-jump-k8s', 'terminal', 7, 7, { host: 'jump-02' }); // the Kubernetes jump host
  m.object('stack-rack-storage', 'terminal', 15, 4, { host: 'fs-02' }); // the file server with the RAID
  m.object('stack-rack-portal', 'terminal', 17, 8, { host: 'portal-01' }); // Grachtgarant's portal, colocated
  m.object('cameo-desk-1', 'terminal', 3, 3, { host: 'dev-01' }); // a spare desk for a terminal cameo
  m.object('npc-5', 'spawn', 11, 5); // Bram, cloud platform engineer
  m.object('stack-desk-cloud', 'terminal', 10, 4, { host: 'ops-02' }); // Bram's console and the OpenTofu code
  m.object('stack-jump-billing', 'terminal', 10, 8, { host: 'jump-04' }); // billing's report worker
  m.object('stack-desk-platform', 'terminal', 5, 9, { host: 'jump-03' }); // the platform team's desk
  return m;
}

// ---- interiors: every building with a door can be entered (DESIGN.md, Signs and doors)

/** A table with a chair, optionally a laptop on it. */
function table(m, x, y, { laptop = false, chair = 'left' } = {}) {
  m.put('detail', x, y, IN(7), true);
  if (laptop) m.put('props', x, y, N(5));
  if (chair) m.put('detail', chair === 'left' ? x - 1 : x + 1, y, chair === 'left' ? IN(83) : IN(82), true);
}

/** A counter: left end, middle, right end (the kitchen counters of Roguelike Indoors). */
function counter(m, x0, y, w) {
  for (let x = x0; x < x0 + w; x++) m.put('detail', x, y, x === x0 ? IN(324) : x === x0 + w - 1 ? IN(326) : IN(325), true);
}

// Junior Village's office: desks on the left, the meeting room table on the right
function villageOffice() {
  const m = interior(WOOD, { to_map: 'junior-village', to_point: 'office-exit' });
  signAt(m, 'office-board', 'detail', 3, 1, S(SIGNS.board), 'sign.office.board');
  signAt(m, 'meeting-whiteboard', 'detail', 10, 1, N(10), 'sign.office.whiteboard');
  m.put('detail', 6, 1, N(14)); // a dashboard
  table(m, 3, 4, { laptop: true });
  table(m, 3, 6, { laptop: true });
  table(m, 6, 4, { laptop: true });
  // the meeting room: a long table with chairs round it
  for (const x of [9, 10, 11]) m.put('detail', x, 4, IN(7), true);
  m.put('detail', 8, 4, IN(83), true);
  m.put('detail', 12, 4, IN(82), true);
  m.put('detail', 13, 2, IN(17), true); // plants
  m.put('detail', 1, 8, IN(16), true);
  m.object('meeting-room', 'battle', 10, 4); // Daan's Friday meeting
  m.object('npc-1', 'spawn', 5, 6); // Iris, at her desk
  return m;
}

// the Homelab Store: shelves along the back wall, the counter in the middle
function homelabStore() {
  const m = interior(WOOD, { to_map: 'junior-village', to_point: 'store-exit' });
  // counters with stock along the back wall
  for (const [x, t] of [[2, 329], [3, 330], [4, 331], [10, 331], [11, 329], [12, 330]]) m.put('detail', x, 2, IN(t), true);
  signAt(m, 'store-poster', 'detail', 7, 1, S(SIGNS.poster), 'sign.homelab-store.poster');
  counter(m, 5, 5, 5);
  m.put('props', 6, 5, N(12)); // a Raspberry Pi on the counter
  m.put('props', 8, 5, N(5)); // the till
  m.put('detail', 13, 8, IN(16), true);
  m.object('counter', 'shop', 7, 5); // the counter opens the shop
  return m;
}

// Medior City's Career Office: Fatima's front desk, chairs to wait on, a poster of the six paths
// ---- the library and study hall in Junior Village (DESIGN.md, Certificates and the library):
// bookcases per topic along the back wall, the study desks of the four Junior badges and
// Willemijn, who takes their exams, on the left; the magazine table and Ans's desk on the right
const SHELVES = ['linux', 'networking', 'git', 'cicd', null, null, null, null, null, 'security', 'kubernetes', 'cloud'];
const JUNIOR_STUDIES = ['shell-scout', 'commit-keeper', 'cluster-cadet', 'cloud-pathfinder'];
function library() {
  const m = interior(WOOD, { to_map: 'junior-village', to_point: 'library-exit' });
  SHELVES.forEach((shelf, i) => {
    if (!shelf) return;
    m.put('detail', 1 + i, 2, N(28 + (i % 2)), true);
    m.object(`bookcase-${shelf}`, 'bookcase', 1 + i, 2, { shelf });
  });
  signAt(m, 'library-board', 'detail', 7, 1, S(SIGNS.board), 'sign.library.board'); // the notice board: how it works
  JUNIOR_STUDIES.forEach((badge, i) => {
    m.put('detail', 1 + i, 5, N(31), true);
    m.object(`study-${badge}`, 'study', 1 + i, 5, { badge });
  });
  m.object('npc-1', 'spawn', 2, 7, { facing: 'up' }); // Willemijn, the study hall's examiner
  // the magazine table with two chairs
  m.put('detail', 9, 5, N(30), true);
  m.object('magazines', 'magazines', 9, 5);
  m.put('detail', 8, 5, IN(83), true);
  m.put('detail', 10, 5, IN(82), true);
  // Ans's desk: the library counter, with Ans behind it
  m.put('detail', 11, 7, N(27), true);
  m.put('detail', 12, 7, N(27), true);
  m.object('npc-2', 'spawn', 12, 6, { facing: 'down' });
  m.put('detail', 13, 2, IN(16), true); // plants
  m.put('detail', 13, 8, IN(17), true);
  // the archive by the Git shelf (the first commit): a framed printout of the 1991 post on the wall,
  // the archive terminal on a table under it, and Hidde, who keeps the archive, beside the board
  signAt(m, 'archive-plaque', 'detail', 5, 1, S(SIGNS.poster), 'sign.library.archive-plaque');
  table(m, 6, 2, { laptop: true, chair: false });
  m.object('archive-terminal', 'terminal', 6, 2, { host: 'archive-01' });
  m.object('npc-3', 'spawn', 8, 2, { facing: 'down' }); // Hidde, keeper of the archive
  return m;
}

const MEDIOR_STUDIES = ['manifest-mechanic', 'cloud-cartographer', 'threat-spotter'];
function careerOffice() {
  const m = interior(WOOD, { to_map: 'medior-city', to_point: 'career-exit' });
  signAt(m, 'paths-poster', 'detail', 3, 1, S(SIGNS.poster), 'sign.career-office.poster');
  counter(m, 6, 3, 3);
  m.put('props', 7, 3, N(14));
  for (const x of [2, 3, 4]) m.put('detail', x, 6, IN(83), true); // waiting chairs
  m.put('detail', 12, 2, IN(16), true);
  m.put('detail', 12, 7, IN(17), true);
  m.object('npc-1', 'spawn', 7, 2); // Fatima, behind the desk
  // the Medior badges' study desks, and Gerrit, who takes their exams (DESIGN.md, Certificates)
  MEDIOR_STUDIES.forEach((badge, i) => {
    m.put('detail', 9 + i, 5, N(31), true);
    m.object(`study-${badge}`, 'study', 9 + i, 5, { badge });
  });
  m.object('npc-2', 'spawn', 10, 7, { facing: 'up' }); // Gerrit, the exam desk
  // the hands-on exam desks of the four certificates (DESIGN.md, Badges, certificates and the
  // library): CK8A, CK8D, FCSA, FCE, a laptop each, and the notice that says which is which
  signAt(m, 'exams-notice', 'detail', 1, 1, S(SIGNS.board), 'sign.career-office.exams');
  [1, 2, 3, 4].forEach((n) => {
    table(m, n, 3, { laptop: true, chair: false });
    m.object(`exam-desk-${n}`, 'terminal', n, 3, { host: `exam-0${n}` });
  });
  return m;
}

// Grachtgarant's ground floor: the reception desk and the directory
function grachtgarantLobby() {
  const m = interior((x, y) => ((x + y) % 2 === 0 ? N(6) : N(7)), { to_map: 'medior-city', to_point: 'grachtgarant-exit' });
  signAt(m, 'directory', 'detail', 11, 1, S(SIGNS.board), 'sign.grachtgarant.board');
  counter(m, 4, 4, 4);
  m.put('props', 5, 4, N(14));
  m.put('detail', 1, 2, IN(16), true); // plants
  m.put('detail', 13, 2, IN(17), true);
  m.put('detail', 10, 6, U(270), true); // a bench to wait on
  m.put('detail', 11, 6, U(271), true);
  m.object('npc-1', 'spawn', 6, 3); // Ruud, at reception
  // Hester's table by the window: the tape case's laptop (DESIGN.md, The tape case)
  table(m, 11, 4, { laptop: true, chair: false });
  m.object('case-laptop', 'terminal', 11, 4, { host: 'case-01' });
  m.object('npc-2', 'spawn', 12, 4, { facing: 'left' }); // Hester, Medior City police
  return m;
}

// the Byte Bakery: the counter with the bread, two tables, the menu board
function byteBakery() {
  const m = interior(WOOD, { to_map: 'medior-city', to_point: 'bakery-exit' });
  signAt(m, 'menu-board', 'detail', 9, 1, S(SIGNS.board), 'sign.bakery.board');
  counter(m, 5, 3, 5);
  for (const [x, t] of [[2, 329], [3, 330], [11, 331], [12, 329]]) m.put('detail', x, 2, IN(t), true); // shelves with jars and bags
  table(m, 3, 6, { chair: 'left' });
  table(m, 11, 6, { chair: 'right' });
  m.put('detail', 13, 8, IN(16), true);
  m.object('npc-1', 'spawn', 7, 2); // Lotte, the baker
  m.object('coffee-counter', 'shop', 6, 3, { shop: 'bakery', release: 'worldMap' }); // coffee to go, for a fight
  return m;
}

// ---- Café Localhost: the meme internet café in Junior Village. 15 x 10, one screen
// (DESIGN.md, The meme café): the counter with Dewi, three tables with PCs, the meme board on the
// wall, the jukebox in the corner, the Wi-Fi router by the window.
function cafeLocalhost() {
  const W = 15;
  const H = 10;
  const m = mapBuilder(W, H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) m.put('ground', x, y, IN(24));
  for (let x = 0; x < W; x++) {
    m.put('ground', x, 0, N(8), true);
    m.put('ground', x, 1, N(9), true);
    m.put('ground', x, H - 1, N(11), true);
  }
  for (let y = 0; y < H; y++) {
    m.put('ground', 0, y, N(11), true);
    m.put('ground', W - 1, y, N(11), true);
  }
  m.put('ground', 7, H - 1, N(13)); // the way out
  m.solid(7, H - 1, false);
  m.put('detail', 3, 1, N(21)); // the meme board
  signAt(m, 'cafe-neon', 'detail', 8, 1, N(25), 'sign.cafe-localhost.neon'); // the café's neon sign
  m.put('detail', 12, 2, N(20), true); // the jukebox
  m.put('detail', 1, 3, N(22), true); // the counter with the espresso machine
  m.put('detail', 1, 4, N(27), true);
  m.put('detail', 1, 5, N(27), true);
  for (const x of [4, 7, 10]) {
    m.put('detail', x, 6, IN(7), true); // tables with a PC
    m.put('props', x, 6, N(14));
  }
  m.put('detail', 13, 5, IN(7), true); // the router's table by the window
  m.put('props', 13, 5, N(26));
  m.put('detail', 1, 8, IN(16), true); // plants
  m.put('detail', 13, 8, IN(17), true);
  // Otto's corner table by the jukebox: the stroopwafel case's laptop (DESIGN.md, The stroopwafel case)
  table(m, 12, 4, { laptop: true, chair: false });
  // the café's own arcade cabinet by the window, One-liner Junior (DESIGN.md, The meme café)
  m.put('detail', 13, 2, N(37), true);

  m.object('entrance', 'spawn', 7, 8, { facing: 'up' });
  m.object('exit', 'door', 7, 9, { to_map: 'junior-village', to_point: 'cafe-exit' });
  m.object('npc-1', 'spawn', 2, 4); // Dewi, in front of the counter
  m.object('npc-2', 'spawn', 5, 6); // Cora, the cert hunter
  m.object('npc-3', 'spawn', 8, 6); // Joep, it works on his machine
  m.object('npc-4', 'spawn', 11, 6); // Max, the 10x engineer
  m.object('npc-5', 'spawn', 6, 3); // Bert, off and on again
  m.object('npc-6', 'spawn', 9, 3); // Ari, Arch by the way
  m.object('npc-7', 'spawn', 13, 7); // Ilse, it depends
  m.object('npc-8', 'spawn', 3, 8); // Tabitha, tabs
  m.object('meme-board', 'board', 3, 1);
  // the counter's coffee to go, for a fight (the turn layer's backpack; release flag worldMap)
  m.object('coffee-counter', 'shop', 1, 5, { shop: 'cafe', release: 'worldMap' });
  m.object('jukebox', 'jukebox', 12, 2);
  m.object('cafe-router', 'terminal', 13, 5, { host: 'cafe-gw-01' });
  m.object('case-laptop', 'terminal', 12, 4, { host: 'case-00' });
  m.object('cabinet-one-liner-junior', 'arcade', 13, 2, { game: 'one-liner-junior' });
  m.object('npc-9', 'spawn', 11, 4, { facing: 'right' }); // Otto, the village's community officer
  return m;
}

// ---- Senior Metropolis: 52 x 40, the third town, east of Medior City (DESIGN.md, Senior
// Metropolis). Denser and taller: a boulevard west to east, an avenue north to south, a second
// street in the south and a park. North-west the financial quarter (Stuiverstroom, the Conflict
// Marker bar), north-east the hosting park (Rackwerf, Data centre MX), south-west the SOC and
// Kernel Koffie, south-east the arcade and a plaza. Every door leads in (DESIGN.md, Signs and doors).
function seniorMetropolis() {
  const W = 52;
  const H = 40;
  const m = mapBuilder(W, H);
  const PAVE = SIDEWALK[4];
  const ROAD = U(406);
  m.fill('ground', 0, 0, W, H, PAVE);

  // the edge of the city: trees north, south and east; the boulevard west open to Medior City
  for (let x = 0; x < W; x++) {
    m.put('detail', x, 0, x % 2 ? TT(4) : TT(3), true);
    m.put('ground', x, 1, TT(0));
    tree(m, x, 1, x % 3 === 2 ? 'orange' : 'green');
    tree(m, x, H - 1, x % 4 === 3 ? 'orange' : 'green');
  }
  for (let y = 2; y < H - 1; y++) {
    if (y < 13 || y > 17) tree(m, 0, y, y % 3 === 1 ? 'orange' : 'green');
    tree(m, W - 1, y, y % 4 === 0 ? 'orange' : 'green');
  }
  m.put('detail', 0, 13, U(301), true); // planters where the city starts
  m.put('detail', 0, 17, U(302), true);

  // the boulevard (three lanes, west to east), the avenue (two lanes, north to south) and the
  // south street; sidewalks along them
  m.fill('ground', 0, 14, W - 1, 3, ROAD);
  for (let x = 1; x < W - 1; x += 2) if (x < 24 || x > 27) m.put('ground', x, 15, U(433));
  m.fill('ground', 1, 13, W - 2, 1, SIDEWALK[7]);
  m.fill('ground', 1, 17, W - 2, 1, SIDEWALK[1]);
  m.fill('ground', 25, 2, 2, H - 3, ROAD);
  m.fill('ground', 1, 29, W - 2, 2, ROAD);
  for (let x = 2; x < W - 2; x += 2) if (x < 24 || x > 27) m.put('ground', x, 29, U(433));
  for (const [x0, y0] of [[22, 14], [28, 14], [22, 29], [28, 29]]) for (let y = y0; y < y0 + (y0 === 14 ? 3 : 2); y++) for (const x of [x0, x0 + 1]) m.put('ground', x, y, U(432)); // zebra crossings

  // north-west, the financial quarter: the Stuiverstroom tower and the Conflict Marker bar
  tower(m, 3, 2, 9, 2, 8, ROOF_SLATE);
  m.put('detail', 7, 11, U(285)); // Stuiverstroom's glass door
  m.solid(7, 11, false);
  m.put('detail', 4, 12, U(305), true); // mailbox
  facadeSign(m, 'stuiverstroom', 5, 10, 2);
  m.put('above', 5, 2, U(333));
  m.put('above', 9, 3, U(334));

  building(m, 14, 6, 8, 4, ROOF_SAND, WALLS.brick);
  for (let x = 14; x < 22; x++) m.put('detail', x, 10, x === 14 ? U(328) : x === 21 ? U(332) : U(330)); // awning
  m.put('detail', 15, 11, U(386));
  m.put('detail', 16, 11, U(387));
  m.put('detail', 18, 11, U(283)); // the bar's door
  m.solid(18, 11, false);
  m.put('detail', 19, 11, U(387));
  m.put('detail', 20, 11, U(388));
  facadeSign(m, 'conflictmarker', 16, 9, 3);

  // north-east, the hosting park: the Rackwerf tower and Data centre MX behind its fence
  tower(m, 29, 2, 8, 2, 8, ROOF_SLATE);
  m.put('detail', 32, 11, U(285)); // Rackwerf's door
  m.solid(32, 11, false);
  facadeSign(m, 'rackwerf', 31, 10, 2);
  m.put('above', 31, 2, U(333));

  building(m, 39, 4, 11, 6, ROOF_SAND, WALLS.clay);
  m.put('detail', 44, 11, U(285)); // the data centre's entrance: the lobby, then the man-trap
  m.solid(44, 11, false);
  for (const x of [40, 48]) m.put('detail', x, 11, U(443));
  facadeSign(m, 'datacenter-mx', 42, 10, 2);
  for (const [x, y] of [[41, 5], [44, 6], [47, 5]]) m.put('above', x, y, U(333 + ((x + y) % 2))); // cooling units on the roof
  signAt(m, 'dc-fence', 'detail', 47, 12, TT(83), 'sign.metropolis.dc-fence'); // a signpost by the entrance

  // the street furniture of the north sidewalk
  m.put('detail', 13, 12, U(270), true); // bench
  m.put('detail', 23, 12, U(280), true); // bin
  m.put('detail', 38, 12, U(301), true); // planter
  signAt(m, 'districts', 'detail', 24, 13, TT(83), 'sign.metropolis.districts'); // a signpost at the crossing
  parkedCab(m, 'cab-boulevard', 10, 16); // parked taxis: each rides like the stand
  parkedCab(m, 'cab-hosting-park', 36, 14);
  parkedCab(m, 'cab-south', 12, 29, 'ctrl'); // on the south street
  m.put('detail', 41, 16, U(426), true); // a van
  // the taxi stand, where the road from Medior City comes in (DESIGN.md, Taxi)
  m.put('detail', 5, 14, N(16), true);
  m.put('detail', 6, 14, N(17), true);

  // the south sidewalk: lamps and the welcome sign
  for (const x of [8, 20, 31, 42, 48]) lamp(m, x, 18);
  signAt(m, 'welcome', 'detail', 3, 17, TT(83), 'sign.metropolis.welcome');

  // south-west: the Uilenwacht SOC and Kernel Koffie, facing the south street
  tower(m, 3, 19, 9, 2, 7, ROOF_SLATE);
  m.put('detail', 7, 27, U(285)); // the SOC's door
  m.solid(7, 27, false);
  m.put('detail', 10, 25, N(14)); // a wall screen behind the glass
  facadeSign(m, 'soc', 5, 26, 2);

  building(m, 14, 22, 8, 4, ROOF_SAND, WALLS.clay);
  for (let x = 14; x < 22; x++) m.put('detail', x, 26, x === 14 ? U(328) : x === 21 ? U(332) : U(329)); // awning
  m.put('detail', 15, 27, U(386));
  m.put('detail', 16, 27, U(387));
  m.put('detail', 18, 27, U(283)); // the café's door
  m.solid(18, 27, false);
  m.put('detail', 19, 27, U(387));
  m.put('detail', 20, 27, U(388));
  facadeSign(m, 'kernel-koffie', 16, 25, 3);

  // south-east: the Exit 0 Arcade and the plaza with its fountain
  building(m, 29, 21, 8, 5, ROOF_SAND, WALLS.brick);
  for (let x = 29; x < 37; x++) m.put('detail', x, 26, x === 29 ? U(328) : x === 36 ? U(332) : U(330));
  m.put('detail', 30, 27, U(386));
  m.put('detail', 31, 27, U(387));
  m.put('detail', 32, 27, U(285)); // the arcade's door
  m.solid(32, 27, false);
  m.put('detail', 33, 27, U(387));
  m.put('detail', 34, 27, N(37), true); // a cabinet in the window
  facadeSign(m, 'arcade', 30, 25, 3);

  m.blob('ground', 38, 19, 12, 9, SIDEWALK);
  m.blob('ground', 42, 21, 4, 4, WATER, true);
  for (const [x, y] of [[39, 20], [48, 20], [39, 26], [48, 26]]) tree(m, x, y, (x + y) % 2 ? 'green' : 'orange');
  m.put('detail', 41, 23, U(381), true); // benches round the fountain
  m.put('detail', 46, 23, U(381), true);
  m.put('detail', 43, 26, U(270), true);
  m.put('detail', 44, 26, U(271), true);

  // the park along the south edge, with Joris's whiteboard
  m.fill('ground', 1, 32, W - 2, H - 33, TT(0));
  for (let y = 32; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
    const h = (x * 37 + y * 11) % 13;
    if (h === 0) m.put('ground', x, y, TT(1));
    else if (h === 7) m.put('ground', x, y, TT(2));
  }
  m.fill('ground', 1, 31, W - 2, 1, SIDEWALK[1]);
  m.fill('ground', 1, 28, W - 2, 1, SIDEWALK[7]);
  m.fill('ground', 25, 28, 2, H - 29, ROAD);
  for (const [x, y] of [[4, 34], [15, 36], [20, 33], [31, 35], [37, 33], [48, 36], [48, 33]]) tree(m, x, y, (x + y) % 3 ? 'green' : 'orange');
  signAt(m, 'metropolis-whiteboard', 'detail', 10, 34, N(10), 'sign.metropolis.whiteboard');
  m.put('detail', 12, 36, U(270), true);
  m.put('detail', 38, 36, TT(5), true);

  // the prompt tower in the park, the tallest thing on the skyline (DESIGN.md, The prompt tower)
  tower(m, 40, 32, 6, 1, 5, ROOF_SLATE);
  m.put('detail', 42, 37, U(285)); // the tower's door
  m.solid(42, 37, false);
  facadeSign(m, 'prompt-tower', 41, 36, 2);
  m.put('detail', 34, 33, U(381), true);

  // spawn points and objects
  m.object('city-road', 'spawn', 2, 15, { facing: 'right' });
  // the road back is a door with town: medior, so no ride round the Medior gate ends up in the city
  for (const y of [14, 15, 16]) m.object(`back-to-city-${y - 13}`, 'door', 0, y, { to_map: 'medior-city', to_point: 'metropolis-road-exit', town: 'medior' });
  m.object('taxi', 'taxi', 5, 14, { town: 'senior' });
  m.object('taxi-stand', 'spawn', 5, 13, { facing: 'down' });
  m.object('stuiverstroom-exit', 'spawn', 7, 12, { facing: 'down' });
  m.object('stuiverstroom-door', 'door', 7, 11, { to_map: 'stuiverstroom-office', to_point: 'entrance' });
  m.object('conflictmarker-exit', 'spawn', 18, 12, { facing: 'down' });
  m.object('conflictmarker-door', 'door', 18, 11, { to_map: 'conflictmarker', to_point: 'entrance' });
  m.object('rackwerf-exit', 'spawn', 32, 12, { facing: 'down' });
  m.object('rackwerf-door', 'door', 32, 11, { to_map: 'rackwerf-office', to_point: 'entrance' });
  m.object('datacenter-exit', 'spawn', 44, 12, { facing: 'down' });
  m.object('datacenter-door', 'door', 44, 11, { to_map: 'datacenter-mx', to_point: 'entrance' });
  m.object('soc-exit', 'spawn', 7, 28, { facing: 'down' });
  m.object('soc-door', 'door', 7, 27, { to_map: 'soc-uilenwacht', to_point: 'entrance' });
  m.object('koffie-exit', 'spawn', 18, 28, { facing: 'down' });
  m.object('koffie-door', 'door', 18, 27, { to_map: 'kernel-koffie', to_point: 'entrance' });
  m.object('arcade-exit', 'spawn', 32, 28, { facing: 'down' });
  m.object('arcade-door', 'door', 32, 27, { to_map: 'exit-0-arcade', to_point: 'entrance' });
  m.object('tower-exit', 'spawn', 42, 38, { facing: 'down' });
  m.object('tower-door', 'door', 42, 37, { to_map: 'prompt-tower', to_point: 'entrance' });
  m.object('npc-2', 'spawn', 11, 34, { facing: 'left' }); // Joris, at his whiteboard in the park
  m.object('npc-3', 'spawn', 9, 12); // Margriet, the CFO, in front of Stuiverstroom

  // a livelier city (DESIGN.md, A livelier world): posters on the fronts, cars on two streets
  poster(m, 'sm-conflict', 15, 11, 'meetup'); // Conflict Marker
  poster(m, 'sm-soc', 10, 27, 'hiring'); // Uilenwacht SOC
  poster(m, 'sm-koffie', 15, 27, 'cafe'); // Kernel Koffie
  poster(m, 'sm-arcade', 35, 27, 'poster'); // the Exit 0 Arcade
  poster(m, 'sm-tower', 40, 37, 'site'); // the prompt tower, still being tested
  lane(m, 'lane-east', 1, 50, 15, 'right', 3);
  lane(m, 'lane-west', 1, 50, 30, 'left', 2);
  return m;
}

// Stuiverstroom's ground floor: Anouk's hiring desk, the payments team's two desks
function stuiverstroomOffice() {
  const m = interior(WOOD, { to_map: 'senior-metropolis', to_point: 'stuiverstroom-exit' });
  signAt(m, 'stuiverstroom-poster', 'detail', 3, 1, S(SIGNS.poster), 'sign.stuiverstroom.poster');
  m.put('detail', 10, 1, N(14)); // a dashboard: payments per second
  counter(m, 6, 3, 3);
  m.put('props', 7, 3, N(14));
  table(m, 3, 6, { laptop: true }); // the edge team's desk (login-ratelimit)
  table(m, 11, 6, { laptop: true, chair: 'right' }); // the ledger team's desk (audit-trail)
  m.put('detail', 1, 2, IN(16), true);
  m.put('detail', 13, 2, IN(17), true);
  m.object('npc-1', 'spawn', 7, 2); // Anouk, head of engineering
  m.object('stuiver-desk-edge', 'terminal', 3, 6, { host: 'edge-01' });
  m.object('stuiver-desk-ledger', 'terminal', 11, 6, { host: 'ops-05' });
  return m;
}

// Rackwerf's office: Kees's desk and the tenant desk, the customer board
function rackwerfOffice() {
  const m = interior((x, y) => ((x + y) % 2 === 0 ? N(6) : N(7)), { to_map: 'senior-metropolis', to_point: 'rackwerf-exit' });
  signAt(m, 'rackwerf-board', 'detail', 10, 1, S(SIGNS.board), 'sign.rackwerf.board');
  m.put('detail', 4, 1, N(14));
  counter(m, 4, 3, 3);
  m.put('props', 5, 3, N(14));
  table(m, 10, 6, { laptop: true }); // the tenant desk (tenant-firewall)
  m.put('detail', 2, 7, U(270), true); // a bench for visitors
  m.put('detail', 3, 7, U(271), true);
  m.put('detail', 13, 2, IN(16), true);
  m.object('npc-1', 'spawn', 5, 2); // Kees, head of infrastructure
  m.object('rackwerf-desk-tenant', 'terminal', 10, 6, { host: 'ops-04' });
  table(m, 12, 4, { laptop: true }); // the NOC desk by the window (chaos-shift)
  m.object('rackwerf-desk-noc', 'terminal', 12, 4, { host: 'noc-01' });
  return m;
}

// ---- Data centre MX: 20 x 14 (DESIGN.md, Senior Metropolis, Data centre MX). The lobby with the
// security desk and the visitor log, a man-trap (a glass booth with a badge reader at each end)
// into the data hall: row A along the back wall and row B inside a tenant's cage with its own
// reader. Racks are MX-<row><n>, hosts <role>-<nn> (DESIGN.md, Racks and hosts).
function datacenterMx() {
  const W = 20;
  const H = 14;
  const m = mapBuilder(W, H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) m.put('ground', x, y, y < 8 ? ((x + y) % 5 === 0 ? N(7) : N(6)) : IN(24));
  for (let x = 0; x < W; x++) {
    m.put('ground', x, 0, N(8), true);
    m.put('ground', x, 1, N(9), true);
    m.put('ground', x, H - 1, N(11), true);
  }
  for (let y = 0; y < H; y++) {
    m.put('ground', 0, y, N(11), true);
    m.put('ground', W - 1, y, N(11), true);
  }
  m.put('ground', 9, H - 1, N(13)); // the way out
  m.solid(9, H - 1, false);

  // the glass wall between the lobby and the hall, with the man-trap: a booth one person wide
  for (let x = 1; x < W - 1; x++) if (x !== 9) m.put('detail', x, 8, N(33), true);
  for (const [x, y] of [[8, 7], [10, 7], [8, 9], [10, 9]]) m.put('detail', x, y, N(33), true);
  signAt(m, 'badge-outer', 'detail', 8, 10, N(32), 'sign.datacenter-mx.badge-outer');
  signAt(m, 'badge-inner', 'detail', 8, 6, N(32), 'sign.datacenter-mx.badge-inner');
  m.put('detail', 15, 8, S(SIGNS.board), true); // the camera notice on the glass
  m.sign('dc-cameras', 15, 8, 1, 1, { text: 'sign.datacenter-mx.cameras' });

  // the lobby: the security desk, the visitor log
  counter(m, 2, 11, 3);
  m.put('props', 3, 11, N(14));
  m.put('detail', 13, 11, N(39), true);
  m.sign('visitor-log', 13, 11, 1, 1, { text: 'sign.datacenter-mx.visitor-log' });
  m.put('detail', 17, 12, IN(16), true);

  // the data hall: the rules on the wall, row A, and cage B with its reader
  signAt(m, 'dc-rules', 'detail', 9, 1, S(SIGNS.board), 'sign.datacenter-mx.rules');
  rack(m, 2, 2, 'MX', 'A1', ['acs-01']);
  rack(m, 3, 2, 'MX', 'A2', ['web-11', 'web-12']);
  rack(m, 4, 2, 'MX', 'A3', ['db-11']);
  rack(m, 5, 2, 'MX', 'A4', ['k8s-11', 'k8s-12']);
  rack(m, 6, 2, 'MX', 'A5', ['backup-11']);
  rack(m, 7, 2, 'MX', 'A6', ['mon-11']);
  for (let y = 2; y < 5; y++) m.put('detail', 11, y, N(34), true); // the cage: mesh on two sides, a gate with its reader
  for (let x = 11; x < W - 1; x++) if (x !== 15 && x !== 16) m.put('detail', x, 5, N(34), true);
  signAt(m, 'badge-cage', 'detail', 16, 5, N(32), 'sign.datacenter-mx.badge-cage');
  rack(m, 12, 2, 'MX', 'B1', ['pay-11']);
  rack(m, 13, 2, 'MX', 'B2', ['pay-12']);
  rack(m, 14, 2, 'MX', 'B3', ['ledger-11']);
  rack(m, 16, 2, 'MX', 'B4', ['hsm-11']);

  m.object('entrance', 'spawn', 9, H - 2, { facing: 'up' });
  m.object('exit', 'door', 9, H - 1, { to_map: 'senior-metropolis', to_point: 'datacenter-exit' });
  m.object('npc-1', 'spawn', 3, 10, { facing: 'down' }); // Joost, security lead, at the desk
  m.object('dc-rack-acs', 'terminal', 2, 3, { host: 'acs-01' }); // the access-control server (badge-audit)
  return m;
}

// ---- Uilenwacht SOC: the video wall, three consoles where the shift's incidents start, Hanna
function socUilenwacht() {
  const m = interior((x, y) => ((x + y) % 2 === 0 ? N(6) : N(7)), { to_map: 'senior-metropolis', to_point: 'soc-exit' });
  m.put('detail', 6, 1, N(35));
  m.put('detail', 7, 1, N(36));
  m.sign('soc-wall', 6, 1, 2, 1, { text: 'sign.soc.wall' });
  signAt(m, 'soc-rules', 'detail', 11, 1, S(SIGNS.board), 'sign.soc.rules');
  for (const x of [3, 7, 11]) {
    m.put('detail', x, 4, IN(7), true);
    m.put('props', x, 4, N(14));
  }
  m.put('detail', 1, 2, IN(16), true);
  m.put('detail', 13, 8, IN(17), true);
  m.object('npc-1', 'spawn', 5, 7, { facing: 'up' }); // Hanna, the shift lead
  m.object('soc-console-1', 'battle', 3, 4); // CVE in the wild
  m.object('soc-console-2', 'battle', 7, 4); // a traffic spike
  m.object('soc-console-3', 'battle', 11, 4); // credential stuffing
  return m;
}

// ---- Kernel Koffie: the counter, three tables, the menu board; Pim, whom you mentor, by the window
function kernelKoffie() {
  const m = interior(WOOD, { to_map: 'senior-metropolis', to_point: 'koffie-exit' });
  signAt(m, 'koffie-menu', 'detail', 6, 1, S(SIGNS.board), 'sign.kernel-koffie.menu');
  m.put('detail', 1, 3, N(22), true); // the espresso machine on the counter
  m.put('detail', 1, 4, N(27), true);
  m.put('detail', 1, 5, N(27), true);
  for (const x of [4, 8, 11]) m.put('detail', x, 6, IN(7), true);
  m.put('props', 11, 6, N(5));
  m.put('detail', 13, 2, IN(16), true);
  m.put('detail', 13, 8, IN(17), true);
  m.object('npc-1', 'spawn', 2, 4); // Floor, the barista
  m.object('coffee-counter', 'shop', 1, 5, { shop: 'koffie', release: 'worldMap' }); // coffee to go, for a fight
  m.object('npc-2', 'spawn', 5, 6); // Teun, the architect of boxes
  m.object('npc-3', 'spawn', 8, 5); // Noa, who writes the RFC first
  m.object('npc-4', 'spawn', 12, 6); // Pim, a junior you mentor
  return m;
}

// ---- Conflict Marker: the bar with its taps, two tables, the chalkboard; Lieke, whom you mentor
function conflictMarker() {
  const m = interior(WOOD, { to_map: 'senior-metropolis', to_point: 'conflictmarker-exit' });
  signAt(m, 'merge-chalkboard', 'detail', 10, 1, S(SIGNS.board), 'sign.conflictmarker.chalkboard');
  for (let x = 2; x <= 7; x++) m.put('detail', x, 3, x === 3 || x === 6 ? N(38) : N(27), true);
  m.put('detail', 10, 5, IN(7), true);
  m.put('detail', 12, 7, IN(7), true);
  m.put('detail', 13, 2, IN(16), true);
  m.put('detail', 1, 8, IN(17), true);
  m.object('npc-1', 'spawn', 4, 2); // Sjoerd, behind the bar
  m.object('npc-2', 'spawn', 9, 5); // Evi, the incident commander off duty
  m.object('npc-3', 'spawn', 12, 6, { facing: 'down' }); // Gijs, who has seen this before
  m.object('npc-4', 'spawn', 4, 6, { facing: 'up' }); // Lieke, a medior you mentor
  return m;
}

// ---- Exit 0 Arcade: three cabinets (Reverse, Shell Sprint, One-liner), the notice of what is
// coming, the high-score wall
function exitZeroArcade() {
  const m = interior((x, y) => ((x + y) % 2 === 0 ? N(6) : N(7)), { to_map: 'senior-metropolis', to_point: 'arcade-exit' });
  for (const x of [2, 4, 6, 12]) m.put('detail', x, 2, N(37), true);
  signAt(m, 'arcade-notice', 'detail', 8, 1, S(SIGNS.board), 'sign.arcade.notice');
  signAt(m, 'arcade-scores', 'detail', 11, 1, S(SIGNS.poster), 'sign.arcade.scores');
  m.put('detail', 2, 7, U(270), true); // a bench to wait on
  m.put('detail', 3, 7, U(271), true);
  m.put('detail', 13, 2, IN(16), true);
  m.object('cabinet-reverse', 'arcade', 2, 2, { game: 'reverse' });
  m.object('cabinet-shell-sprint', 'arcade', 4, 2, { game: 'shell-sprint' });
  m.object('cabinet-one-liner', 'arcade', 6, 2, { game: 'one-liner' });
  m.object('cabinet-boundary', 'arcade', 12, 2, { game: 'boundary' }); // by the high-score wall
  m.object('npc-1', 'spawn', 10, 5); // Roos, who keeps the high scores
  return m;
}

// ---- Kraakwijk: 32 x 24, the security quarter (DESIGN.md, Kraakwijk). A harbour basin along the
// north edge with the Lighthouse on its quay, the Kabelgoot hackerspace and a squat on the street,
// a courtyard south of it. The only way in or out is the night bus from Medior City.
function kraakwijk() {
  const W = 32;
  const H = 24;
  const m = mapBuilder(W, H);
  const PAVE = SIDEWALK[4];
  m.fill('ground', 0, 0, W, H, PAVE);

  // the harbour basin along the north edge
  m.blob('ground', 0, 0, W, 4, WATER, true);
  // trees close the quarter off west, east and south
  for (let y = 4; y < H; y++) {
    tree(m, 0, y, y % 3 === 0 ? 'orange' : 'green');
    tree(m, W - 1, y, y % 4 === 1 ? 'orange' : 'green');
  }
  for (let x = 1; x < W - 1; x++) tree(m, x, H - 1, x % 4 === 2 ? 'orange' : 'green');

  // the Lighthouse on the quay: a tower of seven floors (0 to 6), its door to the street
  tower(m, 21, 1, 6, 2, 7, ROOF_SLATE);
  m.put('above', 23, 1, U(166 - 4)); // the lamp on top
  m.put('detail', 23, 9, U(283)); // the Lighthouse's door
  m.solid(23, 9, false);
  facadeSign(m, 'lighthouse', 21, 8, 2);
  // bollards on the quay
  for (const x of [3, 9, 15, 29]) m.put('detail', x, 4, U(299), true);

  // the street west to east, the bus stop at its west end
  m.fill('ground', 1, 11, W - 2, 2, U(406));
  m.fill('ground', 1, 10, W - 2, 1, SIDEWALK[7]);
  m.fill('ground', 1, 13, W - 2, 1, SIDEWALK[1]);
  nightBus(m, 2, 11);
  signAt(m, 'kraak-bus-stop', 'detail', 5, 10, U(166), 'sign.kraak.bus-stop');
  for (const x of [11, 19, 27]) lamp(m, x, 10);

  // north of the street: the Kabelgoot hackerspace and a squat
  building(m, 2, 5, 8, 3, ROOF_SAND, WALLS.brick);
  for (const x of [3, 8]) m.put('detail', x, 8, U(362));
  m.put('detail', 6, 9, U(283)); // the hackerspace's door
  m.solid(6, 9, false);
  facadeSign(m, 'hackerspace', 4, 8, 2);
  building(m, 12, 5, 6, 3, ROOF_SLATE, WALLS.clay);
  for (const x of [13, 16]) m.put('detail', x, 8, U(362));
  signAt(m, 'squat-banner', 'detail', 14, 9, S(SIGNS.poster), 'sign.kraak.banner');
  m.put('detail', 18, 9, U(280), true); // bins by the squat
  m.put('detail', 19, 9, U(279), true);

  // the courtyard south of the street: grass, trees, benches, a notice board
  m.fill('ground', 2, 15, W - 4, 7, TT(0));
  for (let y = 15; y < 22; y++) for (let x = 2; x < W - 2; x++) {
    const h = (x * 29 + y * 13) % 11;
    if (h === 0) m.put('ground', x, y, TT(1));
    else if (h === 7) m.put('ground', x, y, TT(2));
  }
  for (const [x, y] of [[4, 17], [12, 20], [20, 16], [27, 19]]) tree(m, x, y, (x + y) % 2 ? 'green' : 'orange');
  m.put('detail', 9, 17, U(270), true); // benches
  m.put('detail', 10, 17, U(271), true);
  m.put('detail', 23, 20, U(381), true);
  signAt(m, 'kraak-notice', 'detail', 16, 14, TT(83), 'sign.kraak.notice');
  m.put('detail', 6, 20, TT(5), true); // bushes
  m.put('detail', 25, 15, TT(5), true);

  // spawn points and objects
  m.object('night-bus', 'taxi', 3, 11, { town: 'kraakwijk', line: 'night-bus' });
  m.object('night-bus-stop', 'spawn', 3, 10, { facing: 'down' });
  m.object('hackerspace-door', 'door', 6, 9, { to_map: 'hackerspace', to_point: 'entrance' });
  m.object('hackerspace-exit', 'spawn', 6, 10, { facing: 'down' });
  m.object('lighthouse-door', 'door', 23, 9, { to_map: 'lighthouse', to_point: 'entrance' });
  m.object('lighthouse-exit', 'spawn', 23, 10, { facing: 'down' });
  m.object('npc-1', 'spawn', 7, 13); // Jip, by the bus stop
  m.object('npc-2', 'spawn', 28, 6); // Bo, fishing on the quay
  m.object('npc-3', 'spawn', 15, 10); // Dex, in front of the squat
  return m;
}

// ---- the Lighthouse's ground floor: the keeper's console, the stairs up, the house rules
function lighthouse() {
  const m = interior((x, y) => ((x * 3 + y) % 7 === 0 ? N(7) : N(6)), { to_map: 'kraakwijk', to_point: 'lighthouse-exit' });
  for (const [x, t] of [[11, 324], [12, 325], [13, 326]]) m.put('detail', x, 2, U(t), true); // the stairs up
  signAt(m, 'lighthouse-rules', 'detail', 3, 1, S(SIGNS.board), 'sign.lighthouse.rules');
  signAt(m, 'lighthouse-floors', 'detail', 9, 1, S(SIGNS.poster), 'sign.lighthouse.floors');
  table(m, 6, 4, { laptop: true, chair: false });
  m.put('detail', 1, 8, IN(16), true);
  m.object('lighthouse-console', 'terminal', 6, 4, { host: 'floor0' });
  m.object('npc-1', 'spawn', 4, 5); // Wessel, the keeper
  return m;
}

// ---- the Kabelgoot hackerspace: workbenches, a sofa, the board of the Thursday CTF night and its rules
function hackerspace() {
  const m = interior(WOOD, { to_map: 'kraakwijk', to_point: 'hackerspace-exit' });
  // the CTF board (DESIGN.md, Kraakwijk, The CTF board): read on its own screen, not as a sign
  m.put('detail', 7, 1, S(SIGNS.board), true);
  m.object('ctf-board', 'ctf', 7, 1);
  m.object('ctf-board-front', 'spawn', 7, 2, { facing: 'up' });
  signAt(m, 'hackerspace-notice', 'detail', 10, 1, S(SIGNS.poster), 'sign.hackerspace.notice');
  m.put('detail', 2, 1, N(14)); // a screen on the wall
  table(m, 3, 4, { laptop: true });
  table(m, 3, 6, { laptop: true });
  table(m, 11, 4, { laptop: true, chair: 'right' });
  m.put('detail', 10, 7, U(270), true); // a sofa, of sorts
  m.put('detail', 11, 7, U(271), true);
  m.put('detail', 13, 2, IN(16), true);
  m.object('npc-1', 'spawn', 8, 4); // Fleur, who runs the space
  return m;
}

// ---- the prompt tower: six floor consoles, Vonk, the floors on a board, the house rules
function promptTower() {
  const m = interior((x, y) => ((x + y) % 2 === 0 ? N(6) : N(7)), { to_map: 'senior-metropolis', to_point: 'tower-exit' });
  signAt(m, 'tower-floors', 'detail', 4, 1, S(SIGNS.board), 'sign.prompt-tower.floors');
  signAt(m, 'tower-rules', 'detail', 10, 1, S(SIGNS.poster), 'sign.prompt-tower.rules');
  for (const x of [2, 4, 6, 8, 10, 12]) {
    m.put('detail', x, 4, IN(7), true);
    m.put('props', x, 4, N(14));
  }
  m.put('detail', 1, 2, IN(16), true);
  m.put('detail', 13, 8, IN(17), true);
  m.object('npc-1', 'spawn', 7, 6); // Vonk, the tower's guardian
  for (const [i, x] of [2, 4, 6, 8, 10, 12].entries()) m.object(`floor-${i + 1}`, 'battle', x, 4);
  // the annex desk: the ops bot's staging terminal (DESIGN.md, The ops bot)
  m.put('detail', 11, 7, IN(7), true);
  m.put('props', 11, 7, N(14));
  m.object('opsbot-terminal', 'terminal', 11, 7, { host: 'opsbot-staging' });
  return m;
}

// ---- the home of a new game (release flag newGameIntro, src/core/flags.ts; DESIGN.md, The new-game
// intro): the player wakes up in the bedroom upstairs and walks down to the living room and kitchen,
// where someone from home says it is time to start taking jobs. Two 15 x 10 rooms in the home's own
// sheet. The bedroom has no door to the village: the only way out is the stairs, and the front door
// downstairs lets out onto Loopback Lane, in front of the house (loopbackLane below).

/** A room of the home: wallpaper two tiles high, dark edges round the rest, a floor. */
function homeRoom(upper, lower, floor) {
  const W = 15;
  const H = 10;
  const m = mapBuilder(W, H);
  m.tilesets = [...TILESETS, HOME_TILESET];
  m.release = 'newGameIntro';
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) m.put('ground', x, y, floor);
  for (let x = 0; x < W; x++) {
    m.put('ground', x, 0, HM(upper), true);
    m.put('ground', x, 1, HM(lower), true);
    m.put('ground', x, H - 1, N(11), true);
  }
  for (let y = 0; y < H; y++) {
    m.put('ground', 0, y, N(11), true);
    m.put('ground', W - 1, y, N(11), true);
  }
  return m;
}

// The bedroom: the stairwell in the top-left corner, the desk with the CRT and the PC along the back
// wall, a server rack in the top-right corner, posters and a shelf of games on the wall, the bed by the
// left wall, two consoles and a beanbag on the rug, cables everywhere, last night's pizza box.
function homeUpstairs() {
  const m = homeRoom('wall-bed-upper', 'wall-bed-lower', WOOD());
  // the stairwell down
  m.put('ground', 1, 2, HM('stairs-down'));
  m.object('stairs-down', 'door', 1, 2, { to_map: 'home-downstairs', to_point: 'stairs-landing' });
  m.object('stairs-top', 'spawn', 1, 3, { facing: 'down' });
  // the desk: the CRT, the keyboard and a mug, and the PC beside it
  m.put('detail', 3, 2, HM('crt-desk'), true);
  m.put('detail', 4, 2, HM('keyboard-desk'), true);
  m.sign('crt', 3, 2, 2, 1, { text: 'sign.home.crt' });
  signAt(m, 'pc', 'detail', 5, 2, HM('pc-tower'), 'sign.home.pc');
  // the homelab in the corner, an old PC beside it: one sign for both
  m.put('detail', 13, 2, HM('homelab-top'), true);
  m.put('detail', 13, 3, HM('homelab-bottom'), true);
  m.put('detail', 12, 2, HM('pc-tower'), true);
  m.sign('rack', 12, 2, 2, 2, { text: 'sign.home.rack' });
  // on the wall
  signAt(m, 'poster-prompt', 'detail', 7, 1, HM('poster-prompt'), 'sign.home.poster');
  signAt(m, 'poster-uptime', 'detail', 9, 1, HM('poster-uptime'), 'sign.home.uptime');
  signAt(m, 'game-shelf', 'detail', 11, 1, HM('game-shelf'), 'sign.home.shelf');
  // the bed by the left wall, head to the wall above
  m.put('detail', 1, 6, HM('bed-head'), true);
  m.put('detail', 1, 7, HM('bed-foot'), true);
  m.sign('bed', 1, 6, 1, 2, { text: 'sign.home.bed' });
  m.object('home-start', 'spawn', 2, 6, { facing: 'down' });
  // the rug, two consoles on it and a beanbag in front of them
  m.blob('ground', 6, 5, 4, 3, HOME_RUG.map((i) => HOME_TILESET.firstgid + i));
  m.put('detail', 7, 5, HM('console-a'), true);
  m.put('detail', 8, 5, HM('console-b'), true);
  m.sign('consoles', 7, 5, 2, 1, { text: 'sign.home.consoles' });
  m.put('detail', 7, 7, HM('beanbag'), true);
  // cables: from the desk to the consoles, and round the rack
  m.put('detail', 5, 3, HM('cables-a'));
  m.put('detail', 6, 4, HM('cables-b'));
  m.put('detail', 12, 3, HM('cables-a'));
  m.put('detail', 10, 6, HM('cables-a'));
  signAt(m, 'pizza-box', 'detail', 11, 7, HM('pizza-box'), 'sign.home.pizza');
  // more computers: a laptop on a side table, a Raspberry Pi on another
  table(m, 4, 7, { laptop: true, chair: 'left' });
  m.put('detail', 11, 4, IN(7), true);
  m.put('props', 11, 4, N(12));
  m.put('detail', 13, 8, IN(17), true);
  return m;
}

// The living room and kitchen: the stairs up in the top-left corner, the kitchen beside them (the
// fridge, the counter with the coffee machine, the sink and the stove), where someone from home waits;
// the living room on the right (the sofa, the TV, the router on its shelf, the family photo); the front
// door in the middle of the bottom wall.
function homeDownstairs() {
  const m = homeRoom('wall-home-upper', 'wall-home-lower', WOOD());
  // the stairs up, against the back wall
  m.put('ground', 1, 1, HM('stairs-up-upper'), true);
  m.put('ground', 1, 2, HM('stairs-up-lower'));
  m.object('stairs-up', 'door', 1, 2, { to_map: 'home-upstairs', to_point: 'stairs-top' });
  m.object('stairs-landing', 'spawn', 1, 3, { facing: 'down' });
  // the kitchen: its own floor, the fridge (two tiles high), the counter
  m.fill('ground', 2, 2, 6, 3, HM('kitchen-floor'));
  m.put('detail', 3, 1, HM('fridge-top'), true);
  m.put('detail', 3, 2, HM('fridge-bottom'), true);
  m.sign('fridge', 3, 1, 1, 2, { text: 'sign.home.fridge' });
  m.put('detail', 4, 2, IN(324), true);
  m.put('props', 4, 2, HM('coffee-machine'));
  m.put('detail', 5, 2, IN(386), true); // the sink
  m.put('detail', 6, 2, IN(392), true); // the stove
  m.put('detail', 7, 2, IN(326), true);
  m.sign('coffee', 4, 2, 1, 1, { text: 'sign.home.coffee' });
  // the kitchen table
  m.put('detail', 6, 5, IN(7), true);
  m.put('detail', 5, 5, IN(83), true);
  // whoever is home stands in the kitchen, a few steps from the stairs
  m.object('npc-1', 'spawn', 4, 4, { facing: 'left' });
  // the living room: the sofa against the wall, the TV, a rug, the router and the photo on the wall
  m.put('detail', 9, 2, IN(428), true);
  m.put('detail', 10, 2, IN(429), true);
  signAt(m, 'tv', 'detail', 12, 2, HM('tv'), 'sign.home.tv');
  for (const [k, x] of [9, 10, 11].entries()) m.put('detail', x, 4, IN(421 + k));
  // two armchairs round a low table, a bookcase, a plant by the stairs
  m.put('detail', 9, 6, IN(430), true);
  m.put('detail', 10, 6, IN(7), true);
  m.put('detail', 11, 6, IN(431), true);
  m.put('detail', 11, 8, N(28), true);
  m.put('detail', 1, 8, IN(16), true);
  signAt(m, 'router', 'detail', 11, 1, HM('router-shelf'), 'sign.home.router');
  signAt(m, 'photo', 'detail', 8, 1, HM('family-photo'), 'sign.home.photo');
  m.put('detail', 13, 2, IN(16), true); // plants
  m.put('detail', 13, 8, IN(17), true);
  // the front door onto Loopback Lane, in front of the house (Mark, 12 Dec 2026: "we will need the house build")
  m.put('ground', 7, 9, HM('door-mat'));
  m.solid(7, 9, false);
  m.object('front-door', 'door', 7, 9, { to_map: 'loopback-lane', to_point: 'home-door', facing: 'down' });
  m.object('front-hall', 'spawn', 7, 8, { facing: 'up' }); // in from the street
  return m;
}

// ---- Loopback Lane (release flag newGameIntro; DESIGN.md, The new-game intro): the street the player's
// home stands on, west of Junior Village, 32 x 16. Three houses on the north side, built from Tiny Town's
// cottage tiles (Kenney, CC0; the shared sheet): No. 1, the player's home, whose door leads into the
// living room; No. 3, Hennie and Harm's, Hennie in the front garden among her vegetables and Harm inside
// on dial-up; No. 5, Rik and Kai's, Rik inside at a gaming desk he never leaves and his little brother Kai
// on the pavement with a broken console. A signpost on each front garden is the house's name plate. The
// street runs east into the west end of Junior Village's main street; woods everywhere else.
const LANE_W = 32;
const LANE_H = 16;
const LANE_ROAD = 9; // the street's top row; three rows of pavement

/**
 * A cottage of Tiny Town's tiles, `w` wide (odd, at least 3), its door in the middle: a roof two rows high
 * with a gable over the door, a wall two rows high with windows either side. Everything solid but the door.
 * roof: 'red' | 'grey'; wall: 'wood' | 'stone'. Returns the door's x (on row y0 + 3).
 */
function cottage(m, x0, y0, w, roof, wall) {
  const R = roof === 'red' ? { top: [52, 53, 54, 55], bottom: [64, 65, 66, 67] } : { top: [48, 49, 50, 51], bottom: [60, 61, 62, 63] };
  const Wl = wall === 'wood' ? { top: [72, 73, 75], window: 84, door: 86 } : { top: [76, 77, 79], window: 88, door: 90 };
  const door = x0 + Math.floor(w / 2);
  for (let x = x0; x < x0 + w; x++) {
    const edge = x === x0 ? 0 : x === x0 + w - 1 ? 2 : 1;
    m.put('ground', x, y0, TT(x === door ? R.top[3] : R.top[edge]), true);
    m.put('ground', x, y0 + 1, TT(x === door ? R.bottom[3] : R.bottom[edge]), true);
    m.put('ground', x, y0 + 2, TT(Wl.top[edge]), true);
    m.put('ground', x, y0 + 3, TT(x === door ? Wl.door : (x - x0) % 2 === 1 ? Wl.window : Wl.top[1]), x !== door);
  }
  return door;
}

/** A house's name plate: a signpost in its front garden (a sign titled sign.<id>.label, as the validator asks of a door). */
function housePlate(m, id, x, y) {
  m.put('detail', x, y, TT(83), true);
  m.sign(`plate-${id}`, x, y, 1, 1, { title: `sign.${id}.label`, text: `sign.${id}.text` });
}

function loopbackLane() {
  const W = LANE_W;
  const H = LANE_H;
  const m = mapBuilder(W, H);
  m.tilesets = [...TILESETS, HOME_TILESET];
  m.release = 'newGameIntro';
  m.fill('ground', 0, 0, W, H, TT(0));
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const h = (x * 59 + y * 97) % 17;
    if (h === 0) m.put('ground', x, y, TT(1));
    else if (h === 9) m.put('ground', x, y, TT(2));
  }
  // the woods all round; open in the east, where the street runs into Junior Village
  for (let x = 0; x < W; x++) {
    m.put('detail', x, 0, x % 2 ? TT(4) : TT(3), true);
    tree(m, x, 1, x % 3 === 2 ? 'orange' : 'green');
    tree(m, x, H - 1, x % 4 === 1 ? 'orange' : 'green');
  }
  for (let y = 2; y < H - 1; y++) {
    tree(m, 0, y, y % 3 === 0 ? 'orange' : 'green');
    if (y < LANE_ROAD || y >= LANE_ROAD + 3) tree(m, W - 1, y, y % 4 === 1 ? 'orange' : 'green');
  }
  // the street, three rows of pavement, west to east and on into the village
  m.blob('ground', 1, LANE_ROAD, W - 1, 3, SIDEWALK);
  m.fill('ground', W - 2, LANE_ROAD, 2, 3, SIDEWALK[4]);
  for (const x of [2, 10, 18, 26]) lamp(m, x, LANE_ROAD + 3);

  // No. 1: the player's home, a red roof and wooden walls; the door leads into the living room
  const home = cottage(m, 3, 2, 5, 'red', 'wood');
  m.fill('ground', home, 6, 1, 3, PATH[4]);
  housePlate(m, 'lane-1', home + 2, 6);
  m.put('detail', home - 2, 7, U(305), true); // the letterbox
  m.put('detail', 2, 6, TT(5), true); // a bush
  m.object('home-front-door', 'door', home, 5, { to_map: 'home-downstairs', to_point: 'front-hall' });
  m.object('home-door', 'spawn', home, 6, { facing: 'down' });

  // No. 3: Hennie and Harm, a grey roof and stone walls; Hennie's vegetables and her gnome out front
  const harm = cottage(m, 11, 2, 5, 'grey', 'stone');
  m.fill('ground', harm, 6, 1, 3, PATH[4]);
  housePlate(m, 'lane-3', harm + 2, 6);
  m.put('detail', 11, 7, HM('veg-lettuce'), true);
  m.put('detail', 12, 7, HM('veg-carrots'), true);
  m.put('detail', 15, 7, HM('veg-carrots'), true);
  m.put('detail', 16, 7, HM('veg-lettuce'), true);
  m.put('detail', 16, 6, HM('watering-can'), true);
  signAt(m, 'gnome', 'detail', 11, 6, HM('gnome'), 'sign.lane.gnome');
  m.object('npc-1', 'spawn', 12, 6, { facing: 'down' }); // Hennie, in her front garden
  m.object('harm-front-door', 'door', harm, 5, { to_map: 'lane-harm', to_point: 'entrance' });
  m.object('harm-door', 'spawn', harm, 6, { facing: 'down' });

  // No. 5: Rik and Kai, a grey roof and wooden walls, the curtains shut; Kai on the pavement out front
  const rik = cottage(m, 19, 2, 5, 'grey', 'wood');
  m.fill('ground', rik, 6, 1, 3, PATH[4]);
  housePlate(m, 'lane-5', rik + 2, 6);
  m.put('detail', 19, 6, TT(5), true);
  signAt(m, 'broken-console', 'detail', 19, LANE_ROAD, HM('broken-console'), 'sign.lane.console');
  m.object('npc-2', 'spawn', 20, LANE_ROAD, { facing: 'down' }); // Kai, by his console
  m.object('rik-front-door', 'door', rik, 5, { to_map: 'lane-rik', to_point: 'entrance' });
  m.object('rik-door', 'spawn', rik, 6, { facing: 'down' });

  // the east end: a lawn, a bench and the street's signpost by the way into the village
  signAt(m, 'lane-signpost', 'detail', 27, LANE_ROAD - 1, TT(83), 'sign.lane.signpost');
  m.put('detail', 25, 6, TT(5), true);
  tree(m, 28, 5);
  tree(m, 25, 13, 'orange');
  m.put('detail', 14, LANE_ROAD + 3, U(270), true); // a bench across the street
  m.put('detail', 7, LANE_ROAD + 4, TT(5), true);
  m.put('detail', 21, LANE_ROAD + 4, TT(5), true);
  for (let y = LANE_ROAD; y < LANE_ROAD + 3; y++) m.object(`village-road-${y - LANE_ROAD + 1}`, 'door', W - 1, y, { to_map: 'junior-village', to_point: 'loopback-lane' });
  m.object('village-road', 'spawn', W - 2, LANE_ROAD + 1, { facing: 'left' }); // in from Junior Village
  return m;
}

/** A neighbour's house inside (release flag newGameIntro): an interior with the home's wallpaper and sheet. */
function laneHouse(back, upper, lower) {
  const m = interior(WOOD, back);
  m.tilesets = [...TILESETS, HOME_TILESET];
  m.release = 'newGameIntro';
  for (let x = 1; x < 14; x++) {
    m.put('ground', x, 0, HM(upper), true);
    m.put('ground', x, 1, HM(lower), true);
  }
  return m;
}

// No. 3 inside: Harm at his desk with the dial-up modem, an armchair, Hennie's plants on every surface
function laneHarm() {
  const m = laneHouse({ to_map: 'loopback-lane', to_point: 'harm-door' }, 'wall-home-upper', 'wall-home-lower');
  signAt(m, 'modem', 'detail', 3, 2, HM('modem-desk'), 'sign.lane.modem');
  m.put('detail', 4, 2, IN(7), true);
  m.put('props', 4, 2, N(5)); // an old laptop beside it
  m.object('npc-1', 'spawn', 3, 3, { facing: 'down' }); // Harm, by his modem
  // the sofa, a rug, the armchair round a low table, the bookcase
  m.put('detail', 9, 2, IN(428), true);
  m.put('detail', 10, 2, IN(429), true);
  for (const [k, x] of [9, 10, 11].entries()) m.put('detail', x, 4, IN(421 + k));
  m.put('detail', 9, 6, IN(430), true);
  m.put('detail', 10, 6, IN(7), true);
  m.put('detail', 11, 8, N(28), true);
  for (const [x, y] of [[1, 2], [6, 2], [13, 2], [12, 2], [1, 8], [13, 8], [11, 6]]) m.put('detail', x, y, y === 8 ? IN(17) : IN(16), true);
  return m;
}

// No. 5 inside: the curtains shut, Rik at the gaming desk, the cans, a rug and a beanbag, a bed nobody sleeps in
function laneRik() {
  const m = laneHouse({ to_map: 'loopback-lane', to_point: 'rik-door' }, 'wall-bed-upper', 'wall-bed-lower');
  signAt(m, 'gaming-desk', 'detail', 7, 2, HM('gaming-desk'), 'sign.lane.gaming-desk');
  signAt(m, 'cans', 'detail', 9, 2, HM('energy-cans'), 'sign.lane.cans');
  m.object('npc-1', 'spawn', 7, 3, { facing: 'up' }); // Rik, at his desk
  m.blob('ground', 3, 5, 4, 3, HOME_RUG.map((i) => HOME_TILESET.firstgid + i));
  m.put('detail', 4, 6, HM('beanbag'), true);
  // the bed, made: nobody has slept in it
  m.put('detail', 13, 2, HM('bed-head'), true);
  m.put('detail', 13, 3, HM('bed-foot'), true);
  m.sign('rik-bed', 13, 2, 1, 2, { text: 'sign.lane.rik-bed' });
  m.put('detail', 11, 4, HM('cables-a'));
  m.put('detail', 13, 8, IN(17), true);
  return m;
}

export const MAPS = {
  'junior-village': juniorVillage,
  'server-room': serverRoom,
  'village-office': villageOffice,
  'homelab-store': homelabStore,
  'medior-city': mediorCity,
  'the-stack': theStack,
  'career-office': careerOffice,
  'grachtgarant-lobby': grachtgarantLobby,
  'byte-bakery': byteBakery,
  'cafe-localhost': cafeLocalhost,
  library,
  'senior-metropolis': seniorMetropolis,
  'stuiverstroom-office': stuiverstroomOffice,
  'rackwerf-office': rackwerfOffice,
  'datacenter-mx': datacenterMx,
  'soc-uilenwacht': socUilenwacht,
  'kernel-koffie': kernelKoffie,
  conflictmarker: conflictMarker,
  'exit-0-arcade': exitZeroArcade,
  kraakwijk,
  lighthouse,
  hackerspace,
  'prompt-tower': promptTower,
  'observatory-hill': observatoryHill,
  observatory,
  'tower-ridge': towerRidge,
  'status-tower': statusTower,
  'home-upstairs': homeUpstairs,
  'home-downstairs': homeDownstairs,
  'loopback-lane': loopbackLane,
  'lane-harm': laneHarm,
  'lane-rik': laneRik,
  'uplink-road': uplinkRoad,
};

export function toTiled(m) {
  const names = ['ground', 'detail', 'props', 'above', 'collision'];
  let id = 1;
  const layers = names.map((name) => ({
    data: m[name],
    height: m.height,
    id: id++,
    name,
    opacity: 1,
    type: 'tilelayer',
    visible: name !== 'collision',
    width: m.width,
    x: 0,
    y: 0,
  }));
  let oid = 1;
  layers.push({
    draworder: 'topdown',
    id: id++,
    name: 'objects',
    objects: m.objects.map((o) =>
      o.w
        ? {
            // a rectangle over tiles (signs)
            height: o.h * T,
            id: oid++,
            name: o.name,
            properties: Object.entries(o.properties).map(([name, value]) => ({ name, type: 'string', value })),
            rotation: 0,
            type: o.type,
            visible: true,
            width: o.w * T,
            x: o.x * T,
            y: o.y * T,
          }
        : {
            height: 0,
            id: oid++,
            name: o.name,
            point: true,
            ...(Object.keys(o.properties).length > 0
              ? { properties: Object.entries(o.properties).map(([name, value]) => ({ name, type: 'string', value })) }
              : {}),
            rotation: 0,
            type: o.type,
            visible: true,
            width: 0,
            x: o.x * T + T / 2,
            y: o.y * T + T / 2,
          },
    ),
    opacity: 1,
    type: 'objectgroup',
    visible: true,
    x: 0,
    y: 0,
  });
  return {
    compressionlevel: -1,
    height: m.height,
    infinite: false,
    layers,
    nextlayerid: id,
    nextobjectid: oid,
    orientation: 'orthogonal',
    renderorder: 'right-down',
    tiledversion: '1.10.2',
    tileheight: T,
    ...(m.release ? { properties: [{ name: 'release', type: 'string', value: m.release }] } : {}),
    tilesets: m.tilesets.map((ts) => ({
      columns: ts.columns,
      firstgid: ts.firstgid,
      image: ts.image,
      imageheight: ts.imageheight,
      imagewidth: ts.imagewidth,
      margin: 0,
      name: ts.name,
      spacing: ts.spacing,
      tilecount: ts.tilecount,
      tileheight: T,
      ...(ts.tiles ? { tiles: ts.tiles } : {}),
      tilewidth: T,
    })),
    tilewidth: T,
    type: 'map',
    version: '1.10',
    width: m.width,
  };
}

/** Tiled-like JSON: one tile row per line, so diffs stay readable. */
export function serialize(map) {
  const json = JSON.stringify(map, null, 1);
  return (
    json.replace(/"data": \[([\s\d,]+)\]/g, (_, body) => {
      const nums = body.split(',').map((s) => s.trim());
      const rows = [];
      for (let i = 0; i < nums.length; i += map.width) rows.push(nums.slice(i, i + map.width).join(','));
      return `"data": [\n${rows.join(',\n')}]`;
    }) + '\n'
  );
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const check = process.argv.includes('--check');
  let bad = 0;
  for (const [id, build] of Object.entries(MAPS)) {
    const file = join(ROOT, 'content', 'maps', `${id}.json`);
    const text = serialize(toTiled(build()));
    if (check) {
      let same = false;
      try {
        same = readFileSync(file, 'utf8') === text;
      } catch {
        same = false;
      }
      if (!same) {
        console.error(`content/maps/${id}.json differs from tools/maps/build-maps.mjs`);
        bad++;
      }
    } else {
      writeFileSync(file, text);
      console.log(`wrote content/maps/${id}.json`);
    }
  }
  process.exit(bad > 0 ? 1 : 0);
}
