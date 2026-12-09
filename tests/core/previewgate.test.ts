// The password on the barrier of a preview put online (src/core/previewgate.ts, docs/how-to/preview.md):
// any case, spaces around it ignored, never an empty word; off in every ordinary build (and in tests).

import { describe, expect, it } from 'vitest';
import { barrierShut, PREVIEW_GATE, rightWord } from '../../src/core/previewgate';

describe('the preview barrier', () => {
  it('takes the word in any case, with spaces around it, and nothing else', () => {
    expect(rightWord('FAITH', 'FAITH')).toBe(true);
    expect(rightWord(' faith ', 'FAITH')).toBe(true);
    expect(rightWord('Faith', 'FAITH')).toBe(true);
    expect(rightWord('fait', 'FAITH')).toBe(false);
    expect(rightWord('faith!', 'FAITH')).toBe(false);
    expect(rightWord('', '')).toBe(false);
  });
  it('is not there in an ordinary build', () => {
    expect(PREVIEW_GATE).toBe(false);
    expect(barrierShut()).toBe(false);
  });
});
