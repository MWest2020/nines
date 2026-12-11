// The observability simulator's clock and memory (SimState.obs, src/sim/obs/init.ts). Metric time
// moves `step` seconds per command: after every command the clock catches up (like the chaos
// shift's, src/sim/chaos.ts), starts and ends the scenario's incidents, and evaluates the loaded
// alerting rules (inactive, pending while the condition holds for less than `for`, firing, resolved).
// Queries the player runs are remembered here for the facts (src/sim/facts.ts): the top series of
// each PromQL result, the log lines a LogQL query showed, the dashboard panels opened.
//
// alert_replay replays a rule as written on disk over a dataset of the scenario (`replay`: last
// week's incident, a normal day) and says whether it would have fired.

import type { ObsIncidentSpec, ObservabilitySpec } from '../../content/types';
import { type Compiled, test } from '../../rules/expr';
import { type SimState, writeFile } from '../state';
import type { Ctx } from '../shell/util';
import { type ObsState, serverUp, stepOf } from './init';
import { type LogQuery, LogQLError, type MetricQuery, type MetricSample, parseLogQL, runLogQuery, runMetricQuery } from './logql';
import { budget, evaluate, type Labels, narrowingMatchers, parse, parseDuration, PromQLError, RETENTION, type Series, type SeriesSource, topOf, type Value } from './promql';
import { checkRules, diskRules, type Rule } from './rules';
import { EMPTY_TIMELINE, type LogLine, logLines, relTime, seriesSource, type Timeline } from './series';

/** Compiled incident conditions: id -> when and until (src/sim/session.ts compiles them). */
export type ObsRules = Record<string, { when?: Compiled; until?: Compiled }>;

/** Metric time now: seconds after the terminal opened. */
export function obsNow(s: SimState, spec: ObservabilitySpec): number {
  return (s.obs?.tick ?? 0) * stepOf(spec);
}

/** Unix seconds at metric time 0 (the terminal opening), for timestamps and time(). */
export function obsEpoch(s: SimState): number {
  return Math.floor(s.clock.now / 1000);
}

/** The incidents as they stand: effects and log lines while each lasts. */
export function liveTimeline(spec: ObservabilitySpec, obs: ObsState): Timeline {
  const tl: Timeline = { effects: [], logs: [], changes: true };
  for (const i of spec.incidents ?? []) {
    const st = obs.incidents[i.id];
    if (st?.start === undefined) continue;
    const to = st.end ?? Infinity;
    for (const e of i.effects ?? []) tl.effects.push({ from: st.start, to, effect: e });
    for (const l of i.logs ?? []) tl.logs.push({ from: st.start, to, labels: l.labels, every: Math.max(1, parseDuration(l.every) ?? 60), text: l.text });
  }
  return tl;
}

/** The series the metrics server has now: the scenario's, ALERTS, and the loaded recording rules. */
export function liveSource(s: SimState, spec: ObservabilitySpec): SeriesSource {
  const obs = s.obs!;
  const tl = liveTimeline(spec, obs);
  const now = obsNow(s, spec);
  let recorded: Series[] | null = null;
  const base = seriesSource(spec, tl);
  const extra = (): Series[] => {
    const out: Series[] = [];
    // ALERTS{alertname, alertstate} = 1 while an alert is pending or firing, as Prometheus keeps it
    for (const [name, a] of Object.entries(obs.alerts)) {
      if (a.state !== 'pending' && a.state !== 'firing') continue;
      const rule = obs.loaded.find((r) => r.alert === name);
      const since = a.since ?? now;
      out.push({ labels: { __name__: 'ALERTS', alertname: name, alertstate: a.state, ...(rule?.labels ?? {}) }, at: (t) => (t >= since && t <= now ? 1 : NaN), from: since });
    }
    // recording rules: their series, evaluated when asked for (once per time)
    if (recorded === null) {
      recorded = [];
      for (const r of obs.loaded.filter((x) => x.record !== undefined)) {
        let ast;
        try {
          ast = parse(r.expr);
        } catch {
          continue;
        }
        const memo = new Map<number, Value>();
        const at = (t: number): Value => {
          if (!memo.has(t)) memo.set(t, evaluate(ast, base, t, obsEpoch(s)));
          return memo.get(t)!;
        };
        const first = at(now);
        if (first.type !== 'vector') continue;
        for (const sample of first.samples) {
          const want = JSON.stringify(sample.labels);
          recorded.push({
            from: now - RETENTION,
            labels: { ...sample.labels, ...r.labels, __name__: r.record! },
            at: (t) => {
              const v = at(t);
              const hit = v.type === 'vector' ? v.samples.find((x) => JSON.stringify(x.labels) === want) : undefined;
              return hit ? hit.value : NaN;
            },
          });
        }
      }
    }
    return [...out, ...recorded];
  };
  return { list: () => [...base.list(), ...extra()] };
}

/** The log lines there are between two times (seconds), oldest first. */
export function liveLogs(s: SimState, spec: ObservabilitySpec, from: number, to: number): LogLine[] {
  return logLines(spec, liveTimeline(spec, s.obs!), from, to);
}

// ---------------------------------------------------------------- queries the player runs

const MAX_QUERIES = 60;
const MAX_LINES = 400;

export type PromResult = { ok: true; value: Value } | { ok: false; error: string };

/** Run a PromQL query for the player at time t (default now), and remember what it found. */
export function playerQuery(s: SimState, spec: ObservabilitySpec, expr: string, t?: number): PromResult {
  const obs = s.obs!;
  try {
    const ast = parse(expr);
    const src = liveSource(s, spec);
    const value = evaluate(ast, src, t ?? obsNow(s, spec), obsEpoch(s));
    const top = topOf(value);
    const labels: Labels | null = top ? { ...top.labels } : null;
    obs.ok++;
    obs.last = labels;
    // only the matchers that picked values out (promql_found): instance=~"api-.+" over every instance picks none
    obs.queries.push({ top: labels, matchers: narrowingMatchers(ast, src).map((m) => [m.name, m.op, m.value]) });
    if (obs.queries.length > MAX_QUERIES) obs.queries.splice(0, obs.queries.length - MAX_QUERIES);
    return { ok: true, value };
  } catch (e) {
    if (!(e instanceof PromQLError)) throw e;
    obs.errors++;
    return { ok: false, error: e.message };
  }
}

export type LogResultFor = { ok: true; kind: 'log'; lines: (LogLine & { all: Labels })[]; limited: boolean } | { ok: true; kind: 'metric'; samples: MetricSample[] } | { ok: false; error: string };

/** Run a LogQL query for the player over the last `since` seconds, and remember the lines it showed. */
export function playerLogQuery(s: SimState, spec: ObservabilitySpec, src: string, opts: { since: number; limit: number; forward?: boolean; end?: number }): LogResultFor {
  const obs = s.obs!;
  let q: LogQuery | MetricQuery;
  try {
    q = parseLogQL(src);
  } catch (e) {
    if (!(e instanceof LogQLError)) throw e;
    return { ok: false, error: e.message };
  }
  // the window ends now, or at an end the player gave (logcli --to, gcx --to), never in the future
  const now = Math.min(opts.end ?? obsNow(s, spec), obsNow(s, spec));
  opts = { ...opts, since: Math.min(opts.since, RETENTION) };
  if (q.kind !== 'log') {
    const range = q.kind === 'range' ? q.range : 3600;
    return { ok: true, kind: 'metric', samples: runMetricQuery(q, liveLogs(s, spec, now - Math.max(range, opts.since), now), now) };
  }
  const r = runLogQuery(q, liveLogs(s, spec, now - opts.since, now), opts.limit, opts.forward);
  obs.limited = r.limited;
  for (const l of r.lines) if (!obs.lines.includes(l.text)) obs.lines.push(l.text);
  if (obs.lines.length > MAX_LINES) obs.lines.splice(0, obs.lines.length - MAX_LINES);
  return { ok: true, kind: 'log', lines: r.lines, limited: r.limited };
}

// ---------------------------------------------------------------- rules and alerts

/** Rules as the clock keeps them: plain data. */
const plain = (r: Rule) => ({ file: r.file, group: r.group, ...(r.alert !== undefined ? { alert: r.alert } : {}), ...(r.record !== undefined ? { record: r.record } : {}), expr: r.expr, for: r.for, labels: r.labels, annotations: r.annotations });

/** The metrics server stopped or (re)started: like Prometheus, it forgets which alerts were pending or firing. */
export function forgetAlerts(s: SimState): void {
  if (s.obs) s.obs.alerts = {};
}

/**
 * Load the rule files, as a (re)start or reload of the metrics server does. A file with an error
 * keeps the rules loaded before (Prometheus's "error loading rules, previous rule set restored");
 * returns the errors, empty when it loaded.
 */
export function reloadRules(s: SimState, spec: ObservabilitySpec): string[] {
  const obs = s.obs;
  if (!obs) return [];
  const d = diskRules(s.fs, spec.metrics.rules_dir);
  const errors = Object.values(d.errors).flat();
  if (errors.length > 0) return errors;
  obs.loaded = d.rules.map(plain);
  // an alert whose rule is gone is gone; a kept one keeps its state
  for (const name of Object.keys(obs.alerts)) if (!obs.loaded.some((r) => r.alert === name)) delete obs.alerts[name];
  return [];
}

/** missing, invalid (in a file promtool refuses), written (valid on disk, not loaded yet) or loaded. */
export function alertRuleState(s: SimState, spec: ObservabilitySpec, name: string): 'missing' | 'invalid' | 'written' | 'loaded' {
  const loaded = s.obs?.loaded.find((r) => r.alert === name);
  const dir = spec.metrics.rules_dir;
  const d = dir === undefined ? null : diskRules(s.fs, dir);
  const disk = d?.rules.find((r) => r.alert === name);
  // loaded: the rule Prometheus runs is the rule on disk; a valid edit since the last reload makes it
  // written again (the running rule is not the one the player just fixed)
  const same = (a: { expr: string; for: number; labels?: Record<string, string> }, b: typeof a) => a.expr === b.expr && a.for === b.for && JSON.stringify(a.labels ?? {}) === JSON.stringify(b.labels ?? {});
  if (loaded && (!disk || same(loaded, disk))) return 'loaded';
  if (dir === undefined || !d) return 'missing';
  if (disk) return 'written';
  // a file that fails to check but names the alert
  for (const f of Object.keys(d.errors)) if (new RegExp(`alert:\\s*["']?${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}["']?\\s*$`, 'm').test(s.fs[f]?.type === 'file' ? (s.fs[f].content ?? '') : '')) return 'invalid';
  return 'missing';
}

/** The rule as on disk when the files are valid there, else as loaded. */
export function ruleNamed(s: SimState, spec: ObservabilitySpec, name: string): { expr: string; for: number; labels: Record<string, string> } | null {
  const d = diskRules(s.fs, spec.metrics.rules_dir);
  const disk = d.rules.find((r) => r.alert === name);
  if (disk) return disk;
  return s.obs?.loaded.find((r) => r.alert === name) ?? null;
}

function stepAlerts(s: SimState, spec: ObservabilitySpec, t: number): void {
  const obs = s.obs!;
  const src = liveSource(s, spec);
  for (const r of obs.loaded) {
    if (r.alert === undefined) continue;
    let active = false;
    try {
      const v = evaluate(parse(r.expr), src, t, obsEpoch(s));
      active = v.type === 'vector' ? v.samples.length > 0 : v.type === 'scalar' && !Number.isNaN(v.value);
    } catch {
      active = false;
    }
    const a = (obs.alerts[r.alert] ??= { state: 'inactive', since: null, fired: null });
    if (active) {
      if (a.state === 'inactive' || a.state === 'resolved') {
        a.since = t;
        a.state = r.for === 0 ? 'firing' : 'pending';
        if (a.state === 'firing') a.fired = t;
      } else if (a.state === 'pending' && t - (a.since ?? t) >= r.for) {
        a.state = 'firing';
        a.fired = t;
      }
    } else if (a.state === 'firing') {
      a.state = 'resolved';
      a.since = null;
    } else if (a.state === 'pending') {
      a.state = 'inactive';
      a.since = null;
    }
  }
}

/** Something the clock said happened, for the terminal (an incident's `say`). */
export interface ObsEvent {
  id: string;
  say: string;
}

/**
 * The clock catches up with the commands counted: each new tick may arm, start or end incidents
 * (their conditions read the machine as the player's command left it), and evaluates the alerts.
 */
export function obsTick(ctx: Ctx, rules: ObsRules): ObsEvent[] {
  const spec = ctx.spec.observability;
  const obs = ctx.s.obs;
  if (!spec || !obs) return [];
  const step = stepOf(spec);
  const events: ObsEvent[] = [];
  while (obs.tick < ctx.s.counters.commands) {
    obs.tick++;
    const t = obs.tick * step;
    for (const i of spec.incidents ?? []) {
      const st = (obs.incidents[i.id] ??= {});
      const r = rules[i.id];
      if (st.start === undefined) {
        if (st.armed === undefined && r?.when && test(r.when, ctx.env)) st.armed = obs.tick;
        if (st.armed !== undefined && obs.tick >= st.armed + (i.after ?? 0)) {
          st.start = t;
          startIncident(ctx, i);
          if (i.say !== undefined) events.push({ id: i.id, say: i.say });
        }
      } else if (st.end === undefined && r?.until && obs.tick > 0 && test(r.until, ctx.env)) st.end = t;
    }
    // a stopped metrics server evaluates nothing (its alerts were cleared when it stopped)
    if (serverUp(ctx.s, spec, 'metrics')) stepAlerts(ctx.s, spec, t);
  }
  return events;
}

function startIncident(ctx: Ctx, i: ObsIncidentSpec): void {
  for (const [p, content] of Object.entries(i.files ?? {})) writeFile(ctx.s.fs, p, content);
}

// ---------------------------------------------------------------- replaying a rule

const REPLAYS = new WeakMap<ObservabilitySpec, Map<string, boolean>>();
/** The longest replay window (the validator refuses longer ones), and the samples one replay may read. */
export const REPLAY_MAX = 7 * 86400;
const REPLAY_SAMPLES = 3_000_000;

/** Would this rule have fired on the scenario's replay dataset `window`? Its condition must hold for `for` in a row. */
export function replays(spec: ObservabilitySpec, rule: { expr: string; for: number }, window: string): boolean {
  const w = spec.replay?.[window];
  if (!w) return false;
  const memo = REPLAYS.get(spec) ?? new Map<string, boolean>();
  REPLAYS.set(spec, memo);
  const key = `${window}\u0000${rule.for}\u0000${rule.expr}`;
  const known = memo.get(key);
  if (known !== undefined) return known;
  let ast;
  try {
    ast = parse(rule.expr);
  } catch {
    memo.set(key, false);
    return false;
  }
  const duration = Math.min(parseDuration(w.duration) ?? 3600, REPLAY_MAX);
  const tl: Timeline = { ...EMPTY_TIMELINE, changes: false, effects: (w.effects ?? []).map((e) => ({ from: relTime(e.from, 0), to: e.to !== undefined ? relTime(e.to) : Infinity, effect: e })) };
  const src = seriesSource(spec, tl);
  const step = stepOf(spec);
  let since: number | null = null;
  let fired = false;
  // one budget for the whole replay: a rule too costly to replay does not fire (and costs no more)
  const b = budget(REPLAY_SAMPLES);
  for (let t = 0; t <= duration && !fired; t += step) {
    let active = false;
    try {
      const v = evaluate(ast, src, t, 0, b);
      active = v.type === 'vector' ? v.samples.length > 0 : v.type === 'scalar' && !Number.isNaN(v.value);
    } catch {
      if (b.left < 0) break;
      active = false;
    }
    if (!active) since = null;
    else {
      since ??= t;
      if (t - since >= rule.for) fired = true;
    }
  }
  memo.set(key, fired);
  return fired;
}

/** Check a rule file's text (promtool check rules) without loading it. */
export { checkRules };
