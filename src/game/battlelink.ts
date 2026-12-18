// A fight straight from the address (src/core/battlelink.ts has the rules; docs/how-to/preview.md, A fight from
// the address). Only a preview build with the world map imports this module (BATTLE_LINKS, src/core/flags.ts, a
// build-time constant): src/main.ts asks it before the game starts, so the website and the apps carry none of it
// (tools/check-dist.mjs refuses its mark without --battle-links).
//
// The order: the address names a fight; the game runs on a test save in memory, never on the device's own save,
// and the fight opens as soon as the world shows. No password (Mark, 16 Dec 2026: "For now, just leave the
// passwords. Tech leaders are not a secret."): what the preview's password keeps stays kept. The barrier stays shut
// on a device that has not given the word, and the test save never stands the player past it (core/battlelink.ts
// beforeBarrier); the mentor hint and the save's transfer stay out of the whole visit (src/game/linkvisit.ts).

import Phaser from 'phaser';
import { battleQuest, parseBattleLink, testSave } from '../core/battlelink';
import type { ContentBundle, LocaleId } from '../content/types';
import { memoryStorage, openSave, type SaveSlot } from '../core/persist';
import type { GameState } from '../core/save';
import { getGameApi } from './api';
import type { HudScene } from './ui/HudScene';
import { openBattle } from './battle/open';
import { startLinkVisit } from './linkvisit';
import { barrierShut, PREVIEW_GATE } from './previewgate';
import { WORLD_EVENTS } from './world/events';

/** The line at the start, in the code on purpose (as the password screen's, src/game/ui/PreviewGateOverlay.ts): content/
 *  ships in every build with the world map, this only in a preview. */
const TEXT = {
  en: 'Test save: a fight straight from the link. Nothing is kept on this device.',
  nl: 'Testspel: een gevecht direct vanaf de link. Er wordt niets bewaard op dit apparaat.',
} as const;

/** The mark on the page while a fight from the address runs (for the browser checks; tools/check-dist.mjs). */
const MARK = 'ninesBattleLink';

export interface BattleLink {
  quest: string;
  backdrop?: string;
  game: GameState;
  slot: SaveSlot;
}

/**
 * The fight the address asks for, with its test save in memory; null for an ordinary start: no ?battle, or a name
 * no fight has.
 */
export async function readBattleLink(content: ContentBundle, search: string, locale: LocaleId, seed: number): Promise<BattleLink | null> {
  const ask = parseBattleLink(search);
  if (!ask) return null;
  const quest = battleQuest(content, ask.battle);
  if (!quest) return null;
  // a new game on a storage of its own: the device's save is neither read nor written
  const { game, slot } = openSave(memoryStorage(), locale, seed);
  const test = testSave(content, game, quest, { barrierShut: PREVIEW_GATE && barrierShut() });
  // from here on the visit is the link's (a failure above plays the ordinary game, mentor and transfer as ever)
  startLinkVisit();
  return { quest: quest.id, ...(ask.backdrop ? { backdrop: ask.backdrop } : {}), game: test, slot };
}

/** Open the fight once the world shows its first map; a line first says it is a test save. */
export function openLinkedBattle(game: Phaser.Game, link: BattleLink): void {
  document.body.dataset[MARK] = link.quest;
  game.events.once(WORLD_EVENTS.enter, () => {
    game.events.once(Phaser.Core.Events.POST_STEP, () => {
      const api = getGameApi(game);
      void (game.scene.getScene('hud') as HudScene | null)?.toast(api.store.game.locale === 'nl' ? TEXT.nl : TEXT.en);
      void openBattle(game, api, link.quest, link.backdrop ? { backdrop: link.backdrop } : {}).catch(() => undefined);
    });
  });
}
