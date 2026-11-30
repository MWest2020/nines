// Disks, LVM, file systems and archives on an RHCSA-style machine (DESIGN.md, Certificates):
// lsblk, pvcreate, pvs, vgcreate, vgextend, vgs, lvcreate, lvextend, lvremove, lvs, mkfs (.xfs,
// .ext4), blkid, mount (and mount -a from /etc/fstab), umount, findmnt; tar, gzip, gunzip and zcat.
// Simulated: the volumes are numbers in SimState.lvm, a mounted volume is a mount in SimState.mounts
// (so df shows it), and an archive is a text file that lists what went in. Deterministic.

import { has, own, setOwn } from '../../rules/own';
import { basename, dirname, isUnder, join, normalize } from '../path';
import { formatHuman } from '../size';
import { type SimState, writeFile } from '../state';
import { isDir, subtree } from '../vfs';
import { abs, type CmdResult, type Command, type Ctx, fail, ok } from './util';

const EXTENT = 4;
const ROOT_ONLY = (tool: string): CmdResult => fail([`  WARNING: Running as a non-root user. Functionality may be unavailable.`, `  /run/lock/lvm/P_global:aux: open failed: Permission denied`, `  ${tool}: Can't get lock for the global lock.`], 5);

/** "512M", "1G", "1.5G", "+256M" -> MiB (and whether it was relative). */
function sizeArg(v: string): { mib: number; plus: boolean } | null {
  const m = /^(\+)?(\d+(?:\.\d+)?)([kKmMgGtT])?(?:i?[bB])?$/.exec(v);
  if (!m) return null;
  const unit = (m[3] ?? 'm').toLowerCase();
  const f = unit === 'k' ? 1 / 1024 : unit === 'g' ? 1024 : unit === 't' ? 1024 * 1024 : 1;
  return { mib: Number(m[2]) * f, plus: m[1] === '+' };
}

const roundUp = (mib: number): number => Math.ceil(mib / EXTENT) * EXTENT;
const human = (mib: number): string => (mib >= 1024 ? `${+(mib / 1024).toFixed(2)}g` : `${+mib.toFixed(2)}m`);
const lsSize = (mib: number): string => (mib >= 1024 ? `${+(mib / 1024).toFixed(1)}G` : `${Math.round(mib)}M`);

/** A volume group's size and what its volumes use, in MiB. */
export function vgSpace(s: SimState, vg: string): { size: number; used: number } {
  const g = own(s.lvm.vgs, vg);
  const size = (g?.pvs ?? []).reduce((sum, pv) => sum + Math.floor(((own(s.lvm.disks, pv) ?? 0) - EXTENT) / EXTENT) * EXTENT, 0);
  const used = Object.entries(s.lvm.lvs).filter(([k]) => k.startsWith(`${vg}/`)).reduce((sum, [, lv]) => sum + lv.size, 0);
  return { size, used };
}

/** /dev/vg/lv, /dev/mapper/vg-lv, UUID=..., or a plain disk -> "vg/lv" or the disk; null when unknown. */
export function resolveDevice(s: SimState, dev: string): string | null {
  const d = dev.replace(/^["']|["']$/g, '');
  let m = /^\/dev\/([A-Za-z0-9_.+-]+)\/([A-Za-z0-9_.+-]+)$/.exec(d);
  if (m && has(s.lvm.lvs, `${m[1]}/${m[2]}`) && m[1] !== 'mapper') return `${m[1]}/${m[2]}`;
  m = /^\/dev\/mapper\/([A-Za-z0-9_.+]+?)-([A-Za-z0-9_.+]+)$/.exec(d);
  if (m && has(s.lvm.lvs, `${m[1]}/${m[2]}`)) return `${m[1]}/${m[2]}`;
  m = /^UUID=([0-9a-f-]+)$/i.exec(d);
  if (m) return Object.keys(s.lvm.lvs).find((k) => uuidOf(k) === m![1]!.toLowerCase()) ?? null;
  if (has(s.lvm.disks, d)) return d;
  return null;
}

export const mapperOf = (lv: string): string => `/dev/mapper/${lv.replace('/', '-')}`;

export function uuidOf(name: string): string {
  let h = 0x811c9dc5;
  let g = 0x1234567;
  for (let i = 0; i < name.length; i++) {
    h = Math.imul(h ^ name.charCodeAt(i), 0x01000193) >>> 0;
    g = Math.imul(g ^ name.charCodeAt(i), 0x01000197) >>> 0;
  }
  const hex = (n: number, w: number) => (n >>> 0).toString(16).padStart(8, '0').slice(0, w);
  return `${hex(h, 8)}-${hex(g, 4)}-${hex(h ^ g, 4)}-${hex(Math.imul(g, 7), 4)}-${hex(Math.imul(h, 13), 8)}${hex(g >>> 3, 4)}`;
}

/** Where a volume or device is mounted now, or ''. */
export const mountedAt = (s: SimState, path: string): string => s.mounts.find((m) => m.path === path)?.device ?? '';

/**
 * Does /etc/fstab mount this path from a volume that exists and has a file system of the type the line
 * names (or auto)? Several spellings count: /dev/vg/lv, /dev/mapper/vg-lv, UUID=.
 */
export function fstabMounts(s: SimState, path: string): boolean {
  const n = s.fs['/etc/fstab'];
  if (n?.type !== 'file') return false;
  return (n.content ?? '').split('\n').some((line) => {
    const f = line.trim().split(/\s+/);
    if (f.length < 3 || f[0]!.startsWith('#') || f[1] !== path) return false;
    const lv = resolveDevice(s, f[0]!);
    const fs = lv ? own(s.lvm.lvs, lv)?.fs : undefined;
    return fs !== undefined && (f[2] === fs || f[2] === 'auto');
  });
}

// ------------------------------------------------------------------ LVM

const pvcreate: Command = (ctx, args) => {
  if (!ctx.root) return ROOT_ONLY('pvcreate');
  const devs = args.filter((a) => !a.startsWith('-'));
  if (devs.length === 0) return fail(['  No devices specified.', '  Run `pvcreate --help\' for more information.'], 3);
  const out: string[] = [];
  for (const d of devs) {
    if (!has(ctx.s.lvm.disks, d)) return fail([`  Cannot use ${d}: device not found`], 5);
    if (ctx.s.lvm.pvs.includes(d)) return fail([`  Can't initialize physical volume "${d}" of volume group "${vgOfPv(ctx.s, d) ?? ''}" without -ff`, `  ${d}: physical volume not initialized.`], 5);
    ctx.s.lvm.pvs.push(d);
    out.push(`  Physical volume "${d}" successfully created.`);
  }
  return ok(out);
};

const vgOfPv = (s: SimState, pv: string): string | undefined => Object.entries(s.lvm.vgs).find(([, g]) => g.pvs.includes(pv))?.[0];

const vgcreate: Command = (ctx, args) => {
  if (!ctx.root) return ROOT_ONLY('vgcreate');
  const words = args.filter((a, i) => !a.startsWith('-') && args[i - 1] !== '-s');
  const [name, ...pvs] = words;
  if (!name || pvs.length === 0) return fail(['  No command with matching syntax recognised.  Run \'vgcreate --help\' for more information.'], 3);
  if (has(ctx.s.lvm.vgs, name)) return fail([`  A volume group called ${name} already exists.`], 5);
  if (!/^[A-Za-z0-9_.+-]+$/.test(name)) return fail([`  Volume group name "${name}" has invalid characters.`], 3);
  const out: string[] = [];
  for (const pv of pvs) {
    if (!has(ctx.s.lvm.disks, pv)) return fail([`  Cannot use ${pv}: device not found`], 5);
    if (vgOfPv(ctx.s, pv)) return fail([`  Physical volume '${pv}' is already in volume group '${vgOfPv(ctx.s, pv)}'`], 5);
    // vgcreate initialises a disk that is not a physical volume yet, as the real one does
    if (!ctx.s.lvm.pvs.includes(pv)) {
      ctx.s.lvm.pvs.push(pv);
      out.push(`  Physical volume "${pv}" successfully created.`);
    }
  }
  setOwn(ctx.s.lvm.vgs, name, { pvs: [...pvs] });
  out.push(`  Volume group "${name}" successfully created`);
  return ok(out);
};

const vgextend: Command = (ctx, args) => {
  if (!ctx.root) return ROOT_ONLY('vgextend');
  const [name, ...pvs] = args.filter((a) => !a.startsWith('-'));
  const g = name ? own(ctx.s.lvm.vgs, name) : undefined;
  if (!name || !g) return fail([`  Volume group "${name ?? ''}" not found`, `  Cannot process volume group ${name ?? ''}`], 5);
  for (const pv of pvs) {
    if (!has(ctx.s.lvm.disks, pv)) return fail([`  Cannot use ${pv}: device not found`], 5);
    if (vgOfPv(ctx.s, pv)) return fail([`  Physical volume '${pv}' is already in volume group '${vgOfPv(ctx.s, pv)}'`], 5);
    if (!ctx.s.lvm.pvs.includes(pv)) ctx.s.lvm.pvs.push(pv);
    g.pvs.push(pv);
  }
  return ok([`  Volume group "${name}" successfully extended`]);
};

const lvcreate: Command = (ctx, args) => {
  if (!ctx.root) return ROOT_ONLY('lvcreate');
  let size: string | undefined;
  let extents: string | undefined;
  let name: string | undefined;
  const rest: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i]!;
    if (a === '-L' || a === '--size') size = args[++i];
    else if (a.startsWith('-L') && a.length > 2) size = a.slice(2);
    else if (a === '-l' || a === '--extents') extents = args[++i];
    else if (a.startsWith('-l') && a.length > 2) extents = a.slice(2);
    else if (a === '-n' || a === '--name') name = args[++i];
    else if (a.startsWith('-n') && a.length > 2) name = a.slice(2);
    else if (a === '-y' || a === '--yes') continue;
    else if (a.startsWith('-')) return fail([`lvcreate: unrecognized option '${a}'`], 3);
    else rest.push(a);
  }
  const vg = rest[0];
  if (!vg || (!size && !extents)) return fail(['  Please specify either size or extents but not both.', '  Run `lvcreate --help\' for more information.'], 3);
  if (!has(ctx.s.lvm.vgs, vg)) return fail([`  Volume group "${vg}" not found`, `  Cannot process volume group ${vg}`], 5);
  const lv = name ?? `lvol${Object.keys(ctx.s.lvm.lvs).filter((k) => k.startsWith(`${vg}/`)).length}`;
  if (!/^[A-Za-z0-9_.+-]+$/.test(lv)) return fail([`  Logical volume name "${lv}" is invalid.`], 3);
  if (has(ctx.s.lvm.lvs, `${vg}/${lv}`)) return fail([`  Logical Volume "${lv}" already exists in volume group "${vg}"`], 5);
  const { size: total, used } = vgSpace(ctx.s, vg);
  const free = total - used;
  let mib: number;
  const out: string[] = [];
  if (size) {
    const z = sizeArg(size);
    if (!z || z.plus) return fail([`  Invalid argument for --size: ${size}`], 3);
    mib = roundUp(z.mib);
    if (mib !== z.mib) out.push(`  Rounding up size to full physical extent ${human(mib)}.`);
  } else {
    const m = /^(\d+)(%FREE|%VG)?$/.exec(extents!);
    if (!m) return fail([`  Invalid argument for --extents: ${extents}`], 3);
    const n = Number(m[1]);
    mib = m[2] === '%FREE' ? Math.floor((free * n) / 100 / EXTENT) * EXTENT : m[2] === '%VG' ? Math.floor((total * n) / 100 / EXTENT) * EXTENT : n * EXTENT;
  }
  if (mib <= 0) return fail(['  Size must be greater than zero.'], 3);
  if (mib > free) return fail([`  Volume group "${vg}" has insufficient free space (${free / EXTENT} extents): ${mib / EXTENT} required.`], 5);
  setOwn(ctx.s.lvm.lvs, `${vg}/${lv}`, { size: mib });
  out.push(`  Logical volume "${lv}" created.`);
  return ok(out);
};

const lvextend: Command = (ctx, args) => {
  if (!ctx.root) return ROOT_ONLY('lvextend');
  let size: string | undefined;
  let extents: string | undefined;
  let resize = false;
  const rest: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i]!;
    if (a === '-L' || a === '--size') size = args[++i];
    else if (a.startsWith('-L') && a.length > 2) size = a.slice(2);
    else if (a === '-l' || a === '--extents') extents = args[++i];
    else if (a === '-r' || a === '--resizefs') resize = true;
    else if (/^-r?L/.test(a)) {
      resize ||= a.includes('r');
      size = a.slice(a.indexOf('L') + 1) || args[++i];
    } else if (!a.startsWith('-')) rest.push(a);
  }
  const target = rest[0] ? resolveDevice(ctx.s, rest[0]) : null;
  const lv = target ? own(ctx.s.lvm.lvs, target) : undefined;
  if (!target || !lv) return fail([`  Failed to find logical volume "${rest[0] ?? ''}"`], 5);
  const vg = target.split('/')[0]!;
  const { size: total, used } = vgSpace(ctx.s, vg);
  let want: number;
  if (size) {
    const z = sizeArg(size);
    if (!z) return fail([`  Invalid argument for --size: ${size}`], 3);
    want = roundUp(z.plus ? lv.size + z.mib : z.mib);
  } else if (extents) {
    const m = /^\+?(\d+)(%FREE)?$/.exec(extents);
    if (!m) return fail([`  Invalid argument for --extents: ${extents}`], 3);
    want = m[2] ? lv.size + Math.floor(((total - used) * Number(m[1])) / 100 / EXTENT) * EXTENT : extents.startsWith('+') ? lv.size + Number(m[1]) * EXTENT : Number(m[1]) * EXTENT;
  } else return fail(['  Please specify either size or extents.'], 3);
  if (want <= lv.size) return fail([`  New size given (${want / EXTENT} extents) not larger than existing size (${lv.size / EXTENT} extents)`], 5);
  if (want - lv.size > total - used) return fail([`  Insufficient free space: ${(want - lv.size) / EXTENT} extents needed, but only ${(total - used) / EXTENT} available`], 5);
  const name = target.split('/')[1]!;
  const out = [`  Size of logical volume ${target} changed from ${human(lv.size)} (${lv.size / EXTENT} extents) to ${human(want)} (${want / EXTENT} extents).`, `  Logical volume ${target} successfully resized.`];
  lv.size = want;
  const m = ctx.s.mounts.find((x) => x.device === mapperOf(target));
  if (resize && lv.fs) {
    if (lv.fs === 'xfs') out.push(`meta-data=${mapperOf(target)}     isize=512    agcount=4, agsize=${(want * 64)} blks`, `data blocks changed from ${(want - 1) * 256} to ${want * 256}`);
    else out.push(`resize2fs 1.46.5 (30-Dec-2021)`, `The filesystem on ${mapperOf(target)} is now ${want * 256} (4k) blocks long.`);
    if (m) m.size = want * 1024 * 1024;
  }
  void name;
  return ok(out);
};

const lvremove: Command = (ctx, args) => {
  if (!ctx.root) return ROOT_ONLY('lvremove');
  const target = args.find((a) => !a.startsWith('-'));
  const lv = target ? resolveDevice(ctx.s, target) : null;
  if (!lv || !has(ctx.s.lvm.lvs, lv)) return fail([`  Failed to find logical volume "${target ?? ''}"`], 5);
  if (ctx.s.mounts.some((m) => m.device === mapperOf(lv))) return fail([`  Logical volume ${lv} contains a filesystem in use.`], 5);
  delete ctx.s.lvm.lvs[lv];
  return ok([`  Logical volume "${lv.split('/')[1]}" successfully removed.`]);
};

const pvs: Command = (ctx) =>
  ok([
    '  PV         VG     Fmt  Attr PSize    PFree',
    ...ctx.s.lvm.pvs.map((pv) => {
      const vg = vgOfPv(ctx.s, pv);
      const size = Math.floor(((own(ctx.s.lvm.disks, pv) ?? 0) - EXTENT) / EXTENT) * EXTENT;
      const free = vg ? Math.max(0, size - Math.min(size, vgSpace(ctx.s, vg).used)) : size;
      return `  ${pv.padEnd(10)} ${(vg ?? '').padEnd(6)} lvm2 a--  ${(`<${human(size)}`).padStart(8)} ${(`<${human(free)}`).padStart(8)}`;
    }),
  ]);

const vgs: Command = (ctx) =>
  ok([
    '  VG     #PV #LV #SN Attr   VSize    VFree',
    ...Object.entries(ctx.s.lvm.vgs).map(([name, g]) => {
      const { size, used } = vgSpace(ctx.s, name);
      const lvCount = Object.keys(ctx.s.lvm.lvs).filter((k) => k.startsWith(`${name}/`)).length;
      return `  ${name.padEnd(6)} ${String(g.pvs.length).padStart(3)} ${String(lvCount).padStart(3)}   0 wz--n- ${(`<${human(size)}`).padStart(8)} ${(`<${human(size - used)}`).padStart(8)}`;
    }),
  ]);

const lvs: Command = (ctx) =>
  ok([
    '  LV   VG     Attr       LSize   Pool Origin Data%  Meta%  Move Log Cpy%Sync Convert',
    ...Object.entries(ctx.s.lvm.lvs).map(([k, lv]) => {
      const [vg, name] = k.split('/') as [string, string];
      return `  ${name.padEnd(4)} ${vg.padEnd(6)} -wi-${ctx.s.mounts.some((m) => m.device === mapperOf(k)) ? 'ao' : 'a-'}---- ${human(lv.size).padStart(7)}`;
    }),
  ]);

const mkfs = (fixed?: string): Command => (ctx, args) => {
  let type = fixed;
  const words: string[] = [];
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '-t') type = args[++i];
    else if (args[i] === '-f' || args[i] === '-F' || args[i] === '-q') continue;
    else if (!args[i]!.startsWith('-')) words.push(args[i]!);
  }
  const dev = words[0];
  if (!type) type = 'ext2';
  if (!['xfs', 'ext4', 'ext3', 'ext2', 'vfat'].includes(type)) return fail([`mkfs: failed to execute mkfs.${type}: No such file or directory`], 1);
  if (!dev) return fail([`Usage: mkfs.${type} [options] device`], 1);
  if (!ctx.root) return fail([`mkfs.${type}: cannot open ${dev}: Permission denied`], 1);
  const lv = resolveDevice(ctx.s, dev);
  if (!lv || !has(ctx.s.lvm.lvs, lv)) return fail([`mkfs.${type}: cannot open ${dev}: No such file or directory`], 1);
  const v = own(ctx.s.lvm.lvs, lv)!;
  if (v.fs && !args.includes('-f') && !args.includes('-F') && type === 'xfs') return fail([`mkfs.xfs: ${dev} appears to contain an existing filesystem (${v.fs}).`, 'mkfs.xfs: Use the -f option to force overwrite.'], 1);
  if (ctx.s.mounts.some((m) => m.device === mapperOf(lv))) return fail([`mkfs.${type}: ${dev} contains a mounted filesystem`], 1);
  v.fs = type;
  const blocks = v.size * 256;
  return ok(
    type === 'xfs'
      ? [`meta-data=${dev.padEnd(22)} isize=512    agcount=4, agsize=${blocks / 4} blks`, `data     =${''.padEnd(22)} bsize=4096   blocks=${blocks}, imaxpct=25`, 'naming   =version 2              bsize=4096   ascii-ci=0, ftype=1', 'log      =internal log           bsize=4096   blocks=16384, version=2', 'realtime =none                   extsz=4096   blocks=0, rtextents=0']
      : ['mke2fs 1.46.5 (30-Dec-2021)', `Creating filesystem with ${blocks} 4k blocks and ${blocks / 4} inodes`, `Filesystem UUID: ${uuidOf(lv)}`, 'Allocating group tables: done', 'Writing inode tables: done', 'Creating journal (16384 blocks): done', 'Writing superblocks and filesystem accounting information: done'],
  );
};

const blkid: Command = (ctx, args) => {
  const want = args.filter((a) => !a.startsWith('-'));
  const rows = Object.entries(ctx.s.lvm.lvs)
    .filter(([, v]) => v.fs)
    .map(([k, v]) => ({ dev: mapperOf(k), line: `${mapperOf(k)}: UUID="${uuidOf(k)}" BLOCK_SIZE="${v.fs === 'xfs' ? 512 : 4096}" TYPE="${v.fs}"` }));
  const shown = want.length === 0 ? rows : rows.filter((r) => want.some((w) => resolveDevice(ctx.s, w) === resolveDevice(ctx.s, r.dev)));
  return shown.length > 0 ? ok(shown.map((r) => r.line)) : { out: [], exit: 2, fail: false };
};

/** Mount one volume at a folder: it joins the mounts (df), sized as the volume. */
function mountOne(ctx: Ctx, dev: string, dir: string, type?: string): string | null {
  const lv = resolveDevice(ctx.s, dev);
  if (!lv || !has(ctx.s.lvm.lvs, lv)) return `mount: ${dir}: special device ${dev} does not exist.`;
  const v = own(ctx.s.lvm.lvs, lv)!;
  if (!v.fs) return `mount: ${dir}: wrong fs type, bad option, bad superblock on ${mapperOf(lv)}, missing codepage or helper program, or other error.`;
  if (type && type !== 'auto' && type !== v.fs) return `mount: ${dir}: wrong fs type, bad option, bad superblock on ${mapperOf(lv)}, missing codepage or helper program, or other error.`;
  const p = abs(ctx, dir);
  if (!isDir(ctx.s, p)) return `mount: ${dir}: mount point does not exist.`;
  if (ctx.s.mounts.some((m) => m.path === p)) return ctx.s.mounts.find((m) => m.path === p)!.device === mapperOf(lv) ? null : `mount: ${dir}: ${mapperOf(lv)} already mounted or mount point busy.`;
  ctx.s.mounts.push({ path: p, device: mapperOf(lv), size: v.size * 1024 * 1024, baseUsed: Math.min(v.size, 40) * 1024 * 1024 / 10 });
  return null;
}

const mount: Command = (ctx, args) => {
  const words = args.filter((a, i) => !a.startsWith('-') && args[i - 1] !== '-t' && args[i - 1] !== '-o');
  const type = args.includes('-t') ? args[args.indexOf('-t') + 1] : undefined;
  if (args.includes('-a')) {
    if (!ctx.root) return fail(['mount: only root can use "--all" option'], 1);
    const n = ctx.s.fs['/etc/fstab'];
    const out: string[] = [];
    for (const line of n?.type === 'file' ? (n.content ?? '').split('\n') : []) {
      const f = line.trim().split(/\s+/);
      if (f.length < 3 || f[0]!.startsWith('#') || f[2] === 'swap' || f[1] === '/' || ctx.s.mounts.some((m) => m.path === f[1])) continue;
      if (!f[0]!.startsWith('/dev/') && !f[0]!.startsWith('UUID=')) continue;
      const e = mountOne(ctx, f[0]!, f[1]!, f[2]);
      if (e) out.push(e);
    }
    return out.length > 0 ? fail(out, 32) : ok();
  }
  if (words.length === 0) {
    return ok(ctx.s.mounts.map((m) => `${m.device} on ${m.path} type ${m.device.startsWith('/dev/mapper/') ? (own(ctx.s.lvm.lvs, resolveDevice(ctx.s, m.device) ?? '')?.fs ?? 'xfs') : 'xfs'} (rw,relatime,seclabel)`));
  }
  if (!ctx.root) return fail(['mount: only root can do that'], 1);
  let dev = words[0]!;
  let dir = words[1];
  if (!dir) {
    // mount /mnt/data: the device from /etc/fstab
    const n = ctx.s.fs['/etc/fstab'];
    const line = n?.type === 'file' ? (n.content ?? '').split('\n').map((l) => l.trim().split(/\s+/)).find((f) => f[1] === abs(ctx, dev)) : undefined;
    if (!line) return fail([`mount: ${dev}: can't find in /etc/fstab.`], 1);
    dir = line[1]!;
    dev = line[0]!;
  }
  const e = mountOne(ctx, dev, dir, type);
  return e ? fail([e], 32) : ok();
};

const umount: Command = (ctx, args) => {
  if (!ctx.root) return fail(['umount: only root can do that'], 1);
  const what = args.find((a) => !a.startsWith('-'));
  if (!what) return fail(['Usage: umount <directory|device>'], 1);
  const p = abs(ctx, what);
  const i = ctx.s.mounts.findIndex((m) => (m.path === p || m.device === what || resolveDevice(ctx.s, what) === resolveDevice(ctx.s, m.device)) && m.device.startsWith('/dev/mapper/'));
  if (i < 0) return fail([`umount: ${what}: not mounted.`], 32);
  if (isUnder(ctx.s.cwd, ctx.s.mounts[i]!.path)) return fail([`umount: ${ctx.s.mounts[i]!.path}: target is busy.`], 32);
  ctx.s.mounts.splice(i, 1);
  return ok();
};

const findmnt: Command = (ctx, args) => {
  const want = args.find((a) => !a.startsWith('-'));
  const rows = ctx.s.mounts.filter((m) => !want || m.path === abs(ctx, want));
  if (rows.length === 0) return { out: [], exit: 1, fail: false };
  return ok(['TARGET      SOURCE                 FSTYPE OPTIONS', ...rows.map((m) => `${m.path.padEnd(11)} ${m.device.padEnd(22)} ${(m.device.startsWith('/dev/mapper/') ? (own(ctx.s.lvm.lvs, resolveDevice(ctx.s, m.device) ?? '')?.fs ?? 'xfs') : 'xfs').padEnd(6)} rw,relatime,seclabel`)]);
};

const lsblk: Command = (ctx) => {
  const out = ['NAME            MAJ:MIN RM  SIZE RO TYPE MOUNTPOINTS'];
  const root = ctx.s.mounts.find((m) => m.path === '/');
  out.push(`vda             252:0    0 ${lsSize((root?.size ?? 0) / 1024 / 1024).padStart(4)}  0 disk`, `└─vda1          252:1    0 ${lsSize((root?.size ?? 0) / 1024 / 1024).padStart(4)}  0 part /`);
  Object.keys(ctx.s.lvm.disks).sort().forEach((d, i) => {
    out.push(`${basename(d).padEnd(15)} 252:${16 * (i + 1)}   0 ${lsSize(own(ctx.s.lvm.disks, d)!).padStart(4)}  0 disk`);
    const vg = vgOfPv(ctx.s, d);
    const lvsHere = vg ? Object.entries(ctx.s.lvm.lvs).filter(([k]) => k.startsWith(`${vg}/`)) : [];
    lvsHere.forEach(([k, lv], j) => {
      const at = ctx.s.mounts.find((m) => m.device === mapperOf(k))?.path ?? '';
      out.push(`${j === lvsHere.length - 1 ? '└─' : '├─'}${k.replace('/', '-').padEnd(13)} 253:${j}    0 ${lsSize(lv.size).padStart(4)}  0 lvm  ${at}`.trimEnd());
    });
  });
  return ok(out);
};

// ------------------------------------------------------------------ tar and gzip

const TAR_HEAD = 'NINES-TAR v1 (a simulated archive; tar -tf lists it)';

interface TarEntry {
  path: string;
  dir?: true;
  content?: string;
}

/** How an archive this terminal made was compressed: gzip, bzip2, xz, or "" (none, or no archive). */
export function tarCompression(s: SimState, path: string): string {
  const n = s.fs[path];
  if (n?.type !== 'file' || !(n.content ?? '').startsWith(TAR_HEAD)) return '';
  try {
    const data = JSON.parse((n.content ?? '').slice(TAR_HEAD.length + 1)) as { compression?: unknown };
    return typeof data.compression === 'string' ? data.compression : '';
  } catch {
    return '';
  }
}

/** The members of an archive this terminal made, or null when the file is not one. */
export function tarEntries(s: SimState, path: string): TarEntry[] | null {
  const n = s.fs[path];
  if (n?.type !== 'file' || !(n.content ?? '').startsWith(TAR_HEAD)) return null;
  try {
    const data = JSON.parse((n.content ?? '').slice(TAR_HEAD.length + 1)) as { entries?: TarEntry[] };
    return Array.isArray(data.entries) ? data.entries.filter((e) => typeof e.path === 'string') : null;
  } catch {
    return null;
  }
}

const tar: Command = (ctx, args) => {
  let mode: 'c' | 't' | 'x' | null = null;
  let file: string | undefined;
  let zip: string | null = null;
  let dir: string | undefined;
  let verbose = false;
  const operands: string[] = [];
  const takeOpts = (cluster: string, i: number): number => {
    for (let k = 0; k < cluster.length; k++) {
      const c = cluster[k]!;
      if (c === 'c' || c === 't' || c === 'x') mode = c;
      else if (c === 'z') zip = 'gzip';
      else if (c === 'j') zip = 'bzip2';
      else if (c === 'J') zip = 'xz';
      else if (c === 'v') verbose = true;
      else if (c === 'f') {
        if (k < cluster.length - 1) {
          file = cluster.slice(k + 1);
          return i;
        }
        file = args[++i];
      } else if (c === 'C') dir = args[++i];
      else if (c === 'p' || c === 'P') continue;
      else throw new Error(`tar: invalid option -- '${c}'`);
    }
    return i;
  };
  try {
    for (let i = 0; i < args.length; i++) {
      const a = args[i]!;
      if (a === '--gzip') zip = 'gzip';
      else if (a.startsWith('--file=')) file = a.slice(7);
      else if (a === '--create') mode = 'c';
      else if (a === '--list') mode = 't';
      else if (a === '--extract') mode = 'x';
      else if (a.startsWith('--directory=')) dir = a.slice(12);
      else if (a.startsWith('-')) i = takeOpts(a.slice(1), i);
      else if (i === 0 && /^[ctxzjJvfCpP]+$/.test(a)) i = takeOpts(a, i);
      else operands.push(a);
    }
  } catch (e) {
    return fail([(e as Error).message, "Try 'tar --help' or 'tar --usage' for more information."], 2);
  }
  if (mode === null) return fail(["tar: You must specify one of the '-Acdtrux', '--delete' or '--test-label' options", "Try 'tar --help' or 'tar --usage' for more information."], 2);
  if (!file) return fail(['tar: Refusing to write archive contents to terminal (missing -f option?)', 'tar: Error is not recoverable: exiting now'], 2);
  const archive = abs(ctx, file);
  if (mode === 'c') {
    if (operands.length === 0) return fail(['tar: Cowardly refusing to create an empty archive', "Try 'tar --help' or 'tar --usage' for more information."], 2);
    const out: string[] = [];
    const entries: TarEntry[] = [];
    let stripped = false;
    // -C changes the folder relative operands start from, before the archive is made
    const base = dir ? abs(ctx, dir) : ctx.s.cwd;
    if (!isDir(ctx.s, base)) return fail([`tar: ${dir}: Cannot open: No such file or directory`, 'tar: Error is not recoverable: exiting now'], 2);
    for (const op of operands) {
      const p = op.startsWith('/') ? normalize(op) : normalize(join(base, op));
      if (!ctx.s.fs[p]) {
        out.push(`tar: ${op}: Cannot stat: No such file or directory`);
        continue;
      }
      for (const k of subtree(ctx.s, p).sort()) {
        if (k === archive) continue;
        // a member is named as typed (relative to where tar started); a leading / or ../ is dropped
        let rel: string;
        if (!op.startsWith('/') && (k === base || isUnder(k, base))) rel = k === base ? '.' : k.slice(base === '/' ? 1 : base.length + 1);
        else {
          rel = k.slice(1);
          stripped = true;
        }
        if (rel === '') rel = '.';
        const n = ctx.s.fs[k]!;
        entries.push(n.type === 'dir' ? { path: `${rel}/`, dir: true } : { path: rel, ...(n.content !== undefined ? { content: n.content } : {}) });
        if (verbose) out.push(n.type === 'dir' ? `${rel}/` : rel);
      }
    }
    if (entries.length > 2000) return fail(['tar: archive too large for this terminal (2000 entries)'], 2);
    const body = `${TAR_HEAD}\n${JSON.stringify({ compression: zip, entries })}`;
    if (!ctx.s.fs[dirname(archive)]) return fail([`tar: ${file}: Cannot open: No such file or directory`, 'tar: Error is not recoverable: exiting now'], 2);
    writeFile(ctx.s.fs, archive, body, Math.max(1, Math.round(body.length / (zip ? 4 : 1))));
    if (stripped) out.unshift("tar: Removing leading `/' from member names");
    return out.some((l) => l.includes('Cannot stat')) ? { out, exit: 2, fail: true } : ok(out);
  }
  const entries = tarEntries(ctx.s, archive);
  if (!ctx.s.fs[archive]) return fail([`tar: ${file}: Cannot open: No such file or directory`, 'tar: Error is not recoverable: exiting now'], 2);
  if (!entries) return fail(['tar: This does not look like a tar archive', 'tar: Exiting with failure status due to previous errors'], 2);
  if (mode === 't') return ok(entries.map((e) => e.path));
  const into = dir ? abs(ctx, dir) : ctx.s.cwd;
  if (!isDir(ctx.s, into)) return fail([`tar: ${dir ?? into}: Cannot open: No such file or directory`], 2);
  const out: string[] = [];
  for (const e of entries) {
    // members land inside the target folder, never above it (a ../ member stays inside)
    const p = normalize(join(into, normalize('/' + e.path).slice(1) || '.'));
    if (p !== into && !isUnder(p, into)) continue;
    if (e.dir) {
      if (!ctx.s.fs[p]) ctx.s.fs[p] = { type: 'dir' };
    } else writeFile(ctx.s.fs, p, e.content ?? '');
    if (verbose) out.push(e.path);
  }
  return ok(out);
};

const GZ_HEAD = 'NINES-GZIP v1\n';

const gzip = (decompress: boolean): Command => (ctx, args) => {
  const d = decompress || args.includes('-d');
  const keep = args.includes('-k') || args.includes('--keep');
  const files = args.filter((a) => !a.startsWith('-'));
  if (files.length === 0) return fail([`${d ? 'gunzip' : 'gzip'}: compressed data not written to a terminal.`], 1);
  const out: string[] = [];
  for (const f of files) {
    const p = abs(ctx, f);
    const n = ctx.s.fs[p];
    if (!n || n.type !== 'file') {
      out.push(`gzip: ${f}: No such file or directory`);
      continue;
    }
    if (d) {
      if (!p.endsWith('.gz')) {
        out.push(`gzip: ${f}: unknown suffix -- ignored`);
        continue;
      }
      const body = (n.content ?? '').startsWith(GZ_HEAD) ? (n.content ?? '').slice(GZ_HEAD.length) : (n.content ?? '');
      writeFile(ctx.s.fs, p.slice(0, -3), body);
    } else {
      if (p.endsWith('.gz')) {
        out.push(`gzip: ${f} already has .gz suffix -- unchanged`);
        continue;
      }
      const body = GZ_HEAD + (n.content ?? '');
      writeFile(ctx.s.fs, `${p}.gz`, body, Math.max(1, Math.round(n.size / 3)));
    }
    if (!keep) delete ctx.s.fs[p];
  }
  return out.length > 0 ? fail(out) : ok();
};

const zcat: Command = (ctx, args) => {
  const out: string[] = [];
  for (const f of args.filter((a) => !a.startsWith('-'))) {
    const n = ctx.s.fs[abs(ctx, f)];
    if (n?.type !== 'file') return fail([`gzip: ${f}: No such file or directory`]);
    out.push(...((n.content ?? '').replace(GZ_HEAD, '').replace(/\n$/, '').split('\n')));
  }
  return ok(out);
};

/** The human size of a mount, for df's new rows. */
export const mountSize = (bytes: number): string => formatHuman(bytes);

export const STORAGE_COMMANDS: Record<string, Command> = {
  lsblk,
  pvcreate,
  pvs,
  vgcreate,
  vgextend,
  vgs,
  lvcreate,
  lvextend,
  lvremove,
  lvs,
  mkfs: mkfs(),
  'mkfs.xfs': mkfs('xfs'),
  'mkfs.ext4': mkfs('ext4'),
  blkid,
  mount,
  umount,
  findmnt,
  tar,
  gzip: gzip(false),
  gunzip: gzip(true),
  zcat,
};
