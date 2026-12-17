// The battle scene's message box (src/battle/stage.ts; DESIGN.md, The battle scene): a turn-based fight's
// transcript retold as lines that move the bars in order and end where the state is; the levels; the player's
// back dressed in the outfit; and the art script's back sheet in the shapes and keys the game expects.

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import type { BattleRound, BattleSpec } from '../../src/content/types';
import { compileBattle } from '../../src/battle/engine';
import { perfectAnswer, worstAnswer } from '../../src/battle/score';
import * as S from '../../src/battle/screen';
import * as G from '../../src/battle/stage';
import * as T from '../../src/battle/turns';
import { firstOfItsKind } from '../../src/battle/triggers';
import { DEFAULT_OUTFIT, KEYS, outfitSpec, SHAPES } from '../../src/core/drip';
import { PALETTE } from '../../src/core/palette';
import * as art from '../../tools/art/battle.mjs';
import FLAGS from '../../src/core/flags.json';
import { contentWith, ROOT } from '../helpers';

const opt = (id: string, grade: 'best' | 'fair' | 'weak') => ({ id, grade, text: `${id}.t`, why: `${id}.w` });
const trade = (id: string): BattleRound => ({ id, type: 'tradeoff', prompt: [`${id}.p`], stakes: 20, cost: 30, options: [opt('a', 'best'), opt('b', 'fair'), opt('c', 'weak')] });

const LEADER: BattleSpec = {
  schema: 1,
  kind: 'leader',
  attacker: 'attacker',
  intro: ['intro'],
  trigger: { kind: 'npc' },
  meters: { confidence: 160, pressure: 120 },
  leader: { retreat: { map: 'junior-village', point: 'uplink-road' }, phases: [{ at: 50, line: 'phase.1' }] },
  turns: {
    speed: 7,
    moves: [
      { id: 'hit', name: 'm.hit', line: 'm.hit.l', power: 8 },
      { id: 'curve', name: 'm.curve', line: 'm.curve.l', power: 0, status: 'rattled' },
    ],
  },
  rounds: ['r1', 'r2', 'r3', 'r4', 'r5', 'r6', 'r7', 'r8'].map(trade),
  outro: { won: ['won'], lost: ['lost'] },
};

/** A translate that shows the key and its values, so a test can see what was asked for. */
const t = (key: string, vars?: Record<string, string | number>): string => (vars ? `${key}(${Object.entries(vars).map(([k, v]) => `${k}=${v}`).join(',')})` : key);
const NAMES: G.StageNames = { t, quest: 'q', max: 160, foe: 'Hanneke', you: 'Nines', meter: 'Resolve', encounter: 'ENCOUNTER', rule: 'RULE' };

const open = () => S.openScreen(compileBattle('q', LEADER), { turns: T.turnRulesOf('q', LEADER), bag: { coffee: 1 } });
const answerWith = (s: S.Screen, pick: 'best' | 'worst'): S.Screen => {
  const round = s.view!.round;
  let x = S.choose(s, 'answer');
  for (const id of pick === 'best' ? perfectAnswer(round) : worstAnswer(round)) x = S.toggle(x, id);
  return S.send(x);
};

/** Play a fight to its end, collecting the lines as the scene would, from the meters it starts with. */
function lines(pick: 'best' | 'worst'): { msgs: G.StageMsg[]; last: S.Screen } {
  let s = open();
  const max = s.battle.max;
  let shown: G.Shown = { foe: max.pressure, me: max.confidence };
  const msgs: G.StageMsg[] = [];
  const take = (entries: readonly S.Entry[]) => {
    const m = G.stageMessages(entries, shown, NAMES);
    for (const x of m) shown = { foe: x.foe ?? shown.foe, me: x.me ?? shown.me };
    msgs.push(...m);
  };
  take(s.transcript);
  for (let i = 0; i < 40 && s.phase !== 'end'; i++) {
    const before = s.transcript.length;
    s = s.phase === 'act' ? answerWith(s, pick) : S.next(s);
    take(s.transcript.slice(before));
  }
  return { msgs, last: s };
}

describe('the message box', () => {
  it('opens with the announcement, the opening line and the rule; the question is not a line', () => {
    const s = open();
    const msgs = G.stageMessages(s.transcript, { foe: 120, me: 160 }, NAMES);
    expect(msgs.slice(0, 3).map((m) => m.text)).toEqual(['quest.q.intro', 'ENCOUNTER', 'RULE']);
    expect(msgs.some((m) => m.text.includes('r1.p'))).toBe(false);
    expect(G.questionOf(s.transcript, 'r1', t)).toBe('quest.q.r1.p');
  });

  it('says that a quicker opponent moves first, then its move by name, what it costs and the status', () => {
    const msgs = G.stageMessages(open().transcript, { foe: 120, me: 160 }, NAMES);
    const i = msgs.findIndex((m) => m.text.startsWith('ui.battle.stage.quicker'));
    expect(i).toBeGreaterThan(0);
    expect(msgs[i + 1]).toMatchObject({ move: 'Hanneke: quest.q.m.hit', text: 'quest.q.m.hit.l' });
    expect(msgs[i + 2]).toMatchObject({ fx: 'me-hit', me: 152 });
  });

  it('a right answer is a hit on the opponent: the grade, the damage, the bar, then the explanation', () => {
    const s = answerWith(open(), 'best');
    const added = s.transcript.slice(open().transcript.length);
    const msgs = G.stageMessages(added, { foe: 120, me: 152 }, NAMES);
    const hit = msgs.find((m) => m.fx === 'foe-hit' || m.fx === 'foe-crit')!;
    expect(hit.text).toContain('ui.battle.grade.best');
    expect(hit.text).toContain('ui.battle.stage.foe_down(name=Hanneke,meter=Resolve,n=20)');
    expect(hit.foe).toBe(100);
    expect(msgs.some((m) => m.text === 'quest.q.a.w')).toBe(true);
  });

  it('never uses the words a reviewer refuses (fainted, HP, effective, used ...!)', () => {
    for (const pick of ['best', 'worst'] as const) {
      for (const m of lines(pick).msgs) expect(`${m.move ?? ''} ${m.text}`).not.toMatch(/faint|\bHP\b|effective|\bused\b/i);
    }
  });

  it('moves the bars to where the state ends, a win and a loss alike', () => {
    for (const pick of ['best', 'worst'] as const) {
      const { msgs, last } = lines(pick);
      const foe = msgs.filter((m) => m.foe !== undefined).at(-1)?.foe ?? last.battle.max.pressure;
      const me = msgs.filter((m) => m.me !== undefined).at(-1)?.me ?? last.battle.max.confidence;
      expect({ foe, me }).toEqual({ foe: last.state.pressure, me: last.state.confidence });
      expect(last.state.status).toBe(pick === 'best' ? 'won' : 'lost');
    }
  });

  it('ends a fight with the opponent giving in, or the player out of confidence or questions', () => {
    const n = { ...NAMES, stamp: 'Handed over', lost: 'LOST' };
    expect(G.endMessage(true, false, n)).toEqual({ text: 'ui.battle.stage.won(name=Hanneke,stamp=Handed over)', fx: 'foe-out' });
    expect(G.endMessage(false, true, n)).toEqual({ text: 'ui.battle.stage.out(you=Nines)', fx: 'me-out' });
    expect(G.endMessage(false, false, n)).toEqual({ text: 'LOST', fx: 'me-out' });
  });
});

describe('the message box, more', () => {
  it('says a status move by name and the status it puts on the player', () => {
    const msgs = lines('worst').msgs;
    const curve = msgs.findIndex((m) => m.move === 'Hanneke: quest.q.m.curve');
    expect(curve).toBeGreaterThan(0);
    expect(msgs.slice(curve, curve + 3).some((m) => m.text.startsWith('ui.battle.stage.status_on(you=Nines,status=ui.battle.status.rattled)'))).toBe(true);
  });

  it("rims the scene for a leader's phase line", () => {
    expect(lines('best').msgs.some((m) => m.fx === 'phase' && m.text === 'quest.q.phase.1')).toBe(true);
  });

  it('a coffee fills the bar, never past full', () => {
    const msgs = G.stageMessages([{ kind: 'item', item: T.COFFEE, confidence: 30, cured: true }], { foe: 120, me: 150 }, NAMES);
    expect(msgs.map((m) => m.fx)).toEqual([undefined, 'heal', undefined]);
    expect(msgs[1]!.me).toBe(160);
  });

  it("the scene's lines, in English and Dutch, never use the words a reviewer refuses", () => {
    for (const lang of ['en', 'nl']) {
      const file = parse(readFileSync(join(import.meta.dirname, '..', '..', 'content', 'locales', 'release', 'worldMap', `${lang}.yaml`), 'utf8')) as Record<string, string>;
      const scene = Object.entries(file).filter(([k]) => k.startsWith('ui.battle.stage.'));
      expect(scene.length).toBeGreaterThan(20);
      for (const [k, v] of scene) expect(`${k}: ${v}`).not.toMatch(/faint|flauw|\bHP\b|effective|effectief|\bused\b|gebruikt/i);
    }
  });

  it('adds no generic prompt after the question, in any language (Mark, 16 Dec 2026: "Moet weg. Overbodig")', () => {
    // a prompt on its own ("Your move.", "What do you do?"), not the words in a sentence ("a coffee uses your move")
    const filler = /(^|[.!?]\s+|")(your move\b|what do you do\?|what will you do\?|what now\?|jouw zet\b|wat doe je\?|wat ga je doen\?|wat nu\?)/i;
    for (const lang of ['en', 'nl']) {
      for (const file of [join(ROOT, 'content', 'locales', `${lang}.yaml`), join(ROOT, 'content', 'locales', 'release', 'worldMap', `${lang}.yaml`)]) {
        const strings = parse(readFileSync(file, 'utf8')) as Record<string, string>;
        const battle = Object.entries(strings).filter(([k]) => k.startsWith('ui.battle.'));
        expect(battle.length).toBeGreaterThan(10);
        for (const [k, v] of battle) expect(v, k).not.toMatch(filler);
      }
    }
    for (const file of ['stage/StageBattle.ts', 'BattleOverlay.ts']) {
      const src = readFileSync(join(ROOT, 'src', 'game', 'battle', file), 'utf8');
      expect(src, file).not.toContain('ui.battle.turn.pick');
      expect(src, file).not.toContain('nbs-prompt');
    }
  });
});

describe('every fight asks its own question (Mark, 16 and 17 Dec 2026: "opvul hoeft niet. Ook niet voor de doelgroep")', () => {
  it('a battle, live or behind a flag, ends its question on something to answer, never a bare "What do you do?", "What now?" or "Your move?"', () => {
    const generic =
      /(what do you do( first| now)?|what will you do|what now|now what|your move|your approach|what do we do first|what's your first move|wat doe je( eerst| nu| als eerste)?|wat doe jij|wat doen we eerst|wat ga je doen|wat nu|en nu|jouw zet|jouw aanpak)[.?!]?["”]?$/i;
    const dir = join(ROOT, 'content', 'quests');
    const battles = readdirSync(dir).filter((q) => existsSync(join(dir, q, 'battle.yaml')));
    expect(battles.length).toBeGreaterThan(40);
    for (const q of battles) {
      for (const lang of ['en', 'nl']) {
        const strings = parse(readFileSync(join(dir, q, 'locales', `${lang}.yaml`), 'utf8')) as Record<string, string>;
        for (const [k, v] of Object.entries(strings)) if (/\.prompt\.\d+$/.test(k)) expect(v.trim(), `${q} ${lang} ${k}`).not.toMatch(generic);
      }
    }
  });
});

describe('2-3 lines, then the fight (Mark, 17 Dec 2026: "2-3 dialogue, battle, let\'s go")', () => {
  const bundle = contentWith(Object.keys(FLAGS));
  const battles = bundle.quests.filter((q) => q.battle !== undefined);
  /** The lines the scene tells before the first question or the first turn, without the rule (said only once). */
  const opening = (id: string, spec: BattleSpec, practice: boolean, rule?: string): string[] => {
    const s = S.openScreen(compileBattle(id, spec, { practice }), { turns: T.turnRulesOf(id, spec), bag: {} });
    const until = s.transcript.findIndex((e) => e.kind === 'turn' || e.kind === 'attack' || e.kind === 'attacker');
    const { rule: _unused, ...rest } = NAMES;
    const names: G.StageNames = { ...rest, ...(rule ? { rule } : {}) };
    return G.stageMessages(s.transcript.slice(0, until < 0 ? undefined : until), { foe: 0, me: 0 }, names).map((m) => m.text);
  };

  it('every battle has at most three intro lines in its content', () => {
    expect(battles.length).toBeGreaterThan(40);
    for (const q of battles) expect(q.battle!.intro.length, q.id).toBeLessThanOrEqual(3);
  });

  it('every battle opens with at most three lines before the fight, the long version too', () => {
    for (const q of battles) {
      for (const practice of [false, true]) {
        const said = opening(q.id, q.battle!, practice);
        expect(said.length, `${q.id}${practice ? ' (long version)' : ''}: ${said.join(' | ')}`).toBeLessThanOrEqual(3);
        expect(said.join(' '), q.id).not.toMatch(/ui\.battle\.(long_version|pass_rule|leader\.rule)/);
      }
    }
  });

  it('the rule is a line only when the game asks for it: the first fight of its kind', () => {
    expect(opening('q', LEADER, false, 'RULE')).toContain('RULE');
    expect(opening('q', LEADER, false)).not.toContain('RULE');
  });

  it('no battle string explains the rules again every time: no forgiven misses, no "try again", no "uses your move" in the backpack\'s title', () => {
    const meta = /forgive|let slide|vergeef|laat ik gaan|veroorloven|try again|probeer het opnieuw|nothing is lost|je verliest niets|only this fight starts over|alleen dit gevecht begint|your next miss|je volgende misser|fresh order|nieuwe volgorde|uses your move|kost je zet/i;
    for (const lang of ['en', 'nl']) {
      const strings = parse(readFileSync(join(ROOT, 'content', 'locales', `${lang}.yaml`), 'utf8')) as Record<string, string>;
      const battle = Object.entries(strings).filter(([k]) => k.startsWith('ui.battle.') && !k.startsWith('ui.battle.item.') && k !== 'ui.battle.retry'); // a button's label, not a line
      for (const [k, v] of battle) expect(v, `${lang} ${k}`).not.toMatch(meta);
    }
    // an opponent's moves and offer lines in each fight's own locale say what happens, not the rule it changes
    const dir = join(ROOT, 'content', 'quests');
    let moves = 0;
    for (const q of readdirSync(dir).filter((x) => existsSync(join(dir, x, 'battle.yaml')))) {
      for (const lang of ['en', 'nl']) {
        const strings = parse(readFileSync(join(dir, q, 'locales', `${lang}.yaml`), 'utf8')) as Record<string, string>;
        for (const [k, v] of Object.entries(strings)) {
          // the moves, and what the giver says before the fight
          if (!/^move\.[^.]+\.line$|^offer\.\d+$/.test(k)) continue;
          moves++;
          expect(v, `${q} ${lang} ${k}`).not.toMatch(meta);
        }
      }
    }
    expect(moves).toBeGreaterThan(10);
  });

  it('the rule is said in the first fight of its kind only: a won leader fight silences the knock-out rule, not the pass mark', () => {
    const leader = battles.find((q) => q.id === 'uplink-leader')!;
    const marloes = battles.find((q) => q.id === 'medior-leader')!;
    const interview = battles.find((q) => q.id === 'rate-limiter-interview')!;
    const done = (ids: string[]) => (id: string) => (ids.includes(id) ? 'done' : 'active');
    expect(firstOfItsKind(bundle.quests, done([]), marloes)).toBe(true);
    expect(firstOfItsKind(bundle.quests, done(['uplink-leader']), marloes)).toBe(false);
    expect(firstOfItsKind(bundle.quests, done(['uplink-leader']), interview)).toBe(true);
    expect(firstOfItsKind(bundle.quests, done(['rate-limiter-interview']), interview)).toBe(false);
    expect(firstOfItsKind(bundle.quests, done(['rate-limiter-interview']), leader)).toBe(true);
  });
});

describe('the moves two by two (Mark, 16 Dec 2026: "Moves niet onder elkaar, maar 2×2")', () => {
  const walk = (keys: string[], n: number, cols: number, from = 0) => keys.map((k) => (from = S.gridStep(k, from, n, cols)!));

  it('four moves: Right and Left a card, Down and Up a row, each wrapping round', () => {
    expect(walk(['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp'], 4, 2)).toEqual([1, 3, 2, 0]);
    expect(walk(['ArrowUp', 'ArrowUp'], 4, 2)).toEqual([2, 0]);
    expect(walk(['ArrowDown', 'ArrowDown'], 4, 2, 1)).toEqual([3, 1]);
    expect(walk(['ArrowLeft', 'ArrowRight'], 4, 2)).toEqual([3, 0]);
  });

  it('an odd count: the lone last card is reached by its column and left the same way', () => {
    expect(walk(['ArrowUp'], 3, 2)).toEqual([2]);
    expect(walk(['ArrowUp'], 3, 2, 1)).toEqual([1]);
    expect(walk(['ArrowDown', 'ArrowDown'], 5, 2, 1)).toEqual([3, 1]);
    expect(walk(['ArrowDown', 'ArrowDown', 'ArrowDown'], 5, 2)).toEqual([2, 4, 0]);
  });

  it('one column (the war room) moves a card for every arrow, as before', () => {
    expect(walk(['ArrowDown', 'ArrowRight', 'ArrowDown', 'ArrowDown'], 4, 1)).toEqual([1, 2, 3, 0]);
    expect(walk(['ArrowUp', 'ArrowLeft'], 4, 1)).toEqual([3, 2]);
    expect(S.gridStep('Enter', 0, 4, 2)).toBeNull();
    expect(S.gridStep('ArrowDown', 0, 0, 2)).toBeNull();
  });
});

describe('levels on the boxes', () => {
  it('the player: one per 100 XP in all branches, from 1, at most 99; the opponent: its meter in tens', () => {
    expect(G.playerLevel({})).toBe(1);
    expect(G.playerLevel({ linux: 140, git: 70 })).toBe(3);
    expect(G.playerLevel({ linux: 1e9 })).toBe(99);
    expect(G.playerLevel({ linux: -50 })).toBe(1);
    expect(G.foeLevel(120)).toBe(12);
    expect(G.foeLevel(100)).toBe(10);
    expect(G.foeLevel(0)).toBe(1);
  });
});

describe("the player's back", () => {
  it('is drawn in the layers, shapes and key colours the game dresses (core/drip.ts)', () => {
    expect([...art.BACK_LAYERS]).toEqual([...G.BACK_LAYERS]);
    for (const layer of G.BACK_LAYERS) expect(art.BACK_SHAPES[layer]).toEqual([...SHAPES[layer]]);
    expect([art.BACK_W, art.BACK_H]).toEqual([G.BACK_W, G.BACK_H]);
  });

  it('wears the outfit: key colours swapped for the skin, hair and top, nothing left in a key colour', () => {
    const sheet = art.drawBack();
    const content = contentWith([]);
    const spec = outfitSpec({ ...DEFAULT_OUTFIT, hair: 'long', hairColour: 'ginger' }, content.wardrobe);
    const px = G.composeBack(sheet, spec);
    const colours = new Set<string>();
    for (let i = 0; i < px.length; i += 4) if (px[i + 3]) colours.add(`#${[px[i]!, px[i + 1]!, px[i + 2]!].map((v) => v.toString(16).padStart(2, '0')).join('')}`);
    for (const k of Object.values(KEYS)) expect(colours.has(k)).toBe(false);
    expect(colours.has(PALETTE[spec.hair[0]])).toBe(true);
    // the neck is in the skin's shade under any hair
    expect(colours.has(PALETTE[spec.skin[1]])).toBe(true);
  });

  it('has a front figure for every opponent, 40 x 48, in palette colours only', () => {
    const fronts = art.battleArt().filter(([f]) => !f.endsWith('back.png'));
    expect(fronts.map(([f]) => f.split('/').pop()).sort()).toEqual(Object.keys(art.FRONTS).map((id) => `${id}.png`).sort());
    const palette = new Set(Object.values(PALETTE));
    for (const [, img] of fronts) {
      expect([img.width, img.height]).toEqual([40, 48]);
      for (let i = 0; i < img.data.length; i += 4) {
        if (img.data[i + 3] === 0) continue;
        const hex = `#${[img.data[i]!, img.data[i + 1]!, img.data[i + 2]!].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
        expect(palette.has(hex as never)).toBe(true);
      }
    }
  });
});

describe('every opponent on the battle scene has a front figure', () => {
  // the scene plays every turn-based battle (a Tech Leader's fight, an interview) while worldMap is on; its opponent
  // is the quest's giver (src/game/battle/open.ts), in a build with every release flag on
  const bundle = contentWith(Object.keys(FLAGS));
  const givers = [...new Set(bundle.quests.filter((q) => q.battle && T.isTurnBased(q.battle)).map((q) => q.quest.giver))].sort();
  const stage = readFileSync(join(ROOT, 'src/game/battle/stage/StageBattle.ts'), 'utf8');
  const match = /const FRONTS(?:\s*:[^=]+)?\s*=\s*\{([^}]*)\}/.exec(stage);
  const shown = (match?.[1] ?? '').split(',').map((x) => x.trim()).filter(Boolean);

  it("reads the scene's FRONTS, and it holds exactly the opponents", () => {
    expect(match).not.toBeNull();
    expect([...shown].sort()).toEqual(givers);
  });

  it('finds the opponents: the Tech Leaders and the interviewers', () => {
    expect(givers).toEqual(expect.arrayContaining(['hanneke', 'marloes', 'ingrid', 'noor', 'joris', 'kees']));
  });

  it.each(givers)('%s: drawn by the art script, committed, and shown by the scene', (id) => {
    expect(Object.keys(art.FRONTS)).toContain(id);
    expect(existsSync(join(ROOT, `${art.BATTLE_DIR}/${id}.png`))).toBe(true);
    expect(shown).toContain(id);
    expect(stage).toContain(`import ${id} from '../../../../assets/sprites/battle/${id}.png?inline';`);
  });

  it('draws no figure for an NPC that never fights on the scene', () => {
    for (const id of Object.keys(art.FRONTS)) expect(givers).toContain(id);
  });
});
