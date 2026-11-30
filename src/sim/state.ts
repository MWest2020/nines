// The state of one simulated machine. Plain JSON: no classes, Maps or Sets, so a session can
// be cloned with structuredClone, reset from its initial snapshot, and saved if we ever want to.

import type { PackageCatalog, PodStatus, ScenarioSpec } from '../content/types';
import { setOwn } from '../rules/own';
import { BASE_DIRS, baseFiles, baseLogins, type Login } from './base';
import { type CloudState, createCloud, createTerra, type TerraState } from './cloud';
import { manifestId, objectKey } from './manifest';
import { EMPTY_CATALOG, initialPackages, type PkgState } from './pkg';
import { FIXED_CLOCK, resolveSpec, type SimClock } from './time';
import { dirname, isUnder, normalize } from './path';
import { parseSize, utf8Length } from './size';

/** A file's `mtime` is epoch ms (src/sim/time.ts); without one it dates from the machine's boot. */
export type FsNode = { type: 'dir' } | { type: 'file'; size: number; content?: string; mtime?: number };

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
  log: { hash: string; msg: string; at: number }[];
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
  /** what the IaC tool manages (the `terra` command), or null */
  terra: TerraState | null;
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
  /** the player's real now when the terminal opened (src/sim/time.ts); the machine's clock is
   *  this plus 7 seconds per command */
  clock: SimClock;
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

export function writeFile(fs: Record<string, FsNode>, p: string, content: string, size?: number, mtime?: number): void {
  ensureDir(fs, dirname(p));
  fs[p] = mtime === undefined ? { type: 'file', size: size ?? utf8Length(content), content } : { type: 'file', size: size ?? utf8Length(content), content, mtime };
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
      fs[p] = { type: 'file', size, ...(content !== undefined ? { content } : {}), ...(mtime !== null ? { mtime } : {}) };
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
    git = { root, branch: spec.git.branch ?? 'main', head, index: { ...head }, commits: 0, log: [{ hash: gitHash(`${root}#import`), msg: 'Initial import', at: resolveSpec(clock, '-1d 06:00') ?? clock.now }] };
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
    generation: 0,
    cluster,
    rollouts: Object.fromEntries(Object.entries(spec.deployments ?? {}).map(([name, d]) => [name, { replicas: d.replicas ?? 1, revisions: [{ rs: podSuffix(`${name}#0`, 9), cause: '<none>' }] }])),
    kubeEdit: null,
    logins: baseLogins(spec, flags, clock),
    cloud,
    terra: spec.terra ? createTerra({ ...spec.terra, dir: normalize(spec.terra.dir) }, cloud) : null,
    killed: [],
    history: [],
    unknown: [],
    pkg: initialPackages(spec, catalog),
    vars: {},
    exported: [],
    lastExit: 0,
    rootShell: null,
    sudoOk: false,
    shell: 'bash',
    loginShell: 'bash',
    aliases: {},
    functions: {},
    shells: [],
    argv: [],
    clock,
  };
}
