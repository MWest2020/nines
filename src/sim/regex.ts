// Patterns the player types (grep, rg, apt search, vim's / and :s) become JavaScript regular
// expressions. A pattern with a quantified group that itself repeats ("(a+)+", "(.*)*") can take
// exponential time on a short line, which would freeze the page. Those, and patterns longer than
// MAX_PATTERN characters, are refused; the caller answers as its tool does for a bad pattern.

export const MAX_PATTERN = 256;

const NESTED = /\((?:[^()\\]|\\.)*[*+}](?:[^()\\]|\\.)*\)[*+{?]/;
/** A repeated group with alternatives ("(x|x)*"): overlapping branches backtrack for ages too. */
const ALTERNATION = /\((?:[^()\\]|\\.)*\|(?:[^()\\]|\\.)*\)[*+{]/;

export function safeRegExp(source: string, flags = ''): RegExp | null {
  if (source.length > MAX_PATTERN || NESTED.test(source) || ALTERNATION.test(source)) return null;
  try {
    return new RegExp(source, flags);
  } catch {
    return null;
  }
}
