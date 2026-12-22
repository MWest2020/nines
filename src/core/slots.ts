// Saved games (release flag saveSlots; ARCHITECTURE.md, Saves, Saved games): three named slots instead of
// the one save, an index beside them, and the backups the game already keeps shown as entries that can be
// restored. Pure like core/persist.ts: the storage and the clock are passed in, so the tests need no DOM.
//
// What is stored:
//   nines.saves.1, .2, .3  each a save document exactly like nines.save (core/save.ts serialize)
//   nines.saves.index      {format: 'nines-saves', version: 1, active, mirror, slots: {id: meta}, rev: {id: n}}
// The slots are the truth; the index is a cache (a name, the town, the XP and when it was last played per
// slot) plus three things of its own: which slot plays, the fingerprint of what the slots last wrote to
// nines.save, and a revision per slot. An index that cannot be read is rebuilt from the slots: only the
// names are lost.
//
// nines.save stays: every write of slot 1 writes it too (the mirror), so a build without slots (an older
// version, or this one with the flag off again) loads slot 1. When it finds nines.save changed by such a
// build (its fingerprint is not the mirror's), it takes that game into slot 1 and keeps what slot 1 held as
// a backup: nothing is lost either way.
//
// Moving the one save into slot 1 copies its text as it is (lossless) and writes the index last, so a
// migration cut short (storage full) leaves nines.save untouched and simply runs again at the next start;
// running it again changes nothing (idempotent). Nothing here ever removes nines.save or a backup.

import type { LocaleId } from '../content/types';
import { PAYWALL_ENABLED } from './paywall';
import { earlyProof, type ReplaceResult, type SaveSlot, type SaveStatus, showsEarlyPlayer } from './persist';
import { BACKUP_PREFIX, deserialize, type GameState, IMPORT_BACKUP_PREFIX, newGame, SAVE_KEY, SAVE_VERSION, seedFrom, serialize } from './save';

export type SlotStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export const SLOT_PREFIX = 'nines.saves.';
export const INDEX_KEY = 'nines.saves.index';
export const INDEX_VERSION = 1;
export const SLOT_IDS = ['1', '2', '3'] as const;
export type SlotId = (typeof SLOT_IDS)[number];
/** The longest name a slot may have, in characters. */
export const NAME_MAX = 24;
/** How many numbered backups of each kind are read at most (as core/persist.ts earlyProof). */
export const MAX_BACKUPS = 64;

export const slotKey = (id: SlotId): string => SLOT_PREFIX + id;
export const isSlotId = (v: unknown): v is SlotId => typeof v === 'string' && (SLOT_IDS as readonly string[]).includes(v);

/** What the index keeps per slot: shown in the list without reading the game. */
export interface SlotMeta {
  /** the player's name for the slot; '' shows the default ("Game 2") */
  name: string;
  /** the last town (GameState.lastTown) */
  town: string;
  /** all XP together */
  xp: number;
  /** when the slot was last written, in ms since 1970; 0 when not known */
  played: number;
}

export interface SlotIndex {
  format: 'nines-saves';
  version: number;
  active: SlotId;
  /** fingerprint of the text the slots last wrote to nines.save; null when not known */
  mirror: string | null;
  slots: Partial<Record<SlotId, SlotMeta>>;
  /** raised when a slot is replaced from outside its tab (deleted, restored, imported): a tab playing
   *  that slot sees it and stops writing, so it never saves its old game over the new one */
  rev: Partial<Record<SlotId, number>>;
}

/** A short fingerprint of a stored text: its length and an FNV-1a hash. */
export const fingerprint = (text: string): string => `${text.length}:${seedFrom(text).toString(16)}`;

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** A slot's name as typed: no control characters, spaces collapsed, at most NAME_MAX characters. */
export function cleanSlotName(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return [...raw.normalize('NFC').replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069]/g, ' ').replace(/\s+/g, ' ').trim()].slice(0, NAME_MAX).join('').trim();
}

const total = (xp: Record<string, number>): number => Object.values(xp).reduce((a, b) => a + (Number.isFinite(b) ? b : 0), 0);

/** The index's facts about a game. */
export function metaOf(game: GameState, name: string, played: number): SlotMeta {
  return { name, town: game.lastTown, xp: total(game.xp), played };
}

/** A fresh index: slot 1 plays, nothing known. */
export function freshIndex(): SlotIndex {
  return { format: 'nines-saves', version: INDEX_VERSION, active: '1', mirror: null, slots: {}, rev: {} };
}

/**
 * The stored index, repaired value by value, or why there is none:
 * - missing: never written (the first start with slots, or a migration cut short)
 * - corrupt: not JSON, or not our index
 * - newer: written by a newer version of the index; this build leaves the slots alone
 */
export function readIndex(storage: Pick<SlotStorage, 'getItem'>): { kind: 'ok'; index: SlotIndex } | { kind: 'missing' } | { kind: 'corrupt' } | { kind: 'newer' } {
  const raw = storage.getItem(INDEX_KEY);
  if (raw === null || raw === '') return { kind: 'missing' };
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return { kind: 'corrupt' };
  }
  if (!isObj(data) || data['format'] !== 'nines-saves' || !Number.isInteger(data['version']) || (data['version'] as number) < 1) return { kind: 'corrupt' };
  if ((data['version'] as number) > INDEX_VERSION) return { kind: 'newer' };
  const index = freshIndex();
  if (isSlotId(data['active'])) index.active = data['active'];
  if (typeof data['mirror'] === 'string' && data['mirror'].length <= 40) index.mirror = data['mirror'];
  const slots = isObj(data['slots']) ? data['slots'] : {};
  const rev = isObj(data['rev']) ? data['rev'] : {};
  const count = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : 0);
  for (const id of SLOT_IDS) {
    const m = Object.hasOwn(slots, id) ? slots[id] : undefined;
    if (isObj(m)) index.slots[id] = { name: cleanSlotName(m['name']), town: typeof m['town'] === 'string' ? m['town'].slice(0, 40) : '', xp: count(m['xp']), played: count(m['played']) };
    const r = Object.hasOwn(rev, id) ? rev[id] : undefined;
    if (Number.isInteger(r) && (r as number) > 0) index.rev[id] = r as number;
  }
  return { kind: 'ok', index };
}

export function writeIndex(storage: Pick<SlotStorage, 'setItem'>, index: SlotIndex): void {
  storage.setItem(INDEX_KEY, JSON.stringify(index));
}

/** The format version of a stored text, or null when it has none. */
function versionOf(raw: string | null): number | null {
  if (!raw) return null;
  try {
    const v = (JSON.parse(raw) as { version?: unknown }).version;
    return typeof v === 'number' ? v : null;
  } catch {
    return null;
  }
}
const isNewer = (raw: string | null): boolean => (versionOf(raw) ?? 0) > SAVE_VERSION;

/**
 * Keep a copy of `raw` as the next free <prefix><n>, unless one of those already holds exactly this text:
 * then that one is the copy (so a step that runs again makes no second backup). Returns its key. Throws
 * when storage does.
 */
export function keepCopy(storage: Pick<SlotStorage, 'getItem' | 'setItem'>, prefix: string, raw: string): string {
  let n = 1;
  for (;;) {
    const there = storage.getItem(prefix + n);
    if (there === null) break;
    if (there === raw) return prefix + n;
    n++;
  }
  storage.setItem(prefix + n, raw);
  return prefix + n;
}

/** A slot as the menu shows it. */
export interface SlotView {
  id: SlotId;
  /** '' when the player gave none */
  name: string;
  state: 'empty' | 'ok' | 'unreadable' | 'newer';
  /** the game in it (read and migrated), for its summary and an export; null unless state is ok */
  game: GameState | null;
  played: number;
  /** the slot this tab plays */
  playing: boolean;
}

/** A backup the game kept, as the menu shows it. */
export interface BackupView {
  key: string;
  kind: 'before-import' | 'unreadable';
  n: number;
  state: 'ok' | 'unreadable' | 'newer';
  game: GameState | null;
  /** characters stored */
  size: number;
}

export type SlotRefusal = 'storage' | 'newer' | 'playing' | 'empty' | 'unreadable';
export type SlotResult = { ok: true } | { ok: false; reason: SlotRefusal };
const refused = (reason: SlotRefusal): SlotResult => ({ ok: false, reason });

/** What openSlots hands the game: the game to play, its slot (the SaveSlot the store writes through) and
 *  the book (the menu's operations on every slot). */
export interface OpenedSlots {
  game: GameState;
  slot: SaveSlot;
  book: SaveBook;
}

export interface SlotsOptions {
  /** PAYWALL_ENABLED; tests pass both */
  paywall?: boolean;
  /** the clock, for "last played" (the game layer passes the real one; src/game/saves/open.ts) */
  now: () => number;
}

/**
 * Bring the index up to date with what is stored: move the one save into slot 1 the first time, rebuild an
 * index that is gone or broken, and take into slot 1 a game that a build without slots saved in nines.save
 * meanwhile. Returns the index (written), or null when the slots cannot be used in this run: storage refused
 * a step of the first migration, or the index is a newer version's. Then the caller plays nines.save as
 * before (core/persist.ts openSave), nothing having been removed. Throws only when storage throws outside
 * the first migration.
 */
export function prepareSlots(storage: SlotStorage, fallbackLocale: LocaleId, now: number): SlotIndex | null {
  const found = readIndex(storage);
  if (found.kind === 'newer') return null;
  const legacy = storage.getItem(SAVE_KEY);
  let index: SlotIndex;
  if (found.kind === 'ok') index = found.index;
  else {
    const any = SLOT_IDS.some((id) => storage.getItem(slotKey(id)) !== null);
    if (!any && found.kind === 'missing') {
      // the first start with slots: the one save becomes slot 1, as it is
      index = freshIndex();
      try {
        if (legacy !== null && legacy !== '') {
          const out = deserialize(legacy, fallbackLocale);
          if (out.kind === 'unreadable') {
            // kept as loadFrom keeps an unreadable save; slot 1 starts empty
            keepCopy(storage, BACKUP_PREFIX, legacy);
          } else {
            storage.setItem(slotKey('1'), legacy);
            index.slots['1'] = out.kind === 'ok' ? metaOf(out.game, '', now) : { name: '', town: '', xp: 0, played: now };
          }
          index.mirror = fingerprint(legacy);
        }
        writeIndex(storage, index);
      } catch {
        return null;
      }
      return index;
    }
    // the index is gone or broken but slots are there: rebuild it from them (names are lost; slot 1
    // plays; what nines.save holds is compared below as when the mirror is unknown)
    index = freshIndex();
    for (const id of SLOT_IDS) {
      const out = deserialize(storage.getItem(slotKey(id)), fallbackLocale);
      if (out.kind === 'ok') index.slots[id] = metaOf(out.game, '', 0);
      else if (out.kind !== 'empty') index.slots[id] = { name: '', town: '', xp: 0, played: 0 };
    }
  }
  // nines.save written by a build without slots since the slots last wrote it?
  const s1 = storage.getItem(slotKey('1'));
  if (legacy !== null && legacy !== '' && legacy !== s1 && (index.mirror === null || fingerprint(legacy) !== index.mirror)) {
    const out = deserialize(legacy, fallbackLocale);
    if (out.kind === 'ok') {
      // that build played on (or imported): its game goes into slot 1, slot 1's own is kept as a backup
      if (s1 !== null && s1 !== '') keepCopy(storage, IMPORT_BACKUP_PREFIX, s1);
      storage.setItem(slotKey('1'), legacy);
      index.slots['1'] = metaOf(out.game, index.slots['1']?.name ?? '', now);
      index.rev['1'] = (index.rev['1'] ?? 0) + 1;
      index.mirror = fingerprint(legacy);
    } else if (out.kind === 'unreadable') {
      keepCopy(storage, BACKUP_PREFIX, legacy);
      index.mirror = fingerprint(legacy);
    }
    // a newer version's save stays as it is; slot 1 never mirrors over it (SaveSlot.save)
  } else if (legacy !== null && legacy !== '' && legacy === s1) index.mirror = fingerprint(legacy);
  writeIndex(storage, index);
  return index;
}

/**
 * Open the saved games: prepare the index, then the slot it says plays. Null when the slots cannot be used
 * in this run (prepareSlots) or storage fails: the caller then opens nines.save as before.
 */
export function openSlots(storage: SlotStorage, fallbackLocale: LocaleId, seed: number, opts: SlotsOptions): OpenedSlots | null {
  const paywall = opts.paywall ?? PAYWALL_ENABLED;
  let index: SlotIndex | null;
  try {
    index = prepareSlots(storage, fallbackLocale, opts.now());
  } catch {
    return null;
  }
  if (!index) return null;
  const id = index.active;
  let status: SaveStatus;
  let game: GameState;
  let writable = true;
  try {
    const raw = storage.getItem(slotKey(id));
    const out = deserialize(raw, fallbackLocale);
    if (out.kind === 'ok') {
      status = 'loaded';
      game = out.game;
    } else {
      if (out.kind === 'unreadable' && raw !== null) {
        // kept as loadFrom keeps an unreadable save, then the slot is empty: the new game takes it
        keepCopy(storage, BACKUP_PREFIX, raw);
        storage.removeItem(slotKey(id));
      }
      if (out.kind === 'newer') writable = false;
      status = out.kind === 'newer' ? 'newer' : out.kind === 'unreadable' ? 'recovered' : 'new';
      game = newGame(fallbackLocale, seed, paywall && !earlyHere(storage));
    }
  } catch {
    return null;
  }
  const book = new SaveBook(storage, fallbackLocale, opts.now, id, index.rev[id] ?? 0);
  const slot: SaveSlot = {
    status,
    get writable() {
      return writable && book.writable;
    },
    save(g) {
      if (!writable) return false;
      return book.write(g);
    },
    replace(g) {
      if (!writable) return { ok: false, reason: status === 'newer' ? 'newer' : 'storage' };
      const r = book.importInto(id, g);
      if (r.ok) writable = false;
      return r;
    },
  };
  return { game, slot, book };
}

/** core/persist.ts earlyProof, and the slots: did an early player play on this device? */
export function earlyHere(storage: Pick<SlotStorage, 'getItem'>): boolean {
  try {
    return earlyProof(storage) || SLOT_IDS.some((id) => showsEarlyPlayer(storage.getItem(slotKey(id))));
  } catch {
    return false;
  }
}

/**
 * Every slot and backup, and what the menu does with them. `playing` is the slot this tab plays: it is
 * written by write() (the store's autosave) and never deleted from here.
 */
export class SaveBook {
  /** false once another tab replaced the playing slot (or storage turned out newer): write() stops */
  private ok = true;

  constructor(
    private readonly storage: SlotStorage,
    private readonly locale: LocaleId,
    private readonly now: () => number,
    readonly playing: SlotId,
    /** the playing slot's revision when this tab opened it */
    private rev: number,
  ) {}

  get writable(): boolean {
    return this.ok;
  }

  private index(): SlotIndex {
    const found = readIndex(this.storage);
    return found.kind === 'ok' ? found.index : freshIndex();
  }

  /** The three slots, in order. */
  list(): SlotView[] {
    const index = this.index();
    return SLOT_IDS.map((id) => {
      let raw: string | null = null;
      try {
        raw = this.storage.getItem(slotKey(id));
      } catch {
        raw = null;
      }
      const out = deserialize(raw, this.locale);
      const meta = index.slots[id];
      return {
        id,
        name: meta?.name ?? '',
        state: out.kind,
        game: out.kind === 'ok' ? out.game : null,
        played: meta?.played ?? 0,
        playing: id === this.playing,
      };
    });
  }

  /** The backups the game kept: copies of unreadable saves and the saves an import (or a restore) replaced. */
  backups(): BackupView[] {
    const out: BackupView[] = [];
    for (const [kind, prefix] of [['before-import', IMPORT_BACKUP_PREFIX], ['unreadable', BACKUP_PREFIX]] as const) {
      for (let n = 1; n <= MAX_BACKUPS; n++) {
        let raw: string | null;
        try {
          raw = this.storage.getItem(prefix + n);
        } catch {
          raw = null;
        }
        if (raw === null) break;
        const got = deserialize(raw, this.locale);
        out.push({ key: prefix + n, kind, n, state: got.kind === 'ok' ? 'ok' : got.kind === 'newer' ? 'newer' : 'unreadable', game: got.kind === 'ok' ? got.game : null, size: raw.length });
      }
    }
    return out;
  }

  /** The autosave: write the playing slot (and nines.save for slot 1), then its line in the index. */
  write(game: GameState): boolean {
    if (!this.ok) return false;
    const id = this.playing;
    try {
      const index = this.index();
      if ((index.rev[id] ?? 0) !== this.rev) {
        // deleted, restored or imported from another tab: never write the old game over it
        this.ok = false;
        return false;
      }
      if (isNewer(this.storage.getItem(slotKey(id)))) {
        this.ok = false;
        return false;
      }
      const text = serialize(game);
      this.storage.setItem(slotKey(id), text);
      if (id === '1') this.mirror(index, text);
      index.slots[id] = metaOf(game, index.slots[id]?.name ?? '', this.now());
      try {
        writeIndex(this.storage, index);
      } catch {
        // the slot is written; the list shows an older line until the next write
      }
      return true;
    } catch {
      return false;
    }
  }

  /** Slot 1's text into nines.save too, for a build without slots; never over a newer version's save. */
  private mirror(index: SlotIndex, text: string): void {
    try {
      if (isNewer(this.storage.getItem(SAVE_KEY))) return;
      this.storage.setItem(SAVE_KEY, text);
      index.mirror = fingerprint(text);
    } catch {
      // nines.save stays as it was; its fingerprint is still the mirror's, so it is not taken back in
    }
  }

  /** Play this slot from the next start (Continue, or New game in an empty slot). The caller saves the
   *  running game first and reloads. */
  activate(id: SlotId): SlotResult {
    try {
      const index = this.index();
      const raw = this.storage.getItem(slotKey(id));
      if (isNewer(raw)) return refused('newer');
      index.active = id;
      writeIndex(this.storage, index);
      return { ok: true };
    } catch {
      return refused('storage');
    }
  }

  rename(id: SlotId, name: string): SlotResult {
    try {
      const index = this.index();
      const raw = this.storage.getItem(slotKey(id));
      if (raw === null || raw === '') return refused('empty');
      const meta = index.slots[id] ?? { name: '', town: '', xp: 0, played: 0 };
      index.slots[id] = { ...meta, name: cleanSlotName(name) };
      writeIndex(this.storage, index);
      return { ok: true };
    } catch {
      return refused('storage');
    }
  }

  /** Delete a slot, after the player confirmed it. Never the slot this tab plays. */
  remove(id: SlotId): SlotResult {
    if (id === this.playing) return refused('playing');
    try {
      const index = this.index();
      this.storage.removeItem(slotKey(id));
      delete index.slots[id];
      index.rev[id] = (index.rev[id] ?? 0) + 1;
      if (index.active === id) index.active = this.playing;
      writeIndex(this.storage, index);
      return { ok: true };
    } catch {
      return refused('storage');
    }
  }

  /**
   * Put a stored text into a slot (a restore or an import): what the slot holds now is kept first as the
   * next nines.save.before-import.<n>, so it can be restored in turn. The slot plays from the next start.
   */
  private put(id: SlotId, text: string, game: GameState): { ok: true; backup: string | null } | { ok: false; reason: 'newer' | 'storage' } {
    try {
      const index = this.index();
      const now = this.storage.getItem(slotKey(id));
      if (isNewer(now)) return { ok: false, reason: 'newer' };
      // the playing slot: its newest state is what gets kept
      const backup = now !== null && now !== '' ? keepCopy(this.storage, IMPORT_BACKUP_PREFIX, now) : null;
      this.storage.setItem(slotKey(id), text);
      if (id === '1') this.mirror(index, text);
      index.slots[id] = metaOf(game, index.slots[id]?.name ?? '', this.now());
      index.rev[id] = (index.rev[id] ?? 0) + 1;
      index.active = id;
      writeIndex(this.storage, index);
      // this tab's game is not that slot's any more: it writes nothing from now on (the page reloads)
      if (id === this.playing) this.ok = false;
      return { ok: true, backup };
    } catch {
      return { ok: false, reason: 'storage' };
    }
  }

  /** Restore a backup into a slot, after the player confirmed it; the backup itself stays. */
  restore(key: string, id: SlotId): SlotResult {
    if (!(key.startsWith(IMPORT_BACKUP_PREFIX) || key.startsWith(BACKUP_PREFIX)) || !/\.\d+$/.test(key)) return refused('unreadable');
    let raw: string | null;
    try {
      raw = this.storage.getItem(key);
    } catch {
      return refused('storage');
    }
    const out = deserialize(raw, this.locale);
    if (out.kind === 'newer') return refused('newer');
    if (out.kind !== 'ok' || raw === null) return refused('unreadable');
    // as it is: the backup's own text, migrated when it is loaded, like any save
    const r = this.put(id, raw, out.game);
    return r.ok ? { ok: true } : refused(r.reason);
  }

  /** Transfer progress into a slot (core/transfer.ts made and checked the game). */
  importInto(id: SlotId, game: GameState): ReplaceResult {
    return this.put(id, serialize(game), game);
  }
}
