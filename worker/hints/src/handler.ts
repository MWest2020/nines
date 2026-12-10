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
  reserve(who: { player: string; ip: string }): Promise<{ ok: true; day: string } | { ok: false; reason: Refusal }>;
  /** settle a call reserved on `day` at its cost (null: unknown, keep the reservation) and count how it ended */
  finish(day: string, usage: Usage | null, cost: number | null, outcome: 'hint' | Fallback): Promise<void>;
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

/** What the caller learns about a fallback: off, cap, invalid or unavailable, never which cap fired or
 *  why an answer was refused (the day's totals keep the exact reason). */
export function publicReason(why: Fallback): 'off' | 'cap' | 'invalid' | 'unavailable' {
  if (why === 'off' || why === 'invalid') return why;
  return why.startsWith('cap-') ? 'cap' : 'unavailable';
}

function fallback(origin: string, why: Fallback): Response {
  return new Response(null, { status: 204, headers: { ...cors(origin), ...NO_STORE, 'X-Hint-Fallback': publicReason(why) } });
}

/** The body as text, read no further than `max` bytes (a missing or false Content-Length included); null when longer. */
async function readCapped(req: Request, max: number): Promise<string | null> {
  if (!req.body) return '';
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      await reader.cancel().catch(() => {});
      return null;
    }
    chunks.push(value);
  }
  const all = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) {
    all.set(c, at);
    at += c.byteLength;
  }
  return new TextDecoder().decode(all);
}

/** The network an address belongs to, for the per-IP caps: an IPv4 address as it is, an IPv6 address
 *  by its /64 (one household or one phone gets a whole /64, and can pick any address in it). */
export function network(ip: string): string {
  const v4 = /(\d{1,3}(?:\.\d{1,3}){3})$/.exec(ip);
  if (v4) return v4[1]!; // IPv4, also written as ::ffff:1.2.3.4
  if (!ip.includes(':')) return ip;
  const [head = '', tail = ''] = ip.toLowerCase().split('::');
  const h = head === '' ? [] : head.split(':');
  const t = tail === '' ? [] : tail.split(':');
  const groups = ip.includes('::') ? [...h, ...Array(Math.max(0, 8 - h.length - t.length)).fill('0'), ...t] : h;
  return `${groups.slice(0, 4).map((g) => g.replace(/^0+(?=.)/, '')).join(':')}::/64`;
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
  if (!Number.isFinite(declared) || declared > MAX_BODY) return fallback(origin, 'invalid');
  const raw = await readCapped(req, MAX_BODY);
  if (raw === null) return fallback(origin, 'invalid');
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

  const day = new Date(deps.now()).toISOString().slice(0, 10);
  const ip = req.headers.get('CF-Connecting-IP') ?? '';
  const who = { player: await deps.hash(`player:${id}`), ip: await deps.hash(`ip:${deps.salt}:${day}:${network(ip)}`) };
  const gate = await deps.counters.reserve(who);
  if (!gate.ok) return fallback(origin, gate.reason);

  const q: PackQuest = deps.pack.quests[request.quest]![request.lang];
  const answer = await deps.callModel(request, q);
  // without usage (a timeout, a lost connection) the API may still bill the call: the reservation stays
  const cost = answer.usage ? microDollars(answer.usage) : null;
  if (!answer.ok) {
    await deps.counters.finish(gate.day, answer.usage, cost, answer.why);
    return fallback(origin, answer.why);
  }
  const checked = checkHint(answer.text, request.level, q.forbid);
  if (!checked.ok) {
    await deps.counters.finish(gate.day, answer.usage, cost, 'check');
    return fallback(origin, 'check');
  }
  await deps.counters.finish(gate.day, answer.usage, cost, 'hint');
  return Response.json({ hint: checked.hint }, { headers: { ...cors(origin), ...NO_STORE } });
}
