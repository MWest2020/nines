// Time on a simulated machine, relative to the player's real now (Mark, 28 Nov 2026: "time
// windows slaan alleen nergens op. het is nu 28 nov en in game is het voor de opdracht 26 nov").
//
// The UI layer reads the device's clock once, when a terminal opens, and hands it in as a
// SimClock; the simulator itself never asks for the time, so it stays pure and tests pass a fixed
// clock. From then on the machine's clock moves 7 seconds per command, as before.
//
// Content writes times relative to that now, as data: @{spec} or @{spec|format} anywhere in a
// scenario's text (files, logs, conditions, checks). A spec is one of
//   now          the moment the terminal opened
//   -2h13m       a duration before (or +30d after) now: d h m s, combined, in that order
//   -1d 03:12    a day offset and a wall-clock time on that day (03:12 or 03:12:07)
//   03:12        today at that time
// and the format is a strftime subset (%Y %y %m %d %e %H %I %M %S %p %b %B %a %A %j %z %Z %s %%, and %J for a
// Dutch month name),
// syslog's "%b %e %H:%M:%S" by default. A date that really is absolute (a CVE from 2021) is
// written @{abs:2021-12-10} and stays as it is; the validator refuses any other absolute date.

export interface SimClock {
  /** epoch milliseconds when the terminal opened */
  now: number;
  /** the machine's offset from UTC in minutes (east positive: CET is 60) */
  offset: number;
  /** the zone's abbreviation for date's %Z, e.g. "CET"; "UTC" when offset is 0 */
  zone: string;
  /** the story's day as a day offset from today (0 or -1), see storyDay(); 0 when absent */
  storyDay?: number;
}

/** For tests and the content validator: Thursday 26 November 2026, 09:00 CET, the moment the old
 *  fixed clock stood at, so migrated content reads as it did. The game passes the device's now. */
export const FIXED_CLOCK: SimClock = { now: 1_795_680_000_000, offset: 60, zone: 'CET' };

const DAY = 86_400_000;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTHS_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
/** Dutch month names, for %J ("11 juni 2027" in a Dutch player's notes). */
const MONTHS_NL = ['januari', 'februari', 'maart', 'april', 'mei', 'juni', 'juli', 'augustus', 'september', 'oktober', 'november', 'december'];
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const DAYS_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export const SYSLOG = '%b %e %H:%M:%S';

const DURATION = /^([+-])(?:(\d+)d)?(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/;
/** A relative time as content writes it (also scenario logins and file mtimes). */
export const SPEC = /^(now|[+-](\d+d)?(\d+h)?(\d+m)?(\d+s)?|\d{1,2}:\d{2}(:\d{2})?|[+-]\d+d \d{1,2}:\d{2}(:\d{2})?)$/;
const WALL = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/;

/** The epoch milliseconds a spec names, or null when it is not one. */
export function resolveSpec(clock: SimClock, spec: string): number | null {
  const s = spec.trim();
  if (s === 'now') return clock.now;
  const parts = s.split(/\s+/);
  if (parts.length === 1) {
    const d = DURATION.exec(s);
    if (d && (d[2] || d[3] || d[4] || d[5])) {
      const ms = ((Number(d[2] ?? 0) * 24 + Number(d[3] ?? 0)) * 60 + Number(d[4] ?? 0)) * 60_000 + Number(d[5] ?? 0) * 1000;
      return clock.now + (d[1] === '-' ? -ms : ms);
    }
    const w = WALL.exec(s);
    if (w) return atWall(clock, clock.storyDay ?? 0, w);
    return null;
  }
  if (parts.length === 2) {
    const d = /^([+-])(\d+)d$/.exec(parts[0]!);
    const w = WALL.exec(parts[1]!);
    if (d && w) return atWall(clock, (clock.storyDay ?? 0) + (d[1] === '-' ? -1 : 1) * Number(d[2]), w);
  }
  return null;
}

/**
 * The story's day. A wall-clock time without a day ("03:12", "the incident at 03:12") means the
 * story's day, which is today once the latest such time has passed, and yesterday before that:
 * a player at 01:00 sees last night's 03:12, not a log line from the future, and the lines of one
 * scenario keep their order. Times with an explicit day ("-1d 22:40", "+0d 23:59:59") follow it.
 */
export function storyDay(clock: SimClock, texts: Iterable<string>): SimClock {
  let latest = -1;
  for (const text of texts) {
    if (!text.includes('@{')) continue;
    for (const m of text.matchAll(TIME_TOKEN)) {
      const w = WALL.exec(m[1]!.trim());
      if (w) latest = Math.max(latest, (Number(w[1]) * 60 + Number(w[2])) * 60 + Number(w[3] ?? 0));
    }
  }
  const local = clock.now + clock.offset * 60_000;
  const secondsToday = Math.floor((local % DAY) / 1000);
  return { ...clock, storyDay: latest >= 0 && secondsToday < latest ? -1 : 0 };
}

/** The machine's clock now: the start plus 7 seconds per command (as the fake clock moved). */
export const machineNow = (clock: SimClock, commands: number): number => clock.now + commands * 7000;

function atWall(clock: SimClock, days: number, w: RegExpExecArray): number | null {
  const hh = Number(w[1]);
  const mm = Number(w[2]);
  const ss = Number(w[3] ?? 0);
  if (hh > 23 || mm > 59 || ss > 59) return null;
  // midnight of today on the machine's wall clock, in epoch ms
  const local = clock.now + clock.offset * 60_000;
  const midnight = Math.floor(local / DAY) * DAY - clock.offset * 60_000;
  return midnight + days * DAY + ((hh * 60 + mm) * 60 + ss) * 1000;
}

const pad = (n: number, w = 2, c = '0'): string => String(n).padStart(w, c);

/** The strftime codes formatTime knows; %-X drops the padding. */
const FORMAT_CODE = /%(-?)([YymdeHIMSpbBJaAjzZsFTRDhukltn%])/g;

/** The calendar fields of an epoch time, without Date (the pure core reads no clock): Howard
 *  Hinnant's days-to-civil algorithm, proleptic Gregorian, UTC. */
export function civil(epoch: number): { year: number; month: number; day: number; hour: number; minute: number; second: number; weekday: number; yearDay: number } {
  const days = Math.floor(epoch / DAY);
  const secs = Math.floor((epoch - days * DAY) / 1000);
  const z = days + 719468;
  const era = Math.floor(z / 146097);
  const doe = z - era * 146097;
  const yoe = Math.floor((doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365);
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
  const mp = Math.floor((5 * doy + 2) / 153);
  const day = doy - Math.floor((153 * mp + 2) / 5) + 1;
  const month = mp < 10 ? mp + 3 : mp - 9;
  const year = yoe + era * 400 + (month <= 2 ? 1 : 0);
  const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  const before = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334][month - 1]! + (leap && month > 2 ? 1 : 0);
  return { year, month, day, hour: Math.floor(secs / 3600), minute: Math.floor(secs / 60) % 60, second: secs % 60, weekday: (((days + 4) % 7) + 7) % 7, yearDay: before + day };
}

/** strftime, the subset logs and tools use. `utc`: print UTC instead of the machine's zone. */
export function formatTime(clock: SimClock, epoch: number, formatIn = SYSLOG, utcIn = false): string {
  // a format that starts with ! prints UTC (openssl's notAfter, HTTP's Date)
  const utc = utcIn || formatIn.startsWith('!');
  const format = formatIn.startsWith('!') ? formatIn.slice(1) : formatIn;
  const offset = utc ? 0 : clock.offset;
  const d = civil(epoch + offset * 60_000);
  const zone = utc ? 'UTC' : clock.zone;
  const sign = offset < 0 ? '-' : '+';
  const abs = Math.abs(offset);
  const field = (c: string): string => {
    switch (c) {
      case 'F': return `${d.year}-${pad(d.month)}-${pad(d.day)}`;
      case 'T': return `${pad(d.hour)}:${pad(d.minute)}:${pad(d.second)}`;
      case 'R': return `${pad(d.hour)}:${pad(d.minute)}`;
      case 'D': return `${pad(d.month)}/${pad(d.day)}/${pad(d.year % 100)}`;
      case 'h': return MONTHS[d.month - 1]!;
      case 'u': return String(d.weekday === 0 ? 7 : d.weekday);
      case 'k': return pad(d.hour, 2, ' ');
      case 'l': return pad(((d.hour + 11) % 12) + 1, 2, ' ');
      case 'n': return '\n';
      case 't': return '\t';
      case 'Y': return String(d.year);
      case 'y': return pad(d.year % 100);
      case 'm': return pad(d.month);
      case 'd': return pad(d.day);
      case 'e': return pad(d.day, 2, ' ');
      case 'H': return pad(d.hour);
      case 'I': return pad(((d.hour + 11) % 12) + 1);
      case 'M': return pad(d.minute);
      case 'S': return pad(d.second);
      case 'p': return d.hour < 12 ? 'AM' : 'PM';
      case 'b': return MONTHS[d.month - 1]!;
      case 'B': return MONTHS_LONG[d.month - 1]!;
      case 'J': return MONTHS_NL[d.month - 1]!;
      case 'a': return DAYS[d.weekday]!;
      case 'A': return DAYS_LONG[d.weekday]!;
      case 'j': return pad(d.yearDay, 3);
      case 'z': return `${sign}${pad(Math.floor(abs / 60))}${pad(abs % 60)}`;
      case 'Z': return zone;
      case 's': return String(Math.floor(epoch / 1000));
      default: return '%';
    }
  };
  // %-d, %-e, %-H...: no padding, as GNU date does
  return format.replace(FORMAT_CODE, (_m, dash: string, c: string) => (dash ? field(c).replace(/^[0 ]+(?=.)/, '') : field(c)));
}

/** Tokens in content: @{spec} or @{spec|format}; @{abs:text} is kept as written. */
export const TIME_TOKEN = /@\{([^}|]{1,40})(?:\|([^}]{1,60}))?\}/g;

export interface TokenError {
  token: string;
  why: string;
}

/** Replace every time token in a text. Unknown specs stay as written (the validator refuses them). */
export function expandTimes(text: string, clock: SimClock): string {
  if (!text.includes('@{')) return text;
  return text.replace(TIME_TOKEN, (all, spec: string, format: string | undefined) => {
    if (spec.startsWith('abs:')) return spec.slice(4);
    const t = resolveSpec(clock, spec);
    return t === null ? all : formatTime(clock, t, format ?? SYSLOG);
  });
}

/** The tokens in a text that do not resolve, for the validator. */
export function badTokens(text: string): TokenError[] {
  const out: TokenError[] = [];
  for (const m of text.matchAll(TIME_TOKEN)) {
    const spec = m[1]!;
    if (spec.startsWith('abs:')) continue;
    if (resolveSpec(FIXED_CLOCK, spec) === null) out.push({ token: m[0], why: `"${spec}" is not a time: write now, -2h13m, +30d, -1d 03:12 or 03:12` });
    const format = (m[2] ?? '').replace(/^!/, '');
    const unknown = format.replace(FORMAT_CODE, '').match(/%-?./);
    if (unknown) out.push({ token: m[0], why: `"${unknown[0]}" is not a format this game knows (src/sim/time.ts: %Y %m %d %e %H %M %S %b %B %a %F %T %z %Z...)` });
  }
  return out;
}

/** Absolute dates written outside a token: "Nov 26", "2026-11-26", "26/Nov/2026", "2026/11/26", "26 Nov 2026". */
const ABSOLUTE = new RegExp(
  [
    '\\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\\s+\\d{1,2}\\b',
    '\\b\\d{1,2}\\s+(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\\s+\\d{4}\\b',
    '\\b(19|20)\\d{2}[-/](0[1-9]|1[0-2])[-/](0[1-9]|[12]\\d|3[01])(?!\\d)',
    '\\b\\d{1,2}/(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)/\\d{4}\\b',
    '\\b(0[1-9]|[12]\\d|3[01])-(0[1-9]|1[0-2])-(19|20)\\d{2}\\b',
    // 26.11.2026, 11/26/2026, backup-20261126, 26 november 2026 (Dutch too), 26 Nov
    '\\b(0?[1-9]|[12]\\d|3[01])\\.(0?[1-9]|1[0-2])\\.(19|20)\\d{2}\\b',
    '\\b(0?[1-9]|1[0-2])/(0?[1-9]|[12]\\d|3[01])/(19|20)\\d{2}\\b',
    '[-_](19|20)\\d{2}(0[1-9]|1[0-2])(0[1-9]|[12]\\d|3[01])(?!\\d)',
    '\\b\\d{1,2}\\s+(januari|februari|maart|april|mei|juni|juli|augustus|september|oktober|november|december|january|february|march|june|july|august|october)\\s+\\d{4}\\b',
    '\\b\\d{1,2}\\s+(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\\b',
  ].join('|'),
  'i',
);

/** The first absolute date in a text once its tokens are taken out, or null. */
export function absoluteDate(text: string): string | null {
  const rest = text.replace(TIME_TOKEN, ' ');
  return ABSOLUTE.exec(rest)?.[0] ?? null;
}

/** Epoch ms of a local wall time on a calendar date (machine zone). */
export function localEpoch(clock: SimClock, year: number, month: number, day: number, h = 0, m = 0, s = 0): number {
  // days from 1970-01-01 to the date (Hinnant's days-from-civil)
  const y = month <= 2 ? year - 1 : year;
  const era = Math.floor(y / 400);
  const yoe = y - era * 400;
  const mp = (month + 9) % 12;
  const doy = Math.floor((153 * mp + 2) / 5) + day - 1;
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
  const days = era * 146097 + doe - 719468;
  return days * DAY + ((h * 60 + m) * 60 + s) * 1000 - clock.offset * 60_000;
}

/**
 * A time as journalctl --since takes it, at the machine's `now`: "today", "yesterday", "now",
 * "-1h", "2 hours ago", "30 min ago", "2026-11-26", "2026-11-26 03:00[:00]", "03:00[:00]".
 */
export function parseWhen(clock: SimClock, now: number, text: string): number | null {
  const t = text.trim().toLowerCase();
  const today = civil(now + clock.offset * 60_000);
  const midnight = localEpoch(clock, today.year, today.month, today.day);
  if (t === 'now') return now;
  if (t === 'today') return midnight;
  if (t === 'yesterday') return midnight - DAY;
  if (t === 'tomorrow') return midnight + DAY;
  const units: Record<string, number> = { s: 1, sec: 1, second: 1, seconds: 1, m: 60, min: 60, minute: 60, minutes: 60, h: 3600, hour: 3600, hours: 3600, d: 86400, day: 86400, days: 86400, w: 604800, week: 604800, weeks: 604800 };
  const ago = /^(\d+)\s*([a-z]+)\s+ago$/.exec(t) ?? /^-(\d+)\s*([a-z]+)$/.exec(t);
  if (ago && Object.hasOwn(units, ago[2]!)) return now - Number(ago[1]) * units[ago[2]!]! * 1000;
  const iso = /^(\d{4})-(\d{2})-(\d{2})(?:[ t](\d{1,2}):(\d{2})(?::(\d{2}))?)?$/.exec(t);
  if (iso) return localEpoch(clock, Number(iso[1]), Number(iso[2]), Number(iso[3]), Number(iso[4] ?? 0), Number(iso[5] ?? 0), Number(iso[6] ?? 0));
  const wall = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(t);
  if (wall) return midnight + ((Number(wall[1]) * 60 + Number(wall[2])) * 60 + Number(wall[3] ?? 0)) * 1000;
  return null;
}

/** The time at the start of a syslog line ("Nov 26 03:12:01 host ..."), in the year that puts it
 *  at or before `now` (logs have no year); null when the line has none. */
export function syslogTime(clock: SimClock, now: number, line: string): number | null {
  const m = /^([A-Z][a-z]{2}) +(\d{1,2}) (\d{2}):(\d{2}):(\d{2})/.exec(line);
  if (!m) return null;
  const month = MONTHS.indexOf(m[1]!) + 1;
  if (month === 0) return null;
  const year = civil(now + clock.offset * 60_000).year;
  const at = localEpoch(clock, year, month, Number(m[2]), Number(m[3]), Number(m[4]), Number(m[5]));
  return at > now + DAY ? localEpoch(clock, year - 1, month, Number(m[2]), Number(m[3]), Number(m[4]), Number(m[5])) : at;
}
