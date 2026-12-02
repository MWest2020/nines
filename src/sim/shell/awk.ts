// awk: a small, bounded subset of the pattern-action language, for reading logs and CSV files
// (the terminal whodunit, content/quests/backup-tapes, and every other quest's files).
//
//   awk [-F sep] [-v var=value] 'program' [file | var=value ...]
//
// The program is tokenised, parsed into a tree and walked; nothing is ever evaluated as code.
// Supported: BEGIN and END, /regex/ and expression patterns, `pattern { action }`, $0 $1 $NF
// $(expr) (also assigned, which rebuilds $0 with OFS), NR NF FNR FS OFS FILENAME, numbers and
// strings with awk's comparison rules (a numeric-looking field compares as a number), + - * / % ^,
// concatenation, < <= == != >= >, ~ !~, && || !, ?:, assignment (= += -= *= /= %= ^=), ++ --,
// arrays with `in`, `delete` and `for (k in a)`, if/else, while, C-style for, break, continue,
// next, exit, print, printf and the functions length substr index split tolower toupper int
// sprintf. Anything else (getline, user functions, output redirection, sub/gsub...) is refused
// with gawk's error layout and a line saying what this terminal's awk does not have.
//
// Bounded: at most STEP_LIMIT evaluation steps per run (a loop cannot hang the page), strings of
// at most MAX_STRING characters, MAX_ENTRIES array entries, MAX_OUT output lines. Patterns go
// through safeRegExp (src/sim/regex.ts), like grep's.

import { safeRegExp } from '../regex';
import { type Command, type Ctx, fileLines, ok, USAGE } from './util';
import { isDir } from '../vfs';
import { resolve } from '../path';

const STEP_LIMIT = 1_000_000;
const MAX_STRING = 65_536;
const MAX_ENTRIES = 20_000;
const MAX_FIELDS = 10_000;
const MAX_OUT = 5000;
/** All output together, in characters: 5000 lines of 64 KiB would be far too much for a terminal. */
const MAX_OUT_CHARS = 1_000_000;
/** Work on long strings costs steps by length: one step per this many characters. */
const CHARS_PER_STEP = 64;

// ------------------------------------------------------------------ values

/** A value from the input (a field, -v, split()): a string that compares as a number when it looks like one. */
class StrNum {
  constructor(readonly s: string) {}
}
type V = number | string | StrNum | undefined;

const NUMERIC = /^\s*[-+]?(?:\d+\.?\d*(?:[eE][-+]?\d+)?|\.\d+(?:[eE][-+]?\d+)?)\s*$/;
const LEADING = /^\s*[-+]?(?:\d+\.?\d*(?:[eE][-+]?\d+)?|\.\d+(?:[eE][-+]?\d+)?)/;

function leadingNumber(s: string): number {
  const m = LEADING.exec(s);
  return m ? Number(m[0]) : 0;
}
function num(v: V): number {
  if (typeof v === 'number') return v;
  if (v === undefined) return 0;
  return leadingNumber(v instanceof StrNum ? v.s : v);
}
function str(v: V): string {
  if (typeof v === 'number') return fmtNum(v);
  if (v === undefined) return '';
  return v instanceof StrNum ? v.s : v;
}
const isNumeric = (v: V): boolean => typeof v === 'number' || v === undefined || (v instanceof StrNum && NUMERIC.test(v.s));
function truthy(v: V): boolean {
  if (typeof v === 'number') return v !== 0;
  if (v === undefined) return false;
  if (v instanceof StrNum) return NUMERIC.test(v.s) ? Number(v.s) !== 0 : v.s !== '';
  return v !== '';
}
function compare(a: V, b: V): number {
  if (isNumeric(a) && isNumeric(b)) {
    const x = num(a);
    const y = num(b);
    return x < y ? -1 : x > y ? 1 : 0;
  }
  const x = str(a);
  const y = str(b);
  return x < y ? -1 : x > y ? 1 : 0;
}

/** C's %g with a precision: what awk prints for a number that is not a whole one (OFMT %.6g). */
function fmtG(n: number, p = 6, upper = false, alt = false): string {
  if (!Number.isFinite(n)) return Number.isNaN(n) ? 'nan' : n < 0 ? '-inf' : 'inf';
  if (n === 0) return '0';
  const prec = Math.max(1, p);
  const exp = Number(n.toExponential(prec - 1).split('e')[1]);
  let out: string;
  if (exp < -4 || exp >= prec) {
    const [mant, e] = n.toExponential(prec - 1).split('e') as [string, string];
    const m = alt ? mant : mant.includes('.') ? mant.replace(/0+$/, '').replace(/\.$/, '') : mant;
    const ev = Number(e);
    out = `${m}e${ev < 0 ? '-' : '+'}${String(Math.abs(ev)).padStart(2, '0')}`;
  } else {
    const fixed = n.toFixed(Math.max(0, prec - 1 - exp));
    out = alt || !fixed.includes('.') ? fixed : fixed.replace(/0+$/, '').replace(/\.$/, '');
  }
  return upper ? out.toUpperCase() : out;
}
function fmtNum(n: number): string {
  if (Number.isInteger(n) && Math.abs(n) < 1e16) return String(n);
  return fmtG(n);
}

// ------------------------------------------------------------------ errors

/** A problem with the program or the run; `at` is an offset into the program text. */
class AwkError extends Error {
  constructor(
    readonly kind: 'syntax' | 'unsupported' | 'fatal' | 'budget' | 'long',
    readonly detail: string,
    readonly at = -1,
  ) {
    super(detail);
  }
}
const unsupported = (what: string, at: number) => new AwkError('unsupported', what, at);
const syntax = (at: number, detail = 'syntax error') => new AwkError('syntax', detail, at);
const fatal = (detail: string) => new AwkError('fatal', detail);

// ------------------------------------------------------------------ tokens

type Tok =
  | { k: 'num'; v: number; at: number }
  | { k: 'str'; v: string; at: number }
  | { k: 're'; v: string; at: number }
  | { k: 'name'; v: string; at: number }
  | { k: 'builtin'; v: string; at: number }
  | { k: 'kw'; v: string; at: number }
  | { k: 'op'; v: string; at: number }
  | { k: 'nl'; at: number }
  | { k: 'eof'; at: number };

const KEYWORDS = new Set(['BEGIN', 'END', 'if', 'else', 'for', 'in', 'while', 'do', 'print', 'printf', 'next', 'exit', 'delete', 'break', 'continue', 'getline', 'function', 'func', 'return', 'nextfile', 'BEGINFILE', 'ENDFILE']);
const BUILTINS = new Set(['length', 'substr', 'index', 'split', 'tolower', 'toupper', 'int', 'sprintf']);
/** Built-in functions of real awks that this one does not have: refused by name. */
const OTHER_BUILTINS = new Set(['sub', 'gsub', 'gensub', 'match', 'system', 'close', 'fflush', 'srand', 'rand', 'sin', 'cos', 'atan2', 'exp', 'log', 'sqrt', 'systime', 'strftime', 'mktime', 'asort', 'asorti', 'patsplit', 'strtonum', 'and', 'or', 'xor', 'lshift', 'rshift', 'compl', 'isarray', 'typeof']);
const OPS = ['+=', '-=', '*=', '/=', '%=', '^=', '**', '++', '--', '&&', '||', '==', '!=', '<=', '>=', '!~', '>>', '{', '}', '(', ')', '[', ']', ';', ',', '+', '-', '*', '/', '%', '^', '!', '>', '<', '|', '?', ':', '~', '$', '='];

const ESCAPES: Record<string, string> = { n: '\n', t: '\t', r: '\r', '\\': '\\', '"': '"', '/': '/', a: '\u0007', b: '\b', f: '\f', v: '\v' };
/** Backslash escapes in a string literal or a -v value. */
function unescape(s: string): string {
  return s.replace(/\\(.)/gs, (_, c: string) => ESCAPES[c] ?? `\\${c}`);
}

function regexAllowed(prev: Tok | undefined): boolean {
  if (!prev) return true;
  if (prev.k === 'num' || prev.k === 'str' || prev.k === 're' || prev.k === 'name' || prev.k === 'builtin') return false;
  if (prev.k === 'op' && [')', ']', '$', '++', '--'].includes(prev.v)) return false;
  return true;
}

function tokenize(src: string): Tok[] {
  const toks: Tok[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i]!;
    if (c === ' ' || c === '\t' || c === '\r') {
      i++;
      continue;
    }
    if (c === '\\' && src[i + 1] === '\n') {
      i += 2;
      continue;
    }
    if (c === '#') {
      while (i < src.length && src[i] !== '\n') i++;
      continue;
    }
    if (c === '\n') {
      toks.push({ k: 'nl', at: i });
      i++;
      continue;
    }
    const at = i;
    if (/[0-9]/.test(c) || (c === '.' && /[0-9]/.test(src[i + 1] ?? ''))) {
      const m = /^(?:\d+\.?\d*(?:[eE][-+]?\d+)?|\.\d+(?:[eE][-+]?\d+)?)/.exec(src.slice(i))!;
      toks.push({ k: 'num', v: Number(m[0]), at });
      i += m[0].length;
      continue;
    }
    if (c === '"') {
      let j = i + 1;
      let raw = '';
      while (j < src.length && src[j] !== '"') {
        if (src[j] === '\n') throw syntax(j, 'unterminated string');
        if (src[j] === '\\' && j + 1 < src.length) {
          raw += src[j]! + src[j + 1]!;
          j += 2;
        } else raw += src[j++]!;
      }
      if (j >= src.length) throw syntax(at, 'unterminated string');
      toks.push({ k: 'str', v: unescape(raw), at });
      i = j + 1;
      continue;
    }
    if (c === '/' && regexAllowed(toks[toks.length - 1])) {
      let j = i + 1;
      let raw = '';
      let inClass = false;
      while (j < src.length && (inClass || src[j] !== '/')) {
        const d = src[j]!;
        if (d === '\n') throw syntax(j, 'unterminated regexp');
        if (d === '\\' && j + 1 < src.length) {
          raw += src[j + 1] === '/' ? '/' : d + src[j + 1]!;
          j += 2;
          continue;
        }
        if (d === '[') inClass = true;
        else if (d === ']') inClass = false;
        raw += d;
        j++;
      }
      if (j >= src.length) throw syntax(at, 'unterminated regexp');
      toks.push({ k: 're', v: raw, at });
      i = j + 1;
      continue;
    }
    if (/[A-Za-z_]/.test(c)) {
      const m = /^[A-Za-z_][A-Za-z0-9_]*/.exec(src.slice(i))!;
      const w = m[0];
      if (KEYWORDS.has(w)) toks.push({ k: 'kw', v: w, at });
      else if (BUILTINS.has(w)) toks.push({ k: 'builtin', v: w, at });
      else if (OTHER_BUILTINS.has(w)) throw unsupported(`${w}()`, at);
      else toks.push({ k: 'name', v: w, at });
      i += w.length;
      continue;
    }
    const op = OPS.find((o) => src.startsWith(o, i));
    if (!op) throw syntax(at, `invalid char '${c}' in expression`);
    toks.push({ k: 'op', v: op === '**' ? '^' : op, at });
    i += op.length;
  }
  toks.push({ k: 'eof', at: src.length });
  return toks;
}

// ------------------------------------------------------------------ the tree

type Expr =
  | { t: 'num'; v: number }
  | { t: 'str'; v: string }
  | { t: 're'; re: RegExp }
  | { t: 'var'; name: string; at: number }
  | { t: 'idx'; name: string; key: Expr; at: number }
  | { t: 'field'; e: Expr }
  | { t: 'assign'; op: string; target: Expr; e: Expr }
  | { t: 'incdec'; op: '++' | '--'; prefix: boolean; target: Expr }
  | { t: 'bin'; op: string; a: Expr; b: Expr }
  | { t: 'and' | 'or'; a: Expr; b: Expr }
  | { t: 'not' | 'neg' | 'pos'; e: Expr }
  | { t: 'match'; neg: boolean; a: Expr; re: Expr }
  | { t: 'cond'; c: Expr; a: Expr; b: Expr }
  | { t: 'in'; key: Expr; arr: string; at: number }
  | { t: 'call'; name: string; args: Expr[]; at: number }
  | { t: 'group'; e: Expr }
  | { t: 'list'; items: Expr[]; at: number };

type Stmt =
  | { s: 'print' | 'printf'; args: Expr[]; at: number }
  | { s: 'expr'; e: Expr }
  | { s: 'if'; c: Expr; then: Stmt; else?: Stmt }
  | { s: 'while'; c: Expr; body: Stmt }
  | { s: 'for'; init?: Expr; c?: Expr; step?: Expr; body: Stmt }
  | { s: 'forin'; v: Expr; arr: string; body: Stmt }
  | { s: 'block'; body: Stmt[] }
  | { s: 'next' | 'break' | 'continue' }
  | { s: 'exit'; e?: Expr }
  | { s: 'delete'; name: string; key?: Expr; at: number };

interface Item {
  kind: 'begin' | 'end' | 'main';
  pattern?: Expr;
  /** undefined: print $0 */
  action?: Stmt[];
}

const lvalue = (e: Expr): boolean => e.t === 'var' || e.t === 'idx' || e.t === 'field';

// POSIX bracket classes, which JavaScript does not know
const CLASSES: Record<string, string> = {
  alpha: 'A-Za-z', digit: '0-9', alnum: 'A-Za-z0-9', upper: 'A-Z', lower: 'a-z', space: ' \\t\\n\\r\\f\\v',
  blank: ' \\t', punct: '!-\\/:-@\\[-`{-~', xdigit: '0-9A-Fa-f', print: ' -~', graph: '!-~', cntrl: '\\x00-\\x1f\\x7f',
};
function compileRe(source: string, at = -1): RegExp {
  const js = source.replace(/\[:([a-z]+):\]/g, (m, name: string) => (Object.hasOwn(CLASSES, name) ? CLASSES[name]! : m));
  const re = safeRegExp(js);
  if (!re) throw at >= 0 ? syntax(at, `invalid regexp: /${source}/`) : fatal(`invalid regexp: /${source}/`);
  return re;
}

class Parser {
  private i = 0;
  constructor(private readonly toks: Tok[]) {}

  private get peek(): Tok {
    return this.toks[this.i]!;
  }
  private next(): Tok {
    return this.toks[this.i++]!;
  }
  private isOp(v: string, tok = this.peek): boolean {
    return tok.k === 'op' && tok.v === v;
  }
  private isKw(v: string, tok = this.peek): boolean {
    return tok.k === 'kw' && tok.v === v;
  }
  private expectOp(v: string): void {
    if (!this.isOp(v)) throw syntax(this.peek.at);
    this.i++;
  }
  /** a getter's narrowing does not carry over in TypeScript, so the end is asked for afresh */
  private atEnd(): boolean {
    return this.toks[this.i]!.k === 'eof';
  }
  private skipNl(): void {
    while (this.peek.k === 'nl') this.i++;
  }
  private skipTerms(): void {
    while (this.peek.k === 'nl' || this.isOp(';')) this.i++;
  }

  program(): Item[] {
    const items: Item[] = [];
    this.skipTerms();
    while (this.peek.k !== 'eof') {
      const tok = this.peek;
      if (this.isKw('BEGIN') || this.isKw('END')) {
        this.i++;
        this.skipNl();
        if (!this.isOp('{')) throw syntax(this.peek.at, `${tok.k === 'kw' ? tok.v : ''} blocks must have an action part`);
        items.push({ kind: tok.k === 'kw' && tok.v === 'BEGIN' ? 'begin' : 'end', action: this.block() });
      } else if (this.isKw('function') || this.isKw('func')) {
        throw unsupported('function', tok.at);
      } else if (this.isKw('BEGINFILE') || this.isKw('ENDFILE')) {
        throw unsupported(tok.k === 'kw' ? tok.v : '', tok.at);
      } else if (this.isOp('{')) {
        items.push({ kind: 'main', action: this.block() });
      } else {
        const pattern = this.expr(false);
        if (this.isOp(',')) throw unsupported('pattern1, pattern2', this.peek.at);
        if (this.isOp('{')) items.push({ kind: 'main', pattern, action: this.block() });
        else {
          items.push({ kind: 'main', pattern });
          // a pattern without an action ends at a newline, a semicolon or the end
          if (!(this.peek.k === 'nl' || this.isOp(';') || this.atEnd())) throw syntax(this.peek.at);
        }
      }
      this.skipTerms();
    }
    return items;
  }

  private block(): Stmt[] {
    this.expectOp('{');
    const body: Stmt[] = [];
    for (;;) {
      this.skipTerms();
      if (this.isOp('}')) break;
      if (this.peek.k === 'eof') throw syntax(this.peek.at, 'unexpected newline or end of string');
      body.push(this.stmt());
    }
    this.i++;
    return body;
  }

  /** After a simple statement: a newline, a semicolon, or the end of the block. */
  private endSimple(): void {
    if (this.peek.k === 'nl' || this.isOp(';')) {
      this.i++;
      return;
    }
    if (this.isOp('}') || this.peek.k === 'eof') return;
    throw syntax(this.peek.at);
  }

  private stmt(): Stmt {
    const tok = this.peek;
    if (this.isOp('{')) return { s: 'block', body: this.block() };
    if (tok.k === 'kw') {
      switch (tok.v) {
        case 'if': {
          this.i++;
          this.expectOp('(');
          const c = this.expr(false);
          this.expectOp(')');
          this.skipNl();
          const then = this.stmt();
          const save = this.i;
          this.skipTerms();
          if (this.isKw('else')) {
            this.i++;
            this.skipNl();
            return { s: 'if', c, then, else: this.stmt() };
          }
          this.i = save;
          return { s: 'if', c, then };
        }
        case 'while': {
          this.i++;
          this.expectOp('(');
          const c = this.expr(false);
          this.expectOp(')');
          if (this.isOp(';')) {
            this.i++;
            return { s: 'while', c, body: { s: 'block', body: [] } };
          }
          this.skipNl();
          return { s: 'while', c, body: this.stmt() };
        }
        case 'for': {
          this.i++;
          this.expectOp('(');
          // for (k in arr)
          const a = this.toks[this.i]!;
          const b = this.toks[this.i + 1]!;
          const c = this.toks[this.i + 2]!;
          const d = this.toks[this.i + 3]!;
          if (a.k === 'name' && this.isKw('in', b) && c.k === 'name' && this.isOp(')', d)) {
            this.i += 4;
            this.skipNl();
            return { s: 'forin', v: { t: 'var', name: a.v, at: a.at }, arr: c.v, body: this.stmt() };
          }
          const init = this.isOp(';') ? undefined : this.expr(false);
          this.expectOp(';');
          this.skipNl();
          const cond = this.isOp(';') ? undefined : this.expr(false);
          this.expectOp(';');
          this.skipNl();
          const step = this.isOp(')') ? undefined : this.expr(false);
          this.expectOp(')');
          if (this.isOp(';')) {
            this.i++;
            return { s: 'for', ...(init ? { init } : {}), ...(cond ? { c: cond } : {}), ...(step ? { step } : {}), body: { s: 'block', body: [] } };
          }
          this.skipNl();
          return { s: 'for', ...(init ? { init } : {}), ...(cond ? { c: cond } : {}), ...(step ? { step } : {}), body: this.stmt() };
        }
        case 'print':
        case 'printf': {
          this.i++;
          let args: Expr[] = [];
          const redirect = () => this.isOp('>') || this.isOp('>>') || this.isOp('|');
          if (!redirect() && !(this.peek.k === 'nl' || this.isOp(';') || this.isOp('}') || this.peek.k === 'eof')) {
            args = this.exprList(true);
            if (args.length === 1 && args[0]!.t === 'list') args = args[0].items;
          }
          if (redirect()) throw unsupported(`${tok.v} ${(this.peek as { v: string }).v}`, this.peek.at);
          if (tok.v === 'printf' && args.length === 0) throw syntax(this.peek.at);
          this.endSimple();
          return { s: tok.v, args, at: tok.at };
        }
        case 'next':
        case 'break':
        case 'continue':
          this.i++;
          this.endSimple();
          return { s: tok.v };
        case 'exit': {
          this.i++;
          const e = this.peek.k === 'nl' || this.isOp(';') || this.isOp('}') || this.peek.k === 'eof' ? undefined : this.expr(false);
          this.endSimple();
          return e ? { s: 'exit', e } : { s: 'exit' };
        }
        case 'delete': {
          this.i++;
          const n = this.next();
          if (n.k !== 'name') throw syntax(n.at);
          let key: Expr | undefined;
          if (this.isOp('[')) {
            this.i++;
            key = this.expr(false);
            if (this.isOp(',')) throw unsupported('a[i, j]', this.peek.at);
            this.expectOp(']');
          }
          this.endSimple();
          return key ? { s: 'delete', name: n.v, key, at: n.at } : { s: 'delete', name: n.v, at: n.at };
        }
        case 'getline':
        case 'return':
        case 'do':
        case 'nextfile':
        case 'function':
        case 'func':
          throw unsupported(tok.v, tok.at);
        default:
          throw syntax(tok.at);
      }
    }
    const e = this.expr(false);
    this.endSimple();
    return { s: 'expr', e };
  }

  private exprList(noGt: boolean): Expr[] {
    const out = [this.expr(noGt)];
    while (this.isOp(',')) {
      this.i++;
      this.skipNl();
      out.push(this.expr(noGt));
    }
    return out;
  }

  expr(noGt: boolean): Expr {
    const lhs = this.ternary(noGt);
    const tok = this.peek;
    if (tok.k === 'op' && ['=', '+=', '-=', '*=', '/=', '%=', '^='].includes(tok.v)) {
      if (!lvalue(lhs)) throw syntax(tok.at, 'assignment to something that is not a variable');
      this.i++;
      this.skipNl();
      return { t: 'assign', op: tok.v, target: lhs, e: this.expr(noGt) };
    }
    return lhs;
  }

  private ternary(noGt: boolean): Expr {
    const c = this.or(noGt);
    if (!this.isOp('?')) return c;
    this.i++;
    this.skipNl();
    const a = this.expr(noGt);
    this.skipNl();
    this.expectOp(':');
    this.skipNl();
    const b = this.expr(noGt);
    return { t: 'cond', c, a, b };
  }

  private or(noGt: boolean): Expr {
    let a = this.and(noGt);
    while (this.isOp('||')) {
      this.i++;
      this.skipNl();
      a = { t: 'or', a, b: this.and(noGt) };
    }
    return a;
  }

  private and(noGt: boolean): Expr {
    let a = this.inExpr(noGt);
    while (this.isOp('&&')) {
      this.i++;
      this.skipNl();
      a = { t: 'and', a, b: this.inExpr(noGt) };
    }
    return a;
  }

  private inExpr(noGt: boolean): Expr {
    let a = this.match(noGt);
    while (this.isKw('in')) {
      this.i++;
      const n = this.next();
      if (n.k !== 'name') throw syntax(n.at);
      if (a.t === 'list') throw unsupported('(i, j) in a', n.at);
      a = { t: 'in', key: a, arr: n.v, at: n.at };
    }
    return a;
  }

  private match(noGt: boolean): Expr {
    let a = this.rel(noGt);
    while (this.isOp('~') || this.isOp('!~')) {
      const neg = (this.next() as { v: string }).v === '!~';
      a = { t: 'match', neg, a, re: this.rel(noGt) };
    }
    return a;
  }

  private rel(noGt: boolean): Expr {
    const a = this.concat(noGt);
    const tok = this.peek;
    if (tok.k === 'op' && ['<', '<=', '==', '!=', '>=', '>'].includes(tok.v) && !(noGt && tok.v === '>')) {
      this.i++;
      return { t: 'bin', op: tok.v, a, b: this.concat(noGt) };
    }
    return a;
  }

  private startsConcat(tok: Tok): boolean {
    if (tok.k === 'num' || tok.k === 'str' || tok.k === 'name' || tok.k === 'builtin') return true;
    // not - + ! or ++: `a -1` is a subtraction, as in awk
    return tok.k === 'op' && (tok.v === '$' || tok.v === '(');
  }

  private concat(noGt: boolean): Expr {
    let a = this.additive(noGt);
    while (this.startsConcat(this.peek)) a = { t: 'bin', op: 'concat', a, b: this.additive(noGt) };
    return a;
  }

  private additive(noGt: boolean): Expr {
    let a = this.mul(noGt);
    while (this.isOp('+') || this.isOp('-')) {
      const op = (this.next() as { v: string }).v;
      a = { t: 'bin', op, a, b: this.mul(noGt) };
    }
    return a;
  }

  private mul(noGt: boolean): Expr {
    let a = this.unary(noGt);
    while (this.isOp('*') || this.isOp('/') || this.isOp('%')) {
      const op = (this.next() as { v: string }).v;
      a = { t: 'bin', op, a, b: this.unary(noGt) };
    }
    return a;
  }

  private unary(noGt: boolean): Expr {
    if (this.isOp('!')) {
      this.i++;
      return { t: 'not', e: this.unary(noGt) };
    }
    if (this.isOp('-')) {
      this.i++;
      return { t: 'neg', e: this.unary(noGt) };
    }
    if (this.isOp('+')) {
      this.i++;
      return { t: 'pos', e: this.unary(noGt) };
    }
    return this.power(noGt);
  }

  private power(noGt: boolean): Expr {
    const a = this.postfix(noGt);
    if (this.isOp('^')) {
      this.i++;
      // right-associative, and binds tighter than a unary minus on its left: -2^2 is -4
      const b = this.isOp('-') ? (this.i++, { t: 'neg' as const, e: this.power(noGt) }) : this.power(noGt);
      return { t: 'bin', op: '^', a, b };
    }
    return a;
  }

  private postfix(noGt: boolean): Expr {
    const e = this.primary(noGt);
    if (lvalue(e) && (this.isOp('++') || this.isOp('--'))) {
      const op = (this.next() as { v: string }).v as '++' | '--';
      return { t: 'incdec', op, prefix: false, target: e };
    }
    return e;
  }

  private primary(noGt: boolean): Expr {
    const tok = this.next();
    switch (tok.k) {
      case 'num':
        return { t: 'num', v: tok.v };
      case 'str':
        return { t: 'str', v: tok.v };
      case 're':
        return { t: 're', re: compileRe(tok.v, tok.at) };
      case 'name':
        // name( without a space is a call of a user-defined function, which this awk has none of
        if (this.isOp('(') && this.peek.at === tok.at + tok.v.length) throw syntax(tok.at, `function \`${tok.v}' not defined`);
        if (this.isOp('[')) {
          this.i++;
          const key = this.expr(false);
          if (this.isOp(',')) throw unsupported('a[i, j]', this.peek.at);
          this.expectOp(']');
          return { t: 'idx', name: tok.v, key, at: tok.at };
        }
        return { t: 'var', name: tok.v, at: tok.at };
      case 'builtin': {
        if (!this.isOp('(')) {
          if (tok.v === 'length') return { t: 'call', name: 'length', args: [], at: tok.at };
          throw syntax(this.peek.at);
        }
        this.i++;
        const args = this.isOp(')') ? [] : this.exprList(false);
        this.expectOp(')');
        return { t: 'call', name: tok.v, args, at: tok.at };
      }
      case 'kw':
        if (tok.v === 'getline') throw unsupported('getline', tok.at);
        throw syntax(tok.at);
      case 'op':
        if (tok.v === '$') {
          // $ binds tighter than ++ on its right: $i++ is ($i)++, $++i increments i first
          if (this.isOp('++') || this.isOp('--')) {
            const op = (this.next() as { v: string }).v as '++' | '--';
            const target = this.primary(noGt);
            if (!lvalue(target)) throw syntax(tok.at);
            return { t: 'field', e: { t: 'incdec', op, prefix: true, target } };
          }
          if (this.isOp('-')) {
            this.i++;
            return { t: 'field', e: { t: 'neg', e: this.primary(noGt) } };
          }
          return { t: 'field', e: this.primary(noGt) };
        }
        if (tok.v === '++' || tok.v === '--') {
          const target = this.primary(noGt);
          if (!lvalue(target)) throw syntax(tok.at);
          return { t: 'incdec', op: tok.v, prefix: true, target };
        }
        if (tok.v === '(') {
          this.skipNl();
          const items = this.exprList(false);
          this.skipNl();
          this.expectOp(')');
          return items.length === 1 ? { t: 'group', e: items[0]! } : { t: 'list', items, at: tok.at };
        }
        if (tok.v === '-') return { t: 'neg', e: this.unary(noGt) };
        if (tok.v === '!') return { t: 'not', e: this.unary(noGt) };
        throw syntax(tok.at);
      case 'nl':
      case 'eof':
        throw syntax(tok.at, 'unexpected newline or end of string');
    }
  }
}

/** Parse a program; throws AwkError. Exported for the tests. */
export function parseAwk(src: string): Item[] {
  return new Parser(tokenize(src)).program();
}

// ------------------------------------------------------------------ running it

class Next {}
class Exit {
  constructor(readonly code: number) {}
}
class Break {}
class Continue {}
class Full {}

const SPECIAL = new Set(['NR', 'NF', 'FNR', 'FS', 'OFS', 'ORS', 'FILENAME', 'SUBSEP', 'RS', 'CONVFMT', 'OFMT', 'RSTART', 'RLENGTH']);

class Machine {
  steps = 0;
  vars = new Map<string, V>([
    ['FS', ' '],
    ['OFS', ' '],
    ['ORS', '\n'],
    ['SUBSEP', '\u001c'],
    ['NR', 0],
    ['FNR', 0],
    ['FILENAME', ''],
  ]);
  arrays = new Map<string, Map<string, V>>();
  entries = 0;
  record = '';
  fields: string[] | null = null;
  out: string[] = [];
  outChars = 0;
  partial = '';
  /** the FS the current record was read with: a new FS applies from the next record, as in awk */
  recordFS = ' ';
  private reCache = new Map<string, RegExp>();

  /** Work on a string costs steps by its length, so a long string cannot buy time cheaply. */
  spend(chars: number): void {
    this.steps += Math.floor(chars / CHARS_PER_STEP);
    if (this.steps > STEP_LIMIT) throw new AwkError('budget', '');
  }

  // ---- output
  write(text: string): void {
    this.spend(text.length);
    this.outChars += text.length;
    if (this.outChars > MAX_OUT_CHARS) throw new Full();
    if (!text.includes('\n')) {
      // a line still being written (printf without a newline) is a string like any other
      this.partial = this.guard(this.partial + text);
      return;
    }
    const parts = (this.partial + text).split('\n');
    this.partial = this.guard(parts.pop()!);
    for (const p of parts) {
      if (this.out.length >= MAX_OUT) throw new Full();
      this.out.push(p);
    }
  }
  flush(): void {
    if (this.partial !== '') {
      if (this.out.length < MAX_OUT) this.out.push(this.partial);
      this.partial = '';
    }
  }

  // ---- records and fields
  setRecord(text: string): void {
    this.record = text;
    this.recordFS = str(this.vars.get('FS'));
    this.fields = null;
  }
  private split(text: string, fs: string): string[] {
    this.spend(text.length);
    if (fs === ' ') {
      const t = text.replace(/^[ \t\n]+|[ \t\n]+$/g, '');
      return t === '' ? [] : t.split(/[ \t\n]+/);
    }
    if (text === '') return [];
    if (fs === '') return [...text];
    if (fs.length === 1 && fs !== '\\') return text.split(fs);
    return splitRe(text, this.regex(fs));
  }
  private ensureFields(): string[] {
    if (!this.fields) {
      this.fields = this.split(this.record, this.recordFS);
      if (this.fields.length > MAX_FIELDS) this.fields.length = MAX_FIELDS;
    }
    return this.fields;
  }
  getField(i: number): V {
    if (i === 0) return new StrNum(this.record);
    const f = this.ensureFields();
    return i <= f.length ? new StrNum(f[i - 1]!) : undefined;
  }
  setField(i: number, v: V): void {
    const s = str(v);
    if (i === 0) {
      this.setRecord(s);
      return;
    }
    if (i > MAX_FIELDS) throw fatal(`field $${i}: this awk keeps at most ${MAX_FIELDS} fields`);
    const f = this.ensureFields();
    while (f.length < i) f.push('');
    f[i - 1] = s;
    this.record = f.join(str(this.vars.get('OFS')));
    this.guard(this.record);
  }
  fieldIndex(e: Expr): number {
    const n = Math.trunc(num(this.value(e)));
    if (n < 0 || Number.isNaN(n)) throw fatal(`attempt to access field ${n}`);
    return n;
  }

  // ---- variables
  private scalarName(name: string): void {
    if (this.arrays.has(name)) throw fatal(`attempt to use array \`${name}' in a scalar context`);
  }
  array(name: string): Map<string, V> {
    if (SPECIAL.has(name) || (this.vars.has(name) && this.vars.get(name) !== undefined)) throw fatal(`attempt to use scalar \`${name}' as an array`);
    let a = this.arrays.get(name);
    if (!a) {
      a = new Map();
      this.arrays.set(name, a);
    }
    return a;
  }
  getVar(name: string): V {
    this.scalarName(name);
    if (name === 'NF') return this.ensureFields().length;
    return this.vars.get(name);
  }
  setVar(name: string, v: V): void {
    this.scalarName(name);
    if (name === 'NF') {
      const n = Math.max(0, Math.min(MAX_FIELDS, Math.trunc(num(v))));
      const f = this.ensureFields();
      f.length = n;
      for (let k = 0; k < n; k++) f[k] ??= '';
      this.record = f.join(str(this.vars.get('OFS')));
      return;
    }
    this.vars.set(name, v);
  }
  setIn(a: Map<string, V>, key: string, v: V): void {
    if (!a.has(key)) {
      if (++this.entries > MAX_ENTRIES) throw fatal(`more than ${MAX_ENTRIES} array elements`);
    }
    a.set(key, v);
  }

  private get(target: Expr): V {
    if (target.t === 'var') return this.getVar(target.name);
    if (target.t === 'idx') {
      const a = this.array(target.name);
      const k = str(this.value(target.key));
      // reading an element creates it, as in awk
      if (!a.has(k)) this.setIn(a, k, undefined);
      return a.get(k);
    }
    if (target.t === 'field') return this.getField(this.fieldIndex(target.e));
    return this.value(target);
  }
  private set(target: Expr, v: V): V {
    if (target.t === 'var') this.setVar(target.name, v);
    else if (target.t === 'idx') this.setIn(this.array(target.name), str(this.value(target.key)), v);
    else if (target.t === 'field') this.setField(this.fieldIndex(target.e), v);
    return v;
  }

  regex(source: string): RegExp {
    let re = this.reCache.get(source);
    if (!re) {
      re = compileRe(source);
      if (this.reCache.size < 256) this.reCache.set(source, re);
    }
    return re;
  }
  private guard(s: string): string {
    if (s.length > MAX_STRING) throw new AwkError('long', '');
    return s;
  }

  // ---- expressions
  value(e: Expr): V {
    if (++this.steps > STEP_LIMIT) throw new AwkError('budget', '');
    switch (e.t) {
      case 'num':
        return e.v;
      case 'str':
        return e.v;
      case 're':
        return e.re.test(this.record) ? 1 : 0;
      case 'var':
      case 'idx':
      case 'field':
        return this.get(e);
      case 'group':
        return this.value(e.e);
      case 'list':
        throw syntax(e.at);
      case 'assign': {
        if (e.op === '=') {
          const v = this.value(e.e);
          return this.set(e.target, typeof v === 'string' ? this.guard(v) : v);
        }
        const rhs = num(this.value(e.e));
        const cur = num(this.get(e.target));
        return this.set(e.target, arith(e.op.slice(0, 1), cur, rhs));
      }
      case 'incdec': {
        const cur = num(this.get(e.target));
        const nv = e.op === '++' ? cur + 1 : cur - 1;
        this.set(e.target, nv);
        return e.prefix ? nv : cur;
      }
      case 'bin': {
        if (e.op === 'concat') {
          const joined = this.guard(str(this.value(e.a)) + str(this.value(e.b)));
          this.spend(joined.length);
          return joined;
        }
        const a = this.value(e.a);
        const b = this.value(e.b);
        switch (e.op) {
          case '<':
            return compare(a, b) < 0 ? 1 : 0;
          case '<=':
            return compare(a, b) <= 0 ? 1 : 0;
          case '>':
            return compare(a, b) > 0 ? 1 : 0;
          case '>=':
            return compare(a, b) >= 0 ? 1 : 0;
          case '==':
            return compare(a, b) === 0 ? 1 : 0;
          case '!=':
            return compare(a, b) !== 0 ? 1 : 0;
          default:
            return arith(e.op, num(a), num(b));
        }
      }
      case 'and':
        return truthy(this.value(e.a)) && truthy(this.value(e.b)) ? 1 : 0;
      case 'or':
        return truthy(this.value(e.a)) || truthy(this.value(e.b)) ? 1 : 0;
      case 'not':
        return truthy(this.value(e.e)) ? 0 : 1;
      case 'neg':
        return -num(this.value(e.e));
      case 'pos':
        return num(this.value(e.e));
      case 'match': {
        const s = str(this.value(e.a));
        const re = e.re.t === 're' ? e.re.re : this.regex(str(this.value(e.re)));
        this.spend(s.length);
        return re.test(s) !== e.neg ? 1 : 0;
      }
      case 'cond':
        return truthy(this.value(e.c)) ? this.value(e.a) : this.value(e.b);
      case 'in':
        return this.array(e.arr).has(str(this.value(e.key))) ? 1 : 0;
      case 'call':
        return this.call(e);
    }
  }

  private call(e: Extract<Expr, { t: 'call' }>): V {
    const arg = (k: number): V => (e.args[k] ? this.value(e.args[k]!) : undefined);
    const want = (min: number, max: number) => {
      if (e.args.length < min || e.args.length > max) throw syntax(e.at, `${e.name}: wrong number of arguments`);
    };
    switch (e.name) {
      case 'length': {
        want(0, 1);
        const a0 = e.args[0];
        const text = a0 ? (a0.t === 'var' && this.arrays.has(a0.name) ? null : str(this.value(a0))) : this.record;
        if (text === null) return this.arrays.get((a0 as { name: string }).name)!.size;
        this.spend(text.length);
        return [...text].length;
      }
      case 'substr': {
        want(2, 3);
        const whole = str(arg(0));
        this.spend(whole.length);
        const chars = [...whole];
        const m = Math.round(num(arg(1)));
        let start = m;
        let end = e.args.length === 3 ? m + Math.round(num(arg(2))) : chars.length + 1;
        if (Number.isNaN(start) || Number.isNaN(end)) return '';
        if (start < 1) start = 1;
        if (end > chars.length + 1) end = chars.length + 1;
        return end > start ? chars.slice(start - 1, end - 1).join('') : '';
      }
      case 'index': {
        want(2, 2);
        const hay = str(arg(0));
        this.spend(hay.length);
        return hay.indexOf(str(arg(1))) + 1;
      }
      case 'tolower':
        want(1, 1);
        return str(arg(0)).toLowerCase();
      case 'toupper':
        want(1, 1);
        return str(arg(0)).toUpperCase();
      case 'int':
        want(1, 1);
        return Math.trunc(num(arg(0)));
      case 'sprintf':
        if (e.args.length < 1) throw syntax(e.at, 'sprintf: no format');
        return this.guard(this.format(e.args));
      case 'split': {
        want(2, 3);
        const target = e.args[1]!;
        if (target.t !== 'var') throw syntax(e.at, 'split: second argument is not an array');
        const s = str(arg(0));
        let parts: string[];
        const sep = e.args[2];
        if (sep?.t === 're') {
          this.spend(s.length);
          parts = s === '' ? [] : splitRe(s, sep.re);
        }
        else parts = this.split(s, sep ? str(this.value(sep)) : str(this.vars.get('FS')));
        const a = this.array(target.name);
        this.entries -= a.size;
        a.clear();
        this.spend(parts.length * CHARS_PER_STEP);
        parts.slice(0, MAX_FIELDS).forEach((p, k) => this.setIn(a, String(k + 1), new StrNum(p)));
        return Math.min(parts.length, MAX_FIELDS);
      }
    }
    throw unsupported(`${e.name}()`, e.at);
  }

  /** printf's and sprintf's format: %d %i %o %x %X %u %c %s %e %E %f %F %g %G %%, with flags, width and precision. */
  format(args: Expr[]): string {
    const fmt = str(this.value(args[0]!));
    let k = 1;
    const nextArg = (): V => {
      if (k >= args.length) throw fatal('not enough arguments to satisfy format string');
      return this.value(args[k++]!);
    };
    return fmt.replace(/%([-+ 0#]*)(\*|\d+)?(?:\.(\*|\d*))?([diouxXcseEfFgG%])/g, (whole, fl: string, w: string | undefined, p: string | undefined, conv: string) => {
      if (conv === '%') return '%';
      const width = w === '*' ? Math.trunc(num(nextArg())) : w ? Number(w) : 0;
      const precRaw = p === '*' ? String(Math.trunc(num(nextArg()))) : p;
      // a negative precision from * means none was given, as in C
      const precNum = precRaw === undefined ? undefined : precRaw === '' ? 0 : Number(precRaw);
      const prec = precNum !== undefined && precNum < 0 ? undefined : precNum;
      if (Math.abs(width) > 1000 || (prec ?? 0) > 1000) throw fatal('format width too large');
      const left = fl.includes('-') || width < 0;
      const v = nextArg();
      let body: string;
      let numeric = true;
      let sign = '';
      switch (conv) {
        case 'd':
        case 'i':
        case 'u': {
          const n = Math.trunc(num(v));
          sign = n < 0 ? '-' : fl.includes('+') ? '+' : fl.includes(' ') ? ' ' : '';
          body = String(Math.abs(n));
          if (prec !== undefined) body = body.padStart(prec, '0');
          break;
        }
        case 'o':
        case 'x':
        case 'X': {
          const n = Math.abs(Math.trunc(num(v)));
          body = n.toString(conv === 'o' ? 8 : 16);
          if (conv === 'X') body = body.toUpperCase();
          if (prec !== undefined) body = body.padStart(prec, '0');
          break;
        }
        case 'e':
        case 'E':
        case 'f':
        case 'F':
        case 'g':
        case 'G': {
          const n = num(v);
          sign = n < 0 || Object.is(n, -0) ? '-' : fl.includes('+') ? '+' : fl.includes(' ') ? ' ' : '';
          const a = Math.abs(n);
          const pr = prec ?? 6;
          if (conv === 'f' || conv === 'F') body = Number.isFinite(a) ? a.toFixed(Math.min(pr, 100)) : 'inf';
          else if (conv === 'e' || conv === 'E') {
            const [m, x] = a.toExponential(Math.min(pr, 100)).split('e') as [string, string];
            const xv = Number(x);
            body = `${m}e${xv < 0 ? '-' : '+'}${String(Math.abs(xv)).padStart(2, '0')}`;
            if (conv === 'E') body = body.toUpperCase();
          } else body = fmtG(a, pr === 0 ? 1 : pr, conv === 'G', fl.includes('#'));
          break;
        }
        case 'c':
          numeric = false;
          // a number, or input that looks like one ("65" from a field), is a character code
          body = typeof v === 'number' || (v instanceof StrNum && NUMERIC.test(v.s)) ? String.fromCodePoint(Math.max(0, Math.min(0x10ffff, Math.trunc(num(v))))) : ([...str(v)][0] ?? '');
          break;
        default:
          numeric = false;
          body = str(v);
          if (prec !== undefined) body = [...body].slice(0, prec).join('');
      }
      const absWidth = Math.abs(width);
      const len = [...sign].length + [...body].length;
      if (len >= absWidth) return sign + body;
      if (left) return sign + body + ' '.repeat(absWidth - len);
      if (numeric && fl.includes('0') && prec === undefined) return sign + '0'.repeat(absWidth - len) + body;
      return ' '.repeat(absWidth - len) + sign + body;
    });
  }

  // ---- statements
  exec(st: Stmt): void {
    if (++this.steps > STEP_LIMIT) throw new AwkError('budget', '');
    switch (st.s) {
      case 'print': {
        const ofs = str(this.vars.get('OFS'));
        const text = st.args.length === 0 ? this.record : st.args.map((a) => str(this.value(a))).join(ofs);
        this.write(this.guard(text) + str(this.vars.get('ORS')));
        return;
      }
      case 'printf':
        this.write(this.guard(this.format(st.args)));
        return;
      case 'expr':
        this.value(st.e);
        return;
      case 'if':
        if (truthy(this.value(st.c))) this.exec(st.then);
        else if (st.else) this.exec(st.else);
        return;
      case 'while':
        while (truthy(this.value(st.c))) {
          try {
            this.exec(st.body);
          } catch (x) {
            if (x instanceof Break) break;
            if (!(x instanceof Continue)) throw x;
          }
        }
        return;
      case 'for':
        if (st.init) this.value(st.init);
        while (!st.c || truthy(this.value(st.c))) {
          try {
            this.exec(st.body);
          } catch (x) {
            if (x instanceof Break) break;
            if (!(x instanceof Continue)) throw x;
          }
          if (st.step) this.value(st.step);
          // a for (;;) with nothing in it still spends steps
          if (++this.steps > STEP_LIMIT) throw new AwkError('budget', '');
        }
        return;
      case 'forin': {
        // the keys as they are now, in the order they were added
        for (const key of [...this.array(st.arr).keys()]) {
          this.set(st.v, new StrNum(key));
          try {
            this.exec(st.body);
          } catch (x) {
            if (x instanceof Break) break;
            if (!(x instanceof Continue)) throw x;
          }
        }
        return;
      }
      case 'block':
        for (const s of st.body) this.exec(s);
        return;
      case 'next':
        throw new Next();
      case 'break':
        throw new Break();
      case 'continue':
        throw new Continue();
      case 'exit':
        throw new Exit(st.e ? Math.trunc(num(this.value(st.e))) & 255 : 0);
      case 'delete': {
        const a = this.array(st.name);
        if (st.key) {
          const k = str(this.value(st.key));
          if (a.delete(k)) this.entries--;
        } else {
          this.entries -= a.size;
          a.clear();
        }
        return;
      }
    }
  }
}

/** Split on a regex as awk does: what a group in the separator matched is not a field of its own
 *  (String.prototype.split would add it). An empty match does not split. */
function splitRe(text: string, re: RegExp): string[] {
  const g = new RegExp(re.source, re.flags.includes('g') ? re.flags : `${re.flags}g`);
  const out: string[] = [];
  let last = 0;
  for (let m = g.exec(text); m; m = g.exec(text)) {
    if (m[0] === '') {
      g.lastIndex++;
      continue;
    }
    out.push(text.slice(last, m.index));
    last = m.index + m[0].length;
  }
  out.push(text.slice(last));
  return out;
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
      if (b === 0) throw fatal('division by zero attempted');
      return a / b;
    case '%':
      if (b === 0) throw fatal('division by zero attempted in `%\'');
      return a % b;
    default:
      return a ** b;
  }
}

// ------------------------------------------------------------------ the command

/** Where in the program an offset is: its line number, the line, and the column. */
function locate(src: string, at: number): { line: number; text: string; col: number } {
  const before = src.slice(0, Math.max(0, Math.min(at, src.length)));
  const line = before.split('\n').length;
  const start = before.lastIndexOf('\n') + 1;
  const end = src.indexOf('\n', start);
  return { line, text: src.slice(start, end < 0 ? undefined : end), col: Math.max(0, at - start) };
}

function errorLines(ctx: Ctx, src: string, e: AwkError): string[] {
  if (e.kind === 'budget') return [ctx.t('sh.awk_budget')];
  if (e.kind === 'long') return [ctx.t('sh.awk_long', { max: MAX_STRING })];
  if (e.kind === 'fatal') return [`awk: cmd. line:1: fatal: ${e.detail}`];
  const { line, text, col } = locate(src, e.at);
  const where = `awk: cmd. line:${line}:`;
  const caret = `${where} ${' '.repeat(col)}^ `;
  if (e.kind === 'unsupported') return [`${where} ${text}`, `${caret}${ctx.t('sh.awk_unsupported', { what: e.detail })}`];
  return [`${where} ${text}`, `${caret}${e.detail}`];
}

const ASSIGNMENT = /^[A-Za-z_][A-Za-z0-9_]*=/;

const awk: Command = (ctx, args, stdin) => {
  const usage = [`usage: ${USAGE['awk']}`];
  let fs: string | undefined;
  const assigns: string[] = [];
  let i = 0;
  // options come before the program; everything after it is a file or an assignment
  for (; i < args.length; i++) {
    const a = args[i]!;
    if (a === '--') {
      i++;
      break;
    }
    if (!a.startsWith('-') || a === '-') break;
    if (a.startsWith('-F')) {
      const v = a.length > 2 ? a.slice(2) : args[++i];
      if (v === undefined) return { out: [`awk: option requires an argument -- F`, ...usage], exit: 2, fail: true };
      fs = v === 't' ? '\t' : unescape(v);
    } else if (a.startsWith('-v')) {
      const v = a.length > 2 ? a.slice(2) : args[++i];
      if (v === undefined || !ASSIGNMENT.test(v)) return { out: [`awk: \`${v ?? ''}' argument to \`-v' not in \`var=value' form`, ...usage], exit: 2, fail: true };
      assigns.push(v);
    } else if (a === '-f' || a.startsWith('-f') || a === '--file') {
      return { out: [`awk: ${ctx.t('sh.awk_unsupported', { what: '-f progfile' })}`], exit: 2, fail: true };
    } else if (a === '--version' || a === '-V') {
      return ok(['GNU Awk 5.2.1 (a small subset: help awk)']);
    } else return { out: [`awk: invalid option -- '${a.slice(1, 2)}'`, ...usage], exit: 2, fail: true };
  }
  const src = args[i];
  if (src === undefined) return { out: usage, exit: 2, fail: true };
  const operands = args.slice(i + 1);

  let items: Item[];
  try {
    items = parseAwk(src);
  } catch (e) {
    if (e instanceof AwkError) return { out: errorLines(ctx, src, e), exit: 2, fail: true };
    throw e;
  }

  const m = new Machine();
  const assign = (text: string) => {
    const eq = text.indexOf('=');
    const name = text.slice(0, eq);
    if (name === 'NF' || name === 'NR' || name === 'FNR') m.setVar(name, Number(text.slice(eq + 1)) || 0);
    else m.setVar(name, new StrNum(unescape(text.slice(eq + 1))));
  };
  let code = 0;
  let exiting = false;
  let broken = false;
  const errors: string[] = [];
  const runItems = (kind: Item['kind']) => {
    for (const it of items) {
      if (it.kind !== kind) continue;
      if (it.pattern && !truthy(m.value(it.pattern))) continue;
      if (it.action) for (const s of it.action) m.exec(s);
      else m.exec({ s: 'print', args: [], at: 0 });
    }
  };
  try {
    if (fs !== undefined) m.setVar('FS', fs);
    for (const a of assigns) assign(a);
    try {
      runItems('begin');
    } catch (x) {
      if (x instanceof Exit) {
        code = x.code;
        exiting = true;
      } else if (!(x instanceof Next)) throw x;
    }
    const needsInput = items.some((it) => it.kind !== 'begin');
    if (needsInput && !exiting) {
      const files = operands.filter((o) => !ASSIGNMENT.test(o));
      if (files.length === 0 && stdin === null) throw new AwkError('fatal', ctx.t('sh.awk_no_input'));
      const sources: (string | null)[] = operands.length === 0 || files.length === 0 ? [...operands, null] : operands;
      let nr = 0;
      outer: for (const o of sources) {
        let lines: string[];
        let name = '';
        if (o !== null && ASSIGNMENT.test(o)) {
          assign(o);
          continue;
        }
        if (o === null || o === '-') lines = stdin ?? [];
        else {
          if (isDir(ctx.s, resolve(ctx.s.cwd, ctx.s.home, o))) {
            errors.push(`awk: warning: command line argument \`${o}' is a directory: skipped`);
            continue;
          }
          const got = fileLines(ctx, 'awk', o);
          if ('error' in got) {
            errors.push(`awk: fatal: cannot open file \`${o}' for reading: No such file or directory`);
            broken = true;
            break;
          }
          lines = got.lines;
          name = o;
        }
        m.vars.set('FILENAME', name);
        m.vars.set('FNR', 0);
        for (const line of lines) {
          nr++;
          m.vars.set('NR', nr);
          m.vars.set('FNR', num(m.vars.get('FNR')) + 1);
          m.setRecord(line);
          try {
            runItems('main');
          } catch (x) {
            if (x instanceof Next) continue;
            if (x instanceof Exit) {
              code = x.code;
              exiting = true;
              break outer;
            }
            throw x;
          }
        }
      }
    }
    if (!broken) {
      try {
        runItems('end');
      } catch (x) {
        if (x instanceof Exit) code = x.code;
        else if (!(x instanceof Next)) throw x;
      }
    }
  } catch (x) {
    if (x instanceof Full) {
      m.partial = '';
    } else if (x instanceof AwkError) {
      m.flush();
      return { out: [...m.out, ...errors, ...errorLines(ctx, src, x)], exit: 2, fail: true };
    } else if (x instanceof Break || x instanceof Continue) {
      m.flush();
      return { out: [...m.out, `awk: cmd. line:1: error: \`${x instanceof Break ? 'break' : 'continue'}' is not allowed outside a loop`], exit: 2, fail: true };
    } else throw x;
  }
  m.flush();
  const out = [...m.out, ...errors];
  if (broken) return { out, exit: 2, fail: true };
  // `exit 1` is the program's own answer, not a mistake of the player's
  return code === 0 ? ok(out) : { out, exit: code, fail: false };
};

export const AWK_COMMANDS: Record<string, Command> = { awk };
