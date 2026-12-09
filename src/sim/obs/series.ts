// The data behind the observability simulator: series and log lines made from a scenario's
// `observability` section as functions of time, never stored samples. Time is in seconds after the
// terminal opened (negative: before it), and moves `step` seconds per command (src/sim/obs/clock.ts),
// so a test plays a query exactly as a player would. Deterministic: no clock, no randomness.
//
// A counter is the integral of its rate (exact, also through changes, incidents and a slow wobble);
// a gauge is its value; a histogram gets _bucket (one per bound and +Inf), _count and _sum, its
// observations spread so the median and the 99th percentile land where the scenario says. An
// effect (an incident while it lasts, or a replay window's) multiplies or replaces a series' rate,
// value or latency.

import type { ObsEffectSpec, ObsLabels, ObservabilitySpec, ObsSeriesSpec } from '../../content/types';
import { type Labels, parseDuration, type Series, type SeriesSource } from './promql';

/** A relative time ("-15m", "30s") in seconds; 0 for anything else. */
export function relTime(s: string | undefined, fallback = 0): number {
  if (s === undefined) return fallback;
  const neg = s.startsWith('-');
  const d = parseDuration(neg ? s.slice(1) : s);
  return d === null ? fallback : neg ? -d : d;
}

/** An effect while it lasts: from `from` (seconds) up to `to` (exclusive; Infinity while it goes on). */
export interface TimedEffect {
  from: number;
  to: number;
  effect: ObsEffectSpec;
}

/** Extra log lines while they last (an incident's logs). */
export interface TimedLog {
  from: number;
  to: number;
  labels: ObsLabels;
  every: number;
  text: string;
}

export interface Timeline {
  effects: TimedEffect[];
  logs: TimedLog[];
  /** false in a replay window: the series' `changes` (times relative to now) do not apply there */
  changes: boolean;
}

export const EMPTY_TIMELINE: Timeline = { effects: [], logs: [], changes: true };

const DEFAULT_FROM = -6 * 3600;
const WAVE = 1800;

interface Params {
  rate: number;
  value: number;
  p50: number;
  p99: number;
}

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return (h >>> 0) / 4294967296;
}

const includes = (labels: ObsLabels, want: ObsLabels | undefined): boolean => Object.entries(want ?? {}).every(([k, v]) => labels[k] === v);

/** One series of the scenario with its parameters over time. */
class Generator {
  readonly labels: ObsLabels;
  readonly from: number;
  private readonly phase: number;
  private readonly k = (2 * Math.PI) / WAVE;
  private readonly changes: { at: number; c: NonNullable<ObsSeriesSpec['changes']>[number] }[];
  private readonly effects: TimedEffect[];

  constructor(
    readonly spec: ObsSeriesSpec,
    tl: Timeline,
  ) {
    this.labels = spec.labels ?? {};
    this.from = relTime(spec.from, DEFAULT_FROM);
    this.phase = hash(`${spec.metric}${JSON.stringify(this.labels)}`) * 2 * Math.PI;
    this.changes = tl.changes ? (spec.changes ?? []).map((c) => ({ at: relTime(c.at), c })).sort((a, b) => a.at - b.at) : [];
    this.effects = tl.effects.filter((e) => e.effect.metric === spec.metric && includes(this.labels, e.effect.labels));
  }

  /** The parameters in force at time u (constant between breakpoints). */
  params(u: number): Params {
    const s = this.spec;
    const p: Params = { rate: s.rate ?? 0, value: s.value ?? 0, p50: s.p50 ?? 0.1, p99: s.p99 ?? (s.p50 ?? 0.1) * 4 };
    for (const { at, c } of this.changes) {
      if (at > u) break;
      if (c.rate !== undefined) p.rate = c.rate;
      if (c.value !== undefined) p.value = c.value;
      if (c.factor !== undefined) {
        p.rate = (s.rate ?? 0) * c.factor;
        p.value = (s.value ?? 0) * c.factor;
      }
      if (c.p50 !== undefined) p.p50 = c.p50;
      if (c.p99 !== undefined) p.p99 = c.p99;
    }
    for (const e of this.effects) {
      if (u < e.from || u >= e.to) continue;
      const x = e.effect;
      if (x.rate !== undefined) p.rate = x.rate;
      if (x.value !== undefined) p.value = x.value;
      if (x.factor !== undefined) {
        p.rate *= x.factor;
        p.value *= x.factor;
      }
      if (x.p50 !== undefined) p.p50 = x.p50;
      if (x.p99 !== undefined) p.p99 = x.p99;
    }
    if (p.p99 < p.p50) p.p99 = p.p50;
    return p;
  }

  /** The times in (a, b) where the parameters change. */
  private breaks(a: number, b: number): number[] {
    const out = new Set<number>();
    for (const { at } of this.changes) if (at > a && at < b) out.add(at);
    for (const e of this.effects) for (const x of [e.from, e.to]) if (x > a && x < b) out.add(x);
    return [...out].sort((x, y) => x - y);
  }

  /** The wave: 1 + w sin(k u + phase), and its integral. */
  wave(u: number): number {
    return 1 + (this.spec.wobble ?? 0) * Math.sin(this.k * u + this.phase);
  }
  private waveIntegral(a: number, b: number): number {
    const w = this.spec.wobble ?? 0;
    return b - a - (w / this.k) * (Math.cos(this.k * b + this.phase) - Math.cos(this.k * a + this.phase));
  }

  /** The integral from `from` to t of rate(u) * weight(params(u)). */
  integral(t: number, weight: (p: Params) => number = () => 1): number {
    if (t < this.from) return NaN;
    let total = 0;
    let a = this.from;
    for (const b of [...this.breaks(this.from, t), t]) {
      const p = this.params(a);
      total += p.rate * weight(p) * this.waveIntegral(a, b);
      a = b;
    }
    return total;
  }
}

/** Where an observation falls: the share of observations at or below x, for a median and a p99. */
export function cdf(x: number, p50: number, p99: number): number {
  if (x === Infinity) return 1;
  const pts: [number, number][] = [
    [0, 0],
    [p50, 0.5],
    [p99, 0.99],
    [p99 * 1.5, 1],
  ];
  if (x <= 0) return 0;
  for (let i = 1; i < pts.length; i++) {
    const [x0, y0] = pts[i - 1]!;
    const [x1, y1] = pts[i]!;
    if (x <= x1) return x1 === x0 ? y1 : y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);
  }
  return 1;
}

const leLabel = (b: number): string => (b === Infinity ? '+Inf' : String(b));

/** The series a scenario's metrics section makes, on a timeline; `extra`: series made elsewhere (ALERTS). */
export function seriesSource(spec: ObservabilitySpec, tl: Timeline = EMPTY_TIMELINE, extra: () => readonly Series[] = () => []): SeriesSource {
  const out: Series[] = [];
  for (const s of spec.metrics.series) {
    const g = new Generator(s, tl);
    const base: Labels = { ...g.labels };
    const from = g.from;
    if (s.type === 'counter') out.push({ labels: { __name__: s.metric, ...base }, at: (t) => g.integral(t), from });
    else if (s.type === 'gauge') out.push({ labels: { __name__: s.metric, ...base }, at: (t) => (t < g.from ? NaN : g.params(t).value * g.wave(t)), from });
    else {
      const bounds = [...(s.buckets ?? [0.05, 0.1, 0.25, 0.5, 1, 2.5, 5]), Infinity];
      for (const b of bounds) out.push({ labels: { __name__: `${s.metric}_bucket`, ...base, le: leLabel(b) }, at: (t) => g.integral(t, (p) => cdf(b, p.p50, p.p99)), from });
      out.push({ labels: { __name__: `${s.metric}_count`, ...base }, at: (t) => g.integral(t), from });
      out.push({ labels: { __name__: `${s.metric}_sum`, ...base }, at: (t) => g.integral(t, (p) => p.p50 + (p.p99 - p.p50) * 0.1), from });
    }
  }
  return { list: () => [...out, ...extra()] };
}

/** The metric names a scenario has, as queries see them (a histogram's _bucket, _count and _sum). */
export function metricNames(spec: ObservabilitySpec): string[] {
  return [...new Set(spec.metrics.series.flatMap((s) => (s.type === 'histogram' ? [`${s.metric}_bucket`, `${s.metric}_count`, `${s.metric}_sum`] : [s.metric])))].sort();
}

// ---------------------------------------------------------------- logs

export interface LogLine {
  /** seconds after the terminal opened */
  t: number;
  labels: ObsLabels;
  text: string;
}

/** Every log line between `from` and `to` (seconds, both inclusive), oldest first. */
export function logLines(spec: ObservabilitySpec, tl: Timeline, from: number, to: number): LogLine[] {
  const out: LogLine[] = [];
  for (const stream of spec.logs?.streams ?? []) {
    for (const line of stream.lines) {
      if (line.every === undefined) {
        const at = relTime(line.at);
        if (at >= from && at <= to) out.push({ t: at, labels: stream.labels, text: line.text.split('{n}').join('1') });
        continue;
      }
      const every = Math.max(1, parseDuration(line.every) ?? 60);
      const start = relTime(line.from, -3600);
      const end = Math.min(to, line.to !== undefined ? relTime(line.to) : Infinity);
      let n = Math.max(0, Math.ceil((from - start) / every));
      for (let t = start + n * every; t <= end; t = start + ++n * every) out.push({ t, labels: stream.labels, text: line.text.split('{n}').join(String(n + 1)) });
    }
  }
  for (const l of tl.logs) {
    const every = Math.max(1, l.every);
    const end = Math.min(to, l.to - 1e-9);
    let n = Math.max(0, Math.ceil((from - l.from) / every));
    for (let t = l.from + n * every; t <= end; t = l.from + ++n * every) out.push({ t, labels: l.labels, text: l.text.split('{n}').join(String(n + 1)) });
  }
  // oldest first; at the same moment, in the order the scenario lists them
  return out.map((l, i) => ({ l, i })).sort((a, b) => a.l.t - b.l.t || a.i - b.i).map((x) => x.l);
}
