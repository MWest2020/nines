// Boundary (DESIGN.md, Senior Metropolis, The arcade): a DOM overlay over the dimmed world with a
// pixel canvas of the decision boundary and buttons for the settings. The rules and the network are
// pure (core/boundary.ts); this file only draws them and keeps the run: a cleared level adds its
// points, and the run's score is kept as the game's best in the save (`arcade`).

import type { BoundaryGameSpec, BoundaryLevelSpec } from '../../content/types';
import type { Translate } from '../../core/i18n';
import { bestScore } from '../../core/arcade';
import { ACTIVATIONS, type Activation, allowed, FEATURES, type Feature, field, levelPoints, loss, type Net, newNet, RATES, type Settings, STEPS, testSet, train, trainSet } from '../../core/boundary';
import type { GameStore } from '../store';
import { pushBack } from '../back';
import './boundary.css';

/** Cells across the board, and CSS pixels per cell on the canvas's own grid. */
const CELLS = 60;
const CELL = 6;
const LABEL: Record<Feature, string> = { x: 'x', y: 'y', x2: 'x²', y2: 'y²', xy: 'x·y', r: 'r' };
/** Our palette (DESIGN.md): leaf green and lilac for the two kinds of dot, on the night-blue of the
 *  game's screens; the field behind them is a darker mix of the two. */
const GREEN = [136, 192, 112];
const LILAC = [168, 104, 168];
const NIGHT = [24, 48, 72];

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, text?: string): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};

export function openBoundary(store: GameStore, game: BoundaryGameSpec, t: Translate): Promise<void> {
  return new Promise((resolve) => {
    const before = document.activeElement;
    let at = 0;
    let settings: Settings = { features: ['x', 'y'], neurons: 0, activation: 'tanh', rate: 0.3 };
    let net: Net = newNet(settings);
    let trained = false;
    /** levels cleared in this sitting, with the points each gave (the best per level counts) */
    const cleared = new Map<string, number>();
    let lastClear: { points: number; left: number } | null = null;
    /** the intro is shown first, until the player presses Start */
    let intro = true;

    const root = el('div', 'nbd-overlay');
    root.dataset.game = game.id;
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-modal', 'true');
    root.setAttribute('aria-labelledby', 'nbd-title');
    const win = el('div', 'nbd-window');
    const head = el('header', 'nbd-head');
    const title = el('h2', 'nbd-title', t(game.title));
    title.id = 'nbd-title';
    const best = el('span', 'nbd-best');
    const close = el('button', 'nbd-close', t('ui.close'));
    close.type = 'button';
    head.append(title, best, close);
    const body = el('div', 'nbd-body');
    const canvas = el('canvas', 'nbd-board');
    canvas.width = CELLS * CELL;
    canvas.height = CELLS * CELL;
    canvas.setAttribute('role', 'img');
    canvas.setAttribute('aria-label', t('ui.boundary.board'));
    const side = el('div', 'nbd-side');
    body.append(canvas, side);
    // the result and the buttons stay in view under the scrolling settings (a phone's height)
    const foot = el('div', 'nbd-foot');
    win.append(head, body, foot);
    root.append(win);
    document.body.append(root);

    const level = (): BoundaryLevelSpec => game.levels[at]!;
    const score = (): number => [...cleared.values()].reduce((a, b) => a + b, 0);
    const reset = (): void => {
      net = newNet(settings);
      trained = false;
      lastClear = null;
    };
    const button = (label: string, onClick: () => void, opts: { on?: boolean; cls?: string; disabled?: boolean; key?: string } = {}): HTMLButtonElement => {
      const b = el('button', `nbd-button ${opts.cls ?? ''}`.trim(), label);
      // a redraw rebuilds the buttons: the key lets the focus come back to the same one
      b.dataset.key = opts.key ?? label;
      b.type = 'button';
      if (opts.on !== undefined) b.setAttribute('aria-pressed', String(opts.on));
      if (opts.disabled) b.disabled = true;
      b.addEventListener('click', onClick);
      return b;
    };
    const row = (label: string, ...items: HTMLElement[]): HTMLElement => {
      const r = el('div', 'nbd-row');
      r.append(el('span', 'nbd-label', label), ...items);
      return r;
    };

    const paint = (): void => {
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      const f = trained ? field(net, CELLS) : null;
      for (let r = 0; r < CELLS; r++) {
        for (let c = 0; c < CELLS; c++) {
          // the network's belief, mixed into night so the dots stay readable on top
          const p = f ? f[r]![c]! : 0.5;
          const mix = (i: number) => Math.round(NIGHT[i]! * 0.45 + (GREEN[i]! * (1 - p) + LILAC[i]! * p) * 0.55);
          ctx.fillStyle = `rgb(${mix(0)},${mix(1)},${mix(2)})`;
          ctx.fillRect(c * CELL, r * CELL, CELL, CELL);
        }
      }
      const dot = (x: number, y: number, label: number, test: boolean) => {
        const px = Math.round(((x + 1) / 2) * (CELLS * CELL - 8));
        const py = Math.round(((1 - y) / 2) * (CELLS * CELL - 8));
        ctx.fillStyle = '#f8f0d8';
        ctx.fillRect(px, py, 8, 8);
        const col = label ? LILAC : GREEN;
        ctx.fillStyle = `rgb(${col[0]},${col[1]},${col[2]})`;
        ctx.fillRect(px + 1, py + 1, 6, 6);
        // a test point has a dark centre: it is judged, never learned from
        if (test) {
          ctx.fillStyle = '#101820';
          ctx.fillRect(px + 2, py + 2, 4, 4);
        }
      };
      for (const p of trainSet(level().data)) dot(p.x, p.y, p.label, false);
      for (const p of testSet(level().data)) dot(p.x, p.y, p.label, true);
    };

    const draw = (): void => {
      const lv = level();
      const focused = document.activeElement instanceof HTMLElement && root.contains(document.activeElement) ? document.activeElement.dataset.key : undefined;
      best.textContent = t('ui.arcade.best', { score: bestScore(store.game, game.id) });
      side.replaceChildren();
      foot.replaceChildren();
      if (intro) {
        canvas.hidden = true;
        side.append(el('p', 'nbd-task', t(game.intro)));
        const start = button(t('ui.arcade.start'), () => {
          intro = false;
          draw();
        }, { cls: 'nbd-primary', key: 'start' });
        foot.append(start);
        start.focus();
        return;
      }
      canvas.hidden = false;
      side.append(el('p', 'nbd-status', `${t('ui.boundary.level', { n: at + 1, of: game.levels.length })} · ${t('ui.boundary.score', { score: score() })}`));
      side.append(el('p', 'nbd-task', t(lv.task)));
      const feats = el('div', 'nbd-chips');
      for (const f of FEATURES) {
        const on = settings.features.includes(f);
        feats.append(
          button(LABEL[f], () => {
            settings = { ...settings, features: on ? settings.features.filter((x) => x !== f) : [...settings.features, f] };
            reset();
            draw();
          }, { on, key: `f-${f}` }),
        );
      }
      side.append(row(t('ui.boundary.features'), feats));
      const neurons = el('div', 'nbd-chips');
      neurons.append(
        button('−', () => {
          settings = { ...settings, neurons: Math.max(0, settings.neurons - 1) };
          reset();
          draw();
        }, { disabled: settings.neurons <= 0, key: 'minus' }),
        el('span', 'nbd-count', String(settings.neurons)),
        button('+', () => {
          settings = { ...settings, neurons: Math.min(lv.budget, settings.neurons + 1) };
          reset();
          draw();
        }, { disabled: settings.neurons >= lv.budget, key: 'plus' }),
      );
      side.append(row(t('ui.boundary.neurons', { n: settings.neurons, budget: lv.budget }), neurons));
      const acts = el('div', 'nbd-chips');
      for (const a of ACTIVATIONS) acts.append(button(a, () => ((settings = { ...settings, activation: a as Activation }), reset(), draw()), { on: settings.activation === a, key: `a-${a}` }));
      side.append(row(t('ui.boundary.activation'), acts));
      const rates = el('div', 'nbd-chips');
      for (const r of RATES) rates.append(button(String(r), () => ((settings = { ...settings, rate: r }), reset(), draw()), { on: settings.rate === r, key: `r-${r}` }));
      side.append(row(t('ui.boundary.rate'), rates));
      const ok = allowed(lv, settings);
      const result = el('p', 'nbd-loss');
      if (!ok) result.textContent = t('ui.boundary.no_feature');
      else if (!trained) result.textContent = t('ui.boundary.untrained', { target: lv.target });
      else {
        const tr = loss(net, trainSet(lv.data));
        const te = loss(net, testSet(lv.data));
        result.textContent = `${t('ui.boundary.loss', { train: tr.toFixed(3), test: te.toFixed(3), target: lv.target })} · ${t('ui.boundary.steps', { steps: net.steps })}`;
        result.classList.toggle('nbd-good', te < lv.target);
      }
      foot.append(result);
      if (lastClear) foot.append(el('p', 'nbd-cleared', t('ui.boundary.cleared', { points: lastClear.points, left: lastClear.left })));
      const actions = el('div', 'nbd-actions');
      actions.append(
        button(t('ui.boundary.train'), trainOnce, { cls: 'nbd-primary', disabled: !ok, key: 'train' }),
        button(t('ui.boundary.reset'), () => (reset(), draw())),
        button(t('ui.boundary.prev'), () => go(at - 1), { disabled: at === 0 }),
        button(t('ui.boundary.next'), () => go(at + 1), { disabled: at >= game.levels.length - 1 }),
      );
      foot.append(actions);
      paint();
      if (focused) (root.querySelector(`[data-key="${CSS.escape(focused)}"]`) as HTMLElement | null)?.focus();
    };

    const trainOnce = (): void => {
      const lv = level();
      if (!allowed(lv, settings)) return;
      net = train(net, trainSet(lv.data), STEPS);
      trained = true;
      const te = loss(net, testSet(lv.data));
      if (te < lv.target) {
        const points = levelPoints(lv, settings.neurons);
        if ((cleared.get(lv.id) ?? 0) < points) cleared.set(lv.id, points);
        lastClear = { points, left: lv.budget - settings.neurons };
        // the run's score is kept as soon as it beats the best
        store.recordArcade(game.id, score());
      } else lastClear = null;
      draw();
    };
    const go = (n: number): void => {
      at = Math.max(0, Math.min(game.levels.length - 1, n));
      settings = { ...settings, neurons: Math.min(settings.neurons, level().budget) };
      reset();
      draw();
    };

    let unback = (): void => {};
    const onKey = (e: KeyboardEvent): void => {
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
    draw();
    close.focus();
  });
}
