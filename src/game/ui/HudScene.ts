// The HUD (DESIGN.md, World): money and the current quest along the top, a menu button and a
// Career Trail button, short toasts for money and rewards, and the dialogue box. It runs over
// the world the whole time and redraws from the store. The bar has its own band above the view
// (theme.ts BAND), so it never covers a row of the map; this scene draws on the whole canvas.

import Phaser from 'phaser';
import { questKey } from '../../content/types';
import { anyBadge } from '../../core/badges';
import { karmaTier } from '../../core/karma';
import { hasUnlock, PAYWALL_ENABLED } from '../../core/paywall';
import { VERSION_LABEL } from '../../core/version';
import { LONG_PRESS_MS, setTester, TEST_ROUTE_BUILD, testerEntries, testerOn, testerPage } from '../../core/tester';
import { openBattle } from '../battle/open';
import { openQuestTerminal } from '../terminal/wire';
import { persistentStorage } from '../storage';
import { TESTER_TRAVEL } from '../world/events';
import type { Change } from '../store';
import { DialogueBox, type Page } from './DialogueBox';
import { ellipsize, measure } from './font';
import type { GameUi } from './install';
import { getGameApi } from '../api';
import { pixelText } from './pixelfont';
import { PAD_EVENTS } from '../touch/pad';
import { controlsSetting, cycleControlsSetting } from '../touch/settings';
import { phoneTerminal, rotateTip, toggleRotateTip } from '../terminal/device';
import { MENTOR_HINTS, MENU_GROUPS, NEW_GAME_INTRO, SAVE_SLOTS } from '../../core/flags';
import { appCodeEntry, inApp } from '../paygate';
import { cycleMentor, MENTOR_MENU, mentorSetting } from '../hints/setting';
import { BAND, C, CANVAS, dimmer, hex, panel, VIEW } from './theme';
import { type Button, button, freshKeys, keyboardNav, navigate } from './widgets';
import { backFrom, flatRows, groupedRows, type MenuContext, type MenuPage, type MenuRow } from './menu';

/** The new-game intro's module (src/game/intro/), only in a build with the release flag newGameIntro: decided
 *  at the top level, so the bundler leaves the import out of every other build (as terminal/wire.ts does). */
const loadIntro = NEW_GAME_INTRO ? () => import('../intro/intro') : null;

/** the bar fills the band; its last row is a slate rule */
const BAR_H = BAND - 1;
const ICON = { w: 14, h: 12 } as const;

export class HudScene extends Phaser.Scene {
  private ui!: GameUi;
  dialogue!: DialogueBox;
  private money!: Phaser.GameObjects.BitmapText;
  /** AI tokens, next to the money */
  private tokens!: Phaser.GameObjects.BitmapText;
  private quest!: Phaser.GameObjects.BitmapText;
  private toasts: Phaser.GameObjects.Container[] = [];
  /** karma at the last redraw: a change is toasted with the meter's name */
  private karma = 0;
  private menu: { layer: Phaser.GameObjects.Container; buttons: Button[]; focus: number; page: MenuPage; release: () => void } | null = null;

  constructor() {
    super({ key: 'hud', active: true });
  }

  create(): void {
    this.ui = getGameApi(this) as GameUi;
    const g = this.add.graphics();
    g.fillStyle(hex(C.ink), 0.85).fillRect(0, 0, VIEW.width, BAR_H);
    g.fillStyle(hex(C.slate), 1).fillRect(0, BAR_H, VIEW.width, 1);
    this.money = pixelText(this, 3, 1, '', C.gold);
    this.tokens = pixelText(this, 30, 1, '', C.lilac);
    this.quest = pixelText(this, 46, 1, '', C.paper);
    this.icon(VIEW.width - 2 * ICON.w - 2, (ig, x) => {
      // the menu: three bars
      for (let i = 0; i < 3; i++) ig.fillRect(x + 3, 3 + i * 3, 8, 1);
    }, () => this.toggleMenu());
    this.icon(VIEW.width - ICON.w - 1, (ig, x) => {
      // the Career Trail: a milestone stone on a path
      ig.fillRect(x + 1, 6, 12, 1);
      ig.fillPoints([{ x: x + 7, y: 2 }, { x: x + 11, y: 6 }, { x: x + 7, y: 10 }, { x: x + 3, y: 6 }], true);
    }, () => !this.ui.isBusy() && void this.ui.openTrail());
    this.dialogue = new DialogueBox(this);
    const kb = this.input.keyboard;
    kb?.on(
      'keydown',
      freshKeys((e: KeyboardEvent) => {
        if (this.dialogue.open && (e.code === 'Enter' || e.code === 'Space')) {
          e.preventDefault();
          this.dialogue.advance();
        }
      }),
    );
    // the on-screen use button advances the dialogue like Enter
    const onPadUse = () => {
      if (this.dialogue.open) this.dialogue.advance();
    };
    this.game.events.on(PAD_EVENTS.use, onPadUse);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => this.game.events.off(PAD_EVENTS.use, onPadUse));
    this.karma = this.ui.store.game.karma;
    const off = this.ui.store.subscribe((_g, change) => this.onChange(change));
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, off);
    this.refresh();
  }

  showPages(pages: readonly Page[]): Promise<void> {
    return this.dialogue.show(pages);
  }

  /**
   * A dialogue choice (src/core/talk.ts): a panel like the menu with one button per answer, for
   * keys, the D-pad, a tap or a click. Resolves with the index picked; back picks the last one
   * (content puts the walk-away answer last).
   */
  choose(labels: readonly string[]): Promise<number> {
    return new Promise((resolve) => {
      const t = this.ui.t;
      const w = 200;
      const x = (VIEW.width - w) / 2;
      const h = 20 + labels.length * 16;
      const y = Math.round((CANVAS.height - h) / 2);
      const objects: Phaser.GameObjects.GameObject[] = [dimmer(this, 0.5, CANVAS.height), panel(this, x, y, w, h, 13), pixelText(this, x + 6, y + 2, t('ui.choice.title'), C.paper)];
      let focus = 0;
      let done = false;
      const pick = (i: number) => {
        if (done) return;
        done = true;
        offKeys();
        layer.destroy(true);
        resolve(i);
      };
      const buttons = labels.map((label, i) => {
        const b = button(this, x + 8, y + 18 + i * 16, ellipsize(label, w - 28), () => pick(i), { w: w - 16 });
        objects.push(...b.objects);
        return b;
      });
      const layer = this.add.container(0, 0, objects).setDepth(40);
      const show = (i: number) => {
        if (i < 0) return;
        focus = i;
        buttons.forEach((b, j) => b.setFocus(j === i));
      };
      const offKeys = keyboardNav(this, {
        move: (d) => show(navigate(buttons, focus, d)),
        press: () => buttons[focus]?.activate(),
        back: () => pick(labels.length - 1),
      });
      show(0);
    });
  }

  private icon(x: number, paint: (g: Phaser.GameObjects.Graphics, x: number) => void, onPress: () => void): void {
    const g = this.add.graphics();
    g.fillStyle(hex(C.paper), 1);
    paint(g, x);
    this.add.zone(x, 0, ICON.w, ICON.h).setOrigin(0).setInteractive({ useHandCursor: true }).on('pointerdown', onPress);
  }

  private refresh(): void {
    const { store, t } = this.ui;
    this.money.setText(t('ui.money', { amount: store.game.money }));
    this.tokens.setText(t('ui.hud.tokens', { n: store.game.tokens }));
    this.tokens.setX(3 + measure(this.money.text) + 6);
    const q = store.currentQuest();
    const label = q ? t(questKey(q, 'title')) : t('ui.hud.no_quest');
    const qx = Math.max(46, this.tokens.x + measure(this.tokens.text) + 8);
    this.quest.setText(ellipsize(label, VIEW.width - qx - 2 * ICON.w - 6));
    this.quest.setAlpha(q ? 1 : 0.6);
    this.quest.setX(qx);
  }

  private onChange(change: Change): void {
    const { store, t } = this.ui;
    this.refresh();
    const k = store.game.karma;
    if (k !== this.karma) {
      const delta = k - this.karma;
      this.karma = k;
      this.toast(t('ui.toast.karma', { delta: delta > 0 ? `+${delta}` : String(delta), tier: t(`ui.karma.tier.${karmaTier(k)}`) }), delta > 0 ? C.leaf : C.orange);
    }
    if (change.kind === 'reward') {
      const r = change.reward;
      const branch = store.content.roadmap.branches.find((b) => b.id === r.branch);
      this.toast(t('ui.toast.reward', { money: r.money, xp: r.xp, branch: branch ? t(branch.title) : r.branch }), C.gold);
      if (r.income > 0) this.toast(t('ui.toast.income', { amount: r.income }), C.leaf);
      const piece = r.drip ? store.content.wardrobe.pieces.find((p) => p.id === r.drip) : undefined;
      if (piece) this.toast(t('ui.toast.drip', { item: t(piece.title) }), C.lilac);
      // a won exam's badge, the local boss's title (DESIGN.md, Badges, certificates and the library)
      const badge = r.badge ? anyBadge(store.content, r.badge) : undefined;
      if (badge) this.toast(t('ui.toast.badge', { title: t(badge.title) }), C.gold);
      const cert = r.cert ? store.content.certificates.certificates.find((c) => c.id === r.cert) : undefined;
      if (cert) this.toast(t('ui.toast.cert', { title: cert.name }), C.gold);
      const title = r.title ? store.content.badges.titles.find((x) => x.id === r.title) : undefined;
      if (title) this.toast(t('ui.toast.title', { title: t(title.title) }), C.gold);
      // a won company interview: hired (DESIGN.md, Senior Metropolis)
      const company = r.job ? store.content.companies.companies.find((c) => c.id === r.job) : undefined;
      if (company) this.toast(t('ui.toast.hired', { title: t(company.title), company: t(company.name) }), C.gold);
    } else if (change.kind === 'money') {
      this.toast(change.delta < 0 ? t('ui.toast.money_lost', { amount: -change.delta }) : t('ui.toast.money_gained', { amount: change.delta }), change.delta < 0 ? C.orange : C.gold);
    } else if (change.kind === 'purchase') {
      const item = store.content.shop.items.find((i) => i.id === change.item);
      if (item?.consumable) this.toast(t('ui.toast.tokens', { n: item.effects.tokens ?? 0 }), C.lilac);
      else this.toast(t('ui.toast.bought', { item: item ? t(item.title) : change.item }), C.leaf);
    } else if (change.kind === 'study') {
      const badge = store.content.badges.badges.find((c) => c.id === change.badge);
      if (badge) this.toast(t('ui.toast.studied', { title: t(badge.title) }), C.leaf);
    } else if (change.kind === 'taxi') {
      if (change.fare > 0) this.toast(t('ui.toast.money_lost', { amount: change.fare }), C.orange);
    } else if (change.kind === 'caught') {
      this.toast(t(change.arrested ? 'ui.toast.arrested' : 'ui.toast.caught', { amount: change.fine }), C.orange);
    } else if (change.kind === 'contractor') {
      this.toast(t(change.on ? 'ui.toast.contractor_on' : 'ui.toast.contractor_off'), change.on ? C.orange : C.leaf);
    } else if (change.kind === 'path') {
      const path = store.content.roadmap.paths.find((p) => p.id === change.path);
      this.toast(t('ui.toast.path', { path: path ? t(path.title) : change.path }), C.gold);
      if (change.fee > 0) this.toast(t('ui.toast.money_lost', { amount: change.fee }), C.orange);
    } else if (change.kind === 'locale' && this.menu) {
      const { focus, page } = this.menu;
      this.closeMenu();
      this.openMenu(focus, page);
    }
  }

  /** A line under the bar that fades after a few seconds; at most three at a time. */
  toast(text: string, color: string = C.paper): void {
    const label = ellipsize(text, VIEW.width - 16);
    const w = measure(label) + 8;
    const bg = this.add.rectangle(0, 0, w, 11, hex(C.ink), 0.9).setOrigin(0);
    const c = this.add.container(4, 0, [bg, pixelText(this, 4, 0, label, color)]).setDepth(25);
    this.toasts.push(c);
    if (this.toasts.length > 3) this.toasts.shift()?.destroy();
    this.toasts.forEach((tc, i) => tc.setY(BAR_H + 3 + i * 12));
    this.tweens.add({
      targets: c,
      alpha: 0,
      delay: 2600,
      duration: 400,
      onComplete: () => {
        this.toasts = this.toasts.filter((x) => x !== c);
        c.destroy();
      },
    });
  }

  // ---- the menu (src/game/ui/menu.ts): one list, or with the release flag menuGroups three short pages

  /** The menu button, in the bar or among the touch controls. */
  toggleMenu(): void {
    if (this.menu) this.closeMenu();
    else if (!this.ui.isBusy()) this.openMenu(0);
  }

  /** What decides the menu's rows on this build and device (src/game/ui/menu.ts). */
  private menuContext(): MenuContext {
    const game = this.ui.store.game;
    return {
      intro: NEW_GAME_INTRO,
      phone: phoneTerminal(),
      mentor: MENTOR_HINTS && !inApp(),
      saveSlots: SAVE_SLOTS,
      paywall: PAYWALL_ENABLED,
      supporter: game.earlyPlayer || hasUnlock(game),
      code: appCodeEntry(inApp()) !== null,
      tester: this.testerIsOn(),
    };
  }

  /** One row's label and what it does. */
  private menuItem(row: MenuRow, page: MenuPage): [string, () => void] {
    const { store, t } = this.ui;
    const nl = store.game.locale === 'nl' ? 'nl' : 'en';
    switch (row) {
      case 'continue':
        return [(MENU_GROUPS ? t('ui.menu_groups.continue') : ''), () => this.closeMenu()];
      case 'trail':
        return [t('ui.roadmap.title'), () => this.fromMenu(() => this.ui.openTrail())];
      // DESIGN.md, Certificates and the library: the earned seals, the rest as silhouettes
      case 'badges':
        return [t('ui.badges.title'), () => this.fromMenu(() => this.ui.openBadges())];
      case 'wardrobe':
        return [t('ui.wardrobe.title'), () => this.fromMenu(() => this.ui.openWardrobe())];
      // the new-game intro again (release flag newGameIntro; src/game/intro/intro.ts): Tilde's board, the
      // bedroom, the talk downstairs. Only a build with the flag has this row and the module behind it
      case 'intro':
        return NEW_GAME_INTRO ? [t('intro.menu'), () => this.fromMenu(() => this.replayIntro())] : ['', () => undefined];
      case 'language':
        return [t('ui.menu.option', { label: t('ui.language'), value: t(`ui.locale.${store.game.locale}`) }), () => this.ui.setLocale(store.game.locale === 'nl' ? 'en' : 'nl')];
      case 'controls':
        return [t('ui.menu.option', { label: t('ui.controls'), value: t(`ui.controls.${controlsSetting()}`) }), () => this.refreshMenu(cycleControlsSetting)];
      // the terminal on a phone (release flag mobileTerminal): "Rotate your phone" asks once per device; Ask
      // shows it once more, Off never (src/game/terminal/device.ts)
      case 'rotate':
        return [t('ui.menu.option', { label: t('ui.rotate_tip'), value: t(`ui.rotate_tip.${rotateTip()}`) }), () => this.refreshMenu(toggleRotateTip)];
      // the mentor hint (release flag mentorHints; src/game/hints/setting.ts): on, off, or ask me first
      // (each flagged row behind its build-time constant, as before, so a build without the flag carries none of
      // it: tools/check-dist.mjs; with saveSlots or newGameIntro off again, their texts leave the build too)
      case 'mentor':
        return MENTOR_HINTS ? [t('ui.menu.option', { label: MENTOR_MENU[nl].label, value: MENTOR_MENU[nl][mentorSetting()] }), () => this.refreshMenu(cycleMentor)] : ['', () => undefined];
      // the keys and the touch buttons: A = Enter or Space, B = Escape or Backspace
      case 'keys':
        return [t('ui.menu.keys'), () => this.fromMenu(() => this.ui.showDialogue([{ speaker: 'ui.keys.title', text: 'ui.keys.text' }]))];
      // DESIGN.md, Independent contractor: skip procedures, earn more, pay for damage
      case 'work':
        return [t('ui.menu.option', { label: t('ui.work'), value: t(store.game.contractor ? 'ui.work.contractor' : 'ui.work.employee') }), () => this.refreshMenu(() => this.ui.setContractor(!store.game.contractor))];
      case 'credits':
        return [t('ui.credits.title'), () => this.fromMenu(() => this.ui.openCredits())];
      case 'licenses':
        return [t('ui.licenses.title'), () => this.fromMenu(() => this.ui.openDoc('licenses'))];
      case 'privacy':
        return [t('ui.privacy.title'), () => this.fromMenu(() => this.ui.openDoc('privacy'))];
      // the saved games (release flag saveSlots; ARCHITECTURE.md, Saves, Saved games): only a build with the flag
      case 'saves':
        return SAVE_SLOTS ? [t('ui.saves.title'), () => this.fromMenu(() => this.ui.openSaves())] : ['', () => undefined];
      // ARCHITECTURE.md, Saves, Moving progress: a file, QR codes or text; no server
      case 'transfer':
        return [t('ui.transfer.title'), () => this.fromMenu(() => this.ui.openTransfer())];
      // the supporter unlock (core/paywall.ts): only while the gate is on
      case 'supporter':
        return PAYWALL_ENABLED ? [t('ui.paygate.title'), () => this.fromMenu(() => this.ui.openPaygate())] : ['', () => undefined];
      // a code the player already has, in an app (release flag baziboCode; game/paygate.ts appCodeEntry)
      case 'code':
        return [t('ui.paygate.have_code'), () => this.fromMenu(() => this.ui.openCodeEntry())];
      // the hidden test route (src/core/tester.ts, docs/how-to/test-route.md): only while it is on
      case 'tester':
        return [t('ui.tester.title'), () => this.fromMenu(() => this.openTester(0))];
      // the grouped menu (release flag menuGroups): a group opens its page; Back goes one page up. Its texts are
      // behind MENU_GROUPS, so a build without the flag carries none of their keys (tools/check-dist.mjs)
      case 'settings':
        return [(MENU_GROUPS ? t('ui.menu_groups.settings') : ''), () => this.openMenuPage('settings', 0)];
      case 'help':
        return [(MENU_GROUPS ? t('ui.menu_groups.help') : ''), () => this.openMenuPage('help', 0)];
      case 'back':
        return [`‹ ${(MENU_GROUPS ? t('ui.menu_groups.back') : '')}`, () => this.menuBack(page)];
      case 'close':
        return [t('ui.close'), () => this.closeMenu()];
    }
  }

  /** Another page of the grouped menu, in place of this one. */
  private openMenuPage(page: MenuPage, focus: number): void {
    this.closeMenu();
    this.openMenu(focus, page);
  }

  /** Back (Escape, B, Android's back, the Back row): one page up in the grouped menu, else the menu closes. */
  private menuBack(page: MenuPage): void {
    const up = MENU_GROUPS ? backFrom(page, this.menuContext()) : null;
    if (up) this.openMenuPage(up.page, up.focus);
    else this.closeMenu();
  }

  private openMenu(focus: number, page: MenuPage = 'main'): void {
    const { store, t } = this.ui;
    const release = this.ui.hold();
    // the grouped menu (release flag menuGroups) is one column always, so it may be wider: room for the Dutch labels
    const w = MENU_GROUPS ? 160 : 140;
    const context = this.menuContext();
    const rows = MENU_GROUPS ? groupedRows(page, context) : flatRows(context);
    const items = rows.map((r) => this.menuItem(r, page));
    // a group's page says where it is: "Menu › Settings"
    const group = page === 'settings' ? (MENU_GROUPS ? t('ui.menu_groups.settings') : '') : page === 'help' ? (MENU_GROUPS ? t('ui.menu_groups.help') : '') : '';
    const title = group === '' ? t('ui.menu.title') : `${t('ui.menu.title')} › ${group}`;
    // on the grouped menu's first page, 4 px of air before Settings: the places to go above it, the rest below
    const gapAt = MENU_GROUPS && page === 'main' ? rows.indexOf('settings') : -1;
    const gap = gapAt > 0 ? 4 : 0;
    const note = store.slot.writable ? null : t('ui.save_off');
    // the rows fit the 172 px canvas, with the save note too: 15 px a row, fewer when there are
    // more rows, never under the buttons' 13 px. When one column no longer leaves room for the
    // title (twelve rows with the note, or thirteen with the supporter row), the menu gets two
    // columns, filled top to bottom, left column first.
    const fits = (n: number) => CANVAS.height - 2 - n * 13 - gap - (note ? 12 : 0) >= 14;
    const cols = fits(items.length) ? 1 : 2;
    const perCol = Math.ceil(items.length / cols);
    const colW = cols === 1 ? w - 16 : 104;
    const width = cols === 1 ? w : 2 * colW + 24;
    const x = (VIEW.width - width) / 2;
    const row = Math.max(13, Math.min(15, Math.floor((CANVAS.height - 22 - gap - (note ? 12 : 0)) / perCol)));
    const top = Math.min(18, CANVAS.height - 2 - perCol * row - gap - (note ? 12 : 0));
    const h = top + 2 + perCol * row + gap + (note ? 12 : 0);
    const y = Math.round((CANVAS.height - h) / 2);
    const objects: Phaser.GameObjects.GameObject[] = [dimmer(this, 0.5, CANVAS.height), panel(this, x, y, width, h, 13), pixelText(this, x + 6, y + 2, title, C.paper)];
    // the build, small and grey on the title row, right-aligned (src/core/version.ts): which build is installed
    const version = ellipsize(VERSION_LABEL, width - 18 - measure(title));
    const versionText = pixelText(this, x + width - 6 - measure(version), y + 2, version, this.testerIsOn() ? C.lilac : C.grey);
    objects.push(versionText);
    // hold the version for a second: the test route on or off (src/core/tester.ts). A tap does
    // nothing; a build without the route (every production build, issue #68) has no hold at all.
    if (TEST_ROUTE_BUILD) this.longPress(versionText, () => this.toggleTester());
    const buttons = items.map(([label, fn], i) => {
      const col = Math.floor(i / perCol);
      const bx = x + 8 + col * (colW + 8);
      const by = y + top + (i % perCol) * row + (gap > 0 && i >= gapAt ? gap : 0);
      const opens = rows[i] === 'settings' || rows[i] === 'help';
      const b = button(this, bx, by, ellipsize(label, colW - (opens ? 18 : 10)), fn, { w: colW });
      objects.push(...b.objects);
      // a group's row says it opens a page: a chevron at its right end, as bright as the label
      if (opens) objects.push(pixelText(this, bx + colW - 9, by + 2, '›', C.paper));
      return b;
    });
    if (note) objects.push(pixelText(this, x + 6, y + h - 12, ellipsize(note, width - 12), C.orange));
    const layer = this.add.container(0, 0, objects).setDepth(40);
    const offKeys = keyboardNav(this, {
      move: (d) => {
        if (!this.menu) return;
        // the grouped menu: right opens the group in focus, left goes one page up (its rows have no left or right)
        const at = rows[this.menu.focus];
        if (MENU_GROUPS && d === 'right' && (at === 'settings' || at === 'help')) return this.menu.buttons[this.menu.focus]?.activate();
        if (MENU_GROUPS && d === 'left' && page !== 'main') return this.menuBack(page);
        this.focusMenu(navigate(this.menu.buttons, this.menu.focus, d));
      },
      press: () => this.menu?.buttons[this.menu.focus]?.activate(),
      back: () => this.menuBack(page),
    });
    this.menu = {
      layer,
      buttons,
      focus,
      page,
      release: () => {
        offKeys();
        release();
      },
    };
    this.focusMenu(focus);
  }

  private focusMenu(i: number): void {
    if (!this.menu || i < 0) return;
    this.menu.focus = i;
    this.menu.buttons.forEach((b, j) => b.setFocus(j === i));
  }

  private closeMenu(): void {
    if (!this.menu) return;
    const m = this.menu;
    this.menu = null;
    m.layer.destroy(true);
    m.release();
  }

  /** Change a setting shown in the menu, then draw the menu again with the new value. */
  private refreshMenu(change: () => unknown): void {
    change();
    if (!this.menu) return;
    const { focus, page } = this.menu;
    this.closeMenu();
    this.openMenu(focus, page);
  }

  // ---- the test route (src/core/tester.ts, docs/how-to/test-route.md)

  /** Call `fire` once the object has been held for LONG_PRESS_MS; letting go sooner cancels it. */
  private longPress(target: Phaser.GameObjects.BitmapText, fire: () => void): void {
    let timer: Phaser.Time.TimerEvent | null = null;
    const cancel = () => {
      timer?.remove(false);
      timer = null;
    };
    target.setInteractive({ useHandCursor: false });
    target.on('pointerdown', () => {
      cancel();
      timer = this.time.delayedCall(LONG_PRESS_MS, () => {
        timer = null;
        fire();
      });
    });
    target.on('pointerup', cancel);
    target.on('pointerout', cancel);
    target.once(Phaser.GameObjects.Events.DESTROY, cancel);
  }

  private testerIsOn(): boolean {
    const s = persistentStorage();
    return s !== null && testerOn(s);
  }

  private toggleTester(): void {
    const s = persistentStorage();
    const on = !this.testerIsOn();
    if (!s || !setTester(s, on)) return this.toast(this.ui.t('ui.tester.no_storage'), C.orange);
    this.toast(this.ui.t(on ? 'ui.tester.on' : 'ui.tester.off'), on ? C.lilac : C.paper);
    this.refreshMenu(() => undefined);
  }

  /** The route's list, a page at a time: places to jump to, features to open as a practice run. */
  private async openTester(page: number): Promise<void> {
    const { store, t } = this.ui;
    const all = testerEntries(store.content.tester);
    const { items, more } = testerPage(all, page);
    const labels = [...items.map((e) => t(e.title)), ...(more ? [t('ui.tester.more')] : []), t('ui.tester.turn_off'), t('ui.close')];
    // through the API: the list holds the world, so a key that picks a row never walks or uses
    const pick = await this.ui.choose(labels);
    const entry = items[pick];
    if (!entry) {
      if (more && pick === items.length) return this.openTester(page + 1);
      if (pick === labels.length - 2) {
        const s = persistentStorage();
        if (s) setTester(s, false);
        this.toast(t('ui.tester.off'));
      }
      return;
    }
    const a = entry.action;
    if (a.kind === 'travel') {
      this.game.events.emit(TESTER_TRAVEL, { map: a.map, point: a.point });
      return;
    }
    if (a.kind === 'arcade') return this.ui.openArcade(a.game);
    const quest = store.content.quests.find((q) => q.id === a.quest);
    if (quest?.scenario) return openQuestTerminal(this.ui, quest, undefined, { tester: true, ...(a.challenge ? { challenge: true } : {}) });
    if (quest?.battle) {
      await openBattle(this.game, this.ui, quest.id, { tester: true });
      return;
    }
  }

  /** The menu's "Replay the intro": the world stays still while the module loads (playIntro holds it from then on). */
  private async replayIntro(): Promise<void> {
    const release = this.ui.hold();
    try {
      if (!loadIntro) return;
      const m = await loadIntro();
      const going = m.replayIntro(this.game, this.ui);
      release();
      await going;
    } finally {
      release();
    }
  }

  private fromMenu(open: () => Promise<void>): void {
    this.closeMenu();
    void open();
  }
}
