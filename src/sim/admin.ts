// What an RHCSA-style machine keeps besides its files (DESIGN.md, Certificates; Mark, 30 Nov 2026:
// "an actual terminal exam (hands on)"): users and groups (read from and written to /etc/passwd and
// /etc/group, as the real tools do), modes, owners and ACLs on paths, SELinux file contexts, and the
// services a package brings. Pure functions over SimState, shared by the commands
// (src/sim/shell/admin.ts) and Ansible's modules (src/sim/ansible.ts), so both change a machine the
// same way and the facts read one truth.

import { own } from '../rules/own';
import { dirname, isUnder, normalize } from './path';
import { utf8Length } from './size';
import { type FsNode, type SimState, writeFile } from './state';

// ------------------------------------------------------------------ users and groups

export interface PasswdEntry {
  name: string;
  uid: number;
  gid: number;
  gecos: string;
  home: string;
  shell: string;
}

export interface GroupEntry {
  name: string;
  gid: number;
  members: string[];
}

const text = (s: SimState, p: string): string => {
  const n = s.fs[p];
  return n?.type === 'file' ? (n.content ?? '') : '';
};

export function passwd(s: SimState): PasswdEntry[] {
  return text(s, '/etc/passwd')
    .split('\n')
    .filter((l) => l.includes(':'))
    .map((l) => {
      const [name = '', , uid = '0', gid = '0', gecos = '', home = '', shell = ''] = l.split(':');
      return { name, uid: Number(uid), gid: Number(gid), gecos, home, shell };
    });
}

export function groups(s: SimState): GroupEntry[] {
  return text(s, '/etc/group')
    .split('\n')
    .filter((l) => l.includes(':'))
    .map((l) => {
      const [name = '', , gid = '0', members = ''] = l.split(':');
      return { name, gid: Number(gid), members: members.split(',').filter((m) => m !== '') };
    });
}

export const userOf = (s: SimState, name: string): PasswdEntry | undefined => passwd(s).find((u) => u.name === name);
export const groupOf = (s: SimState, name: string): GroupEntry | undefined => groups(s).find((g) => g.name === name);

/** The user's groups: the primary one (by gid) and every group that lists them. */
export function groupsOfUser(s: SimState, user: string): string[] {
  const u = userOf(s, user);
  if (!u) return [];
  const all = groups(s);
  const primary = all.find((g) => g.gid === u.gid)?.name;
  return [...(primary ? [primary] : []), ...all.filter((g) => g.members.includes(user) && g.name !== primary).map((g) => g.name)];
}

function writeLines(s: SimState, path: string, lines: string[]): void {
  writeFile(s.fs, path, lines.join('\n') + '\n');
}

function savePasswd(s: SimState, users: PasswdEntry[]): void {
  writeLines(s, '/etc/passwd', users.map((u) => `${u.name}:x:${u.uid}:${u.gid}:${u.gecos}:${u.home}:${u.shell}`));
}

function saveGroups(s: SimState, gs: GroupEntry[]): void {
  writeLines(s, '/etc/group', gs.map((g) => `${g.name}:x:${g.gid}:${g.members.join(',')}`));
}

const NAME_OK = /^[a-z_][a-z0-9_-]{0,31}$/;

/** The next free id from 1000 up (65534 is nobody's). */
function nextId(used: number[]): number {
  let id = 1000;
  while (used.includes(id)) id++;
  return id;
}

export type AdminError = string;

export function addGroup(s: SimState, name: string, gid?: number, system = false): AdminError | null {
  if (!NAME_OK.test(name)) return `groupadd: '${name}' is not a valid group name`;
  const gs = groups(s);
  if (gs.some((g) => g.name === name)) return `groupadd: group '${name}' already exists`;
  if (gid !== undefined && gs.some((g) => g.gid === gid)) return `groupadd: GID '${gid}' already exists`;
  const id = gid ?? (system ? Math.max(200, ...gs.filter((g) => g.gid < 1000).map((g) => g.gid + 1)) : nextId(gs.map((g) => g.gid)));
  saveGroups(s, [...gs, { name, gid: id, members: [] }]);
  return null;
}

export interface UserOptions {
  uid?: number;
  /** primary group name; without it a group of the user's own name (as useradd does on such a machine) */
  group?: string;
  groups?: string[];
  shell?: string;
  home?: string;
  comment?: string;
  /** create the home directory */
  createHome?: boolean;
}

export function addUser(s: SimState, name: string, o: UserOptions = {}): AdminError | null {
  if (!NAME_OK.test(name)) return `useradd: invalid user name '${name}'`;
  const users = passwd(s);
  if (users.some((u) => u.name === name)) return `useradd: user '${name}' already exists`;
  if (o.uid !== undefined && users.some((u) => u.uid === o.uid)) return `useradd: UID ${o.uid} is not unique`;
  for (const g of o.groups ?? []) if (!groupOf(s, g)) return `useradd: group '${g}' does not exist`;
  if (o.group !== undefined && !groupOf(s, o.group)) return `useradd: group '${o.group}' does not exist`;
  const uid = o.uid ?? nextId(users.map((u) => u.uid));
  let gid: number;
  if (o.group !== undefined) gid = groupOf(s, o.group)!.gid;
  else {
    const gs = groups(s);
    gid = gs.some((g) => g.gid === uid) ? nextId(gs.map((g) => g.gid)) : uid;
    saveGroups(s, [...gs, { name, gid, members: [] }]);
  }
  const home = normalize(o.home && o.home.startsWith('/') ? o.home : `/home/${name}`);
  savePasswd(s, [...passwd(s), { name, uid, gid, gecos: o.comment ?? '', home, shell: o.shell ?? '/bin/bash' }]);
  if (o.groups && o.groups.length > 0) setGroups(s, name, o.groups, true);
  if (o.createHome !== false && !s.fs[home]) {
    s.fs[home] = { type: 'dir', mode: 0o700, owner: name, group: groupNameOf(s, gid) };
  }
  return null;
}

const groupNameOf = (s: SimState, gid: number): string => groups(s).find((g) => g.gid === gid)?.name ?? String(gid);

/** usermod -G (replace) or -aG (append): the user's supplementary groups. */
export function setGroups(s: SimState, user: string, names: string[], append: boolean): AdminError | null {
  const gs = groups(s);
  for (const n of names) if (!gs.some((g) => g.name === n)) return `usermod: group '${n}' does not exist`;
  saveGroups(
    s,
    gs.map((g) => {
      const want = names.includes(g.name);
      const there = g.members.includes(user);
      if (want && !there) return { ...g, members: [...g.members, user] };
      if (!want && there && !append) return { ...g, members: g.members.filter((m) => m !== user) };
      return g;
    }),
  );
  return null;
}

export function changeUser(s: SimState, user: string, change: { shell?: string; uid?: number; home?: string; comment?: string; group?: string }): AdminError | null {
  const users = passwd(s);
  const u = users.find((x) => x.name === user);
  if (!u) return `usermod: user '${user}' does not exist`;
  if (change.group !== undefined && !groupOf(s, change.group)) return `usermod: group '${change.group}' does not exist`;
  savePasswd(
    s,
    users.map((x) =>
      x.name === user
        ? {
            ...x,
            ...(change.shell !== undefined ? { shell: change.shell } : {}),
            ...(change.uid !== undefined ? { uid: change.uid } : {}),
            ...(change.home !== undefined ? { home: change.home } : {}),
            ...(change.comment !== undefined ? { gecos: change.comment } : {}),
            ...(change.group !== undefined ? { gid: groupOf(s, change.group)!.gid } : {}),
          }
        : x,
    ),
  );
  return null;
}

export function removeUser(s: SimState, user: string, home: boolean): AdminError | null {
  const u = userOf(s, user);
  if (!u) return `userdel: user '${user}' does not exist`;
  // a home that is the root or a system folder is never removed with its user
  const homeDir = normalize(u.home || '/');
  if (home && (homeDir === '/' || /^\/(bin|boot|dev|etc|home|lib|lib64|opt|proc|root|sbin|srv|sys|tmp|usr|var)$/.test(homeDir))) return `userdel: ${homeDir} is not a home directory this game removes; the user stays`;
  savePasswd(s, passwd(s).filter((x) => x.name !== user));
  saveGroups(s, groups(s).filter((g) => !(g.name === user && g.gid === u.gid)).map((g) => ({ ...g, members: g.members.filter((m) => m !== user) })));
  if (home) for (const p of Object.keys(s.fs)) if (p === homeDir || isUnder(p, homeDir)) delete s.fs[p];
  return null;
}

export function removeGroup(s: SimState, name: string): AdminError | null {
  const g = groupOf(s, name);
  if (!g) return `groupdel: group '${name}' does not exist`;
  const primary = passwd(s).find((u) => u.gid === g.gid);
  if (primary) return `groupdel: cannot remove the primary group of user '${primary.name}'`;
  saveGroups(s, groups(s).filter((x) => x.name !== name));
  return null;
}

/** passwd: a password hash in /etc/shadow (never the password itself). */
export function setPassword(s: SimState, user: string): void {
  const lines = text(s, '/etc/shadow').split('\n').filter((l) => l !== '' && !l.startsWith(`${user}:`));
  lines.push(`${user}:$6$nines$${hashOf(user + s.counters.commands)}:20000:0:99999:7:::`);
  writeFile(s.fs, '/etc/shadow', lines.join('\n') + '\n');
  s.fs['/etc/shadow'] = { ...s.fs['/etc/shadow']!, mode: 0, owner: 'root', group: 'root' };
}

function hashOf(seed: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 0x01000193) >>> 0;
  return h.toString(36).padStart(8, 'x');
}

// ------------------------------------------------------------------ modes, owners, ACLs

export const modeOf = (n: FsNode): number => n.mode ?? (n.type === 'dir' ? 0o755 : 0o644);
/** Whose home a path is in (/home/<user>/...), when that user exists: the default owner there. */
function homeOwner(s: SimState | undefined, p: string | undefined): string | undefined {
  const m = p ? /^\/home\/([^/]+)(\/|$)/.exec(p) : null;
  return m && s && passwd(s).some((u) => u.name === m[1]) ? m[1] : undefined;
}
/** The owner and group of a path: what chown set, else the home's user under /home, else root. */
export const ownerOf = (n: FsNode, s?: SimState, p?: string): string => n.owner ?? homeOwner(s, p) ?? 'root';
export const groupOfNode = (n: FsNode, s?: SimState, p?: string): string => n.group ?? homeOwner(s, p) ?? 'root';

/** "drwxrws---": the type and the nine bits, with setuid, setgid and sticky shown as ls does. */
export function modeString(n: FsNode): string {
  const m = modeOf(n);
  const bit = (b: number, c: string) => (m & b ? c : '-');
  const x = (b: number, special: number, on: string, off: string) => (m & special ? (m & b ? on : off) : m & b ? 'x' : '-');
  return (
    (n.type === 'dir' ? 'd' : '-') +
    bit(0o400, 'r') + bit(0o200, 'w') + x(0o100, 0o4000, 's', 'S') +
    bit(0o040, 'r') + bit(0o020, 'w') + x(0o010, 0o2000, 's', 'S') +
    bit(0o004, 'r') + bit(0o002, 'w') + x(0o001, 0o1000, 't', 'T')
  );
}

/** stat's %a: "644", "2770". */
export const modeOctal = (n: FsNode): string => modeOf(n).toString(8);

/**
 * chmod's mode argument on a node's current mode: octal ("2770", "0644") or symbolic ("u+x",
 * "g+s", "o-rwx", "a=r", "+x", "u=rwx,g=rx,o="). Null when it is not a mode.
 */
export function applyChmod(spec: string, current: number, isDir: boolean): number | null {
  if (/^[0-7]{1,4}$/.test(spec)) return parseInt(spec, 8);
  let mode = current;
  for (const clause of spec.split(',')) {
    const m = /^([ugoa]*)([+=-])([rwxXst]*)$/.exec(clause);
    if (!m) return null;
    const who = m[1] === '' || m[1]!.includes('a') ? 'ugo' : m[1]!;
    const op = m[2]!;
    const perms = m[3]!;
    let bits = 0;
    for (const w of who) {
      const shift = w === 'u' ? 6 : w === 'g' ? 3 : 0;
      for (const p of perms) {
        if (p === 'r') bits |= 4 << shift;
        else if (p === 'w') bits |= 2 << shift;
        else if (p === 'x' || (p === 'X' && (isDir || current & 0o111))) bits |= 1 << shift;
        else if (p === 's' && w === 'u') bits |= 0o4000;
        else if (p === 's' && w === 'g') bits |= 0o2000;
        else if (p === 't') bits |= 0o1000;
      }
    }
    if (op === '+') mode |= bits;
    else if (op === '-') mode &= ~bits;
    else {
      let clear = 0;
      for (const w of who) clear |= (w === 'u' ? 0o4700 : w === 'g' ? 0o2070 : 0o1007);
      mode = (mode & ~clear) | bits;
    }
  }
  return mode & 0o7777;
}

/** "rx" or "r-x" -> "r-x"; null when it is not a permission. */
export function aclPerms(p: string): string | null {
  if (/^[rwx-]{3}$/.test(p) && /^[r-][w-][x-]$/.test(p)) return p;
  if (/^[rwxX]*$/.test(p) && p.length <= 3) return `${p.includes('r') ? 'r' : '-'}${p.includes('w') ? 'w' : '-'}${p.includes('x') || p.includes('X') ? 'x' : '-'}`;
  if (/^[0-7]$/.test(p)) {
    const n = Number(p);
    return `${n & 4 ? 'r' : '-'}${n & 2 ? 'w' : '-'}${n & 1 ? 'x' : '-'}`;
  }
  return null;
}

/** setfacl's entry ("u:sarah:rx", "g:ops:rwx", "d:u:sarah:r-x", "m::rx"): the key and the permissions. */
export function aclEntry(spec: string, needPerms: boolean): { key: string; perms: string } | null {
  let rest = spec;
  let def = '';
  if (/^d(efault)?:/.test(rest)) {
    def = 'default:';
    rest = rest.replace(/^d(efault)?:/, '');
  }
  const parts = rest.split(':');
  const kind = { u: 'user', user: 'user', g: 'group', group: 'group', m: 'mask', mask: 'mask', o: 'other', other: 'other' }[parts[0] ?? ''];
  if (!kind) return null;
  const who = parts[1] ?? '';
  if (!needPerms) return { key: `${def}${kind}:${who}`, perms: '' };
  const perms = aclPerms(parts[2] ?? '');
  if (perms === null) return null;
  return { key: `${def}${kind}:${who}`, perms };
}

/** getfacl's lines for a node at a path. */
export function getfacl(p: string, n: FsNode, s?: SimState): string[] {
  const m = modeOf(n);
  const tri = (v: number) => `${v & 4 ? 'r' : '-'}${v & 2 ? 'w' : '-'}${v & 1 ? 'x' : '-'}`;
  const acl = n.acl ?? {};
  const named = Object.entries(acl).filter(([k]) => !k.startsWith('default:') && k !== 'mask:');
  const defaults = Object.entries(acl).filter(([k]) => k.startsWith('default:'));
  const flags = `${m & 0o4000 ? 's' : '-'}${m & 0o2000 ? 's' : '-'}${m & 0o1000 ? 't' : '-'}`;
  const out = [`# file: ${p.replace(/^\//, '')}`, `# owner: ${ownerOf(n, s, p)}`, `# group: ${groupOfNode(n, s, p)}`];
  if (flags !== '---') out.push(`# flags: ${flags}`);
  out.push(`user::${tri(m >> 6)}`);
  for (const [k, v] of named.filter(([k]) => k.startsWith('user:'))) out.push(`${k}:${v}`);
  out.push(`group::${tri(m >> 3)}`);
  for (const [k, v] of named.filter(([k]) => k.startsWith('group:'))) out.push(`${k}:${v}`);
  if (named.length > 0) out.push(`mask::${own(acl, 'mask:') ?? tri(m >> 3)}`);
  out.push(`other::${tri(m)}`);
  if (defaults.length > 0) {
    out.push(`default:user::${tri(m >> 6)}`);
    for (const [k, v] of defaults.filter(([k]) => k.startsWith('default:user:'))) out.push(`${k}:${v}`);
    out.push(`default:group::${tri(m >> 3)}`);
    for (const [k, v] of defaults.filter(([k]) => k.startsWith('default:group:'))) out.push(`${k}:${v}`);
    out.push(`default:mask::rwx`, `default:other::${tri(m)}`);
  }
  out.push('');
  return out;
}

/** The permissions an ACL gives one user or group ("user:sarah"): "r-x", or "" without an entry. */
export function aclOf(n: FsNode | undefined, who: string): string {
  return n ? (own(n.acl ?? {}, who) ?? '') : '';
}

// ------------------------------------------------------------------ SELinux

/** The policy's default file contexts, most specific first (a small part of a real targeted policy). */
const POLICY: [RegExp, string][] = [
  [/^\/var\/www\/cgi-bin(\/.*)?$/, 'httpd_sys_script_exec_t'],
  [/^\/var\/www(\/.*)?$/, 'httpd_sys_content_t'],
  [/^\/var\/log\/httpd(\/.*)?$/, 'httpd_log_t'],
  [/^\/var\/log(\/.*)?$/, 'var_log_t'],
  [/^\/etc\/httpd(\/.*)?$/, 'httpd_config_t'],
  [/^\/etc\/shadow$/, 'shadow_t'],
  [/^\/etc(\/.*)?$/, 'etc_t'],
  [/^\/home\/[^/]+\/\.ssh(\/.*)?$/, 'ssh_home_t'],
  [/^\/home\/[^/]+(\/.*)?$/, 'user_home_t'],
  [/^\/home$/, 'home_root_t'],
  [/^\/root(\/.*)?$/, 'admin_home_t'],
  [/^\/tmp(\/.*)?$/, 'tmp_t'],
  [/^\/srv(\/.*)?$/, 'var_t'],
  [/^\/var\/spool\/cron(\/.*)?$/, 'user_cron_spool_t'],
  [/^\/var(\/.*)?$/, 'var_t'],
  [/^\/usr\/s?bin(\/.*)?$/, 'bin_t'],
  [/^\/usr(\/.*)?$/, 'usr_t'],
  [/^\/mnt(\/.*)?$/, 'mnt_t'],
];

/** semanage's pattern ("/srv/web(/.*)?") as a regex anchored like a file_contexts line, or null. */
function fcontextRegex(pattern: string): RegExp | null {
  // a small grammar, enough for every rule an admin writes: literal path characters (and \.), the
  // tail (/.*)?, and .* or [^/]* inside a name. Nothing that could backtrack for ages.
  if (pattern.length > 200 || !pattern.startsWith('/')) return null;
  const rest = pattern.replace(/\(\/\.\*\)\?$/, '').replace(/\.\*|\[\^\/\]\*|\\\./g, '');
  if (!/^[A-Za-z0-9/_.+@-]*$/.test(rest)) return null;
  try {
    return new RegExp(`^(?:${pattern})$`);
  } catch {
    return null;
  }
}

/** The type the rules give a path: a semanage rule (the last one added that matches wins), else the policy. */
export function contextFor(s: SimState, path: string): string {
  const rules = s.selinux?.fcontext ?? [];
  for (let i = rules.length - 1; i >= 0; i--) {
    const re = fcontextRegex(rules[i]!.pattern);
    if (re?.test(path)) return rules[i]!.type;
  }
  return POLICY.find(([re]) => re.test(path))?.[1] ?? 'default_t';
}

/** The type a path carries now: what was set on it (chcon, a move, the scenario), else what restorecon gives. */
export function contextOf(s: SimState, path: string): string {
  return s.fs[path]?.context ?? contextFor(s, path);
}

/** The full label ls -Z prints. */
export const label = (s: SimState, path: string): string => `${path.startsWith('/home/') ? 'unconfined_u' : 'system_u'}:object_r:${contextOf(s, path)}:s0`;

export const validPattern = (pattern: string): boolean => fcontextRegex(pattern) !== null;

/** restorecon: the type the rules give each path below, kept only where it differs from them. */
export function restorecon(s: SimState, paths: string[]): string[] {
  const changed: string[] = [];
  for (const p of paths) {
    const n = s.fs[p];
    if (!n) continue;
    const want = contextFor(s, p);
    const was = contextOf(s, p);
    if (n.context !== undefined) delete n.context;
    if (was !== want) changed.push(`Relabeled ${p} from ${label(s, p).replace(want, was)} to ${label(s, p)}`);
  }
  return changed;
}

// ------------------------------------------------------------------ firewalld

/** Services firewalld knows by name, with their ports. */
export const FIREWALL_SERVICES: Record<string, string> = {
  ssh: '22/tcp', http: '80/tcp', https: '443/tcp', cockpit: '9090/tcp', 'dhcpv6-client': '546/udp', dns: '53/tcp 53/udp',
  mysql: '3306/tcp', postgresql: '5432/tcp', nfs: '2049/tcp', samba: '139/tcp 445/tcp', ftp: '21/tcp', smtp: '25/tcp',
  ntp: '123/udp', 'kube-apiserver': '6443/tcp', 'http3': '443/udp', squid: '3128/tcp', redis: '6379/tcp',
};

/** "8080/tcp" or a service name; true when firewalld lets it in (runtime or permanent). */
export function firewallAllows(s: SimState, what: string, permanent = false): boolean {
  const f = s.firewall;
  if (!f) return false;
  const zone = permanent ? f.permanent : f.runtime;
  if (!permanent && !f.running) return false;
  if (zone.services.includes(what) || zone.ports.includes(what)) return true;
  // a port is open when a service with that port is, and a service when all its ports are
  if (zone.services.some((svc) => (own(FIREWALL_SERVICES, svc) ?? '').split(' ').includes(what))) return true;
  const ports = own(FIREWALL_SERVICES, what);
  return ports !== undefined && ports.split(' ').every((p) => zone.ports.includes(p));
}

// ------------------------------------------------------------------ cron

/** The file a user's crontab lives in on this machine. */
export const crontabPath = (s: SimState, user: string): string => (s.pkg.distro === 'debian' ? `/var/spool/cron/crontabs/${user}` : `/var/spool/cron/${user}`);

/** A crontab has a job at this schedule ("23 14 * * *") running this command, spaces aside. */
export function hasCronJob(s: SimState, user: string, schedule: string, command: string): boolean {
  const want = schedule.trim().split(/\s+/).join(' ');
  const cmd = command.trim().replace(/\s+/g, ' ');
  return text(s, crontabPath(s, user))
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l !== '' && !l.startsWith('#'))
    .some((l) => {
      const parts = l.split(/\s+/);
      if (parts.length < 6) return false;
      return parts.slice(0, 5).join(' ') === want && parts.slice(5).join(' ') === cmd;
    });
}

// ------------------------------------------------------------------ helpers

/** Write a whole file with a mode and owner (copy, template, a module), keeping nothing old. */
export function putFile(s: SimState, path: string, content: string, meta: { mode?: number; owner?: string; group?: string } = {}): void {
  if (!s.fs[dirname(path)]) return;
  const old = s.fs[path];
  s.fs[path] = {
    type: 'file',
    size: utf8Length(content),
    content,
    ...(old?.type === 'file' && old.mode !== undefined ? { mode: old.mode } : {}),
    ...(old?.type === 'file' && old.owner !== undefined ? { owner: old.owner } : {}),
    ...(old?.type === 'file' && old.group !== undefined ? { group: old.group } : {}),
    ...(meta.mode !== undefined ? { mode: meta.mode } : {}),
    ...(meta.owner !== undefined ? { owner: meta.owner } : {}),
    ...(meta.group !== undefined ? { group: meta.group } : {}),
  };
}
