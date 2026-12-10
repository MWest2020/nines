// The Worker's caps (docs/plans/claude-hints.md, section 4) and the day's totals, over a small
// key-value store of counters. The Durable Object (./counters.ts) keeps the store in SQLite and purges
// it every hour (an alarm, also while no hints are asked); the tests use a Map. Every key expires: an
// hour window when its hour ends, a day window when its UTC day ends (so nothing about a player or a
// network lives longer than 24 hours), the day's totals after 14 days. Nothing else is kept: no request
// body, no answer, no IP address.

/** Mark's caps (10 Dec 2026, issue #114). Each refusal is a 204: the player gets the static hint. */
export const LIMITS = {
  playerPerHour: 10,
  playerPerDay: 30,
  ipPerHour: 60,
  /** a network (an IPv4 address, an IPv6 /64) over a whole day: a classroom asks a few hundred at most */
  ipPerDay: 300,
  /** the global ceiling, in millionths of a dollar: $1 a day */
  microDollarsPerDay: 1_000_000,
  /** what a call is reserved at before it runs: above the worst case (8 KB of input uncached, a cache
   *  write of the prefix, 200 tokens out: about $0.0012). Settled to the real cost afterwards; a call
   *  whose cost is unknown (a timeout: the API may still bill it) keeps the reservation, so the cap holds */
  reserveMicroDollars: 2_000,
} as const;

export type Refusal = 'cap-player-hour' | 'cap-player-day' | 'cap-ip-hour' | 'cap-ip-day' | 'cap-global-day';
/** Why a hint fell back to the static text, for the day's totals. */
export type Fallback = Refusal | 'off' | 'invalid' | 'error' | 'timeout' | 'check';

export interface CounterStore {
  get(key: string): number;
  add(key: string, n: number, expiresAt: number): void;
  /** drop every key that expired before `now` */
  purge(now: number): void;
  /** every key with this prefix and its value */
  scan(prefix: string): Record<string, number>;
}

export const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const hourOf = (now: number): number => Math.floor(now / HOUR);
/** the UTC day, as 2026-12-10 */
export const dayOf = (now: number): string => new Date(now).toISOString().slice(0, 10);
/** the end of the UTC day `now` is in */
const endOfDay = (now: number): number => (Math.floor(now / DAY) + 1) * DAY;

/** Check every cap and, when all pass, count the call and reserve its worst-case cost. The day the
 *  reservation was made on goes back to finish(), so a call across midnight settles on its own day. */
export function reserve(store: CounterStore, who: { player: string; ip: string }, now: number): { ok: true; day: string } | { ok: false; reason: Refusal } {
  store.purge(now);
  const h = hourOf(now);
  const d = dayOf(now);
  const keys = {
    playerHour: `p:h:${who.player}:${h}`,
    playerDay: `p:d:${who.player}:${d}`,
    ipHour: `i:h:${who.ip}:${h}`,
    ipDay: `i:d:${who.ip}:${d}`,
    spend: `g:usd:${d}`,
  };
  if (store.get(keys.spend) + LIMITS.reserveMicroDollars > LIMITS.microDollarsPerDay) return { ok: false, reason: 'cap-global-day' };
  if (store.get(keys.playerHour) >= LIMITS.playerPerHour) return { ok: false, reason: 'cap-player-hour' };
  if (store.get(keys.playerDay) >= LIMITS.playerPerDay) return { ok: false, reason: 'cap-player-day' };
  if (store.get(keys.ipHour) >= LIMITS.ipPerHour) return { ok: false, reason: 'cap-ip-hour' };
  if (store.get(keys.ipDay) >= LIMITS.ipPerDay) return { ok: false, reason: 'cap-ip-day' };
  const hourEnds = (h + 1) * HOUR;
  store.add(keys.playerHour, 1, hourEnds);
  store.add(keys.playerDay, 1, endOfDay(now));
  store.add(keys.ipHour, 1, hourEnds);
  store.add(keys.ipDay, 1, endOfDay(now));
  store.add(keys.spend, LIMITS.reserveMicroDollars, endOfDay(now));
  return { ok: true, day: d };
}

export interface Usage {
  input: number;
  cacheWrite: number;
  cacheRead: number;
  output: number;
}

/** Settle a reserved call: at its real cost when the API said what it was, else at the reservation. */
export function settle(store: CounterStore, day: string, usage: Usage | null, cost: number | null, now: number): void {
  const keep = now + 14 * DAY;
  const real = cost === null || !Number.isFinite(cost) || cost < 0 ? LIMITS.reserveMicroDollars : cost;
  store.add(`g:usd:${day}`, real - LIMITS.reserveMicroDollars, endOfDay(now));
  store.add(`s:${day}:usd`, real, keep);
  if (usage) {
    store.add(`s:${day}:tok:input`, usage.input, keep);
    store.add(`s:${day}:tok:cache_write`, usage.cacheWrite, keep);
    store.add(`s:${day}:tok:cache_read`, usage.cacheRead, keep);
    store.add(`s:${day}:tok:output`, usage.output, keep);
  }
}

/** Count a hint served, or a fallback and its reason, in the day's totals. */
export function note(store: CounterStore, day: string, outcome: 'hint' | Fallback, now: number): void {
  store.add(`s:${day}:${outcome === 'hint' ? 'hints' : `fallback:${outcome}`}`, 1, now + 14 * DAY);
}

/** The day's totals (no personal data: counts, tokens and millionths of a dollar). */
export function totals(store: CounterStore, now: number): Record<string, Record<string, number>> {
  store.purge(now);
  const out: Record<string, Record<string, number>> = {};
  for (const [k, v] of Object.entries(store.scan('s:'))) {
    const [, day, ...rest] = k.split(':');
    (out[day!] ??= {})[rest.join(':')] = v;
  }
  return out;
}

/** An in-memory store, for the tests and for the eval. */
export function memoryStore(): CounterStore {
  const m = new Map<string, { n: number; expires: number }>();
  return {
    get: (k) => m.get(k)?.n ?? 0,
    add: (k, n, expires) => {
      const e = m.get(k);
      m.set(k, { n: (e?.n ?? 0) + n, expires: Math.max(e?.expires ?? 0, expires) });
    },
    purge: (now) => {
      for (const [k, e] of m) if (e.expires <= now) m.delete(k);
    },
    scan: (prefix) => Object.fromEntries([...m].filter(([k]) => k.startsWith(prefix)).map(([k, e]) => [k, e.n])),
  };
}
