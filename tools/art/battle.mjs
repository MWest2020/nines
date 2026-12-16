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
// Letters: S/s skin and its shade, E eyes, B brows, H/h hair, C/c the top and its shade, A the top's accent,
// I the shirt under it, P/p trousers or skirt, F shoes, W paper, K ink; the rest per figure (props).

/** Hair behind the head, drawn first: long hair, a bob, a ponytail, locs or a headscarf's fall. */
function hairBack(g, style) {
  if (style === 'bob') g.ellipse(20, 16, 11, 10, 'H', empty, [6, 24]);
  if (style === 'ponytail') g.ellipse(31, 20, 3, 7, 'H', empty).ellipse(30, 11, 3, 3, 'H', empty);
  if (style === 'headscarf') g.ellipse(20, 16, 11.5, 11, 'H', empty, [4, 27]).rect(11, 22, 18, 6, 'H', empty);
  // over the shoulders: the torso is drawn only where nothing is, so the hair stays in front of it
  if (style === 'long') g.ellipse(20, 17, 11, 11, 'H', empty, [5, 27]).rect(10, 20, 4, 9, 'H', empty).rect(26, 20, 4, 9, 'H', empty);
  if (style === 'locs') g.ellipse(20, 16, 11.5, 11, 'H', empty, [4, 26]).rect(10, 20, 4, 9, 'H', empty).rect(26, 20, 4, 9, 'H', empty);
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

/** Hair in front: the cap and the style's own fringe, sides, curls, locs or bun. */
function hairFront(g, style) {
  if (style === 'headscarf') return;
  if (style === 'bald') {
    // a fringe of hair round the sides and the back, the crown bare
    g.rect(11, 11, 2, 6, 'H', only('S', '.')).rect(27, 11, 2, 6, 'H', only('S', '.'));
    g.rect(12, 10, 1, 1, 'H', only('S', '.')).rect(27, 10, 1, 1, 'H', only('S', '.'));
    return;
  }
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
  if (style === 'long') {
    // swept from a parting on the left, falling past the ears on both sides
    g.rect(12, 11, 10, 1, 'H', only('S')).rect(12, 12, 5, 1, 'H', only('S')).rect(12, 13, 2, 1, 'H', only('S'));
    g.rect(11, 12, 2, 12, 'H', only('S', '.')).rect(27, 12, 2, 12, 'H', only('S', '.'));
    g.rect(26, 11, 3, 1, 'H', only('S'));
  }
  if (style === 'locs') {
    // locs tied back with a band; a few fall forward by the ears
    g.rect(12, 11, 16, 1, 'H', only('S')).rect(11, 12, 2, 13, 'H', only('S', '.')).rect(27, 12, 2, 13, 'H', only('S', '.'));
    g.rect(13, 8, 14, 1, 'A', only('H'));
  }
  if (style === 'curls') {
    // a round mop: bumps round the crown and the sides, a fringe of curls over the forehead
    for (const [x, y] of [[11.5, 9], [13.5, 5.5], [17.5, 3.5], [22.5, 3.5], [26.5, 5.5], [28.5, 9], [11, 13], [29, 13]]) g.ellipse(x, y, 2.6, 2.6, 'H', only('S', '.'));
    for (const [x, y] of [[14, 11.5], [18.5, 11], [23, 11], [26.5, 11.5]]) g.ellipse(x, y, 2.2, 1.6, 'H', only('S'));
  }
}

/** Facial hair, over the skin and under the mouth. */
function facial(g, style) {
  if (style === 'beard') {
    g.ellipse(20, 19, 8, 5.5, 'H', only('S', 's'), [18, 25]);
    g.rect(12, 16, 2, 3, 'H', only('S', 's')).rect(26, 16, 2, 3, 'H', only('S', 's'));
    g.rect(18, 20, 4, 1, 'S');
  }
  if (style === 'moustache') g.rect(17, 19, 6, 1, 'H', only('S', 's')).rect(17, 20, 1, 1, 'H', only('S', 's')).rect(22, 20, 1, 1, 'H', only('S', 's'));
}

/** Brows: a look that says something. */
const BROWS = {
  // level, calm
  calm: [[15, 13, 3], [22, 13, 3]],
  // the inner ends lower: stern, or trying to look it
  stern: [[15, 12, 2], [17, 13, 1], [22, 13, 1], [23, 12, 2]],
  // the inner ends higher: warm
  warm: [[15, 13, 2], [17, 12, 1], [22, 12, 1], [23, 13, 2]],
  // one up, one level: not convinced
  doubt: [[15, 13, 3], [22, 12, 3]],
};

/** Eyes with a glint, brows and the mouth (after the hair, so a fringe never covers them). */
function face(g, f) {
  for (const [x, y, w] of BROWS[f.brows ?? 'calm']) g.rect(x, y, w, 1, 'B');
  g.rect(15, 15, 2, 3, 'E').rect(23, 15, 2, 3, 'E');
  g.put(15, 15, 'W').put(23, 15, 'W');
  const mouth = f.mouth ?? 'flat';
  if (mouth === 'flat') g.rect(19, 20, 2, 1, 'M');
  // the corners only on bare skin, so a moustache keeps its ends
  if (mouth === 'smile') g.rect(18, 21, 4, 1, 'M').put(17, 20, 'M', only('S', 's')).put(22, 20, 'M', only('S', 's'));
  if (mouth === 'grin') g.rect(18, 20, 4, 2, 'M').rect(18, 20, 4, 1, 'W');
  if (mouth === 'smirk') g.rect(18, 21, 3, 1, 'M').put(21, 20, 'M');
}

/** A front figure: a look and the props drawn after the body (a pager, a laptop, glasses). */
function front(f) {
  const g = new Grid(FRONT_W, FRONT_H);
  hairBack(g, f.hair);
  body(g, f);
  head(g, f);
  hairFront(g, f.hair);
  facial(g, f.face);
  // light from the left: the shade first, then the face and the props over it
  for (const [a, b] of [['S', 's'], ['H', 'h'], ['C', 'c'], ['P', 'p'], ['F', 'f']]) g.shadeRight(a, b, 0.2);
  face(g, f);
  for (const p of f.props ?? []) p(g);
  g.outline();
  const img = image(FRONT_W, FRONT_H);
  g.paint(img, f.colours);
  return img;
}

const look = (skin, hair, top, bottom, shoes, extra = {}) => ({
  S: P[skin[0]], s: P[skin[1]], E: P.ink, M: P[skin[1]],
  H: P[hair[0]], h: P[hair[1]], B: P[hair[2] ?? hair[1]],
  C: P[top[0]], c: P[top[1]], A: P[top[2] ?? top[0]],
  P: P[bottom[0]], p: P[bottom[1]],
  F: P[shoes[0]], f: P[shoes[1]],
  O: P.ink, K: P.ink, W: P.paper,
  ...Object.fromEntries(Object.entries(extra).map(([k, v]) => [k, P[v]])),
});

// ---- props: what a figure wears over its top or holds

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
  // a shirt in a V that narrows down to the button, lapels in the jacket's shade beside it
  for (let i = 0; i < 6; i++) {
    const w = 6 - 2 * Math.floor(i / 2);
    g.rect(20 - w / 2, 25 + i, w, 1, 'I', only('C', 'c'));
    g.put(19 - w / 2, 25 + i, 'c', only('C')).put(20 + w / 2, 25 + i, 'c', only('C'));
  }
  g.put(20, 33, 'K');
};
const laptop = (g) => g.rect(2, 31, 9, 7, 'L').rect(3, 32, 7, 5, 'Y').rect(2, 38, 9, 1, 'K');
const cardigan = (g) => g.rect(19, 25, 2, 13, 'I', only('C', 'c')).put(18, 28, 'A').put(18, 32, 'A');
/** Thin frames round each eye and a bridge; the lenses see-through, the eyes smaller behind them. */
const glasses = (frame = 'K') => (g) => {
  for (const x of [13, 21]) {
    g.rect(x + 1, 15, 4, 3, 'S').rect(x, 14, 6, 1, frame).rect(x, 18, 6, 1, frame).rect(x, 14, 1, 5, frame).rect(x + 5, 14, 1, 5, frame);
  }
  g.rect(15, 16, 2, 2, 'E').rect(23, 16, 2, 2, 'E').put(15, 16, 'W').put(23, 16, 'W');
  g.rect(19, 15, 2, 1, frame);
};
const marker = (g) => g.rect(31, 32, 2, 6, 'W').rect(31, 30, 2, 2, 'R');
const tablet = (g) => g.rect(29, 31, 7, 9, 'K').rect(30, 32, 5, 7, 'Y');
/** A hood lying round the neck and two drawstrings; a pocket across the front. */
const hoodie = (g) => {
  g.rect(15, 24, 10, 2, 'c', only('C', 'c', 's')).rect(16, 23, 8, 1, 'c', only('s', '.'));
  g.rect(18, 26, 1, 4, 'A').rect(22, 26, 1, 4, 'A');
  g.rect(14, 33, 12, 1, 'c', only('C')).rect(14, 33, 1, 4, 'c', only('C')).rect(25, 33, 1, 4, 'c', only('C'));
};
/** A zipped fleece: a stand-up collar and the zip down the middle. */
const fleece = (g) => {
  g.rect(16, 23, 8, 2, 'C', only('s', '.', 'C')).rect(16, 23, 1, 2, 'c').rect(23, 23, 1, 2, 'c');
  g.rect(20, 23, 1, 15, 'A', only('C', 'c'));
};
/** Shirt sleeves rolled to the elbow: bare forearms, a cuff; a paper collar at the neck. */
const rolledSleeves = (g) => {
  g.rect(7, 33, 3, 4, 'S').rect(30, 33, 3, 4, 's').rect(7, 33, 3, 1, 'c').rect(30, 33, 3, 1, 'c');
  g.put(17, 25, 'W').put(18, 25, 'W').put(18, 26, 'W').put(22, 25, 'W').put(21, 25, 'W').put(21, 26, 'W');
};
/** Arms folded over the chest: the hanging arms go, the upper arms end at rounded elbows, two forearms cross the
 *  torso (the left one over the right), the left hand resting on the right arm; shaded like the rest. */
const armsFolded = (g) => {
  g.rect(7, 30, 3, 10, '.').rect(30, 30, 3, 10, '.').rect(10, 30, 1, 7, '.').rect(29, 30, 1, 7, '.');
  g.ellipse(10, 33, 2.5, 3, 'C').ellipse(30, 33, 2.5, 3, 'c');
  g.rect(10, 31, 20, 5, 'C').rect(10, 35, 20, 1, 'c').rect(26, 31, 4, 4, 'c');
  g.rect(11, 30, 18, 1, 'O').rect(20, 31, 1, 5, 'O');
  g.rect(24, 32, 3, 2, 'S').rect(27, 32, 1, 2, 's');
};
/** A laptop held open towards the player, two cursors in one document. */
const openLaptop = (g) => {
  g.rect(7, 37, 3, 2, '.').rect(30, 37, 3, 2, '.');
  g.rect(11, 29, 18, 11, 'L').rect(12, 30, 16, 8, 'Y');
  for (const [y, w] of [[31, 10], [33, 13], [35, 8]]) g.rect(13, y, w, 1, 'T');
  g.rect(19, 32, 1, 3, 'G').rect(24, 34, 1, 3, 'R');
  g.rect(10, 40, 20, 1, 'K').rect(10, 39, 20, 1, 'L');
  g.rect(9, 34, 2, 3, 'S').rect(29, 34, 2, 3, 's');
};
/** A traffic cone in one hand: the paved road. */
const cone = (g) => {
  for (let i = 0; i < 7; i++) g.rect(33 - Math.floor(i / 2), 31 + i, 1 + 2 * Math.floor(i / 2), 1, 'N');
  g.rect(31, 35, 5, 1, 'W');
  g.rect(29, 38, 9, 2, 'N');
};
/** A phone held up, a tick on its screen: the payment went through, once. */
const phone = (g) => {
  g.rect(31, 30, 5, 8, 'K').rect(32, 31, 3, 5, 'Y');
  g.put(32, 33, 'G').put(33, 34, 'G').put(34, 33, 'G').put(34, 32, 'G');
};
/** A mug of coffee with a curl of steam. */
const mug = (g) => {
  g.rect(31, 33, 5, 5, 'U').rect(36, 34, 1, 3, 'U').rect(31, 33, 5, 1, 'u');
  g.put(33, 31, 'W').put(34, 30, 'W').put(33, 29, 'W');
};
/** A small router in one hand: two aerials, a row of lights. */
const router = (g) => {
  g.rect(29, 34, 9, 5, 'L').rect(29, 38, 9, 1, 'l');
  g.rect(30, 30, 1, 4, 'K').rect(36, 30, 1, 4, 'K');
  for (const x of [31, 33, 35]) g.put(x, 36, 'N');
};
/** A sheet of notes held up, written in short lines. */
const notes = (g) => {
  g.rect(29, 29, 7, 9, 'W');
  for (const [y, w] of [[31, 4], [33, 5], [35, 3]]) g.rect(30, y, w, 1, 'T');
};
/** A rolled-up design under the arm: a paper tube, its end showing the roll. */
const roll = (g) => {
  g.rect(2, 31, 11, 4, 'W').rect(2, 34, 11, 1, 'D');
  g.rect(2, 31, 2, 4, 'D').put(2, 32, 'T').put(3, 33, 'T');
};
/** A hi-vis vest over the top: two reflective bands round the torso and two up over the shoulders. */
const hiVis = (g) => {
  g.rect(10, 31, 20, 1, 'A', only('C', 'c')).rect(10, 34, 20, 1, 'A', only('C', 'c'));
  g.rect(14, 25, 2, 6, 'A', only('C', 'c')).rect(24, 25, 2, 6, 'A', only('C', 'c'));
};
/** A surveyor's staff held upright in one hand, in red and white bands. */
const staff = (g) => {
  g.rect(7, 37, 3, 2, '.');
  g.rect(3, 4, 2, 42, 'W');
  for (let y = 4; y < 46; y += 6) g.rect(3, y, 2, 3, 'R');
  g.rect(2, 36, 5, 3, 'S');
};
/** Binoculars on a strap round the neck, resting on the chest. */
const binoculars = (g) => {
  g.rect(16, 25, 1, 5, 'K', only('C', 'c', 'A', 's')).rect(23, 25, 1, 5, 'K', only('C', 'c', 'A', 's'));
  g.rect(15, 30, 4, 5, 'K').rect(21, 30, 4, 5, 'K').rect(19, 31, 2, 2, 'K');
  g.put(16, 34, 'Q').put(22, 34, 'Q');
};
/** A lead from her hand to a small dog at her feet, looking up at her. */
const dogOnLead = (g) => {
  g.ellipse(33.5, 44.5, 4.5, 2.5, 'D').ellipse(37.5, 40.5, 2.5, 2.5, 'D');
  g.rect(38, 37, 2, 2, 'd').rect(29, 41, 1, 3, 'D').rect(31, 46, 1, 1, 'd').rect(35, 46, 1, 1, 'd');
  g.put(37, 40, 'K').put(39, 41, 'K');
  for (const [x, y] of [[31, 39], [32, 39], [33, 40], [34, 40], [35, 41]]) g.put(x, y, 'R');
};
/** A cook's apron over the top, tied at the neck and the waist. */
const apron = (g) => {
  g.rect(14, 28, 12, 10, 'W', only('C', 'c', 'I')).rect(14, 37, 12, 1, 'w');
  g.rect(15, 24, 1, 4, 'w').rect(24, 24, 1, 4, 'w').rect(10, 32, 4, 1, 'w', only('C', 'c')).rect(26, 32, 4, 1, 'w', only('C', 'c'));
  g.rect(17, 31, 6, 3, 'w', only('W')).rect(18, 32, 4, 1, 'W');
};
/** A paper cone of fries held up in one hand. */
const fries = (g) => {
  for (let i = 0; i < 6; i++) g.rect(31 + Math.floor(i / 2), 31 + i, 5 - 2 * Math.floor(i / 2), 1, 'W');
  for (const x of [31, 32, 33, 34, 35]) g.rect(x, 27 + (x % 2), 1, 4 - (x % 2), 'G');
  g.rect(30, 37, 3, 2, 'S');
};
/** A belt over the trousers' waist. */
const belt = (g) => g.rect(13, 37, 14, 1, 'Z').rect(19, 37, 2, 1, 'G');

/** Every opponent on the battle scene, dressed as its walking figure is (draw-art.mjs DRESSED and CHARACTERS,
 *  or the tinted placeholder's colour from npc.yaml), with a look of its own. The test (tests/battle/stage.test.ts)
 *  fails when a giver of a turn-based battle has none. */
export const FRONTS = {
  // Junior Village's Ops Leader: grey bun, a night-blue sweater with a gold band, the lanyard, her pager
  hanneke: { hair: 'bun', bottom: 'trousers', brows: 'calm', mouth: 'smirk', props: [sweaterBand, lanyard, pager], colours: look(['wood', 'bark'], ['grey', 'slate'], ['night', 'ink', 'gold'], ['bark', 'shadow'], ['ink', 'ink'], { G: 'phosphor' }) },
  // Medior City's Delivery Leader: a ponytail, a clay blazer over a paper shirt, the laptop under her arm
  marloes: { hair: 'ponytail', bottom: 'trousers', brows: 'stern', mouth: 'flat', props: [blazer, laptop], colours: look(['tan', 'tanShade'], ['bark', 'shadow'], ['clay', 'brick'], ['ink', 'shadow'], ['bark', 'shadow'], { I: 'paper', L: 'grey', Y: 'sky' }) },
  // the staff engineer of the rate-limiter interview: a blond bob, glasses, a lilac cardigan, a marker
  ingrid: { hair: 'bob', bottom: 'trousers', brows: 'calm', mouth: 'smile', props: [cardigan, glasses(), marker], colours: look(['porcelain', 'porcelainShade'], ['gold', 'sand', 'wood'], ['lilac', 'plum', 'gold'], ['slate', 'shadow'], ['bark', 'shadow'], { I: 'paper', R: 'clay' }) },
  // the architect of the ticket-booking interview: a headscarf, a blue blazer, a tablet with the seat map
  noor: { hair: 'headscarf', bottom: 'skirt', brows: 'calm', mouth: 'flat', props: [blazer, tablet], colours: look(['deep', 'deepShade'], ['water', 'night', 'ink'], ['sky', 'water'], ['night', 'ink'], ['ink', 'ink'], { I: 'paper', Y: 'phosphor' }) },
  // the staff engineer of the collaborative-editor interview (tint grass): curls, a grass cardigan, the laptop
  // he opens with two cursors in one document
  joris: { hair: 'curls', bottom: 'trousers', brows: 'warm', mouth: 'grin', props: [cardigan, openLaptop], colours: look(['sand', 'wood'], ['bark', 'shadow'], ['grass', 'forest', 'gold'], ['shadow', 'ink'], ['ink', 'ink'], { I: 'paper', L: 'grey', Y: 'screen', T: 'phosphor', G: 'gold', R: 'clay' }) },
  // the platform engineer of the golden path (tint forest): short black hair, a forest hoodie, a road cone
  kim: { hair: 'short', bottom: 'trousers', brows: 'calm', mouth: 'smile', props: [hoodie, cone], colours: look(['porcelain', 'porcelainShade'], ['ink', 'shadow', 'ink'], ['forest', 'deepGreen', 'paper'], ['shadow', 'ink'], ['ink', 'ink'], { N: 'orange' }) },
  // Lieke, the medior you mentor (drip-dressed): long clay hair, a plum blazer, a short skirt, her design rolled
  // under her arm, one brow up: "It's fine. Tell me why it isn't."
  lieke: { hair: 'long', bottom: 'skirt', brows: 'doubt', mouth: 'smirk', props: [blazer, roll], colours: look(['tan', 'tanShade'], ['clay', 'brick'], ['plum', 'ink', 'gold'], ['night', 'ink'], ['ink', 'ink'], { I: 'gold', D: 'sand', T: 'wood' }) },
  // Ravi, the backend developer (draw-art.mjs CHARACTERS): short dark hair, light glasses, a sky top, sand
  // trousers, his notes, trying to look stern
  ravi: { hair: 'short', bottom: 'trousers', brows: 'stern', mouth: 'flat', props: [glasses('Q'), belt, notes], colours: look(['wood', 'bark'], ['shadow', 'ink', 'ink'], ['sky', 'water', 'ice'], ['sand', 'wood'], ['bark', 'bark'], { Q: 'ice', T: 'slate', Z: 'bark', G: 'grey' }) },
  // Kees, Rackwerf's head of infrastructure (tint water): bald with a grey beard, a zipped fleece, arms folded
  kees: { hair: 'bald', face: 'beard', bottom: 'trousers', brows: 'stern', mouth: 'flat', props: [fleece, armsFolded], colours: look(['sand', 'wood'], ['grey', 'slate', 'slate'], ['water', 'night', 'grey'], ['shadow', 'ink'], ['ink', 'ink']) },
  // Anouk, Stuiverstroom's head of engineering (tint forest): locs tied back, a forest blazer, a phone with the
  // payment's tick
  anouk: { hair: 'locs', bottom: 'trousers', brows: 'warm', mouth: 'smile', props: [blazer, phone], colours: look(['deep', 'deepShade'], ['ink', 'shadow', 'ink'], ['forest', 'deepGreen', 'gold'], ['shadow', 'ink'], ['ink', 'ink'], { I: 'paper', Y: 'paper', G: 'grass' }) },
  // Hugo, the principal engineer at his whiteboard (tint water): grey hair and a moustache, a water shirt with
  // its sleeves rolled up, a mug of coffee
  hugo: { hair: 'short', face: 'moustache', bottom: 'trousers', brows: 'warm', mouth: 'smile', props: [rolledSleeves, mug], colours: look(['tan', 'tanShade'], ['mist', 'grey', 'grey'], ['water', 'night'], ['shadow', 'ink'], ['bark', 'shadow'], { U: 'paper', u: 'clay' }) },
  // Selin, the network engineer (tint plum): long dark hair, a plum sweater, a small router in her hand
  selin: { hair: 'long', bottom: 'trousers', brows: 'doubt', mouth: 'flat', props: [sweaterBand, router], colours: look(['wood', 'bark'], ['ink', 'shadow', 'ink'], ['plum', 'ink', 'lilac'], ['shadow', 'ink'], ['ink', 'ink'], { L: 'grey', l: 'slate', N: 'phosphor' }) },

  // the short street battles on the scene (Mark, 16 Dec 2026: "Wel moeten er daarna ook wat meer van deze korte
  // gevechten komen her en der"): Wout the surveyor on Uplink Road in a hi-vis vest with his staff
  wout: { hair: 'short', bottom: 'trousers', brows: 'calm', mouth: 'smile', props: [hiVis, staff], colours: look(['sand', 'wood'], ['bark', 'shadow'], ['orange', 'clay', 'paper'], ['slate', 'shadow'], ['bark', 'shadow'], { R: 'brick' }) },
  // Nienke the birdwatcher by the road: long fair hair, a zipped green fleece, binoculars on her chest
  nienke: { hair: 'long', bottom: 'trousers', brows: 'warm', mouth: 'flat', props: [fleece, binoculars], colours: look(['porcelain', 'porcelainShade'], ['gold', 'sand'], ['forest', 'deepGreen', 'leaf'], ['sand', 'wood'], ['bark', 'shadow'], { Q: 'ice' }) },
  // Mirthe at the village's edge: curls, a sky hoodie, a lead in her hand and a small dog looking up
  mirthe: { hair: 'curls', bottom: 'trousers', brows: 'warm', mouth: 'grin', props: [hoodie, dogOnLead], colours: look(['deep', 'deepShade'], ['ink', 'shadow', 'ink'], ['sky', 'water', 'paper'], ['night', 'ink'], ['ink', 'ink'], { R: 'clay', D: 'sand', d: 'wood' }) },
  // Stijn of the food truck in Medior City: short hair and a beard, a white apron over a clay tee, a cone of fries
  stijn: { hair: 'short', face: 'beard', bottom: 'trousers', brows: 'stern', mouth: 'smirk', props: [apron, fries], colours: look(['tan', 'tanShade'], ['shadow', 'ink'], ['clay', 'brick'], ['shadow', 'ink'], ['ink', 'ink'], { w: 'mist', G: 'gold' }) },
  // Bregje on a bench in Medior City: a bun, glasses, a plum hoodie, her laptop under her arm
  bregje: { hair: 'bun', bottom: 'trousers', brows: 'doubt', mouth: 'flat', props: [hoodie, glasses(), laptop], colours: look(['wood', 'bark'], ['clay', 'brick'], ['plum', 'ink', 'lilac'], ['night', 'ink'], ['paper', 'mist'], { L: 'grey', Y: 'screen' }) },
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
      // a few curls' edges in the shade: small hooks, not strokes
      for (const [x, y] of [[17, 9], [25, 7], [29, 13], [20, 16], [26, 19], [16, 20]]) g.put(x, y, 'h').put(x + 1, y + 1, 'h').put(x + 2, y + 1, 'h');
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
  // light from the left as on the front figures; the hair's shade narrower, so a head is not split in two
  for (const [a, b, frac] of [['S', 's', 0.25], ['H', 'h', 0.15], ['C', 'c', 0.25]]) g.shadeRight(a, b, frac);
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
