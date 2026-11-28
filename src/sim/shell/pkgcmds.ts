// apt, apt-get, apt-cache and dpkg on a Debian-like machine; apk on an Alpine-like one. The
// catalogue and the bookkeeping are in ../pkg.ts; this file prints what the real tools print.
// Installing needs root (sudo), takes a beat (the overlay paces the lines: `ui.paced`) and, with
// dependencies, asks "Do you want to continue? [Y/n]" like apt does.

import { safeRegExp } from '../regex';
import { own } from '../../rules/own';
import {
  applyInstall,
  applyRemove,
  buildOf,
  freeAt,
  isInstalled,
  orphans,
  planBytes,
  planInstall,
  resolvePackage,
  shownName,
} from '../pkg';
import type { CmdResult, Command, Ctx } from './util';

const paced = (out: string[], exit = 0): CmdResult => (exit === 0 ? { out, exit, ui: { paced: true } } : { out, exit, fail: true, ui: { paced: true } });
const err = (out: string[], exit = 100): CmdResult => ({ out, exit, fail: true });

/** 1234 -> "1,234", as apt prints kB. */
const thousands = (n: number): string => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
/** apt's "41.6 MB" (decimal units). */
function aptBytes(kb: number): string {
  if (kb >= 1000) return `${(kb / 1000).toFixed(1)} MB`;
  return `${thousands(kb)} kB`;
}
/** The download is smaller than what unpacks: about a third. */
const archiveKb = (sizeKb: number): number => Math.max(1, Math.round(sizeKb / 3));

const READING = ['Reading package lists... Done', 'Building dependency tree... Done', 'Reading state information... Done'];

const APT_LOCK = [
  'E: Could not open lock file /var/lib/dpkg/lock-frontend - open (13: Permission denied)',
  'E: Unable to acquire the dpkg frontend lock (/var/lib/dpkg/lock-frontend), are you root?',
];

/** Wrap package names over lines of two-space-indented text, like apt's lists. */
function wrapNames(names: readonly string[]): string[] {
  const out: string[] = [];
  let line = ' ';
  for (const n of names) {
    if (line.length + n.length + 1 > 78 && line.trim() !== '') {
      out.push(line);
      line = ' ';
    }
    line += ` ${n}`;
  }
  if (line.trim() !== '') out.push(line);
  return out;
}

function aptUpdate(ctx: Ctx): CmdResult {
  const d = ctx.catalog.distros.debian;
  if (!ctx.root) {
    return err(['Reading package lists... Done', 'E: Could not open lock file /var/lib/apt/lists/lock - open (13: Permission denied)', 'E: Unable to lock directory /var/lib/apt/lists/', 'W: Problem unlinking the file /var/cache/apt/pkgcache.bin - RemoveCaches (13: Permission denied)', 'W: Problem unlinking the file /var/cache/apt/srcpkgcache.bin - RemoveCaches (13: Permission denied)']);
  }
  ctx.s.pkg.updated = true;
  return paced([
    `Hit:1 ${d.mirror} ${d.codename} InRelease`,
    `Get:2 ${d.mirror} ${d.codename}-updates InRelease [55.4 kB]`,
    `Get:3 ${d.mirror.replace('deb.', 'security.')}-security ${d.codename}-security InRelease [48.0 kB]`,
    'Fetched 103 kB in 1s (142 kB/s)',
    ...READING,
    'All packages are up to date.',
  ]);
}

function aptInstall(ctx: Ctx, names: string[], yes: boolean): CmdResult {
  const c = ctx.catalog;
  const s = ctx.s;
  if (names.length === 0) return paced([...READING, '0 upgraded, 0 newly installed, 0 to remove and 0 not upgraded.']);
  if (!ctx.root) return err(APT_LOCK);
  const plan = planInstall(c, s, names);
  if (plan.unknown.length > 0) return err([...READING, `E: Unable to locate package ${plan.unknown[0]}`]);
  const out: string[] = [];
  if (!ctx.confirmed) {
    out.push(...READING);
    for (const k of plan.already) out.push(`${shownName(c, 'debian', k)} is already the newest version (${own(s.pkg.installed, k)}).`);
    if (plan.install.length === 0) {
      out.push('0 upgraded, 0 newly installed, 0 to remove and 0 not upgraded.');
      return paced(out);
    }
    if (plan.extra.length > 0) out.push('The following additional packages will be installed:', ...wrapNames(plan.extra));
    out.push('The following NEW packages will be installed:', ...wrapNames([...plan.install, ...plan.extra].sort()));
  }
  const sizeKb = plan.install.reduce((sum, k) => sum + (buildOf(c, 'debian', k)?.size ?? 0), 0);
  const getKb = archiveKb(sizeKb);
  if (!ctx.confirmed) {
    out.push(`0 upgraded, ${plan.install.length + plan.extra.length} newly installed, 0 to remove and 0 not upgraded.`);
    out.push(`Need to get ${aptBytes(getKb)} of archives.`, `After this operation, ${aptBytes(sizeKb)} of additional disk space will be used.`);
    if (freeAt(s, '/var/cache/apt/archives') < getKb * 1024) return err([...out, "E: You don't have enough free space in /var/cache/apt/archives/."]);
    if (freeAt(s, '/usr') < planBytes(c, s, plan.install)) return err([...out, "E: You don't have enough free space in /usr/."]);
    if (plan.extra.length > 0 && !yes) {
      if (!ctx.interactive) return err([...out, 'Do you want to continue? [Y/n] Abort.'], 1);
      return { out, exit: 0, ask: 'Do you want to continue? [Y/n] ', ui: { paced: true } };
    }
  }
  const d = ctx.catalog.distros.debian;
  const all = [...plan.extra, ...plan.install];
  all.forEach((name, i) => {
    const key = resolvePackage(c, 'debian', name);
    const version = key ? buildOf(c, 'debian', key)!.version : (buildOf(c, 'debian', plan.install.find((k) => (buildOf(c, 'debian', k)?.depends ?? []).includes(name)) ?? '')?.version ?? '1.0-1');
    const kb = key ? archiveKb(buildOf(c, 'debian', key)!.size) : 40 + ((name.length * 37) % 400);
    out.push(`Get:${i + 1} ${d.mirror} ${d.codename}/main amd64 ${name} amd64 ${version} [${thousands(kb)} kB]`);
  });
  out.push(`Fetched ${aptBytes(getKb)} in 1s (${aptBytes(getKb)}/s)`);
  let files = 18_211 + Object.keys(s.pkg.installed).length * 97 + Object.keys(s.pkg.auto).length * 13;
  for (const name of all) {
    const key = resolvePackage(c, 'debian', name);
    const version = key ? buildOf(c, 'debian', key)!.version : '1.0-1';
    out.push(`Selecting previously unselected package ${name}.`, `(Reading database ... ${files} files and directories currently installed.)`);
    out.push(`Preparing to unpack .../${name}_${version.replace(':', '%3a')}_amd64.deb ...`, `Unpacking ${name} (${version}) ...`);
    files += 23;
  }
  for (const name of all) {
    const key = resolvePackage(c, 'debian', name);
    out.push(`Setting up ${name} (${key ? buildOf(c, 'debian', key)!.version : '1.0-1'}) ...`);
    if (key === 'vim') out.push('update-alternatives: using /usr/bin/vim.basic to provide /usr/bin/vi (vi) in auto mode', 'update-alternatives: using /usr/bin/vim.basic to provide /usr/bin/editor (editor) in auto mode');
  }
  out.push('Processing triggers for man-db (2.11.2-2) ...');
  applyInstall(c, s, plan);
  return paced(out);
}

function aptRemove(ctx: Ctx, names: string[], yes: boolean, purge: boolean): CmdResult {
  const c = ctx.catalog;
  const s = ctx.s;
  if (!ctx.root) return err(APT_LOCK);
  const out = [...READING];
  const keys: string[] = [];
  for (const t of names) {
    const key = resolvePackage(c, 'debian', t);
    if (!key) return err([...out, `E: Unable to locate package ${t}`]);
    if (own(c.packages, key)?.essential) {
      return err([...out, 'WARNING: The following essential packages will be removed.', 'This should NOT be done unless you know exactly what you are doing!', `  ${key}`, 'E: Removing essential system-critical packages is not permitted. This might break the system.']);
    }
    if (!isInstalled(s, key)) out.push(`Package '${t}' is not installed, so not removed`);
    else keys.push(key);
  }
  if (keys.length === 0) {
    out.push('0 upgraded, 0 newly installed, 0 to remove and 0 not upgraded.');
    return paced(out);
  }
  if (!ctx.confirmed) {
    const after = orphansAfter(ctx, keys);
    if (after.length > 0) out.push('The following packages were automatically installed and are no longer required:', ...wrapNames(after), "Use 'sudo apt autoremove' to remove them.");
    out.push('The following packages will be REMOVED:', ...wrapNames(keys.map((k) => (purge ? `${k}*` : k))));
    out.push(`0 upgraded, 0 newly installed, ${keys.length} to remove and 0 not upgraded.`);
    out.push(`After this operation, ${aptBytes(keys.reduce((sum, k) => sum + (buildOf(c, 'debian', k)?.size ?? 0), 0))} disk space will be freed.`);
    if (!yes) {
      if (!ctx.interactive) return err([...out, 'Do you want to continue? [Y/n] Abort.'], 1);
      return { out, exit: 0, ask: 'Do you want to continue? [Y/n] ', ui: { paced: true } };
    }
  } else out.length = 0;
  const files = 18_211 + Object.keys(s.pkg.installed).length * 97;
  out.push(`(Reading database ... ${files} files and directories currently installed.)`);
  for (const k of keys) {
    out.push(`Removing ${k} (${own(s.pkg.installed, k)}) ...`);
    if (k === 'vim') out.push('update-alternatives: using /bin/nano to provide /usr/bin/editor (editor) in auto mode');
    if (purge) out.push(`Purging configuration files for ${k} (${own(s.pkg.installed, k)}) ...`);
  }
  out.push('Processing triggers for man-db (2.11.2-2) ...');
  applyRemove(c, s, keys);
  return paced(out);
}

function orphansAfter(ctx: Ctx, removing: readonly string[]): string[] {
  const s = ctx.s;
  return Object.entries(s.pkg.auto)
    .filter(([, owners]) => owners.every((o) => removing.includes(o) || !isInstalled(s, o)))
    .map(([d]) => d)
    .sort();
}

function aptAutoremove(ctx: Ctx): CmdResult {
  if (!ctx.root) return err(APT_LOCK);
  const gone = orphans(ctx.s);
  const out = [...READING];
  if (gone.length === 0) return paced([...out, '0 upgraded, 0 newly installed, 0 to remove and 0 not upgraded.']);
  out.push('The following packages will be REMOVED:', ...wrapNames(gone), `0 upgraded, 0 newly installed, ${gone.length} to remove and 0 not upgraded.`);
  for (const d of gone) {
    out.push(`Removing ${d} ...`);
    delete ctx.s.pkg.auto[d];
  }
  return paced(out);
}

function aptSearch(ctx: Ctx, terms: string[], full: boolean): CmdResult {
  const c = ctx.catalog;
  if (terms.length === 0) return err(['E: You must give at least one search pattern'], 100);
  const res = terms.map((t) => safeRegExp(t, 'i') ?? new RegExp(t.slice(0, 256).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'));
  const out: string[] = full ? ['Sorting... Done', 'Full Text Search... Done'] : [];
  for (const [key, p] of Object.entries(c.packages).sort(([a], [b]) => a.localeCompare(b))) {
    const b = p.debian;
    if (!b) continue;
    if (!res.every((re) => re.test(key) || re.test(p.summary))) continue;
    if (full) {
      out.push(`${key}/${c.distros.debian.codename} ${b.version} amd64${isInstalled(ctx.s, key) ? ' [installed]' : ''}`, `  ${p.summary}`, '');
    } else out.push(`${key} - ${p.summary}`);
  }
  return { out, exit: 0 };
}

function aptShow(ctx: Ctx, names: string[]): CmdResult {
  const c = ctx.catalog;
  const out: string[] = [];
  for (const t of names) {
    const key = resolvePackage(c, 'debian', t);
    if (!key) return err([...out, `N: Unable to locate package ${t}`, `E: No packages found`]);
    const p = c.packages[key]!;
    const b = p.debian!;
    if (out.length > 0) out.push('');
    out.push(`Package: ${key}`, `Version: ${b.version}`, `Priority: ${p.essential ? 'required' : 'optional'}`, 'Section: utils', 'Maintainer: Nines Packagers <packages@nines.invalid>', `Installed-Size: ${aptBytes(b.size)}`);
    if (b.depends?.length) out.push(`Depends: ${b.depends.join(', ')}`);
    out.push(`APT-Sources: ${c.distros.debian.mirror} ${c.distros.debian.codename}/main amd64 Packages`, `Description: ${p.summary}`);
  }
  return { out, exit: 0 };
}

function aptList(ctx: Ctx, installedOnly: boolean): CmdResult {
  const c = ctx.catalog;
  const out = ['Listing... Done'];
  for (const [key, p] of Object.entries(c.packages).sort(([a], [b]) => a.localeCompare(b))) {
    if (!p.debian) continue;
    const inst = isInstalled(ctx.s, key);
    if (installedOnly && !inst) continue;
    out.push(`${key}/${c.distros.debian.codename},now ${p.debian.version} amd64${inst ? ' [installed]' : ''}`);
  }
  return { out, exit: 0 };
}

/** Split apt's options from its operands: -y, --yes, --assume-yes, -q, --purge, --installed. */
function aptArgs(args: string[]): { sub: string | undefined; rest: string[]; yes: boolean; purge: boolean; installed: boolean; full: boolean; bad?: string } {
  let yes = false;
  let purge = false;
  let installed = false;
  let full = false;
  const rest: string[] = [];
  let bad: string | undefined;
  for (const a of args) {
    if (a === '-y' || a === '--yes' || a === '--assume-yes') yes = true;
    else if (a === '-q' || a === '-qq' || a === '--quiet' || a === '--no-install-recommends') continue;
    else if (a === '--purge') purge = true;
    else if (a === '--installed') installed = true;
    else if (a === '--full') full = true;
    else if (a.startsWith('-')) bad ??= a;
    else rest.push(a);
  }
  return { sub: rest[0], rest: rest.slice(1), yes, purge, installed, full, ...(bad ? { bad } : {}) };
}

function aptLike(cmd: 'apt' | 'apt-get'): Command {
  return (ctx, args) => {
    const a = aptArgs(args);
    if (a.bad) return err([`E: Command line option '${a.bad}' is not understood in combination with the other options.`]);
    switch (a.sub) {
      case undefined:
        return err([`${cmd} 2.6.1 (amd64)`, `Usage: ${cmd} [options] command`, '', 'Most used commands:', '  update - Retrieve new lists of packages', '  install - Install packages', '  remove - Remove packages', '  search - Search in package descriptions', '  show - Show package details', '  list - List packages based on package names'], 1);
      case 'update':
        return aptUpdate(ctx);
      case 'upgrade':
      case 'full-upgrade':
      case 'dist-upgrade':
        if (!ctx.root) return err(APT_LOCK);
        return paced([...READING, 'Calculating upgrade... Done', '0 upgraded, 0 newly installed, 0 to remove and 0 not upgraded.']);
      case 'install':
      case 'reinstall':
        return aptInstall(ctx, a.rest, a.yes);
      case 'remove':
      case 'purge':
        return aptRemove(ctx, a.rest, a.yes, a.purge || a.sub === 'purge');
      case 'autoremove':
        return aptAutoremove(ctx);
      case 'search':
        return cmd === 'apt' ? aptSearch(ctx, a.rest, true) : err([`E: Invalid operation search`]);
      case 'show':
        return cmd === 'apt' ? aptShow(ctx, a.rest) : err([`E: Invalid operation show`]);
      case 'list':
        return cmd === 'apt' ? aptList(ctx, a.installed) : err([`E: Invalid operation list`]);
      case 'clean':
      case 'autoclean':
        return { out: [], exit: 0 };
      default:
        return err([`E: Invalid operation ${a.sub}`]);
    }
  };
}

const aptCache: Command = (ctx, args) => {
  const a = aptArgs(args);
  if (a.sub === 'search') return aptSearch(ctx, a.rest, false);
  if (a.sub === 'show') return aptShow(ctx, a.rest);
  if (a.sub === 'policy') {
    const out: string[] = [];
    for (const t of a.rest) {
      const key = resolvePackage(ctx.catalog, 'debian', t);
      if (!key) continue;
      const v = buildOf(ctx.catalog, 'debian', key)!.version;
      out.push(`${key}:`, `  Installed: ${own(ctx.s.pkg.installed, key) ?? '(none)'}`, `  Candidate: ${v}`);
    }
    return { out, exit: 0 };
  }
  return err([`E: Invalid operation ${a.sub ?? ''}`.trimEnd()]);
};

const dpkg: Command = (ctx, args) => {
  const c = ctx.catalog;
  const s = ctx.s;
  const op = args[0];
  const rest = args.slice(1);
  if (op === '-l' || op === '--list') {
    const pats = rest.map((p) => new RegExp(`^${p.replace(/\*+/g, '*').slice(0, 256).replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.')}$`));
    const rows: [string, string, string][] = [];
    for (const [key, p] of Object.entries(c.packages)) {
      if (p.debian && isInstalled(s, key)) rows.push([key, p.debian.version, p.summary]);
    }
    for (const [d, owners] of Object.entries(s.pkg.auto)) {
      if (owners.some((o) => isInstalled(s, o))) rows.push([d, own(s.pkg.installed, owners[0]!) ?? '1.0-1', `(dependency of ${owners.join(', ')})`]);
    }
    rows.sort(([a], [b]) => a.localeCompare(b));
    const shown = pats.length === 0 ? rows : rows.filter(([n]) => pats.some((re) => re.test(n)));
    if (shown.length === 0) return err([`dpkg-query: no packages found matching ${rest.join(' ')}`], 1);
    return {
      out: [
        'Desired=Unknown/Install/Remove/Purge/Hold',
        '| Status=Not/Inst/Conf-files/Unpacked/halF-conf/Half-inst/trig-aWait/Trig-pend',
        '|/ Err?=(none)/Reinst-required (Status,Err: uppercase=bad)',
        '||/ Name                  Version                  Architecture Description',
        '+++-=====================-========================-============-================================',
        ...shown.map(([n, v, d]) => `ii  ${n.padEnd(21)} ${v.padEnd(24)} amd64        ${d}`),
      ],
      exit: 0,
    };
  }
  if (op === '-s' || op === '--status') {
    const key = rest[0] ? resolvePackage(c, 'debian', rest[0]) : undefined;
    if (!key || !isInstalled(s, key)) return err([`dpkg-query: package '${rest[0] ?? ''}' is not installed and no information is available`], 1);
    const p = c.packages[key]!;
    return { out: [`Package: ${key}`, 'Status: install ok installed', `Priority: ${p.essential ? 'required' : 'optional'}`, `Installed-Size: ${p.debian!.size}`, `Version: ${p.debian!.version}`, `Description: ${p.summary}`], exit: 0 };
  }
  if (op === '-L' || op === '--listfiles') {
    const key = rest[0] ? resolvePackage(c, 'debian', rest[0]) : undefined;
    if (!key || !isInstalled(s, key)) return err([`dpkg-query: package '${rest[0] ?? ''}' is not installed`], 1);
    const cmds = c.packages[key]!.commands;
    return { out: ['/.', '/usr', '/usr/bin', ...cmds.map((x) => `/usr/bin/${x}`), `/usr/share/doc/${key}`, `/usr/share/doc/${key}/copyright`], exit: 0 };
  }
  if (op === '-i' || op === '--install' || op === '-r' || op === '--remove' || op === '-P' || op === '--purge') {
    if (!ctx.root) return err(['dpkg: error: requested operation requires superuser privilege'], 2);
    return err([`dpkg: error: this machine installs from its repository: use apt ${op === '-i' || op === '--install' ? 'install' : 'remove'} <package>`], 2);
  }
  return err(['dpkg: error: need an action option', '', "Type dpkg --help for help about installing and deinstalling packages [*];", 'Use \'apt\' or \'aptitude\' for user-friendly package management;'], 2);
};

// ------------------------------------------------------------------ apk

const APK_LOCK = ['ERROR: Unable to lock database: Permission denied', 'ERROR: Failed to open apk database: Permission denied'];

const apk: Command = (ctx, args) => {
  const c = ctx.catalog;
  const s = ctx.s;
  const d = c.distros.alpine;
  const flagsSeen = args.filter((a) => a.startsWith('-'));
  const words = args.filter((a) => !a.startsWith('-'));
  const sub = words[0];
  const names = words.slice(1);
  const total = () => Object.keys(s.pkg.installed).length + Object.keys(s.pkg.auto).length;
  switch (sub) {
    case undefined:
      return err(['apk-tools 2.14.4, compiled for x86_64.', '', 'usage: apk [<OPTIONS>...] COMMAND [<ARGUMENTS>...]', '', 'Commands: add del update upgrade search info'], 1);
    case 'update':
      if (!ctx.root) return err(APK_LOCK, 99);
      s.pkg.updated = true;
      return paced([`fetch ${d.mirror}/main/x86_64/APKINDEX.tar.gz`, `fetch ${d.mirror}/community/x86_64/APKINDEX.tar.gz`, `${d.codename}-27-gc9a4e1fb3a [${d.mirror}/main]`, `${d.codename}-31-g8bd2c5f0e1 [${d.mirror}/community]`, 'OK: 24166 distinct packages available']);
    case 'upgrade':
      if (!ctx.root) return err(APK_LOCK, 99);
      return paced([`OK: ${total() * 3} MiB in ${total()} packages`]);
    case 'add': {
      if (!ctx.root) return err(APK_LOCK, 99);
      const plan = planInstall(c, s, names);
      if (plan.unknown.length > 0) return err(['ERROR: unable to select packages:', ...plan.unknown.map((u) => `  ${u} (no such package):`), '    required by: world[' + plan.unknown.join(' ') + ']'], 1);
      if (freeAt(s, '/usr') < planBytes(c, s, plan.install)) return err(['ERROR: No space left on device'], 1);
      const out: string[] = [];
      const all = [...plan.extra, ...plan.install];
      all.forEach((name, i) => {
        const key = resolvePackage(c, 'alpine', name);
        const v = key ? buildOf(c, 'alpine', key)!.version : '1.0-r0';
        out.push(`(${i + 1}/${all.length}) Installing ${name} (${v})`);
      });
      if (all.length > 0) out.push('Executing busybox-1.36.1-r29.trigger');
      applyInstall(c, s, plan);
      out.push(`OK: ${total() * 3} MiB in ${total()} packages`);
      return paced(out);
    }
    case 'del': {
      if (!ctx.root) return err(APK_LOCK, 99);
      const out: string[] = [];
      const keys: string[] = [];
      for (const t of names) {
        const key = resolvePackage(c, 'alpine', t);
        if (!key || !isInstalled(s, key)) {
          out.push(`WARNING: ${t}: not installed`);
          continue;
        }
        if (own(c.packages, key)?.essential) return err([`ERROR: ${t}: is a dependency of alpine-base and cannot be removed safely`], 1);
        keys.push(key);
      }
      const gone = orphansAfter(ctx, keys);
      [...keys, ...gone].forEach((k, i, all) => out.push(`(${i + 1}/${all.length}) Purging ${shownName(c, 'alpine', k)} (${own(s.pkg.installed, k) ?? '1.0-r0'})`));
      applyRemove(c, s, keys);
      for (const g of gone) delete s.pkg.auto[g];
      out.push(`OK: ${total() * 3} MiB in ${total()} packages`);
      return paced(out);
    }
    case 'search': {
      const verbose = flagsSeen.includes('-v');
      const out: string[] = [];
      for (const [key, p] of Object.entries(c.packages).sort(([a], [b]) => a.localeCompare(b))) {
        const b = p.alpine;
        if (!b) continue;
        const name = b.name ?? key;
        if (names.length > 0 && !names.some((n) => name.includes(n.replace(/\*/g, '')))) continue;
        out.push(verbose ? `${name}-${b.version} - ${p.summary}` : `${name}-${b.version}`);
      }
      return { out, exit: 0 };
    }
    case 'info': {
      if (names.length === 0) {
        return { out: Object.keys(s.pkg.installed).map((k) => shownName(c, 'alpine', k)).sort(), exit: 0 };
      }
      const out: string[] = [];
      for (const t of names) {
        const key = resolvePackage(c, 'alpine', t);
        if (!key) continue;
        const b = buildOf(c, 'alpine', key)!;
        const name = b.name ?? key;
        if (flagsSeen.includes('-L')) {
          if (!isInstalled(s, key)) continue;
          out.push(`${name}-${b.version} contains:`, ...c.packages[key]!.commands.map((x) => `usr/bin/${x}`), '');
          continue;
        }
        out.push(`${name}-${b.version} description:`, c.packages[key]!.summary, '', `${name}-${b.version} webpage:`, c.distros.alpine.mirror, '', `${name}-${b.version} installed size:`, `${(b.size / 1024).toFixed(1)} MiB`, '');
      }
      return { out, exit: 0 };
    }
    case 'list':
      return { out: Object.keys(s.pkg.installed).sort().map((k) => `${shownName(c, 'alpine', k)}-${own(s.pkg.installed, k)} x86_64 {${k}} (GPL-2.0-only) [installed]`), exit: 0 };
    default:
      return err([`apk: unknown command '${sub}'`], 1);
  }
};

export const PKG_COMMANDS: Record<string, Command> = {
  apt: aptLike('apt'),
  'apt-get': aptLike('apt-get'),
  'apt-cache': aptCache,
  dpkg,
  apk,
};
