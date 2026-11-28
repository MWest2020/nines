// Types for png.mjs, for the tests that read the committed sheets.
export function decodePng(buf: Uint8Array): { width: number; height: number; data: Uint8Array };
export function encodePng(img: { width: number; height: number; data: Uint8Array }, opts?: { alpha?: boolean }): Uint8Array;
