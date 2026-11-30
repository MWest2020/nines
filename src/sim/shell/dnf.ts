// dnf and yum (the same tool: yum is dnf on an enterprise Linux), and rpm's queries, on an
// enterprise-Linux-like machine (DESIGN.md, RHEL-like machines). The catalogue and the bookkeeping
// are in ../pkg.ts, as for apt and apk; this file prints what dnf 4.14 and rpm 4.16 print, closely
// enough that what the player learns transfers. Installing and removing need root and ask "Is this
// ok [y/N]" (the default is no, as in dnf) unless -y is given. Nothing is downloaded.

import { has, own } from '../../rules/own';
import {
  applyInstall,
  applyRemove,
  buildOf,
  freeAt,
  isInstalled,
  planBytes,
  planInstall,
  resolvePackage,
  shownName,
} from '../pkg';
import { safeRegExp } from '../regex';
import type { PackageBuild } from '../../content/types';
import type { SimState } from '../state';
import { type CmdResult, type Command, type Ctx, nowOf, timeOf } from './util';

const D = 'rhel' as const;
const paced = (out: string[]): CmdResult => ({ out, exit: 0, ui: { paced: true } });
const err = (out: string[], exit = 1): CmdResult => ({ out, exit, fail: true });

const ROOT_ONLY = ['Error: This command has to be run with superuser privileges (under the root user on most systems).'];

/** "2:8.2.2637-20.el9_1" -> epoch "2", version "8.2.2637", release "20.el9_1". */
export function evr(full: string): { epoch: string; version: string; release: string } {
  const colon = full.indexOf(':');
  const epoch = colon >= 0 ? full.slice(0, colon) : '0';
  const rest = colon >= 0 ? full.slice(colon + 1) : full;
  const dash = rest.lastIndexOf('-');
  return { epoch, version: dash >= 0 ? rest.slice(0, dash) : rest, release: dash >= 0 ? rest.slice(dash + 1) : '1.el9' };
}

/** What rpm -q prints: name-version-release.arch, without the epoch. */
const nevra = (name: string, full: string): string => {
  const v = evr(full);
  return `${name}-${v.version}-${v.release}.x86_64`;
};

/** dnf's sizes: "1.8 M", "21 k" (binary units, as dnf prints them). */
function dnfSize(kb: number): string {
  if (kb >= 1024 * 1024) return `${(kb / 1024 / 1024).toFixed(1)} G`;
  if (kb >= 1024) return `${(kb / 1024).toFixed(1)} M`;
  return `${Math.max(1, Math.round(kb))} k`;
}
/** The download is about a third of what unpacks, as in apt (pkgcmds.ts). */
const rpmKb = (sizeKb: number): number => Math.max(1, Math.round(sizeKb / 3));
/** A dependency that is not in the catalogue: a stable version from its name. */
const depVersion = (name: string): string => `${1 + (name.length % 3)}.${(name.charCodeAt(0) * 7) % 20}-${1 + (name.length % 9)}.el9`;

/** A shell-style pattern (vim*, *-libs) as a bounded regex: runs of * collapse, so it cannot backtrack for ages. */
function globRe(p: string, whole: boolean): RegExp {
  const src = p.slice(0, 256).replace(/\*+/g, '*').replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.');
  return safeRegExp(`^${src}${whole ? '$' : ''}`) ?? /^$/;
}

/** A dependency that is not in the catalogue: a small, stable size from its name. */
const depKb = (name: string): number => 20 + ((name.length * 53) % 900);

const repoOf = (b: PackageBuild | undefined): string => b?.repo ?? 'baseos';

/** "Last metadata expiration check: 0:12:34 ago on Thu 26 Nov 2026 08:47:26 CET." */
function metadataLine(s: SimState): string {
  const ago = 754;
  return `Last metadata expiration check: 0:12:34 ago on ${timeOf(s, '%a %d %b %Y %H:%M:%S %Z', nowOf(s) - ago * 1000)}.`;
}

const RULE = '='.repeat(80);
const THIN = '-'.repeat(80);

/** A row of dnf's transaction table. */
function row(name: string, version: string, repo: string, kb: number): string {
  return ` ${name.padEnd(24)} ${'x86_64'.padEnd(10)} ${version.padEnd(28)} ${repo.padEnd(12)} ${dnfSize(kb).padStart(6)}`;
}

/** Version and size of a package or of a dependency that came with one. */
function versionOf(ctx: Ctx, name: string, owner?: string): { version: string; kb: number; repo: string } {
  const key = resolvePackage(ctx.catalog, D, name);
  if (key) {
    const b = buildOf(ctx.catalog, D, key)!;
    return { version: b.version, kb: rpmKb(b.size), repo: repoOf(b) };
  }
  const ob = owner ? buildOf(ctx.catalog, D, owner) : undefined;
  // a dependency the catalogue does not list: its owner's version when it is part of the same
  // source (vim-common with vim-enhanced), else a neutral version of its own (libevent is not tmux)
  const sameSource = owner !== undefined && ob !== undefined && (ob.name ?? owner).split('-')[0] === name.split('-')[0];
  return { version: sameSource ? ob!.version : depVersion(name), kb: depKb(name), repo: repoOf(ob) };
}

interface DnfArgs {
  sub: string | undefined;
  rest: string[];
  yes: boolean;
  assumeNo: boolean;
  quiet: boolean;
  bad?: string;
}

function dnfArgs(args: string[]): DnfArgs {
  const out: DnfArgs = { sub: undefined, rest: [], yes: false, assumeNo: false, quiet: false };
  const words: string[] = [];
  for (const a of args) {
    if (a === '-y' || a === '--assumeyes') out.yes = true;
    else if (a === '--assumeno') out.assumeNo = true;
    else if (a === '-q' || a === '--quiet') out.quiet = true;
    else if (a === '-C' || a === '--cacheonly' || a === '--refresh' || a === '--best' || a === '--nobest' || a === '--allowerasing' || a === '--installed' || a === '--available') words.push(a);
    else if (a.startsWith('-')) out.bad ??= a;
    else words.push(a);
  }
  const plain = words.filter((w) => !w.startsWith('-'));
  out.sub = plain[0];
  out.rest = [...words.filter((w) => w.startsWith('-')), ...plain.slice(1)];
  return out;
}

const operands = (a: DnfArgs): string[] => a.rest.filter((x) => !x.startsWith('-'));

function install(ctx: Ctx, a: DnfArgs): CmdResult {
  const c = ctx.catalog;
  const s = ctx.s;
  const names = operands(a);
  if (names.length === 0) return err([metadataLine(s), 'Error: No packages marked for install.'], 1);
  if (!ctx.root) return err(ROOT_ONLY, 1);
  const plan = planInstall(c, s, names);
  const out: string[] = [];
  if (!ctx.confirmed) {
    out.push(metadataLine(s));
    for (const k of plan.already) out.push(`Package ${nevra(shownName(c, D, k), own(s.pkg.installed, k)!)} is already installed.`);
    for (const u of plan.unknown) out.push(`No match for argument: ${u}`);
  }
  if (plan.unknown.length > 0) {
    out.push(`Error: Unable to find a match: ${plan.unknown.join(' ')}`);
    return err(out, 1);
  }
  if (plan.install.length === 0) {
    if (!ctx.confirmed) out.push('Dependencies resolved.', 'Nothing to do.', 'Complete!');
    return paced(out);
  }
  const owner = (d: string) => plan.install.find((k) => (buildOf(c, D, k)?.depends ?? []).includes(d));
  const shown = plan.install.map((k) => ({ name: shownName(c, D, k), ...versionOf(ctx, shownName(c, D, k)) }));
  const deps = plan.extra.map((d) => ({ name: d, ...versionOf(ctx, d, owner(d)) })).sort((x, y) => x.name.localeCompare(y.name));
  const all = [...shown, ...deps];
  const downloadKb = all.reduce((sum, p) => sum + p.kb, 0);
  const installedKb = plan.install.reduce((sum, k) => sum + (buildOf(c, D, k)?.size ?? 0), 0) + deps.reduce((sum, d) => sum + d.kb * 3, 0);
  if (!ctx.confirmed) {
    out.push('Dependencies resolved.', RULE, ` ${'Package'.padEnd(24)} ${'Arch'.padEnd(10)} ${'Version'.padEnd(28)} ${'Repository'.padEnd(12)} ${'Size'.padStart(6)}`, RULE, 'Installing:');
    for (const p of shown) out.push(row(p.name, p.version, p.repo, p.kb));
    if (deps.length > 0) {
      out.push('Installing dependencies:');
      for (const p of deps) out.push(row(p.name, p.version, p.repo, p.kb));
    }
    out.push('', 'Transaction Summary', RULE, `Install  ${all.length} Package${all.length === 1 ? '' : 's'}`, '', `Total download size: ${dnfSize(downloadKb)}`, `Installed size: ${dnfSize(installedKb)}`);
    if (freeAt(s, '/usr') < planBytes(c, s, plan.install)) return err([...out, 'Error: Transaction test error:', `  installing package ${shown[0]!.name} needs more space on the / filesystem`], 1);
    if (a.assumeNo) return err([...out, 'Operation aborted.'], 1);
    if (!a.yes) {
      if (!ctx.interactive) return err([...out, 'Is this ok [y/N]: Operation aborted.'], 1);
      return { out, exit: 0, ask: 'Is this ok [y/N]: ', askNo: true, abort: 'Operation aborted.', ui: { paced: true } };
    }
  }
  out.push('Downloading Packages:');
  all.forEach((p, i) => out.push(`(${i + 1}/${all.length}): ${nevra(p.name, p.version)}.rpm`.padEnd(58) + `${(dnfSize(p.kb * 4) + 'B/s').padStart(10)} | ${(dnfSize(p.kb) + 'B').padStart(7)}     00:00`));
  out.push(THIN, `${'Total'.padEnd(48)}${(dnfSize(downloadKb * 4) + 'B/s').padStart(10)} | ${(dnfSize(downloadKb) + 'B').padStart(7)}     00:00`);
  out.push('Running transaction check', 'Transaction check succeeded.', 'Running transaction test', 'Transaction test succeeded.', 'Running transaction');
  out.push(`  ${'Preparing'.padEnd(17)}:${''.padEnd(57)}1/1`);
  const order = [...deps, ...shown];
  order.forEach((p, i) => out.push(`  ${'Installing'.padEnd(17)}: ${nevra(p.name, p.version).replace(/\.x86_64$/, '').padEnd(55)} ${i + 1}/${order.length}`));
  if (plan.install.some((k) => shownName(c, D, k) === 'zsh')) out.push(`  ${'Running scriptlet'.padEnd(17)}: zsh-${evr(buildOf(c, D, 'zsh')!.version).version}`);
  order.forEach((p, i) => out.push(`  ${'Verifying'.padEnd(17)}: ${nevra(p.name, p.version).replace(/\.x86_64$/, '').padEnd(55)} ${i + 1}/${order.length}`));
  out.push('', 'Installed:', ...wrap(order.map((p) => nevra(p.name, p.version)).sort()), '', 'Complete!');
  applyInstall(c, s, plan);
  return paced(out);
}

/** Two or three package names per line, indented, as dnf's summary lists them. */
function wrap(names: readonly string[]): string[] {
  const out: string[] = [];
  let line = ' ';
  for (const n of names) {
    if (line.length + n.length + 3 > 80 && line.trim() !== '') {
      out.push(line.trimEnd());
      line = ' ';
    }
    line += ` ${n.padEnd(Math.max(n.length, 38))}`;
  }
  if (line.trim() !== '') out.push(line.trimEnd());
  return out;
}

function remove(ctx: Ctx, a: DnfArgs): CmdResult {
  const c = ctx.catalog;
  const s = ctx.s;
  const names = operands(a);
  if (names.length === 0) return err(['Error: No packages marked for removal.'], 1);
  if (!ctx.root) return err(ROOT_ONLY, 1);
  const keys: string[] = [];
  const out: string[] = [];
  for (const t of names) {
    const key = resolvePackage(c, D, t);
    if (!key || !isInstalled(s, key)) {
      if (!ctx.confirmed) out.push(`No match for argument: ${t}`);
      continue;
    }
    if (own(c.packages, key)?.essential) {
      return err([
        ...out,
        'Error: ',
        ` Problem: The operation would result in removing the following protected packages: ${shownName(c, D, key)}`,
        '(try to add \'--skip-broken\' to skip uninstallable packages)',
      ]);
    }
    keys.push(key);
  }
  if (keys.length === 0) {
    out.push('No packages marked for removal.', 'Dependencies resolved.', 'Nothing to do.', 'Complete!');
    return { out, exit: 0 };
  }
  // dnf removes the dependencies nothing needs any more along with the package (clean_requirements_on_remove)
  const gone = Object.entries(s.pkg.auto)
    .filter(([, owners]) => owners.every((o) => keys.includes(o) || !isInstalled(s, o)))
    .map(([d]) => d)
    .sort();
  const shown = keys.map((k) => ({ name: shownName(c, D, k), version: own(s.pkg.installed, k)!, repo: '@' + repoOf(buildOf(c, D, k)), kb: buildOf(c, D, k)?.size ?? 0 }));
  const deps = gone.map((d) => {
    const v = versionOf(ctx, d, keys.find((k) => (buildOf(c, D, k)?.depends ?? []).includes(d)));
    return { name: d, version: v.version, repo: '@' + v.repo, kb: v.kb * 3 };
  });
  const all = [...shown, ...deps];
  if (!ctx.confirmed) {
    out.push('Dependencies resolved.', RULE, ` ${'Package'.padEnd(24)} ${'Arch'.padEnd(10)} ${'Version'.padEnd(28)} ${'Repository'.padEnd(12)} ${'Size'.padStart(6)}`, RULE, 'Removing:');
    for (const p of shown) out.push(row(p.name, p.version, p.repo, p.kb));
    if (deps.length > 0) {
      out.push('Removing unused dependencies:');
      for (const p of deps) out.push(row(p.name, p.version, p.repo, p.kb));
    }
    out.push('', 'Transaction Summary', RULE, `Remove  ${all.length} Package${all.length === 1 ? '' : 's'}`, '', `Freed space: ${dnfSize(all.reduce((sum, p) => sum + p.kb, 0))}`);
    if (a.assumeNo) return err([...out, 'Operation aborted.'], 1);
    if (!a.yes) {
      if (!ctx.interactive) return err([...out, 'Is this ok [y/N]: Operation aborted.'], 1);
      return { out, exit: 0, ask: 'Is this ok [y/N]: ', askNo: true, abort: 'Operation aborted.' };
    }
  }
  out.push('Running transaction check', 'Transaction check succeeded.', 'Running transaction test', 'Transaction test succeeded.', 'Running transaction');
  out.push(`  ${'Preparing'.padEnd(17)}:${''.padEnd(57)}1/1`);
  all.forEach((p, i) => out.push(`  ${'Erasing'.padEnd(17)}: ${nevra(p.name, p.version).replace(/\.x86_64$/, '').padEnd(55)} ${i + 1}/${all.length}`));
  all.forEach((p, i) => out.push(`  ${'Verifying'.padEnd(17)}: ${nevra(p.name, p.version).replace(/\.x86_64$/, '').padEnd(55)} ${i + 1}/${all.length}`));
  out.push('', 'Removed:', ...wrap(all.map((p) => nevra(p.name, p.version)).sort()), '', 'Complete!');
  applyRemove(c, s, keys);
  for (const d of gone) delete s.pkg.auto[d];
  return paced(out);
}

/** dnf search: name matches first, then summary matches, as dnf groups them. */
function search(ctx: Ctx, a: DnfArgs): CmdResult {
  const c = ctx.catalog;
  const terms = operands(a);
  if (terms.length === 0) return err(['Error: Must give at least one search term'], 1);
  const res = terms.map((t) => safeRegExp(t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i')!);
  const byName: string[] = [];
  const bySummary: string[] = [];
  for (const [key, p] of Object.entries(c.packages).sort(([x], [y]) => shownName(c, D, x).localeCompare(shownName(c, D, y)))) {
    const b = p.rhel;
    if (!b) continue;
    const name = b.name ?? key;
    const line = `${name}.x86_64 : ${p.summary}`;
    if (res.every((re) => re.test(name))) byName.push(line);
    else if (res.every((re) => re.test(name) || re.test(p.summary))) bySummary.push(line);
  }
  const out = [metadataLine(ctx.s)];
  if (byName.length === 0 && bySummary.length === 0) return err([...out, `No matches found.`], 1);
  const head = (what: string) => {
    const title = ` ${what}: ${terms.join(', ')} `;
    const side = Math.max(2, Math.floor((80 - title.length) / 2));
    return `${'='.repeat(side)}${title}${'='.repeat(Math.max(2, 80 - side - title.length))}`;
  };
  if (byName.length > 0) out.push(head('Name Matched'), ...byName);
  if (bySummary.length > 0) out.push(head('Summary Matched'), ...bySummary);
  return { out, exit: 0 };
}

function info(ctx: Ctx, a: DnfArgs): CmdResult {
  const c = ctx.catalog;
  const s = ctx.s;
  const names = operands(a);
  const out: string[] = [metadataLine(s)];
  const installed: string[] = [];
  const available: string[] = [];
  const keys = names.length === 0 ? Object.keys(c.packages).filter((k) => c.packages[k]!.rhel) : names.map((t) => resolvePackage(c, D, t)).filter((k): k is string => k !== undefined);
  if (keys.length === 0) return err([...out, 'Error: No matching Packages to list'], 1);
  for (const key of keys) {
    const b = buildOf(c, D, key)!;
    const p = c.packages[key]!;
    const v = evr(own(s.pkg.installed, key) ?? b.version);
    const block = [
      `Name         : ${b.name ?? key}`,
      ...(v.epoch !== '0' ? [`Epoch        : ${v.epoch}`] : []),
      `Version      : ${v.version}`,
      `Release      : ${v.release}`,
      'Architecture : x86_64',
      `Size         : ${dnfSize(isInstalled(s, key) ? b.size : rpmKb(b.size))}`,
      `Source       : ${b.name ?? key}-${v.version}-${v.release}.src.rpm`,
      `Repository   : ${isInstalled(s, key) ? '@System' : repoOf(b)}`,
      ...(isInstalled(s, key) ? [`From repo    : ${repoOf(b)}`] : []),
      `Summary      : ${p.summary}`,
      `URL          : ${ctx.catalog.distros.rhel.mirror}`,
      'License      : see /usr/share/licenses',
      `Description  : ${p.summary}.`,
      '',
    ];
    (isInstalled(s, key) ? installed : available).push(...block);
  }
  if (installed.length > 0) out.push('Installed Packages', ...installed);
  if (available.length > 0) out.push('Available Packages', ...available);
  return { out, exit: 0 };
}

function list(ctx: Ctx, a: DnfArgs): CmdResult {
  const c = ctx.catalog;
  const s = ctx.s;
  const which = a.rest.includes('--installed') || operands(a)[0] === 'installed' ? 'installed' : a.rest.includes('--available') || operands(a)[0] === 'available' ? 'available' : 'all';
  const pats = operands(a).filter((x) => x !== 'installed' && x !== 'available').map((p) => globRe(p, true));
  const rows = (inst: boolean) =>
    Object.entries(c.packages)
      .filter(([k, p]) => p.rhel && isInstalled(s, k) === inst)
      .map(([k, p]) => ({ name: p.rhel!.name ?? k, version: own(s.pkg.installed, k) ?? p.rhel!.version, repo: inst ? (p.essential ? '@System' : '@' + repoOf(p.rhel)) : repoOf(p.rhel) }))
      .filter((r) => pats.length === 0 || pats.some((re) => re.test(r.name)))
      .sort((x, y) => x.name.localeCompare(y.name))
      .map((r) => `${`${r.name}.x86_64`.padEnd(40)} ${r.version.replace(/^0:/, '').padEnd(28)} ${r.repo}`);
  const out: string[] = [];
  if (which !== 'available') {
    const inst = rows(true);
    // dependencies that came along with a package are installed too
    for (const [d, owners] of Object.entries(s.pkg.auto)) {
      if (owners.some((o) => isInstalled(s, o)) && (pats.length === 0 || pats.some((re) => re.test(d)))) inst.push(`${`${d}.x86_64`.padEnd(40)} ${versionOf(ctx, d, owners[0]).version.padEnd(28)} @${versionOf(ctx, d, owners[0]).repo}`);
    }
    if (inst.length > 0) out.push('Installed Packages', ...inst.sort());
  }
  if (which !== 'installed') {
    const avail = rows(false);
    if (avail.length > 0) out.push('Available Packages', ...avail);
  }
  if (out.length === 0) return err(['Error: No matching Packages to list'], 1);
  return { out: [metadataLine(s), ...out], exit: 0 };
}

/** dnf provides <command or path>: which package brings it. */
function provides(ctx: Ctx, a: DnfArgs): CmdResult {
  const c = ctx.catalog;
  const what = operands(a)[0];
  if (what === undefined) return err(['Error: No package to look for'], 1);
  const cmd = what.replace(/^\/(usr\/)?s?bin\//, '').replace(/^\*\//, '');
  const out = [metadataLine(ctx.s)];
  for (const [key, p] of Object.entries(c.packages)) {
    const b = p.rhel;
    if (!b || !(p.commands.includes(cmd) || (b.name ?? key) === what)) continue;
    const v = evr(b.version);
    out.push(`${b.name ?? key}-${v.epoch !== '0' ? `${v.epoch}:` : ''}${v.version}-${v.release}.x86_64 : ${p.summary}`, `Repo        : ${repoOf(b)}`, `Matched from:`, `Filename    : /usr/bin/${cmd}`, '');
  }
  if (out.length === 1) return err([...out, `Error: No matches found. If searching for a file, try specifying the full path or using a wildcard prefix ("*/") at the beginning.`], 1);
  return { out, exit: 0 };
}

const REPOS = [
  ['appstream', 'Nines Enterprise Linux 9 - AppStream'],
  ['baseos', 'Nines Enterprise Linux 9 - BaseOS'],
  ['extras', 'Nines Enterprise Linux 9 - Extras packages'],
];

export const dnf: Command = (ctx, args) => {
  const a = dnfArgs(args);
  if (a.bad) return err([`usage: dnf [options] COMMAND`, '', `dnf: error: unrecognized arguments: ${a.bad}`], 2);
  const s = ctx.s;
  switch (a.sub) {
    case undefined:
      return err(['usage: dnf [options] COMMAND', '', 'List of Main Commands:', '', 'check-update              check for available package upgrades', 'info                      display details about a package or group of packages', 'install                   install a package or packages on your system', 'list                      list a package or groups of packages', 'makecache                 generate the metadata cache', 'provides                  find what package provides the given value', 'remove                    remove a package or packages from your system', 'repolist                  display the configured software repositories', 'search                    search package details for the given string', 'upgrade                   upgrade a package or packages on your system'], 1);
    case 'install':
    case 'in':
    case 'reinstall':
      return install(ctx, a);
    case 'remove':
    case 'rm':
    case 'erase':
      return remove(ctx, a);
    case 'search':
    case 'se':
      return search(ctx, a);
    case 'info':
      return info(ctx, a);
    case 'list':
    case 'ls':
      return list(ctx, a);
    case 'provides':
    case 'whatprovides':
    case 'wp':
      return provides(ctx, a);
    case 'repolist':
      return { out: [`${'repo id'.padEnd(31)}repo name`, ...REPOS.map(([id, name]) => `${id!.padEnd(31)}${name}`)], exit: 0 };
    case 'makecache':
      s.pkg.updated = true;
      return paced([...REPOS.map(([, name]) => `${name!.padEnd(60)}  12 kB/s | 4.1 kB     00:00`), 'Metadata cache created.']);
    case 'check-update':
    case 'check-upgrade':
      // exit 100 means updates are waiting; this machine is up to date
      return { out: [metadataLine(s)], exit: 0 };
    case 'upgrade':
    case 'update':
    case 'distro-sync':
      if (!ctx.root) return err(ROOT_ONLY, 1);
      return paced([metadataLine(s), 'Dependencies resolved.', 'Nothing to do.', 'Complete!']);
    case 'autoremove':
      if (!ctx.root) return err(ROOT_ONLY, 1);
      return paced([metadataLine(s), 'Dependencies resolved.', 'Nothing to do.', 'Complete!']);
    case 'clean':
      return { out: ['0 files removed'], exit: 0 };
    case 'history':
      return { out: ['ID     | Command line             | Date and time    | Action(s)      | Altered', '-------------------------------------------------------------------------------', `     1 |                          | ${timeOf(s, '%Y-%m-%d %H:%M', s.clock.now - 30 * 86_400_000)} | Install        |  412 EE`], exit: 0 };
    default:
      return err([`No such command: ${a.sub}. Please use /usr/bin/dnf --help`, 'It could be a DNF plugin command, try: "dnf install \'dnf-command(' + a.sub + ')\'"'], 1);
  }
};

// ------------------------------------------------------------------ rpm

/** Everything rpm knows is installed: catalogue packages and the dependencies that came along. */
function rpmInstalled(ctx: Ctx): { name: string; version: string; key?: string }[] {
  const c = ctx.catalog;
  const s = ctx.s;
  const rows: { name: string; version: string; key?: string }[] = [];
  for (const k of Object.keys(s.pkg.installed)) if (c.packages[k]?.rhel) rows.push({ name: shownName(c, D, k), version: own(s.pkg.installed, k)!, key: k });
  for (const [d, owners] of Object.entries(s.pkg.auto)) if (owners.some((o) => isInstalled(s, o))) rows.push({ name: d, version: versionOf(ctx, d, owners[0]).version });
  return rows.sort((x, y) => x.name.localeCompare(y.name));
}

export const rpm: Command = (ctx, args) => {
  const c = ctx.catalog;
  const s = ctx.s;
  // long options first (--info would otherwise read as -q -i -n -f -o), then single letters
  const LONG: Record<string, string> = { '--query': 'q', '--all': 'a', '--info': 'i', '--list': 'l', '--file': 'f', '--install': 'i', '--erase': 'e', '--upgrade': 'U' };
  const flags = args
    .filter((x) => x.startsWith('-'))
    .map((x) => (x.startsWith('--') ? (own(LONG, x) ?? '') : x.slice(1)))
    .join('');
  if (args.includes('--install') || args.includes('--upgrade') || args.includes('--erase')) {
    if (!ctx.root) return err(['error: can\'t create transaction lock on /var/lib/rpm/.rpm.lock (Permission denied)'], 1);
    return err([`error: this machine installs from its repositories: use dnf ${args.includes('--erase') ? 'remove' : 'install'} <package>`], 1);
  }
  const names = args.filter((x) => !x.startsWith('-'));
  if (flags.startsWith('i') || flags.startsWith('U') || flags.startsWith('e') || flags.startsWith('F')) {
    if (!ctx.root) return err(['error: can\'t create transaction lock on /var/lib/rpm/.rpm.lock (Permission denied)'], 1);
    return err([`error: this machine installs from its repositories: use dnf ${flags.startsWith('e') ? 'remove' : 'install'} <package>`], 1);
  }
  if (!flags.startsWith('q')) return err(['rpm: no operation given (use -q to query, or dnf to install)', 'Usage: rpm [-q[aifl]] [package...]'], 1);
  const all = rpmInstalled(ctx);
  const find = (n: string) => all.find((r) => r.name === n || (r.key !== undefined && resolvePackage(c, D, n) === r.key && (buildOf(c, D, r.key)?.name ?? r.key) === n));
  if (flags.includes('a')) {
    const pats = names.map((p) => globRe(p, false));
    const rows = all.filter((r) => pats.length === 0 || pats.some((re) => re.test(r.name)));
    return { out: rows.map((r) => nevra(r.name, r.version)), exit: rows.length > 0 || pats.length === 0 ? 0 : 1 };
  }
  if (flags.includes('f')) {
    const out: string[] = [];
    let exit = 0;
    for (const path of names) {
      const cmd = path.replace(/^\/(usr\/)?s?bin\//, '');
      const owner = all.find((r) => r.key !== undefined && c.packages[r.key]!.commands.includes(cmd));
      if (owner) out.push(nevra(owner.name, owner.version));
      else {
        out.push(has(s.fs, path) ? `file ${path} is not owned by any package` : `error: file ${path}: No such file or directory`);
        exit = 1;
      }
    }
    return exit === 0 ? { out, exit } : err(out, exit);
  }
  if (names.length === 0) return err(['rpm: no arguments given for query'], 1);
  const out: string[] = [];
  let exit = 0;
  for (const n of names) {
    const r = find(n);
    if (!r) {
      out.push(`package ${n} is not installed`);
      exit = 1;
      continue;
    }
    if (flags.includes('i')) {
      const v = evr(r.version);
      const p = r.key ? c.packages[r.key]! : undefined;
      const b = r.key ? buildOf(c, D, r.key) : undefined;
      out.push(
        `Name        : ${r.name}`,
        ...(v.epoch !== '0' ? [`Epoch       : ${v.epoch}`] : []),
        `Version     : ${v.version}`,
        `Release     : ${v.release}`,
        'Architecture: x86_64',
        `Install Date: ${timeOf(s, '%a %d %b %Y %H:%M:%S %Z', s.clock.now - 30 * 86_400_000)}`,
        'Group       : Unspecified',
        `Size        : ${(b?.size ?? depKb(r.name) * 3) * 1024}`,
        'License     : see /usr/share/licenses',
        'Signature   : RSA/SHA256, key ID 0e1f0c3a5c6c1d4e',
        `Source RPM  : ${r.name}-${v.version}-${v.release}.src.rpm`,
        'Build Host  : build.nines.invalid',
        'Packager    : Nines Packagers <packages@nines.invalid>',
        `URL         : ${c.distros.rhel.mirror}`,
        `Summary     : ${p?.summary ?? `${r.name} (a dependency)`}`,
        'Description :',
        `${p?.summary ?? r.name}.`,
      );
    } else if (flags.includes('l')) {
      const cmds = r.key ? c.packages[r.key]!.commands : [];
      out.push(...cmds.map((x) => `/usr/bin/${x}`), `/usr/share/doc/${r.name}`, `/usr/share/licenses/${r.name}`);
    } else out.push(nevra(r.name, r.version));
  }
  return exit === 0 ? { out, exit } : err(out, exit);
};

export const DNF_COMMANDS: Record<string, Command> = { dnf, yum: dnf, rpm };
