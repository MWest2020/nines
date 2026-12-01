// The package manager (Mark, 28 Nov 2026: "niet alleen edit, maar ook vim kunnen installeren of
// packages installeren"). A machine is Debian-like (apt, apt-get, apt-cache, dpkg), Alpine-like
// (apk) or enterprise-Linux-like (dnf, yum, rpm; Mark, 30 Nov 2026: "I would at least want a sudo
// dnf install vim to be possible"). The catalogue is data (content/packages.yaml); installing a package only records it in
// the machine's state, which makes the commands it provides available. Nothing is downloaded.
// Output imitates apt 2.6, apk 2.14 and dnf 4.14 closely enough that what the player learns transfers.
// Pure and deterministic, like the rest of the simulator.

import type { Distro, PackageBuild, PackageCatalog, ScenarioSpec } from '../content/types';
import { has, own, setOwn } from '../rules/own';
import type { SimState } from './state';
import { mountFor, mountUsed } from './vfs';

export interface PkgState {
  distro: Distro;
  /** catalogue name -> installed version */
  installed: Record<string, string>;
  /** dependencies installed along with a package: dependency name -> the packages that pulled it in */
  auto: Record<string, string[]>;
  /** apt update / apk update ran in this session */
  updated: boolean;
}

/** No catalogue: no package manager, and every command of the simulator is there. */
export const EMPTY_CATALOG: PackageCatalog = {
  schema: 1,
  distros: {
    debian: { pretty: 'Nines Linux', codename: 'bookworm', mirror: '', base: [] },
    alpine: { pretty: 'Nines Alpine', codename: 'v3.20', mirror: '', base: [] },
    rhel: { pretty: 'Nines Enterprise Linux', codename: '9.4', mirror: '', base: [] },
  },
  packages: {},
};

/** Commands that belong to one distro's package manager. */
const DEBIAN_ONLY = new Set(['apt', 'apt-get', 'apt-cache', 'dpkg']);
const ALPINE_ONLY = new Set(['apk']);
const RHEL_ONLY = new Set(['dnf', 'yum', 'rpm']);
/** Commands that exist only where a package of this distro brings them (no package on this distro
 *  provides firewall-cmd on a Debian-like machine, so it has none). */
const ONLY_PACKAGED = new Set([...DEBIAN_ONLY, ...ALPINE_ONLY, ...RHEL_ONLY, 'firewall-cmd', 'nmcli', 'getenforce', 'setenforce', 'getsebool', 'setsebool', 'sestatus', 'semanage', 'restorecon', 'ansible', 'ansible-playbook', 'ansible-inventory', 'ansible-doc']);

export const buildOf = (c: PackageCatalog, distro: Distro, name: string): PackageBuild | undefined => own(c.packages, name)?.[distro];

/** The name the player sees for a catalogue entry on this distro (procps is procps-ng on Alpine). */
export const shownName = (c: PackageCatalog, distro: Distro, name: string): string => buildOf(c, distro, name)?.name ?? name;

/** The catalogue key for what the player typed on this distro, if the distro has it: its name
 *  there, or a name it provides (dnf install vim is vim-enhanced). A name wins over a provide. */
export function resolvePackage(c: PackageCatalog, distro: Distro, typed: string): string | undefined {
  for (const [key, p] of Object.entries(c.packages)) {
    const b = p[distro];
    if (b && (b.name ?? key) === typed) return key;
  }
  for (const [key, p] of Object.entries(c.packages)) {
    if (p[distro]?.provides?.includes(typed)) return key;
  }
  return undefined;
}

/** The packages on this distro that provide a command, in catalogue order. */
export function providers(c: PackageCatalog, distro: Distro, cmd: string): string[] {
  return Object.entries(c.packages)
    .filter(([, p]) => p[distro] !== undefined && p.commands.includes(cmd))
    .map(([k]) => k);
}

/** The packages a fresh machine of this scenario has. */
export function initialPackages(spec: ScenarioSpec, c: PackageCatalog): PkgState {
  const distro: Distro = spec.distro ?? 'debian';
  const installed: Record<string, string> = {};
  const missing = new Set(spec.packages?.missing ?? []);
  for (const [key, p] of Object.entries(c.packages)) {
    const b = p[distro];
    if (b && p.essential) setOwn(installed, key, b.version);
  }
  for (const key of [...c.distros[distro].base, ...(spec.packages?.installed ?? [])]) {
    const b = buildOf(c, distro, key);
    if (b && !missing.has(key)) setOwn(installed, key, b.version);
  }
  return { distro, installed, auto: {}, updated: false };
}

export const isInstalled = (s: SimState, name: string): boolean => has(s.pkg.installed, name);

/**
 * A command this machine has: one no package on its distro provides is always there (the
 * simulator's own shell); otherwise one of its providers must be installed. apt and dpkg exist
 * only on Debian-like machines, apk only on Alpine-like ones.
 */
export function commandInstalled(c: PackageCatalog, s: SimState, cmd: string): boolean {
  if (c === EMPTY_CATALOG || Object.keys(c.packages).length === 0) return true;
  const d = s.pkg.distro;
  if (d !== 'debian' && DEBIAN_ONLY.has(cmd)) return false;
  if (d !== 'alpine' && ALPINE_ONLY.has(cmd)) return false;
  if (d !== 'rhel' && RHEL_ONLY.has(cmd)) return false;
  const from = providers(c, s.pkg.distro, cmd);
  if (from.length === 0) return !ONLY_PACKAGED.has(cmd);
  return from.some((p) => isInstalled(s, p));
}

/**
 * What the shell says for a command this machine lacks but could install, like Ubuntu's
 * command-not-found; null when no package provides it (the caller says "command not found").
 */
export function notFoundLines(c: PackageCatalog, s: SimState, cmd: string, root: boolean): string[] | null {
  const from = providers(c, s.pkg.distro, cmd);
  if (from.length === 0) return null;
  const pkg = shownName(c, s.pkg.distro, from[0]!);
  if (s.pkg.distro === 'alpine') return [`-ash: ${cmd}: not found`];
  if (s.pkg.distro === 'rhel') return [`-bash: ${cmd}: command not found`];
  return [`Command '${cmd}' not found, but can be installed with:`, `${root ? '' : 'sudo '}apt install ${pkg}`];
}

/** For Alpine and enterprise Linux: the shell says only "not found"; the game adds where to look. */
export function alpineHint(c: PackageCatalog, s: SimState, cmd: string): string | null {
  const d = s.pkg.distro;
  if (d === 'debian') return null;
  const from = providers(c, d, cmd);
  if (from.length === 0) return null;
  // dnf finds a package by what it provides, so the command's own name is what to type when it can
  const name = d === 'rhel' && resolvePackage(c, d, cmd) === from[0] ? cmd : shownName(c, d, from[0]!);
  return d === 'alpine' ? `apk add ${name}` : `sudo dnf install ${name}`;
}

// ------------------------------------------------------------------ installing and removing

export interface Plan {
  /** catalogue names to install, in order */
  install: string[];
  /** dependency names that come along, not already present */
  extra: string[];
  already: string[];
  unknown: string[];
}

export function planInstall(c: PackageCatalog, s: SimState, typed: string[]): Plan {
  const plan: Plan = { install: [], extra: [], already: [], unknown: [] };
  for (const t of typed) {
    const key = resolvePackage(c, s.pkg.distro, t);
    if (!key) plan.unknown.push(t);
    else if (isInstalled(s, key)) plan.already.push(key);
    else if (!plan.install.includes(key)) plan.install.push(key);
  }
  for (const key of plan.install) {
    for (const d of buildOf(c, s.pkg.distro, key)?.depends ?? []) {
      if (!has(s.pkg.auto, d) && !plan.extra.includes(d) && resolvePackage(c, s.pkg.distro, d) === undefined) plan.extra.push(d);
    }
  }
  return plan;
}

/** Installed size in bytes of what a plan adds. */
export function planBytes(c: PackageCatalog, s: SimState, keys: readonly string[]): number {
  return keys.reduce((sum, k) => sum + (buildOf(c, s.pkg.distro, k)?.size ?? 0) * 1024, 0);
}

/** Free bytes on the mount that holds a path. */
export function freeAt(s: SimState, path: string): number {
  const m = mountFor(s, path);
  return m.size - mountUsed(s, m);
}

/** Record a plan as installed; its bytes go on the mount that holds /usr. */
export function applyInstall(c: PackageCatalog, s: SimState, plan: Plan): void {
  for (const key of plan.install) {
    setOwn(s.pkg.installed, key, buildOf(c, s.pkg.distro, key)!.version);
    for (const d of buildOf(c, s.pkg.distro, key)?.depends ?? []) {
      if (resolvePackage(c, s.pkg.distro, d) !== undefined) continue;
      const owners = own(s.pkg.auto, d) ?? [];
      if (!owners.includes(key)) setOwn(s.pkg.auto, d, [...owners, key]);
    }
  }
  mountFor(s, '/usr').baseUsed += planBytes(c, s, plan.install);
  // a package that runs a service brings its unit, stopped and disabled, as a real install does
  for (const key of plan.install) {
    const svc = own(c.packages, key)?.service;
    if (svc && !has(s.services, svc.name)) setOwn(s.services, svc.name, { description: svc.description, state: 'inactive', enabled: false, logs: [] });
    for (const d of own(c.packages, key)?.dirs ?? []) {
      let cur = d;
      const missing: string[] = [];
      while (cur !== '/' && !s.fs[cur]) {
        missing.push(cur);
        cur = cur.slice(0, cur.lastIndexOf('/')) || '/';
      }
      for (const m of missing) s.fs[m] = { type: 'dir' };
    }
  }
}

/** Remove packages; returns the dependencies nothing needs any more (autoremove's list). */
export function applyRemove(c: PackageCatalog, s: SimState, keys: readonly string[]): string[] {
  const bytes = planBytes(c, s, keys);
  for (const key of keys) delete s.pkg.installed[key];
  const m = mountFor(s, '/usr');
  m.baseUsed = Math.max(0, m.baseUsed - bytes);
  return orphans(s);
}

/** Dependencies whose every owner has been removed. */
export const orphans = (s: SimState): string[] =>
  Object.entries(s.pkg.auto)
    .filter(([, owners]) => owners.every((o) => !isInstalled(s, o)))
    .map(([d]) => d)
    .sort();
