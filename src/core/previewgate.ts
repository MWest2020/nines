// A preview put online for a few people (docs/how-to/preview.md): the barrier on the trail to what the
// preview shows asks for a password before it lifts (Mark, 9 Dec 2026: "Misschien een wachtwoord voor
// nu achter de versperring?"). A speed bump, not security: the word is in this page's code, and the
// repository is public. The word comes from NINES_PREVIEW_PASSWORD at build time (vite.config.ts) and
// is never in git; every other build has "" here, and the bundler drops the screen and its texts
// (src/game/previewgate.ts; tools/check-dist.mjs refuses a build without --preview-gate that has them).
//
// The pure part: whether this build has a password, and whether a word is right. A right answer is
// remembered on this device by src/game/previewgate.ts (localStorage, never in the save). A wrong
// answer only says "not yet": no lockout, no counter.

declare const __NINES_PREVIEW_PASSWORD__: string | undefined;

const WORD: string = typeof __NINES_PREVIEW_PASSWORD__ === 'string' ? __NINES_PREVIEW_PASSWORD__ : '';

/** Does this build have a password on the barrier? Only a preview put online with one. */
export const PREVIEW_GATE: boolean = WORD !== '';

/** Next to the save, never in it: it is about this device. */
export const GATE_KEY = 'nines.preview.gate';

/** Is the word right? Case and spaces around it do not count. */
export function rightWord(typed: string, word: string = WORD): boolean {
  return word !== '' && typed.trim().toUpperCase() === word;
}
