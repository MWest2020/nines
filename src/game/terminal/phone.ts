// The terminal on a phone (release flag mobileTerminal; DESIGN.md, Terminal on a phone, landscape).
// Mark, 11 Dec 2026: "Playing Nines in the browser is awesome. On mobile, not so much. [...] scrolling
// a terminal screen is kinda difficult. I think the letters could be a bit smaller [...] detect when a
// screen is telephone size? Only accept landscape or something?"
//
// Pure rules only: no DOM, no window, so they are tested on their own (tests/game/phone.test.ts). The
// overlay (TerminalOverlay.ts) reads the screen and the pointer and asks these.

/** A phone: a coarse pointer and a screen whose short side is under this many CSS px. A tablet's short
 *  side is 600 or more (an iPad mini is 744), a desktop has a fine pointer: both keep the terminal as it is. */
export const PHONE_SHORT_SIDE = 500;

export interface ScreenShape {
  /** the screen's size in CSS px (screen.width and screen.height: the soft keyboard does not change them) */
  w: number;
  h: number;
  /** (pointer: coarse): the main pointer is a finger */
  coarse: boolean;
  /** the screen's orientation where the browser reports it (screen.orientation.type), else null */
  orientation?: 'portrait' | 'landscape' | null;
}

export function isPhone(s: ScreenShape): boolean {
  return s.coarse && Math.min(s.w, s.h) > 0 && Math.min(s.w, s.h) < PHONE_SHORT_SIDE;
}

/** Held in portrait: the orientation the browser reports, else the screen's shape. Never the page's
 *  shape, which a soft keyboard turns wide (a 360 x 780 page with the keyboard up is 360 x 300). */
export function isPortrait(s: ScreenShape): boolean {
  if (s.orientation) return s.orientation === 'portrait';
  return s.h > s.w;
}

/** The terminal asks to be turned sideways: a phone held upright, unless the card was answered already. */
export function wantsRotate(s: ScreenShape, answered: boolean): boolean {
  return !answered && isPhone(s) && isPortrait(s);
}

// ---- "Rotate your phone" once (Mark, 11 Dec 2026: "Keuze voor roteren 1 x vragen")

/** localStorage: the card was shown on this device. A device setting like nines.termFont, never in the
 *  save; the menu's "Rotate tip" turns it back (src/game/ui/HudScene.ts). */
export const ROTATE_KEY = 'nines.termRotate';
/** The stored value once the card has been shown. */
export const ROTATE_ASKED = 'asked';

/** Was the card shown on this device before? Anything but ROTATE_ASKED (nothing stored, a stray value)
 *  means not yet: the card then asks once more. */
export function rotateAsked(stored: string | null): boolean {
  return stored === ROTATE_ASKED;
}

// ---- the strip's keys

/** The keys that insert at the cursor on a tablet or a desktop (DESIGN.md, Terminal on a phone). */
export const INSERT_KEYS = ['|', '/', '-', '~', '*'] as const;
/** On a phone (Mark, 11 Dec 2026: "^C esc knoppen kunnen weg [...] dashes ook. tilde is wel handig. *
 *  ook weg"): the pipe, the slash and the tilde; Tab, the arrows and the quick commands stay. */
export const PHONE_INSERT_KEYS = ['|', '/', '~'] as const;

export function insertKeys(phone: boolean): readonly string[] {
  return phone ? PHONE_INSERT_KEYS : INSERT_KEYS;
}

// ---- a double tap on a quick command sends it ("Double tap op de voorgeschreven commando's gelijk
// versturen?")

/** Two taps on the same quick command within this many ms are a double tap. */
export const DOUBLE_TAP_MS = 400;

export interface Tap {
  /** the command tapped */
  line: string;
  /** when, in ms (performance.now()) */
  at: number;
}

/**
 * A tap on a quick command: whether it is the second of a double tap (send), and the tap to remember for
 * the next one. The second tap sends and is then forgotten, so a third tap starts a new pair: a double tap
 * sends once, never twice.
 */
export function quickTap(prev: Tap | null, line: string, now: number): { send: boolean; prev: Tap | null } {
  const send = prev !== null && prev.line === line && now - prev.at >= 0 && now - prev.at <= DOUBLE_TAP_MS;
  return { send, prev: send ? null : { line, at: now } };
}

/** The columns a phone's terminal aims for in landscape: most tool output (df, ls -l, a log line's
 *  start) fits 80. */
export const TARGET_COLS = 80;
/** The automatic size stays between these (CSS px). A− and A+ (and a pinch) go from 8 to 20. */
export const AUTO_FONT = { min: 10, max: 14 } as const;
export const FONT_RANGE = { min: 8, max: 20 } as const;

/**
 * The font size (CSS px, in half pixels) that fits TARGET_COLS columns into `width` px of output, for a
 * monospace font whose glyph is `advance` times its size wide (about 0.6). Between AUTO_FONT.min and
 * AUTO_FONT.max: a narrow screen gets fewer columns rather than unreadable letters (at 10 px a 640 px
 * landscape phone still has about 100 columns, so the floor rarely matters).
 */
export function autoFontSize(width: number, advance: number): number {
  if (!(width > 0) || !(advance > 0)) return AUTO_FONT.max;
  const fit = width / (TARGET_COLS * advance);
  return clamp(Math.floor(fit * 2) / 2, AUTO_FONT.min, AUTO_FONT.max);
}

/** The player's own size (A−, A+, a pinch), in whole px, kept in range; null (automatic) stays null. */
export function stepFont(current: number, delta: number): number {
  return clamp(Math.round(current + delta), FONT_RANGE.min, FONT_RANGE.max);
}

/** A pinch from `startDistance` to `distance` between two fingers, begun at `startSize`: the new size. */
export function pinchFont(startSize: number, startDistance: number, distance: number): number {
  if (!(startDistance > 0) || !(distance > 0)) return startSize;
  return clamp(Math.round(startSize * (distance / startDistance)), FONT_RANGE.min, FONT_RANGE.max);
}

/** A stored size (localStorage nines.termFont): a whole number in FONT_RANGE, else null (automatic). */
export function parseFontSetting(v: string | null): number | null {
  if (v === null || !/^\d{1,2}$/.test(v)) return null;
  const n = Number(v);
  return n >= FONT_RANGE.min && n <= FONT_RANGE.max ? n : null;
}

/** Is the output at its last line? (xterm's buffer: the viewport's first line and the last page's.) */
export function atBottom(viewportY: number, baseY: number): boolean {
  return viewportY >= baseY;
}

// ---- touch scrolling with momentum: a finger drags the lines, a flick keeps them going and slows down

/** Per millisecond, a flick keeps this share of its speed (about 0.95 per 16 ms frame). */
export const FRICTION = 0.997;
/** Below this speed (px per ms) a flick has stopped. */
export const MIN_SPEED = 0.02;

/** Drag distances in px become whole lines; the part of a line left over is carried to the next move. */
export function linesFor(px: number, carry: number, lineHeight: number): { lines: number; carry: number } {
  if (!(lineHeight > 0)) return { lines: 0, carry: 0 };
  const total = carry + px;
  const lines = Math.trunc(total / lineHeight);
  return { lines, carry: total - lines * lineHeight };
}

/** How far back (ms) the speed at release looks, and how long a finger may rest before lifting without
 *  losing its flick. A finger reports every 8 to 16 ms; a busy phone delivers moves later than that. */
export const FLICK_WINDOW = 150;

/** The finger's speed at release (px per ms, positive when it moved up) over its last FLICK_WINDOW ms of
 *  moving; 0 when it rested longer than that before it lifted. */
export function releaseSpeed(samples: readonly { t: number; y: number }[], now: number): number {
  const end = samples[samples.length - 1];
  if (!end || now - end.t > FLICK_WINDOW) return 0;
  const recent = samples.filter((s) => end.t - s.t <= FLICK_WINDOW);
  if (recent.length < 2) return 0;
  const a = recent[0]!;
  const b = recent[recent.length - 1]!;
  const dt = b.t - a.t;
  return dt > 0 ? (a.y - b.y) / dt : 0;
}

/** One frame of a flick: the distance moved in `dt` ms and the speed after it. */
export function coast(speed: number, dt: number): { px: number; speed: number } {
  // a frame stamped before the release (or a clock that went back) moves nothing
  if (!(dt > 0)) return { px: 0, speed };
  const next = speed * FRICTION ** dt;
  const px = ((speed + next) / 2) * dt;
  return { px, speed: Math.abs(next) < MIN_SPEED ? 0 : next };
}

function clamp(n: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, n));
}
