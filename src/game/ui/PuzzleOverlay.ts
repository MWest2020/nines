// The arcade's typed cabinets, One-liner and Reverse (DESIGN.md, Senior Metropolis, The arcade): a
// DOM overlay over the dimmed world, because typing needs a real <input> (a phone's soft keyboard,
// paste, the IME; the terminal overlay does the same). The rules are pure (core/oneliner.ts): the
// line runs on the cabinet's file tree and on its unseen twin; a pass scores and shows other ways
// to do it; a skip shows the answer. Nothing times out. The best score goes into the save.

import type { TypedGameSpec } from '../../content/types';
import type { Translate } from '../../core/i18n';
import { bestScore } from '../../core/arcade';
import { currentPuzzle, FIRST_RUN_BONUS, fileText, newTypedRun, otherWays, shortest, skipPuzzle, SHORT_BONUS, treeListing, tryLine, type LineCheck, type TypedRun, typedFinished } from '../../core/oneliner';
import type { GameStore } from '../store';
import { pushBack } from '../back';
import { followVisualViewport } from '../touch/viewport';
import { plainField } from '../terminal/ime';
import './puzzle.css';

/** runs dealt since the page loaded: with the save's seed it deals a new hand each time, also after
 *  the cabinet is closed and opened again */
let dealt = 0;

type Phase =
  | { kind: 'intro' }
  | { kind: 'puzzle'; last: { line: string; check: LineCheck } | null }
  | { kind: 'passed'; line: string; check: LineCheck; points: number; runs: number; puzzle: string }
  | { kind: 'skipped'; puzzle: string }
  | { kind: 'done'; best: boolean };

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, text?: string): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};

/** Open a typed cabinet; resolves when the player closes it (button, Escape or Android back). */
export function openPuzzle(store: GameStore, game: TypedGameSpec, t: Translate): Promise<void> {
  return new Promise((resolve) => {
    const before = document.activeElement;
    const machine = { t, packages: store.content.packages };
    let run: TypedRun | null = null;
    let phase: Phase = { kind: 'intro' };
    /** the finished run's score was kept as the best (recorded once, when the last puzzle is done) */
    let newBest = false;

    const root = el('div', 'np-overlay');
    root.dataset.game = game.id;
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-modal', 'true');
    root.setAttribute('aria-labelledby', 'np-title');
    const win = el('div', 'np-window');
    const head = el('header', 'np-head');
    const title = el('h2', 'np-title', t(game.title));
    title.id = 'np-title';
    const best = el('span', 'np-best');
    const close = el('button', 'np-close', t('ui.close'));
    close.type = 'button';
    head.append(title, best, close);
    const body = el('div', 'np-body');
    body.setAttribute('aria-live', 'polite');
    const form = el('form', 'np-inputline');
    const prompt = el('span', 'np-prompt', '$ ');
    const input = el('input', 'np-input');
    Object.assign(input, { type: 'text', autocomplete: 'off', spellcheck: false, enterKeyHint: 'go' });
    input.setAttribute('autocapitalize', 'off');
    input.setAttribute('autocorrect', 'off');
    input.setAttribute('aria-label', t('ui.puzzle.placeholder'));
    input.placeholder = t('ui.puzzle.placeholder');
    input.maxLength = 400;
    // an iPhone's curly quotes and dashes are made plain again (terminal/ime.ts)
    input.addEventListener('input', (e) => {
      if (!(e as InputEvent).isComposing) plainField(input);
    });
    input.addEventListener('compositionend', () => plainField(input));
    const runButton = el('button', 'np-run', t('ui.puzzle.run'));
    runButton.type = 'submit';
    form.append(prompt, input, runButton);
    const actions = el('div', 'np-actions');
    win.append(head, body, form, actions);
    root.append(win);
    document.body.append(root);
    const unfollow = followVisualViewport(root);

    const section = (label: string, lines: readonly string[] | null, cls = ''): HTMLElement => {
      const s = el('section', `np-section ${cls}`.trim());
      s.append(el('h3', 'np-label', label));
      if (lines) s.append(el('pre', 'np-pre', lines.join('\n')));
      return s;
    };
    const button = (label: string, onClick: () => void, cls = ''): HTMLButtonElement => {
      const b = el('button', `np-button ${cls}`.trim(), label);
      b.type = 'button';
      b.addEventListener('click', onClick);
      return b;
    };

    const draw = (): void => {
      best.textContent = t('ui.arcade.best', { score: bestScore(store.game, game.id) });
      body.replaceChildren();
      actions.replaceChildren();
      const typing = phase.kind === 'puzzle';
      form.hidden = !typing;
      if (phase.kind === 'intro' || !run) {
        body.append(el('p', 'np-text', t(game.intro)));
        const start = button(t('ui.arcade.start'), begin, 'np-primary');
        actions.append(start);
        start.focus();
        return;
      }
      if (phase.kind === 'done') {
        body.append(el('p', 'np-final', t('ui.arcade.final', { score: run.score })));
        body.append(el('p', 'np-text', t('ui.puzzle.solved', { solved: run.solved, of: run.puzzles.length })));
        if (phase.best) body.append(el('p', 'np-good', t('ui.arcade.new_best')));
        body.append(el('p', 'np-text np-dim', t('ui.puzzle.outro')));
        const again = button(t('ui.arcade.again'), begin, 'np-primary');
        actions.append(again);
        again.focus();
        return;
      }
      const shownId = phase.kind === 'puzzle' ? run.puzzles[run.at] : phase.puzzle;
      const puzzle = game.puzzles.find((p) => p.id === shownId);
      if (!puzzle) return;
      root.dataset.puzzle = puzzle.id;
      const n = phase.kind === 'puzzle' ? run.at + 1 : run.at;
      body.append(el('p', 'np-status', t('ui.puzzle.status', { n, of: run.puzzles.length, score: run.score })));
      // the puzzle: a task in words and the files (One-liner), or an input and the output wanted (Reverse)
      if (game.mode === 'oneliner') {
        if (puzzle.task) {
          const task = section(t('ui.puzzle.task'), null, 'np-task');
          task.append(el('p', 'np-text', t(puzzle.task)));
          body.append(task);
        }
        body.append(section(t('ui.puzzle.files'), treeListing(game), 'np-files'));
      } else {
        body.append(el('p', 'np-text', puzzle.task ? t(puzzle.task) : t('ui.puzzle.reverse_task')));
        for (const f of puzzle.show ?? []) body.append(section(t('ui.puzzle.input', { file: f }), fileText(game, f), 'np-input-file'));
        body.append(section(t('ui.puzzle.expected'), puzzle.expect.replace(/\n$/, '').split('\n'), 'np-expected'));
      }
      const shown = phase.kind === 'puzzle' ? phase.last : phase.kind === 'passed' ? { line: phase.line, check: phase.check } : null;
      if (shown) {
        const out = section(t('ui.puzzle.output'), shown.check.out.length > 0 ? shown.check.out : [t('ui.puzzle.no_output')], 'np-output');
        out.querySelector('pre')!.prepend(el('span', 'np-echo', `$ ${shown.line}\n`));
        if (shown.check.cut) out.append(el('p', 'np-dim', t('ui.puzzle.cut')));
        body.append(out);
      }
      if (phase.kind === 'puzzle') {
        if (phase.last) body.append(el('p', 'np-bad', t(phase.last.check.verdict === 'twin' ? 'ui.puzzle.twin' : 'ui.puzzle.differs')));
        actions.append(button(t('ui.puzzle.skip'), skip));
        return;
      }
      if (phase.kind === 'passed') {
        const parts = [t('ui.puzzle.pass', { points: phase.points })];
        if (phase.runs <= 1) parts.push(t('ui.puzzle.bonus_first', { points: FIRST_RUN_BONUS }));
        if (phase.line.length <= shortest(puzzle)) parts.push(t('ui.puzzle.bonus_short', { points: SHORT_BONUS }));
        body.append(el('p', 'np-good', parts.join(' · ')));
        const others = otherWays(puzzle, phase.line);
        if (others.length > 0) body.append(section(t('ui.puzzle.other_ways'), others, 'np-others'));
      } else {
        body.append(section(t('ui.puzzle.skipped'), [puzzle.answer, ...(puzzle.also ?? [])].slice(0, 3), 'np-others'));
      }
      const next = button(t(typedFinished(run) ? 'ui.arcade.finish' : 'ui.arcade.next'), advance, 'np-primary');
      actions.append(next);
      next.focus();
    };

    const focusInput = (): void => {
      input.value = '';
      input.focus();
    };
    const begin = (): void => {
      const g = store.game;
      dealt++;
      newBest = false;
      run = newTypedRun(game, `${g.seed}/${g.ticks}/${dealt}`);
      phase = { kind: 'puzzle', last: null };
      draw();
      focusInput();
    };
    const submit = (): void => {
      if (!run || phase.kind !== 'puzzle') return;
      const line = input.value;
      const puzzle = currentPuzzle(game, run);
      if (!puzzle || line.trim() === '') return;
      const before = run;
      const r = tryLine(game, run, line, machine);
      run = r.run;
      if (typedFinished(run)) newBest = store.recordArcade(game.id, run.score);
      if (r.check.verdict === 'pass') phase = { kind: 'passed', line: line.trim(), check: r.check, points: r.points, runs: before.runs + 1, puzzle: puzzle.id };
      else phase = { kind: 'puzzle', last: { line: line.trim(), check: r.check } };
      draw();
      if (phase.kind === 'puzzle') {
        // keep the line to edit: the player fixes it rather than types it again
        input.value = line;
        input.focus();
      }
      body.lastElementChild?.scrollIntoView({ block: 'end' });
    };
    const skip = (): void => {
      if (!run || phase.kind !== 'puzzle') return;
      const id = run.puzzles[run.at]!;
      run = skipPuzzle(run);
      // the score is kept as soon as the run ends, also when the player closes before Score
      if (typedFinished(run)) newBest = store.recordArcade(game.id, run.score);
      phase = { kind: 'skipped', puzzle: id };
      draw();
      body.lastElementChild?.scrollIntoView({ block: 'end' });
    };
    const advance = (): void => {
      if (!run) return;
      if (typedFinished(run)) phase = { kind: 'done', best: newBest };
      else {
        phase = { kind: 'puzzle', last: null };
        draw();
        body.scrollTop = 0;
        focusInput();
        return;
      }
      draw();
    };

    let unback = (): void => {};
    const onKey = (e: KeyboardEvent): void => {
      // keys typed here are ours: the world and the HUD never see them
      e.stopPropagation();
      if (e.key === 'Escape') {
        e.preventDefault();
        done();
      }
    };
    const done = (): void => {
      unback();
      unfollow();
      window.removeEventListener('keydown', onKey, true);
      root.remove();
      if (before instanceof HTMLElement && before.isConnected) before.focus();
      resolve();
    };
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      submit();
    });
    close.addEventListener('click', done);
    window.addEventListener('keydown', onKey, true);
    unback = pushBack(done);
    draw();
  });
}
