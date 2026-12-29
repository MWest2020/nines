// Counting a web unlock code once per browser (release flag codeActivation, src/core/flags.ts; issue #50).
// Pure: what to ask and what an answer does; the request itself is src/game/unlock-activate.ts, the
// device's storage src/game/activation.ts.
//
// Offline first. A code unlocks at once, offline (core/unlock.ts), whatever the server says later. Then one
// request: the code and a random device number. Per code id, this device remembers:
//   (nothing)   never asked: ask (at start too, so a code that came with Transfer progress is counted once)
//   activated   the server said ok: never ask again for this code on this device
//   pending     the first ask got no answer that counts (no network, a time-out, 5xx, the server off):
//               the code stays, and one more ask at a later start
//   retried     that second ask got no answer either: never ask again; the code stays
// Only an explicit "limit" (too many devices) or "revoked" takes the code out of the save. A player who never
// comes online, or blocks the server, keeps the unlock: web-honour level, by design.

import { parseCode, type ParsedCode } from './unlock';

/** The device's random number: 128 bits, 32 hex characters, next to the save (never in it). */
export const DEVICE_KEY = 'nines.device';
/** Per code id: what this device knows ({ "<code id>": "activated" | "pending" | "retried" }). */
export const STATES_KEY = 'nines.activation';
/** How long the one request may take before it counts as no answer. */
export const TIMEOUT_MS = 5000;

export type ActivationState = 'activated' | 'pending' | 'retried';
/** What the server's reply means here: only ok, limit and revoked are answers; everything else is none. */
export type Answer = 'ok' | 'limit' | 'revoked' | 'none';

const STATES: readonly string[] = ['activated', 'pending', 'retried'];

export const isDeviceId = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f]{32}$/.test(v);

/** The reply's status and parsed body as an answer: `{"status":"ok"}` with 200, `{"error":"limit"}` with
 *  409, `{"error":"revoked"}` with 410 (or 403, the issuer's older shape); anything else is no answer. */
export function answerOf(status: number, body: unknown): Answer {
  const b = typeof body === 'object' && body !== null ? (body as Record<string, unknown>) : {};
  if (status === 200 && b['status'] === 'ok') return 'ok';
  if (status === 409 && b['error'] === 'limit') return 'limit';
  if ((status === 410 || status === 403) && b['error'] === 'revoked') return 'revoked';
  return 'none';
}

/**
 * Should this device ask now? When the player just entered (or opened) the code: unless this device already
 * counted it. At start: only a code never asked about, or the one more try of a pending one.
 */
export function shouldAsk(prev: ActivationState | undefined, entered: boolean): boolean {
  if (prev === 'activated') return false;
  return entered || prev === undefined || prev === 'pending';
}

/** What an answer does: a state to remember, or 'drop' (take the code out of the save). */
export function afterAnswer(prev: ActivationState | undefined, answer: Answer): ActivationState | 'drop' {
  if (answer === 'ok') return 'activated';
  if (answer === 'limit' || answer === 'revoked') return 'drop';
  return prev === 'pending' || prev === 'retried' ? 'retried' : 'pending';
}

/** The stored states, as read from storage: anything malformed is left out (and so asked about again). */
export function parseStates(raw: string | null): Record<string, ActivationState> {
  if (raw === null || raw.length > 20000) return {};
  let v: unknown;
  try {
    v = JSON.parse(raw);
  } catch {
    return {};
  }
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return {};
  const out: Record<string, ActivationState> = {};
  for (const [k, s] of Object.entries(v)) if (/^[0-9a-f]{20}$/.test(k) && typeof s === 'string' && STATES.includes(s)) out[k] = s as ActivationState;
  return out;
}

/** The locale key a dropped code shows. */
export const dropMessage = (answer: Answer): string => (answer === 'limit' ? 'ui.paygate.code_limit' : 'ui.paygate.code_revoked');

/**
 * The code in the save that this device may count at our issuer, parsed: only Nines' own NINES1 code. A Bazibo
 * code (release flag baziboCode) is checked offline only and never sent, so the flag adds no request; 'play',
 * 'appstore', null or anything else is not counted either.
 */
export function countableCode(unlock: string | null, bazibo?: boolean): (ParsedCode & { family: 'nines' }) | null {
  if (unlock === null) return null;
  const p = parseCode(unlock, bazibo);
  if (!p.ok || p.code !== unlock || p.family !== 'nines') return null;
  return p as ParsedCode & { family: 'nines' };
}
