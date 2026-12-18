// Draws Nines' own pixel art: the player, the three Junior Village NPCs, the tinted placeholder
// NPC, the learning-branches boards, our own tiles (server racks, laptop, raised floor, ...) and the Android launcher icons.
// Everything is own work, released CC0, in the 26-colour palette of DESIGN.md. Re-running this
// script rebuilds the same pixels, so the PNGs in the repository are reproducible from this file.
//
//   node tools/art/draw-art.mjs           write the PNGs
//   node tools/art/draw-art.mjs --check   exit 1 when a committed PNG differs from this script
//
// A character sheet is 3 columns (step, stand, step) x 4 rows (down, left, right, up) of 16 x 16
// frames: 48 x 64 px (DESIGN.md, Sizes; the content validator enforces it).

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodePng, encodePng } from './png.mjs';
import { drawText, measure, SIGNS_FILE, signLayout } from './signs.mjs';
import { blockTile, OBS_FILE, obsLayout } from './observatory.mjs';
import { TOWER_FILE, towerLayout, towerTile } from './statustower.mjs';
import { drawHome, HOME_FILE } from './home.mjs';
import { battleArt } from './battle.mjs';
import { backdropArt } from './backdrop.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

import { armSwing, BODY, image, LEGS, pattern, PALETTE, rect, ROWS, set } from './figure.mjs';
import { composeOutfit, drawLayer, drawLayers, LAYER_ORDER } from './drip.mjs';

export { PALETTE };
const P = PALETTE;

/**
 * Per-character changes on top of the body: hair styles, glasses, a beard, headphones.
 * Each is a list of [direction, row, column, character] edits ('*' = all directions but up).
 */
const STYLES = {
  short: [],
  bun: [
    ['down', 0, 6, 'O'], ['down', 0, 7, 'O'], ['down', 0, 8, 'O'], ['down', 0, 9, 'O'],
    ['down', 1, 6, 'H'], ['down', 1, 7, 'H'], ['down', 1, 8, 'H'], ['down', 1, 9, 'h'],
    ['down', 6, 4, 'H'], ['down', 7, 4, 'H'], ['down', 6, 11, 'h'], ['down', 7, 11, 'h'],
    ['up', 0, 6, 'O'], ['up', 0, 7, 'O'], ['up', 0, 8, 'O'], ['up', 0, 9, 'O'],
    ['up', 1, 6, 'H'], ['up', 1, 7, 'H'], ['up', 1, 8, 'H'], ['up', 1, 9, 'h'],
    ['up', 8, 5, 'H'], ['up', 8, 10, 'h'],
    ['left', 0, 8, 'O'], ['left', 0, 9, 'O'], ['left', 0, 10, 'O'],
    ['left', 1, 8, 'H'], ['left', 1, 9, 'H'], ['left', 1, 10, 'h'],
    ['left', 8, 10, 'H'], ['left', 9, 10, 'h'],
  ],
  glasses: [
    ['down', 6, 4, 'A'], ['down', 6, 6, 'A'], ['down', 6, 9, 'A'], ['down', 6, 11, 'A'],
    ['down', 6, 7, 'O'], ['down', 6, 8, 'O'],
    ['left', 6, 4, 'A'], ['left', 6, 5, 'O'], ['left', 6, 6, 'O'],
  ],
  beard: [
    ['down', 7, 4, 'H'], ['down', 7, 11, 'h'], ['down', 8, 5, 'H'], ['down', 8, 6, 'H'], ['down', 8, 7, 'H'], ['down', 8, 8, 'H'], ['down', 8, 9, 'h'], ['down', 8, 10, 'h'],
    ['left', 7, 4, 'H'], ['left', 7, 5, 'H'], ['left', 8, 5, 'H'], ['left', 8, 6, 'H'], ['left', 8, 7, 'H'], ['left', 8, 8, 'h'],
  ],
  headphones: [
    ['down', 2, 4, 'A'], ['down', 1, 5, 'A'], ['down', 1, 10, 'A'], ['down', 2, 11, 'A'],
    ['down', 5, 3, 'A'], ['down', 6, 3, 'A'], ['down', 5, 12, 'A'], ['down', 6, 12, 'A'],
    ['up', 2, 4, 'A'], ['up', 1, 5, 'A'], ['up', 1, 10, 'A'], ['up', 2, 11, 'A'],
    ['up', 5, 3, 'A'], ['up', 6, 3, 'A'], ['up', 5, 12, 'A'], ['up', 6, 12, 'A'],
    ['left', 1, 7, 'A'], ['left', 1, 8, 'A'], ['left', 2, 8, 'A'], ['left', 3, 8, 'A'], ['left', 4, 8, 'A'], ['left', 5, 8, 'A'], ['left', 6, 8, 'A'], ['left', 5, 9, 'A'], ['left', 6, 9, 'A'],
  ],
  lanyard: [
    ['down', 10, 8, 'A'], ['down', 9, 7, 'A'], ['down', 11, 8, 'A'],
  ],
};

export const CHARACTERS = {
  player: {
    file: 'assets/sprites/player.png',
    styles: ['short', 'headphones'],
    colours: { H: P.shadow, h: P.ink, S: P.orange, s: P.clay, C: P.grey, c: P.slate, A: P.gold, P: P.night, p: P.ink, F: P.brick },
  },
  femke: {
    file: 'content/quests/disk-full/femke.png',
    styles: ['bun', 'lanyard'],
    colours: { H: P.bark, h: P.shadow, S: P.orange, s: P.clay, C: P.clay, c: P.brick, A: P.gold, P: P.slate, p: P.shadow, F: P.ink },
  },
  ravi: {
    file: 'content/quests/broken-pipeline/ravi.png',
    styles: ['short', 'glasses'],
    colours: { H: P.shadow, h: P.ink, S: P.wood, s: P.bark, C: P.sky, c: P.water, A: P.ice, P: P.sand, p: P.wood, F: P.bark },
  },
  bas: {
    file: 'content/quests/service-down/bas.png',
    styles: ['short', 'beard'],
    colours: { H: P.gold, h: P.sand, S: P.orange, s: P.clay, C: P.grass, c: P.forest, A: P.gold, P: P.night, p: P.ink, F: P.slate },
  },
  // Stella, the observatory's keeper (content/npcs/stella; behind the release flag observatory): her
  // plum hair up, glasses, a night-blue jacket and a lanyard
  stella: {
    file: 'content/npcs/stella/stella.png',
    styles: ['bun', 'glasses', 'lanyard'],
    colours: { H: P.plum, h: P.shadow, S: P.wood, s: P.bark, C: P.night, c: P.ink, A: P.ice, P: P.slate, p: P.shadow, F: P.ink },
  },
  // Uma, the status tower's keeper (content/npcs/uma; behind the release flag statustower): short
  // dark hair, headphones for the pager, a green jacket
  uma: {
    file: 'content/npcs/uma/uma.png',
    styles: ['short', 'headphones'],
    colours: { H: P.ink, h: P.shadow, S: P.tan, s: P.tanShade, C: P.forest, c: P.deepGreen, A: P.slate, P: P.shadow, p: P.ink, F: P.ink },
  },
  // Clothes in mist and grey are recoloured at runtime with the npc.yaml `tint`.
  placeholder: {
    file: 'assets/sprites/npc-placeholder.png',
    styles: ['short'],
    colours: { H: P.slate, h: P.shadow, S: P.sand, s: P.wood, C: P.mist, c: P.grey, A: P.mist, P: P.shadow, p: P.ink, F: P.ink },
  },
};

// ---- the learning-branches board (DESIGN.md, Cloud branch): a notice board on two posts, drawn as
// an NPC sheet with the same frame in every cell, so the world shows it like any NPC and talking to
// it reads it. W wood, w wood shade, B bark (posts), P paper notes, I ink (writing), G gold pin.
const BOARD = [
  '................',
  '................',
  '..wwwwwwwwwwww..',
  '..wWWWWWWWWWWw..',
  '..wWPPPPWPPPWw..',
  '..wWPIIPWPIPWw..',
  '..wWPPPPWPPPWw..',
  '..wWPIIPWPIPWw..',
  '..wWPPPPWPPPWw..',
  '..wWWWWGWWWWWw..',
  '..wwwwwwwwwwww..',
  '....BB....BB....',
  '....BB....BB....',
  '....BB....BB....',
  '....bb....bb....',
  '................',
];

export const BOARDS = {
  junior: 'content/npcs/board-junior/board.png',
  medior: 'content/npcs/board-medior/board.png',
};

export function drawBoard() {
  const img = image(48, 64);
  const colours = { W: P.wood, w: P.bark, B: P.bark, b: P.shadow, P: P.paper, I: P.ink, G: P.gold };
  for (let row = 0; row < 4; row++) for (let step = 0; step < 3; step++) pattern(img, step * 16, row * 16, BOARD, colours);
  return img;
}

function frameRows(dir, step, styles) {
  const base = dir === 'right' ? 'left' : dir;
  const body = BODY[base].map((r) => [...r]);
  for (const s of styles) {
    for (const [d, row, col, ch] of STYLES[s]) if (d === base) body[row][col] = ch;
  }
  return [...armSwing(body.map((r) => r.join('')), base, step), ...LEGS[base][step]];
}

export function drawCharacter(spec) {
  const img = image(48, 64);
  const colours = { O: P.ink, E: P.ink, ...spec.colours };
  ROWS.forEach((dir, row) => {
    for (let step = 0; step < 3; step++) {
      pattern(img, step * 16, row * 16, frameRows(dir, step, spec.styles), colours, dir === 'right');
    }
  });
  return img;
}

// ---- our own tiles: 8 columns x 4 rows of 16 x 16 (assets/tiles/nines-tiles.png)
//
//  0 collision marker (hidden layer)  1 rack top, LEDs a  2 rack top, LEDs b  3 rack bottom, LEDs a
//  4 rack bottom, LEDs b  5 laptop  6 raised floor  7 raised floor, vent  8 wall, upper
//  9 wall, lower  10 whiteboard  11 dark edge  12 Raspberry Pi  13 exit mat  14 desk monitor
//  16, 17 the taxi (Ctrl+Cab), seen from the side  18 taxi sign  19 mirror  20 jukebox  21 meme board
//  22 espresso machine on the counter  23 clothes rail  24 swag table  25 café sign  26 Wi-Fi router
//  27 counter (the drip and café tiles, DESIGN.md, Drip and The meme café)
//  28, 29 bookcases (two runs of spines)  30 the magazine table  31 a study desk with an open book
//  (the library, DESIGN.md, Certificates and the library)
//  32 badge reader on a post  33 man-trap glass  34 cage mesh  35, 36 the SOC's video wall (left,
//  right)  37 arcade cabinet  38 beer taps on the bar  39 the visitor log on its lectern
//  (Senior Metropolis, DESIGN.md)

export const TILE_NAMES = [
  'collision', 'rack-top-a', 'rack-top-b', 'rack-bottom-a', 'rack-bottom-b', 'laptop', 'floor', 'floor-vent',
  'wall-upper', 'wall-lower', 'whiteboard', 'edge', 'raspberry-pi', 'exit-mat', 'monitor', 'empty',
  'taxi-left', 'taxi-right', 'taxi-sign', 'mirror', 'jukebox', 'meme-board', 'espresso', 'clothes-rail',
  'swag-table', 'cafe-sign', 'router', 'counter', 'bookcase-a', 'bookcase-b', 'magazine-table', 'study-desk',
  'badge-reader', 'mantrap-glass', 'cage-mesh', 'video-wall-left', 'video-wall-right', 'arcade-cabinet', 'bar-taps', 'visitor-log',
];

function rackFront(img, ox, oy, fromRow, toRow, blink) {
  rect(img, ox + 1, oy + fromRow, 14, toRow - fromRow, P.ink);
  rect(img, ox + 2, oy + fromRow, 12, toRow - fromRow, P.shadow);
  for (let y = fromRow; y < toRow; y++) {
    const unit = (y + 16 - fromRow) % 4; // a 4-pixel server unit
    if (unit === 1 || unit === 2) {
      rect(img, ox + 3, oy + y, 10, 1, unit === 1 ? P.slate : P.slate);
      if (unit === 1) {
        const on = ((y >> 2) + (blink ? 1 : 0)) % 2 === 0;
        set(img, ox + 4, oy + y, on ? P.phosphor : P.forest);
        set(img, ox + 6, oy + y, on ? P.forest : P.orange);
        rect(img, ox + 8, oy + y, 4, 1, P.grey);
      } else {
        rect(img, ox + 8, oy + y, 4, 1, P.shadow);
      }
    }
  }
}

function drawRackTop(img, ox, oy, blink) {
  // top face of the rack, seen from above
  rect(img, ox + 1, oy + 0, 14, 4, P.ink);
  rect(img, ox + 2, oy + 1, 12, 2, P.grey);
  rect(img, ox + 2, oy + 1, 12, 1, P.mist);
  rackFront(img, ox, oy, 4, 16, blink);
}

function drawRackBottom(img, ox, oy, blink) {
  rackFront(img, ox, oy, 0, 12, blink);
  rect(img, ox + 1, oy + 12, 14, 3, P.ink);
  rect(img, ox + 2, oy + 12, 12, 1, P.slate);
  rect(img, ox + 1, oy + 15, 2, 1, P.ink);
  rect(img, ox + 13, oy + 15, 2, 1, P.ink);
}

export function drawTiles() {
  const img = image(128, 80);
  const at = (i) => [(i % 8) * 16, Math.floor(i / 8) * 16];
  let ox;
  let oy;

  // 0 collision: hatched, half transparent; only visible in Tiled
  [ox, oy] = at(0);
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) if ((x + y) % 4 === 0 || x === 0 || y === 0 || x === 15 || y === 15) set(img, ox + x, oy + y, P.brick, 160);

  // 1-4 server rack, 16 x 32, in two LED states
  [ox, oy] = at(1);
  drawRackTop(img, ox, oy, false);
  [ox, oy] = at(2);
  drawRackTop(img, ox, oy, true);
  [ox, oy] = at(3);
  drawRackBottom(img, ox, oy, false);
  [ox, oy] = at(4);
  drawRackBottom(img, ox, oy, true);

  // 5 laptop, open, screen towards the viewer, a terminal on it
  [ox, oy] = at(5);
  rect(img, ox + 3, oy + 2, 10, 8, P.ink);
  rect(img, ox + 4, oy + 3, 8, 6, P.screen);
  rect(img, ox + 5, oy + 4, 4, 1, P.phosphor);
  rect(img, ox + 5, oy + 6, 6, 1, P.phosphor);
  rect(img, ox + 5, oy + 8, 2, 1, P.ice);
  rect(img, ox + 2, oy + 10, 12, 4, P.ink);
  rect(img, ox + 3, oy + 10, 10, 3, P.mist);
  for (let x = 4; x < 12; x += 2) set(img, ox + x, oy + 11, P.grey);
  rect(img, ox + 6, oy + 12, 4, 1, P.grey);

  // 6 raised floor; 7 raised floor with a vent
  for (const [i, vent] of [[6, false], [7, true]]) {
    [ox, oy] = at(i);
    rect(img, ox, oy, 16, 16, P.grey);
    rect(img, ox, oy, 16, 1, P.mist);
    rect(img, ox, oy, 1, 16, P.mist);
    rect(img, ox, oy + 15, 16, 1, P.slate);
    rect(img, ox + 15, oy, 1, 16, P.slate);
    if (vent) for (let y = 4; y < 12; y += 2) for (let x = 4; x < 12; x += 2) set(img, ox + x, oy + y, P.shadow);
  }

  // 8, 9 the server room's back wall, two tiles high
  [ox, oy] = at(8);
  rect(img, ox, oy, 16, 16, P.slate);
  rect(img, ox, oy, 16, 3, P.ink);
  rect(img, ox, oy + 3, 16, 1, P.shadow);
  rect(img, ox + 15, oy + 4, 1, 12, P.shadow);
  set(img, ox + 2, oy + 6, P.grey);
  set(img, ox + 13, oy + 6, P.grey);
  [ox, oy] = at(9);
  rect(img, ox, oy, 16, 16, P.slate);
  rect(img, ox + 15, oy, 1, 12, P.shadow);
  rect(img, ox, oy + 11, 16, 1, P.ink);
  rect(img, ox, oy + 12, 16, 4, P.shadow);
  set(img, ox + 2, oy + 8, P.grey);
  set(img, ox + 13, oy + 8, P.grey);

  // 10 whiteboard on the wall
  [ox, oy] = at(10);
  rect(img, ox + 1, oy + 2, 14, 10, P.ink);
  rect(img, ox + 2, oy + 3, 12, 8, P.paper);
  rect(img, ox + 3, oy + 4, 5, 1, P.sky);
  rect(img, ox + 3, oy + 6, 8, 1, P.sky);
  rect(img, ox + 9, oy + 8, 3, 2, P.brick);
  rect(img, ox + 3, oy + 8, 4, 1, P.grass);
  rect(img, ox + 2, oy + 12, 12, 1, P.grey);

  // 11 dark edge: the side and front walls of a room seen from above
  [ox, oy] = at(11);
  rect(img, ox, oy, 16, 16, P.ink);
  rect(img, ox + 6, oy, 4, 16, P.shadow);

  // 12 Raspberry Pi, a small green board
  [ox, oy] = at(12);
  rect(img, ox + 3, oy + 5, 10, 7, P.ink);
  rect(img, ox + 4, oy + 6, 8, 5, P.forest);
  rect(img, ox + 4, oy + 6, 8, 1, P.gold);
  rect(img, ox + 9, oy + 8, 2, 2, P.mist);
  rect(img, ox + 5, oy + 8, 2, 2, P.shadow);

  // 13 exit mat, with an arrow pointing out of the room (down)
  [ox, oy] = at(13);
  rect(img, ox + 1, oy + 2, 14, 12, P.shadow);
  rect(img, ox + 2, oy + 3, 12, 10, P.ink);
  rect(img, ox + 7, oy + 4, 2, 5, P.gold);
  rect(img, ox + 5, oy + 9, 6, 1, P.gold);
  rect(img, ox + 6, oy + 10, 4, 1, P.gold);
  rect(img, ox + 7, oy + 11, 2, 1, P.gold);

  // 14 desk monitor with a dashboard
  [ox, oy] = at(14);
  rect(img, ox + 2, oy + 2, 12, 9, P.ink);
  rect(img, ox + 3, oy + 3, 10, 7, P.night);
  rect(img, ox + 4, oy + 7, 1, 2, P.phosphor);
  rect(img, ox + 6, oy + 5, 1, 4, P.phosphor);
  rect(img, ox + 8, oy + 6, 1, 3, P.orange);
  rect(img, ox + 10, oy + 4, 1, 5, P.phosphor);
  rect(img, ox + 7, oy + 11, 2, 2, P.slate);
  rect(img, ox + 5, oy + 13, 6, 1, P.ink);


  // 16, 17 the taxi: a gold car seen from the side, two tiles long, a roof light, ink windows
  for (const [i, half] of [[16, 0], [17, 1]]) {
    [ox, oy] = at(i);
    const x0 = ox - half * 16; // draw the whole car in both tiles, clipped to each
    const car = (x, y, w, h, c) => {
      for (let j = y; j < y + h; j++) for (let k = x; k < x + w; k++) if (k >= ox && k < ox + 16) set(img, k, oy + j, c);
    };
    car(x0 + 1, 7, 30, 6, P.ink); // outline of the body
    car(x0 + 2, 8, 28, 4, P.gold);
    car(x0 + 2, 11, 28, 1, P.sand);
    car(x0 + 7, 3, 17, 5, P.ink); // cabin
    car(x0 + 8, 4, 15, 4, P.gold);
    car(x0 + 9, 4, 6, 3, P.night); // windows
    car(x0 + 16, 4, 6, 3, P.night);
    car(x0 + 13, 1, 5, 2, P.ink); // roof light
    car(x0 + 14, 1, 3, 1, P.paper);
    for (let k = 0; k < 7; k++) car(x0 + 3 + k * 4, 9, 2, 1, P.ink); // the checker stripe
    car(x0 + 4, 12, 6, 4, P.ink); // wheels
    car(x0 + 22, 12, 6, 4, P.ink);
    car(x0 + 6, 13, 2, 2, P.grey);
    car(x0 + 24, 13, 2, 2, P.grey);
    car(x0 + 29, 9, 2, 1, P.orange); // lights
    car(x0 + 1, 9, 1, 1, P.brick);
  }

  // 18 taxi sign on a pole
  [ox, oy] = at(18);
  rect(img, ox + 7, oy + 6, 2, 10, P.slate);
  rect(img, ox + 3, oy + 1, 10, 6, P.ink);
  rect(img, ox + 4, oy + 2, 8, 4, P.gold);
  for (let k = 0; k < 4; k++) set(img, ox + 4 + k * 2, oy + 4, P.ink);

  // 19 a standing mirror in a wooden frame
  [ox, oy] = at(19);
  rect(img, ox + 3, oy + 1, 10, 14, P.bark);
  rect(img, ox + 4, oy + 2, 8, 12, P.ice);
  rect(img, ox + 5, oy + 3, 2, 6, P.paper);
  rect(img, ox + 8, oy + 9, 3, 4, P.sky);
  rect(img, ox + 2, oy + 15, 12, 1, P.ink);

  // 20 the jukebox: a rounded top, a lit window with records, a grille
  [ox, oy] = at(20);
  rect(img, ox + 2, oy + 3, 12, 13, P.ink);
  rect(img, ox + 4, oy + 1, 8, 2, P.ink);
  rect(img, ox + 3, oy + 4, 10, 11, P.brick);
  rect(img, ox + 5, oy + 2, 6, 2, P.clay);
  rect(img, ox + 4, oy + 5, 8, 4, P.gold);
  for (let k = 0; k < 3; k++) rect(img, ox + 5 + k * 2, oy + 6, 1, 2, P.ink);
  for (let y = 10; y < 14; y += 2) rect(img, ox + 4, oy + y, 8, 1, P.shadow);
  set(img, ox + 3, oy + 4, P.lilac);
  set(img, ox + 12, oy + 4, P.lilac);

  // 21 the meme board: a cork board on the wall with pinned notes
  [ox, oy] = at(21);
  rect(img, ox, oy, 16, 16, P.slate);
  rect(img, ox + 1, oy + 2, 14, 11, P.bark);
  rect(img, ox + 2, oy + 3, 12, 9, P.wood);
  rect(img, ox + 3, oy + 4, 4, 3, P.paper);
  rect(img, ox + 8, oy + 4, 5, 4, P.gold);
  rect(img, ox + 4, oy + 8, 5, 3, P.ice);
  rect(img, ox + 10, oy + 9, 3, 2, P.paper);
  set(img, ox + 5, oy + 4, P.brick);
  set(img, ox + 10, oy + 4, P.brick);
  set(img, ox + 6, oy + 8, P.brick);
  rect(img, ox, oy + 13, 16, 3, P.shadow);

  // 22 the espresso machine on the counter; 27 the counter
  for (const i of [22, 27]) {
    [ox, oy] = at(i);
    rect(img, ox, oy + 6, 16, 10, P.bark);
    rect(img, ox, oy + 6, 16, 2, P.wood);
    rect(img, ox, oy + 15, 16, 1, P.ink);
    rect(img, ox + 2, oy + 9, 12, 1, P.wood);
  }
  [ox, oy] = at(22);
  rect(img, ox + 3, oy + 0, 10, 7, P.ink);
  rect(img, ox + 4, oy + 1, 8, 5, P.mist);
  rect(img, ox + 5, oy + 2, 2, 1, P.phosphor);
  rect(img, ox + 9, oy + 4, 2, 2, P.ink);
  rect(img, ox + 9, oy + 6, 2, 1, P.paper); // a cup

  // 23 a clothes rail with hoodies and tees
  [ox, oy] = at(23);
  rect(img, ox + 1, oy + 2, 14, 1, P.grey);
  rect(img, ox + 1, oy + 2, 1, 14, P.grey);
  rect(img, ox + 14, oy + 2, 1, 14, P.grey);
  for (const [k, c, d] of [[2, P.plum, P.ink], [6, P.sky, P.water], [10, P.paper, P.mist]]) {
    rect(img, ox + k, oy + 3, 3, 8, c);
    rect(img, ox + k, oy + 10, 3, 1, d);
  }
  set(img, ox + 7, oy + 5, P.gold);
  rect(img, ox + 3, oy + 5, 1, 1, P.gold);

  // 24 the swag table: mugs and a stack of folded shirts on a stall
  [ox, oy] = at(24);
  rect(img, ox, oy + 6, 16, 8, P.ink);
  rect(img, ox + 1, oy + 7, 14, 6, P.clay);
  for (let k = 1; k < 15; k += 3) rect(img, ox + k, oy + 7, 2, 6, P.paper);
  rect(img, ox + 1, oy + 14, 2, 2, P.ink);
  rect(img, ox + 13, oy + 14, 2, 2, P.ink);
  rect(img, ox + 2, oy + 2, 3, 4, P.paper); // a mug
  set(img, ox + 5, oy + 3, P.paper);
  set(img, ox + 3, oy + 3, P.clay);
  rect(img, ox + 8, oy + 3, 6, 3, P.plum); // folded hoodies
  rect(img, ox + 8, oy + 1, 6, 2, P.sky);

  // 25 the café sign: an ink plate with a lit coffee cup and a cursor
  [ox, oy] = at(25);
  rect(img, ox + 1, oy + 3, 14, 10, P.ink);
  rect(img, ox + 3, oy + 6, 5, 4, P.phosphor);
  rect(img, ox + 8, oy + 7, 1, 2, P.phosphor);
  rect(img, ox + 4, oy + 4, 1, 1, P.mist);
  rect(img, ox + 6, oy + 4, 1, 1, P.mist);
  rect(img, ox + 10, oy + 9, 3, 1, P.gold);

  // 26 the café's Wi-Fi router: a box with two antennas and lights
  [ox, oy] = at(26);
  rect(img, ox + 3, oy + 2, 1, 6, P.slate);
  rect(img, ox + 12, oy + 2, 1, 6, P.slate);
  rect(img, ox + 2, oy + 8, 12, 5, P.ink);
  rect(img, ox + 3, oy + 9, 10, 3, P.shadow);
  set(img, ox + 4, oy + 10, P.phosphor);
  set(img, ox + 6, oy + 10, P.phosphor);
  set(img, ox + 8, oy + 10, P.orange);

  // 28, 29 bookcases: a wooden case seen from the front, three shelves of book spines in palette
  // colours (two different runs, so a wall of them does not repeat)
  const SPINES = [
    [P.brick, P.water, P.gold, P.forest, P.plum, P.clay, P.night, P.sand],
    [P.forest, P.clay, P.ice, P.brick, P.gold, P.slate, P.plum, P.sky],
  ];
  for (const [n, spines] of SPINES.entries()) {
    [ox, oy] = at(28 + n);
    rect(img, ox + 1, oy, 14, 16, P.bark);
    rect(img, ox + 2, oy + 1, 12, 14, P.shadow);
    for (const [row, top] of [[0, 1], [1, 6], [2, 11]]) {
      let x = ox + 2;
      for (let k = 0; x < ox + 14; k++) {
        const w = (k + row + n) % 3 === 0 ? 2 : 1;
        const h = (k * 7 + row * 3 + n) % 4 === 0 ? 3 : 4;
        rect(img, x, oy + top + (4 - h), Math.min(w, ox + 14 - x), h, spines[(k + row * 3) % spines.length]);
        x += w;
      }
      rect(img, ox + 1, oy + top + 4, 14, 1, P.wood); // the shelf board
    }
    rect(img, ox + 1, oy + 15, 14, 1, P.ink);
  }

  // 30 the magazine table: a low round table, magazines fanned out on it
  [ox, oy] = at(30);
  rect(img, ox + 2, oy + 6, 12, 6, P.wood);
  rect(img, ox + 1, oy + 7, 14, 4, P.wood);
  rect(img, ox + 2, oy + 11, 12, 1, P.bark);
  rect(img, ox + 4, oy + 12, 2, 3, P.bark);
  rect(img, ox + 10, oy + 12, 2, 3, P.bark);
  rect(img, ox + 3, oy + 6, 5, 4, P.paper);
  rect(img, ox + 3, oy + 6, 5, 1, P.clay);
  rect(img, ox + 7, oy + 7, 5, 4, P.ice);
  rect(img, ox + 7, oy + 7, 5, 1, P.water);
  rect(img, ox + 9, oy + 5, 4, 3, P.gold);
  set(img, ox + 4, oy + 8, P.grey);
  set(img, ox + 8, oy + 9, P.slate);

  // 31 a study desk: a wooden desk with an open book and a little lamp
  [ox, oy] = at(31);
  rect(img, ox, oy + 6, 16, 8, P.bark);
  rect(img, ox, oy + 6, 16, 2, P.wood);
  rect(img, ox + 1, oy + 14, 2, 2, P.bark);
  rect(img, ox + 13, oy + 14, 2, 2, P.bark);
  rect(img, ox + 3, oy + 4, 9, 5, P.ink);
  rect(img, ox + 4, oy + 4, 3, 4, P.paper);
  rect(img, ox + 8, oy + 4, 3, 4, P.paper);
  set(img, ox + 5, oy + 5, P.grey);
  set(img, ox + 9, oy + 5, P.grey);
  set(img, ox + 9, oy + 6, P.grey);
  rect(img, ox + 13, oy + 2, 1, 5, P.slate); // the lamp
  rect(img, ox + 12, oy + 1, 3, 2, P.gold);

  // 32 a badge reader on a steel post: a dark panel, a card slot and a red and a green LED
  [ox, oy] = at(32);
  rect(img, ox + 6, oy + 6, 4, 10, P.slate);
  rect(img, ox + 7, oy + 6, 1, 10, P.grey);
  rect(img, ox + 4, oy + 1, 8, 7, P.ink);
  rect(img, ox + 5, oy + 2, 6, 3, P.shadow);
  rect(img, ox + 6, oy + 3, 4, 1, P.mist);
  set(img, ox + 6, oy + 6, P.brick);
  set(img, ox + 9, oy + 6, P.phosphor);
  rect(img, ox + 5, oy + 15, 6, 1, P.ink);

  // 33 man-trap glass: a frame of steel round a pane, a light streak, a floor rail
  [ox, oy] = at(33);
  rect(img, ox + 1, oy, 14, 16, P.slate);
  rect(img, ox + 2, oy + 1, 12, 13, P.ice);
  rect(img, ox + 3, oy + 2, 1, 8, P.paper);
  rect(img, ox + 5, oy + 2, 1, 4, P.paper);
  rect(img, ox + 2, oy + 14, 12, 2, P.shadow);
  rect(img, ox + 7, oy + 1, 2, 13, P.sky);

  // 34 cage mesh: a steel frame with a diamond wire pattern, the floor showing through
  [ox, oy] = at(34);
  rect(img, ox, oy, 16, 1, P.slate);
  rect(img, ox, oy + 15, 16, 1, P.slate);
  rect(img, ox, oy, 1, 16, P.slate);
  rect(img, ox + 15, oy, 1, 16, P.slate);
  for (let y = 1; y < 15; y++) for (let x = 1; x < 15; x++) if ((x + y) % 4 === 0 || (x - y + 16) % 4 === 0) set(img, ox + x, oy + y, P.grey);

  // 35, 36 the SOC's video wall: two screens side by side; graphs and a map on the left, alert
  // rows on the right
  [ox, oy] = at(35);
  rect(img, ox, oy + 1, 16, 13, P.ink);
  rect(img, ox + 1, oy + 2, 15, 11, P.screen);
  for (let x = 2; x < 15; x++) set(img, ox + x, oy + 10 - ((x * 5) % 6), P.phosphor);
  rect(img, ox + 2, oy + 11, 12, 1, P.slate);
  rect(img, ox + 3, oy + 3, 3, 2, P.sky);
  rect(img, ox + 6, oy + 14, 4, 2, P.slate);
  [ox, oy] = at(36);
  rect(img, ox, oy + 1, 16, 13, P.ink);
  rect(img, ox, oy + 2, 15, 11, P.screen);
  for (let k = 0; k < 4; k++) {
    rect(img, ox + 2, oy + 3 + k * 2, 2, 1, k === 1 ? P.orange : P.phosphor);
    rect(img, ox + 5, oy + 3 + k * 2, 8 - (k % 3) * 2, 1, P.mist);
  }
  rect(img, ox + 6, oy + 14, 4, 2, P.slate);

  // 37 an arcade cabinet: a tall plum case, a lit screen, a stick and two buttons
  [ox, oy] = at(37);
  rect(img, ox + 2, oy, 12, 16, P.ink);
  rect(img, ox + 3, oy + 1, 10, 15, P.plum);
  rect(img, ox + 4, oy + 2, 8, 2, P.gold);
  rect(img, ox + 4, oy + 5, 8, 5, P.ink);
  rect(img, ox + 5, oy + 6, 6, 3, P.screen);
  set(img, ox + 6, oy + 7, P.phosphor);
  set(img, ox + 9, oy + 7, P.gold);
  rect(img, ox + 3, oy + 11, 10, 2, P.lilac);
  set(img, ox + 5, oy + 10, P.ink);
  set(img, ox + 5, oy + 11, P.brick);
  set(img, ox + 9, oy + 11, P.gold);
  set(img, ox + 11, oy + 11, P.sky);

  // 38 beer taps on the bar: the counter with three tap handles and a drip tray
  [ox, oy] = at(38);
  rect(img, ox, oy + 7, 16, 9, P.bark);
  rect(img, ox, oy + 7, 16, 2, P.wood);
  rect(img, ox + 2, oy + 5, 12, 2, P.mist);
  for (const [x, c] of [[3, P.gold], [7, P.clay], [11, P.forest]]) {
    rect(img, ox + x, oy + 1, 2, 4, c);
    set(img, ox + x, oy + 5, P.grey);
  }
  rect(img, ox + 2, oy + 9, 12, 1, P.slate);

  // 39 the visitor log on a lectern: an open book, a pen on a cord
  [ox, oy] = at(39);
  rect(img, ox + 6, oy + 9, 4, 7, P.bark);
  rect(img, ox + 4, oy + 15, 8, 1, P.ink);
  rect(img, ox + 2, oy + 3, 12, 7, P.wood);
  rect(img, ox + 3, oy + 3, 5, 5, P.paper);
  rect(img, ox + 8, oy + 3, 5, 5, P.paper);
  for (let k = 0; k < 2; k++) {
    rect(img, ox + 4, oy + 4 + k * 2, 3, 1, P.grey);
    rect(img, ox + 9, oy + 4 + k * 2, 3, 1, P.grey);
  }
  rect(img, ox + 12, oy + 7, 1, 3, P.ink);
  set(img, ox + 13, oy + 10, P.grey);

  return img;
}

export const TILES_FILE = 'assets/tiles/nines-tiles.png';

// ---- the sign tileset (tools/art/signs.mjs has the layout): name plates in English and Dutch,
// rack labels, a notice board and a poster. Text is the game's own pixel font.

/** Each building's plate colour: light text on a dark plate, like the dialogue box. */
const PLATE = {
  'server-room': P.night, office: P.slate, 'homelab-store': P.forest, 'career-office': P.plum,
  'the-stack': P.ink, grachtgarant: P.water, bakery: P.brick, library: P.bark,
  stuiverstroom: P.forest, rackwerf: P.night, 'datacenter-mx': P.shadow, soc: P.water, 'kernel-koffie': P.bark, conflictmarker: P.brick, arcade: P.plum,
};

function drawPlate(img, ox, oy, widthTiles, text, fill) {
  const w = widthTiles * 16;
  // ink outline with cut corners, the fill, a lighter top edge, and the text centred
  rect(img, ox + 1, oy + 2, w - 2, 12, P.ink);
  rect(img, ox + 2, oy + 1, w - 4, 14, P.ink);
  rect(img, ox + 2, oy + 2, w - 4, 12, fill);
  rect(img, ox + 3, oy + 2, w - 6, 1, P.grey);
  rect(img, ox + 2, oy + 13, w - 4, 1, P.shadow);
  const tx = ox + Math.floor((w - measure(text)) / 2);
  drawText(text, tx, oy + 4, (x, y) => set(img, x, y, P.paper));
}

function drawRackLabel(img, ox, oy, text) {
  const w = measure(text) + 2;
  const x0 = ox + Math.floor((16 - w) / 2);
  rect(img, x0, oy + 5, w, 9, P.paper);
  drawText(text, x0 + 1, oy + 6, (x, y) => set(img, x, y, P.ink));
}

export function drawSigns(layout = signLayout()) {
  const img = image(layout.columns * 16, layout.rows * 16);
  const at = (i) => [(i % layout.columns) * 16, Math.floor(i / layout.columns) * 16];
  let ox;
  let oy;

  // the notice board: a wooden frame, cork, three notes and a pin
  [ox, oy] = at(layout.board);
  rect(img, ox + 1, oy + 2, 14, 11, P.bark);
  rect(img, ox + 2, oy + 3, 12, 9, P.sand);
  rect(img, ox + 3, oy + 4, 4, 5, P.paper);
  rect(img, ox + 8, oy + 4, 5, 3, P.ice);
  rect(img, ox + 8, oy + 8, 4, 3, P.paper);
  rect(img, ox + 4, oy + 5, 2, 1, P.grey);
  rect(img, ox + 4, oy + 7, 2, 1, P.grey);
  set(img, ox + 10, oy + 4, P.brick);
  rect(img, ox + 1, oy + 13, 14, 1, P.shadow);

  // the poster: a sheet with a title bar and lines of text
  [ox, oy] = at(layout.poster);
  rect(img, ox + 3, oy + 1, 10, 14, P.ink);
  rect(img, ox + 4, oy + 2, 8, 12, P.paper);
  rect(img, ox + 4, oy + 2, 8, 3, P.clay);
  for (const y of [7, 9, 11]) rect(img, ox + 5, oy + y, y === 11 ? 4 : 6, 1, P.grey);

  // the street posters (DESIGN.md, A livelier world): a sheet each, its picture says what it is about
  const sheet = (i, paper, head) => {
    [ox, oy] = at(i);
    rect(img, ox + 3, oy + 1, 10, 14, P.ink);
    rect(img, ox + 4, oy + 2, 8, 12, paper);
    if (head) rect(img, ox + 4, oy + 2, 8, 2, head);
  };
  // a café flyer: a stroopwafel and its grid, a line of text
  sheet(layout.posters.cafe, P.paper, P.orange);
  rect(img, ox + 5, oy + 5, 6, 5, P.wood);
  for (const x of [6, 8]) rect(img, ox + x, oy + 6, 1, 3, P.bark);
  rect(img, ox + 5, oy + 7, 6, 1, P.bark);
  rect(img, ox + 5, oy + 11, 6, 1, P.grey);
  // a job ad: a plus in the header, a laptop, a line
  sheet(layout.posters.hiring, P.paper, P.sky);
  set(img, ox + 7, oy + 2, P.paper);
  rect(img, ox + 6, oy + 3, 3, 1, P.paper);
  rect(img, ox + 5, oy + 6, 6, 4, P.slate);
  rect(img, ox + 6, oy + 7, 4, 2, P.phosphor);
  rect(img, ox + 4, oy + 10, 8, 1, P.ink);
  rect(img, ox + 5, oy + 12, 5, 1, P.grey);
  // a meetup: two speech bubbles on lilac
  sheet(layout.posters.meetup, P.lilac, P.plum);
  rect(img, ox + 5, oy + 5, 5, 3, P.paper);
  set(img, ox + 6, oy + 8, P.paper);
  rect(img, ox + 7, oy + 9, 4, 3, P.ice);
  set(img, ox + 10, oy + 12, P.ice);
  // a CTF night: a flag on a dark sheet
  sheet(layout.posters.ctf, P.night, P.ink);
  rect(img, ox + 6, oy + 4, 1, 9, P.mist);
  rect(img, ox + 7, oy + 4, 4, 3, P.phosphor);
  rect(img, ox + 8, oy + 5, 1, 1, P.screen);
  rect(img, ox + 5, oy + 13, 6, 1, P.slate);
  // a building site: hazard stripes top and bottom, a crane hook
  sheet(layout.posters.site, P.gold);
  for (let x = 4; x < 12; x++) if (x % 2 === 0) {
    rect(img, ox + x, oy + 2, 1, 2, P.ink);
    rect(img, ox + x, oy + 12, 1, 2, P.ink);
  }
  rect(img, ox + 7, oy + 5, 1, 4, P.ink);
  rect(img, ox + 6, oy + 9, 3, 1, P.ink);
  set(img, ox + 6, oy + 8, P.ink);
  // a tear-off flyer: a duck, and the tabs at the bottom, one already taken
  sheet(layout.posters.tearoff, P.paper);
  rect(img, ox + 6, oy + 4, 3, 2, P.gold);
  rect(img, ox + 5, oy + 6, 6, 3, P.gold);
  set(img, ox + 9, oy + 5, P.orange);
  set(img, ox + 7, oy + 4, P.ink);
  for (const x of [4, 6, 10]) rect(img, ox + x, oy + 11, 1, 3, P.grey);
  rect(img, ox + 8, oy + 11, 2, 3, P.ink); // the gap of a tab someone took

  for (const [label, i] of Object.entries(layout.racks)) {
    [ox, oy] = at(i);
    drawRackLabel(img, ox, oy, label);
  }

  for (const [id, f] of Object.entries(layout.facades)) {
    for (const l of ['en', 'nl']) {
      // a plate spans `width` tiles in a row of the sheet; it may wrap to the next row
      const plate = image(f.width * 16, 16);
      drawPlate(plate, 0, 0, f.width, f.text[l], PLATE[id] ?? P.night);
      for (let k = 0; k < f.width; k++) {
        const [tx, ty] = at(f[l] + k);
        for (let y = 0; y < 16; y++) img.data.set(plate.data.subarray((y * plate.width + k * 16) * 4, (y * plate.width + k * 16 + 16) * 4), ((ty + y) * img.width + tx) * 4);
      }
    }
  }
  return img;
}

// ---- the observatory (tools/art/observatory.mjs has the layout; docs/plans/grafana-observatory.md):
// a white dome with a slit and the telescope looking out, a stone drum, wall screens with panels
// that look like dashboards, the telescope inside, the lobby's cinema screen and the name plate. Our
// own drawing in the palette: no logo, no one else's art, nothing that recreates a mark.

export function drawObservatory(layout = obsLayout()) {
  const img = image(layout.columns * 16, layout.rows * 16);
  const at = (i) => [(i % layout.columns) * 16, Math.floor(i / layout.columns) * 16];
  /** Draw `w` x `h` tiles of a picture made on its own canvas into the sheet at block `first`. */
  const blit = (first, w, h, pic) => {
    for (let ty = 0; ty < h; ty++) {
      for (let tx = 0; tx < w; tx++) {
        const [ox, oy] = at(blockTile(first, tx, ty));
        for (let y = 0; y < 16; y++) img.data.set(pic.data.subarray(((ty * 16 + y) * pic.width + tx * 16) * 4, ((ty * 16 + y) * pic.width + tx * 16 + 16) * 4), ((oy + y) * img.width + ox) * 4);
      }
    }
  };

  // the dome: a half ellipse on a ring, lit from the left, panel seams, the open slit with a star in
  // it and the telescope's tube poking out to the upper right
  {
    const d = layout.dome;
    const W = d.width * 16;
    const H = d.height * 16;
    const pic = image(W, H);
    const cx = W / 2 - 0.5;
    const rx = W / 2 - 3;
    const ry = H - 4;
    const base = H - 1;
    const inside = (x, y) => ((x - cx) / rx) ** 2 + ((y - base) / ry) ** 2 <= 1;
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        if (!inside(x, y)) continue;
        const edge = !inside(x - 1, y) || !inside(x + 1, y) || !inside(x, y - 1);
        const shade = (x - cx) / rx; // -1 left .. 1 right
        set(pic, x, y, edge ? P.ink : shade < -0.35 ? P.paper : shade < 0.35 ? P.mist : P.grey);
      }
    }
    // seams: meridians at a third and two thirds, and one ring of panels
    for (let y = 2; y < base - 4; y++) {
      const half = rx * Math.sqrt(Math.max(0, 1 - ((y - base) / ry) ** 2));
      for (const k of [-0.66, 0.66]) {
        const x = Math.round(cx + k * half);
        if (inside(x, y) && inside(x - 1, y) && inside(x + 1, y)) set(pic, x, y, P.slate);
      }
    }
    for (let x = 0; x < W; x++) if (inside(x, base - 26) && inside(x, base - 27) && inside(x - 1, base - 26) && inside(x + 1, base - 26)) set(pic, x, base - 26, P.slate);
    // the slit: open from the top to the ring, night sky inside, one star
    for (let y = 1; y < base - 5; y++) for (let x = Math.round(cx) - 4; x <= Math.round(cx) + 4; x++) if (inside(x, y)) set(pic, x, y, Math.abs(x - cx) > 3.6 ? P.ink : P.night);
    set(pic, Math.round(cx) - 1, 9, P.gold);
    set(pic, Math.round(cx) + 2, 16, P.ice);
    // the telescope: a tube from the slit up and to the right, a lighter top edge and a gold lens
    for (let k = 0; k < 26; k++) {
      const x = Math.round(cx) + k;
      const y = 26 - Math.round(k * 0.62);
      rect(pic, x, y, 2, 4, P.slate);
      set(pic, x, y, P.grey);
      set(pic, x, y + 4, P.ink);
    }
    rect(pic, Math.round(cx) + 26, 8, 3, 5, P.ink);
    rect(pic, Math.round(cx) + 27, 9, 1, 3, P.gold);
    // the ring the dome turns on
    rect(pic, 2, base - 4, W - 4, 4, P.slate);
    rect(pic, 2, base - 4, W - 4, 1, P.grey);
    rect(pic, 2, base, W - 4, 1, P.ink);
    for (let x = 6; x < W - 6; x += 8) set(pic, x, base - 2, P.mist);
    blit(d.first, d.width, d.height, pic);
  }

  // the drum: pale stone blocks in courses, a darker plinth
  {
    const d = layout.drum;
    const W = d.width * 16;
    const H = d.height * 16;
    const pic = image(W, H);
    rect(pic, 0, 0, W, H, P.mist);
    rect(pic, 0, 0, W, 2, P.grey); // the ring's shadow
    for (let y = 7; y < H - 4; y += 6) rect(pic, 0, y, W, 1, P.grey);
    for (let course = 0; course * 6 + 2 < H - 4; course++) {
      const y0 = course * 6 + 2;
      for (let x = course % 2 === 0 ? 10 : 2; x < W; x += 16) rect(pic, x, y0, 1, 5, P.grey);
    }
    rect(pic, 0, H - 4, W, 4, P.slate);
    rect(pic, 0, H - 4, W, 1, P.grey);
    rect(pic, 0, 0, 1, H, P.ink);
    rect(pic, W - 1, 0, 1, H, P.ink);
    blit(d.first, d.width, d.height, pic);
  }

  // the wall screens: a dark bezel, a night-blue panel with a title bar, and what it shows
  const screen = (i) => {
    const [ox, oy] = at(i);
    rect(img, ox + 1, oy + 2, 14, 12, P.ink);
    rect(img, ox + 2, oy + 3, 12, 10, P.night);
    rect(img, ox + 2, oy + 3, 12, 1, P.shadow);
    rect(img, ox + 3, oy + 3, 4, 1, P.grey); // the panel's title
    rect(img, ox + 6, oy + 14, 4, 1, P.ink); // the mount
    return [ox, oy];
  };
  {
    // p99 latency: a flat line that spikes, and a second one that climbs later
    const [ox, oy] = screen(layout.screens.latency);
    const a = [11, 11, 11, 10, 6, 5, 5, 6, 6, 6];
    const b = [12, 12, 12, 12, 12, 12, 10, 9, 8, 8];
    a.forEach((y, k) => set(img, ox + 3 + k, oy + y, P.orange));
    b.forEach((y, k) => set(img, ox + 3 + k, oy + y, P.phosphor));
  }
  {
    // traffic: stacked bars, mostly green, a little gold and a red top on one
    const [ox, oy] = screen(layout.screens.traffic);
    [5, 7, 4, 6, 5].forEach((h, k) => {
      rect(img, ox + 3 + k * 2, oy + 12 - h, 1, h, P.sky);
      if (k === 1) set(img, ox + 3 + k * 2, oy + 12 - h, P.gold);
      if (k === 3) set(img, ox + 3 + k * 2, oy + 12 - h, P.brick);
    });
  }
  {
    // a big number in the pixel font
    const [ox, oy] = screen(layout.screens.uptime);
    drawText('99', ox + 3, oy + 5, (x, y) => set(img, x, y, P.phosphor));
  }
  {
    // log lines, one of them stands out
    const [ox, oy] = screen(layout.screens.logs);
    [[5, 8, P.mist], [7, 6, P.mist], [9, 9, P.orange], [11, 5, P.mist]].forEach(([y, w, c]) => {
      rect(img, ox + 3, oy + y, 2, 1, P.grey);
      rect(img, ox + 6, oy + y, w - 3, 1, c);
    });
  }
  {
    // the telescope: its tube, tilted up, and below it the stand on three legs
    let [ox, oy] = at(layout.telescope.top);
    for (let k = 0; k < 10; k++) rect(img, ox + 3 + k, oy + 12 - k, 3, 3, P.slate);
    for (let k = 0; k < 10; k++) set(img, ox + 3 + k, oy + 12 - k, P.grey);
    rect(img, ox + 12, oy + 1, 3, 4, P.ink);
    rect(img, ox + 13, oy + 2, 1, 2, P.gold);
    rect(img, ox + 6, oy + 13, 4, 3, P.bark);
    [ox, oy] = at(layout.telescope.bottom);
    rect(img, ox + 7, oy, 2, 6, P.bark);
    for (let k = 0; k < 9; k++) {
      set(img, ox + 7 - Math.floor(k / 1.5), oy + 6 + k, P.wood);
      set(img, ox + 8 + Math.floor(k / 1.5), oy + 6 + k, P.wood);
      set(img, ox + 8, oy + 6 + k, P.bark);
    }
  }
  {
    // the cinema screen: a frame, red curtains at the sides and a pale screen with a title card
    const c = layout.cinema;
    const W = c.width * 16;
    const H = c.height * 16;
    const pic = image(W, H);
    rect(pic, 0, 2, W, H - 4, P.ink);
    rect(pic, 3, 4, W - 6, H - 8, P.paper);
    rect(pic, 1, 2, 4, H - 4, P.brick);
    rect(pic, W - 5, 2, 4, H - 4, P.brick);
    for (const x of [2, W - 3]) rect(pic, x, 2, 1, H - 4, P.clay);
    rect(pic, 12, 11, W - 24, 2, P.slate);
    rect(pic, 16, 16, W - 32, 1, P.grey);
    rect(pic, 18, 19, W - 36, 1, P.grey);
    rect(pic, 0, H - 2, W, 2, P.shadow);
    blit(c.first, c.width, c.height, pic);
  }
  // the name plate, drawn like every other plate (same height, same frame, the game's font)
  for (const l of ['en', 'nl']) {
    const f = layout.plate;
    if (l === 'nl' && f.nl === f.en) continue;
    const plate = image(f.width * 16, 16);
    drawPlate(plate, 0, 0, f.width, f.text[l], P.shadow);
    for (let k = 0; k < f.width; k++) {
      const [tx, ty] = at(f[l] + k);
      for (let y = 0; y < 16; y++) img.data.set(plate.data.subarray((y * plate.width + k * 16) * 4, (y * plate.width + k * 16 + 16) * 4), ((ty + y) * img.width + tx) * 4);
    }
  }
  return img;
}

// ---- the status tower (tools/art/statustower.mjs has the layout): a slim tower with a status beacon
// on top and a band of lit windows, on a wide base; inside, the uptime board (rows of check dots), a
// status page screen, a pager and a heartbeat line. Our own drawing in the palette: no logo, no one
// else's art, nothing that recreates a mark.

export function drawStatusTower(layout = towerLayout()) {
  const img = image(layout.columns * 16, layout.rows * 16);
  const at = (i) => [(i % layout.columns) * 16, Math.floor(i / layout.columns) * 16];
  const blit = (first, w, h, pic) => {
    for (let ty = 0; ty < h; ty++) {
      for (let tx = 0; tx < w; tx++) {
        const [ox, oy] = at(towerTile(first, tx, ty));
        for (let y = 0; y < 16; y++) img.data.set(pic.data.subarray(((ty * 16 + y) * pic.width + tx * 16) * 4, ((ty * 16 + y) * pic.width + tx * 16 + 16) * 4), ((oy + y) * img.width + ox) * 4);
      }
    }
  };

  // the tower: a beacon cage with a green light, a roof cap, a band of windows with screens glowing in
  // them, and the shaft in night-blue panels with a lighter left edge
  {
    const d = layout.tower;
    const W = d.width * 16;
    const H = d.height * 16;
    const pic = image(W, H);
    const cx = W / 2;
    // the beacon: a mast, a cage, the light and its glow
    rect(pic, cx - 1, 1, 2, 6, P.slate);
    rect(pic, cx - 5, 6, 10, 9, P.ink);
    rect(pic, cx - 4, 7, 8, 7, P.deepGreen);
    rect(pic, cx - 2, 8, 4, 5, P.phosphor);
    set(pic, cx - 1, 9, P.paper);
    for (const x of [cx - 4, cx + 3]) rect(pic, x, 7, 1, 7, P.slate);
    // the roof cap
    rect(pic, 6, 15, W - 12, 3, P.slate);
    rect(pic, 4, 18, W - 8, 3, P.ink);
    rect(pic, 5, 18, W - 10, 1, P.grey);
    // the shaft
    rect(pic, 8, 21, W - 16, H - 21, P.night);
    rect(pic, 8, 21, 2, H - 21, P.water);
    rect(pic, W - 10, 21, 2, H - 21, P.ink);
    rect(pic, 7, 21, 1, H - 21, P.ink);
    rect(pic, W - 8, 21, 1, H - 21, P.ink);
    // the window band: four windows, three green screens and one red
    rect(pic, 10, 26, W - 20, 12, P.ink);
    [P.phosphor, P.phosphor, P.brick, P.phosphor].forEach((c, k) => {
      const x = 12 + k * 10;
      rect(pic, x, 28, 7, 8, P.screen);
      rect(pic, x + 1, 30, 5, 1, c);
      rect(pic, x + 1, 32, 3, 1, c);
      rect(pic, x + 1, 34, 4, 1, P.slate);
    });
    // panel seams down the shaft, and small lit windows
    for (let y = 44; y < H; y += 10) rect(pic, 10, y, W - 20, 1, P.shadow);
    for (let y = 48; y < H - 4; y += 10) for (const x of [16, 30, 44]) if (x < W - 12) rect(pic, x, y, 4, 3, (x + y) % 3 === 0 ? P.gold : P.sky);
    blit(d.first, d.width, d.height, pic);
  }

  // the base: pale concrete with a dark plinth and a ribbon of panels
  {
    const d = layout.base;
    const W = d.width * 16;
    const H = d.height * 16;
    const pic = image(W, H);
    rect(pic, 0, 0, W, H, P.mist);
    rect(pic, 0, 0, W, 2, P.slate);
    for (let x = 8; x < W; x += 16) rect(pic, x, 3, 1, H - 8, P.grey);
    rect(pic, 0, H - 5, W, 5, P.slate);
    rect(pic, 0, H - 5, W, 1, P.grey);
    rect(pic, 0, 0, 1, H, P.ink);
    rect(pic, W - 1, 0, 1, H, P.ink);
    blit(d.first, d.width, d.height, pic);
  }

  const screen = (i) => {
    const [ox, oy] = at(i);
    rect(img, ox + 1, oy + 2, 14, 12, P.ink);
    rect(img, ox + 2, oy + 3, 12, 10, P.night);
    rect(img, ox + 2, oy + 3, 12, 1, P.shadow);
    rect(img, ox + 3, oy + 3, 4, 1, P.grey);
    rect(img, ox + 6, oy + 14, 4, 1, P.ink);
    return [ox, oy];
  };
  {
    // uptime dots: rows of checks, one red at the end of a row
    const [ox, oy] = screen(layout.screens.uptime);
    for (let r = 0; r < 4; r++) for (let k = 0; k < 5; k++) set(img, ox + 3 + k * 2, oy + 5 + r * 2, r === 2 && k >= 3 ? P.brick : P.phosphor);
  }
  {
    // a status page: a title bar, three rows with a green tick each
    const [ox, oy] = screen(layout.screens.page);
    rect(img, ox + 2, oy + 4, 12, 9, P.paper);
    rect(img, ox + 3, oy + 5, 6, 1, P.slate);
    for (let r = 0; r < 3; r++) {
      rect(img, ox + 3, oy + 7 + r * 2, 6, 1, P.grey);
      set(img, ox + 11, oy + 7 + r * 2, P.grass);
    }
  }
  {
    // the pager: a small box with a display and a red light
    const [ox, oy] = at(layout.screens.pager);
    rect(img, ox + 4, oy + 3, 8, 11, P.ink);
    rect(img, ox + 5, oy + 4, 6, 4, P.screen);
    rect(img, ox + 6, oy + 5, 4, 1, P.phosphor);
    rect(img, ox + 6, oy + 10, 1, 1, P.brick);
    rect(img, ox + 9, oy + 10, 1, 1, P.grey);
    rect(img, ox + 6, oy + 12, 4, 1, P.slate);
  }
  {
    // a heartbeat line that goes flat
    const [ox, oy] = screen(layout.screens.heartbeat);
    [8, 8, 5, 11, 8, 8, 8, 8, 8, 8].forEach((y, k) => set(img, ox + 3 + k, oy + y, k < 5 ? P.phosphor : P.gold));
  }
  {
    // the uptime board: a wide screen, rows of dots per monitor, one row turning red
    const b = layout.board;
    const W = b.width * 16;
    const H = b.height * 16;
    const pic = image(W, H);
    rect(pic, 0, 2, W, H - 4, P.ink);
    rect(pic, 2, 4, W - 4, H - 8, P.night);
    rect(pic, 3, 5, 14, 1, P.grey);
    for (let r = 0; r < 5; r++) {
      rect(pic, 4, 9 + r * 4, 8, 1, P.mist);
      for (let k = 0; k < 22; k++) set(pic, 15 + k * 2, 9 + r * 4, r === 2 && k >= 17 ? P.brick : r === 4 && k % 7 === 3 ? P.gold : P.phosphor);
    }
    rect(pic, 0, H - 2, W, 2, P.shadow);
    blit(b.first, b.width, b.height, pic);
  }
  {
    // the stairs up to the floor that is not open yet (the sign by them says what comes there): concrete
    // steps against the back wall, darker as they go up, a steel rail each side
    for (const [i, part] of [[layout.stairs.upper, 0], [layout.stairs.lower, 1]]) {
      const [ox, oy] = at(i);
      const steps = part === 0 ? [P.ink, P.shadow, P.shadow, P.slate, P.slate] : [P.slate, P.grey, P.grey, P.mist, P.mist];
      for (let s = 0; s < 5; s++) {
        rect(img, ox + 2, oy + 1 + s * 3, 12, 3, steps[s]);
        rect(img, ox + 2, oy + 1 + s * 3 + 2, 12, 1, part === 0 && s < 3 ? P.ink : P.shadow);
      }
      // the top row: the ceiling's edge above the upper tile, the last step's tread on the lower one (no gap at the seam)
      rect(img, ox, oy, 16, 1, part === 0 ? P.ink : steps[0]);
      rect(img, ox, oy, 1, 16, P.grey);
      rect(img, ox + 15, oy, 1, 16, P.grey);
      rect(img, ox + 1, oy, 1, 16, P.ink);
      rect(img, ox + 14, oy, 1, 16, P.ink);
      for (const y of part === 0 ? [1, 7, 13] : [3, 9, 15]) {
        set(img, ox, oy + y, P.mist);
        set(img, ox + 15, oy + y, P.mist);
      }
    }
    // the standing sign by them: a board on two legs with an arrow up and a small cloud
    const [ox, oy] = at(layout.stairs.sign);
    rect(img, ox + 4, oy + 11, 1, 5, P.slate);
    rect(img, ox + 11, oy + 11, 1, 5, P.slate);
    rect(img, ox + 1, oy + 1, 14, 11, P.ink);
    rect(img, ox + 2, oy + 2, 12, 9, P.night);
    // the arrow up
    rect(img, ox + 4, oy + 3, 2, 1, P.gold);
    rect(img, ox + 3, oy + 4, 4, 1, P.gold);
    rect(img, ox + 2, oy + 5, 6, 1, P.gold);
    rect(img, ox + 4, oy + 6, 2, 4, P.gold);
    // the cloud
    rect(img, ox + 9, oy + 6, 5, 2, P.sky);
    rect(img, ox + 10, oy + 5, 2, 1, P.sky);
    rect(img, ox + 9, oy + 8, 5, 1, P.ice);
  }
  for (const l of ['en', 'nl']) {
    const f = layout.plate;
    if (l === 'nl' && f.nl === f.en) continue;
    const plate = image(f.width * 16, 16);
    drawPlate(plate, 0, 0, f.width, f.text[l], P.shadow);
    for (let k = 0; k < f.width; k++) {
      const [tx, ty] = at(f[l] + k);
      for (let y = 0; y < 16; y++) img.data.set(plate.data.subarray((y * plate.width + k * 16) * 4, (y * plate.width + k * 16 + 16) * 4), ((ty + y) * img.width + tx) * 4);
    }
  }
  return img;
}

// ---- the Android launcher icon: the player, standing and facing you, on a night-blue ground
//
// Whole-number scales only, so the pixels stay square. Per density (mdpi 1x ... xxxhdpi 4x):
// the legacy square and round icons are 48 dp with the player at 2 px per pixel per dp-scale;
// the adaptive icon's foreground is 108 dp with the player at 4, inside its 66 dp safe circle
// (the ground is the colour ic_launcher_background in android/app/src/main/res/values).

const ICON_DENSITIES = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };
export const ICON_GROUND = P.night;

function playerFrame() {
  const sheet = drawCharacter(CHARACTERS.player);
  const frame = image(16, 16);
  for (let y = 0; y < 16; y++) frame.data.set(sheet.data.subarray((y * 48 + 16) * 4, (y * 48 + 32) * 4), y * 16 * 4);
  return frame;
}

export function iconImage(size, scale, ground) {
  const img = image(size, size);
  const r = size / 2;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const inside = ground === 'square' || (ground === 'round' && (x + 0.5 - r) ** 2 + (y + 0.5 - r) ** 2 <= r * r);
      if (inside) set(img, x, y, ICON_GROUND);
    }
  }
  const frame = playerFrame();
  const off = (size - 16 * scale) / 2;
  for (let y = 0; y < 16; y++) {
    for (let x = 0; x < 16; x++) {
      const i = (y * 16 + x) * 4;
      if (frame.data[i + 3] === 0) continue;
      for (let j = 0; j < scale; j++) for (let k = 0; k < scale; k++) img.data.set(frame.data.subarray(i, i + 4), ((off + y * scale + j) * size + off + x * scale + k) * 4);
    }
  }
  return img;
}

export function drawIcons() {
  const res = 'android/app/src/main/res';
  return [
    ...Object.entries(ICON_DENSITIES).flatMap(([name, d]) => [
      [`${res}/mipmap-${name}/ic_launcher.png`, iconImage(48 * d, 2 * d, 'square')],
      [`${res}/mipmap-${name}/ic_launcher_round.png`, iconImage(48 * d, 2 * d, 'round')],
      [`${res}/mipmap-${name}/ic_launcher_foreground.png`, iconImage(108 * d, 4 * d, 'none')],
    ]),
    // the store listing's 512 x 512 icon (PLAY_STORE.md): full square, Play rounds the corners
    ['store/icon-512.png', iconImage(512, 24, 'square')],
  ];
}

// ---- the café's people and the barista, dressed from the drip layers (tools/art/drip.mjs) in
// palette colours. Their sheets live in their content folders and are declared in their npc.yaml.

const look = (skin, hair, shapes, colours) => ({ skin, hair, shapes, colours });
export const DRESSED = {
  dewi: ['content/quests/captive-portal/dewi.png', look(['wood', 'bark'], ['sky', 'water'], { hair: 'headscarf', top: 'tee', bottom: 'trousers', shoes: 'sneakers', accessory: 'mug' }, { top: { main: 'clay', shade: 'brick' }, bottom: { main: 'shadow', shade: 'ink' }, shoes: { main: 'paper', accent: 'clay' }, accessory: { accent: 'clay' } })],
  tabitha: ['content/quests/tabs-vs-spaces/tabitha.png', look(['porcelain', 'porcelainShade'], ['gold', 'sand'], { hair: 'long', top: 'sweater', bottom: 'skirt', shoes: 'boots', accessory: 'glasses' }, { top: { main: 'sky', shade: 'water', accent: 'paper' }, bottom: { main: 'night', shade: 'ink', accent: 'gold' }, shoes: { main: 'bark', shade: 'shadow' }, accessory: { main: 'ink' } })],
  cora: ['content/npcs/cora/cora.png', look(['tan', 'tanShade'], ['shadow', 'ink'], { hair: 'bun', top: 'blazer', bottom: 'trousers', shoes: 'sneakers', accessory: 'lanyard' }, { top: { main: 'slate', shade: 'shadow', accent: 'paper' }, bottom: { main: 'shadow', shade: 'ink' }, shoes: { main: 'ink', accent: 'ink' }, accessory: { main: 'gold', accent: 'paper' } })],
  joep: ['content/npcs/joep/joep.png', look(['sand', 'wood'], ['clay', 'brick'], { hair: 'curls', top: 'hoodie', bottom: 'shorts', shoes: 'socks', accessory: 'laptop' }, { top: { main: 'grey', shade: 'slate' }, bottom: { main: 'sand', shade: 'wood' }, shoes: { main: 'paper', accent: 'brick' }, accessory: { main: 'grey', accent: 'orange' } })],
  max: ['content/npcs/max/max.png', look(['orange', 'clay'], ['gold', 'sand'], { hair: 'buzz', top: 'hoodie-logo', bottom: 'cargo', shoes: 'sneakers', accessory: 'headphones' }, { top: { main: 'ink', shade: 'shadow', accent: 'gold' }, bottom: { main: 'forest', shade: 'deepGreen', accent: 'sand' }, shoes: { main: 'paper', accent: 'gold' }, accessory: { main: 'lilac' } })],
  bert: ['content/npcs/bert/bert.png', look(['deep', 'deepShade', 'mist'], ['mist', 'grey'], { hair: 'bald', face: 'beard', top: 'longsleeve', bottom: 'trousers', shoes: 'boots', accessory: 'glasses' }, { top: { main: 'water', shade: 'night' }, bottom: { main: 'slate', shade: 'shadow' }, shoes: { main: 'bark', shade: 'shadow' }, accessory: { main: 'ink' } })],
  ari: ['content/npcs/ari/ari.png', look(['porcelain', 'porcelainShade'], ['shadow', 'ink'], { hair: 'long', top: 'hoodie', bottom: 'trousers', shoes: 'sneakers', accessory: 'beanie' }, { top: { main: 'sky', shade: 'water' }, bottom: { main: 'night', shade: 'ink' }, shoes: { main: 'ink', accent: 'paper' }, accessory: { main: 'shadow', shade: 'ink', accent: 'sky' } })],
  ilse: ['content/npcs/ilse/ilse.png', look(['wood', 'bark'], ['mist', 'grey'], { hair: 'locs', top: 'sweater', bottom: 'trousers', shoes: 'sneakers', accessory: 'glasses' }, { top: { main: 'plum', shade: 'ink', accent: 'gold' }, bottom: { main: 'shadow', shade: 'ink' }, shoes: { main: 'bark', accent: 'bark' }, accessory: { main: 'gold' } })],
};

// the study hall's examiner in the library and the exam desk in the Career Office (DESIGN.md,
// Certificates and the library)
DRESSED.willemijn = ['content/npcs/willemijn/willemijn.png', look(['deep', 'deepShade'], ['shadow', 'ink'], { hair: 'locs', top: 'blazer', bottom: 'skirt', shoes: 'boots', accessory: 'glasses' }, { top: { main: 'forest', shade: 'deepGreen', accent: 'paper' }, bottom: { main: 'night', shade: 'ink', accent: 'gold' }, shoes: { main: 'bark', shade: 'shadow' }, accessory: { main: 'gold' } })];
DRESSED.gerrit = ['content/npcs/gerrit/gerrit.png', look(['porcelain', 'porcelainShade'], ['mist', 'grey'], { hair: 'short', face: 'moustache', top: 'sweater', bottom: 'trousers', shoes: 'boots', accessory: 'lanyard' }, { top: { main: 'clay', shade: 'brick', accent: 'paper' }, bottom: { main: 'slate', shade: 'shadow' }, shoes: { main: 'ink', shade: 'ink' }, accessory: { main: 'water', accent: 'paper' } })];

// Senior Metropolis's regulars, its barista and bartender, and the two people you mentor (DESIGN.md,
// Senior Metropolis, Social places and Training others)
DRESSED.floor = ['content/npcs/floor/floor.png', look(['sand', 'wood'], ['bark', 'shadow'], { hair: 'ponytail', top: 'tee', bottom: 'trousers', shoes: 'sneakers', accessory: 'mug' }, { top: { main: 'forest', shade: 'deepGreen' }, bottom: { main: 'bark', shade: 'shadow' }, shoes: { main: 'paper', accent: 'forest' }, accessory: { accent: 'paper' } })];
DRESSED.teun = ['content/npcs/teun/teun.png', look(['porcelain', 'porcelainShade'], ['sand', 'wood'], { hair: 'short', face: 'stubble', top: 'blazer', bottom: 'trousers', shoes: 'boots', accessory: 'glasses' }, { top: { main: 'night', shade: 'ink', accent: 'paper' }, bottom: { main: 'slate', shade: 'shadow' }, shoes: { main: 'bark', shade: 'shadow' }, accessory: { main: 'ink' } })];
DRESSED.noa = ['content/npcs/noa/noa.png', look(['deep', 'deepShade', 'mist'], ['shadow', 'ink'], { hair: 'curls', top: 'sweater', bottom: 'skirt', shoes: 'boots', accessory: 'laptop' }, { top: { main: 'gold', shade: 'sand', accent: 'clay' }, bottom: { main: 'shadow', shade: 'ink', accent: 'gold' }, shoes: { main: 'ink', shade: 'ink' }, accessory: { main: 'grey', accent: 'sky' } })];
DRESSED.pim = ['content/npcs/pim/pim.png', look(['tan', 'tanShade'], ['ink', 'shadow'], { hair: 'buzz', top: 'hoodie', bottom: 'cargo', shoes: 'sneakers', accessory: 'headphones' }, { top: { main: 'clay', shade: 'brick' }, bottom: { main: 'sand', shade: 'wood', accent: 'bark' }, shoes: { main: 'paper', accent: 'sky' }, accessory: { main: 'ink' } })];
DRESSED.sjoerd = ['content/npcs/sjoerd/sjoerd.png', look(['orange', 'clay'], ['brick', 'bark'], { hair: 'bun', face: 'beard', top: 'longsleeve', bottom: 'trousers', shoes: 'boots', accessory: 'none' }, { top: { main: 'ink', shade: 'shadow' }, bottom: { main: 'night', shade: 'ink' }, shoes: { main: 'bark', shade: 'shadow' } })];
DRESSED.evi = ['content/npcs/evi/evi.png', look(['wood', 'bark'], ['ink', 'shadow'], { hair: 'locs', top: 'hoodie-logo', bottom: 'trousers', shoes: 'sneakers', accessory: 'lanyard' }, { top: { main: 'brick', shade: 'ink', accent: 'gold' }, bottom: { main: 'shadow', shade: 'ink' }, shoes: { main: 'ink', accent: 'clay' }, accessory: { main: 'clay', accent: 'paper' } })];
DRESSED.gijs = ['content/npcs/gijs/gijs.png', look(['porcelain', 'porcelainShade'], ['mist', 'grey'], { hair: 'bald', face: 'moustache', top: 'sweater', bottom: 'trousers', shoes: 'socks', accessory: 'glasses' }, { top: { main: 'forest', shade: 'deepGreen', accent: 'sand' }, bottom: { main: 'sand', shade: 'wood' }, shoes: { main: 'paper', accent: 'grey' }, accessory: { main: 'gold' } })];
DRESSED.lieke = ['content/npcs/lieke/lieke.png', look(['tan', 'tanShade'], ['clay', 'brick'], { hair: 'long', top: 'blazer', bottom: 'skirt', shoes: 'boots', accessory: 'none' }, { top: { main: 'plum', shade: 'ink', accent: 'gold' }, bottom: { main: 'night', shade: 'ink', accent: 'gold' }, shoes: { main: 'ink', shade: 'ink' } })];

// the household downstairs in a new game's home (release flag newGameIntro, src/core/flags.ts): who
// greets the player depends on the intro's answers, one of these three stands in the kitchen
DRESSED['home-mom'] = ['content/npcs/home-mom/home-mom.png', look(['orange', 'clay'], ['bark', 'shadow'], { hair: 'bun', top: 'sweater', bottom: 'trousers', shoes: 'socks', accessory: 'mug' }, { top: { main: 'clay', shade: 'brick', accent: 'paper' }, bottom: { main: 'night', shade: 'ink' }, shoes: { main: 'paper', accent: 'clay' }, accessory: { accent: 'sky' } })];
DRESSED['home-wife'] = ['content/npcs/home-wife/home-wife.png', look(['tan', 'tanShade'], ['shadow', 'ink'], { hair: 'long', top: 'tee', bottom: 'trousers', shoes: 'sneakers', accessory: 'glasses' }, { top: { main: 'sky', shade: 'water' }, bottom: { main: 'slate', shade: 'shadow' }, shoes: { main: 'paper', accent: 'sky' }, accessory: { main: 'ink' } })];
DRESSED['home-husband'] = ['content/npcs/home-husband/home-husband.png', look(['sand', 'wood'], ['wood', 'bark'], { hair: 'short', face: 'beard', top: 'hoodie', bottom: 'trousers', shoes: 'sneakers', accessory: 'mug' }, { top: { main: 'forest', shade: 'deepGreen' }, bottom: { main: 'night', shade: 'ink' }, shoes: { main: 'ink', accent: 'paper' }, accessory: { accent: 'clay' } })];

// the neighbours on Loopback Lane, the street of a new game's home (release flag newGameIntro): Hennie in her
// garden hat, Kai the kid next door, Rik the gamer in his headphones, Harm the retiree in his cardigan
DRESSED['lane-hennie'] = ['content/npcs/lane-hennie/lane-hennie.png', look(['porcelain', 'porcelainShade'], ['mist', 'grey'], { hair: 'short', top: 'longsleeve', bottom: 'trousers', shoes: 'boots', accessory: 'cap' }, { top: { main: 'forest', shade: 'deepGreen' }, bottom: { main: 'bark', shade: 'shadow' }, shoes: { main: 'forest', shade: 'deepGreen' }, accessory: { main: 'sand', shade: 'wood', accent: 'leaf' } })];
DRESSED['lane-kai'] = ['content/npcs/lane-kai/lane-kai.png', look(['tan', 'tanShade'], ['ink', 'shadow'], { hair: 'curls', top: 'tee', bottom: 'shorts', shoes: 'sneakers', accessory: 'none' }, { top: { main: 'gold', shade: 'sand' }, bottom: { main: 'water', shade: 'night' }, shoes: { main: 'paper', accent: 'clay' } })];
DRESSED['lane-rik'] = ['content/npcs/lane-rik/lane-rik.png', look(['porcelain', 'porcelainShade'], ['bark', 'shadow'], { hair: 'long', face: 'stubble', top: 'hoodie-logo', bottom: 'trousers', shoes: 'socks', accessory: 'headphones' }, { top: { main: 'plum', shade: 'ink', accent: 'phosphor' }, bottom: { main: 'shadow', shade: 'ink' }, shoes: { main: 'paper', accent: 'grey' }, accessory: { main: 'ink' } })];
DRESSED['lane-harm'] = ['content/npcs/lane-harm/lane-harm.png', look(['deep', 'deepShade', 'mist'], ['mist', 'grey'], { hair: 'bald', face: 'moustache', top: 'sweater', bottom: 'trousers', shoes: 'boots', accessory: 'glasses' }, { top: { main: 'sand', shade: 'wood', accent: 'bark' }, bottom: { main: 'slate', shade: 'shadow' }, shoes: { main: 'bark', shade: 'shadow' }, accessory: { main: 'gold' } })];

// Uplink Road, the world map's first road (release flag worldMap; docs/explanation/world-map.md): Hanneke, the
// village's Ops Leader, in a sysadmin's cardigan with her lanyard and a mug of tea; Tijs the hiker with a laptop
// in his rucksack days; Saar the courier in her hi-vis jacket and cap
DRESSED.hanneke = ['content/npcs/hanneke/hanneke.png', look(['wood', 'bark'], ['grey', 'slate'], { hair: 'bun', top: 'sweater', bottom: 'trousers', shoes: 'boots', accessory: 'lanyard' }, { top: { main: 'night', shade: 'ink', accent: 'gold' }, bottom: { main: 'bark', shade: 'shadow' }, shoes: { main: 'ink', shade: 'ink' }, accessory: { main: 'gold', accent: 'paper' } })];
DRESSED.tijs = ['content/npcs/tijs/tijs.png', look(['porcelain', 'porcelainShade'], ['sand', 'wood'], { hair: 'curls', face: 'beard', top: 'longsleeve', bottom: 'cargo', shoes: 'boots', accessory: 'laptop' }, { top: { main: 'forest', shade: 'deepGreen' }, bottom: { main: 'sand', shade: 'wood', accent: 'bark' }, shoes: { main: 'bark', shade: 'shadow' }, accessory: { main: 'grey', accent: 'sky' } })];
DRESSED.saar = ['content/npcs/saar/saar.png', look(['deep', 'deepShade'], ['ink', 'shadow'], { hair: 'ponytail', top: 'hoodie', bottom: 'trousers', shoes: 'sneakers', accessory: 'cap' }, { top: { main: 'gold', shade: 'orange' }, bottom: { main: 'shadow', shade: 'ink' }, shoes: { main: 'ink', accent: 'gold' }, accessory: { main: 'orange', shade: 'clay', accent: 'paper' } })];

// the short street battles on the battle scene (release flag worldMap; Mark, 16 Dec 2026): Wout the surveyor and
// Nienke the birdwatcher on Uplink Road, Mirthe the dog walker at Junior Village's east edge, Stijn of the food truck
// and Bregje the developer on a bench in Medior City
DRESSED.wout = ['content/npcs/wout/wout.png', look(['sand', 'wood'], ['bark', 'shadow'], { hair: 'short', face: 'stubble', top: 'longsleeve', bottom: 'cargo', shoes: 'boots', accessory: 'cap' }, { top: { main: 'orange', shade: 'clay' }, bottom: { main: 'slate', shade: 'shadow', accent: 'ink' }, shoes: { main: 'bark', shade: 'shadow' }, accessory: { main: 'orange', shade: 'clay', accent: 'paper' } })];
DRESSED.nienke = ['content/npcs/nienke/nienke.png', look(['porcelain', 'porcelainShade'], ['gold', 'sand'], { hair: 'long', top: 'sweater', bottom: 'trousers', shoes: 'boots', accessory: 'beanie' }, { top: { main: 'forest', shade: 'deepGreen', accent: 'leaf' }, bottom: { main: 'sand', shade: 'wood' }, shoes: { main: 'bark', shade: 'shadow' }, accessory: { main: 'clay', shade: 'brick', accent: 'paper' } })];
DRESSED.mirthe = ['content/npcs/mirthe/mirthe.png', look(['deep', 'deepShade', 'mist'], ['ink', 'shadow'], { hair: 'curls', top: 'hoodie', bottom: 'trousers', shoes: 'sneakers', accessory: 'none' }, { top: { main: 'sky', shade: 'water' }, bottom: { main: 'night', shade: 'ink' }, shoes: { main: 'ink', accent: 'paper' } })];
DRESSED.stijn = ['content/npcs/stijn/stijn.png', look(['tan', 'tanShade'], ['shadow', 'ink'], { hair: 'short', face: 'beard', top: 'tee', bottom: 'trousers', shoes: 'sneakers', accessory: 'none' }, { top: { main: 'clay', shade: 'brick' }, bottom: { main: 'shadow', shade: 'ink' }, shoes: { main: 'ink', accent: 'gold' } })];
DRESSED.bregje = ['content/npcs/bregje/bregje.png', look(['wood', 'bark'], ['clay', 'brick'], { hair: 'bun', top: 'hoodie', bottom: 'trousers', shoes: 'sneakers', accessory: 'glasses' }, { top: { main: 'plum', shade: 'ink' }, bottom: { main: 'night', shade: 'ink' }, shoes: { main: 'paper', accent: 'plum' }, accessory: { main: 'ink' } })];

// Medior City's Delivery Leader (the world map's M2, release flag worldMap): Marloes, in a blazer over a tee, with
// her laptop on one arm
DRESSED.marloes = ['content/npcs/marloes/marloes.png', look(['tan', 'tanShade'], ['bark', 'shadow'], { hair: 'ponytail', top: 'blazer', bottom: 'trousers', shoes: 'boots', accessory: 'laptop' }, { top: { main: 'clay', shade: 'brick', accent: 'paper' }, bottom: { main: 'ink', shade: 'shadow' }, shoes: { main: 'bark', shade: 'shadow' }, accessory: { main: 'grey', accent: 'sky' } })];

// Dirk, a road worker in hi-vis and a cap, where Ingrid stood at the village's east road (M2, release flag worldMap)
DRESSED.dirk = ['content/npcs/dirk/dirk.png', look(['porcelain', 'porcelainShade'], ['sand', 'wood'], { hair: 'short', face: 'beard', top: 'hoodie', bottom: 'cargo', shoes: 'boots', accessory: 'cap' }, { top: { main: 'orange', shade: 'clay' }, bottom: { main: 'night', shade: 'ink', accent: 'bark' }, shoes: { main: 'bark', shade: 'shadow' }, accessory: { main: 'gold', shade: 'sand', accent: 'ink' } })];

export function drawDressed() {
  const layers = Object.fromEntries(LAYER_ORDER.map((l) => [l, drawLayer(l)]));
  return Object.values(DRESSED).map(([file, outfit]) => [file, composeOutfit(layers, outfit)]);
}

// ---- certificate seals (DESIGN.md, Certificates and the library): one 24 x 24 seal per
// certificate and per Tech Leader's badge (a title is words, never a seal), in a row: a rosette with ribbon tails and the topic's own pixel icon. The
// Certificates screen shows an earned one in colour and an unearned one as a silhouette. Our own
// shapes: a seal on a certificate, never a franchise's badge or a vendor's logo.

export const SEALS_FILE = 'assets/sprites/badges.png';
export const SEAL_SIZE = 24;

const ICONS = {
  // a prompt and a cursor
  prompt: ['..........', '.##.......', '..##......', '...##.....', '..##......', '.##.......', '..........', '.....####.', '..........', '..........'],
  // a branch: two commits on a line, one forking off
  branch: ['..........', '..#.......', '..#....#..', '..#....#..', '..#...#...', '..#..#....', '..###.....', '..#.......', '..#.......', '..........'],
  // three pods in a cluster
  pods: ['..........', '.###..###.', '.#.#..#.#.', '.###..###.', '..........', '...###....', '...#.#....', '...###....', '..........', '..........'],
  cloud: ['..........', '..........', '....###...', '..######..', '.########.', '##########', '##########', '.########.', '..........', '..........'],
  // a manifest: a page with lines and a folded corner
  page: ['.######...', '.#....##..', '.#.##..#..', '.#......#.', '.#.####.#.', '.#......#.', '.#.###..#.', '.#......#.', '.########.', '..........'],
  // a compass rose: north and south points on a ring
  compass: ['....#.....', '...###....', '.#######..', '#..###..#.', '#..#.#..#.', '#..###..#.', '.#######..', '...###....', '....#.....', '..........'],
  shield: ['..........', '.########.', '.#......#.', '.#..##..#.', '.#.####.#.', '.#..##..#.', '..#....#..', '...#..#...', '....##....', '..........'],
  // the relay hut's mast: an antenna with two waves (Hanneke, the Ops Leader's badge)
  relay: ['.#......#.', '#..#..#..#', '#.#....#.#', '#..#..#..#', '.#..##..#.', '....##....', '...#..#...', '...####...', '..#....#..', '..........'],
  // a parcel with an arrow out of it: a release shipped (Medior City's Delivery Leader's badge)
  ship: ['......#...', '......##..', '.#########', '......##..', '......#...', '.######...', '.#..#..#..', '.#..#..#..', '.######...', '..........'],
};

/** Per seal: the disc's colour, the icon and its colour, the ribbons' colour. */
export const SEALS = [
  { disc: P.forest, icon: 'prompt', ink: P.phosphor, ribbon: P.forest },
  { disc: P.clay, icon: 'branch', ink: P.paper, ribbon: P.brick },
  { disc: P.water, icon: 'pods', ink: P.paper, ribbon: P.night },
  { disc: P.sky, icon: 'cloud', ink: P.paper, ribbon: P.water },
  { disc: P.night, icon: 'page', ink: P.ice, ribbon: P.water },
  { disc: P.deepGreen, icon: 'compass', ink: P.leaf, ribbon: P.forest },
  { disc: P.plum, icon: 'shield', ink: P.paper, ribbon: P.lilac },
  // the Tech Leaders' badges (Mark, 15 Dec 2026, #160; release flag worldMap): the same rosette, a leader's icon
  { disc: P.shadow, icon: 'relay', ink: P.gold, ribbon: P.night },
  { disc: P.brick, icon: 'ship', ink: P.paper, ribbon: P.clay },
];

export function drawSeals() {
  const S = SEAL_SIZE;
  const img = image(S * SEALS.length, S);
  SEALS.forEach((seal, n) => {
    const ox = n * S;
    // two ribbon tails under the rosette, notched at the end
    for (const [x0, dir] of [[7, -1], [13, 1]]) {
      for (let y = 13; y < 24; y++) rect(img, ox + x0 + dir * Math.floor((y - 13) / 5), y, 4, 1, seal.ribbon);
      rect(img, ox + x0 + 1 + dir * 2, 23, 2, 1, P.ink, 0); // the notch
      set(img, ox + x0 + 1 + dir * 2, 23, seal.ribbon, 0);
    }
    // the rosette: a scalloped gold ring with an ink outline, the coloured disc inside
    const cx = 11.5;
    const cy = 9.5;
    for (let y = 0; y < 21; y++) {
      for (let x = 0; x < S; x++) {
        const dx = x - cx;
        const dy = y - cy;
        const d = Math.sqrt(dx * dx + dy * dy);
        const a = Math.atan2(dy, dx);
        const edge = 9.4 + 0.7 * Math.cos(a * 12);
        if (d <= edge + 0.6 && d > edge - 0.6) set(img, ox + x, y, P.ink);
        else if (d <= edge - 0.6 && d > 7.2) set(img, ox + x, y, P.gold);
        else if (d <= 7.2 && d > 6.5) set(img, ox + x, y, P.sand);
        else if (d <= 6.5) set(img, ox + x, y, seal.disc);
      }
    }
    // the icon, 10 x 10, in the middle of the disc
    ICONS[seal.icon].forEach((row, y) => [...row].forEach((ch, x) => ch === '#' && set(img, ox + 7 + x, 5 + y, seal.ink)));
  });
  return img;
}

// ---- ambient traffic (DESIGN.md, A livelier world): small cars seen from the side, 32 x 16 each,
// nose to the right (the game mirrors them for the other way). Own work, in the palette.
export const CARS_FILE = 'assets/sprites/cars.png';
/** Body, shade and window colours per car, left to right in the sheet; the last is Ctrl+Cab, on a fare. */
export const CARS = [
  { body: P.clay, shade: P.brick, shape: 'hatch' },
  { body: P.sky, shade: P.water, shape: 'sedan' },
  { body: P.leaf, shade: P.forest, shape: 'hatch' },
  { body: P.lilac, shade: P.plum, shape: 'sedan' },
  { body: P.mist, shade: P.grey, shape: 'van' },
  { body: P.gold, shade: P.sand, shape: 'cab' },
];

export function drawCars() {
  const img = image(32 * CARS.length, 16);
  CARS.forEach((car, n) => {
    const ox = n * 32;
    const r = (x, y, w, h, c) => rect(img, ox + x, y, w, h, c);
    // the cabin: a van is tall and boxy, a hatchback slopes at the back, a sedan has a boot
    if (car.shape === 'van') {
      r(3, 2, 24, 6, P.ink);
      r(4, 3, 22, 5, car.body);
      r(19, 3, 6, 3, P.night); // the windscreen side
      r(8, 3, 9, 3, P.night);
    } else {
      const [x0, w] = car.shape === 'hatch' ? [5, 18] : [8, 15];
      r(x0, 3, w, 5, P.ink);
      r(x0 + 1, 4, w - 2, 4, car.body);
      r(x0 + 2, 4, Math.floor((w - 5) / 2), 3, P.night); // windows
      r(x0 + 3 + Math.floor((w - 5) / 2), 4, Math.ceil((w - 5) / 2), 3, P.night);
    }
    if (car.shape === 'cab') {
      r(13, 1, 5, 2, P.ink); // the roof light, off: on a fare
      r(14, 1, 3, 1, P.slate);
    }
    r(1, 7, 30, 6, P.ink); // the body
    r(2, 8, 28, 4, car.body);
    r(2, 11, 28, 1, car.shade);
    if (car.shape === 'cab') for (let k = 0; k < 7; k++) r(3 + k * 4, 9, 2, 1, P.ink); // the checker stripe
    r(4, 12, 6, 4, P.ink); // wheels
    r(22, 12, 6, 4, P.ink);
    r(6, 13, 2, 2, P.grey);
    r(24, 13, 2, 2, P.grey);
    r(29, 9, 2, 1, P.gold); // headlight at the nose, tail light at the back
    r(1, 9, 1, 1, P.brick);
  });
  return img;
}

export function allArt() {
  const out = Object.values(CHARACTERS).map((c) => [c.file, drawCharacter(c)]);
  for (const file of Object.values(BOARDS)) out.push([file, drawBoard()]);
  out.push(...drawLayers());
  out.push(...drawDressed());
  // the battle scene's figures (release flag worldMap): the opponents from the front, the player's back
  out.push(...battleArt());
  // the battle scene's backdrops per theme (relay hut, delivery hall, clouds, harbour, road, city)
  out.push(...backdropArt());
  out.push([TILES_FILE, drawTiles()]);
  out.push([SIGNS_FILE, drawSigns()]);
  out.push([OBS_FILE, drawObservatory()]);
  out.push([TOWER_FILE, drawStatusTower()]);
  out.push([HOME_FILE, drawHome()]);
  out.push([SEALS_FILE, drawSeals()]);
  out.push([CARS_FILE, drawCars()]);
  out.push(...drawIcons());
  return out;
}

const sameImage = (a, b) => a.width === b.width && a.height === b.height && Buffer.from(a.data).equals(Buffer.from(b.data));

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const check = process.argv.includes('--check');
  let bad = 0;
  for (const [file, img] of allArt()) {
    const path = join(ROOT, file);
    if (check) {
      let ok = false;
      try {
        ok = sameImage(decodePng(readFileSync(path)), img);
      } catch {
        ok = false;
      }
      if (!ok) {
        console.error(`${file} differs from tools/art/draw-art.mjs; run: node tools/art/draw-art.mjs`);
        bad++;
      }
    } else {
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, encodePng(img));
      console.log(`wrote ${file}`);
    }
  }
  process.exit(bad > 0 ? 1 : 0);
}
