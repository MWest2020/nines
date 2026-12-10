// A small SQL subset over the uptime simulator's log lines (src/sim/uptime.ts), for the status tower's
// vendor-shaped console (src/sim/shell/towercli.ts): the kind of query a hosted log tool's SQL console
// takes, evaluated here over made-up lines, never sent anywhere.
//
//   SELECT <*|count(*)|col, col...> FROM <logs|source>
//     [WHERE cond [AND|OR cond ...]]   cond: col = != <> < <= > >= value | col [NOT] LIKE|ILIKE 'pat' | NOT cond | (cond)
//     [ORDER BY col [ASC|DESC], ...] [LIMIT n]
//
// Columns: dt, source, level, message, raw (the whole line) and the scenario's own fields (status).
// LIKE takes % (any run) and _ (one character), case-sensitive; ILIKE ignores case. Matching is linear
// (no regular expression is built from player text), so no query can freeze the game.

import type { LogLine } from './uptime';

export class SqlError extends Error {}

type Tok = { k: 'id' | 'str' | 'num' | 'op' | 'p'; v: string; at: number };

const KEYWORDS = new Set(['SELECT', 'FROM', 'WHERE', 'AND', 'OR', 'NOT', 'LIKE', 'ILIKE', 'ORDER', 'BY', 'ASC', 'DESC', 'LIMIT']);

function lex(src: string): Tok[] {
  const out: Tok[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i]!;
    if (/\s/.test(c)) {
      i++;
      continue;
    }
    if (c === "'") {
      let v = '';
      let j = i + 1;
      for (;;) {
        if (j >= src.length) throw new SqlError(`a string that starts at position ${i + 1} is not closed: end it with '`);
        if (src[j] === "'") {
          if (src[j + 1] === "'") {
            v += "'";
            j += 2;
            continue;
          }
          break;
        }
        v += src[j++];
      }
      out.push({ k: 'str', v, at: i });
      i = j + 1;
      continue;
    }
    if (c === '"' || c === '`') throw new SqlError(`strings take single quotes here: '...', not ${c} (position ${i + 1})`);
    const num = /^-?\d+(\.\d+)?/.exec(src.slice(i));
    if (num && (c !== '-' || out.length === 0 || out[out.length - 1]!.k === 'op' || out[out.length - 1]!.v === '(')) {
      out.push({ k: 'num', v: num[0], at: i });
      i += num[0].length;
      continue;
    }
    const id = /^[A-Za-z_][\w.]*/.exec(src.slice(i));
    if (id) {
      out.push({ k: 'id', v: id[0], at: i });
      i += id[0].length;
      continue;
    }
    const op = /^(<=|>=|<>|!=|=|<|>)/.exec(src.slice(i));
    if (op) {
      out.push({ k: 'op', v: op[0], at: i });
      i += op[0].length;
      continue;
    }
    if ('(),*;'.includes(c)) {
      out.push({ k: 'p', v: c, at: i });
      i++;
      continue;
    }
    throw new SqlError(`unexpected "${c}" at position ${i + 1}`);
  }
  while (out.length > 0 && out[out.length - 1]!.v === ';') out.pop();
  return out;
}

export type Cond =
  | { k: 'and' | 'or'; a: Cond; b: Cond }
  | { k: 'not'; a: Cond }
  | { k: 'cmp'; col: string; op: string; value: string | number }
  | { k: 'like'; col: string; pattern: string; ci: boolean; not: boolean };

export interface Query {
  /** the columns asked for; ['*'] for all, ['count()'] for a count */
  columns: string[];
  table: string;
  where: Cond | null;
  order: { col: string; desc: boolean }[];
  limit: number | null;
}

/** How deep brackets and NOTs may nest in WHERE. */
const MAX_DEPTH = 32;

/** Parse a query; throws SqlError with a reason a player can act on. */
export function parseSql(src: string): Query {
  if (src.trim() === '') throw new SqlError('an empty query: start with SELECT, as in SELECT dt, message FROM logs LIMIT 10');
  const t = lex(src);
  let p = 0;
  const peek = (): Tok | undefined => t[p];
  const kw = (w: string): boolean => peek()?.k === 'id' && peek()!.v.toUpperCase() === w;
  const where = (): string => (peek() ? `"${peek()!.v}" at position ${peek()!.at + 1}` : 'the end of the query');
  const expectKw = (w: string, why: string): void => {
    if (!kw(w)) throw new SqlError(`expected ${w} ${why}, found ${where()}`);
    p++;
  };
  const column = (): string => {
    const x = peek();
    if (x?.k !== 'id' || KEYWORDS.has(x.v.toUpperCase())) throw new SqlError(`expected a column name, found ${where()}`);
    p++;
    return x.v.toLowerCase();
  };
  expectKw('SELECT', 'at the start');
  const columns: string[] = [];
  if (peek()?.v === '*') {
    p++;
    columns.push('*');
  } else if (kw('COUNT') && t[p + 1]?.v === '(') {
    p += 2;
    if (peek()?.v !== '*' || t[p + 1]?.v !== ')') throw new SqlError('only count(*) is supported here');
    p += 2;
    columns.push('count()');
  } else {
    columns.push(column());
    while (peek()?.v === ',') {
      p++;
      columns.push(column());
    }
  }
  expectKw('FROM', 'after the columns');
  const tab = peek();
  if (tab?.k !== 'id' || KEYWORDS.has(tab.v.toUpperCase())) throw new SqlError(`expected a table after FROM (logs, or the source's name), found ${where()}`);
  p++;
  let cond: Cond | null = null;
  let depth = 0;
  const deeper = (): void => {
    if (++depth > MAX_DEPTH) throw new SqlError(`the WHERE nests deeper than ${MAX_DEPTH} brackets or NOTs`);
  };
  const primary = (): Cond => {
    if (kw('NOT')) {
      p++;
      deeper();
      return { k: 'not', a: primary() };
    }
    if (peek()?.v === '(') {
      p++;
      deeper();
      const c = orExpr();
      if (peek()?.v !== ')') throw new SqlError(`a ( is not closed: expected ), found ${where()}`);
      p++;
      return c;
    }
    const col = column();
    let not = false;
    if (kw('NOT')) {
      p++;
      not = true;
      if (!kw('LIKE') && !kw('ILIKE')) throw new SqlError(`expected LIKE or ILIKE after NOT, found ${where()}`);
    }
    if (kw('LIKE') || kw('ILIKE')) {
      const ci = peek()!.v.toUpperCase() === 'ILIKE';
      p++;
      const v = peek();
      if (v?.k !== 'str') throw new SqlError(`LIKE takes a pattern in single quotes, as in message LIKE '%refused%'; found ${where()}`);
      p++;
      return { k: 'like', col, pattern: v.v, ci, not };
    }
    const op = peek();
    if (op?.k !== 'op') throw new SqlError(`expected a comparison (=, !=, <, >, LIKE) after ${col}, found ${where()}`);
    p++;
    const v = peek();
    if (v?.k === 'str') {
      p++;
      return { k: 'cmp', col, op: op.v, value: v.v };
    }
    if (v?.k === 'num') {
      p++;
      return { k: 'cmp', col, op: op.v, value: Number(v.v) };
    }
    if (v?.k === 'id' && !KEYWORDS.has(v.v.toUpperCase())) throw new SqlError(`${v.v}: a text value takes single quotes, as in ${col} ${op.v} '${v.v}'`);
    throw new SqlError(`expected a value after ${col} ${op.v}, found ${where()}`);
  };
  const andExpr = (): Cond => {
    let a = primary();
    while (kw('AND')) {
      p++;
      a = { k: 'and', a, b: primary() };
    }
    return a;
  };
  const orExpr = (): Cond => {
    let a = andExpr();
    while (kw('OR')) {
      p++;
      a = { k: 'or', a, b: andExpr() };
    }
    return a;
  };
  if (kw('WHERE')) {
    p++;
    cond = orExpr();
  }
  const order: Query['order'] = [];
  if (kw('ORDER')) {
    p++;
    expectKw('BY', 'after ORDER');
    for (;;) {
      const col = column();
      let desc = false;
      if (kw('ASC') || kw('DESC')) {
        desc = peek()!.v.toUpperCase() === 'DESC';
        p++;
      }
      order.push({ col, desc });
      if (peek()?.v !== ',') break;
      p++;
    }
  }
  let limit: number | null = null;
  if (kw('LIMIT')) {
    p++;
    const n = peek();
    if (n?.k !== 'num' || !/^\d+$/.test(n.v) || Number(n.v) < 1) throw new SqlError(`LIMIT takes a whole number, as in LIMIT 20; found ${where()}`);
    p++;
    limit = Number(n.v);
  }
  if (p < t.length) throw new SqlError(`unexpected ${where()}${kw('GROUP') || kw('JOIN') || kw('HAVING') ? ': this console supports SELECT ... FROM ... WHERE ... ORDER BY ... LIMIT only' : ''}`);
  return { columns, table: tab.v, where: cond, order, limit };
}

/** A LIKE pattern match: % any run, _ one character; linear, with one backtrack point. */
export function like(pattern: string, value: string, ci: boolean): boolean {
  const p = (ci ? pattern.toLowerCase() : pattern).replace(/%+/g, '%');
  const v = ci ? value.toLowerCase() : value;
  let i = 0;
  let j = 0;
  let star = -1;
  let mark = 0;
  while (j < v.length) {
    if (i < p.length && p[i] !== '%' && (p[i] === '_' || p[i] === v[j])) {
      i++;
      j++;
    } else if (i < p.length && p[i] === '%') {
      star = i++;
      mark = j;
    } else if (star >= 0) {
      i = star + 1;
      j = ++mark;
    } else return false;
  }
  while (i < p.length && p[i] === '%') i++;
  return i === p.length;
}

/** The columns a query may name: the built-in ones and the lines' own fields. */
export function sqlColumns(lines: readonly LogLine[], extra: readonly string[] = []): string[] {
  const own = new Set<string>(extra.map((x) => x.toLowerCase()));
  for (const l of lines) for (const k of Object.keys(l.fields)) own.add(k.toLowerCase());
  return ['dt', 'source', 'level', 'message', 'raw', ...[...own].sort()];
}

export type Row = Record<string, string | number | undefined>;

/** One line as a row: dt in ms, the rest as text, fields as they are. */
export function rowOf(l: LogLine, dt: (t: number) => string): Row {
  const fields = Object.fromEntries(Object.entries(l.fields).map(([k, v]) => [k.toLowerCase(), v]));
  const raw = `${dt(l.t)} ${l.source} ${l.level} ${l.text}${Object.keys(l.fields).length ? ` ${Object.entries(l.fields).map(([k, v]) => `${k}=${v}`).join(' ')}` : ''}`;
  return { ...fields, dt: l.t, source: l.source, level: l.level, message: l.text, raw };
}

function cmp(a: string | number | undefined, op: string, b: string | number, col: string): boolean {
  if (a === undefined) return false;
  let x: string | number = a;
  let y: string | number = b;
  if (typeof b === 'number') {
    if (col === 'dt') throw new SqlError('dt is a time: compare it in the console\'s window instead (--start-time now-30m)');
    x = Number(a);
    if (Number.isNaN(x)) return false;
  } else if (typeof a === 'number' && col !== 'dt') {
    y = String(b).trim() === '' ? NaN : Number(b);
    if (Number.isNaN(y)) throw new SqlError(`${col} is a number: compare it with a number, as in ${col} >= 500`);
  } else {
    x = String(a);
    // level is stored in lower case; a query for 'FATAL' finds the fatal lines
    if (col === 'level') {
      x = x.toLowerCase();
      y = String(b).toLowerCase();
    }
  }
  if (col === 'dt') throw new SqlError('dt is a time: compare it in the console\'s window instead (--start-time now-30m)');
  switch (op) {
    case '=': return x === y;
    case '!=':
    case '<>': return x !== y;
    case '<': return x < y;
    case '<=': return x <= y;
    case '>': return x > y;
    default: return x >= y;
  }
}

function holds(c: Cond, r: Row): boolean {
  switch (c.k) {
    case 'and': return holds(c.a, r) && holds(c.b, r);
    case 'or': return holds(c.a, r) || holds(c.b, r);
    case 'not': return !holds(c.a, r);
    case 'like': {
      if (c.col === 'dt') throw new SqlError('dt is a time: compare it in the console\'s window instead (--start-time now-30m)');
      const v = r[c.col];
      return v === undefined ? false : like(c.pattern, String(v), c.ci) !== c.not;
    }
    default: return cmp(r[c.col], c.op, c.value, c.col);
  }
}

function condColumns(c: Cond | null): string[] {
  if (!c) return [];
  if (c.k === 'cmp' || c.k === 'like') return [c.col];
  if (c.k === 'not') return condColumns(c.a);
  return [...condColumns(c.a), ...condColumns(c.b)];
}

export interface SqlResult {
  columns: string[];
  rows: Row[];
  /** the lines behind the rows, in the same order (empty for a count) */
  lines: LogLine[];
  /** rows that matched before LIMIT */
  matched: number;
}

/** The most rows a query returns without a LIMIT of its own. */
export const DEFAULT_ROWS = 100;
export const MAX_ROWS = 1000;

/** Run a parsed query over lines (oldest first). `tables` are the names FROM may use. */
export function runSql(q: Query, lines: readonly LogLine[], tables: readonly string[], dt: (t: number) => string, extraColumns: readonly string[] = []): SqlResult {
  if (!tables.some((x) => x.toLowerCase() === q.table.toLowerCase())) throw new SqlError(`unknown table ${q.table}: this console reads one source, as FROM ${tables.join(' or FROM ')}`);
  const known = sqlColumns(lines, extraColumns);
  const asked = [...q.columns.filter((c) => c !== '*' && c !== 'count()'), ...condColumns(q.where), ...q.order.map((o) => o.col)];
  for (const c of asked) if (!known.includes(c)) throw new SqlError(`unknown column ${c}; columns here: ${known.join(', ')}`);
  if (q.limit !== null && q.limit > MAX_ROWS) throw new SqlError(`LIMIT is at most ${MAX_ROWS} here`);
  const pairs = lines.map((l) => ({ l, r: rowOf(l, dt) })).filter((x) => q.where === null || holds(q.where, x.r));
  if (q.columns[0] === 'count()') return { columns: ['count()'], rows: [{ 'count()': pairs.length }], lines: [], matched: 1 };
  for (const o of [...q.order].reverse()) {
    pairs.sort((a, b) => {
      const x = a.r[o.col];
      const y = b.r[o.col];
      const d = x === y ? 0 : x === undefined ? -1 : y === undefined ? 1 : typeof x === 'number' && typeof y === 'number' ? x - y : String(x) < String(y) ? -1 : 1;
      return o.desc ? -d : d;
    });
  }
  const shown = pairs.slice(0, q.limit ?? DEFAULT_ROWS);
  const columns = q.columns[0] === '*' ? known.filter((c) => c !== 'raw') : q.columns;
  return { columns, rows: shown.map((x) => x.r), lines: shown.map((x) => x.l), matched: pairs.length };
}
