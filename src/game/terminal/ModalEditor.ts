// The vim and nano emulations on screen (DOM). The engines are pure (src/terminal/vim.ts and
// nano.ts); this file feeds them keys and draws their state: the text with a cursor, vim's
// status line (mode, message, ruler) or nano's title bar, status line and shortcut bar.
//
// Input works without a hardware keyboard. Focus sits in a hidden "catcher" textarea, which
// keeps the soft keyboard up. A hardware key arrives as a keydown with a key name and is handled
// there. An Android soft keyboard sends keydown with key "Unidentified" (keyCode 229) and then an
// input event; the catcher starts with one sentinel character, so typed text is what follows it
// and a Backspace deletes it (an empty field). Every input event is turned into keys at once, also
// while the keyboard is still composing a word (ime.ts): waiting for the word to be committed left
// vim deaf to `i`, `dd` and `:wq` on a phone. The field is emptied back to the sentinel between
// words, never during one (that would break the keyboard's composition). The strip below the text
// has Esc, a sticky Ctrl, Tab, ":" and the arrows; nano's shortcut bar entries are buttons too.

import type { Translate } from '../../core/i18n';
import { nanoKey, nanoPromptLine, nanoShortcuts, nanoTypeText, NANO_VERSION, newNano, type NanoEffect, type NanoState } from '../../terminal/nano';
import { newVim, typeText, vimKey, vimRuler, vimStatus, type VimEffect, type VimState } from '../../terminal/vim';
import { plainPunctuation, textDelta } from './ime';

export type ModalMode = 'vim' | 'nano';

export interface ModalEditorHost {
  t: Translate;
  /** write the buffer (as: a name typed after :w or at nano's prompt). A `reopen` answer (kubectl
   *  edit refused the text) keeps the editor open on that text, with the error as its message. */
  save(path: string, text: string, as?: string): { reopen?: { content: string; note: string } };
  /** the editor has closed; `vim`: it was vim, left with a command (not the ✕) */
  closed(path: string, mode: ModalMode, viaCommand: boolean): void;
  /** the player has escaped vim before: no first-timer's hint then */
  escapedBefore(): boolean;
}

const SENTINEL = ' ';
const TABSTOP = 8;

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};

/** A line with its tabs expanded (vim and nano draw a tab as spaces) and where a column lands. */
function expand(line: string, col: number): { text: string; at: number } {
  let text = '';
  let at = -1;
  for (let i = 0; i < line.length; i++) {
    if (i === col) at = text.length;
    const c = line[i]!;
    if (c === '\t') text += ' '.repeat(TABSTOP - (text.length % TABSTOP));
    else text += c;
  }
  if (at < 0) at = text.length;
  return { text, at };
}

/** Keys with names that the engines know; other keydowns are text or ignored. */
const NAMED = new Set(['Escape', 'Enter', 'Backspace', 'Delete', 'Tab', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End']);

export class ModalEditor {
  private readonly box: HTMLDivElement;
  private readonly title: HTMLDivElement;
  private readonly screen: HTMLPreElement;
  private readonly status: HTMLDivElement;
  private readonly bar: HTMLDivElement;
  private readonly strip: HTMLDivElement;
  private readonly catcher: HTMLTextAreaElement;
  private readonly ctrlBtn: HTMLButtonElement;
  private mode: ModalMode = 'vim';
  private vim: VimState | null = null;
  private nano: NanoState | null = null;
  private path = '';
  private ctrl = false;
  private hintShown = false;
  private composing = false;
  /** a hardware keyboard's dead key (^ ~ ` on many layouts) is composing: wait for its character */
  private dead = false;
  /** the catcher's value as far as it has been fed to the engine */
  private sent = SENTINEL;
  /** the text area's height when last drawn: a soft keyboard or a turn changes it, and so the rows */
  private drawnHeight = -1;
  /** the first buffer line on screen: only the visible window is drawn */
  private top = 0;
  private readonly guard = (e: BeforeUnloadEvent): void => {
    e.preventDefault();
    e.returnValue = '';
  };

  constructor(
    parent: HTMLElement,
    private readonly host: ModalEditorHost,
  ) {
    const t = host.t;
    this.box = el('div', 'nt-modal');
    this.box.hidden = true;
    this.box.setAttribute('role', 'application');
    this.title = el('div', 'nt-mtitle');
    this.screen = el('pre', 'nt-mscreen');
    this.screen.setAttribute('aria-live', 'off');
    this.status = el('div', 'nt-mstatus');
    this.status.setAttribute('aria-live', 'polite');
    this.bar = el('div', 'nt-mbar');
    this.strip = el('div', 'nt-mstrip');
    this.strip.setAttribute('role', 'toolbar');
    this.strip.setAttribute('aria-label', t('ui.editor.keys_strip'));
    this.catcher = el('textarea', 'nt-catch');
    Object.assign(this.catcher, { spellcheck: false, autocomplete: 'off' });
    this.catcher.setAttribute('autocapitalize', 'off');
    this.catcher.setAttribute('autocorrect', 'off');
    this.catcher.setAttribute('aria-label', t('ui.editor.label'));
    this.catcher.addEventListener('keydown', (e) => this.onKeyDown(e));
    this.catcher.addEventListener('input', () => this.onInput());
    this.catcher.addEventListener('compositionstart', () => (this.composing = true));
    this.catcher.addEventListener('compositionend', () => {
      this.composing = false;
      this.dead = false;
      this.onInput();
    });
    this.catcher.addEventListener('paste', (e) => {
      const text = e.clipboardData?.getData('text') ?? '';
      if (text === '') return;
      e.preventDefault();
      this.paste(text);
    });
    // a tap anywhere on the text brings the keyboard back
    this.screen.addEventListener('pointerup', () => this.focus());
    // the soft keyboard opening or closing, or the phone turning, changes how many rows fit: draw
    // them again (a frame later, so a drawing that changes the status line's height cannot loop)
    if (typeof ResizeObserver !== 'undefined') {
      new ResizeObserver(() =>
        requestAnimationFrame(() => {
          if (this.isOpen && this.screen.clientHeight !== this.drawnHeight) this.render();
        }),
      ).observe(this.screen);
    }

    const key = (label: string, aria: string, action: () => void, cls = 'nt-key'): HTMLButtonElement => {
      const b = el('button', cls, label);
      b.type = 'button';
      b.setAttribute('aria-label', aria);
      b.addEventListener('mousedown', (e) => e.preventDefault());
      b.addEventListener('click', () => {
        // a soft keyboard may still be composing a word: it comes first
        this.flush();
        action();
        this.focus();
      });
      this.strip.append(b);
      return b;
    };
    key('Esc', 'Escape', () => this.feed('Escape'), 'nt-key nt-esc');
    this.ctrlBtn = key('Ctrl', 'Ctrl', () => this.setCtrl(!this.ctrl), 'nt-key nt-ctrl');
    this.ctrlBtn.setAttribute('aria-pressed', 'false');
    key('Tab', 'Tab', () => this.feed('Tab'));
    key(':', ':', () => this.feed(':'), 'nt-key nt-vimonly');
    key('/', '/', () => this.feed('/'), 'nt-key nt-vimonly');
    key('←', t('ui.editor.left'), () => this.feed('ArrowLeft'));
    key('↓', t('ui.editor.down'), () => this.feed('ArrowDown'));
    key('↑', t('ui.editor.up'), () => this.feed('ArrowUp'));
    key('→', t('ui.editor.right'), () => this.feed('ArrowRight'));

    this.box.append(this.title, this.screen, this.status, this.bar, this.strip, this.catcher);
    parent.append(this.box);
  }

  get isOpen(): boolean {
    return !this.box.hidden;
  }

  open(mode: ModalMode, path: string, content: string, isNew: boolean): void {
    this.mode = mode;
    this.path = path;
    this.vim = mode === 'vim' ? newVim(path, content, isNew) : null;
    this.nano = mode === 'nano' ? newNano(path, content, isNew) : null;
    this.hintShown = false;
    this.setCtrl(false);
    this.box.dataset['mode'] = mode;
    this.box.hidden = false;
    this.top = 0;
    // Ctrl-W (nano's Where Is) closes a desktop browser tab and a page cannot stop it: ask first
    window.addEventListener('beforeunload', this.guard);
    this.resetCatcher();
    this.render();
    this.focus();
  }

  /** The open editor's whole state, to keep it with the terminal (src/sim/keep.ts); null when closed. */
  snapshot(): { kind: ModalMode; path: string; state: VimState | NanoState } | null {
    if (!this.isOpen) return null;
    const state = this.mode === 'vim' ? this.vim : this.nano;
    return state ? { kind: this.mode, path: this.path, state: structuredClone(state) } : null;
  }

  /** Open again on a kept state (snapshot()): the same text, cursor, mode and unsaved changes. */
  restore(kept: { kind: ModalMode; path: string; state: unknown }): void {
    this.open(kept.kind, kept.path, '', false);
    if (kept.kind === 'vim') this.vim = { ...newVim(kept.path, ''), ...(kept.state as Partial<VimState>) };
    else this.nano = { ...newNano(kept.path, ''), ...(kept.state as Partial<NanoState>) };
    this.render();
  }

  /** The buffer was saved and the session reopened it (kubectl edit with an error): new text. */
  reload(content: string, note: string): void {
    if (this.mode === 'vim') {
      this.vim = newVim(this.path, content);
      this.vim.message = note;
      this.vim.error = true;
    } else {
      this.nano = newNano(this.path, content);
      this.nano.message = note;
    }
    this.render();
  }

  focus(): void {
    if (this.isOpen) this.catcher.focus({ preventScroll: true });
  }

  /** The Android back button: Esc in vim; in nano ^C at a prompt (cancel) and ^X otherwise. */
  back(): void {
    this.flush();
    this.feed(this.mode === 'vim' ? 'Escape' : this.nano?.prompt ? 'C-c' : 'C-x');
  }

  /** Before a strip key, a shortcut bar key or the back button acts: whatever the catcher holds
   *  that has not reached the engine yet is typed now, and the keyboard's word ends there (the field
   *  is set back to the sentinel, which ends its composition). A word left open would let a later
   *  rewrite of it (an auto-replace at the space, a tapped suggestion) be replayed as Backspaces in
   *  whatever mode the key has put the editor in by then: a file name at nano's prompt, vim's
   *  normal mode. */
  private flush(): void {
    if (this.catcher.value !== this.sent) this.onInput();
    this.composing = false;
    this.dead = false;
    if (this.isOpen && this.catcher.value !== SENTINEL) this.resetCatcher();
  }

  /** Close without a command (the overlay closing): nothing is saved. */
  dismiss(): void {
    if (this.isOpen) this.finish(false);
  }

  private setCtrl(on: boolean): void {
    this.ctrl = on;
    this.ctrlBtn.setAttribute('aria-pressed', String(on));
    this.ctrlBtn.classList.toggle('nt-on', on);
  }

  private resetCatcher(): void {
    // `sent` first: a browser that ends the composition while the value is set (and fires its
    // events then) must already compare against the sentinel, not replay the old word as Backspaces
    this.sent = SENTINEL;
    this.catcher.value = SENTINEL;
    this.catcher.setSelectionRange(SENTINEL.length, SENTINEL.length);
  }

  private onKeyDown(e: KeyboardEvent): void {
    // a dead key starts a composition whose first state (the accent alone) is not a key to act on
    if (e.key === 'Dead') this.dead = true;
    if (e.isComposing || e.key === 'Unidentified' || e.key === 'Process' || e.keyCode === 229) return;
    if (e.metaKey || e.altKey) return;
    let key: string | null = null;
    // nano's function keys: F2 exit, F3 write out, F6 where is (Ctrl-W closes a desktop tab)
    const fkeys: Record<string, string> = { F2: 'C-x', F3: 'C-o', F6: 'C-w' };
    if (this.mode === 'nano' && Object.hasOwn(fkeys, e.key)) key = fkeys[e.key]!;
    else if (e.ctrlKey && e.key.length === 1) key = `C-${e.key.toLowerCase()}`;
    else if (NAMED.has(e.key)) key = e.key;
    else if (e.key.length === 1 && !e.ctrlKey) key = this.ctrl ? `C-${e.key.toLowerCase()}` : e.key;
    if (key === null) return;
    e.preventDefault();
    e.stopPropagation();
    // the strip's Ctrl holds for one key, whichever keyboard typed it
    if (this.ctrl) this.setCtrl(false);
    this.feed(key);
  }

  /** A soft keyboard's text (or Backspace) arrives here, around the sentinel: what changed since the
   *  last event becomes keys now, a word that is still being composed included. Deleting the
   *  sentinel itself (an emptied field) is a Backspace into the text. */
  private onInput(): void {
    // a hardware dead key composes "^" before "â": only the finished character counts (a soft
    // keyboard's word, by contrast, is fed letter by letter)
    if (this.composing && this.dead) return;
    // an iPhone's curly quote, em dash or ellipsis is what the player pressed: " ' -- ... (ime.ts). Both
    // sides of the comparison are plain, so a dash iOS turns -- into, or back, is no change at all
    const v = plainPunctuation(this.catcher.value);
    const { back, text } = textDelta(this.sent, v);
    this.sent = v;
    for (let i = 0; i < back && this.isOpen; i++) this.feed('Backspace');
    if (text.length > 1) this.paste(text);
    else if (text === '\n') this.feed('Enter');
    else if (text !== '' && this.ctrl) {
      this.setCtrl(false);
      this.feed(`C-${text.toLowerCase()}`);
    } else if (text !== '') this.feed(text);
    // between words the field starts again from the sentinel; a word being composed is left alone
    if (!this.composing && this.isOpen && this.catcher.value !== SENTINEL) this.resetCatcher();
  }

  /** Pasted text: typed as text in insert mode or nano, key by key in vim's other modes. */
  private paste(text: string): void {
    const clipped = text.slice(0, 100_000);
    if (this.vim && this.vim.mode === 'insert') {
      typeText(this.vim, clipped);
      this.render();
    } else if (this.nano) {
      nanoTypeText(this.nano, clipped);
      this.render();
    } else for (const ch of clipped.slice(0, 2000)) this.feed(ch === '\n' ? 'Enter' : ch);
  }

  /** One key into the engine; then save, close and draw as it says. */
  feed(key: string): void {
    if (!this.isOpen) return;
    let effect: VimEffect | NanoEffect = {};
    if (this.vim) effect = vimKey(this.vim, key);
    else if (this.nano) effect = nanoKey(this.nano, key);
    if (effect.save) {
      const r = this.host.save(this.path, effect.save.text, effect.save.as);
      if (r.reopen) {
        // like kubectl edit: the editor comes back on the same text, so nothing typed is lost
        this.reload(r.reopen.content, r.reopen.note);
        return;
      }
    }
    if (effect.quit) {
      this.finish(true);
      return;
    }
    this.render();
  }

  private finish(viaCommand: boolean): void {
    this.box.hidden = true;
    window.removeEventListener('beforeunload', this.guard);
    const mode = this.mode;
    this.vim = null;
    this.nano = null;
    this.host.closed(this.path, mode, viaCommand);
  }

  private visibleRows(): number {
    const cs = getComputedStyle(this.screen);
    const lh = parseFloat(cs.lineHeight) || 18;
    // the rows go inside the padding: counted from the whole height, a 284 px area (a landscape phone with
    // the keyboard just down) drew a fifteenth row 3 px below its bottom edge
    const room = this.screen.clientHeight - (parseFloat(cs.paddingTop) || 0) - (parseFloat(cs.paddingBottom) || 0);
    return Math.max(3, Math.floor(room / lh));
  }

  private render(): void {
    const t = this.host.t;
    const rows = this.visibleRows();
    const frag = document.createDocumentFragment();
    let cursor: HTMLSpanElement | null = null;
    const st = this.vim ?? this.nano!;
    const number = this.vim?.number === true;
    const width = String(st.lines.length).length;
    // only the lines that fit are drawn (a 20,000-line file must not cost 20,000 nodes a key)
    if (st.row < this.top) this.top = st.row;
    if (st.row >= this.top + rows) this.top = st.row - rows + 1;
    this.top = Math.max(0, Math.min(this.top, Math.max(0, st.lines.length - 1)));
    const end = Math.min(st.lines.length, this.top + rows);
    for (let i = this.top; i < end; i++) {
      const l = st.lines[i]!;
      const div = el('div', 'nt-mline');
      if (number) div.append(el('span', 'nt-mnum', `${String(i + 1).padStart(Math.max(3, width))} `));
      if (i === st.row) {
        const { text, at } = expand(l, st.col);
        div.append(document.createTextNode(text.slice(0, at)));
        const insert = this.vim?.mode === 'insert';
        cursor = el('span', insert ? 'nt-mcur nt-bar' : 'nt-mcur', text[at] ?? ' ');
        div.append(cursor, document.createTextNode(text.slice(at + 1)));
      } else div.append(document.createTextNode(expand(l, -1).text || '\u200b'));
      frag.append(div);
    }
    // vim marks the lines past the end of the file with ~
    if (this.vim) for (let i = end - this.top; i < rows; i++) frag.append(el('div', 'nt-mline nt-tilde', '~'));
    this.screen.replaceChildren(frag);
    this.drawnHeight = this.screen.clientHeight;
    this.keepInView(cursor as HTMLSpanElement | null);

    if (this.vim) {
      const v = this.vim;
      this.title.hidden = true;
      this.bar.hidden = true;
      if (v.hint && !this.hintShown && !this.host.escapedBefore()) this.hintShown = true;
      const left = el('span', `nt-mleft${v.error && v.mode === 'normal' ? ' nt-err' : ''}${v.mode === 'insert' ? ' nt-insert' : ''}`, vimStatus(v));
      const right = el('span', 'nt-mright', vimRuler(v, rows));
      this.status.replaceChildren(left, right);
      if (this.hintShown) this.status.prepend(el('div', 'nt-mhint', t('ui.vim.hint')));
      this.box.dataset['vimmode'] = v.mode;
    } else {
      const n = this.nano!;
      this.title.hidden = false;
      this.bar.hidden = false;
      this.title.replaceChildren(el('span', '', `  GNU nano ${NANO_VERSION}`), el('span', 'nt-mpath', this.path), el('span', '', n.modified ? 'Modified  ' : ''));
      const prompt = nanoPromptLine(n);
      this.status.replaceChildren(prompt !== null ? el('span', 'nt-mprompt', prompt) : n.message ? el('span', 'nt-mmsg', n.message) : el('span', '', ''));
      const rowsOf = nanoShortcuts(n);
      this.bar.replaceChildren(
        ...rowsOf.map((r) => {
          const line = el('div', 'nt-mbarrow');
          for (const [k, label] of r) {
            const b = el('button', 'nt-mshort');
            b.type = 'button';
            b.append(el('b', '', k), document.createTextNode(` ${label}`));
            b.addEventListener('mousedown', (e) => e.preventDefault());
            b.addEventListener('click', () => {
              this.flush();
              this.feed(this.shortcutKey(k));
              this.focus();
            });
            line.append(b);
          }
          return line;
        }),
      );
    }
  }

  /** Scroll the text sideways so the cursor shows. Only the text box scrolls: scrollIntoView would
   *  also scroll every box around it and the page itself (with the page shrunk by a soft keyboard,
   *  or zoomed, that moved the whole game). Rows never scroll: only the visible ones are drawn. */
  private keepInView(cursor: HTMLSpanElement | null): void {
    const s = this.screen;
    s.scrollTop = 0;
    if (!cursor) return;
    const box = s.getBoundingClientRect();
    const c = cursor.getBoundingClientRect();
    const pad = 12;
    if (c.right > box.right - pad) s.scrollLeft += c.right - box.right + pad;
    else if (c.left < box.left + pad) s.scrollLeft = Math.max(0, s.scrollLeft - (box.left + pad - c.left));
  }

  /** "^O" -> "C-o"; " Y" -> "y". */
  private shortcutKey(k: string): string {
    const s = k.trim();
    if (s.startsWith('^') && s.length === 2) return `C-${s[1]!.toLowerCase()}`;
    return s.toLowerCase();
  }
}
