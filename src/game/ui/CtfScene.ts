// Sanne's Thursday CTF night (DESIGN.md, Kraakwijk, The CTF board): the board on Kabelgoot's wall.
// A column per category, a square per challenge by points; a taken square says so in words. Picking
// a square closes the board and opens that square's machine (the bridge does: core/ctf.ts has the
// rules, the square is a terminal quest). The score is the points of the taken squares. Our own
// screen: the ink panel and gold rule of every Nines screen, words on buttons, no cursor.

import type Phaser from 'phaser';
import { questKey } from '../../content/types';
import { ctfBoard } from '../../core/ctf';
import { ellipsize, measure, sanitize, wrap } from './font';
import { pixelText } from './pixelfont';
import { Screen, type ScreenData } from './Screen';
import { C, panel } from './theme';
import { button } from './widgets';

const P = { x: 8, y: 6, w: 224, h: 148 } as const;
const COL_W = 52;
const ROW_H = 17;

export class CtfScene extends Screen {
  private pick: ((quest: string) => void) | undefined;
  /** the square behind each focusable, in focus order (the Close button has none) */
  private order: { quest: string; points: number; taken: boolean }[] = [];
  /** what the focused square is: its title and its task, so a square is opened only to play it */
  private detail: Phaser.GameObjects.BitmapText | null = null;

  constructor() {
    super('ctf');
  }

  override init(data: ScreenData & { pick?: (quest: string) => void }): void {
    super.init(data);
    this.pick = data.pick;
  }

  private choose(quest: string): void {
    this.pick?.(quest);
    this.close();
  }

  protected draw(): Phaser.GameObjects.GameObject[] {
    const { store, t } = this.api;
    const board = ctfBoard(store.game, store.content.quests);
    this.order = [];
    const out: Phaser.GameObjects.GameObject[] = [panel(this, P.x, P.y, P.w, P.h, 13)];
    out.push(pixelText(this, P.x + 6, P.y + 2, ellipsize(t('ui.ctf.title'), P.w - 80), C.paper));
    const score = t('ui.ctf.score', { score: board.score, total: board.total });
    out.push(pixelText(this, P.x + P.w - 6 - measure(score), P.y + 2, score, C.gold));
    const left = P.x + 8;
    const top = P.y + 18;
    board.columns.forEach((col, c) => {
      const x = left + c * (COL_W + 2);
      out.push(pixelText(this, x + 1, top, ellipsize(t(`ctf.category.${col.id}`), COL_W - 2), C.mist));
      col.squares.forEach((sq, r) => {
        const y = top + 11 + r * ROW_H;
        const label = sq.taken ? t('ui.ctf.taken') : String(sq.points);
        this.order.push(sq);
        out.push(...this.addButton(button(this, x, y, ellipsize(label, COL_W - 10), () => this.choose(sq.quest), { w: COL_W, color: sq.taken ? C.leaf : C.paper })));
      });
    });
    const rows = Math.max(0, ...board.columns.map((c) => c.squares.length));
    const textY = top + 13 + rows * ROW_H;
    const footY = P.y + P.h - 17;
    this.detail = pixelText(this, left, textY, '', C.grey);
    this.detailLines = Math.max(1, Math.floor((footY - textY - 2) / 9));
    out.push(this.detail);
    this.showDetail(this.focus);
    const progress = t('ui.ctf.progress', { taken: board.taken, squares: board.squares });
    out.push(pixelText(this, left, footY + 3, progress, C.mist));
    const close = t('ui.close');
    out.push(...this.addButton(button(this, P.x + P.w - 8 - (measure(close) + 10), footY, close, () => this.close())));
    return out;
  }

  private detailLines = 3;

  protected override onFocus(i: number): void {
    this.showDetail(i);
  }

  /** The focused square's title, points and task; the board's rules when Close has focus. */
  private showDetail(i: number): void {
    const { t, store } = this.api;
    const sq = this.order[i];
    const q = sq ? store.content.quests.find((x) => x.id === sq.quest) : undefined;
    const text = q && sq
      ? `${t(questKey(q.id, q.quest.title))}: ${t(sq.taken ? 'ui.ctf.detail_taken' : 'ui.ctf.detail', { points: sq.points })}\n${t(questKey(q.id, q.quest.summary))}`
      : t('ui.ctf.intro');
    this.detail?.setText(sanitize(wrap(text, P.w - 16).slice(0, this.detailLines).join('\n')));
  }
}
