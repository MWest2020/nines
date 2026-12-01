// The administrator's commands of an RHCSA-style machine (DESIGN.md, Certificates; ARCHITECTURE.md,
// Commands): users and groups (useradd, usermod, userdel, groupadd, groupdel, passwd, id), modes,
// owners and ACLs (chmod, chown, chgrp, setfacl, getfacl), SELinux (getenforce, setenforce, sestatus,
// semanage fcontext, restorecon, chcon, getsebool, setsebool), firewalld (firewall-cmd), cron and
// at, the host name (hostnamectl) and NetworkManager (nmcli). The state they change is in
// ../admin.ts and SimState; the output imitates the real tools closely enough that what the player
// learns transfers. Pure and deterministic.

import { has, own, setOwn } from '../../rules/own';
import {
  addGroup,
  addUser,
  aclEntry,
  applyChmod,
  changeUser,
  contextFor,
  contextOf,
  crontabPath,
  FIREWALL_SERVICES,
  getfacl,
  groupOf,
  groups,
  groupsOfUser,
  label,
  ownerOf,
  passwd,
  removeGroup,
  removeUser,
  restorecon,
  setGroups,
  setPassword,
  userOf,
  validPattern,
} from '../admin';
import { dirname, isUnder } from '../path';
import { writeFile } from '../state';
import { subtree } from '../vfs';
import { abs, type CmdResult, type Command, type Ctx, fail, ok } from './util';

const NEED_ROOT = (tool: string): CmdResult => fail([`${tool}: Permission denied.`, `${tool}: cannot lock /etc/passwd; try again later.`], 1);

/** Options of the form -x value / --long value / --long=value, and the operands. */
function opts(args: string[], withValue: string[]): { o: Record<string, string | true>; rest: string[]; bad?: string } {
  const o: Record<string, string | true> = {};
  const rest: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i]!;
    if (a === '--') {
      rest.push(...args.slice(i + 1));
      break;
    }
    if (a.startsWith('--')) {
      const eq = a.indexOf('=');
      const name = eq > 0 ? a.slice(0, eq) : a;
      if (eq > 0) o[name] = a.slice(eq + 1);
      else if (withValue.includes(name)) o[name] = args[++i] ?? '';
      else o[name] = true;
      continue;
    }
    if (a.startsWith('-') && a.length > 1) {
      // clustered short flags, the last of which may take a value (-aG wheel)
      for (let k = 1; k < a.length; k++) {
        const f = `-${a[k]}`;
        if (withValue.includes(f)) {
          o[f] = k < a.length - 1 ? a.slice(k + 1) : (args[++i] ?? '');
          break;
        }
        o[f] = true;
      }
      continue;
    }
    rest.push(a);
  }
  return { o, rest };
}

const str = (v: string | true | undefined): string | undefined => (typeof v === 'string' ? v : undefined);

// ------------------------------------------------------------------ users and groups

const useradd: Command = (ctx, args) => {
  if (!ctx.root) return NEED_ROOT('useradd');
  const { o, rest } = opts(args, ['-u', '-g', '-G', '-s', '-d', '-c', '--uid', '--gid', '--groups', '--shell', '--home-dir', '--comment']);
  const name = rest[0];
  if (!name) return fail(['Usage: useradd [options] LOGIN'], 2);
  const uid = str(o['-u'] ?? o['--uid']);
  const e = addUser(ctx.s, name, {
    ...(uid !== undefined ? { uid: Number(uid) } : {}),
    ...(str(o['-g'] ?? o['--gid']) !== undefined ? { group: str(o['-g'] ?? o['--gid'])! } : {}),
    ...(str(o['-G'] ?? o['--groups']) !== undefined ? { groups: str(o['-G'] ?? o['--groups'])!.split(',').filter((g) => g !== '') } : {}),
    ...(str(o['-s'] ?? o['--shell']) !== undefined ? { shell: str(o['-s'] ?? o['--shell'])! } : {}),
    ...(str(o['-d'] ?? o['--home-dir']) !== undefined ? { home: abs(ctx, str(o['-d'] ?? o['--home-dir'])!) } : {}),
    ...(str(o['-c'] ?? o['--comment']) !== undefined ? { comment: str(o['-c'] ?? o['--comment'])! } : {}),
    createHome: !(o['-M'] || o['--no-create-home']),
  });
  return e ? fail([e], 9) : ok();
};

const usermod: Command = (ctx, args) => {
  if (!ctx.root) return NEED_ROOT('usermod');
  const { o, rest } = opts(args, ['-u', '-g', '-G', '-s', '-d', '-c', '--uid', '--gid', '--groups', '--shell', '--home', '--comment']);
  const name = rest[0];
  if (!name) return fail(['Usage: usermod [options] LOGIN'], 2);
  if (!userOf(ctx.s, name)) return fail([`usermod: user '${name}' does not exist`], 6);
  const g = str(o['-G'] ?? o['--groups']);
  if (g !== undefined) {
    const e = setGroups(ctx.s, name, g.split(',').filter((x) => x !== ''), o['-a'] === true || o['--append'] === true);
    if (e) return fail([e], 6);
  }
  const uid = str(o['-u'] ?? o['--uid']);
  const e = changeUser(ctx.s, name, {
    ...(str(o['-s'] ?? o['--shell']) !== undefined ? { shell: str(o['-s'] ?? o['--shell'])! } : {}),
    ...(uid !== undefined ? { uid: Number(uid) } : {}),
    ...(str(o['-d'] ?? o['--home']) !== undefined ? { home: abs(ctx, str(o['-d'] ?? o['--home'])!) } : {}),
    ...(str(o['-c'] ?? o['--comment']) !== undefined ? { comment: str(o['-c'] ?? o['--comment'])! } : {}),
    ...(str(o['-g'] ?? o['--gid']) !== undefined ? { group: str(o['-g'] ?? o['--gid'])! } : {}),
  });
  if (e) return fail([e], 6);
  if (o['-L'] || o['--lock'] || o['-U'] || o['--unlock']) return ok();
  return ok();
};

const userdel: Command = (ctx, args) => {
  if (!ctx.root) return NEED_ROOT('userdel');
  const { o, rest } = opts(args, []);
  if (!rest[0]) return fail(['Usage: userdel [options] LOGIN'], 2);
  const e = removeUser(ctx.s, rest[0], o['-r'] === true || o['--remove'] === true);
  return e ? fail([e], 6) : ok();
};

const groupadd: Command = (ctx, args) => {
  if (!ctx.root) return fail(['groupadd: Permission denied.', 'groupadd: cannot lock /etc/group; try again later.'], 10);
  const { o, rest } = opts(args, ['-g', '--gid']);
  if (!rest[0]) return fail(['Usage: groupadd [options] GROUP'], 2);
  const gid = str(o['-g'] ?? o['--gid']);
  const e = addGroup(ctx.s, rest[0], gid !== undefined ? Number(gid) : undefined, o['-r'] === true || o['--system'] === true);
  return e ? fail([e], 9) : ok();
};

const groupdel: Command = (ctx, args) => {
  if (!ctx.root) return fail(['groupdel: Permission denied.'], 10);
  if (!args[0]) return fail(['Usage: groupdel [options] GROUP'], 2);
  const e = removeGroup(ctx.s, args[0]);
  return e ? fail([e], 6) : ok();
};

/** passwd: only with --stdin (the password piped in, as on an enterprise Linux) or as root for
 *  another user, never asking: the game never handles a real password. */
const passwdCmd: Command = (ctx, args, stdin) => {
  const { o, rest } = opts(args, []);
  const user = rest[0] ?? ctx.s.user;
  if (user !== ctx.s.user && !ctx.root) return fail(['passwd: Only root can specify a user name.'], 1);
  if (!userOf(ctx.s, user)) return fail([`passwd: user '${user}' does not exist`], 1);
  if (o['-l'] || o['-u'] || o['-e'] || o['-d']) return ok([`${o['-l'] ? 'Locking' : o['-u'] ? 'Unlocking' : o['-e'] ? 'Expiring' : 'Removing'} password for user ${user}.`, 'passwd: Success']);
  if (!o['--stdin'] || stdin === null || stdin.length === 0) {
    return fail([`Changing password for user ${user}.`, ctx.t('sh.passwd_stdin', { user })], 1);
  }
  if (!ctx.root) return fail(['passwd: Only root can use the --stdin option.'], 1);
  setPassword(ctx.s, user);
  return ok([`Changing password for user ${user}.`, 'passwd: all authentication tokens updated successfully.']);
};

/** id, read from /etc/passwd and /etc/group (so useradd and usermod -aG show at once). */
const id: Command = (ctx, args) => {
  const { o, rest } = opts(args, []);
  const name = rest[0] ?? (ctx.root ? 'root' : ctx.s.user);
  const u = userOf(ctx.s, name);
  if (!u) return fail([`id: '${name}': no such user`], 1);
  // the primary group first, then the others by id
  const all = groupsOfUser(ctx.s, name).map((g) => groupOf(ctx.s, g)!).filter((g) => g !== undefined);
  const gs = [...all.slice(0, 1), ...all.slice(1).sort((a, b) => a.gid - b.gid)];
  if (o['-u']) return ok([o['-n'] ? u.name : String(u.uid)]);
  if (o['-g']) return ok([o['-n'] ? (gs[0]?.name ?? '') : String(u.gid)]);
  if (o['-G']) return ok([gs.map((g) => (o['-n'] ? g.name : String(g.gid))).join(' ')]);
  const primary = gs[0];
  const ctxLine = ctx.s.selinux && name === ctx.s.user ? ' context=unconfined_u:unconfined_r:unconfined_t:s0-s0:c0.c1023' : '';
  return ok([`uid=${u.uid}(${u.name}) gid=${u.gid}(${primary?.name ?? u.gid}) groups=${gs.map((g) => `${g.gid}(${g.name})`).join(',')}${ctxLine}`]);
};

const groupsCmd: Command = (ctx, args) => {
  const name = args[0] ?? (ctx.root ? 'root' : ctx.s.user);
  if (!userOf(ctx.s, name)) return fail([`groups: '${name}': no such user`], 1);
  const list = groupsOfUser(ctx.s, name).join(' ');
  return ok([args[0] ? `${name} : ${list}` : list]);
};

// ------------------------------------------------------------------ modes, owners, ACLs

/** The paths a command reaches: each operand, and with -R everything below a folder. */
function reach(ctx: Ctx, operands: string[], recursive: boolean): { paths: string[]; missing: string[] } {
  const paths: string[] = [];
  const missing: string[] = [];
  for (const a of operands) {
    const p = abs(ctx, a);
    if (!ctx.s.fs[p]) {
      missing.push(a);
      continue;
    }
    if (recursive && ctx.s.fs[p]!.type === 'dir') paths.push(...subtree(ctx.s, p).sort());
    else paths.push(p);
  }
  return { paths, missing };
}

const chmod: Command = (ctx, args) => {
  const recursive = args.includes('-R') || args.includes('--recursive');
  const words = args.filter((a) => !/^-[Rvcf]+$/.test(a) && a !== '--recursive' && a !== '--verbose');
  const [mode, ...files] = words;
  if (!mode || files.length === 0) return fail(["chmod: missing operand", "Try 'chmod --help' for more information."]);
  const { paths, missing } = reach(ctx, files, recursive);
  const out = missing.map((m) => `chmod: cannot access '${m}': No such file or directory`);
  for (const p of paths) {
    const n = ctx.s.fs[p]!;
    const next = applyChmod(mode, n.mode ?? (n.type === 'dir' ? 0o755 : 0o644), n.type === 'dir');
    if (next === null) return fail([`chmod: invalid mode: '${mode}'`, "Try 'chmod --help' for more information."]);
    n.mode = next;
  }
  return missing.length > 0 ? fail(out) : ok();
};

function chownLike(cmd: 'chown' | 'chgrp'): Command {
  return (ctx, args) => {
    const recursive = args.includes('-R') || args.includes('--recursive');
    const words = args.filter((a) => !/^-[Rvcfh]+$/.test(a) && a !== '--recursive');
    const [spec, ...files] = words;
    if (!spec || files.length === 0) return fail([`${cmd}: missing operand`, `Try '${cmd} --help' for more information.`]);
    if (!ctx.root) return fail(files.map((f) => `${cmd}: changing ${cmd === 'chown' ? 'ownership' : 'group'} of '${f}': Operation not permitted`));
    let owner: string | undefined;
    let group: string | undefined;
    if (cmd === 'chgrp') group = spec;
    else {
      const m = /^([^:.]*)(?:[:.](.*))?$/.exec(spec)!;
      owner = m[1] !== '' ? m[1] : undefined;
      group = m[2] !== undefined && m[2] !== '' ? m[2] : undefined;
      // "user:" means the user's login group
      if (m[2] === '' && owner) group = groupsOfUser(ctx.s, owner)[0];
    }
    if (owner !== undefined && !userOf(ctx.s, owner)) return fail([`chown: invalid user: '${spec}'`]);
    if (group !== undefined && !groupOf(ctx.s, group)) return fail([`${cmd}: invalid group: '${spec}'`]);
    const { paths, missing } = reach(ctx, files, recursive);
    for (const p of paths) {
      const n = ctx.s.fs[p]!;
      if (owner !== undefined) n.owner = owner;
      if (group !== undefined) n.group = group;
    }
    return missing.length > 0 ? fail(missing.map((m) => `${cmd}: cannot access '${m}': No such file or directory`)) : ok();
  };
}

const setfacl: Command = (ctx, args) => {
  const recursive = args.includes('-R');
  let mode: 'm' | 'x' | 'b' | 'k' | null = null;
  let spec = '';
  let def = false;
  const files: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i]!;
    if (a === '-R') continue;
    if (a === '-d' || a === '--default') def = true;
    else if (a === '-m' || a === '--modify' || a === '-x' || a === '--remove') {
      mode = a.startsWith('-m') || a === '--modify' ? 'm' : 'x';
      spec = args[++i] ?? '';
    } else if (/^-[Rd]*m$/.test(a) || /^-[Rd]*x$/.test(a)) {
      if (a.includes('R')) files.push();
      if (a.includes('d')) def = true;
      mode = a.endsWith('m') ? 'm' : 'x';
      spec = args[++i] ?? '';
    } else if (a === '-b' || a === '--remove-all') mode = 'b';
    else if (a === '-k' || a === '--remove-default') mode = 'k';
    else if (a.startsWith('-')) return fail([`setfacl: invalid option -- '${a.replace(/^-+/, '')}'`, 'Usage: setfacl [-bkndRLP] { -m|-M|-x|-X ... } file ...']);
    else files.push(a);
  }
  if (mode === null || files.length === 0) return fail(['Usage: setfacl [-bkndRLP] { -m|-M|-x|-X ... } file ...', "Try `setfacl --help' for more information."], 2);
  const { paths, missing } = reach(ctx, files, recursive || args.some((a) => /^-[a-zA-Z]*R/.test(a)));
  if (missing.length > 0) return fail(missing.map((m) => `setfacl: ${m}: No such file or directory`));
  if (!ctx.root && paths.some((p) => ownerOf(ctx.s.fs[p]!, ctx.s, p) !== ctx.s.user)) return fail(paths.map((p) => `setfacl: ${p}: Operation not permitted`));
  for (const p of paths) {
    const n = ctx.s.fs[p]!;
    if (mode === 'b') {
      delete n.acl;
      continue;
    }
    if (mode === 'k') {
      if (n.acl) for (const k of Object.keys(n.acl)) if (k.startsWith('default:')) delete n.acl[k];
      continue;
    }
    for (const one of spec.split(',')) {
      const e = aclEntry((def && !one.startsWith('d') ? 'd:' : '') + one, mode === 'm');
      if (!e) return fail([`setfacl: Option -${mode}: Invalid argument near character ${spec.indexOf(one) + 1}`], 2);
      const [kind, who] = e.key.replace(/^default:/, '').split(':');
      if (kind === 'user' && who !== '' && !userOf(ctx.s, who!)) return fail([`setfacl: Option -${mode}: Invalid argument near character 3`], 2);
      if (kind === 'group' && who !== '' && !groupOf(ctx.s, who!)) return fail([`setfacl: Option -${mode}: Invalid argument near character 3`], 2);
      // the owner, group and other entries are the mode bits themselves
      if ((kind === 'user' || kind === 'group' || kind === 'other') && who === '' && !e.key.startsWith('default:')) {
        const shift = kind === 'user' ? 6 : kind === 'group' ? 3 : 0;
        const bits = (e.perms.includes('r') ? 4 : 0) | (e.perms.includes('w') ? 2 : 0) | (e.perms.includes('x') ? 1 : 0);
        const m = n.mode ?? (n.type === 'dir' ? 0o755 : 0o644);
        if (mode === 'm') n.mode = (m & ~(7 << shift)) | (bits << shift);
        continue;
      }
      if (e.key.startsWith('default:') && n.type !== 'dir') continue;
      n.acl ??= {};
      if (mode === 'm') setOwn(n.acl, e.key, e.perms);
      else delete n.acl[e.key];
      if (Object.keys(n.acl).length === 0) delete n.acl;
    }
  }
  return ok();
};

const getfaclCmd: Command = (ctx, args) => {
  const files = args.filter((a) => !a.startsWith('-'));
  if (files.length === 0) return fail(['Usage: getfacl [-aceEsRLPtpndvh] file ...'], 2);
  const out: string[] = [];
  let bad = false;
  for (const f of files) {
    const p = abs(ctx, f);
    const n = ctx.s.fs[p];
    if (!n) {
      out.push(`getfacl: ${f}: No such file or directory`);
      bad = true;
      continue;
    }
    out.push(...getfacl(p, n, ctx.s));
  }
  if (out.at(-1) === '') out.pop();
  return bad ? fail(out) : ok(out);
};

// ------------------------------------------------------------------ SELinux

const noSelinux = (tool: string): CmdResult => fail([`${tool}: SELinux is disabled`], 1);

const getenforce: Command = (ctx) => {
  const se = ctx.s.selinux;
  return ok([se ? se.mode[0]!.toUpperCase() + se.mode.slice(1) : 'Disabled']);
};

const setenforce: Command = (ctx, args) => {
  const se = ctx.s.selinux;
  if (!se || se.mode === 'disabled') return fail(['setenforce: SELinux is disabled'], 1);
  if (!ctx.root) return fail(['setenforce:  setenforce() failed'], 1);
  const v = (args[0] ?? '').toLowerCase();
  if (v === '1' || v === 'enforcing') se.mode = 'enforcing';
  else if (v === '0' || v === 'permissive') se.mode = 'permissive';
  else return fail(['usage:  setenforce [ Enforcing | Permissive | 1 | 0 ]'], 1);
  return ok();
};

const sestatus: Command = (ctx) => {
  const se = ctx.s.selinux;
  if (!se) return ok(['SELinux status:                 disabled']);
  const config = /^SELINUX=(\w+)/m.exec(ctx.s.fs['/etc/selinux/config']?.type === 'file' ? (ctx.s.fs['/etc/selinux/config'] as { content?: string }).content ?? '' : '')?.[1] ?? se.mode;
  return ok([
    `SELinux status:                 ${se.mode === 'disabled' ? 'disabled' : 'enabled'}`,
    'SELinuxfs mount:                /sys/fs/selinux',
    'SELinux root directory:         /etc/selinux',
    'Loaded policy name:             targeted',
    `Current mode:                   ${se.mode}`,
    `Mode from config file:          ${config}`,
    'Policy MLS status:              enabled',
    'Policy deny_unknown status:     allowed',
    'Memory protection checking:     actual (secure)',
    'Max kernel policy version:      33',
  ]);
};

/** semanage fcontext -a|-d|-l and semanage boolean -l (the parts the exam objectives use). */
const semanage: Command = (ctx, args) => {
  const se = ctx.s.selinux;
  if (!se) return noSelinux('semanage');
  const [what, ...rest] = args;
  if (what === 'fcontext') {
    const { o, rest: ops } = opts(rest, ['-t', '--type', '-f', '-s']);
    if (o['-l'] || o['--list']) {
      const local = se.fcontext.map((r) => `${r.pattern.padEnd(50)} all files          system_u:object_r:${r.type}:s0`);
      return ok(o['-C'] ? ['SELinux fcontext                                   type               Context', '', ...local] : ['SELinux fcontext                                   type               Context', '', '/var/www(/.*)?                                     all files          system_u:object_r:httpd_sys_content_t:s0', '/srv(/.*)?                                         all files          system_u:object_r:var_t:s0', ...local]);
    }
    if (!ctx.root) return fail(['ValueError: SELinux policy is not managed or store cannot be accessed.'], 1);
    const pattern = ops[0];
    if (!pattern) return fail(['usage: semanage fcontext [-h] [-n] [-N] [-S STORE] [ --add ( -t TYPE -f FTYPE -r RANGE -s SEUSER | -e EQUAL ) FILE_SPEC'], 2);
    if (!validPattern(pattern)) return fail([`ValueError: File spec ${pattern} conflicts with equivalency rule`], 1);
    if (o['-d'] || o['--delete']) {
      const before = se.fcontext.length;
      se.fcontext = se.fcontext.filter((r) => r.pattern !== pattern);
      return before === se.fcontext.length ? fail([`ValueError: File context for ${pattern} is not defined`], 1) : ok();
    }
    const type = str(o['-t'] ?? o['--type']);
    if (!(o['-a'] || o['--add'] || o['-m'] || o['--modify']) || !type) return fail(['usage: semanage fcontext -a -t TYPE FILE_SPEC'], 2);
    if (!/^[a-z0-9_]+_t$/.test(type)) return fail([`ValueError: Type ${type} is invalid, must be a file or device type`], 1);
    if ((o['-a'] || o['--add']) && se.fcontext.some((r) => r.pattern === pattern)) return fail([`ValueError: File context for ${pattern} already defined`], 1);
    se.fcontext = [...se.fcontext.filter((r) => r.pattern !== pattern), { pattern, type }];
    return ok();
  }
  if (what === 'boolean') {
    const names = Object.keys(se.booleans).sort();
    return ok(['SELinux boolean                State  Default Description', '', ...names.map((b) => `${b.padEnd(30)} (${se.booleans[b] ? 'on ' : 'off'}  ,  ${se.persistent[b] ? 'on ' : 'off'})  ${b.replace(/_/g, ' ')}`)]);
  }
  return fail(['usage: semanage [-h] {import,export,login,user,port,ibpkey,ibendport,interface,module,node,fcontext,boolean,permissive,dontaudit} ...'], 2);
};

const restoreconCmd: Command = (ctx, args) => {
  if (!ctx.s.selinux) return noSelinux('restorecon');
  const recursive = args.some((a) => /^-[a-zA-Z]*R/.test(a) || a === '-r');
  const verbose = args.some((a) => /^-[a-zA-Z]*v/.test(a));
  const files = args.filter((a) => !a.startsWith('-'));
  if (files.length === 0) return fail(['usage:  restorecon [-iIDFUmnprRv0x] [-e excludedir] pathname...'], 1);
  if (!ctx.root) return fail(files.map((f) => `restorecon: Could not set context for ${abs(ctx, f)}:  Operation not permitted`));
  const { paths, missing } = reach(ctx, files, recursive);
  if (missing.length > 0) return fail(missing.map((m) => `restorecon: lstat(${abs(ctx, m)}) failed: No such file or directory`), 255);
  const changed = restorecon(ctx.s, paths);
  return ok(verbose ? changed : []);
};

const chcon: Command = (ctx, args) => {
  if (!ctx.s.selinux) return fail(["chcon: can't apply partial context to unlabeled file"], 1);
  const { o, rest } = opts(args, ['-t', '--type', '-u', '-r']);
  const type = str(o['-t'] ?? o['--type']);
  if (!type || rest.length === 0) return fail(['chcon: missing operand', "Try 'chcon --help' for more information."]);
  if (!/^[a-z0-9_]+_t$/.test(type)) return fail([`chcon: invalid context: '${type}'`]);
  const { paths, missing } = reach(ctx, rest, o['-R'] === true);
  for (const p of paths) ctx.s.fs[p]!.context = type;
  return missing.length > 0 ? fail(missing.map((m) => `chcon: cannot access '${m}': No such file or directory`)) : ok();
};

const getsebool: Command = (ctx, args) => {
  const se = ctx.s.selinux;
  if (!se || se.mode === 'disabled') return fail(['getsebool:  SELinux is disabled'], 1);
  const names = args.includes('-a') ? Object.keys(se.booleans).sort() : args.filter((a) => !a.startsWith('-'));
  const out: string[] = [];
  for (const b of names) {
    if (!has(se.booleans, b)) return fail([`Error getting active value for ${b}`], 1);
    out.push(`${b} --> ${se.booleans[b] ? 'on' : 'off'}`);
  }
  return ok(out);
};

const setsebool: Command = (ctx, args) => {
  const se = ctx.s.selinux;
  if (!se || se.mode === 'disabled') return fail(['setsebool:  SELinux is disabled.'], 1);
  if (!ctx.root) return fail(['Could not change active booleans: Permission denied'], 1);
  const persistent = args.includes('-P');
  const words = args.filter((a) => a !== '-P');
  for (let i = 0; i + 1 < words.length; i += 2) {
    const b = words[i]!.replace(/=.*/, '');
    const v = words[i + 1]!.toLowerCase();
    if (!has(se.booleans, b)) return fail([`Boolean ${b} is not defined`], 1);
    const on = v === 'on' || v === '1' || v === 'true';
    se.booleans[b] = on;
    if (persistent) se.persistent[b] = on;
  }
  if (words.length < 2) return fail(['usage:  setsebool [ -NPV ] boolean value | bool1=val1 bool2=val2 ...'], 1);
  return ok();
};

// ------------------------------------------------------------------ firewalld

const firewallCmd: Command = (ctx, args) => {
  const f = ctx.s.firewall;
  if (!f) return fail(['FirewallD is not running'], 252);
  const permanent = args.includes('--permanent');
  const query = args.find((a) => a.startsWith('--')) ?? '';
  const zoneArg = args.find((a) => a.startsWith('--zone='))?.slice('--zone='.length) ?? 'public';
  if (zoneArg !== 'public') return fail([`Error: INVALID_ZONE: ${zoneArg} (this machine has the public zone)`], 112);
  const zone = permanent ? f.permanent : f.runtime;
  if (args.includes('--state')) return f.running ? ok(['running']) : { out: ['not running'], exit: 252, fail: false };
  if (!f.running && !permanent) return fail(['FirewallD is not running'], 252);
  if (args.includes('--get-default-zone')) return ok(['public']);
  if (args.includes('--get-active-zones')) return ok(['public', '  interfaces: eth0']);
  if (args.includes('--get-zones')) return ok(['block dmz drop external home internal public trusted work']);
  if (args.includes('--get-services')) return ok([Object.keys(FIREWALL_SERVICES).sort().join(' ')]);
  if (args.includes('--list-services')) return ok([zone.services.join(' ')]);
  if (args.includes('--list-ports')) return ok([zone.ports.join(' ')]);
  if (args.includes('--list-all')) {
    return ok(['public (active)', '  target: default', '  icmp-block-inversion: no', '  interfaces: eth0', '  sources: ', `  services: ${zone.services.join(' ')}`, `  ports: ${zone.ports.join(' ')}`, '  protocols: ', '  forward: yes', '  masquerade: no', '  forward-ports: ', '  source-ports: ', '  icmp-blocks: ', '  rich rules: ']);
  }
  if (args.includes('--reload') || args.includes('--complete-reload')) {
    if (!ctx.root) return fail(['Authorization failed.', '    Make sure polkit agent is running or run the application as superuser.'], 1);
    f.runtime = structuredClone(f.permanent);
    return ok(['success']);
  }
  if (args.includes('--runtime-to-permanent')) {
    if (!ctx.root) return fail(['Authorization failed.'], 1);
    f.permanent = structuredClone(f.runtime);
    return ok(['success']);
  }
  const changes = args.filter((a) => /^--(add|remove|query)-(service|port)=/.test(a));
  if (changes.length === 0) return fail([`usage: see firewall-cmd(1); this terminal knows --state, --list-all, --list-services, --list-ports, --add-service=, --add-port=, --remove-service=, --remove-port=, --permanent, --reload`, ...(query ? [`(${query} is not one of them)`] : [])], 2);
  const out: string[] = [];
  for (const c of changes) {
    const m = /^--(add|remove|query)-(service|port)=(.+)$/.exec(c)!;
    const [, verb, kind, value] = m as unknown as [string, 'add' | 'remove' | 'query', 'service' | 'port', string];
    const list = kind === 'service' ? zone.services : zone.ports;
    if (kind === 'service' && !has(FIREWALL_SERVICES, value)) return fail([`Error: INVALID_SERVICE: '${value}' not among existing services`], 101);
    if (kind === 'port' && !/^\d{1,5}(-\d{1,5})?\/(tcp|udp|sctp|dccp)$/.test(value)) return fail([`Error: INVALID_PORT: ${value}`], 102);
    if (verb === 'query') {
      out.push(list.includes(value) ? 'yes' : 'no');
      continue;
    }
    if (!ctx.root) return fail(['Authorization failed.', '    Make sure polkit agent is running or run the application as superuser.'], 1);
    if (verb === 'add') {
      if (list.includes(value)) out.push(`Warning: ALREADY_ENABLED: ${value}`);
      else list.push(value);
    } else {
      if (!list.includes(value)) out.push(`Warning: NOT_ENABLED: ${value}`);
      else list.splice(list.indexOf(value), 1);
    }
    out.push('success');
  }
  return ok(out);
};

// ------------------------------------------------------------------ cron and at

/** crontab [-u user] -l | -e | -r | file: the user's table in /var/spool/cron. */
const crontab: Command = (ctx, args) => {
  const { o, rest } = opts(args, ['-u']);
  const user = str(o['-u']) ?? (ctx.root ? 'root' : ctx.s.user);
  if (user !== ctx.s.user && !ctx.root) return fail(['must be privileged to use -u'], 1);
  if (!userOf(ctx.s, user)) return fail([`crontab: user '${user}' unknown`], 1);
  const path = crontabPath(ctx.s, user);
  const n = ctx.s.fs[path];
  if (o['-l']) return n?.type === 'file' && (n.content ?? '') !== '' ? ok((n.content ?? '').replace(/\n$/, '').split('\n')) : fail([`no crontab for ${user}`], 1);
  if (o['-r']) {
    if (!n) return fail([`no crontab for ${user}`], 1);
    delete ctx.s.fs[path];
    return ok();
  }
  if (o['-e']) {
    if (!ctx.s.fs[dirname(path)]) ctx.s.fs[dirname(path)] = { type: 'dir', mode: 0o700 };
    const want = own(ctx.s.vars, 'VISUAL') ?? own(ctx.s.vars, 'EDITOR') ?? '';
    const mode = /vim?$/.test(want) ? 'vim' : /nano$/.test(want) ? 'nano' : 'edit';
    return ok(n ? [] : [`no crontab for ${user} - using an empty one`], { editor: { path, content: n?.type === 'file' ? (n.content ?? '') : '', mode, ...(n ? {} : { isNew: true as const }) } });
  }
  const file = rest[0];
  if (file) {
    const src = ctx.s.fs[abs(ctx, file)];
    if (src?.type !== 'file') return fail([`crontab: ${file}: No such file or directory`], 1);
    writeFile(ctx.s.fs, path, src.content ?? '');
    return ok();
  }
  return fail(['crontab: usage error: file name or - (for stdin) must be specified', 'Usage: crontab [-u user] {-l | -e | -r | file}'], 1);
};

/** at TIME, the job read from stdin (echo "cmd" | at 17:00); atq and atrm. */
const at: Command = (ctx, args, stdin) => {
  if (args.length === 0) return fail(['Garbled time'], 1);
  if (stdin === null || stdin.length === 0) return fail([ctx.t('sh.at_stdin')], 1);
  const jobs = Object.keys(ctx.s.fs).filter((p) => p.startsWith('/var/spool/at/')).length;
  const idNum = jobs + 1;
  writeFile(ctx.s.fs, `/var/spool/at/a${String(idNum).padStart(5, '0')}`, `# at ${args.join(' ')} (${ctx.root ? 'root' : ctx.s.user})\n${stdin.join('\n')}\n`);
  return ok(['warning: commands will be executed using /bin/sh', `job ${idNum} at ${args.join(' ')}`]);
};
const atq: Command = (ctx) =>
  ok(Object.keys(ctx.s.fs).filter((p) => p.startsWith('/var/spool/at/')).sort().map((p, i) => {
    const first = (ctx.s.fs[p] as { content?: string }).content?.split('\n')[0] ?? '';
    return `${i + 1}\t${first.replace(/^# at /, '')}`;
  }));
const atrm: Command = (ctx, args) => {
  for (const a of args) {
    const p = `/var/spool/at/a${a.padStart(5, '0')}`;
    if (!ctx.s.fs[p]) return fail([`Cannot find jobid ${a}`], 1);
    delete ctx.s.fs[p];
  }
  return ok();
};

// ------------------------------------------------------------------ the host name and the network

const hostnamectl: Command = (ctx, args) => {
  if (args[0] === 'set-hostname' || args[0] === 'hostname') {
    const name = args[1];
    if (!name) return fail(['Too few arguments.'], 1);
    if (!ctx.root) return fail(['Could not set static hostname: Access denied'], 1);
    if (!/^[a-zA-Z0-9][a-zA-Z0-9.-]{0,62}$/.test(name)) return fail([`Invalid static hostname '${name}'`], 1);
    ctx.s.host = name;
    writeFile(ctx.s.fs, '/etc/hostname', `${name}\n`);
    return ok();
  }
  const distro = ctx.catalog.distros[ctx.s.pkg.distro]?.pretty ?? 'Linux';
  return ok([` Static hostname: ${ctx.s.host}`, '       Icon name: computer-vm', '         Chassis: vm', '  Virtualization: kvm', `Operating System: ${distro}`, '          Kernel: Linux 6.8.0-nines', '    Architecture: x86-64']);
};

/** nmcli connection show|modify|up|down, device status, general hostname. */
const nmcli: Command = (ctx, args) => {
  const net = ctx.s.network;
  if (!net) return fail(['Error: NetworkManager is not running.'], 8);
  const words = args.filter((a) => a !== '-p' && a !== '--pretty');
  const [obj = '', verb = '', ...rest] = words;
  const isObj = (full: string) => obj.length > 0 && full.startsWith(obj);
  if (isObj('general')) {
    if (verb.startsWith('h')) {
      if (rest[0]) {
        if (!ctx.root) return fail(['Error: Could not set hostname: access denied'], 1);
        ctx.s.host = rest[0];
        writeFile(ctx.s.fs, '/etc/hostname', `${rest[0]}\n`);
        return ok();
      }
      return ok([ctx.s.host]);
    }
    return ok(['STATE      CONNECTIVITY  WIFI-HW  WIFI     WWAN-HW  WWAN', 'connected  full          missing  enabled  missing  enabled']);
  }
  if (isObj('device')) {
    return ok(['DEVICE  TYPE      STATE                   CONNECTION', ...Object.entries(net).map(([name, c]) => `${(c['connection.interface-name'] ?? name).padEnd(7)} ethernet  connected               ${name}`), 'lo      loopback  connected (externally)  lo']);
  }
  if (!isObj('connection')) return fail([`Error: argument '${obj}' not understood. Try passing --help instead.`], 2);
  if (verb === '' || verb.startsWith('sh')) {
    const name = rest[0];
    if (!name) return ok(['NAME  UUID                                  TYPE      DEVICE', ...Object.keys(net).map((n) => `${n.padEnd(5)} ${uuidOf(n)}  ethernet  ${net[n]!['connection.interface-name'] ?? n}`)]);
    const c = own(net, name);
    if (!c) return fail([`Error: ${name} - no such connection profile.`], 10);
    return ok(Object.keys(c).sort().map((k) => `${`${k}:`.padEnd(40)}${c[k] === '' ? '--' : c[k]}`));
  }
  if (verb.startsWith('mod')) {
    const name = rest[0];
    const c = name !== undefined ? own(net, name) : undefined;
    if (!name || !c) return fail([`Error: unknown connection '${name ?? ''}'.`], 10);
    if (!ctx.root) return fail(['Error: Failed to modify connection: Insufficient privileges'], 1);
    // changes are made on a copy and kept only when the profile is valid, as NetworkManager does
    const original = c;
    const copy = { ...c };
    const pairs = rest.slice(1);
    if (pairs.length === 0 || pairs.length % 2 !== 0) return fail(['Error: <setting>.<property> argument is missing.'], 2);
    for (let i = 0; i < pairs.length; i += 2) {
      let key = pairs[i]!;
      const value = pairs[i + 1]!;
      const alias: Record<string, string> = { 'ip4': 'ipv4.addresses', 'gw4': 'ipv4.gateway', 'autoconnect': 'connection.autoconnect' };
      key = own(alias, key) ?? key;
      const add = key.startsWith('+');
      const del = key.startsWith('-');
      key = key.replace(/^[+-]/, '');
      if (!/^(connection|ipv4|ipv6)\.[a-z0-9-]+$/.test(key)) return fail([`Error: invalid or not allowed setting '${key.split('.')[0]}': '${key.split('.')[0]}' not among [connection, ipv4, ipv6].`], 2);
      const old = own(copy, key) ?? '';
      const list = old === '' ? [] : old.split(',');
      if (add) setOwn(copy, key, [...list, ...value.split(/[ ,]+/)].filter((x, j, a) => x !== '' && a.indexOf(x) === j).join(','));
      else if (del) setOwn(copy, key, list.filter((x) => !value.split(/[ ,]+/).includes(x)).join(','));
      else setOwn(copy, key, value.split(/[ ,]+/).filter((x) => x !== '').join(','));
    }
    if ((own(copy, 'ipv4.method') ?? 'auto') === 'manual' && (own(copy, 'ipv4.addresses') ?? '') === '') return fail(["Error: Failed to modify connection 'eth0': ipv4.addresses: this property cannot be empty for 'method=manual'"], 4);
    for (const k of Object.keys(copy)) setOwn(original, k, own(copy, k)!);
    return ok();
  }
  if (verb === 'up' || verb === 'down') {
    const name = rest[0];
    if (!name || !has(net, name)) return fail([`Error: unknown connection '${name ?? ''}'.`], 10);
    if (!ctx.root) return fail(['Error: Connection activation failed: Not authorized to control networking.'], 1);
    return ok(verb === 'up' ? [`Connection successfully activated (D-Bus active path: /org/freedesktop/NetworkManager/ActiveConnection/${Object.keys(net).indexOf(name) + 3})`] : [`Connection '${name}' successfully deactivated (D-Bus active path: /org/freedesktop/NetworkManager/ActiveConnection/2)`]);
  }
  if (verb === 'reload') return ok();
  return fail([`Error: argument '${verb}' not understood. Try passing --help instead.`], 2);
};

function uuidOf(name: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < name.length; i++) h = Math.imul(h ^ name.charCodeAt(i), 0x01000193) >>> 0;
  const hex = (n: number, w: number) => (n >>> 0).toString(16).padStart(w, '0').slice(0, w);
  return `${hex(h, 8)}-${hex(h >>> 4, 4)}-4${hex(h >>> 8, 3)}-a${hex(h >>> 12, 3)}-${hex(Math.imul(h, 31), 8)}${hex(h >>> 16, 4)}`;
}

// ------------------------------------------------------------------ ls -Z and the mode in ls -l

/** What ls shows for a path's SELinux label (ls -Z), or "?" on a machine without SELinux. */
export function lsLabel(ctx: Ctx, p: string): string {
  return ctx.s.selinux ? label(ctx.s, p) : '?';
}

/** The SELinux type moves with a file (mv keeps its label, a classic surprise); cp takes the new place's. */
export function keepContexts(ctx: Ctx, from: string, entries: string[]): Record<string, string> {
  const out: Record<string, string> = {};
  if (!ctx.s.selinux) return out;
  for (const k of entries) setOwn(out, k.slice(from.length), contextOf(ctx.s, k));
  return out;
}

/** After a move: set the carried types where they differ from what the new place gives. */
export function applyContexts(ctx: Ctx, to: string, carried: Record<string, string>): void {
  for (const [rel, type] of Object.entries(carried)) {
    const p = to + rel;
    const n = ctx.s.fs[p];
    if (n && contextFor(ctx.s, p) !== type) n.context = type;
  }
}

export const isUnderAny = (p: string, roots: string[]): boolean => roots.some((r) => p === r || isUnder(p, r));

export const ADMIN_COMMANDS: Record<string, Command> = {
  useradd,
  usermod,
  userdel,
  groupadd,
  groupdel,
  passwd: passwdCmd,
  id,
  groups: groupsCmd,
  chmod,
  chown: chownLike('chown'),
  chgrp: chownLike('chgrp'),
  setfacl,
  getfacl: getfaclCmd,
  getenforce,
  setenforce,
  sestatus,
  semanage,
  restorecon: restoreconCmd,
  chcon,
  getsebool,
  setsebool,
  'firewall-cmd': firewallCmd,
  crontab,
  at,
  atq,
  atrm,
  hostnamectl,
  nmcli,
};

/** For the users and groups list (tests, Ansible's user module). */
export { groups, passwd };
