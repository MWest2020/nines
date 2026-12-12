// Loads the maps' tilesets and the character sheets (all same-origin files in dist/), prepares
// the placeholder NPC sheets and the walk animations, then starts the world where the save left
// the player.

import Phaser from 'phaser';
import content from 'virtual:nines-content';
import { getGameApi } from './api';
import { createSprites, drawOutfit, PLAYER_KEY, preloadSprites } from './world/sprites';
import { NEW_GAME_INTRO, PREVIEW } from '../core/flags';
import { HOME_START, needsIntro } from '../core/intro';
import { previewPoint, spawnPoint } from '../world/grid';
import { barrierShut } from './previewgate';
import type { WorldStart } from './world/events';

/**
 * A new game in a preview build (NINES_PREVIEW) starts in front of what it previews; one with a
 * password (src/game/previewgate.ts) in front of the barrier that asks for it; else at player-start.
 */
function previewStart(): WorldStart {
  const at = PREVIEW === '' ? null : barrierShut() ? spawnPoint(content.maps, 'preview-gate') : previewPoint(content.maps, PREVIEW);
  return at ? { map: at.map, point: at.point } : {};
}

export const VIEW = { width: 240, height: 160 } as const;

export class BootScene extends Phaser.Scene {
  constructor() {
    super('boot');
  }

  preload(): void {
    preloadSprites(this, content);
  }

  create(): void {
    const { store } = getGameApi(this);
    createSprites(this, content, store.game.outfit);
    // the player's sheet follows the outfit: redrawn whenever the wardrobe changes it
    let worn = store.game.outfit;
    store.subscribe((g) => {
      if (g.outfit === worn) return;
      worn = g.outfit;
      drawOutfit(this, PLAYER_KEY, g.outfit, content.wardrobe);
    });
    for (const m of content.maps) {
      this.cache.tilemap.add(`map:${m.id}`, { format: Phaser.Tilemaps.Formats.TILED_JSON, data: m.map });
    }
    // Back where the save says, once the player has entered a map (positions are only saved
    // on arrival, so they are always a spawn point or a door's landing).
    const { game } = store;
    // a new game in a build with the new-game intro wakes up at home (src/game/intro/intro.ts opens the
    // board over it); every other game starts as before
    const start: WorldStart = NEW_GAME_INTRO && needsIntro(game, true) ? { map: HOME_START.map, point: HOME_START.point } : game.ticks > 0 ? { ...game.player } : previewStart();
    this.scene.start('world', start);
  }
}
