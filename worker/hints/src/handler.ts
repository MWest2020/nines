// POST /v1/hint (docs/plans/claude-hints.md, sections 2 to 6): one mentor hint for a stuck player, or a
// 204 that tells the game to show its static hint. Every way this can go wrong ends in that 204: the
// kill switch, a cap, an API error or timeout, an answer that fails the check. Nothing of the request
// or the answer is stored or logged; the counters (./limits.ts) hold hashes and numbers only.
//
// The request: {quest, lang, level, hint, lines, id}. `id` is the player's random id (128 bits, made at
// opt-in), used only for the per-player caps and stored only as a hash. The Worker holds the quest's
// text itself (the hint pack), so the endpoint is no general-purpose model.

import { redactLines } from '../../../src/core/redact';
import type { HintPack, PackQuest } from '../../../tools/hints/pack';
import { checkHint } from './check';
import { microDollars } from './cost';
import type { Fallback, Refusal, Usage } from './limits';
import type { CallModel } from './model';
import type { HintRequest } from './prompt';

export const PATH = '/v1/hint';
export const STATS_PATH = '/v1/hint/stats';
export const MAX_BODY = 8 * 1024;
export const MAX_LINES = 40;
export const MAX_LINE = 200;
export const MAX_LEVEL = 9;

export interface Env {
  /** the kill switch: anything but "on" answers 204 to every hint (wrangler.toml, or the dashboard) */
  CLAUDE_HINTS?: string;
  /** the origins that may ask, comma-separated (the preview's; production's only on Mark's word) */
  ALLOWED_ORIGINS?: string;
  /** a bearer token for GET /v1/hint/stats; without it the totals are not served */
  STATS_TOKEN?: string;
}

export interface Counters {
  reserve(who: { player: string; ip: string }): Promise<{ ok: true } | { ok: false; reason: Refusal }>;
  /** settle a reserved call at its cost and count how it ended */
  finish(usage: Usage | null, cost: number, outcome: 'hint' | Fallback): Promise<void>;
  totals(): Promise<Record<string, Record<string, number>>>;
}

export interface Deps {
  env: Env;
  pack: HintPack;
  counters: Counters;
  callModel: CallModel;
  /** SHA-256, hex: the player id and the IP are stored only as hashes */
  hash(text: string): Promise<string>;
  /** a secret salt for IP hashes; with the UTC day it changes daily */
  salt: string;
  now(): number;
}

const allowedOrigins = (env: Env): string[] => (env.ALLOWED_ORIGINS ?? '').split(',').map((s) => s.trim()).filter((s) => s !== '');

function cors(origin: string): Record<string, string> {
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Expose-Headers': 'X-Hint-Fallback',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

const NO_STORE = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };

function fallback(origin: string, why: Fallback | 'not-allowed'): Response {
  return new Response(null, { status: 204, headers: { ...cors(origin), ...NO_STORE, 'X-Hint-Fallback': why } });
}

/** The request body, checked field by field; null when anything is off. */
export function parseRequest(body: unknown, pack: HintPack): (HintRequest & { id: string }) | null {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) return null;
  const b = body as Record<string, unknown>;
  const keys = Object.keys(b).sort().join(',');
  if (keys !== 'hint,id,lang,level,lines,quest') return null;
  const { quest, lang, level, hint, lines, id } = b;
  if (typeof quest !== 'string' || !/^[a-z0-9-]{1,48}$/.test(quest) || !Object.hasOwn(pack.quests, quest)) return null;
  if (lang !== 'en' && lang !== 'nl') return null;
  if (typeof level !== 'number' || !Number.isInteger(level) || level < 1 || level > MAX_LEVEL) return null;
  const q = pack.quests[quest]![lang];
  if (typeof hint !== 'string' || !Object.hasOwn(q.hints, hint)) return null;
  if (!Array.isArray(lines) || lines.length > MAX_LINES || !lines.every((l) => typeof l === 'string' && l.length <= MAX_LINE)) return null;
  if (typeof id !== 'string' || !/^[0-9a-f]{32}$/.test(id)) return null;
  return { quest, lang, level, hint, lines: lines as string[], id };
}

/** Constant-time string comparison, for the stats token. */
function sameText(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

export async function handle(req: Request, deps: Deps): Promise<Response> {
  const url = new URL(req.url);
  const { env } = deps;

  // the day's totals, for Mark and the agents: counts, tokens and cost, nothing personal
  if (url.pathname === STATS_PATH) {
    const token = env.STATS_TOKEN ?? '';
    const given = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
    if (req.method !== 'GET' || token === '' || !sameText(given, token)) return new Response('Not found', { status: 404, headers: NO_STORE });
    return Response.json(await deps.counters.totals(), { headers: NO_STORE });
  }
  if (url.pathname !== PATH) return new Response('Not found', { status: 404, headers: NO_STORE });

  // only the game's own pages may ask (a browser sends Origin on every cross-origin request)
  const origin = req.headers.get('Origin') ?? '';
  if (!allowedOrigins(env).includes(origin)) return new Response('Forbidden', { status: 403, headers: NO_STORE });
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: { ...cors(origin), ...NO_STORE } });
  if (req.method !== 'POST') return new Response('Method not allowed', { status: 405, headers: { ...cors(origin), ...NO_STORE, Allow: 'POST, OPTIONS' } });

  // the kill switch, before anything is read or counted
  if ((env.CLAUDE_HINTS ?? 'off') !== 'on') return fallback(origin, 'off');

  if (!(req.headers.get('Content-Type') ?? '').toLowerCase().startsWith('application/json')) return fallback(origin, 'invalid');
  const declared = Number(req.headers.get('Content-Length') ?? '0');
  if (declared > MAX_BODY) return fallback(origin, 'invalid');
  const raw = await req.text();
  if (new TextEncoder().encode(raw).length > MAX_BODY) return fallback(origin, 'invalid');
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return fallback(origin, 'invalid');
  }
  const parsed = parseRequest(body, deps.pack);
  if (!parsed) return fallback(origin, 'invalid');
  const { id, ...request } = parsed;
  // the stripper again: a client that skipped it still sends nothing secret onwards
  request.lines = redactLines(request.lines);

  const now = deps.now();
  const day = new Date(now).toISOString().slice(0, 10);
  const ip = req.headers.get('CF-Connecting-IP') ?? '';
  const who = { player: await deps.hash(`player:${id}`), ip: await deps.hash(`ip:${deps.salt}:${day}:${ip}`) };
  const gate = await deps.counters.reserve(who);
  if (!gate.ok) return fallback(origin, gate.reason);

  const q: PackQuest = deps.pack.quests[request.quest]![request.lang];
  const answer = await deps.callModel(request, q);
  const cost = answer.usage ? microDollars(answer.usage) : 0;
  if (!answer.ok) {
    await deps.counters.finish(answer.usage, cost, answer.why);
    return fallback(origin, answer.why);
  }
  const checked = checkHint(answer.text, request.level);
  if (!checked.ok) {
    await deps.counters.finish(answer.usage, cost, 'check');
    return fallback(origin, 'check');
  }
  await deps.counters.finish(answer.usage, cost, 'hint');
  return Response.json({ hint: checked.hint }, { headers: { ...cors(origin), ...NO_STORE } });
}
