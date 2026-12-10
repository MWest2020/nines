// The one Durable Object that counts (docs/plans/claude-hints.md, section 2): the caps' windows and the
// day's totals, in its SQLite storage (Free plan). One instance for the whole Worker, so every count is
// consistent; a handful of hints a minute is far below what one object handles.
//
// It stores keys of ./limits.ts only: hashes of player ids and of IPs (salted, the salt changes daily),
// numbers, and an expiry. Every row is deleted once it expires (two hours to 14 days).

import { type CounterStore, type Fallback, note, reserve, settle, totals, type Usage } from './limits';

/** The parts of Cloudflare's Durable Object state this uses (no @cloudflare/workers-types needed). */
interface SqlStorage {
  exec(query: string, ...bindings: unknown[]): { toArray(): Record<string, unknown>[] };
}
export interface ObjectState {
  storage: { sql: SqlStorage };
}

export function sqlStore(sql: SqlStorage): CounterStore {
  sql.exec('CREATE TABLE IF NOT EXISTS counters (key TEXT PRIMARY KEY, n REAL NOT NULL, expires INTEGER NOT NULL)');
  return {
    get: (key) => Number(sql.exec('SELECT n FROM counters WHERE key = ?', key).toArray()[0]?.['n'] ?? 0),
    add: (key, n, expires) => {
      sql.exec('INSERT INTO counters (key, n, expires) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET n = n + excluded.n, expires = max(expires, excluded.expires)', key, n, expires);
    },
    purge: (now) => {
      sql.exec('DELETE FROM counters WHERE expires < ?', now);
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
  | { op: 'finish'; usage: Usage | null; cost: number; outcome: 'hint' | Fallback }
  | { op: 'totals' };

/** Answer one call against a store (the object's, or a Map in the tests). */
export function counterCall(store: CounterStore, call: CounterCall, now: number): unknown {
  switch (call.op) {
    case 'reserve': {
      const r = reserve(store, { player: call.player, ip: call.ip }, now);
      if (!r.ok) note(store, r.reason, now);
      return r;
    }
    case 'finish':
      settle(store, call.usage, call.cost, now);
      note(store, call.outcome, now);
      return { ok: true };
    case 'totals':
      return totals(store, now);
  }
}

export class HintCounters {
  private readonly store: CounterStore;

  constructor(state: ObjectState) {
    this.store = sqlStore(state.storage.sql);
  }

  async fetch(req: Request): Promise<Response> {
    const call = (await req.json()) as CounterCall;
    return Response.json(counterCall(this.store, call, Date.now()));
  }
}
