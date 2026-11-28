// Types for drip.mjs, for the tests that check the game against the art script.
export interface Img {
  width: number;
  height: number;
  data: Uint8Array;
}
export const KEYS: Record<string, string>;
export const LAYER_ORDER: string[];
export const SHAPES: Record<string, string[]>;
export const DRIP_FILES: Record<string, string>;
export function drawLayer(layer: string): Img;
export function drawLayers(): [string, Img][];
export function composeOutfit(
  layers: Record<string, Img>,
  outfit: { skin: readonly string[]; hair: readonly string[]; shapes: Record<string, string>; colours?: Record<string, { main?: string; shade?: string; accent?: string }> },
): Img;
