// A nano emulation for the in-game editor: what a newcomer meets on a Debian box. Pure, like
// vim.ts: the overlay feeds key names ("ArrowUp", "C-o") and renders the state, including nano's
// two-line shortcut bar, whose entries are buttons on a phone.
//
// Supported: typing, Enter, Backspace, Delete, Tab, the arrows, Home and End (and ^A ^E), ^O
// (Write Out, with its file name prompt), ^S (save), ^X (exit; asks "Save modified buffer?" on a
// changed file), ^W (Where Is, repeats the last search on an empty answer), ^K and ^U (cut and
// paste lines; consecutive cuts collect), ^C (the cursor position), ^G (help in the status line).

export type NanoPrompt =
  | { kind: 'write'; text: string; thenQuit: boolean }
  | { kind: 'search'; text: string }
  | { kind: 'save?' };

export interface NanoState {
  path: string;
  lines: string[];
  row: number;
  col: number;
  modified: boolean;
  /** the status line's message, nano's "[ Wrote 3 lines ]" */
  message: string;
  prompt: NanoPrompt | null;
  cut: string[];
  /** the row of the last ^K, so the next one adds to the cut buffer */
  cutRow: number | null;
  lastSearch: string;
}

export interface NanoEffect {
  save?: { text: string; as?: string };
  quit?: true;
}

export const NANO_VERSION = '7.2';
const MAX_LINES = 20_000;

/** The shortcut bar: [key, label] in two rows, as nano 7 prints them. */
export const NANO_SHORTCUTS: readonly (readonly [string, string])[][] = [
  [['^G', 'Help'], ['^O', 'Write Out'], ['^W', 'Where Is'], ['^K', 'Cut'], ['^C', 'Location']],
  [['^X', 'Exit'], ['^R', 'Read File'], ['^\\', 'Replace'], ['^U', 'Paste'], ['^/', 'Go To Line']],
];

/** The shortcut bar while nano asks "Save modified buffer?". */
export const NANO_SAVE_SHORTCUTS: readonly (readonly [string, string])[][] = [[[' Y', 'Yes']], [[' N', 'No'], ['^C', 'Cancel']]];
/** ... and while it asks for a file name or a search. */
export const NANO_PROMPT_SHORTCUTS: readonly (readonly [string, string])[][] = [[['^G', 'Help']], [['^C', 'Cancel']]];

export function newNano(path: string, content: string, isNew = false): NanoState {
  const text = content.replace(/\r\n?/g, '\n');
  const lines = text === '' ? [''] : text.replace(/\n$/, '').split('\n');
  return { path, lines, row: 0, col: 0, modified: false, message: isNew ? '[ New File ]' : `[ Read ${lines.length} line${lines.length === 1 ? '' : 's'} ]`, prompt: null, cut: [], cutRow: null, lastSearch: '' };
}

export function nanoText(st: NanoState): string {
  return st.lines.length === 1 && st.lines[0] === '' ? '' : st.lines.join('\n') + '\n';
}

const line = (st: NanoState): string => st.lines[st.row] ?? '';

function clamp(st: NanoState): void {
  st.row = Math.max(0, Math.min(st.row, st.lines.length - 1));
  st.col = Math.max(0, Math.min(st.col, line(st).length));
}

function write(st: NanoState, as: string | undefined): NanoEffect {
  const text = nanoText(st);
  const n = st.lines.length === 1 && st.lines[0] === '' ? 0 : st.lines.length;
  st.message = `[ Wrote ${n} line${n === 1 ? '' : 's'} ]`;
  if (!as || as === st.path) st.modified = false;
  return { save: as && as !== st.path ? { text, as } : { text } };
}

function search(st: NanoState, needle: string): void {
  if (needle === '') {
    st.message = '[ Cancelled ]';
    return;
  }
  st.lastSearch = needle;
  const want = needle.toLowerCase();
  const n = st.lines.length;
  // the rest of this line, the lines below, the lines above (wrapped), then this line up to here
  for (let i = 0; i <= n; i++) {
    const r = (st.row + i) % n;
    const l = (st.lines[r] ?? '').toLowerCase();
    const at = i === 0 ? l.indexOf(want, st.col + 1) : l.indexOf(want);
    if (at < 0 || (i === n && at > st.col)) continue;
    const wrapped = i === n || r < st.row;
    const only = i === n && at === st.col;
    st.row = r;
    st.col = at;
    st.message = only ? 'This is the only occurrence' : wrapped ? '[ Search Wrapped ]' : '';
    return;
  }
  st.message = `[ "${needle}" not found ]`;
}

function promptKey(st: NanoState, key: string): NanoEffect {
  const p = st.prompt!;
  if (key === 'C-c' || key === 'Escape') {
    st.prompt = null;
    st.message = '[ Cancelled ]';
    return {};
  }
  if (p.kind === 'save?') {
    const k = key.toLowerCase();
    if (k === 'y') {
      st.prompt = { kind: 'write', text: st.path, thenQuit: true };
    } else if (k === 'n') {
      st.prompt = null;
      return { quit: true };
    }
    return {};
  }
  if (key === 'Enter') {
    st.prompt = null;
    if (p.kind === 'write') {
      const name = p.text.trim();
      if (name === '') {
        st.message = '[ Cancelled ]';
        return {};
      }
      const effect = write(st, name === st.path ? undefined : name);
      return p.thenQuit ? { ...effect, quit: true } : effect;
    }
    search(st, p.text === '' ? st.lastSearch : p.text);
    return {};
  }
  if (key === 'Backspace') p.text = p.text.slice(0, -1);
  else if ([...key].length === 1 && p.text.length < 500) p.text += key;
  return {};
}

/** Feed one key. */
export function nanoKey(st: NanoState, key: string): NanoEffect {
  if (st.prompt) return promptKey(st, key);
  const wasCut = key === 'C-k';
  if (!wasCut) st.cutRow = null;
  // like nano, a message goes away once you carry on (a key that has its own message sets it again)
  st.message = '';
  const l = line(st);
  switch (key) {
    case 'C-o':
      st.prompt = { kind: 'write', text: st.path, thenQuit: false };
      st.message = '';
      return {};
    case 'C-s':
      return write(st, undefined);
    case 'C-x':
      if (st.modified) {
        st.prompt = { kind: 'save?' };
        st.message = '';
        return {};
      }
      return { quit: true };
    case 'C-w':
      st.prompt = { kind: 'search', text: '' };
      st.message = '';
      return {};
    case 'C-k': {
      const at = st.row;
      if (st.cutRow !== at) st.cut = [];
      st.cut.push(l);
      if (st.lines.length > 1) st.lines.splice(at, 1);
      else st.lines[0] = '';
      st.cutRow = Math.min(at, st.lines.length - 1);
      st.col = 0;
      st.modified = true;
      clamp(st);
      return {};
    }
    case 'C-u':
      if (st.cut.length === 0) return {};
      if (st.lines.length + st.cut.length > MAX_LINES) return {};
      st.lines.splice(st.row, 0, ...st.cut);
      st.row += st.cut.length;
      st.col = 0;
      st.modified = true;
      clamp(st);
      return {};
    case 'C-c': {
      const chars = st.lines.slice(0, st.row).reduce((sum, x) => sum + x.length + 1, 0) + st.col + 1;
      const total = st.lines.reduce((sum, x) => sum + x.length + 1, 0);
      const pct = (a: number, b: number) => Math.round((a / Math.max(1, b)) * 100);
      st.message = `[ line ${st.row + 1}/${st.lines.length} (${pct(st.row + 1, st.lines.length)}%), col ${st.col + 1}/${l.length + 1} (${pct(st.col + 1, l.length + 1)}%), char ${chars}/${total} (${pct(chars, total)}%) ]`;
      return {};
    }
    case 'C-g':
      st.message = 'Arrows move. ^O writes, ^X exits, ^W searches, ^K cuts a line, ^U pastes it. (^ is Ctrl.)';
      return {};
    case 'C-a':
    case 'Home':
      st.col = 0;
      return {};
    case 'C-e':
    case 'End':
      st.col = l.length;
      return {};
    case 'ArrowLeft':
      if (st.col > 0) st.col--;
      else if (st.row > 0) {
        st.row--;
        st.col = line(st).length;
      }
      return {};
    case 'ArrowRight':
      if (st.col < l.length) st.col++;
      else if (st.row < st.lines.length - 1) {
        st.row++;
        st.col = 0;
      }
      return {};
    case 'ArrowUp':
      st.row--;
      clamp(st);
      return {};
    case 'ArrowDown':
      st.row++;
      clamp(st);
      return {};
    case 'Enter':
      if (st.lines.length >= MAX_LINES) return {};
      st.lines.splice(st.row, 1, l.slice(0, st.col), l.slice(st.col));
      st.row++;
      st.col = 0;
      st.modified = true;
      return {};
    case 'Backspace':
      if (st.col > 0) {
        st.lines[st.row] = l.slice(0, st.col - 1) + l.slice(st.col);
        st.col--;
      } else if (st.row > 0) {
        const prev = st.lines[st.row - 1] ?? '';
        st.lines.splice(st.row - 1, 2, prev + l);
        st.row--;
        st.col = prev.length;
      } else return {};
      st.modified = true;
      return {};
    case 'Delete':
    case 'C-d':
      if (st.col < l.length) st.lines[st.row] = l.slice(0, st.col) + l.slice(st.col + 1);
      else if (st.row < st.lines.length - 1) st.lines.splice(st.row, 2, l + (st.lines[st.row + 1] ?? ''));
      else return {};
      st.modified = true;
      return {};
    case 'Tab':
      return nanoTypeText(st, '\t');
    case 'C-r':
    case 'C-\\':
    case 'C-/':
    case 'C-t':
    case 'C-j':
      st.message = '[ Not available in this nano ]';
      return {};
    default:
      if ([...key].length === 1) return nanoTypeText(st, key);
      return {};
  }
}

/** Text typed or pasted at the cursor; newlines split lines. */
export function nanoTypeText(st: NanoState, text: string): NanoEffect {
  if (st.prompt) {
    for (const ch of text) promptKey(st, ch === '\n' ? 'Enter' : ch);
    return {};
  }
  text
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .forEach((p, i) => {
      if (i > 0) nanoKey(st, 'Enter');
      const l = line(st);
      st.lines[st.row] = l.slice(0, st.col) + p + l.slice(st.col);
      st.col += p.length;
    });
  if (text !== '') st.modified = true;
  return {};
}

/** The prompt line nano shows, or null. */
export function nanoPromptLine(st: NanoState): string | null {
  const p = st.prompt;
  if (!p) return null;
  if (p.kind === 'save?') return 'Save modified buffer?  ';
  if (p.kind === 'write') return `File Name to Write: ${p.text}`;
  return `Search${st.lastSearch ? ` [${st.lastSearch}]` : ''}: ${p.text}`;
}

export function nanoShortcuts(st: NanoState): readonly (readonly [string, string])[][] {
  if (!st.prompt) return NANO_SHORTCUTS;
  return st.prompt.kind === 'save?' ? NANO_SAVE_SHORTCUTS : NANO_PROMPT_SHORTCUTS;
}
