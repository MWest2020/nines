// The two documents the menu opens: the privacy page and the open-source licences. Both are
// static pages the build puts next to the game (dist/privacy.html from site/privacy.html, and
// dist/licenses.html with THIRD-PARTY-LICENSES.txt and THIRD-PARTY-LICENSES-ANDROID.txt, written
// by tools/vite-plugin-licenses.ts), shown here in a sandboxed frame over the dimmed world: the
// same file the web visitor and Google Play's privacy link see, read from the app itself, so it
// works offline and nothing is fetched. The frame runs no scripts and cannot navigate the game
// away (sandbox without allow-scripts or allow-top-navigation, and the CSP keeps frames on
// the origin). It keeps its origin (allow-same-origin), so on the web the service worker serves
// the page offline as well; without scripts, that gives the page no power over the game.

import type { Translate } from '../../core/i18n';
import type { DocId } from '../api';
import { pushBack } from '../back';
import './doc.css';

const FILE: Record<DocId, string> = { privacy: 'privacy.html', licenses: 'licenses.html' };
const TITLE: Record<DocId, string> = { privacy: 'ui.privacy.title', licenses: 'ui.licenses.title' };

/** The page to show: the privacy page opens at the player's language. */
export function docSrc(doc: DocId, locale: string): string {
  return doc === 'privacy' ? `${FILE.privacy}#${locale === 'nl' ? 'nl' : 'en'}` : FILE.licenses;
}

/** Show a document; resolves when the player closes it (button, Escape or Android back). */
export function openDoc(doc: DocId, locale: string, t: Translate): Promise<void> {
  return new Promise((resolve) => {
    const before = document.activeElement;
    const root = document.createElement('div');
    root.className = 'nd-doc';
    root.dataset.doc = doc;
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-modal', 'true');
    root.setAttribute('aria-labelledby', 'nd-title');
    const win = document.createElement('div');
    win.className = 'nd-window';
    const head = document.createElement('header');
    head.className = 'nd-head';
    const title = document.createElement('h2');
    title.id = 'nd-title';
    title.className = 'nd-title';
    title.textContent = t(TITLE[doc]);
    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'nd-close';
    close.textContent = t('ui.close');
    head.append(title, close);
    const frame = document.createElement('iframe');
    frame.className = 'nd-frame';
    frame.title = t(TITLE[doc]);
    frame.setAttribute('sandbox', 'allow-same-origin');
    frame.setAttribute('referrerpolicy', 'no-referrer');
    frame.src = docSrc(doc, locale);
    win.append(head, frame);
    root.append(win);
    document.body.append(root);

    let unback = (): void => {};
    const onKey = (e: KeyboardEvent): void => {
      // keys typed while the page is open are ours: the world and the HUD never see them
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
    // once the player has tapped into the page, keys go to the frame's document (same origin)
    frame.addEventListener('load', () => frame.contentWindow?.addEventListener('keydown', onKey, true));
    unback = pushBack(done);
    close.focus();
  });
}
