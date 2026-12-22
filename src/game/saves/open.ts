// The saved games in the browser (release flag saveSlots; src/core/slots.ts): opened once at start-up by
// main.ts, with localStorage (or the memory fallback) and the clock, loaded with import() behind SAVE_SLOTS so a
// build without the flag carries none of it. The screen (src/game/ui/SavesOverlay.ts) asks here for the book.

import type { LocaleId } from '../../content/types';
import { openSlots, type OpenedSlots, type SaveBook, type SlotStorage } from '../../core/slots';

let opened: SaveBook | null = null;

/** Open the slots; null when they cannot be used in this run (main.ts then opens nines.save as before). */
export function openSaveSlots(storage: SlotStorage, locale: LocaleId, seed: number): OpenedSlots | null {
  const r = openSlots(storage, locale, seed, { now: () => Date.now() });
  opened = r?.book ?? null;
  return r;
}

/** The book of this run, or null when the game plays without slots (a fight from the address, a failure). */
export const saveBook = (): SaveBook | null => opened;
