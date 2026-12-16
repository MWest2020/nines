// Types for backdrop.mjs, for the tests that check the game against the art script.
import type { Img } from './drip.mjs';
export const BACKDROP_DIR: string;
export const BD_W: number;
export const BD_H: number;
export const HORIZON: number;
export const BACKDROPS: Record<string, { base: () => Img; blink?: () => Img; drift?: () => Img }>;
export function backdropArt(): [string, Img][];
