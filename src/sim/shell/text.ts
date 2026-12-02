// Two stream editors for one-liners (DESIGN.md, Senior Metropolis, The arcade: One-liner and
// Reverse): `tr` and a small `sed`. Both read stdin (sed also files) and write lines.
//
// tr: SET1 [SET2] with ranges (a-z), escapes (\n \t \\) and the classes [:upper:] [:lower:]
// [:digit:] [:alpha:] [:alnum:] [:space:] [:punct:]; -d deletes, -s squeezes, -c complements SET1.
// SET2 shorter than SET1 is padded with its last character, as GNU tr does.
//
// sed: -n, -E/-r, -e (more than once), -i (in place); a script of commands separated by ; or a new
// line, each with an optional address (a line number, $, /regex/, or a range of two) and !:
// s/re/replacement/[g][i][p][N] (any delimiter; & and \1 to \9 in the replacement), p, d, q, =.
// Basic regular expressions are translated to JavaScript ones (\( \) \{ \} \+ \? \| are the special
// ones there, as in GNU sed); -E takes extended ones as they are. Patterns go through safeRegExp,
// as grep's do: nothing typed can run for ages.

import { safeRegExp } from '../regex';
import { asText, writeText } from './files';
import { abs, type Command, fail, fileLines, flags, isResult, ok } from './util';

// ---- tr

const CLASSES: Record<string, string> = {
  upper: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ',
  lower: 'abcdefghijklmnopqrstuvwxyz',
  digit: '0123456789',
  space: ' \t\n\r\v\f',
  blank: ' \t',
  punct: '!"#$%&\'()*+,-./:;<=>?@[\\]^_`{|}~',
};
CLASSES['alpha'] = CLASSES['upper']! + CLASSES['lower']!;
CLASSES['alnum'] = CLASSES['alpha']! + CLASSES['digit']!;

/** The most characters a set may spell out. */
const MAX_SET = 1 << 18;

const ESCAPES: Record<string, string> = { n: '\n', t: '\t', r: '\r', '\\': '\\', v: '\v', f: '\f' };

/** A tr set as a list of characters (classes and ranges spelled out), or an error. */
export function trSet(spec: string): string[] | { error: string } {
  const out: string[] = [];
  const chars = [...spec];
  const at = (i: number): { ch: string; next: number } => {
    const c = chars[i]!;
    if (c === '\\' && i + 1 < chars.length) {
      const e = chars[i + 1]!;
      return { ch: ESCAPES[e] ?? e, next: i + 2 };
    }
    return { ch: c, next: i + 1 };
  };
  let i = 0;
  while (i < chars.length) {
    if (chars[i] === '[' && chars[i + 1] === ':') {
      // positions count characters (code points), as `chars` does
      let end = -1;
      for (let j = i + 2; j + 1 < chars.length; j++) if (chars[j] === ':' && chars[j + 1] === ']') {
        end = j;
        break;
      }
      const name = end < 0 ? '' : chars.slice(i + 2, end).join('');
      const cls = CLASSES[name];
      if (end >= 0 && cls !== undefined) {
        out.push(...cls);
        i = end + 2;
        continue;
      }
      if (end >= 0) return { error: `tr: invalid character class '${name}'` };
    }
    const a = at(i);
    if (chars[a.next] === '-' && a.next + 1 < chars.length) {
      const b = at(a.next + 1);
      const from = a.ch.codePointAt(0)!;
      const to = b.ch.codePointAt(0)!;
      if (to < from) return { error: `tr: range-endpoints of '${a.ch}-${b.ch}' are in reverse collating sequence order` };
      // a range is at most the size of Unicode's first plane: never a runaway list
      for (let c = from; c <= Math.min(to, from + 0xffff); c++) out.push(String.fromCodePoint(c));
      // and a set as a whole stays small: a line of a few hundred characters can hold many ranges
      if (out.length > MAX_SET) return { error: 'tr: set too large' };
      i = b.next;
      continue;
    }
    out.push(a.ch);
    i = a.next;
  }
  return out;
}

const tr: Command = (ctx, args, stdin) => {
  const r = flags(ctx, 'tr', args, { bool: 'cdsC', long: { delete: 'bool', 'squeeze-repeats': 'bool', complement: 'bool' } });
  if (isResult(r)) return r;
  const del = Boolean(r.f['d'] || r.f['delete']);
  const squeeze = Boolean(r.f['s'] || r.f['squeeze-repeats']);
  const complement = Boolean(r.f['c'] || r.f['C'] || r.f['complement']);
  const [a, b, ...extra] = r.rest;
  const usage = "Try 'tr --help' for more information.";
  if (a === undefined) return fail(['tr: missing operand', usage]);
  if (extra.length > 0) return fail([`tr: extra operand '${extra[0]}'`, ...(del && !squeeze ? ['Only one string may be given when deleting without squeezing repeats.'] : []), usage]);
  if (del && squeeze && b === undefined) return fail([`tr: missing operand after '${a}'`, 'Two strings must be given when both deleting and squeezing repeats.', usage]);
  if (!del && !squeeze && b === undefined) return fail([`tr: missing operand after '${a}'`, 'Two strings must be given when translating.', usage]);
  if (del && !squeeze && b !== undefined) return fail([`tr: extra operand '${b}'`, 'Only one string may be given when deleting without squeezing repeats.', usage]);
  const s1 = trSet(a);
  if ('error' in s1) return fail([s1.error]);
  const s2 = b === undefined ? [] : trSet(b);
  if ('error' in s2) return fail([s2.error]);
  const set1 = new Set(s1);
  const inSet1 = (c: string) => (complement ? !set1.has(c) : set1.has(c));
  // reading a file is the shell's job: tr only reads stdin (tr x y < file)
  const text = asText(stdin ?? []);
  let out = '';
  if (del) {
    for (const c of text) if (!inSet1(c)) out += c;
  } else if (b !== undefined && !(squeeze && s2.length === 0)) {
    if (s2.length === 0) return fail(['tr: when not truncating set1, string2 must be non-empty']);
    const map = new Map<string, string>();
    if (complement) {
      // every character outside SET1 becomes SET2's last one
      const last = s2[s2.length - 1]!;
      for (const c of text) if (!set1.has(c)) map.set(c, last);
    } else s1.forEach((c, i) => map.set(c, s2[Math.min(i, s2.length - 1)]!));
    for (const c of text) out += map.get(c) ?? c;
  } else out = text;
  if (squeeze) {
    // squeeze the last set given: SET2 when translating or deleting with two sets, else SET1
    const sq = b !== undefined ? new Set(s2) : null;
    const squeezes = (c: string) => (sq ? sq.has(c) : inSet1(c));
    let kept = '';
    for (const c of out) if (!(kept.endsWith(c) && squeezes(c))) kept += c;
    out = kept;
  }
  return ok(out === '' ? [] : out.replace(/\n$/, '').split('\n'));
};

// ---- sed

type Address = { kind: 'line'; n: number } | { kind: 'last' } | { kind: 're'; re: RegExp };

interface SedCmd {
  from?: Address;
  to?: Address;
  negate: boolean;
  op: 's' | 'p' | 'd' | 'q' | '=';
  re?: RegExp;
  replacement?: string;
  global?: boolean;
  /** s///N: replace only the Nth match */
  nth?: number;
  print?: boolean;
}

/** A POSIX bracket expression's classes, as JavaScript wants them. */
const BRACKET: Record<string, string> = {
  upper: 'A-Z',
  lower: 'a-z',
  digit: '0-9',
  alpha: 'A-Za-z',
  alnum: 'A-Za-z0-9',
  space: '\\s',
  blank: ' \\t',
  punct: '!-\\/:-@\\[-`{-~',
};

/** A sed (BRE, or ERE with -E) pattern as JavaScript regex source; null when it cannot be read. */
export function sedPattern(src: string, extended: boolean): string | null {
  let out = '';
  let i = 0;
  while (i < src.length) {
    const c = src[i]!;
    if (c === '[') {
      // a bracket expression: copied with its POSIX classes translated, ] first is literal
      let j = i + 1;
      let body = '';
      if (src[j] === '^') {
        body += '^';
        j++;
      }
      if (src[j] === ']') {
        body += '\\]';
        j++;
      }
      let closed = false;
      while (j < src.length) {
        if (src[j] === '[' && src[j + 1] === ':') {
          const end = src.indexOf(':]', j + 2);
          const cls = end < 0 ? undefined : BRACKET[src.slice(j + 2, end)];
          if (cls === undefined) return null;
          body += cls;
          j = end + 2;
          continue;
        }
        if (src[j] === ']') {
          closed = true;
          break;
        }
        body += src[j] === '\\' ? '\\\\' : src[j];
        j++;
      }
      if (!closed) return null;
      out += `[${body}]`;
      i = j + 1;
      continue;
    }
    if (c === '\\' && i + 1 < src.length) {
      const e = src[i + 1]!;
      if (!extended && '(){}+?|'.includes(e)) out += e;
      else if (e === 'n') out += '\\n';
      else if (e === 't') out += '\\t';
      else if (/[1-9]/.test(e)) out += `\\${e}`;
      else if (e === '<' || e === '>') out += '\\b';
      else if (/[wWsSb]/.test(e)) out += `\\${e}`;
      else out += `\\${e}`;
      i += 2;
      continue;
    }
    if (!extended && '(){}+?|'.includes(c)) out += `\\${c}`;
    else if (c === '*' && (out === '' || out === '^')) out += '\\*';
    // in a basic regex ^ anchors only at the start (or after \( or \|); elsewhere it is itself
    else if (c === '^' && !extended && out !== '' && !/(^|[^\\])[(|]$/.test(out)) out += '\\^';
    else out += c;
    i++;
  }
  return out;
}

class SedError extends Error {}

/** Read the text up to an unescaped `delim` from `i`; the text and where it ended. */
function upTo(script: string, i: number, delim: string): { text: string; end: number } {
  let text = '';
  while (i < script.length) {
    const c = script[i]!;
    if (c === '\\' && i + 1 < script.length) {
      // an escaped delimiter is the character itself; other escapes stay for the regex
      text += script[i + 1] === delim ? delim : c + script[i + 1];
      i += 2;
      continue;
    }
    if (c === delim) return { text, end: i };
    text += c;
    i++;
  }
  throw new SedError(`unterminated \`s' command`);
}

function compileSed(script: string, extended: boolean): SedCmd[] {
  const cmds: SedCmd[] = [];
  const regex = (src: string, flags: string): RegExp => {
    const js = sedPattern(src, extended);
    const re = js === null ? null : safeRegExp(js, flags);
    if (!re) throw new SedError(`invalid pattern '${src}'`);
    return re;
  };
  let i = 0;
  const skip = () => {
    while (i < script.length && /[\s;]/.test(script[i]!)) i++;
  };
  const address = (): Address | undefined => {
    if (script[i] === '$') {
      i++;
      return { kind: 'last' };
    }
    const num = /^\d+/.exec(script.slice(i));
    if (num) {
      i += num[0].length;
      return { kind: 'line', n: Number(num[0]) };
    }
    if (script[i] === '/' || script[i] === '\\') {
      const delim = script[i] === '\\' ? script[i + 1]! : '/';
      i += script[i] === '\\' ? 2 : 1;
      const r = upTo(script, i, delim);
      i = r.end + 1;
      return { kind: 're', re: regex(r.text, '') };
    }
    return undefined;
  };
  skip();
  while (i < script.length) {
    const cmd: SedCmd = { negate: false, op: 'p' };
    const from = address();
    if (from) {
      cmd.from = from;
      if (script[i] === ',') {
        i++;
        const to = address();
        if (!to) throw new SedError('unexpected `,\'');
        cmd.to = to;
      }
    }
    while (script[i] === ' ') i++;
    if (script[i] === '!') {
      cmd.negate = true;
      i++;
      while (script[i] === ' ') i++;
    }
    const op = script[i];
    if (op === undefined) throw new SedError('missing command');
    i++;
    if (op === 's') {
      const delim = script[i];
      if (delim === undefined || delim === '\n' || delim === '\\') throw new SedError(`unterminated \`s' command`);
      const pat = upTo(script, i + 1, delim);
      const rep = upTo(script, pat.end + 1, delim);
      i = rep.end + 1;
      let flagsText = '';
      while (i < script.length && /[gipI0-9]/.test(script[i]!)) flagsText += script[i++];
      const nth = /\d+/.exec(flagsText);
      cmd.op = 's';
      cmd.global = flagsText.includes('g');
      cmd.print = flagsText.includes('p');
      if (nth) cmd.nth = Math.max(1, Number(nth[0]));
      cmd.re = regex(pat.text, `${/[iI]/.test(flagsText) ? 'i' : ''}g`);
      cmd.replacement = rep.text;
    } else if (op === 'p' || op === 'd' || op === 'q' || op === '=') cmd.op = op;
    else throw new SedError(`unknown command: \`${op}'`);
    cmds.push(cmd);
    while (script[i] === ' ') i++;
    if (i < script.length && !/[;\n}]/.test(script[i]!)) throw new SedError(`extra characters after command`);
    skip();
  }
  return cmds;
}

/** The replacement text for one match: & is the match, \1 to \9 its groups, \n a new line. */
function replaceWith(rep: string, m: RegExpExecArray): string {
  let out = '';
  for (let i = 0; i < rep.length; i++) {
    const c = rep[i]!;
    if (c === '\\' && i + 1 < rep.length) {
      const e = rep[++i]!;
      if (/[1-9]/.test(e)) out += m[Number(e)] ?? '';
      else if (e === 'n') out += '\n';
      else if (e === 't') out += '\t';
      else out += e;
    } else if (c === '&') out += m[0];
    else out += c;
  }
  return out;
}

function substitute(line: string, cmd: SedCmd): { text: string; changed: boolean } {
  const re = cmd.re!;
  re.lastIndex = 0;
  let out = '';
  let last = 0;
  let n = 0;
  let changed = false;
  /** where the last non-empty match ended: an empty match right there is skipped, as in sed */
  let after = -1;
  for (let m = re.exec(line); m; m = re.exec(line)) {
    if (m[0] === '' && m.index === after) {
      re.lastIndex++;
      continue;
    }
    if (m[0] !== '') after = m.index + m[0].length;
    n++;
    const hit = cmd.nth !== undefined ? n === cmd.nth || (cmd.global && n > cmd.nth) : true;
    if (hit) {
      out += line.slice(last, m.index) + replaceWith(cmd.replacement!, m);
      last = m.index + m[0].length;
      changed = true;
      if (!cmd.global) break;
    }
    if (m[0] === '') re.lastIndex++;
  }
  return { text: out + line.slice(last), changed };
}

/** Run a compiled script over lines. `quiet` is -n. */
export function runSed(cmds: SedCmd[], input: string[], quiet: boolean): string[] {
  const out: string[] = [];
  // a range is open from its first line until its end address matches
  const open = cmds.map(() => false);
  const matches = (a: Address, line: string, n: number, last: boolean): boolean => (a.kind === 'line' ? n === a.n : a.kind === 'last' ? last : a.re.test(line));
  for (let idx = 0; idx < input.length; idx++) {
    let line = input[idx]!;
    const n = idx + 1;
    const last = idx === input.length - 1;
    let deleted = false;
    let quit = false;
    for (let c = 0; c < cmds.length; c++) {
      const cmd = cmds[c]!;
      let selected = true;
      if (cmd.from) {
        if (!cmd.to) selected = matches(cmd.from, line, n, last);
        else if (open[c]) {
          selected = true;
          const end = cmd.to.kind === 'line' ? n >= cmd.to.n : matches(cmd.to, line, n, last);
          if (end) open[c] = false;
        } else if (matches(cmd.from, line, n, last)) {
          selected = true;
          // a line-number end at or before the start closes the range at once, as in sed
          const end = cmd.to.kind === 'line' ? cmd.to.n <= n : cmd.to.kind === 'last' ? last : false;
          open[c] = !end;
        } else selected = false;
      }
      if (cmd.negate) selected = !selected;
      if (!selected) continue;
      if (cmd.op === 'p') out.push(line);
      else if (cmd.op === '=') out.push(String(n));
      else if (cmd.op === 'd') {
        deleted = true;
        break;
      } else if (cmd.op === 'q') {
        quit = true;
        break;
      } else {
        const r = substitute(line, cmd);
        line = r.text;
        if (r.changed && cmd.print) out.push(...line.split('\n'));
      }
    }
    if (!deleted && !quiet) out.push(...line.split('\n'));
    if (quit) break;
  }
  return out;
}

const sed: Command = (ctx, args, stdin) => {
  const r = flags(ctx, 'sed', args, { bool: 'nErsi', value: 'e', long: { quiet: 'bool', silent: 'bool', 'regexp-extended': 'bool', expression: 'value', 'in-place': 'bool' } });
  if (isResult(r)) return r;
  // -e may be given more than once: parseFlags keeps the last, so collect them from the words
  const scripts: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i]!;
    if (a === '--') break;
    if (a === '-e' || a === '--expression') scripts.push(args[++i] ?? '');
    else if (a.startsWith('--expression=')) scripts.push(a.slice('--expression='.length));
    else if (/^-[nErsi]*e./.test(a)) scripts.push(a.slice(a.indexOf('e') + 1));
    else if (/^-[nErsi]*e$/.test(a)) scripts.push(args[++i] ?? '');
  }
  const rest = [...r.rest];
  if (scripts.length === 0) {
    const s = rest.shift();
    if (s === undefined) return fail(['Usage: sed [OPTION]... {script-only-if-no-other-script} [input-file]...'], 1);
    scripts.push(s);
  }
  const extended = Boolean(r.f['E'] || r.f['r'] || r.f['regexp-extended']);
  const quiet = Boolean(r.f['n'] || r.f['quiet'] || r.f['silent']);
  let cmds: SedCmd[];
  try {
    cmds = compileSed(scripts.join('\n'), extended);
  } catch (e) {
    if (e instanceof SedError) return fail([`sed: -e expression #1, char 0: ${e.message}`]);
    throw e;
  }
  if (r.f['i'] || r.f['in-place']) {
    if (rest.length === 0) return fail(['sed: no input files']);
    for (const a of rest) {
      const got = fileLines(ctx, 'sed', a);
      if ('error' in got) return fail([got.error]);
      const bad = writeText(ctx.s, abs(ctx, a), a, asText(runSed(cmds, got.lines, quiet)), false, 'sed');
      if (bad) return fail([bad]);
    }
    return ok([]);
  }
  if (rest.length === 0) return ok(runSed(cmds, stdin ?? [], quiet));
  const input: string[] = [];
  const errors: string[] = [];
  for (const a of rest) {
    const got = fileLines(ctx, 'sed', a);
    if ('error' in got) errors.push(`sed: can't read ${a}: No such file or directory`);
    else input.push(...got.lines);
  }
  const out = runSed(cmds, input, quiet);
  return errors.length > 0 ? { out: [...out, ...errors], exit: 2, fail: true } : ok(out);
};

export const TEXT_COMMANDS: Record<string, Command> = { tr, sed };
