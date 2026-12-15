// The website's way to buy the supporter unlock (release flag webShop, src/core/flags.ts; issue #82): a plain
// link to our Stripe Payment Link, opened in a new tab by the player's tap. The only module that names the
// link (tests/ios.test.ts checks), and it gives nothing in an app: the Android and iOS apps buy through their
// store and never show the link, the web price or the code field (Google Play's payments policy, App Review
// Guideline 3.1.1). The gate screen asks for it only for the website's billing (kind 'code').

import { WEB_SHOP, WEBSHOP_LINK } from '../../core/flags';
import type { Translate } from '../../core/i18n';
import { inApp } from '../paygate';

function button(t: Translate, price: string): HTMLAnchorElement | null {
  if (WEBSHOP_LINK === '' || inApp()) return null;
  const a = document.createElement('a');
  a.className = 'pg-btn pg-primary pg-shop';
  a.href = WEBSHOP_LINK;
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  a.referrerPolicy = 'no-referrer';
  a.textContent = t('ui.paygate.web_shop_buy', { price });
  return a;
}

/** The buy button for the website's gate screen, or null (an app); always null in a build without the flag,
 *  which then carries none of this (tools/check-dist.mjs). */
export const webShopButton: (t: Translate, price: string) => HTMLAnchorElement | null = WEB_SHOP ? button : () => null;
