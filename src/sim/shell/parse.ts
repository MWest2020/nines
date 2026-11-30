// The command line parser. Not a real shell, but the parts of one a sysadmin types every day:
// words, quotes, backslash escapes, comments, pipes `|`, command lists with `;`, `&&` and `||`,
// redirection (`>`, `>>`, `<`, `2>`, `2>>`, `2>&1`, `&>`) and variables (`$NAME`, `${NAME}`,
// `$?`). What stays out is refused with a friendly message, so the player is never left guessing
// why something did nothing: command substitution (`$( )` and backticks), here-documents (`<<`),
// background jobs (`&`) and subshells (`( )`).
//
// The parser only builds data. Variables are expanded when each command runs (session.ts), so
// `export A=1 && echo $A` works; nothing is ever evaluated as code. Input is bounded: a line of at
// most MAX_LINE characters, MAX_STEPS commands in a list and MAX_STAGES in a pipeline.

/** Part of a word: literal text, or a variable expanded when the command runs. `q`: quoted. */
export type Part = { kind: 'lit'; text: string; q: boolean } | { kind: 'var'; name: string; q: boolean };

export interface Word {
  parts: Part[];
}

export type RedirectOp = '>' | '>>' | '<' | '2>' | '2>>' | '2>&1' | '&>' | '>&2';

export interface Redirect {
  op: RedirectOp;
  /** the file; absent for 2>&1 and >&2 */
  target?: Word;
}

export interface SimpleCommand {
  words: Word[];
  redirects: Redirect[];
}

export type Pipeline = SimpleCommand[];

/** One pipeline of a command list, and how it joins the one before it. */
export interface Step {
  join: ';' | '&&' | '||' | null;
  pipeline: Pipeline;
}

export const MAX_LINE = 2000;
export const MAX_STEPS = 32;
export const MAX_STAGES = 16;

export type ParseError =
  | { ok: false; error: 'unterminated_quote' | 'empty_pipe' | 'too_long' }
  | { ok: false; error: 'unsupported'; op: string }
  /** bash's own "syntax error near unexpected token" */
  | { ok: false; error: 'syntax'; near: string };

export type ParseResult = { ok: true; steps: Step[] } | ParseError;

const NAME = /^[A-Za-z_][A-Za-z0-9_]*/;

/** The text of a word with only literal parts (for checks that need no expansion). */
export const literal = (w: Word): string | null => (w.parts.every((p) => p.kind === 'lit') ? w.parts.map((p) => (p as { text: string }).text).join('') : null);

export function parseLine(line: string): ParseResult {
  if (line.length > MAX_LINE) return { ok: false, error: 'too_long' };
  const steps: Step[] = [];
  let pipeline: Pipeline = [];
  let cmd: SimpleCommand = { words: [], redirects: [] };
  let parts: Part[] = [];
  let inWord = false;
  /** a redirection waiting for its file name */
  let pendingRedirect: RedirectOp | null = null;
  let join: Step['join'] = null;
  let i = 0;

  const lit = (text: string, q: boolean) => {
    const last = parts[parts.length - 1];
    if (last && last.kind === 'lit' && last.q === q) last.text += text;
    else parts.push({ kind: 'lit', text, q });
    inWord = true;
  };
  const endWord = (): ParseError | null => {
    if (!inWord) return null;
    const w: Word = { parts };
    parts = [];
    inWord = false;
    if (pendingRedirect) {
      cmd.redirects.push({ op: pendingRedirect, target: w });
      pendingRedirect = null;
    } else cmd.words.push(w);
    return null;
  };
  const endCommand = (token: string): ParseError | null => {
    endWord();
    if (pendingRedirect) return { ok: false, error: 'syntax', near: token };
    if (cmd.words.length === 0 && cmd.redirects.length === 0) return token === '|' || pipeline.length > 0 ? { ok: false, error: 'empty_pipe' } : { ok: false, error: 'syntax', near: token };
    pipeline.push(cmd);
    if (pipeline.length > MAX_STAGES) return { ok: false, error: 'too_long' };
    cmd = { words: [], redirects: [] };
    return null;
  };
  const endPipeline = (token: string, next: Step['join']): ParseError | null => {
    const e = endCommand(token);
    if (e) return e;
    steps.push({ join, pipeline });
    if (steps.length > MAX_STEPS) return { ok: false, error: 'too_long' };
    pipeline = [];
    join = next;
    return null;
  };
  /** $NAME, ${NAME}, $?, $$, $0-$9; returns the index after it, or an error. */
  const dollar = (q: boolean): ParseError | number => {
    const rest = line.slice(i + 1);
    if (rest.startsWith('(')) return { ok: false, error: 'unsupported', op: '$( )' };
    if (rest.startsWith('{')) {
      const end = rest.indexOf('}');
      const name = end > 0 ? rest.slice(1, end) : '';
      if (!NAME.test(name) || NAME.exec(name)![0] !== name) {
        // ${VAR:-default}, ${#VAR}, ${VAR%x}: parameter expansion is a real shell's, not this one's
        if (/^#?[A-Za-z_][A-Za-z0-9_]*[:#%/^,@[]/.test(name) || /^#[A-Za-z_]/.test(name)) return { ok: false, error: 'unsupported', op: '${VAR:-…}' };
        if (name === '?' || name === '$') {
          parts.push({ kind: 'var', name, q });
          inWord = true;
          return i + 1 + end + 1;
        }
        return { ok: false, error: 'syntax', near: '${' };
      }
      parts.push({ kind: 'var', name, q });
      inWord = true;
      return i + 1 + end + 1;
    }
    const m = NAME.exec(rest);
    if (m) {
      parts.push({ kind: 'var', name: m[0], q });
      inWord = true;
      return i + 1 + m[0].length;
    }
    if (rest[0] === '?' || rest[0] === '$' || rest[0] === '@' || rest[0] === '*' || rest[0] === '#' || (rest[0] !== undefined && /[0-9]/.test(rest[0]))) {
      parts.push({ kind: 'var', name: rest[0]!, q });
      inWord = true;
      return i + 2;
    }
    lit('$', q);
    return i + 1;
  };

  while (i < line.length) {
    const c = line[i]!;
    if (c === ' ' || c === '\t') {
      endWord();
      i++;
      continue;
    }
    // a comment: only at the start of a word
    if (c === '#' && !inWord) break;
    if (c === "'") {
      const end = line.indexOf("'", i + 1);
      if (end < 0) return { ok: false, error: 'unterminated_quote' };
      lit(line.slice(i + 1, end), true);
      i = end + 1;
      continue;
    }
    if (c === '"') {
      i++;
      inWord = true;
      if (parts.length === 0) parts.push({ kind: 'lit', text: '', q: true });
      for (;;) {
        if (i >= line.length) return { ok: false, error: 'unterminated_quote' };
        const d = line[i]!;
        if (d === '"') {
          i++;
          break;
        }
        if (d === '\\' && ['"', '\\', '$', '`'].includes(line[i + 1] ?? '')) {
          lit(line[i + 1]!, true);
          i += 2;
          continue;
        }
        if (d === '`') return { ok: false, error: 'unsupported', op: '`' };
        if (d === '$') {
          const r = dollar(true);
          if (typeof r !== 'number') return r;
          i = r;
          continue;
        }
        lit(d, true);
        i++;
      }
      continue;
    }
    if (c === '\\') {
      if (i + 1 < line.length) lit(line[i + 1]!, true);
      i += 2;
      continue;
    }
    if (c === '$') {
      const r = dollar(false);
      if (typeof r !== 'number') return r;
      i = r;
      continue;
    }
    if (c === '`') return { ok: false, error: 'unsupported', op: '`' };
    if (c === '(' || c === ')') return { ok: false, error: 'unsupported', op: '( )' };
    if (c === '|') {
      if (line[i + 1] === '|') {
        const e = endPipeline('||', '||');
        if (e) return e;
        i += 2;
        continue;
      }
      if (line[i + 1] === '&') return { ok: false, error: 'unsupported', op: '|&' };
      const e = endCommand('|');
      if (e) return e;
      i++;
      continue;
    }
    if (c === ';') {
      if (line[i + 1] === ';') return { ok: false, error: 'syntax', near: ';;' };
      const e = endPipeline(';', ';');
      if (e) return e;
      i++;
      continue;
    }
    if (c === '&') {
      if (line[i + 1] === '&') {
        const e = endPipeline('&&', '&&');
        if (e) return e;
        i += 2;
        continue;
      }
      if (line[i + 1] === '>') {
        endWord();
        if (pendingRedirect) return { ok: false, error: 'syntax', near: '&>' };
        pendingRedirect = '&>';
        i += 2;
        continue;
      }
      return { ok: false, error: 'unsupported', op: '&' };
    }
    if (c === '>' || c === '<') {
      // "2>" and "1>": a lone digit right before the operator names the stream
      let stream = '';
      const prev = parts.length === 1 && parts[0]!.kind === 'lit' && !parts[0]!.q ? parts[0]!.text : null;
      if (inWord && (prev === '1' || prev === '2') && c === '>') {
        stream = prev;
        parts = [];
        inWord = false;
      } else endWord();
      if (pendingRedirect) return { ok: false, error: 'syntax', near: c };
      const two = line.slice(i, i + 2);
      if (c === '<') {
        if (two === '<<') return { ok: false, error: 'unsupported', op: '<<' };
        pendingRedirect = '<';
        i++;
        continue;
      }
      if (line.slice(i, i + 3) === '>&1' || line.slice(i, i + 3) === '>&2') {
        const to = line[i + 2];
        if (stream === '2' && to === '1') cmd.redirects.push({ op: '2>&1' });
        else if (stream !== '2' && to === '2') cmd.redirects.push({ op: '>&2' });
        // 1>&1 and 2>&2 change nothing
        i += 3;
        continue;
      }
      const append = two === '>>';
      pendingRedirect = stream === '2' ? (append ? '2>>' : '2>') : append ? '>>' : '>';
      i += append ? 2 : line[i + 1] === '|' ? 2 : 1;
      continue;
    }
    lit(c, false);
    i++;
  }
  endWord();
  if (pendingRedirect) return { ok: false, error: 'syntax', near: 'newline' };
  if (cmd.words.length === 0 && cmd.redirects.length === 0) {
    if (pipeline.length > 0) return { ok: false, error: 'empty_pipe' };
    // "a &&" waits for more input in bash; here it is an error. A trailing ";" is fine.
    if (join === '&&' || join === '||') return { ok: false, error: 'syntax', near: 'newline' };
    return { ok: true, steps };
  }
  pipeline.push(cmd);
  if (pipeline.length > MAX_STAGES) return { ok: false, error: 'too_long' };
  steps.push({ join, pipeline });
  if (steps.length > MAX_STEPS) return { ok: false, error: 'too_long' };
  return { ok: true, steps };
}

/** Is a character of this literal part a glob character the shell expands? */
export const isGlobChar = (ch: string): boolean => ch === '*' || ch === '?';

/**
 * Expand a word when its command runs: variables replaced (unquoted ones split on whitespace,
 * like bash), and whether an unquoted * or ? asks for a glob. Bounded: a word never grows past
 * MAX_LINE * 4 characters.
 */
export function expandWord(w: Word, lookup: (name: string) => string): { text: string; glob: boolean }[] {
  const out: { text: string; glob: boolean }[] = [];
  let text = '';
  let glob = false;
  let started = false;
  for (const p of w.parts) {
    if (p.kind === 'lit') {
      text += p.text;
      started = true;
      if (!p.q && [...p.text].some(isGlobChar)) glob = true;
      continue;
    }
    const value = lookup(p.name).slice(0, MAX_LINE * 4);
    if (p.q) {
      text += value;
      started = true;
      continue;
    }
    const fields = value.split(/[ \t\n]+/);
    fields.forEach((f, i) => {
      if (i > 0) {
        if (started || text !== '') out.push({ text, glob });
        text = '';
        glob = false;
        started = false;
      }
      if (f !== '') {
        text += f;
        started = true;
      }
    });
  }
  if (started || text !== '') out.push({ text, glob });
  return out;
}

export interface FlagSpec {
  /** short flags without a value, e.g. "rfi" */
  bool?: string;
  /** short flags that take a value, e.g. "n" for -n 20 / -n20 */
  value?: string;
  /** long flags: --no-pager (bool) or --tail=20 / --tail 20 (value) */
  long?: Record<string, 'bool' | 'value'>;
}

export type Flags = Record<string, string | true>;
export type FlagResult = { ok: true; flags: Flags; rest: string[] } | { ok: false; bad: string };

/** getopt-like: "-rf", "-n 20", "-n20", "--tail=5", "--" ends options, "-" is an operand. */
export function parseFlags(args: string[], spec: FlagSpec): FlagResult {
  const flags: Flags = {};
  const rest: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i]!;
    if (a === '--') {
      rest.push(...args.slice(i + 1));
      break;
    }
    if (a.startsWith('--')) {
      const eq = a.indexOf('=');
      const name = eq < 0 ? a.slice(2) : a.slice(2, eq);
      const kind = spec.long?.[name];
      if (!kind) return { ok: false, bad: a };
      if (kind === 'bool') {
        if (eq >= 0) return { ok: false, bad: a };
        flags[name] = true;
      } else if (eq >= 0) flags[name] = a.slice(eq + 1);
      else {
        const v = args[++i];
        if (v === undefined) return { ok: false, bad: a };
        flags[name] = v;
      }
      continue;
    }
    if (a.startsWith('-') && a.length > 1) {
      for (let j = 1; j < a.length; j++) {
        const f = a[j]!;
        if (spec.bool?.includes(f)) flags[f] = true;
        else if (spec.value?.includes(f)) {
          const inline = a.slice(j + 1);
          const v = inline !== '' ? inline : args[++i];
          if (v === undefined) return { ok: false, bad: `-${f}` };
          flags[f] = v;
          break;
        } else return { ok: false, bad: `-${f}` };
      }
      continue;
    }
    rest.push(a);
  }
  return { ok: true, flags, rest };
}
