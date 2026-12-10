// The one call to the Claude API (docs/plans/claude-hints.md, section 3): Claude Haiku 5.5 through the
// official SDK, 200 tokens at most, 5 seconds, no retries (a slow hint falls back to the static one).

import Anthropic from '@anthropic-ai/sdk';
import { MODEL } from './cost';
import type { Usage } from './limits';
import { messageParams, type HintRequest } from './prompt';
import type { PackQuest } from '../../../tools/hints/pack';

/** The SDK's client class, for the tests (they live outside this package's node_modules). */
export { Anthropic };

export const TIMEOUT_MS = 5_000;

export type ModelResult = { ok: true; text: string; usage: Usage } | { ok: false; why: 'timeout' | 'error'; usage: Usage | null };

/** What the handler calls; the tests pass a fake. */
export type CallModel = (r: HintRequest, q: PackQuest) => Promise<ModelResult>;

const usageOf = (u: Anthropic.Usage): Usage => ({
  input: u.input_tokens,
  cacheWrite: u.cache_creation_input_tokens ?? 0,
  cacheRead: u.cache_read_input_tokens ?? 0,
  output: u.output_tokens,
});

/** A CallModel over a client (the Worker's, or a fake with the same messages.create). */
export function modelCaller(client: Pick<Anthropic, 'messages'>): CallModel {
  return async (r, q) => {
    try {
      const msg = await client.messages.create(messageParams(r, q, MODEL), { timeout: TIMEOUT_MS, maxRetries: 0 });
      const text = msg.content.map((b) => (b.type === 'text' ? b.text : '')).join('');
      const usage = usageOf(msg.usage);
      // cut off at max_tokens: half a hint is no hint
      if (msg.stop_reason !== 'end_turn') return { ok: false, why: 'error', usage };
      return { ok: true, text, usage };
    } catch (e) {
      return { ok: false, why: e instanceof Anthropic.APIConnectionTimeoutError ? 'timeout' : 'error', usage: null };
    }
  };
}

/** The Worker's caller, with the key from its secret. */
export function anthropicCaller(apiKey: string): CallModel {
  return modelCaller(new Anthropic({ apiKey, timeout: TIMEOUT_MS, maxRetries: 0 }));
}
