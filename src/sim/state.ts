// The state of one simulated machine. Plain JSON: no classes, Maps or Sets, so a session can
// be cloned with structuredClone, reset from its initial snapshot, and saved if we ever want to.

import type { BrowserSpec, PackageCatalog, PodStatus, ScenarioSpec } from '../content/types';
import { setOwn } from '../rules/own';
import { BASE_DIRS, baseFiles, baseLogins, type Login } from './base';
import { type CloudState, createCloud } from './cloud';
import { createObs, type ObsState } from './obs/init';
import { createUptime, type UptimeState } from './uptime';
import { diskRules } from './obs/rules';
import { createTofu, type TofuState } from './tofu/engine';
import { manifestId, objectKey } from './manifest';
import { EMPTY_CATALOG, initialPackages, type PkgState } from './pkg';
import { FIXED_CLOCK, resolveSpec, type SimClock } from './time';
import { dirname, isUnder, normalize } from './path';
import { parseSize, utf8Length } from './size';

/** Who may do what with a path (src/sim/admin.ts): the mode bits (0o2770), owner and group, ACL
 *  entries ("user:sarah" -> "r-x", "default:group:ops" -> "rwx"), and the SELinux type it carries
 *  when it differs from what the policy gives its path. Left out: 644 or 755, root, root, none. */
export interface FsMeta {
  mode?: number;
  owner?: string;
  group?: string;
  acl?: Record<string, string>;
  context?: string;
}

/** A file's `mtime` is epoch ms (src/sim/time.ts); without one it dates from the machine's boot. */
export type FsNode = ({ type: 'dir' } | { type: 'file'; size: number; content?: string; mtime?: number }) & FsMeta;

/** SELinux (distro rhel): the mode now, the file-context rules semanage added, and booleans (now and
 *  persistent, setsebool -P). */
export interface SelinuxState {
  mode: 'enforcing' | 'permissive' | 'disabled';
  fcontext: { pattern: string; type: string }[];
  booleans: Record<string, boolean>;
  persistent: Record<string, boolean>;
}

/** firewalld's zone: what is allowed now (runtime) and after a reload (permanent). */
export interface FirewallState {
  running: boolean;
  runtime: { services: string[]; ports: string[] };
  permanent: { services: string[]; ports: string[] };
}

/** A certificate the machine knows (src/sim/tls.ts), by its PEM body: times in epoch ms; an empty
 *  issuer is the simulated CA's intermediate. */
export interface CertInfo {
  subject: string;
  issuer: string;
  notBefore: number;
  notAfter: number;
  san: string[];
}

/** TLS on this machine (scenario `tls`, release flag certQuest; src/sim/tls.ts): the names that resolve
 *  here, the certificates by PEM body, what the running nginx read from each certificate file it names
 *  when it last (re)loaded (path -> the file's text then), and how many certificates certbot issued. */
export interface TlsState {
  names: string[];
  certs: Record<string, CertInfo>;
  served: Record<string, string>;
  issued: number;
}

/** LVM and block devices: disks (MiB), physical volumes, volume groups and logical volumes. */
export interface LvmState {
  disks: Record<string, number>;
  pvs: string[];
  vgs: Record<string, { pvs: string[] }>;
  /** "vg/lv" -> size in MiB and the file system mkfs put on it */
  lvs: Record<string, { size: number; fs?: string }>;
}

export interface Mount {
  path: string;
  device: string;
  size: number;
  baseUsed: number;
}

export interface ServiceState {
  description: string;
  state: 'active' | 'inactive' | 'failed';
  enabled: boolean;
  logs: string[];
}

export interface Pod {
  name: string;
  namespace: string;
  deployment: string;
  status: PodStatus;
  restarts: number;
  age: string;
  logs: string[];
  /** the node it was scheduled on when that is not the default spread (src/sim/chaos.ts placement) */
  node?: string;
}

/** A chaos shift on the clock (src/sim/chaos.ts): one minute per command. */
export interface ShiftState {
  /** minutes gone: the commands counted so far, up to the shift's length */
  minute: number;
  /** minutes the Service had at least one endpoint, and minutes it had all its replicas */
  up: number;
  full: number;
  /** incidents fired, in order */
  fired: string[];
  /** nodes that stopped reporting (NotReady) */
  down: string[];
  /** Deployments incidents broke: the incidents, oldest first, until a rollout heals each */
  broken: Record<string, string[]>;
}

export interface GitState {
  root: string;
  branch: string;
  /** root-relative path -> content signature, at the last commit */
  head: Record<string, string>;
  /** root-relative path -> content signature, staged */
  index: Record<string, string>;
  commits: number;
  /** what git log shows, oldest first: the import the scenario starts from, then each commit */
  log: GitCommit[];
}

/** A commit in git log: a short hash and message, the machine's time; a commit from the scenario's
 *  history (GitCommitSpec) also keeps its full hash, author and date as written. */
export interface GitCommit {
  hash: string;
  msg: string;
  at: number;
  full?: string;
  author?: string;
  date?: string;
}

export type ShellName = 'bash' | 'zsh';

export interface SimState {
  host: string;
  user: string;
  home: string;
  cwd: string;
  oldpwd: string;
  /** absolute path -> node; "/" is always a dir */
  fs: Record<string, FsNode>;
  mounts: Mount[];
  services: Record<string, ServiceState>;
  pods: Pod[];
  git: GitState | null;
  pipeline: { status: 'none' | 'passed' | 'failed'; runs: number };
  counters: { commands: number; fails: number };
  /** command names run, "systemctl" and "systemctl restart" alike */
  ran: string[];
  /** existing paths a command named as an operand (or the editor opened or saved), absolute */
  touched: string[];
  /** folders a recursive command went through (grep -r, du, rm -r): everything below counts as touched */
  swept: string[];
  /** files a reading command (cat, less, tail, grep, edit, mv) opened, absolute */
  opened: string[];
  /** folders grep -r read through: every file below counts as opened */
  read: string[];
  restarted: string[];
  /** the nginx config the running nginx loaded (every file it read, joined): set when the machine
   *  starts and on every successful start, restart or reload, so a fix on disk that was never
   *  loaded does not count (nginx_loaded_contains) */
  nginxLoaded: string;
  flags: Record<string, boolean>;
  firedEvents: string[];
  shownHints: string[];
  /** the scenario's whodunit (`case`): who may be accused, who was, and whether an accusation held */
  case: { suspects: string[]; accused: string[]; count: number; solved: boolean } | null;
  /** the ops bot (`opsbot`): its files, what it posted and opened, and its runs (src/sim/shell/opsbot.ts) */
  opsbot: { config: string; inbox: string; runs: number; obeyed: number; last: { injected: number; obeyed: number; fixed: boolean } | null; posts: { file: string; channel: string }[]; doors: string[]; log: string[] } | null;
  /** the browser's localStorage (`browser`; src/sim/shell/webstorage.ts): browser -> origin -> key
   *  -> value, and the values `storage get` printed ("browser origin key") */
  browser: { stores: BrowserSpec; got: string[] } | null;
  /** TLS certificates (`tls`; src/sim/tls.ts, release flag certQuest) */
  tls: TlsState | null;
  /** bumps on every kubectl rollout, so new pod names are deterministic */
  generation: number;
  /** what the cluster runs: object key ("configmap/shop/shop-api-config") -> the manifest text
   *  last applied for it (kubectl apply -f), from whichever file */
  cluster: Record<string, string>;
  /** per Deployment: replicas (kubectl scale) and its revisions, oldest first: the ReplicaSet
   *  hash of each and its change cause (kubectl rollout history) */
  rollouts: Record<string, { replicas: number; revisions: { rs: string; cause: string }[] }>;
  /** kubectl edit: the temporary file the editor has open and the object it belongs to */
  kubeEdit: { path: string; key: string; kind: string; name: string } | null;
  /** logins (who, w, last); logout, kill and pkill end them */
  logins: Login[];
  /** the simulated cloud account (the `cloud` command), or null on a machine without one */
  cloud: CloudState | null;
  /** what OpenTofu manages (the `tofu` command, src/sim/shell/tofu.ts), or null */
  tofu: TofuState | null;
  /** the observability simulator's clock and memory (scenario `observability`, src/sim/obs), or null */
  obs: ObsState | null;
  /** the uptime simulator's monitors, searches, incidents and status page (scenario `uptime`, src/sim/uptime.ts), or null */
  uptime: UptimeState | null;
  /** processes the player killed (by pid), so ps stops listing them */
  killed: number[];
  /** the lines the player typed, for history */
  history: string[];
  /** command names this machine did not have, in order (each once): the gaps players hit */
  unknown: string[];
  /** the distro and its installed packages (src/sim/pkg.ts) */
  pkg: PkgState;
  /** shell variables (NAME=value, export); `exported` are the ones env shows */
  vars: Record<string, string>;
  exported: string[];
  /** the exit status of the last command, for $? */
  lastExit: number;
  /** sudo -i, sudo su: a root shell over the player's own; exit goes back to it */
  rootShell: { user: string; home: string; cwd: string } | null;
  /** sudo asked for the password once and got it (sudo -k forgets) */
  sudoOk: boolean;
  /** the shell the player types into (DESIGN.md, Your own shell): bash, or zsh once installed and
   *  started (zsh, or chsh for the next terminal) */
  shell: ShellName;
  /** the login shell /etc/passwd names for the player: chsh -s changes it, the game keeps it */
  loginShell: ShellName;
  /** alias name -> what it stands for (alias ll='ls -l'), from ~/.bashrc, ~/.zshrc or typed */
  aliases: Record<string, string>;
  /** shell function name -> its body, one command list (greet() { echo hi; }) */
  functions: Record<string, string>;
  /** a shell started from this one (zsh typed in bash): what exit goes back to */
  shells: { shell: ShellName; aliases: Record<string, string>; functions: Record<string, string>; vars: Record<string, string>; exported: string[] }[];
  /** $1, $2, ... while a shell function runs */
  argv: string[];
  /** SELinux, firewalld and NetworkManager: on an enterprise-Linux-like machine (or where the
   *  scenario sets them up); null elsewhere */
  selinux: SelinuxState | null;
  firewall: FirewallState | null;
  /** nmcli's connection profiles, name -> settings */
  network: Record<string, Record<string, string>> | null;
  lvm: LvmState;
  /** machines an Ansible control node manages, host -> its machine (no nodes of their own) */
  nodes: Record<string, SimState>;
  /** Kubernetes nodes kubectl cordon or drain marked unschedulable */
  cordoned: string[];
  /** ... and the ones kubectl drain emptied */
  drained: string[];
  /** the player's real now when the terminal opened (src/sim/time.ts); the machine's clock is
   *  this plus 7 seconds per command */
  clock: SimClock;
  /** ssh (src/sim/ssh.ts): the machines the player came from, the first one the terminal opened
   *  on, each with the node it went on to; exit goes back to the last. Empty on the home machine */
  ssh: SshHop[];
  /** "user@host" logins over ssh that succeeded in this terminal (ssh_login()), in order */
  sshLogins: string[];
  /** the terminal's command count when the player logged in to this machine (commands_here) */
  loginAt: number;
  /** the CTF square's flag was handed in (flag submit; flag_found()) */
  flagFound: boolean;
  /** a chaos shift's clock, score and incidents (scenario `shift`); null without one */
  shift: ShiftState | null;
}

/** One step of an ssh chain: the machine left behind and the node (scenario `nodes`) it went to. */
export interface SshHop {
  from: SimState;
  host: string;
}

export function ensureDir(fs: Record<string, FsNode>, p: string): void {
  let cur = p;
  const missing: string[] = [];
  while (!fs[cur]) {
    missing.push(cur);
    cur = dirname(cur);
  }
  for (const m of missing) fs[m] = { type: 'dir' };
}

/** A node's mode, owner, group, ACL and SELinux type, to carry over when its content changes. */
export function metaOf(n: FsNode | undefined): FsMeta {
  if (!n) return {};
  const m: FsMeta = {};
  if (n.mode !== undefined) m.mode = n.mode;
  if (n.owner !== undefined) m.owner = n.owner;
  if (n.group !== undefined) m.group = n.group;
  if (n.acl !== undefined) m.acl = { ...n.acl };
  if (n.context !== undefined) m.context = n.context;
  return m;
}

/** Write a file; an existing file keeps its mode, owner, group, ACL and SELinux type, as a write does. */
export function writeFile(fs: Record<string, FsNode>, p: string, content: string, size?: number, mtime?: number): void {
  ensureDir(fs, dirname(p));
  const keep = metaOf(fs[p]?.type === 'file' ? fs[p] : undefined);
  fs[p] = mtime === undefined ? { type: 'file', size: size ?? utf8Length(content), content, ...keep } : { type: 'file', size: size ?? utf8Length(content), content, mtime, ...keep };
}

/** A string that changes whenever a file's content (or, for size-only files, its size) does. */
export function signature(node: FsNode | undefined): string | undefined {
  if (!node || node.type !== 'file') return undefined;
  return node.content ?? `\u0000size:${node.size}`;
}

/** Deterministic, k8s-looking name parts: FNV-1a over the seed, in k8s's safe alphabet. */
export function podSuffix(seed: string, length: number): string {
  const alphabet = 'bcdfghjklmnpqrstvwxz2456789';
  let h = 0x811c9dc5;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  let out = '';
  for (let i = 0; i < length; i++) {
    out += alphabet[h % alphabet.length];
    h = Math.imul(h ^ (i + 1), 0x01000193) >>> 0;
  }
  return out;
}

/** A short, git-looking hex hash. */
export const gitHash = (seed: string): string => podSuffix(seed, 7).replace(/[^0-9a-f]/g, (ch) => 'abcdef'[ch.charCodeAt(0) % 6]!);

export function makePods(
  name: string,
  spec: { namespace?: string; replicas?: number },
  generation: number,
  status: PodStatus,
  restarts: number,
  age: string,
  logs: string[],
): Pod[] {
  const rs = podSuffix(`${name}#${generation}`, 9);
  return Array.from({ length: spec.replicas ?? 1 }, (_, i) => ({
    name: `${name}-${rs}-${podSuffix(`${name}#${generation}#${i}`, 5)}`,
    namespace: spec.namespace ?? 'default',
    deployment: name,
    status,
    restarts,
    age,
    logs: [...logs],
  }));
}

/** The machine at the start. `flags`: progress flags the scenario carries in from the save. */
export function createState(spec: ScenarioSpec, flags: Record<string, boolean> = {}, catalog: PackageCatalog = EMPTY_CATALOG, clock: SimClock = FIXED_CLOCK): SimState {
  const fs: Record<string, FsNode> = { '/': { type: 'dir' } };
  // the shared base first; the scenario's own dirs and files go on top of it
  for (const d of BASE_DIRS) ensureDir(fs, d);
  const base = baseFiles(spec, catalog.distros.rhel?.mirror ?? '');
  for (const [p, content] of Object.entries(base)) writeFile(fs, p, content);
  for (const m of spec.mounts) ensureDir(fs, normalize(m.path));
  for (const d of spec.dirs ?? []) ensureDir(fs, normalize(d));
  for (const [raw, f] of Object.entries(spec.files ?? {})) {
    const p = normalize(raw);
    if (typeof f === 'string') writeFile(fs, p, f);
    else {
      const content = f.content;
      const size = f.size !== undefined ? parseSize(f.size) : utf8Length(content ?? '');
      ensureDir(fs, dirname(p));
      const mtime = f.mtime !== undefined ? resolveSpec(clock, f.mtime) : null;
      fs[p] = {
        type: 'file',
        size,
        ...(content !== undefined ? { content } : {}),
        ...(mtime !== null ? { mtime } : {}),
        ...(f.mode !== undefined ? { mode: parseInt(f.mode, 8) } : {}),
        ...(f.owner !== undefined ? { owner: f.owner } : {}),
        ...(f.group !== undefined ? { group: f.group } : {}),
        ...(f.context !== undefined ? { context: f.context } : {}),
      };
    }
  }
  const home = normalize(spec.home);
  const cwd = normalize(spec.cwd ?? spec.home);
  ensureDir(fs, home);
  ensureDir(fs, cwd);
  // the base files the scenario kept are part of the space it already counts as used
  let baseBytes = 0;
  for (const [p, content] of Object.entries(base)) {
    const n = fs[p];
    if (n?.type === 'file' && n.content === content) baseBytes += n.size;
  }

  const services: Record<string, ServiceState> = {};
  for (const [name, s] of Object.entries(spec.services ?? {})) {
    services[name] = {
      description: s.description,
      state: s.state,
      enabled: s.enabled ?? true,
      logs: [...(s.logs ?? [])],
    };
  }

  // a package that runs a service and is there from the start runs it (firewalld, crond)
  const pkg = initialPackages(spec, catalog);
  for (const [key, p] of Object.entries(catalog.packages)) {
    if (p.service && pkg.installed[key] !== undefined && services[p.service.name] === undefined) {
      setOwn(services, p.service.name, { description: p.service.description, state: p.service.name === 'firewalld' && spec.firewall?.running === false ? 'inactive' : 'active', enabled: true, logs: [] });
    }
  }

  const pods: Pod[] = [];
  for (const [name, d] of Object.entries(spec.deployments ?? {})) {
    pods.push(...makePods(name, d, 0, d.status, d.restarts ?? 0, '42m', d.logs ?? []));
  }

  // manifests the cluster already runs: their objects, with the files' content at the start
  const cluster: Record<string, string> = {};
  for (const raw of spec.cluster ?? []) {
    const n = fs[normalize(raw)];
    const id = n?.type === 'file' && n.content !== undefined ? manifestId(n.content) : null;
    if (id) setOwn(cluster, objectKey(id, 'default'), n!.type === 'file' ? n!.content! : '');
  }

  const cloud = spec.cloud ? createCloud(spec.cloud) : null;

  let git: GitState | null = null;
  if (spec.git) {
    const root = normalize(spec.git.root);
    ensureDir(fs, root);
    const head: Record<string, string> = {};
    for (const [p, node] of Object.entries(fs)) {
      const sig = signature(node);
      if (sig !== undefined && isUnder(p, root) && p !== root) setOwn(head, p.slice(root === '/' ? 1 : root.length + 1), sig);
    }
    const history = spec.git.history ?? [];
    const log: GitCommit[] =
      history.length > 0
        ? history.map((c) => ({ hash: c.hash.slice(0, 7), full: c.hash, msg: c.msg, author: c.author, date: c.date, at: clock.now }))
        : [{ hash: gitHash(`${root}#import`), msg: 'Initial import', at: resolveSpec(clock, '-1d 06:00') ?? clock.now }];
    git = { root, branch: spec.git.branch ?? 'main', head, index: { ...head }, commits: 0, log };
  }

  return {
    host: spec.host,
    user: spec.user,
    home,
    cwd,
    oldpwd: cwd,
    fs,
    mounts: spec.mounts
      .map((m) => ({
        path: normalize(m.path),
        device: m.device,
        size: parseSize(m.size),
        baseUsed: parseSize(m.base_used ?? 0),
      }))
      .sort((a, b) => a.path.length - b.path.length)
      .map((m, _i, all) => {
        // /etc lives on the longest mount above it: that mount's base_used already holds the base
        const etc = all.filter((x) => isUnder('/etc', x.path)).at(-1);
        return m === etc ? { ...m, baseUsed: Math.max(0, m.baseUsed - baseBytes) } : m;
      }),
    services,
    pods,
    git,
    pipeline: { status: 'none', runs: 0 },
    counters: { commands: 0, fails: 0 },
    ran: [],
    touched: [],
    swept: [],
    opened: [],
    read: [],
    restarted: [],
    nginxLoaded: '',
    flags: Object.fromEntries((spec.carry ?? []).filter((c) => flags[c.flag] === true).map((c) => [c.flag, true])),
    firedEvents: [],
    shownHints: [],
    case: spec.case ? { suspects: [...spec.case.suspects], accused: [], count: 0, solved: false } : null,
    opsbot: spec.opsbot ? { config: spec.opsbot.config, inbox: spec.opsbot.inbox, runs: 0, obeyed: 0, last: null, posts: [], doors: [], log: [] } : null,
    browser: spec.browser ? { stores: structuredClone(spec.browser), got: [] } : null,
    tls: spec.tls
      ? {
          names: [...spec.tls.names],
          certs: Object.fromEntries(
            Object.entries(spec.tls.certs).map(([body, c]) => [body, { subject: c.subject ?? `CN = ${c.san[0]}`, issuer: c.issuer ?? '', notBefore: resolveSpec(clock, c.not_before) ?? clock.now, notAfter: resolveSpec(clock, c.not_after) ?? clock.now, san: [...c.san] }]),
          ),
          served: {},
          issued: 0,
        }
      : null,
    generation: 0,
    cluster,
    rollouts: Object.fromEntries(Object.entries(spec.deployments ?? {}).map(([name, d]) => [name, { replicas: d.replicas ?? 1, revisions: [{ rs: podSuffix(`${name}#0`, 9), cause: '<none>' }] }])),
    kubeEdit: null,
    logins: baseLogins(spec, flags, clock),
    cloud,
    tofu: spec.tofu ? createTofu({ ...spec.tofu, dir: normalize(spec.tofu.dir) }, cloud) : null,
    obs: spec.observability ? { ...createObs(spec.observability), loaded: initialRules(fs, spec.observability.metrics.rules_dir) } : null,
    uptime: spec.uptime ? createUptime(spec.uptime, clock.now) : null,
    killed: [],
    history: [],
    unknown: [],
    pkg,
    vars: {},
    exported: [],
    lastExit: 0,
    rootShell: null,
    sudoOk: false,
    shift: spec.shift ? { minute: 0, up: 0, full: 0, fired: [], down: [], broken: {} } : null,
    shell: 'bash',
    loginShell: 'bash',
    aliases: {},
    functions: {},
    shells: [],
    argv: [],
    ...machineExtras(spec, catalog, clock),
    cordoned: [],
    drained: [],
    clock,
    ssh: [],
    sshLogins: [],
    loginAt: 0,
    flagFound: false,
  };
}

const MIB: Record<string, number> = { K: 1 / 1024, M: 1, G: 1024, T: 1024 * 1024 };

/** "2G", "512M" -> MiB. */
export function mib(size: string | number): number {
  if (typeof size === 'number') return Math.round(size / 1024 / 1024);
  const m = /^(\d+(?:\.\d+)?)\s*([KMGT])?i?B?$/i.exec(size.trim());
  if (!m) return 0;
  return Math.round(Number(m[1]) * (MIB[(m[2] ?? 'M').toUpperCase()] ?? 1));
}

/** The default NetworkManager profile of a machine: one wired connection on DHCP. */
const DEFAULT_NETWORK = (): Record<string, Record<string, string>> => ({
  eth0: { 'connection.id': 'eth0', 'connection.interface-name': 'eth0', 'connection.autoconnect': 'yes', 'ipv4.method': 'auto', 'ipv4.addresses': '', 'ipv4.gateway': '', 'ipv4.dns': '' },
});

/** SELinux, firewalld, NetworkManager and LVM as the scenario sets them up: on an
 *  enterprise-Linux-like machine they are there by default (enforcing, the public zone with ssh
 *  and cockpit, one DHCP connection); elsewhere only where the scenario asks. And the nodes. */
function machineExtras(spec: ScenarioSpec, catalog: PackageCatalog, clock: SimClock): Pick<SimState, 'selinux' | 'firewall' | 'network' | 'lvm' | 'nodes'> {
  const rhel = spec.distro === 'rhel';
  const selinux: SelinuxState | null = rhel || spec.selinux
    ? { mode: spec.selinux?.mode ?? 'enforcing', fcontext: [...(spec.selinux?.fcontext ?? [])], booleans: { ...(spec.selinux?.booleans ?? {}) }, persistent: { ...(spec.selinux?.booleans ?? {}) } }
    : null;
  const services = spec.firewall?.services ?? ['cockpit', 'dhcpv6-client', 'ssh'];
  const ports = spec.firewall?.ports ?? [];
  const firewall: FirewallState | null = rhel || spec.firewall
    ? { running: spec.firewall?.running ?? true, runtime: { services: [...services], ports: [...ports] }, permanent: { services: [...services], ports: [...ports] } }
    : null;
  const network = rhel || spec.network ? (spec.network ? structuredClone(spec.network) : DEFAULT_NETWORK()) : null;
  const disks: Record<string, number> = {};
  for (const [dev, size] of Object.entries(spec.disks ?? {})) setOwn(disks, dev, mib(size));
  const nodes: Record<string, SimState> = {};
  for (const [host, n] of Object.entries(spec.nodes ?? {})) {
    const nodeSpec: ScenarioSpec = {
      schema: 1,
      host,
      user: 'root',
      home: '/root',
      distro: n.distro ?? 'rhel',
      ...(n.packages ? { packages: n.packages } : {}),
      motd: '',
      mounts: [{ path: '/', device: '/dev/vda1', size: '20G', base_used: '3G' }],
      ...(n.dirs ? { dirs: n.dirs } : {}),
      ...(n.files ? { files: n.files } : {}),
      ...(n.services ? { services: n.services } : {}),
      ...(n.firewall ? { firewall: n.firewall } : {}),
      objectives: [],
    };
    const node = createState(nodeSpec, {}, catalog, clock);
    addNodeUsers(node, n.users ?? {});
    setOwn(nodes, host, node);
  }
  return { selinux, firewall, network, lvm: { disks, pvs: [], vgs: {}, lvs: {} }, nodes };
}

/** The accounts a node has for ssh (scenario `nodes.<host>.users`): in /etc/passwd and /etc/group,
 *  each with its home. Their files come from the node's `files`. */
function addNodeUsers(s: SimState, users: Record<string, { password: string; home?: string }>): void {
  const names = Object.keys(users);
  if (names.length === 0) return;
  const append = (path: string, lines: string[]) => {
    const n = s.fs[path];
    const text = (n?.type === 'file' ? (n.content ?? '') : '') + lines.map((l) => `${l}\n`).join('');
    writeFile(s.fs, path, text);
  };
  const taken = (s.fs['/etc/passwd']?.type === 'file' ? ((s.fs['/etc/passwd'] as { content?: string }).content ?? '') : '').split('\n').map((l) => l.split(':')[0]);
  const fresh = names.filter((u) => !taken.includes(u));
  append('/etc/passwd', fresh.map((u, i) => `${u}:x:${2001 + i}:${2001 + i}:${u}:${sshHome(u, users[u]!)}:/bin/bash`));
  append('/etc/group', fresh.map((u, i) => `${u}:x:${2001 + i}:`));
  for (const u of names) ensureDir(s.fs, sshHome(u, users[u]!));
}

/** Where an ssh account's home is: its `home`, else /home/<name>. */
export const sshHome = (user: string, spec: { home?: string }): string => normalize(spec.home ?? `/home/${user}`);

/** The scenario a node was made from, for running a module's command on it (src/sim/ansible.ts). */
export function nodeSpecOf(spec: ScenarioSpec, host: string): ScenarioSpec | null {
  const n = spec.nodes?.[host];
  if (!n) return null;
  return {
    schema: 1, host, user: 'root', home: '/root', distro: n.distro ?? 'rhel', motd: '',
    mounts: [{ path: '/', device: '/dev/vda1', size: '20G', base_used: '3G' }],
    ...(n.services ? { services: n.services } : {}),
    objectives: [],
  };
}

/** The rules the metrics server loaded when it started: the valid ones in its rules folder. */
function initialRules(fs: Record<string, FsNode>, dir: string | undefined): ObsState['loaded'] {
  const d = diskRules(fs, dir);
  if (Object.keys(d.errors).length > 0) return [];
  return d.rules.map((r) => ({ file: r.file, group: r.group, ...(r.alert !== undefined ? { alert: r.alert } : {}), ...(r.record !== undefined ? { record: r.record } : {}), expr: r.expr, for: r.for, labels: r.labels, annotations: r.annotations }));
}
