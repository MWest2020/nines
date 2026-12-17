// The battle scene (DESIGN.md, The battle scene; Mark, 15 Dec 2026: "I want like in the picture. But instead of
// [the hero] Nines and instead of [the opponent] the tech lead"). While the release flag worldMap is on, a Tech
// Leader's fight and every interview play on this scene instead of the war room: the opponent from the front on a
// platform at the upper right with its box (name, level, its meter) at the upper left, the player from behind on
// a platform at the lower left with their box (name, level, Confidence and the numbers), a message box along the
// bottom that types each line out and waits for a tap or Enter, and the turn layer's menu beside it (Answer,
// Backpack, Walk away). Answer opens the cards or the $ prompt in the bottom panel; the result plays out as lines,
// hits and bars that drain. All of it is our own: figures (tools/art/battle.mjs), frames, words, jingles.
//
// It is the battle overlay (../BattleOverlay.ts) with another face: the same Screen (src/battle/screen.ts), the same
// cards, prompt, backpack, hints, end screen and debrief, the same keys; it adds the scene and the message box, and
// lets the lines play before the menu or the cards come back. This module and its styles are loaded with import()
// behind BATTLE_STAGE (src/core/flags.ts), so a build without the world map carries none of it.
//
// Accessibility. The lines go to a polite live region whole (the typing is for the eyes only); the boxes are
// meters with words and numbers; the transcript stays one button away (Log). With prefers-reduced-motion nothing
// slides, shakes, flashes or types: each line is there at once, and the numbers change in place.

import './stage.css';
import * as F from '../../../battle/fight';
import * as S from '../../../battle/screen';
import * as G from '../../../battle/stage';
import * as T from '../../../battle/turns';
import type { OutfitSpec } from '../../../core/drip';
import type { BattleBackdrop } from '../../../content/types';
import { playTune, stopTune } from '../../ui/chiptune';
import { BattleOverlay, type OverlayOptions } from '../BattleOverlay';
import backSheet from '../../../../assets/sprites/battle/back.png?inline';
import anouk from '../../../../assets/sprites/battle/anouk.png?inline';
import hanneke from '../../../../assets/sprites/battle/hanneke.png?inline';
import hugo from '../../../../assets/sprites/battle/hugo.png?inline';
import ingrid from '../../../../assets/sprites/battle/ingrid.png?inline';
import joris from '../../../../assets/sprites/battle/joris.png?inline';
import kees from '../../../../assets/sprites/battle/kees.png?inline';
import kim from '../../../../assets/sprites/battle/kim.png?inline';
import lieke from '../../../../assets/sprites/battle/lieke.png?inline';
import marloes from '../../../../assets/sprites/battle/marloes.png?inline';
import noor from '../../../../assets/sprites/battle/noor.png?inline';
import ravi from '../../../../assets/sprites/battle/ravi.png?inline';
import selin from '../../../../assets/sprites/battle/selin.png?inline';
import bregje from '../../../../assets/sprites/battle/bregje.png?inline';
import mirthe from '../../../../assets/sprites/battle/mirthe.png?inline';
import nienke from '../../../../assets/sprites/battle/nienke.png?inline';
import stijn from '../../../../assets/sprites/battle/stijn.png?inline';
import wout from '../../../../assets/sprites/battle/wout.png?inline';
import bdCity from '../../../../assets/sprites/battle/backdrop/city.png?inline';
import bdCityBlink from '../../../../assets/sprites/battle/backdrop/city-blink.png?inline';
import bdCloud from '../../../../assets/sprites/battle/backdrop/cloud.png?inline';
import bdCloudDrift from '../../../../assets/sprites/battle/backdrop/cloud-drift.png?inline';
import bdDelivery from '../../../../assets/sprites/battle/backdrop/delivery.png?inline';
import bdDeliveryBlink from '../../../../assets/sprites/battle/backdrop/delivery-blink.png?inline';
import bdDeliveryDrift from '../../../../assets/sprites/battle/backdrop/delivery-drift.png?inline';
import bdDeploy from '../../../../assets/sprites/battle/backdrop/deploy.png?inline';
import bdDeployBlink from '../../../../assets/sprites/battle/backdrop/deploy-blink.png?inline';
import bdOps from '../../../../assets/sprites/battle/backdrop/ops.png?inline';
import bdOpsBlink from '../../../../assets/sprites/battle/backdrop/ops-blink.png?inline';
import bdRoad from '../../../../assets/sprites/battle/backdrop/road.png?inline';
import bdRoadDrift from '../../../../assets/sprites/battle/backdrop/road-drift.png?inline';

export interface StageOptions extends OverlayOptions {
  /** the opponent's NPC id: its front figure (every opponent has one; the walking figure is only a fallback) */
  npc?: string;
  /** what the game calls the player (the intro's name, "Nines" by default) */
  you: string;
  /** the player's XP per branch, for the level on their box */
  xp: Readonly<Record<string, number>>;
  /** the player's outfit, to dress their back */
  outfit: OutfitSpec;
  /** a backdrop to show instead of the fight's own (a fight from the address, src/game/battlelink.ts) */
  backdrop?: string;
}

/** Every opponent's front figure (tools/art/battle.mjs FRONTS): tests/battle/stage.test.ts fails when a giver of a
 *  turn-based battle has none here. */
const FRONTS: Readonly<Record<string, string>> = { anouk, bregje, hanneke, hugo, ingrid, joris, kees, kim, lieke, marloes, mirthe, nienke, noor, ravi, selin, stijn, wout };

/** The backdrops per theme (tools/art/backdrop.mjs; battle.yaml `backdrop`; DESIGN.md, The battle scene, Backdrops): a
 *  picture that repeats sideways, with a layer of lights that blink and one that drifts. tests/battle/backdrop.test.ts
 *  fails when a theme of the schema has none here. */
const BACKDROPS: Readonly<Record<BattleBackdrop, { base: string; blink?: string; drift?: string }>> = {
  ops: { base: bdOps, blink: bdOpsBlink },
  delivery: { base: bdDelivery, blink: bdDeliveryBlink, drift: bdDeliveryDrift },
  cloud: { base: bdCloud, drift: bdCloudDrift },
  deploy: { base: bdDeploy, blink: bdDeployBlink },
  road: { base: bdRoad, drift: bdRoadDrift },
  city: { base: bdCity, blink: bdCityBlink },
};
/** The backdrops' height (tools/art/backdrop.mjs BD_H, 192 x 96): drawn at a whole multiple of it (stage.css --bd). */
const BD_H = 96;

const isBackdrop = (id: string | undefined): id is BattleBackdrop => id !== undefined && Object.hasOwn(BACKDROPS, id);

/** Our own jingles (core/chiptune.ts notation): a fight starts, the opponent gives in, the player is out. */
const JINGLES = {
  start: { notes: 'E4 G4 B4 E5 - B4 E5 G5 - - E5', tempo: 300 },
  won: { notes: 'C5 E5 G5 - E5 G5 C6 - - - C6', tempo: 280 },
  lost: { notes: 'G4 - F#4 - F4 - E4 - - - C4', tempo: 220 },
} as const;
const SOUND_KEY = 'nines.battle.sound';
/** Characters typed per second; a tap shows the rest of the line at once. */
const TYPE_RATE = 70;

/** Open a turn-based fight on the battle scene; resolves with the last screen when the player closes it. */
export function runStageBattle(opts: StageOptions): Promise<S.Screen> {
  return new Promise((resolve, reject) => {
    try {
      new StageBattle(opts, resolve).start();
    } catch (err) {
      reject(err);
    }
  });
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

const reducedMotion = (): boolean => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

function soundOn(): boolean {
  try {
    return localStorage.getItem(SOUND_KEY) !== 'off';
  } catch {
    return true;
  }
}

/** A box on the scene: a name and level, a meter's word, a gauge of square cells and the numbers. */
interface Box {
  root: HTMLElement;
  name: HTMLElement;
  level: HTMLElement;
  tags: HTMLElement;
  label: HTMLElement;
  fill: HTMLElement;
  mark: HTMLElement;
  value: HTMLElement;
}

/** A platform: a flat pixel ellipse, drawn once and scaled up crisply. */
function platform(tone: 'foe' | 'me', kind: string): HTMLCanvasElement {
  const w = 64;
  const h = 14;
  const c = el('canvas', `nbs-pad nbs-pad-${tone}`);
  c.width = w;
  c.height = h;
  c.setAttribute('aria-hidden', 'true');
  const ctx = c.getContext('2d');
  if (!ctx) return c;
  const [rim, top, edge] = kind === 'leader' ? ['#101820', '#788890', '#485860'] : ['#101820', '#d0a868', '#987048'];
  for (let y = 0; y < h; y++) {
    const dy = (y + 0.5 - h / 2) / (h / 2);
    const half = Math.round((w / 2) * Math.sqrt(Math.max(0, 1 - dy * dy)));
    if (half <= 0) continue;
    ctx.fillStyle = rim;
    ctx.fillRect(w / 2 - half, y, half * 2, 1);
    if (y > 0 && y < h - 1 && half > 1) {
      ctx.fillStyle = y < h / 2 ? top : edge;
      ctx.fillRect(w / 2 - half + 1, y, half * 2 - 2, 1);
    }
  }
  return c;
}

class StageBattle extends BattleOverlay {
  private readonly o: StageOptions;
  private readonly arena: HTMLElement;
  private readonly foeFig: HTMLElement;
  private readonly meFig: HTMLElement;
  private readonly stamp: HTMLElement;
  private readonly foeBox: Box;
  private readonly meBox: Box;
  private readonly msg: HTMLElement;
  private readonly msgText: HTMLElement;
  private readonly nextBtn: HTMLButtonElement;
  private readonly cmd: HTMLElement;
  private readonly live: HTMLElement;
  private readonly logBtn: HTMLButtonElement;
  private readonly soundBtn: HTMLButtonElement;
  private readonly mainEl: HTMLElement;
  private readonly resize: ResizeObserver | null;
  /** lines still to show, the one on screen, and how much of it is typed */
  private queue: G.StageMsg[] = [];
  private cur: G.StageMsg | null = null;
  private typed = 0;
  private timer: ReturnType<typeof setInterval> | null = null;
  /** the meters as the scene shows them (they follow the lines), and as they will be after the queued lines */
  private meters: G.Shown;
  private planned: G.Shown;
  private logOpen = false;
  private sound = soundOn();

  constructor(opts: StageOptions, resolve: (last: S.Screen) => void) {
    super(opts, resolve);
    this.o = opts;
    const { t } = this;
    this.root.classList.add('nbs', `nbs-kind-${this.s.battle.spec.kind}`);
    const max = this.s.battle.max;
    this.meters = { foe: max.pressure, me: max.confidence };
    this.planned = { ...this.meters };

    // the header keeps the title, the hint count and the round; the log and the sound go beside them
    const head = this.root.querySelector<HTMLElement>('.nb-head');
    const leave = head?.querySelector('.nb-leave') ?? null;
    this.logBtn = el('button', 'nbs-headbtn nbs-logbtn', t('ui.battle.stage.log'));
    this.logBtn.type = 'button';
    this.logBtn.dataset.action = 'log';
    this.logBtn.setAttribute('aria-expanded', 'false');
    this.logBtn.addEventListener('click', () => this.toggleLog());
    this.soundBtn = el('button', 'nbs-headbtn nbs-soundbtn');
    this.soundBtn.type = 'button';
    this.soundBtn.dataset.action = 'sound';
    this.soundBtn.addEventListener('click', () => this.toggleSound());
    this.paintSound();
    head?.insertBefore(this.logBtn, leave);
    head?.insertBefore(this.soundBtn, this.logBtn);

    // ---- the scene
    // the backdrop: the fight's theme (battle.yaml `backdrop`), or a Tech Leader's server room and an interview's office
    const theme = isBackdrop(opts.backdrop) ? opts.backdrop : this.s.battle.spec.backdrop;
    const bd = theme ? BACKDROPS[theme] : undefined;
    this.arena = el('section', `nbs-arena ${bd ? `nbs-bd nbs-bd-${theme}` : `nbs-bg-${this.s.battle.spec.kind === 'leader' ? 'leader' : 'office'}`}`);
    this.arena.setAttribute('aria-label', t('ui.battle.stage.scene'));
    if (theme) this.arena.dataset.backdrop = theme;
    const decor = el('div', 'nbs-decor');
    decor.setAttribute('aria-hidden', 'true');
    if (bd) {
      this.arena.style.backgroundImage = `url("${bd.base}")`;
      for (const [layer, src] of [['blink', bd.blink], ['drift', bd.drift]] as const) {
        if (!src) continue;
        const i = el('i', `nbs-bd-${layer}`);
        i.style.backgroundImage = `url("${src}")`;
        decor.append(i);
      }
    } else for (let i = 0; i < 3; i++) decor.append(el('i'));
    const foeSpot = el('div', 'nbs-spot nbs-spot-foe');
    foeSpot.setAttribute('aria-hidden', 'true');
    this.foeFig = el('div', 'nbs-fig nbs-fig-foe');
    const front = opts.npc ? FRONTS[opts.npc] : undefined;
    if (front) {
      const img = el('img', 'nbs-front');
      img.src = front;
      img.alt = '';
      img.width = 40;
      img.height = 48;
      this.foeFig.append(img);
    } else {
      const pic = opts.figure?.() ?? null;
      if (pic) {
        pic.classList.add('nbs-walker');
        this.foeFig.append(pic);
      }
    }
    this.stamp = el('span', 'nbs-stamp');
    this.stamp.hidden = true;
    foeSpot.append(platform('foe', this.s.battle.spec.kind), this.foeFig, this.stamp);
    const meSpot = el('div', 'nbs-spot nbs-spot-me');
    meSpot.setAttribute('aria-hidden', 'true');
    this.meFig = el('div', 'nbs-fig nbs-fig-me');
    const back = el('canvas', 'nbs-back');
    back.width = G.BACK_W;
    back.height = G.BACK_H;
    this.meFig.append(back);
    this.dressBack(back);
    meSpot.append(platform('me', this.s.battle.spec.kind), this.meFig);
    this.foeBox = this.box('nbs-box-foe');
    this.meBox = this.box('nbs-box-me');
    this.arena.append(decor, foeSpot, meSpot, this.foeBox.root, this.meBox.root);

    // ---- the bottom: the message box and the menu, or the panel (cards, prompt, backpack, end)
    const bottom = el('div', 'nbs-bottom');
    this.msg = el('div', 'nbs-msg');
    this.msg.addEventListener('click', (e) => {
      if (e.target !== this.nextBtn) this.advance();
    });
    this.msgText = el('p', 'nbs-msg-text');
    this.msgText.setAttribute('aria-hidden', 'true');
    this.nextBtn = el('button', 'nbs-next', t('ui.battle.stage.next'));
    this.nextBtn.type = 'button';
    this.nextBtn.dataset.action = 'next';
    this.nextBtn.addEventListener('click', () => this.advance());
    this.msg.append(this.msgText, this.nextBtn);
    this.cmd = el('div', 'nbs-cmd');
    this.mainEl = this.log.parentElement as HTMLElement;
    this.mainEl.classList.add('nbs-panel');
    bottom.append(this.msg, this.cmd, this.mainEl);
    this.live = el('div', 'nb-sr nbs-live');
    this.live.setAttribute('aria-live', 'polite');
    this.live.setAttribute('aria-label', t('ui.battle.stage.messages'));
    this.body.className = 'nb-body nbs-body';
    this.body.replaceChildren(this.arena, bottom, this.side, this.live);

    // the figures at whole-pixel sizes for the scene's size
    this.resize = typeof ResizeObserver === 'function' ? new ResizeObserver(() => this.scale()) : null;
    this.resize?.observe(this.arena);

    // keys: a line waits for Enter or Space; the arrows move through the menu
    const base = this.onKey;
    this.onKey = (e: KeyboardEvent) => {
      if (this.stageKey(e)) {
        e.stopPropagation();
        return;
      }
      base(e);
    };

  }

  /** The first screen, then the opening: everything said so far, as lines. */
  override start(): void {
    // the opening's first line is up before the first render, so nothing else shows or takes the keyboard first
    this.queueLines(this.s, this.s.transcript, false, true);
    const first = this.take();
    super.start();
    if (first) this.present(first);
    else this.announceQuestion();
  }

  /** The Android back button: the log closes first, then the base's (drop a card, else leave). */
  protected override onBack(): void {
    if (this.logOpen) this.toggleLog();
    else super.onBack();
  }

  // ---- the Screen's steps, retold as lines

  protected override set(next: S.Screen): void {
    const prev = this.s;
    // a retry starts a fresh transcript: a fresh scene
    const fresh = next.transcript.length < prev.transcript.length || (next.transcript[0] !== undefined && next.transcript[0] !== prev.transcript[0]);
    if (fresh) {
      this.stopTyping();
      this.queue = [];
      this.cur = null;
      const max = next.battle.max;
      this.meters = { foe: max.pressure, me: max.confidence };
      this.planned = { ...this.meters };
      this.arena.classList.remove('nbs-won', 'nbs-lost');
      this.stamp.hidden = true;
      this.announced = '';
    }
    const added = fresh ? next.transcript : next.transcript.slice(prev.transcript.length);
    const ended = !S.finished(prev) && S.finished(next);
    // the lines first, so the base draws the step with its first line up (never the end or a panel ahead of them)
    this.queueLines(next, added, ended, fresh);
    const first = !this.cur ? this.take() : null;
    // a step with nothing to tell (the menu, Back, the cards): the meters are where the state has them
    if (!first && !this.cur) {
      this.meters = { foe: next.state.pressure, me: next.state.confidence };
      this.planned = { ...this.meters };
    }
    super.set(next);
    if (first) this.present(first);
    else if (!this.cur && this.s.phase === 'review') this.pump();
    else if (!this.cur) this.announceQuestion();
  }

  private names(s: S.Screen = this.s): G.StageNames {
    return {
      t: this.t,
      quest: s.quest,
      max: s.battle.max.confidence,
      foe: this.foeName(),
      you: this.o.you,
      meter: this.hpLabel(),
      encounter: this.encounter(),
      rule: S.hasPassMark(s) ? this.t('ui.battle.pass_rule', { need: s.battle.need }) : this.t('ui.battle.leader.rule', { name: this.foeName(), meter: this.hpLabel() }),
    };
  }

  /** Lines for entries the Screen added (and the fight's last line when it just ended), then play them. */
  /** Queue the lines for entries of screen `s` (and the fight's last line when it just ended). */
  private queueLines(s: S.Screen, entries: readonly S.Entry[], ended: boolean, opening: boolean): void {
    const n = this.names(s);
    const msgs = G.stageMessages(entries, this.planned, n);
    // the fight opens (or opens again): the figures slide in with the first line
    if (opening && msgs[0]) msgs[0] = { ...msgs[0], fx: 'enter' };
    if (ended) {
      const won = s.state.status === 'won';
      const lost = S.hasPassMark(s) ? (S.scoreLine(s) ? this.t(S.scoreLine(s)!.key, S.scoreLine(s)!.vars) : this.t('ui.battle.lost')) : this.t('ui.battle.leader.standing');
      msgs.push(G.endMessage(won, s.state.confidence === 0, { ...n, stamp: this.t(F.stampKey(s.battle.spec.kind)), lost }));
    }
    for (const m of msgs) {
      if (m.foe !== undefined) this.planned.foe = m.foe;
      if (m.me !== undefined) this.planned.me = m.me;
    }
    this.queue.push(...msgs);
  }

  /** The next line becomes the current one, its meters shown. */
  private take(): G.StageMsg | null {
    const m = this.queue.shift() ?? null;
    if (!m) return null;
    this.cur = m;
    if (m.foe !== undefined) this.meters.foe = m.foe;
    if (m.me !== undefined) this.meters.me = m.me;
    return m;
  }

  /** The current line on screen: its effect, its typing, the live region, the keyboard on Next. */
  private present(m: G.StageMsg): void {
    this.fx(m.fx);
    this.type(m);
    this.live.replaceChildren(el('span', undefined, [m.move, m.text, m.code].filter(Boolean).join(' ')));
    this.nextBtn.focus();
  }

  /** Show the next line, or, with none left, go on: the next step of the fight, or the menu, cards or end. */
  private pump(): void {
    if (this.cur) return;
    const m = this.take();
    if (!m) {
      // the lines are told: the meters are where the state has them
      this.meters = { foe: this.s.state.pressure, me: this.s.state.confidence };
      this.planned = { ...this.meters };
      if (this.s.phase === 'review') {
        this.set(S.next(this.s));
        return;
      }
      this.render();
      this.focusFirst();
      this.announceQuestion();
      return;
    }
    this.render();
    this.present(m);
  }

  /** With the menu up, the question goes to the live region once per turn (the message box is for the eyes). */
  private announced = '';
  private announceQuestion(): void {
    const s = this.s;
    if (!(s.phase === 'act' && s.turns?.menu !== 'items' && s.view)) return;
    const key = `${s.view.round.id}/${s.turns?.ts.turn ?? 0}/${s.state.attempt}`;
    if (key === this.announced) return;
    this.announced = key;
    const q = G.questionOf(s.transcript, s.view.round.id, this.t);
    // the question alone: no generic "your move" line after it (Mark, 16 Dec 2026: "Moet weg. Overbodig")
    this.live.replaceChildren(el('span', undefined, [this.o.speaker, q].filter(Boolean).join(' ')));
  }

  /** A tap, Enter or Space: show the rest of the line, or the next line. */
  private advance(): void {
    if (!this.cur) return;
    if (this.timer) {
      this.stopTyping();
      this.paintLine(this.cur, Infinity);
      return;
    }
    this.cur = null;
    this.pump();
  }

  private type(m: G.StageMsg): void {
    this.stopTyping();
    const total = m.text.length;
    if (reducedMotion() || total === 0) {
      this.paintLine(m, Infinity);
      return;
    }
    this.typed = 0;
    this.paintLine(m, 0);
    const step = Math.max(1, Math.round(TYPE_RATE / 30));
    this.timer = setInterval(() => {
      this.typed += step;
      if (this.typed >= total) {
        this.stopTyping();
        this.paintLine(m, Infinity);
      } else this.paintLine(m, this.typed);
    }, 1000 / 30);
  }

  private stopTyping(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  /** The line up to `upTo` characters; the move's name and a command come with the full line. */
  private paintLine(m: G.StageMsg, upTo: number): void {
    const done = upTo >= m.text.length;
    this.msgText.replaceChildren();
    if (m.move) this.msgText.append(el('strong', 'nbs-move', m.move), '\n');
    this.msgText.append(m.text.slice(0, upTo));
    if (done && m.code) this.msgText.append(m.text ? ' ' : '', el('code', 'nb-typed', m.code));
    this.msg.classList.toggle('nbs-typing', !done);
  }

  // ---- effects

  private fx(kind: G.StageFx | undefined): void {
    if (!kind) return;
    const replay = (node: HTMLElement, cls: string) => {
      node.classList.remove(cls);
      void node.offsetWidth; // restart the animation
      node.classList.add(cls);
    };
    switch (kind) {
      case 'enter':
        replay(this.arena, 'nbs-enter');
        this.jingle('start');
        break;
      case 'foe-hit':
        replay(this.foeFig, 'nbs-hit');
        break;
      case 'foe-crit':
        replay(this.foeFig, 'nbs-hit');
        replay(this.arena, 'nbs-flash');
        break;
      case 'me-hit':
        replay(this.meFig, 'nbs-shake');
        replay(this.meBox.root, 'nbs-shake');
        break;
      case 'heal':
        replay(this.meBox.root, 'nbs-glow');
        break;
      case 'phase':
        replay(this.arena, 'nbs-phase');
        break;
      case 'foe-out':
        this.arena.classList.add('nbs-won');
        this.stamp.textContent = this.t(F.stampKey(this.s.battle.spec.kind));
        this.stamp.hidden = false;
        this.jingle('won');
        break;
      case 'me-out':
        this.arena.classList.add('nbs-lost');
        this.jingle('lost');
        break;
    }
  }

  private jingle(which: keyof typeof JINGLES): void {
    if (!this.sound) return;
    try {
      playTune(`battle-${which}`, JINGLES[which].notes, JINGLES[which].tempo);
    } catch {
      // no audio: the scene says it all in words
    }
  }

  private toggleSound(): void {
    this.sound = !this.sound;
    try {
      localStorage.setItem(SOUND_KEY, this.sound ? 'on' : 'off');
    } catch {
      // private mode: only for this fight
    }
    if (!this.sound) stopTune();
    this.paintSound();
  }

  private paintSound(): void {
    this.soundBtn.textContent = this.sound ? '♪' : '♪̸';
    const label = this.t(this.sound ? 'ui.battle.stage.sound_on' : 'ui.battle.stage.sound_off');
    this.soundBtn.setAttribute('aria-label', label);
    this.soundBtn.title = label;
    this.soundBtn.setAttribute('aria-pressed', String(this.sound));
  }

  private toggleLog(): void {
    this.logOpen = !this.logOpen;
    this.logBtn.setAttribute('aria-expanded', String(this.logOpen));
    this.logBtn.textContent = this.t(this.logOpen ? 'ui.battle.stage.log_close' : 'ui.battle.stage.log');
    // only what shows changes: a half-typed command or the debrief's scroll stay as they are
    this.layout();
    if (this.logOpen) {
      this.log.focus();
      this.log.scrollTop = this.log.scrollHeight;
    } else this.focusFirst();
  }

  /** Whole-pixel sizes for the figures: as large as the scene allows. */
  private scale(): void {
    const h = this.arena.clientHeight;
    const w = this.arena.clientWidth;
    if (h === 0 || w === 0) return;
    const kf = Math.max(1, Math.min(5, Math.floor(Math.min((h * 0.46) / 48, (w * 0.42) / 40))));
    const km = Math.max(1, Math.min(6, Math.floor(Math.min((h * 0.5) / 40, (w * 0.42) / 48))));
    this.arena.style.setProperty('--kf', String(kf));
    this.arena.style.setProperty('--km', String(km));
    // the backdrop at a whole multiple of its pixels, standing on the scene's floor (the rest of the sky is its colour)
    this.arena.style.setProperty('--bd', String(Math.max(1, Math.round(h / BD_H))));
  }

  /** The player's back in their outfit, once the sheet has loaded. */
  private dressBack(canvas: HTMLCanvasElement): void {
    const img = new Image();
    img.onload = () => {
      const tmp = document.createElement('canvas');
      tmp.width = img.naturalWidth;
      tmp.height = img.naturalHeight;
      const tctx = tmp.getContext('2d');
      const ctx = canvas.getContext('2d');
      if (!tctx || !ctx) return;
      tctx.drawImage(img, 0, 0);
      const sheet = tctx.getImageData(0, 0, tmp.width, tmp.height);
      const px = G.composeBack(sheet, this.o.outfit);
      ctx.putImageData(new ImageData(new Uint8ClampedArray(px), G.BACK_W, G.BACK_H), 0, 0);
    };
    img.src = backSheet;
  }

  // ---- the boxes

  private box(cls: string): Box {
    const root = el('div', `nbs-box ${cls}`);
    root.setAttribute('role', 'meter');
    root.setAttribute('aria-valuemin', '0');
    const top = el('div', 'nbs-box-top');
    const name = el('span', 'nbs-name');
    const level = el('span', 'nbs-level');
    top.append(name, level);
    const tags = el('div', 'nbs-tags');
    const row = el('div', 'nbs-row');
    const label = el('span', 'nbs-label');
    const gauge = el('div', 'nbs-gauge');
    gauge.setAttribute('aria-hidden', 'true');
    const fill = el('div', 'nbs-fill');
    const mark = el('i', 'nbs-passmark');
    mark.hidden = true;
    gauge.append(fill, mark);
    const value = el('span', 'nbs-value');
    row.append(label, gauge, value);
    root.append(top, row, tags);
    return { root, name, level, tags, label, fill, mark, value };
  }

  private paintBox(b: Box, o: { name: string; level: number; label: string; value: number; max: number; tone: string; text: string; tags: string[]; pass?: number }): void {
    const { t } = this;
    b.name.textContent = o.name;
    b.level.textContent = t('ui.battle.stage.level', { n: o.level });
    b.label.textContent = o.label;
    b.value.textContent = o.text;
    b.fill.className = `nbs-fill ${o.tone}`;
    b.fill.style.width = `${o.max > 0 ? Math.max(0, Math.min(100, Math.round((o.value / o.max) * 100))) : 0}%`;
    b.mark.hidden = o.pass === undefined;
    if (o.pass !== undefined) {
      b.mark.style.left = `${o.pass}%`;
      b.mark.title = t('ui.battle.pass_mark', { need: o.pass });
    }
    b.tags.replaceChildren(...o.tags.map((x) => el('span', 'nbs-tag', x)));
    b.tags.hidden = o.tags.length === 0;
    b.root.setAttribute('aria-label', `${o.name}, ${t('ui.battle.stage.level_sr', { n: o.level })}: ${o.label}${o.tags.length ? ` (${o.tags.join(', ')})` : ''}`);
    b.root.setAttribute('aria-valuemax', String(o.max));
    b.root.setAttribute('aria-valuenow', String(o.value));
    b.root.setAttribute('aria-valuetext', o.text);
  }

  // ---- rendering: the base draws the panel; the scene, the message box and the menu are drawn here

  protected override renderScene(): void {
    const { t, s } = this;
    const max = s.battle.max;
    const phase = T.phaseOf(s.battle, s.state);
    this.paintBox(this.foeBox, {
      name: this.foeName(),
      level: G.foeLevel(max.pressure),
      label: this.hpLabel(),
      value: this.meters.foe,
      max: max.pressure,
      tone: 'nbs-foe-tone',
      text: `${this.meters.foe} / ${max.pressure}`,
      tags: phase > 1 ? [t('ui.battle.stage.phase_tag', { n: phase })] : [],
    });
    const st = s.turns && s.phase !== 'end' ? s.turns.ts.statuses : [];
    const pass = S.hasPassMark(s) ? s.battle.need : undefined;
    this.paintBox(this.meBox, {
      name: this.o.you,
      level: G.playerLevel(this.o.xp),
      label: t('ui.battle.confidence'),
      value: this.meters.me,
      max: max.confidence,
      tone: `nbs-${S.confidenceTone(this.meters.me, max.confidence)}`,
      text: `${this.meters.me} / ${max.confidence}`,
      tags: st.map((x) => (T.STATUSES[x.id].untilAnswer ? t(T.statusKey(x.id)) : `${t(T.statusKey(x.id))} (${x.turns})`)),
      ...(pass !== undefined ? { pass } : {}),
    });
  }

  protected override renderAnswer(): void {
    const s = this.s;
    this.cmd.replaceChildren();
    if (s.phase === 'review') {
      this.answer.replaceChildren();
      return;
    }
    if (s.phase === 'act' && s.turns?.menu !== 'items') {
      this.answer.replaceChildren();
      this.cmd.append(this.menu());
      return;
    }
    super.renderAnswer();
    // the question over the cards or the prompt: the panel covers the message box
    if (s.phase === 'answer' && s.view) {
      const q = G.questionOf(s.transcript, s.view.round.id, this.t);
      if (q) {
        const box = el('div', 'nbs-question');
        box.setAttribute('role', 'group');
        box.setAttribute('aria-label', this.t('ui.battle.stage.question'));
        box.append(el('span', 'nbs-question-who', this.o.speaker), el('p', undefined, q));
        this.answer.prepend(box);
      }
    }
  }

  /** The turn layer's menu in the box beside the messages: Answer, Backpack, Walk away (our own words). */
  private menu(): HTMLElement {
    const { t, s } = this;
    const box = el('div', 'nbs-menu nb-actions-row');
    box.setAttribute('role', 'group');
    box.setAttribute('aria-label', t('ui.battle.turn.actions'));
    const item = (action: string, label: string, run: () => void) => {
      const b = el('button', 'nbs-menu-item', label);
      b.type = 'button';
      b.dataset.action = action;
      b.addEventListener('click', run);
      box.append(b);
    };
    item('answer', t('ui.battle.turn.answer'), () => {
      this.set(S.choose(this.s, 'answer'));
      this.focusFirst();
    });
    item('backpack', t('ui.battle.turn.backpack', { n: S.carried(s, T.COFFEE) }), () => {
      this.set(S.choose(this.s, 'items'));
      this.focusFirst();
    });
    item('walk-away', t('ui.battle.turn.walk_away'), () => this.close());
    return box;
  }

  protected override render(): void {
    super.render();
    // whether the base shows the whiteboard (an interview's requirements, a proposal to judge)
    this.boardWanted = !this.board.hidden;
    this.layout();
  }

  private boardWanted = false;

  /** What shows where: lines in the message box, the menu beside it, or the panel; the log on demand. */
  private layout(): void {
    const s = this.s;
    const playing = this.cur !== null;
    const menu = !playing && s.phase === 'act' && s.turns?.menu !== 'items';
    const panel = !playing && !menu && s.phase !== 'review';
    const mode = this.logOpen ? 'log' : playing ? 'lines' : menu ? 'menu' : s.phase === 'end' ? 'end' : 'panel';
    this.root.dataset.stage = mode;
    this.msg.hidden = !(playing || menu) || this.logOpen;
    this.cmd.hidden = !menu || this.logOpen;
    this.mainEl.hidden = !(panel || this.logOpen);
    this.log.hidden = !this.logOpen;
    this.board.hidden = !this.boardWanted || this.logOpen || s.phase !== 'answer';
    this.answer.hidden = this.logOpen || s.phase === 'end' || !panel;
    this.end.hidden = this.logOpen || s.phase !== 'end' || playing;
    this.nextBtn.hidden = !playing;
    // a line is read from the live region; the question beside the menu is read where it stands
    this.msgText.setAttribute('aria-hidden', String(!menu));
    if (menu) {
      // the question waits in the message box while the menu is open
      this.stopTyping();
      const q = s.view ? G.questionOf(s.transcript, s.view.round.id, this.t) : '';
      this.msgText.replaceChildren(...(q ? [el('span', 'nbs-question-who', this.o.speaker), el('span', 'nbs-q', q)] : []));
      this.msg.classList.remove('nbs-typing');
    }
  }

  protected override focusFirst(): void {
    if (this.logOpen) return;
    if (this.cur) {
      this.nextBtn.focus();
      return;
    }
    const s = this.s;
    if (s.phase === 'act' && s.turns?.menu !== 'items') {
      this.cmd.querySelector<HTMLElement>('button')?.focus();
      return;
    }
    if (s.phase === 'end') {
      this.end.querySelector<HTMLElement>('[data-action="retreat"], [data-action="close"]')?.focus();
      return;
    }
    super.focusFirst();
  }

  /** A line on screen takes Enter and Space; the menu takes the arrows. True when the key was ours. */
  private stageKey(e: KeyboardEvent): boolean {
    if (e.key === 'Escape' && this.logOpen) {
      e.preventDefault();
      this.toggleLog();
      return true;
    }
    const target = e.target instanceof HTMLElement ? e.target : null;
    const own = target?.matches('a, input, select, textarea, summary, [role="button"], button:not(.nbs-next)') || target?.closest('.nb-side');
    if (this.cur && !this.logOpen && (e.key === 'Enter' || e.key === ' ') && !own) {
      e.preventDefault();
      this.advance();
      return true;
    }
    if (target && target.matches('.nbs-menu-item') && e.key.startsWith('Arrow')) {
      const items = [...this.cmd.querySelectorAll<HTMLElement>('.nbs-menu-item')];
      const i = items.indexOf(target);
      const d = e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : -1;
      e.preventDefault();
      items[(i + d + items.length) % items.length]?.focus();
      return true;
    }
    return false;
  }

  /** The cards stand two by two on the scene (Mark, 16 Dec 2026): as many columns as cards stand in the first
   *  row, read from the layout, so a layout that falls back to one column moves the keyboard as one column too. */
  protected override cardColumns(card: HTMLElement): number {
    const cards = card.parentElement ? [...card.parentElement.children].filter((c): c is HTMLElement => c instanceof HTMLElement && c.classList.contains('nb-card')) : [];
    const top = cards[0]?.offsetTop;
    if (top === undefined) return 1;
    const cols = cards.filter((c) => Math.abs(c.offsetTop - top) < 2).length;
    return Math.max(1, cols);
  }

  // the base's effects: the scene plays its own with the lines
  protected override hitEffects(): void {}
  protected override foeEffects(): void {}
  protected override clearFx(): void {
    for (const c of ['nbs-hit', 'nbs-shake', 'nbs-glow']) {
      this.foeFig?.classList.remove(c);
      this.meFig?.classList.remove(c);
    }
  }

  protected override close(): void {
    this.stopTyping();
    this.resize?.disconnect();
    stopTune();
    super.close();
  }
}
