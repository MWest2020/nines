// The observatory's tileset (assets/tiles/observatory.png): the dome on the hill, its stone drum, the
// wall screens, the telescope, the lobby's cinema screen and the building's name plate. Shared by
// tools/art/draw-art.mjs (which draws it) and tools/maps/build-maps.mjs (which places it), like
// signs.mjs. Its own sheet, used only by the two observatory maps, because the plate carries the
// building's name: while the release flag observatory is off (src/core/flags.ts) the maps are left
// out of the build, and with them this image (docs/plans/grafana-observatory.md, section 4).
//
// Layout, 8 tiles per row:
//   rows 0-3   the dome, 8 x 4 tiles (0..31), its slit and the telescope looking out
//   rows 4-5   the stone drum under it, 8 x 2 tiles (32..47); the door is the glass door of the
//              RPG Urban Pack, placed over it by the map
//   row 6      wall screens: latency graph 48, traffic bars 49, a big number 50, log lines 51;
//              the telescope's tube 52 and its stand 53
//   rows 7-8   the cinema screen, 3 x 2 tiles: 56 57 58 over 64 65 66
//   rows 9-    the name plate in English, `width` tiles, then the Dutch one when it differs

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';
import { measure } from './signs.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

export const OBS_FILE = 'assets/tiles/observatory.png';
export const OBS_COLUMNS = 8;

/** content/locales/release/observatory/{en,nl}.yaml: the observatory's global strings. */
export function readObservatoryLocales() {
  return Object.fromEntries(['en', 'nl'].map((l) => [l, parse(readFileSync(join(ROOT, 'content', 'locales', 'release', 'observatory', `${l}.yaml`), 'utf8'))]));
}

/** Where everything is in the observatory sheet. */
export function obsLayout(locales = readObservatoryLocales()) {
  const label = (l) => {
    const s = locales[l]['sign.observatory.label'];
    if (typeof s !== 'string') throw new Error(`content/locales/release/observatory/${l}.yaml has no sign.observatory.label`);
    return s;
  };
  const text = { en: label('en'), nl: label('nl') };
  // 3 px of plate each side of the text, at least two tiles: the same rule as every other plate
  const width = Math.max(2, Math.ceil((Math.max(measure(text.en), measure(text.nl)) + 8) / 16));
  const en = 9 * OBS_COLUMNS;
  const rowsPerPlate = Math.ceil(width / OBS_COLUMNS);
  // the same text in both languages needs one plate, and no Dutch twin to swap in
  const nl = text.en === text.nl ? en : en + rowsPerPlate * OBS_COLUMNS;
  const tilecount = nl + rowsPerPlate * OBS_COLUMNS;
  return {
    dome: { first: 0, width: 8, height: 4 },
    drum: { first: 32, width: 8, height: 2 },
    screens: { latency: 48, traffic: 49, uptime: 50, logs: 51 },
    telescope: { top: 52, bottom: 53 },
    cinema: { first: 56, width: 3, height: 2 },
    plate: { width, text, en, nl },
    columns: OBS_COLUMNS,
    rows: tilecount / OBS_COLUMNS,
    tilecount,
  };
}

/** The local id of the tile at (col, row) of a block that starts at `first`. */
export function blockTile(first, col, row) {
  return first + row * OBS_COLUMNS + col;
}
