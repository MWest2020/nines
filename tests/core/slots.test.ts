// Saved games (release flag saveSlots; src/core/slots.ts): the one save moved into slot 1 losslessly and
// idempotently, an index that is rebuilt when it breaks, storage that runs full, slot CRUD, restoring backups,
// the autosave's target, and builds without slots (an older version, or the flag off again) still playing slot 1.

import { describe, expect, it } from 'vitest';
import { earlyProof, memoryStorage, openSave } from '../../src/core/persist';
import { BACKUP_PREFIX, deserialize, IMPORT_BACKUP_PREFIX, MIGRATIONS, newGame, SAVE_KEY, SAVE_VERSION, serialize, type GameState } from '../../src/core/save';
import { cleanSlotName, fingerprint, INDEX_KEY, INDEX_VERSION, NAME_MAX, openSlots, readIndex, slotKey, type SlotStorage } from '../../src/core/slots';
import { saveNow } from '../../src/game/autosave';
import { GameStore } from '../../src/game/store';
import { content } from '../helpers';

const NOW = Date.UTC(2026, 11, 22, 14, 3);
const opts = { now: () => NOW, paywall: false };

/** A played game in the current format. */
function played(money = 350): GameState {
  return { ...newGame('nl', 2840192763, false), money, xp: { linux: 20, cicd: 25 }, quests: { 'disk-full': 'done' }, lastTown: 'junior', intro: 'done' };
}

/** A storage that refuses writes the test picks (QuotaExceededError, as a full localStorage throws). */
function fullStorage(initial: Record<string, string>, refuse: (key: string) => boolean): SlotStorage & { data: Map<string, string>; refuse: (key: string) => boolean } {
  const m = memoryStorage(initial);
  const s = {
    data: m.data,
    refuse,
    getItem: (k: string) => m.getItem(k),
    setItem: (k: string, v: string) => {
      if (s.refuse(k)) throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
      m.setItem(k, v);
    },
    removeItem: (k: string) => m.removeItem(k),
  };
  return s;
}

const snapshot = (s: { data: Map<string, string> }): Record<string, string> => Object.fromEntries([...s.data].sort(([a], [b]) => a.localeCompare(b)));
const index = (s: { data: Map<string, string> }) => {
  const r = readIndex(s as unknown as SlotStorage);
  if (r.kind !== 'ok') throw new Error(`index: ${r.kind}`);
  return r.index;
};

describe('moving the one save (format 14) into slot 1', () => {
  it('copies its text as it is, keeps nines.save, and plays slot 1', () => {
    const before = serialize(played());
    const storage = memoryStorage({ [SAVE_KEY]: before });
    const r = openSlots(storage, 'en', 1, opts)!;
    expect(r.slot.status).toBe('loaded');
    expect(r.game).toEqual(played());
    expect(storage.data.get(slotKey('1'))).toBe(before);
    expect(storage.data.get(SAVE_KEY)).toBe(before);
    const idx = index(storage);
    expect(idx).toMatchObject({ format: 'nines-saves', version: INDEX_VERSION, active: '1', mirror: fingerprint(before) });
    expect(idx.slots['1']).toEqual({ name: '', town: 'junior', xp: 45, played: NOW });
    expect(storage.data.has(slotKey('2'))).toBe(false);
  });

  it('runs again harmlessly: a second and third start change nothing and copy nothing twice', () => {
    const storage = memoryStorage({ [SAVE_KEY]: serialize(played()) });
    openSlots(storage, 'en', 1, opts);
    const once = snapshot(storage);
    openSlots(storage, 'en', 1, { ...opts, now: () => NOW + 60_000 });
    openSlots(storage, 'en', 1, { ...opts, now: () => NOW + 120_000 });
    expect(snapshot(storage)).toEqual(once);
  });

  it('an older format moves as it is and is migrated when it loads, like any save', () => {
    const v5 = { ...played() } as Record<string, unknown>;
    for (const k of ['outfit', 'unlock', 'certs', 'studied', 'titles', 'jobs', 'arcade', 'badges', 'dotfiles', 'shell', 'par', 'stars', 'intro', 'profile', 'lastTown', 'visited', 'bag']) delete v5[k];
    const raw = JSON.stringify({ format: 'nines-save', version: 5, game: v5 });
    const storage = memoryStorage({ [SAVE_KEY]: raw });
    const r = openSlots(storage, 'en', 1, opts)!;
    expect(storage.data.get(slotKey('1'))).toBe(raw);
    expect(r.slot.status).toBe('loaded');
    expect(r.game.money).toBe(350);
    expect(r.game.earlyPlayer).toBe(true);
    expect(r.game.intro).toBe('done');
    expect(Object.keys(MIGRATIONS).length).toBe(SAVE_VERSION - 1);
  });

  it('an unreadable save is kept once as nines.save.unreadable.<n>, however often the game starts', () => {
    const storage = memoryStorage({ [SAVE_KEY]: '{"format":"nines-save","vers' });
    const a = openSlots(storage, 'en', 1, opts)!;
    openSlots(storage, 'en', 1, opts);
    expect(a.slot.status).toBe('new');
    expect(storage.data.get(`${BACKUP_PREFIX}1`)).toBe('{"format":"nines-save","vers');
    expect(storage.data.has(`${BACKUP_PREFIX}2`)).toBe(false);
    expect(storage.data.has(slotKey('1'))).toBe(false);
    // nines.save itself is only written over by the new game's first save (slot 1's mirror)
    expect(storage.data.get(SAVE_KEY)).toBe('{"format":"nines-save","vers');
    expect(a.slot.save(a.game)).toBe(true);
    expect(storage.data.get(SAVE_KEY)).toBe(serialize(a.game));
  });

  it('no save at all: an empty slot 1, a new game, nothing written until it saves', () => {
    const storage = memoryStorage();
    const r = openSlots(storage, 'en', 7, opts)!;
    expect(r.slot.status).toBe('new');
    expect(r.game.seed).toBe(7);
    expect([...storage.data.keys()]).toEqual([INDEX_KEY]);
    expect(r.slot.save(r.game)).toBe(true);
    expect(storage.data.get(slotKey('1'))).toBe(serialize(r.game));
    expect(storage.data.get(SAVE_KEY)).toBe(serialize(r.game));
  });

  it('a newer version\'s save moves too, and stays read-only', () => {
    const newer = JSON.stringify({ format: 'nines-save', version: SAVE_VERSION + 1, game: { anything: 1 } });
    const storage = memoryStorage({ [SAVE_KEY]: newer });
    const r = openSlots(storage, 'en', 1, opts)!;
    expect(r.slot.status).toBe('newer');
    expect(r.slot.writable).toBe(false);
    expect(r.slot.save(r.game)).toBe(false);
    expect(storage.data.get(slotKey('1'))).toBe(newer);
    expect(storage.data.get(SAVE_KEY)).toBe(newer);
  });
});

describe('storage that runs full', () => {
  it('during the move: nothing is lost, the game plays nines.save, and the move runs at the next start', () => {
    const before = serialize(played());
    const storage = fullStorage({ [SAVE_KEY]: before }, (k) => k === slotKey('1'));
    expect(openSlots(storage, 'en', 1, opts)).toBeNull();
    expect(snapshot(storage)).toEqual({ [SAVE_KEY]: before });
    // main.ts then opens nines.save as before
    expect(openSave(storage, 'en', 1).game).toEqual(played());
    storage.refuse = () => false;
    expect(openSlots(storage, 'en', 1, opts)!.game).toEqual(played());
    expect(storage.data.get(slotKey('1'))).toBe(before);
  });

  it('when only the index does not fit: the next start rebuilds it from slot 1, which equals nines.save', () => {
    const before = serialize(played());
    const storage = fullStorage({ [SAVE_KEY]: before }, (k) => k === INDEX_KEY);
    expect(openSlots(storage, 'en', 1, opts)).toBeNull();
    expect(storage.data.get(SAVE_KEY)).toBe(before);
    storage.refuse = () => false;
    const r = openSlots(storage, 'en', 1, opts)!;
    expect(r.game).toEqual(played());
    expect(storage.data.has(`${IMPORT_BACKUP_PREFIX}1`)).toBe(false);
    expect(index(storage).mirror).toBe(fingerprint(before));
  });

  it('an autosave that does not fit writes nothing and says so; the slot keeps its last game', () => {
    const storage = fullStorage({ [SAVE_KEY]: serialize(played()) }, () => false);
    const r = openSlots(storage, 'en', 1, opts)!;
    storage.refuse = () => true;
    expect(r.slot.save({ ...r.game, money: 999 })).toBe(false);
    expect(JSON.parse(storage.data.get(slotKey('1'))!).game.money).toBe(350);
    storage.refuse = () => false;
    expect(r.slot.save({ ...r.game, money: 999 })).toBe(true);
  });

  it('slot 1 written but nines.save refused: slot 1 is the truth at the next start, nothing is taken back', () => {
    const storage = fullStorage({ [SAVE_KEY]: serialize(played()) }, () => false);
    const r = openSlots(storage, 'en', 1, opts)!;
    storage.refuse = (k) => k === SAVE_KEY;
    expect(r.slot.save({ ...r.game, money: 500 })).toBe(true);
    storage.refuse = () => false;
    const again = openSlots(storage, 'en', 1, opts)!;
    expect(again.game.money).toBe(500);
    expect(storage.data.has(`${IMPORT_BACKUP_PREFIX}1`)).toBe(false);
  });
});

describe('the index', () => {
  it('when it is broken, it is rebuilt from the slots: every game stays, only the names are lost', () => {
    const storage = memoryStorage({ [SAVE_KEY]: serialize(played()) });
    const r = openSlots(storage, 'en', 1, opts)!;
    r.book.rename('1', 'Robin');
    storage.setItem(slotKey('2'), serialize(played(80)));
    for (const broken of ['not json', '[]', '{"format":"other","version":1}', '{"format":"nines-saves","version":0}', '']) {
      storage.setItem(INDEX_KEY, broken);
      const again = openSlots(storage, 'en', 1, opts)!;
      expect(again.game.money).toBe(350);
      const list = again.book.list();
      expect(list.map((s) => [s.id, s.state, s.name, s.game?.money ?? null])).toEqual([
        ['1', 'ok', '', 350],
        ['2', 'ok', '', 80],
        ['3', 'empty', '', null],
      ]);
      expect(storage.data.has(`${IMPORT_BACKUP_PREFIX}1`)).toBe(false);
    }
  });

  it('repairs value by value: an unknown active slot plays slot 1, odd names are cleaned', () => {
    const storage = memoryStorage({
      [INDEX_KEY]: JSON.stringify({ format: 'nines-saves', version: 1, active: '9', mirror: 5, slots: { '1': { name: 'a\u0000b\n  c', town: 3, xp: -1, played: 'x' }, __proto__: { name: 'x' } }, rev: { '1': 1.5 } }),
      [slotKey('1')]: serialize(played()),
    });
    const r = openSlots(storage, 'en', 1, opts)!;
    expect(r.book.playing).toBe('1');
    expect(index(storage).slots['1']).toMatchObject({ name: 'a b c', town: '', xp: 0 });
  });

  it("a newer version's index: the slots are left alone and the game plays nines.save (slot 1's mirror)", () => {
    const storage = memoryStorage({ [INDEX_KEY]: JSON.stringify({ format: 'nines-saves', version: INDEX_VERSION + 1 }), [SAVE_KEY]: serialize(played()) });
    expect(openSlots(storage, 'en', 1, opts)).toBeNull();
  });
});

describe('slots: continue, new game, rename, delete', () => {
  it('a new game in an empty slot plays it from the next start; the other slot keeps its game', () => {
    const storage = memoryStorage({ [SAVE_KEY]: serialize(played()) });
    const a = openSlots(storage, 'en', 1, opts)!;
    expect(a.book.activate('2')).toEqual({ ok: true });
    const b = openSlots(storage, 'en', 9, opts)!;
    expect(b.slot.status).toBe('new');
    expect(b.book.playing).toBe('2');
    expect(b.game.seed).toBe(9);
    expect(b.slot.save({ ...b.game, money: 5 })).toBe(true);
    expect(JSON.parse(storage.data.get(slotKey('2'))!).game.money).toBe(5);
    // only slot 1 is mirrored into nines.save
    expect(JSON.parse(storage.data.get(SAVE_KEY)!).game.money).toBe(350);
    expect(b.book.list().map((s) => [s.id, s.state, s.playing])).toEqual([
      ['1', 'ok', false],
      ['2', 'ok', true],
      ['3', 'empty', false],
    ]);
    // continue slot 1 again
    expect(b.book.activate('1').ok).toBe(true);
    expect(openSlots(storage, 'en', 1, opts)!.game.money).toBe(350);
  });

  it('rename keeps a clean name of at most NAME_MAX characters; an empty slot has no name to change', () => {
    const storage = memoryStorage({ [SAVE_KEY]: serialize(played()) });
    const { book } = openSlots(storage, 'en', 1, opts)!;
    expect(book.rename('1', '  Robin‮  de\tsysadmin  ').ok).toBe(true);
    expect(book.list()[0]!.name).toBe('Robin de sysadmin');
    expect(book.rename('1', 'x'.repeat(100)).ok).toBe(true);
    expect(book.list()[0]!.name).toHaveLength(NAME_MAX);
    expect(book.rename('2', 'nope')).toEqual({ ok: false, reason: 'empty' });
    expect(cleanSlotName(42)).toBe('');
    // a save keeps the name
    const again = openSlots(storage, 'en', 1, opts)!;
    again.slot.save(again.game);
    expect(again.book.list()[0]!.name).toBe('x'.repeat(NAME_MAX));
  });

  it('delete removes another slot, never the one being played', () => {
    const storage = memoryStorage({ [SAVE_KEY]: serialize(played()), [slotKey('3')]: serialize(played(3)) });
    const { book } = openSlots(storage, 'en', 1, opts)!;
    expect(book.list()[2]!.state).toBe('ok');
    expect(book.remove('1')).toEqual({ ok: false, reason: 'playing' });
    expect(book.remove('3')).toEqual({ ok: true });
    expect(storage.data.has(slotKey('3'))).toBe(false);
    expect(book.list()[2]!.state).toBe('empty');
    expect(storage.data.has(slotKey('1'))).toBe(true);
  });

  it('a slot deleted in another tab is not written back by the tab that plays it', () => {
    const storage = memoryStorage({ [SAVE_KEY]: serialize(played()) });
    const tabA = openSlots(storage, 'en', 1, opts)!;
    tabA.book.activate('2');
    const tabB = openSlots(storage, 'en', 1, opts)!;
    tabB.slot.save(tabB.game);
    expect(tabA.book.remove('2').ok).toBe(true);
    expect(tabB.slot.save(tabB.game)).toBe(false);
    expect(tabB.slot.writable).toBe(false);
    expect(storage.data.has(slotKey('2'))).toBe(false);
  });

  it('a new game in a slot is an early player when one played on this device (another slot counts)', () => {
    const storage = memoryStorage({ [SAVE_KEY]: serialize({ ...played(), earlyPlayer: true }) });
    const a = openSlots(storage, 'en', 1, { ...opts, paywall: true })!;
    a.book.activate('2');
    // nines.save and slot 1 both say so; take nines.save away to see the slot alone counts
    storage.removeItem(SAVE_KEY);
    expect(earlyProof(storage)).toBe(false);
    expect(openSlots(storage, 'en', 1, { ...opts, paywall: true })!.game.earlyPlayer).toBe(true);
  });
});

describe('backups: restore into a chosen slot', () => {
  it('lists the copies the game kept, with what they hold', () => {
    const storage = memoryStorage({
      [SAVE_KEY]: serialize(played()),
      [`${IMPORT_BACKUP_PREFIX}1`]: serialize(played(10)),
      [`${IMPORT_BACKUP_PREFIX}2`]: JSON.stringify({ format: 'nines-save', version: SAVE_VERSION + 1, game: {} }),
      [`${BACKUP_PREFIX}1`]: 'garbage',
    });
    const { book } = openSlots(storage, 'en', 1, opts)!;
    expect(book.backups().map((b) => [b.key, b.kind, b.state, b.game?.money ?? null])).toEqual([
      [`${IMPORT_BACKUP_PREFIX}1`, 'before-import', 'ok', 10],
      [`${IMPORT_BACKUP_PREFIX}2`, 'before-import', 'newer', null],
      [`${BACKUP_PREFIX}1`, 'unreadable', 'unreadable', null],
    ]);
  });

  it('into an empty slot: the backup is copied as it is, stays where it was, and that slot plays next', () => {
    const backup = serialize(played(10));
    const storage = memoryStorage({ [SAVE_KEY]: serialize(played()), [`${IMPORT_BACKUP_PREFIX}1`]: backup });
    const { book } = openSlots(storage, 'en', 1, opts)!;
    expect(book.restore(`${IMPORT_BACKUP_PREFIX}1`, '2')).toEqual({ ok: true });
    expect(storage.data.get(slotKey('2'))).toBe(backup);
    expect(storage.data.get(`${IMPORT_BACKUP_PREFIX}1`)).toBe(backup);
    expect(storage.data.has(`${IMPORT_BACKUP_PREFIX}2`)).toBe(false);
    const next = openSlots(storage, 'en', 1, opts)!;
    expect(next.book.playing).toBe('2');
    expect(next.game.money).toBe(10);
    // slot 1 is untouched
    expect(JSON.parse(storage.data.get(slotKey('1'))!).game.money).toBe(350);
  });

  it('into the slot being played: its game is kept as a backup first, and this tab writes no more', () => {
    const backup = serialize(played(10));
    const storage = memoryStorage({ [SAVE_KEY]: serialize(played()), [`${IMPORT_BACKUP_PREFIX}1`]: backup });
    const r = openSlots(storage, 'en', 1, opts)!;
    r.slot.save({ ...r.game, money: 400 });
    expect(r.book.restore(`${IMPORT_BACKUP_PREFIX}1`, '1')).toEqual({ ok: true });
    expect(JSON.parse(storage.data.get(`${IMPORT_BACKUP_PREFIX}2`)!).game.money).toBe(400);
    expect(storage.data.get(slotKey('1'))).toBe(backup);
    // slot 1 is mirrored, so a build without slots plays the restored game too
    expect(storage.data.get(SAVE_KEY)).toBe(backup);
    expect(r.slot.save({ ...r.game, money: 401 })).toBe(false);
    expect(storage.data.get(slotKey('1'))).toBe(backup);
    // the replaced game can be restored in turn
    const again = openSlots(storage, 'en', 1, opts)!;
    expect(again.game.money).toBe(10);
    expect(again.book.restore(`${IMPORT_BACKUP_PREFIX}2`, '3').ok).toBe(true);
    expect(openSlots(storage, 'en', 1, opts)!.game.money).toBe(400);
  });

  it('refuses what it cannot read, a newer version, and keys that are not backups', () => {
    const storage = memoryStorage({
      [SAVE_KEY]: serialize(played()),
      [`${BACKUP_PREFIX}1`]: 'garbage',
      [`${IMPORT_BACKUP_PREFIX}1`]: JSON.stringify({ format: 'nines-save', version: SAVE_VERSION + 1, game: {} }),
    });
    const { book } = openSlots(storage, 'en', 1, opts)!;
    const before = snapshot(storage);
    expect(book.restore(`${BACKUP_PREFIX}1`, '2')).toEqual({ ok: false, reason: 'unreadable' });
    expect(book.restore(`${IMPORT_BACKUP_PREFIX}1`, '2')).toEqual({ ok: false, reason: 'newer' });
    expect(book.restore(SAVE_KEY, '2')).toEqual({ ok: false, reason: 'unreadable' });
    expect(book.restore(INDEX_KEY, '2')).toEqual({ ok: false, reason: 'unreadable' });
    expect(snapshot(storage)).toEqual(before);
  });

  it('a restore that does not fit changes nothing that matters: the slot keeps its game', () => {
    const storage = fullStorage({ [SAVE_KEY]: serialize(played()), [`${IMPORT_BACKUP_PREFIX}1`]: serialize(played(10)) }, () => false);
    const { book } = openSlots(storage, 'en', 1, opts)!;
    storage.refuse = (k) => k.startsWith(IMPORT_BACKUP_PREFIX);
    expect(book.restore(`${IMPORT_BACKUP_PREFIX}1`, '1')).toEqual({ ok: false, reason: 'storage' });
    expect(JSON.parse(storage.data.get(slotKey('1'))!).game.money).toBe(350);
  });
});

describe('the autosave writes the slot being played', () => {
  it('every change the store commits, and a save-now, go to nines.saves.<slot>', () => {
    const storage = memoryStorage({ [SAVE_KEY]: serialize(played()) });
    openSlots(storage, 'en', 1, opts)!.book.activate('3');
    const { game, slot } = openSlots(storage, 'en', 1, opts)!;
    const store = new GameStore(content(), { ...game, intro: 'done' }, slot);
    store.setLocale('nl');
    expect(JSON.parse(storage.data.get(slotKey('3'))!).game.locale).toBe('nl');
    expect(saveNow(store)).toBe(true);
    expect(index(storage).slots['3']).toMatchObject({ played: NOW, town: 'junior' });
    expect(JSON.parse(storage.data.get(slotKey('1'))!).game.money).toBe(350);
    expect(JSON.parse(storage.data.get(SAVE_KEY)!).game.money).toBe(350);
  });

  it('Transfer progress into the slot being played: a backup, the import, then no more writes', () => {
    const storage = memoryStorage({ [SAVE_KEY]: serialize(played()) });
    const r = openSlots(storage, 'en', 1, opts)!;
    const incoming = { ...newGame('en', 3), money: 77 };
    expect(r.slot.replace(incoming)).toEqual({ ok: true, backup: `${IMPORT_BACKUP_PREFIX}1` });
    expect(storage.data.get(slotKey('1'))).toBe(serialize(incoming));
    expect(storage.data.get(SAVE_KEY)).toBe(serialize(incoming));
    expect(r.slot.writable).toBe(false);
    expect(r.slot.save(r.game)).toBe(false);
  });

  it('Transfer progress into another slot leaves the playing one as it is and plays the import next', () => {
    const storage = memoryStorage({ [SAVE_KEY]: serialize(played()) });
    const r = openSlots(storage, 'en', 1, opts)!;
    expect(r.book.importInto('2', { ...newGame('en', 3), money: 77 })).toEqual({ ok: true, backup: null });
    expect(r.slot.writable).toBe(true);
    expect(r.slot.save(r.game)).toBe(true);
    expect(openSlots(storage, 'en', 1, opts)!.game.money).toBe(77);
  });
});

describe('a build without slots (an older version, or the flag off again)', () => {
  it('loads slot 1 through nines.save, and what it plays there comes back into slot 1, the slot\'s own game kept', () => {
    const storage = memoryStorage({ [SAVE_KEY]: serialize(played()) });
    const slots = openSlots(storage, 'en', 1, opts)!;
    slots.slot.save({ ...slots.game, money: 400 });
    slots.book.rename('1', 'Robin');
    // the older build
    const old = openSave(storage, 'en', 1);
    expect(old.slot.status).toBe('loaded');
    expect(old.game.money).toBe(400);
    expect(old.slot.save({ ...old.game, money: 900 })).toBe(true);
    // back to slots: slot 1 has the older build's progress, its own last state is a backup, the name stays
    const back = openSlots(storage, 'en', 1, opts)!;
    expect(back.game.money).toBe(900);
    expect(JSON.parse(storage.data.get(`${IMPORT_BACKUP_PREFIX}1`)!).game.money).toBe(400);
    expect(back.book.list()[0]!.name).toBe('Robin');
    // and only once
    openSlots(storage, 'en', 1, opts);
    expect(storage.data.has(`${IMPORT_BACKUP_PREFIX}2`)).toBe(false);
  });

  it('a game played in slot 2 is not what the older build sees, and it is never touched by it', () => {
    const storage = memoryStorage({ [SAVE_KEY]: serialize(played()) });
    openSlots(storage, 'en', 1, opts)!.book.activate('2');
    const two = openSlots(storage, 'en', 1, opts)!;
    two.slot.save({ ...two.game, money: 2 });
    const old = openSave(storage, 'en', 1);
    expect(old.game.money).toBe(350);
    old.slot.save({ ...old.game, money: 351 });
    const back = openSlots(storage, 'en', 1, opts)!;
    expect(back.book.playing).toBe('2');
    expect(back.game.money).toBe(2);
    expect(back.book.list()[0]!.game!.money).toBe(351);
  });

  it('an unreadable nines.save written meanwhile is kept, not taken into slot 1', () => {
    const storage = memoryStorage({ [SAVE_KEY]: serialize(played()) });
    openSlots(storage, 'en', 1, opts);
    storage.setItem(SAVE_KEY, 'broken');
    const r = openSlots(storage, 'en', 1, opts)!;
    expect(r.game.money).toBe(350);
    expect(storage.data.get(`${BACKUP_PREFIX}1`)).toBe('broken');
    openSlots(storage, 'en', 1, opts);
    expect(storage.data.has(`${BACKUP_PREFIX}2`)).toBe(false);
  });

  it("slot 1 never writes over a newer version's nines.save", () => {
    const storage = memoryStorage({ [SAVE_KEY]: serialize(played()) });
    const r = openSlots(storage, 'en', 1, opts)!;
    const newer = JSON.stringify({ format: 'nines-save', version: SAVE_VERSION + 1, game: {} });
    storage.setItem(SAVE_KEY, newer);
    expect(r.slot.save({ ...r.game, money: 1 })).toBe(true);
    expect(storage.data.get(SAVE_KEY)).toBe(newer);
    expect(deserialize(storage.data.get(slotKey('1'))!, 'en')).toMatchObject({ kind: 'ok', game: { money: 1 } });
  });
});
