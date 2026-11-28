// Café Localhost's meme board (DESIGN.md, The meme café): one meme per page from content/cafe.yaml,
// its panels as rows of a pixel icon and a caption. The jokes are ours, in words; the icons are
// drawn here in palette colours. No images, no real people or companies.

import type Phaser from 'phaser';
import type { MemeIcon } from '../../content/types';
import { ellipsize, measure, wrap } from './font';
import { pixelText } from './pixelfont';
import { Screen } from './Screen';
import { C, hex, panel } from './theme';
import { button, buttonWidth } from './widgets';

const P = { x: 8, y: 6, w: 224, h: 148 } as const;

export class BoardScene extends Screen {
  private page = 0;

  constructor() {
    super('board');
  }

  override create(): void {
    this.page = 0;
    super.create();
  }

  protected draw(): Phaser.GameObjects.GameObject[] {
    const { store, t } = this.api;
    const memes = store.content.cafe.memes;
    this.page = Math.max(0, Math.min(this.page, memes.length - 1));
    const meme = memes[this.page]!;
    const out: Phaser.GameObjects.GameObject[] = [panel(this, P.x, P.y, P.w, P.h, 13)];
    out.push(pixelText(this, P.x + 6, P.y + 2, t('ui.board.title'), C.paper));
    const page = t('ui.board.page', { n: this.page + 1, of: memes.length });
    out.push(pixelText(this, P.x + P.w - 6 - measure(page), P.y + 2, page, C.grey));
    out.push(pixelText(this, P.x + 8, P.y + 17, ellipsize(t(meme.title), P.w - 16), C.gold));

    // the panels: an icon in a little frame, the caption beside it
    const rowH = meme.panels.length > 2 ? 26 : 34;
    meme.panels.forEach((p, i) => {
      const y = P.y + 30 + i * rowH;
      const g = this.add.graphics();
      g.fillStyle(hex(C.shadow), 1).fillRect(P.x + 8, y, 22, 22);
      g.lineStyle(1, hex(C.slate), 1).strokeRect(P.x + 8.5, y + 0.5, 21, 21);
      drawIcon(g, p.icon, P.x + 11, y + 3);
      out.push(g);
      const lines = wrap(t(p.text), P.w - 50).slice(0, rowH > 26 ? 3 : 2);
      out.push(pixelText(this, P.x + 36, y + 2, lines.join('\n'), C.paper));
    });

    const footY = P.y + P.h - 17;
    const turn = (d: number) => () => {
      this.page = (this.page + d + memes.length) % memes.length;
      this.redraw();
    };
    out.push(...this.addButton(button(this, P.x + 28, footY, '›', turn(1))));
    out.push(...this.addButton(button(this, P.x + 8, footY, '‹', turn(-1))));
    const close = t('ui.close');
    out.push(...this.addButton(button(this, P.x + P.w - 8 - buttonWidth(close), footY, close, () => this.close())));
    return out;
  }
}

/** A 16 x 16 pixel icon in palette colours, our own drawing for each meme panel. */
export function drawIcon(g: Phaser.GameObjects.Graphics, icon: MemeIcon, x: number, y: number): void {
  const r = (dx: number, dy: number, w: number, h: number, c: string) => g.fillStyle(hex(c), 1).fillRect(x + dx, y + dy, w, h);
  switch (icon) {
    case 'rack':
      r(3, 0, 10, 16, C.ink);
      for (let i = 0; i < 4; i++) {
        r(4, 1 + i * 4, 8, 2, C.slate);
        r(5, 1 + i * 4, 1, 1, C.leaf);
      }
      break;
    case 'fire':
      r(5, 2, 2, 3, C.orange);
      r(9, 1, 2, 4, C.orange);
      r(3, 5, 10, 8, C.orange);
      r(5, 8, 6, 5, C.gold);
      r(2, 13, 12, 2, C.clay);
      break;
    case 'coffee':
      r(3, 5, 9, 9, C.paper);
      r(12, 7, 2, 4, C.paper);
      r(4, 6, 7, 2, '#604830');
      r(5, 1, 1, 3, C.mist);
      r(8, 0, 1, 3, C.mist);
      break;
    case 'duck':
      r(4, 2, 5, 5, C.gold);
      r(9, 4, 3, 2, C.orange);
      r(6, 3, 1, 1, C.ink);
      r(2, 7, 11, 6, C.gold);
      r(2, 12, 11, 1, '#d0a868');
      break;
    case 'terminal':
      r(1, 2, 14, 12, C.ink);
      r(3, 5, 1, 1, '#88e090');
      r(4, 6, 1, 1, '#88e090');
      r(3, 7, 1, 1, '#88e090');
      r(6, 7, 5, 1, '#88e090');
      break;
    case 'cloud':
      r(4, 4, 6, 3, C.paper);
      r(2, 7, 12, 5, C.paper);
      r(9, 5, 4, 2, C.paper);
      r(2, 11, 12, 1, C.mist);
      break;
    case 'laptop':
      r(3, 2, 10, 8, C.ink);
      r(4, 3, 8, 6, C.sky);
      r(1, 10, 14, 3, C.mist);
      r(6, 11, 4, 1, C.grey);
      break;
    case 'pager':
      r(3, 3, 10, 11, C.ink);
      r(4, 4, 8, 4, '#88e090');
      r(5, 10, 2, 2, C.clay);
      r(9, 10, 2, 2, C.slate);
      r(1, 5, 1, 4, C.orange);
      r(14, 5, 1, 4, C.orange);
      break;
    case 'bug':
      r(5, 2, 6, 3, C.ink);
      r(4, 5, 8, 8, C.clay);
      r(7, 5, 2, 8, C.ink);
      for (let i = 0; i < 3; i++) {
        r(2, 6 + i * 3, 2, 1, C.ink);
        r(12, 6 + i * 3, 2, 1, C.ink);
      }
      break;
    case 'check':
      r(2, 8, 2, 2, C.grass);
      r(4, 10, 2, 2, C.grass);
      r(6, 8, 2, 2, C.grass);
      r(8, 6, 2, 2, C.grass);
      r(10, 4, 2, 2, C.grass);
      r(12, 2, 2, 2, C.grass);
      break;
    case 'cross':
      for (let i = 0; i < 6; i++) {
        r(2 + i * 2, 2 + i * 2, 2, 2, C.clay);
        r(12 - i * 2, 2 + i * 2, 2, 2, C.clay);
      }
      break;
    case 'yaml':
      r(1, 1, 14, 14, C.paper);
      r(3, 3, 6, 1, C.plum);
      r(5, 6, 7, 1, C.sky);
      r(5, 9, 5, 1, C.sky);
      r(3, 12, 8, 1, C.plum);
      break;
    case 'clock':
      r(3, 2, 10, 12, C.paper);
      r(2, 4, 12, 8, C.paper);
      r(7, 4, 2, 5, C.ink);
      r(8, 8, 3, 1, C.ink);
      break;
    case 'cert':
      r(2, 2, 12, 9, C.paper);
      r(4, 4, 8, 1, C.grey);
      r(4, 6, 6, 1, C.grey);
      r(9, 9, 4, 4, C.gold);
      r(10, 13, 1, 2, C.clay);
      r(12, 13, 1, 2, C.clay);
      break;
  }
}
