// What the battle screen shows and how the player's input changes it, without the DOM. The
// overlay (src/game/battle/BattleOverlay.ts) renders a Screen and turns clicks and keys into
// the calls below; every rule about what may be picked, when Send works, what goes into the
// transcript and what the debrief holds lives here, so it is tested in Node.
//
// A Screen moves through three phases:
//   answer  a round is on screen; the player picks cards (or orders them) and sends
//   review  the answer, its mark and the explanations are in the transcript; Continue goes on
//   end     the battle is won or lost; the debrief lists every round; Try again starts over
//
// A command round (a line typed at a `$` prompt) holds the typed line as its one-item selection
// (typeLine); the answer and the debrief carry it as typed text, not a locale key. A Tech Leader's
// fight (kind leader) has no pass mark: the player's plate shows Confidence, the leader's phase lines
// join the transcript, and a lost fight ends with the way back to town (retreatOf), not Try again.
//
// Text is never stored here, only locale keys: the screen is translated when it is drawn, so
// the NL/EN toggle reaches a battle that is already open.
//
// A turn-based fight (the turn layer, src/battle/turns.ts; release flag worldMap) adds a fourth phase
// before answer:
//   act     the round's question is on screen; the player picks an action: Answer (on to the cards),
//           the backpack (a coffee, a haiku hint) or Walk away (the overlay closes)
// and the opponent's moves, the statuses, the items and each turn's start join the transcript. Answer
// leads to the answer phase as before; a coffee goes straight to review (it took the action); a haiku hint
// stays in the turn and opens the cards with one struck out (or the first step set, or the tool named).

import { type BattleRound, type BattleKind, type Grade, questKey } from '../content/types';
import { answerRound, battleScore, type BattleState, type CompiledBattle, isLeader, presentRound, retryBattle, type RoundResult, type RoundView, startBattle } from './engine';
import { MAX_COMMAND } from './score';
import { type Haiku, HAIKU_LINES, haikuFor } from './haiku';
import * as T from './turns';

/** One entry in the chat transcript. Keys are full locale keys. */
export type Entry =
  /** how the battle reached the player: the first intro line (PAGER 03:07 · ..., Incoming: ...) */
  | { kind: 'announce'; text: string }
  /** the fight's opening line (the battle's own or the kind's default, with the opponent's name);
   *  the screen fills in the words, since the default needs the giver's name */
  | { kind: 'encounter' }
  /** the rest of the intro and the outro: narration, no speaker */
  | { kind: 'narration'; text: string }
  /** the opponent's move this turn (a round's `attack`), said before the question */
  | { kind: 'attack'; text: string; round: string }
  /** the attacker speaks; `round` is the round the line belongs to */
  | { kind: 'attacker'; text: string; round: string }
  /** the player's answer: the cards sent, in order (numbered for an order round); `typed`: texts is
   *  the line the player typed in a command round, as typed, not a locale key */
  | { kind: 'answer'; round: string; texts: string[]; ordered: boolean; typed?: boolean }
  /** under the answer: the mark, the meter changes and the explanations; `shown`, after a command
   *  round's answer that was not perfect: a right line, as text */
  | { kind: 'note'; round: string; grade: Grade; crit: boolean; confidence: number; pressure: number; explanations: string[]; shown?: string }
  /** a Tech Leader changes gear: their phase line, said as their meter falls past it */
  | { kind: 'phase'; text: string; round: string }
  /** a turn-based fight: a new turn, and who is quicker in it */
  | { kind: 'turn'; n: number; foeFirst: boolean }
  /** the opponent's move (full keys): Confidence lost, the modifier, the status it brought */
  | { kind: 'foe'; name: string; line: string; confidence: number; mod: number; status?: T.StatusId }
  /** an item used from the backpack: Confidence back, on-call fatigue gone */
  | { kind: 'item'; item: string; confidence: number; cured: boolean }
  /** on-call fatigue at the end of a turn */
  | { kind: 'drain'; confidence: number }
  /** a haiku hint: its three lines (keys) and what it did */
  | { kind: 'haiku'; lines: readonly string[]; haiku: Haiku; text?: string };

export type Phase = 'act' | 'answer' | 'review' | 'end';

/** A turn-based fight's part of the screen (null in every other battle). */
export interface TurnView {
  rules: T.TurnRules;
  ts: T.TurnState;
  /** the carried items left (GameState.bag), as the screen spends them */
  bag: Readonly<Record<string, number>>;
  /** the act phase: the three actions, or the backpack opened */
  menu: 'actions' | 'items';
  /** this round's haiku, once used */
  haiku: Haiku | null;
  /** the opponent's move of the last step, for the caption and the hit effects */
  foe: T.FoeEvent | null;
  /** that move came after the player's action (the player was quicker in the turn just played) */
  foeAfter: boolean;
}

export interface DebriefRow {
  round: string;
  /** the question (the round's last prompt line) */
  question: string;
  /** the answer the player sent, as card text keys */
  answer: string[];
  ordered: boolean;
  /** the answer is the line typed in a command round, not card keys */
  typed?: boolean;
  /** a right line, after a command round's answer that was not perfect */
  shown?: string;
  grade: Grade;
  crit: boolean;
  explanations: string[];
}

export interface Screen {
  readonly battle: CompiledBattle;
  readonly quest: string;
  readonly state: BattleState;
  readonly phase: Phase;
  /** the round on screen (answer phase) or just answered (review phase); null at the end */
  readonly view: RoundView | null;
  /** picked card ids; for an order round, every card in the player's current order */
  readonly selection: readonly string[];
  readonly transcript: readonly Entry[];
  readonly debrief: readonly DebriefRow[];
  /** the last answer's result (review and end phases) */
  readonly last: RoundResult | null;
  /** a turn-based fight's turn, backpack and opponent (the turn layer); null otherwise */
  readonly turns: TurnView | null;
}

/** Locale keys for the header and the meters, per kind (DESIGN.md, Battles: Meters). */
export const KIND_KEY: Readonly<Record<BattleKind, string>> = {
  design: 'ui.battle.kind.design',
  incident: 'ui.battle.kind.incident',
  stakeholder: 'ui.battle.kind.stakeholder',
  exam: 'ui.battle.kind.exam',
  guardian: 'ui.battle.kind.guardian',
  leader: 'ui.battle.kind.leader',
};
export const PRESSURE_KEY: Readonly<Record<BattleKind, string>> = {
  design: 'ui.battle.pressure.design',
  incident: 'ui.battle.pressure.incident',
  stakeholder: 'ui.battle.pressure.stakeholder',
  exam: 'ui.battle.pressure.exam',
  guardian: 'ui.battle.pressure.guardian',
  leader: 'ui.battle.pressure.leader',
};
export const GRADE_KEY: Readonly<Record<Grade, string>> = {
  best: 'ui.battle.grade.best',
  fair: 'ui.battle.grade.fair',
  weak: 'ui.battle.grade.weak',
};
/** The mark next to a grade's word: meaning never by colour alone. */
export const GRADE_MARK: Readonly<Record<Grade, string>> = { best: '✓', fair: '½', weak: '✗' };

/** How the cards of a round are answered; `type`: a command round's line, typed at a prompt. */
export type Interaction = 'one' | 'many' | 'order' | 'type';

export function interactionOf(round: BattleRound): Interaction {
  if (round.type === 'order') return 'order';
  if (round.type === 'command') return 'type';
  return round.type === 'clarify' && (round.pick ?? 1) > 1 ? 'many' : 'one';
}

/** The instruction over the cards: a locale key and its parameters. */
export function instructionOf(view: RoundView): { key: string; params?: Record<string, number> } {
  const r = view.round;
  if (r.type === 'order') return { key: 'ui.battle.order' };
  if (r.type === 'clarify') return view.pick > 1 ? { key: 'ui.battle.pick', params: { n: view.pick } } : { key: 'ui.battle.pick_one' };
  if (r.type === 'flaw') return { key: 'ui.battle.pick_flaw' };
  if (r.type === 'estimate') return { key: 'ui.battle.pick_range' };
  if (r.type === 'command') return { key: 'ui.battle.type_command' };
  return { key: 'ui.battle.pick_one' };
}

/** The locale key of a card's text. */
/** Where an arrow key goes in a list of `n` cards laid out in `cols` columns, row by row (the battle scene's
 *  moves two by two; one column in the war room): Left and Right one card, Up and Down one row, each wrapping
 *  round. Null for another key. */
export function gridStep(key: string, i: number, n: number, cols: number): number | null {
  if (n <= 0) return null;
  const c = Math.max(1, Math.min(cols, n));
  if (key === 'ArrowRight') return (i + 1) % n;
  if (key === 'ArrowLeft') return (i - 1 + n) % n;
  // down from the last row: the top of the column; up from the top row: the column's last card
  if (key === 'ArrowDown') return i + c < n ? i + c : i % c;
  if (key === 'ArrowUp') return i - c >= 0 ? i - c : (i % c) + c * Math.floor((n - 1 - (i % c)) / c);
  return null;
}

export function cardText(round: BattleRound, id: string): string {
  if (round.type === 'command') return id;
  const card = round.type === 'order' ? round.items.find((i) => i.id === id) : round.options.find((o) => o.id === id);
  return card ? card.text : id;
}

/** A round's lines in the transcript: the opponent's move (when the round has one), then the prompt. */
const promptEntries = (quest: string, view: RoundView | null): Entry[] => {
  if (!view) return [];
  const r = view.round;
  return [
    ...(r.attack !== undefined ? [{ kind: 'attack' as const, text: questKey(quest, r.attack), round: r.id }] : []),
    ...r.prompt.map((p) => ({ kind: 'attacker' as const, text: questKey(quest, p), round: r.id })),
  ];
};

/** Selection a round starts with: nothing picked, or the cards in display order for an order round. */
const freshSelection = (view: RoundView | null): string[] => (view && view.round.type === 'order' ? [...view.cards] : []);

function begin(b: CompiledBattle, quest: string, state: BattleState, turns: TurnView | null = null): Screen {
  const view = presentRound(b, state);
  const [first, ...rest] = b.spec.intro;
  const transcript: Entry[] = [
    ...(first !== undefined ? [{ kind: 'announce' as const, text: questKey(quest, first) }] : []),
    { kind: 'encounter' as const },
    ...rest.map((k) => ({ kind: 'narration' as const, text: questKey(quest, k) })),
    // the long version after a win is not announced: the round count shows it, and the end says it pays nothing (#58;
    // Mark, 17 Dec 2026: "2-3 dialogue, battle, let's go")
  ];
  const screen: Screen = { battle: b, quest, state, phase: 'answer', view, selection: freshSelection(view), transcript, debrief: [], last: null, turns };
  if (turns) return startTurn({ ...screen, turns: { ...turns, ts: T.startTurns() } }, true);
  return { ...screen, transcript: [...transcript, ...promptEntries(quest, view)] };
}

/** A turn begins: say whose turn is quicker, let a quicker opponent move, then the round's question. */
function startTurn(s: Screen, fresh: boolean): Screen {
  const tv = s.turns!;
  const r = T.beginTurn(tv.rules, s.battle, s.state, tv.ts);
  const view = r.state.status === 'active' ? presentRound(s.battle, r.state) : s.view;
  const newRound = fresh || view?.round.id !== s.view?.round.id;
  const transcript: Entry[] = [...s.transcript, { kind: 'turn', n: r.turns.turn, foeFirst: r.turns.foeFirst }, ...foeEntries(r.event), ...(newRound && r.state.status === 'active' ? promptEntries(s.quest, view) : [])];
  const turns: TurnView = { ...tv, ts: r.turns, menu: 'actions', foe: r.event, foeAfter: false, haiku: newRound ? null : tv.haiku };
  // a quicker opponent's move can end the fight before the player acts: show it, then the end
  const over = r.state.status !== 'active';
  return { ...s, state: r.state, view, selection: newRound ? freshSelection(view) : s.selection, phase: over ? 'review' : 'act', last: over ? null : s.last, transcript, turns };
}

const foeEntries = (e: T.FoeEvent | null): Entry[] =>
  e ? [{ kind: 'foe', name: e.move.name, line: e.move.line, confidence: e.confidence, mod: e.mod, ...(e.status ? { status: e.status } : {}) }] : [];

/** After the player's action: the opponent's move when the player was quicker, then the end of the turn. */
function finishTurn(s: Screen, state: BattleState, ts: T.TurnState): { state: BattleState; ts: T.TurnState; entries: Entry[]; foe: T.FoeEvent | null } {
  const tv = s.turns!;
  const after = ts.foeFirst ? { state, turns: ts, event: null } : T.foeAct(tv.rules, s.battle, state, ts);
  const end = T.endTurn(after.state, after.turns);
  return {
    state: end.state,
    ts: end.turns,
    foe: after.event,
    entries: [...foeEntries(after.event), ...(end.drained !== 0 ? [{ kind: 'drain' as const, confidence: end.drained }] : [])],
  };
}

/** The act phase: Answer opens the cards, the backpack its items. */
export function choose(s: Screen, action: 'answer' | 'items'): Screen {
  if (s.phase !== 'act' || !s.turns) return s;
  if (action === 'answer') return { ...s, phase: 'answer', turns: { ...s.turns, menu: 'actions' } };
  return { ...s, turns: { ...s.turns, menu: 'items' } };
}

/** Back: from the backpack to the actions, or from the cards to the actions (nothing is answered yet). */
export function back(s: Screen): Screen {
  if (!s.turns) return s;
  if (s.phase === 'act' && s.turns.menu === 'items') return { ...s, turns: { ...s.turns, menu: 'actions' } };
  if (s.phase === 'answer') return { ...s, phase: 'act', turns: { ...s.turns, menu: 'actions' } };
  return s;
}

/** How many of an item the player still carries. */
export const carried = (s: Pick<Screen, 'turns'>, item: string): number => s.turns?.bag[item] ?? 0;

/** Drink a coffee (it takes the action): Confidence back, on-call fatigue gone; then the opponent, then the turn's end. */
export function useCoffee(s: Screen): Screen {
  if (s.phase !== 'act' || !s.turns || carried(s, T.COFFEE) <= 0) return s;
  const tv = s.turns;
  const c = T.drinkCoffee(s.battle, s.state, tv.ts);
  const f = finishTurn(s, c.state, c.turns);
  return {
    ...s,
    state: f.state,
    phase: 'review',
    last: null,
    transcript: [...s.transcript, { kind: 'item', item: T.COFFEE, confidence: c.healed, cured: c.cured }, ...f.entries],
    turns: { ...tv, ts: f.ts, bag: { ...tv.bag, [T.COFFEE]: carried(s, T.COFFEE) - 1 }, menu: 'actions', foe: f.foe, foeAfter: f.foe !== null },
  };
}

/** May a haiku hint be used now (once a round, on a round it has something for)? */
export function canHaiku(s: Screen): boolean {
  return !!s.turns && !s.turns.haiku && (s.phase === 'act' || s.phase === 'answer') && !!s.view && haikuFor(s.view.round, s.view.cards) !== null;
}

/** A haiku hint, paid for by the game (core/tokens.ts) before this is called: no action spent, on to the cards. */
export function useHaiku(s: Screen): Screen {
  if (!canHaiku(s)) return s;
  const v = s.view!;
  const h = haikuFor(v.round, v.cards)!;
  // the first step set in its place; a struck card that was picked is unpicked
  const selection = h.kind === 'first' ? [h.card, ...s.selection.filter((x) => x !== h.card)] : h.kind === 'strike' ? s.selection.filter((x) => x !== h.card) : s.selection;
  const text = h.kind === 'tool' ? h.word : questKey(s.quest, cardText(v.round, h.card));
  return {
    ...s,
    phase: 'answer',
    selection,
    transcript: [...s.transcript, { kind: 'haiku', lines: HAIKU_LINES[h.kind], haiku: h, text }],
    turns: { ...s.turns!, haiku: h, menu: 'actions' },
  };
}

/** Is this card struck out by the round's haiku? */
export const struck = (s: Pick<Screen, 'turns'>, id: string): boolean => s.turns?.haiku?.kind === 'strike' && s.turns.haiku.card === id;

/**
 * Open the screen on a fresh battle. `attempt` is how many tries came before this one (the game
 * remembers it while it runs, so a battle closed and opened again still shows its hints and a
 * new card order).
 */
export function openScreen(b: CompiledBattle, opts: { seed?: number; hintBoost?: number; attempt?: number; turns?: T.TurnRules | null; bag?: Readonly<Record<string, number>> } = {}): Screen {
  const turns: TurnView | null = opts.turns ? { rules: opts.turns, ts: T.startTurns(), bag: { ...(opts.bag ?? {}) }, menu: 'actions', haiku: null, foe: null, foeAfter: false } : null;
  return begin(b, b.id, { ...startBattle(b, opts), attempt: Math.max(0, opts.attempt ?? 0) }, turns);
}

/** The attempt number for the next opening after the player closes this screen: a finished try
 *  or one left half-way (after at least one answer) counts; opening and leaving at once does not. */
export const attemptsAfter = (s: Screen): number => s.state.attempt + (s.state.status !== 'active' || s.state.log.length > 0 ? 1 : 0);

/**
 * Pick or unpick a card. Pick-one rounds work like radio buttons: a pick replaces the pick, and
 * picking the picked card again keeps it. A pick-many round never holds more
 * than it allows: a further pick is refused (the screen is returned unchanged) until one is
 * unpicked. Order rounds ignore this (use move).
 */
export function toggle(s: Screen, id: string): Screen {
  if (s.phase !== 'answer' || !s.view || !s.view.cards.includes(id) || struck(s, id)) return s;
  const mode = interactionOf(s.view.round);
  if (mode === 'order' || mode === 'type') return s;
  if (mode === 'one') return s.selection[0] === id ? s : { ...s, selection: [id] };
  if (s.selection.includes(id)) return { ...s, selection: s.selection.filter((x) => x !== id) };
  if (s.selection.length >= s.view.pick) return s;
  return { ...s, selection: [...s.selection, id] };
}

/** Is the pick-many round full, so the other cards cannot be picked now? */
export const full = (s: Screen): boolean => !!s.view && interactionOf(s.view.round) === 'many' && s.selection.length >= s.view.pick;

/** Move a card in an order round from one position to another (clamped to the list). */
export function move(s: Screen, from: number, to: number): Screen {
  if (s.phase !== 'answer' || !s.view || s.view.round.type !== 'order') return s;
  const n = s.selection.length;
  if (from < 0 || from >= n) return s;
  const dest = Math.max(0, Math.min(n - 1, to));
  if (dest === from) return s;
  const next = [...s.selection];
  const [card] = next.splice(from, 1);
  next.splice(dest, 0, card!);
  return { ...s, selection: next };
}

/** The line typed so far in a command round (nothing else changes); other rounds ignore it. */
export function typeLine(s: Screen, line: string): Screen {
  if (s.phase !== 'answer' || !s.view || s.view.round.type !== 'command') return s;
  return { ...s, selection: [line.slice(0, MAX_COMMAND)] };
}

export const canSend = (s: Screen): boolean =>
  s.phase === 'answer' && !!s.view && s.selection.length === s.view.pick && (s.view.round.type !== 'command' || s.selection[0]!.trim() !== '');

/** Send the selection: the answer and its note join the transcript; the phase becomes review. */
export function send(s: Screen): Screen {
  if (!canSend(s) || !s.view) return s;
  const round = s.view.round;
  const typed = round.type === 'command';
  const answer: string[] = typed ? [s.selection[0]!.trim()] : [...s.selection];
  const turned = s.turns ? T.answerTurn(s.battle, s.state, s.turns.ts, answer) : null;
  const { state: answered, result } = turned ?? answerRound(s.battle, s.state, answer);
  // a turn-based fight: the opponent's move when the player was quicker, then the end of the turn
  const fin = s.turns && turned ? finishTurn(s, answered, turned.turns) : null;
  const state = fin ? fin.state : answered;
  const ordered = round.type === 'order';
  const texts = typed ? answer : answer.map((id) => questKey(s.quest, cardText(round, id)));
  const explanations = result.explanations.map((k) => questKey(s.quest, k));
  const question = round.prompt[round.prompt.length - 1]!;
  const shown = typed && result.quality < 1 ? result.best[0] : undefined;
  const extra = { ...(typed ? { typed } : {}), ...(shown !== undefined ? { shown } : {}) };
  return {
    ...s,
    state,
    phase: 'review',
    last: result,
    transcript: [
      ...s.transcript,
      { kind: 'answer', round: round.id, texts, ordered, ...(typed ? { typed } : {}) },
      { kind: 'note', round: round.id, grade: result.grade, crit: result.crit, confidence: result.confidence, pressure: result.pressure, explanations, ...(shown !== undefined ? { shown } : {}) },
      ...(result.phase !== undefined ? [{ kind: 'phase' as const, text: questKey(s.quest, result.phase), round: round.id }] : []),
      ...(fin ? fin.entries : []),
    ],
    ...(s.turns && fin ? { turns: { ...s.turns, ts: fin.ts, foe: fin.foe, foeAfter: fin.foe !== null } } : {}),
    debrief: [...s.debrief, { round: round.id, question: questKey(s.quest, question), answer: texts, ordered, ...extra, grade: result.grade, crit: result.crit, explanations }],
  };
}

/** The round id of the opponent's lines when it gives in (an `attacker` entry after the last note). */
export const CONCEDE = 'concede';

/**
 * What the opponent says when it gives in, as full locale keys: the battle's `outro.concede`
 * (Vonk's apology on a prompt-tower floor), on a won battle at the end only; [] otherwise.
 */
export function conceded(s: Pick<Screen, 'battle' | 'quest' | 'state'>): string[] {
  if (s.state.status !== 'won') return [];
  return (s.battle.spec.outro.concede ?? []).map((k) => questKey(s.quest, k));
}

/** The battle is over (after the answer that ended it is sent). */
export const finished = (s: Screen): boolean => s.state.status !== 'active';

/** From review: the next round's prompt, or the end with the outro. */
export function next(s: Screen): Screen {
  if (s.phase !== 'review') return s;
  if (finished(s)) {
    const won = s.state.status === 'won';
    const outro = won ? s.battle.spec.outro.won : s.battle.spec.outro.lost;
    // a win: the opponent gives in first, in its own words (Vonk's apology), then the narration
    const concede = won ? conceded(s) : [];
    return {
      ...s,
      phase: 'end',
      view: null,
      selection: [],
      transcript: [
        ...s.transcript,
        ...concede.map((text) => ({ kind: 'attacker' as const, text, round: CONCEDE })),
        ...outro.map((k) => ({ kind: 'narration' as const, text: questKey(s.quest, k) })),
      ],
    };
  }
  if (s.turns) return startTurn(s, false);
  const view = presentRound(s.battle, s.state);
  return { ...s, phase: 'answer', view, selection: freshSelection(view), transcript: [...s.transcript, ...promptEntries(s.quest, view)] };
}

/** A fresh try from any phase: meters refilled, a new card order, hints for the next attempt. Items used
 *  stay used (the backpack is the player's, not the fight's). */
export function retry(s: Screen): Screen {
  return begin(s.battle, s.quest, retryBattle(s.battle, s.state), s.turns ? { ...s.turns, haiku: null, foe: null, foeAfter: false, menu: 'actions' } : null);
}

/**
 * The whiteboard of a design interview (DESIGN.md, Battles: Layout): the requirements so far,
 * which are the context lines the interviewer has given (every prompt line before a round's
 * question, from the rounds reached so far), and in a "spot the flaw" round the proposal being
 * judged. Notes are locale keys; boardText drops the speech marks from the translated text.
 */
export function whiteboard(s: Screen): { notes: string[]; proposal: string[] } {
  const reached = s.debrief.length + (s.phase === 'answer' ? 1 : 0);
  const notes = s.battle.spec.rounds
    .slice(0, reached)
    .flatMap((r) => r.prompt.slice(0, -1))
    .map((k) => questKey(s.quest, k));
  const round = s.view?.round;
  const proposal = s.phase === 'answer' && round?.type === 'flaw' ? round.proposal.map((k) => questKey(s.quest, k)) : [];
  return { notes, proposal };
}

/** Drop the speech marks around a whiteboard note (it is written up, not said). */
export const boardText = (text: string): string => {
  const m = /^\s*["“„](.*?)["”]?\s*$/s.exec(text);
  return m ? m[1]! : text;
};

/** Meter tone (DESIGN.md, Battles: Colours): Confidence is "ok" above half its maximum. */
export const confidenceTone = (value: number, max: number): 'ok' | 'low' => (value * 2 > max ? 'ok' : 'low');

/**
 * The score as the player reads it: Confidence in percent of full, the pass mark beside it, and
 * the end screen's line ("Passed: 95% (needed: 80%)"). The same battleScore that decided the
 * result (engine.ts), so the screen never shows a passing number on a lost battle.
 */
export function scoreOf(s: Pick<Screen, 'battle' | 'state'>): { score: number; need: number } {
  return { score: battleScore(s.battle, s.state), need: s.battle.need };
}

/** The end screen's score line: the locale key and its values, or null while the battle runs. A
 *  Tech Leader's fight has no pass mark: it says how it ended (knocked out, out of confidence, or
 *  the leader still standing when the questions ran out). */
export function scoreLine(s: Pick<Screen, 'battle' | 'state'>): { key: string; vars: { score: number; need: number } } | null {
  if (s.state.status === 'active') return null;
  if (isLeader(s.battle.spec)) {
    const key = s.state.status === 'won' ? 'ui.battle.leader.won' : s.state.confidence === 0 ? 'ui.battle.leader.out' : 'ui.battle.leader.standing';
    return { key, vars: scoreOf(s) };
  }
  return { key: s.state.status === 'won' ? 'ui.battle.score_passed' : 'ui.battle.score_failed', vars: scoreOf(s) };
}

/** Does this fight have a pass mark to show on the player's plate (every fight but a Tech Leader's)? */
export const hasPassMark = (s: Pick<Screen, 'battle'>): boolean => !isLeader(s.battle.spec);

/** Where a lost Tech Leader fight sends the player (the last town), or null: any other battle, not lost, or
 *  practice (the long version, or a try after this sitting's win: the leader was already beaten). */
export function retreatOf(s: Pick<Screen, 'battle' | 'state'>): { map: string; point: string } | null {
  if (s.state.status !== 'lost' || !isLeader(s.battle.spec) || s.battle.practice || s.state.wins > 0) return null;
  return s.battle.spec.leader!.retreat;
}
