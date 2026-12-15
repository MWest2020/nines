// Drip (DESIGN.md, Drip): the outfit in the save, what may be worn, buying swag, the save
// migration, and that the game's composer draws exactly what the art script draws.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  CHOICES,
  composeSheet,
  cycle,
  DEFAULT_OUTFIT,
  fitOutfit,
  HAIR_COLOURS,
  hintFlavour,
  KEYS,
  LAYER_ORDER,
  type Layer,
  type LayerImage,
  options,
  outfitSpec,
  repairOutfit,
  SHAPES,
  SKIN_TONES,
  wear,
} from '../../src/core/drip';
import { buy, canBuy, completeQuest, hintBoost, incomePerQuest, type Rules } from '../../src/core/game';
import { PALETTE } from '../../src/core/palette';
import { deserialize, MIGRATIONS, newGame, SAVE_VERSION, serialize } from '../../src/core/save';
import { shopsOf } from '../../src/content/types';
import { GameStore } from '../../src/game/store';
import * as figure from '../../tools/art/figure.mjs';
import * as art from '../../tools/art/drip.mjs';
import { decodePng } from '../../tools/art/png.mjs';
import { content, ROOT } from '../helpers';

const rules = (): Rules => content();
const wardrobe = () => content().wardrobe;
const rich = (money = 1000) => ({ ...newGame('en', 3), money });
const png = (file: string): LayerImage => decodePng(readFileSync(join(ROOT, file))) as LayerImage;
const layerSheets = (): Record<Layer, LayerImage> => Object.fromEntries(LAYER_ORDER.map((l) => [l, png(`assets/sprites/drip/${l}.png`)])) as Record<Layer, LayerImage>;

describe('the drip art and the game agree', () => {
  it('on the palette, the key colours, the layers and their shapes', () => {
    expect(PALETTE).toEqual(figure.PALETTE);
    expect(KEYS).toEqual(art.KEYS);
    expect(LAYER_ORDER).toEqual(art.LAYER_ORDER);
    expect(SHAPES).toEqual(art.SHAPES);
    // a key is never a palette colour: palette channels are multiples of 8, keys are not
    for (const k of Object.values(KEYS)) expect(Object.values(PALETTE)).not.toContain(k);
  });
  it('the default outfit is the player from before drip, pixel for pixel', () => {
    const sheet = composeSheet(layerSheets(), outfitSpec(DEFAULT_OUTFIT, wardrobe()));
    const player = png('assets/sprites/player.png');
    expect(Buffer.from(sheet).equals(Buffer.from(player.data as Uint8Array))).toBe(true);
  });
  it('the game composes any outfit exactly as the art script does', () => {
    const sheets = layerSheets();
    const drawn = Object.fromEntries(LAYER_ORDER.map((l) => [l, art.drawLayer(l)]));
    const outfit = { ...DEFAULT_OUTFIT, skin: 'deep', hair: 'locs', hairColour: 'lilac', face: 'beard', top: 'yaml-tee', bottom: 'skirt-slate', shoes: 'logo-socks', accessory: 'rubber-duck' };
    const spec = outfitSpec(outfit, wardrobe());
    const mine = composeSheet(sheets, spec);
    const theirs = art.composeOutfit(drawn, spec);
    expect(Buffer.from(mine).equals(Buffer.from(theirs.data))).toBe(true);
    expect(Buffer.from(mine).equals(Buffer.from(composeSheet(sheets, outfitSpec(DEFAULT_OUTFIT, wardrobe()))))).toBe(false);
  });
});

describe('the outfit', () => {
  it('a new game wears the default, and everyone may choose any skin tone, hair, colour and face at once', () => {
    const g = newGame('en');
    expect(g.outfit).toEqual(DEFAULT_OUTFIT);
    expect(options(g, wardrobe(), 'skin')).toEqual(Object.keys(SKIN_TONES));
    expect(options(g, wardrobe(), 'hair')).toEqual(SHAPES.hair);
    expect(options(g, wardrobe(), 'hairColour')).toEqual(Object.keys(HAIR_COLOURS));
    expect(options(g, wardrobe(), 'face')).toEqual(SHAPES.face);
    // no locks of any kind: each one can be worn by a brand-new player
    for (const choice of ['skin', 'hair', 'hairColour', 'face'] as const) {
      for (const v of options(g, wardrobe(), choice)) expect(wear(g, wardrobe(), choice, v).ok, `${choice}=${v}`).toBe(true);
    }
  });
  it('free basics in every slot, including a dress and a skirt, from the start', () => {
    const g = newGame('en');
    expect(options(g, wardrobe(), 'top')).toEqual(expect.arrayContaining(['longsleeve-grey', 'tee-sky', 'hoodie-clay', 'dress-plum']));
    expect(options(g, wardrobe(), 'bottom')).toEqual(expect.arrayContaining(['trousers-navy', 'shorts-sand', 'skirt-slate']));
    expect(options(g, wardrobe(), 'shoes').length).toBeGreaterThanOrEqual(3);
    expect(options(g, wardrobe(), 'accessory')[0]).toBeNull();
    expect(options(g, wardrobe(), 'top')).not.toContain('yaml-tee');
  });
  it('refuses what is not owned, the wrong slot and unknown values; an accessory may be none', () => {
    const g = newGame('en');
    expect(wear(g, wardrobe(), 'top', 'yaml-tee')).toMatchObject({ ok: false, reason: 'not-owned' });
    expect(wear(g, wardrobe(), 'top', 'skirt-slate')).toMatchObject({ ok: false, reason: 'wrong-slot' });
    expect(wear(g, wardrobe(), 'top', 'cape')).toMatchObject({ ok: false, reason: 'unknown' });
    expect(wear(g, wardrobe(), 'top', null)).toMatchObject({ ok: false, reason: 'unknown' });
    expect(wear(g, wardrobe(), 'skin', 'green')).toMatchObject({ ok: false, reason: 'unknown' });
    const bare = wear(g, wardrobe(), 'accessory', null);
    expect(bare.ok && bare.game.outfit.accessory).toBeNull();
    const same = wear(g, wardrobe(), 'top', 'longsleeve-grey');
    expect(same.ok && same.game).toBe(g);
  });
  it('cycles through a row and wraps round', () => {
    const g = newGame('en');
    const all = options(g, wardrobe(), 'hair');
    expect(cycle(g, wardrobe(), 'hair', 1)).toBe(all[all.indexOf('short') + 1]);
    const last = { ...g, outfit: { ...g.outfit, hair: all.at(-1)! } };
    expect(cycle(last, wardrobe(), 'hair', 1)).toBe(all[0]);
    expect(cycle(g, wardrobe(), 'accessory', -1)).toBe(null);
  });
  it('the rubber duck adds a line to the hint card, and nothing else', () => {
    const g = rich();
    expect(hintFlavour(g, wardrobe())).toBeNull();
    const owned = buy(g, rules(), 'rubber-duck');
    expect(owned.ok).toBe(true);
    const worn = wear(owned.game, wardrobe(), 'accessory', 'rubber-duck');
    expect(worn.ok && hintFlavour(worn.game, wardrobe())).toBe('drip.rubber_duck.hint');
    if (!worn.ok) return;
    expect(hintBoost(worn.game, rules())).toBe(hintBoost(g, rules()));
    expect(incomePerQuest(worn.game, rules())).toBe(incomePerQuest(g, rules()));
  });
});

describe('the swag shops', () => {
  it('sell cosmetics only, at the stand and the shop, through the same buy as the Homelab Store', () => {
    const items = content().shop.items.filter((i) => i.drip);
    expect(items.length).toBeGreaterThanOrEqual(10);
    for (const i of items) {
      expect(i.effects, i.id).toEqual({});
      expect(shopsOf(i).some((s) => s === 'swag' || s === 'stand'), i.id).toBe(true);
    }
    const g = rich(200);
    const r = buy(g, rules(), 'bitterbal-hoodie');
    expect(r).toMatchObject({ ok: true, price: 110 });
    if (!r.ok) return;
    expect(r.game.money).toBe(90);
    expect(r.game.items).toContain('bitterbal-hoodie');
    expect(canBuy(r.game, rules(), 'bitterbal-hoodie')).toEqual({ ok: false, reason: 'owned' });
    expect(canBuy(newGame('en'), rules(), 'yaml-tee')).toEqual({ ok: false, reason: 'money' });
    const worn = wear(r.game, wardrobe(), 'top', 'bitterbal-hoodie');
    expect(worn.ok && worn.game.outfit.top).toBe('bitterbal-hoodie');
  });
  it('prices fit the economy: a stand piece costs less than an AI credit pack, the dearest piece less than one Medior quest', () => {
    const shop = content().shop.items;
    const credits = shop.find((i) => i.id === 'ai-credits')!.price;
    const drip = shop.filter((i) => i.drip);
    const stand = drip.filter((i) => shopsOf(i).includes('stand'));
    expect(Math.min(...stand.map((i) => i.price))).toBeLessThan(credits);
    const juniorPay = content().quests.filter((q) => q.quest.stage === 'junior' && q.quest.reward.money > 0).map((q) => q.quest.reward.money);
    // a CTF square (core/ctf.ts) is a side game, outside the reward bands
    const mediorPay = content().quests.filter((q) => q.quest.stage === 'medior' && q.quest.ctf === undefined).map((q) => q.quest.reward.money);
    expect(Math.max(...drip.map((i) => i.price))).toBeLessThan(Math.min(...mediorPay.filter((m) => m > 0)));
    // the whole stand costs less than the best-paid Junior quest
    expect(stand.reduce((a, i) => a + i.price, 0)).toBeLessThanOrEqual(Math.max(...juniorPay));
  });
  it('a café quest gives its piece once, never scaled by hints', () => {
    const start = { ...newGame('en'), quests: { 'captive-portal': 'active' as const }, hints: { 'captive-portal': ['hint.loop', 'hint.session', 'hint.restart'] } };
    const r = completeQuest(start, rules(), 'captive-portal');
    expect(r.ok && r.reward.drip).toBe('wifi-tee');
    if (!r.ok) return;
    expect(r.game.items).toEqual(['wifi-tee']);
    expect(options(r.game, wardrobe(), 'top')).toContain('wifi-tee');
    expect(completeQuest(r.game, rules(), 'captive-portal').ok).toBe(false);
  });
});

describe('save format 6: the outfit', () => {
  it('migrates a version-5 save to the default outfit and keeps everything else', () => {
    expect(SAVE_VERSION).toBeGreaterThanOrEqual(6);
    expect(MIGRATIONS[5]!({ a: 1 })).toEqual({ a: 1, outfit: DEFAULT_OUTFIT });
    const { outfit: _, ...v5game } = { ...newGame('nl', 9), money: 420, items: ['raspberry-pi'] };
    const raw = JSON.stringify({ format: 'nines-save', version: 5, game: v5game });
    const out = deserialize(raw, 'en');
    expect(out).toEqual({ kind: 'ok', game: { ...v5game, outfit: DEFAULT_OUTFIT, unlock: null, intro: 'done', profile: null, lastTown: 'junior', visited: ['junior'], bag: {} } });
  });
  it('round-trips an outfit, and repairs a broken one field by field', () => {
    const g = { ...newGame('en'), outfit: { ...DEFAULT_OUTFIT, skin: 'tan', hair: 'curls', accessory: null } };
    const back = deserialize(serialize(g), 'en');
    expect(back.kind === 'ok' && back.game.outfit).toEqual(g.outfit);
    expect(repairOutfit({ skin: 'chartreuse', hair: 42, hairColour: 'blue', face: 'beard', top: '', bottom: 'shorts-sand', accessory: null })).toEqual({
      ...DEFAULT_OUTFIT,
      hairColour: 'blue',
      face: 'beard',
      bottom: 'shorts-sand',
      accessory: null,
    });
    expect(repairOutfit('a hoodie')).toEqual(DEFAULT_OUTFIT);
  });
  it('a piece the player does not own (a hand-edited save) is swapped for a free basic when the game loads', () => {
    const g = { ...newGame('en'), outfit: { ...DEFAULT_OUTFIT, top: 'enterprise-blazer', shoes: 'no-such-shoe', accessory: 'rubber-duck', skin: 'deep' } };
    expect(fitOutfit(g, wardrobe())).toEqual({ ...DEFAULT_OUTFIT, skin: 'deep' });
    const slot = { load: () => ({ kind: 'ok' as const, game: g }), save: () => true, writable: true, status: 'ok' as const };
    const store = new GameStore(content(), g, slot as never);
    expect(store.game.outfit).toEqual({ ...DEFAULT_OUTFIT, skin: 'deep' });
    expect(store.wear('hair', 'headscarf')).toBe(true);
    expect(store.game.outfit.hair).toBe('headscarf');
    expect(store.wear('top', 'enterprise-blazer')).toBe(false);
  });
  it('a taxi ride saves the fare and the arrival together', () => {
    const g = { ...newGame('en', 0, false), money: 50, quests: { 'rate-limiter-interview': 'done' as const } }; // an early player: the ride, not the gate
    const slot = { load: () => ({ kind: 'ok' as const, game: g }), save: () => true, writable: true, status: 'ok' as const };
    const store = new GameStore(content(), g, slot as never);
    expect(store.rideTaxi('junior-village', 'medior-city').ok).toBe(true);
    expect(store.game.money).toBe(45);
    expect(store.game.player).toEqual({ map: 'medior-city', x: 5, y: 13, facing: 'down' });
  });
  it('the deepest skin tone gets light eyes, so the face stays readable', () => {
    expect(SKIN_TONES['deep']![2]).not.toBe('ink');
    for (const [, , eye] of Object.values(SKIN_TONES)) expect(Object.keys(PALETTE)).toContain(eye);
  });
  it('every wardrobe row is a field of the outfit', () => {
    expect([...CHOICES].sort()).toEqual(Object.keys(DEFAULT_OUTFIT).sort());
  });
});
