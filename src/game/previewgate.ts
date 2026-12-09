// The barrier's password in a preview put online (src/core/previewgate.ts has the rules): what this
// device remembers, and the screen. Without a password the bundler drops the screen, its styles and
// its texts: the ternary in askPassword is decided at build time.

import { GATE_KEY, PREVIEW_GATE, rightWord } from '../core/previewgate';

export { PREVIEW_GATE } from '../core/previewgate';

let openForVisit = false;

/** Is the barrier still shut? Always false without a password. */
export function barrierShut(): boolean {
  if (!PREVIEW_GATE || openForVisit) return false;
  try {
    return globalThis.localStorage.getItem(GATE_KEY) !== '1';
  } catch {
    return true; // storage refused: ask again; a right answer still opens it for this visit
  }
}

/** Check a typed word; the right one opens the barrier on this device (or for this visit, without storage). */
function tryWord(typed: string): boolean {
  if (!rightWord(typed)) return false;
  openForVisit = true;
  try {
    globalThis.localStorage.setItem(GATE_KEY, '1');
  } catch {
    /* no storage: open for this visit only */
  }
  return true;
}

/** The barrier's screen; resolves when it closes. */
export function askPassword(locale: string): Promise<void> {
  return PREVIEW_GATE ? import('./ui/PreviewGateOverlay').then((m) => m.openPreviewGate(locale, tryWord)) : Promise.resolve();
}
