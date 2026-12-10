// The answer check (docs/plans/claude-hints.md, section 6): the Worker reads every hint before the
// player does, and sends the static hint instead (a 204) when the answer breaks a rule. Over-strict on
// purpose: a refused good hint costs the player nothing, the static one is still there; a hint that
// prints the fix, a URL or someone's name would be the mentor failing at its one job.

const MAX_CHARS = 400;
const MAX_SENTENCES = 3;

/** Shell tools the quests use: followed by a flag, a path or a subcommand they make a command line. */
const TOOLS = 'sudo|systemctl|service|journalctl|kubectl|helm|docker|podman|apt|apt-get|apk|dnf|yum|rpm|git|rm|mv|cp|ln|chmod|chown|chgrp|kill|pkill|killall|truncate|echo|printf|cat|tac|tail|head|less|grep|egrep|zgrep|sed|awk|find|nano|vim|vi|edit|mkdir|rmdir|touch|dd|df|du|ls|cd|mount|umount|lsblk|ps|ss|netstat|ip|ping|dig|nslookup|curl|wget|openssl|ssh|scp|nginx|tofu|terraform|cloud|promtool|logcli|crontab|useradd|usermod|passwd|ufw|firewall-cmd|iptables|nft|mdadm|lvextend|resize2fs|tar|gzip|zcat|logrotate|ansible|ansible-playbook';

/** What makes an answer look like a command, a config line or code. */
const COMMAND_LIKE: readonly RegExp[] = [
  // a prompt or a comment at the start of a line
  /^\s*[$#>%]\s*\S/m,
  // a tool followed by a flag (journalctl -u), a path (rm /var/...), a home path, or a pipe
  new RegExp(`\\b(?:${TOOLS})\\s+(?:-{1,2}[A-Za-z]|[/~.][\\w./~-]|\\|)`, 'i'),
  // a tool followed by its subcommand (systemctl restart, kubectl apply, git commit, apt install)
  /\b(?:systemctl|service)\s+(?:start|stop|restart|reload|enable|disable|status|daemon-reload|mask|unmask|edit|cat|is-active)\b/i,
  /\b(?:kubectl|helm|docker|podman)\s+(?:apply|delete|edit|rollout|scale|set|patch|create|replace|exec|logs|describe|get|run|rm|restart|top|upgrade|install)\b/i,
  /\b(?:apt|apt-get|apk|dnf|yum)\s+(?:install|remove|purge|add|del|update|upgrade)\b/i,
  /\bgit\s+(?:commit|push|pull|revert|reset|checkout|switch|restore|add|rm|log|diff|show|stash|rebase|merge)\b/i,
  /\b(?:tofu|terraform)\s+(?:apply|plan|import|state|destroy|refresh)\b/i,
  /\bcloud\s+[a-z-]+\s+(?:set|set-acl|attach|detach|stop|start|delete|create)\b/i,
  // shell plumbing
  /\s(?:\|\||&&|>>?|2>&1)\s*\S/,
  /\$\(|\$\{|`[^`]*\s[^`]*`/,
  // a config line: KEY=value, an upper-case key with a value, a YAML key with a size or number
  /\b[A-Za-z_][A-Za-z0-9_]*=\S/,
  /\b[A-Z][A-Z0-9_]{2,}\s*:\s*\S/,
  /\b[a-z_]+:\s+\d+\s*(?:Mi|Gi|Ki|Ti|M|G|K|MB|GB|m)?\b/i,
  // code
  /```|~~~|<\/?[a-z][a-z0-9-]*[\s>]|[{};]\s*$/im,
];

/** A URL, a domain, an e-mail address. */
const LINKS: readonly RegExp[] = [
  /\b[a-z][a-z0-9+.-]*:\/\//i,
  /\bwww\./i,
  /[\w.+-]+@[\w-]+\.[\w.]+/,
  /\b[\w-]+\.(?:com|org|net|io|ai|dev|app|nl|be|de|uk|eu|co|me|ly|gg|xyz|info|biz)\b(?!-|\.\w)/i,
];

/** Names the mentor never says (Mark, 10 Dec 2026: no Claude or Anthropic branding in the game yet). */
const NAMES = /\b(?:anthropic|claude)\b/i;

export type CheckResult = { ok: true; hint: string } | { ok: false; why: string };

/** The cleaned answer when it passes every rule, else why it does not. */
export function checkHint(raw: string, level: number): CheckResult {
  // control characters out (the overlay renders text, never HTML, but a hint is plain words anyway)
  const text = raw.replace(/[\u0000-\u0008\u000B-\u001F\u007F-\u009F\u200B-\u200F\u2028-\u202E\u2066-\u2069]/g, '').trim();
  if (text === '') return { ok: false, why: 'empty' };
  if (text.length > MAX_CHARS) return { ok: false, why: 'too long' };
  if (NAMES.test(text)) return { ok: false, why: 'a name' };
  for (const re of LINKS) if (re.test(text)) return { ok: false, why: 'a link' };
  for (const re of COMMAND_LIKE) if (re.test(text)) return { ok: false, why: `looks like a command or code (${re.source.slice(0, 40)})` };
  if (/\[redacted\]/i.test(text)) return { ok: false, why: 'repeats a redaction' };
  const flat = text.replace(/\s+/g, ' ');
  const sentences = flat.split(/(?<=[.!?])\s+(?=\S)/).filter((s) => s.trim() !== '');
  if (sentences.length > MAX_SENTENCES) return { ok: false, why: 'too many sentences' };
  if (level <= 1 && !flat.trimEnd().endsWith('?')) return { ok: false, why: 'level 1 must be a question' };
  return { ok: true, hint: flat };
}
