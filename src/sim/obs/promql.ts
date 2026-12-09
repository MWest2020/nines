// A subset of PromQL, parsed and evaluated over the simulated series (src/sim/obs/series.ts). Pure:
// the same query at the same time on the same series gives the same answer, so tests and content
// checks can rely on it. What it covers: selectors with = != =~ !~ (regexes anchored, as the real
// one does), ranges [5m] and offset, rate, irate, increase, delta and the *_over_time functions,
// the aggregations sum, avg, min, max, count, topk, bottomk and group with by or without (before
// or after the parentheses), sort, sort_desc, histogram_quantile, a few maths functions, arithmetic
// and comparisons between scalars and vectors (one-to-one matching, on and ignoring, bool), and the
// set operators and, or, unless. Errors read like the real ones: "1:15: parse error: ...".
//
// The series are functions of time: `at(t)` gives a series' value t seconds after the terminal
// opened (negative: before). A range is not a list of stored samples but the series itself over a
// window, so rate() is exact: the change over the window divided by its length.

import { safeRegExp } from '../regex';

export type Labels = Record<string, string>;
export interface Sample {
  labels: Labels;
  value: number;
}
/** A series the evaluator reads: its labels (with __name__) and its value at a time; NaN where it has none. */
export interface Series {
  labels: Labels;
  at: (t: number) => number;
  /** the first time it has a value (seconds); -Infinity when not known. Loops start here, not at the window's start. */
  from?: number;
}
export interface SeriesSource {
  list(): readonly Series[];
}

export type Value = { type: 'vector'; samples: Sample[] } | { type: 'scalar'; value: number } | { type: 'matrix'; series: { labels: Labels; points: [number, number][] }[] } | { type: 'string'; value: string };

/** How often a target is scraped: the step of irate() and of the *_over_time functions. */
export const SCRAPE = 15;

/** How far back the simulated server keeps data (Prometheus's default retention): nothing older is read. */
export const RETENTION = 15 * 86400;

/** Samples one query may read before it is refused, as Prometheus refuses with --query.max-samples. */
export const MAX_SAMPLES = 500_000;

/** A *_over_time function reads at most this many points per series per window (wider windows are sampled more coarsely). */
const MAX_POINTS = 240;

export class PromQLError extends Error {}

/** What a query may still read; shared by every evaluation of one query (a range query, a replay). */
export interface Budget {
  left: number;
}
export const budget = (n = MAX_SAMPLES): Budget => ({ left: n });

function spend(b: Budget, n: number): void {
  b.left -= n;
  if (b.left < 0) throw new PromQLError('query processing would load too many samples into memory in query execution');
}

// ---------------------------------------------------------------- the syntax tree

export type MatchOp = '=' | '!=' | '=~' | '!~';
export interface Matcher {
  name: string;
  op: MatchOp;
  value: string;
}
type Type = 'scalar' | 'vector' | 'matrix' | 'string';
export type Node =
  | { kind: 'num'; value: number }
  | { kind: 'str'; value: string }
  | { kind: 'sel'; name: string; matchers: Matcher[]; range?: number; offset: number }
  | { kind: 'call'; func: string; args: Node[] }
  | { kind: 'agg'; op: string; param?: Node; expr: Node; by: string[] | null; without: string[] | null }
  | { kind: 'bin'; op: string; lhs: Node; rhs: Node; bool: boolean; on: string[] | null; ignoring: string[] | null }
  | { kind: 'neg'; expr: Node }
  | { kind: 'paren'; expr: Node };

const AGGREGATIONS = new Set(['sum', 'avg', 'min', 'max', 'count', 'topk', 'bottomk', 'group', 'stddev', 'stdvar', 'quantile', 'count_values', 'limitk', 'limit_ratio']);
const SUPPORTED_AGG = new Set(['sum', 'avg', 'min', 'max', 'count', 'topk', 'bottomk', 'group']);

/** Functions: argument types and the result type. */
const FUNCS: Record<string, { args: Type[]; optional?: number; ret: Type }> = {
  rate: { args: ['matrix'], ret: 'vector' },
  irate: { args: ['matrix'], ret: 'vector' },
  increase: { args: ['matrix'], ret: 'vector' },
  delta: { args: ['matrix'], ret: 'vector' },
  avg_over_time: { args: ['matrix'], ret: 'vector' },
  max_over_time: { args: ['matrix'], ret: 'vector' },
  min_over_time: { args: ['matrix'], ret: 'vector' },
  sum_over_time: { args: ['matrix'], ret: 'vector' },
  count_over_time: { args: ['matrix'], ret: 'vector' },
  last_over_time: { args: ['matrix'], ret: 'vector' },
  abs: { args: ['vector'], ret: 'vector' },
  ceil: { args: ['vector'], ret: 'vector' },
  floor: { args: ['vector'], ret: 'vector' },
  round: { args: ['vector', 'scalar'], optional: 1, ret: 'vector' },
  clamp_min: { args: ['vector', 'scalar'], ret: 'vector' },
  clamp_max: { args: ['vector', 'scalar'], ret: 'vector' },
  sort: { args: ['vector'], ret: 'vector' },
  sort_desc: { args: ['vector'], ret: 'vector' },
  histogram_quantile: { args: ['scalar', 'vector'], ret: 'vector' },
  absent: { args: ['vector'], ret: 'vector' },
  scalar: { args: ['vector'], ret: 'scalar' },
  vector: { args: ['scalar'], ret: 'vector' },
  time: { args: [], ret: 'scalar' },
};
/** Real PromQL functions this simulator does not have: named as such, not as unknown. */
const NOT_SIMULATED = new Set(['label_replace', 'label_join', 'predict_linear', 'deriv', 'resets', 'changes', 'holt_winters', 'quantile_over_time', 'stddev_over_time', 'stdvar_over_time', 'present_over_time', 'absent_over_time', 'timestamp', 'day_of_week', 'hour', 'minute', 'month', 'year', 'exp', 'ln', 'log2', 'log10', 'sqrt', 'sgn', 'idelta', 'clamp']);

const COMPARISON = new Set(['==', '!=', '>', '<', '>=', '<=']);
const SET_OPS = new Set(['and', 'or', 'unless']);
const PRECEDENCE: Record<string, number> = { or: 1, and: 2, unless: 2, '==': 3, '!=': 3, '>': 3, '<': 3, '>=': 3, '<=': 3, '+': 4, '-': 4, '*': 5, '/': 5, '%': 5, '^': 6 };

// ---------------------------------------------------------------- the lexer

type Tok = { t: 'num'; v: number; s: string; pos: number } | { t: 'dur'; v: number; s: string; pos: number } | { t: 'str'; v: string; s: string; pos: number } | { t: 'id'; v: string; s: string; pos: number } | { t: 'op'; v: string; s: string; pos: number } | { t: 'eof'; s: string; pos: number };

const DUR_UNITS: Record<string, number> = { ms: 0.001, s: 1, m: 60, h: 3600, d: 86400, w: 604800, y: 31536000 };

/** A Prometheus duration ("5m", "1h30m") in seconds, or null. */
export function parseDuration(s: string): number | null {
  if (!/^([0-9]+(ms|[smhdwy]))+$/.test(s)) return null;
  let total = 0;
  for (const m of s.matchAll(/([0-9]+)(ms|[smhdwy])/g)) total += Number(m[1]) * DUR_UNITS[m[2]!]!;
  return total;
}

/** Seconds as Prometheus prints a duration: 5m, 1h30m, 90s. */
export function formatDuration(sec: number): string {
  if (sec === 0) return '0s';
  let out = '';
  let rest = sec;
  for (const [u, n] of [['d', 86400], ['h', 3600], ['m', 60], ['s', 1]] as const) {
    if (rest >= n) {
      out += `${Math.floor(rest / n)}${u}`;
      rest %= n;
    }
  }
  return out;
}

function err(pos: number, msg: string): never {
  throw new PromQLError(`1:${pos}: parse error: ${msg}`);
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
    const pos = i + 1;
    if (c === '#') {
      while (i < src.length && src[i] !== '\n') i++;
      continue;
    }
    if (c === '"' || c === "'" || c === '`') {
      let j = i + 1;
      let v = '';
      while (j < src.length && src[j] !== c) {
        if (src[j] === '\\' && c !== '`' && j + 1 < src.length) {
          const n = src[j + 1]!;
          const known: Record<string, string> = { a: '\x07', b: '\b', f: '\f', n: '\n', r: '\r', t: '\t', v: '\v', '\\': '\\', '"': '"', "'": "'" };
          // Go's rules, as Prometheus reads a string: an escape it does not know is an error
          if (known[n] === undefined) err(j + 1, `unknown escape sequence U+${n.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')} '${n}'`);
          v += known[n];
          j += 2;
          continue;
        }
        if (src[j] === '\n' && c !== '`') err(pos, 'unterminated quoted string');
        v += src[j];
        j++;
      }
      if (j >= src.length) err(pos, 'unterminated quoted string');
      out.push({ t: 'str', v, s: src.slice(i, j + 1), pos });
      i = j + 1;
      continue;
    }
    const dur = /^([0-9]+(ms|[smhdwy]))+(?![a-zA-Z0-9_:])/.exec(src.slice(i));
    if (dur) {
      out.push({ t: 'dur', v: parseDuration(dur[0])!, s: dur[0], pos });
      i += dur[0].length;
      continue;
    }
    const num = /^(0x[0-9a-fA-F]+|[0-9]*\.?[0-9]+([eE][-+]?[0-9]+)?)/.exec(src.slice(i));
    if (num && /[0-9]/.test(c === '.' ? (src[i + 1] ?? '') : c)) {
      out.push({ t: 'num', v: Number(num[0]), s: num[0], pos });
      i += num[0].length;
      continue;
    }
    const id = /^[a-zA-Z_:][a-zA-Z0-9_:]*/.exec(src.slice(i));
    if (id) {
      const low = id[0].toLowerCase();
      if (low === 'inf' || low === 'nan') out.push({ t: 'num', v: low === 'inf' ? Infinity : NaN, s: id[0], pos });
      else out.push({ t: 'id', v: id[0], s: id[0], pos });
      i += id[0].length;
      continue;
    }
    const op = ['=~', '!~', '!=', '==', '>=', '<=', '>', '<', '=', '+', '-', '*', '/', '%', '^', ',', '(', ')', '{', '}', '[', ']', ':', '@'].find((o) => src.startsWith(o, i));
    if (op) {
      out.push({ t: 'op', v: op, s: op, pos });
      i += op.length;
      continue;
    }
    err(pos, `unexpected character: '${c}'`);
  }
  out.push({ t: 'eof', s: '', pos: src.length + 1 });
  return out;
}

function describe(t: Tok): string {
  switch (t.t) {
    case 'eof':
      return 'end of input';
    case 'num':
      return `number "${t.s}"`;
    case 'dur':
      return `duration "${t.s}"`;
    case 'str':
      return `string ${JSON.stringify(t.v)}`;
    case 'id':
      return `identifier "${t.v}"`;
    default: {
      const names: Record<string, string> = { '(': "left parenthesis '('", ')': "right parenthesis ')'", '[': "left bracket '['", ']': "right bracket ']'", '{': "left brace '{'", '}': "right brace '}'", ',': '","', '=': '"="' };
      return names[t.v] ?? `<op:${t.v}>`;
    }
  }
}

// ---------------------------------------------------------------- the parser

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
  isOp(v: string, k = 0): boolean {
    const t = this.peek(k);
    return t.t === 'op' && t.v === v;
  }
  isId(v: string, k = 0): boolean {
    const t = this.peek(k);
    return t.t === 'id' && t.v.toLowerCase() === v;
  }
  expect(v: string, context: string): Tok {
    const t = this.next();
    if (t.t !== 'op' || t.v !== v) err(t.pos, `unexpected ${describe(t)}${context}`);
    return t;
  }

  parseTop(): Node {
    if (this.peek().t === 'eof') err(1, 'no expression found in input');
    const n = this.expr(0);
    const t = this.peek();
    if (t.t !== 'eof') err(t.pos, `unexpected ${describe(t)}`);
    return n;
  }

  expr(minPrec: number): Node {
    let lhs = this.unary();
    for (;;) {
      const t = this.peek();
      const op = t.t === 'op' ? t.v : t.t === 'id' && SET_OPS.has(t.v.toLowerCase()) ? t.v.toLowerCase() : null;
      const prec = op === null ? undefined : PRECEDENCE[op];
      if (op === null || prec === undefined || prec < minPrec) break;
      this.next();
      let bool = false;
      if (this.isId('bool')) {
        if (!COMPARISON.has(op)) err(this.peek().pos, 'bool modifier can only be used on comparison operators');
        this.next();
        bool = true;
      }
      let on: string[] | null = null;
      let ignoring: string[] | null = null;
      if (this.isId('on') || this.isId('ignoring')) {
        const which = this.next().s.toLowerCase();
        const labels = this.labelList('in grouping opts');
        if (which === 'on') on = labels;
        else ignoring = labels;
        if (this.isId('group_left') || this.isId('group_right')) err(this.peek().pos, `${this.peek().s} is not simulated here: match one-to-one, or aggregate first`);
      }
      // ^ is right-associative, everything else left
      const rhs = this.expr(op === '^' ? prec : prec + 1);
      lhs = this.checkBinary({ kind: 'bin', op, lhs, rhs, bool, on, ignoring }, t.pos);
    }
    return lhs;
  }

  unary(): Node {
    if (this.isOp('-') || this.isOp('+')) {
      const t = this.next();
      const e = this.expr(PRECEDENCE['*']! + 1);
      const ty = typeOf(e);
      if (ty !== 'scalar' && ty !== 'vector') err(t.pos, `unary expression only allowed on expressions of type scalar or instant vector, got "${typeName(ty)}"`);
      if (t.s === '+') return e;
      return e.kind === 'num' ? { kind: 'num', value: -e.value } : { kind: 'neg', expr: e };
    }
    return this.postfix(this.primary());
  }

  postfix(n: Node): Node {
    let node = n;
    if (this.isOp('[')) {
      const open = this.next();
      if (node.kind !== 'sel') err(open.pos, `ranges only allowed for vector selectors`);
      if (node.range !== undefined) err(open.pos, 'unexpected left bracket \'[\'');
      const d = this.next();
      if (d.t !== 'dur') err(d.pos, d.t === 'num' ? `bad number or duration syntax: "${d.s}"` : `unexpected ${describe(d)} in subquery or range selector, expected duration`);
      if (this.isOp(':')) err(this.peek().pos, 'subqueries are not simulated here');
      this.expect(']', ' in subquery or range selector, expected right bracket');
      if (d.v <= 0) err(d.pos, 'range must be positive');
      node = { ...node, range: d.v };
    }
    if (this.isId('offset')) {
      const o = this.next();
      if (node.kind !== 'sel') err(o.pos, 'offset modifier must be preceded by an instant vector selector or range vector selector');
      const neg = this.isOp('-');
      if (neg) this.next();
      const d = this.next();
      if (d.t !== 'dur') err(d.pos, `unexpected ${describe(d)} in offset, expected duration`);
      node = { ...node, offset: neg ? -d.v : d.v };
    }
    if (this.isOp('@')) err(this.peek().pos, 'the @ modifier is not simulated here');
    return node;
  }

  labelList(context: string): string[] {
    const open = this.next();
    if (open.t !== 'op' || open.v !== '(') err(open.pos, `unexpected ${describe(open)} ${context}, expected "("`);
    const labels: string[] = [];
    while (!this.isOp(')')) {
      const t = this.next();
      if (t.t !== 'id') err(t.pos, `unexpected ${describe(t)} ${context}, expected label`);
      labels.push(t.v);
      if (this.isOp(',')) this.next();
      else if (!this.isOp(')')) err(this.peek().pos, `unexpected ${describe(this.peek())} ${context}, expected "," or ")"`);
    }
    this.next();
    return labels;
  }

  matchers(): Matcher[] {
    const open = this.expect('{', '');
    void open;
    const out: Matcher[] = [];
    while (!this.isOp('}')) {
      const name = this.next();
      if (name.t !== 'id') err(name.pos, `unexpected ${describe(name)} in label matching, expected label`);
      const op = this.next();
      if (op.t !== 'op' || !['=', '!=', '=~', '!~'].includes(op.v)) err(op.pos, `unexpected ${describe(op)} in label matching, expected label matching operator`);
      const val = this.next();
      if (val.t !== 'str') err(val.pos, `unexpected ${describe(val)} in label matching, expected string`);
      if ((op.v === '=~' || op.v === '!~') && !anchored(val.v)) err(val.pos, `invalid regular expression ${JSON.stringify(val.v)}`);
      out.push({ name: name.v, op: op.v as MatchOp, value: val.v });
      if (this.isOp(',')) this.next();
      else if (!this.isOp('}')) err(this.peek().pos, `unexpected ${describe(this.peek())} in label matching, expected "," or "}"`);
    }
    this.next();
    return out;
  }

  primary(): Node {
    const t = this.peek();
    if (t.t === 'num') {
      this.next();
      return { kind: 'num', value: t.v };
    }
    if (t.t === 'dur') {
      this.next();
      return { kind: 'num', value: t.v };
    }
    if (t.t === 'str') {
      this.next();
      return { kind: 'str', value: t.v };
    }
    if (t.t === 'op' && t.v === '(') {
      this.next();
      if (this.isOp(')')) err(this.peek().pos, `unexpected right parenthesis ')'`);
      const e = this.expr(0);
      const close = this.next();
      if (close.t !== 'op' || close.v !== ')') err(close.pos, close.t === 'eof' ? 'unclosed left parenthesis' : `unexpected ${describe(close)}`);
      return { kind: 'paren', expr: e };
    }
    if (t.t === 'op' && t.v === '{') {
      const m = this.matchers();
      const sel: Node = { kind: 'sel', name: '', matchers: m, offset: 0 };
      checkSelector(sel, t.pos);
      return sel;
    }
    if (t.t === 'id') {
      const low = t.v.toLowerCase();
      if (AGGREGATIONS.has(low) && (this.isOp('(', 1) || this.isId('by', 1) || this.isId('without', 1))) return this.aggregate();
      if (this.isOp('(', 1)) return this.call();
      this.next();
      const m = this.isOp('{') ? this.matchers() : [];
      const sel: Node = { kind: 'sel', name: t.v, matchers: m, offset: 0 };
      checkSelector(sel, t.pos);
      return sel;
    }
    err(t.pos, `unexpected ${describe(t)}`);
  }

  call(): Node {
    const name = this.next() as Extract<Tok, { t: 'id' }>;
    const spec = FUNCS[name.v];
    if (!spec) err(name.pos, NOT_SIMULATED.has(name.v) ? `function "${name.v}" is not simulated here` : `unknown function with name "${name.v}"`);
    this.next();
    const args: Node[] = [];
    while (!this.isOp(')')) {
      if (this.peek().t === 'eof') err(this.peek().pos, 'unclosed left parenthesis');
      args.push(this.expr(0));
      if (this.isOp(',')) this.next();
      else if (!this.isOp(')')) err(this.peek().pos, this.peek().t === 'eof' ? 'unclosed left parenthesis' : `unexpected ${describe(this.peek())} in function call, expected "," or ")"`);
    }
    this.next();
    const min = spec.args.length - (spec.optional ?? 0);
    if (args.length < min || args.length > spec.args.length) {
      err(name.pos, `expected ${spec.args.length === min ? spec.args.length : `at least ${min}`} argument(s) in call to "${name.v}", got ${args.length}`);
    }
    args.forEach((a, k) => {
      const want = spec.args[k]!;
      const got = typeOf(a);
      if (got !== want) err(name.pos, `expected type ${typeName(want)} in call to function "${name.v}", got ${typeName(got)}`);
    });
    return { kind: 'call', func: name.v, args };
  }

  aggregate(): Node {
    const op = this.next() as Extract<Tok, { t: 'id' }>;
    const low = op.v.toLowerCase();
    if (!SUPPORTED_AGG.has(low)) err(op.pos, `the aggregation "${low}" is not simulated here`);
    let by: string[] | null = null;
    let without: string[] | null = null;
    const grouping = () => {
      if (this.isId('by')) {
        this.next();
        by = this.labelList('in grouping opts');
      } else if (this.isId('without')) {
        this.next();
        without = this.labelList('in grouping opts');
      }
    };
    grouping();
    const open = this.next();
    if (open.t !== 'op' || open.v !== '(') err(open.pos, `unexpected ${describe(open)} in aggregation, expected "("`);
    const args: Node[] = [];
    while (!this.isOp(')')) {
      if (this.peek().t === 'eof') err(this.peek().pos, 'unclosed left parenthesis');
      args.push(this.expr(0));
      if (this.isOp(',')) this.next();
      else if (!this.isOp(')')) err(this.peek().pos, this.peek().t === 'eof' ? 'unclosed left parenthesis' : `unexpected ${describe(this.peek())} in aggregation, expected "," or ")"`);
    }
    this.next();
    if (by === null && without === null) grouping();
    else if (this.isId('by') || this.isId('without')) err(this.peek().pos, `unexpected ${describe(this.peek())}`);
    const takesParam = low === 'topk' || low === 'bottomk';
    if (args.length !== (takesParam ? 2 : 1)) err(op.pos, `wrong number of arguments for aggregate expression provided, expected ${takesParam ? 2 : 1}, got ${args.length}`);
    const expr = args[args.length - 1]!;
    const ty = typeOf(expr);
    if (ty !== 'vector') err(op.pos, `expected type instant vector in aggregation expression, got ${typeName(ty)}`);
    if (takesParam && typeOf(args[0]!) !== 'scalar') err(op.pos, `expected type scalar in aggregation parameter, got ${typeName(typeOf(args[0]!))}`);
    return { kind: 'agg', op: low, ...(takesParam ? { param: args[0]! } : {}), expr, by, without };
  }

  checkBinary(n: Extract<Node, { kind: 'bin' }>, pos: number): Node {
    const l = typeOf(n.lhs);
    const r = typeOf(n.rhs);
    if ((l !== 'scalar' && l !== 'vector') || (r !== 'scalar' && r !== 'vector')) err(pos, `binary expression must contain only scalar and instant vector types`);
    if (SET_OPS.has(n.op) && (l !== 'vector' || r !== 'vector')) err(pos, `set operator "${n.op}" not allowed in binary scalar expression`);
    if (COMPARISON.has(n.op) && l === 'scalar' && r === 'scalar' && !n.bool) err(pos, 'comparisons between scalars must use BOOL modifier');
    if ((n.on || n.ignoring) && (l !== 'vector' || r !== 'vector')) err(pos, 'vector matching only allowed between instant vectors');
    return n;
  }
}

function checkSelector(sel: Extract<Node, { kind: 'sel' }>, pos: number): void {
  if (sel.name === '' && !sel.matchers.some((m) => !matches(m, ''))) err(pos, 'vector selector must contain at least one non-empty matcher');
  if (sel.name !== '' && sel.matchers.some((m) => m.name === '__name__')) err(pos, `metric name must not be set twice: "${sel.name}" or "${sel.matchers.find((m) => m.name === '__name__')!.value}"`);
}

/** A node without the parentheses around it: rate((x[5m])) is rate(x[5m]). */
export const unparen = (n: Node): Node => (n.kind === 'paren' ? unparen(n.expr) : n);

const typeName = (t: Type): string => (t === 'vector' ? 'instant vector' : t === 'matrix' ? 'range vector' : t);

export function typeOf(n: Node): Type {
  switch (n.kind) {
    case 'num':
      return 'scalar';
    case 'str':
      return 'string';
    case 'sel':
      return n.range !== undefined ? 'matrix' : 'vector';
    case 'call':
      return FUNCS[n.func]!.ret;
    case 'agg':
      return 'vector';
    case 'neg':
    case 'paren':
      return typeOf(n.expr);
    case 'bin':
      return typeOf(n.lhs) === 'scalar' && typeOf(n.rhs) === 'scalar' ? 'scalar' : 'vector';
  }
}

/** Parse a PromQL expression; throws PromQLError with the real tool's wording. */
export function parse(src: string): Node {
  return new Parser(lex(src)).parseTop();
}

// ---------------------------------------------------------------- evaluation

const REGEXES = new Map<string, RegExp | null>();

/** A label matcher's regex as RE2 reads it: anchored, a leading (?i) as the i flag (compiled once). */
function anchored(src: string): RegExp | null {
  const known = REGEXES.get(src);
  if (known !== undefined) return known;
  const i = src.startsWith('(?i)');
  const re = safeRegExp(`^(?:${i ? src.slice(4) : src})$`, i ? 'i' : '');
  if (REGEXES.size > 500) REGEXES.clear();
  REGEXES.set(src, re);
  return re;
}

export function matches(m: Matcher, value: string): boolean {
  if (m.op === '=') return value === m.value;
  if (m.op === '!=') return value !== m.value;
  const re = anchored(m.value);
  const hit = re ? re.test(value) : false;
  return m.op === '=~' ? hit : !hit;
}

/** Every label matcher of a query, wherever it stands (promql_found asks which labels were picked by hand). */
export function matchersOf(n: Node, out: Matcher[] = []): Matcher[] {
  switch (n.kind) {
    case 'sel':
      out.push(...n.matchers);
      break;
    case 'call':
      n.args.forEach((a) => matchersOf(a, out));
      break;
    case 'agg':
      if (n.param) matchersOf(n.param, out);
      matchersOf(n.expr, out);
      break;
    case 'bin':
      matchersOf(n.lhs, out);
      matchersOf(n.rhs, out);
      break;
    case 'neg':
    case 'paren':
      matchersOf(n.expr, out);
      break;
    default:
      break;
  }
  return out;
}

/**
 * The matchers of a query that pick some values of their label out of others: for each selector,
 * a matcher counts when the series of that metric carry a (non-empty) value of its label that the
 * matcher refuses. instance=~"api-.+" over api-1..3 picks nothing out, instance="api-3:8080" does.
 */
export function narrowingMatchers(n: Node, src: SeriesSource): Matcher[] {
  const sels: Extract<Node, { kind: 'sel' }>[] = [];
  const walk = (x: Node): void => {
    if (x.kind === 'sel') sels.push(x);
    else if (x.kind === 'call') x.args.forEach(walk);
    else if (x.kind === 'agg') {
      if (x.param) walk(x.param);
      walk(x.expr);
    } else if (x.kind === 'bin') {
      walk(x.lhs);
      walk(x.rhs);
    } else if (x.kind === 'neg' || x.kind === 'paren') walk(x.expr);
  };
  walk(n);
  const out: Matcher[] = [];
  const all = src.list();
  for (const sel of sels) {
    const candidates = all.filter((s) => sel.name === '' || s.labels['__name__'] === sel.name);
    for (const m of sel.matchers) {
      const values = new Set(candidates.map((s) => s.labels[m.name]).filter((v): v is string => v !== undefined && v !== ''));
      // no series to compare with (a metric that does not exist, as in absent(nope{instance="x"})):
      // an equality or regex matcher then names the value outright, and counts as selecting it
      if (values.size === 0 ? m.op === '=' || m.op === '=~' : [...values].some((v) => !matches(m, v))) out.push(m);
    }
  }
  return out;
}

const dropName = (l: Labels): Labels => {
  const { __name__: _drop, ...rest } = l;
  return rest;
};
const sig = (l: Labels, keep?: string[] | null, drop?: string[] | null): string =>
  JSON.stringify(
    Object.keys(l)
      .filter((k) => k !== '__name__' && (keep ? keep.includes(k) : true) && !(drop ?? []).includes(k))
      .sort()
      .map((k) => [k, l[k]]),
  );

interface EvalCtx {
  src: SeriesSource;
  /** seconds after the terminal opened (negative: before) */
  t: number;
  /** unix seconds at t = 0, for time() */
  epoch: number;
  budget: Budget;
}

/** Where a window [t - w, t] really starts for a series: not before it exists, not before the retention. */
const windowStart = (s: Series, t: number, w: number): number => Math.max(t - w, s.from ?? -Infinity, t - RETENTION);

function selectSeries(ctx: EvalCtx, n: Extract<Node, { kind: 'sel' }>): Series[] {
  return ctx.src.list().filter((s) => (n.name === '' || s.labels['__name__'] === n.name) && n.matchers.every((m) => matches(m, s.labels[m.name] ?? '')));
}

function rangeFn(ctx: EvalCtx, func: string, s: Series, t: number, w: number): number {
  const now = s.at(t);
  if (Number.isNaN(now)) return NaN;
  const start = windowStart(s, t, w);
  if (func === 'rate' || func === 'increase' || func === 'delta') {
    // a series that began inside the window counts from its first sample, as far as the window goes
    if (t - start < SCRAPE) return NaN;
    spend(ctx.budget, 2);
    const before = s.at(start);
    if (Number.isNaN(before)) return NaN;
    return func === 'rate' ? (now - before) / w : now - before;
  }
  if (func === 'irate') {
    if (t - start < SCRAPE) return NaN;
    spend(ctx.budget, 2);
    const before = s.at(t - SCRAPE);
    return Number.isNaN(before) ? NaN : (now - before) / SCRAPE;
  }
  // scrapes in the window: how many there are, and a sample of at most MAX_POINTS of them to read
  const first = Math.ceil((start + 1e-9) / SCRAPE) * SCRAPE;
  const count = first > t + 1e-9 ? 0 : Math.floor((t - first) / SCRAPE + 1e-9) + 1;
  if (count === 0) return NaN;
  if (func === 'count_over_time') return count;
  if (func === 'last_over_time') return s.at(first + (count - 1) * SCRAPE);
  const stride = Math.max(1, Math.ceil(count / MAX_POINTS));
  const pts: number[] = [];
  for (let k = count - 1; k >= 0; k -= stride) {
    const v = s.at(first + k * SCRAPE);
    if (!Number.isNaN(v)) pts.push(v);
  }
  spend(ctx.budget, pts.length);
  if (pts.length === 0) return NaN;
  switch (func) {
    case 'avg_over_time':
      return pts.reduce((x, y) => x + y, 0) / pts.length;
    case 'max_over_time':
      return Math.max(...pts);
    case 'min_over_time':
      return Math.min(...pts);
    default:
      // sum_over_time: the sampled points stand for all of the window's scrapes
      return (pts.reduce((x, y) => x + y, 0) / pts.length) * count;
  }
}

/** histogram_quantile as Prometheus computes it: linear inside the bucket where the rank falls. */
export function bucketQuantile(q: number, buckets: { le: number; count: number }[]): number {
  if (Number.isNaN(q)) return NaN;
  if (q < 0) return -Infinity;
  if (q > 1) return Infinity;
  const b = [...buckets].sort((x, y) => x.le - y.le);
  if (b.length < 2 || b[b.length - 1]!.le !== Infinity) return NaN;
  // counts must not go down (a broken histogram); keep the running maximum, as Prometheus does
  for (let i = 1; i < b.length; i++) if (b[i]!.count < b[i - 1]!.count) b[i] = { ...b[i]!, count: b[i - 1]!.count };
  const total = b[b.length - 1]!.count;
  if (total === 0) return NaN;
  const rank = q * total;
  let i = b.findIndex((x) => x.count >= rank);
  if (i === b.length - 1) return b[b.length - 2]!.le;
  if (i === 0 && b[0]!.le <= 0) return b[0]!.le;
  let start = 0;
  let countBefore = 0;
  if (i > 0) {
    start = b[i - 1]!.le;
    countBefore = b[i - 1]!.count;
  } else i = 0;
  const end = b[i]!.le;
  const inBucket = b[i]!.count - countBefore;
  if (inBucket === 0) return end;
  return start + (end - start) * ((rank - countBefore) / inBucket);
}

function arith(op: string, a: number, b: number): number {
  switch (op) {
    case '+':
      return a + b;
    case '-':
      return a - b;
    case '*':
      return a * b;
    case '/':
      return a / b;
    case '%':
      return a % b;
    case '^':
      return a ** b;
    case '==':
      return a === b ? 1 : 0;
    case '!=':
      return a !== b ? 1 : 0;
    case '>':
      return a > b ? 1 : 0;
    case '<':
      return a < b ? 1 : 0;
    case '>=':
      return a >= b ? 1 : 0;
    default:
      return a <= b ? 1 : 0;
  }
}

const labelString = (l: Labels): string => JSON.stringify(Object.keys(l).sort().map((k) => [k, l[k]]));
const byLabels = (a: Sample, b: Sample): number => (labelString(a.labels) < labelString(b.labels) ? -1 : labelString(a.labels) > labelString(b.labels) ? 1 : 0);

function evalNode(ctx: EvalCtx, n: Node): Value {
  switch (n.kind) {
    case 'num':
      return { type: 'scalar', value: n.value };
    case 'str':
      return { type: 'string', value: n.value };
    case 'paren':
      return evalNode(ctx, n.expr);
    case 'neg': {
      const v = evalNode(ctx, n.expr);
      if (v.type === 'scalar') return { type: 'scalar', value: -v.value };
      if (v.type === 'vector') return { type: 'vector', samples: v.samples.map((s) => ({ labels: dropName(s.labels), value: -s.value })) };
      return v;
    }
    case 'sel': {
      const series = selectSeries(ctx, n);
      if (n.range !== undefined) {
        const w = n.range;
        return {
          type: 'matrix',
          series: series
            .map((s) => {
              const points: [number, number][] = [];
              const end = ctx.t - n.offset;
              const start = windowStart(s, end, w);
              spend(ctx.budget, Math.max(0, Math.floor((end - start) / SCRAPE)));
              for (let u = Math.ceil((start + 1e-9) / SCRAPE) * SCRAPE; u <= end + 1e-9; u += SCRAPE) {
                const v = s.at(u);
                if (!Number.isNaN(v)) points.push([u, v]);
              }
              return { labels: s.labels, points };
            })
            .filter((s) => s.points.length > 0),
        };
      }
      const samples: Sample[] = [];
      spend(ctx.budget, series.length);
      for (const s of series) {
        const v = s.at(ctx.t - n.offset);
        if (!Number.isNaN(v)) samples.push({ labels: s.labels, value: v });
      }
      return { type: 'vector', samples };
    }
    case 'call':
      return evalCall(ctx, n);
    case 'agg':
      return evalAgg(ctx, n);
    case 'bin':
      return evalBin(ctx, n);
  }
}

function vec(v: Value): Sample[] {
  return v.type === 'vector' ? v.samples : [];
}
function scal(v: Value): number {
  return v.type === 'scalar' ? v.value : NaN;
}

function evalCall(ctx: EvalCtx, n: Extract<Node, { kind: 'call' }>): Value {
  const f = n.func;
  if (FUNCS[f]!.args[0] === 'matrix') {
    const sel = unparen(n.args[0]!) as Extract<Node, { kind: 'sel' }>;
    const out: Sample[] = [];
    for (const s of selectSeries(ctx, sel)) {
      const v = rangeFn(ctx, f, s, ctx.t - sel.offset, sel.range!);
      if (!Number.isNaN(v)) out.push({ labels: dropName(s.labels), value: v });
    }
    return { type: 'vector', samples: out };
  }
  switch (f) {
    case 'time':
      return { type: 'scalar', value: ctx.epoch + ctx.t };
    case 'vector':
      return { type: 'vector', samples: [{ labels: {}, value: scal(evalNode(ctx, n.args[0]!)) }] };
    case 'scalar': {
      const v = vec(evalNode(ctx, n.args[0]!));
      return { type: 'scalar', value: v.length === 1 ? v[0]!.value : NaN };
    }
    case 'absent': {
      const v = vec(evalNode(ctx, n.args[0]!));
      if (v.length > 0) return { type: 'vector', samples: [] };
      const sel = n.args[0]!.kind === 'sel' ? n.args[0] : null;
      const labels: Labels = {};
      if (sel?.kind === 'sel') for (const m of sel.matchers) if (m.op === '=') labels[m.name] = m.value;
      return { type: 'vector', samples: [{ labels, value: 1 }] };
    }
    case 'sort':
    case 'sort_desc': {
      const v = [...vec(evalNode(ctx, n.args[0]!))].sort((a, b) => (f === 'sort' ? a.value - b.value : b.value - a.value) || byLabels(a, b));
      return { type: 'vector', samples: v };
    }
    case 'histogram_quantile': {
      const q = scal(evalNode(ctx, n.args[0]!));
      const groups = new Map<string, { labels: Labels; buckets: { le: number; count: number }[] }>();
      for (const s of vec(evalNode(ctx, n.args[1]!))) {
        const le = s.labels['le'];
        if (le === undefined) continue;
        const { le: _le, ...rest } = dropName(s.labels);
        const k = labelString(rest);
        const g = groups.get(k) ?? { labels: rest, buckets: [] };
        g.buckets.push({ le: le === '+Inf' ? Infinity : Number(le), count: s.value });
        groups.set(k, g);
      }
      return { type: 'vector', samples: [...groups.values()].map((g) => ({ labels: g.labels, value: bucketQuantile(q, g.buckets) })) };
    }
    default: {
      const v = vec(evalNode(ctx, n.args[0]!));
      const arg = n.args[1] ? scal(evalNode(ctx, n.args[1])) : 1;
      const fn = (x: number): number => {
        switch (f) {
          case 'abs':
            return Math.abs(x);
          case 'ceil':
            return Math.ceil(x);
          case 'floor':
            return Math.floor(x);
          case 'round':
            return Math.floor(x / arg + 0.5) * arg;
          case 'clamp_min':
            return Math.max(x, arg);
          default:
            return Math.min(x, arg);
        }
      };
      return { type: 'vector', samples: v.map((s) => ({ labels: dropName(s.labels), value: fn(s.value) })) };
    }
  }
}

function evalAgg(ctx: EvalCtx, n: Extract<Node, { kind: 'agg' }>): Value {
  const input = vec(evalNode(ctx, n.expr));
  const groupLabels = (l: Labels): Labels => {
    const out: Labels = {};
    for (const [k, v] of Object.entries(l)) {
      if (k === '__name__') continue;
      if (n.by ? n.by.includes(k) : n.without ? !n.without.includes(k) : false) out[k] = v;
    }
    return out;
  };
  const groups = new Map<string, { labels: Labels; samples: Sample[] }>();
  for (const s of input) {
    const g = groupLabels(s.labels);
    const k = labelString(g);
    const e = groups.get(k) ?? { labels: g, samples: [] };
    e.samples.push(s);
    groups.set(k, e);
  }
  if (n.op === 'topk' || n.op === 'bottomk') {
    const k = Math.floor(scal(evalNode(ctx, n.param!)));
    const out: Sample[] = [];
    for (const g of groups.values()) {
      const sorted = [...g.samples].sort((a, b) => (n.op === 'topk' ? b.value - a.value : a.value - b.value) || byLabels(a, b));
      out.push(...sorted.slice(0, Math.max(0, k)));
    }
    out.sort((a, b) => (n.op === 'topk' ? b.value - a.value : a.value - b.value) || byLabels(a, b));
    return { type: 'vector', samples: out };
  }
  const out: Sample[] = [];
  for (const g of groups.values()) {
    const vals = g.samples.map((s) => s.value);
    let v: number;
    switch (n.op) {
      case 'sum':
        v = vals.reduce((a, b) => a + b, 0);
        break;
      case 'avg':
        v = vals.reduce((a, b) => a + b, 0) / vals.length;
        break;
      case 'min':
        v = Math.min(...vals);
        break;
      case 'max':
        v = Math.max(...vals);
        break;
      case 'count':
        v = vals.length;
        break;
      default:
        v = 1;
    }
    out.push({ labels: g.labels, value: v });
  }
  return { type: 'vector', samples: out.sort(byLabels) };
}

function evalBin(ctx: EvalCtx, n: Extract<Node, { kind: 'bin' }>): Value {
  const l = evalNode(ctx, n.lhs);
  const r = evalNode(ctx, n.rhs);
  const cmp = COMPARISON.has(n.op);
  if (l.type === 'scalar' && r.type === 'scalar') return { type: 'scalar', value: arith(n.op, l.value, r.value) };
  if (l.type === 'vector' && r.type === 'scalar') return { type: 'vector', samples: scalarSide(l.samples, r.value, n, false) };
  if (l.type === 'scalar' && r.type === 'vector') return { type: 'vector', samples: scalarSide(r.samples, l.value, n, true) };
  const L = vec(l);
  const R = vec(r);
  const key = (s: Sample) => sig(s.labels, n.on, n.ignoring);
  if (SET_OPS.has(n.op)) {
    const rk = new Set(R.map(key));
    if (n.op === 'and') return { type: 'vector', samples: L.filter((s) => rk.has(key(s))) };
    if (n.op === 'unless') return { type: 'vector', samples: L.filter((s) => !rk.has(key(s))) };
    const lk = new Set(L.map(key));
    return { type: 'vector', samples: [...L, ...R.filter((s) => !lk.has(key(s)))] };
  }
  const right = new Map<string, Sample>();
  for (const s of R) {
    const k = key(s);
    if (right.has(k)) throw new PromQLError(`found duplicate series for the match group ${matchGroup(s.labels, n)} on the right hand-side of the operation: [${fmtLabels(right.get(k)!.labels)}, ${fmtLabels(s.labels)}];many-to-many matching not allowed: matching labels must be unique on one side`);
    right.set(k, s);
  }
  const seen = new Map<string, Sample>();
  const out: Sample[] = [];
  for (const s of L) {
    const k = key(s);
    const o = right.get(k);
    if (!o) continue;
    if (seen.has(k)) throw new PromQLError(`found duplicate series for the match group ${matchGroup(s.labels, n)} on the left hand-side of the operation: [${fmtLabels(seen.get(k)!.labels)}, ${fmtLabels(s.labels)}];many-to-many matching not allowed: matching labels must be unique on one side`);
    seen.set(k, s);
    const v = arith(n.op, s.value, o.value);
    if (cmp && !n.bool) {
      // a filter keeps the left side's sample; on() and ignoring() trim its labels, as Prometheus does
      if (v !== 1) continue;
      if (n.on) out.push({ labels: Object.fromEntries(Object.entries(s.labels).filter(([x]) => n.on!.includes(x))), value: s.value });
      else if (n.ignoring) out.push({ labels: Object.fromEntries(Object.entries(s.labels).filter(([x]) => !n.ignoring!.includes(x))), value: s.value });
      else out.push(s);
      continue;
    }
    let labels = dropName(s.labels);
    if (n.on) labels = Object.fromEntries(Object.entries(labels).filter(([x]) => n.on!.includes(x)));
    if (n.ignoring) labels = Object.fromEntries(Object.entries(labels).filter(([x]) => !n.ignoring!.includes(x)));
    out.push({ labels, value: v });
  }
  return { type: 'vector', samples: out };
}

function matchGroup(l: Labels, n: Extract<Node, { kind: 'bin' }>): string {
  const keep = Object.keys(l).filter((k) => k !== '__name__' && (n.on ? n.on.includes(k) : true) && !(n.ignoring ?? []).includes(k));
  return `{${keep.sort().map((k) => `${k}=${JSON.stringify(l[k])}`).join(', ')}}`;
}

function scalarSide(samples: Sample[], x: number, n: Extract<Node, { kind: 'bin' }>, scalarLeft: boolean): Sample[] {
  const out: Sample[] = [];
  for (const s of samples) {
    const v = scalarLeft ? arith(n.op, x, s.value) : arith(n.op, s.value, x);
    if (COMPARISON.has(n.op) && !n.bool) {
      if (v === 1) out.push(s);
      continue;
    }
    out.push({ labels: dropName(s.labels), value: v });
  }
  return out;
}

/** Evaluate a parsed query at time t (seconds after the terminal opened). */
export function evaluate(n: Node, src: SeriesSource, t: number, epoch = 0, b: Budget = budget()): Value {
  return evalNode({ src, t, epoch, budget: b }, n);
}

/** Parse and evaluate in one go; throws PromQLError. */
export function query(expr: string, src: SeriesSource, t: number, epoch = 0): Value {
  return evaluate(parse(expr), src, t, epoch);
}

/** The highest sample of a result (ties: the first in label order), or null: what "on top" means. */
export function topOf(v: Value): Sample | null {
  if (v.type === 'vector') {
    let best: Sample | null = null;
    for (const s of [...v.samples].sort(byLabels)) if (!Number.isNaN(s.value) && (best === null || s.value > best.value)) best = s;
    return best;
  }
  if (v.type === 'matrix') {
    let best: Sample | null = null;
    for (const s of v.series) {
      const last = s.points[s.points.length - 1];
      if (last && (best === null || last[1] > best.value)) best = { labels: s.labels, value: last[1] };
    }
    return best;
  }
  return null;
}

// ---------------------------------------------------------------- printing, as the tools do

/** A label set as Prometheus prints it: name{a="1", b="2"}, labels sorted. */
export function fmtLabels(l: Labels): string {
  const name = l['__name__'] ?? '';
  const keys = Object.keys(l)
    .filter((k) => k !== '__name__')
    .sort();
  return `${name}{${keys.map((k) => `${k}=${JSON.stringify(l[k])}`).join(', ')}}`;
}

/** A float as Go's strconv prints it with 'f' and -1 (no exponent), rounded to 15 significant digits. */
export function fmtValue(v: number): string {
  if (Number.isNaN(v)) return 'NaN';
  if (v === Infinity) return '+Inf';
  if (v === -Infinity) return '-Inf';
  const r = Number(v.toPrecision(15));
  const s = String(r);
  if (!s.includes('e')) return s;
  return r.toFixed(20).replace(/\.?0+$/, '');
}
