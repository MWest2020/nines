// The shops (DESIGN.md, Homelab Store and Swag shop): the items a counter sells (shop.yaml, `at`)
// with their price, what they do and a Buy button; in the Homelab Store one silhouette for the gear
// the next town will sell. Buying goes through the pure rules (core/game.ts buy), so it can never
// spend money the player lacks. AI credits are a consumable: never owned, bought again and again,
// each time adding tokens. Drip is cosmetic: the card shows the player wearing the piece (a
// try-on, drawn from the drip layers), and once owned a Wear button puts it on at once.

import type Phaser from 'phaser';
import { HOMELAB_SHOP, shopsOf, type ShopItem } from '../../content/types';
import { type Outfit, pieceOf } from '../../core/drip';
import { drawOutfit, standFrame } from '../world/sprites';
import { ellipsize, measure, wrap } from './font';
import { pixelText } from './pixelfont';
import { Screen, type ScreenData } from './Screen';
import { C, hex, panel } from './theme';
import { button, buttonWidth } from './widgets';

const P = { x: 8, y: 6, w: 224, h: 148 } as const;
const CARD_H = 70;

const TRYON_KEY = 'sprite:tryon';

export class ShopScene extends Screen {
  private page = 0;
  private shop = HOMELAB_SHOP;

  constructor() {
    super('shop');
  }

  override init(data: ScreenData): void {
    super.init(data);
    this.shop = data.shop ?? HOMELAB_SHOP;
  }

  override create(): void {
    this.page = 0;
    super.create();
  }

  /** What this counter sells. */
  private stock(): ShopItem[] {
    return this.api.store.content.shop.items.filter((i) => shopsOf(i).includes(this.shop));
  }

  protected draw(): Phaser.GameObjects.GameObject[] {
    const { store, t } = this.api;
    const game = store.game;
    const out: Phaser.GameObjects.GameObject[] = [panel(this, P.x, P.y, P.w, P.h, 13)];
    const shopSpec = store.content.shop.shops.find((x) => x.id === this.shop);
    out.push(pixelText(this, P.x + 6, P.y + 2, t(shopSpec?.title ?? 'ui.shop.title'), C.paper));
    const money = t('ui.money', { amount: game.money });
    out.push(pixelText(this, P.x + P.w - 6 - measure(money), P.y + 2, money, C.gold));
    const tokens = t('ui.shop.tokens', { n: game.tokens });
    out.push(pixelText(this, P.x + P.w - 6 - measure(money) - 8 - measure(tokens), P.y + 2, tokens, C.lilac));

    // One item per page: a card and a silhouette fill the panel. More items page with ‹ ›.
    const items = this.stock();
    this.page = Math.max(0, Math.min(this.page, items.length - 1));
    let y = P.y + 18;
    for (const item of items.slice(this.page, this.page + 1)) {
      const owned = !item.consumable && !item.bag && game.items.includes(item.id);
      const piece = item.drip ? pieceOf(store.content.wardrobe, item.id) : undefined;
      out.push(...(piece ? this.tryOn(P.x + 6, y, { ...game.outfit, [piece.slot]: piece.id }) : [art(this, P.x + 6, y, item.id)]));
      const tx = P.x + 44;
      const price = t('ui.shop.price', { price: item.price });
      out.push(pixelText(this, P.x + P.w - 6 - measure(price), y, price, C.gold));
      out.push(pixelText(this, tx, y, ellipsize(t(item.title), P.x + P.w - 12 - measure(price) - tx), C.paper));
      const lines = wrap(t(item.description, { tokens: item.effects.tokens ?? 0 }), P.x + P.w - 8 - tx).slice(0, piece || item.bag ? 3 : 4);
      out.push(pixelText(this, tx, y + 11, lines.join('\n'), C.mist));
      // a backpack item (coffee): how many the player carries
      if (item.bag) out.push(pixelText(this, tx, y + 11 + lines.length * 10, ellipsize(t('ui.shop.carried', { n: game.bag[item.id] ?? 0 }), P.x + P.w - 8 - tx), C.lilac));
      if (piece) out.push(pixelText(this, tx, y + 11 + lines.length * 10, ellipsize(t('ui.shop.cosmetic'), P.x + P.w - 8 - tx), C.lilac));
      const check = store.canBuy(item.id);
      const rowY = y + CARD_H - 14;
      if (owned && piece) {
        // owned drip: put it on here, or say it is on
        const wearing = game.outfit[piece.slot] === piece.id;
        if (wearing) out.push(pixelText(this, P.x + P.w - 8 - measure(t('ui.shop.wearing')), rowY + 2, t('ui.shop.wearing'), C.grass));
        else {
          const label = t('ui.shop.wear');
          out.push(...this.addButton(button(this, P.x + P.w - 8 - buttonWidth(label), rowY, label, () => store.wear(piece.slot, piece.id))));
        }
      } else if (owned) {
        out.push(pixelText(this, P.x + P.w - 8 - measure(t('ui.shop.owned')), rowY + 2, t('ui.shop.owned'), C.grass));
      } else {
        const label = t('ui.shop.buy');
        const b = button(this, P.x + P.w - 8 - buttonWidth(label), rowY, label, () => store.buy(item.id), { color: check.ok ? C.paper : C.grey });
        b.enabled = check.ok;
        out.push(...this.addButton(b));
        if (!check.ok) {
          const why =
            check.reason === 'money'
              ? t('ui.shop.too_expensive')
              : check.reason === 'full'
                ? t('ui.shop.bag_full', { n: game.bag[item.id] ?? 0 })
              : check.reason === 'locked'
                ? t('ui.shop.needs', { item: item.requires.map((r) => t(store.content.shop.items.find((i) => i.id === r)?.title ?? r)).join(t('ui.list_sep')) })
                : '';
          out.push(pixelText(this, tx, rowY + 2, ellipsize(why, b.x - tx - 4), C.orange));
        }
      }
      y += CARD_H + 2;
    }

    // what comes later: one silhouette and the town that will sell it
    const next = this.shop === HOMELAB_SHOP ? store.trail().towns.find((tw) => !tw.open) : undefined;
    if (next && y + 30 < P.y + P.h - 16) {
      out.push(art(this, P.x + 6, y, null));
      out.push(pixelText(this, P.x + 44, y, t('ui.shop.mystery'), C.grey));
      out.push(pixelText(this, P.x + 44, y + 11, t('ui.shop.more', { town: t(next.title) }), C.grey));
    }

    const footY = P.y + P.h - 17;
    if (items.length > 1) {
      const turn = (d: number) => () => {
        this.page = (this.page + d + items.length) % items.length;
        this.redraw();
      };
      out.push(...this.addButton(button(this, P.x + 8, footY, '‹', turn(-1))));
      out.push(...this.addButton(button(this, P.x + 28, footY, '›', turn(1))));
      out.push(pixelText(this, P.x + 50, footY + 2, t('ui.shop.page', { n: this.page + 1, of: items.length }), C.grey));
    }
    const close = t('ui.close');
    out.push(...this.addButton(button(this, P.x + P.w - 8 - buttonWidth(close), footY, close, () => this.close())));
    return out;
  }

  /** The player wearing a piece, standing, at twice the size: the try-on of a drip card. */
  private tryOn(x: number, y: number, outfit: Outfit): Phaser.GameObjects.GameObject[] {
    const g = this.add.graphics();
    g.fillStyle(hex(C.shadow), 1).fillRect(x, y, 34, 36);
    g.lineStyle(1, hex(C.slate), 1).strokeRect(x + 0.5, y + 0.5, 33, 35);
    if (!drawOutfit(this, TRYON_KEY, outfit, this.api.store.content.wardrobe)) return [g];
    return [g, this.add.image(x + 1, y + 2, TRYON_KEY, standFrame('down')).setOrigin(0).setScale(2)];
  }
}

/** Item art, drawn in palette colours: the Raspberry Pi as a little green board; null = a silhouette. */
function art(scene: Phaser.Scene, x: number, y: number, id: string | null): Phaser.GameObjects.Graphics {
  const g = scene.add.graphics();
  g.fillStyle(hex(C.shadow), 1).fillRect(x, y, 30, 26);
  g.lineStyle(1, hex(C.slate), 1).strokeRect(x + 0.5, y + 0.5, 29, 25);
  if (id === null) {
    g.fillStyle(hex(C.slate), 1).fillRect(x + 7, y + 8, 16, 10);
    return g;
  }
  if (id === 'raspberry-pi') {
    g.fillStyle(hex('#306838'), 1).fillRect(x + 4, y + 6, 22, 15); // the board
    g.fillStyle(hex(C.gold), 1);
    for (let i = 0; i < 9; i++) g.fillRect(x + 6 + i * 2, y + 7, 1, 2); // GPIO pins
    g.fillStyle(hex(C.ink), 1).fillRect(x + 9, y + 12, 6, 5); // the chip
    g.fillStyle(hex(C.mist), 1).fillRect(x + 20, y + 11, 6, 4).fillRect(x + 20, y + 16, 6, 4); // USB ports
    g.fillStyle(hex(C.grass), 1).fillRect(x + 5, y + 19, 1, 1); // the power LED
    return g;
  }
  if (id === 'coffee') {
    // a paper cup with a lid and a sleeve, steam over it
    g.fillStyle(hex(C.paper), 1).fillRect(x + 10, y + 9, 10, 13);
    g.fillStyle(hex(C.ink), 1).fillRect(x + 9, y + 7, 12, 3); // the lid
    g.fillStyle(hex('#a86838'), 1).fillRect(x + 10, y + 13, 10, 5); // the sleeve
    g.fillStyle(hex(C.mist), 1).fillRect(x + 12, y + 3, 1, 3).fillRect(x + 16, y + 2, 1, 4);
    return g;
  }
  if (id === 'ai-credits') {
    // a chat bubble with three dots: the AI is typing
    g.fillStyle(hex(C.lilac), 1).fillRect(x + 5, y + 6, 20, 11).fillRect(x + 8, y + 17, 3, 3);
    g.fillStyle(hex(C.ink), 1);
    for (let i = 0; i < 3; i++) g.fillRect(x + 9 + i * 5, y + 11, 2, 2);
    return g;
  }
  g.fillStyle(hex(C.grey), 1).fillRect(x + 7, y + 8, 16, 10);
  return g;
}
