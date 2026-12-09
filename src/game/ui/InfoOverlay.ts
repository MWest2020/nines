// A keeper's info screen (an npc with role: keeper and an `info` block; the observatory's Stella, in
// the observatory plan in docs/plans, section 6): a DOM overlay over the dimmed world, like the
// document overlay, because a logo has to stay sharp and unaltered, which the pixel canvas cannot do.
//
// What it shows, top to bottom: the game's own name (always first and largest: a partner's brand is
// never more prominent than ours), the keeper's logo at a fixed height no taller than that name, with
// clear space around it, the screen's title, its paragraphs, its links and its attribution. The logo
// is an <img> of a same-origin SVG the build emitted (never inlined, so it is drawn exactly as its
// owner made it, and an <img> runs no script). A link is a plain link the player taps: it opens in
// a new tab on the web and in the system browser in the Android app; the page itself fetches nothing
// (AGENTS.md rule 3's scoped exception). Everything else is text from the locales.

import type { InfoSpec } from '../../content/types';
import type { Translate } from '../../core/i18n';
import { pushBack } from '../back';
import './info.css';

/** The heights the screen keeps (info.css has the same numbers; tests/game/info.test.ts checks
 *  them): the game's name, the logo (the brand page's minimum for a mark on screen is 24 px), and
 *  the logo's clear space (half its height). */
export const INFO_SIZES = { title: 28, logo: 24, clear: 12 } as const;

/** Show the info screen; resolves when the player closes it (button, Escape or Android back). */
export function openInfo(info: InfoSpec, key: (k: string) => string, t: Translate): Promise<void> {
  return new Promise((resolve) => {
    const before = document.activeElement;
    const tr = (k: string) => t(key(k));
    const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, text?: string): HTMLElementTagNameMap[K] => {
      const e = document.createElement(tag);
      e.className = cls;
      if (text !== undefined) e.textContent = text;
      return e;
    };
    const root = el('div', 'ni-info');
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-modal', 'true');
    root.setAttribute('aria-labelledby', 'ni-title');
    const win = el('div', 'ni-window');
    const head = el('header', 'ni-head');
    const game = el('p', 'ni-game', t('ui.title'));
    const close = el('button', 'ni-close', t('ui.close'));
    close.type = 'button';
    head.append(game, close);
    const body = el('div', 'ni-body');
    if (info.logo && info.logoUrl) {
      const mark = el('div', 'ni-mark');
      const img = el('img', 'ni-logo');
      img.src = info.logoUrl;
      img.alt = tr(info.logo.alt);
      img.draggable = false;
      img.decoding = 'async';
      mark.append(img);
      body.append(mark);
    }
    const title = el('h2', 'ni-title', tr(info.title));
    title.id = 'ni-title';
    body.append(title);
    for (const p of info.paragraphs) body.append(el('p', 'ni-text', tr(p)));
    if ((info.links ?? []).length > 0) {
      const links = el('p', 'ni-links');
      for (const l of info.links ?? []) {
        const a = el('a', 'ni-link', tr(l.text));
        a.href = l.url;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        a.referrerPolicy = 'no-referrer';
        links.append(a);
      }
      body.append(links);
    }
    body.append(el('p', 'ni-attribution', tr(info.attribution)));
    win.append(head, body);
    root.append(win);
    document.body.append(root);

    let unback = (): void => {};
    const onKey = (e: KeyboardEvent): void => {
      // keys typed while the screen is open are ours: the world and the HUD never see them
      e.stopPropagation();
      if (e.key === 'Escape') {
        e.preventDefault();
        done();
      }
    };
    const done = (): void => {
      unback();
      window.removeEventListener('keydown', onKey, true);
      root.remove();
      if (before instanceof HTMLElement && before.isConnected) before.focus();
      resolve();
    };
    close.addEventListener('click', done);
    window.addEventListener('keydown', onKey, true);
    unback = pushBack(done);
    close.focus();
  });
}
