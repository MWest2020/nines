// Saving at once (src/game/autosave.ts; Mark, 1 Dec 2026: "we should save on exiting terminal"):
// the triggers that leave the screen, a terminal closing however it closes, and a battle's end.

import { afterEach, describe, expect, it, vi } from 'vitest';
import { installSaveTriggers, onSaveNow, saveNow } from '../../src/game/autosave';
import { memoryStorage, openSave } from '../../src/core/persist';
import { SAVE_KEY } from '../../src/core/save';
import { GameStore } from '../../src/game/store';
import { content, t } from '../helpers';

// The overlays are DOM; here only what they report matters. The terminal's host is captured, the
// battle resolves as the test says.
type Host = { complete(risk?: number): { kind: string } | null; closed(won: boolean): void };
const hosts: Host[] = [];
vi.mock('../../src/game/terminal/TerminalOverlay', () => ({
  openTerminal: (_quest: unknown, host: Host) => {
    hosts.push(host);
    return {};
  },
}));
type BattleOpts = { record: (o: 'won' | 'lost') => string[]; screen: unknown };
// runBattle resolves with the last screen; the open one stands in for it
let battleEnd: (opts: BattleOpts) => Promise<unknown> = async (opts) => opts.screen;
vi.mock('../../src/game/battle/BattleOverlay', () => ({ runBattle: (opts: BattleOpts) => battleEnd(opts) }));
vi.mock('../../src/game/world/sprites', () => ({ allNpcs: () => [], PLAYER_KEY: 'player', standFrame: () => 0 }));

// The game layer is DOM and Phaser code, outside the Node typecheck (tsconfig.node.json): imported by
// a path tsc does not follow, typed here by what the tests call (so the stand-in API below is not
// checked against GameApi: keep it to what wire.ts and open.ts use).
const WIRE = '../../src/game/terminal/wire';
const OPEN = '../../src/game/battle/open';
type Api = Record<string, unknown>;
const { openQuestTerminal } = (await import(/* @vite-ignore */ WIRE)) as { openQuestTerminal(api: Api, quest: unknown): Promise<void> };
const { openBattle } = (await import(/* @vite-ignore */ OPEN)) as { openBattle(game: unknown, api: Api, id: string): Promise<void> };

/** A store on memory storage and the parts of the game API the terminal and battles use. */
function game() {
  const storage = memoryStorage();
  const { game: g, slot } = openSave(storage, 'en', 7);
  const store = new GameStore(content(), g, slot);
  const save = vi.spyOn(store, 'save');
  const api = {
    store,
    t,
    hold: () => () => undefined,
    hintBoost: () => 0,
    hintOffer: () => null,
    askHint: () => null,
    startQuest: (id: string) => store.startQuest(id),
    completeQuest: (id: string) => {
      const r = store.completeQuest(id);
      return r.ok ? r.reward : null;
    },
    recordBattle: (id: string, outcome: 'won' | 'lost') => {
      const r = store.recordBattle(id, outcome);
      return r.ok ? r.reward : null;
    },
    applyTerminalEvents: () => ({ money: 0, karma: 0, agency: null }),
    showQuestDone: () => Promise.resolve(),
    showDialogue: () => Promise.resolve(),
  };
  return { storage, store, save, api };
}

class Target extends EventTarget {
  visibilityState = 'visible';
}

/** A Capacitor-style event: the data as properties of a plain Event (native-bridge.js createEvent). */
const appState = (isActive: boolean) => Object.assign(new Event('appStateChange'), { isActive });

afterEach(() => {
  hosts.length = 0;
  battleEnd = async (opts) => opts.screen;
});

describe('saving at once', () => {
  it('keeps every open machine first, then writes the save', () => {
    const order: string[] = [];
    const off = onSaveNow(() => order.push('machine'));
    expect(saveNow({ save: () => (order.push('save'), true) })).toBe(true);
    expect(order).toEqual(['machine', 'save']);
    off();
    saveNow({ save: () => (order.push('save'), true) });
    expect(order).toEqual(['machine', 'save', 'save']);
  });

  it('writes the save even when a machine cannot be kept', () => {
    const off = onSaveNow(() => {
      throw new Error('storage full');
    });
    let saved = 0;
    expect(saveNow({ save: () => (saved++, true) })).toBe(true);
    expect(saved).toBe(1);
    off();
  });

  it('says false when the save was not written (a newer save, storage refused)', () => {
    expect(saveNow({ save: () => false })).toBe(false);
  });
});

describe('the game leaving the screen', () => {
  it('saves when the page is hidden, not when it shows again', () => {
    const doc = new Target();
    const win = new EventTarget();
    let saved = 0;
    installSaveTriggers(() => saved++, { doc, win });
    doc.visibilityState = 'visible';
    doc.dispatchEvent(new Event('visibilitychange'));
    expect(saved).toBe(0);
    doc.visibilityState = 'hidden';
    doc.dispatchEvent(new Event('visibilitychange'));
    expect(saved).toBe(1);
  });

  it('saves on pagehide while the page shows (the tab closed, a reload)', () => {
    const doc = new Target();
    const win = new EventTarget();
    let saved = 0;
    installSaveTriggers(() => saved++, { doc, win });
    win.dispatchEvent(new Event('pagehide'));
    expect(saved).toBe(1);
  });

  it('does not save again when a tab that already hid is closed (another tab may be playing)', () => {
    const doc = new Target();
    const win = new EventTarget();
    let saved = 0;
    installSaveTriggers(() => saved++, { doc, win });
    doc.visibilityState = 'hidden';
    doc.dispatchEvent(new Event('visibilitychange'));
    win.dispatchEvent(new Event('pagehide'));
    expect(saved).toBe(1);
  });

  it("saves on the Android app's pause and when its app state turns inactive, not when it comes back", () => {
    const doc = new Target();
    const win = new EventTarget();
    let saved = 0;
    installSaveTriggers(() => saved++, { doc, win });
    doc.dispatchEvent(new Event('pause'));
    expect(saved).toBe(1);
    win.dispatchEvent(appState(false));
    expect(saved).toBe(2);
    win.dispatchEvent(appState(true));
    win.dispatchEvent(new Event('appStateChange'));
    expect(saved).toBe(2);
  });

  it('stops listening when uninstalled', () => {
    const doc = new Target();
    const win = new EventTarget();
    let saved = 0;
    const off = installSaveTriggers(() => saved++, { doc, win });
    off();
    doc.visibilityState = 'hidden';
    doc.dispatchEvent(new Event('visibilitychange'));
    doc.dispatchEvent(new Event('pause'));
    win.dispatchEvent(new Event('pagehide'));
    win.dispatchEvent(appState(false));
    expect(saved).toBe(0);
  });
});

describe('a terminal closing', () => {
  const quest = () => content().quests.find((q) => q.id === 'disk-full')!;

  // ✕, B and the back button (after "Leave? Your work is kept"), `exit` and a finished quest all end
  // in the overlay's close(), which keeps the machine and then tells its host: closed(). That every
  // path reaches close() in the real overlay is tests/e2e/rotate_smoke.py's part; here, the host.
  it('writes the save at once when the terminal tells it closed', async () => {
    const { storage, save, api } = game();
    const done = openQuestTerminal(api, quest());
    expect(hosts).toHaveLength(1);
    save.mockClear();
    storage.data.delete(SAVE_KEY);
    hosts[0]!.closed(false);
    await done;
    expect(save).toHaveBeenCalledTimes(1);
    expect(storage.data.get(SAVE_KEY)).toContain('"disk-full":"active"');
  });

  it('writes the save after a completed quest is closed, its reward in it', async () => {
    const { storage, save, api } = game();
    const done = openQuestTerminal(api, quest());
    const host = hosts[0]!;
    expect(host.complete(undefined)?.kind).toBe('paid');
    save.mockClear();
    storage.data.delete(SAVE_KEY);
    host.closed(true);
    await done;
    expect(save).toHaveBeenCalledTimes(1);
    expect(storage.data.get(SAVE_KEY)).toContain('"disk-full":"done"');
  });
});

describe("a battle's end", () => {
  const battle = () => content().quests.find((q) => q.id === 'rate-limiter-interview' && q.battle)!;

  for (const outcome of ['won', 'lost'] as const) {
    it(`writes the save at once when a battle ends ${outcome}`, async () => {
      const { save, api } = game();
      battleEnd = async (opts) => {
        opts.record(outcome);
        save.mockClear();
        return opts.screen;
      };
      await openBattle({} as never, api, battle().id);
      expect(save).toHaveBeenCalledTimes(1);
    });
  }

  it('writes the save even when the battle broke', async () => {
    const { save, api } = game();
    battleEnd = async () => {
      throw new Error('broken');
    };
    await expect(openBattle({} as never, api, battle().id)).rejects.toThrow('broken');
    expect(save).toHaveBeenCalledTimes(1);
  });
});
