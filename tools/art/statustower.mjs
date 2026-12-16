// The status tower's tileset (assets/tiles/statustower.png): the tower on its ridge, the base under it,
// the uptime board and the screens inside, and the building's name plate. Shared by
// tools/art/draw-art.mjs (which draws it) and tools/maps/build-maps.mjs (which places it), like
// observatory.mjs. Its own sheet, used only by the tower's two maps, because the plate carries the
// building's name: while the release flag statustower is off (src/core/flags.ts) the maps are left out
// of the build, and with them this image. No logo: the plate is text in the game's font.
//
// Layout, 10 tiles per row (the plate is 9 wide, and the base is as wide as a row):
//   rows 0-4   the tower, 4 x 5 tiles (block at 0): a beacon on top, a lit window band, the shaft
//   rows 5-6   the base under it, 10 x 2 tiles (50..69)
//   row 7      screens: uptime dots 70, a status page 71, a pager 72, a heartbeat line 73; the stairs up
//              to the floor that is not open yet, against the back wall (74 over 75), and the standing
//              sign by them (76)
//   rows 8-9   the uptime board, 4 x 2 tiles: 80..83 over 90..93
//   rows 10-   the name plate in English, `width` tiles, then the Dutch one when it differs

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';
import { measure } from './signs.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

export const TOWER_FILE = 'assets/tiles/statustower.png';
export const TOWER_COLUMNS = 10;

/** content/locales/release/statustower/{en,nl}.yaml: the tower's global strings. */
export function readTowerLocales() {
  return Object.fromEntries(['en', 'nl'].map((l) => [l, parse(readFileSync(join(ROOT, 'content', 'locales', 'release', 'statustower', `${l}.yaml`), 'utf8'))]));
}

/** Where everything is in the tower sheet. */
export function towerLayout(locales = readTowerLocales()) {
  const label = (l) => {
    const s = locales[l]['sign.statustower.label'];
    if (typeof s !== 'string') throw new Error(`content/locales/release/statustower/${l}.yaml has no sign.statustower.label`);
    return s;
  };
  const text = { en: label('en'), nl: label('nl') };
  // 3 px of plate each side of the text, at least two tiles: the same rule as every other plate
  const width = Math.max(2, Math.ceil((Math.max(measure(text.en), measure(text.nl)) + 8) / 16));
  const en = 10 * TOWER_COLUMNS;
  const rowsPerPlate = Math.ceil(width / TOWER_COLUMNS);
  const nl = text.en === text.nl ? en : en + rowsPerPlate * TOWER_COLUMNS;
  const tilecount = nl + rowsPerPlate * TOWER_COLUMNS;
  return {
    tower: { first: 0, width: 4, height: 5 },
    base: { first: 50, width: 10, height: 2 },
    screens: { uptime: 70, page: 71, pager: 72, heartbeat: 73 },
    stairs: { upper: 74, lower: 75, sign: 76 },
    board: { first: 80, width: 4, height: 2 },
    plate: { width, text, en, nl },
    columns: TOWER_COLUMNS,
    rows: tilecount / TOWER_COLUMNS,
    tilecount,
  };
}

/** The local id of the tile at (col, row) of a block that starts at `first`. */
export function towerTile(first, col, row) {
  return first + row * TOWER_COLUMNS + col;
}
