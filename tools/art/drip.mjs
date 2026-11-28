// Drip: the player's layered sprite (DESIGN.md, Drip). Each layer is a sheet of 3 x 4 walk frames
// (48 x 64 px) per shape, stacked downwards: shape i of a layer sits at y = 64 * i. The sheets
// are drawn in key colours, which the game swaps for the outfit's palette colours when it builds
// the player's sheet (src/core/drip.ts composeSheet). Every key has channels that are 1 more than a
// multiple of 8, so no key is ever a palette colour (DESIGN.md, Palette: multiples of 8).
//
// Own work, released CC0, cut from the same 16 x 16 figure as every other character
// (figure.mjs). Layers are drawn in LAYER_ORDER, later ones over earlier ones.

import { armSwing, BODY, image, LEGS, PALETTE, ROWS, set } from './figure.mjs';

const P = PALETTE;

/** The key colours in the layer sheets. */
export const KEYS = {
  skin: '#e99959',
  skinShade: '#c96949',
  eye: '#112129',
  hair: '#514139',
  hairShade: '#292119',
  main: '#b1b9b9',
  shade: '#798991',
  accent: '#f9d171',
};

/** Drawing order: body first, the accessory last. */
export const LAYER_ORDER = ['body', 'bottom', 'shoes', 'top', 'hair', 'face', 'accessory'];

/** The shapes per layer, in sheet order. src/core/drip.ts lists the same (a test checks). */
export const SHAPES = {
  body: ['body'],
  bottom: ['trousers', 'shorts', 'skirt', 'cargo'],
  shoes: ['sneakers', 'boots', 'socks'],
  top: ['longsleeve', 'tee', 'tee-heart', 'hoodie', 'hoodie-logo', 'sweater', 'blazer', 'dress'],
  hair: ['bald', 'buzz', 'short', 'curls', 'long', 'bun', 'ponytail', 'locs', 'headscarf'],
  face: ['none', 'stubble', 'beard', 'moustache'],
  accessory: ['none', 'glasses', 'cap', 'beanie', 'headphones', 'lanyard', 'duck', 'mug', 'laptop'],
};

export const DRIP_FILES = Object.fromEntries(LAYER_ORDER.map((l) => [l, `assets/sprites/drip/${l}.png`]));

// Letters in a layer frame: O outline (ink), E eye (a key: ink, or a light colour on the deepest tones), S/s skin, H/h hair, C main, c shade,
// A accent (keys, swapped per outfit); G gold, R orange, W paper, K ink, L lilac, Y sky (fixed).
const COLOURS = {
  O: P.ink, E: KEYS.eye, K: P.ink,
  S: KEYS.skin, s: KEYS.skinShade, H: KEYS.hair, h: KEYS.hairShade,
  C: KEYS.main, c: KEYS.shade, A: KEYS.accent,
  G: P.gold, R: P.orange, W: P.paper, L: P.lilac, Y: P.sky, B: P.brick, X: P.grass,
};

const blank = () => Array.from({ length: 16 }, () => Array(16).fill('.'));

/** The plain figure's letters for a frame (right is drawn as left, mirrored). */
export function template(base, step) {
  const rows = [...armSwing(BODY[base], base, step), ...LEGS[base][step]];
  return rows.map((r) => [...r]);
}

/** Put a pattern (strings, '.' = leave) over a grid, from row `from`. */
function over(grid, rows, from = 0) {
  rows.forEach((row, i) => [...row].forEach((ch, x) => {
    if (ch !== '.') grid[from + i][x] = ch;
  }));
  return grid;
}

/** Edits: [row, col, letter]. */
function edit(grid, list) {
  for (const [r, c, ch] of list) grid[r][c] = ch;
  return grid;
}

// ---- body: the bare figure, bald, barefoot; clothes and hair cover it

function bodyFrame(base, step) {
  const swap = { H: 'S', h: 's', C: 'S', c: 's', P: 'S', p: 's', F: 'S', A: 'S' };
  return template(base, step).map((r) => r.map((ch) => swap[ch] ?? ch));
}

// ---- tops: rows 9-12 of the figure, minus the hands; short sleeves leave the forearm bare

const isArm = (base, c) => (base === 'left' ? c === 6 : c === 3 || c === 12);

function topFrame(shape, base, step) {
  const T = template(base, step);
  const g = blank();
  for (let r = 9; r <= 12; r++) for (let c = 0; c < 16; c++) if ('OCc'.includes(T[r][c])) g[r][c] = T[r][c];
  const short = shape === 'tee' || shape === 'tee-heart' || shape === 'dress';
  if (short) for (const r of [11, 12]) for (let c = 0; c < 16; c++) if (isArm(base, c) && T[r][c] === 'c') g[r][c] = '.';
  const down = base === 'down';
  if (shape === 'tee-heart' && down) edit(g, [[10, 6, 'A'], [10, 7, 'A'], [10, 9, 'A'], [10, 10, 'A'], [11, 6, 'A'], [11, 7, 'A'], [11, 8, 'A'], [11, 9, 'A'], [11, 10, 'A'], [12, 7, 'A'], [12, 8, 'A'], [12, 9, 'A']]);
  if (shape === 'hoodie' || shape === 'hoodie-logo') {
    // the hood lies round the neck; a pocket in front; drawstrings
    if (down) edit(g, [[8, 4, 'c'], [8, 11, 'c'], [9, 4, 'c'], [9, 11, 'c'], [10, 6, 'W'], [10, 9, 'W'], [12, 6, 'c'], [12, 7, 'c'], [12, 8, 'c'], [12, 9, 'c']]);
    if (base === 'up') edit(g, [[9, 5, 'c'], [9, 6, 'c'], [9, 7, 'c'], [9, 8, 'c'], [9, 9, 'c'], [9, 10, 'c']]);
    if (base === 'left') edit(g, [[8, 9, 'c'], [8, 10, 'c'], [9, 9, 'c']]);
  }
  if (shape === 'hoodie-logo' && down) edit(g, [[10, 7, 'A'], [10, 8, 'A'], [11, 7, 'A'], [11, 8, 'A']]);
  if (shape === 'sweater') {
    for (let c = 0; c < 16; c++) if (g[11][c] === 'C' || g[11][c] === 'c') g[11][c] = 'A';
  }
  if (shape === 'blazer') {
    // open front: the shirt (accent) down the middle, lapels in the shade
    if (down) edit(g, [[9, 6, 'c'], [9, 7, 'A'], [9, 8, 'A'], [9, 9, 'c'], [10, 7, 'A'], [10, 8, 'A'], [11, 7, 'A'], [11, 8, 'A'], [12, 7, 'c'], [12, 8, 'c']]);
    if (base === 'left') edit(g, [[9, 6, 'A'], [10, 5, 'A']]);
  }
  if (shape === 'dress') {
    // a belt in the accent, and a skirt that flares over the legs
    for (let c = 0; c < 16; c++) if (g[12][c] === 'C' || g[12][c] === 'c') g[12][c] = c === 5 || c === 10 ? g[12][c] : 'A';
    if (base === 'left') over(g, ['....OCCCCCcO....', '...OCCCCCCcO....'], 13);
    else over(g, ['...OCCCCCCCcO...', '..OCCCCCCCCCcO..'], 13);
  }
  return g;
}

// ---- bottoms: rows 13-14

function bottomFrame(shape, base, step) {
  const T = template(base, step);
  const g = blank();
  const swap = { O: 'O', P: 'C', p: 'c' };
  const rows = shape === 'shorts' ? [13] : [13, 14];
  for (const r of rows) for (let c = 0; c < 16; c++) if (swap[T[r][c]]) g[r][c] = swap[T[r][c]];
  if (shape === 'skirt') {
    for (const r of [13, 14]) g[r].fill('.');
    if (base === 'left') over(g, ['....OCCCCCcO....', '...OCAAAAAcO....'], 13);
    else over(g, ['...OCCCCCCCcO...', '..OCAAAAAAAAcO..'], 13);
  }
  if (shape === 'cargo' && base !== 'left') {
    for (const c of [5, 10]) if (g[14][c] === 'C' || g[14][c] === 'c') g[14][c] = 'A';
  }
  return g;
}

// ---- shoes: row 15 (boots also row 14)

function shoesFrame(shape, base, step) {
  const T = template(base, step);
  const g = blank();
  for (let c = 0; c < 16; c++) if (T[15][c] === 'O' || T[15][c] === 'F') g[15][c] = T[15][c] === 'F' ? 'C' : 'O';
  const front = base !== 'left';
  if (shape === 'sneakers' && front) for (const c of [5, 10]) if (g[15][c] === 'C') g[15][c] = 'A';
  if (shape === 'socks' && front) for (const c of [6, 9]) if (g[15][c] === 'C') g[15][c] = 'A';
  if (shape === 'boots') for (let c = 0; c < 16; c++) if (T[14][c] === 'P' || T[14][c] === 'p') g[14][c] = T[14][c] === 'P' ? 'C' : 'c';
  return g;
}

// ---- hair: twelve rows from the top, per direction (right = left mirrored)

const SHORT = {
  down: ['', '', '.....HHHHHH.....', '....HHHHHHHh....', '....HHHHHHHh....', '....H......h....'],
  left: ['', '', '.....HHHHHH.....', '....HHHHHHHh....', '....HHHHHHHh....', '.......HHHHh....', '........hHHh....', '.........hHh....', '..........h.....'],
  up: ['', '', '.....HHHHHH.....', '....HHHHHHHh....', '....HHHHHHHh....', '....HHHHHHHh....', '....HHHHHHHh....', '....hHHHHHHh....', '.....hhhhhh.....'],
};

const HAIR = {
  bald: { down: [], left: [], up: [] },
  buzz: {
    down: ['', '', '.....hhhhhh.....', '....hhhhhhhh....', '....h......h....'],
    left: ['', '', '.....hhhhhh.....', '....hhhhhhhh....', '.......hhhhh....', '.........hhh....', '..........hh....'],
    up: ['', '', '.....hhhhhh.....', '....hhhhhhhh....', '....hhhhhhhh....', '....hhhhhhhh....', '....hhhhhhhh....', '.....hhhhhh.....'],
  },
  short: SHORT,
  curls: {
    down: ['....OOOOOOOO....', '...OHHhHHhHHO...', '..OHHHHHHHHHhO..', '..OHhHHHHhHHhO..', '..OHHHHHHHHHhO..', '..OHH......hhO..', '..OH........hO..', '...O........O...'],
    left: ['.....OOOOOOO....', '....OHHhHHHHO...', '...OHHHHHhHHhO..', '...OHHHHHHHHhO..', '...OHhHHHHHHhO..', '...OH..HHHHHhO..', '........HHHHhO..', '.........HHHhO..', '..........hhO...'],
    up: ['....OOOOOOOO....', '...OHHhHHhHHO...', '..OHHHHHHHHHhO..', '..OHHhHHHHhHhO..', '..OHHHHHHHHHhO..', '..OHHHHhHHHHhO..', '..OHHHHHHHHHhO..', '...OhHHHHHHhO...', '....OhhhhhhO....'],
  },
  long: {
    down: ['', '', '.....HHHHHH.....', '....HHHHHHHh....', '....HHHHHHHh....', '...OH......hO...', '..OH........hO..', '..OH........hO..', '..OHH......hhO..', '..OH........hO..'],
    left: ['', '', '.....HHHHHH.....', '....HHHHHHHh....', '....HHHHHHHh....', '.......HHHHhO...', '........hHHHhO..', '.........HHHhO..', '.........HHHhO..', '.........HHHhO..', '..........HhO...'],
    up: ['', '', '.....HHHHHH.....', '....HHHHHHHh....', '....HHHHHHHh....', '....HHHHHHHh....', '...OHHHHHHHhO...', '...OHHHHHHHhO...', '...OHHHHHHHhO...', '...OhHHHHHHhO...', '....OhhhhhhO....'],
  },
  bun: {
    down: ['......OOOO......', '......HHHh......', ...SHORT.down.slice(2), '....H......h....', '....H......h....'],
    left: ['........OOO.....', '........HHh.....', ...SHORT.left.slice(2, 8), '..........H.....', '..........h.....'],
    up: ['......OOOO......', '......HHHh......', ...SHORT.up.slice(2, 8), '.....HhhhhH.....'],
  },
  ponytail: {
    down: [...SHORT.down, '............hO..'],
    left: ['', '', '.....HHHHHH.....', '....HHHHHHHh....', '....HHHHHHHhHO..', '.......HHHHhHO..', '........hHHhhO..', '.........hHhhO..', '..........h.O...'],
    up: [...SHORT.up.slice(0, 8), '.....hhHHhh.....', '......OhhO......', '.......OO.......'],
  },
  locs: {
    down: ['', '', '.....HhHhHh.....', '....HhHhHhHh....', '....HHHHHHHh....', '...OH......hO...', '..OHh......hHO..', '..OhH......Hh0..'.replace('0', 'O'), '..OHH......hhO..', '..OhH......HhO..'],
    left: ['', '', '.....HhHhHh.....', '....HhHhHhHh....', '....HHHHHHHh....', '.......HHHHhO...', '........hHhHhO..', '.........HhHhO..', '.........hHhHO..', '.........HhHhO..', '..........hHO...'],
    up: ['', '', '.....HhHhHh.....', '....HhHhHhHh....', '....HhHhHhHh....', '....HhHhHhHh....', '...OHhHhHhHhO...', '...OHhHhHhHhO...', '...OHhHhHhHhO...', '...OHhHhHhHhO...', '....OhHhHhhO....'],
  },
  headscarf: {
    down: ['', '', '.....HHHHHH.....', '....HHHHHHHh....', '....HHHHHHHh....', '....HHHHHHHh....', '....H......h....', '....H......h....', '...OH......hO...', '...OHHHHHHHhO...'],
    left: ['', '', '.....HHHHHH.....', '....HHHHHHHh....', '....HHHHHHHh....', '....HHHHHHHh....', '......HHHHHh....', '......HHHHHh....', '......HHHHhO....', '.....HHHHHhO....'],
    up: ['', '', '.....HHHHHH.....', '....HHHHHHHh....', '....HHHHHHHh....', '....HHHHHHHh....', '....HHHHHHHh....', '....HHHHHHHh....', '...OHHHHHHHhO...', '...OHHHHHHHhO...', '....OhhhhhhO....'],
  },
};

function hairFrame(shape, base) {
  return over(blank(), HAIR[shape][base].map((r) => r || '................'));
}

// ---- face: facial hair, in the hair colour

const FACE = {
  none: { down: [], left: [], up: [] },
  stubble: { down: [[7, 4, 'h'], [7, 11, 'h'], [8, 5, 'h'], [8, 7, 'h'], [8, 9, 'h']], left: [[7, 5, 'h'], [8, 5, 'h'], [8, 7, 'h']], up: [] },
  beard: {
    down: [[7, 4, 'H'], [7, 11, 'h'], [8, 5, 'H'], [8, 6, 'H'], [8, 7, 'H'], [8, 8, 'H'], [8, 9, 'h'], [8, 10, 'h']],
    left: [[7, 4, 'H'], [7, 5, 'H'], [8, 5, 'H'], [8, 6, 'H'], [8, 7, 'H'], [8, 8, 'h']],
    up: [],
  },
  moustache: { down: [[8, 6, 'h'], [8, 7, 'H'], [8, 8, 'H'], [8, 9, 'h']], left: [[8, 5, 'H'], [8, 6, 'h']], up: [] },
};

// ---- accessories: one at a time

const ACCESSORY = {
  none: { down: [], left: [], up: [] },
  glasses: {
    down: [[6, 4, 'C'], [6, 6, 'C'], [6, 9, 'C'], [6, 11, 'C'], [6, 7, 'O'], [6, 8, 'O']],
    left: [[6, 4, 'C'], [6, 5, 'O'], [6, 6, 'O']],
    up: [],
  },
  headphones: {
    down: [[2, 4, 'C'], [1, 5, 'C'], [1, 10, 'C'], [2, 11, 'C'], [5, 3, 'C'], [6, 3, 'C'], [5, 12, 'C'], [6, 12, 'C']],
    left: [[1, 7, 'C'], [1, 8, 'C'], [2, 8, 'C'], [3, 8, 'C'], [4, 8, 'C'], [5, 8, 'C'], [6, 8, 'C'], [5, 9, 'C'], [6, 9, 'C']],
    up: [[2, 4, 'C'], [1, 5, 'C'], [1, 10, 'C'], [2, 11, 'C'], [5, 3, 'C'], [6, 3, 'C'], [5, 12, 'C'], [6, 12, 'C']],
  },
  lanyard: {
    down: [[9, 7, 'C'], [10, 8, 'C'], [11, 8, 'A'], [9, 8, 'C']],
    left: [[9, 6, 'C'], [10, 5, 'A']],
    up: [[9, 7, 'C'], [9, 8, 'C']],
  },
};

const PATTERNS = {
  cap: {
    down: ['', '.....OOOOOO.....', '....OCCCCCCO....', '...OCCCCCCCcO...', '...OccccccccO...'],
    left: ['', '.....OOOOOO.....', '....OCCCCCCO....', '...OCCCCCCCcO...', '.OccccCCCCCcO...'],
    up: ['', '.....OOOOOO.....', '....OCCCCCCO....', '...OCCCCCCCcO...', '...OcCCCCCCcO...'],
  },
  beanie: {
    down: ['.......AA.......', '.....OCCCCO.....', '....OCCCCCCO....', '...OCcCcCcCcO...', '...OccccccccO...'],
    left: ['.......AA.......', '.....OCCCCO.....', '....OCCCCCCO....', '...OCcCcCcCcO...', '...OccccccccO...'],
    up: ['.......AA.......', '.....OCCCCO.....', '....OCCCCCCO....', '...OCcCcCcCcO...', '...OccccccccO...'],
  },
  duck: {
    down: ['', '', '', '', '', '', '', '.............GG.', '............RKG.', '.............GGG'],
    left: ['', '', '', '', '', '', '', '', '..........GG....', '..........GGG...'],
    up: ['', '', '', '', '', '', '', '.GG.............', '.GKR............', 'GGG.............'],
  },
  mug: {
    down: ['', '', '', '', '', '', '', '', '', '', '', '.............OOO', '.............WAO', '.............OOO'],
    left: ['', '', '', '', '', '', '', '', '', '', '', '...OOO..........', '...OAW..........', '...OOO..........'],
    up: [],
  },
  laptop: {
    down: ['', '', '', '', '', '', '', '', '', '.............OO.', '.............CL.', '.............AC.', '.............CY.', '.............OO.'],
    left: ['', '', '', '', '', '', '', '', '', '', '...........O....', '...........C....', '...........O....'],
    up: ['', '', '', '', '', '', '', '', '', '.OO.............', '.CL.............', '.AC.............', '.CY.............', '.OO.............'],
  },
};

function accessoryFrame(shape, base) {
  if (PATTERNS[shape]) return over(blank(), (PATTERNS[shape][base] ?? []).map((r) => r || '................'));
  return edit(blank(), ACCESSORY[shape][base]);
}

// ---- sheets

function frameOf(layer, shape, base, step) {
  switch (layer) {
    case 'body':
      return bodyFrame(base, step);
    case 'top':
      return topFrame(shape, base, step);
    case 'bottom':
      return bottomFrame(shape, base, step);
    case 'shoes':
      return shoesFrame(shape, base, step);
    case 'hair':
      return hairFrame(shape, base);
    case 'face':
      return edit(blank(), FACE[shape][base]);
    case 'accessory':
      return accessoryFrame(shape, base);
    default:
      throw new Error(`no layer ${layer}`);
  }
}

/** One layer sheet: 48 px wide, 64 px per shape. */
export function drawLayer(layer) {
  const shapes = SHAPES[layer];
  const img = image(48, 64 * shapes.length);
  shapes.forEach((shape, i) => {
    ROWS.forEach((dir, row) => {
      const base = dir === 'right' ? 'left' : dir;
      for (let step = 0; step < 3; step++) {
        const g = frameOf(layer, shape, base, step);
        g.forEach((r, y) => r.forEach((ch, x) => {
          if (ch === '.') return;
          const colour = COLOURS[ch];
          if (!colour) throw new Error(`${layer}/${shape}: no colour for "${ch}"`);
          set(img, step * 16 + (dir === 'right' ? 15 - x : x), i * 64 + row * 16 + y, colour);
        }));
      }
    });
  });
  return img;
}

export function drawLayers() {
  return LAYER_ORDER.map((l) => [DRIP_FILES[l], drawLayer(l)]);
}

// ---- composing an outfit in palette colours (the art script uses this for NPC sheets and the
// default player; the game has its own copy in src/core/drip.ts, checked against this one)

const rgb = (hex) => {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};

/**
 * An outfit, as palette names: {skin: [base, shade, eye?], hair: [base, shade], shapes: {layer: shape},
 * colours: {layer: {main, shade, accent}}}.
 */
export function composeOutfit(layers, outfit) {
  const out = image(48, 64);
  for (const layer of LAYER_ORDER) {
    const shape = outfit.shapes[layer] ?? SHAPES[layer][0];
    const i = SHAPES[layer].indexOf(shape);
    if (i < 0) throw new Error(`${layer}: no shape ${shape}`);
    const src = layers[layer];
    const c = outfit.colours?.[layer] ?? {};
    const swap = new Map([
      [KEYS.skin, P[outfit.skin[0]]], [KEYS.skinShade, P[outfit.skin[1]]], [KEYS.eye, P[outfit.skin[2] ?? 'ink']],
      [KEYS.hair, P[outfit.hair[0]]], [KEYS.hairShade, P[outfit.hair[1]]],
      [KEYS.main, P[c.main ?? 'grey']], [KEYS.shade, P[c.shade ?? c.main ?? 'slate']], [KEYS.accent, P[c.accent ?? c.main ?? 'gold']],
    ].map(([k, v]) => [rgb(k).join(','), rgb(v)]));
    for (let y = 0; y < 64; y++) {
      for (let x = 0; x < 48; x++) {
        const s = ((i * 64 + y) * 48 + x) * 4;
        if (src.data[s + 3] === 0) continue;
        const key = `${src.data[s]},${src.data[s + 1]},${src.data[s + 2]}`;
        const to = swap.get(key) ?? [src.data[s], src.data[s + 1], src.data[s + 2]];
        out.data.set([...to, 255], (y * 48 + x) * 4);
      }
    }
  }
  return out;
}
