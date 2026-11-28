// The device's clock, read when a terminal opens (Mark, 28 Nov 2026: in-game time follows the
// real now). The simulator never reads a clock itself (src/sim/time.ts); this is the one place
// that does, in the UI layer.

import type { SimClock } from '../../sim/time';

export function deviceClock(at: Date = new Date()): SimClock {
  const offset = -at.getTimezoneOffset();
  let zone = '';
  try {
    // "CET", "GMT+1" or similar; a browser without Intl falls back to the offset
    zone = new Intl.DateTimeFormat('en-GB', { timeZoneName: 'short' }).formatToParts(at).find((p) => p.type === 'timeZoneName')?.value ?? '';
  } catch {
    zone = '';
  }
  if (!/^[A-Za-z0-9+:-]{1,10}$/.test(zone)) {
    const sign = offset < 0 ? '-' : '+';
    const abs = Math.abs(offset);
    zone = offset === 0 ? 'UTC' : `${sign}${String(Math.floor(abs / 60)).padStart(2, '0')}${String(abs % 60).padStart(2, '0')}`;
  }
  return { now: at.getTime(), offset, zone };
}
