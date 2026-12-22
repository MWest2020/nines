import Phaser from 'phaser';
import content from 'virtual:nines-content';
import { BATTLE_LINKS, NEW_GAME_INTRO, SAVE_SLOTS } from './core/flags';
import { defaultLocale } from './core/i18n';
import { needsIntro } from './core/intro';
import { openSave } from './core/persist';
import { BootScene } from './game/BootScene';
import { bridgeWorld } from './game/bridge';
import { browserStorage, newSeed } from './game/storage';
import { GameStore } from './game/store';
import { installTouchControls } from './game/touch/controls';
import { CANVAS } from './game/touch/layout';
import { registerOffline } from './game/offline';
import { getGameApi } from './game/api';
import { installBackButton } from './game/back';
import { installSaveTriggers, saveNow } from './game/autosave';
import { startPaygate } from './game/paygate';
import { setUpIosShell } from './game/native';
import type { HudScene } from './game/ui/HudScene';
import { installGameApi, UI_SCENES } from './game/ui/install';
import { WorldScene } from './game/WorldScene';
import { unknownCommands } from './sim/unknown';
import { battleRounds, openBattle, previewRound } from './game/battle/open';
import { openQuestTerminal } from './game/terminal/wire';

const debugOn = (): boolean => {
  try {
    return localStorage.getItem('nines.debug') === '1';
  } catch {
    return false;
  }
};

// The save is opened before Phaser starts: a newer version's save is detected here and never
// written over (src/core/persist.ts).
const locale = defaultLocale(navigator.languages ?? [navigator.language]);
// A preview build with the world map opens a fight straight from the address (?battle=hanneke; src/game/battlelink.ts,
// docs/how-to/preview.md), on a test save in memory that never touches the device's save. BATTLE_LINKS is a build-time
// constant: every other build (the website, the apps) carries none of it.
// Any failure here (the chunk not loading, a storage that throws) plays the ordinary game.
const linkModule = BATTLE_LINKS ? await import('./game/battlelink').catch(() => null) : null;
const link = linkModule ? await linkModule.readBattleLink(content, location.search, locale, newSeed()).catch(() => null) : null;
// The saved games (release flag saveSlots; src/core/slots.ts): three slots, the one save moved into slot 1 at the
// first start. A build-time constant: a build without the flag carries none of it. When the slots cannot be used
// in this run (storage full during the move, a chunk that does not load), the game opens nines.save as before.
const slotsModule = SAVE_SLOTS && !link ? await import('./game/saves/open').catch(() => null) : null;
const slotted = slotsModule ? slotsModule.openSaveSlots(browserStorage(), locale, newSeed()) : null;
const { game: opened, slot } = link ?? slotted ?? openSave(browserStorage(), locale, newSeed());
// The browser checks that play from Junior Village (tests/e2e) start a new game past the new-game intro:
// with localStorage nines.debug = 1 and nines.debug.intro = skip, like the switch above. No player sets
// these; every other new game sees the intro (release flag newGameIntro). tests/e2e/intro_smoke.py
// checks both.
const skipIntro = (): boolean => {
  try {
    return debugOn() && localStorage.getItem('nines.debug.intro') === 'skip';
  } catch {
    return false;
  }
};
const saved = NEW_GAME_INTRO && slot.status === 'new' && opened.intro === 'new' && skipIntro() ? { ...opened, intro: 'done' as const } : opened;
const store = new GameStore(content, saved, slot);

new Phaser.Game({
  type: Phaser.AUTO,
  parent: 'game',
  // the 240 x 160 view and the HUD band above it; src/game/touch/layout.ts sizes the parent
  width: CANVAS.width,
  height: CANVAS.height,
  pixelArt: true,
  backgroundColor: '#101820',
  // FIT fills #game exactly; src/game/touch/controls.ts gives #game a whole-number multiple of
  // the canvas where it fits. expandParent off: Phaser must not resize #game itself.
  scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH, expandParent: false },
  // Phaser's banner is a console.log only; no request is made.
  banner: false,
  audio: { noAudio: true },
  callbacks: {
    preBoot: (game) => {
      const api = installGameApi(game, store);
      bridgeWorld(game, api);
      // In `vite dev` only: the API on the console, for trying screens by hand.
      if (import.meta.env.DEV) (globalThis as { nines?: unknown }).nines = api;
      // The commands players typed that no machine has (src/sim/unknown.ts): a read-only list on
      // the console in `vite dev`, or with localStorage nines.debug = 1 (the smoke test sets it).
      // Never shown in the game, never sent anywhere.
      if (import.meta.env.DEV || debugOn()) (globalThis as { ninesUnknownCommands?: () => readonly string[] }).ninesUnknownCommands = unknownCommands;
      // The browser check that every choice is readable (tests/e2e/cards_smoke.py) opens each
      // battle round on its own; nothing is recorded or paid. The same switch as above.
      if (import.meta.env.DEV || debugOn()) {
        Object.assign(globalThis, {
          ninesBattleRounds: () => battleRounds(api),
          ninesPreviewRound: (quest: string, index: number) => previewRound(game, api, quest, index),
          // who stands on the map the player is on (the household downstairs, the neighbours: tests/e2e/intro_smoke.py)
          ninesNpcs: () => (game.scene.getScene('world') as WorldScene | null)?.npcIds() ?? [],
          // the screens with their own buttons, for the check that none sits under A or B (tests/e2e/insets_smoke.py)
          // and that each can still be closed after the phone turns (tests/e2e/rotate_smoke.py)
          ninesOpen: (what: string, arg?: string) => {
            const quest = arg ? api.store.content.quests.find((q) => q.id === arg) : undefined;
            if (what === 'terminal' && quest?.scenario) return openQuestTerminal(api, quest);
            if (what === 'battle' && arg) return openBattle(game, api, arg);
            if (what === 'shop') return api.openShop(arg);
            if (what === 'wardrobe') return api.openWardrobe();
            if (what === 'badges') return api.openBadges();
            if (what === 'transfer') return api.openTransfer();
            // the saved games (release flag saveSlots; tests/e2e/saves_smoke.py); nothing in a build without them
            if (what === 'saves') return api.openSaves();
            if (what === 'doc') return api.openDoc(arg === 'privacy' ? 'privacy' : 'licenses');
            // the new-game intro again, as the menu's "Replay the intro" (only a build with the flag)
            if (what === 'intro' && NEW_GAME_INTRO) return import('./game/intro/intro').then((m) => m.replayIntro(game, api));
            return undefined;
          },
        });
      }
    },
    // The page layout (the canvas scaled by a whole number where it fits) and, on touch screens
    // or narrow windows, the on-screen controls (src/game/touch).
    postBoot: (game) => {
      installTouchControls(game, getGameApi(game), { toggleMenu: () => (game.scene.getScene('hud') as HudScene | null)?.toggleMenu() });
      // the Android app's back button (src/game/back.ts)
      installBackButton(game, getGameApi(game));
      // the iOS app: no form bar above the soft keyboard (src/game/native.ts)
      setUpIosShell();
      // the supporter gate (src/game/paygate.ts): with the gate off, only a code in the save is checked
      void startPaygate(store, getGameApi(game)).catch(() => undefined);
      // the fight from the address, once the world shows (a preview build only)
      if (BATTLE_LINKS && linkModule && link) linkModule.openLinkedBattle(game, link);
      // the new-game intro (release flag newGameIntro): only a build with the flag has this branch and the
      // module; the world waits for a new game's intro to take the screen
      if (NEW_GAME_INTRO) {
        const api = getGameApi(game);
        const ready = needsIntro(store.game, true) ? api.hold() : () => undefined;
        void import('./game/intro/intro').then((m) => m.installIntro(game, api, ready)).catch(() => ready());
      }
    },
  },
  // World scenes first; the UI scenes draw over them.
  scene: [BootScene, WorldScene, ...UI_SCENES],
});

// Once loaded, the game keeps working offline: a small service worker keeps the built files
// (src/offline/sw.js, docs/how-to/verify-offline.md).
registerOffline();

// Hiding or closing the page, or the Android app going to the background, saves at once, an open
// terminal's machine included (src/game/autosave.ts; ARCHITECTURE.md, Saves).
installSaveTriggers(() => saveNow(store));
