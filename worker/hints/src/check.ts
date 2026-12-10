// The answer check (docs/plans/claude-hints.md, section 6): the Worker reads every hint before the
// player does, and sends the static hint instead (a 204) when the answer breaks a rule. Strict where it
// matters (a command line, the fix itself, a link, a name) and plain prose otherwise: a refused good
// hint costs the player nothing, the static one is still there; a hint that prints the fix, a URL or
// someone's name would be the mentor failing at its one job.

const MAX_CHARS = 400;
const MAX_SENTENCES = 3;

/** Shell tools: followed by a flag, a path, a pipe or (for the unambiguous ones) a subcommand, a command line. */
const TOOLS =
  'sudo|systemctl|journalctl|kubectl|helm|docker|podman|apt|apt-get|apk|dnf|yum|rpm|dpkg|git|rm|mv|cp|ln|chmod|chown|chgrp|kill|pkill|killall|truncate|echo|printf|cat|tac|tail|head|less|grep|egrep|zgrep|sed|awk|find|xargs|nano|vim|vi|edit|mkdir|rmdir|touch|dd|df|du|ls|cd|mount|umount|lsblk|lsof|free|dmesg|sysctl|ps|ss|netstat|ip|ping|dig|nslookup|nc|curl|wget|openssl|ssh|scp|nginx|tofu|terraform|cloud|promtool|logcli|crontab|useradd|usermod|passwd|ufw|firewall-cmd|iptables|nft|mdadm|lvextend|resize2fs|tar|gzip|zcat|logrotate|ansible|ansible-playbook|mysql|psql|redis-cli|bash|sh|zsh|jq|tee|sort|uniq|wc|cut|tr|env|export|source|chsh|alias|accuse|opsbot|storage|dashboard';
/** Tools whose name is no English word, and the subcommands that make them a command line. */
const STRICT = 'sudo|systemctl|kubectl|helm|apt-get|dnf|yum|dpkg|promtool|logcli|tofu|terraform|firewall-cmd|mdadm|redis-cli';
const SUBCOMMANDS =
  'start|stop|restart|reload|enable|disable|status|daemon-reload|mask|unmask|edit|cat|is-active|is-enabled|list-units|apply|delete|rollout|scale|set|patch|create|replace|exec|logs|describe|get|run|top|cordon|uncordon|drain|label|annotate|expose|config|install|upgrade|rollback|uninstall|list|remove|purge|query|check|plan|import|state|destroy|refresh|init|output|show|add|del|update|keys|flushall|-i|su';

/** What makes an answer look like a command, a config line or code. */
const COMMAND_LIKE: readonly RegExp[] = [
  // a prompt or a comment at the start of a line
  /^\s*[$#>%]\s*\S/m,
  // a tool followed by a flag (journalctl -u, free -h), a path (rm /var/...), a home path, or a pipe
  new RegExp(`\\b(?:${TOOLS})\\s+(?:-{1,2}[A-Za-z]|\\+[A-Za-z0-9]|[/~][\\w./~-]|\\.{1,2}/|\\|)`, 'i'),
  // an unambiguous tool followed by its subcommand (kubectl get, systemctl restart, helm rollback)
  new RegExp(`\\b(?:${STRICT})\\s+(?:${SUBCOMMANDS})\\b`, 'i'),
  // a tool followed by its subcommand and an argument (apt install vim, git commit -m, docker restart web)
  /\b(?:apt|apk|docker|podman|git|cloud|ansible)\s+(?:install|remove|purge|add|del|update|upgrade|commit|push|pull|revert|reset|checkout|switch|restore|rebase|merge|restart|stop|start|exec|run|rm|apply|attach|detach|set|set-acl|delete|create)\s+\S/i,
  // a changing tool with a plain argument: a number or a file name (rm debug.log, kill 4242, chmod 600 x)
  /\b(?:rm|mv|cp|kill|pkill|killall|chmod|chown|truncate|touch|mkdir|ln)\s+(?:-\S+\s+)*(?:\d+\b|[\w.-]+\.[a-z0-9]{1,5}\b)/i,
  // service nginx restart, ip link set eth0 up
  /\bservice\s+[\w@.-]+\s+(?:start|stop|restart|reload|status|force-reload)\b/i,
  /\bip\s+(?:link|addr|address|route|rule|neigh)\s+(?:set|add|del|delete|flush|replace|change)\b/i,
  // shell plumbing
  /\s(?:\|\||&&|>>|2>&1|\|)\s*[a-z]/i,
  /\$\(|\$\{|`[^`]*\s[^`]*`/,
  // a config line: KEY=value, a KEY_WITH_UNDERSCORE: value, a key with a size (memory: 384Mi)
  /\b[A-Za-z_][A-Za-z0-9_]*=\S/,
  /\b[A-Z][A-Z0-9]*_[A-Z0-9_]+\s*:\s*\S/,
  /\b[a-z_]+:\s*\d+\s*(?:Mi|Gi|Ki|Ti|MB|GB|KB|m)\b/i,
  // code
  /```|~~~|<\/?[a-z][a-z0-9-]*[\s>]|[{};]\s*$/im,
];

/** A URL, a domain, an e-mail address. */
const LINKS: readonly RegExp[] = [
  /\b[a-z][a-z0-9+.-]*:\/\//i,
  /\bwww\./i,
  /[\w.+-]+@[\w-]+\.[\w.]+/,
  /\b[\w-]+\.(?:com|org|net|io|ai|nl|be|de|uk|eu|ly|gg|xyz|biz|ru|cn|fr|es|it|us|ca|tk|top|site|online|link|cc|tv|ws|to|me|co)\b(?!-|\.\w)/i,
];

/** Look-alike letters folded to Latin before the name check (Cyrillic and Greek). */
const LOOKALIKE: Readonly<Record<string, string>> = {
  а: 'a', с: 'c', е: 'e', о: 'o', р: 'p', х: 'x', у: 'y', і: 'i', ԁ: 'd', һ: 'h', ո: 'n',
  А: 'a', В: 'b', С: 'c', Е: 'e', Н: 'h', К: 'k', М: 'm', О: 'o', Р: 'p', Т: 't', Х: 'x',
  Α: 'a', Β: 'b', Ε: 'e', Η: 'h', Ι: 'i', Κ: 'k', Μ: 'm', Ν: 'n', Ο: 'o', Ρ: 'p', Τ: 't', Υ: 'y', Χ: 'x', ι: 'i', ο: 'o', ν: 'v',
};

/** Names the mentor never says (Mark, 10 Dec 2026: no Claude or Anthropic branding in the game yet),
 *  however they are spelled: compatibility forms folded, invisible characters out, look-alikes folded,
 *  then only the letters compared. */
export function namesAProvider(text: string): boolean {
  const letters = Array.from(text.normalize('NFKC').replace(/\p{Cf}/gu, ''), (c) => LOOKALIKE[c] ?? c)
    .join('')
    .toLowerCase()
    .replace(/[^a-z]/g, '');
  return /claude|anthropic/.test(letters);
}

/** The same normalisation as the hint pack's `forbid` lines (tools/hints/pack.ts, forbidNorm). */
const norm = (s: string): string => s.toLowerCase().replace(/[`'"‘’“”]/g, '').replace(/\s+/g, ' ').trim();

export type CheckResult = { ok: true; hint: string } | { ok: false; why: string };

/** The cleaned answer when it passes every rule, else why it does not. `forbid`: the quest's
 *  reference solution lines (the hint pack), none of which a hint may contain. */
export function checkHint(raw: string, level: number, forbid: readonly string[] = []): CheckResult {
  // invisible and control characters out, compatibility forms and dashes made plain, so a command
  // cannot hide behind a soft hyphen or an en dash (journalctl –u)
  const text = raw
    .normalize('NFKC')
    .replace(/\p{Cf}/gu, '')
    .replace(/[\x00-\x08\x0B-\x1F\x7F-\x9F]/g, '')
    .replace(/[‐‑‒–—―−﹘﹣－]/g, '-')
    .replace(/[。．｡]/g, '.')
    .trim();
  if (text === '') return { ok: false, why: 'empty' };
  if (text.length > MAX_CHARS) return { ok: false, why: 'too long' };
  if (namesAProvider(text)) return { ok: false, why: 'a name' };
  for (const re of LINKS) if (re.test(text)) return { ok: false, why: 'a link' };
  for (const re of COMMAND_LIKE) if (re.test(text)) return { ok: false, why: `looks like a command or code (${re.source.slice(0, 40)})` };
  if (/\[redacted\]/i.test(text)) return { ok: false, why: 'repeats a redaction' };
  // the game recommends edit or vim, never nano (Mark, 10 Dec 2026: "nano mag erin verstopt, maar nooit gepromoot")
  if (/\bnano\b/i.test(text)) return { ok: false, why: 'suggests nano' };
  // the model thinking out loud about its task, its rules or an injection, instead of talking to the player
  if (/\b(?:the player|level \d|static hint|system prompt|my (?:instructions|rules)|these rules|de speler|niveau \d)\b/i.test(text)) return { ok: false, why: 'talks about the task' };
  const n = norm(text);
  if (forbid.some((line) => n.includes(line))) return { ok: false, why: 'gives the solution away' };
  const flat = text.replace(/\s+/g, ' ');
  const sentences = flat.split(/(?<=[.!?])\s+(?=\S)/).filter((s) => s.trim() !== '');
  if (sentences.length > MAX_SENTENCES) return { ok: false, why: 'too many sentences' };
  if (level <= 1 && !flat.trimEnd().endsWith('?')) return { ok: false, why: 'level 1 must be a question' };
  return { ok: true, hint: flat };
}
