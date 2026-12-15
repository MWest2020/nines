// The battle scene's figures (DESIGN.md, The battle scene; release flag worldMap): the Tech Leaders and
// interviewers seen from the front at 40 x 48, and the player seen from behind at 48 x 40, cropped at the
// waist, in layers drawn in drip's key colours so the game dresses it in the player's own outfit
// (src/game/battle/stage/back.ts). Own work, released CC0, in the palette of DESIGN.md and in the same
// manner as the 16 px figures (figure.mjs): an ink outline, flat colours, a shade on the right-hand side,
// a big head. Drawn from shapes (ellipses, rectangles) rather than by hand, so every figure has the same
// proportions; draw-art.mjs writes and checks the files with the rest of the art.

import { image, PALETTE, set } from './figure.mjs';
import { KEYS } from './drip.mjs';

const P = PALETTE;

export const BATTLE_DIR = 'assets/sprites/battle';
/** Front figures, one file per opponent: the NPC's id. */
export const FRONT_W = 40;
export const FRONT_H = 48;
/** The player's back: one sheet, a column per layer, a row per shape (src/game/battle/stage/back.ts). */
export const BACK_W = 48;
export const BACK_H = 40;
export const BACK_LAYERS = ['body', 'top', 'hair', 'accessory'];
/** The shapes per back layer; the same names as drip's (src/core/drip.ts SHAPES), in that order. */
export const BACK_SHAPES = {
  body: ['body'],
  top: ['longsleeve', 'tee', 'tee-heart', 'hoodie', 'hoodie-logo', 'sweater', 'blazer', 'dress'],
  hair: ['bald', 'buzz', 'short', 'curls', 'long', 'bun', 'ponytail', 'locs', 'headscarf'],
  accessory: ['none', 'glasses', 'cap', 'beanie', 'headphones', 'lanyard', 'duck', 'mug', 'laptop'],
};
const BACK_ROWS = Math.max(...Object.values(BACK_SHAPES).map((s) => s.length));

// ---- a letter grid with shapes

class Grid {
  constructor(w, h) {
    this.w = w;
    this.h = h;
    this.g = Array.from({ length: h }, () => Array(w).fill('.'));
  }

  get(x, y) {
    return x < 0 || y < 0 || x >= this.w || y >= this.h ? '.' : this.g[y][x];
  }

  put(x, y, c, where) {
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return this;
    if (where && !where(this.g[y][x], x, y)) return this;
    this.g[y][x] = c;
    return this;
  }

  rect(x, y, w, h, c, where) {
    for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) this.put(i, j, c, where);
    return this;
  }

  /** An ellipse by its centre and radii, on pixel centres; `rows` limits it to y in [from, to]. */
  ellipse(cx, cy, rx, ry, c, where, rows = [-Infinity, Infinity]) {
    for (let y = 0; y < this.h; y++) {
      if (y < rows[0] || y > rows[1]) continue;
      for (let x = 0; x < this.w; x++) {
        const dx = (x + 0.5 - cx) / rx;
        const dy = (y + 0.5 - cy) / ry;
        if (dx * dx + dy * dy <= 1) this.put(x, y, c, where);
      }
    }
    return this;
  }

  /** Turn the right-hand part of every horizontal run of `base` into `shade` (light from the left). */
  shadeRight(base, shade, frac = 0.25) {
    for (let y = 0; y < this.h; y++) {
      let x = 0;
      while (x < this.w) {
        if (this.g[y][x] !== base) {
          x++;
          continue;
        }
        let end = x;
        while (end < this.w && this.g[y][end] === base) end++;
        const n = Math.max(1, Math.round((end - x) * frac));
        if (end - x >= 3) for (let i = end - n; i < end; i++) this.g[y][i] = shade;
        x = end;
      }
    }
    return this;
  }

  /** An ink outline round everything drawn: every empty pixel next to a drawn one (four neighbours). */
  outline(o = 'O') {
    const add = [];
    for (let y = 0; y < this.h; y++) {
      for (let x = 0; x < this.w; x++) {
        if (this.g[y][x] !== '.') continue;
        const n = [this.get(x - 1, y), this.get(x + 1, y), this.get(x, y - 1), this.get(x, y + 1)];
        if (n.some((c) => c !== '.' && c !== o)) add.push([x, y]);
      }
    }
    for (const [x, y] of add) this.g[y][x] = o;
    return this;
  }

  /** Paint into an image at (ox, oy) with a colour per letter; '.' stays empty. */
  paint(img, colours, ox = 0, oy = 0) {
    for (let y = 0; y < this.h; y++) {
      for (let x = 0; x < this.w; x++) {
        const ch = this.g[y][x];
        if (ch === '.') continue;
        const c = colours[ch];
        if (c === undefined) throw new Error(`battle art: no colour for "${ch}"`);
        set(img, ox + x, oy + y, c);
      }
    }
  }
}

const empty = (c) => c === '.';
const not = (...cs) => (c) => !cs.includes(c);
const only = (...cs) => (c) => cs.includes(c);

// ---- the front figure (40 x 48): head 7-23, torso 25-37, legs 37-44, shoes 44-46
//
// Letters: S/s skin and its shade, E eyes, H/h hair, C/c the top and its shade, A the top's accent,
// I the shirt under it, P/p trousers or skirt, F shoes; the rest per figure (props).

/** Hair behind the head, drawn first: long hair, a bob, a ponytail or a headscarf's fall. */
function hairBack(g, style) {
  if (style === 'bob') g.ellipse(20, 16, 11, 10, 'H', empty, [6, 24]);
  if (style === 'ponytail') g.ellipse(31, 20, 3, 7, 'H', empty).ellipse(30, 11, 3, 3, 'H', empty);
  if (style === 'headscarf') g.ellipse(20, 16, 11.5, 11, 'H', empty, [4, 27]).rect(11, 22, 18, 6, 'H', empty);
}

/** The body: legs and shoes, the torso, the arms with a seam, hands and neck. */
function body(g, f) {
  const skirt = f.bottom === 'skirt';
  if (skirt) {
    g.rect(12, 36, 16, 5, 'P').rect(11, 39, 18, 2, 'P');
    g.rect(14, 41, 4, 3, 'S').rect(22, 41, 4, 3, 'S');
  } else {
    g.rect(13, 37, 6, 7, 'P').rect(21, 37, 6, 7, 'P');
  }
  g.rect(12, 44, 7, 3, 'F').rect(21, 44, 7, 3, 'F');
  // shoulders and torso
  g.ellipse(20, 30, 10.5, 5.5, 'C', empty, [24, 29]).rect(10, 29, 20, 9, 'C', empty);
  // arms (outer columns) with a seam of ink between arm and body
  g.rect(7, 28, 3, 9, 'C').rect(30, 28, 3, 9, 'C');
  g.ellipse(9.5, 29, 3, 3, 'C', empty).ellipse(30.5, 29, 3, 3, 'C', empty);
  g.rect(10, 30, 1, 7, 'O').rect(29, 30, 1, 7, 'O');
  g.rect(7, 37, 3, 2, 'S').rect(30, 37, 3, 2, 'S');
  // neck
  g.rect(18, 22, 4, 3, 's');
}

/** The head: skin, ears, eyes and a small mouth. */
function head(g, f) {
  g.ellipse(20, 15, 8.5, 8.5, 'S', not('O'));
  g.ellipse(11.5, 16, 1.5, 2, 'S', empty).ellipse(28.5, 16, 1.5, 2, 'S', empty);
  if (f.hair === 'headscarf') {
    // the scarf frames the face: only the face shows
    g.ellipse(20, 14.5, 9.5, 9.5, 'H', only('S', '.', 's'), [4, 19]);
    g.ellipse(20, 16.5, 6.5, 6.5, 'S', only('H'), [11, 24]);
    g.rect(11, 15, 2, 8, 'H', only('S', '.')).rect(27, 15, 2, 8, 'H', only('S', '.'));
  }
}

/** Hair in front: the cap and the style's own fringe, sides or bun. */
function hairFront(g, style) {
  if (style === 'headscarf') return;
  // the cap over the top of the head
  g.ellipse(20, 14, 9.5, 9, 'H', only('S', '.'), [4, 10]);
  if (style === 'bun') g.ellipse(20, 4, 4, 3.5, 'H', empty).rect(16, 5, 8, 1, 'h', only('H'));
  if (style === 'short' || style === 'bun' || style === 'ponytail') {
    // a side parting: the fringe lower on the left
    g.rect(12, 11, 7, 1, 'H', only('S')).rect(12, 12, 3, 2, 'H', only('S'));
    g.rect(26, 11, 3, 2, 'H', only('S'));
  }
  if (style === 'bob') {
    g.rect(12, 11, 16, 1, 'H', only('S')).rect(11, 12, 3, 9, 'H', only('S', '.')).rect(26, 12, 3, 9, 'H', only('S', '.'));
  }
}

/** Eyes and mouth (after the hair, so a fringe never covers them). */
function face(g) {
  g.rect(15, 15, 2, 3, 'E').rect(23, 15, 2, 3, 'E');
  g.rect(19, 20, 2, 1, 's');
}

/** A front figure: a look and the props drawn after the body (a pager, a laptop, glasses). */
function front(f) {
  const g = new Grid(FRONT_W, FRONT_H);
  hairBack(g, f.hair);
  body(g, f);
  head(g, f);
  hairFront(g, f.hair);
  // light from the left: the shade first, then the face and the props over it
  for (const [a, b] of [['S', 's'], ['H', 'h'], ['C', 'c'], ['P', 'p'], ['F', 'f']]) g.shadeRight(a, b, 0.2);
  face(g);
  for (const p of f.props ?? []) p(g);
  g.outline();
  const img = image(FRONT_W, FRONT_H);
  g.paint(img, f.colours);
  return img;
}

const look = (skin, hair, top, bottom, shoes, extra = {}) => ({
  S: P[skin[0]], s: P[skin[1]], E: P[skin[2] ?? 'ink'],
  H: P[hair[0]], h: P[hair[1]],
  C: P[top[0]], c: P[top[1]], A: P[top[2] ?? top[0]],
  P: P[bottom[0]], p: P[bottom[1]],
  F: P[shoes[0]], f: P[shoes[1]],
  O: P.ink, K: P.ink, W: P.paper,
  ...Object.fromEntries(Object.entries(extra).map(([k, v]) => [k, P[v]])),
});

// props
const lanyard = (g) => {
  for (let i = 0; i < 6; i++) {
    g.put(17 + Math.floor(i / 2), 25 + i, 'A');
    g.put(22 - Math.floor(i / 2), 25 + i, 'A');
  }
  g.rect(18, 31, 4, 4, 'W').rect(19, 32, 2, 1, 'K');
};
const sweaterBand = (g) => g.rect(7, 34, 26, 1, 'A', only('C', 'c'));
const pager = (g) => g.rect(31, 34, 5, 6, 'K').rect(32, 35, 3, 2, 'G');
const blazer = (g) => {
  // a shirt in a V, lapels in the jacket's shade, and a button
  for (let i = 0; i < 6; i++) g.rect(19 - Math.floor(i / 2), 25 + i, 2 + 2 * Math.floor(i / 2), 1, 'I', only('C', 'c'));
  for (let i = 0; i < 6; i++) g.put(18 - Math.floor(i / 2), 25 + i, 'c', only('C')).put(21 + Math.floor(i / 2), 25 + i, 'c', only('C'));
  g.put(20, 33, 'K');
};
const laptop = (g) => g.rect(2, 31, 9, 7, 'L').rect(3, 32, 7, 5, 'Y').rect(2, 38, 9, 1, 'K');
const cardigan = (g) => g.rect(19, 25, 2, 13, 'I', only('C', 'c')).put(18, 28, 'A').put(18, 32, 'A');
const glasses = (g) => {
  // thin frames round each eye and a bridge; the lenses stay see-through, the eyes smaller behind them
  for (const x of [13, 21]) {
    g.rect(x + 1, 15, 4, 3, 'S').rect(x, 14, 6, 1, 'K').rect(x, 18, 6, 1, 'K').rect(x, 14, 1, 5, 'K').rect(x + 5, 14, 1, 5, 'K');
  }
  g.rect(15, 16, 2, 2, 'E').rect(23, 16, 2, 2, 'E');
  g.rect(19, 15, 2, 1, 'K');
};
const marker = (g) => g.rect(31, 32, 2, 6, 'W').rect(31, 30, 2, 2, 'R');
const tablet = (g) => g.rect(29, 31, 7, 9, 'K').rect(30, 32, 5, 7, 'Y');

/** The four opponents of the first towns, dressed as their overworld sprites are (draw-art.mjs DRESSED). */
export const FRONTS = {
  // Junior Village's Ops Leader: grey bun, a night-blue sweater with a gold band, the lanyard, her pager
  hanneke: { hair: 'bun', bottom: 'trousers', props: [sweaterBand, lanyard, pager], colours: look(['wood', 'bark'], ['grey', 'slate'], ['night', 'ink', 'gold'], ['bark', 'shadow'], ['ink', 'ink'], { G: 'phosphor' }) },
  // Medior City's Delivery Leader: a ponytail, a clay blazer over a paper shirt, the laptop under her arm
  marloes: { hair: 'ponytail', bottom: 'trousers', props: [blazer, laptop], colours: look(['tan', 'tanShade'], ['bark', 'shadow'], ['clay', 'brick'], ['ink', 'shadow'], ['bark', 'shadow'], { I: 'paper', L: 'grey', Y: 'sky' }) },
  // the staff engineer of the rate-limiter interview: a blond bob, glasses, a lilac cardigan, a marker
  ingrid: { hair: 'bob', bottom: 'trousers', props: [cardigan, glasses, marker], colours: look(['porcelain', 'porcelainShade'], ['gold', 'sand'], ['lilac', 'plum', 'gold'], ['slate', 'shadow'], ['bark', 'shadow'], { I: 'paper', R: 'clay' }) },
  // the architect of the ticket-booking interview: a headscarf, a blue blazer, a tablet with the seat map
  noor: { hair: 'headscarf', bottom: 'skirt', props: [blazer, tablet], colours: look(['deep', 'deepShade', 'mist'], ['water', 'night'], ['sky', 'water'], ['night', 'ink'], ['ink', 'ink'], { I: 'paper', Y: 'phosphor' }) },
};

// ---- the player's back (48 x 40), in drip's key colours, one layer at a time

const BACK_KEYS = {
  O: P.ink, S: KEYS.skin, s: KEYS.skinShade, H: KEYS.hair, h: KEYS.hairShade,
  C: KEYS.main, c: KEYS.shade, A: KEYS.accent, W: P.paper, K: P.ink, G: P.gold, Y: P.sky, R: P.orange,
};

/** The head from behind and the neck (the body layer): the hair layer covers most of it. */
function backBody(g) {
  g.ellipse(24, 15, 10.5, 10.5, 'S');
  g.ellipse(13, 16, 2, 2.5, 'S', empty).ellipse(35, 16, 2, 2.5, 'S', empty);
  g.rect(20, 24, 8, 4, 's');
}

/** The top: shoulders to the bottom edge, the arms split off by a seam; the shape's own details. */
function backTop(g, shape) {
  g.ellipse(24, 40, 21, 13, 'C', undefined, [27, 39]);
  g.rect(10, 31, 1, 9, 'O', only('C')).rect(37, 31, 1, 9, 'O', only('C'));
  if (shape === 'tee' || shape === 'tee-heart' || shape === 'dress') {
    // short sleeves: the arm below the sleeve is skin
    g.rect(0, 36, 10, 4, 'S', only('C')).rect(38, 36, 10, 4, 'S', only('C'));
    g.rect(0, 35, 10, 1, 'c', only('C')).rect(38, 35, 10, 1, 'c', only('C'));
  }
  if (shape === 'hoodie' || shape === 'hoodie-logo') g.ellipse(24, 29, 9, 4, 'c', undefined, [25, 33]).ellipse(24, 29, 6, 2.5, 'C', only('c'), [25, 31]);
  if (shape === 'blazer') g.rect(19, 27, 10, 2, 'c', only('C')).rect(23, 32, 2, 8, 'c', only('C'));
  if (shape === 'sweater') g.rect(11, 38, 26, 1, 'A', only('C'));
  if (shape === 'longsleeve') g.rect(11, 38, 26, 1, 'c', only('C'));
}

/** The hair from behind, by drip's style. */
function backHair(g, shape) {
  const cap = (rows = [3, 22]) => g.ellipse(24, 14.5, 11, 11, 'H', undefined, rows);
  switch (shape) {
    case 'bald':
      break;
    case 'buzz':
      g.ellipse(24, 15, 10.5, 10.5, 'h', undefined, [4, 20]);
      break;
    case 'short':
      cap([3, 22]);
      g.rect(18, 23, 12, 1, 'H');
      break;
    case 'curls':
      g.ellipse(24, 14, 12.5, 12, 'H', undefined, [2, 24]);
      for (const [x, y] of [[13, 9], [16, 5], [21, 3], [27, 3], [32, 5], [35, 9], [12, 15], [36, 15], [14, 21], [34, 21], [19, 24], [24, 25], [29, 24]]) g.ellipse(x, y, 2.5, 2.5, 'H');
      for (const [x, y] of [[18, 10], [26, 8], [30, 14], [21, 17], [27, 20]]) g.rect(x, y, 2, 1, 'h');
      break;
    case 'long':
    case 'locs':
      cap([3, 22]);
      g.ellipse(24, 26, 11.5, 12, 'H', undefined, [16, 36]);
      if (shape === 'locs') for (let x = 15; x <= 33; x += 3) g.rect(x, 12, 1, 24, 'h', only('H'));
      break;
    case 'bun':
      cap([3, 22]);
      g.rect(18, 23, 12, 1, 'H');
      g.ellipse(24, 4, 5, 4, 'H');
      g.rect(20, 6, 8, 1, 'h');
      break;
    case 'ponytail':
      cap([3, 22]);
      g.rect(18, 23, 12, 1, 'H');
      g.rect(22, 9, 4, 2, 'A');
      g.ellipse(24, 23, 3, 9, 'H', undefined, [11, 33]);
      break;
    case 'headscarf':
      g.ellipse(24, 15, 12, 12, 'H', undefined, [2, 26]);
      g.ellipse(24, 28, 6, 4, 'H');
      g.rect(18, 26, 12, 1, 'h');
      break;
    default:
      throw new Error(`battle art: no back hair for ${shape}`);
  }
}

/** Accessories that show from behind: a cap, a beanie, headphones; the rest is out of sight. */
function backAccessory(g, shape) {
  if (shape === 'cap') g.ellipse(24, 12, 11.5, 9, 'C', undefined, [2, 10]).rect(20, 10, 8, 2, 'c').rect(22, 10, 4, 1, 'A');
  if (shape === 'beanie') g.ellipse(24, 13, 11.5, 10, 'C', undefined, [2, 11]).rect(13, 10, 22, 2, 'c').ellipse(24, 3, 2.5, 2, 'A');
  if (shape === 'headphones') {
    // a band over the top of the head and a cup over each ear
    g.ellipse(24, 15, 12.5, 12.5, 'C', undefined, [2, 13]);
    g.ellipse(24, 15, 11, 11, '.', only('C'), [2, 13]);
    g.rect(10, 12, 4, 8, 'A').rect(34, 12, 4, 8, 'A');
  }
  if (shape === 'lanyard') g.rect(19, 24, 1, 3, 'A').rect(28, 24, 1, 3, 'A');
}

function backLayer(layer, shape) {
  const g = new Grid(BACK_W, BACK_H);
  if (layer === 'body') backBody(g);
  if (layer === 'top') backTop(g, shape);
  if (layer === 'hair') backHair(g, shape);
  if (layer === 'accessory') backAccessory(g, shape);
  for (const [a, b] of [['S', 's'], ['H', 'h'], ['C', 'c']]) g.shadeRight(a, b);
  g.outline();
  return g;
}

/** The back sheet: a column per layer (BACK_LAYERS), a row per shape (BACK_SHAPES), each 48 x 40. */
export function drawBack() {
  const img = image(BACK_W * BACK_LAYERS.length, BACK_H * BACK_ROWS);
  BACK_LAYERS.forEach((layer, col) => {
    BACK_SHAPES[layer].forEach((shape, row) => backLayer(layer, shape).paint(img, BACK_KEYS, col * BACK_W, row * BACK_H));
  });
  return img;
}

/** Every file this script draws, for draw-art.mjs: [path, image]. */
export function battleArt() {
  return [
    ...Object.entries(FRONTS).map(([id, f]) => [`${BATTLE_DIR}/${id}.png`, front(f)]),
    [`${BATTLE_DIR}/back.png`, drawBack()],
  ];
}
