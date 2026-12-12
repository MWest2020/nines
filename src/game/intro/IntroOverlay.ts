// Tilde's bulletin board (the new-game intro, release flag newGameIntro; DESIGN.md, The new-game intro): a
// DOM overlay over the whole screen, in the terminal's colours (phosphor on a dark screen, the device's
// monospace font) and our own layout: her portrait on the left, what she says on the right, one step at
// a time, the buttons along the bottom. Her pages, then the questions (a name, boy/girl/rather not say,
// an age and, from 18, who is at home), then her goodbye. Resolves with the answers; a replay from the
// menu may also be closed, which resolves with null and changes nothing.
//
// Keyboard: Enter or Space for Next, Escape for Back, the arrow keys between the choices, Tab as usual.
// Touch: every control at least 48 CSS px. The two text fields are real inputs, so a tap brings up a
// phone's own keyboard (a numeric one for the age); while it is up, the overlay follows the visual
// viewport (touch/viewport.ts), the same rule as the terminal on a phone. The Android back button is Back.

import { ADULT_AGE, DEFAULT_NAME, type Gender, GENDERS, type IntroAnswers, NAME_MAX, parseAge, type Profile, SPOUSES, type Spouse, cleanName } from '../../core/intro';
import type { Params } from '../../core/i18n';
import { pushBack } from '../back';
import { followVisualViewport } from '../touch/viewport';
import './intro.css';

export interface IntroOptions {
  t: (key: string, params?: Params) => string;
  /** the answers given before (a replay), or null */
  prefill: Profile | null;
  /** Tilde, 16 x 16, scaled up by CSS; null where the canvas could not be drawn */
  portrait: HTMLCanvasElement | null;
  /** from the menu: a Close button, and closing changes nothing */
  replay: boolean;
}

type Step = { kind: 'say'; key: string; system?: boolean } | { kind: 'name' } | { kind: 'gender' } | { kind: 'age' } | { kind: 'home' };

const PAGES = ['intro.page.1', 'intro.page.2', 'intro.page.3', 'intro.page.4', 'intro.page.5'];

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, text?: string): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};

const btn = (cls: string, text: string, onClick: () => void): HTMLButtonElement => {
  const b = el('button', `nin-btn ${cls}`, text);
  b.type = 'button';
  b.addEventListener('click', onClick);
  return b;
};

export function openIntro(o: IntroOptions): Promise<IntroAnswers | null> {
  const { t } = o;
  return new Promise((resolve) => {
    const before = document.activeElement;
    const answers = {
      name: o.prefill?.name ?? DEFAULT_NAME,
      gender: (o.prefill?.gender ?? null) as Gender | null,
      age: o.prefill ? String(o.prefill.age) : '',
      spouse: (o.prefill && o.prefill.household !== 'mom' ? o.prefill.household : null) as Spouse | null,
    };
    const adult = (): boolean => (parseAge(answers.age) ?? 0) >= ADULT_AGE;
    const steps = (): Step[] => [
      { kind: 'say', key: 'intro.connect', system: true },
      ...PAGES.map((key): Step => ({ kind: 'say', key })),
      { kind: 'name' },
      { kind: 'gender' },
      { kind: 'age' },
      ...(adult() ? [{ kind: 'home' } as Step] : []),
      { kind: 'say', key: 'intro.bye.1' },
      { kind: 'say', key: 'intro.bye.2' },
    ];
    let at = 0;

    const root = el('div', 'nines-intro');
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-modal', 'true');
    root.setAttribute('aria-labelledby', 'nin-title');
    const screen = el('div', 'nin-screen');
    const head = el('header', 'nin-head');
    const title = el('h2', 'nin-title', t('intro.title'));
    title.id = 'nin-title';
    const count = el('span', 'nin-count');
    count.setAttribute('aria-hidden', 'true');
    const skip = btn('nin-skip', t('intro.skip'), () => go(firstQuestion()));
    head.append(title, count, skip);
    if (o.replay) {
      const close = btn('nin-close', '×', () => done(null));
      close.setAttribute('aria-label', t('intro.close'));
      head.append(close);
    }
    const body = el('div', 'nin-body');
    const face = el('figure', 'nin-face');
    if (o.portrait) {
      o.portrait.className = 'nin-portrait';
      o.portrait.setAttribute('role', 'img');
      o.portrait.setAttribute('aria-label', t('intro.portrait'));
      face.append(o.portrait);
    }
    const talk = el('div', 'nin-talk');
    const who = el('p', 'nin-who');
    const text = el('p', 'nin-text');
    text.setAttribute('aria-live', 'polite');
    const form = el('form', 'nin-form');
    form.noValidate = true;
    const note = el('p', 'nin-note');
    note.setAttribute('aria-live', 'polite');
    talk.append(who, text, form, note);
    body.append(face, talk);
    const foot = el('footer', 'nin-foot');
    const back = btn('nin-back', t('intro.back'), () => previous());
    const next = btn('nin-next nin-primary', t('intro.next'), () => primary());
    foot.append(back, next);
    screen.append(head, body, foot);
    root.append(screen);

    const firstQuestion = (): number => steps().findIndex((s) => s.kind === 'name');

    /** The step's choices (gender, who is at home), as buttons; the one picked before is pressed. */
    const choices = (values: readonly string[], picked: string | null, label: (v: string) => string, pick: (v: string) => void): void => {
      const row = el('div', 'nin-choices');
      row.setAttribute('role', 'group');
      for (const v of values) {
        const b = btn('nin-choice', label(v), () => {
          pick(v);
          go(at + 1);
        });
        b.setAttribute('aria-pressed', String(v === picked));
        row.append(b);
      }
      form.append(row);
    };

    const field = (cls: string, label: string, value: string, numeric: boolean): HTMLInputElement => {
      const input = el('input', `nin-field ${cls}`);
      input.type = 'text';
      input.value = value;
      input.autocomplete = 'off';
      input.spellcheck = false;
      input.setAttribute('autocorrect', 'off');
      input.setAttribute('aria-label', label);
      input.placeholder = label;
      input.enterKeyHint = 'next';
      if (numeric) {
        input.inputMode = 'numeric';
        input.pattern = '[0-9]*';
        input.maxLength = 3;
      } else {
        input.autocapitalize = 'words';
        input.maxLength = NAME_MAX + 8;
      }
      // a finger on the field focuses it in the tap itself, so the keyboard comes up on every phone
      input.addEventListener('pointerdown', () => input.focus());
      form.append(input);
      return input;
    };

    let input: HTMLInputElement | null = null;

    const render = (): void => {
      const all = steps();
      const s = all[at]!;
      form.replaceChildren();
      note.textContent = '';
      input = null;
      count.textContent = `${at + 1}/${all.length}`;
      skip.hidden = !(s.kind === 'say' && at < firstQuestion());
      back.disabled = at === 0;
      next.hidden = s.kind === 'gender' || s.kind === 'home';
      next.textContent = s.kind === 'name' || s.kind === 'age' ? t('intro.ok') : t('intro.next');
      root.classList.toggle('nin-system', s.kind === 'say' && s.system === true);
      who.textContent = s.kind === 'say' && s.system ? '' : t('intro.mentor');
      const player = cleanName(answers.name);
      if (s.kind === 'say') text.textContent = t(s.key, { player });
      else if (s.kind === 'name') {
        text.textContent = t('intro.q.name');
        input = field('nin-name', t('intro.name_label'), answers.name, false);
      } else if (s.kind === 'gender') {
        text.textContent = t('intro.q.gender');
        choices(GENDERS, answers.gender, (v) => t(`intro.a.${v}`), (v) => (answers.gender = v as Gender));
      } else if (s.kind === 'age') {
        text.textContent = t('intro.q.age');
        input = field('nin-age', t('intro.age_label'), answers.age, true);
      } else {
        text.textContent = t('intro.q.home');
        choices(SPOUSES, answers.spouse, (v) => t(`intro.a.${v}`), (v) => (answers.spouse = v as Spouse));
      }
      // focus what answers this step: the field, the choice picked before (or the first), else Next
      const pressed = form.querySelector<HTMLButtonElement>('.nin-choice[aria-pressed="true"]') ?? form.querySelector<HTMLButtonElement>('.nin-choice');
      (input ?? pressed ?? next).focus({ preventScroll: true });
      if (input) input.select();
    };

    const go = (i: number): void => {
      const all = steps();
      if (i >= all.length) return finish();
      at = Math.max(0, Math.min(i, all.length - 1));
      render();
    };

    const previous = (): void => {
      // what was typed is kept for when the player comes back to that question
      const s = steps()[at]!;
      if (input && s.kind === 'name') answers.name = input.value;
      if (input && s.kind === 'age') answers.age = input.value.trim();
      if (at > 0) go(at - 1);
      else if (o.replay) done(null);
    };

    /** Next, OK, Enter: a field is checked and kept first; a step with choices waits for one. */
    const primary = (): void => {
      const s = steps()[at]!;
      if (s.kind === 'name' && input) {
        answers.name = cleanName(input.value);
      } else if (s.kind === 'age' && input) {
        if (parseAge(input.value) === null) {
          note.textContent = t('intro.q.age_bad');
          input.select();
          return;
        }
        answers.age = input.value.trim();
      } else if (s.kind === 'gender' || s.kind === 'home') return;
      go(at + 1);
    };

    const finish = (): void => {
      const age = parseAge(answers.age);
      if (age === null) return go(steps().findIndex((s) => s.kind === 'age'));
      done({ name: cleanName(answers.name), gender: answers.gender ?? 'unsaid', age, spouse: age >= ADULT_AGE ? answers.spouse ?? 'partner' : null });
    };

    form.addEventListener('submit', (e) => {
      e.preventDefault();
      primary();
    });

    const onKey = (e: KeyboardEvent): void => {
      // keys typed here are ours: the world and the HUD never see them (a capture on the window, as the
      // other DOM overlays do). Typing into a field still works: that is the browser's default action.
      e.stopPropagation();
      const target = e.target as HTMLElement | null;
      // keys aimed at anything behind the board (the touch controls) do nothing; Tab stays on the board
      if (!target || !root.contains(target)) {
        e.preventDefault();
        if (e.key === 'Tab') (input ?? next).focus();
        return;
      }
      if (e.key === 'Tab') {
        const focusable = [...root.querySelectorAll<HTMLElement>('button:not([disabled]):not([hidden]), input')].filter((x) => x.getClientRects().length > 0);
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (e.shiftKey && target === first) {
          e.preventDefault();
          last?.focus();
        } else if (!e.shiftKey && target === last) {
          e.preventDefault();
          first?.focus();
        }
        return;
      }
      // a key held down, or Enter that ends a composed character (an accent, a phone keyboard's word), is not an answer
      if (e.isComposing || (e.repeat && (e.key === 'Enter' || e.key === ' '))) return;
      const onButton = target instanceof HTMLButtonElement;
      if (e.key === 'Escape') {
        e.preventDefault();
        previous();
      } else if (e.key === 'Enter' && !onButton) {
        // a button activates itself on Enter (its click); in a field or on the page it is Next / OK
        e.preventDefault();
        primary();
      } else if (e.key === ' ' && !onButton && target?.tagName !== 'INPUT') {
        e.preventDefault();
        primary();
      } else if (e.key.startsWith('Arrow') && onButton && target.classList.contains('nin-choice')) {
        const list = [...form.querySelectorAll<HTMLButtonElement>('.nin-choice')];
        const i = list.indexOf(target as HTMLButtonElement);
        const d = e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : -1;
        list[(i + d + list.length) % list.length]?.focus();
        e.preventDefault();
      }
    };

    let closed = false;
    function done(result: IntroAnswers | null): void {
      if (closed) return;
      closed = true;
      unback();
      unfollow();
      window.removeEventListener('keydown', onKey, true);
      root.remove();
      if (before instanceof HTMLElement && before.isConnected) before.focus();
      resolve(result);
    }

    window.addEventListener('keydown', onKey, true);
    const unback = pushBack(() => previous());
    document.body.append(root);
    const unfollow = followVisualViewport(root);
    render();
  });
}
