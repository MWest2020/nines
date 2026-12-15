// Drip: the player's outfit (DESIGN.md, Drip). Pure: what the player may wear, wearing it, and the
// player's sheet composed from the layer sheets that tools/art/drip.mjs draws. Cosmetics only:
// nothing here changes money, XP, hints or anything a quest can see, except that the outfit is
// saved and an accessory may carry a line of flavour for the hint card (the rubber duck).
//
// Skin tones, hair styles, hair colours and facial hair are free for everyone from the start, with
// no locks tied to any of them. Clothes are pieces (content/wardrobe.yaml): a few free basics per
// slot, the rest sold at the swag shops (shop.yaml items with `drip: true`, whose id is the piece)
// or given by a quest (`reward.drip`). An owned piece is in the save's `items`, like homelab gear.

import type { DripPiece, DripSlot, WardrobeSpec } from '../content/types';
import { PALETTE, type PaletteName } from './palette';
import type { GameState } from './save';

/** The key colours of the layer sheets (tools/art/drip.mjs KEYS; a test checks they agree). */
export const KEYS = {
  skin: '#e99959',
  skinShade: '#c96949',
  eye: '#112129',
  hair: '#514139',
  hairShade: '#292119',
  main: '#b1b9b9',
  shade: '#798991',
  accent: '#f9d171',
} as const;

export type Layer = 'body' | 'bottom' | 'shoes' | 'top' | 'hair' | 'face' | 'accessory';

/** Drawing order of the layers: body first, the accessory last. */
export const LAYER_ORDER: readonly Layer[] = ['body', 'bottom', 'shoes', 'top', 'hair', 'face', 'accessory'];

/** The shapes per layer, in the order of the layer sheets (tools/art/drip.mjs SHAPES). */
export const SHAPES: Readonly<Record<Layer, readonly string[]>> = {
  body: ['body'],
  bottom: ['trousers', 'shorts', 'skirt', 'cargo'],
  shoes: ['sneakers', 'boots', 'socks'],
  top: ['longsleeve', 'tee', 'tee-heart', 'hoodie', 'hoodie-logo', 'sweater', 'blazer', 'dress'],
  hair: ['bald', 'buzz', 'short', 'curls', 'long', 'bun', 'ponytail', 'locs', 'headscarf'],
  face: ['none', 'stubble', 'beard', 'moustache'],
  accessory: ['none', 'glasses', 'cap', 'beanie', 'headphones', 'lanyard', 'duck', 'mug', 'laptop'],
};

/** Skin tones, light to deep, as [base, shade, eyes] palette names. Free, all of them. Ink eyes
 *  vanish on the deepest tones, so those get light eyes (the review of PR 38). */
export const SKIN_TONES: Readonly<Record<string, readonly [PaletteName, PaletteName, PaletteName]>> = {
  porcelain: ['porcelain', 'porcelainShade', 'ink'],
  peach: ['orange', 'clay', 'ink'],
  golden: ['sand', 'wood', 'ink'],
  tan: ['tan', 'tanShade', 'ink'],
  brown: ['wood', 'bark', 'ink'],
  deep: ['deep', 'deepShade', 'mist'],
};

/** Hair colours as [base, shade]; the fun ones are as free as the rest. */
export const HAIR_COLOURS: Readonly<Record<string, readonly [PaletteName, PaletteName]>> = {
  black: ['shadow', 'ink'],
  brown: ['bark', 'shadow'],
  chestnut: ['wood', 'bark'],
  blond: ['gold', 'sand'],
  ginger: ['clay', 'brick'],
  grey: ['mist', 'grey'],
  lilac: ['lilac', 'plum'],
  blue: ['sky', 'water'],
  green: ['leaf', 'grass'],
};

/** What the player wears. top, bottom, shoes and accessory are piece ids (accessory may be none). */
export interface Outfit {
  skin: string;
  hair: string;
  hairColour: string;
  face: string;
  top: string;
  bottom: string;
  shoes: string;
  accessory: string | null;
}

/** The look of the player before drip existed, pixel for pixel: a new game and an old save start here. */
export const DEFAULT_OUTFIT: Readonly<Outfit> = {
  skin: 'peach',
  hair: 'short',
  hairColour: 'black',
  face: 'none',
  top: 'longsleeve-grey',
  bottom: 'trousers-navy',
  shoes: 'sneakers-brick',
  accessory: 'headphones-gold',
};

export type WardrobeChoice = keyof Outfit;
/** The rows of the wardrobe screen, in order. */
export const CHOICES: readonly WardrobeChoice[] = ['skin', 'hair', 'hairColour', 'face', 'top', 'bottom', 'shoes', 'accessory'];
export const PIECE_SLOTS: readonly DripSlot[] = ['top', 'bottom', 'shoes', 'accessory'];

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown): v is string => typeof v === 'string' && v !== '';

/**
 * A stored outfit, checked for shape only (save.ts has no content): known skin, hair and face
 * values, piece ids as strings. A broken field falls back to the default look. Which pieces the
 * player owns is checked against the content by fitOutfit.
 */
export function repairOutfit(v: unknown): Outfit {
  const o = isObj(v) ? v : {};
  const pick = (k: WardrobeChoice, ok: (x: unknown) => boolean): string => (ok(o[k]) ? (o[k] as string) : (DEFAULT_OUTFIT[k] as string));
  return {
    skin: pick('skin', (x) => str(x) && Object.hasOwn(SKIN_TONES, x)),
    hair: pick('hair', (x) => str(x) && SHAPES.hair.includes(x)),
    hairColour: pick('hairColour', (x) => str(x) && Object.hasOwn(HAIR_COLOURS, x)),
    face: pick('face', (x) => str(x) && SHAPES.face.includes(x)),
    top: pick('top', str),
    bottom: pick('bottom', str),
    shoes: pick('shoes', str),
    accessory: o['accessory'] === null ? null : str(o['accessory']) ? o['accessory'] : DEFAULT_OUTFIT.accessory,
  };
}

export const pieceOf = (wardrobe: WardrobeSpec, id: string | null): DripPiece | undefined =>
  id === null ? undefined : wardrobe.pieces.find((p) => p.id === id);

/** Does the player own this piece? Free basics always; others once bought or earned. */
export function owns(game: Pick<GameState, 'items'>, wardrobe: WardrobeSpec, id: string): boolean {
  const p = pieceOf(wardrobe, id);
  return p !== undefined && (p.free === true || game.items.includes(p.id));
}

/** The pieces the player may wear in a slot, in content order. */
export function ownedPieces(game: Pick<GameState, 'items'>, wardrobe: WardrobeSpec, slot: DripSlot): DripPiece[] {
  return wardrobe.pieces.filter((p) => p.slot === slot && owns(game, wardrobe, p.id));
}

/** The values a wardrobe row offers, in order: free looks, or owned pieces (accessory: none first). */
export function options(game: Pick<GameState, 'items'>, wardrobe: WardrobeSpec, choice: WardrobeChoice): (string | null)[] {
  switch (choice) {
    case 'skin':
      return Object.keys(SKIN_TONES);
    case 'hairColour':
      return Object.keys(HAIR_COLOURS);
    case 'hair':
    case 'face':
      return [...SHAPES[choice]];
    case 'accessory':
      return [null, ...ownedPieces(game, wardrobe, 'accessory').map((p) => p.id)];
    default:
      return ownedPieces(game, wardrobe, choice).map((p) => p.id);
  }
}

export type WearRefusal = 'unknown' | 'not-owned' | 'wrong-slot';

/** Wear something: a free look, or an owned piece in its own slot. Same value: the same game. */
export function wear(
  game: GameState,
  wardrobe: WardrobeSpec,
  choice: WardrobeChoice,
  value: string | null,
): { ok: true; game: GameState } | { ok: false; game: GameState; reason: WearRefusal } {
  if (!CHOICES.includes(choice)) return { ok: false, game, reason: 'unknown' };
  if ((PIECE_SLOTS as readonly string[]).includes(choice)) {
    if (value === null && choice !== 'accessory') return { ok: false, game, reason: 'unknown' };
    if (value !== null) {
      const p = pieceOf(wardrobe, value);
      if (!p) return { ok: false, game, reason: 'unknown' };
      if (p.slot !== choice) return { ok: false, game, reason: 'wrong-slot' };
      if (!owns(game, wardrobe, value)) return { ok: false, game, reason: 'not-owned' };
    }
  } else if (value === null || !options(game, wardrobe, choice).includes(value)) {
    return { ok: false, game, reason: 'unknown' };
  }
  if (game.outfit[choice] === value) return { ok: true, game };
  return { ok: true, game: { ...game, outfit: { ...game.outfit, [choice]: value } } };
}

/** The next (or previous) value of a wardrobe row, wrapping round. */
export function cycle(game: GameState, wardrobe: WardrobeSpec, choice: WardrobeChoice, dir: 1 | -1): string | null {
  const opts = options(game, wardrobe, choice);
  const at = opts.indexOf(game.outfit[choice]);
  return opts[(at + dir + opts.length) % opts.length] ?? null;
}

/**
 * The outfit with every piece the player cannot wear (unknown to the content, not owned, in the
 * wrong slot) replaced: by the default piece when that is a free basic of the slot, else the first
 * free basic. The store runs this on load, so a hand-edited or old save always shows a whole outfit.
 */
export function fitOutfit(game: GameState, wardrobe: WardrobeSpec): Outfit {
  const out: Outfit = { ...repairOutfit(game.outfit) };
  for (const slot of PIECE_SLOTS) {
    const id = out[slot];
    if (id === null) continue;
    const p = pieceOf(wardrobe, id);
    if (p && p.slot === slot && owns(game, wardrobe, id)) continue;
    const fallback = DEFAULT_OUTFIT[slot];
    const def = pieceOf(wardrobe, fallback);
    (out as Record<DripSlot, string | null>)[slot] = def && def.slot === slot && def.free ? def.id : (wardrobe.pieces.find((x) => x.slot === slot && x.free)?.id ?? (slot === 'accessory' ? null : id));
  }
  return out;
}

/** The worn accessory's line for the hint card (the rubber duck), as a locale key, or null. */
export function hintFlavour(game: Pick<GameState, 'outfit'>, wardrobe: WardrobeSpec): string | null {
  return pieceOf(wardrobe, game.outfit.accessory)?.hint_flavour ?? null;
}

// ---- composing the player's sheet

export interface LayerImage {
  width: number;
  height: number;
  /** RGBA */
  data: ArrayLike<number>;
}

/** What to draw: per layer a shape, per layer its colours, plus skin and hair as palette names. */
export interface OutfitSpec {
  /** base, shade, eyes */
  skin: readonly [PaletteName, PaletteName, PaletteName];
  hair: readonly [PaletteName, PaletteName];
  shapes: Record<Layer, string>;
  colours: Partial<Record<Layer, { main?: PaletteName; shade?: PaletteName; accent?: PaletteName }>>;
}

/** An outfit as shapes and colours. Unknown pieces draw as the layer's first shape. */
export function outfitSpec(outfit: Outfit, wardrobe: WardrobeSpec): OutfitSpec {
  const shapes = { body: 'body', hair: outfit.hair, face: outfit.face } as Record<Layer, string>;
  const colours: OutfitSpec['colours'] = {};
  for (const slot of PIECE_SLOTS) {
    const p = pieceOf(wardrobe, outfit[slot]);
    shapes[slot] = p?.shape ?? SHAPES[slot][0]!;
    if (p) colours[slot] = p.colours;
  }
  return {
    skin: SKIN_TONES[outfit.skin] ?? SKIN_TONES[DEFAULT_OUTFIT.skin]!,
    hair: HAIR_COLOURS[outfit.hairColour] ?? HAIR_COLOURS[DEFAULT_OUTFIT.hairColour]!,
    shapes,
    colours,
  };
}

const rgb = (hex: string): [number, number, number] => {
  const n = Number.parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
const keyOf = (r: number, g: number, b: number): number => (r << 16) | (g << 8) | b;

/** A layer's key colours (as 0xRRGGBB) and the outfit's colours that take their place. */
export function keySwap(spec: OutfitSpec, layer: Layer): Map<number, [number, number, number]> {
  const c = spec.colours[layer] ?? {};
  return new Map<number, [number, number, number]>([
    [keyOf(...rgb(KEYS.skin)), rgb(PALETTE[spec.skin[0]])],
    [keyOf(...rgb(KEYS.skinShade)), rgb(PALETTE[spec.skin[1]])],
    [keyOf(...rgb(KEYS.eye)), rgb(PALETTE[spec.skin[2]])],
    [keyOf(...rgb(KEYS.hair)), rgb(PALETTE[spec.hair[0]])],
    [keyOf(...rgb(KEYS.hairShade)), rgb(PALETTE[spec.hair[1]])],
    [keyOf(...rgb(KEYS.main)), rgb(PALETTE[c.main ?? 'grey'])],
    [keyOf(...rgb(KEYS.shade)), rgb(PALETTE[c.shade ?? c.main ?? 'slate'])],
    [keyOf(...rgb(KEYS.accent)), rgb(PALETTE[c.accent ?? c.main ?? 'gold'])],
  ]);
}

/** A colour as 0xRRGGBB, the key keySwap uses. */
export const colourKey = (r: number, g: number, b: number): number => keyOf(r, g, b);

/**
 * The player's 48 x 64 sheet (3 x 4 frames of 16 px) for an outfit: each layer's shape cut from its
 * sheet, key colours swapped for the outfit's palette colours, drawn in LAYER_ORDER. Same result as
 * tools/art/drip.mjs composeOutfit (tests check both, and that the default outfit is player.png).
 */
export function composeSheet(layers: Readonly<Record<Layer, LayerImage>>, spec: OutfitSpec): Uint8ClampedArray {
  const out = new Uint8ClampedArray(48 * 64 * 4);
  for (const layer of LAYER_ORDER) {
    const i = Math.max(0, SHAPES[layer].indexOf(spec.shapes[layer]));
    const src = layers[layer];
    if (src.width !== 48 || src.height < (i + 1) * 64) continue;
    const swap = keySwap(spec, layer);
    for (let y = 0; y < 64; y++) {
      for (let x = 0; x < 48; x++) {
        const s = ((i * 64 + y) * 48 + x) * 4;
        if (src.data[s + 3] === 0) continue;
        const r = src.data[s]!;
        const g = src.data[s + 1]!;
        const b = src.data[s + 2]!;
        const to = swap.get(keyOf(r, g, b)) ?? [r, g, b];
        const d = (y * 48 + x) * 4;
        out[d] = to[0];
        out[d + 1] = to[1];
        out[d + 2] = to[2];
        out[d + 3] = 255;
      }
    }
  }
  return out;
}
