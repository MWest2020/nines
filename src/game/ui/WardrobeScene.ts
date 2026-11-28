// The wardrobe (DESIGN.md, Drip): the player at three times the size on the left, a row per choice
// on the right (skin, hair, hair colour, face, top, bottom, shoes, extra) with ‹ › to step through
// what you may wear. Every step is worn at once (core/drip.ts wear, saved), so the preview, which
// is the player's own sheet, is live. Skin, hair and face are free for everyone; clothes are the
// free basics plus what the player bought or earned. Our own screen: the ink panel and gold rule.

import type Phaser from 'phaser';
import { CHOICES, cycle, pieceOf, type WardrobeChoice } from '../../core/drip';
import type { Facing } from '../../world/grid';
import { PLAYER_KEY, standFrame } from '../world/sprites';
import { ellipsize } from './font';
import { pixelText } from './pixelfont';
import { Screen } from './Screen';
import { C, hex, panel } from './theme';
import { button, buttonWidth } from './widgets';

const P = { x: 8, y: 6, w: 224, h: 148 } as const;
const ROW = 14;
const TURN: Facing[] = ['down', 'left', 'up', 'right'];

const LABELS: Record<WardrobeChoice, string> = {
  skin: 'ui.wardrobe.skin',
  hair: 'ui.wardrobe.hair',
  hairColour: 'ui.wardrobe.hair_colour',
  face: 'ui.wardrobe.face',
  top: 'ui.wardrobe.top',
  bottom: 'ui.wardrobe.bottom',
  shoes: 'ui.wardrobe.shoes',
  accessory: 'ui.wardrobe.accessory',
};

export class WardrobeScene extends Screen {
  private facing = 0;

  constructor() {
    super('wardrobe');
  }

  override create(): void {
    this.facing = 0;
    super.create();
  }

  /** The name of a choice's value, in the player's language. */
  private valueName(choice: WardrobeChoice, value: string | null): string {
    const { t, store } = this.api;
    if (value === null) return t('ui.drip.none');
    switch (choice) {
      case 'skin':
        return t(`ui.drip.skin.${value}`);
      case 'hair':
        return t(`ui.drip.hair.${value}`);
      case 'hairColour':
        return t(`ui.drip.colour.${value}`);
      case 'face':
        return t(`ui.drip.face.${value}`);
      default: {
        const p = pieceOf(store.content.wardrobe, value);
        return p ? t(p.title) : value;
      }
    }
  }

  protected draw(): Phaser.GameObjects.GameObject[] {
    const { store, t } = this.api;
    const game = store.game;
    const out: Phaser.GameObjects.GameObject[] = [panel(this, P.x, P.y, P.w, P.h, 13)];
    out.push(pixelText(this, P.x + 6, P.y + 2, t('ui.wardrobe.title'), C.paper));

    // the preview: the player's own sheet, standing, three times the size
    const bx = P.x + 6;
    const by = P.y + 18;
    const g = this.add.graphics();
    g.fillStyle(hex(C.shadow), 1).fillRect(bx, by, 52, 56);
    g.lineStyle(1, hex(C.slate), 1).strokeRect(bx + 0.5, by + 0.5, 51, 55);
    out.push(g, this.add.image(bx + 2, by + 4, PLAYER_KEY, standFrame(TURN[this.facing]!)).setOrigin(0).setScale(3));

    // one row per choice: label, ‹, the value, ›
    const lx = P.x + 64;
    const prevX = P.x + 104;
    const nextX = P.x + P.w - 20;
    CHOICES.forEach((choice, i) => {
      const y = P.y + 16 + i * ROW;
      out.push(pixelText(this, lx, y + 2, t(LABELS[choice]), C.mist));
      const step = (dir: 1 | -1) => () => store.wear(choice, cycle(store.game, store.content.wardrobe, choice, dir));
      // › first, so a row's first button steps forward
      out.push(...this.addButton(button(this, nextX, y, '›', step(1))));
      out.push(...this.addButton(button(this, prevX, y, '‹', step(-1))));
      out.push(pixelText(this, prevX + 18, y + 2, ellipsize(this.valueName(choice, game.outfit[choice]), nextX - prevX - 22), C.paper));
    });

    // after the rows, so the first row has the focus when the wardrobe opens
    const turn = t('ui.wardrobe.turn');
    out.push(...this.addButton(button(this, bx + Math.floor((52 - buttonWidth(turn)) / 2), by + 60, turn, () => {
      this.facing = (this.facing + 1) % TURN.length;
      this.redraw();
    })));

    const footY = P.y + P.h - 17;
    out.push(pixelText(this, P.x + 6, footY + 2, ellipsize(t('ui.wardrobe.more'), P.w - 60), C.grey));
    const close = t('ui.close');
    out.push(...this.addButton(button(this, P.x + P.w - 8 - buttonWidth(close), footY, close, () => this.close())));
    return out;
  }
}
