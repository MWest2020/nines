// The device side of the terminal on a phone (release flag mobileTerminal; the rules are in ./phone.ts):
// the screen as the rules see it, and the menu's "Rotate tip" setting, kept under its own localStorage
// key like nines.controls.

import { MOBILE_TERMINAL } from '../../core/flags';
import { browserStorage } from '../storage';
import { isPhone, ROTATE_ASKED, ROTATE_KEY, rotateAsked, type ScreenShape } from './phone';

/** The screen as the phone rules see it: its size and orientation, which a soft keyboard does not change,
 *  and whether the main pointer is a finger. */
export function screenShape(): ScreenShape {
  // through globalThis: this module is also compiled for the tests, without the DOM's types
  const g = globalThis as { matchMedia?: (q: string) => { matches: boolean }; screen?: { width: number; height: number; orientation?: { type?: string } } };
  const mm = (q: string) => (typeof g.matchMedia === 'function' ? g.matchMedia(q).matches : false);
  const scr = g.screen;
  const type = scr?.orientation?.type;
  // without screen.orientation (older iOS), the media query: iOS shrinks only the visual viewport for the
  // keyboard, so the page keeps its shape there
  const orientation = type ? (type.startsWith('portrait') ? 'portrait' : 'landscape') : mm('(orientation: portrait)') ? 'portrait' : 'landscape';
  return { w: scr?.width ?? 0, h: scr?.height ?? 0, coarse: mm('(pointer: coarse)'), orientation };
}

/** Does this build and this device have the phone's terminal (and so the menu's "Rotate tip")? */
export function phoneTerminal(): boolean {
  return MOBILE_TERMINAL && isPhone(screenShape());
}

/** The menu's "Rotate tip": 'ask' while the card has not been shown on this device, else 'off'. */
export function rotateTip(): 'ask' | 'off' {
  return rotateAsked(browserStorage().getItem(ROTATE_KEY)) ? 'off' : 'ask';
}

/** The menu row: 'off' asks once more next time (the reset), 'ask' never asks. Returns the new value. */
export function toggleRotateTip(): 'ask' | 'off' {
  const store = browserStorage();
  try {
    // anything but ROTATE_ASKED asks once more (phone.ts, rotateAsked)
    store.setItem(ROTATE_KEY, rotateTip() === 'off' ? 'ask' : ROTATE_ASKED);
  } catch {
    // storage refused: the card behaves as before for this page
  }
  return rotateTip();
}
