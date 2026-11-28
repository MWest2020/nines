// A modal subset of vim for the in-game editor (Mark, 28 Nov 2026: "niet alleen edit, maar ook vim
// kunnen installeren"). Pure: the overlay feeds it key names and renders the state; the session
// saves what it hands back. Keys are DOM key names ("i", "Escape", "Enter", "ArrowLeft") with
// "C-" for Ctrl ("C-r").
//
// Normal mode: h j k l and the arrows, w b e, 0 ^ $, gg G (with counts), x, dd yy cc, d/y/c with
// w b e $ 0, D C, p P, u and Ctrl-R, J, r, i a I A o O, / ? n N, : and ZZ ZQ.
// Command line: :w :w name :q :q! :wq :x :wq! :qa :e! :N (a line) :set number|nonumber|expandtab
// :s/old/new/g and :%s/old/new/g. Everything else answers like vim (E492, E37, E486).
//
// The classic meme is built in: a first-timer who cannot get out (Esc again and again, Ctrl-C,
// :q on a changed file, typing :wq while still in insert mode) gets a hint after a few tries; the
// overlay shows it and awards "Escaped vim" on the way out.

import { safeRegExp } from '../sim/regex';

export type VimMode = 'normal' | 'insert' | 'command' | 'search';

interface Snapshot {
  lines: string[];
  row: number;
  col: number;
}

export interface VimState {
  path: string;
  lines: string[];
  row: number;
  col: number;
  mode: VimMode;
  /** what follows ":" or "/" while typing it */
  cmdline: string;
  /** "/" or "?" for the search being typed */
  searchDir: '/' | '?';
  /** an operator or prefix waiting for its motion: d, y, c, g, r, Z */
  pending: string;
  count: string;
  register: { text: string[]; linewise: boolean } | null;
  undo: Snapshot[];
  redo: Snapshot[];
  /** the buffer when insert mode began, so one insert is one undo step */
  insertFrom: Snapshot | null;
  lastSearch: { pattern: string; back: boolean } | null;
  number: boolean;
  expandtab: boolean;
  /** changed since the last write */
  modified: boolean;
  /** the text as last written (or opened): undo back to it is not a change */
  saved: string;
  /** the file did not exist before */
  isNew: boolean;
  /** the status line's message, and whether it is an error (shown in red) */
  message: string;
  error: boolean;
  /** tries at getting out that did not work */
  flails: number;
  /** Esc presses in a row in normal mode */
  escRun: number;
  /** the "how to exit" hint is due (the overlay shows it once) */
  hint: boolean;
}

export interface VimEffect {
  /** write the buffer: its text, and the name typed after :w if any */
  save?: { text: string; as?: string };
  /** leave the editor */
  quit?: true;
}

export const FLAILS_FOR_HINT = 3;
const UNDO_LIMIT = 100;
/** The buffer never grows past this many lines (a held-down p cannot eat the device's memory). */
export const MAX_LINES = 20_000;

export function newVim(path: string, content: string, isNew = false): VimState {
  const text = content.replace(/\r\n?/g, '\n');
  const lines = text === '' ? [''] : text.replace(/\n$/, '').split('\n');
  return {
    path,
    lines,
    row: 0,
    col: 0,
    mode: 'normal',
    cmdline: '',
    searchDir: '/',
    pending: '',
    count: '',
    register: null,
    undo: [],
    redo: [],
    insertFrom: null,
    lastSearch: null,
    number: false,
    expandtab: false,
    modified: false,
    saved: lines.join('\n'),
    isNew,
    message: isNew ? `"${path}" [New]` : `"${path}" ${lines.length}L, ${byteLength(content)}B`,
    error: false,
    flails: 0,
    escRun: 0,
    hint: false,
  };
}

/** The buffer as the file vim writes: lines joined, with a final newline. */
export function vimText(st: VimState): string {
  return st.lines.length === 1 && st.lines[0] === '' ? '' : st.lines.join('\n') + '\n';
}

const byteLength = (s: string): number => new TextEncoder().encode(s).length;

const snap = (st: VimState): Snapshot => ({ lines: [...st.lines], row: st.row, col: st.col });

function pushUndo(st: VimState, s: Snapshot = snap(st)): void {
  st.undo.push(s);
  if (st.undo.length > UNDO_LIMIT) st.undo.shift();
  st.redo = [];
}

function changed(st: VimState): void {
  st.modified = true;
}

function say(st: VimState, message: string, error = false): void {
  st.message = message;
  st.error = error;
}

function flail(st: VimState): void {
  st.flails++;
  if (st.flails >= FLAILS_FOR_HINT && !st.hint) st.hint = true;
}

const line = (st: VimState): string => st.lines[st.row] ?? '';

/** Normal mode keeps the cursor on a character; insert mode may sit after the last one. */
function clamp(st: VimState): void {
  st.row = Math.max(0, Math.min(st.row, st.lines.length - 1));
  const max = st.mode === 'insert' ? line(st).length : Math.max(0, line(st).length - 1);
  st.col = Math.max(0, Math.min(st.col, max));
}

const isWord = (c: string | undefined): boolean => c !== undefined && /[A-Za-z0-9_]/.test(c);
const kind = (c: string | undefined): number => (c === undefined || /\s/.test(c) ? 0 : isWord(c) ? 1 : 2);

/** The position of the next word start (vim's w), across lines. */
function wordForward(st: VimState, row: number, col: number): [number, number] {
  let r = row;
  let c = col;
  const l = st.lines[r] ?? '';
  const k = kind(l[c]);
  while (c < l.length && kind(l[c]) === k && k !== 0) c++;
  for (;;) {
    const cur = st.lines[r] ?? '';
    while (c < cur.length && kind(cur[c]) === 0) c++;
    if (c < cur.length) return [r, c];
    // no next word: past the end of the last line (dw deletes to the end; w is clamped back)
    if (r >= st.lines.length - 1) return [r, cur.length];
    r++;
    c = 0;
    if ((st.lines[r] ?? '') === '') return [r, 0];
  }
}

/**
 * vim's "magic" pattern syntax as a JavaScript RegExp source: ( ) | + ? { } are literal and their
 * backslashed forms are operators; \< and \> are word boundaries; . * [ ] ^ $ mean what they do in
 * JavaScript. Null for a pattern that is too long or could backtrack for ages (src/sim/regex.ts).
 */
export function vimRegExp(pattern: string, flags = ''): RegExp | null {
  let out = '';
  for (let i = 0; i < pattern.length; i++) {
    const c = pattern[i]!;
    if (c === '\\' && i + 1 < pattern.length) {
      const n = pattern[++i]!;
      if ('()|+?{}'.includes(n)) out += n;
      else if (n === '<' || n === '>') out += '\\b';
      else out += `\\${n}`;
    } else if ('()|+?{}'.includes(c)) out += `\\${c}`;
    else out += c;
  }
  return safeRegExp(out, flags);
}

/** Split :s's body on its separator, honouring a backslashed separator (\/ in a path). */
function splitSub(body: string, sep: string): string[] {
  const parts: string[] = [''];
  for (let i = 0; i < body.length; i++) {
    const c = body[i]!;
    if (c === '\\' && body[i + 1] === sep) {
      parts[parts.length - 1] += sep;
      i++;
    } else if (c === sep) parts.push('');
    else parts[parts.length - 1] += c;
  }
  return parts;
}

/** The previous word start (vim's b). */
function wordBack(st: VimState, row: number, col: number): [number, number] {
  let r = row;
  let c = col - 1;
  for (;;) {
    const cur = st.lines[r] ?? '';
    while (c >= 0 && kind(cur[c]) === 0) c--;
    if (c >= 0) {
      const k = kind(cur[c]);
      while (c > 0 && kind(cur[c - 1]) === k) c--;
      return [r, c];
    }
    if (r === 0) return [0, 0];
    r--;
    c = (st.lines[r] ?? '').length - 1;
    if ((st.lines[r] ?? '') === '') return [r, 0];
  }
}

/** The end of the word (vim's e). */
function wordEnd(st: VimState, row: number, col: number): [number, number] {
  let r = row;
  let c = col + 1;
  for (;;) {
    const cur = st.lines[r] ?? '';
    while (c < cur.length && kind(cur[c]) === 0) c++;
    if (c < cur.length) {
      const k = kind(cur[c]);
      while (c + 1 < cur.length && kind(cur[c + 1]) === k) c++;
      return [r, c];
    }
    if (r >= st.lines.length - 1) return [r, Math.max(0, cur.length - 1)];
    r++;
    c = 0;
  }
}

const firstNonBlank = (l: string): number => Math.max(0, l.search(/\S|$/));

function insertLines(st: VimState, at: number, add: string[]): void {
  const room = Math.max(0, MAX_LINES - st.lines.length);
  if (add.length > room) say(st, 'E342: Out of memory!  (allocating lines)', true);
  st.lines.splice(at, 0, ...add.slice(0, room));
}

function enterInsert(st: VimState): void {
  st.insertFrom = snap(st);
  st.mode = 'insert';
  say(st, '');
}

function search(st: VimState, pattern: string, back: boolean): void {
  const re = vimRegExp(pattern, 'g');
  if (!re) {
    say(st, `E486: Pattern not found: ${pattern}`, true);
    return;
  }
  /** Match starts on a line, tested against the whole line so ^ and \< mean what they say. */
  const starts = (l: string): number[] => {
    const found: number[] = [];
    re.lastIndex = 0;
    for (let m = re.exec(l); m && found.length < 1000; m = re.exec(l)) {
      found.push(m.index);
      if (m[0] === '') re.lastIndex++;
    }
    return found;
  };
  const n = st.lines.length;
  for (let i = 0; i <= n; i++) {
    const r = back ? (st.row - i + n * 2) % n : (st.row + i) % n;
    const all = starts(st.lines[r] ?? '');
    let at: number | undefined;
    if (back) at = [...all].reverse().find((c) => i !== 0 || c < st.col) ?? (i === n ? all.at(-1) : undefined);
    else at = all.find((c) => i !== 0 || c > st.col) ?? (i === n ? all[0] : undefined);
    if (i === n && at === undefined) break;
    if (at === undefined) continue;
    const wrapped = back ? r > st.row || (r === st.row && at >= st.col) : r < st.row || (r === st.row && at <= st.col);
    st.row = r;
    st.col = at;
    say(st, wrapped ? (back ? 'search hit TOP, continuing at BOTTOM' : 'search hit BOTTOM, continuing at TOP') : `${back ? '?' : '/'}${pattern}`, wrapped);
    return;
  }
  say(st, `E486: Pattern not found: ${pattern}`, true);
}

/** Delete or yank from (r1,c1) to (r2,c2) exclusive, charwise. */
function cutRange(st: VimState, r1: number, c1: number, r2: number, c2: number, del: boolean): void {
  if (r2 < r1 || (r2 === r1 && c2 < c1)) [r1, c1, r2, c2] = [r2, c2, r1, c1];
  const text: string[] = [];
  if (r1 === r2) text.push((st.lines[r1] ?? '').slice(c1, c2));
  else {
    text.push((st.lines[r1] ?? '').slice(c1));
    for (let r = r1 + 1; r < r2; r++) text.push(st.lines[r] ?? '');
    text.push((st.lines[r2] ?? '').slice(0, c2));
  }
  st.register = { text, linewise: false };
  if (!del) return;
  const head = (st.lines[r1] ?? '').slice(0, c1);
  const tail = (st.lines[r2] ?? '').slice(c2);
  st.lines.splice(r1, r2 - r1 + 1, head + tail);
  st.row = r1;
  st.col = c1;
  changed(st);
}

function substitute(st: VimState, all: boolean, body: string): void {
  const sep = body[0];
  if (sep === undefined || /[A-Za-z0-9\\" ]/.test(sep)) {
    say(st, 'E492: Not an editor command: s' + body, true);
    return;
  }
  const parts = splitSub(body.slice(1), sep);
  const [from, to = '', flags = ''] = parts;
  if (!from) {
    say(st, 'E35: No previous regular expression', true);
    return;
  }
  const re = vimRegExp(from, flags.includes('g') ? 'g' : '');
  if (!re) {
    say(st, `E486: Pattern not found: ${from}`, true);
    return;
  }
  const before = snap(st);
  let count = 0;
  let lastRow = st.row;
  const rows = all ? st.lines.map((_, i) => i) : [st.row];
  for (const r of rows) {
    const l = st.lines[r] ?? '';
    const next = l.replace(re, () => {
      count++;
      return to.replace(/\\(.)/g, '$1');
    });
    if (next !== l) {
      st.lines[r] = next;
      lastRow = r;
    }
  }
  if (count === 0) {
    say(st, `E486: Pattern not found: ${from}`, true);
    return;
  }
  pushUndo(st, before);
  changed(st);
  st.row = lastRow;
  st.col = firstNonBlank(line(st));
  say(st, count > 1 ? `${count} substitutions on ${new Set(rows.filter((r) => before.lines[r] !== st.lines[r])).size} lines` : '');
}

function runCommand(st: VimState, raw: string): VimEffect {
  const cmd = raw.trim();
  st.mode = 'normal';
  if (cmd === '') return {};
  if (/^\d+$/.test(cmd)) {
    st.row = Number(cmd) - 1;
    clamp(st);
    st.col = firstNonBlank(line(st));
    return {};
  }
  if (cmd === '$') {
    st.row = st.lines.length - 1;
    st.col = firstNonBlank(line(st));
    return {};
  }
  const m = /^(%?)s(.*)$/.exec(cmd);
  if (m && m[2] !== undefined && m[2] !== '' && !/^[a-z]/.test(m[2])) {
    substitute(st, m[1] === '%', m[2]);
    return {};
  }
  const [name = '', ...rest] = cmd.split(/\s+/);
  const arg = rest.join(' ');
  const write = (): VimEffect => {
    const text = vimText(st);
    const shown = arg || st.path;
    say(st, `"${shown}" ${st.isNew && !arg ? '[New] ' : ''}${st.lines.length}L, ${byteLength(text)}B written`);
    if (!arg) {
      st.modified = false;
      st.saved = st.lines.join('\n');
      st.isNew = false;
    }
    return { save: arg ? { text, as: arg } : { text } };
  };
  switch (name) {
    case 'w':
    case 'write':
    case 'w!':
      return write();
    case 'q':
    case 'quit':
    case 'qa':
    case 'qall':
      if (st.modified) {
        say(st, 'E37: No write since last change (add ! to override)', true);
        flail(st);
        return {};
      }
      return { quit: true };
    case 'q!':
    case 'quit!':
    case 'qa!':
    case 'qall!':
    case 'cq':
      return { quit: true };
    case 'wq':
    case 'wq!':
    case 'wqa':
    case 'wqall':
    case 'xa':
    case 'xall':
      return { ...write(), quit: true };
    case 'x':
    case 'xit':
    case 'exi':
    case 'exit':
      if (!st.modified && !arg) return { quit: true };
      return { ...write(), quit: true };
    case 'e!':
      // back to the file as last written
      st.lines = st.saved.split('\n');
      st.row = Math.min(st.row, st.lines.length - 1);
      st.col = 0;
      st.undo = [];
      st.redo = [];
      st.modified = false;
      say(st, `"${st.path}" ${st.lines.length}L`);
      return {};
    case 'set':
    case 'se': {
      const opt = rest[0] ?? '';
      const on: Record<string, () => void> = {
        number: () => (st.number = true),
        nu: () => (st.number = true),
        nonumber: () => (st.number = false),
        nonu: () => (st.number = false),
        'number!': () => (st.number = !st.number),
        'nu!': () => (st.number = !st.number),
        expandtab: () => (st.expandtab = true),
        et: () => (st.expandtab = true),
        noexpandtab: () => (st.expandtab = false),
        noet: () => (st.expandtab = false),
      };
      const harmless = ['paste', 'nopaste', 'ai', 'autoindent', 'noai', 'hlsearch', 'hls', 'nohlsearch', 'nohls', 'ignorecase', 'ic', 'list', 'nolist', 'ruler', 'syntax'];
      const query = /^(number|nu|expandtab|et)\?$/.exec(opt);
      if (query) say(st, `  ${(query[1] === 'number' || query[1] === 'nu' ? st.number : st.expandtab) ? '' : 'no'}${query[1] === 'nu' ? 'number' : query[1] === 'et' ? 'expandtab' : query[1]}`);
      else if (Object.hasOwn(on, opt)) on[opt]!();
      else if (!harmless.includes(opt.replace(/[=:].*$/, '')) && !/^(ts|tabstop|sw|shiftwidth|sts|softtabstop)=\d+$/.test(opt)) say(st, `E518: Unknown option: ${opt}`, true);
      return {};
    }
    case 'syntax':
    case 'noh':
    case 'nohlsearch':
      return {};
    case 'h':
    case 'help':
      say(st, 'This vim has no help files. :w saves, :q quits, :wq does both, :q! quits without saving.');
      return {};
    default:
      say(st, `E492: Not an editor command: ${cmd}`, true);
      return {};
  }
}

/** One key in normal mode. */
function normalKey(st: VimState, key: string): VimEffect {
  // an operator or prefix waiting for the next key
  if (st.pending === 'r') {
    st.pending = '';
    if (key.length === 1 && line(st).length > 0) {
      pushUndo(st);
      const l = line(st);
      st.lines[st.row] = l.slice(0, st.col) + key + l.slice(st.col + 1);
      changed(st);
    }
    return {};
  }
  if (st.pending === 'Z') {
    st.pending = '';
    if (key === 'Z') return runCommand(st, 'x');
    if (key === 'Q') return runCommand(st, 'q!');
    return {};
  }
  if (/^[1-9]$/.test(key) || (key === '0' && st.count !== '')) {
    st.count = (st.count + key).slice(0, 5);
    return {};
  }
  const n = Math.max(1, Number(st.count || '1'));
  const hadCount = st.count !== '';
  st.count = '';
  if (st.pending === 'g') {
    st.pending = '';
    if (key === 'g') {
      st.row = hadCount ? n - 1 : 0;
      clamp(st);
      st.col = firstNonBlank(line(st));
    }
    return {};
  }
  if (st.pending === 'd' || st.pending === 'y' || st.pending === 'c') {
    const op = st.pending;
    st.pending = '';
    const del = op !== 'y';
    if (key === op) {
      // dd, yy, cc: whole lines
      const take = st.lines.slice(st.row, st.row + n);
      st.register = { text: take, linewise: true };
      if (op === 'y') {
        if (take.length > 2) say(st, `${take.length} lines yanked`);
        return {};
      }
      pushUndo(st);
      if (op === 'c') {
        st.lines.splice(st.row, take.length, '');
        st.col = 0;
        changed(st);
        st.insertFrom = st.undo[st.undo.length - 1] ?? null;
        st.mode = 'insert';
        return {};
      }
      st.lines.splice(st.row, take.length);
      if (st.lines.length === 0) st.lines.push('');
      clamp(st);
      st.col = firstNonBlank(line(st));
      changed(st);
      if (take.length > 2) say(st, `${take.length} fewer lines`);
      return {};
    }
    let to: [number, number] | null = null;
    if (key === 'w') {
      // cw on a word changes to the end of the word, as vim does; on blanks it changes the blanks
      const onWord = kind(line(st)[st.col]) !== 0;
      let p: [number, number] = [st.row, st.col];
      for (let i = 0; i < n; i++) p = op === 'c' && onWord ? wordEnd(st, p[0], p[1]) : wordForward(st, p[0], p[1]);
      to = op === 'c' && onWord ? [p[0], p[1] + 1] : p[0] !== st.row ? [st.row, line(st).length] : p;
    } else if (key === 'e') {
      let p: [number, number] = [st.row, st.col];
      for (let i = 0; i < n; i++) p = wordEnd(st, p[0], p[1]);
      to = [p[0], p[1] + 1];
    } else if (key === 'b') {
      let p: [number, number] = [st.row, st.col];
      for (let i = 0; i < n; i++) p = wordBack(st, p[0], p[1]);
      to = p;
    } else if (key === '$') to = [st.row, line(st).length];
    else if (key === '0') to = [st.row, 0];
    if (!to) return {};
    if (del) pushUndo(st);
    cutRange(st, st.row, st.col, to[0], to[1], del);
    if (op === 'c') {
      st.insertFrom = st.undo[st.undo.length - 1] ?? null;
      st.mode = 'insert';
    }
    clamp(st);
    return {};
  }

  switch (key) {
    case 'h':
    case 'ArrowLeft':
    case 'Backspace':
      st.col -= n;
      break;
    case 'l':
    case 'ArrowRight':
    case ' ':
      st.col += n;
      break;
    case 'j':
    case 'ArrowDown':
    case 'Enter':
      st.row += n;
      if (key === 'Enter') st.col = firstNonBlank(st.lines[Math.min(st.row, st.lines.length - 1)] ?? '');
      break;
    case 'k':
    case 'ArrowUp':
      st.row -= n;
      break;
    case '0':
    case 'Home':
      st.col = 0;
      break;
    case '^':
      st.col = firstNonBlank(line(st));
      break;
    case '$':
    case 'End':
      st.row += n - 1;
      clamp(st);
      st.col = line(st).length;
      break;
    case 'w':
      for (let i = 0; i < n; i++) [st.row, st.col] = wordForward(st, st.row, st.col);
      break;
    case 'b':
      for (let i = 0; i < n; i++) [st.row, st.col] = wordBack(st, st.row, st.col);
      break;
    case 'e':
      for (let i = 0; i < n; i++) [st.row, st.col] = wordEnd(st, st.row, st.col);
      break;
    case 'G':
      st.row = hadCount ? n - 1 : st.lines.length - 1;
      clamp(st);
      st.col = firstNonBlank(line(st));
      break;
    case 'g':
    case 'd':
    case 'y':
    case 'c':
    case 'r':
    case 'Z':
      st.pending = key;
      if (hadCount) st.count = String(n);
      return {};
    case 'x':
    case 'Delete': {
      if (line(st).length === 0) break;
      pushUndo(st);
      cutRange(st, st.row, st.col, st.row, Math.min(line(st).length, st.col + n), true);
      break;
    }
    case 'D':
      pushUndo(st);
      cutRange(st, st.row, st.col, st.row, line(st).length, true);
      break;
    case 'C':
      pushUndo(st);
      cutRange(st, st.row, st.col, st.row, line(st).length, true);
      st.insertFrom = st.undo[st.undo.length - 1] ?? null;
      st.mode = 'insert';
      break;
    case 'p':
    case 'P': {
      const reg = st.register;
      if (!reg) {
        say(st, 'E353: Nothing in register "', true);
        break;
      }
      pushUndo(st);
      if (reg.linewise) {
        const add = Array.from({ length: Math.min(n, 1000) }, () => reg.text).flat();
        const at = key === 'p' ? st.row + 1 : st.row;
        insertLines(st, at, add);
        st.row = at;
        st.col = firstNonBlank(line(st));
      } else {
        const l = line(st);
        const at = key === 'p' && l.length > 0 ? st.col + 1 : st.col;
        const text = reg.text.join('\n').repeat(Math.min(n, 1000));
        const parts = (l.slice(0, at) + text + l.slice(at)).split('\n');
        st.lines.splice(st.row, 1, ...parts.slice(0, Math.max(1, MAX_LINES - st.lines.length + 1)));
        if (parts.length === 1) st.col = at + text.length - 1;
      }
      changed(st);
      break;
    }
    case 'J': {
      if (st.row >= st.lines.length - 1) break;
      pushUndo(st);
      const a = line(st).replace(/\s+$/, '');
      const b = (st.lines[st.row + 1] ?? '').replace(/^\s+/, '');
      st.lines.splice(st.row, 2, b === '' ? a : `${a} ${b}`);
      st.col = a.length;
      changed(st);
      break;
    }
    case 'u': {
      const prev = st.undo.pop();
      if (!prev) {
        say(st, 'Already at oldest change');
        break;
      }
      st.redo.push(snap(st));
      st.lines = prev.lines;
      st.row = prev.row;
      st.col = prev.col;
      st.modified = st.lines.join('\n') !== st.saved;
      say(st, '1 change; before #' + (st.undo.length + 1));
      break;
    }
    case 'C-r': {
      const next = st.redo.pop();
      if (!next) {
        say(st, 'Already at newest change');
        break;
      }
      st.undo.push(snap(st));
      st.lines = next.lines;
      st.row = next.row;
      st.col = next.col;
      st.modified = st.lines.join('\n') !== st.saved;
      break;
    }
    case 'i':
      enterInsert(st);
      break;
    case 'a':
      enterInsert(st);
      if (line(st).length > 0) st.col++;
      break;
    case 'I':
      enterInsert(st);
      st.col = firstNonBlank(line(st));
      break;
    case 'A':
      enterInsert(st);
      st.col = line(st).length;
      break;
    case 'o':
    case 'O': {
      enterInsert(st);
      const at = key === 'o' ? st.row + 1 : st.row;
      insertLines(st, at, ['']);
      st.row = at;
      st.col = 0;
      changed(st);
      break;
    }
    case ':':
      st.mode = 'command';
      st.cmdline = '';
      say(st, '');
      return {};
    case '/':
    case '?':
      st.mode = 'search';
      st.searchDir = key;
      st.cmdline = '';
      say(st, '');
      return {};
    case 'n':
    case 'N':
      if (!st.lastSearch) say(st, 'E35: No previous regular expression', true);
      else search(st, st.lastSearch.pattern, key === 'N' ? !st.lastSearch.back : st.lastSearch.back);
      break;
    case 'Escape':
      // nothing to cancel: vim beeps. Three in a row is someone looking for the exit (one or two
      // is a vim user's habit).
      if (st.escRun === 3) flail(st);
      break;
    case 'C-c':
      say(st, 'Type  :qa!  and press <Enter> to abandon all changes and exit Vim');
      flail(st);
      break;
    case 'C-x':
    case 'C-z':
    case 'C-d':
    case 'C-q':
    case 'C-w':
      flail(st);
      break;
    default:
      break;
  }
  clamp(st);
  return {};
}

/** A line typed in insert mode that looks like a way out: the meme's commonest move. */
const EXIT_WORDS = /:(w?q!?|x|wq!?|qa!?)\s*$|^\s*(exit|quit|logout)\s*$/;

function insertKey(st: VimState, key: string): VimEffect {
  const l = line(st);
  switch (key) {
    case 'Escape':
    case 'C-c':
    case 'C-[': {
      st.mode = 'normal';
      if (st.insertFrom && st.insertFrom.lines.join('\n') !== st.lines.join('\n')) pushUndo(st, st.insertFrom);
      st.insertFrom = null;
      st.col = Math.max(0, st.col - 1);
      clamp(st);
      return {};
    }
    case 'Enter':
      if (EXIT_WORDS.test(l.slice(0, st.col))) flail(st);
      if (st.lines.length >= MAX_LINES) return {};
      st.lines.splice(st.row, 1, l.slice(0, st.col), l.slice(st.col));
      st.row++;
      st.col = 0;
      changed(st);
      return {};
    case 'Backspace':
    case 'C-h':
      if (st.col > 0) {
        st.lines[st.row] = l.slice(0, st.col - 1) + l.slice(st.col);
        st.col--;
      } else if (st.row > 0) {
        const prev = st.lines[st.row - 1] ?? '';
        st.lines.splice(st.row - 1, 2, prev + l);
        st.row--;
        st.col = prev.length;
      } else return {};
      changed(st);
      return {};
    case 'Delete':
      if (st.col < l.length) st.lines[st.row] = l.slice(0, st.col) + l.slice(st.col + 1);
      else if (st.row < st.lines.length - 1) st.lines.splice(st.row, 2, l + (st.lines[st.row + 1] ?? ''));
      else return {};
      changed(st);
      return {};
    case 'ArrowLeft':
      st.col = Math.max(0, st.col - 1);
      return {};
    case 'ArrowRight':
      st.col = Math.min(l.length, st.col + 1);
      return {};
    case 'ArrowUp':
      st.row = Math.max(0, st.row - 1);
      clamp(st);
      return {};
    case 'ArrowDown':
      st.row = Math.min(st.lines.length - 1, st.row + 1);
      clamp(st);
      return {};
    case 'Home':
      st.col = 0;
      return {};
    case 'End':
      st.col = l.length;
      return {};
    case 'Tab':
      return typeText(st, st.expandtab ? '    ' : '\t');
    default:
      if (key.length === 1 || [...key].length === 1) return typeText(st, key);
      return {};
  }
}

/** Text typed (or pasted) in insert mode; newlines split lines. */
export function typeText(st: VimState, text: string): VimEffect {
  const parts = text.replace(/\r\n?/g, '\n').split('\n');
  parts.forEach((p, i) => {
    if (i > 0) insertKey(st, 'Enter');
    const l = line(st);
    st.lines[st.row] = l.slice(0, st.col) + p + l.slice(st.col);
    st.col += p.length;
  });
  if (text !== '') changed(st);
  return {};
}

function lineKey(st: VimState, key: string): VimEffect {
  switch (key) {
    case 'Escape':
    case 'C-c':
      st.mode = 'normal';
      st.cmdline = '';
      return {};
    case 'Enter': {
      const text = st.cmdline;
      st.cmdline = '';
      if (st.mode === 'search') {
        st.mode = 'normal';
        const back = st.searchDir === '?';
        const pattern = text === '' ? (st.lastSearch?.pattern ?? '') : text;
        if (pattern === '') {
          say(st, 'E35: No previous regular expression', true);
          return {};
        }
        st.lastSearch = { pattern, back };
        search(st, pattern, back);
        clamp(st);
        return {};
      }
      return runCommand(st, text);
    }
    case 'Backspace':
      if (st.cmdline === '') st.mode = 'normal';
      else st.cmdline = st.cmdline.slice(0, -1);
      return {};
    default:
      if ([...key].length === 1 && st.cmdline.length < 500) st.cmdline += key;
      return {};
  }
}

/** Feed one key. Returns what the overlay must do: save, quit, or nothing. */
export function vimKey(st: VimState, key: string): VimEffect {
  if (st.mode === 'insert') return insertKey(st, key);
  if (st.mode === 'command' || st.mode === 'search') return lineKey(st, key);
  st.escRun = key === 'Escape' ? st.escRun + 1 : 0;
  return normalKey(st, key);
}

/** Feed a typed string key by key (tests, and a soft keyboard's burst of input). */
export function vimType(st: VimState, keys: string): VimEffect {
  const effect: VimEffect = {};
  for (const k of keys) {
    const e = vimKey(st, k === '\n' ? 'Enter' : k === '\x1b' ? 'Escape' : k);
    if (e.save) effect.save = e.save;
    if (e.quit) {
      effect.quit = true;
      break;
    }
  }
  return effect;
}

/** The right side of vim's status line: "3,5" and All/Top/Bot/NN%. */
export function vimRuler(st: VimState, visible: number): string {
  const pos = `${st.row + 1},${st.lines[st.row] === '' ? '0-1' : st.col + 1}`;
  const total = st.lines.length;
  const where = total <= visible ? 'All' : st.row < visible / 2 ? 'Top' : st.row >= total - visible / 2 ? 'Bot' : `${Math.round((st.row / total) * 100)}%`;
  return `${pos.padEnd(14)}${where}`;
}

/** The left side of the status line: the mode, the line being typed, or the message. */
export function vimStatus(st: VimState): string {
  if (st.mode === 'insert') return '-- INSERT --';
  if (st.mode === 'command') return `:${st.cmdline}`;
  if (st.mode === 'search') return `${st.searchDir}${st.cmdline}`;
  return st.message;
}
