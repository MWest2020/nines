// The gate screen (core/paywall.ts, DESIGN.md, Free first): what the supporter unlock gives, what it
// costs, that early players pass for free, and the way in: in the app Buy and Restore (Google Play
// Billing), on the website a field for the code from the mail. Opened by walking into the Medior
// gate or asking the taxi for a town behind it, and from the menu; only while the gate is on.
// With the release flag baziboCode the apps take a code the player already has too (Mark, 29 Dec 2026): the
// Android app under Buy and Restore, both apps from the menu's "Have a code?" (codeOnly), as Cortibo's apps do.
//
// The website's code is checked offline (core/unlock.ts) and written into the save, which is
// saved at once; the world drops the barrier when the save changes. The app never mentions the website
// or its price (Google Play's payments policy; App Store Review Guideline 3.1.1).

import type { Billing, BillingReason } from '../../core/billing';
import { codeMessage, storeText } from '../../core/billing';
import type { Translate } from '../../core/i18n';
import { hasUnlock, priceLine } from '../../core/paywall';
import { MAX_INPUT, PLAY_UNLOCK } from '../../core/unlock';
import { pushBack } from '../back';
import type { GameStore } from '../store';
import { verifyOptions } from '../paygate';
import { checkActivation } from '../activation';
import { BAZIBO_CODE, CODE_ACTIVATION, WEB_SHOP } from '../../core/flags';
import { webShopButton } from './webshop';
import './paygate.css';

/** Why a purchase did not go through, as its locale key (literal, so the guards see every key). */
const BUY_ERR: Record<BillingReason, string> = {
  'not-available': 'ui.paygate.buy_unavailable',
  cancelled: 'ui.paygate.buy_cancelled',
  pending: 'ui.paygate.buy_pending',
  error: 'ui.paygate.buy_error',
  external: 'ui.paygate.buy_unavailable',
  'no-product': 'ui.paygate.buy_unavailable',
};

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, text?: string): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};

const btn = (cls: string, text: string, onClick: () => void): HTMLButtonElement => {
  const b = el('button', `pg-btn ${cls}`, text);
  b.type = 'button';
  b.addEventListener('click', onClick);
  return b;
};

/** How the screen opens: `appCode` says whether this app takes a code (game/paygate.ts appCodeEntry: 'android' on
 *  this screen, 'ios' only from the menu); `codeOnly` is the menu's "Have a code?": the field alone, no price, no buy. */
export interface PaygateOptions {
  appCode?: 'android' | 'ios' | null;
  codeOnly?: boolean;
}

/** Show the gate screen; resolves when the player closes it (button, Escape or Android back). */
export function openPaygate(store: GameStore, t: Translate, billing: Billing, toast?: (key: string) => void, opts: PaygateOptions = {}): Promise<void> {
  const appCode = BAZIBO_CODE ? (opts.appCode ?? null) : null;
  const codeOnly = appCode !== null && opts.codeOnly === true;
  return new Promise((resolve) => {
    const before = document.activeElement;
    const root = el('div', 'pg-root');
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-modal', 'true');
    root.setAttribute('aria-labelledby', 'pg-title');
    const win = el('div', 'pg-window');
    const head = el('header', 'pg-head');
    const title = el('h2', 'pg-title', t(codeOnly ? 'ui.paygate.have_code' : 'ui.paygate.title'));
    title.id = 'pg-title';
    const close = btn('pg-close', t('ui.close'), () => done());
    head.append(title, close);
    const body = el('div', 'pg-body');
    win.append(head, body);
    root.append(win);

    const msg = el('p', 'pg-msg');
    msg.setAttribute('aria-live', 'polite');
    const say = (key: string, bad = false): void => {
      msg.textContent = t(storeText(key, billing.store));
      msg.classList.toggle('bad', bad);
    };

    const passes = (): 'early' | 'unlocked' | null => (store.game.earlyPlayer ? 'early' : hasUnlock(store.game) ? 'unlocked' : null);

    const gets = el('ul', 'pg-gets');
    for (const k of ['ui.paygate.get.city', 'ui.paygate.get.paths', 'ui.paygate.get.branches', 'ui.paygate.get.later']) gets.append(el('li', 'pg-get', t(k)));

    /** The code field and its Unlock button (the website's, and an app's with appCode). */
    function codeRow(): HTMLDivElement {
      const input = el('input', 'pg-code');
      input.type = 'text';
      input.autocomplete = 'off';
      input.spellcheck = false;
      input.maxLength = MAX_INPUT;
      input.setAttribute('aria-label', t('ui.paygate.code_label'));
      input.placeholder = 'NINES1.…';
      const go = btn(`pg-redeem${appCode === 'android' && !codeOnly ? '' : ' pg-primary'}`, t('ui.paygate.redeem'), () => void redeem(input.value));
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          void redeem(input.value);
        }
      });
      const row = el('div', 'pg-row');
      row.append(input, go);
      return row;
    }

    function render(): void {
      const through = passes();
      body.replaceChildren();
      // the menu's "Have a code?" in an app (release flag baziboCode): only the field. No price, no buy button, no
      // website and no other app named before a code is in (Bazibo's store compliance note, rule 6)
      if (codeOnly) {
        if (through) body.append(el('p', 'pg-lead pg-through', t(through === 'early' ? 'ui.paygate.through_early' : 'ui.paygate.through_unlocked')));
        else body.append(el('p', 'pg-lead', t('ui.paygate.app_code_hint')), codeRow());
        body.append(msg);
        return;
      }
      if (through) {
        body.append(el('p', 'pg-lead pg-through', t(through === 'early' ? 'ui.paygate.through_early' : 'ui.paygate.through_unlocked')), gets);
        // a purchase from this app's store can be checked again here: Restore is the store's definitive
        // answer (a refund takes the unlock back; game/billing-native.ts takes only "owned" at start)
        if (through === 'unlocked' && billing.kind === 'store' && store.game.unlock === (billing.store ?? PLAY_UNLOCK)) {
          const row = el('div', 'pg-row');
          row.append(btn('pg-restore', t('ui.paygate.restore'), () => void restore()));
          body.append(row);
        }
        body.append(msg);
        return;
      }
      // the store's own price (Google Play's, localised, from the product details) or the website's,
      // read at every render, not once at opening; the introductory label next to it is the only
      // fixed part (core/paywall.ts INTRO_PRICE)
      const price = billing.price() || '';
      const line = priceLine(price);
      body.append(
        el('p', 'pg-lead', t('ui.paygate.lead')),
        el('h3', 'pg-sub', t('ui.paygate.gets')),
        gets,
        el('p', 'pg-free', t('ui.paygate.free')),
        el('p', 'pg-price', t(storeText(line.key, billing.store), line.params)),
        el('p', 'pg-early', t('ui.paygate.early')),
      );
      if (billing.kind === 'code') {
        const row = codeRow();
        // the website's buy button (release flag webShop; null in an app and in a build without it), the code
        // field, and the notice that the code is counted once (release flag codeActivation)
        // (both flags are build-time constants: a build without them carries none of these branches)
        let shopped = false;
        if (WEB_SHOP) {
          const shop = webShopButton(t, price);
          if (shop) {
            shopped = true;
            const buyRow = el('div', 'pg-row');
            buyRow.append(shop);
            body.append(buyRow, el('p', 'pg-hint', t('ui.paygate.web_shop_note')));
          }
        }
        body.append(el('h3', 'pg-sub', t('ui.paygate.have_code')));
        if (CODE_ACTIVATION) body.append(el('p', 'pg-hint pg-counted', t('ui.paygate.activation_note')));
        let hint = 'ui.paygate.web_buy';
        if (CODE_ACTIVATION) hint = 'ui.paygate.web_buy_counted';
        if (WEB_SHOP && shopped) hint = 'ui.paygate.web_buy_shop';
        body.append(row, el('p', 'pg-hint', t(hint)));
        // a Bazibo code opens Nines too (release flag baziboCode; this line on the website only: the apps name no other app
        // before a code is in), checked on this device and never counted at our issuer
        if (BAZIBO_CODE) body.append(el('p', 'pg-hint pg-bazibo', t('ui.paygate.bazibo_note')));
        body.append(msg);
      } else {
        const row = el('div', 'pg-row');
        row.append(btn('pg-buy pg-primary', price ? t('ui.paygate.buy', { price }) : t('ui.paygate.buy_plain'), () => void buy()), btn('pg-restore', t('ui.paygate.restore'), () => void restore()));
        body.append(row);
        // the Android app takes a code the player already has, under Buy and Restore (as Cortibo's and Bazibo's):
        // the words "Have a code?" and the field, nothing about where to get one. Never in the iOS app's offer
        if (appCode === 'android') body.append(el('h3', 'pg-sub', t('ui.paygate.have_code')), codeRow());
        body.append(msg);
      }
    }

    let busy = false;
    async function redeem(text: string): Promise<void> {
      if (busy) return;
      busy = true;
      say('ui.paygate.checking');
      try {
        const r = await store.redeemCode(text, verifyOptions());
        if (r.ok) {
          render();
          say('ui.paygate.code_ok');
          close.focus();
          // counted once on this device (release flag codeActivation); only an explicit "too many devices" or
          // "revoked" takes the unlock out again, and says so here
          if (CODE_ACTIVATION && appCode === null) {
            await checkActivation(store, {
              toast: (key: string) => {
                // the screen may be closed by now: then the game's own toast says why the unlock went
                if (root.isConnected) {
                  render();
                  say(key, true);
                } else toast?.(key);
              },
            }, true).catch(() => undefined);
          }
        } else say(codeMessage(r, BAZIBO_CODE, appCode), true);
      } finally {
        busy = false;
      }
    }

    async function buy(): Promise<void> {
      if (busy) return;
      busy = true;
      say('ui.paygate.checking');
      try {
        const r = await billing.buy();
        if (!r.ok) return say(BUY_ERR[r.reason], r.reason !== 'cancelled');
        if (r.owned) {
          store.storeAnswer(true, billing.store);
          render();
          say('ui.paygate.bought');
          close.focus();
        } else say('ui.paygate.buy_pending');
      } finally {
        busy = false;
      }
    }

    async function restore(): Promise<void> {
      if (busy) return;
      busy = true;
      say('ui.paygate.checking');
      try {
        const r = await billing.restore();
        if (!r.ok) return say(BUY_ERR[r.reason], true);
        store.storeAnswer(r.owned, billing.store);
        render();
        say(r.owned ? 'ui.paygate.restored' : 'ui.paygate.restore_none', !r.owned);
      } finally {
        busy = false;
      }
    }

    const onKey = (e: KeyboardEvent): void => {
      // keys typed here are ours: the world and the HUD never see them (typing still works)
      e.stopPropagation();
      // this listener captures on the window, so the code field's own Enter listener never hears it
      const field = e.target instanceof HTMLInputElement && e.target.classList.contains('pg-code') ? e.target : null;
      if (e.key === 'Enter' && field) {
        e.preventDefault();
        void redeem(field.value);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        done();
      }
    };

    // a slow payment that goes through while the screen is open: Play's answer opens it here too
    // (game/paygate.ts writes it into the save)
    const unowned = billing.onOwned?.(() => {
      store.storeAnswer(true, billing.store);
      render();
      say('ui.paygate.bought');
    });

    function done(): void {
      unowned?.();
      unback();
      window.removeEventListener('keydown', onKey, true);
      root.remove();
      if (before instanceof HTMLElement && before.isConnected) before.focus();
      resolve();
    }

    window.addEventListener('keydown', onKey, true);
    const unback = pushBack(done);
    render();
    document.body.append(root);
    (body.querySelector<HTMLElement>(appCode === 'android' && !codeOnly ? '.pg-primary' : '.pg-code, .pg-primary') ?? close).focus();
  });
}
