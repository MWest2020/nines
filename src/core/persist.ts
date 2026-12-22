// Where the save lives: a key-value storage passed in (localStorage in the browser, a Map in
// tests), so this file never touches `window`. It opens the save once at start-up and then
// writes it back when the game asks. A save made by a newer version of the game is never
// overwritten: not when it is found at start-up, and not when another tab running a newer
// version writes one while this one is open.

import type { LocaleId } from '../content/types';
import { PAYWALL_ENABLED } from './paywall';
import { BACKUP_PREFIX, type GameState, IMPORT_BACKUP_PREFIX, IMPORT_MARK_KEY, loadFrom, newGame, SAVE_KEY, SAVE_VERSION, saveTo } from './save';

export type KeyValueStorage = Pick<Storage, 'getItem' | 'setItem'>;

/** A storage in memory: the fallback when localStorage is not available, and the test fake. */
export function memoryStorage(initial: Record<string, string> = {}): KeyValueStorage & Pick<Storage, 'removeItem'> & { data: Map<string, string> } {
  const data = new Map(Object.entries(initial));
  return { data, getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, String(v)), removeItem: (k) => void data.delete(k) };
}

/**
 * - new: there was no save; a new game started.
 * - loaded: the save was read (and migrated if it was older).
 * - recovered: the save could not be read; it was backed up and a new game started.
 * - newer: the save is from a newer version; a new game runs in memory and nothing is written.
 */
export type SaveStatus = 'new' | 'loaded' | 'recovered' | 'newer';

export interface SaveSlot {
  readonly status: SaveStatus;
  /** false once a newer save has been seen: from then on save() writes nothing */
  readonly writable: boolean;
  /** Write the game. Returns false when nothing was written (newer save, or storage refused). */
  save(game: GameState): boolean;
  /**
   * Replace the stored save with an imported game (src/core/transfer.ts): copy what is stored now
   * to the next free nines.save.before-import.<n>, write the import, then write nothing more, so
   * the running game cannot save its old state over the import before the page reloads.
   * Refused, with nothing written, when the slot is not writable (a newer save, or an unreadable
   * one whose backup failed), when a newer version wrote meanwhile, or when storage fails.
   */
  replace(game: GameState): ReplaceResult;
}

export type ReplaceResult = { ok: true; backup: string | null } | { ok: false; reason: 'newer' | 'storage' };

/** The format version of what is stored now, or null when there is nothing readable. */
function storedVersion(storage: KeyValueStorage): number | null {
  let raw: string | null;
  try {
    raw = storage.getItem(SAVE_KEY);
  } catch {
    return null;
  }
  if (!raw) return null;
  try {
    const v = (JSON.parse(raw) as { version?: unknown }).version;
    return typeof v === 'number' ? v : null;
  } catch {
    return null;
  }
}

/** How many numbered backups of each kind earlyProof reads at most. */
const MAX_BACKUPS = 64;

/** Does this stored text show an early player's save? A readable save from before format 5 (made
 *  before any paywall existed, MIGRATIONS[4]) or one that says `earlyPlayer: true`; a text that is
 *  no longer JSON still counts when it says `"earlyPlayer":true`. */
export function showsEarlyPlayer(raw: string | null): boolean {
  if (raw === null || raw === '') return false;
  try {
    const data = JSON.parse(raw) as { format?: unknown; version?: unknown; game?: { earlyPlayer?: unknown } };
    if (typeof data !== 'object' || data === null || data.format !== 'nines-save') return false;
    if (typeof data.version === 'number' && Number.isInteger(data.version) && data.version >= 1 && data.version < 5) return true;
    return data.game?.earlyPlayer === true;
  } catch {
    return /"earlyPlayer"\s*:\s*true\b/.test(raw);
  }
}

/**
 * Did an early player play on this device? The paywall's promise for a new game started here
 * (ARCHITECTURE.md, Saves, Early players): the save itself (when it is unreadable or from a newer
 * version, so a new game starts beside it), the copies of unreadable saves
 * (nines.save.unreadable.<n>) and the saves an import replaced (nines.save.before-import.<n>).
 * Storage that fails says no.
 */
export function earlyProof(storage: Pick<KeyValueStorage, 'getItem'>): boolean {
  try {
    if (showsEarlyPlayer(storage.getItem(SAVE_KEY))) return true;
    for (const prefix of [BACKUP_PREFIX, IMPORT_BACKUP_PREFIX]) {
      for (let n = 1; n <= MAX_BACKUPS; n++) {
        const raw = storage.getItem(prefix + n);
        if (raw === null) break;
        if (showsEarlyPlayer(raw)) return true;
      }
    }
  } catch {
    return false;
  }
  return false;
}

/** `paywall` is PAYWALL_ENABLED; tests pass both. */
export function openSave(storage: KeyValueStorage, fallbackLocale: LocaleId, seed: number, paywall: boolean = PAYWALL_ENABLED): { game: GameState; slot: SaveSlot } {
  let outcome: ReturnType<typeof loadFrom>;
  let writable = true;
  try {
    outcome = loadFrom(storage, fallbackLocale);
  } catch {
    // The storage failed: blocked or private mode (play on in memory), or full while backing up
    // an unreadable save. Then the save is still there without its backup, so never write over it.
    let present = false;
    try {
      present = storage.getItem(SAVE_KEY) !== null;
    } catch {
      present = false;
    }
    outcome = present ? { kind: 'unreadable', reason: 'backup failed' } : { kind: 'empty' };
    writable = !present;
  }
  if (outcome.kind === 'newer') writable = false;
  const markNow = (): string | null => {
    try {
      return storage.getItem(IMPORT_MARK_KEY);
    } catch {
      return null;
    }
  };
  // the import mark this slot opened with: another tab's import changes it (SaveSlot.replace)
  let mark = markNow();
  /** False (and stop writing) when another tab imported a save since this one opened. */
  const sameImport = (): boolean => {
    if (markNow() === mark) return true;
    writable = false;
    return false;
  };
  const status: SaveStatus =
    outcome.kind === 'ok' ? 'loaded' : outcome.kind === 'unreadable' ? 'recovered' : outcome.kind === 'newer' ? 'newer' : 'new';
  // a new game is an early player's while the gate is off, and with it on when this device shows
  // that an early player played here: an unreadable save, a newer one, or a backup (earlyProof)
  const game = outcome.kind === 'ok' ? outcome.game : newGame(fallbackLocale, seed, paywall && !earlyProof(storage));
  const slot: SaveSlot = {
    status,
    get writable() {
      return writable;
    },
    save(g) {
      if (!writable || !sameImport()) return false;
      const v = storedVersion(storage);
      if (v !== null && v > SAVE_VERSION) {
        writable = false;
        return false;
      }
      try {
        saveTo(storage, g);
        return true;
      } catch {
        return false;
      }
    },
    replace(g) {
      if (writable && !sameImport()) return { ok: false, reason: 'storage' };
      if (!writable) return { ok: false, reason: status === 'newer' || (storedVersion(storage) ?? 0) > SAVE_VERSION ? 'newer' : 'storage' };
      const v = storedVersion(storage);
      if (v !== null && v > SAVE_VERSION) {
        writable = false;
        return { ok: false, reason: 'newer' };
      }
      let backup: string | null = null;
      try {
        const raw = storage.getItem(SAVE_KEY);
        if (raw !== null && raw !== '') {
          let n = 1;
          while (storage.getItem(IMPORT_BACKUP_PREFIX + n) !== null) n++;
          backup = IMPORT_BACKUP_PREFIX + n;
          storage.setItem(backup, raw);
        }
        saveTo(storage, g);
        // a new mark: other tabs stop writing; numbered, so no clock is needed
        mark = String((Number(markNow()) || 0) + 1);
        storage.setItem(IMPORT_MARK_KEY, mark);
      } catch {
        return { ok: false, reason: 'storage' };
      }
      writable = false;
      return { ok: true, backup };
    },
  };
  return { game, slot };
}
