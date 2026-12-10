// What a hint costs, from the API's `usage` (docs/plans/claude-hints.md, section 3). Claude Haiku 5.5
// prices for prompts up to 100,000 tokens, checked against the live pricing page on 10 Dec 2026, in
// dollars per million tokens, which is millionths of a dollar per token.

import type { Usage } from './limits';

export const MODEL = 'claude-haiku-5-5';

export const PRICE = {
  input: 0.1,
  cacheWrite5m: 0.125,
  cacheRead: 0.01,
  output: 0.5,
} as const;

/** The cost of one call in millionths of a dollar, rounded up. */
export function microDollars(u: Usage): number {
  return Math.ceil(u.input * PRICE.input + u.cacheWrite * PRICE.cacheWrite5m + u.cacheRead * PRICE.cacheRead + u.output * PRICE.output);
}
