// Challenge mode in the wiring (src/game/terminal/wire.ts, src/core/challenge.ts): a done quest's
// terminal keeps a won challenge's star in the save; the test route opens a challenge directly and
// keeps no star.

import { afterEach, describe, expect, it, vi } from 'vitest';
import { memoryStorage, openSave } from '../../src/core/persist';
import { GameStore } from '../../src/game/store';
import { content, t } from '../helpers';

type Host = { practice?: boolean; challenge?: boolean; recordStar?(): boolean; closed(won: boolean): void };
const hosts: Host[] = [];
vi.mock('../../src/game/terminal/TerminalOverlay', () => ({
  openTerminal: (_quest: unknown, host: Host) => {
    hosts.push(host);
    return {};
  },
}));
vi.mock('../../src/game/world/sprites', () => ({ allNpcs: () => [], PLAYER_KEY: 'player', standFrame: () => 0 }));

// DOM code outside the Node typecheck, as in tests/game/autosave.test.ts
const WIRE = '../../src/game/terminal/wire';
type Api = Record<string, unknown>;
const { openQuestTerminal } = (await import(/* @vite-ignore */ WIRE)) as { openQuestTerminal(api: Api, quest: unknown, rack?: string, opts?: { tester?: boolean; challenge?: boolean }): Promise<void> };

function game() {
  const { game: g, slot } = openSave(memoryStorage(), 'en', 7);
  const store = new GameStore(content(), { ...g, quests: { 'disk-full': 'done' } }, slot);
  const api = {
    store,
    t,
    hold: () => () => undefined,
    hintBoost: () => 0,
    hintOffer: () => null,
    askHint: () => null,
    startQuest: (id: string) => store.startQuest(id),
    completeQuest: () => null,
    applyTerminalEvents: () => ({ money: 0, karma: 0, agency: null }),
    showQuestDone: () => Promise.resolve(),
    showDialogue: () => Promise.resolve(),
  };
  return { store, api };
}
const quest = () => content().quests.find((q) => q.id === 'disk-full')!;

afterEach(() => {
  hosts.length = 0;
});

describe('challenge mode, wired', () => {
  it("a done quest's terminal is a practice run that keeps a won challenge's star once", async () => {
    const { store, api } = game();
    const done = openQuestTerminal(api, quest());
    const host = hosts[0]!;
    expect(host.practice).toBe(true);
    expect(host.challenge).toBeUndefined();
    expect(host.recordStar!()).toBe(true);
    expect(store.game.stars).toEqual(['disk-full']);
    expect(host.recordStar!()).toBe(false);
    expect(store.game.stars).toEqual(['disk-full']);
    host.closed(true);
    await done;
  });
  it('the test route opens the challenge directly and keeps no star', async () => {
    const { store, api } = game();
    const done = openQuestTerminal(api, quest(), undefined, { tester: true, challenge: true });
    const host = hosts[0]!;
    expect(host.challenge).toBe(true);
    expect(host.practice).toBe(true);
    expect(host.recordStar).toBeUndefined();
    host.closed(true);
    await done;
    expect(store.game.stars).toEqual([]);
  });
});
