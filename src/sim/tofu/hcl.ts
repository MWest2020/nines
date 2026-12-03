// A small HCL parser for the `tofu` command (DESIGN.md, Cloud branch, The IaC tool): the native
// syntax OpenTofu reads in *.tf files, cut down to what Nines teaches. Bodies of arguments
// (`name = value`) and blocks (`resource "nines_vm" "web_1" { ... }`), comments (#, //, /* */),
// and expressions: strings with ${...} interpolation, numbers, true/false/null, lists, objects and
// references (`nines_vm.web_1.name`, `var.region`, `local.tags`). Function calls, operators,
// conditionals, `for` expressions and heredocs are real HCL that Nines does not simulate: they
// parse to an `unsupported` node, and the command says so in plain words rather than pretending
// they are invalid.
//
// Errors use HCL's own summaries and details (hashicorp/hcl, hclsyntax), so what the player
// reads is what OpenTofu prints. Like OpenTofu, the first syntax error in a file stops it.
// Pure: no eval, nothing from the network.

export interface Diag {
  severity: 'error' | 'warning';
  summary: string;
  detail: string;
  /** the file and line the error points at, when it has one */
  file?: string;
  line?: number;
  /** the enclosing block, e.g. resource "nines_vm" "web_1" (OpenTofu's ", in ..." part) */
  context?: string;
  /** "with nines_vm.web_1," for errors about one resource instance */
  address?: string;
}

export interface Pos {
  line: number;
  col: number;
}

export type Expr =
  | { k: 'lit'; v: string | number | boolean | null; pos: Pos }
  | { k: 'tmpl'; parts: (string | Expr)[]; pos: Pos }
  | { k: 'list'; items: Expr[]; pos: Pos }
  | { k: 'obj'; items: { key: string; value: Expr }[]; pos: Pos }
  | { k: 'ref'; parts: string[]; pos: Pos }
  | { k: 'unsupported'; what: 'function' | 'operator' | 'conditional' | 'for' | 'heredoc' | 'splat'; pos: Pos };

export interface Attr {
  name: string;
  expr: Expr;
  pos: Pos;
}

export interface Block {
  type: string;
  labels: string[];
  body: Body;
  pos: Pos;
}

export interface Body {
  attrs: Attr[];
  blocks: Block[];
}

type TokType = 'ident' | 'number' | 'string' | 'heredoc' | '{' | '}' | '[' | ']' | '(' | ')' | '=' | ',' | '.' | ':' | 'op' | 'nl' | 'eof' | 'bad';

interface Tok {
  t: TokType;
  /** ident and number text, an operator, or a bad character */
  s: string;
  /** a string's parts: literal text and the source of each ${...} (with its position) */
  parts?: (string | { src: string; pos: Pos })[];
  pos: Pos;
}

class HclError extends Error {
  constructor(public diag: Diag) {
    super(diag.summary);
  }
}

const isIdStart = (c: string): boolean => /[A-Za-z_]/.test(c);
const isId = (c: string): boolean => /[A-Za-z0-9_-]/.test(c);

/** Split source into tokens. Throws HclError on a lexical error (an unterminated string, a stray quote). */
function lex(file: string, src: string, base: Pos = { line: 1, col: 1 }): Tok[] {
  const out: Tok[] = [];
  let i = 0;
  let line = base.line;
  let col = base.col;
  const bad = (summary: string, detail: string, at: Pos): never => {
    throw new HclError({ severity: 'error', summary, detail, file, line: at.line });
  };
  const adv = (n = 1) => {
    for (let k = 0; k < n; k++) {
      if (src[i] === '\n') {
        line++;
        col = 1;
      } else col++;
      i++;
    }
  };
  while (i < src.length) {
    const c = src[i]!;
    const pos = { line, col };
    if (c === ' ' || c === '\t' || c === '\r') {
      adv();
      continue;
    }
    if (c === '\n') {
      out.push({ t: 'nl', s: '\n', pos });
      adv();
      continue;
    }
    if (c === '#' || (c === '/' && src[i + 1] === '/')) {
      while (i < src.length && src[i] !== '\n') adv();
      continue;
    }
    // an unclosed /* is no comment to HCL: it scans as operators and the parser objects to them
    if (c === '/' && src[i + 1] === '*' && src.indexOf('*/', i + 2) >= 0) {
      const end = src.indexOf('*/', i + 2);
      // a block comment spanning lines still ends the line it started on
      const spans = src.slice(i, end + 2).includes('\n');
      adv(end + 2 - i);
      if (spans) out.push({ t: 'nl', s: '\n', pos });
      continue;
    }
    if (isIdStart(c)) {
      let s = '';
      while (i < src.length && isId(src[i]!)) {
        s += src[i];
        adv();
      }
      out.push({ t: 'ident', s, pos });
      continue;
    }
    if (/[0-9]/.test(c)) {
      const m = /^[0-9]+(\.[0-9]+)?([eE][+-]?[0-9]+)?/.exec(src.slice(i, i + 40))!;
      out.push({ t: 'number', s: m[0], pos });
      adv(m[0].length);
      continue;
    }
    if (c === '"') {
      adv();
      const parts: (string | { src: string; pos: Pos })[] = [];
      let lit = '';
      for (;;) {
        if (i >= src.length) bad('Unterminated template string', 'No closing marker was found for the string.', pos);
        const d = src[i]!;
        if (d === '\n') bad('Invalid multi-line string', 'Quoted strings may not be split over multiple lines. To produce a multi-line string, either use the \\n escape to represent a newline character or use the "heredoc" multi-line template syntax.', { line, col });
        if (d === '"') {
          adv();
          break;
        }
        if (d === '\\') {
          const e = src[i + 1] ?? '';
          const map: Record<string, string> = { n: '\n', t: '\t', r: '\r', '"': '"', '\\': '\\' };
          if (Object.hasOwn(map, e)) {
            lit += map[e];
            adv(2);
            continue;
          }
          if (e === 'u' && /^[0-9a-fA-F]{4}$/.test(src.slice(i + 2, i + 6))) {
            lit += String.fromCharCode(parseInt(src.slice(i + 2, i + 6), 16));
            adv(6);
            continue;
          }
          bad('Invalid escape sequence', `The symbol "${e}" is not a valid escape sequence selector.`, { line, col });
        }
        if ((d === '$' || d === '%') && src[i + 1] === d && src[i + 2] === '{') {
          lit += `${d}{`;
          adv(3);
          continue;
        }
        if (d === '$' && src[i + 1] === '{') {
          if (lit) parts.push(lit);
          lit = '';
          adv(2);
          const start = { line, col };
          let depth = 0;
          let inner = '';
          let quoted = false;
          for (;;) {
            if (i >= src.length || (src[i] === '\n' && quoted)) bad('Unclosed template interpolation sequence', 'There is no closing brace for this interpolation sequence before the end of the quoted template. This might be caused by incorrect nesting inside the given expression.', start);
            const x = src[i]!;
            if (x === '"' && src[i - 1] !== '\\') quoted = !quoted;
            if (!quoted && x === '{') depth++;
            if (!quoted && x === '}') {
              if (depth === 0) break;
              depth--;
            }
            inner += x;
            adv();
          }
          adv(); // the closing }
          parts.push({ src: inner, pos: start });
          continue;
        }
        if (d === '%' && src[i + 1] === '{') {
          // a template directive (%{ if }, %{ for }): real HCL, not simulated
          parts.push({ src: '\u0000directive', pos: { line, col } });
          adv(2);
          continue;
        }
        lit += d;
        adv();
      }
      if (lit || parts.length === 0) parts.push(lit);
      out.push({ t: 'string', s: '', parts, pos });
      continue;
    }
    if (c === '<' && src[i + 1] === '<') {
      out.push({ t: 'heredoc', s: '<<', pos });
      // skip to the end marker so the rest of the file still lexes
      const m = /^<<-?([A-Za-z_][A-Za-z0-9_-]*)/.exec(src.slice(i, i + 80));
      if (m) {
        const re = new RegExp(`\\n\\s*${m[1]}\\s*(\\n|$)`);
        const rest = src.slice(i);
        const hit = re.exec(rest);
        adv(hit ? hit.index + hit[0].length - (hit[1] === '\n' ? 1 : 0) : rest.length);
      } else adv(2);
      continue;
    }
    if ('{}[]()=,.:'.includes(c)) {
      if (c === '=' && src[i + 1] === '=') {
        out.push({ t: 'op', s: '==', pos });
        adv(2);
        continue;
      }
      if (c === '=' && src[i + 1] === '>') {
        out.push({ t: 'op', s: '=>', pos });
        adv(2);
        continue;
      }
      out.push({ t: c as TokType, s: c, pos });
      adv();
      continue;
    }
    if ('+-*/%<>!&|?'.includes(c)) {
      const two = src.slice(i, i + 2);
      const op = ['!=', '<=', '>=', '&&', '||'].includes(two) ? two : c;
      out.push({ t: 'op', s: op, pos });
      adv(op.length);
      continue;
    }
    if (c === "'") bad('Invalid character', 'Single quotes are not valid. Use double quotes (") to enclose strings.', pos);
    if (c === '`') bad('Invalid character', 'The "`" character is not valid. To create a multi-line string, use the "heredoc" syntax, like "<<EOT".', pos);
    if (c === ';') bad('Invalid character', 'The ";" character is not valid. Use newlines to separate arguments and blocks, and commas to separate items in collection values.', pos);
    if (c === '“' || c === '”') bad('Invalid character', '"Curly quotes" are not valid here. These can sometimes be inadvertently introduced when sharing code via documents or discussion forums. It might help to replace the character with a "straight quote".', pos);
    bad('Invalid character', 'This character is not used within the language.', pos);
  }
  out.push({ t: 'eof', s: '', pos: { line, col } });
  return out;
}

class Parser {
  private i = 0;
  /** the block being parsed, for OpenTofu's ", in resource ..." context */
  private ctx: string | undefined;

  constructor(private file: string, private toks: Tok[]) {}

  private peek(n = 0): Tok {
    return this.toks[Math.min(this.i + n, this.toks.length - 1)]!;
  }
  private next(): Tok {
    const t = this.peek();
    if (this.i < this.toks.length - 1) this.i++;
    return t;
  }
  private fail(summary: string, detail: string, at: Pos): never {
    throw new HclError({ severity: 'error', summary, detail, file: this.file, line: at.line, ...(this.ctx ? { context: this.ctx } : {}) });
  }
  private skipNl(): void {
    while (this.peek().t === 'nl') this.next();
  }

  body(end: '}' | 'eof', open?: Tok): Body {
    const body: Body = { attrs: [], blocks: [] };
    for (;;) {
      this.skipNl();
      const t = this.peek();
      if (t.t === end) return body;
      if (t.t === 'eof') {
        this.fail('Unclosed configuration block', 'There is no closing brace for this block before the end of the file. This may be caused by incorrect brace nesting elsewhere in this file.', open!.pos);
      }
      if (t.t === 'string') this.fail('Invalid argument name', 'Argument names must not be quoted.', t.pos);
      if (t.t !== 'ident') this.fail('Argument or block definition required', 'An argument or block definition is required here.', t.pos);
      this.next();
      if (this.peek().t === '=') {
        this.next();
        const prev = body.attrs.find((a) => a.name === t.s);
        if (prev) this.fail('Attribute redefined', `The argument "${t.s}" was already set at ${this.file}:${prev.pos.line},${prev.pos.col}-${prev.pos.col + t.s.length}. Each argument may be set only once.`, t.pos);
        const expr = this.expr();
        body.attrs.push({ name: t.s, expr, pos: t.pos });
        const after = this.peek();
        if (after.t === ',') this.fail('Unexpected comma after argument', 'Argument definitions must be separated by newlines, not commas. An argument definition must end with a newline.', after.pos);
        if (after.t !== 'nl' && after.t !== 'eof' && after.t !== end) this.fail('Missing newline after argument', 'An argument definition must end with a newline.', after.pos);
        continue;
      }
      const labels: string[] = [];
      for (;;) {
        const l = this.peek();
        if (l.t === 'string') {
          if (l.parts!.some((p) => typeof p !== 'string')) this.fail('Invalid block definition', 'Either a quoted string block label or an opening brace ("{") is expected here.', l.pos);
          labels.push(l.parts!.join(''));
          this.next();
        } else if (l.t === 'ident') {
          labels.push(l.s);
          this.next();
        } else break;
      }
      const ob = this.peek();
      if (ob.t === '=') this.fail('Invalid block definition', 'The equals sign "=" indicates an argument definition, and must not be used when defining a block.', ob.pos);
      if (ob.t !== '{') {
        if (labels.length === 0) this.fail('Argument or block definition required', 'An argument or block definition is required here. To set an argument, use the equals sign "=" to introduce the argument value.', ob.pos);
        this.fail('Invalid block definition', 'Either a quoted string block label or an opening brace ("{") is expected here.', ob.pos);
      }
      this.next();
      const outer = this.ctx;
      if (outer === undefined) this.ctx = [t.s, ...labels.map((l) => `"${l}"`)].join(' ');
      let inner: Body;
      if (this.peek().t === 'nl') inner = this.body('}', ob);
      else if (this.peek().t === '}') inner = { attrs: [], blocks: [] };
      else {
        // a single-line block: one argument at most
        const a = this.next();
        if (a.t !== 'ident' || this.peek().t !== '=') {
          if (a.t === 'ident') this.fail('Argument definition required', `A single-line block definition can contain only a single argument. If you meant to define argument "${a.s}", use an equals sign to assign it a value. To define a nested block, place it on a line of its own within its parent block.`, a.pos);
          this.fail('Argument or block definition required', 'An argument or block definition is required here.', a.pos);
        }
        this.next();
        inner = { attrs: [{ name: a.s, expr: this.expr(), pos: a.pos }], blocks: [] };
        if (this.peek().t !== '}') this.fail('Unclosed configuration block', 'There is no closing brace for this block before the end of the file. This may be caused by incorrect brace nesting elsewhere in this file.', ob.pos);
      }
      if (this.peek().t !== '}') this.fail('Unclosed configuration block', 'There is no closing brace for this block before the end of the file. This may be caused by incorrect brace nesting elsewhere in this file.', ob.pos);
      this.next();
      this.ctx = outer;
      const eol = this.peek();
      if (eol.t !== 'nl' && eol.t !== 'eof' && eol.t !== end) this.fail('Missing newline after block definition', 'A block definition must end with a newline.', eol.pos);
      body.blocks.push({ type: t.s, labels, body: inner, pos: t.pos });
    }
  }

  expr(): Expr {
    const e = this.term();
    const t = this.peek();
    if (t.t === 'op') {
      this.skipRest();
      return { k: 'unsupported', what: t.s === '?' ? 'conditional' : 'operator', pos: e.pos };
    }
    return e;
  }

  /** Step over the rest of an expression Nines does not evaluate: up to the end of the line, or a
   *  comma or closing bracket that is not inside it. */
  private skipRest(): void {
    let depth = 0;
    for (;;) {
      const t = this.peek();
      if (t.t === 'eof') return;
      if (depth === 0 && (t.t === 'nl' || t.t === ',' || t.t === ']' || t.t === '}' || t.t === ')')) return;
      if (t.t === '(' || t.t === '[' || t.t === '{') depth++;
      if (t.t === ')' || t.t === ']' || t.t === '}') depth--;
      this.next();
    }
  }

  private term(): Expr {
    const t = this.peek();
    switch (t.t) {
      case 'number':
        this.next();
        return { k: 'lit', v: Number(t.s), pos: t.pos };
      case 'string': {
        this.next();
        const parts: (string | Expr)[] = t.parts!.map((p) => {
          if (typeof p === 'string') return p;
          if (p.src === '\u0000directive') return { k: 'unsupported', what: 'for', pos: p.pos } as Expr;
          const toks = lex(this.file, p.src, p.pos);
          const sub = new Parser(this.file, toks);
          sub.ctx = this.ctx;
          sub.skipNl();
          const e = sub.expr();
          sub.skipNl();
          if (sub.peek().t !== 'eof') sub.fail('Extra characters after interpolation expression', 'Expected a closing brace to end the interpolation expression, but found extra characters.\n\nThis can happen when you include interpolation syntax for another language, such as shell scripting, but forget to escape the interpolation start token. If this is an embedded sequence for another language, escape it by starting with "$${" instead of just "${".', sub.peek().pos);
          return e;
        });
        if (parts.every((p) => typeof p === 'string')) return { k: 'lit', v: parts.join(''), pos: t.pos };
        return { k: 'tmpl', parts, pos: t.pos };
      }
      case 'heredoc':
        this.next();
        return { k: 'unsupported', what: 'heredoc', pos: t.pos };
      case '[':
        return this.list();
      case '{':
        return this.object();
      case '(': {
        this.next();
        this.skipNl();
        const e = this.expr();
        this.skipNl();
        if (this.peek().t !== ')') this.fail('Unbalanced parentheses', 'Expected a closing parenthesis to terminate the expression.', this.peek().pos);
        this.next();
        return e;
      }
      case 'op':
        if (t.s === '-' && this.peek(1).t === 'number') {
          this.next();
          const n = this.next();
          return { k: 'lit', v: -Number(n.s), pos: t.pos };
        }
        if (t.s === '!' || t.s === '-') {
          this.next();
          this.term();
          return { k: 'unsupported', what: 'operator', pos: t.pos };
        }
        break;
      case 'ident': {
        this.next();
        if (t.s === 'true' || t.s === 'false') return { k: 'lit', v: t.s === 'true', pos: t.pos };
        if (t.s === 'null') return { k: 'lit', v: null, pos: t.pos };
        if (this.peek().t === '(') {
          this.skipBalanced('(', ')');
          return { k: 'unsupported', what: 'function', pos: t.pos };
        }
        const parts = [t.s];
        for (;;) {
          const d = this.peek();
          if (d.t === '.') {
            this.next();
            const n = this.next();
            if (n.t === 'ident' || n.t === 'number') parts.push(n.s);
            else if (n.t === 'op' && n.s === '*') {
              this.skipRest();
              return { k: 'unsupported', what: 'splat', pos: t.pos };
            }
            else this.fail('Invalid attribute name', 'An attribute name is required after a dot.', n.pos);
          } else if (d.t === '[') {
            this.next();
            const n = this.next();
            if (n.t === 'op' && n.s === '*') {
              if (this.peek().t === ']') this.next();
              this.skipRest();
              return { k: 'unsupported', what: 'splat', pos: t.pos };
            }
            if (n.t === 'number') parts.push(n.s);
            else if (n.t === 'string' && n.parts!.every((p) => typeof p === 'string')) parts.push(n.parts!.join(''));
            else return { k: 'unsupported', what: 'operator', pos: t.pos };
            if (this.next().t !== ']') this.fail('Missing close bracket on index', 'The index operator must end with a closing bracket ("]").', n.pos);
          } else break;
        }
        return { k: 'ref', parts, pos: t.pos };
      }
      case 'eof':
        this.fail('Missing expression', 'Expected the start of an expression, but found the end of the file.', t.pos);
    }
    return this.fail('Invalid expression', 'Expected the start of an expression, but found an invalid expression token.', t.pos);
  }

  private skipBalanced(open: TokType, close: TokType, depth = 0): void {
    for (;;) {
      const t = this.next();
      if (t.t === open) depth++;
      else if (t.t === close && --depth === 0) return;
      else if (t.t === 'eof') this.fail('Unterminated function call', 'There is no closing parenthesis for this function call before the end of the file. This may be caused by incorrect parenthesis nesting elsewhere in this file.', t.pos);
    }
  }

  private list(): Expr {
    const open = this.next();
    const items: Expr[] = [];
    for (;;) {
      this.skipNl();
      if (this.peek().t === ']') break;
      if (this.peek().t === 'eof') this.fail('Unterminated tuple constructor expression', 'There is no corresponding closing bracket before the end of the file. This may be caused by incorrect bracket nesting elsewhere in this file.', open.pos);
      if (this.peek().t === 'ident' && this.peek().s === 'for' && items.length === 0) {
        this.skipBalanced('[', ']', 1);
        return { k: 'unsupported', what: 'for', pos: open.pos };
      }
      items.push(this.expr());
      this.skipNl();
      const sep = this.peek();
      if (sep.t === ',') {
        this.next();
        continue;
      }
      if (sep.t === ']') break;
      if (sep.t === 'eof') this.fail('Unterminated tuple constructor expression', 'There is no corresponding closing bracket before the end of the file. This may be caused by incorrect bracket nesting elsewhere in this file.', open.pos);
      this.fail('Missing item separator', 'Expected a comma to mark the beginning of the next item.', sep.pos);
    }
    this.next();
    return { k: 'list', items, pos: open.pos };
  }

  private object(): Expr {
    const open = this.next();
    const items: { key: string; value: Expr }[] = [];
    for (;;) {
      this.skipNl();
      const k = this.peek();
      if (k.t === '}') break;
      if (k.t === 'ident' && k.s === 'for' && items.length === 0 && this.peek(1).t === 'ident') {
        this.skipBalanced('{', '}', 1);
        return { k: 'unsupported', what: 'for', pos: open.pos };
      }
      if (k.t === 'eof') this.fail('Unterminated object constructor expression', 'There is no corresponding closing brace before the end of the file. This may be caused by incorrect brace nesting elsewhere in this file.', open.pos);
      let key: string;
      if (k.t === 'ident') key = k.s;
      else if (k.t === 'string' && k.parts!.every((p) => typeof p === 'string')) key = k.parts!.join('');
      else if (k.t === 'number') key = k.s;
      else this.fail('Invalid expression', 'Expected the start of an expression, but found an invalid expression token.', k.pos);
      this.next();
      const eq = this.peek();
      if (eq.t !== '=' && eq.t !== ':') {
        if (eq.t === 'nl' || eq.t === '}' || eq.t === ',') this.fail('Missing attribute value', 'Expected an attribute value, introduced by an equals sign ("=").', eq.pos);
        this.fail('Missing key/value separator', 'Expected an equals sign ("=") to mark the beginning of the attribute value. If you intended to given an attribute name containing periods or spaces, write the name in quotes to create a string literal.', eq.pos);
      }
      this.next();
      items.push({ key, value: this.expr() });
      const sep = this.peek();
      if (sep.t === ',' || sep.t === 'nl') {
        this.next();
        continue;
      }
      if (sep.t === '}') break;
      if (sep.t === 'eof') this.fail('Unterminated object constructor expression', 'There is no corresponding closing brace before the end of the file. This may be caused by incorrect brace nesting elsewhere in this file.', open.pos);
      this.fail('Missing attribute separator', 'Expected a newline or comma to mark the beginning of the next attribute.', sep.pos);
    }
    this.next();
    return { k: 'obj', items, pos: open.pos };
  }
}

/** Parse one file. On a syntax error the body is empty and `diag` says why, as OpenTofu would. */
export function parseHcl(file: string, src: string): { body: Body; diag: Diag | null } {
  try {
    const p = new Parser(file, lex(file, src));
    return { body: p.body('eof'), diag: null };
  } catch (e) {
    if (e instanceof HclError) return { body: { attrs: [], blocks: [] }, diag: e.diag };
    throw e;
  }
}

/** A diagnostic as OpenTofu prints it: framed with ╷ │ ╵, the source line under it. */
export function diagLines(d: Diag, sources: Record<string, string>): string[] {
  const body: string[] = [`${d.severity === 'error' ? 'Error' : 'Warning'}: ${d.summary}`, ''];
  if (d.address) body.push(`  with ${d.address},`);
  if (d.file && d.line) {
    body.push(`  on ${d.file} line ${d.line}${d.context ? `, in ${d.context}` : ''}:`);
    const code = (Object.hasOwn(sources, d.file) ? sources[d.file]! : '').split('\n')[d.line - 1];
    if (code !== undefined) body.push(`${String(d.line).padStart(4)}: ${code}`);
    body.push('');
  }
  if (d.detail) body.push(...d.detail.split('\n'));
  return ['╷', ...body.map((l) => (l === '' ? '│' : `│ ${l}`)), '╵'];
}

/** Levenshtein distance, for OpenTofu's "Did you mean ...?" (didyoumean: a distance below 3). */
export function suggest(given: string, options: readonly string[]): string | null {
  let best: string | null = null;
  let bestD = 3;
  for (const o of options) {
    const d = distance(given, o);
    if (d < bestD) {
      best = o;
      bestD = d;
    }
  }
  return best;
}

function distance(a: string, b: string): number {
  const row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let prev = row[0]!;
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = row[j]!;
      row[j] = Math.min(row[j]! + 1, row[j - 1]! + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = tmp;
    }
  }
  return row[b.length]!;
}
