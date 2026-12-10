// The one Durable Object that counts (docs/plans/claude-hints.md, section 2): the caps' windows and the
// day's totals, in its SQLite storage (Free plan). One instance for the whole Worker, so every count is
// consistent; a handful of hints a minute is far below what one object handles.
//
// It stores keys of ./limits.ts only: hashes of player ids and of IPs (salted, the salt changes daily),
// numbers, and an expiry. An alarm purges expired rows every hour, so a row about a player or a network
// is gone within an hour of its window's end (at most 24 hours), also while nobody asks for hints.

import { type CounterStore, dayOf, type Fallback, HOUR, note, reserve, settle, totals, type Usage } from './limits';

/** The parts of Cloudflare's Durable Object state this uses (no @cloudflare/workers-types needed). */
interface SqlStorage {
  exec(query: string, ...bindings: unknown[]): { toArray(): Record<string, unknown>[] };
}
export interface ObjectState {
  storage: { sql: SqlStorage; getAlarm(): Promise<number | null>; setAlarm(at: number): Promise<void> };
}

export function sqlStore(sql: SqlStorage): CounterStore {
  sql.exec('CREATE TABLE IF NOT EXISTS counters (key TEXT PRIMARY KEY, n REAL NOT NULL, expires INTEGER NOT NULL)');
  return {
    get: (key) => Number(sql.exec('SELECT n FROM counters WHERE key = ?', key).toArray()[0]?.['n'] ?? 0),
    add: (key, n, expires) => {
      sql.exec('INSERT INTO counters (key, n, expires) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET n = n + excluded.n, expires = max(expires, excluded.expires)', key, n, expires);
    },
    purge: (now) => {
      sql.exec('DELETE FROM counters WHERE expires <= ?', now);
    },
    scan: (prefix) =>
      Object.fromEntries(
        sql
          .exec("SELECT key, n FROM counters WHERE substr(key, 1, length(?)) = ? ORDER BY key", prefix, prefix)
          .toArray()
          .map((r) => [String(r['key']), Number(r['n'])]),
      ),
  };
}

/** What the Worker asks the object, as JSON over its fetch. */
export type CounterCall =
  | { op: 'reserve'; player: string; ip: string }
  | { op: 'finish'; day: string; usage: Usage | null; cost: number | null; outcome: 'hint' | Fallback }
  | { op: 'totals' };

/** Answer one call against a store (the object's, or a Map in the tests). */
export function counterCall(store: CounterStore, call: CounterCall, now: number): unknown {
  switch (call.op) {
    case 'reserve': {
      const r = reserve(store, { player: call.player, ip: call.ip }, now);
      if (!r.ok) note(store, dayOf(now), r.reason, now);
      return r;
    }
    case 'finish':
      settle(store, call.day, call.usage, call.cost, now);
      note(store, call.day, call.outcome, now);
      return { ok: true };
    case 'totals':
      return totals(store, now);
  }
}

export class HintCounters {
  private readonly store: CounterStore;
  private readonly state: ObjectState;

  constructor(state: ObjectState) {
    this.state = state;
    this.store = sqlStore(state.storage.sql);
  }

  async fetch(req: Request): Promise<Response> {
    const call = (await req.json()) as CounterCall;
    const answer = counterCall(this.store, call, Date.now());
    // the hourly purge, armed by the first call and re-armed by itself
    if ((await this.state.storage.getAlarm()) === null) await this.state.storage.setAlarm(Date.now() + HOUR);
    return Response.json(answer);
  }

  async alarm(): Promise<void> {
    this.store.purge(Date.now());
    // keep purging while rows are left; an empty table needs no alarm until the next hint
    if (Object.keys(this.store.scan('')).length > 0) await this.state.storage.setAlarm(Date.now() + HOUR);
  }
}
