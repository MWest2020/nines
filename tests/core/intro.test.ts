// The new-game intro's rules (src/core/intro.ts; release flag newGameIntro; DESIGN.md, The new-game intro):
// the answers kept in the save, the age that decides who waits downstairs, the default name, and that
// every save from before skips the intro.

import { describe, expect, it } from 'vitest';
import flags from '../../src/core/flags.json';
import { NEW_GAME_INTRO, newGameIntroOn, releaseFlags } from '../../src/core/flags';
import { DEFAULT_OUTFIT } from '../../src/core/drip';
import {
  ADULT_AGE,
  cleanName,
  DEFAULT_NAME,
  finishIntro,
  GENDERS,
  HOME_START,
  householdFor,
  HOUSEHOLDS,
  introLook,
  NAME_MAX,
  needsIntro,
  parseAge,
  playerName,
  profileOf,
  repairIntroStage,
  repairProfile,
  withProfile,
} from '../../src/core/intro';
import { progressEnv } from '../../src/core/progress';
import { deserialize, MIGRATIONS, newGame, SAVE_VERSION, serialize } from '../../src/core/save';
import { checkSave } from '../../src/core/transfer';
import { compile, test } from '../../src/rules/expr';
import { PROGRESS_FACTS } from '../../src/rules/registries';
import { HOME_START_POINT } from '../../src/world/grid';

describe('the default name', () => {
  it('is Nines, the name the player always had: a new game, an older save, an empty or unusable answer', () => {
    expect(DEFAULT_NAME).toBe('Nines');
    expect(playerName(newGame('en'))).toBe('Nines');
    expect(cleanName('')).toBe('Nines');
    expect(cleanName('   ')).toBe('Nines');
    expect(cleanName('{}<>')).toBe('Nines');
    expect(cleanName(undefined)).toBe('Nines');
    expect(cleanName(42)).toBe('Nines');
  });
  it('keeps what the pixel font draws, evens out spaces, cuts at NAME_MAX', () => {
    expect(cleanName('  Sam  ')).toBe('Sam');
    expect(cleanName('Anne  Marie')).toBe('Anne Marie');
    expect(cleanName('Zoë')).toBe('Zoë');
    // accented capitals the font lacks lose the accent, so the name tab never shows a missing glyph
    expect(cleanName('Éva')).toBe('Eva');
    expect(cleanName('Ömer')).toBe('Omer');
    expect(cleanName('Zéno')).toBe('Zéno'); // composed first, so é is the font's own glyph
    expect(cleanName('Bo{player}')).toBe('Boplayer');
    expect(cleanName('<b>Kim</b>')).toBe('bKimb');
    expect(cleanName('Saša 🚀')).toBe('Saa');
    expect(cleanName('Bartholomew-Jones').length).toBe(NAME_MAX);
    expect(cleanName('Bartholomew Jones')).toBe('Bartholomew');
  });
});

describe('the age', () => {
  it('takes whole years from 1 to 120, typed or as a number', () => {
    expect(parseAge('17')).toBe(17);
    expect(parseAge(' 42 ')).toBe(42);
    expect(parseAge(18)).toBe(18);
    for (const bad of ['', 'abc', '0', '121', '17.5', '-3', '1e2', 17.5, NaN, null, undefined]) expect(parseAge(bad)).toBeNull();
  });
  it("decides who waits downstairs with the gender: mom under 18; from 18 a boy's wife, a girl's husband; mom for rather not say", () => {
    expect(ADULT_AGE).toBe(18);
    for (const g of GENDERS) {
      expect(householdFor(9, g)).toBe('mom');
      expect(householdFor(17, g)).toBe('mom');
    }
    expect(householdFor(18, 'boy')).toBe('wife');
    expect(householdFor(18, 'girl')).toBe('husband');
    expect(householdFor(18, 'unsaid')).toBe('mom');
    expect(householdFor(40, 'boy')).toBe('wife');
    expect(householdFor(40, 'girl')).toBe('husband');
    expect(householdFor(40, 'unsaid')).toBe('mom');
    // no partner any more (Mark, 12 Dec 2026): three people can wait downstairs
    expect([...HOUSEHOLDS]).toEqual(['mom', 'wife', 'husband']);
  });
});

describe('the answers in the save', () => {
  const answers = { name: ' Robin ', gender: 'girl' as const, age: 34 };

  it('are kept cleaned, the intro moves on to the morning talk, a new game gets the look for the answer', () => {
    const g = withProfile(newGame('en'), answers);
    expect(g.profile).toEqual({ name: 'Robin', gender: 'girl', age: 34, household: 'husband' });
    expect(g.intro).toBe('home');
    expect(g.outfit).toEqual({ ...DEFAULT_OUTFIT, hair: 'long' });
    expect(playerName(g)).toBe('Robin');
    // nothing else of the game changes
    const { profile: _p, intro: _i, outfit: _o, ...rest } = g;
    const { profile: _p2, intro: _i2, outfit: _o2, ...fresh } = newGame('en');
    expect(rest).toEqual(fresh);
  });

  it('a minor gets mom, and so does an adult who would rather not say', () => {
    expect(withProfile(newGame('en'), { ...answers, age: 15 }).profile?.household).toBe('mom');
    expect(profileOf({ name: '', gender: 'unsaid', age: 12 })).toEqual({ name: 'Nines', gender: 'unsaid', age: 12, household: 'mom' });
    expect(profileOf({ name: 'Sam', gender: 'unsaid', age: 40 })).toEqual({ name: 'Sam', gender: 'unsaid', age: 40, household: 'mom' });
    expect(profileOf({ name: 'Sam', gender: 'boy', age: 40 }).household).toBe('wife');
  });

  it('the look: short hair for a boy, long for a girl, the default look for rather not say; a replay keeps the outfit', () => {
    expect(introLook(DEFAULT_OUTFIT, 'boy')).toBe(DEFAULT_OUTFIT);
    expect(introLook(DEFAULT_OUTFIT, 'girl').hair).toBe('long');
    expect(introLook(DEFAULT_OUTFIT, 'unsaid')).toBe(DEFAULT_OUTFIT);
    const dressed = { ...finishIntro(withProfile(newGame('en'), answers)), outfit: { ...DEFAULT_OUTFIT, hair: 'curls' } };
    expect(withProfile(dressed, { ...answers, gender: 'boy' }, true).outfit.hair).toBe('curls');
  });

  it('round-trip through the save, and a broken profile is repaired or dropped', () => {
    const g = finishIntro(withProfile(newGame('nl', 7), answers));
    expect(g.intro).toBe('done');
    expect(deserialize(serialize(g), 'en')).toEqual({ kind: 'ok', game: g });
    expect(repairProfile({ name: 'X'.repeat(40), gender: 'robot', age: 30, household: 'cat' })).toEqual({ name: 'X'.repeat(NAME_MAX), gender: 'unsaid', age: 30, household: 'mom' });
    expect(repairProfile({ name: 'Kid', gender: 'boy', age: 10, household: 'wife' })?.household).toBe('mom');
    expect(repairProfile({ name: 'Old', gender: 'boy', age: 'many' })).toBeNull();
    expect(repairProfile('Robin')).toBeNull();
    expect(repairIntroStage('home')).toBe('home');
    expect(repairIntroStage('nonsense')).toBe('done');
    // waiting for the morning talk without answers could never end: such a save is past the intro
    const stuck = { ...newGame('en'), intro: 'home', profile: { age: 'x' } };
    const out = deserialize(JSON.stringify({ format: 'nines-save', version: SAVE_VERSION, game: stuck }), 'en');
    expect(out.kind === 'ok' && [out.game.intro, out.game.profile]).toEqual(['done', null]);
  });

  it('the first intro\'s saves, which asked an adult who was at home, are moved to the rule on load', () => {
    const old = (gender: string, age: number, household: string) =>
      deserialize(JSON.stringify({ format: 'nines-save', version: SAVE_VERSION, game: { ...newGame('en'), intro: 'done', profile: { name: 'Robin', gender, age, household } } }), 'en');
    const household = (gender: string, age: number, stored: string) => {
      const out = old(gender, age, stored);
      return out.kind === 'ok' ? out.game.profile?.household : out.kind;
    };
    // the removed answer: a partner becomes what the rule says
    expect(household('unsaid', 30, 'partner')).toBe('mom');
    expect(household('boy', 30, 'partner')).toBe('wife');
    expect(household('girl', 30, 'partner')).toBe('husband');
    // a spouse picked against the rule follows the rule as well; a minor keeps mom
    expect(household('boy', 30, 'husband')).toBe('wife');
    expect(household('girl', 30, 'wife')).toBe('husband');
    expect(household('unsaid', 25, 'wife')).toBe('mom');
    expect(household('girl', 15, 'husband')).toBe('mom');
    // everything else of the answers stays
    const out = old('unsaid', 30, 'partner');
    expect(out.kind === 'ok' && out.game.profile).toEqual({ name: 'Robin', gender: 'unsaid', age: 30, household: 'mom' });
    expect(SAVE_VERSION).toBe(14);
  });

  it('travel with Transfer progress like the rest of the save', () => {
    const g = withProfile(newGame('en', 3), answers);
    const doc = JSON.parse(serialize(g));
    expect(checkSave(doc, 'en').game).toEqual(g);
  });
});

describe('who sees the intro', () => {
  it('a new game in a build with the flag, also after a reload before the questions were answered', () => {
    const fresh = newGame('en');
    expect(fresh.intro).toBe('new');
    expect(needsIntro(fresh, true)).toBe(true);
    expect(needsIntro({ ...fresh, ticks: 1, player: { ...fresh.player, map: HOME_START.map } }, true)).toBe(true);
  });
  it('never with the flag off, never once answered, never after the first map outside home', () => {
    const fresh = newGame('en');
    expect(needsIntro(fresh, false)).toBe(false);
    expect(needsIntro(withProfile(fresh, { name: 'A', gender: 'boy', age: 20 }), true)).toBe(false);
    // a game started while the flag was off, and played since
    expect(needsIntro({ ...fresh, ticks: 3 }, true)).toBe(false);
  });
  it('existing saves skip it: every older format is migrated to done, with no answers and the name Nines', () => {
    expect(SAVE_VERSION).toBe(14);
    expect(MIGRATIONS[12]!({ money: 5 })).toEqual({ money: 5, intro: 'done', profile: null });
    for (const version of [1, 5, 12]) {
      const out = deserialize(JSON.stringify({ format: 'nines-save', version, game: { money: 10, ticks: 0, player: { map: 'junior-village', x: 19, y: 15, facing: 'down' } } }), 'en');
      expect(out.kind).toBe('ok');
      if (out.kind !== 'ok') continue;
      expect(out.game.intro).toBe('done');
      expect(out.game.profile).toBeNull();
      expect(needsIntro(out.game, true)).toBe(false);
      expect(playerName(out.game)).toBe('Nines');
    }
  });
  it('the home start is the second start point of the map graph (src/world/grid.ts)', () => {
    expect(HOME_START.point).toBe(HOME_START_POINT);
  });
});

describe('content asks about the intro', () => {
  const holds = (src: string, g: ReturnType<typeof newGame>) => test(compile(src, PROGRESS_FACTS), progressEnv(g, []));
  it('intro and household, for the household downstairs (appears) and the morning talk (when)', () => {
    const g = newGame('en');
    expect(holds('intro == "new"', g)).toBe(true);
    expect(holds('household == "none"', g)).toBe(true);
    const home = withProfile(g, { name: 'Sam', gender: 'unsaid', age: 16 });
    expect(holds('intro == "home" && household == "mom"', home)).toBe(true);
    expect(holds('household == "wife"', withProfile(g, { name: 'Sam', gender: 'boy', age: 30 }))).toBe(true);
    expect(holds('household == "husband"', withProfile(g, { name: 'Sam', gender: 'girl', age: 30 }))).toBe(true);
    expect(holds('household == "mom"', withProfile(g, { name: 'Sam', gender: 'unsaid', age: 30 }))).toBe(true);
    expect(() => compile('household == "partner"', PROGRESS_FACTS)).toThrow(/never a value/);
    expect(holds('intro == "done"', finishIntro(home))).toBe(true);
    expect(() => compile('household == "dad"', PROGRESS_FACTS)).toThrow(/never a value/);
  });
});

describe('our own opening, not the well-known one', () => {
  it("the content validator refuses that opening's mentor and its question, in English and Dutch", async () => {
    const { DENYLIST } = await import('../../tools/content/load');
    for (const bad of ['Hello! Professor Oak here.', 'Now tell me. Are you a boy or a girl?', 'Ben je een jongen of een meisje?', 'This world is inhabited by creatures'])
      expect(DENYLIST.test(bad)).toBe(true);
    // Tilde's own lines pass
    expect(DENYLIST.test('Next field on the form: boy, girl, or rather not say? The form insists. I don\'t.')).toBe(false);
  });
});

describe('the release flag', () => {
  it('is on in flags.json and in this build (Mark, 12 Dec 2026: "I liv it. go live", #144)', () => {
    expect(flags.newGameIntro).toBe(true);
    expect(NEW_GAME_INTRO).toBe(true);
    expect(releaseFlags([]).newGameIntro).toBe(true);
    expect(newGameIntroOn([])).toBe(true);
  });
});
