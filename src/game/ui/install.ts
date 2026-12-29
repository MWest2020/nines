// The GameApi implementation: the store for state, the HUD for dialogue and toasts, and the
// screens (trail, shop, credits) as Phaser scenes launched over the world. installGameApi is
// called once from main.ts, before the scenes boot.

import Phaser from 'phaser';
import { isBoundaryGame, isTypedGame, questKey } from '../../content/types';
import type { LocaleId } from '../../content/types';
import type { HustleCover, HustleResult, QuestRefusal, Reward } from '../../core/game';
import type { Params } from '../../core/i18n';
import type { GameState } from '../../core/save';
import type { HintOffer } from '../../core/tokens';
import { type Conversation, findNpc, type TalkChoice } from '../../core/talk';
import type { FiredEvent } from '../../sim/session';
import { type DialogueLine, type DocId, type GameApi, type LibraryView, setGameApi } from '../api';
import type { GameStore } from '../store';
import { CareerScene } from './CareerScene';
import { CreditsScene } from './CreditsScene';
import { pagesOf } from './DialogueBox';
import { openDoc } from './DocOverlay';
import { openInfo } from './InfoOverlay';
import { openPuzzle } from './PuzzleOverlay';
import { openBoundary } from './BoundaryOverlay';
import { HudScene } from './HudScene';
import { ShopScene } from './ShopScene';
import { TrailScene } from './TrailScene';
import { WardrobeScene } from './WardrobeScene';
import { BoardScene } from './BoardScene';
import { JukeboxScene } from './JukeboxScene';
import { BadgesScene } from './BadgesScene';
import { LibraryScene } from './LibraryScene';
import { ArcadeScene } from './ArcadeScene';
import { CtfScene } from './CtfScene';
import { openTransfer } from './TransferOverlay';
import { BATTLE_LINKS, SAVE_SLOTS } from '../../core/flags';
import { inLinkVisit } from '../linkvisit';
import { openPaygate } from './PaygateOverlay';
import { appCodeEntry, billingFor, inApp } from '../paygate';

/** The UI scenes, in drawing order. They go after the world scenes in the game config. */
export const UI_SCENES = [HudScene, TrailScene, ShopScene, CreditsScene, CareerScene, WardrobeScene, BoardScene, JukeboxScene, BadgesScene, LibraryScene, ArcadeScene, CtfScene];

export class GameUi implements GameApi {
  private busy = 0;

  constructor(
    private readonly game: Phaser.Game,
    readonly store: GameStore,
  ) {}

  readonly t = (key: string, params?: Params): string => this.store.t(key, params);

  isBusy(): boolean {
    return this.busy > 0;
  }

  /**
   * Mark the UI busy until the returned function is called (once). The release lands after the
   * next game step, so a world that polls JustDown(Enter) never sees the Enter that closed a
   * dialogue or screen as a fresh press.
   */
  hold(): () => void {
    this.busy++;
    if (this.busy === 1) this.game.events.emit('nines-ui', true);
    let released = false;
    return () => {
      if (released) return;
      released = true;
      this.game.events.once(Phaser.Core.Events.POST_STEP, () => {
        this.busy--;
        if (this.busy === 0) this.game.events.emit('nines-ui', false);
      });
    };
  }

  /** The HUD, once it has been created (the world may ask for dialogue during its own create). */
  private hud(): Promise<HudScene> {
    const hud = this.game.scene.getScene('hud') as HudScene | null;
    if (hud?.dialogue) return Promise.resolve(hud);
    return new Promise((resolve) => {
      const wait = () => {
        const h = this.game.scene.getScene('hud') as HudScene | null;
        if (h?.dialogue) return resolve(h);
        this.game.events.once(Phaser.Core.Events.POST_STEP, wait);
      };
      wait();
    });
  }

  async showDialogue(lines: readonly DialogueLine[]): Promise<void> {
    if (lines.length === 0) return;
    const release = this.hold();
    try {
      const hud = await this.hud();
      await hud.showPages(pagesOf(lines.map((l) => ({ speaker: l.speaker ? this.t(l.speaker, l.params) : null, text: this.t(l.text, l.params) }))));
    } finally {
      release();
    }
  }

  async talk(npcId: string): Promise<Conversation | null> {
    const c = this.store.conversation(npcId);
    if (!c) return null;
    await this.showDialogue(c.lines.map((text) => ({ speaker: c.speaker, text })));
    if (c.choices) await this.answer(c.speaker, c.choices);
    if (c.offer && this.startQuest(c.offer) === 'started') (await this.hud()).toast(this.t('ui.toast.quest', { title: this.t(questKey(c.offer, 'title')) }));
    return c;
  }

  /** The player picks a dialogue choice; its karma and flag apply, then the NPC replies. */
  private async answer(speaker: string, choices: readonly TalkChoice[]): Promise<void> {
    const release = this.hold();
    try {
      const hud = await this.hud();
      const i = await hud.choose(choices.map((c) => this.t(c.text)));
      const choice = choices[i];
      if (!choice) return;
      const r = this.store.choose(choice);
      await hud.showPages(pagesOf(choice.lines.map((k) => ({ speaker: this.t(speaker), text: this.t(k) }))));
      if (r.agency) await hud.showPages(pagesOf([{ speaker: this.t('ui.karma.agency_name'), text: `${this.t('ui.karma.agency')} ${this.t('ui.karma.agency_fine', { amount: r.agency.fine })}` }]));
    } finally {
      release();
    }
  }

  private open = new Map<string, Promise<void>>();

  private openScreen(key: string, data: Record<string, unknown> = {}): Promise<void> {
    const pending = this.open.get(key);
    if (pending) return pending;
    const mgr = this.game.scene;
    const release = this.hold();
    const p = new Promise<void>((resolve) => {
      mgr.run(key, {
        ...data,
        done: () => {
          this.open.delete(key);
          release();
          resolve();
        },
      });
      mgr.bringToTop(key);
    });
    this.open.set(key, p);
    return p;
  }

  openShop(shop?: string): Promise<void> {
    return this.openScreen('shop', shop ? { shop } : {});
  }

  openWardrobe(): Promise<void> {
    return this.openScreen('wardrobe');
  }

  openBoard(): Promise<void> {
    return this.openScreen('board');
  }

  openJukebox(): Promise<void> {
    return this.openScreen('jukebox');
  }

  async choose(labels: readonly string[]): Promise<number> {
    const release = this.hold();
    try {
      return await (await this.hud()).choose(labels);
    } finally {
      release();
    }
  }

  openTrail(): Promise<void> {
    return this.openScreen('trail');
  }

  openBadges(): Promise<void> {
    return this.openScreen('badges');
  }

  openLibrary(view: LibraryView): Promise<void> {
    return this.openScreen('library', { library: view });
  }

  async openArcade(game: string): Promise<void> {
    // One-liner and Reverse are typed: a DOM overlay with a real input (PuzzleOverlay.ts)
    const typed = this.store.content.arcade.games.find((g) => g.id === game);
    if (!typed || (!isTypedGame(typed) && !isBoundaryGame(typed))) return this.openScreen('arcade', { game });
    const release = this.hold();
    try {
      // Boundary trains a network on screen: its own overlay with a canvas (BoundaryOverlay.ts)
      if (isBoundaryGame(typed)) await openBoundary(this.store, typed, this.t);
      else await openPuzzle(this.store, typed, this.t);
    } finally {
      release();
    }
  }

  async openCtf(): Promise<string | null> {
    let chosen: string | null = null;
    await this.openScreen('ctf', { pick: (quest: string) => (chosen = quest) });
    return chosen;
  }

  openCredits(): Promise<void> {
    return this.openScreen('credits');
  }

  async openDoc(doc: DocId): Promise<void> {
    const release = this.hold();
    try {
      await openDoc(doc, this.store.game.locale, this.t);
    } finally {
      release();
    }
  }

  openCareer(): Promise<void> {
    return this.openScreen('career');
  }

  async openInfo(npcId: string): Promise<void> {
    const npc = findNpc(this.store.content, npcId);
    if (!npc?.spec.info) return;
    const release = this.hold();
    try {
      await openInfo(npc.spec.info, npc.key, this.t);
    } finally {
      release();
    }
  }

  async openTransfer(): Promise<void> {
    // a fight from the address (a preview only): its test save, with the early-player pass, never goes to another
    // game (src/game/linkvisit.ts); the texts are here so that only a build with the links carries them
    if (BATTLE_LINKS && inLinkVisit()) {
      const nl = this.store.game.locale === 'nl';
      (await this.hud()).toast(nl ? 'Testspel: dit spel gaat niet mee naar een ander apparaat.' : 'Test save: this game is not carried to another device.');
      return;
    }
    const release = this.hold();
    try {
      await openTransfer(this.store, this.t);
    } finally {
      release();
    }
  }

  /** The saved games (release flag saveSlots; SavesOverlay.ts): only a build with the flag has the row in the
   *  menu and the screen's chunk. Transfer for one slot closes the screen and opens Transfer progress on it. */
  async openSaves(): Promise<void> {
    if (!SAVE_SLOTS) return;
    const release = this.hold();
    try {
      const book = (await import('../saves/open')).saveBook();
      if (!book) {
        (await this.hud()).toast(this.t('ui.saves.unavailable'));
        return;
      }
      const { openSaves } = await import('./SavesOverlay');
      const next = await openSaves(this.store, this.t, book);
      if (next) await openTransfer(this.store, this.t, next);
    } finally {
      release();
    }
  }

  private billing = billingFor(inApp());

  async openPaygate(): Promise<void> {
    const release = this.hold();
    try {
      await openPaygate(this.store, this.t, this.billing, (key) => this.toast(key), { appCode: appCodeEntry(inApp()) });
    } finally {
      release();
    }
  }

  async openCodeEntry(): Promise<void> {
    const appCode = appCodeEntry(inApp());
    if (appCode === null) return;
    const release = this.hold();
    try {
      await openPaygate(this.store, this.t, this.billing, (key) => this.toast(key), { appCode, codeOnly: true });
    } finally {
      release();
    }
  }

  toast(key: string, params?: Params): void {
    void this.hud().then((h) => h.toast(this.t(key, params)));
  }

  startQuest(id: string): 'started' | 'active' | QuestRefusal {
    const before = this.store.questState(id);
    const r = this.store.startQuest(id);
    if (!r.ok) return r.reason;
    return before === 'active' ? 'active' : 'started';
  }

  async showQuestDone(reward: Reward): Promise<void> {
    const entry = this.store.content.quests.find((q) => q.id === reward.quest);
    if (!entry) return;
    const npc = findNpc(this.store.content, entry.quest.giver);
    const speaker = npc ? npc.key(npc.spec.name) : undefined;
    await this.showDialogue(entry.quest.dialogue.done.map((k) => ({ text: questKey(entry.id, k), ...(speaker ? { speaker } : {}) })));
  }

  completeQuest(id: string): Reward | null {
    const r = this.store.completeQuest(id);
    return r.ok ? r.reward : null;
  }

  recordBattle(id: string, outcome: 'won' | 'lost'): Reward | null {
    const r = this.store.recordBattle(id, outcome);
    return r.ok ? r.reward : null;
  }

  applyTerminalEvents(questId: string, events: readonly FiredEvent[]): { money: number; karma: number; agency: { fine: number } | null } {
    return this.store.applyEvents(questId, events);
  }

  finishHustle(questId: string, risk: number, cover?: HustleCover): HustleResult {
    return this.store.finishHustle(questId, risk, cover);
  }

  setContractor(on: boolean): void {
    this.store.setContractor(on);
  }

  hintBoost(): number {
    return this.store.hintBoost();
  }

  hintOffer(questId: string, key: string): HintOffer {
    return this.store.hintOffer(questId, key);
  }

  askHint(questId: string, key: string): boolean {
    return this.store.takeHint(questId, key);
  }

  enterMap(player: GameState['player']): string | null {
    return this.store.enterMap(player);
  }

  setLocale(locale: LocaleId): void {
    this.store.setLocale(locale);
    if (typeof document !== 'undefined') document.documentElement.lang = locale;
  }
}

/** Create the API, make it reachable from every scene, and tell the player about a save problem. */
export function installGameApi(game: Phaser.Game, store: GameStore): GameUi {
  const ui = new GameUi(game, store);
  setGameApi(game, ui);
  if (typeof document !== 'undefined') document.documentElement.lang = store.game.locale;
  if (store.slot.status === 'recovered') void ui.showDialogue([{ text: 'ui.save_corrupt' }]);
  if (store.slot.status === 'newer') void ui.showDialogue([{ text: 'ui.save_newer' }]);
  return ui;
}
