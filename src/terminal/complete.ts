// Tab completion for the terminal's input line: the commands this machine has (installed
// packages included, src/sim/pkg.ts), a few subcommands, unit, deployment and package names, and
// paths in the simulated filesystem. Pure: it reads a SimState and
// returns the new line, so it behaves the same in the browser and in tests.
//
// Like bash: a unique match is completed (a directory gets "/", anything else a space); several
// matches are completed to their longest common prefix; when that adds nothing, the matches are
// returned for the overlay to list.

import type { PackageCatalog } from '../content/types';
import { own } from '../rules/own';
import { resolve } from '../sim/path';
import { EMPTY_CATALOG, isInstalled, shownName } from '../sim/pkg';
import { COMMANDS, commandAvailable } from '../sim/shell/commands';
import type { SimState } from '../sim/state';
import { isDir, listDir } from '../sim/vfs';

export interface Completion {
  line: string;
  cursor: number;
  /** the candidates to show when the line could not be completed further; empty otherwise */
  options: string[];
}

/** Subcommands the simulator knows, for the word after the command. */
const SUBCOMMANDS: Record<string, string[]> = {
  systemctl: ['restart', 'start', 'status'],
  git: ['add', 'commit', 'status'],
  kubectl: ['get', 'logs', 'rollout'],
  cloud: ['audit', 'bill', 'buckets', 'budgets', 'config', 'dbs', 'iam', 'projects', 'regions', 'sgs', 'sizes', 'subnets', 'vms', 'vpcs'],
  tofu: ['apply', 'destroy', 'fmt', 'import', 'init', 'output', 'plan', 'refresh', 'show', 'state', 'validate', 'version'],
  terraform: ['apply', 'destroy', 'fmt', 'import', 'init', 'output', 'plan', 'refresh', 'show', 'state', 'validate', 'version'],
  apt: ['autoremove', 'install', 'list', 'purge', 'remove', 'search', 'show', 'update', 'upgrade'],
  'apt-get': ['autoremove', 'install', 'purge', 'remove', 'update', 'upgrade'],
  apk: ['add', 'del', 'info', 'search', 'update', 'upgrade'],
  dnf: ['check-update', 'info', 'install', 'list', 'provides', 'remove', 'repolist', 'search', 'upgrade'],
  yum: ['check-update', 'info', 'install', 'list', 'provides', 'remove', 'repolist', 'search', 'upgrade'],
  // the observability tools (src/sim/shell/observe.ts, gcx.ts, amtool.ts)
  promtool: ['check', 'query', 'test'],
  logcli: ['instant-query', 'labels', 'query', 'series'],
  gcx: ['alert', 'config', 'dashboards', 'datasources', 'resources', 'version'],
  amtool: ['alert', 'check-config', 'config', 'silence'],
};

/** The verbs after a cloud noun, and which kind of resource names come after the verb. */
const CLOUD_VERBS: Record<string, { verbs: string[]; kind?: string }> = {
  buckets: { verbs: ['delete', 'describe', 'list', 'set-acl'], kind: 'bucket' },
  vms: { verbs: ['delete', 'describe', 'list', 'resize', 'start', 'stop'], kind: 'vm' },
  dbs: { verbs: ['delete', 'describe', 'list'], kind: 'db' },
  sgs: { verbs: ['allow', 'describe', 'list', 'revoke'], kind: 'sg' },
  iam: { verbs: ['attach', 'can', 'detach', 'policies', 'roles'] },
  budgets: { verbs: ['set', 'show'] },
  config: { verbs: ['get', 'set'] },
};

/** What an rc file may say that changes nothing here (src/sim/shell/rc.ts): never offered by Tab. */
const QUIET = new Set(['set', 'shopt', 'setopt', 'unsetopt', 'autoload', 'bindkey', 'zstyle', 'compinit', '.', '[']);
export const COMMAND_NAMES: readonly string[] = Object.keys(COMMANDS).filter((c) => !QUIET.has(c)).sort();

const commonPrefix = (words: readonly string[]): string => {
  if (words.length === 0) return '';
  let p = words[0]!;
  for (const w of words) while (!w.startsWith(p)) p = p.slice(0, -1);
  return p;
};

interface Candidate {
  /** what replaces the word being completed */
  text: string;
  /** appended when it is the only match: " " or "" (a directory's "/" is part of text) */
  end: string;
  /** shown in the list of options */
  label: string;
}

const words = (list: readonly string[], prefix: string): Candidate[] =>
  list.filter((w) => w.startsWith(prefix)).map((w) => ({ text: w, end: ' ', label: w }));

function pathCandidates(s: SimState, word: string): Candidate[] {
  if (word.startsWith('-')) return [];
  if (word === '~') return [{ text: '~/', end: '', label: '~/' }];
  const slash = word.lastIndexOf('/');
  const dirPart = slash >= 0 ? word.slice(0, slash + 1) : '';
  const base = word.slice(slash + 1);
  const dir = resolve(s.cwd, s.home, dirPart === '' ? '.' : dirPart);
  if (!isDir(s, dir)) return [];
  return listDir(s, dir)
    .filter((name) => name.startsWith(base) && (base.startsWith('.') || !name.startsWith('.')))
    .map((name) => {
      const abs = dir === '/' ? `/${name}` : `${dir}/${name}`;
      const d = isDir(s, abs);
      return { text: dirPart + name + (d ? '/' : ''), end: d ? '' : ' ', label: name + (d ? '/' : '') };
    });
}

function candidates(s: SimState, before: readonly string[], word: string, catalog: PackageCatalog): Candidate[] {
  const args = before[0] === 'sudo' ? before.slice(1) : before;
  if (args.length === 0) return words(COMMAND_NAMES.filter((c) => commandAvailable(catalog, s, c)), word);
  const cmd = args[0]!;
  // package names: what can be installed, or what is installed to remove
  const sub = args[1];
  if (args.length >= 2 && !word.startsWith('-')) {
    const all = Object.entries(catalog.packages).filter(([, p]) => p[s.pkg.distro] !== undefined);
    const names = (installed: boolean) => all.filter(([k]) => isInstalled(s, k) === installed).map(([k]) => shownName(catalog, s.pkg.distro, k)).sort();
    if ((cmd === 'apt' || cmd === 'apt-get') && (sub === 'install' || sub === 'show')) return words(sub === 'show' ? all.map(([k]) => k).sort() : names(false), word);
    if ((cmd === 'apt' || cmd === 'apt-get') && (sub === 'remove' || sub === 'purge')) return words(names(true), word);
    if (cmd === 'apk' && sub === 'add') return words(names(false), word);
    if (cmd === 'apk' && sub === 'del') return words(names(true), word);
    if ((cmd === 'dnf' || cmd === 'yum') && (sub === 'install' || sub === 'info')) return words(names(false), word);
    if ((cmd === 'dnf' || cmd === 'yum') && sub === 'remove') return words(names(true), word);
  }
  const subs = own(SUBCOMMANDS, cmd);
  if (subs && args.length === 1 && !word.startsWith('-') && commandAvailable(catalog, s, cmd)) return words(subs, word);
  const services = Object.keys(s.services).sort();
  const deployments = [...new Set(s.pods.map((p) => p.deployment))].sort();
  if (cmd === 'systemctl' && args.length === 2) return words(services, word);
  if (cmd === 'journalctl' && args[args.length - 1] === '-u') return words(services, word);
  if (cmd === 'kubectl' && args[1] === 'logs' && args.length === 2) {
    return words([...s.pods.map((p) => p.name).sort(), ...deployments.map((d) => `deployment/${d}`)], word);
  }
  if (cmd === 'kubectl' && args[1] === 'rollout') {
    if (args.length === 2) return words(['restart', 'status'], word);
    if (args.length === 3) return words(deployments.map((d) => `deployment/${d}`), word);
  }
  if (cmd === 'cloud' && s.cloud && !word.startsWith('-')) {
    const noun = own(CLOUD_VERBS, args[1] ?? '');
    if (noun && args.length === 2) return words(noun.verbs, word);
    if (noun?.kind && args.length === 3) return words(Object.values(s.cloud.resources).filter((r) => r.kind === noun.kind).map((r) => r.name).sort(), word);
    if (args[1] === 'iam' && (args[2] === 'roles' || args[2] === 'policies') && args.length === 3) return words(['describe', 'list', ...(args[2] === 'policies' ? ['create'] : [])], word);
    if (args[1] === 'iam' && args.length === 4 && args[3] === 'describe') return words(Object.values(s.cloud.resources).filter((r) => r.kind === (args[2] === 'roles' ? 'role' : 'policy')).map((r) => r.name).sort(), word);
  }
  if ((cmd === 'tofu' || cmd === 'terraform') && s.tofu) {
    if (args[1] === 'state' && args.length === 2) return words(['list', 'mv', 'rm', 'show'], word);
    if (args[1] === 'state' && (args[2] === 'show' || args[2] === 'rm' || args[2] === 'mv') && args.length === 3) return words(Object.keys(s.tofu.resources).sort(), word);
    if ((args[1] === 'plan' || args[1] === 'apply') && word.startsWith('-')) return words(['-auto-approve', '-destroy', '-refresh-only', '-refresh=false'].filter((f) => args[1] === 'apply' || f !== '-auto-approve'), word);
  }
  return pathCandidates(s, word);
}

/** Complete the word that ends at the cursor. `catalog`: the packages, so only installed commands are offered. */
export function complete(s: SimState, line: string, cursor: number, catalog: PackageCatalog = EMPTY_CATALOG): Completion {
  const none: Completion = { line, cursor, options: [] };
  const before = line.slice(0, cursor);
  const after = line.slice(cursor);
  // inside quotes, or right after a backslash: leave the line alone
  if ((before.match(/'/g) ?? []).length % 2 === 1 || (before.match(/"/g) ?? []).length % 2 === 1 || before.endsWith('\\')) return none;
  // the command being typed starts after the last |, ;, && or ||
  const segment = before.slice(Math.max(before.lastIndexOf('|'), before.lastIndexOf(';'), before.lastIndexOf('&')) + 1);
  const m = /(\S*)$/.exec(segment)!;
  const word = m[1]!;
  const prior = segment.slice(0, segment.length - word.length).trim().split(/\s+/).filter((w) => w !== '');
  const found = candidates(s, prior, word, catalog);
  if (found.length === 0) return none;
  const head = before.slice(0, before.length - word.length);
  if (found.length === 1) {
    const c = found[0]!;
    // no double space when the cursor already sits before one: step over it instead
    const skip = c.end === ' ' && after.startsWith(' ');
    const text = head + c.text + (skip ? '' : c.end);
    return { line: text + after, cursor: text.length + (skip ? 1 : 0), options: [] };
  }
  const prefix = commonPrefix(found.map((c) => c.text));
  if (prefix.length > word.length) {
    const text = head + prefix;
    return { line: text + after, cursor: text.length, options: [] };
  }
  return { line, cursor, options: found.map((c) => c.label) };
}
