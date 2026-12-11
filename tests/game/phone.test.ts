// The terminal on a phone (release flag mobileTerminal; src/game/terminal/phone.ts): which screens are
// phones, when the terminal asks to be turned, the font that fits about 80 columns, A−/A+ and a pinch,
// the stored setting, following the newest line, and the momentum of a flick.

import { describe, expect, it, vi } from 'vitest';
import flags from '../../src/core/flags.json';
import { MOBILE_TERMINAL, releaseFlags } from '../../src/core/flags';
import { AUTO_FONT, atBottom, autoFontSize, coast, DOUBLE_TAP_MS, FONT_RANGE, INSERT_KEYS, insertKeys, isPhone, isPortrait, linesFor, parseFontSetting, PHONE_INSERT_KEYS, pinchFont, quickTap, releaseSpeed, ROTATE_ASKED, ROTATE_KEY, rotateAsked, stepFont, type Tap, TARGET_COLS, wantsRotate } from '../../src/game/terminal/phone';
import { readFileSync } from 'node:fs';

const ADVANCE = 0.6; // a typical monospace glyph: 0.6 of its size wide

describe('the release flag', () => {
  it('is on in flags.json and in this build (Mark, 11 Dec 2026: "Mag door met die aanpassingen")', () => {
    expect(flags.mobileTerminal).toBe(true);
    expect(MOBILE_TERMINAL).toBe(true);
    expect(releaseFlags([]).mobileTerminal).toBe(true);
  });

  it('the hints preview names it (on in production too since 11 Dec 2026); the observatory and status tower previews do not', () => {
    const deploy = readFileSync(new URL('../../tools/preview/deploy.sh', import.meta.url), 'utf8');
    const line = (name: string) => deploy.split('\n').find((l) => l.trim().startsWith(`${name})`)) ?? '';
    expect(line('hints')).toMatch(/release=[^;]*\bmobileTerminal\b/);
    expect(line('observatory')).not.toMatch(/mobileTerminal/);
    expect(line('statustower')).not.toMatch(/mobileTerminal/);
  });
});

describe('which screens are phones', () => {
  const shape = (w: number, h: number, coarse = true, orientation: 'portrait' | 'landscape' | null = null) => ({ w, h, coarse, orientation });

  it('a phone in either orientation, with a finger', () => {
    for (const [w, h] of [
      [390, 844], // iPhone 13/14
      [844, 390],
      [412, 915], // Pixel 7
      [360, 640], // a small Android
      [640, 360],
    ] as const) {
      expect(isPhone(shape(w, h)), `${w}x${h}`).toBe(true);
    }
  });

  it('not a tablet, not a desktop, not a narrow desktop window', () => {
    expect(isPhone(shape(768, 1024))).toBe(false); // iPad
    expect(isPhone(shape(744, 1133))).toBe(false); // iPad mini
    expect(isPhone(shape(800, 1280))).toBe(false); // Android tablet
    expect(isPhone(shape(1920, 1080, false))).toBe(false);
    expect(isPhone(shape(390, 844, false))).toBe(false); // a phone-sized window with a mouse
    expect(isPhone(shape(0, 0))).toBe(false);
  });

  it('portrait follows the reported orientation, not the page (a keyboard makes the page wide)', () => {
    expect(isPortrait(shape(360, 780, true, 'portrait'))).toBe(true);
    expect(isPortrait(shape(780, 360, true, 'landscape'))).toBe(false);
    // no orientation reported: the screen's own shape
    expect(isPortrait(shape(360, 780))).toBe(true);
    expect(isPortrait(shape(780, 360))).toBe(false);
  });

  it('asks to rotate only on a phone held upright, until the player chooses to stay', () => {
    expect(wantsRotate(shape(390, 844, true, 'portrait'), false)).toBe(true);
    expect(wantsRotate(shape(844, 390, true, 'landscape'), false)).toBe(false);
    expect(wantsRotate(shape(390, 844, true, 'portrait'), true)).toBe(false);
    expect(wantsRotate(shape(768, 1024, true, 'portrait'), false)).toBe(false);
    expect(wantsRotate(shape(390, 844, false, 'portrait'), false)).toBe(false);
  });
});

describe('the font', () => {
  it('fits about 80 columns into a landscape phone, between 10 and 14 px', () => {
    for (const width of [600, 700, 820]) {
      const size = autoFontSize(width, ADVANCE);
      expect(size).toBeGreaterThanOrEqual(AUTO_FONT.min);
      expect(size).toBeLessThanOrEqual(AUTO_FONT.max);
      const cols = Math.floor(width / (size * ADVANCE));
      expect(cols, `${width} px: ${size} px font`).toBeGreaterThanOrEqual(Math.min(TARGET_COLS, Math.floor(width / (AUTO_FONT.min * ADVANCE))));
    }
    // 620 px of output (a 640 px phone): 12.5 px letters, 82 columns
    expect(autoFontSize(620, ADVANCE)).toBe(12.5);
    // a wide phone stops at 14 px and gets more columns
    expect(autoFontSize(1000, ADVANCE)).toBe(14);
    // a narrow box stops at 10 px rather than shrinking the letters further
    expect(autoFontSize(300, ADVANCE)).toBe(10);
    expect(autoFontSize(0, ADVANCE)).toBe(AUTO_FONT.max);
  });

  it('A− and A+ step by a pixel within 8 to 20', () => {
    expect(stepFont(12.5, 1)).toBe(14);
    expect(stepFont(12, -1)).toBe(11);
    expect(stepFont(FONT_RANGE.min, -1)).toBe(FONT_RANGE.min);
    expect(stepFont(FONT_RANGE.max, 1)).toBe(FONT_RANGE.max);
  });

  it('a pinch scales the size with the fingers, within range', () => {
    expect(pinchFont(12, 100, 150)).toBe(18);
    expect(pinchFont(12, 100, 50)).toBe(FONT_RANGE.min);
    expect(pinchFont(12, 100, 400)).toBe(FONT_RANGE.max);
    expect(pinchFont(12, 0, 100)).toBe(12);
  });

  it('a stored size is a whole number in range, else automatic', () => {
    expect(parseFontSetting('12')).toBe(12);
    expect(parseFontSetting(null)).toBeNull();
    expect(parseFontSetting('7')).toBeNull();
    expect(parseFontSetting('21')).toBeNull();
    expect(parseFontSetting('12.5')).toBeNull();
    expect(parseFontSetting('big')).toBeNull();
  });
});

describe('scrolling', () => {
  it('follows the newest line only at the bottom', () => {
    expect(atBottom(40, 40)).toBe(true);
    expect(atBottom(12, 40)).toBe(false);
    expect(atBottom(0, 0)).toBe(true);
  });

  it('a drag becomes whole lines, the rest carried to the next move', () => {
    expect(linesFor(40, 0, 16)).toEqual({ lines: 2, carry: 8 });
    expect(linesFor(10, 8, 16)).toEqual({ lines: 1, carry: 2 });
    expect(linesFor(-20, 0, 16)).toEqual({ lines: -1, carry: -4 });
    expect(linesFor(10, 0, 0)).toEqual({ lines: 0, carry: 0 });
  });

  it('the speed at release comes from the last 150 ms of the finger', () => {
    // the finger moved up 200 px in 100 ms: 2 px per ms towards later lines
    expect(releaseSpeed([{ t: 0, y: 400 }, { t: 50, y: 300 }, { t: 100, y: 200 }], 100)).toBe(2);
    expect(releaseSpeed([{ t: 0, y: 200 }, { t: 100, y: 300 }], 100)).toBe(-1);
    // a finger that rested before lifting: no flick
    expect(releaseSpeed([{ t: 0, y: 400 }, { t: 10, y: 200 }], 400)).toBe(0);
    // moves far apart (a busy device): the moves within 150 ms of the last still give the speed
    expect(releaseSpeed([{ t: 0, y: 96 }, { t: 66, y: 136 }, { t: 149, y: 176 }, { t: 237, y: 216 }], 308)).toBeCloseTo(-40 / 88);
    expect(releaseSpeed([{ t: 0, y: 96 }, { t: 138, y: 136 }], 140)).toBeCloseTo(-40 / 138);
    expect(releaseSpeed([], 0)).toBe(0);
  });

  it('a flick slows down and stops', () => {
    let speed = 2;
    let px = 0;
    let frames = 0;
    while (speed !== 0 && frames < 2000) {
      const r = coast(speed, 16);
      expect(Math.abs(r.speed)).toBeLessThanOrEqual(Math.abs(speed));
      px += r.px;
      speed = r.speed;
      frames++;
    }
    expect(speed).toBe(0);
    // it coasts a good way, but not forever: a few screens at most
    expect(px).toBeGreaterThan(200);
    expect(px).toBeLessThan(1000);
    expect(frames).toBeLessThan(200);
  });

  it('a frame with no time in it moves nothing', () => {
    expect(coast(2, 0)).toEqual({ px: 0, speed: 2 });
    expect(coast(2, -5)).toEqual({ px: 0, speed: 2 });
  });
});

describe('"Rotate your phone" once per device', () => {
  const upright = { w: 390, h: 844, coarse: true, orientation: 'portrait' as const };

  it('asks while nothing is stored, never once the card was shown', () => {
    expect(rotateAsked(null)).toBe(false);
    expect(rotateAsked(ROTATE_ASKED)).toBe(true);
    expect(wantsRotate(upright, rotateAsked(null))).toBe(true);
    expect(wantsRotate(upright, rotateAsked(ROTATE_ASKED))).toBe(false);
  });

  it('a stray value or the menu\'s Ask asks once more', () => {
    for (const v of ['', 'ask', 'yes', '1', 'ASKED']) expect(rotateAsked(v)).toBe(false);
  });
});

describe('the strip\'s keys', () => {
  it('a tablet or a desktop keeps all five, unchanged', () => {
    expect([...insertKeys(false)]).toEqual(['|', '/', '-', '~', '*']);
    expect(insertKeys(false)).toBe(INSERT_KEYS);
  });

  it('a phone: the pipe, the slash and the tilde; no dash, no star', () => {
    expect([...insertKeys(true)]).toEqual(['|', '/', '~']);
    expect(insertKeys(true)).toBe(PHONE_INSERT_KEYS);
    for (const k of ['-', '*', '^C', 'Esc']) expect(insertKeys(true)).not.toContain(k);
  });
});

describe('a double tap on a quick command', () => {
  /** taps at these times (ms) on these commands; how many were sent */
  const play = (taps: [string, number][]) => {
    let prev: Tap | null = null;
    const sent: string[] = [];
    for (const [line, at] of taps) {
      const r = quickTap(prev, line, at);
      prev = r.prev;
      if (r.send) sent.push(`${line}@${at}`);
    }
    return sent;
  };

  it('a single tap only fills', () => {
    expect(play([['df -h', 1000]])).toEqual([]);
    expect(quickTap(null, 'df -h', 1000)).toEqual({ send: false, prev: { line: 'df -h', at: 1000 } });
  });

  it('the second tap of a pair sends', () => {
    expect(play([['df -h', 1000], ['df -h', 1200]])).toEqual(['df -h@1200']);
    expect(play([['df -h', 1000], ['df -h', 1000 + DOUBLE_TAP_MS]])).toEqual([`df -h@${1000 + DOUBLE_TAP_MS}`]);
  });

  it('never sends twice: a third quick tap starts a new pair, a fourth sends again', () => {
    expect(play([['df -h', 1000], ['df -h', 1150], ['df -h', 1300]])).toEqual(['df -h@1150']);
    expect(play([['df -h', 1000], ['df -h', 1150], ['df -h', 1300], ['df -h', 1450]])).toEqual(['df -h@1150', 'df -h@1450']);
  });

  it('two taps too far apart, or on two commands, send nothing', () => {
    expect(play([['df -h', 1000], ['df -h', 1001 + DOUBLE_TAP_MS]])).toEqual([]);
    expect(play([['df -h', 1000], ['du -sh /var/*', 1100]])).toEqual([]);
    // a clock that went back is no double tap
    expect(play([['df -h', 1000], ['df -h', 900]])).toEqual([]);
  });
});

describe('the menu\'s "Rotate tip" (src/game/terminal/device.ts)', () => {
  it('Ask until the card was shown; Off then; a tap toggles, and Ask shows it once more', async () => {
    const data = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, String(v)), removeItem: (k: string) => void data.delete(k) });
    try {
      const { rotateTip, toggleRotateTip } = await import('../../src/game/terminal/device');
      expect(rotateTip()).toBe('ask');
      // the terminal showed the card
      data.set(ROTATE_KEY, ROTATE_ASKED);
      expect(rotateTip()).toBe('off');
      // the reset
      expect(toggleRotateTip()).toBe('ask');
      expect(data.has(ROTATE_KEY)).toBe(false);
      // and back: never ask
      expect(toggleRotateTip()).toBe('off');
      expect(data.get(ROTATE_KEY)).toBe(ROTATE_ASKED);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('is not in the menu without a phone (a desktop, or the tests: no screen, no finger)', async () => {
    const { phoneTerminal } = await import('../../src/game/terminal/device');
    expect(phoneTerminal()).toBe(false);
  });
});
