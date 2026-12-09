// The barrier's password screen in a preview put online (src/core/previewgate.ts has the rules). Without
// a password the bundler drops the screen, its styles and its texts: the ternary below is decided at
// build time.

import { PREVIEW_GATE, tryWord } from '../core/previewgate';

export { barrierShut, PREVIEW_GATE } from '../core/previewgate';

/** The barrier's screen; resolves when it closes. */
export function askPassword(locale: string): Promise<void> {
  return PREVIEW_GATE ? import('./ui/PreviewGateOverlay').then((m) => m.openPreviewGate(locale, tryWord)) : Promise.resolve();
}
