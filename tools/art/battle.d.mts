// Types for battle.mjs, for the tests that check the game against the art script.
import type { Img } from './drip.mjs';
export const BATTLE_DIR: string;
export const FRONT_W: number;
export const FRONT_H: number;
export const FRONTS: Record<string, unknown>;
export const BACK_W: number;
export const BACK_H: number;
export const BACK_LAYERS: readonly ('body' | 'top' | 'hair' | 'accessory')[];
export const BACK_SHAPES: Record<'body' | 'top' | 'hair' | 'accessory', string[]>;
export function drawBack(): Img;
export function battleArt(): [string, Img][];
