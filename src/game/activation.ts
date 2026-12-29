// Counting a web code once per browser (release flag codeActivation; src/core/activation.ts says how): the
// device's random number and what it knows per code, in localStorage next to the save (never in it, so
// Transfer progress never carries them: a new browser is a new device), and the one request, loaded with
// import() only in a build with the flag (src/game/unlock-activate.ts). Never in the app.

import { afterAnswer, type ActivationState, countableCode, DEVICE_KEY, dropMessage, isDeviceId, parseStates, shouldAsk, STATES_KEY } from '../core/activation';
import { CODE_ACTIVATION } from '../core/flags';
import type { GameApi } from './api';
import { inApp } from './paygate';
import type { GameStore } from './store';

const storage = (): Storage | null => {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
};

/** This device's random number, made the first time a code is counted (a player without a code never has one). */
function deviceId(store: Storage): string | null {
  try {
    const have = store.getItem(DEVICE_KEY);
    if (isDeviceId(have)) return have;
    const bytes = new Uint8Array(16);
    globalThis.crypto.getRandomValues(bytes);
    const id = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    store.setItem(DEVICE_KEY, id);
    return store.getItem(DEVICE_KEY) === id ? id : null;
  } catch {
    return null; // no storage, or no randomness: nothing is sent
  }
}

let running = false;

/**
 * Count the code in the save on this device, if it should be (core/activation.ts shouldAsk): `entered` when
 * the player just typed or opened it, else at start. Only an explicit limit or revoked takes it out of the
 * save, with a toast. Does nothing in a build without the flag, in the app, or offline at start.
 */
async function check(store: GameStore, api: Pick<GameApi, 'toast'>, entered: boolean): Promise<void> {
  if (inApp() || running) return;
  const code = store.game.unlock;
  // only Nines' own code: a Bazibo code (release flag baziboCode) is checked offline only, never sent to our
  // issuer (no new request; core/activation.ts countableCode)
  const parsed = countableCode(code);
  if (code === null || parsed === null) return;
  const local = storage();
  if (local === null) return;
  const states = parseStates(local.getItem(STATES_KEY));
  const prev: ActivationState | undefined = states[parsed.id];
  if (!shouldAsk(prev, entered)) return;
  // "at a later start with a connection": offline, the one more try waits
  if (!entered && (globalThis as { navigator?: { onLine?: boolean } }).navigator?.onLine === false) return;
  const device = deviceId(local);
  if (device === null) return;
  running = true;
  try {
    // the chunk may not load (offline before the service worker has it, a redeploy): that is no answer too
    const answer = await import('./unlock-activate').then((m) => m.activate(code, device)).catch(() => 'none' as const);
    const next = afterAnswer(prev, answer);
    const now = parseStates(local.getItem(STATES_KEY));
    if (next === 'drop') {
      delete now[parsed.id];
      store.dropCode(code);
      api.toast(dropMessage(answer));
    } else now[parsed.id] = next;
    try {
      local.setItem(STATES_KEY, JSON.stringify(now));
    } catch {
      /* storage full or refused: asked again next time, which the server counts as the same device */
    }
  } finally {
    running = false;
  }
}

/** check() in a build with the flag; nothing at all (no request, no storage key, no module) without it. */
export const checkActivation: (store: GameStore, api: Pick<GameApi, 'toast'>, entered: boolean) => Promise<void> = CODE_ACTIVATION ? check : async () => undefined;
