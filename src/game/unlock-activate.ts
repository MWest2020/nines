// The one request of the release flag codeActivation (AGENTS.md rule 3's scoped exception for issue #50):
// a POST of the code and this device's random number to our issuer. Loaded only with import(), from
// src/game/activation.ts, in a build with the flag; the CSP allows exactly this URL in such a build
// (vite.config.ts), and tests/guards.test.ts and tools/check-dist.mjs allow it only here. No cookies, no
// referrer; the issuer keeps a keyed hash of the device number and the date, never the code, never an IP.

import { type Answer, answerOf, TIMEOUT_MS } from '../core/activation';

const ENDPOINT = 'https://api.westerweel.work/nines/activate';

/** Ask the issuer once. Never throws: a network error or a time-out is no answer. */
export async function activate(code: string, device: string): Promise<Answer> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(ENDPOINT, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ code, device }),
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      signal: ctl.signal,
    });
    let body: unknown = null;
    try {
      body = await res.json();
    } catch {
      body = null;
    }
    return answerOf(res.status, body);
  } catch {
    return 'none';
  } finally {
    clearTimeout(timer);
  }
}
