// The new-game intro in the game (release flag newGameIntro; DESIGN.md, The new-game intro). Loaded with
// import() only in a build with the flag (src/main.ts, src/game/ui/HudScene.ts), so a build without it
// carries none of this. The rules are pure, in src/core/intro.ts.
//
// A new game: the world starts in the bedroom (src/game/BootScene.ts) and Tilde's board opens over it
// (IntroOverlay.ts): her pages, the questions, her goodbye. The answers are saved, the player wakes up
// (two lines of narration), and walking down the stairs starts the morning talk with whoever waits
// downstairs (an NPC with `appears`, content/npcs/home-*), which ends the intro. The front door opens onto
// Loopback Lane, the street of the house and the neighbours, which runs into Junior Village and the first
// quest, as before.
//
// The menu's "Replay the intro" runs the same: the board (with the answers given before), back in the
// bedroom, the talk downstairs again. Progress, money and the outfit stay as they are.

import Phaser from 'phaser';
import type { Outfit } from '../../core/drip';
import { DOWNSTAIRS, HOME_START, HOUSEHOLD_NPC, householdOf, type IntroAnswers, needsIntro } from '../../core/intro';
import type { GameApi } from '../api';
import { drawOutfit } from '../world/sprites';
import { type EnterEvent, WORLD_EVENTS } from '../world/events';
import { openIntro } from './IntroOverlay';

/** Tilde, dressed from the drip layers like everyone else: grey bun, glasses, a green sweater, boots. */
const TILDE: Outfit = {
  skin: 'porcelain',
  hair: 'bun',
  hairColour: 'grey',
  face: 'none',
  top: 'green-build-sweater',
  bottom: 'skirt-slate',
  shoes: 'boots-bark',
  accessory: 'glasses-ink',
};
const TILDE_KEY = 'intro:tilde';

/** Tilde standing and facing you, 16 x 16, for the board's portrait (scaled up by CSS, pixelated). */
function portrait(game: Phaser.Game, api: GameApi): HTMLCanvasElement | null {
  const scene = game.scene.getScene('world') ?? game.scene.getScene('hud');
  if (!scene || !drawOutfit(scene, TILDE_KEY, TILDE, api.store.content.wardrobe)) return null;
  const sheet = (game.textures.get(TILDE_KEY) as Phaser.Textures.CanvasTexture).getCanvas();
  const out = document.createElement('canvas');
  out.width = 16;
  out.height = 16;
  // the stand frame facing down: column 1 of row 0
  out.getContext('2d')?.drawImage(sheet, 16, 0, 16, 16, 0, 0, 16, 16);
  return out;
}

let running = false;

/**
 * Tilde's board, the answers saved, and the wake-up lines. `replay`: from the menu, with the answers
 * given before, the player taken back to the bedroom; closing the board then changes nothing.
 */
export async function playIntro(game: Phaser.Game, api: GameApi, replay: boolean): Promise<void> {
  if (running) return;
  running = true;
  const release = api.hold();
  try {
    const answers: IntroAnswers | null = await openIntro({ t: api.t, prefill: api.store.game.profile, portrait: portrait(game, api), replay });
    if (!answers) return;
    api.store.answerIntro(answers, replay);
    if (replay) {
      const world = game.scene.getScene('world');
      if (world) world.scene.restart({ map: HOME_START.map, point: HOME_START.point });
    }
  } finally {
    release();
    running = false;
  }
  await api.showDialogue([{ text: 'intro.wake.1' }, { text: 'intro.wake.2' }]);
}

let talking = false;

/**
 * Downstairs after the questions: whoever waits there says it is time to start taking jobs; that ends the
 * intro. The world is held still from the arrival on (the fade in, then the talk), and nothing is said
 * when the player is no longer downstairs or Tilde's board is open (a replay).
 */
function morningTalk(api: GameApi, delay: number): void {
  if (talking || api.store.game.intro !== 'home') return;
  talking = true;
  const release = api.hold();
  setTimeout(() => {
    void (async () => {
      const who = householdOf(api.store.game);
      if (running || !who || api.store.game.intro !== 'home' || api.store.game.player.map !== DOWNSTAIRS) return;
      await api.talk(HOUSEHOLD_NPC[who]);
      api.store.finishIntro();
    })()
      .catch(() => undefined)
      .finally(() => {
        talking = false;
        release();
      });
  }, delay);
}

/**
 * Once, at start (src/main.ts): the morning talk on arriving downstairs, and the intro itself for a new
 * game. `ready` is called once the intro has the screen (main.ts held the world still until then).
 */
export function installIntro(game: Phaser.Game, api: GameApi, ready: () => void): void {
  game.events.on(WORLD_EVENTS.enter, (e: EnterEvent) => {
    // after the fade in, so the player sees the room and who is in it first
    if (e.map === DOWNSTAIRS) morningTalk(api, 450);
  });
  // a reload downstairs, between the questions and the talk, when the world was up before this module
  if (game.scene.isActive('world') && api.store.game.player.map === DOWNSTAIRS) morningTalk(api, 450);
  if (needsIntro(api.store.game, true)) {
    // once the world is up (its sheets loaded, so Tilde's portrait can be drawn from the drip layers)
    const start = (): void => {
      const going = playIntro(game, api, false);
      ready();
      void going.catch(() => undefined);
    };
    if (game.scene.isActive('world')) start();
    else game.events.once(WORLD_EVENTS.enter, () => game.events.once(Phaser.Core.Events.POST_STEP, start));
  } else ready();
}

/** The menu's "Replay the intro". */
export function replayIntro(game: Phaser.Game, api: GameApi): Promise<void> {
  return playIntro(game, api, true);
}
