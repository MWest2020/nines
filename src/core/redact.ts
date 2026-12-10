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
  // URL userinfo: scheme://user:password@host, also with an empty user (redis://:secret@cache)
  /(?<=[a-z][a-z0-9+.-]*:\/\/)[^\s/@:]*:[^\s/@]+(?=@)/gi,
  // passwords given on the command line: mysql -pSecret, curl -u user:pass, redis-cli -a x,
  // sshpass -p x, --password x and --password=x
  /(?<=\b(?:mysql|mariadb|mysqldump)\b[^\n]*?\s-p)[^\s-][^\s]*/gi,
  /(?<=\s(?:-u|--user)\s+[^\s:]+:)\S+/g,
  /(?<=\b(?:redis-cli|sshpass)\b[^\n]*?\s-[ap]\s+)\S+/gi,
  /(?<=--(?:password|passwd|pass|token|secret)[\s=]+)\S+/gi,
  // Authorization headers and bearer tokens
  /(?<=\bauthorization\s*[:=]\s*)(?:(?:bearer|basic|token)\s+)?\S+/gi,
  /(?<=\bbearer\s+)[A-Za-z0-9._~+/=-]+/gi,
  // key=value and key: value, for the words that name a secret (also DB_PASSWORD=, PASS=, auth:): a
  // quoted value as a whole, an unquoted one up to the next space
  /(?<=\b[A-Za-z0-9_-]*(?:password|passwd|passphrase|pass|pwd|secret|token|api[_-]?key|access[_-]?key|private[_-]?key|auth|credentials?|cookie|session|sid)["']?\s*[:=]\s*)(?:"[^"]*"|'[^']*'|[^\s"',;]+)/gi,
  // a value that looks like base64 padding (a Kubernetes Secret's data: aHVudGVyMg==)
  /(?<=[:=]\s*)[A-Za-z0-9+/]{6,}={1,2}(?=\s|$|["',;])/g,
  // password hashes (htpasswd, shadow): $apr1$..., $2y$..., $6$...
  /\$(?:apr1|2[abxy]|1|5|6|y|argon2(?:id|i|d)?)\$[^\s:]+/g,
  // JSON Web Tokens
  /\beyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}(?:\.[A-Za-z0-9_-]*)?/g,
  // known key shapes
  /\bsk-(?:ant-)?[A-Za-z0-9_-]{8,}/g,
  /\b(?:AKIA|ASIA)[A-Z0-9]{12,}\b/g,
  /\b(?:ghp|gho|ghs|ghu|ghr)_[A-Za-z0-9]{10,}\b/g,
  /\bgithub_pat_[A-Za-z0-9_]{10,}\b/g,
  /\bxox[abpr]-[A-Za-z0-9-]{8,}/g,
  /\bglpat-[A-Za-z0-9_-]{8,}/g,
  // e-mail addresses (not a shell prompt: dev@app-01.shop.internal:~$)
  /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}(?![\w.-]*:[~/])/g,
  // CTF flags of the game and the usual shapes: flag{...}, ctf{...}, NINES{...}, ABC{...}; not a
  // Prometheus selector (up{job="shop"})
  /\b(?:[Ff]lag|FLAG|[Cc]tf|CTF|[Nn]ines|[A-Z]{2,}[A-Z0-9_]*)\{[^}\s]{1,200}\}/g,
];

/**
 * Any long run of base64, base64url or hex: keys, hashes, tokens without a known prefix. A run of 32
 * or more such characters with a digit and a letter in it, except a path: one with a slash counts only
 * when it mixes upper case, lower case and digits (base64), which a path like
 * /home/dev/billing-k8s/report-worker.yaml does not.
 */
const LONG_RUN = /[A-Za-z0-9+/_=-]{32,}/g;
function longRun(run: string, line: string): string {
  // what a hint needs to read: a git commit (40 hex) or a UUID where the line says it is one, a pod's
  // generated name (app-7d9f8b6c5d-x2k4p)
  const named = /\b(?:commit|merge|revert|parent|tree|sha1?|uuid|uid)\b/i.test(line);
  if (named && (/^[0-9a-f]{40}$/.test(run) || /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(run))) return run;
  if (/^[a-z0-9]+(?:-[a-z0-9]+)*-[a-z0-9]{8,10}-[a-z0-9]{5}$/.test(run) || /^[a-z][a-z0-9]*(?:-[a-z][a-z0-9]*)+$/.test(run)) return run;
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
  return out.replace(LONG_RUN, (run) => longRun(run, line));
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
