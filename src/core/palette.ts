// The palette (DESIGN.md, Palette) by name: every channel a multiple of 8. The art script has the
// same table (tools/art/figure.mjs); tests/core/drip.test.ts checks they agree. Pure data.

export const PALETTE = {
  ink: '#101820',
  shadow: '#283840',
  slate: '#485860',
  grey: '#788890',
  mist: '#b0b8b8',
  paper: '#f8f0d8',
  deepGreen: '#183020',
  forest: '#306838',
  grass: '#58a058',
  leaf: '#88c070',
  bark: '#604830',
  wood: '#987048',
  sand: '#d0a868',
  night: '#183048',
  water: '#2860a0',
  sky: '#4880c8',
  ice: '#88b8e8',
  brick: '#882828',
  clay: '#c86848',
  orange: '#e89858',
  gold: '#f8d070',
  plum: '#683878',
  lilac: '#a868a8',
  porcelain: '#f8d8c0',
  porcelainShade: '#e0b098',
  tan: '#c08050',
  tanShade: '#985838',
  deep: '#684030',
  deepShade: '#402820',
  screen: '#081008',
  phosphor: '#88e090',
} as const;

export type PaletteName = keyof typeof PALETTE;

export const isPaletteName = (s: unknown): s is PaletteName => typeof s === 'string' && Object.hasOwn(PALETTE, s);
