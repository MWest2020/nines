// The secret stripper for mentor hints (docs/plans/claude-hints.md, section 5): before a line of the
// terminal leaves the device, anything that looks like a password, key, token or e-mail address
// becomes [redacted]. The client runs it on the lines it sends; the Worker (worker/hints) runs it
// again on what it receives, so a client that skips it still sends nothing of the kind onwards.
//
// Pure and over-eager on purpose: a hint about the wrong line is cheap, a leaked secret is not. Game
// passwords and CTF flags are removed too; a mentor should not repeat them anyway.

export const REDACTED = '[redacted]';

/** The patterns, in the order they run: a whole block first, then values, then shapes. */
const PATTERNS: readonly RegExp[] = [
  // a PEM block on one line (a key pasted into the terminal), and the lines of one split over many
  /-----BEGIN [A-Z0-9 ]+-----[\s\S]*?(-----END [A-Z0-9 ]+-----|$)/g,
  /-----END [A-Z0-9 ]+-----/g,
  // URL userinfo: scheme://user:password@host
  /(?<=[a-z][a-z0-9+.-]*:\/\/)[^\s/@:]+:[^\s/@]+(?=@)/gi,
  // Authorization headers and bearer tokens
  /(?<=\bauthorization\s*[:=]\s*)(?:(?:bearer|basic|token)\s+)?\S+/gi,
  /(?<=\bbearer\s+)[A-Za-z0-9._~+/=-]+/gi,
  // key=value and key: value, for the words that name a secret (also DB_PASSWORD=, --password=)
  /(?<=\b[A-Za-z0-9_-]*(?:password|passwd|passphrase|pwd|secret|token|api[_-]?key|access[_-]?key|private[_-]?key)["']?\s*[:=]\s*["']?)[^\s"',;]+/gi,
  // JSON Web Tokens
  /\beyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}(?:\.[A-Za-z0-9_-]*)?/g,
  // known key shapes
  /\bsk-(?:ant-)?[A-Za-z0-9_-]{8,}/g,
  /\b(?:AKIA|ASIA)[A-Z0-9]{12,}\b/g,
  /\b(?:ghp|gho|ghs|ghu|ghr)_[A-Za-z0-9]{10,}\b/g,
  /\bgithub_pat_[A-Za-z0-9_]{10,}\b/g,
  /\bxox[abpr]-[A-Za-z0-9-]{8,}/g,
  /\bglpat-[A-Za-z0-9_-]{8,}/g,
  // e-mail addresses
  /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g,
  // CTF flags of the game and the usual shapes: flag{...}, NINES{...}
  /\b[A-Za-z][A-Za-z0-9_]{1,15}\{[^}\s]{1,200}\}/g,
];

/**
 * Any long run of base64, base64url or hex: keys, hashes, tokens without a known prefix. A run of 32
 * or more such characters with a digit and a letter in it, except a path: one with a slash counts only
 * when it mixes upper case, lower case and digits (base64), which a path like
 * /home/dev/billing-k8s/report-worker.yaml does not.
 */
const LONG_RUN = /[A-Za-z0-9+/_=-]{32,}/g;
function longRun(run: string): string {
  const digit = /[0-9]/.test(run);
  const lower = /[a-z]/.test(run);
  const upper = /[A-Z]/.test(run);
  if (!digit || !(lower || upper)) return run;
  if (run.includes('/') && !(lower && upper)) return run;
  return REDACTED;
}

/** One line with every secret-looking part replaced by [redacted]. */
export function redactLine(line: string): string {
  let out = line;
  for (const re of PATTERNS) out = out.replace(re, REDACTED);
  return out.replace(LONG_RUN, longRun);
}

/** Lines with secrets replaced. A PEM block over several lines is removed from BEGIN to END. */
export function redactLines(lines: readonly string[]): string[] {
  const out: string[] = [];
  let inPem = false;
  for (const line of lines) {
    if (inPem) {
      if (/-----END [A-Z0-9 ]+-----/.test(line)) inPem = false;
      out.push(REDACTED);
      continue;
    }
    if (/-----BEGIN [A-Z0-9 ]+-----/.test(line) && !/-----END [A-Z0-9 ]+-----/.test(line)) {
      inPem = true;
      out.push(REDACTED);
      continue;
    }
    out.push(redactLine(line));
  }
  return out;
}
