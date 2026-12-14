// What every command module shares: the command signature, its context, small result helpers,
// flag parsing with the real tool's error, path resolution and the fake clock. The usage lines
// for `help <cmd>` live here too, so every module adds its own commands' syntax in one place.

import type { Translate } from '../../core/i18n';
import type { PackageCatalog, ScenarioSpec } from '../../content/types';
import type { Compiled, Env } from '../../rules/expr';
import { own } from '../../rules/own';
import { resolve } from '../path';
import { formatHuman } from '../size';
import { expandTimes, formatTime, machineNow } from '../time';
import type { SimState } from '../state';
import { type FlagSpec, type Flags, parseFlags } from './parse';

/** Which editor a command opens: the friendly built-in one, or an emulation of the real tool. */
export type EditorMode = 'edit' | 'vim' | 'nano';

export interface Ui {
  pager?: true;
  clear?: true;
  close?: true;
  editor?: { path: string; content: string; mode?: EditorMode; isNew?: true };
  /** print the output line by line, as a slow tool does (apt install) */
  paced?: true;
}

export interface CmdResult {
  out: string[];
  exit: number;
  /** counts as a failed attempt for hints; defaults to exit !== 0 */
  fail?: boolean;
  ui?: Ui;
  /** a destructive command hit something vital: the session raises the outage event */
  outage?: true;
  /** the command asks a question (apt's "Do you want to continue? [Y/n]"): the session pauses
   *  and runs it again with `confirmed` once the player says yes */
  ask?: string;
  /** the question's default is no (dnf's "Is this ok [y/N]"): an empty answer refuses */
  askNo?: true;
  /** what the tool says when the answer is no ("Operation aborted."); apt's "Abort." by default */
  abort?: string;
  /** only this exact answer says yes (OpenTofu's "Only 'yes' will be accepted"); anything else is no */
  askExact?: string;
  /** read this file into the shell (source, .), or start a shell that reads its rc file (zsh,
   *  bash): the session runs it (session.ts sourceInto) */
  source?: { path: string; shell?: 'bash' | 'zsh' };
}

export interface Ctx {
  s: SimState;
  spec: ScenarioSpec;
  env: Env;
  t: Translate;
  serviceRules: Record<string, Compiled | undefined>;
  deploymentRules: Record<string, Compiled | undefined>;
  /** a chaos shift's incidents: the `until` that heals each broken Deployment (src/sim/chaos.ts) */
  shiftRules: Record<string, Compiled | undefined>;
  /** the whodunit's proven_when (src/sim/shell/case.ts); null without one */
  caseRule: Compiled | null;
  /** the package catalogue (content/packages.yaml); empty: no package manager */
  catalog: PackageCatalog;
  /** this command runs as root: the user is root, or sudo, or a root shell */
  root: boolean;
  /** the command may ask a question: it is a pipeline of one, without redirection */
  interactive: boolean;
  /** the player already said yes to this command's question */
  confirmed: boolean;
}

export type Command = (ctx: Ctx, args: string[], stdin: string[] | null) => CmdResult;

/** Paths whose recursive removal (or move) takes the whole machine down. */
export const VITAL_PATHS = new Set([
  '/', '/bin', '/boot', '/dev', '/etc', '/home', '/lib', '/lib64', '/opt', '/proc', '/root',
  '/sbin', '/srv', '/sys', '/usr', '/var',
]);

/** Syntax shown by `help <cmd>`. Syntax is code, not prose, so it is not translated. */
export const USAGE: Record<string, string> = {
  help: 'help [command]',
  ls: 'ls [-l] [-a] [-h] [-d] [-Z] [path...]',
  cd: 'cd [dir | - | ~]',
  pwd: 'pwd',
  cat: 'cat <file...>',
  less: 'less <file>',
  tail: 'tail [-n N | -n +N] <file...>',
  grep: 'grep [-i] [-v] [-n] [-c] [-q] [-r] [-F] <pattern> [file...]',
  df: 'df [-h] [path...]',
  du: 'du [-s] [-h] [-c] [path...]',
  rm: 'rm [-r] [-f] <path...>',
  mv: 'mv <source...> <destination>',
  edit: 'edit <file>',
  systemctl: 'systemctl status|restart|start|stop|reload|is-active|is-enabled|enable [--now]|disable [--now] <unit> | list-timers [--all]',
  journalctl: 'journalctl -u <unit> [-n N] [--since TIME] [--until TIME]',
  kubectl: 'kubectl get pods|deploy|svc|ep|cm|ns|events|rs|nodes|all [-n ns | -A] [-o wide|yaml|name] | describe pod|deploy|svc|cm|node [name] | logs <pod> | apply -f <file> | rollout restart|status|history|undo deployment/<name> | scale deployment/<name> --replicas=N | edit cm/<name> | delete pod <pod> | top pods|nodes | get pvc|secret|role|rolebinding|job|cronjob|netpol|ingress|sa | create namespace|configmap|secret generic|deployment <name> [--from-literal=k=v] [--image=img] [--dry-run=client] | cordon|uncordon|drain <node> [--ignore-daemonsets]',
  git: 'git status | add <path...> | commit -m "message" | log [--oneline] [--reverse] [-n N] | show [<commit>] | diff [--staged] | restore <path> | -C <dir> <command>',
  clear: 'clear',
  exit: 'exit',
  logout: 'logout',
  whoami: 'whoami',
  id: 'id [user]',
  who: 'who',
  w: 'w',
  last: 'last [user]',
  hostname: 'hostname [-I]',
  uname: 'uname [-a] [-r] [-n] [-m]',
  ps: 'ps [aux | -ef] [-u user]',
  kill: 'kill [-9 | -15 | -s SIGNAL] <pid...>',
  pkill: 'pkill [-9] [-u user] [-t tty] [pattern]',
  env: 'env',
  printenv: 'printenv [name...]',
  echo: 'echo [-n] [text...]',
  date: 'date',
  uptime: 'uptime',
  head: 'head [-n N] [file...]',
  wc: 'wc [-l] [-w] [-c] [file...]',
  awk: "awk [-F sep] [-v var=value] 'program' [file...]",
  accuse: 'accuse <name>',
  opsbot: 'opsbot run | log | status',
  storage: 'storage [keys | get <key> | set <key> <value> | remove <key> | clear] [--browser <name>] [--origin <origin>]',
  sort: 'sort [-r] [-n] [-h] [-u] [file...]',
  uniq: 'uniq [-c] [-d] [-u] [file]',
  find: 'find [path...] [-name pattern] [-iname pattern] [-type f|d] [-maxdepth N] [-size +N[ckMG]] [-user name] [-group name]',
  which: 'which <command...>',
  man: 'man <command>',
  history: 'history [N]',
  nginx: 'nginx -t | -T | -v | -s reload|stop|quit|reopen',
  cloud: 'cloud help | buckets|vms|dbs|sgs|vpcs|subnets|projects list | buckets set-acl <b> private|public-read | vms stop <vm> | sgs revoke <sg> --port <p> --from <cidr> | iam roles describe <r> | iam attach|detach <policy> --role <r> | iam can <role> <action> <resource> | bill | budgets set --monthly <euros> | audit [--project <p>]',
  tofu: 'tofu init | validate | plan [-refresh-only] [-destroy] [-out=FILE] | apply [-auto-approve] [-refresh-only] [FILE] | destroy | import ADDR ID | state list|show|rm|mv | fmt | output | show | version',
  nano: 'nano <file>',
  vim: 'vim <file>',
  cp: 'cp [-r] [-v] <source...> <destination>',
  touch: 'touch <file...>',
  mkdir: 'mkdir [-p] <dir...>',
  rmdir: 'rmdir <dir...>',
  tee: 'tee [-a] <file...>',
  cut: 'cut -d <char> -f <list> | -c <list> [file...]',
  tr: 'tr [-d] [-s] [-c] <set1> [set2]  (reads stdin)',
  sed: "sed [-n] [-E] [-i] [-e] 's/regex/replacement/[g]' | '/regex/d' | 'N,Mp' [file...]",
  export: 'export [NAME=value...]',
  unset: 'unset <NAME...>',
  true: 'true',
  false: 'false',
  apt: 'apt update | install [-y] <pkg...> | remove <pkg...> | search <text> | show <pkg> | list [--installed]',
  dpkg: 'dpkg -l [pattern] | -L <pkg> | -s <pkg>',
  apk: 'apk update | add <pkg...> | del <pkg...> | search <text> | info [-L] [pkg]',
  dnf: 'dnf install [-y] <pkg...> | remove [-y] <pkg...> | search <text> | info <pkg> | list [installed] | provides <cmd> | repolist | check-update | makecache',
  yum: 'yum install [-y] <pkg...> | remove [-y] <pkg...> | search <text> | info <pkg> | list [installed]',
  rpm: 'rpm -qa [pattern] | -q <pkg> | -qi <pkg> | -ql <pkg> | -qf <file>',
  useradd: 'useradd [-u UID] [-g GROUP] [-G GROUPS] [-s SHELL] [-d HOME] [-c COMMENT] [-M] <user>',
  usermod: 'usermod [-aG GROUPS] [-G GROUPS] [-s SHELL] [-u UID] [-g GROUP] [-c COMMENT] <user>',
  userdel: 'userdel [-r] <user>',
  groupadd: 'groupadd [-g GID] [-r] <group>',
  groupdel: 'groupdel <group>',
  passwd: 'passwd [--stdin] [-l|-u] [user]',
  groups: 'groups [user]',
  chmod: 'chmod [-R] <mode> <path...>',
  chown: 'chown [-R] <user>[:<group>] <path...>',
  chgrp: 'chgrp [-R] <group> <path...>',
  setfacl: 'setfacl [-R] [-d] -m u:<user>:rwx|g:<group>:rx | -x u:<user> | -b <path...>',
  getfacl: 'getfacl <path...>',
  getenforce: 'getenforce',
  setenforce: 'setenforce 1|0|Enforcing|Permissive',
  sestatus: 'sestatus',
  semanage: "semanage fcontext -a -t <type> '<path>(/.*)?' | fcontext -d '<pattern>' | fcontext -l [-C] | boolean -l",
  restorecon: 'restorecon [-R] [-v] <path...>',
  chcon: 'chcon [-R] -t <type> <path...>',
  getsebool: 'getsebool -a | <boolean...>',
  setsebool: 'setsebool [-P] <boolean> on|off',
  'firewall-cmd': 'firewall-cmd [--permanent] --add-service=<svc> | --add-port=<port>/tcp | --remove-service=<svc> | --list-all | --reload | --state',
  crontab: 'crontab [-u user] -l | -e | -r | <file>',
  at: 'at <time>   (the job from stdin: echo cmd | at now + 1 hour)',
  atq: 'atq',
  atrm: 'atrm <job...>',
  hostnamectl: 'hostnamectl [status] | set-hostname <name>',
  nmcli: 'nmcli connection show [name] | connection modify <name> <setting> <value>... | connection up|down <name> | device status | general hostname [name]',
  lsblk: 'lsblk',
  pvcreate: 'pvcreate <device...>',
  pvs: 'pvs',
  vgcreate: 'vgcreate <vg> <device...>',
  vgextend: 'vgextend <vg> <device...>',
  vgs: 'vgs',
  lvcreate: 'lvcreate -L <size> | -l <extents|N%FREE> -n <name> <vg>',
  lvextend: 'lvextend [-r] -L [+]<size> <device>',
  lvremove: 'lvremove <device>',
  lvs: 'lvs',
  mkfs: 'mkfs -t xfs|ext4 <device>',
  'mkfs.xfs': 'mkfs.xfs [-f] <device>',
  'mkfs.ext4': 'mkfs.ext4 <device>',
  blkid: 'blkid [device...]',
  mount: 'mount [-t type] <device> <dir> | mount -a | mount',
  umount: 'umount <dir|device>',
  findmnt: 'findmnt [dir]',
  tar: 'tar -c|-t|-x [-z|-j|-J] [-v] -f <archive> [-C dir] [path...]',
  gzip: 'gzip [-k] [-d] <file...>',
  gunzip: 'gunzip [-k] <file.gz...>',
  zcat: 'zcat <file.gz...>',
  ansible: "ansible <pattern> [-i inventory] [-m module] [-a 'args'] [-b] [--list-hosts]",
  'ansible-playbook': 'ansible-playbook [-i inventory] [-l subset] [-C] [--syntax-check] [-b] <playbook...>',
  'ansible-inventory': 'ansible-inventory [-i inventory] --list | --graph | --host <host>',
  'ansible-doc': 'ansible-doc -l | <module>',
  alias: "alias [name[='value'] ...]",
  unalias: 'unalias [-a] <name...>',
  type: 'type <name...>',
  source: 'source <file>',
  '.': '. <file>',
  chsh: 'chsh -s <shell> [user] | -l',
  zsh: 'zsh',
  bash: 'bash',
  test: 'test <expression>',
  '[': '[ <expression> ]',
  set: 'set [-o option]',
  shopt: 'shopt [-s|-u] <option>',
  setopt: 'setopt <option...>',
  unsetopt: 'unsetopt <option...>',
  autoload: 'autoload [-Uz] <function...>',
  bindkey: 'bindkey [-e|-v] [keys widget]',
  zstyle: 'zstyle <pattern> <style> <value...>',
  compinit: 'compinit',
  sudo: 'sudo [-k] [-l] [-i | -s] <command>',
  su: 'su [-] [user]',
  ssh: 'ssh [-p port] [-l user] [user@]host',
  base64: 'base64 [-d] [-w N] [file]',
  xxd: 'xxd [-p] [-r -p] [file]',
  flag: 'flag submit NINES{...}',
  tree: 'tree [-a] [-d] [-L N] [dir...]',
  jq: "jq [-r] [-c] '<filter>' [file]",
  curl: 'curl [-I] [-i] [-s] [-f] [-o file] <url>',
  wget: 'wget [-q] [-O file] <url>',
  ip: 'ip addr | route | link',
  ss: 'ss [-tlnp]',
  netstat: 'netstat [-tlnp]',
  ifconfig: 'ifconfig',
  route: 'route [-n]',
  htop: 'htop',
  ncdu: 'ncdu [dir]',
  rg: 'rg [-i] [-l] [-c] <pattern> [path...]',
  neofetch: 'neofetch',
  cowsay: 'cowsay <text>',
  sl: 'sl',
};

export const ok = (out: string[] = [], ui?: Ui): CmdResult => (ui ? { out, exit: 0, ui } : { out, exit: 0 });
export const fail = (out: string[], exit = 1): CmdResult => ({ out, exit, fail: true });

export function flags(ctx: Ctx, cmd: string, args: string[], spec: FlagSpec): { f: Flags; rest: string[] } | CmdResult {
  const r = parseFlags(args, spec);
  if (!r.ok) return fail([ctx.t('sh.bad_option', { cmd, opt: r.bad }), ctx.t('sh.usage', { usage: own(USAGE, cmd) ?? cmd })], 2);
  return { f: r.flags, rest: r.rest };
}
export const isResult = (x: unknown): x is CmdResult => typeof x === 'object' && x !== null && 'exit' in x;

export const abs = (ctx: Ctx, p: string): string => resolve(ctx.s.cwd, ctx.s.home, p);

export function lines(content: string | undefined): string[] {
  if (content === undefined || content === '') return [];
  return content.replace(/\n$/, '').split('\n');
}

/** The machine's clock now, in epoch ms: the player's now when the terminal opened, plus 7
 *  seconds per command, so output is deterministic for a given start (src/sim/time.ts). */
export const nowOf = (s: SimState): number => machineNow(s.clock, s.counters.commands);

/** The machine's time in a format (strftime subset), syslog's "Nov 28 14:03:07" by default. */
export const timeOf = (s: SimState, format?: string, epoch: number = nowOf(s)): string => formatTime(s.clock, epoch, format);

/** When a path last changed: its mtime, or the machine's boot for base files and folders. */
export function mtimeOf(s: SimState, p: string): number {
  const n = s.fs[p];
  return n?.type === 'file' && n.mtime !== undefined ? n.mtime : s.clock.now - BOOT_AGO;
}
/** The machine has been up 3 days, 12:53 when the terminal opens (base.ts UPTIME_MS). */
const BOOT_AGO = ((3 * 24 + 12) * 60 + 53) * 60_000;

/** A log line's timestamp now, as journald prints it. */
export const clock = (s: SimState): string => timeOf(s);

/** A line content wrote for later (logs_on_success): its @{now} and other times, as of now. */
export const stamp = (s: SimState, line: string): string => expandTimes(line, { ...s.clock, now: nowOf(s) });

export function fileLines(ctx: Ctx, cmd: string, arg: string): { lines: string[] } | { error: string } {
  const p = abs(ctx, arg);
  const n = ctx.s.fs[p];
  if (!n) return { error: ctx.t('sh.no_such', { cmd, path: arg }) };
  if (n.type === 'dir') return { error: ctx.t('sh.is_dir', { cmd, path: arg }) };
  if (n.content === undefined) return { lines: [ctx.t('sh.size_only', { path: arg, size: formatHuman(n.size) })] };
  return { lines: lines(n.content) };
}
