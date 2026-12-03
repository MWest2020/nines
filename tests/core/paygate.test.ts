// The supporter gate at the Medior border (Mark, 29 Nov 2026, "klinkt goed": built, switched off;
// switched on 2 Dec 2026: "junior town zo leuk mogelijk maken en de full unlock er gewoon
// opzetten"; DESIGN.md, Free first). With the gate off nothing changes for anyone: townOpen is the
// road rule it always was. With it on, every town after Junior Village needs an early player or an
// unlock, on foot, by taxi, on the Career Trail and at the career coach; the gate battle stays free.
// Every save made before the switch-on is an early player's, so nobody who played before meets it.

import { describe, expect, it, vi } from 'vitest';
import { choosePath, gateWon, paywalled, roadOpen, townOpen, trail } from '../../src/core/game';
import { ANNOUNCE_DATE, ANNOUNCE_DEFAULT, behindGate, gateAllows, mayPassMediorGate, PAYWALL_ANNOUNCED, PAYWALL_DEFAULT, PAYWALL_ENABLED, INTRO_PRICE, priceLine, SUPPORTER_PRICE, SUPPORTER_PRODUCT_ID } from '../../src/core/paywall';
import flags from '../../src/core/paywall.json';
import { earlyProof, memoryStorage, openSave, showsEarlyPlayer } from '../../src/core/persist';
import { BACKUP_PREFIX, deserialize, type GameState, IMPORT_BACKUP_PREFIX, newGame, SAVE_KEY, SAVE_VERSION, serialize } from '../../src/core/save';
import { openMaps } from '../../src/world/grid';
import { cabStand, destinations, parkedCabs, rideTaxi, taxiStands } from '../../src/core/taxi';
import { readMap } from '../../src/world/grid';
import { billingFor, noticeLine } from '../../src/game/paygate';
import { content } from '../helpers';

const stands = () => taxiStands(content().maps.map((m) => readMap(m.id, m.map)));
const CODE = `NINES1.${'A'.repeat(22)}.${'A'.repeat(86)}`;
/** a game started after the gate went on (not an early player), with the gate interview won */
const late = (extra: Partial<GameState> = {}): GameState => ({ ...newGame('en', 9, true), money: 100, quests: { 'rate-limiter-interview': 'done' }, ...extra });

describe('the flags', () => {
  it('the gate is on, as committed and in this build; no countdown notice (Mark: "gewoon opzetten")', () => {
    expect(flags.enabled).toBe(true);
    expect(flags.announce).toBe(false);
    expect(PAYWALL_DEFAULT).toBe(true);
    expect(ANNOUNCE_DEFAULT).toBe(false);
    expect(PAYWALL_ENABLED).toBe(true);
    // the notice only ever shows while the gate is still off
    expect(PAYWALL_ANNOUNCED).toBe(false);
  });
  it('one product, one price, and a date before the notice may go on', () => {
    expect(SUPPORTER_PRODUCT_ID).toBe('supporter_unlock');
    // Mark, 3 Dec 2026: €1 for now, and the unlock screen says it is temporary
    expect(SUPPORTER_PRICE).toBe('€1');
    expect(flags.price).toBe('€1');
    expect(INTRO_PRICE).toBe(true);
    // the notice names the day the gate goes on, in both languages
    if (flags.announce) expect(ANNOUNCE_DATE.en !== '' && ANNOUNCE_DATE.nl !== '').toBe(true);
  });
  it('the price line shows the price it is given (the store\'s own in the app) with the introductory label, never a fixed price', () => {
    expect(priceLine('€1')).toEqual({ key: 'ui.paygate.price_intro', params: { price: '€1' } });
    // Google Play's localised price, whatever it is: the label stays, the price follows the store
    expect(priceLine('US$0.99')).toEqual({ key: 'ui.paygate.price_intro', params: { price: 'US$0.99' } });
    expect(priceLine('€ 2,49')).toEqual({ key: 'ui.paygate.price_intro', params: { price: '€ 2,49' } });
    // the store has not answered yet: the label, no price
    expect(priceLine('')).toEqual({ key: 'ui.paygate.price_unknown_intro', params: {} });
    // the label off: the plain lines again
    expect(priceLine('€1', false)).toEqual({ key: 'ui.paygate.price', params: { price: '€1' } });
    expect(priceLine('', false)).toEqual({ key: 'ui.paygate.price_unknown', params: {} });
  });
  it('the introductory lines are calm in both languages: the price, "for now", no countdown or date', () => {
    const { locales } = content();
    expect(locales.en['ui.paygate.price_intro']).toBe('Introductory price: {price} for now. Once, no subscription, no ads.');
    expect(locales.nl['ui.paygate.price_intro']).toBe('Introductieprijs: tijdelijk {price}. Eenmalig, geen abonnement, geen advertenties.');
    for (const l of ['en', 'nl'] as const) {
      for (const k of ['ui.paygate.price_intro', 'ui.paygate.price_unknown_intro']) {
        const text = locales[l][k]!;
        expect(text).toMatch(/introduct/i);
        expect(text).not.toMatch(/\d+\s*(day|dag|hour|uur)|until|tot en met|last chance|laatste kans|hurry|snel|!/i);
        // the price comes from the store, never from the text
        expect(text).not.toMatch(/€\s*\d/);
      }
    }
  });
  it('with the gate on the app sells through Google Play and the website takes a code; off, nothing', () => {
    // an app with the gate on and nothing to buy would stop every new player at Medior City
    expect(billingFor(true).kind).toBe('store');
    expect(billingFor(true, true).kind).toBe('store');
    expect(billingFor(true)).toBe(billingFor(true)); // one adapter: the plugin is set up once
    expect(billingFor(false).kind).toBe('code');
    expect(billingFor(false, true).kind).toBe('code');
    expect(billingFor(true, false).kind).toBe('none');
    expect(billingFor(false, false).kind).toBe('none');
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
        expect(paywalled(g, content(), town, false)).toBe(false);
        expect(gateAllows(g, content().roadmap.towns, town, false)).toBe(true);
      }
    }
  });
  it('the taxi drives where the road goes, and the trail and the coach are as before', () => {
    for (const g of games) {
      const d = destinations(g, content(), stands(), 'junior-village', false);
      expect(d.map((x) => [x.open, x.paywalled])).toEqual([
        [roadOpen(g, content(), 'medior'), false],
        [roadOpen(g, content(), 'senior'), false],
      ]);
      const r = rideTaxi(g, content(), stands(), 'junior-village', 'medior-city', false);
      expect(r.ok).toBe(roadOpen(g, content(), 'medior'));
      if (!r.ok) expect(r.reason).toBe('closed');
    }
  });
  it('the trail and the coach are as before (the same modules, loaded with the gate off)', async () => {
    vi.resetModules();
    vi.doMock('../../src/core/paywall', async (orig) => ({ ...(await orig<typeof import('../../src/core/paywall')>()), PAYWALL_ENABLED: false }));
    const off = await import('../../src/core/game');
    vi.doUnmock('../../src/core/paywall');
    for (const g of games) {
      // the trail of an early player with no unlock equals the trail of anyone else with the same progress
      const plain = { ...g, earlyPlayer: true, unlock: null };
      expect(off.trail(g, content())).toEqual(off.trail(plain, content()));
      expect(off.choosePath(g, content(), 'sre').ok).toBe(off.choosePath(plain, content(), 'sre').ok);
    }
    vi.resetModules();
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
    expect(destinations(g, content(), stands(), 'junior-village', true)).toEqual([
      { map: 'medior-city', town: 'medior', open: false, paywalled: true },
      { map: 'senior-metropolis', town: 'senior', open: false, paywalled: false },
    ]);
    expect(rideTaxi(g, content(), stands(), 'junior-village', 'medior-city', true)).toMatchObject({ ok: false, reason: 'paywall', game: g });
    expect(rideTaxi(g, content(), stands(), 'medior-city', 'junior-village', true).ok).toBe(true);
    // still 'closed' before the interview is won: the road comes first
    expect(rideTaxi(late({ quests: {} }), content(), stands(), 'junior-village', 'medior-city', true)).toMatchObject({ ok: false, reason: 'closed' });
    // and an early player or an unlock rides as before
    for (const pass of [late({ earlyPlayer: true }), late({ unlock: 'play' })]) {
      expect(rideTaxi(pass, content(), stands(), 'junior-village', 'medior-city', true).ok).toBe(true);
    }
  });
  it('a parked taxi is no way round it either: it rides like the stand on its map (Mark, 3 Dec 2026)', () => {
    const cabs = parkedCabs(content().maps.map((m) => readMap(m.id, m.map)));
    expect(cabs.length).toBeGreaterThan(0);
    for (const g of [late(), late({ quests: {} }), late({ earlyPlayer: true }), late({ unlock: 'play' })]) {
      for (const c of cabs) {
        const from = cabStand(stands(), c)!;
        expect(destinations(g, content(), stands(), c.map, true), c.name).toEqual(destinations(g, content(), stands(), from.map, true));
      }
    }
    for (const c of cabs.filter((x) => x.map === 'junior-village')) {
      expect(rideTaxi(late(), content(), stands(), c.map, 'medior-city', true)).toMatchObject({ ok: false, reason: 'paywall' });
      expect(rideTaxi(late({ unlock: 'play' }), content(), stands(), c.map, 'medior-city', true).ok).toBe(true);
    }
    for (const c of cabs.filter((x) => x.map === 'medior-city')) expect(rideTaxi(late(), content(), stands(), c.map, 'junior-village', true).ok).toBe(true);
  });
  it("every later town is behind it too: Senior Metropolis with Noor's gate won", () => {
    const rules = content();
    const g = late({ quests: { 'rate-limiter-interview': 'done', 'ticket-booking-interview': 'done' } });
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

describe('nobody who has a save today is locked out (the switch-on, 2 Dec 2026)', () => {
  const rules = content();
  const towns = rules.roadmap.towns.map((t) => t.id);
  const worlds = () => rules.maps.map((m) => readMap(m.id, m.map));
  /** every road won: the gate battles of Medior City and Senior Metropolis */
  const allRoads = { 'rate-limiter-interview': 'done', 'ticket-booking-interview': 'done' } as const;

  it('every save written while the gate was off holds earlyPlayer: true and keeps every town it had', () => {
    // a game as the game started it until today, with any progress, written and read back
    const progress: Record<string, 'done'>[] = [{}, { 'rate-limiter-interview': 'done' }, allRoads];
    for (const quests of progress) {
      for (const map of ['junior-village', 'medior-city', 'senior-metropolis']) {
        const before = { ...newGame('nl', 11, false), money: 90, quests, player: { map, x: 3, y: 4, facing: 'up' as const } };
        expect(before.earlyPlayer).toBe(true);
        const out = deserialize(serialize(before), 'en');
        expect(out.kind).toBe('ok');
        if (out.kind !== 'ok') continue;
        expect(out.game.earlyPlayer).toBe(true);
        for (const town of towns) {
          // the gate on changes nothing for it: the road decides, as before
          expect(townOpen(out.game, rules, town)).toBe(roadOpen(out.game, rules, town));
          expect(paywalled(out.game, rules, town)).toBe(false);
        }
        // the maps it may stand on at the next start are the ones it had without a gate
        const reachable = openMaps(worlds(), (town) => townOpen(out.game, rules, town));
        const noGate = openMaps(worlds(), (town) => roadOpen(out.game, rules, town));
        expect([...reachable].sort()).toEqual([...noGate].sort());
      }
    }
  });

  it('every save from before format 5, from any version, is an early player and passes', () => {
    for (let version = 1; version < 5; version++) {
      const raw = JSON.stringify({ format: 'nines-save', version, game: { locale: 'en', money: 10, quests: allRoads, player: { map: 'medior-city', x: 3, y: 4, facing: 'up' } } });
      const out = deserialize(raw, 'en');
      expect(out.kind === 'ok' && out.game.earlyPlayer).toBe(true);
      if (out.kind === 'ok') expect(townOpen(out.game, rules, 'medior')).toBe(true);
    }
  });

  it('every save format since 5 keeps the marker it was written with', () => {
    for (let version = 5; version <= SAVE_VERSION; version++) {
      const game = { ...newGame('en', 2, false), quests: allRoads };
      const out = deserialize(JSON.stringify({ format: 'nines-save', version, game }), 'en');
      expect(out.kind === 'ok' && out.game.earlyPlayer).toBe(true);
      if (out.kind === 'ok') expect(townOpen(out.game, rules, 'senior')).toBe(true);
    }
  });

  it('opening the slot: a stored early save loads as one, and is written back as one', () => {
    const st = memoryStorage({ [SAVE_KEY]: serialize({ ...newGame('en', 4, false), quests: allRoads }) });
    const { game, slot } = openSave(st, 'en', 9);
    expect(slot.status).toBe('loaded');
    expect(game.earlyPlayer).toBe(true);
    expect(slot.save(game)).toBe(true);
    expect(JSON.parse(st.data.get(SAVE_KEY)!).game.earlyPlayer).toBe(true);
  });

  it('a new game on a device where an early player played is an early player too', () => {
    const early = serialize(newGame('en', 4, false));
    const late = serialize(newGame('en', 4, true));
    // the save broke: it is kept as nines.save.unreadable.<n>, and the new game beside it stays early
    const broken = `${early.slice(0, early.length - 20)}`;
    expect(openSave(memoryStorage({ [SAVE_KEY]: broken }), 'en', 1).game.earlyPlayer).toBe(true);
    // an older copy of an unreadable save, or the save an import replaced
    for (const prefix of [BACKUP_PREFIX, IMPORT_BACKUP_PREFIX]) {
      expect(openSave(memoryStorage({ [`${prefix}1`]: '{gone', [`${prefix}2`]: early }), 'en', 1).game.earlyPlayer).toBe(true);
      expect(openSave(memoryStorage({ [`${prefix}1`]: late }), 'en', 1).game.earlyPlayer).toBe(false);
    }
    // a save from a newer version of the game (it plays on in memory beside it)
    const newer = JSON.stringify({ format: 'nines-save', version: SAVE_VERSION + 1, game: { earlyPlayer: true } });
    const n = openSave(memoryStorage({ [SAVE_KEY]: newer }), 'en', 1);
    expect(n.slot.status).toBe('newer');
    expect(n.game.earlyPlayer).toBe(true);
    // a version-3 save that is somehow unreadable in shape still shows its age
    expect(showsEarlyPlayer(JSON.stringify({ format: 'nines-save', version: 3, game: 'x' }))).toBe(true);
  });

  it('nothing else is proof: another key, a non-Nines text, a late save, storage that fails', () => {
    expect(earlyProof(memoryStorage({ 'nines.tester': '1', other: '{"earlyPlayer":true}' }))).toBe(false);
    expect(showsEarlyPlayer(JSON.stringify({ format: 'other', version: 2, game: { earlyPlayer: true } }))).toBe(false);
    expect(showsEarlyPlayer(serialize(newGame('en', 1, true)))).toBe(false);
    expect(showsEarlyPlayer('')).toBe(false);
    expect(showsEarlyPlayer(null)).toBe(false);
    const failing = { getItem: () => { throw new Error('blocked'); }, setItem: () => undefined };
    expect(earlyProof(failing)).toBe(false);
  });
});
