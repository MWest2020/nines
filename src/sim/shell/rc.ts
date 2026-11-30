// The player's own shell (DESIGN.md, Your own shell; Mark, 30 Nov 2026: "advantages of an actual
// shell like zsh or bash is that a user could configure it as well"). ~/.bashrc, or ~/.zshrc once
// zsh is installed and started, is read when a terminal opens and by `source`: aliases, exported
// variables, the prompt (PS1, or PROMPT in zsh) and simple functions. The game keeps the player's
// dotfiles in the save, so their configuration follows them into every terminal.
//
// What this file does is text only: alias expansion of a typed line, function definitions, the
// prompt's escapes, and the builtins that need no session (alias, unalias, type, chsh, test and
// the options a real rc file sets). Running a file's lines is session.ts's (sourceInto). Nothing is
// evaluated as code: an rc file's lines go through the same parser as typed ones.

import { has, own, setOwn } from '../../rules/own';
import { commandInstalled } from '../pkg';
import { basename } from '../path';
import { utf8Length } from '../size';
import type { ShellName, SimState } from '../state';
import { abs, type Command, type CmdResult, fail, nowOf, ok, timeOf } from './util';

/** The dotfiles the game keeps for the player (the save's `dotfiles`, src/core/save.ts DOTFILES). */
export const PLAYER_DOTFILES = ['.bashrc', '.zshrc', '.bash_aliases', '.profile', '.vimrc', '.nanorc'] as const;

/** The file each shell reads when it starts. */
export const RC_FILE: Record<ShellName, string> = { bash: '.bashrc', zsh: '.zshrc' };

export const SHELL_PATH: Record<ShellName, string> = { bash: '/bin/bash', zsh: '/bin/zsh' };

/** At most this many aliases and functions, and this long each: a player's rc stays small. */
const MAX_ALIASES = 100;
const MAX_FUNCTIONS = 40;
const MAX_BODY = 1000;

const NAME = /^[A-Za-z_][A-Za-z0-9_.:-]*$/;
const OPERATOR = /[;|&<>()]/;

/**
 * Alias expansion, as bash does it: the first word of each simple command (at the start, after
 * `;`, `|`, `&&`, `||`, and after NAME=value words), when unquoted, is replaced by its alias; the
 * replacement's own first word is checked again, but never the same alias twice (alias ls='ls -F'
 * ends). An alias whose value ends in a space makes the next word a candidate too.
 */
export function expandAliases(line: string, aliases: Record<string, string>): string {
  if (Object.keys(aliases).length === 0) return line;
  let out = '';
  let i = 0;
  let commandStart = true;
  /** an alias whose value ended in a space: the word that starts at or after here is a candidate */
  let checkAt = -1;
  const used = new Set<string>();
  let budget = 0;
  while (i < line.length) {
    const c = line[i]!;
    if (c === ' ' || c === '\t') {
      out += c;
      i++;
      continue;
    }
    if (c === '#' && (i === 0 || line[i - 1] === ' ' || line[i - 1] === '\t')) {
      out += line.slice(i);
      break;
    }
    if (OPERATOR.test(c)) {
      out += c;
      i++;
      // every list or pipe operator starts a command; a redirection's target is not one
      if (c === ';' || c === '|' || c === '&' || c === '(') {
        commandStart = true;
        used.clear();
      }
      continue;
    }
    // a word: up to whitespace or an operator, quoted parts kept whole
    let j = i;
    let plain = true;
    while (j < line.length && line[j] !== ' ' && line[j] !== '\t' && !OPERATOR.test(line[j]!)) {
      const d = line[j]!;
      if (d === "'" || d === '"') {
        plain = false;
        let k = j + 1;
        while (k < line.length && line[k] !== d) k += d === '"' && line[k] === '\\' ? 2 : 1;
        j = Math.min(line.length, k + 1);
        continue;
      }
      if (d === '\\') {
        plain = false;
        j += 2;
        continue;
      }
      if (d === '$') plain = false;
      j++;
    }
    j = Math.min(j, line.length);
    const word = line.slice(i, j);
    const candidate = commandStart || (checkAt >= 0 && i >= checkAt);
    if (candidate && plain && commandStart && /^[A-Za-z_][A-Za-z0-9_]*=/.test(word)) {
      out += word;
      i = j;
      continue;
    }
    const value = candidate && plain && !used.has(word) && budget < 50 ? own(aliases, word) : undefined;
    if (value !== undefined) {
      budget++;
      used.add(word);
      // replace the word and look at the value's first word again
      line = line.slice(0, i) + value + line.slice(j);
      checkAt = value.endsWith(' ') ? i + value.length : -1;
      commandStart = true;
      continue;
    }
    out += word;
    i = j;
    commandStart = false;
    if (checkAt >= 0 && i >= checkAt) checkAt = -1;
  }
  return out;
}

/** `name() { body; }` or `function name { body; }` on one line: the name and the body. */
export function functionDef(line: string): { name: string; body: string } | null {
  const m = /^\s*(?:function\s+([A-Za-z_][A-Za-z0-9_-]*)\s*(?:\(\s*\))?|([A-Za-z_][A-Za-z0-9_-]*)\s*\(\s*\))\s*\{(.*)\}\s*;?\s*$/s.exec(line);
  if (!m) return null;
  const body = m[3]!.trim().replace(/;\s*$/, '');
  return { name: (m[1] ?? m[2])!, body };
}

/** The start of a function whose body follows on the next lines (`greet() {`). */
const FUNCTION_OPEN = /^\s*(?:function\s+([A-Za-z_][A-Za-z0-9_-]*)\s*(?:\(\s*\))?|([A-Za-z_][A-Za-z0-9_-]*)\s*\(\s*\))\s*\{\s*$/;
/** Blocks this terminal does not run: skipped to their end, with one line that says so. */
const BLOCKS: [RegExp, RegExp, string][] = [
  [/^\s*if\b/, /^\s*fi\b/, 'if'],
  [/^\s*for\b/, /^\s*done\b/, 'for'],
  [/^\s*while\b/, /^\s*done\b/, 'while'],
  [/^\s*until\b/, /^\s*done\b/, 'until'],
  [/^\s*case\b/, /^\s*esac\b/, 'case'],
];

export type RcLine = { n: number; kind: 'run'; text: string } | { n: number; kind: 'function'; name: string; body: string } | { n: number; kind: 'skip'; what: string };

/**
 * An rc file's lines as the shell reads them: commands to run, functions to define (on one line or
 * over several, the body joined with `;`), and blocks this terminal does not run (if, for, while,
 * case), each reported once. Comments and empty lines are dropped. A line that ends in a backslash
 * continues on the next.
 */
export function rcLines(text: string): RcLine[] {
  const raw = text.replace(/\r\n?/g, '\n').split('\n');
  const out: RcLine[] = [];
  for (let i = 0; i < raw.length && out.length < 500; i++) {
    let line = raw[i]!;
    const n = i + 1;
    while (line.endsWith('\\') && i + 1 < raw.length) line = line.slice(0, -1) + raw[++i]!;
    if (line.trim() === '' || line.trim().startsWith('#')) continue;
    const block = BLOCKS.find(([open]) => open.test(line));
    if (block) {
      // one-line blocks (if ...; then ...; fi) and nested ones end at the matching keyword
      let depth = 0;
      for (; i < raw.length; i++) {
        const l = raw[i]!;
        if (block[0].test(l)) depth++;
        if (block[1].test(l) || new RegExp(`;\\s*${block[1].source.replace('^\\s*', '')}`).test(l)) depth--;
        if (depth <= 0) break;
      }
      out.push({ n, kind: 'skip', what: block[2] });
      continue;
    }
    const one = functionDef(line);
    if (one) {
      out.push({ n, kind: 'function', ...one });
      continue;
    }
    const open = FUNCTION_OPEN.exec(line);
    if (open) {
      const body: string[] = [];
      for (i++; i < raw.length && !/^\s*\}\s*;?\s*$/.test(raw[i]!); i++) {
        const l = raw[i]!.trim();
        if (l !== '' && !l.startsWith('#')) body.push(l.replace(/;\s*$/, ''));
      }
      out.push({ n, kind: 'function', name: (open[1] ?? open[2])!, body: body.join('; ') });
      continue;
    }
    out.push({ n, kind: 'run', text: line });
  }
  return out;
}

export function defineFunction(s: SimState, name: string, body: string): string | null {
  if (body.length > MAX_BODY) return `bash: ${name}: function body too long for this terminal (${MAX_BODY} characters)`;
  if (!has(s.functions, name) && Object.keys(s.functions).length >= MAX_FUNCTIONS) return `bash: ${name}: too many functions (${MAX_FUNCTIONS})`;
  setOwn(s.functions, name, body);
  return null;
}

// ------------------------------------------------------------------ the prompt

/** SGR colours, window titles and bell: a prompt's escapes that show nothing in this terminal. */
const INVISIBLE = /\\\[|\\\]|(?:\\e|\\E|\\033|\x1b)\[[0-9;]*[A-Za-z]|(?:\\e|\\E|\\033|\x1b)\][^\x07]*?(?:\\a|\x07|\\\\)|\\a/g;

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** Where the player is, with ~ for their home, as \w and %~ show it. */
function tilde(s: SimState): string {
  return s.cwd === s.home ? '~' : s.cwd.startsWith(s.home + '/') ? '~' + s.cwd.slice(s.home.length) : s.cwd;
}

/** bash's PS1 escapes (\u \h \H \w \W \$ \t \T \A \@ \d \n \s \v \V \\), its colours dropped,
 *  and $NAME from the shell's variables. */
export function bashPrompt(s: SimState, ps1: string, env: (name: string) => string): string {
  const now = nowOf(s);
  let out = '';
  const text = ps1.replace(INVISIBLE, '');
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (c === '$' && /[A-Za-z_{]/.test(text[i + 1] ?? '')) {
      const m = /^\$(?:\{([A-Za-z_][A-Za-z0-9_]*)\}|([A-Za-z_][A-Za-z0-9_]*))/.exec(text.slice(i));
      if (m) {
        out += env((m[1] ?? m[2])!);
        i += m[0].length - 1;
        continue;
      }
    }
    if (c !== '\\' || i + 1 >= text.length) {
      out += c;
      continue;
    }
    const e = text[++i]!;
    switch (e) {
      case 'u': out += s.user; break;
      case 'h': out += s.host.split('.')[0]; break;
      case 'H': out += s.host; break;
      case 'w': out += tilde(s); break;
      case 'W': out += s.cwd === s.home ? '~' : s.cwd === '/' ? '/' : basename(s.cwd); break;
      case '$': out += s.user === 'root' ? '#' : '$'; break;
      case 't': out += timeOf(s, '%H:%M:%S', now); break;
      case 'T': out += timeOf(s, '%I:%M:%S', now); break;
      case 'A': out += timeOf(s, '%H:%M', now); break;
      case '@': out += timeOf(s, '%I:%M %p', now); break;
      case 'd': out += timeOf(s, '%a %b %d', now); break;
      case 'n': out += ' '; break;
      case 's': out += 'bash'; break;
      case 'v': out += '5.2'; break;
      case 'V': out += '5.2.15'; break;
      case '\\': out += '\\'; break;
      default: out += '\\' + e;
    }
  }
  return out;
}

/** zsh's prompt escapes (%n %m %M %~ %d %/ %1~ %c %. %# %% %T %* %D %y %l), its colours and
 *  styles (%F{..} %f %K{..} %k %B %b %U %u %S %s) dropped. */
export function zshPrompt(s: SimState, prompt: string): string {
  const now = nowOf(s);
  let out = '';
  for (let i = 0; i < prompt.length; i++) {
    const c = prompt[i]!;
    if (c !== '%' || i + 1 >= prompt.length) {
      out += c;
      continue;
    }
    let e = prompt[++i]!;
    let count = '';
    while (/[0-9]/.test(e) && i + 1 < prompt.length) {
      count += e;
      e = prompt[++i]!;
    }
    switch (e) {
      case 'n': out += s.user; break;
      case 'm': out += s.host.split('.')[0]; break;
      case 'M': out += s.host; break;
      case '~': {
        const full = tilde(s);
        out += count === '' ? full : full === '~' || full === '/' ? full : full.split('/').filter((x) => x !== '').slice(-Number(count)).join('/');
        break;
      }
      case 'd':
      case '/': out += s.cwd; break;
      case 'c':
      case '.': out += s.cwd === s.home ? '~' : s.cwd === '/' ? '/' : basename(s.cwd); break;
      case '#': out += s.user === 'root' ? '#' : '%'; break;
      case '%': out += '%'; break;
      case 'T': out += timeOf(s, '%H:%M', now); break;
      case '*': out += timeOf(s, '%H:%M:%S', now); break;
      case 'D': out += timeOf(s, '%y-%m-%d', now); break;
      case 'y':
      case 'l': out += 'pts/0'; break;
      case 'F':
      case 'K':
        if (prompt[i + 1] === '{') i = Math.max(i, prompt.indexOf('}', i));
        break;
      case 'f': case 'k': case 'B': case 'b': case 'U': case 'u': case 'S': case 's': case 'E': break;
      default: out += '%' + count + e;
    }
  }
  return out;
}

/** The prompt the player sees now: their PS1 (bash) or PROMPT/PS1 (zsh), else the default. One
 *  line, at most 160 characters. */
export function renderPrompt(s: SimState, env: (name: string) => string): string {
  let text: string;
  if (s.shell === 'zsh') {
    const p = own(s.vars, 'PROMPT') ?? own(s.vars, 'PS1') ?? '%n@%m %1~ %# ';
    text = zshPrompt(s, p);
  } else {
    const p = own(s.vars, 'PS1');
    text = p === undefined ? `${s.user}@${s.host}:${tilde(s)}${s.user === 'root' ? '#' : '$'} ` : bashPrompt(s, p, env);
  }
  // eslint-disable-next-line no-control-regex
  text = text.replace(/[\u0000-\u001F\u007F-\u009F]/g, '');
  return text.length > 160 ? text.slice(0, 157) + '...' : text;
}

// ------------------------------------------------------------------ builtins

const quoteAlias = (v: string): string => `'${v.replace(/'/g, "'\\''")}'`;

const alias: Command = (ctx, args) => {
  const s = ctx.s;
  const words = args.filter((a) => a !== '--');
  if (words.length === 0 || (words.length === 1 && words[0] === '-p')) {
    return ok(Object.keys(s.aliases).sort().map((k) => `${s.shell === 'zsh' ? '' : 'alias '}${k}=${quoteAlias(own(s.aliases, k)!)}`));
  }
  const out: string[] = [];
  let exit = 0;
  for (const w of words) {
    const eq = w.indexOf('=');
    if (eq < 0) {
      const v = own(s.aliases, w);
      if (v === undefined) {
        out.push(`bash: alias: ${w}: not found`);
        exit = 1;
      } else out.push(`${s.shell === 'zsh' ? '' : 'alias '}${w}=${quoteAlias(v)}`);
      continue;
    }
    const name = w.slice(0, eq);
    if (!NAME.test(name)) {
      out.push(`bash: alias: \`${name}': invalid alias name`);
      exit = 1;
      continue;
    }
    if (!has(s.aliases, name) && Object.keys(s.aliases).length >= MAX_ALIASES) {
      out.push(`bash: alias: ${name}: too many aliases (${MAX_ALIASES})`);
      exit = 1;
      continue;
    }
    setOwn(s.aliases, name, w.slice(eq + 1).slice(0, MAX_BODY));
  }
  return exit === 0 ? ok(out) : { out, exit, fail: true };
};

const unalias: Command = (ctx, args) => {
  const s = ctx.s;
  if (args.includes('-a')) {
    s.aliases = {};
    return ok();
  }
  if (args.length === 0) return fail(['unalias: usage: unalias [-a] name [name ...]'], 2);
  const out: string[] = [];
  for (const a of args) {
    if (has(s.aliases, a)) delete s.aliases[a];
    else out.push(`bash: unalias: ${a}: not found`);
  }
  return out.length > 0 ? fail(out) : ok();
};

/** Words the shell itself understands (type says "is a shell builtin"). */
export const SHELL_BUILTINS = new Set(['alias', 'unalias', 'source', '.', 'type', 'cd', 'pwd', 'echo', 'export', 'unset', 'history', 'exit', 'logout', 'help', 'kill', 'true', 'false', 'test', '[', 'set', 'shopt', 'setopt', 'unsetopt', 'autoload', 'bindkey', 'zstyle', 'compinit']);

/** type: what a name is to this shell. `available` says whether a command is on this machine. */
export function makeType(available: (ctx: Parameters<Command>[0], name: string) => boolean): Command {
  return (ctx, args) => {
    const s = ctx.s;
    const out: string[] = [];
    let exit = 0;
    for (const a of args.filter((x) => !x.startsWith('-'))) {
      const v = own(s.aliases, a);
      const f = own(s.functions, a);
      if (v !== undefined) out.push(`${a} is aliased to \`${v}'`);
      else if (f !== undefined) out.push(`${a} is a function`, `${a} () `, '{ ', ...f.split(/;\s*/).filter((x) => x !== '').map((x) => `    ${x};`), '}');
      else if (SHELL_BUILTINS.has(a)) out.push(`${a} is a shell builtin`);
      else if (available(ctx, a)) out.push(`${a} is /usr/bin/${a}`);
      else {
        out.push(`bash: type: ${a}: not found`);
        exit = 1;
      }
    }
    return exit === 0 ? ok(out) : { out, exit, fail: true };
  };
}

/** chsh -s <shell> [user]: the login shell in /etc/passwd, for the next terminal. */
const chsh: Command = (ctx, args) => {
  const s = ctx.s;
  const shells = ['/bin/sh', '/bin/bash', '/usr/bin/sh', '/usr/bin/bash'];
  const zsh = commandInstalled(ctx.catalog, s, 'zsh');
  if (zsh) shells.push('/bin/zsh', '/usr/bin/zsh');
  if (args.includes('-l') || args.includes('--list-shells')) return ok(shells);
  const i = args.findIndex((a) => a === '-s' || a === '--shell');
  const target = i >= 0 ? args[i + 1] : args.find((a) => a.startsWith('--shell='))?.slice('--shell='.length);
  const user = args.filter((a, k) => !a.startsWith('-') && k !== i + 1).at(-1) ?? s.user;
  if (target === undefined) return fail(['Usage: chsh -s <shell> [user]', `(Changing the login shell for ${user}; chsh -l lists the shells this machine has.)`], 1);
  if (user !== s.user && !ctx.root) return fail([`chsh: running UID doesn't match UID of user we're altering, shell change denied`], 1);
  if (!shells.includes(target)) {
    return fail([`chsh: ${target} is an invalid shell`, ...(/zsh$/.test(target) && !zsh ? [ctx.t('sh.chsh_no_zsh', { cmd: ctx.s.pkg.distro === 'rhel' ? 'sudo dnf install zsh' : ctx.s.pkg.distro === 'alpine' ? 'apk add zsh' : 'sudo apt install zsh' })] : [])], 1);
  }
  const name: ShellName = target.endsWith('zsh') ? 'zsh' : 'bash';
  // the passwd line's seventh field
  const n = s.fs['/etc/passwd'];
  if (n?.type === 'file' && n.content !== undefined) {
    const content = n.content.split('\n').map((l) => (l.startsWith(`${user}:`) ? l.split(':').slice(0, 6).concat(target).join(':') : l)).join('\n');
    s.fs['/etc/passwd'] = { ...n, content, size: utf8Length(content) };
  }
  if (user === s.user) s.loginShell = name;
  return ok(s.pkg.distro === 'rhel' ? [`Changing shell for ${user}.`, 'Shell changed.'] : []);
};

/** test and [: the file tests, string and number comparisons an rc file uses. */
const testCmd = (bracket: boolean): Command => (ctx, raw) => {
  let args = raw;
  if (bracket) {
    if (args.at(-1) !== ']') return fail(["bash: [: missing `]'"], 2);
    args = args.slice(0, -1);
  }
  const no = (b: boolean): CmdResult => ({ out: [], exit: b ? 0 : 1, fail: false });
  let negate = false;
  if (args[0] === '!') {
    negate = true;
    args = args.slice(1);
  }
  const res = (b: boolean) => no(negate ? !b : b);
  if (args.length === 0) return res(false);
  if (args.length === 1) return res(args[0] !== '');
  if (args.length === 2) {
    const [op, x] = args as [string, string];
    const node = ctx.s.fs[abs(ctx, x)];
    switch (op) {
      case '-z': return res(x === '');
      case '-n': return res(x !== '');
      case '-e': case '-a': case '-r': case '-w': return res(node !== undefined);
      case '-f': return res(node?.type === 'file');
      case '-d': return res(node?.type === 'dir');
      case '-s': return res(node?.type === 'file' && node.size > 0);
      case '-x': return res(node !== undefined);
      case '-L': case '-h': return res(false);
      default: return fail([`bash: ${bracket ? '[' : 'test'}: ${op}: unary operator expected`], 2);
    }
  }
  const [a, op, b] = args as [string, string, string];
  switch (op) {
    case '=': case '==': return res(a === b);
    case '!=': return res(a !== b);
    case '-eq': return res(Number(a) === Number(b));
    case '-ne': return res(Number(a) !== Number(b));
    case '-lt': return res(Number(a) < Number(b));
    case '-gt': return res(Number(a) > Number(b));
    case '-le': return res(Number(a) <= Number(b));
    case '-ge': return res(Number(a) >= Number(b));
    default: return fail([`bash: ${bracket ? '[' : 'test'}: ${op}: binary operator expected`], 2);
  }
};

/** Options an rc file sets that change nothing in this terminal: accepted quietly, as a shell
 *  would, so a real .zshrc or .bashrc reads without errors. */
const quiet: Command = () => ok();

/** source and .: the session reads the file into this shell (session.ts sourceInto). */
const source: Command = (ctx, args) => {
  const file = args[0];
  if (file === undefined) return fail(['bash: source: filename argument required', 'source: usage: source filename [arguments]'], 2);
  const p = abs(ctx, file);
  const n = ctx.s.fs[p];
  if (!n) return fail([`bash: ${file}: No such file or directory`]);
  if (n.type === 'dir') return fail([`bash: source: ${file}: is a directory`]);
  return { out: [], exit: 0, source: { path: p } };
};

/** zsh or bash typed at the prompt: a new shell over this one, reading its rc file; exit goes back. */
const startShell = (name: ShellName): Command => (ctx, args) => {
  if (args.length > 0 && !args.every((a) => a === '-l' || a === '-i' || a === '--login')) return fail([`${name}: this terminal starts ${name} only as an interactive shell (no scripts or -c)`], 2);
  return { out: [], exit: 0, source: { path: `${ctx.s.home}/${RC_FILE[name]}`, shell: name } };
};

export const RC_COMMANDS: Record<string, Command> = {
  alias,
  unalias,
  chsh,
  test: testCmd(false),
  '[': testCmd(true),
  source,
  '.': source,
  zsh: startShell('zsh'),
  bash: startShell('bash'),
  set: quiet,
  shopt: quiet,
  setopt: quiet,
  unsetopt: quiet,
  autoload: quiet,
  bindkey: quiet,
  zstyle: quiet,
  compinit: quiet,
};

/** The prompt variable each shell reads (for the help line). */
export const PROMPT_VAR: Record<ShellName, string> = { bash: 'PS1', zsh: 'PROMPT' };
