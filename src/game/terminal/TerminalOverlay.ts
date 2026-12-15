// The terminal overlay (ARCHITECTURE.md, The Phaser layer; DESIGN.md, Terminal overlay): DOM
// over the dimmed world. xterm.js only renders output; input is our own <input>, because
// xterm's hidden-textarea input is unreliable with Android keyboards. Beside the output: the
// objectives and the hints; below it: the quick-command strip. `edit` opens the built-in editor.
//
// Everything the player sees comes from the session (src/sim/session.ts) and the locale files.
// The overlay never touches the game state itself: it calls its TerminalHost, which the wiring
// (./wire.ts) maps onto the GameApi.

import { Terminal } from '@xterm/xterm';
import '@xterm/xterm/css/xterm.css';
import './terminal.css';
import { questKey, type QuestEntry } from '../../content/types';
import type { Translate } from '../../core/i18n';
import { ARREST_AFTER, clampRisk, DAMAGE_MULTIPLIER } from '../../core/karma';
import { parLine } from '../../core/par';
import { goalDone, goalKey, starLine } from '../../core/challenge';
import type { PackageCatalog } from '../../content/types';
import type { ShiftView } from '../../sim/chaos';
import { cancelEdit, createSession, type FiredEvent, interrupt, prompt, type Question, run, type RunResult, saveFile, type Session, shellChanges, stripControl } from '../../sim/session';
import { resolve } from '../../sim/path';
import { keep, keepJson, keepKey, type KeptEditor, type KeptTerminal, readKept, resumeSession } from '../../sim/keep';
import { ModalEditor, type ModalMode } from './ModalEditor';
import { deviceClock } from './clock';
import { expandTimes, type SimClock } from '../../sim/time';
import { complete } from '../../terminal/complete';
import { noteUnknown } from '../../sim/unknown';
import { gutter, INDENT, insertIndent, isDirty, lineCol, lineCount, normalizeText, tabLines } from '../../terminal/editor';
import { down, type History, newHistory, record, up } from '../../terminal/history';
import { pushBack } from '../back';
import { onSaveNow } from '../autosave';
import { type HintGate, hintCards } from '../ui/hintcard';
import { followVisualViewport } from '../touch/viewport';
import { plainField } from './ime';
import { PASS_MARK } from '../../core/pass';
import { MOBILE_TERMINAL } from '../../core/flags';
import { atBottom, autoFontSize, coast, insertKeys, isPhone, linesFor, parseFontSetting, pinchFont, quickTap, releaseSpeed, ROTATE_ASKED, ROTATE_KEY, rotateAsked, stepFont, type Tap, wantsRotate } from './phone';
import { screenShape } from './device';

export interface TerminalHost {
  t: Translate;
  /** the homelab's hint boost (the Raspberry Pi's "hints come one try sooner") */
  hintBoost: number;
  /** AI tokens: an unlocked hint shows its price and is revealed once paid (core/tokens.ts).
   *  Without a gate, hints show at once. */
  hints?: HintGate;
  /** the mentor hint (release flag mentorHints, src/game/hints/mentor.ts): after a hint is paid for,
   *  its text from the mentor, with the attribution line ("" while it is off), or null for the static
   *  text. Absent in a build without the flag and on the test route. */
  mentor?(ask: { quest: string; hint: string; level: number; screen: readonly string[]; alive: () => boolean }): Promise<{ text: string; note: string } | null>;
  /** locale key of the quest giver's name: they speak the consequences */
  speaker?: string;
  /** an independent contractor on a job: procedure objectives do not count (DESIGN.md) */
  skipProcedures?: boolean;
  /** progress flags the scenario carries in from the save (createSession `flags`) */
  flags?: Record<string, boolean>;
  /** the quest is done already: this machine is a practice run (it says so; nothing is paid) */
  practice?: boolean;
  /** start in challenge mode (core/challenge.ts; the test route): only the goal, no hints, no AI.
   *  Ignored for a quest without a challenge */
  challenge?: boolean;
  /** the package catalogue (content/packages.yaml): apt and apk install from it */
  packages?: PackageCatalog;
  /** record an achievement ("escaped_vim"); true the first time */
  achieve?(id: string): boolean;
  /** has the player got this achievement already? */
  achieved?(id: string): boolean;
  /** the save the kept machine belongs to (the game's seed): a machine kept for another save starts fresh */
  saveId?: number;
  /** where the machine is kept between visits (src/sim/keep.ts); default localStorage, null: not kept */
  storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null;
  /** the device's now, read when a machine starts (src/game/terminal/clock.ts); tests pass a fixed one */
  clock?(): SimClock;
  /** the server rack the machine stands in (JV-A3): the header reads "web-01 · rack JV-A3" */
  rack?: string;
  /** the player's dotfiles and login shell from the save (DESIGN.md, Your own shell) */
  dotfiles?: Record<string, string>;
  shell?: 'bash' | 'zsh';
  /** the player changed their dotfiles or chose a login shell: keep it in the save */
  keepShell?(change: { dotfiles: Record<string, string | null>; shell?: 'bash' | 'zsh' }): void;
  /** apply money, karma and flags from fired events; returns what actually changed */
  applyEvents(events: readonly FiredEvent[]): EventsApplied;
  /** a won run's command count, for par (core/par.ts): keeps it when it is the best and returns
   *  the best before it (null: none yet). Absent (the test route): the count is shown, not kept. */
  recordPar?(commands: number): number | null;
  /** a won challenge (core/challenge.ts): keeps the star, true the first time. Absent (the test
   *  route): the win says no star is kept. */
  recordStar?(): boolean;
  /** the last objective was met: pay the reward (a hustle rolls its `risk` first). Null when it
   *  was paid before. `hints` AI hints brought it down to `percent` of the full reward. */
  complete(risk?: number): Finished | null;
  /** the overlay has closed and removed itself */
  closed(won: boolean): void;
}

export interface EventsApplied {
  money: number;
  karma: number;
  /** a karma drop brought the agency: its fine */
  agency: { fine: number } | null;
}

/** How a quest ended in the terminal: paid, or (a hustle) caught. */
export type Finished =
  | { kind: 'paid'; money: number; income: number; xp: number; percent: number; hints: number; karma: number; contract: boolean; agency: { fine: number } | null; lesson?: boolean }
  | { kind: 'caught'; fine: number; karma: number; strikes: number; arrested: { fine: number } | null; agency: { fine: number } | null; lesson?: boolean };

/** SGR colours from DESIGN.md (Terminal): prompts in ice, errors in orange. */
const SGR = {
  prompt: '\x1b[38;2;136;184;232m',
  error: '\x1b[38;2;232;152;88m',
  dim: '\x1b[38;2;120;136;144m',
  gold: '\x1b[38;2;248;208;112m',
  reset: '\x1b[0m',
} as const;

const FONT = 'ui-monospace, monospace';
/** xterm's line height: a cell is this many times the font's own line tall. */
const LINE_HEIGHT = 1.2;

interface Dialog {
  speaker?: string;
  text: string;
  extra?: string;
  /** the par line on a win (core/par.ts), a paragraph of its own under the reward */
  par?: string;
  /** the star line on a won challenge (core/challenge.ts) */
  star?: string;
  /** a chaos shift's score on a win (src/sim/chaos.ts) */
  shift?: string;
  button: string;
  then?: () => void;
  /** the done banner: Close and Practice again instead of the one button */
  done?: true;
  /** a second button next to the first: Stay, Start over */
  alt?: { label: string; then: () => void };
  /** a question that only asks whether to go on: a tap on a phone's output answers it with alt (putAway) */
  tapAway?: true;
}

/** The phone's terminal font (A−, A+, a pinch): a device setting like nines.controls, never in the save. */
const FONT_KEY = 'nines.termFont';

/** localStorage, or null where the browser refuses it (the terminal is then not kept). */
function defaultStorage(): Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};

export class TerminalOverlay {
  private session: Session;
  private readonly t: Translate;
  private readonly root: HTMLDivElement;
  private readonly term: Terminal;
  private readonly screen: HTMLDivElement;
  private readonly promptEl: HTMLSpanElement;
  private readonly input: HTMLInputElement;
  private readonly objList: HTMLUListElement;
  private readonly objCount: HTMLSpanElement;
  private readonly objToggle: HTMLButtonElement;
  private readonly hintList: HTMLDivElement;
  private readonly heat: HTMLDivElement;
  /** a chaos shift's clock and score (src/sim/chaos.ts) */
  private readonly shiftBox: HTMLDivElement;
  /** the shift as the last step left it, for the win card */
  private shiftNow: ShiftView | undefined;
  /** a certificate exam's score so far: tasks done in percent, and the pass mark (src/core/pass.ts) */
  private examScore: { percent: number; need: number } | undefined;
  /** the hustle's risk after the last step */
  private risk: number | undefined;
  private readonly dialog: HTMLDivElement;
  private readonly editor: {
    box: HTMLDivElement;
    title: HTMLSpanElement;
    gutter: HTMLPreElement;
    area: HTMLTextAreaElement;
    status: HTMLDivElement;
    path: string;
  };
  /** vim and nano (the friendly editor is `editor` above) */
  private readonly modal: ModalEditor;
  /** the question the input line answers now: sudo's password, apt's [Y/n] */
  private asking: Question | null = null;
  /** paced output is still printing (apt install): the input waits */
  private busy = false;
  private readonly resize: ResizeObserver | null;
  /** stops fitting the overlay to the visual viewport (the soft keyboard) */
  private readonly unfollow: () => void;
  private history: History = newHistory();
  private dialogs: Dialog[] = [];
  /** locale keys (in this quest's folder) of the hints unlocked so far, oldest first */
  private hints: string[] = [];
  private won = false;
  /** the exam clock's interval, while it runs */
  private examTimer: ReturnType<typeof setInterval> | null = null;
  /** the exam's deadline (epoch ms), kept with the machine; null without an exam clock */
  private examEnds: number | null = null;
  private examTag: HTMLSpanElement | null = null;
  private closedAlready = false;
  /** False until the key that opened the terminal is released: its Enter must not run a line. */
  private ready = false;
  /** `exit` was typed while a dialogue was up: close once the dialogues are read */
  private closeAfterDialogs = false;
  /** Esc was pressed once on a changed buffer: a second Esc discards */
  private escArmed = false;
  private editorOriginal = '';
  /** unregisters the Android back button's handler (src/game/back.ts) */
  private readonly unback: () => void;
  private readonly quickBar: HTMLDivElement;
  /** "practice" in the header: the quest is done, this run pays nothing */
  private readonly practiceTag: HTMLSpanElement;
  private practicing = false;
  /** challenge mode (core/challenge.ts): only the goal, no hints, no AI, nothing kept */
  private challenging = false;
  /** "challenge" in the header while one runs */
  private readonly challengeTag: HTMLSpanElement;
  /** the header's Challenge button on a practice run of a quest that has one */
  private readonly challengeBtn: HTMLButtonElement;
  /** "contractor" in the header */
  private contractorTag: HTMLSpanElement | null = null;
  /** where the machine is kept between visits; null: not kept */
  private readonly storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null;
  /** the machine came back from an earlier visit (src/sim/keep.ts) */
  private readonly kept: KeptTerminal | null;
  /** the machine was finished (or started over): nothing more to keep until the next start */
  private keepOff = false;
  /** "Leave? Your work is kept." is on screen */
  private leaving = false;
  /** the dialogue box's current entry, while it shows */
  private shown: Dialog | null = null;
  private keepTimer: number | undefined;
  /** stops keeping the machine on the game's save-now (src/game/autosave.ts) */
  private readonly unsave: () => void;

  // ---- the phone rules (release flag mobileTerminal, ./phone.ts); all inert on a tablet or a desktop
  /** this build has the flag and this device is a phone: decided once, a turn does not change it */
  private readonly phone: boolean;
  private readonly win: HTMLDivElement;
  /** "Rotate your phone", while a phone is held upright */
  private rotateCard: HTMLDivElement | null = null;
  /** the rotate card has had its turn: shown on this device before (ROTATE_KEY), or answered now by turning
   *  the phone or by "Stay upright". It never asks again (Mark, 11 Dec 2026: "Keuze voor roteren 1 x vragen") */
  private rotateDone = false;
  /** the last tap on a quick command, for a double tap (phone.ts, quickTap) */
  private lastTap: Tap | null = null;
  /** the card was up: a turn to landscape gives the input its focus back */
  private rotating = false;
  /** the "jump to the newest line" button over the output */
  private jumpBtn: HTMLButtonElement | null = null;
  /** the output follows its newest line; false once the player scrolled up */
  private pinned = true;
  /** the player's own font size (A−, A+, a pinch), or null: sized to about 80 columns */
  private fontSetting: number | null = null;
  /** undoes the listeners for turning the phone */
  private unturn: () => void = () => undefined;

  constructor(
    private readonly quest: QuestEntry,
    private readonly host: TerminalHost,
    parent: HTMLElement = document.body,
  ) {
    const scenario = quest.scenario;
    if (!scenario) throw new Error(`quest ${quest.id} has no scenario`);
    this.t = host.t;
    const t = this.t;
    this.storage = host.storage !== undefined ? host.storage : defaultStorage();
    // a challenge (the test route opens one directly) starts fresh and is never kept
    this.challenging = host.challenge === true && scenario.challenge !== undefined;
    // a machine left half-way comes back as it was (Mark, 30 Nov 2026, #58)
    const fresh = this.newSession();
    let kept: KeptTerminal | null = null;
    try {
      if (this.challenging) throw new Error('a challenge is never resumed');
      kept = readKept(this.storage?.getItem(keepKey(quest.id)) ?? null, quest.id, scenario, fresh.initial);
      // a machine of another save (an import, a new game) or of another kind of run starts fresh
      if (kept && (kept.save !== (host.saveId ?? 0) || kept.practice !== (host.practice === true))) kept = null;
      this.session = kept ? resumeSession(scenario, kept, this.sessionOpts()) : fresh;
    } catch {
      kept = null;
      this.session = fresh;
    }
    if (!kept && !this.challenging) this.forget();
    this.kept = kept;

    // ---- the frame
    this.root = el('div', 'nt-overlay');
    this.root.setAttribute('role', 'dialog');
    this.root.setAttribute('aria-modal', 'true');
    // the machine's name as its label in the world says it (DESIGN.md, Racks and hosts)
    const name = host.rack ? t('ui.terminal.rack', { host: scenario.host, rack: host.rack }) : scenario.host;
    this.root.setAttribute('aria-label', t('ui.terminal.label', { host: name }));
    this.root.tabIndex = -1;
    // Keys typed here are the terminal's: never let them reach Phaser's window listener, which
    // would move the player or swallow WASD and Space. Key-ups do reach it, so a direction held
    // while the terminal opened is not stuck down when it closes.
    for (const type of ['keydown', 'keypress'] as const) this.root.addEventListener(type, (e) => e.stopPropagation());
    // The key that opened the terminal (Enter or Space, handled by Phaser during its keydown) is
    // still down: its keypress, repeats and input must not type or run anything. A release, a
    // fresh key or a tap arms the terminal.
    this.root.addEventListener('keyup', () => {
      this.ready = true;
    });
    this.root.addEventListener(
      'keydown',
      (e) => {
        if (!e.repeat) this.ready = true;
        else if (!this.ready) e.preventDefault();
      },
      true,
    );
    for (const type of ['keypress', 'beforeinput'] as const) {
      this.root.addEventListener(
        type,
        (e) => {
          if (!this.ready) e.preventDefault();
        },
        true,
      );
    }
    this.root.addEventListener('pointerdown', () => {
      this.ready = true;
    });
    // focus stays inside the overlay: a click on the backdrop gives it back to the input
    this.root.addEventListener('mousedown', (e) => {
      if (e.target === this.root) {
        e.preventDefault();
        this.focus();
      }
    });

    const win = el('div', 'nt-window');
    this.win = win;
    this.phone = MOBILE_TERMINAL && isPhone(screenShape());
    if (this.phone) {
      this.root.classList.add('nt-phone');
      this.fontSetting = parseFontSetting(this.readSetting(FONT_KEY));
      this.rotateDone = rotateAsked(this.readSetting(ROTATE_KEY));
    }
    const head = el('div', 'nt-head');
    head.append(el('span', 'nt-host', name));
    if (host.skipProcedures) {
      // shown in a challenge too: damage is still billed as a contractor's
      this.contractorTag = el('span', 'nt-tag', t('ui.terminal.contractor'));
      head.append(this.contractorTag);
    }
    this.practiceTag = el('span', 'nt-tag nt-practice', t('ui.terminal.practice_tag'));
    this.practiceTag.hidden = !host.practice || this.challenging;
    head.append(this.practiceTag);
    this.challengeTag = el('span', 'nt-challenge', t('ui.challenge.tag'));
    this.challengeTag.hidden = !this.challenging;
    head.append(this.challengeTag);
    // a practice run of a quest with a challenge offers it in the header (DESIGN.md, Challenge mode)
    // on a phone only the star shows, so the machine's name keeps its room; the label stays whole
    this.challengeBtn = el('button', 'nt-challengebtn');
    this.challengeBtn.append(el('span', undefined, '★'), el('span', 'nt-chword', ` ${t('ui.challenge.button')}`));
    this.challengeBtn.setAttribute('aria-label', t('ui.challenge.button'));
    this.challengeBtn.title = t('ui.challenge.button');
    this.challengeBtn.type = 'button';
    this.challengeBtn.addEventListener('click', () => this.offerChallenge());
    head.append(this.challengeBtn);
    this.showChallengeButton(host.practice === true);
    // a certificate's hands-on exam has a clock (scenario exam.minutes): generous, and when it runs
    // out the attempt ends with nothing else lost (DESIGN.md, Badges, certificates and the library)
    const exam = scenario.exam;
    let examEnds: number | null = null;
    if (exam && !host.practice) {
      this.examTag = el('span', 'nt-tag nt-clock');
      head.append(this.examTag);
      // a kept attempt keeps its deadline: the clock ran on while the player was away (#58); it
      // starts once the machine is back (below), so a clock that ran out says the score with it
      examEnds = kept?.examEnds ?? Date.now() + exam.minutes * 60_000;
    }
    this.objToggle = el('button', 'nt-objtoggle');
    this.objToggle.type = 'button';
    this.objCount = el('span', 'nt-count');
    this.objToggle.append(el('span', 'nt-objlabel', t('ui.terminal.objectives')), this.objCount);
    this.objToggle.addEventListener('click', () => win.classList.toggle('nt-show-side'));
    const close = el('button', 'nt-close', '✕');
    close.type = 'button';
    close.title = t('ui.terminal.close');
    close.setAttribute('aria-label', t('ui.terminal.close'));
    close.addEventListener('click', () => this.requestClose());
    if (this.phone) {
      // A− and A+: the output's letters, kept for the device (a pinch on the output does the same)
      for (const [label, delta, key] of [['A−', -1, 'ui.terminal.font_smaller'], ['A+', 1, 'ui.terminal.font_bigger']] as const) {
        const b = el('button', 'nt-fontbtn', label);
        b.type = 'button';
        b.title = t(key);
        b.setAttribute('aria-label', t(key));
        b.addEventListener('mousedown', (e) => e.preventDefault());
        b.addEventListener('click', () => this.setFont(stepFont(this.fontSize(), delta)));
        head.append(b);
      }
    }
    head.append(this.objToggle, close);

    const body = el('div', 'nt-body');
    const main = el('div', 'nt-main');
    this.screen = el('div', 'nt-screen');
    const form = el('form', 'nt-inputline');
    this.promptEl = el('span', 'nt-prompt');
    this.input = el('input', 'nt-input');
    Object.assign(this.input, { type: 'text', autocomplete: 'off', spellcheck: false, enterKeyHint: 'send' });
    this.input.setAttribute('autocapitalize', 'off');
    this.input.setAttribute('autocorrect', 'off');
    this.input.setAttribute('aria-label', t('ui.terminal.input'));
    form.append(this.promptEl, this.input);
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      this.submit();
    });
    this.input.addEventListener('keydown', (e) => this.onKey(e));
    // typing between two taps on a quick command: no double tap; an iPhone's curly quotes and dashes
    // are made plain again (ime.ts, plainField)
    this.input.addEventListener('input', (e) => {
      this.lastTap = null;
      if (!(e as InputEvent).isComposing) plainField(this.input);
    });
    // a composed word's last input may still count as composing: the end of the composition too
    this.input.addEventListener('compositionend', () => plainField(this.input));
    this.dialog = el('div', 'nt-dialog');
    this.dialog.setAttribute('role', 'alertdialog');
    this.dialog.setAttribute('aria-live', 'assertive');
    this.dialog.hidden = true;
    main.append(this.screen, this.dialog, form);

    const side = el('aside', 'nt-side');
    side.append(el('h2', 'nt-sidehead', t('ui.terminal.objectives')));
    this.objList = el('ul', 'nt-objectives');
    side.append(this.objList, el('h2', 'nt-sidehead', t('ui.terminal.hint')));
    this.hintList = el('div', 'nt-hints');
    this.hintList.setAttribute('aria-live', 'polite');
    side.append(this.hintList);
    // a hustle's heat: the chance of getting caught if the job ended now, and why
    this.heat = el('div', 'nt-heat');
    if (scenario.risk) side.append(el('h2', 'nt-sidehead', t('ui.terminal.heat')), this.heat);
    // a chaos shift: the minute, the Service's endpoints now and the minutes it was up
    this.shiftBox = el('div', 'nt-shift');
    this.shiftBox.setAttribute('aria-live', 'polite');
    if (scenario.shift) side.prepend(el('h2', 'nt-sidehead', t('ui.shift.title')), this.shiftBox);
    body.append(main, side);

    const quick = el('div', 'nt-quick');
    this.quickBar = quick;
    quick.setAttribute('role', 'toolbar');
    quick.setAttribute('aria-label', t('ui.terminal.quick'));
    const key = (label: string, action: () => void, cls = 'nt-key') => {
      const b = el('button', cls, label);
      b.type = 'button';
      // keep the soft keyboard up: do not move focus away from the input
      b.addEventListener('mousedown', (e) => e.preventDefault());
      b.addEventListener('click', () => {
        // any other key between two taps on a quick command: no double tap
        if (!cls.includes('nt-cmd')) this.lastTap = null;
        action();
        // on a phone a quick command leaves the keyboard as it is: down, a double tap sends it without the
        // keyboard ever coming up (and so without the strip moving under the second tap)
        if (!(this.phone && cls.includes('nt-cmd'))) this.input.focus();
      });
      quick.append(b);
    };
    key('Tab', () => this.tab());
    key('↑', () => this.walk('up'));
    key('↓', () => this.walk('down'));
    // on a phone without ^C, Esc, - and * (Mark, 11 Dec 2026); a tablet or a desktop keeps all five
    for (const k of insertKeys(this.phone)) key(k, () => this.insert(k));
    // the scenario's own suggestions are steps: a challenge hides them (nt-scen)
    for (const line of scenario.quick ?? []) key(line, () => this.quickCommand(line), 'nt-cmd nt-scen');
    this.showScenarioKeys();
    key('exit', () => this.quickCommand('exit'), 'nt-cmd');

    // ---- the editor, over the terminal
    const box = el('div', 'nt-editor');
    box.hidden = true;
    const ehead = el('div', 'nt-head');
    const title = el('span', 'nt-host');
    const cancel = el('button', 'nt-btn', t('ui.editor.cancel'));
    cancel.type = 'button';
    // a changed buffer asks twice, like Esc, so a stray tap does not throw the work away (#58)
    cancel.addEventListener('click', () => this.editorEscape());
    const save = el('button', 'nt-btn nt-primary', t('ui.save'));
    save.type = 'button';
    save.addEventListener('click', () => this.closeEditor(true));
    ehead.append(title, cancel, save);
    const ebody = el('div', 'nt-editbody');
    const gut = el('pre', 'nt-gutter');
    gut.setAttribute('aria-hidden', 'true');
    const area = el('textarea', 'nt-area');
    Object.assign(area, { spellcheck: false, wrap: 'off' });
    area.setAttribute('autocapitalize', 'off');
    area.setAttribute('autocorrect', 'off');
    area.setAttribute('aria-label', t('ui.editor.label'));
    ebody.append(gut, area);
    const status = el('div', 'nt-status');
    box.append(ehead, ebody, status);
    this.editor = { box, title, gutter: gut, area, status, path: '' };
    area.addEventListener('keydown', (e) => this.onEditorKey(e));
    // first, so the drawing and the kept text see it: an iPhone's curly quotes and dashes made plain
    area.addEventListener('input', (e) => {
      if (!(e as InputEvent).isComposing) plainField(area);
    });
    area.addEventListener('compositionend', () => {
      if (!plainField(area)) return;
      this.renderEditor();
      this.persistSoon();
    });
    for (const ev of ['input', 'click', 'keyup', 'select'] as const) area.addEventListener(ev, () => this.renderEditor());
    // the unsaved text is kept too, a moment after typing stops
    area.addEventListener('input', () => this.persistSoon());
    area.addEventListener('scroll', () => {
      gut.scrollTop = area.scrollTop;
    });

    // on a phone the strip sits in the output's column: with the keyboard up it shares the input's row
    if (this.phone) {
      main.append(quick);
      win.append(head, body, box);
    } else win.append(head, body, quick, box);
    this.modal = new ModalEditor(win, {
      t,
      save: (path, text, as) => this.modalSave(path, text, as),
      closed: (path, mode, viaCommand) => this.modalClosed(path, mode, viaCommand),
      escapedBefore: () => this.host.achieved?.('escaped_vim') ?? false,
    });
    this.root.append(win);
    parent.append(this.root);
    // the input line and quick strip stay above a soft keyboard
    this.unfollow = followVisualViewport(this.root);

    // ---- xterm, output only
    this.term = new Terminal({
      disableStdin: true,
      convertEol: true,
      cursorBlink: false,
      cursorStyle: 'bar',
      cursorInactiveStyle: 'none',
      fontFamily: FONT,
      fontSize: 14,
      // Room under the baseline: with the device's monospace font at line height 1 the underscore
      // sits on the cell's last pixel row or below it, and "[U_]" rendered as "[U ]" (Mark's
      // screenshots, 27 Nov 2026). fit() counts rows with the same factor.
      lineHeight: LINE_HEIGHT,
      scrollback: 2000,
      // an accessibility tree of the output, for screen readers
      screenReaderMode: true,
      theme: { background: '#081008', foreground: '#88e090', cursor: '#081008', selectionBackground: '#306838' },
      // Output never carries OSC 8 links (content and player text have control characters
      // removed), and if one ever did, activating it does nothing: no window.open.
      linkHandler: { activate: () => undefined },
    });
    this.term.open(this.screen);
    if (this.phone) this.phoneOutput();
    // a click on the output gives the input back its focus, unless the player selected text; on a phone a
    // tap on it puts the keyboard and the panels away instead (Mark, 11 Dec 2026: "Klikken op de screen van
    // terminal altijd de modal of keyboard weghalen"). A drag or a pinch is no tap (phoneOutput).
    this.screen.addEventListener('mouseup', (e) => {
      // the jump button keeps a phone's keyboard down, like the strip's keys
      if (this.jumpBtn?.contains(e.target as Node)) return;
      if (this.term.hasSelection()) return;
      if (this.phone) this.putAway();
      else this.focus();
    });
    this.resize = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => this.fit());
    this.resize?.observe(this.screen);
    if (this.phone) {
      this.resize?.observe(this.root);
      this.rotateCard = this.buildRotateCard();
      this.root.append(this.rotateCard);
      const turned = () => this.phoneLayout();
      // a turn: after it settles (the layout does the same, src/game/touch/controls.ts)
      let settle: number | undefined;
      const later = () => {
        turned();
        window.clearTimeout(settle);
        settle = window.setTimeout(turned, 350);
      };
      window.addEventListener('resize', turned);
      window.addEventListener('orientationchange', later);
      screen.orientation?.addEventListener?.('change', later);
      this.unturn = () => {
        window.removeEventListener('resize', turned);
        window.removeEventListener('orientationchange', later);
        screen.orientation?.removeEventListener?.('change', later);
        window.clearTimeout(settle);
      };
      this.phoneLayout();
    }
    this.fit();

    this.practicing = host.practice === true;
    if (kept) this.resume(kept);
    else this.greet();
    // an attempt that reached the pass mark while kept is passed by now: no clock for it
    if (examEnds !== null && !this.won) this.startExamClock(examEnds);
    // The Android back button: Esc in the editor (a changed buffer asks twice), Stay while
    // "Leave?" is asked, else ✕.
    this.unback = pushBack(() => (this.rotateCard && !this.rotateCard.hidden ? this.close() : this.modal.isOpen ? this.modal.back() : !this.editor.box.hidden ? this.editorEscape() : this.leaving ? this.nextDialog() : this.requestClose()));
    // the page hidden or closed, the app backgrounded: the machine is kept, then the save written
    this.unsave = onSaveNow(() => this.persist());
    this.focus();
  }

  /** Run the exam clock to `ends`. When it reaches 0 the attempt ends, and so does the kept machine. */
  private startExamClock(ends: number): void {
    const tag = this.examTag;
    if (!tag) return;
    if (this.examTimer !== null) clearInterval(this.examTimer);
    this.examEnds = ends;
    const t = this.t;
    const tick = () => {
      const left = Math.max(0, Math.ceil((ends - Date.now()) / 1000));
      tag.textContent = t('ui.terminal.exam_clock', { left: `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}` });
      tag.classList.toggle('nt-clock-low', left < 300);
      if (left === 0 && !this.won && this.examTimer !== null) {
        clearInterval(this.examTimer);
        this.examTimer = null;
        const score = this.examScore;
        this.print(['', t('ui.terminal.exam_over'), ...(score ? [t('ui.battle.score_failed', { score: score.percent, need: score.need })] : [])], SGR.gold);
        this.input.disabled = true;
        this.setQuickEnabled(false);
        // the attempt is over: the next visit is a fresh sheet
        this.keepOff = true;
        this.forget();
      }
    };
    this.examTimer = setInterval(tick, 1000);
    tick();
  }

  private sessionOpts(): Omit<Parameters<typeof createSession>[1], 'clock'> {
    const host = this.host;
    // in a challenge every objective counts, also for a contractor: the goal is the whole job
    return { t: this.t, hintBoost: host.hintBoost, skipProcedures: !this.challenging && (host.skipProcedures ?? false), flags: host.flags ?? {}, ...(host.packages ? { packages: host.packages } : {}), ...(host.dotfiles ? { dotfiles: host.dotfiles } : {}), ...(host.shell ? { shell: host.shell } : {}) };
  }

  private newSession(): Session {
    return createSession(this.quest.scenario!, { ...this.sessionOpts(), clock: this.host.clock ? this.host.clock() : deviceClock() });
  }

  // ---- keeping the machine between visits (src/sim/keep.ts)

  /** Write the machine as it is now, unless it is finished or there is nowhere to keep it. */
  private persist(): void {
    window.clearTimeout(this.keepTimer);
    // once closed, nothing more: the editor's own closing must not overwrite what was just kept;
    // a challenge is never kept (leaving ends it)
    if (!this.storage || this.keepOff || this.closedAlready || this.challenging) return;
    const editor = this.editorKept();
    // a machine looked at and left untouched starts fresh next time, without a welcome back
    if (this.untouched() && !editor) {
      this.forget();
      return;
    }
    try {
      const json = keepJson(
        keep(this.quest.id, this.quest.scenario!, this.session, {
          practice: this.practicing,
          hints: this.hints,
          history: this.history.entries,
          screen: this.screenText(),
          // an answer to a question (sudo's password) is never kept: it would come back as a command
          input: this.asking ? '' : this.input.value,
          editor,
          save: this.host.saveId ?? 0,
          examEnds: this.examEnds,
        }),
      );
      if (json) this.storage.setItem(keepKey(this.quest.id), json);
    } catch {
      // storage full or refused: the game plays on, the machine is just not kept
    }
  }

  private persistSoon(): void {
    window.clearTimeout(this.keepTimer);
    this.keepTimer = window.setTimeout(() => this.persist(), 400);
  }

  /** Nothing kept any more: the machine was finished, or the player starts over. */
  private forget(): void {
    window.clearTimeout(this.keepTimer);
    try {
      this.storage?.removeItem(keepKey(this.quest.id));
    } catch {
      // nothing to forget
    }
  }

  /** The screen's logical lines: a row xterm soft-wrapped is joined to the row before it. */
  private logicalLines(): string[] {
    const b = this.term.buffer.active;
    const lines: string[] = [];
    for (let i = 0; i < b.length; i++) {
      const row = b.getLine(i);
      const text = row?.translateToString(true) ?? '';
      if (row?.isWrapped && lines.length > 0) lines[lines.length - 1] += text;
      else lines.push(text);
    }
    while (lines.length > 0 && lines[lines.length - 1] === '') lines.pop();
    return lines;
  }

  /** The lines on the screen (scrollback included), as text, for the redraw on resume. */
  private screenText(): string[] {
    const b = this.term.buffer.active;
    const lines: string[] = [];
    for (let i = 0; i < b.length; i++) lines.push(b.getLine(i)?.translateToString(true) ?? '');
    while (lines.length > 0 && lines[lines.length - 1] === '') lines.pop();
    return lines;
  }

  private editorKept(): KeptEditor | null {
    const m = this.modal.snapshot();
    if (m) return m;
    if (!this.editor.box.hidden) return { kind: 'edit', path: this.editor.path, text: this.editor.area.value, original: this.editorOriginal };
    return null;
  }

  /** Back on a kept machine: the screen as it was, then a word and the choice to start over. */
  private resume(kept: KeptTerminal): void {
    this.print(kept.screen);
    this.print(['', this.t('ui.terminal.resumed')], SGR.prompt);
    this.hints = [...kept.hints];
    for (const line of kept.history) this.history = record(this.history, line);
    this.handle(run(this.session, ''));
    this.input.value = kept.input;
    const e = kept.editor;
    if (e?.kind === 'edit') {
      this.openEditor(e.path, e.original);
      this.editor.area.value = e.text;
      this.renderEditor();
    } else if (e) {
      this.modal.restore({ kind: e.kind, path: e.path, state: e.state });
    }
    this.queue({
      text: this.t('ui.terminal.welcome_back', { host: this.quest.scenario!.host }),
      button: this.t('ui.terminal.carry_on'),
      alt: { label: this.t('ui.terminal.start_over'), then: () => this.restart(this.host.practice === true) },
    });
  }

  /** Nothing typed but exit (and no line half-typed): there is no work to keep. */
  private untouched(): boolean {
    return this.session.state.history.every((l) => /^\s*(exit|logout)?\s*$/.test(l)) && this.input.value === '' && this.editor.box.hidden && !this.modal.isOpen;
  }

  /** ✕ and the back button: leave, after "Leave? Your work is kept." when there is work to keep. */
  private requestClose(): void {
    // paced output (apt install) is still printing: its step is not settled, so wait for it
    if (this.busy) return;
    if (this.keepOff || !this.storage || this.untouched() || !this.dialog.hidden || this.dialogs.length > 0) {
      this.close();
      return;
    }
    if (this.challenging) {
      this.queue({
        text: this.t('ui.challenge.leave'),
        extra: this.t('ui.challenge.leave_note'),
        button: this.t('ui.terminal.leave_button'),
        then: () => this.close(),
        alt: { label: this.t('ui.terminal.stay'), then: () => this.nextDialog() },
        tapAway: true,
      });
      this.leaving = true;
      return;
    }
    this.queue({
      text: this.t('ui.terminal.leave'),
      extra: this.t('ui.terminal.leave_note'),
      button: this.t('ui.terminal.leave_button'),
      then: () => this.close(),
      alt: { label: this.t('ui.terminal.stay'), then: () => this.nextDialog() },
      tapAway: true,
    });
    this.leaving = true;
  }

  /** The machine's motd, and on a practice run the line that says so; then the first objectives. */
  private greet(): void {
    // a motd may say when something happened: its times follow the machine's clock too
    this.print([expandTimes(this.t(questKey(this.quest.id, this.quest.scenario!.motd)), this.session.state.clock), ''], SGR.dim);
    const goal = this.challenging ? goalKey(this.quest) : null;
    if (goal) this.print([this.t('ui.challenge.intro'), this.t('ui.challenge.goal_line', { goal: this.t(goal) }), ''], SGR.gold);
    else if (this.practicing) this.print([this.t('ui.terminal.practice'), ''], SGR.prompt);
    // a certificate exam says its pass mark up front (src/core/pass.ts)
    if (this.quest.scenario!.exam) this.print([this.t('ui.terminal.exam_rule', { need: PASS_MARK.exam }), ''], SGR.gold);
    // what the player's ~/.bashrc or ~/.zshrc said while it was read (DESIGN.md, Your own shell)
    if (this.session.startup.length > 0) this.print([...this.session.startup, ''], SGR.dim);
    this.handle(run(this.session, ''));
  }

  /** Practice again: the same machine from a fresh start, no reward (the quest is done). */
  private practiceAgain(): void {
    this.restart(true);
  }

  // ---- challenge mode (core/challenge.ts, DESIGN.md, Challenge mode)

  /** The header's Challenge button: only on a practice run of a quest with a challenge, outside one. */
  private showChallengeButton(practice: boolean): void {
    this.challengeBtn.hidden = !practice || this.challenging || goalKey(this.quest) === null;
  }

  /** The scenario's quick commands are steps: hidden in a challenge. */
  private showScenarioKeys(): void {
    for (const b of this.quickBar.querySelectorAll<HTMLButtonElement>('.nt-scen')) b.hidden = this.challenging;
  }

  /** The header's Challenge button: the rules first, then a fresh machine in challenge mode. */
  private offerChallenge(): void {
    if (this.busy || this.challenging || !this.dialog.hidden || this.dialogs.length > 0 || !this.editor.box.hidden || this.modal.isOpen) return;
    this.queue({
      text: this.t('ui.challenge.confirm'),
      extra: this.t('ui.challenge.rules'),
      button: this.t('ui.challenge.start'),
      then: () => this.restart(true, true),
      alt: { label: this.t('ui.challenge.cancel'), then: () => this.nextDialog() },
      tapAway: true,
    });
  }

  /** The same machine from a fresh start: Practice again (the quest is done), Start over, or a
   *  challenge (only the goal, no hints, no AI). */
  private restart(practice: boolean, challenge = false): void {
    this.forget();
    this.challenging = challenge && goalKey(this.quest) !== null;
    this.challengeTag.hidden = !this.challenging;
    this.showChallengeButton(practice);
    this.showScenarioKeys();
    this.keepOff = false;
    this.dialogs = [];
    this.dialog.hidden = true;
    this.input.disabled = false;
    this.setQuickEnabled(true);
    this.session = this.newSession();
    this.hints = [];
    this.history = newHistory();
    this.input.value = '';
    this.risk = undefined;
    this.practicing = practice;
    this.practiceTag.hidden = !practice || this.challenging;
    // Start over on an exam: a fresh sheet, a fresh clock (Practice again has none)
    const exam = this.quest.scenario!.exam;
    if (exam && this.examTag && !practice) this.startExamClock(Date.now() + exam.minutes * 60_000);
    else if (this.examTimer !== null) {
      clearInterval(this.examTimer);
      this.examTimer = null;
      this.examEnds = null;
      if (this.examTag) this.examTag.hidden = true;
    }
    if (!this.editor.box.hidden) this.editor.box.hidden = true;
    this.closeAfterDialogs = false;
    this.escArmed = false;
    this.modal.dismiss();
    this.setQuestion(null);
    this.busy = false;
    this.term.reset();
    this.greet();
    this.focus();
  }

  // ---- output

  private print(lines: readonly string[], color?: string): void {
    for (const l of lines) {
      const text = stripControl(l);
      this.term.write(color ? `${color}${text}${SGR.reset}\n` : `${text}\n`);
    }
  }

  /** The line as the player typed it, after the prompt in its colour. */
  private echo(line: string, suffix = ''): void {
    this.term.write(`${SGR.prompt}${stripControl(prompt(this.session.state))}${SGR.reset}${stripControl(line)}${suffix}\n`);
  }

  /** Size xterm to its box without the fit addon: measure one cell in the same font. */
  private fit(): void {
    // a reflow (new letters, the keyboard, a turn) may scroll xterm: whether it followed counts from before
    const follow = this.phone && this.pinned;
    if (this.phone) {
      // from the overlay's own size, before the output is measured: the keyboard folds the header first
      const compact = this.root.clientHeight > 0 && this.root.clientHeight < 300;
      this.root.classList.toggle('nt-compact', compact);
      this.root.classList.toggle('nt-split', compact && this.root.clientWidth >= 560);
    }
    const box = this.screen.getBoundingClientRect();
    if (box.width === 0 || box.height === 0) return;
    if (this.phone) {
      const size = this.fontSize(box.width);
      if (size !== this.term.options.fontSize) this.term.options.fontSize = size;
    }
    const probe = el('span', 'nt-probe', 'W'.repeat(20));
    probe.style.font = `${this.term.options.fontSize}px ${FONT}`;
    this.screen.append(probe);
    const cell = probe.getBoundingClientRect();
    probe.remove();
    const cw = cell.width / 20;
    const ch = cell.height * LINE_HEIGHT;
    if (cw <= 0 || ch <= 0) return;
    // 6 px left padding, and xterm 6 draws its 14 px scrollbar over the content
    const cols = Math.max(20, Math.floor((box.width - 6 - 14) / cw));
    // a phone with its keyboard up may have room for two or three lines only: never more rows than fit
    const rows = Math.max(this.phone ? 2 : 5, Math.floor((box.height - 8) / ch));
    if (cols !== this.term.cols || rows !== this.term.rows) this.term.resize(cols, rows);
    // the keyboard opening or a turn keeps the newest line (the prompt) in view; xterm syncs its viewport
    // to the new size on the next frame, so the check waits for it
    if (this.phone) {
      requestAnimationFrame(() => {
        if (this.closedAlready) return;
        if (follow) this.follow();
        else this.scrolled();
      });
    }
  }

  // ---- the input line

  private focus(): void {
    // "Rotate your phone" is up: its buttons, never the input (that would raise the keyboard)
    if (this.rotateCard && !this.rotateCard.hidden) this.rotateCard.querySelector('button')?.focus({ preventScroll: true });
    else if (this.modal.isOpen) this.modal.focus();
    else if (!this.editor.box.hidden) this.editor.area.focus();
    else if (!this.dialog.hidden) this.dialog.querySelector('button')?.focus();
    else this.input.focus();
  }

  private onKey(e: KeyboardEvent): void {
    if (e.key === 'Tab') {
      e.preventDefault();
      this.tab();
    } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault();
      this.walk(e.key === 'ArrowUp' ? 'up' : 'down');
    } else if (e.ctrlKey && !e.altKey && !e.metaKey && (e.key === 'c' || e.key === 'C')) {
      // Ctrl-C: drop the line, like a shell. With text selected it copies, as usual.
      if (this.input.selectionStart !== this.input.selectionEnd) return;
      e.preventDefault();
      this.interruptLine();
    } else if (e.ctrlKey && !e.altKey && !e.metaKey && (e.key === 'l' || e.key === 'L')) {
      e.preventDefault();
      this.term.clear();
    }
  }

  /** Ctrl-C: drop the line, or give up the question. */
  private interruptLine(): void {
    if (this.busy) return;
    if (this.asking) {
      // a question is interrupted: sudo and apt give up, the shell comes back
      this.term.write(`${stripControl(this.asking.text)}^C\n`);
      this.input.value = '';
      interrupt(this.session);
      this.setQuestion(null);
      return;
    }
    this.echo(this.input.value, '^C');
    this.input.value = '';
    this.history = record(this.history, '');
  }

  /**
   * A tap on a phone's output: the soft keyboard goes down, the objectives and hints panel closes, and a
   * question that only asks whether to go on ("Leave?", the challenge offer) is answered the way that
   * changes nothing (Stay, Not now). A quest's own message and the done banner
   * stay until their button is tapped: they carry the quest's words and the reward.
   */
  private putAway(): void {
    // Stay first: with nothing else to say it hands the input its focus, which the last line takes back
    const d = this.dialog.hidden ? null : this.shown;
    if (d?.tapAway && d.alt) d.alt.then();
    this.win.classList.remove('nt-show-side');
    const active = document.activeElement as HTMLElement | null;
    if (active && (active === this.input || this.screen.contains(active))) active.blur();
  }

  /** A quick command tapped: it fills the input; on a phone a second tap on it within DOUBLE_TAP_MS sends it,
   *  once (phone.ts, quickTap). A tablet or a desktop only fills, as before. */
  private quickCommand(line: string): void {
    this.fill(line);
    if (!this.phone) return;
    const tap = quickTap(this.lastTap, line, performance.now());
    this.lastTap = tap.prev;
    if (tap.send && this.input.value === line) this.submit();
  }

  private tab(): void {
    if (this.asking) return;
    const at = this.input.selectionStart ?? this.input.value.length;
    const r = complete(this.session.state, this.input.value, at, this.session.catalog);
    if (r.options.length > 0) {
      this.echo(this.input.value);
      this.print([r.options.join('  ')]);
    }
    this.input.value = r.line;
    this.input.setSelectionRange(r.cursor, r.cursor);
  }

  private walk(dir: 'up' | 'down'): void {
    if (this.asking) return;
    const r = (dir === 'up' ? up : down)(this.history, this.input.value);
    this.history = r.history;
    this.input.value = r.line;
    this.input.setSelectionRange(r.line.length, r.line.length);
  }

  private insert(text: string): void {
    const a = this.input.selectionStart ?? this.input.value.length;
    const b = this.input.selectionEnd ?? a;
    this.input.value = this.input.value.slice(0, a) + text + this.input.value.slice(b);
    this.input.setSelectionRange(a + text.length, a + text.length);
  }

  private fill(line: string): void {
    this.input.value = line;
    this.input.setSelectionRange(line.length, line.length);
  }

  private submit(): void {
    if (!this.ready || this.busy || !this.dialog.hidden || !this.editor.box.hidden || this.modal.isOpen) return;
    const line = this.input.value;
    this.input.value = '';
    // a line sent: the next tap on a quick command starts a new pair
    this.lastTap = null;
    // a command typed: back to the newest line, whatever was scrolled
    if (this.phone) this.follow();
    const question = this.asking;
    if (question) {
      // a password is never shown; a [Y/n] answer is
      this.term.write(`${stripControl(question.text)}${question.secret ? '' : stripControl(line)}\n`);
    } else {
      this.echo(line);
      this.history = record(this.history, line);
    }
    const r = run(this.session, line);
    // commands no machine has, for the page's dev-only list (src/sim/unknown.ts)
    for (const name of this.session.state.unknown) noteUnknown(name);
    // a failed command in orange, except systemctl status of a failed unit (exit 3), which is
    // the block the player came to read
    const color = r.exit !== 0 && r.exit !== 3 ? SGR.error : undefined;
    const rest = () => {
      if (r.ui?.clear) this.term.clear();
      // an ssh login landed on a machine with its own motd (src/sim/ssh.ts): the quest's words for it
      if (r.motd !== undefined && this.quest.scenario) this.print([expandTimes(this.t(questKey(this.quest.id, r.motd)), this.session.state.clock)], SGR.dim);
      this.handle(r);
      this.setQuestion(r.question ?? null);
      if (r.ui?.editor) this.openEditor(r.ui.editor.path, r.ui.editor.content, r.ui.editor.mode ?? 'edit', r.ui.editor.isNew === true);
      if (r.ui?.close) {
        if (this.dialog.hidden) this.close();
        else this.closeAfterDialogs = true;
      }
      this.persist();
    };
    if (r.ui?.paced && r.out.length > 0) this.printPaced(r.out, color, rest);
    else {
      if (r.out.length > 0) this.print(r.out, color);
      rest();
    }
  }

  /** The input line answers a question now (or, with null, is the shell's again). */
  private setQuestion(q: Question | null): void {
    this.asking = q;
    this.input.type = q?.secret ? 'password' : 'text';
    this.promptEl.textContent = q ? q.text : prompt(this.session.state);
    this.promptEl.classList.toggle('nt-asking', q !== null);
    // a tap on a quick command would answer the question with its text: not while one is open
    for (const b of this.quickBar.querySelectorAll<HTMLButtonElement>('.nt-cmd')) b.disabled = q !== null || !this.dialog.hidden;
  }

  /** Lines a slow tool prints one by one (apt install takes a beat); the input waits meanwhile. */
  private printPaced(lines: readonly string[], color: string | undefined, then: () => void): void {
    this.busy = true;
    this.input.disabled = true;
    const quick = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    let i = 0;
    const step = () => {
      if (this.closedAlready) return;
      const l = lines[i++];
      if (l === undefined) {
        this.busy = false;
        this.input.disabled = false;
        then();
        this.focus();
        return;
      }
      this.print([l], color);
      const slow = /^(Get:|Unpacking|Setting up|Fetched|fetch|\(\d+\/\d+\) Installing)/.test(l);
      window.setTimeout(step, quick ? 5 : slow ? 90 : 25);
    };
    step();
  }

  // ---- what a step did: consequences, hints, objectives, the win

  private handle(r: RunResult): void {
    // a changed dotfile or login shell goes back to the save, so it follows the player
    this.host.keepShell?.(shellChanges(this.session));
    if (r.events.length > 0) {
      const applied = this.host.applyEvents(r.events);
      r.events.forEach((ev, i) => {
        const params = { money: Math.abs(ev.money) };
        const text = ev.scope === 'quest' ? this.t(questKey(this.quest.id, ev.say), params) : this.t(ev.say, params);
        const last = i === r.events.length - 1;
        const parts: string[] = [];
        if (last && applied.money !== 0) parts.push(this.t(applied.money < 0 ? 'ui.toast.money_lost' : 'ui.toast.money_gained', { amount: Math.abs(applied.money) }));
        if (last && applied.money < 0 && this.host.skipProcedures) parts.push(this.t('ui.terminal.billed', { times: DAMAGE_MULTIPLIER }));
        if (last && applied.karma !== 0) parts.push(this.karmaText(applied.karma));
        const extra = parts.join(' ');
        this.queue({ ...(this.host.speaker ? { speaker: this.t(this.host.speaker) } : {}), text, ...(extra ? { extra } : {}), button: this.t('ui.terminal.next') });
      });
      if (applied.agency) this.queueAgency(applied.agency.fine);
    }
    // a challenge has no hints (and so no AI): what unlocks is not shown, now or later
    if (!this.challenging) this.hints.push(...r.hints);
    this.risk = r.risk?.percent;
    this.shiftNow = r.shift;
    this.examScore = r.score;
    this.renderSide(r);
    this.promptEl.textContent = this.asking ? this.asking.text : prompt(this.session.state);
    if (r.justWon) {
      // the exam is passed: its clock stops
      if (this.examTimer !== null) {
        clearInterval(this.examTimer);
        this.examTimer = null;
      }
      this.won = true;
      // finished (paid, or a hustle that got caught): the next visit starts a fresh machine
      this.keepOff = true;
      this.forget();
      const end = this.host.complete(this.risk);
      if (end?.kind === 'caught') {
        // the job is not done: the quest stays open, and the terminal closes on the bad news
        this.won = false;
        // the lesson only at a hustle's first ending; the last dialogue closes the terminal
        const after: Dialog[] = [];
        if (end.agency) after.push(this.agencyDialog(end.agency.fine));
        if (end.lesson) after.push({ text: this.t('ui.hustle.lesson'), button: this.t('ui.terminal.continue') });
        const shut = () => this.close();
        this.queue({ text: this.t(end.arrested ? 'ui.hustle.arrested' : 'ui.hustle.caught'), extra: this.caughtText(end), button: this.t('ui.terminal.continue'), ...(after.length === 0 ? { then: shut } : {}) });
        after.forEach((d, i) => this.queue(i === after.length - 1 ? { ...d, then: shut } : d));
        return;
      }
      // a hustle paid now ends on the lesson; an agency visit follows the win; the last one closes
      const hustle = this.quest.quest.kind === 'hustle' && end !== null;
      const after: Dialog[] = [];
      if (end?.agency) after.push(this.agencyDialog(end.agency.fine));
      if (hustle && end.lesson) after.push({ text: this.t('ui.hustle.lesson'), button: this.t('ui.terminal.continue') });
      else if (end?.agency) after.push({ text: this.t('ui.karma.agency_after'), button: this.t('ui.terminal.continue') });
      // the last dialogue is the done banner: Close, or Practice again from a fresh machine; with a
      // par, the commands typed against it (a practice run counts too; the test route keeps nothing)
      const close = () => this.close();
      const par = this.parText();
      const star = this.starText();
      const shift = this.shiftText();
      // an exam's score beside its pass mark: "Passed: 85% (needed: 75%)"
      const score = r.score ? `${this.t('ui.battle.score_passed', { score: r.score.percent, need: r.score.need })} ` : '';
      this.queue({
        text: this.t(star ? 'ui.challenge.won' : hustle ? 'ui.hustle.clean' : 'ui.terminal.won'),
        extra: score + (end ? this.rewardText(end) : this.t('ui.terminal.won_again')),
        ...(par ? { par } : {}),
        ...(star ? { star } : {}),
        ...(shift ? { shift } : {}),
        button: this.t('ui.terminal.continue'),
        ...(after.length === 0 ? { then: close, done: true as const } : {}),
      });
      after.forEach((d, i) => this.queue(i === after.length - 1 ? { ...d, then: close, done: true as const } : d));
    }
  }

  /** A chaos shift's score for the win card, or null without a shift. */
  private shiftText(): string | null {
    const v = this.shiftNow;
    const spec = this.quest.scenario?.shift;
    if (!v || !spec) return null;
    const service = spec.service.split('/').at(-1) ?? spec.service;
    return this.t('ui.shift.result', { service, up: v.up, minutes: v.minutes, percent: Math.round((100 * v.up) / v.minutes), full: v.full, want: v.want });
  }

  /** The par line for a won run (core/par.ts), or null for a quest without a par. */
  private parText(): string | null {
    const par = this.quest.scenario?.par;
    if (par === undefined) return null;
    const commands = this.session.state.counters.commands;
    const prev = this.host.recordPar ? this.host.recordPar(commands) : null;
    return parLine(this.t, { commands, par, recorded: this.host.recordPar !== undefined, prev });
  }

  /** The star line for a won challenge (core/challenge.ts), or null outside one. */
  private starText(): string | null {
    if (!this.challenging) return null;
    const first = this.host.recordStar ? this.host.recordStar() : false;
    return starLine(this.t, { recorded: this.host.recordStar !== undefined, first });
  }

  /** "Karma -20 (Hoodie in a stock photo)": the change and where the meter stands now. */
  private karmaText(delta: number): string {
    return this.t('ui.karma.changed', { delta: delta > 0 ? `+${delta}` : String(delta) });
  }

  /** The three-letter agency: a fine and probation (core/karma.ts). */
  private agencyDialog(fine: number): Dialog {
    return { speaker: this.t('ui.karma.agency_name'), text: this.t('ui.karma.agency'), extra: this.t('ui.karma.agency_fine', { amount: fine }), button: this.t('ui.terminal.next') };
  }

  private queueAgency(fine: number): void {
    this.queue(this.agencyDialog(fine));
  }

  private caughtText(end: Extract<Finished, { kind: 'caught' }>): string {
    const parts = [this.t('ui.toast.money_lost', { amount: end.fine }), this.karmaText(end.karma)];
    parts.push(end.arrested ? this.t('ui.hustle.probation') : this.t('ui.hustle.strikes', { n: end.strikes, max: ARREST_AFTER }));
    return parts.join(' ');
  }

  private renderSide(r: RunResult): void {
    const goal = this.challenging ? goalKey(this.quest) : null;
    if (goal) {
      // a challenge shows the goal alone: no objectives, no notes on what is still wrong, no hints
      const done = goalDone(r.objectives);
      const li = el('li', done ? 'nt-done' : 'nt-open');
      li.append(el('span', 'nt-mark', done ? '●' : '○'), el('span', 'nt-objtext', this.t(goal)));
      this.objList.replaceChildren(li);
      this.objCount.textContent = `${done ? 1 : 0}/1`;
      this.hintList.replaceChildren(el('p', 'nt-nohint', this.t('ui.challenge.no_hints')));
      return;
    }
    this.objList.replaceChildren(
      ...r.objectives.map((o) => {
        const li = el('li', o.done ? 'nt-done' : 'nt-open');
        // shape as well as colour: a filled dot when done, a ring when open
        // a procedure a contractor skips is crossed out, with a dash for a mark
        if (o.skipped && !o.done) li.className = 'nt-skipped';
        const body = el('span', 'nt-objtext', this.t(questKey(this.quest.id, o.text)));
        li.append(el('span', 'nt-mark', o.done ? '●' : o.skipped ? '–' : '○'), body);
        if (o.skipped && !o.done) li.append(el('span', 'nt-skipnote', this.t('ui.terminal.skipped')));
        // a free-text check says exactly what is still wrong (src/sim/check.ts), under the objective
        if (o.note && !o.skipped) {
          const key = o.note.scope === 'quest' ? questKey(this.quest.id, o.note.key) : o.note.key;
          body.append(el('span', 'nt-note', this.t(key, o.note.params)));
        }
        return li;
      }),
    );
    const counted = r.objectives.filter((o) => !o.skipped);
    this.objCount.textContent = `${counted.filter((o) => o.done).length}/${counted.length}`;
    if (r.risk) {
      const lines = r.risk.factors.map((f) => el('li', f.add > 0 ? 'nt-hot' : 'nt-cool', `${f.add > 0 ? '+' : ''}${f.add}% ${this.t(questKey(this.quest.id, f.text))}`));
      const list = el('ul', 'nt-factors');
      list.append(...lines);
      this.heat.replaceChildren(el('p', 'nt-heatline', this.t('ui.terminal.heat_now', { percent: clampRisk(r.risk.percent) })), list);
    }
    if (r.shift) {
      const v = r.shift;
      const service = this.quest.scenario?.shift?.service.split('/').at(-1) ?? '';
      const clock = el('p', 'nt-heatline', v.over ? this.t('ui.shift.over', { minutes: v.minutes }) : this.t('ui.shift.clock', { minute: v.minute, minutes: v.minutes }));
      const now = el('p', v.endpoints === 0 ? 'nt-shiftdown' : v.endpoints < v.want ? 'nt-shiftlow' : 'nt-shiftok', this.t('ui.shift.now', { service, endpoints: v.endpoints, want: v.want }));
      const score = el('p', 'nt-note', this.t('ui.shift.score', { up: v.up, minute: v.minute }));
      this.shiftBox.replaceChildren(clock, now, score);
    }
    this.renderHints();
  }

  /** Mentor hints asked for in this visit (never kept: a resumed machine shows the static text). */
  private mentorText = new Map<string, { text: string; note: string } | 'pending'>();

  /** A hint was just paid for: ask the mentor for its text, if this build and this player have it. */
  private askMentor(key: string): void {
    const mentor = this.host.mentor;
    if (!mentor || this.challenging || this.closedAlready || this.mentorText.has(key)) return;
    this.mentorText.set(key, 'pending');
    // the screen as logical lines (a row xterm wrapped joined to the one before), so the stripper sees a
    // secret whole even when a narrow terminal split it; nothing is sent once the terminal has closed
    void mentor({ quest: this.quest.id, hint: key, level: this.hints.indexOf(key) + 1, screen: this.logicalLines(), alive: () => !this.closedAlready })
      .catch(() => null)
      .then((r) => {
        if (r) this.mentorText.set(key, r);
        else this.mentorText.delete(key);
        if (!this.closedAlready) this.renderHints();
      });
  }

  private renderHints(): void {
    if (this.hints.length === 0) {
      this.hintList.replaceChildren(el('p', 'nt-nohint', this.t('ui.terminal.no_hint')));
      return;
    }
    const last = this.hints.length - 1;
    this.hintList.replaceChildren(
      ...hintCards(this.hints, {
        t: this.t,
        ...(this.host.hints ? { gate: this.host.hints } : {}),
        text: (k) => {
          const m = this.mentorText.get(k);
          return m === 'pending' ? '…' : m ? m.text : this.t(questKey(this.quest.id, k));
        },
        note: (k) => {
          const m = this.mentorText.get(k);
          return m && m !== 'pending' && m.note !== '' ? m.note : null;
        },
        changed: (key) => {
          this.askMentor(key);
          this.renderHints();
          // back to the command line on a desktop; a phone keeps its keyboard down
          if (window.matchMedia?.('(pointer: fine)').matches) this.input.focus({ preventScroll: true });
        },
        cls: (k, i) => `${i === last ? 'nt-hint nt-latest' : 'nt-hint'}${this.mentorText.get(k) === 'pending' ? ' nh-pending' : ''}`,
      }),
    );
  }

  /** The quest's own reward (scaled by AI hints), the hint line, then the homelab's unscaled income. */
  private rewardText(r: Extract<Finished, { kind: 'paid' }>): string {
    const parts = [this.t('ui.quest.reward', { money: r.money, xp: r.xp })];
    if (r.hints > 0) parts.push(this.t(r.hints === 1 ? 'ui.reward.hints_one' : 'ui.reward.hints_many', { hints: r.hints, percent: r.percent }));
    if (r.contract) parts.push(this.t('ui.reward.contract'));
    if (r.income > 0) parts.push(this.t('ui.toast.income', { amount: r.income }));
    if (r.karma !== 0) parts.push(this.karmaText(r.karma));
    return parts.join(' ');
  }

  // ---- dialogue inside the overlay: consequences and the win

  private queue(d: Dialog): void {
    this.dialogs.push(d);
    if (this.dialog.hidden) this.nextDialog();
  }

  private nextDialog(): void {
    this.leaving = false;
    const d = this.dialogs.shift();
    this.shown = d ?? null;
    if (!d) {
      this.dialog.hidden = true;
      this.input.disabled = false;
      this.setQuickEnabled(true);
      if (this.closeAfterDialogs) {
        this.close();
        return;
      }
      this.focus();
      return;
    }
    this.input.disabled = true;
    this.setQuickEnabled(false);
    const parts: HTMLElement[] = [];
    this.dialog.classList.toggle('nt-donebox', d.done === true);
    if (d.done) parts.push(el('div', 'nt-banner', `✓ ${this.t('ui.terminal.done_banner')}`));
    if (d.speaker) parts.push(el('div', 'nt-speaker', d.speaker));
    parts.push(el('p', 'nt-say', d.text));
    if (d.extra) parts.push(el('p', 'nt-extra', d.extra));
    if (d.par) parts.push(el('p', 'nt-par', d.par));
    if (d.star) parts.push(el('p', 'nt-star', d.star));
    if (d.shift) parts.push(el('p', 'nt-par', d.shift));
    if (d.done) parts.push(el('p', 'nt-practicenote', this.t('ui.terminal.practice_offer')));
    // a quest with a challenge offers it on the done banner too (DESIGN.md, Challenge mode)
    const challenge = d.done === true && goalKey(this.quest) !== null;
    // after a won challenge the button says it all ("Challenge" again); the offer line is for the rest
    if (challenge && !d.star) parts.push(el('p', 'nt-practicenote', this.t('ui.challenge.offer')));
    const b = el('button', 'nt-btn nt-primary', d.done ? this.t('ui.close') : d.button);
    b.type = 'button';
    b.addEventListener('click', () => {
      if (d.then) {
        this.dialogs = [];
        d.then();
        return;
      }
      this.nextDialog();
    });
    const row = el('div', 'nt-buttons');
    row.append(b);
    if (d.alt) {
      const alt = d.alt;
      const second = el('button', 'nt-btn nt-again', alt.label);
      second.type = 'button';
      // Stay goes on to whatever waits behind the question; Start over clears the queue itself
      second.addEventListener('click', () => {
        this.leaving = false;
        alt.then();
      });
      row.append(second);
    }
    if (d.done) {
      const again = el('button', 'nt-btn nt-again', this.t('ui.terminal.practice_again'));
      again.type = 'button';
      again.addEventListener('click', () => this.practiceAgain());
      row.append(again);
    }
    if (challenge) {
      const go = el('button', 'nt-btn nt-challengego', this.t('ui.challenge.button'));
      go.type = 'button';
      go.addEventListener('click', () => this.restart(true, true));
      row.append(go);
    }
    parts.push(row);
    this.dialog.replaceChildren(...parts);
    this.dialog.hidden = false;
    // under vim or nano the dialogue waits; focus moves to it when the editor closes
    if (!this.modal.isOpen) b.focus();
  }

  private setQuickEnabled(on: boolean): void {
    for (const b of this.quickBar.querySelectorAll('button')) b.disabled = !on;
  }

  // ---- the editor

  private openEditor(path: string, content: string, mode: 'edit' | ModalMode = 'edit', isNew = false): void {
    if (mode !== 'edit') {
      this.modal.open(mode, path, content, isNew);
      return;
    }
    const e = this.editor;
    e.path = path;
    e.title.textContent = this.t('ui.editor.title', { path });
    e.area.value = normalizeText(content);
    this.editorOriginal = e.area.value;
    this.escArmed = false;
    e.box.hidden = false;
    e.area.setSelectionRange(0, 0);
    e.area.scrollTop = 0;
    this.renderEditor();
    if (this.dialog.hidden) e.area.focus();
  }

  private onEditorKey(e: KeyboardEvent): void {
    const a = this.editor.area;
    if (e.key !== 'Escape') this.escArmed = false;
    if (e.key === 'Tab' && !e.ctrlKey && !e.altKey && !e.metaKey) {
      e.preventDefault();
      // insertText keeps the textarea's undo history; assigning value would clear it
      if (!document.execCommand?.('insertText', false, INDENT)) {
        const r = insertIndent(a.value, a.selectionStart, a.selectionEnd);
        a.value = r.text;
        a.setSelectionRange(r.cursor, r.cursor);
      }
      this.renderEditor();
    } else if ((e.ctrlKey || e.metaKey) && (e.key === 's' || e.key === 'S')) {
      e.preventDefault();
      this.closeEditor(true);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      this.editorEscape();
    }
  }

  private editorEscape(): void {
    // a changed buffer needs a second Esc, so one stray key does not throw the work away
    if (isDirty(this.editorOriginal, this.editor.area.value) && !this.escArmed) {
      this.escArmed = true;
      this.renderEditor();
      return;
    }
    this.closeEditor(false);
  }

  private renderEditor(): void {
    const e = this.editor;
    const text = e.area.value;
    e.gutter.textContent = gutter(text).join('\n');
    e.gutter.scrollTop = e.area.scrollTop;
    const { line, col } = lineCol(text, e.area.selectionStart);
    const tabs = tabLines(text);
    const parts = [
      this.t('ui.editor.position', { line, col }),
      tabs.length === 0 ? this.t('ui.editor.no_tabs') : this.t(tabs.length === 1 ? 'ui.editor.tab_one' : 'ui.editor.tab_many', { lines: tabs.join(', ') }),
      this.t('ui.editor.tab_key'),
      this.escArmed ? this.t('ui.editor.esc_again') : this.t('ui.editor.keys'),
    ];
    e.status.textContent = parts.join(' · ');
    e.status.classList.toggle('nt-warn', tabs.length > 0 || this.escArmed);
  }

  private closeEditor(save: boolean): void {
    const e = this.editor;
    if (e.box.hidden) return;
    e.box.hidden = true;
    if (save) {
      const text = normalizeText(e.area.value);
      const lines = lineCount(text.replace(/\n$/, ''));
      this.print([this.t(lines === 1 ? 'ui.terminal.written_one' : 'ui.terminal.written', { path: e.path, lines })], SGR.dim);
      const r = saveFile(this.session, e.path, text);
      // kubectl edit answers like kubectl: "configmap/x edited"
      if (r.out.length > 0) this.print(r.out, r.exit !== 0 ? SGR.error : undefined);
      this.handle(r);
      if (r.ui?.editor) this.openEditor(r.ui.editor.path, r.ui.editor.content);
    } else {
      this.print([this.t('ui.terminal.discarded', { path: e.path })], SGR.dim);
      const out = cancelEdit(this.session, e.path);
      if (out.length > 0) this.print(out);
    }
    this.persist();
    this.focus();
  }

  // ---- vim and nano

  private modalSave(path: string, text: string, as?: string): { reopen?: { content: string; note: string } } {
    const st = this.session.state;
    const target = as ? resolve(st.cwd, st.home, as) : path;
    if (st.fs[target]?.type === 'dir') return {};
    const r = saveFile(this.session, target, text);
    // kubectl edit answers like kubectl ("configmap/x edited"); the terminal shows it once the editor closes
    if (r.out.length > 0) this.print(r.out, r.exit !== 0 ? SGR.error : undefined);
    this.handle(r);
    this.persistSoon();
    if (r.ui?.editor) return { reopen: { content: r.ui.editor.content, note: r.out[0] ?? '' } };
    return {};
  }

  private modalClosed(path: string, mode: ModalMode, viaCommand: boolean): void {
    const out = cancelEdit(this.session, path);
    if (out.length > 0) this.print(out);
    if (mode === 'vim' && viaCommand && this.host.achieve?.('escaped_vim')) {
      this.print([this.t('ui.vim.escaped')], SGR.gold);
    }
    this.persist();
    this.focus();
  }

  // ---- the phone rules (release flag mobileTerminal, ./phone.ts)

  private readSetting(key: string): string | null {
    try {
      return this.storage?.getItem(key) ?? null;
    } catch {
      return null;
    }
  }

  /** The output's font size: the player's own, else what fits about 80 columns into `width` px. */
  private fontSize(width = this.screen.getBoundingClientRect().width): number {
    if (this.fontSetting !== null) return this.fontSetting;
    const probe = el('span', 'nt-probe', 'W'.repeat(20));
    probe.style.font = `100px ${FONT}`;
    this.screen.append(probe);
    const advance = probe.getBoundingClientRect().width / 2000;
    probe.remove();
    // the same room fit() gives xterm: 6 px padding and the 14 px scrollbar
    return autoFontSize(width - 20, advance);
  }

  private setFont(size: number): void {
    this.fontSetting = size;
    try {
      this.storage?.setItem(FONT_KEY, String(size));
    } catch {
      // the size lasts until the terminal closes
    }
    this.fit();
  }

  /** "Rotate your phone": a calm card over the terminal while a phone is held upright. */
  private buildRotateCard(): HTMLDivElement {
    const t = this.t;
    const card = el('div', 'nt-rotate');
    card.setAttribute('role', 'group');
    card.setAttribute('aria-labelledby', 'nt-rotate-title');
    card.hidden = true;
    const art = el('div', 'nt-rotate-art');
    art.setAttribute('aria-hidden', 'true');
    art.append(el('span', 'nt-rotate-phone'));
    const title = el('h2', 'nt-rotate-title', t('ui.terminal.rotate_title'));
    title.id = 'nt-rotate-title';
    const text = el('p', 'nt-rotate-text', t('ui.terminal.rotate_text'));
    const row = el('div', 'nt-buttons');
    const leave = el('button', 'nt-btn nt-primary', t('ui.terminal.close'));
    leave.type = 'button';
    // the terminal behind the card is out of reach, so no "Leave?" there: close keeps the machine anyway
    leave.addEventListener('click', () => this.close());
    const stay = el('button', 'nt-btn nt-again', t('ui.terminal.rotate_stay'));
    stay.type = 'button';
    stay.addEventListener('click', () => {
      this.rotateDone = true;
      this.phoneLayout();
    });
    row.append(leave, stay);
    card.append(art, title, text, row);
    return card;
  }

  /** After a turn: the rotate card up or down, the terminal behind it out of reach while it shows. */
  private phoneLayout(): void {
    const card = this.rotateCard;
    if (!card || this.closedAlready) return;
    const rotate = wantsRotate(screenShape(), this.rotateDone);
    if (rotate === !card.hidden) return;
    card.hidden = !rotate;
    this.win.inert = rotate;
    this.win.setAttribute('aria-hidden', String(rotate));
    if (rotate) {
      this.rotating = true;
      // shown once per device: the next terminal, and a later turn upright, never ask again
      try {
        this.storage?.setItem(ROTATE_KEY, ROTATE_ASKED);
      } catch {
        // storage refused: this visit still asks only once
      }
      // the keyboard goes down: nothing behind the card takes typing
      (document.activeElement as HTMLElement | null)?.blur?.();
      card.querySelector<HTMLButtonElement>('button')?.focus({ preventScroll: true });
    } else if (this.rotating) {
      // turned sideways (or "Stay upright"): answered
      this.rotateDone = true;
      this.rotating = false;
      this.fit();
      this.focus();
    }
  }

  private coastFrame = 0;

  /** The output on a phone: a finger drags its lines and a flick coasts on (momentum), a pinch sizes the
   *  letters, new output keeps to the newest line unless the player scrolled up, and a button jumps back.
   *  xterm's own touch handling and the page's panning never see these touches (touch-action none). */
  private phoneOutput(): void {
    const term = this.term;
    const jump = el('button', 'nt-jump', '↓');
    jump.type = 'button';
    jump.title = this.t('ui.terminal.jump');
    jump.setAttribute('aria-label', this.t('ui.terminal.jump'));
    jump.hidden = true;
    jump.addEventListener('mousedown', (e) => e.preventDefault());
    jump.addEventListener('click', () => this.follow());
    this.screen.append(jump);
    this.jumpBtn = jump;
    // the player's scroll decides: at the bottom the output follows, above it the output stays put
    term.onScroll(() => this.scrolled());
    term.onWriteParsed(() => {
      if (this.pinned && !this.isAtBottom()) term.scrollToBottom();
      this.scrolled();
    });

    const lineHeight = () => (this.screen.querySelector('.xterm-rows > div')?.getBoundingClientRect().height ?? 0) || (term.options.fontSize ?? 14) * LINE_HEIGHT;
    let lastY = 0;
    let carry = 0;
    let moved = false;
    // the finger went further than a tap's wobble, in any direction: no tap, even when it never scrolled
    let wandered = false;
    let startX = 0;
    let samples: { t: number; y: number }[] = [];
    let pinch: { distance: number; size: number } | null = null;
    // a pinch ended with a finger still down: that finger scrolls nothing until every finger is up
    let afterPinch = false;
    const fingers = (e: TouchEvent) => e.targetTouches;
    const distance = (e: TouchEvent) => {
      const t = fingers(e);
      return Math.hypot(t[0]!.clientX - t[1]!.clientX, t[0]!.clientY - t[1]!.clientY);
    };
    const scrollPx = (px: number) => {
      const r = linesFor(px, carry, lineHeight());
      carry = r.carry;
      if (r.lines !== 0) term.scrollLines(r.lines);
    };
    const onJump = (e: TouchEvent) => this.jumpBtn?.contains(e.target as Node) === true;
    const opts = { capture: true, passive: false } as const;
    this.screen.addEventListener(
      'touchstart',
      (e) => {
        // the jump button is a button: its tap is its own
        if (onJump(e)) return;
        e.stopPropagation();
        if (this.coastFrame) cancelAnimationFrame(this.coastFrame);
        this.coastFrame = 0;
        if (fingers(e).length >= 2) {
          pinch = { distance: distance(e), size: this.fontSize() };
          e.preventDefault();
          return;
        }
        if (pinch || afterPinch) return;
        lastY = fingers(e)[0]!.clientY;
        startX = fingers(e)[0]!.clientX;
        carry = 0;
        moved = false;
        wandered = false;
        samples = [{ t: performance.now(), y: lastY }];
      },
      opts,
    );
    this.screen.addEventListener(
      'touchmove',
      (e) => {
        if (onJump(e)) return;
        e.stopPropagation();
        if (pinch && fingers(e).length >= 2) {
          e.preventDefault();
          const size = pinchFont(pinch.size, pinch.distance, distance(e));
          if (size !== this.fontSize()) {
            this.fontSetting = size;
            this.fit();
          }
          return;
        }
        if (pinch || afterPinch || samples.length === 0 || fingers(e).length === 0) return;
        const y = fingers(e)[0]!.clientY;
        if (Math.hypot(fingers(e)[0]!.clientX - startX, y - samples[0]!.y) >= 10) wandered = true;
        if (!moved && Math.abs(y - samples[0]!.y) < 6) return;
        e.preventDefault();
        moved = true;
        // a finger moving up shows later lines
        scrollPx(lastY - y);
        lastY = y;
        samples.push({ t: performance.now(), y });
        if (samples.length > 8) samples.shift();
      },
      opts,
    );
    const end = (e: TouchEvent) => {
      if (onJump(e)) return;
      e.stopPropagation();
      if (pinch) {
        e.preventDefault();
        if (fingers(e).length < 2) {
          if (this.fontSetting !== null) this.setFont(this.fontSetting);
          pinch = null;
          afterPinch = fingers(e).length > 0;
          samples = [];
        }
        return;
      }
      if (afterPinch) {
        // the last finger of a pinch lifting is no tap: no mouse events, nothing put away
        e.preventDefault();
        if (fingers(e).length === 0) afterPinch = false;
        return;
      }
      const flicked = moved;
      moved = false;
      if (!flicked) {
        // a tap puts the keyboard and the panels away, here and not on the mouse events that would follow:
        // xterm would focus its own textarea on their mousedown
        if (e.type === 'touchend' && !wandered && fingers(e).length === 0) {
          e.preventDefault();
          if (!this.term.hasSelection()) this.putAway();
        }
        return;
      }
      e.preventDefault();
      // an interrupted gesture (the system took it) does not coast
      if (e.type === 'touchcancel') return;
      let speed = releaseSpeed(samples, performance.now());
      samples = [];
      if (speed === 0 || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
      let last = performance.now();
      const step = (now: number) => {
        const r = coast(speed, Math.max(0, Math.min(48, now - last)));
        last = Math.max(last, now);
        speed = r.speed;
        scrollPx(r.px);
        const top = term.buffer.active.viewportY;
        if (this.closedAlready || speed === 0 || (r.px > 0 && this.isAtBottom()) || (r.px < 0 && top === 0)) {
          this.coastFrame = 0;
          return;
        }
        this.coastFrame = requestAnimationFrame(step);
      };
      this.coastFrame = requestAnimationFrame(step);
    };
    this.screen.addEventListener('touchend', end, opts);
    this.screen.addEventListener('touchcancel', end, opts);
  }

  private isAtBottom(): boolean {
    const b = this.term.buffer.active;
    return atBottom(b.viewportY, b.baseY);
  }

  private scrolled(): void {
    this.pinned = this.isAtBottom();
    if (this.jumpBtn) this.jumpBtn.hidden = this.pinned;
  }

  /** Back to the newest line, and follow it again. */
  private follow(): void {
    if (this.coastFrame) cancelAnimationFrame(this.coastFrame);
    this.coastFrame = 0;
    this.pinned = true;
    this.term.scrollToBottom();
    const hadFocus = this.jumpBtn !== null && document.activeElement === this.jumpBtn;
    if (this.jumpBtn) this.jumpBtn.hidden = true;
    // activated from a keyboard or a screen reader: the focus goes on to the input, not to the page
    if (hadFocus) this.focus();
  }

  // ---- closing

  close(): void {
    if (this.closedAlready) return;
    // the machine as it is now, the open editor included, for the next visit
    this.persist();
    this.closedAlready = true;
    if (this.examTimer !== null) clearInterval(this.examTimer);
    this.leaving = false;
    this.unsave();
    this.unback();
    this.modal.dismiss();
    this.resize?.disconnect();
    this.unfollow();
    this.unturn();
    if (this.coastFrame) cancelAnimationFrame(this.coastFrame);
    this.term.dispose();
    this.root.remove();
    this.host.closed(this.won);
  }
}

export function openTerminal(quest: QuestEntry, host: TerminalHost, parent?: HTMLElement): TerminalOverlay {
  return new TerminalOverlay(quest, host, parent);
}
