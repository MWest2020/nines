// The barrier's password screen in a preview put online for a few people (src/game/previewgate.ts,
// docs/how-to/preview.md). Only a build made with NINES_PREVIEW_PASSWORD carries this file: every other
// build leaves it out, with its texts (tools/check-dist.mjs). A small window over the dimmed world, in
// the gate screen's style (paygate.css). A wrong word says "not yet", as often as it is typed.
//
// A real form with a password field: a tap on the field opens a phone's or tablet's own keyboard (a
// canvas game has no text field of its own), its Go/Enter key submits like the Open button, and the
// word shows as dots on a screen that is shared in a demo (Mark, 10 Dec 2026: "No way to enter the password").

import { pushBack } from '../back';
import './preview-gate.css';

/** The texts, in the code on purpose: content/ ships in every build, this screen only in a preview. */
const TEXT = {
  en: {
    title: 'The barrier',
    sign: 'A sign hangs on the barrier: “Closed for now. Password, please.”',
    label: 'Password',
    open: 'Open',
    close: 'Close',
    wrong: 'Not yet. A little patience. (Nog even geduld.)',
    right: 'The barrier lifts. Up the trail!',
  },
  nl: {
    title: 'De slagboom',
    sign: 'Aan de slagboom hangt een bordje: ‘Even dicht. Wachtwoord, graag.’',
    label: 'Wachtwoord',
    open: 'Openen',
    close: 'Sluiten',
    wrong: 'Nog even geduld.',
    right: 'De slagboom gaat omhoog. Het pad op!',
  },
} as const;

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, text?: string): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};

/** Show the screen; `check` says whether the word is right. Resolves when it closes. */
export function openPreviewGate(locale: string, check: (typed: string) => boolean): Promise<void> {
  const t = locale === 'nl' ? TEXT.nl : TEXT.en;
  return new Promise((resolve) => {
    const before = document.activeElement;
    const root = el('div', 'nines-pvg');
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-modal', 'true');
    root.setAttribute('aria-labelledby', 'pvg-title');
    const win = el('div', 'pvg-window');
    const head = el('header', 'pvg-head');
    const title = el('h2', 'pvg-title', t.title);
    title.id = 'pvg-title';
    const close = el('button', 'pvg-btn pvg-close', t.close);
    close.type = 'button';
    close.addEventListener('click', () => done());
    head.append(title, close);
    const body = el('form', 'pvg-body');
    body.noValidate = true;
    const input = el('input', 'pvg-word');
    // a text field drawn as dots (preview-gate.css), not type=password: a password field in a form
    // that is submitted and removed looks like a login, and browsers offer to save it on a shared screen
    input.type = 'text';
    input.name = 'nines-preview-word';
    input.autocomplete = 'off';
    input.autocapitalize = 'off';
    input.setAttribute('autocorrect', 'off');
    input.spellcheck = false;
    input.enterKeyHint = 'go';
    input.maxLength = 40; // a word of up to 32, with room for spaces around a pasted one
    input.setAttribute('aria-label', t.label);
    input.placeholder = t.label;
    const go = el('button', 'pvg-btn pvg-primary', t.open);
    go.type = 'submit';
    const msg = el('p', 'pvg-msg');
    msg.setAttribute('aria-live', 'polite');
    const row = el('div', 'pvg-row');
    row.append(input, go);
    body.append(el('p', 'pvg-sign', t.sign), row, msg);
    win.append(head, body);
    root.append(win);

    let opened = false;
    const tryWord = (): void => {
      if (opened) return done();
      if (!check(input.value)) {
        msg.textContent = t.wrong;
        msg.classList.add('bad');
        input.select();
        return;
      }
      opened = true;
      msg.textContent = t.right;
      msg.classList.remove('bad');
      input.disabled = true;
      go.textContent = t.close;
      go.focus();
      setTimeout(done, 1400);
    };
    // the Open button, Enter, or a soft keyboard's Go: one submit, never a page load
    body.addEventListener('submit', (e) => {
      e.preventDefault();
      tryWord();
    });
    // a finger on the field focuses it in the tap itself, so the keyboard comes up on every phone
    input.addEventListener('pointerdown', () => input.focus());

    const onKey = (e: KeyboardEvent): void => {
      // keys typed here are ours: the world and the HUD never see them. This listener captures on the
      // window, so the field's own listeners never hear a key: Enter in the field is handled here
      e.stopPropagation();
      if (e.key === 'Enter' && e.target === input) {
        e.preventDefault();
        tryWord();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        done();
      }
    };

    let closed = false;
    function done(): void {
      if (closed) return;
      closed = true;
      unback();
      window.removeEventListener('keydown', onKey, true);
      root.remove();
      if (before instanceof HTMLElement && before.isConnected) before.focus();
      resolve();
    }

    window.addEventListener('keydown', onKey, true);
    const unback = pushBack(done);
    document.body.append(root);
    input.focus();
  });
}
