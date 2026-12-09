// A subset of LogQL over the simulated log streams (src/sim/obs/series.ts logLines): a stream
// selector {app="checkout", env=~"prod|staging"}, line filters |= != |~ !~ (chained), the parsers
// | logfmt and | json, label filters after them (| level="error", | status >= 500), and the metric
// queries count_over_time(...[5m]) and rate(...[5m]), summed or counted by labels, and topk. A log
// query answers newest first, up to a limit (logcli's 30 by default), and says whether it hit it.
// Errors read like the real ones: "parse error at line 1, col 5: syntax error: ...".

import type { ObsLabels } from '../../content/types';
import { safeRegExp } from '../regex';
import { parseDuration } from './promql';
import type { LogLine } from './series';

export class LogQLError extends Error {}

type Op = '=' | '!=' | '=~' | '!~' | '>' | '>=' | '<' | '<=' | '==';
interface LabelMatch {
  name: string;
  op: Op;
  value: string;
  num?: number;
}
type Stage = { kind: 'line'; op: '|=' | '!=' | '|~' | '!~'; value: string } | { kind: 'parser'; name: 'logfmt' | 'json' } | { kind: 'label'; m: LabelMatch };
export interface LogQuery {
  kind: 'log';
  selector: LabelMatch[];
  stages: Stage[];
}
export type MetricQuery =
  | { kind: 'range'; func: 'count_over_time' | 'rate'; query: LogQuery; range: number }
  | { kind: 'agg'; op: 'sum' | 'count' | 'avg' | 'min' | 'max' | 'topk' | 'bottomk'; param?: number; expr: MetricQuery; by: string[] | null; without: string[] | null };
export type Query = LogQuery | MetricQuery;

type Tok = { t: 'STRING' | 'IDENTIFIER' | 'NUMBER' | 'DURATION' | 'OP' | 'EOF'; v: string; col: number };

const OPS = ['|=', '|~', '!=', '!~', '=~', '==', '>=', '<=', '=', '>', '<', '|', '{', '}', '(', ')', '[', ']', ','];
const TOKEN_NAMES: Record<string, string> = { '{': 'OPEN_BRACE', '}': 'CLOSE_BRACE', '(': 'OPEN_PARENTHESIS', ')': 'CLOSE_PARENTHESIS', '[': 'OPEN_BRACKET', ']': 'CLOSE_BRACKET', ',': 'COMMA', '|': 'PIPE', '|=': 'PIPE_EXACT', '|~': 'PIPE_MATCH', '!=': 'NEQ', '!~': 'NRE', '=~': 'RE', '=': 'EQ', '==': 'CMP_EQ', '>': 'GT', '>=': 'GTE', '<': 'LT', '<=': 'LTE' };
const RANGE_FUNCS = new Set(['count_over_time', 'rate']);
const AGGS = new Set(['sum', 'count', 'avg', 'min', 'max', 'topk', 'bottomk']);

/** An RE2 pattern as a JavaScript one: a leading (?i) is the i flag. */
export function re2(src: string, anchored = false): RegExp | null {
  const i = src.startsWith('(?i)');
  const body = i ? src.slice(4) : src;
  return safeRegExp(anchored ? `^(?:${body})$` : body, i ? 'i' : '');
}

function fail(col: number, msg: string): never {
  throw new LogQLError(`parse error at line 1, col ${col}: ${msg}`);
}

function lex(src: string): Tok[] {
  const out: Tok[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i]!;
    if (/\s/.test(c)) {
      i++;
      continue;
    }
    const col = i + 1;
    if (c === '"' || c === '`') {
      let j = i + 1;
      let v = '';
      while (j < src.length && src[j] !== c) {
        if (c === '"' && src[j] === '\\' && j + 1 < src.length) {
          // Go's escapes, as LogQL reads a string; "\d" must be written "\\d" (or in backticks)
          const known: Record<string, string> = { a: '\x07', b: '\b', f: '\f', n: '\n', r: '\r', t: '\t', v: '\v', '\\': '\\', '"': '"' };
          const e = known[src[j + 1]!];
          if (e === undefined) fail(j + 1, 'invalid char escape');
          v += e;
          j += 2;
          continue;
        }
        v += src[j];
        j++;
      }
      if (j >= src.length) fail(col, 'literal not terminated');
      out.push({ t: 'STRING', v, col });
      i = j + 1;
      continue;
    }
    const dur = /^([0-9]+(ms|[smhdwy]))+(?![a-zA-Z0-9_])/.exec(src.slice(i));
    if (dur) {
      out.push({ t: 'DURATION', v: dur[0], col });
      i += dur[0].length;
      continue;
    }
    const num = /^[0-9]+(\.[0-9]+)?/.exec(src.slice(i));
    if (num) {
      out.push({ t: 'NUMBER', v: num[0], col });
      i += num[0].length;
      continue;
    }
    const id = /^[a-zA-Z_][a-zA-Z0-9_]*/.exec(src.slice(i));
    if (id) {
      out.push({ t: 'IDENTIFIER', v: id[0], col });
      i += id[0].length;
      continue;
    }
    const op = OPS.find((o) => src.startsWith(o, i));
    if (op) {
      out.push({ t: 'OP', v: op, col });
      i += op.length;
      continue;
    }
    fail(col, `syntax error: unexpected character '${c}'`);
  }
  out.push({ t: 'EOF', v: '', col: src.length + 1 });
  return out;
}

const name = (t: Tok): string => (t.t === 'OP' ? (TOKEN_NAMES[t.v] ?? t.v) : t.t === 'EOF' ? '$end' : t.t);

class Parser {
  private i = 0;
  constructor(private readonly toks: Tok[]) {}
  peek(k = 0): Tok {
    return this.toks[Math.min(this.i + k, this.toks.length - 1)]!;
  }
  next(): Tok {
    const t = this.peek();
    if (this.i < this.toks.length - 1) this.i++;
    return t;
  }
  is(v: string, k = 0): boolean {
    const t = this.peek(k);
    return t.t === 'OP' && t.v === v;
  }
  expect(v: string, expecting: string): Tok {
    const t = this.next();
    if (t.t !== 'OP' || t.v !== v) fail(t.col, `syntax error: unexpected ${name(t)}, expecting ${expecting}`);
    return t;
  }

  top(): Query {
    const first = this.peek();
    if (first.t === 'EOF') fail(1, 'syntax error: unexpected $end');
    const q = first.t === 'IDENTIFIER' ? this.metric() : this.log();
    const t = this.peek();
    if (t.t !== 'EOF') fail(t.col, `syntax error: unexpected ${name(t)}`);
    return q;
  }

  log(): LogQuery {
    const open = this.peek();
    if (!this.is('{')) fail(open.col, `syntax error: unexpected ${name(open)}, expecting { or ( or vector or sum or count or rate or count_over_time`);
    this.next();
    const selector: LabelMatch[] = [];
    while (!this.is('}')) {
      const n = this.next();
      if (n.t !== 'IDENTIFIER') fail(n.col, `syntax error: unexpected ${name(n)}, expecting IDENTIFIER`);
      const op = this.next();
      if (op.t !== 'OP' || !['=', '!=', '=~', '!~'].includes(op.v)) fail(op.col, `syntax error: unexpected ${name(op)}, expecting = or =~ or != or !~`);
      const v = this.next();
      if (v.t !== 'STRING') fail(v.col, `syntax error: unexpected ${name(v)}, expecting STRING`);
      if ((op.v === '=~' || op.v === '!~') && !re2(v.v, true)) fail(v.col, `invalid regex ${JSON.stringify(v.v)}`);
      selector.push({ name: n.v, op: op.v as Op, value: v.v });
      if (this.is(',')) this.next();
      else if (!this.is('}')) fail(this.peek().col, `syntax error: unexpected ${name(this.peek())}, expecting } or ,`);
    }
    this.next();
    if (selector.length === 0 || selector.every((m) => matchLabel(m, ''))) {
      throw new LogQLError('parse error : queries require at least one regexp or equality matcher that does not have an empty-compatible value. For instance, app=~".*" does not meet this requirement, but app=~".+" will');
    }
    const stages: Stage[] = [];
    for (;;) {
      const t = this.peek();
      if (t.t !== 'OP') break;
      if (t.v === '|=' || t.v === '!=' || t.v === '|~' || t.v === '!~') {
        this.next();
        const v = this.next();
        if (v.t !== 'STRING') fail(v.col, `syntax error: unexpected ${name(v)}, expecting STRING`);
        if ((t.v === '|~' || t.v === '!~') && !re2(v.v)) fail(v.col, `invalid regex ${JSON.stringify(v.v)}`);
        stages.push({ kind: 'line', op: t.v, value: v.v });
        continue;
      }
      if (t.v !== '|') break;
      this.next();
      const id = this.next();
      if (id.t !== 'IDENTIFIER') fail(id.col, `syntax error: unexpected ${name(id)}, expecting IDENTIFIER or json or logfmt`);
      if ((id.v === 'logfmt' || id.v === 'json') && !(this.peek().t === 'OP' && ['=', '!=', '=~', '!~', '>', '>=', '<', '<=', '=='].includes(this.peek().v))) {
        stages.push({ kind: 'parser', name: id.v });
        continue;
      }
      if (['regexp', 'pattern', 'unpack', 'line_format', 'label_format', 'drop', 'keep', 'decolorize', 'unwrap'].includes(id.v)) fail(id.col, `the stage "${id.v}" is not simulated here`);
      const op = this.next();
      if (op.t !== 'OP' || !['=', '!=', '=~', '!~', '>', '>=', '<', '<=', '=='].includes(op.v)) fail(op.col, `syntax error: unexpected ${name(op)}, expecting = or != or =~ or !~ or > or >= or < or <= or ==`);
      const v = this.next();
      if (v.t !== 'STRING' && v.t !== 'NUMBER') fail(v.col, `syntax error: unexpected ${name(v)}, expecting STRING or NUMBER`);
      if (v.t === 'STRING' && ['>', '>=', '<', '<='].includes(op.v)) fail(v.col, `syntax error: unexpected STRING, expecting NUMBER`);
      if (v.t === 'NUMBER' && ['=~', '!~'].includes(op.v)) fail(v.col, `syntax error: unexpected NUMBER, expecting STRING`);
      stages.push({ kind: 'label', m: { name: id.v, op: op.v as Op, value: v.v, ...(v.t === 'NUMBER' ? { num: Number(v.v) } : {}) } });
    }
    return { kind: 'log', selector, stages };
  }

  grouping(): { by: string[] | null; without: string[] | null } | null {
    const t = this.peek();
    if (t.t !== 'IDENTIFIER' || (t.v !== 'by' && t.v !== 'without')) return null;
    this.next();
    this.expect('(', 'OPEN_PARENTHESIS');
    const labels: string[] = [];
    while (!this.is(')')) {
      const l = this.next();
      if (l.t !== 'IDENTIFIER') fail(l.col, `syntax error: unexpected ${name(l)}, expecting IDENTIFIER`);
      labels.push(l.v);
      if (this.is(',')) this.next();
    }
    this.next();
    return t.v === 'by' ? { by: labels, without: null } : { by: null, without: labels };
  }

  metric(): MetricQuery {
    const f = this.next();
    if (RANGE_FUNCS.has(f.v)) {
      this.expect('(', 'OPEN_PARENTHESIS');
      const q = this.log();
      const open = this.peek();
      if (!this.is('[')) fail(open.col, `syntax error: unexpected ${name(open)}, expecting [`);
      this.next();
      const d = this.next();
      if (d.t !== 'DURATION') fail(d.col, `syntax error: unexpected ${name(d)}, expecting DURATION`);
      this.expect(']', 'CLOSE_BRACKET');
      this.expect(')', 'CLOSE_PARENTHESIS');
      return { kind: 'range', func: f.v as 'count_over_time' | 'rate', query: q, range: parseDuration(d.v)! };
    }
    if (AGGS.has(f.v)) {
      let g = this.grouping();
      this.expect('(', 'OPEN_PARENTHESIS');
      let param: number | undefined;
      if (f.v === 'topk' || f.v === 'bottomk') {
        const n = this.next();
        if (n.t !== 'NUMBER') fail(n.col, `syntax error: unexpected ${name(n)}, expecting NUMBER`);
        param = Number(n.v);
        this.expect(',', 'COMMA');
      }
      if (this.peek().t !== 'IDENTIFIER') fail(this.peek().col, `syntax error: unexpected ${name(this.peek())}, expecting IDENTIFIER (a metric query: rate or count_over_time)`);
      const expr = this.metric();
      this.expect(')', 'CLOSE_PARENTHESIS');
      g ??= this.grouping();
      return { kind: 'agg', op: f.v as 'sum', ...(param !== undefined ? { param } : {}), expr, by: g?.by ?? null, without: g?.without ?? null };
    }
    fail(f.col, ['bytes_over_time', 'bytes_rate', 'sum_over_time', 'avg_over_time', 'max_over_time', 'min_over_time', 'absent_over_time', 'quantile_over_time'].includes(f.v) ? `the function "${f.v}" is not simulated here` : `syntax error: unexpected IDENTIFIER, expecting { or ( or vector or sum or count or rate or count_over_time`);
  }
}

/** Parse a LogQL query; throws LogQLError. */
export function parseLogQL(src: string): Query {
  return new Parser(lex(src)).top();
}

function matchLabel(m: LabelMatch, value: string): boolean {
  switch (m.op) {
    case '=':
      return value === m.value;
    case '==':
      return m.num !== undefined ? Number(value) === m.num : value === m.value;
    case '!=':
      return m.num !== undefined ? Number(value) !== m.num : value !== m.value;
    case '=~':
    case '!~': {
      const hit = re2(m.value, true)?.test(value) ?? false;
      return m.op === '=~' ? hit : !hit;
    }
    default: {
      const n = Number(value);
      if (value === '' || Number.isNaN(n) || m.num === undefined) return false;
      return m.op === '>' ? n > m.num : m.op === '>=' ? n >= m.num : m.op === '<' ? n < m.num : n <= m.num;
    }
  }
}

/** logfmt's key=value pairs (values bare or quoted). */
export function logfmt(line: string): ObsLabels {
  const out: ObsLabels = {};
  for (const m of line.matchAll(/([a-zA-Z_][a-zA-Z0-9_.-]*)=("((?:[^"\\]|\\.)*)"|[^\s]*)/g)) out[m[1]!.replace(/[.-]/g, '_')] = m[3] !== undefined ? m[3].replace(/\\(.)/g, '$1') : m[2]!;
  return out;
}

/** A JSON line's fields, nested ones joined with _ (as LogQL's json parser does). */
export function jsonFields(line: string): ObsLabels | null {
  let data: unknown;
  try {
    data = JSON.parse(line);
  } catch {
    return null;
  }
  if (data === null || typeof data !== 'object' || Array.isArray(data)) return null;
  const out: ObsLabels = {};
  const walk = (o: Record<string, unknown>, prefix: string) => {
    for (const [k, v] of Object.entries(o)) {
      const key = `${prefix}${k.replace(/[^a-zA-Z0-9_]/g, '_')}`;
      if (v !== null && typeof v === 'object' && !Array.isArray(v)) walk(v as Record<string, unknown>, `${key}_`);
      else if (v !== null && !Array.isArray(v)) out[key] = String(v);
    }
  };
  walk(data as Record<string, unknown>, '');
  return out;
}

/** A line through the pipeline: its labels after parsing, or null when a stage drops it. */
function pipe(q: LogQuery, line: LogLine): ObsLabels | null {
  if (!q.selector.every((m) => matchLabel(m, line.labels[m.name] ?? ''))) return null;
  let labels: ObsLabels = { ...line.labels };
  for (const st of q.stages) {
    if (st.kind === 'line') {
      const hit = st.op === '|=' || st.op === '!=' ? line.text.includes(st.value) : (re2(st.value)?.test(line.text) ?? false);
      if ((st.op === '|=' || st.op === '|~') !== hit) return null;
    } else if (st.kind === 'parser') {
      const extra = st.name === 'logfmt' ? logfmt(line.text) : jsonFields(line.text);
      // a line the parser cannot read keeps its labels and gets __error__, as LogQL does
      labels = extra ? { ...labels, ...Object.fromEntries(Object.entries(extra).map(([k, v]) => [Object.hasOwn(labels, k) ? `${k}_extracted` : k, v])) } : { ...labels, __error__: 'JSONParserErr' };
    } else if (!matchLabel(st.m, labels[st.m.name] ?? '')) return null;
  }
  return labels;
}

export interface LogResult {
  lines: (LogLine & { all: ObsLabels })[];
  /** the query matched more lines than the limit */
  limited: boolean;
}

/** A log query over lines (oldest first): the matching ones, newest first, up to `limit`. */
export function runLogQuery(q: LogQuery, lines: readonly LogLine[], limit: number, forward = false): LogResult {
  const hits: (LogLine & { all: ObsLabels })[] = [];
  for (const l of lines) {
    const all = pipe(q, l);
    if (all) hits.push({ ...l, all });
  }
  const ordered = forward ? hits : hits.reverse();
  return { lines: ordered.slice(0, limit), limited: ordered.length > limit };
}

export interface MetricSample {
  labels: ObsLabels;
  value: number;
}

const key = (l: ObsLabels): string => JSON.stringify(Object.keys(l).sort().map((k) => [k, l[k]]));

/** A metric query at time t over the lines that are there (oldest first). */
export function runMetricQuery(q: MetricQuery, lines: readonly LogLine[], t: number): MetricSample[] {
  if (q.kind === 'range') {
    const groups = new Map<string, MetricSample>();
    for (const l of lines) {
      if (l.t <= t - q.range || l.t > t) continue;
      const all = pipe(q.query, l);
      if (!all) continue;
      const k = key(all);
      const g = groups.get(k) ?? { labels: all, value: 0 };
      g.value += 1;
      groups.set(k, g);
    }
    return [...groups.values()].map((g) => ({ labels: g.labels, value: q.func === 'rate' ? g.value / q.range : g.value })).sort((a, b) => (key(a.labels) < key(b.labels) ? -1 : 1));
  }
  const input = runMetricQuery(q.expr, lines, t);
  const pick = (l: ObsLabels): ObsLabels => Object.fromEntries(Object.entries(l).filter(([k]) => (q.by ? q.by.includes(k) : q.without ? !q.without.includes(k) : false)));
  const groups = new Map<string, { labels: ObsLabels; vals: MetricSample[] }>();
  for (const s of input) {
    const g = pick(s.labels);
    const k = key(g);
    const e = groups.get(k) ?? { labels: g, vals: [] };
    e.vals.push(s);
    groups.set(k, e);
  }
  if (q.op === 'topk' || q.op === 'bottomk') {
    const out: MetricSample[] = [];
    for (const g of groups.values()) out.push(...[...g.vals].sort((a, b) => (q.op === 'topk' ? b.value - a.value : a.value - b.value)).slice(0, q.param ?? 1));
    return out.sort((a, b) => (q.op === 'topk' ? b.value - a.value : a.value - b.value));
  }
  return [...groups.values()].map((g) => {
    const v = g.vals.map((x) => x.value);
    const value = q.op === 'sum' ? v.reduce((a, b) => a + b, 0) : q.op === 'count' ? v.length : q.op === 'avg' ? v.reduce((a, b) => a + b, 0) / v.length : q.op === 'min' ? Math.min(...v) : Math.max(...v);
    return { labels: g.labels, value };
  });
}
