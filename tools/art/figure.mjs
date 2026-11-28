// The shared pieces of Nines' character art: the palette, pixel helpers and the 16 x 16 figure
// (body and legs per direction and step) that every character sheet and every drip layer is cut
// from. Own work, released CC0. Imported by draw-art.mjs and drip.mjs.

// ---- the palette (DESIGN.md): every channel is a multiple of 8
export const PALETTE = {
  ink: '#101820', shadow: '#283840', slate: '#485860', grey: '#788890', mist: '#b0b8b8', paper: '#f8f0d8',
  deepGreen: '#183020', forest: '#306838', grass: '#58a058', leaf: '#88c070', bark: '#604830', wood: '#987048', sand: '#d0a868',
  night: '#183048', water: '#2860a0', sky: '#4880c8', ice: '#88b8e8',
  brick: '#882828', clay: '#c86848', orange: '#e89858', gold: '#f8d070',
  plum: '#683878', lilac: '#a868a8',
  // skin tones for drip (DESIGN.md, Palette): the warm colours above cover the middle, these the ends
  porcelain: '#f8d8c0', porcelainShade: '#e0b098', tan: '#c08050', tanShade: '#985838', deep: '#684030', deepShade: '#402820',
  screen: '#081008', phosphor: '#88e090',
};
const P = PALETTE;

export const ROWS = ['down', 'left', 'right', 'up'];

export function rgba(hex, alpha = 255) {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255, alpha];
}

export function image(width, height) {
  return { width, height, data: new Uint8Array(width * height * 4) };
}

export function set(img, x, y, hex, alpha = 255) {
  if (x < 0 || y < 0 || x >= img.width || y >= img.height) return;
  img.data.set(rgba(hex, alpha), (y * img.width + x) * 4);
}

export function rect(img, x, y, w, h, hex, alpha = 255) {
  for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) set(img, i, j, hex, alpha);
}

/** Draw a 16-row pattern at (ox, oy); each character picks a colour from `colours`, '.' is empty. */
export function pattern(img, ox, oy, rows, colours, mirror = false) {
  rows.forEach((row, y) => {
    [...row].forEach((ch, x) => {
      if (ch === '.') return;
      const c = colours[ch];
      if (c === undefined) throw new Error(`no colour for "${ch}"`);
      set(img, ox + (mirror ? row.length - 1 - x : x), oy + y, c);
    });
  });
}

// ---- characters
//
// O outline, H hair, h hair shade, S skin, s skin shade, E eye, C top, c top shade, A accent,
// P trousers, p trousers shade, F shoes. Rows 0-12 are the head and body; rows 13-15 the legs,
// which change per frame.

export const BODY = {
  down: [
    '................',
    '.....OOOOOO.....',
    '....OHHHHHHO....',
    '...OHHHHHHHhO...',
    '...OHHHHHHHhO...',
    '...OHSSSSSShO...',
    '...OSESSSSESO...',
    '...OSESSSSESO...',
    '....OSSSSssO....',
    '...OcCCCCCCcO...',
    '..OcOCCCCCCOcO..',
    '..OcOCCCCCCOcO..',
    '..OSOCCCCCCOSO..',
  ],
  left: [
    '................',
    '.....OOOOOO.....',
    '....OHHHHHHO....',
    '...OHHHHHHHhO...',
    '...OHHHHHHHhO...',
    '...OSSSHHHHhO...',
    '..OSESSShHHhO...',
    '..OSESSSShHhO...',
    '...OOSSSSshO....',
    '....OcCCCCcO....',
    '....OCcCCCCO....',
    '....OCcCCCCO....',
    '....OCSCCCcO....',
  ],
  up: [
    '................',
    '.....OOOOOO.....',
    '....OHHHHHHO....',
    '...OHHHHHHHhO...',
    '...OHHHHHHHhO...',
    '...OHHHHHHHhO...',
    '...OHHHHHHHhO...',
    '...OhHHHHHHhO...',
    '....OhhhhhhO....',
    '...OcCCCCCCcO...',
    '..OcOCCCCCCOcO..',
    '..OcOCCCCCCOcO..',
    '..OSOCCCCCCOSO..',
  ],
};

// legs per direction: [step, stand, step]
export const LEGS = {
  down: [
    ['...OPPPPPPPpO...', '....OPPOOPpO....', '....OFFO.OOO....'],
    ['...OPPPPPPPpO...', '....OPPOOPpO....', '....OFFOOFFO....'],
    ['...OPPPPPPPpO...', '....OPPOOPpO....', '....OOO.OFFO....'],
  ],
  left: [
    ['....OPPPPPpO....', '...OPPO.OPpO....', '...OFFO..OFFO...'],
    ['....OPPPPPpO....', '.....OPPPpO.....', '.....OFFFFO.....'],
    ['....OPPPPPpO....', '....OPPOPpO.....', '....OFFOFFO.....'],
  ],
  up: [
    ['...OPPPPPPPpO...', '....OPPOOPpO....', '....OFFO.OOO....'],
    ['...OPPPPPPPpO...', '....OPPOOPpO....', '....OFFOOFFO....'],
    ['...OPPPPPPPpO...', '....OPPOOPpO....', '....OOO.OFFO....'],
  ],
};

// In a step frame the arms swing: the hand of the leading side moves up one row.
export function armSwing(rows, dir, step) {
  if (dir === 'left' || step === 1) return rows;
  const r = rows.map((x) => [...x]);
  const side = step === 0 ? 2 : 13; // which hand leads
  r[12][side] = 'O';
  r[11][side] = 'S';
  return r.map((x) => x.join(''));
}
