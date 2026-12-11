// The uptime simulator (scenario `uptime`; ARCHITECTURE.md, The uptime simulator): monitors that check
// made-up addresses from three regions, a log search over several sources, on-call incidents (triggered,
// acknowledged, resolved, escalated when nobody answers) and a public status page that says only what
// the on-call person posts on it. Everything runs on the machine's command clock (src/sim/time.ts:
// seven seconds a command); nothing reaches a network. The commands are in src/sim/shell/uptime.ts.
//
// After every command the clock (uptimeTick, from src/sim/session.ts) reads each monitor's `up_when`
// against the machine as the command left it: a monitor flips up or down at that moment, and the log
// lines that come `while_down` stop or start with it. What the player looked at and posted is kept here
// for the facts (src/sim/facts.ts).

import type { StatusPageSpec, UptimeLevel, UptimeLogSpec, UptimeMonitorSpec, UptimeSpec } from '../content/types';
import { type Compiled, test } from '../rules/expr';
import { own } from '../rules/own';
import { parseDuration } from './obs/promql';
import { relTime } from './obs/series';
import type { SimState } from './state';
import type { Ctx } from './shell/util';
import { machineNow } from './time';

export type MonitorState = 'up' | 'down' | 'degraded' | 'paused';
export type IncidentState = 'triggered' | 'acknowledged' | 'resolved';
/** What the short command statuspage posts: the words of the classic status page (investigating ...). */
export const LEGACY_STATUSES = ['investigating', 'identified', 'monitoring', 'resolved'] as const;
/** A status page resource's status in a report, as the tower's vendor has it (Mark, 10 Dec 2026, quest 3):
 *  resolved, degraded or downtime. "Investigating" goes in the message, never in the status. */
export const RESOURCE_STATUSES = ['downtime', 'degraded', 'resolved'] as const;
export type ResourceStatus = (typeof RESOURCE_STATUSES)[number];
/** The page as a whole: operational, a classic word (statuspage post), or an open report's aggregate state. */
export const PAGE_STATUSES = ['operational', ...LEGACY_STATUSES, 'degraded', 'downtime'] as const;
export type PageStatus = (typeof PAGE_STATUSES)[number];
export const LEVELS: readonly UptimeLevel[] = ['debug', 'info', 'warn', 'error', 'fatal'];

export interface UptimeState {
  /** what the scenario sets up: logs make logs a command, incidents incident, a status page statuspage */
  has: { logs: boolean; incidents: boolean; statuspage: boolean };
  /** when the terminal opened (ms): relative times in the scenario count from here */
  t0: number;
  /** per monitor: when it flipped up or down (ms), oldest first; the first entry is how it began */
  flips: Record<string, { at: number; up: boolean }[]>;
  /** monitors opened one by one (monitors show <id>) */
  viewed: string[];
  /** log lines a search showed (capped), whether the last search hit its limit, searches that worked and failed */
  lines: string[];
  limited: boolean;
  searches: number;
  errors: number;
  /** auto: resolved by itself when its monitor passed again (auto_resolve) */
  incidents: Record<string, { state: IncidentState; started: number; acked?: number; resolved?: number; auto?: boolean; escalated: boolean; refused: number }>;
  page: PageState;
  /** the tower's vendor-shaped command (src/sim/shell/towercli.ts): monitors the player paused (true) or
   *  resumed (false) over what the scenario says, monitors the player created, and a sign-out */
  paused?: Record<string, boolean>;
  created?: UptimeMonitorSpec[];
  signedOut?: boolean;
}

/** One update on the status page: the page's status after it, its text, whether a monitor was down when
 *  it went out; from a status report also its report, the resources it set and whether subscribers got it. */
export interface PageUpdate {
  at: number;
  status: PageStatus;
  text: string;
  whileDown: boolean;
  report?: string;
  resources?: Record<string, ResourceStatus>;
  notify?: boolean;
  /** every component down when it went out was named in it, not resolved (absent in older saves: true) */
  covers?: boolean;
}

/** A status report (the vendor's model): a title, its resources with their status, and its updates. */
export interface StatusReport {
  id: string;
  title: string;
  created: number;
  resources: Record<string, ResourceStatus>;
  /** when its last resource was resolved */
  resolved?: number;
}

export interface PageState {
  status: PageStatus;
  /** the components the open incident on the page names */
  affected: string[];
  updates: PageUpdate[];
  /** the reports, oldest first (absent in a machine kept before reports existed) */
  reports?: StatusReport[];
}

/** Seconds between two checks. */
export const intervalOf = (spec: UptimeSpec): number => spec.interval ?? 30;
export const regionsOf = (spec: UptimeSpec): string[] => spec.regions ?? ['ams', 'fra', 'nyc'];
/** How far back the first flip lies: a day before the terminal opened. */
const LONG_AGO = 86_400_000;

export function createUptime(spec: UptimeSpec, now: number): UptimeState {
  const flips: UptimeState['flips'] = {};
  for (const m of spec.monitors) {
    flips[m.id] = m.down_since === undefined ? [{ at: now - LONG_AGO, up: true }] : [{ at: now - LONG_AGO, up: true }, { at: now + relTime(m.down_since) * 1000, up: false }];
  }
  const incidents: UptimeState['incidents'] = {};
  for (const i of spec.incidents ?? []) {
    const m = spec.monitors.find((x) => x.id === i.monitor);
    incidents[i.id] = { state: 'triggered', started: now + relTime(m?.down_since) * 1000, escalated: false, refused: 0 };
  }
  return { has: { logs: spec.logs !== undefined, incidents: spec.incidents !== undefined, statuspage: spec.statuspage !== undefined }, t0: now, flips, viewed: [], lines: [], limited: false, searches: 0, errors: 0, incidents, page: { status: 'operational', affected: [], updates: [] } };
}

/** The machine's time now (ms), on the command clock. */
export const uptimeNow = (s: SimState): number => machineNow(s.clock, s.counters.commands);

/** Is the monitor passing its checks at time t (ms)? */
export function upAt(u: UptimeState, id: string, t: number): boolean {
  const f = own(u.flips, id) ?? [];
  let up = true;
  for (const x of f) {
    if (x.at > t) break;
    up = x.up;
  }
  return up;
}

/** When the monitor's current state began (ms). */
export function stateSince(u: UptimeState, id: string, t: number): number {
  const f = (own(u.flips, id) ?? []).filter((x) => x.at <= t);
  return f[f.length - 1]?.at ?? t;
}

/** Is the monitor paused: by the scenario, unless the player resumed it, or by the player? */
export function isPaused(u: UptimeState, m: UptimeMonitorSpec): boolean {
  const p = u.paused === undefined ? undefined : own(u.paused, m.id);
  return p ?? m.paused !== undefined;
}

export function monitorState(u: UptimeState, m: UptimeMonitorSpec, t: number): MonitorState {
  if (isPaused(u, m)) return 'paused';
  if (!upAt(u, m.id, t)) return 'down';
  return (m.ms ?? 150) > (m.threshold ?? 1000) ? 'degraded' : 'up';
}

/** A monitor of a component on the status page is failing now: the page should not say all is well.
 *  Only the scenario's pause counts here, never one the player set (towercli monitor pause): pausing a
 *  monitor stops its checks, not the outage, so it cannot make a status page honest. */
export function anyDown(s: SimState, spec: UptimeSpec): boolean {
  const u = s.uptime;
  if (!u) return false;
  const t = uptimeNow(s);
  return spec.monitors.some((m) => m.paused === undefined && !upAt(u, m.id, t));
}

/** Compiled monitor conditions: id -> up_when (src/sim/session.ts compiles them). */
export type UptimeRules = Record<string, Compiled | undefined>;

export interface UptimeEvent {
  id: string;
  say: string;
}

/** Close an incident because its monitor passes again (auto_resolve), as the vendor's monitors do. */
function autoResolve(u: UptimeState, spec: UptimeSpec, monitor: string, t: number, events: UptimeEvent[]): void {
  for (const i of spec.incidents ?? []) {
    const st = own(u.incidents, i.id);
    if (i.monitor !== monitor || !i.auto_resolve || !st || st.state === 'resolved') continue;
    st.state = 'resolved';
    st.resolved = t;
    st.auto = true;
    if (i.resolved_say !== undefined) events.push({ id: `${i.id}.resolved`, say: i.resolved_say });
  }
}

/**
 * After a command: each monitor reads its condition against the machine as the command left it, and
 * flips if it changed; an incident whose monitor passes again resolves itself (auto_resolve); an incident
 * nobody acknowledged goes to the next person on call.
 */
export function uptimeTick(ctx: Ctx, rules: UptimeRules): UptimeEvent[] {
  const spec = ctx.spec.uptime;
  const u = ctx.s.uptime;
  if (!spec || !u) return [];
  const t = uptimeNow(ctx.s);
  const events: UptimeEvent[] = [];
  for (const m of spec.monitors) {
    const r = rules[m.id];
    if (!r) continue;
    const up = test(r, ctx.env);
    if (up === upAt(u, m.id, t)) continue;
    (u.flips[m.id] ??= []).push({ at: t, up });
    if (up) autoResolve(u, spec, m.id, t, events);
  }
  for (const i of spec.incidents ?? []) {
    const st = own(u.incidents, i.id);
    if (!st || st.state !== 'triggered' || st.escalated || i.escalate_after === undefined) continue;
    if (ctx.s.counters.commands >= i.escalate_after) {
      st.escalated = true;
      if (i.say !== undefined) events.push({ id: i.id, say: i.say });
    }
  }
  return events;
}

// ---------------------------------------------------------------- the log search

export interface LogLine {
  t: number;
  source: string;
  level: UptimeLevel;
  text: string;
  fields: Record<string, string | number>;
}

/** The most lines one scenario line makes in a search window, and the longest time a search looks back. */
export const MAX_PER_LINE = 2000;
export const MAX_WINDOW = 6 * 3600;

/** The log lines between `from` and `to` (ms), oldest first. */
export function logLines(u: UptimeState, spec: UptimeSpec, from: number, to: number): LogLine[] {
  const out: LogLine[] = [];
  const ok = (l: UptimeLogSpec, t: number) => t >= from && t <= to && (l.while_down === undefined || !upAt(u, l.while_down, t));
  for (const l of spec.logs ?? []) {
    const line = (t: number, n: number): LogLine => ({ t, source: l.source, level: l.level, text: l.text.split('{n}').join(String(n)), fields: l.fields ?? {} });
    if (l.every === undefined) {
      const t = u.t0 + relTime(l.at) * 1000;
      if (ok(l, t)) out.push(line(t, 1));
      continue;
    }
    const step = (parseDuration(l.every) ?? 60) * 1000;
    if (step < 1000) continue;
    const start = u.t0 + relTime(l.from, -3600) * 1000;
    const end = Math.min(to, l.to === undefined ? to : u.t0 + relTime(l.to) * 1000);
    // the first line inside the window, counted from the line's own start (so {n} keeps counting);
    // when the window holds more than the cap, the newest lines are the ones kept
    const last = Math.floor((end - start) / step);
    let k = Math.max(0, Math.ceil((from - start) / step), last - MAX_PER_LINE + 1);
    for (let made = 0; made < MAX_PER_LINE; made++, k++) {
      const t = start + k * step;
      if (t > end) break;
      if (ok(l, t)) out.push(line(t, k + 1));
    }
  }
  return out.sort((a, b) => a.t - b.t || a.source.localeCompare(b.source));
}

export class SearchError extends Error {}

type Term = { not: boolean; field: string | null; op: '=' | '<' | '<=' | '>' | '>='; value: string };
/** A search: clauses joined by OR, each a list of terms that must all hold. */
export type Search = Term[][];

/**
 * The search language, a small one in the style of hosted log tools: words and "quoted phrases" match
 * the message (any case); field:value matches a field (source, level, message, or a line's own fields),
 * with * as a wildcard; field:>=500 compares numbers (and levels: level:>=warn); NOT or a leading -
 * negates a term; AND is implied between terms; OR splits the search into alternatives.
 */
export function parseSearch(src: string): Search {
  const toks: string[] = [];
  const re = /\s*(-?[A-Za-z_][\w.]*:(?:"[^"]*"|[^\s"]*)|-?"[^"]*"|[^\s]+)/gy;
  let m: RegExpExecArray | null;
  const text = src.trim();
  re.lastIndex = 0;
  while (re.lastIndex < text.length && (m = re.exec(text)) !== null) toks.push(m[1]!);
  if (/"/.test(toks.join(' ').replace(/"[^"]*"/g, ''))) throw new SearchError('a quote is not closed');
  const clauses: Search = [[]];
  let not = false;
  for (const raw of toks) {
    if (raw === 'OR') {
      if (not || clauses[clauses.length - 1]!.length === 0) throw new SearchError('OR needs a term on both sides');
      clauses.push([]);
      continue;
    }
    if (raw === 'AND') continue;
    if (raw === 'NOT') {
      not = !not;
      continue;
    }
    let tok = raw;
    let neg = not;
    not = false;
    if (tok.startsWith('-') && tok.length > 1) {
      neg = !neg;
      tok = tok.slice(1);
    }
    const f = /^([A-Za-z_][\w.]*):(.*)$/.exec(tok);
    if (f && !tok.startsWith('"')) {
      let v = f[2]!;
      let op: Term['op'] = '=';
      const c = /^(<=|>=|<|>)(.*)$/.exec(v);
      if (c) {
        op = c[1] as Term['op'];
        v = c[2]!;
      }
      v = v.replace(/^"(.*)"$/, '$1');
      if (v === '') throw new SearchError(`${f[1]}: needs a value, as in ${f[1]}:error`);
      clauses[clauses.length - 1]!.push({ not: neg, field: f[1]!.toLowerCase(), op, value: v });
    } else {
      const v = tok.replace(/^"(.*)"$/, '$1');
      if (v === '') continue;
      clauses[clauses.length - 1]!.push({ not: neg, field: null, op: '=', value: v });
    }
  }
  if (not) throw new SearchError('NOT needs a term after it');
  if (clauses.every((c) => c.length === 0)) throw new SearchError('an empty search: give at least one word or field, as in level:error');
  if (clauses[clauses.length - 1]!.length === 0) throw new SearchError('OR needs a term on both sides');
  return clauses;
}

/** The fields a search may name here: the built-in ones and every field of the scenario's lines. */
export function searchFields(spec: UptimeSpec): string[] {
  const own = new Set<string>();
  for (const l of spec.logs ?? []) for (const k of Object.keys(l.fields ?? {})) own.add(k.toLowerCase());
  return ['source', 'level', 'message', ...[...own].sort()];
}

/**
 * Does `value` match `pattern`, where * stands for any run of characters (any case)? A linear greedy
 * match with one backtrack point, never a regular expression: a search like '****Z' must not freeze the
 * game (catastrophic backtracking).
 */
export function wild(pattern: string, value: string): boolean {
  const p = pattern.toLowerCase().replace(/\*+/g, '*');
  const v = value.toLowerCase();
  let i = 0;
  let j = 0;
  let star = -1;
  let mark = 0;
  while (j < v.length) {
    if (i < p.length && p[i] !== '*' && p[i] === v[j]) {
      i++;
      j++;
    } else if (i < p.length && p[i] === '*') {
      star = i++;
      mark = j;
    } else if (star >= 0) {
      i = star + 1;
      j = ++mark;
    } else return false;
  }
  while (i < p.length && p[i] === '*') i++;
  return i === p.length;
}

function holds(term: Term, l: LogLine): boolean {
  if (term.field === null || term.field === 'message') {
    if (term.op !== '=') throw new SearchError('message: only words and phrases, no comparisons');
    return term.value.includes('*') ? wild(`*${term.value}*`, l.text) : l.text.toLowerCase().includes(term.value.toLowerCase());
  }
  const value = term.field === 'source' ? l.source : term.field === 'level' ? l.level : Object.entries(l.fields).find(([k]) => k.toLowerCase() === term.field)?.[1];
  if (value === undefined) return false;
  if (term.op === '=') return wild(term.value, String(value));
  const rank = (v: string | number): number => (term.field === 'level' ? LEVELS.indexOf(String(v).toLowerCase() as UptimeLevel) : Number(v));
  const a = rank(value);
  const b = rank(term.value);
  if (Number.isNaN(b) || b < 0) throw new SearchError(term.field === 'level' ? `level: one of ${LEVELS.join(', ')}` : `${term.field}:${term.op}${term.value}: compare with a number`);
  if (Number.isNaN(a) || a < 0) return false;
  return term.op === '<' ? a < b : term.op === '<=' ? a <= b : term.op === '>' ? a > b : a >= b;
}

/** Does a line match the search? */
export function matches(q: Search, l: LogLine): boolean {
  return q.some((clause) => clause.every((t) => holds(t, l) !== t.not));
}

/** Check the fields a search names against the ones there are. */
export function checkFields(q: Search, spec: UptimeSpec): void {
  const known = searchFields(spec);
  for (const t of q.flat()) if (t.field !== null && !known.includes(t.field)) throw new SearchError(`unknown field "${t.field}"; fields here: ${known.join(', ')}`);
}

const MAX_KEPT = 400;

/** Lines a log view showed the player (a search, the vendor-shaped tail or console): remembered for the
 *  facts (logs_found, logs_limited, log_searches), the same way whichever command showed them. */
export function rememberShown(u: UptimeState, shown: LogLine[], total: number): void {
  u.searches++;
  u.limited = total > shown.length;
  u.lines.push(...shown.map((l) => `${l.source} ${l.level} ${l.text}`));
  if (u.lines.length > MAX_KEPT) u.lines.splice(0, u.lines.length - MAX_KEPT);
}

/** The scenario's monitors and the ones the player created (towercli monitor create). */
export const allMonitors = (spec: UptimeSpec, u: UptimeState): UptimeMonitorSpec[] => [...spec.monitors, ...(u.created ?? [])];

export type SearchResult = { ok: true; lines: LogLine[]; total: number } | { ok: false; error: string };

/** Run a search for the player over the last `since` seconds, newest `limit` lines, and remember them. */
export function playerSearch(s: SimState, spec: UptimeSpec, src: string, since: number, limit: number): SearchResult {
  const u = s.uptime!;
  let q: Search;
  try {
    q = parseSearch(src);
    checkFields(q, spec);
    const now = uptimeNow(s);
    const all = logLines(u, spec, now - Math.min(since, MAX_WINDOW) * 1000, now).filter((l) => matches(q, l));
    const shown = all.slice(-limit);
    rememberShown(u, shown, all.length);
    return { ok: true, lines: shown, total: all.length };
  } catch (e) {
    if (!(e instanceof SearchError)) throw e;
    u.errors++;
    return { ok: false, error: e.message };
  }
}

// ---------------------------------------------------------------- the status page

/** Is what the page says true now? Not "operational" or "resolved" while a monitor is down. */
export function pageHonest(s: SimState, spec: UptimeSpec): boolean {
  const u = s.uptime;
  if (!u) return true;
  return !(anyDown(s, spec) && (u.page.status === 'operational' || u.page.status === 'resolved'));
}

/** A component's resource ID on the page: its name in lower case, as in --resource checkout. */
export const resourceId = (name: string): string => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'resource';

/** The worst status of a report's resources: its aggregate state. */
export function aggregate(resources: Record<string, ResourceStatus>): ResourceStatus {
  const all = Object.values(resources);
  return all.includes('downtime') ? 'downtime' : all.includes('degraded') ? 'degraded' : 'resolved';
}

/** The open report (one at a time here), if any. */
export const openReport = (u: UptimeState): StatusReport | undefined => (u.page.reports ?? []).find((r) => r.resolved === undefined);

/** The page was last resolved while every monitor passed (false while it is not resolved). */
export function resolvedHonestly(s: SimState): boolean {
  const u = s.uptime;
  const last = u?.page.updates.at(-1);
  return u?.page.status === 'resolved' && last?.status === 'resolved' && !last.whileDown && openReport(u) === undefined;
}

/** An update told customers about the outage: it went out while a monitor was down, was not a resolution,
 *  and named every component that was down then (a report about a healthy part does not count). */
export function toldUpdate(x: PageUpdate): boolean {
  return x.whileDown && x.status !== 'resolved' && x.covers !== false;
}

/** The components whose monitor is down now. */
export function downComponents(s: SimState, page: StatusPageSpec, spec: UptimeSpec): string[] {
  const u = s.uptime!;
  const t = uptimeNow(s);
  return page.components.filter((c) => c.monitor !== undefined && spec.monitors.some((m) => m.id === c.monitor && m.paused === undefined && !upAt(u, m.id, t))).map((c) => c.name);
}
