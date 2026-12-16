// The battle scene's backdrops (DESIGN.md, The battle scene, Backdrops; release flag worldMap; Mark's mail of 16 Dec
// 2026: "Liefst ook iets op de achtergrond bij de tech-lead-gevechten... iets wat erbij past. Cloud bijv. wolkjes").
// Own work, released CC0, in the palette of DESIGN.md: each theme is a 192 x 96 picture that repeats sideways
// (whatever is drawn wraps round the edges, so the tiles meet without a seam), with the horizon at row 54 (56%, where
// the scene's platforms stand), plus up to two see-through layers the scene animates over it: `blink` (lights that go
// on and off) and `drift` (what slides slowly sideways: clouds, crates on a belt).
//
// No product's logo or mascot is drawn, and none may be (AGENTS.md rules 1, 2 and 7): a theme shows a symbol of our
// own (the delivery hall's pipeline board, the harbour's sync arrows). A real logo would need its owner's written OK
// first, as the Grafana one has (AGENTS.md rule 2's exception).
//
// A new theme (a branch town's Tech Leader, say): add a function to BACKDROPS below, run node tools/art/draw-art.mjs,
// add the id to schemas/battle.schema.json's backdrop enum and a row per file to ASSETS.md, and give the fight
// `backdrop: <id>` in its battle.yaml. The scene picks the files up by name (src/game/battle/stage/StageBattle.ts).

import { image, PALETTE, rgba } from './figure.mjs';

const P = PALETTE;

export const BACKDROP_DIR = 'assets/sprites/battle/backdrop';
export const BD_W = 192;
export const BD_H = 96;
/** The horizon: the first row of the floor. */
export const HORIZON = 54;

/** A canvas that wraps sideways: x is taken modulo the width, so a tile meets its neighbour. */
class Canvas {
  constructor() {
    this.img = image(BD_W, BD_H);
  }

  px(x, y, hex) {
    if (y < 0 || y >= BD_H || hex === undefined) return this;
    const xx = ((Math.round(x) % BD_W) + BD_W) % BD_W;
    // null rubs a pixel out (a see-through layer's gap)
    this.img.data.set(hex === null ? [0, 0, 0, 0] : rgba(hex), (Math.round(y) * BD_W + xx) * 4);
    return this;
  }

  rect(x, y, w, h, hex) {
    for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) this.px(i, j, hex);
    return this;
  }

  /** A filled ellipse on pixel centres. */
  ellipse(cx, cy, rx, ry, hex) {
    for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y++) {
      for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x++) {
        const dx = (x + 0.5 - cx) / rx;
        const dy = (y + 0.5 - cy) / ry;
        if (dx * dx + dy * dy <= 1) this.px(x, y, hex);
      }
    }
    return this;
  }

  /** Bands of colour from `y`, one per entry: [height, colour]; a checker row between two bands softens the step. */
  bands(y, list) {
    let at = y;
    list.forEach(([h, hex], n) => {
      this.rect(0, at, BD_W, h, hex);
      const next = list[n + 1];
      if (next) for (let x = 0; x < BD_W; x += 2) this.px(x + ((at + h) % 2), at + h - 1, next[1]);
      at += h;
    });
    return this;
  }
}

/** A puffy cloud: three humps on a flat bottom, a shade underneath. */
function cloud(c, x, y, w, light = P.paper, shade = P.mist) {
  const h = Math.max(3, Math.round(w / 4));
  c.ellipse(x + w * 0.3, y + h * 0.7, w * 0.26, h * 0.7, light);
  c.ellipse(x + w * 0.58, y + h * 0.45, w * 0.28, h * 0.95, light);
  c.ellipse(x + w * 0.82, y + h * 0.8, w * 0.2, h * 0.55, light);
  c.rect(x + Math.round(w * 0.08), y + Math.round(h * 1.1), Math.round(w * 0.86), 2, light);
  c.rect(x + Math.round(w * 0.12), y + Math.round(h * 1.1) + 2, Math.round(w * 0.78), 1, shade);
}

/** A tree seen from afar: a round crown on a short trunk. */
function tree(c, x, base, r, crown = P.forest, dark = P.deepGreen) {
  c.rect(x - 1, base - 4, 2, 4, P.bark);
  c.ellipse(x, base - 4 - r, r, r + 1, crown);
  c.ellipse(x + r * 0.35, base - 3 - r, r * 0.6, r * 0.8, dark);
  c.ellipse(x - r * 0.3, base - 5 - r * 1.2, r * 0.45, r * 0.45, P.grass);
}

// ---- ops: the relay hut's server room (Hanneke, Junior Village's Ops Leader)

/** Rack x positions in the hut (three per tile). */
const RACKS = [14, 78, 142];
/** LEDs per rack: [dx, dy, lit colour]. */
const LEDS = [[4, 6, 'phosphor'], [8, 6, 'gold'], [4, 12, 'phosphor'], [4, 18, 'clay'], [8, 18, 'phosphor'], [4, 26, 'phosphor'], [8, 32, 'gold'], [4, 38, 'phosphor']];

function opsBase() {
  const c = new Canvas();
  // the hut's wall: night-blue panels with seams
  c.rect(0, 0, BD_W, HORIZON, P.night);
  for (let x = 0; x < BD_W; x += 32) c.rect(x, 0, 1, HORIZON, P.ink);
  c.rect(0, 4, BD_W, 1, P.shadow);
  // the cable tray along the ceiling, cables dropping into the racks
  c.rect(0, 6, BD_W, 3, P.slate).rect(0, 9, BD_W, 1, P.ink);
  for (const x of RACKS) {
    c.rect(x + 6, 10, 1, 4, P.sky).rect(x + 12, 10, 1, 4, P.clay).rect(x + 20, 10, 1, 4, P.gold);
  }
  // a small window between the racks: the night sky over the road, a star
  for (const x of [52, 116, 180]) {
    c.rect(x, 18, 14, 12, P.ink).rect(x + 1, 19, 12, 10, P.water).rect(x + 1, 25, 12, 4, P.forest);
    c.rect(x + 7, 19, 1, 10, P.ink).px(x + 4, 21, P.paper);
  }
  // the racks: an ink frame, units in slate, dim LEDs (the blink layer lights them)
  for (const x of RACKS) {
    c.rect(x, 14, 28, HORIZON - 14 + 2, P.ink);
    c.rect(x + 2, 16, 24, HORIZON - 18, P.shadow);
    for (let y = 18; y < HORIZON - 3; y += 6) c.rect(x + 2, y, 24, 4, P.slate).rect(x + 14, y + 1, 10, 2, P.shadow);
    for (const [dx, dy] of LEDS) c.px(x + 2 + dx, 16 + dy, P.ink);
    c.rect(x + 26, 16, 2, HORIZON - 16, P.ink);
  }
  // the raised floor: tiles in two greys, a vent tile now and then
  c.rect(0, HORIZON, BD_W, 2, P.ink);
  for (let y = HORIZON + 2, row = 0; y < BD_H; row++) {
    const h = 6 + row * 2;
    for (let x = 0, n = 0; x < BD_W; x += 24, n++) {
      c.rect(x + (row % 2) * 12, y, 24, h, (n + row) % 2 ? P.grey : P.mist);
      c.rect(x + (row % 2) * 12, y, 1, h, P.slate);
      if ((n * 3 + row) % 5 === 0) for (let i = 3; i < 21; i += 3) for (let j = 2; j < h - 1; j += 2) c.px(x + (row % 2) * 12 + i, y + j, P.slate);
    }
    c.rect(0, y + h - 1, BD_W, 1, P.slate);
    y += h;
  }
  return c.img;
}

function opsBlink() {
  const c = new Canvas();
  RACKS.forEach((x, r) => {
    LEDS.forEach(([dx, dy, col], n) => {
      if ((n + r) % 3 !== 2) c.px(x + 2 + dx, 16 + dy, P[col]);
    });
  });
  return c.img;
}

// ---- delivery: the release hall (Marloes, Medior City's Delivery Leader): pipes, the pipeline board, the belt

const STAGES = [24, 72, 120, 168];

function deliveryBase() {
  const c = new Canvas();
  // a brick hall
  c.rect(0, 0, BD_W, HORIZON, P.brick);
  for (let y = 0; y < HORIZON; y += 6) {
    c.rect(0, y, BD_W, 1, P.deep);
    for (let x = (y / 6) % 2 ? 0 : 6; x < BD_W; x += 12) c.rect(x, y, 1, 6, P.deep);
  }
  // two pipes along the top with joints and a valve: the pipeline, literally
  c.rect(0, 3, BD_W, 4, P.water).rect(0, 3, BD_W, 1, P.sky).rect(0, 7, BD_W, 1, P.ink);
  c.rect(0, 9, BD_W, 3, P.grey).rect(0, 9, BD_W, 1, P.mist).rect(0, 12, BD_W, 1, P.ink);
  for (let x = 10; x < BD_W; x += 48) c.rect(x, 2, 3, 6, P.slate).rect(x + 24, 8, 3, 5, P.slate);
  c.ellipse(60, 5, 3, 3, P.clay).px(60, 5, P.gold);
  // the board: four stages (build, test, ship, live) joined by arrows, a lamp over each
  c.rect(0, 15, BD_W, 20, P.ink).rect(0, 16, BD_W, 18, P.shadow);
  for (const x of STAGES) {
    c.rect(x - 10, 20, 20, 12, P.ink).rect(x - 9, 21, 18, 10, P.night);
    // the stage's glyph, dim until the blink layer lights it
    c.rect(x - 5, 24, 10, 4, P.slate).rect(x - 3, 23, 6, 6, P.slate);
    c.rect(x - 1, 17, 3, 2, P.ink);
  }
  for (const x of STAGES) {
    // the arrow to the next stage (wraps round to the first)
    c.rect(x + 12, 26, 20, 1, P.paper).px(x + 31, 25, P.paper).px(x + 31, 27, P.paper).px(x + 30, 24, P.paper).px(x + 30, 28, P.paper);
  }
  // the conveyor along the foot of the wall: a dark belt on rollers
  c.rect(0, 42, BD_W, 2, P.ink).rect(0, 44, BD_W, 5, P.slate).rect(0, 49, BD_W, 1, P.ink);
  for (let x = 2; x < BD_W; x += 8) c.ellipse(x + 2, 46.5, 2, 2, P.grey).px(x + 2, 46, P.ink);
  c.rect(0, 50, BD_W, 4, P.shadow);
  for (let x = 0; x < BD_W; x += 16) c.rect(x, 50, 2, 4, P.ink);
  // the floor: concrete with a gold safety line
  c.rect(0, HORIZON, BD_W, 2, P.ink);
  c.bands(HORIZON + 2, [[10, P.slate], [14, P.grey], [BD_H - HORIZON - 26, P.mist]]);
  c.rect(0, HORIZON + 6, BD_W, 2, P.gold);
  for (let x = 0; x < BD_W; x += 12) c.rect(x, HORIZON + 6, 6, 2, P.ink);
  for (let x = 20; x < BD_W; x += 64) c.rect(x, HORIZON + 22, 1, 6, P.grey).rect(x + 30, HORIZON + 32, 1, 8, P.grey);
  return c.img;
}

function deliveryBlink() {
  const c = new Canvas();
  // the lamps over the stages: three green, the last one amber (it is shipping)
  STAGES.forEach((x, n) => c.rect(x - 1, 17, 3, 2, n === 3 ? P.gold : P.phosphor));
  // the stage glyphs light up
  for (const x of STAGES) c.rect(x - 3, 24, 6, 4, P.phosphor);
  return c.img;
}

function deliveryDrift() {
  const c = new Canvas();
  // crates on the belt, wrapped round the tile
  for (const [x, w, col] of [[8, 12, P.wood], [40, 10, P.sand], [70, 14, P.water], [104, 10, P.wood], [136, 12, P.clay], [166, 10, P.sand]]) {
    c.rect(x, 43 - 9, w, 9, P.ink).rect(x + 1, 43 - 8, w - 2, 7, col);
    c.rect(x + 1, 43 - 8, w - 2, 1, P.paper).rect(x + Math.floor(w / 2), 43 - 7, 1, 6, P.bark);
  }
  return c.img;
}

// ---- cloud: above the clouds (a cloud Tech Leader, Wolkenrand; for now Selin's network review)

function cloudBase() {
  const c = new Canvas();
  c.bands(0, [[14, P.water], [14, P.sky], [16, P.ice], [HORIZON - 44, P.paper]]);
  // a far ridge poking through, and big still clouds at the back
  c.ellipse(40, HORIZON + 2, 34, 10, P.ice).ellipse(140, HORIZON + 4, 44, 12, P.ice);
  cloud(c, 4, 18, 44);
  cloud(c, 120, 10, 56);
  // a few birds
  for (const [x, y] of [[70, 12], [76, 15], [96, 9]]) c.px(x, y, P.night).px(x + 1, y - 1, P.night).px(x + 2, y, P.night);
  // the floor: a sea of cloud tops, rows of humps, each with a shade under it; bigger towards the front
  c.rect(0, HORIZON, BD_W, BD_H - HORIZON, P.ice);
  const rows = [[HORIZON - 2, 5, 14], [HORIZON + 6, 7, 20], [HORIZON + 17, 10, 28], [HORIZON + 31, 13, 36]];
  rows.forEach(([y, r, step], n) => {
    // the shade of the whole row first, then its tops, so a hump never cuts into its neighbour
    for (let x = (n * 9) % step; x < BD_W + step; x += step) c.ellipse(x, y + r + 1, step * 0.6, r, P.mist);
    for (let x = (n * 9) % step; x < BD_W + step; x += step) c.ellipse(x - 1, y + r - 1, step * 0.56, r - 1, P.paper);
  });
  return c.img;
}

function cloudDrift() {
  const c = new Canvas();
  cloud(c, 60, 30, 30);
  cloud(c, 150, 36, 22);
  cloud(c, 100, 4, 18);
  return c.img;
}

// ---- deploy: the harbour of a release town (Deployhaven, a future DevOps Tech Leader; for now Kim's golden path).
// Our own symbol on the flag: two arrows chasing each other round a circle, "what is in git is what runs". No
// product's logo or mascot.

/** Our sync emblem: a ring of two arrows, 13 x 13, at (x, y). */
function syncArrows(c, x, y, col, bg) {
  c.ellipse(x + 6.5, y + 6.5, 6.5, 6.5, col).ellipse(x + 6.5, y + 6.5, 4, 4, bg);
  // the two gaps where the arrows' heads are, at the top right and the bottom left
  c.rect(x + 8, y + 1, 3, 3, bg).rect(x + 2, y + 9, 3, 3, bg);
  // the heads
  c.rect(x + 7, y, 1, 4, col).px(x + 6, y + 1, col).px(x + 6, y + 2, col).px(x + 5, y + 1, col);
  c.rect(x + 5, y + 9, 1, 4, col).px(x + 6, y + 10, col).px(x + 6, y + 11, col).px(x + 7, y + 11, col);
}

function deployBase() {
  const c = new Canvas();
  // dusk over the water
  c.bands(0, [[10, P.night], [10, P.water], [12, P.sky], [8, P.orange], [6, P.gold]]);
  // the sea at the horizon, with a glint row
  c.rect(0, 46, BD_W, 8, P.water);
  for (let x = 0; x < BD_W; x += 9) c.rect(x, 48 + (x % 3), 4, 1, P.sky);
  // a crane: a gold mast and jib over the quay
  c.rect(30, 8, 3, 38, P.gold).rect(30, 8, 46, 3, P.gold).rect(33, 11, 1, 2, P.bark);
  for (let x = 34; x < 76; x += 4) c.px(x, 11, P.bark);
  c.rect(64, 11, 1, 16, P.ink).rect(60, 27, 9, 6, P.clay).rect(60, 27, 9, 1, P.orange);
  // stacked containers on the quay
  const boxes = [[96, 34, P.clay], [120, 34, P.water], [144, 34, P.forest], [108, 24, P.gold], [132, 24, P.brick], [170, 34, P.water]];
  for (const [x, y, col] of boxes) {
    c.rect(x, y, 24, 10, P.ink).rect(x + 1, y + 1, 22, 8, col);
    for (let i = 4; i < 22; i += 3) c.rect(x + i, y + 2, 1, 6, P.ink);
  }
  // the flag on its pole near the middle of the picture (the scene shows the middle first): our sync arrows, paper on
  // forest green
  c.rect(84, 6, 2, 40, P.paper).rect(84, 6, 2, 1, P.gold);
  c.rect(86, 8, 20, 16, P.forest).rect(86, 23, 20, 1, P.deepGreen);
  syncArrows(c, 89, 9, P.paper, P.forest);
  // bollards and the quay's edge
  c.rect(0, HORIZON - 2, BD_W, 2, P.ink);
  for (let x = 18; x < BD_W; x += 48) c.rect(x, HORIZON - 6, 4, 4, P.ink).rect(x + 1, HORIZON - 5, 2, 3, P.slate);
  // the quay: planks in wood and bark
  c.rect(0, HORIZON, BD_W, BD_H - HORIZON, P.wood);
  for (let y = HORIZON, row = 0; y < BD_H; row++) {
    const h = 5 + row * 2;
    c.rect(0, y + h - 1, BD_W, 1, P.bark);
    for (let x = (row % 2) * 20; x < BD_W; x += 40) c.rect(x, y, 1, h - 1, P.bark).px(x + 3, y + 1, P.deep);
    y += h;
  }
  return c.img;
}

function deployBlink() {
  const c = new Canvas();
  // the crane's warning light and the harbour lights along the quay
  c.rect(74, 7, 2, 2, P.clay);
  for (let x = 40; x < BD_W; x += 48) c.rect(x, HORIZON - 5, 2, 2, P.gold);
  // the emblem's arrows catch the light
  syncArrows(c, 89, 9, P.gold, null);
  return c.img;
}

// ---- road: Uplink Road and the village's edges (the short road battles)

function roadBase() {
  const c = new Canvas();
  c.bands(0, [[12, P.sky], [16, P.ice], [HORIZON - 28, P.paper]]);
  cloud(c, 120, 8, 40);
  // the hills and a line of trees behind a fence
  c.ellipse(30, HORIZON, 50, 16, P.grass).ellipse(130, HORIZON + 2, 64, 18, P.leaf);
  for (let x = 6; x < BD_W; x += 22) tree(c, x, HORIZON - 4, 5 + (x % 3));
  for (let x = 0; x < BD_W; x += 12) c.rect(x, HORIZON - 7, 2, 7, P.bark);
  c.rect(0, HORIZON - 6, BD_W, 1, P.wood).rect(0, HORIZON - 3, BD_W, 1, P.wood);
  // the verge and the road
  c.rect(0, HORIZON, BD_W, BD_H - HORIZON, P.grass);
  c.rect(0, HORIZON + 10, BD_W, 18, P.sand).rect(0, HORIZON + 10, BD_W, 1, P.wood).rect(0, HORIZON + 27, BD_W, 1, P.wood);
  for (let x = 4; x < BD_W; x += 17) c.px(x, HORIZON + 15 + (x % 7), P.wood).px(x + 7, HORIZON + 20 + (x % 5), P.wood);
  for (let x = 0; x < BD_W; x += 6) c.px(x + 2, HORIZON + 3 + (x % 4), P.forest).px(x, HORIZON + 32 + (x % 5), P.forest);
  // a signpost by the road
  c.rect(160, HORIZON - 14, 2, 22, P.bark).rect(152, HORIZON - 14, 18, 5, P.paper).rect(152, HORIZON - 10, 18, 1, P.wood);
  return c.img;
}

function roadDrift() {
  const c = new Canvas();
  cloud(c, 20, 6, 26);
  cloud(c, 96, 16, 18);
  return c.img;
}

// ---- city: Medior City's streets (the short battles in town)

const TOWERS = [[0, 20, 26, P.slate], [28, 8, 22, P.grey], [52, 26, 30, P.shadow], [84, 14, 24, P.slate], [110, 4, 28, P.grey], [140, 22, 22, P.shadow], [164, 12, 28, P.slate]];

function cityBase() {
  const c = new Canvas();
  c.bands(0, [[10, P.sky], [14, P.ice], [HORIZON - 24, P.paper]]);
  for (const [x, top, w, col] of TOWERS) {
    c.rect(x, top, w, HORIZON - top, P.ink).rect(x + 1, top + 1, w - 2, HORIZON - top - 1, col);
    for (let y = top + 4; y < HORIZON - 6; y += 6) for (let i = x + 3; i < x + w - 4; i += 5) c.rect(i, y, 3, 3, P.night);
  }
  // the pavement and the street
  c.rect(0, HORIZON - 2, BD_W, 2, P.ink);
  c.rect(0, HORIZON, BD_W, 10, P.mist);
  for (let x = 0; x < BD_W; x += 16) c.rect(x, HORIZON, 1, 10, P.grey);
  c.rect(0, HORIZON + 10, BD_W, 2, P.slate);
  c.rect(0, HORIZON + 12, BD_W, BD_H - HORIZON - 12, P.shadow);
  for (let x = 0; x < BD_W; x += 24) c.rect(x, HORIZON + 24, 12, 2, P.paper);
  // a lamp post and a tree in a pot
  c.rect(60, HORIZON - 24, 2, 26, P.ink).rect(56, HORIZON - 26, 8, 3, P.ink);
  c.rect(150, HORIZON + 2, 8, 6, P.bark);
  tree(c, 154, HORIZON + 3, 4);
  return c.img;
}

function cityBlink() {
  const c = new Canvas();
  // windows coming on, a few per tower, and the lamp
  TOWERS.forEach(([x, top, w], t) => {
    let n = 0;
    for (let y = top + 4; y < HORIZON - 6; y += 6) {
      for (let i = x + 3; i < x + w - 4; i += 5) {
        if ((n * 7 + t * 3) % 5 === 0) c.rect(i, y, 3, 3, P.gold);
        n++;
      }
    }
  });
  c.rect(57, HORIZON - 23, 6, 1, P.gold);
  return c.img;
}

/** Every theme: its picture, and the layers the scene animates over it. The ids are battle.yaml's `backdrop`. */
export const BACKDROPS = {
  ops: { base: opsBase, blink: opsBlink },
  delivery: { base: deliveryBase, blink: deliveryBlink, drift: deliveryDrift },
  cloud: { base: cloudBase, drift: cloudDrift },
  deploy: { base: deployBase, blink: deployBlink },
  road: { base: roadBase, drift: roadDrift },
  city: { base: cityBase, blink: cityBlink },
};

/** Every file this script draws, for draw-art.mjs: [path, image]. */
export function backdropArt() {
  return Object.entries(BACKDROPS).flatMap(([id, d]) => [
    [`${BACKDROP_DIR}/${id}.png`, d.base()],
    ...(d.blink ? [[`${BACKDROP_DIR}/${id}-blink.png`, d.blink()]] : []),
    ...(d.drift ? [[`${BACKDROP_DIR}/${id}-drift.png`, d.drift()]] : []),
  ]);
}
