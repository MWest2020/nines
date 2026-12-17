// The battle scene's message box (DESIGN.md, The battle scene; release flag worldMap). Pure: what the
// transcript of a turn-based fight (screen.ts) says, as the short lines the scene types out one at a time,
// each with what the scene does while it shows: a hit on the opponent, a hit on the player, a bar that
// drains or fills to a value, the opponent giving in. Only the battle scene's chunk imports this module (loaded
// behind BATTLE_STAGE, src/core/flags.ts), so a build without the world map carries none of it, nor the keys of
// content/locales/release/worldMap it asks for.
//
// The rules stay where they are: the engine grades and moves the meters, the turn layer moves the
// opponent; this module only retells the entries those added, in order, in our own words.

import { colourKey, keySwap, type Layer, type LayerImage, type OutfitSpec, SHAPES } from '../core/drip';
import type { Translate } from '../core/i18n';
import { CONCEDE, type Entry, GRADE_KEY, GRADE_MARK } from './screen';
import * as T from './turns';

/** What the scene does as a line appears. */
export type StageFx = 'enter' | 'foe-hit' | 'foe-crit' | 'me-hit' | 'heal' | 'phase' | 'foe-out' | 'me-out';

export interface StageMsg {
  /** the line, already translated (one or more lines of text) */
  text: string;
  /** the opponent and its move, shown in gold on a line before the text (translated) */
  move?: string;
  /** a typed command shown as code after the text */
  code?: string;
  fx?: StageFx;
  /** the opponent's meter as shown once this line is up */
  foe?: number;
  /** the player's Confidence as shown once this line is up */
  me?: number;
}

export interface StageNames {
  t: Translate;
  quest: string;
  /** the player's full Confidence: a heal never shows more */
  max: number;
  /** the opponent's name, the player's name and the opponent's meter word, translated */
  foe: string;
  you: string;
  meter: string;
  /** the opening line, translated */
  encounter: string;
  /** the rule of the fight (pass mark or knock-out), translated: said only in the player's first fight of its kind
   *  (Mark, 17 Dec 2026: "a player should find out themselves a bit here, not spoonfeed with every battle") */
  rule?: string;
}

/** The meters as the scene shows them: they follow the lines, not the state. */
export interface Shown {
  foe: number;
  me: number;
}

const minus = (n: number): string => String(Math.abs(n));

/**
 * The lines for transcript entries, in order, starting from the meters as shown before them. Questions are not
 * lines: the scene shows the round's question with the menu and the cards (questionOf). A line that moves a
 * meter carries the value to show; the last one shown leaves the meters where the entries left them.
 */
export function stageMessages(entries: readonly Entry[], from: Shown, n: StageNames): StageMsg[] {
  const { t } = n;
  const out: StageMsg[] = [];
  let foe = from.foe;
  let me = from.me;
  const meDelta = (d: number): StageMsg => {
    me = Math.max(0, Math.min(n.max, me + d));
    return d < 0
      ? { text: t('ui.battle.stage.me_down', { you: n.you, meter: t('ui.battle.confidence'), n: minus(d) }), fx: 'me-hit', me }
      : { text: t('ui.battle.stage.me_up', { you: n.you, meter: t('ui.battle.confidence'), n: d }), fx: 'heal', me };
  };
  for (const e of entries) {
    switch (e.kind) {
      case 'announce':
        out.push({ text: t(e.text) });
        break;
      case 'encounter':
        out.push({ text: n.encounter });
        if (n.rule) out.push({ text: n.rule });
        break;
      case 'narration':
        out.push({ text: t(e.text) });
        break;
      case 'phase':
        out.push({ text: t(e.text), fx: 'phase' });
        break;
      case 'attack':
        out.push({ text: `${n.foe}: ${t(e.text)}` });
        break;
      case 'attacker':
        // the question is on screen with the menu; only a concession is said as a line
        if (e.round === CONCEDE) out.push({ text: `${n.foe}: ${t(e.text)}` });
        break;
      case 'answer':
        if (e.typed) out.push({ text: t('ui.battle.stage.you_type', { you: n.you }), code: `$ ${e.texts[0] ?? ''}` });
        else out.push({ text: t('ui.battle.stage.you_answer', { you: n.you, text: e.texts.map((k) => t(k)).join(e.ordered ? ' → ' : t('ui.list_sep')) }) });
        break;
      case 'note': {
        const grade = `${GRADE_MARK[e.grade]} ${t(GRADE_KEY[e.grade])}${e.crit ? ` · ${t('ui.battle.crit')}!` : ''}`;
        if (e.pressure !== 0) {
          foe = Math.max(0, foe + e.pressure);
          out.push({ text: `${grade}\n${t('ui.battle.stage.foe_down', { name: n.foe, meter: n.meter, n: minus(e.pressure) })}`, fx: e.crit ? 'foe-crit' : 'foe-hit', foe });
        } else out.push({ text: grade });
        if (e.confidence !== 0) out.push(meDelta(e.confidence));
        if (e.shown !== undefined) out.push({ text: t('ui.battle.command_answer'), code: `$ ${e.shown}` });
        for (const k of e.explanations) out.push({ text: t(k) });
        break;
      }
      case 'turn':
        if (e.foeFirst) out.push({ text: t('ui.battle.stage.quicker', { name: n.foe }) });
        break;
      case 'foe': {
        const extra = e.mod > 1 ? ` (${t('ui.battle.turn.boost', { mod: e.mod })})` : '';
        out.push({ text: `${t(e.line)}${extra}`, move: `${n.foe}: ${t(e.name)}` });
        if (e.confidence !== 0) out.push(meDelta(e.confidence));
        if (e.status) out.push({ text: t('ui.battle.stage.status_on', { you: n.you, status: t(T.statusKey(e.status)) }) });
        break;
      }
      case 'item':
        out.push({ text: t('ui.battle.stage.coffee', { you: n.you }) });
        if (e.confidence !== 0) out.push(meDelta(e.confidence));
        if (e.cured) out.push({ text: t('ui.battle.stage.status_off', { status: t(T.statusKey('fatigue')) }) });
        break;
      case 'drain':
        out.push({ text: t('ui.battle.stage.drain', { status: t(T.statusKey('fatigue')), you: n.you }) });
        out.push(meDelta(e.confidence));
        break;
      case 'haiku': {
        const did = e.haiku.kind === 'strike' ? 'ui.battle.haiku.struck' : e.haiku.kind === 'first' ? 'ui.battle.haiku.set_first' : 'ui.battle.haiku.the_tool';
        out.push({ text: e.lines.map((k) => t(k)).join('\n') });
        if (e.haiku.kind === 'tool') out.push({ text: t(did), code: e.text ?? '' });
        else out.push({ text: `${t(did)} ${t(e.text ?? '')}` });
        break;
      }
    }
  }
  return out;
}

/** The line that ends a fight: the opponent gives in, or the player is out of confidence or questions. */
export function endMessage(won: boolean, outOfConfidence: boolean, n: StageNames & { stamp: string; lost: string }): StageMsg {
  if (won) return { text: n.t('ui.battle.stage.won', { name: n.foe, stamp: n.stamp }), fx: 'foe-out' };
  return { text: outOfConfidence ? n.t('ui.battle.stage.out', { you: n.you }) : n.lost, fx: 'me-out' };
}

/** The round's question as the scene shows it with the menu and the cards: its prompt lines, translated. */
export function questionOf(entries: readonly Entry[], round: string, t: Translate): string {
  return entries.flatMap((e) => (e.kind === 'attacker' && e.round === round ? [t(e.text)] : [])).join('\n');
}

/** The player's level on the scene: one per 100 XP earned in all branches, from 1, at most 99. Cosmetic. */
export function playerLevel(xp: Readonly<Record<string, number>>): number {
  const total = Object.values(xp).reduce((a, b) => a + (Number.isFinite(b) && b > 0 ? b : 0), 0);
  return Math.min(99, 1 + Math.floor(total / 100));
}

/** An opponent's level on the scene: its meter's size in tens (Hanneke's Resolve 120 is 12). Cosmetic. */
export const foeLevel = (maxPressure: number): number => Math.max(1, Math.min(99, Math.round(maxPressure / 10)));

// ---- the player's back (tools/art/battle.mjs drawBack): a sheet with a column per layer and a row per shape,
// in drip's key colours, dressed here in the player's outfit as their walking sheet is (core/drip.ts)

export const BACK_W = 48;
export const BACK_H = 40;
export const BACK_LAYERS = ['body', 'top', 'hair', 'accessory'] as const satisfies readonly Layer[];

/** The player's back, 48 x 40 RGBA, for an outfit: each layer's shape from the sheet, its key colours swapped. */
export function composeBack(sheet: LayerImage, spec: OutfitSpec): Uint8ClampedArray {
  const out = new Uint8ClampedArray(BACK_W * BACK_H * 4);
  BACK_LAYERS.forEach((layer, col) => {
    const row = Math.max(0, SHAPES[layer].indexOf(spec.shapes[layer]));
    if (sheet.width < (col + 1) * BACK_W || sheet.height < (row + 1) * BACK_H) return;
    const swap = keySwap(spec, layer);
    for (let y = 0; y < BACK_H; y++) {
      for (let x = 0; x < BACK_W; x++) {
        const s = ((row * BACK_H + y) * sheet.width + col * BACK_W + x) * 4;
        if (sheet.data[s + 3] === 0) continue;
        const r = sheet.data[s]!;
        const g = sheet.data[s + 1]!;
        const b = sheet.data[s + 2]!;
        const to = swap.get(colourKey(r, g, b)) ?? [r, g, b];
        const d = (y * BACK_W + x) * 4;
        out[d] = to[0];
        out[d + 1] = to[1];
        out[d + 2] = to[2];
        out[d + 3] = 255;
      }
    }
  });
  return out;
}
