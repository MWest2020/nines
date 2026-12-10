// The Worker's caps (docs/plans/claude-hints.md, section 4) and the day's totals, over a small
// key-value store of counters. The Durable Object (./counters.ts) keeps the store in SQLite; the tests
// use a Map. Every key expires: hour windows after two hours, day windows after 25 hours, the day's
// totals after 14 days. Nothing else is kept: no request body, no answer, no IP address.

/** Mark's caps (10 Dec 2026, issue #114). Each refusal is a 204: the player gets the static hint. */
export const LIMITS = {
  playerPerHour: 10,
  playerPerDay: 30,
  ipPerHour: 60,
  /** the global ceiling, in millionths of a dollar: $1 a day */
  microDollarsPerDay: 1_000_000,
  /** what a call is reserved at before it runs (the worst case is about $0.0005: 2,000 tokens
   *  uncached in, 200 out); settled to the real cost afterwards, so the cap holds under concurrency */
  reserveMicroDollars: 1_000,
} as const;

export type Refusal = 'cap-player-hour' | 'cap-player-day' | 'cap-ip-hour' | 'cap-global-day';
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

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const hourOf = (now: number): number => Math.floor(now / HOUR);
/** the UTC day, as 2026-12-10 */
export const dayOf = (now: number): string => new Date(now).toISOString().slice(0, 10);

/** Check every cap and, when all pass, count the call and reserve its worst-case cost. */
export function reserve(store: CounterStore, who: { player: string; ip: string }, now: number): { ok: true } | { ok: false; reason: Refusal } {
  store.purge(now);
  const h = hourOf(now);
  const d = dayOf(now);
  const keys = {
    playerHour: `p:h:${who.player}:${h}`,
    playerDay: `p:d:${who.player}:${d}`,
    ipHour: `i:h:${who.ip}:${h}`,
    spend: `g:usd:${d}`,
  };
  if (store.get(keys.spend) + LIMITS.reserveMicroDollars > LIMITS.microDollarsPerDay) return { ok: false, reason: 'cap-global-day' };
  if (store.get(keys.playerHour) >= LIMITS.playerPerHour) return { ok: false, reason: 'cap-player-hour' };
  if (store.get(keys.playerDay) >= LIMITS.playerPerDay) return { ok: false, reason: 'cap-player-day' };
  if (store.get(keys.ipHour) >= LIMITS.ipPerHour) return { ok: false, reason: 'cap-ip-hour' };
  store.add(keys.playerHour, 1, (h + 2) * HOUR);
  store.add(keys.playerDay, 1, now + 25 * HOUR);
  store.add(keys.ipHour, 1, (h + 2) * HOUR);
  store.add(keys.spend, LIMITS.reserveMicroDollars, now + 25 * HOUR);
  return { ok: true };
}

export interface Usage {
  input: number;
  cacheWrite: number;
  cacheRead: number;
  output: number;
}

/** Settle a reserved call at its real cost (0 when the call failed before the API counted anything). */
export function settle(store: CounterStore, usage: Usage | null, cost: number, now: number): void {
  const d = dayOf(now);
  const keep = now + 14 * DAY;
  store.add(`g:usd:${d}`, cost - LIMITS.reserveMicroDollars, now + 25 * HOUR);
  store.add(`s:${d}:usd`, cost, keep);
  if (usage) {
    store.add(`s:${d}:tok:input`, usage.input, keep);
    store.add(`s:${d}:tok:cache_write`, usage.cacheWrite, keep);
    store.add(`s:${d}:tok:cache_read`, usage.cacheRead, keep);
    store.add(`s:${d}:tok:output`, usage.output, keep);
  }
}

/** Count a hint served, or a fallback and its reason, in the day's totals. */
export function note(store: CounterStore, outcome: 'hint' | Fallback, now: number): void {
  store.add(`s:${dayOf(now)}:${outcome === 'hint' ? 'hints' : `fallback:${outcome}`}`, 1, now + 14 * DAY);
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
      for (const [k, e] of m) if (e.expires < now) m.delete(k);
    },
    scan: (prefix) => Object.fromEntries([...m].filter(([k]) => k.startsWith(prefix)).map(([k, e]) => [k, e.n])),
  };
}
