// The mentor-hint Worker (docs/plans/claude-hints.md; docs/how-to/mentor-hints-worker.md): wiring only.
// The request handling is ./handler.ts, the caps ./limits.ts, the counting object ./counters.ts.

import { type Counters, type Env, handle } from './handler';
import { type CounterCall, HintCounters } from './counters';
import { anthropicCaller } from './model';
import pack from './hint-pack.json';
import type { HintPack } from '../../../tools/hints/pack';

export { HintCounters };

interface ObjectStub {
  fetch(url: string, init: RequestInit): Promise<Response>;
}
interface WorkerEnv extends Env {
  ANTHROPIC_API_KEY: string;
  HASH_SALT?: string;
  COUNTERS: { idFromName(name: string): unknown; get(id: unknown): ObjectStub };
}

// without a configured salt (wrangler secret put HASH_SALT), one per isolate: IP hashes still never
// leave the object, the caps per IP just count per isolate
// (made on the first request: a Worker may not generate random values at the top level)
let isolateSalt = '';
const fallbackSalt = (): string =>
  (isolateSalt ||= Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join(''));

async function sha256(text: string): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(d), (b) => b.toString(16).padStart(2, '0')).join('');
}

function counters(env: WorkerEnv): Counters {
  const stub = env.COUNTERS.get(env.COUNTERS.idFromName('global'));
  const call = async <T>(c: CounterCall): Promise<T> => {
    const r = await stub.fetch('https://counters/', { method: 'POST', body: JSON.stringify(c) });
    if (!r.ok) throw new Error(`counters: ${r.status}`);
    return (await r.json()) as T;
  };
  return {
    reserve: (who) => call({ op: 'reserve', ...who }),
    finish: async (day, usage, cost, outcome) => {
      await call({ op: 'finish', day, usage, cost, outcome });
    },
    totals: () => call({ op: 'totals' }),
  };
}

export default {
  async fetch(req: Request, env: WorkerEnv): Promise<Response> {
    try {
      return await handle(req, {
        env,
        pack: pack as HintPack,
        counters: counters(env),
        callModel: anthropicCaller(env.ANTHROPIC_API_KEY),
        hash: sha256,
        salt: env.HASH_SALT || fallbackSalt(),
        now: () => Date.now(),
      });
    } catch {
      // anything unexpected: the static hint, and nothing about why (with CORS for an allowed origin,
      // so the game reads a 204 and not a network error)
      const origin = req.headers.get('Origin') ?? '';
      const allowed = (env.ALLOWED_ORIGINS ?? '').split(',').map((s) => s.trim()).includes(origin) && origin !== '';
      return new Response(null, {
        status: 204,
        headers: { 'Cache-Control': 'no-store', 'X-Hint-Fallback': 'unavailable', ...(allowed ? { 'Access-Control-Allow-Origin': origin, 'Access-Control-Expose-Headers': 'X-Hint-Fallback', Vary: 'Origin' } : {}) },
      });
    }
  },
};
