// "Saved games" (release flag saveSlots, SAVE_SLOTS in src/core/flags.ts; DESIGN.md, Saved games): the three
// slots of src/core/slots.ts and the backups the game keeps, in a window over the dimmed world like Transfer
// progress. Continue a slot, start a new game in an empty one, rename, delete (after a confirmation, never
// the slot being played), transfer one slot, and restore a backup into a slot of the player's choice (after
// a confirmation; what the slot held is kept as a backup first). Continuing another slot, a new game and a
// restore save the running game first and restart the page with the chosen slot.
//
// Keys as in the game's menu: the arrows move between the buttons, Enter (or Space) picks, Escape goes back
// (Android's back button too); a tap or a click works the same.

import type { Translate } from '../../core/i18n';
import { type GameState, newGame } from '../../core/save';
import { type BackupView, type SaveBook, type SlotId, type SlotResult, type SlotView, NAME_MAX } from '../../core/slots';
import { summarize } from '../../core/transfer';
import { pushBack } from '../back';
import type { GameStore } from '../store';
import type { TransferTarget } from './TransferOverlay';
import './saves.css';

type View = 'list' | 'confirm' | 'pick' | 'rename';

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, text?: string): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};

const btn = (cls: string, text: string, onClick: () => void): HTMLButtonElement => {
  const b = el('button', `nsv-btn ${cls}`, text);
  b.type = 'button';
  b.addEventListener('click', onClick);
  return b;
};

/** Why a step was refused, as its locale key (literal, so the guards see every key). */
const ERR: Record<string, string> = {
  storage: 'ui.saves.err_storage',
  newer: 'ui.saves.err_newer',
  unreadable: 'ui.saves.err_unreadable',
  playing: 'ui.saves.playing_note',
  empty: 'ui.saves.err_storage',
};

/**
 * Show the saved games; resolves when the player closes the screen: with a slot to open Transfer progress on
 * (the caller opens it), or null. Continue, New game and Restore reload the page instead.
 */
export function openSaves(store: GameStore, t: Translate, book: SaveBook): Promise<TransferTarget | null> {
  return new Promise((resolve) => {
    const before = document.activeElement;
    const locale = store.game.locale;
    const when = new Intl.DateTimeFormat(locale === 'nl' ? 'nl-NL' : 'en-GB', { dateStyle: 'medium', timeStyle: 'short' });

    const root = el('div', 'nsv-saves');
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-modal', 'true');
    root.setAttribute('aria-labelledby', 'nsv-title');
    const win = el('div', 'nsv-window');
    const head = el('header', 'nsv-head');
    const title = el('h2', 'nsv-title', t('ui.saves.title'));
    title.id = 'nsv-title';
    const close = btn('nsv-close', t('ui.close'), () => done(null));
    head.append(title, close);
    const body = el('div', 'nsv-body');
    const keys = el('p', 'nsv-keys', t('ui.saves.keys'));
    win.append(head, body, keys);
    root.append(win);

    let current: View = 'list';
    let unback: () => void = () => undefined;

    const nameOf = (id: SlotId, name: string): string => name || t('ui.saves.slot', { n: id });
    const townOf = (game: GameState): string => {
      const town = store.content.roadmap.towns.find((x) => x.id === game.lastTown);
      return town ? t(town.title) : game.lastTown;
    };
    const describe = (game: GameState): string => {
      const s = summarize(game);
      return t('ui.saves.summary', { town: townOf(game), xp: s.xp, quests: s.questsDone });
    };
    const playedLine = (played: number): string => (played > 0 ? t('ui.saves.played', { when: when.format(new Date(played)) }) : t('ui.saves.played_unknown'));

    /** Show a view and put the focus on its first button (or field). */
    function show(view: View, nodes: Node[], focus?: HTMLElement): void {
      current = view;
      body.replaceChildren(...nodes);
      body.scrollTop = 0;
      (focus ?? body.querySelector<HTMLElement>('button, input') ?? close).focus();
    }

    function say(msg: HTMLElement, text: string, bad = false): void {
      msg.textContent = text;
      msg.classList.toggle('bad', bad);
    }

    const refusal = (r: SlotResult): string => (r.ok ? '' : t(ERR[r.reason] ?? 'ui.saves.err_storage'));

    /** Save the running game, then restart with the slot the book now says plays. */
    function restart(): void {
      store.save();
      location.reload();
    }

    // ---- the list: three slots, then the backups

    function list(message = '', bad = false): void {
      const nodes: Node[] = [];
      const msg = el('p', 'nsv-msg');
      msg.setAttribute('aria-live', 'polite');
      if (message) say(msg, message, bad);
      nodes.push(msg);
      for (const s of book.list()) nodes.push(slotCard(s, msg));
      nodes.push(el('h3', 'nsv-sub', t('ui.saves.backups')));
      const backups = book.backups();
      if (backups.length === 0) nodes.push(el('p', 'nsv-hint', t('ui.saves.backups_none')));
      else {
        nodes.push(el('p', 'nsv-hint', t('ui.saves.backups_intro')));
        for (const b of backups) nodes.push(backupCard(b));
      }
      show('list', nodes);
    }

    function slotCard(s: SlotView, msg: HTMLElement): HTMLElement {
      const card = el('section', `nsv-slot nsv-${s.state}${s.playing ? ' nsv-playing' : ''}`);
      card.dataset['slot'] = s.id;
      const top = el('div', 'nsv-slot-head');
      top.append(el('span', 'nsv-num', s.id), el('span', 'nsv-name', s.state === 'empty' ? t('ui.saves.slot', { n: s.id }) : nameOf(s.id, s.name)));
      if (s.playing) top.append(el('span', 'nsv-tag', t('ui.saves.playing')));
      card.append(top);
      const row = el('div', 'nsv-row');
      const name = nameOf(s.id, s.name);
      if (s.state === 'ok' && s.game) {
        const game = s.game;
        card.append(el('p', 'nsv-line', describe(game)), el('p', 'nsv-line nsv-dim', playedLine(s.played)));
        row.append(
          btn('nsv-continue nsv-main', t('ui.saves.continue'), () => {
            if (s.playing) return done(null);
            const r = book.activate(s.id);
            if (r.ok) restart();
            else say(msg, refusal(r), true);
          }),
          btn('nsv-rename', t('ui.saves.rename'), () => rename(s)),
          btn('nsv-transfer', t('ui.saves.transfer'), () => done(s.playing ? playingTarget() : slotTarget(s.id, name, game))),
        );
        if (!s.playing) row.append(btn('nsv-delete', t('ui.saves.delete'), () => confirmDelete(s)));
      } else if (s.state === 'empty') {
        card.append(el('p', 'nsv-line nsv-dim', t('ui.saves.empty')));
        row.append(
          btn('nsv-new nsv-main', t('ui.saves.new'), () => confirmNew(s)),
          btn('nsv-transfer', t('ui.saves.transfer'), () => done(slotTarget(s.id, name, null))),
        );
      } else if (s.state === 'unreadable') {
        card.append(el('p', 'nsv-line nsv-bad', t('ui.saves.unreadable')));
        if (!s.playing) row.append(btn('nsv-delete', t('ui.saves.delete'), () => confirmDelete(s)));
      } else {
        card.append(el('p', 'nsv-line nsv-bad', t('ui.saves.newer')));
      }
      if (s.playing && s.state === 'ok') card.append(el('p', 'nsv-line nsv-dim nsv-note', t('ui.saves.playing_note')));
      if (row.childElementCount > 0) card.append(row);
      return card;
    }

    function backupCard(b: BackupView): HTMLElement {
      const card = el('section', `nsv-backup nsv-${b.state}`);
      card.dataset['backup'] = b.key;
      const label = b.kind === 'before-import' ? t('ui.saves.backup_import', { n: b.n }) : t('ui.saves.backup_unreadable', { n: b.n });
      card.append(el('div', 'nsv-slot-head', label));
      if (b.state === 'ok' && b.game) {
        card.append(el('p', 'nsv-line', describe(b.game)));
        const row = el('div', 'nsv-row');
        row.append(btn('nsv-restore', t('ui.saves.restore'), () => pick(b)));
        card.append(row);
      } else card.append(el('p', 'nsv-line nsv-dim', b.state === 'newer' ? t('ui.saves.backup_newer') : t('ui.saves.backup_cannot', { size: b.size })));
      return card;
    }

    /** Transfer progress on the slot being played: the ordinary one. */
    const playingTarget = (): TransferTarget => ({
      get game() {
        return store.game;
      },
      save: () => store.save(),
      replace: (g) => store.slot.replace(g),
    });

    /** Transfer progress on another slot: its game is sent (an empty slot's is a new game), an import goes into
     *  it (and it plays next). */
    function slotTarget(id: SlotId, name: string, game: GameState | null): TransferTarget {
      return {
        game: game ?? newGame(locale),
        save: () => store.save(),
        replace: (g) => book.importInto(id, g),
        title: name,
      };
    }

    // ---- confirmations, the slot picker, renaming

    function confirm(text: string[], yes: () => SlotResult | void): void {
      const msg = el('p', 'nsv-msg');
      msg.setAttribute('aria-live', 'polite');
      const row = el('div', 'nsv-row');
      const no = btn('nsv-cancel', t('ui.saves.cancel'), () => list());
      row.append(
        btn('nsv-yes nsv-main', t('ui.saves.yes'), () => {
          const r = yes();
          if (r && !r.ok) say(msg, refusal(r), true);
        }),
        no,
      );
      show('confirm', [...text.map((x, i) => el('p', i === 0 ? 'nsv-ask' : 'nsv-warn', x)), row, msg], no);
    }

    function confirmDelete(s: SlotView): void {
      confirm([t('ui.saves.confirm_delete', { name: nameOf(s.id, s.name) })], () => {
        const r = book.remove(s.id);
        if (r.ok) list();
        return r;
      });
    }

    function confirmNew(s: SlotView): void {
      confirm([t('ui.saves.confirm_new', { name: nameOf(s.id, s.name) })], () => {
        // the running game is written first; then the empty slot plays from the restart
        store.save();
        const r = book.activate(s.id);
        if (r.ok) restart();
        return r;
      });
    }

    function pick(b: BackupView): void {
      const nodes: Node[] = [el('p', 'nsv-ask', t('ui.saves.restore_pick'))];
      for (const s of book.list()) {
        const name = nameOf(s.id, s.name);
        const what = s.state === 'ok' && s.game ? describe(s.game) : s.state === 'empty' ? t('ui.saves.empty') : t(s.state === 'newer' ? 'ui.saves.newer' : 'ui.saves.unreadable');
        const b2 = btn('nsv-into', `${t('ui.saves.restore_into', { name })} · ${what}`, () => confirmRestore(b, s));
        b2.dataset['slot'] = s.id;
        if (s.state === 'newer') b2.disabled = true;
        nodes.push(b2);
      }
      const row = el('div', 'nsv-row');
      row.append(btn('nsv-cancel', t('ui.saves.back'), () => list()));
      nodes.push(row);
      show('pick', nodes);
    }

    function confirmRestore(b: BackupView, s: SlotView): void {
      const name = nameOf(s.id, s.name);
      const text = [t('ui.saves.confirm_restore', { name })];
      if (s.state !== 'empty') text.push(t('ui.saves.confirm_restore_full', { name }));
      confirm(text, () => {
        // the running game is written first, so the copy kept of its slot is its newest state
        store.save();
        const r = book.restore(b.key, s.id);
        if (r.ok) location.reload();
        return r;
      });
    }

    function rename(s: SlotView): void {
      const form = el('form', 'nsv-form');
      const label = el('label', 'nsv-label', t('ui.saves.name_label', { name: nameOf(s.id, s.name) }));
      const input = el('input', 'nsv-input');
      input.type = 'text';
      input.maxLength = NAME_MAX;
      input.value = s.name;
      input.autocomplete = 'off';
      input.spellcheck = false;
      input.id = 'nsv-name-input';
      label.htmlFor = input.id;
      const msg = el('p', 'nsv-msg');
      msg.setAttribute('aria-live', 'polite');
      const row = el('div', 'nsv-row');
      const save = el('button', 'nsv-btn nsv-main nsv-save', t('ui.saves.name_save'));
      save.type = 'submit';
      row.append(save, btn('nsv-cancel', t('ui.saves.cancel'), () => list()));
      form.append(label, input, row, msg);
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const r = book.rename(s.id, input.value);
        if (r.ok) list();
        else say(msg, refusal(r), true);
      });
      show('rename', [form], input);
      input.select();
    }

    // ---- keys and closing

    /** The arrows move the focus through the view's buttons in reading order, as in the game's menu. */
    function move(d: 1 | -1): void {
      const all = [close, ...body.querySelectorAll<HTMLElement>('button:not([disabled]), input')];
      const at = all.indexOf(document.activeElement as HTMLElement);
      const next = all[(at + d + all.length) % all.length];
      next?.focus();
      next?.scrollIntoView({ block: 'nearest' });
    }

    const onKey = (e: KeyboardEvent): void => {
      // keys typed here are ours: the world and the HUD never see them (typing in the name field still works)
      e.stopPropagation();
      const typing = e.target instanceof HTMLInputElement;
      if (e.key === 'Escape') {
        e.preventDefault();
        back();
      } else if (e.key === 'ArrowDown' || (e.key === 'ArrowRight' && !typing)) {
        e.preventDefault();
        move(1);
      } else if (e.key === 'ArrowUp' || (e.key === 'ArrowLeft' && !typing)) {
        e.preventDefault();
        move(-1);
      }
    };

    function back(): void {
      if (current === 'list') done(null);
      else list();
    }

    function done(next: TransferTarget | null): void {
      unback();
      window.removeEventListener('keydown', onKey, true);
      root.remove();
      if (before instanceof HTMLElement && before.isConnected) before.focus();
      resolve(next);
    }

    window.addEventListener('keydown', onKey, true);
    unback = pushBack(back);
    document.body.append(root);
    list();
  });
}
