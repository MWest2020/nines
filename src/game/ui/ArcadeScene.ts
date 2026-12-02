// The arcade's cabinet (DESIGN.md, Senior Metropolis, The arcade): Shell Sprint. A task in words and
// four commands; pick the one that does it. The rules are pure (core/arcade.ts): a right pick scores
// 100 plus a speed bonus, a wrong one nothing and marks the right command. Nothing times out and
// nothing moves: the first seconds of a card are reading time, the clock pauses while the page is in
// the background, and the player reads the result and presses Next, so the clock only runs while a
// card waits for an answer. The best score is saved. Our own screen: words on buttons, no cursor.

import Phaser from 'phaser';
import { answer, bestScore, current, finished, newRun, type ArcadeRun } from '../../core/arcade';
import { type ArcadeGameSpec, isBoundaryGame, isTypedGame } from '../../content/types';
import { ellipsize, measure, wrap } from './font';
import { pixelText } from './pixelfont';
import { Screen, type ScreenData } from './Screen';
import { C, panel } from './theme';
import { button, buttonWidth } from './widgets';

const P = { x: 8, y: 6, w: 224, h: 148 } as const;
const OPTION_H = 18;

type Phase = { kind: 'intro' } | { kind: 'card'; shownAt: number } | { kind: 'result'; correct: boolean; points: number; right: string } | { kind: 'done'; best: boolean };

export class ArcadeScene extends Screen {
  private gameId = '';
  private run: ArcadeRun | null = null;
  private phase: Phase = { kind: 'intro' };
  /** runs started since the cabinet opened: with the save's seed it deals a new hand each time */
  private runs = 0;

  /** when the page went to the background (the clock pauses while it is hidden) */
  private hiddenAt: number | null = null;
  private readonly onVisibility = (): void => {
    if (document.hidden) this.hiddenAt = performance.now();
    else if (this.hiddenAt !== null) {
      if (this.phase.kind === 'card') this.phase = { kind: 'card', shownAt: this.phase.shownAt + (performance.now() - this.hiddenAt) };
      this.hiddenAt = null;
    }
  };

  constructor() {
    super('arcade');
  }

  override create(): void {
    super.create();
    document.addEventListener('visibilitychange', this.onVisibility);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => document.removeEventListener('visibilitychange', this.onVisibility));
  }

  override init(data: ScreenData & { game?: string }): void {
    super.init(data);
    this.gameId = data.game ?? '';
    this.run = null;
    this.phase = { kind: 'intro' };
  }

  private spec(): ArcadeGameSpec | undefined {
    const g = this.api.store.content.arcade.games.find((x) => x.id === this.gameId);
    return g && !isTypedGame(g) && !isBoundaryGame(g) ? g : undefined;
  }

  private start(): void {
    const spec = this.spec();
    if (!spec) return;
    const g = this.api.store.game;
    this.runs++;
    this.run = newRun(spec, `${g.seed}/${g.ticks}/${this.runs}`);
    this.focus = 0;
    this.phase = { kind: 'card', shownAt: performance.now() };
    this.redraw();
  }

  private pick(i: number): void {
    if (!this.run || this.phase.kind !== 'card') return;
    const card = current(this.run);
    if (!card) return;
    const r = answer(this.run, i, performance.now() - this.phase.shownAt);
    this.run = r.run;
    this.phase = { kind: 'result', correct: r.correct, points: r.points, right: card.options[card.answer] ?? '' };
    this.focus = 0;
    this.redraw();
  }

  private next(): void {
    if (!this.run) return;
    if (finished(this.run)) {
      const best = this.api.store.recordArcade(this.gameId, this.run.score);
      this.phase = { kind: 'done', best };
    } else {
      this.phase = { kind: 'card', shownAt: performance.now() };
    }
    this.focus = 0;
    this.redraw();
  }

  protected draw(): Phaser.GameObjects.GameObject[] {
    const { store, t } = this.api;
    const spec = this.spec();
    const out: Phaser.GameObjects.GameObject[] = [panel(this, P.x, P.y, P.w, P.h, 13)];
    if (!spec) return out;
    out.push(pixelText(this, P.x + 6, P.y + 2, ellipsize(t(spec.title), P.w - 90), C.paper));
    const best = t('ui.arcade.best', { score: bestScore(store.game, spec.id) });
    out.push(pixelText(this, P.x + P.w - 6 - measure(best), P.y + 2, best, C.gold));
    const footY = P.y + P.h - 17;
    const close = t('ui.close');
    const closeButton = () => this.addButton(button(this, P.x + P.w - 8 - buttonWidth(close), footY, close, () => this.close()));
    const run = this.run;

    if (this.phase.kind === 'intro' || !run) {
      out.push(pixelText(this, P.x + 8, P.y + 18, wrap(t(spec.intro), P.w - 16).slice(0, 7).join('\n'), C.mist));
      out.push(...this.addButton(button(this, P.x + 8, footY, t('ui.arcade.start'), () => this.start())));
      out.push(...closeButton());
      return out;
    }

    const status = t('ui.arcade.status', { n: Math.min(run.at + (this.phase.kind === 'card' ? 1 : 0), run.cards.length), of: run.cards.length, score: run.score });
    out.push(pixelText(this, P.x + 8, P.y + 15, status, C.grey));

    if (this.phase.kind === 'done') {
      out.push(pixelText(this, P.x + 8, P.y + 32, t('ui.arcade.final', { score: run.score }), C.gold));
      out.push(pixelText(this, P.x + 8, P.y + 46, t('ui.arcade.right', { right: run.right, of: run.cards.length }), C.paper));
      if (this.phase.best) out.push(pixelText(this, P.x + 8, P.y + 60, t('ui.arcade.new_best'), C.leaf));
      out.push(pixelText(this, P.x + 8, P.y + 76, wrap(t('ui.arcade.outro'), P.w - 16).slice(0, 3).join('\n'), C.mist));
      out.push(...this.addButton(button(this, P.x + 8, footY, t('ui.arcade.again'), () => this.start())));
      out.push(...closeButton());
      return out;
    }

    // the card on screen, or the one just answered
    const card = this.phase.kind === 'card' ? current(run) : run.cards[run.at - 1];
    if (!card) return out;
    out.push(pixelText(this, P.x + 8, P.y + 27, wrap(t(card.task), P.w - 16).slice(0, 2).join('\n'), C.paper));
    const top = P.y + 50;
    card.options.forEach((cmd, i) => {
      const y = top + i * OPTION_H;
      if (this.phase.kind === 'card') {
        out.push(...this.addButton(button(this, P.x + 8, y, ellipsize(cmd, P.w - 30), () => this.pick(i), { w: P.w - 16 })));
      } else {
        // after the pick: the right command marked in words, never by colour alone
        const last = run.results.at(-1);
        const mark = i === card.answer ? t('ui.arcade.mark_right') : last?.picked === i ? t('ui.arcade.mark_picked') : '';
        out.push(pixelText(this, P.x + 12, y + 2, ellipsize(cmd, P.w - 70), i === card.answer ? C.leaf : C.grey));
        if (mark) out.push(pixelText(this, P.x + P.w - 10 - measure(mark), y + 2, mark, i === card.answer ? C.leaf : C.orange));
      }
    });
    if (this.phase.kind === 'result') {
      const line = this.phase.correct ? t('ui.arcade.correct', { points: this.phase.points }) : t('ui.arcade.wrong');
      out.push(pixelText(this, P.x + 8, footY + 3, ellipsize(line, P.w - 70), this.phase.correct ? C.leaf : C.orange));
      const next = t(finished(run) ? 'ui.arcade.finish' : 'ui.arcade.next');
      out.push(...this.addButton(button(this, P.x + P.w - 8 - buttonWidth(next), footY, next, () => this.next())));
    } else {
      out.push(...closeButton());
    }
    return out;
  }
}
