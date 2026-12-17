// The battle overlay (DESIGN.md, Battles: the war room; ARCHITECTURE.md, The Phaser layer). DOM
// over the dimmed world, like the terminal: crisp text, the device's own fonts, and native
// buttons for keyboard, mouse and touch. It renders a Screen (src/battle/screen.ts, pure and
// tested) and turns input into the calls there; it holds no rules of its own.
//
// Since 28 Nov 2026 (Mark) a battle is presented as a turn-based fight: a war-room scene with
// the opponent in view (a person, or for an incident the wall screen with the failing system),
// the opponent's meter and the player's Confidence as labelled plates, the opponent's move as a
// caption each turn, answer cards with move labels, and short hit effects. The rules and meters
// are the engine's, unchanged (src/battle/fight.ts names things; it decides nothing).
//
// What it is not, on purpose (AGENTS.md, rule 1): no "wild ... appeared" catchphrase (except the
// few lines behind the wildEncounters release flag, Mark's exception of 30 Nov 2026), no two
// figures facing each other on a field, no rounded white HP boxes, no four-item command menu, no
// cursor triangle, no letters on buttons, no effectiveness or fainting lines. One opponent in a
// room, a chat transcript beside it, square ink plates with words and numbers.
//
// Motion. A hit shakes the opponent and pops the damage over its plate; a critical hit adds a
// short flash; a miss shakes the player's plate and pops the Confidence lost. With
// prefers-reduced-motion nothing moves or flashes: the numbers still show, in place.
//
// The turn layer (Mark, 15 Dec 2026, #160; release flag worldMap; src/battle/turns.ts): a Tech Leader's fight
// and an interview are turn-based. Each turn the question is on the table and the player picks an action
// in a row of three of our own words, Answer, Backpack and Walk away (never a franchise's menu words or its
// two-by-two box); the opponent's move shows in the caption and the transcript with its name, what it cost
// and the status it brought (rattled, on-call fatigue), the statuses sit under the player's plate, and a
// line at each turn's start says who is quicker. The backpack holds coffee (carried, bought at a café) and
// the haiku hint (an AI token, through the same hint gate as every hint).
//
// Keys. Tab and Shift+Tab move through the controls (they stay inside the overlay); arrows move
// between cards; Enter or Space picks a card or presses a button; in an order round Space picks
// a step up, the arrows move it and Space puts it down (each step also has ↑/↓ buttons, and
// dragging works with a mouse or a finger). Escape leaves the conversation; nothing is
// recorded for a battle left half-way. Key presses inside the overlay never reach Phaser.

import './battle.css';
import { type BattleRound, type Grade, questKey } from '../../content/types';
import type { Translate } from '../../core/i18n';
import * as F from '../../battle/fight';
import * as S from '../../battle/screen';
import * as T from '../../battle/turns';
import { haikuKey } from '../../battle/haiku';
import { pushBack } from '../back';
import { type HintGate, hintCards, offerText } from '../ui/hintcard';

export interface OverlayOptions {
  t: Translate;
  screen: S.Screen;
  /** the attacker's name for the header (translated), e.g. "Ingrid · staff engineer" */
  attacker: string;
  /** who speaks in the transcript (translated), e.g. "Ingrid" */
  speaker: string;
  /** a fresh head-only portrait for each message group, or null for none */
  portrait: () => HTMLCanvasElement | null;
  /** the player's own head-only portrait, in their outfit (DESIGN.md, Drip), beside their answers */
  myPortrait?: () => HTMLCanvasElement | null;
  /** the opponent standing in the war room: the giver's whole standing frame, or null for none */
  figure?: () => HTMLCanvasElement | null;
  /** battles with a flagged "A wild ... appeared!" opening line (the bundle's `wild`; src/core/flags.ts) */
  wild?: readonly string[];
  /** AI tokens: an unlocked hint shows its price and is revealed once paid. Without a gate,
   *  hints show at once. */
  hints?: HintGate;
  /** false: the rule of the fight (the pass mark, or a Tech Leader's knock-out) is not said at the start. The game
   *  says it only in the player's first fight of its kind (Mark, 17 Dec 2026: "a player should find out themselves a
   *  bit here, not spoonfeed with every battle"); the pass mark stays on the meters all the same. */
  explainRule?: boolean;
  /** false: a lost Tech Leader fight ends like any other (the test route's practice), with no way back to town */
  retreat?: boolean;
  /** A try ended: record it. Returns lines (translated) to show under the verdict. */
  record: (outcome: 'won' | 'lost') => string[];
  /** the turn layer: an item from the backpack was used (coffee), to take it out of the save */
  useItem?: (item: string) => void;
  parent?: HTMLElement;
}

type El = HTMLElement;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

/** The overlay's tab stops: buttons and the one card or step per list that holds the tab stop. */
const FOCUSABLE = 'button:not([disabled]):not([tabindex="-1"]), [tabindex="0"]';

/** Open the overlay on a screen; resolves with the last screen when the player closes it. */
export function runBattle(opts: OverlayOptions): Promise<S.Screen> {
  return new Promise((resolve, reject) => {
    try {
      new BattleOverlay(opts, resolve).start();
    } catch (err) {
      reject(err);
    }
  });
}

export class BattleOverlay {
  protected s: S.Screen;
  protected readonly t: Translate;
  protected readonly root: El;
  protected readonly title: El;
  protected readonly round: El;
  protected readonly board: El;
  protected readonly log: El;
  protected readonly answer: El;
  protected readonly end: El;
  protected readonly side: El;
  protected readonly body: El;
  protected readonly scene: Scene;
  /** phones: the hints fold into a count in the header that opens them over the transcript */
  protected readonly hintToggle: HTMLButtonElement;
  protected readonly sr: El;
  protected shown = 0;
  protected grabbed: string | null = null;
  protected readonly lines: string[] = [];
  protected readonly before: Element | null;
  /** unregisters the Android back button's handler (src/game/back.ts) */
  protected unback: () => void = () => undefined;

  constructor(
    protected readonly opts: OverlayOptions,
    protected readonly resolve: (last: S.Screen) => void,
  ) {
    this.s = opts.screen;
    this.t = opts.t;
    this.before = document.activeElement;

    this.root = el('div', 'nb-battle');
    this.root.setAttribute('role', 'dialog');
    this.root.setAttribute('aria-modal', 'true');
    this.root.setAttribute('aria-labelledby', 'nb-title');
    this.root.dataset.battle = this.s.battle.id;
    const win = el('div', 'nb-window');
    const head = el('header', 'nb-head');
    this.title = el('h2', 'nb-title');
    this.title.id = 'nb-title';
    this.round = el('span', 'nb-round');
    const leave = el('button', 'nb-leave', '✕');
    leave.type = 'button';
    leave.setAttribute('aria-label', this.t('ui.battle.leave'));
    leave.title = this.t('ui.battle.leave');
    leave.addEventListener('click', () => this.close());
    this.hintToggle = el('button', 'nb-hintcount') as HTMLButtonElement;
    this.hintToggle.type = 'button';
    this.hintToggle.hidden = true;
    this.hintToggle.setAttribute('aria-expanded', 'false');
    this.hintToggle.addEventListener('click', () => {
      const open = win.classList.toggle('nb-show-hints');
      this.hintToggle.setAttribute('aria-expanded', String(open));
    });
    head.append(this.title, this.hintToggle, this.round, leave);

    const body = el('div', 'nb-body');
    this.body = body;
    this.scene = this.buildScene();
    const main = el('div', 'nb-main');
    this.board = el('section', 'nb-board');
    this.board.setAttribute('aria-label', this.t('ui.battle.whiteboard'));
    this.log = el('div', 'nb-log');
    this.log.setAttribute('role', 'log');
    this.log.setAttribute('aria-live', 'polite');
    // a tab stop, so the keyboard can scroll back through the conversation
    this.log.tabIndex = 0;
    this.log.setAttribute('aria-label', this.t('ui.battle.transcript'));
    this.answer = el('section', 'nb-answer');
    this.end = el('section', 'nb-end');
    main.append(this.board, this.log, this.answer, this.end);
    this.side = el('aside', 'nb-side');
    this.side.setAttribute('aria-label', this.t('ui.battle.hint'));
    body.append(this.scene.root, main, this.side);
    this.sr = el('div', 'nb-sr');
    this.sr.setAttribute('aria-live', 'assertive');
    win.append(head, body);
    this.root.append(win, this.sr);
    (opts.parent ?? document.body).append(this.root);
  }

  /** Draw the first screen and take the keyboard and the back button (after a subclass has built its own parts). */
  start(): void {
    try {
      this.render();
    } catch (err) {
      this.root.remove();
      throw err;
    }
    window.addEventListener('keydown', this.onKey, true);
    // The Android back button: the same as Escape (drop a grabbed card, else leave).
    this.unback = pushBack(() => this.onBack());
    this.focusFirst();
  }

  /** The Android back button: drop a grabbed card, else leave. */
  protected onBack(): void {
    if (this.grabbed) this.drop();
    else this.close();
  }

  // ---- lifecycle

  protected close(): void {
    this.unback();
    window.removeEventListener('keydown', this.onKey, true);
    this.root.remove();
    if (this.before instanceof HTMLElement && this.before.isConnected) this.before.focus();
    this.resolve(this.s);
  }

  protected set(next: S.Screen): void {
    const ended = !S.finished(this.s) && S.finished(next);
    const answered = this.s.phase === 'answer' && next.phase === 'review' && next.last !== null;
    // the turn layer: the opponent moved in this step (a new event object), so its hit shows too
    const foe = next.turns?.foe && next.turns.foe !== this.s.turns?.foe ? next.turns.foe : null;
    this.s = next;
    if (ended) this.lines.splice(0, this.lines.length, ...this.opts.record(next.state.status === 'won' ? 'won' : 'lost'));
    this.render();
    if (answered) this.hitEffects(next.last!);
    if (foe) this.foeEffects(foe, answered);
  }

  protected say(text: string): void {
    this.sr.textContent = '';
    // a new node each time, so a screen reader announces a repeat as well
    this.sr.append(el('span', undefined, text));
  }

  // ---- rendering

  protected render(): void {
    const { t, s } = this;
    const kind = s.battle.spec.kind;
    this.root.dataset.phase = s.phase;
    this.title.textContent = `${t(S.KIND_KEY[kind])} · ${this.opts.attacker}`;
    const v = s.view;
    // in review the turn just played is still the one shown (endTurn already counted on to the next)
    const turnNo = s.turns ? s.turns.ts.turn - (s.phase === 'review' && s.state.status === 'active' ? 1 : 0) : 0;
    this.round.textContent = v && s.phase !== 'end' ? (s.turns ? t('ui.battle.turn.header', { turn: turnNo, n: v.number, of: v.of }) : t('ui.battle.round', { n: v.number, of: v.of })) : '';
    this.renderBoard();
    this.renderLog();
    this.renderScene();
    this.renderSide();
    const atEnd = s.phase === 'end';
    this.log.hidden = atEnd;
    this.board.hidden = this.board.hidden || atEnd;
    this.answer.hidden = atEnd;
    this.end.hidden = !atEnd;
    if (atEnd) this.renderEnd();
    else this.renderAnswer();
  }

  protected renderBoard(): void {
    const { t } = this;
    const design = this.s.battle.spec.kind === 'design';
    const { notes, proposal } = S.whiteboard(this.s);
    // Other kinds show a proposal to judge on the board too; only interviews keep it up, and
    // only once something is written on it (the war room's own whiteboard stands in until then).
    this.board.hidden = proposal.length === 0 && (!design || notes.length === 0);
    this.board.replaceChildren();
    if (this.board.hidden) return;
    // While a proposal is judged it has the board to itself; the requirements come back after.
    if (design && proposal.length === 0) {
      this.board.append(el('h3', undefined, t('ui.battle.whiteboard')));
      const ul = el('ul');
      for (const k of notes) ul.append(el('li', undefined, S.boardText(t(k))));
      this.board.append(ul);
    }
    if (proposal.length > 0) {
      const box = el('div', 'nb-proposal');
      box.append(el('h3', undefined, `${t('ui.battle.whiteboard')} · ${t('ui.battle.proposal')}`));
      const ul = el('ul');
      for (const k of proposal) ul.append(el('li', undefined, S.boardText(t(k))));
      box.append(ul);
      this.board.append(box);
    }
  }

  protected renderLog(): void {
    const { t } = this;
    const entries = this.s.transcript;
    if (entries.length < this.shown) {
      // a retry: a fresh transcript
      this.log.replaceChildren();
      this.shown = 0;
    }
    let firstNew: El | null = null;
    for (let i = this.shown; i < entries.length; i++) {
      const e = entries[i]!;
      const prev = entries[i - 1];
      switch (e.kind) {
        case 'announce':
          this.log.append(el('p', 'nb-announce', t(e.text)));
          break;
        case 'encounter':
          // read by screen readers, and shown where the war room has no caption (landscape phones)
          this.log.append(el('p', 'nb-enc-line', this.encounter()));
          // what wins (the pass mark, a Tech Leader's knock-out rule): only in the first fight of its kind
          {
            const rule = this.ruleLine();
            if (rule) this.log.append(el('p', 'nb-narr nb-pass-rule', rule));
          }
          break;
        case 'narration':
          this.log.append(el('p', 'nb-narr', t(e.text)));
          break;
        case 'phase':
          // a Tech Leader changes gear (docs/explanation/world-map.md, Phases)
          this.log.append(el('p', 'nb-narr nb-phase', t(e.text)));
          break;
        case 'attack': {
          // the opponent's move: an alert line from the incident's screen, or the person's own words
          if (F.lookOf(this.s.battle.spec.kind) === 'screen') {
            this.log.append(el('p', 'nb-alert', t(e.text)));
            break;
          }
          const row = el('div', 'nb-msg nb-them nb-attack');
          const face = el('div', 'nb-face');
          face.setAttribute('aria-hidden', 'true');
          const pic = this.opts.portrait();
          if (pic) face.append(pic);
          const bubble = el('div', 'nb-bubble');
          bubble.append(el('span', 'nb-who', this.opts.speaker), el('strong', 'nb-attack-line', t(e.text)));
          row.append(face, bubble);
          this.log.append(row);
          break;
        }
        case 'attacker': {
          const first = prev?.kind !== 'attacker' && !(prev?.kind === 'attack' && F.lookOf(this.s.battle.spec.kind) === 'person');
          const row = el('div', 'nb-msg nb-them');
          const face = el('div', first ? 'nb-face' : 'nb-face nb-blank');
          face.setAttribute('aria-hidden', 'true');
          const pic = first ? this.opts.portrait() : null;
          if (pic) face.append(pic);
          const bubble = el('div', 'nb-bubble');
          if (first) bubble.append(el('span', 'nb-who', this.opts.speaker));
          bubble.append(el('span', undefined, t(e.text)));
          row.append(face, bubble);
          this.log.append(row);
          break;
        }
        case 'answer': {
          const row = el('div', 'nb-msg nb-you');
          const bubble = el('div', 'nb-bubble');
          bubble.append(el('span', 'nb-who', t('ui.battle.you')));
          if (e.typed) {
            // a typed line, as typed: never a locale key
            const code = el('code', 'nb-typed', `$ ${e.texts[0] ?? ''}`);
            bubble.append(code);
          } else if (e.ordered) {
            const ol = el('ol');
            for (const k of e.texts) ol.append(el('li', undefined, t(k)));
            bubble.append(ol);
          } else if (e.texts.length > 1) {
            const ul = el('ul');
            for (const k of e.texts) ul.append(el('li', undefined, t(k)));
            bubble.append(ul);
          } else bubble.append(el('span', undefined, t(e.texts[0] ?? '')));
          row.append(bubble);
          const mine = this.opts.myPortrait?.() ?? null;
          if (mine) {
            const face = el('div', 'nb-face');
            face.setAttribute('aria-hidden', 'true');
            face.append(mine);
            row.append(face);
          }
          this.log.append(row);
          break;
        }
        case 'turn': {
          // a new turn, and who is quicker in it (the turn layer)
          const who = e.foeFirst ? t('ui.battle.turn.foe_first', { name: this.foeName() }) : t('ui.battle.turn.you_first');
          this.log.append(el('p', 'nb-turn', `${t('ui.battle.turn.n', { n: e.n })} · ${who}`));
          break;
        }
        case 'foe': {
          // the opponent's move: its name, what it does, what it cost and the status it brought
          const row = el('div', 'nb-msg nb-them nb-foe-move');
          const face = el('div', 'nb-face');
          face.setAttribute('aria-hidden', 'true');
          const pic = F.lookOf(this.s.battle.spec.kind) === 'person' ? this.opts.portrait() : null;
          if (pic) face.append(pic);
          const bubble = el('div', 'nb-bubble');
          bubble.append(el('span', 'nb-who', this.opts.speaker), el('strong', 'nb-move-name', t(e.name)), ' ', el('span', undefined, t(e.line)));
          const fx: string[] = [];
          if (e.confidence !== 0) fx.push(t('ui.battle.delta', { label: t('ui.battle.confidence'), value: e.confidence }));
          if (e.mod > 1) fx.push(t('ui.battle.turn.boost', { mod: e.mod }));
          if (e.status) fx.push(t('ui.battle.turn.status_on', { status: t(T.statusKey(e.status)) }));
          if (fx.length > 0) bubble.append(el('span', 'nb-move-fx', fx.join(' · ')));
          row.append(face, bubble);
          this.log.append(row);
          break;
        }
        case 'item': {
          const line = [t('ui.battle.item.coffee_used')];
          if (e.confidence !== 0) line.push(t('ui.battle.delta_up', { label: t('ui.battle.confidence'), value: e.confidence }));
          if (e.cured) line.push(t('ui.battle.turn.status_off', { status: t(T.statusKey('fatigue')) }));
          this.log.append(el('p', 'nb-narr nb-item-line', line.join(' · ')));
          break;
        }
        case 'drain':
          this.log.append(el('p', 'nb-narr nb-drain', `${t(T.statusKey('fatigue'))}: ${t('ui.battle.delta', { label: t('ui.battle.confidence'), value: e.confidence })}`));
          break;
        case 'haiku': {
          // three short lines, then what they did: a card struck out, the first step set, or the tool named
          const box = el('div', 'nb-haiku');
          box.append(el('p', 'nb-haiku-title', t('ui.battle.item.haiku')));
          for (const k of e.lines) box.append(el('p', 'nb-haiku-line', t(k)));
          const what = e.haiku.kind === 'strike' ? 'ui.battle.haiku.struck' : e.haiku.kind === 'first' ? 'ui.battle.haiku.set_first' : 'ui.battle.haiku.the_tool';
          const done = el('p', 'nb-haiku-did');
          done.append(`${t(what)} `);
          if (e.haiku.kind === 'tool') done.append(el('code', 'nb-typed', e.text ?? ''));
          else done.append(el(e.haiku.kind === 'strike' ? 's' : 'span', undefined, t(e.text ?? '')));
          box.append(done);
          this.log.append(box);
          break;
        }
        case 'note': {
          const note = el('div', 'nb-note');
          const head = el('p');
          head.append(this.mark(e.grade));
          if (e.crit) head.append(' ', el('span', 'nb-crit-word', `· ${t('ui.battle.crit')}`));
          const deltas = this.deltas(e.confidence, e.pressure);
          if (deltas) head.append(' ', el('span', 'nb-delta', `· ${deltas}`));
          note.append(head);
          if (e.shown !== undefined) note.append(this.shownLine(e.shown));
          for (const k of e.explanations) note.append(el('p', undefined, t(k)));
          this.log.append(note);
          break;
        }
      }
    }
    if (entries.length > this.shown) {
      firstNew = (this.log.children[this.log.children.length - (entries.length - this.shown)] as El | undefined) ?? null;
      this.shown = entries.length;
      // Show what is new from its top (the answer and its explanation, or the next question),
      // so nothing new starts above the fold. Runs after layout, once the cards have their size.
      // While a question waits for an answer, the question itself (the last line) stays in view
      // even when the intro above it does not fit.
      const target = firstNew;
      const asking = this.s.phase === 'answer';
      requestAnimationFrame(() => {
        if (!target) return;
        let top = target.offsetTop - this.log.offsetTop - 8;
        const last = this.log.lastElementChild as HTMLElement | null;
        if (asking && last) top = Math.max(top, last.offsetTop + last.offsetHeight - this.log.offsetTop - this.log.clientHeight + 8);
        this.log.scrollTop = Math.max(0, top);
      });
    }
  }

  /** After a command round's answer that was not perfect: one right line, as a command. */
  protected shownLine(cmd: string): El {
    const p = el('p', 'nb-shown');
    p.append(`${this.t('ui.battle.command_answer')} `, el('code', 'nb-typed', `$ ${cmd}`));
    return p;
  }

  protected mark(grade: Grade): El {
    return el('span', `nb-mark nb-g-${grade}`, `${S.GRADE_MARK[grade]} ${this.t(S.GRADE_KEY[grade])}`);
  }

  protected deltas(confidence: number, pressure: number): string {
    const { t } = this;
    const parts: string[] = [];
    if (pressure !== 0) parts.push(t('ui.battle.delta', { label: this.hpLabel(), value: pressure }));
    if (confidence !== 0) parts.push(t('ui.battle.delta', { label: t('ui.battle.confidence'), value: confidence }));
    return parts.join(' · ');
  }

  /** The opponent's meter label: the battle's own ("Scope", "Error rate") or the kind's. */
  protected hpLabel(): string {
    return this.t(F.opponentOf(this.s.quest, this.s.battle.spec).meter);
  }

  /** The opponent's name on its plate: the battle's own, else the giver's name. */
  protected foeName(): string {
    const key = F.opponentOf(this.s.quest, this.s.battle.spec).name;
    return key ? this.t(key) : this.opts.speaker;
  }

  /** A plate in the war room: a name, a meter label and number, and a square segmented gauge. */
  protected plate(cls: string): Plate {
    const root = el('div', `nb-meter ${cls}`);
    root.setAttribute('role', 'meter');
    root.setAttribute('aria-valuemin', '0');
    const head = el('div', 'nb-meter-head');
    const who = el('span', 'nb-plate-who');
    const label = el('span', 'nb-plate-label');
    const value = el('span', 'nb-value');
    head.append(who, label, value);
    const gauge = el('div', 'nb-gauge');
    gauge.setAttribute('aria-hidden', 'true');
    const fill = el('div', 'nb-fill');
    // the pass mark on the player's gauge (src/core/pass.ts); hidden on the opponent's
    const mark = el('i', 'nb-passmark');
    mark.hidden = true;
    gauge.append(fill, mark);
    root.append(head, gauge);
    return { root, who, label, value, fill, mark };
  }

  /** A plate's meter. `pass`: the player's, written as the score in percent with the pass mark. */
  protected setPlate(p: Plate, who: string, label: string, value: number, max: number, tone: string, pass?: { score: number; need: number }): void {
    p.root.setAttribute('aria-label', `${who}: ${label}`);
    p.root.setAttribute('aria-valuemax', String(max));
    p.root.setAttribute('aria-valuenow', String(value));
    p.who.textContent = who;
    p.label.textContent = label;
    p.value.textContent = pass ? `${pass.score}%` : String(value);
    if (pass) p.root.setAttribute('aria-valuetext', this.t('ui.battle.score_now', pass));
    p.fill.className = `nb-fill ${tone}`;
    // the player's fill is the score itself, so it never reaches the tick on a failing number
    p.fill.style.width = `${pass ? pass.score : max > 0 ? Math.round((value / max) * 100) : 0}%`;
    p.mark.hidden = !pass;
    if (pass) {
      p.mark.style.left = `${pass.need}%`;
      p.mark.title = this.t('ui.battle.pass_mark', { need: pass.need });
    }
  }

  // ---- the war room

  protected buildScene(): Scene {
    const kind = this.s.battle.spec.kind;
    const look = F.lookOf(kind);
    const root = el('section', `nb-scene nb-look-${look} nb-kind-${kind}`);
    root.setAttribute('aria-label', this.t('ui.battle.scene'));
    // the room itself is decoration: what it says is in the transcript and on the plates
    const stage = el('div', 'nb-stage');
    stage.setAttribute('aria-hidden', 'true');
    const wall = el('div', 'nb-wall');
    // the prop on the wall behind the opponent: a whiteboard, a meeting screen, or the incident's monitor
    const prop = el('div', `nb-prop nb-prop-${kind}`);
    const monName = el('span', 'nb-mon-name');
    const graph = el('div', 'nb-graph');
    if (look === 'screen') {
      const bar = el('div', 'nb-mon-bar');
      bar.append(monName, el('span', 'nb-mon-live', '● LIVE'));
      prop.append(bar, graph);
    } else {
      for (let i = 0; i < 3; i++) prop.append(el('i'));
    }
    const foe = el('div', 'nb-foe');
    const pic = look === 'person' ? (this.opts.figure?.() ?? null) : null;
    if (pic) foe.append(pic);
    // an opponent that gives in (outro.concede, Vonk's apology) sulks: a small "…" over its head
    const sulk = el('span', 'nb-sulk', '…');
    sulk.hidden = true;
    foe.append(sulk);
    const table = el('div', 'nb-table');
    const stamp = el('span', 'nb-stamp');
    stamp.hidden = true;
    wall.append(prop);
    stage.append(wall, foe, table, stamp);
    const caption = el('div', 'nb-caption');
    caption.setAttribute('aria-hidden', 'true');
    const plates = el('div', 'nb-plates');
    const foePlate = this.plate('nb-foe-meter');
    const myPlate = this.plate('nb-my-meter');
    // the turn layer: the player's statuses, in words, under their plate
    const statuses = el('p', 'nb-statuses');
    statuses.hidden = true;
    myPlate.root.append(statuses);
    plates.append(foePlate.root, myPlate.root);
    root.append(stage, caption, plates);
    return { root, stage, foe, sulk, caption, graph, monName, stamp, foePlate, myPlate, statuses };
  }

  protected renderScene(): void {
    const { t, s } = this;
    const sc = this.scene;
    const kind = s.battle.spec.kind;
    const max = s.battle.max;
    const name = this.foeName();
    this.setPlate(sc.foePlate, name, this.hpLabel(), s.state.pressure, max.pressure, 'nb-them');
    // a Tech Leader's fight has no pass mark: the plate shows Confidence itself
    const pass = S.hasPassMark(s) ? S.scoreOf(s) : undefined;
    this.setPlate(sc.myPlate, t('ui.battle.you'), t('ui.battle.confidence'), s.state.confidence, max.confidence, `nb-${S.confidenceTone(s.state.confidence, max.confidence)}`, pass);
    sc.monName.textContent = name;

    // the incident's monitor draws the opponent's meter after every answer of this try
    if (F.lookOf(kind) === 'screen') {
      const deltas = s.transcript.flatMap((e) => (e.kind === 'note' ? [e.pressure] : []));
      const points = F.trail(max.pressure, deltas);
      sc.graph.replaceChildren(
        ...points.map((v, i) => {
          const b = el('i', i === points.length - 1 ? 'nb-now' : undefined);
          b.style.height = `${Math.max(4, Math.round((v / max.pressure) * 100))}%`;
          return b;
        }),
      );
    }

    // the turn layer: statuses in words, with the turns each has left
    const st = s.turns && s.phase !== 'end' ? s.turns.ts.statuses : [];
    sc.statuses.hidden = st.length === 0;
    sc.statuses.textContent = st.map((x) => (T.STATUSES[x.id].untilAnswer ? t(T.statusKey(x.id)) : `${t(T.statusKey(x.id))} (${x.turns})`)).join(' · ');

    // the caption: the opening line on a fresh try, the opponent's move each turn, the hit after an answer
    const cap = sc.caption;
    cap.replaceChildren();
    cap.className = 'nb-caption';
    const foeMove = s.turns?.foe ?? null;
    if (s.turns && (s.phase === 'act' || (s.phase === 'answer' && foeMove && s.turns.ts.foeFirst)) && s.view) {
      // a turn-based fight's turn: the opening line on a fresh try, a quicker opponent's move, then the question
      if (s.state.log.length === 0 && s.turns.ts.turn === 1) cap.append(el('p', 'nb-encounter', this.encounter()));
      if (foeMove && s.turns.ts.foeFirst) {
        if (foeMove.confidence !== 0 || foeMove.status) cap.classList.add('nb-cap-miss');
        cap.append(el('p', 'nb-move-line', `${t(foeMove.move.name)}: ${t(foeMove.move.line)}`));
        if (foeMove.confidence !== 0) cap.append(el('p', 'nb-hit-deltas', t('ui.battle.delta', { label: t('ui.battle.confidence'), value: foeMove.confidence })));
      } else cap.append(el('p', 'nb-move-line', t(F.attackOf(s.quest, s.view.round))));
    } else if (s.turns && s.phase === 'review' && !s.last) {
      // after a coffee, or a quicker opponent's move that ended the fight
      const item = [...s.transcript].reverse().find((e) => e.kind === 'item');
      if (item && item.kind === 'item' && !S.finished(s)) cap.append(el('p', 'nb-hit-line nb-g-best', t('ui.battle.item.coffee_used')));
      if (foeMove) {
        cap.append(el('p', 'nb-move-line', `${t(foeMove.move.name)}: ${t(foeMove.move.line)}`));
        if (foeMove.confidence !== 0) cap.append(el('p', 'nb-hit-deltas', t('ui.battle.delta', { label: t('ui.battle.confidence'), value: foeMove.confidence })));
      }
    } else if (s.phase === 'answer' && s.view) {
      if (s.state.log.length === 0) cap.append(el('p', 'nb-encounter', this.encounter()));
      cap.append(el('p', 'nb-move-line', t(F.attackOf(s.quest, s.view.round))));
    } else if (s.phase === 'review' && s.last) {
      const hit = F.hitOf(s.last);
      cap.classList.add(`nb-cap-${hit}`);
      const head = el('p', 'nb-hit-line');
      head.append(this.mark(s.last.grade));
      if (s.last.crit) head.append(' ', el('span', 'nb-crit-word', `· ${t('ui.battle.crit')}`));
      cap.append(head);
      const deltas = this.deltas(s.last.confidence, s.last.pressure);
      if (deltas) cap.append(el('p', 'nb-hit-deltas', deltas));
      // a slower opponent moved after the answer: its move under the hit
      if (foeMove && s.turns?.foeAfter) {
        cap.append(el('p', 'nb-move-line', `${t(foeMove.move.name)}: ${t(foeMove.move.line)}`));
        if (foeMove.confidence !== 0) cap.append(el('p', 'nb-hit-deltas', t('ui.battle.delta', { label: t('ui.battle.confidence'), value: foeMove.confidence })));
      }
    } else if (s.phase === 'end') {
      const won = s.state.status === 'won';
      cap.append(el('p', won ? 'nb-hit-line nb-g-best' : 'nb-hit-line nb-g-weak', `${won ? '✓' : '✗'} ${t(won ? 'ui.battle.won' : S.hasPassMark(s) ? 'ui.battle.lost' : 'ui.battle.leader.lost')}`));
      // the opponent gives in: its first line (Vonk: "You are right, I am sorry.") under the verdict
      const sorry = S.conceded(s)[0];
      if (sorry) cap.append(el('p', 'nb-concede-line', `${this.opts.speaker}: ${t(sorry)}`));
      const line = S.scoreLine(s);
      if (line) cap.append(el('p', 'nb-hit-deltas', t(line.key, line.vars)));
    }
    const won = s.phase === 'end' && s.state.status === 'won';
    sc.stamp.hidden = !won;
    sc.stamp.textContent = won ? t(F.stampKey(kind)) : '';
    sc.root.classList.toggle('nb-won', won);
    // giving in: the figure slumps and greys, the lantern's sparks go out, a "…" over its head
    const gaveIn = s.phase === 'end' && S.conceded(s).length > 0;
    sc.root.classList.toggle('nb-conceded', gaveIn);
    sc.sulk.hidden = !gaveIn;
  }

  /** The line that opens the fight: the battle's own, or the kind's with the opponent's name. */
  protected encounter(): string {
    return this.t(F.opponentOf(this.s.quest, this.s.battle.spec, this.opts.wild).encounter, { name: this.foeName() });
  }

  /** Short effects after an answer (never with reduced motion: CSS turns them off, the numbers stay). */
  protected hitEffects(r: S.Screen['last'] & object): void {
    const sc = this.scene;
    const hit = F.hitOf(r);
    const replay = (node: HTMLElement, cls: string) => {
      node.classList.remove(cls);
      void node.offsetWidth; // restart the animation
      node.classList.add(cls);
    };
    this.clearFx();
    if (hit === 'crit' || hit === 'hit' || hit === 'partial') replay(sc.root, hit === 'crit' ? 'nb-fx-crit' : 'nb-fx-hit');
    if (hit === 'miss' || hit === 'partial') replay(sc.root, 'nb-fx-miss');
    if (r.pressure !== 0) this.pop(sc.foePlate.root, r.pressure, hit === 'crit' ? 'nb-pop nb-pop-crit' : 'nb-pop');
    if (r.confidence !== 0) this.pop(sc.myPlate.root, r.confidence, 'nb-pop nb-pop-hurt');
  }

  /** The opponent's move hit the player (the turn layer): their plate shakes and shows what it cost. */
  protected foeEffects(e: T.FoeEvent, after: boolean): void {
    const sc = this.scene;
    if (!after) this.clearFx();
    if (e.confidence === 0) return;
    sc.root.classList.remove('nb-fx-miss');
    void sc.root.offsetWidth;
    sc.root.classList.add('nb-fx-miss');
    this.pop(sc.myPlate.root, e.confidence, 'nb-pop nb-pop-hurt nb-pop-foe');
  }

  /** Drop the last answer's effects: a quick next answer or a retry starts clean. */
  protected clearFx(): void {
    const root = this.scene.root;
    for (const c of ['nb-fx-hit', 'nb-fx-crit', 'nb-fx-miss']) root.classList.remove(c);
    for (const p of root.querySelectorAll('.nb-pop')) p.remove();
  }

  protected pop(plate: HTMLElement, value: number, cls: string): void {
    const p = el('span', cls, `−${Math.abs(value)}`);
    p.setAttribute('aria-hidden', 'true');
    plate.append(p);
    setTimeout(() => p.remove(), 1400);
  }

  protected renderSide(): void {
    const { t, s } = this;
    const hints = s.phase === 'answer' && s.view ? s.view.hints : [];
    this.hintToggle.hidden = hints.length === 0;
    this.hintToggle.textContent = `? ${hints.length}`;
    this.hintToggle.setAttribute('aria-label', t('ui.battle.hints_count', { n: hints.length }));
    this.body.classList.toggle('nb-nohints', hints.length === 0);
    this.side.replaceChildren();
    if (hints.length > 0) {
      const box = el('section', 'nb-hints');
      box.append(
        el('h3', undefined, t('ui.battle.hint')),
        ...hintCards(hints, {
          t,
          ...(this.opts.hints ? { gate: this.opts.hints } : {}),
          text: (k) => t(questKey(s.quest, k)),
          changed: () => this.renderSide(),
        }),
      );
      this.side.append(box);
    }
  }

  protected button(label: string, onClick: () => void, primary = false): HTMLButtonElement {
    const b = el('button', primary ? 'nb-btn nb-primary' : 'nb-btn', label);
    b.type = 'button';
    b.addEventListener('click', onClick);
    return b;
  }

  protected renderAnswer(): void {
    const { t, s } = this;
    const focusedId = (document.activeElement as HTMLElement | null)?.dataset?.id ?? null;
    const focusedArrow = (document.activeElement as HTMLElement | null)?.dataset?.arrow ?? null;
    this.answer.replaceChildren();
    if (s.phase === 'review') {
      const foot = el('div', 'nb-foot');
      const go = this.button(t(S.finished(s) ? 'ui.battle.debrief' : 'ui.battle.continue'), () => {
        this.set(S.next(this.s));
        if (this.s.phase === 'answer') this.focusFirst();
      }, true);
      go.dataset.action = 'continue';
      foot.append(go);
      this.answer.append(foot);
      return;
    }
    if (s.phase === 'act') {
      this.answer.append(s.turns?.menu === 'items' ? this.backpack() : this.actions());
      return;
    }
    const v = s.view;
    if (!v) return;
    const ins = S.instructionOf(v);
    const instr = el('p', 'nb-instr');
    instr.id = 'nb-instr';
    // one move for every card: said once, before the instruction; else each card wears its own
    const shared = this.sharedMove(v.round, v.cards);
    if (shared) instr.append(this.chip(shared), ' ');
    instr.append(t(ins.key, ins.params));
    this.answer.append(instr);
    const mode = S.interactionOf(v.round);
    const send = this.button(t('ui.battle.send'), () => this.send(), true);
    if (mode === 'order') this.answer.append(this.orderList(v.round));
    else if (mode === 'type') {
      // a haiku named the tool: say so over the prompt (the line is still the player's to type)
      const h = s.turns?.haiku;
      if (h?.kind === 'tool') {
        const clue = el('p', 'nb-clue');
        clue.append(`${t('ui.battle.haiku.the_tool')} `, el('code', 'nb-typed', h.word));
        this.answer.append(clue);
      }
      this.answer.append(this.commandLine(send));
    }
    else this.answer.append(this.pickList(mode));

    const foot = el('div', 'nb-foot');
    const count = el('span', 'nb-count');
    if (mode === 'many') count.textContent = t('ui.battle.picked', { n: s.selection.length, of: v.pick });
    send.dataset.action = 'send';
    send.disabled = !S.canSend(s);
    // a turn-based fight: back to the actions (a coffee first, say); nothing is answered yet
    if (s.turns) {
      const backBtn = this.button(t('ui.battle.turn.back'), () => {
        this.set(S.back(this.s));
        this.focusFirst();
      });
      backBtn.dataset.action = 'back';
      foot.append(backBtn);
    }
    foot.append(count, send);
    this.answer.append(foot);
    if (mode === 'type') return;

    // keep the keyboard where it was across a redraw
    if (!focusedId) return;
    const item = this.answer.querySelector<HTMLElement>(`[data-id="${CSS.escape(focusedId)}"]`);
    if (!item) return;
    this.rove(item);
    const arrow = focusedArrow ? item.querySelector<HTMLButtonElement>(`[data-arrow="${focusedArrow}"]`) : null;
    if (arrow && !arrow.disabled) arrow.focus();
    else item.focus();
  }

  /** The turn layer's actions, in a row: Answer, the backpack, Walk away (our own words; DESIGN.md, The fight). */
  protected actions(): El {
    const { t, s } = this;
    const box = el('div', 'nb-actions-row');
    box.setAttribute('role', 'group');
    box.setAttribute('aria-label', t('ui.battle.turn.actions'));
    const answer = this.button(t('ui.battle.turn.answer'), () => {
      this.set(S.choose(this.s, 'answer'));
      this.focusFirst();
    }, true);
    answer.dataset.action = 'answer';
    const items = S.carried(s, T.COFFEE);
    const pack = this.button(t('ui.battle.turn.backpack', { n: items }), () => {
      this.set(S.choose(this.s, 'items'));
      this.focusFirst();
    });
    pack.dataset.action = 'backpack';
    const away = this.button(t('ui.battle.turn.walk_away'), () => this.close());
    away.dataset.action = 'walk-away';
    box.append(answer, pack, away);
    const wrap = el('div', 'nb-act');
    // the question stands above; no generic "your move" line under it (Mark, 16 Dec 2026)
    wrap.append(box);
    return wrap;
  }

  /** The rule of the fight, translated, or null when it is not said: not asked for (OverlayOptions.explainRule), or
   *  a second try (Try again, Practice again, or a fight closed and opened again), which has heard it already. */
  protected ruleLine(s: S.Screen = this.s): string | null {
    if (this.opts.explainRule === false || s.state.attempt > 0) return null;
    return S.hasPassMark(s) ? this.t('ui.battle.pass_rule', { need: s.battle.need }) : this.t('ui.battle.leader.rule', { name: this.foeName(), meter: this.hpLabel() });
  }

  /** The backpack: coffee (carried) and the haiku hint (an AI token), each with what it does and costs. */
  protected backpack(): El {
    const { t, s } = this;
    const wrap = el('div', 'nb-act nb-pack');
    wrap.append(el('p', 'nb-instr', t('ui.battle.turn.backpack_title')));
    const list = el('ul', 'nb-pack-list');
    // coffee: heals and ends on-call fatigue; it takes the action
    const n = S.carried(s, T.COFFEE);
    const coffee = el('li', 'nb-pack-item');
    const cText = el('div', 'nb-pack-text');
    cText.append(el('strong', undefined, t('ui.battle.item.coffee', { n })), el('span', undefined, t('ui.battle.item.coffee_does', { heal: T.COFFEE_HEAL })));
    if (n === 0) cText.append(el('span', 'nb-pack-none', t('ui.battle.item.coffee_none')));
    const drink = this.button(t('ui.battle.item.use'), () => {
      const next = S.useCoffee(this.s);
      if (next === this.s) return;
      this.opts.useItem?.(T.COFFEE);
      this.set(next);
      this.focusFirst();
    });
    drink.dataset.action = 'coffee';
    // two buttons say Use: each is described by its item, so a screen reader hears which
    cText.id = 'nb-pack-coffee';
    drink.setAttribute('aria-describedby', cText.id);
    drink.setAttribute('aria-label', `${t('ui.battle.item.use')}: ${t('ui.battle.item.coffee', { n })}`);
    drink.disabled = n === 0;
    coffee.append(cText, drink);
    // the haiku hint: an AI token through the same gate as every hint; no action spent
    const haiku = el('li', 'nb-pack-item');
    const hText = el('div', 'nb-pack-text');
    hText.append(el('strong', undefined, t('ui.battle.item.haiku')), el('span', undefined, t('ui.battle.item.haiku_does')));
    const key = s.view ? haikuKey(s.view.round.id) : '';
    const offer = this.opts.hints && key ? this.opts.hints.offer(key) : ({ kind: 'free' } as const);
    const price = offerText(t, offer);
    if (price) hText.append(el('span', 'nb-pack-price', price));
    const can = S.canHaiku(s) && offer.kind !== 'broke';
    if (!S.canHaiku(s)) hText.append(el('span', 'nb-pack-none', t(s.turns?.haiku ? 'ui.battle.item.haiku_used' : 'ui.battle.item.haiku_none')));
    const ask = this.button(t('ui.battle.item.use'), () => {
      if (this.opts.hints && key && !this.opts.hints.ask(key)) return this.say(t('ui.hint.broke'));
      this.set(S.useHaiku(this.s));
      this.focusFirst();
    });
    ask.dataset.action = 'haiku';
    hText.id = 'nb-pack-haiku';
    ask.setAttribute('aria-describedby', hText.id);
    ask.setAttribute('aria-label', `${t('ui.battle.item.use')}: ${t('ui.battle.item.haiku')}`);
    ask.disabled = !can;
    haiku.append(hText, ask);
    list.append(coffee, haiku);
    const backBtn = this.button(t('ui.battle.turn.back'), () => {
      this.set(S.back(this.s));
      this.focusFirst();
    });
    backBtn.dataset.action = 'back';
    const foot = el('div', 'nb-foot');
    foot.append(backBtn);
    wrap.append(list, foot);
    return wrap;
  }

  /**
   * A command round's prompt: one line to type after a `$`, Enter or Send to answer. Typing changes
   * only the selection (S.typeLine) and the Send button, never redraws, so the caret stays put. No
   * autocorrect, capitals or suggestions: a phone keyboard must not "fix" a command.
   */
  protected commandLine(send: HTMLButtonElement): El {
    const { t, s } = this;
    const row = el('div', 'nb-cmdline');
    const dollar = el('label', 'nb-dollar', '$');
    const input = el('input', 'nb-cmd');
    input.id = 'nb-cmd';
    dollar.htmlFor = input.id;
    input.type = 'text';
    input.value = s.selection[0] ?? '';
    input.maxLength = 200;
    input.autocomplete = 'off';
    input.spellcheck = false;
    input.setAttribute('autocapitalize', 'off');
    input.setAttribute('autocorrect', 'off');
    input.setAttribute('enterkeyhint', 'send');
    input.setAttribute('aria-labelledby', 'nb-instr');
    input.placeholder = t('ui.battle.command_placeholder');
    input.tabIndex = 0;
    const q = this.questionId();
    if (q) input.setAttribute('aria-describedby', q);
    input.addEventListener('input', () => {
      this.s = S.typeLine(this.s, input.value);
      send.disabled = !S.canSend(this.s);
    });
    row.append(dollar, input);
    return row;
  }

  /** A move label: the word in a square tag, its colour only a second cue. */
  protected chip(move: NonNullable<ReturnType<typeof F.moveOf>>): El {
    const c = el('span', `nb-move nb-move-${move}`, this.t(F.moveKey(move)));
    // read as "Diagnose: check what changed", not run together
    c.append(el('span', 'nb-sr', ':'));
    return c;
  }

  /** The move every card of this round shares, if they all share one. */
  protected sharedMove(round: BattleRound, cards: readonly string[]): ReturnType<typeof F.moveOf> {
    const kind = this.s.battle.spec.kind;
    const moves = new Set(cards.map((id) => F.moveOf(kind, round, id)));
    return moves.size === 1 ? [...moves][0]! : null;
  }

  protected focusStep(id: string): void {
    const li = this.answer.querySelector<HTMLElement>(`li[data-id="${CSS.escape(id)}"]`);
    if (!li) return;
    this.rove(li);
    li.focus();
  }

  /** One tab stop per list: the item that has (or last had) the keyboard. */
  protected rove(item: HTMLElement): void {
    const siblings = item.parentElement ? [...item.parentElement.children] : [];
    for (const x of siblings) if (x instanceof HTMLElement && x.dataset.id) x.tabIndex = x === item ? 0 : -1;
  }

  protected pickList(mode: 'one' | 'many'): El {
    const { t, s } = this;
    const v = s.view!;
    const list = el('div', 'nb-cards');
    list.setAttribute('role', mode === 'one' ? 'radiogroup' : 'group');
    list.setAttribute('aria-labelledby', 'nb-instr');
    const q = this.questionId();
    if (q) list.setAttribute('aria-describedby', q);
    const full = S.full(s);
    const shared = this.sharedMove(v.round, v.cards);
    v.cards.forEach((id, i) => {
      const picked = s.selection.includes(id);
      // struck out by a haiku hint (the turn layer): still readable, never pickable
      const out = S.struck(s, id);
      const card = el('button', out ? 'nb-card nb-struck' : 'nb-card');
      card.type = 'button';
      card.dataset.id = id;
      if (out) card.setAttribute('aria-disabled', 'true');
      card.setAttribute('role', mode === 'one' ? 'radio' : 'checkbox');
      card.setAttribute('aria-checked', String(picked));
      if (full && !picked) card.setAttribute('aria-disabled', 'true');
      // one tab stop for the group; arrows move inside it
      const anchor = s.selection[0] ?? v.cards[0];
      card.tabIndex = id === anchor ? 0 : -1;
      const tick = mode === 'one' ? (picked ? '(•)' : '( )') : picked ? '[✓]' : '[ ]';
      const tickEl = el('span', 'nb-tick', tick);
      tickEl.setAttribute('aria-hidden', 'true');
      card.append(tickEl);
      const text = el('span', 'nb-card-text');
      const move = shared ? null : F.moveOf(s.battle.spec.kind, v.round, id);
      if (move) text.append(this.chip(move), ' ');
      text.append(t(questKey(s.quest, S.cardText(v.round, id))));
      if (out) text.append(el('span', 'nb-sr', ` (${t('ui.battle.haiku.struck_sr')})`));
      card.append(text);
      card.setAttribute('aria-posinset', String(i + 1));
      card.setAttribute('aria-setsize', String(v.cards.length));
      card.addEventListener('click', () => {
        const next = S.toggle(this.s, id);
        if (next === this.s && full && !picked) this.say(t('ui.battle.picked', { n: s.selection.length, of: v.pick }));
        this.set(next);
        this.answer.querySelector<HTMLElement>(`[data-id="${CSS.escape(id)}"]`)?.focus();
      });
      list.append(card);
    });
    return list;
  }

  protected orderList(round: BattleRound): El {
    const { t, s } = this;
    const n = s.selection.length;
    const help = el('p', 'nb-sr', t('ui.battle.order_help'));
    help.id = 'nb-order-help';
    const wrap = el('div', 'nb-cards-wrap');
    const ol = el('ol', 'nb-cards');
    ol.setAttribute('aria-labelledby', 'nb-instr');
    const q = this.questionId();
    ol.setAttribute('aria-describedby', q ? `${q} nb-order-help` : 'nb-order-help');
    s.selection.forEach((id, i) => {
      const text = t(questKey(s.quest, S.cardText(round, id)));
      const li = el('li', this.grabbed === id ? 'nb-step nb-grabbed' : 'nb-step');
      li.dataset.id = id;
      li.tabIndex = (this.grabbed ?? s.selection[0]) === id ? 0 : -1;
      li.setAttribute('aria-label', t('ui.battle.step', { n: i + 1, of: n, text }));
      if (this.grabbed === id) li.setAttribute('aria-current', 'true');
      // grabbed: a different handle and a visible word, not only a colour
      const handle = el('span', 'nb-handle', this.grabbed === id ? '⇅' : '⠿');
      handle.setAttribute('aria-hidden', 'true');
      handle.addEventListener('pointerdown', (e) => this.dragStart(e, ol, id));
      const up = el('button', 'nb-arrow', '↑');
      up.type = 'button';
      up.tabIndex = -1;
      up.dataset.arrow = 'up';
      up.disabled = i === 0;
      up.setAttribute('aria-label', t('ui.battle.move_up'));
      up.addEventListener('click', () => this.moveBy(id, -1, false));
      const down = el('button', 'nb-arrow', '↓');
      down.type = 'button';
      down.tabIndex = -1;
      down.dataset.arrow = 'down';
      down.disabled = i === n - 1;
      down.setAttribute('aria-label', t('ui.battle.move_down'));
      down.addEventListener('click', () => this.moveBy(id, 1, false));
      const stepText = el('span', 'nb-step-text');
      const move = this.sharedMove(round, s.selection) ? null : F.moveOf(s.battle.spec.kind, round, id);
      if (move) stepText.append(this.chip(move), ' ');
      stepText.append(text);
      li.append(handle, el('span', 'nb-pos', `${i + 1}.`), stepText);
      if (this.grabbed === id) li.append(el('span', 'nb-moving', t('ui.battle.moving')));
      li.append(up, down);
      ol.append(li);
    });
    wrap.append(help, ol);
    return wrap;
  }

  protected moveBy(id: string, delta: number, keyboard: boolean): void {
    const from = this.s.selection.indexOf(id);
    if (from < 0) return;
    this.set(S.move(this.s, from, from + delta));
    const at = this.s.selection.indexOf(id);
    if (keyboard) this.focusStep(id);
    this.say(this.t('ui.battle.moved', { n: at + 1, of: this.s.selection.length }));
  }

  /** Drag a step by its handle (mouse, pen or finger). The list holds the pointer capture. */
  protected dragStart(e: PointerEvent, ol: HTMLOListElement, id: string): void {
    e.preventDefault();
    ol.setPointerCapture(e.pointerId);
    const dragged = ol.querySelector<HTMLElement>(`li[data-id="${CSS.escape(id)}"]`);
    dragged?.classList.add('nb-dragging');
    const onMove = (m: PointerEvent) => {
      const items = [...ol.querySelectorAll<HTMLElement>('li')];
      const others = items.filter((li) => li.dataset.id !== id);
      let to = others.findIndex((li) => {
        const r = li.getBoundingClientRect();
        return m.clientY < r.top + r.height / 2;
      });
      if (to < 0) to = others.length;
      const ref = others[to] ?? null;
      if (dragged && dragged.nextElementSibling !== ref) ol.insertBefore(dragged, ref);
    };
    const onUp = () => {
      ol.removeEventListener('pointermove', onMove);
      ol.removeEventListener('pointerup', onUp);
      ol.removeEventListener('pointercancel', onUp);
      dragged?.classList.remove('nb-dragging');
      const order = [...ol.querySelectorAll<HTMLElement>('li')].map((li) => li.dataset.id!);
      const from = this.s.selection.indexOf(id);
      const to = order.indexOf(id);
      if (!ol.isConnected || from < 0 || to === from) return;
      this.set(S.move(this.s, from, to));
      this.say(this.t('ui.battle.moved', { n: to + 1, of: order.length }));
    };
    ol.addEventListener('pointermove', onMove);
    ol.addEventListener('pointerup', onUp);
    ol.addEventListener('pointercancel', onUp);
  }

  /** The id of the question on screen (the attacker's latest message), for aria-describedby. */
  protected questionId(): string | null {
    const bubbles = this.log.querySelectorAll<HTMLElement>('.nb-them .nb-bubble');
    const last = bubbles[bubbles.length - 1];
    if (!last) return null;
    last.id ||= `nb-q-${bubbles.length}`;
    return last.id;
  }

  protected send(): void {
    if (!S.canSend(this.s)) return;
    this.grabbed = null;
    this.set(S.send(this.s));
    this.answer.querySelector<HTMLElement>('[data-action="continue"]')?.focus();
  }

  protected renderEnd(): void {
    const { t, s } = this;
    const won = s.state.status === 'won';
    this.end.replaceChildren();
    const box = el('div', won ? 'nb-won' : 'nb-lost');
    box.append(el('p', 'nb-verdict', `${won ? '✓' : '✗'} ${t(won ? 'ui.battle.won' : S.hasPassMark(s) ? 'ui.battle.lost' : 'ui.battle.leader.lost')}`));
    const line = S.scoreLine(s);
    if (line) box.append(el('p', 'nb-score', t(line.key, line.vars)));
    // the opponent's own words when it gives in (Vonk's apology), then the narration
    for (const k of S.conceded(s)) {
      const said = el('p', 'nb-concede');
      said.append(el('span', 'nb-who', this.opts.speaker), el('span', undefined, t(k)));
      box.append(said);
    }
    const outro = won ? s.battle.spec.outro.won : s.battle.spec.outro.lost;
    for (const k of outro) box.append(el('p', undefined, t(questKey(s.quest, k))));
    for (const line of this.lines) box.append(el('p', 'nb-reward', line));
    const actions = el('div', 'nb-actions');
    // a lost Tech Leader fight: no try on the spot, the way back to the last town (the game moves the
    // player there once the overlay closes; docs/explanation/world-map.md, Losing)
    const retreat = this.opts.retreat === false ? null : S.retreatOf(s);
    // a win can be practised again (no second reward); a loss is tried again
    const again = retreat
      ? this.button(t('ui.battle.leader.retreat'), () => this.close(), true)
      : this.button(t(won ? 'ui.battle.practice' : 'ui.battle.retry'), () => {
          this.clearFx();
          this.set(S.retry(this.s));
          this.focusFirst();
        }, !won);
    again.dataset.action = retreat ? 'retreat' : 'retry';
    const close = this.button(t('ui.close'), () => this.close(), won);
    close.dataset.action = 'close';
    // a lost leader fight: Head back, and the café says the rest (nothing is taken); no reassurance here as well
    if (retreat) {
      actions.append(again);
    } else actions.append(again, close);
    box.append(actions);
    this.end.append(box);

    this.end.append(el('h3', undefined, t('ui.battle.debrief')));
    const ol = el('ol', 'nb-debrief');
    // a tab stop, so the keyboard can scroll through the debrief
    ol.tabIndex = 0;
    ol.setAttribute('aria-label', t('ui.battle.debrief'));
    for (const row of s.debrief) {
      const li = el('li');
      li.append(el('p', 'nb-q', t(row.question)));
      const yours = el('p', 'nb-yours');
      yours.append(this.mark(row.grade));
      if (row.crit) yours.append(' ', el('span', 'nb-crit-word', `· ${t('ui.battle.crit')}`));
      if (row.typed) yours.append(` · ${t('ui.battle.you')}: `, el('code', 'nb-typed', `$ ${row.answer[0] ?? ''}`));
      else yours.append(` · ${t('ui.battle.you')}: ${row.answer.map((k) => t(k)).join(row.ordered ? ' → ' : t('ui.list_sep'))}`);
      li.append(yours);
      if (row.shown !== undefined) li.append(this.shownLine(row.shown));
      const why = el('div', 'nb-why');
      for (const k of row.explanations) why.append(el('p', undefined, t(k)));
      li.append(why);
      ol.append(li);
    }
    this.end.append(ol);
    this.end.scrollTop = 0;
    (won || !again.isConnected ? close : again).focus();
  }

  protected focusFirst(): void {
    const target =
      this.answer.querySelector<HTMLElement>('[tabindex="0"]') ??
      this.answer.querySelector<HTMLElement>('button:not([disabled])') ??
      this.end.querySelector<HTMLElement>('button');
    target?.focus();
  }

  // ---- keyboard

  protected onKey = (e: KeyboardEvent): void => {
    // Everything typed while the overlay is open is ours: Phaser (on window, bubbling) never
    // sees it, so the world and the HUD do not act on a key meant for a card or a button.
    e.stopPropagation();
    const target = e.target instanceof HTMLElement ? e.target : null;
    if (e.key === 'Escape') {
      e.preventDefault();
      if (this.grabbed) this.drop();
      else this.close();
      return;
    }
    if (e.key === 'Tab') {
      this.trapTab(e);
      return;
    }
    if (!target || !this.root.contains(target)) {
      if (e.key === 'Enter' || e.key === ' ' || e.key.startsWith('Arrow')) {
        e.preventDefault();
        this.focusFirst();
      }
      return;
    }
    // a command round's line: Enter answers (keys typed into it are the input's own)
    if (target.matches('input.nb-cmd')) {
      // not while a phone keyboard or an IME is still composing a word: that Enter picks the word
      if (e.key === 'Enter' && !e.isComposing) {
        e.preventDefault();
        this.send();
      }
      return;
    }
    if (target.matches('li.nb-step')) this.stepKey(e, target);
    else if (target.matches('.nb-card')) this.cardKey(e, target);
  };

  protected trapTab(e: KeyboardEvent): void {
    const items = [...this.root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((x) => x.offsetParent !== null);
    if (items.length === 0) return;
    const active = document.activeElement;
    let i = items.indexOf(active as HTMLElement);
    if (i < 0 && active && this.root.contains(active)) {
      // focus sits on something outside the tab order (the log, say): go on from where it is
      const after = items.findIndex((x) => active.compareDocumentPosition(x) & Node.DOCUMENT_POSITION_FOLLOWING);
      i = (after < 0 ? items.length : after) - (e.shiftKey ? 0 : 1);
    }
    const nextIndex = i < 0 ? (e.shiftKey ? items.length - 1 : 0) : (i + (e.shiftKey ? -1 : 1) + items.length) % items.length;
    e.preventDefault();
    items[nextIndex]!.focus();
  }

  /** How many cards stand side by side: one here; the battle scene lays them out two by two. */
  protected cardColumns(_card: HTMLElement): number {
    return 1;
  }

  protected cardKey(e: KeyboardEvent, card: HTMLElement): void {
    const cards = [...this.answer.querySelectorAll<HTMLElement>('.nb-card')];
    const i = cards.indexOf(card);
    const go = (j: number) => {
      e.preventDefault();
      const c = cards[(j + cards.length) % cards.length]!;
      // radio buttons: the arrows also pick (a pick-many group only moves the focus)
      if (c.getAttribute('role') === 'radio') {
        this.set(S.toggle(this.s, c.dataset.id!));
        const fresh = this.answer.querySelector<HTMLElement>(`[data-id="${CSS.escape(c.dataset.id!)}"]`);
        if (fresh) {
          this.rove(fresh);
          fresh.focus();
        }
        return;
      }
      this.rove(c);
      c.focus();
    };
    // in a grid of cards (the battle scene's two columns) Up and Down move a row, Left and Right a card;
    // in one column every arrow moves a card, as before
    const step = S.gridStep(e.key, i, cards.length, this.cardColumns(card));
    if (step !== null) go(step);
    else if (e.key === 'Home') go(0);
    else if (e.key === 'End') go(cards.length - 1);
    else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      this.send();
    }
  }

  protected stepKey(e: KeyboardEvent, li: HTMLElement): void {
    const id = li.dataset.id!;
    if (e.key === ' ' || e.key === 'Enter') {
      e.preventDefault();
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) return this.send();
      if (this.grabbed === id) this.drop();
      else {
        this.grabbed = id;
        this.render();
        this.focusStep(id);
        const at = this.s.selection.indexOf(id);
        this.say(this.t('ui.battle.grabbed', { n: at + 1, of: this.s.selection.length }));
      }
      return;
    }
    const delta = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0;
    if (delta === 0) return;
    e.preventDefault();
    if (this.grabbed === id) {
      this.moveBy(id, delta, true);
      return;
    }
    const items = [...this.answer.querySelectorAll<HTMLElement>('li.nb-step')];
    const j = items.indexOf(li) + delta;
    const to = items[j];
    if (!to) return;
    this.rove(to);
    to.focus();
  }

  protected drop(): void {
    const id = this.grabbed;
    this.grabbed = null;
    this.render();
    if (!id) return;
    this.focusStep(id);
    const at = this.s.selection.indexOf(id);
    this.say(this.t('ui.battle.dropped', { n: at + 1, of: this.s.selection.length }));
  }
}

interface Plate {
  root: El;
  who: El;
  label: El;
  value: El;
  fill: El;
  /** the pass mark's tick on the gauge (the player's plate only) */
  mark: El;
}

interface Scene {
  root: El;
  stage: El;
  foe: El;
  sulk: El;
  caption: El;
  graph: El;
  monName: El;
  stamp: El;
  foePlate: Plate;
  myPlate: Plate;
  /** the turn layer: the player's statuses */
  statuses: El;
}
