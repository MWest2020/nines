// The supporter gate at the Medior border (Mark, 29 Nov 2026, "klinkt goed": built now, switched
// off; DESIGN.md, Free first). With the gate off nothing changes for anyone: townOpen is the road
// rule it always was. With it on, every town after Junior Village needs an early player or an
// unlock, on foot, by taxi, on the Career Trail and at the career coach; the gate battle stays free.

import { describe, expect, it, vi } from 'vitest';
import { choosePath, gateWon, paywalled, roadOpen, townOpen, trail } from '../../src/core/game';
import { ANNOUNCE_DATE, ANNOUNCE_DEFAULT, behindGate, gateAllows, mayPassMediorGate, PAYWALL_ANNOUNCED, PAYWALL_DEFAULT, PAYWALL_ENABLED, SUPPORTER_PRICE, SUPPORTER_PRODUCT_ID } from '../../src/core/paywall';
import flags from '../../src/core/paywall.json';
import { type GameState, newGame } from '../../src/core/save';
import { destinations, rideTaxi, taxiStands } from '../../src/core/taxi';
import { readMap } from '../../src/world/grid';
import { billingFor, noticeLine } from '../../src/game/paygate';
import { content } from '../helpers';

const stands = () => taxiStands(content().maps.map((m) => readMap(m.id, m.map)));
const CODE = `NINES1.${'A'.repeat(22)}.${'A'.repeat(86)}`;
/** a game started after the gate went on (not an early player), with the gate interview won */
const late = (extra: Partial<GameState> = {}): GameState => ({ ...newGame('en', 9, true), money: 100, quests: { 'rate-limiter-interview': 'done' }, ...extra });

describe('the flags', () => {
  it('the gate and its notice are off, as committed and in this build', () => {
    expect(flags.enabled).toBe(false);
    expect(flags.announce).toBe(false);
    expect(PAYWALL_DEFAULT).toBe(false);
    expect(ANNOUNCE_DEFAULT).toBe(false);
    expect(PAYWALL_ENABLED).toBe(false);
    expect(PAYWALL_ANNOUNCED).toBe(false);
  });
  it('one product, one price, and a date before the notice may go on', () => {
    expect(SUPPORTER_PRODUCT_ID).toBe('supporter_unlock');
    expect(SUPPORTER_PRICE).toBe('€4.99');
    // the notice names the day the gate goes on, in both languages
    if (flags.announce) expect(ANNOUNCE_DATE.en !== '' && ANNOUNCE_DATE.nl !== '').toBe(true);
  });
  it('with the gate off there is nothing to buy, in the app or on the web', () => {
    expect(billingFor(true).kind).toBe('none');
    expect(billingFor(false).kind).toBe('none');
    expect(billingFor(true, true).kind).toBe('none'); // the Play plugin comes with the switch-on PR
    expect(billingFor(false, true).kind).toBe('code');
    // the switch-on must bring the Play plugin: an app with the gate on and nothing to buy would
    // stop every new player at Medior City
    if (flags.enabled) expect(billingFor(true).kind).toBe('store');
  });
  it('the notice never names the website price in the app', () => {
    for (const early of [true, false]) {
      const app = noticeLine(early, true, '6 December 2026');
      expect(app.params).toEqual({ date: '6 December 2026' });
      expect(app.text.endsWith('_app')).toBe(true);
      expect(noticeLine(early, false, 'x').params).toEqual({ date: 'x', price: SUPPORTER_PRICE });
    }
    const { locales } = content();
    for (const k of ['ui.paygate.announce_app', 'ui.paygate.announce_early_app']) {
      expect(locales.en[k]).not.toMatch(/\{price\}|€|worldofnines/);
      expect(locales.nl[k]).not.toMatch(/\{price\}|€|worldofnines/);
    }
  });
});

describe('which towns are behind the gate', () => {
  it('everything after Junior Village', () => {
    const towns = content().roadmap.towns;
    expect(towns[0]!.id).toBe('junior');
    expect(towns.map((t) => behindGate(towns, t.id))).toEqual(towns.map((_, i) => i > 0));
    expect(behindGate(towns, 'atlantis')).toBe(false);
  });
});

describe('with the gate off nothing changes', () => {
  // every combination of road, marker and unlock that a save can hold
  const games: GameState[] = [];
  for (const quests of [{}, { 'rate-limiter-interview': 'active' }, { 'rate-limiter-interview': 'done' }] as Record<string, 'active' | 'done'>[]) {
    for (const earlyPlayer of [true, false]) {
      for (const unlock of [null, 'play', CODE]) games.push({ ...newGame('en', 4), money: 50, quests, earlyPlayer, unlock });
    }
  }
  const towns = () => [...content().roadmap.towns.map((t) => t.id), 'atlantis'];

  it('townOpen is the road rule, for every save and every town', () => {
    for (const g of games) {
      for (const town of towns()) {
        expect(townOpen(g, content(), town, false)).toBe(roadOpen(g, content(), town));
        expect(townOpen(g, content(), town)).toBe(roadOpen(g, content(), town));
        expect(paywalled(g, content(), town, false)).toBe(false);
        expect(gateAllows(g, content().roadmap.towns, town, false)).toBe(true);
      }
    }
  });
  it('the taxi drives where the road goes, and the trail and the coach are as before', () => {
    for (const g of games) {
      const d = destinations(g, content(), stands(), 'junior-village', false);
      expect(d.map((x) => [x.open, x.paywalled])).toEqual([[roadOpen(g, content(), 'medior'), false]]);
      const r = rideTaxi(g, content(), stands(), 'junior-village', 'medior-city', false);
      expect(r.ok).toBe(roadOpen(g, content(), 'medior'));
      if (!r.ok) expect(r.reason).toBe('closed');
      // the trail of an early player with no unlock equals the trail of anyone else with the same progress
      const plain = { ...g, earlyPlayer: true, unlock: null };
      expect(trail(g, content())).toEqual(trail(plain, content()));
      expect(choosePath(g, content(), 'sre').ok).toBe(choosePath(plain, content(), 'sre').ok);
    }
  });
});

describe('with the gate on', () => {
  it('the gate interview is still free: it asks gateWon, not townOpen', () => {
    const g = late({ quests: {} });
    expect(gateWon(g, content(), 'medior')).toBe(false);
    expect(paywalled(g, content(), 'medior', true)).toBe(false); // the road is shut: a road problem first
    expect(gateWon(late(), content(), 'medior')).toBe(true);
  });
  it('a player who started after the gate, without an unlock, stays in Junior Village', () => {
    const g = late();
    expect(roadOpen(g, content(), 'medior')).toBe(true);
    expect(townOpen(g, content(), 'junior', true)).toBe(true);
    expect(townOpen(g, content(), 'medior', true)).toBe(false);
    expect(paywalled(g, content(), 'medior', true)).toBe(true);
    expect(mayPassMediorGate(g, false, true)).toBe(false);
  });
  it('an early player passes for free', () => {
    const g = late({ earlyPlayer: true });
    expect(townOpen(g, content(), 'medior', true)).toBe(true);
    expect(paywalled(g, content(), 'medior', true)).toBe(false);
  });
  it('an unlock passes: bought on Google Play or a web code', () => {
    for (const unlock of ['play', CODE]) {
      const g = late({ unlock });
      expect(townOpen(g, content(), 'medior', true)).toBe(true);
      expect(paywalled(g, content(), 'medior', true)).toBe(false);
    }
  });
  it('the taxi is no way round it: refused as paywall; leaving a gated town is allowed', () => {
    const g = late();
    expect(destinations(g, content(), stands(), 'junior-village', true)).toEqual([{ map: 'medior-city', town: 'medior', open: false, paywalled: true }]);
    expect(rideTaxi(g, content(), stands(), 'junior-village', 'medior-city', true)).toMatchObject({ ok: false, reason: 'paywall', game: g });
    expect(rideTaxi(g, content(), stands(), 'medior-city', 'junior-village', true).ok).toBe(true);
    // still 'closed' before the interview is won: the road comes first
    expect(rideTaxi(late({ quests: {} }), content(), stands(), 'junior-village', 'medior-city', true)).toMatchObject({ ok: false, reason: 'closed' });
    // and an early player or an unlock rides as before
    for (const pass of [late({ earlyPlayer: true }), late({ unlock: 'play' })]) {
      expect(rideTaxi(pass, content(), stands(), 'junior-village', 'medior-city', true).ok).toBe(true);
    }
  });
  it('every later town is behind it too: Senior Summit with its own gate won', () => {
    const gate = content().quests.find((q) => q.id === 'rate-limiter-interview')!;
    const seniorGate = { ...gate, id: 'senior-gate', quest: { ...gate.quest, id: 'senior-gate', stage: 'medior' as const }, battle: { ...gate.battle!, trigger: { kind: 'gate' as const, town: 'senior' } } };
    const rules = { ...content(), quests: [...content().quests, seniorGate] };
    const g = late({ quests: { 'rate-limiter-interview': 'done', 'senior-gate': 'done' } });
    expect(roadOpen(g, rules, 'senior')).toBe(true);
    expect(townOpen(g, rules, 'senior', true)).toBe(false);
    expect(townOpen({ ...g, unlock: 'play' }, rules, 'senior', true)).toBe(true);
  });
});

describe('a build with the gate on (NINES_PAYGATE=on): the Career Trail, the coach, new games and the store', () => {
  // the same modules, loaded again with the flag on, as a test build has it
  const load = async () => {
    vi.resetModules();
    vi.doMock('../../src/core/paywall', async (orig) => ({ ...(await orig<typeof import('../../src/core/paywall')>()), PAYWALL_ENABLED: true }));
    const game = await import('../../src/core/game');
    const save = await import('../../src/core/save');
    const taxi = await import('../../src/core/taxi');
    const { GameStore } = await import('../../src/game/store');
    const persist = await import('../../src/core/persist');
    vi.doUnmock('../../src/core/paywall');
    return { game, save, taxi, GameStore, persist };
  };

  it('a new game is not an early player; the trail keeps Medior locked and the coach refuses', async () => {
    const { game, save } = await load();
    const g = { ...save.newGame('en', 3), quests: { 'rate-limiter-interview': 'done' as const } };
    expect(g.earlyPlayer).toBe(false);
    expect(game.townOpen(g, content(), 'medior')).toBe(false);
    const view = game.trail(g, content());
    expect(view.towns.find((t) => t.id === 'medior')?.open).toBe(false);
    expect(view.towns.find((t) => t.id === 'junior')?.open).toBe(true);
    const medior = view.nodes.filter((n) => n.stage === 'medior');
    expect(medior.length).toBeGreaterThan(0);
    expect(medior.every((n) => n.state === 'locked')).toBe(true);
    // Junior Village's stones are as they were for an early player
    const early = game.trail({ ...g, earlyPlayer: true }, content());
    expect(view.nodes.filter((n) => n.stage === 'junior')).toEqual(early.nodes.filter((n) => n.stage === 'junior'));
    expect(game.choosePath(g, content(), 'sre')).toMatchObject({ ok: false, reason: 'closed' });
    expect(game.choosePath({ ...g, unlock: 'play' }, content(), 'sre').ok).toBe(true);
    expect(game.choosePath({ ...g, earlyPlayer: true }, content(), 'sre').ok).toBe(true);
  });

  it('the store: the gate screen is due, a ride is refused, and an unlock opens both', async () => {
    const { GameStore, persist, save } = await load();
    const g = { ...save.newGame('en', 3), money: 40, quests: { 'rate-limiter-interview': 'done' as const } };
    const st = persist.memoryStorage();
    const { slot } = persist.openSave(st, 'en', 3);
    const store = new GameStore(content(), g, slot);
    expect(store.paywalled('medior')).toBe(true);
    expect(store.rideTaxi('junior-village', 'medior-city')).toMatchObject({ ok: false, reason: 'paywall' });
    store.storeAnswer(true);
    expect(store.game.unlock).toBe('play');
    expect(store.game.earlyPlayer).toBe(false);
    expect(store.paywalled('medior')).toBe(false);
    expect(store.rideTaxi('junior-village', 'medior-city').ok).toBe(true);
    expect(JSON.parse(st.data.get(save.SAVE_KEY)!).game).toMatchObject({ unlock: 'play', earlyPlayer: false, player: { map: 'medior-city' } });
  });
});
