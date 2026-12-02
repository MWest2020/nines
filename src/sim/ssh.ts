// ssh between a scenario's machines (the Lighthouse in Kraakwijk; DESIGN.md, Kraakwijk). Pure.
//
// A scenario's `nodes` are machines next to the one the terminal opens on (Ansible's managed nodes
// are the same thing). A node that lists `users` takes ssh logins: `ssh keeper2@floor2` asks the
// password (the session's question, like sudo's), and on the right one the terminal is on that
// machine: the prompt, the files, the working directory are the node's. `exit` (or `logout`) goes
// back to the machine the player came from. Chains work: from floor2, `ssh keeper3@floor3`, and
// two exits bring you home.
//
// The state stays one SimState. A login swaps the node's machine in and pushes the machine left
// behind on `ssh` (with the node's name); a logout puts the node's machine back among the nodes of
// the first machine (which holds the network) and swaps the one before it back in. What belongs to
// the terminal rather than to one machine travels along: the counters, the commands run, the
// history, the progress flags, the events and hints already shown, and the logins that succeeded
// (`sshLogins`, which ssh_login() reads). Objectives, events, hints and risk read the machine the
// terminal opened on (factView), wherever the player is: a fix made there does not flicker out while
// they look around elsewhere; the nodes are read live through host_* facts (liveNode).

import type { ScenarioSpec } from '../content/types';
import { own } from '../rules/own';
import { type SimState, sshHome } from './state';

/** What belongs to the terminal, not to one machine: it travels with every login and logout. */
const CARRIED = ['counters', 'ran', 'history', 'flags', 'firedEvents', 'shownHints', 'unknown', 'sshLogins', 'lastExit', 'clock', 'flagFound'] as const;
type Carried = Pick<SimState, (typeof CARRIED)[number]>;

const carried = (s: SimState): Carried => structuredClone(Object.fromEntries(CARRIED.map((k) => [k, s[k]])) as Carried);

/** Replace a machine's state in place (the session runs commands on the object it holds). */
function replace(work: SimState, next: SimState): void {
  for (const k of Object.keys(work)) delete (work as unknown as Record<string, unknown>)[k];
  Object.assign(work, next);
}

/** The machine that holds the network: the one the terminal opened on. */
const home = (s: SimState): SimState => s.ssh[0]?.from ?? s;

/** The node names on this chain: every machine the player came through, and the one they are on. */
export const chain = (s: SimState): string[] => [home(s).host, ...s.ssh.map((h) => h.host)];

/** The machine the player is on, for a view made by factView. */
const CURRENT = new WeakMap<SimState, SimState>();

/**
 * What the scenario's conditions read: the machine the terminal opened on, with what belongs to the
 * terminal (the counters, commands, flags, events, logins) as it is now. The same object while the
 * player is on that machine.
 */
export function factView(s: SimState): SimState {
  if (s.ssh.length === 0) return s;
  const view: SimState = { ...home(s), ssh: s.ssh };
  for (const k of CARRIED) (view as unknown as Record<string, unknown>)[k] = s[k];
  CURRENT.set(view, s);
  return view;
}

/** The machine the player is on now, for the scenario's conditions (on_host). */
export const currentMachine = (view: SimState): SimState => CURRENT.get(view) ?? view;

/**
 * A node's machine as it is now: the one the player is on, one further back on the chain, or one
 * waiting among the first machine's nodes. host_* facts and the like read this.
 */
export function liveNode(view: SimState, host: string): SimState | undefined {
  const s = CURRENT.get(view) ?? view;
  for (let i = 0; i < s.ssh.length; i++) {
    if (s.ssh[i]!.host === host) return i + 1 < s.ssh.length ? s.ssh[i + 1]!.from : s;
  }
  return own(home(s).nodes, host);
}

/** The password of an ssh account on a node, or undefined when there is no such account. */
export const sshPassword = (spec: ScenarioSpec, host: string, user: string): string | undefined => {
  const users = spec.nodes?.[host]?.users;
  return users !== undefined ? own(users, user)?.password : undefined;
};

export type SshParse =
  | { ok: true; user: string; host: string }
  | { ok: false; out: string[]; exit: number; key?: string; params?: Record<string, string> };

export const SSH_USAGE = 'usage: ssh [-p port] [-l login] [user@]hostname';

/**
 * Read an ssh command line (without `ssh`) against the network: whom to log in as, where, and
 * whether it can go there at all. `key` is a locale key for what the game says instead of ssh
 * (a remote command, the machine you are on already).
 */
export function parseSsh(s: SimState, args: string[], spec?: ScenarioSpec): SshParse {
  let login: string | undefined;
  let port = '22';
  const rest: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i]!;
    if (rest.length > 0) {
      rest.push(a);
      continue;
    }
    if (a === '-p' || a === '-l' || a === '-o' || a === '-i') {
      const v = args[++i];
      if (v === undefined) return { ok: false, out: [`option requires an argument -- ${a.slice(1)}`, SSH_USAGE], exit: 255 };
      if (a === '-p') port = v;
      if (a === '-l') login = v;
      continue;
    }
    if (/^-[46AaCqtTvxXY]+$/.test(a)) continue;
    if (a.startsWith('-')) return { ok: false, out: [`unknown option -- ${a.replace(/^-+/, '').slice(0, 1)}`, SSH_USAGE], exit: 255 };
    rest.push(a);
  }
  const target = rest[0];
  if (target === undefined) return { ok: false, out: [SSH_USAGE], exit: 255 };
  const at = target.lastIndexOf('@');
  const user = at >= 0 ? target.slice(0, at) : (login ?? s.user);
  const host = (at >= 0 ? target.slice(at + 1) : target).toLowerCase();
  if (user === '' || host === '') return { ok: false, out: [SSH_USAGE], exit: 255 };
  if (rest.length > 1) return { ok: false, out: [], exit: 1, key: 'sh.ssh_command', params: { target: `${user}@${host}` } };
  const here = host === 'localhost' || host === '127.0.0.1' || host === s.host;
  if (here) return { ok: false, out: [], exit: 1, key: 'sh.ssh_here', params: { host: s.host } };
  if (chain(s).includes(host)) return { ok: false, out: [], exit: 1, key: 'sh.ssh_back', params: { host } };
  if (own(home(s).nodes, host) === undefined) return { ok: false, out: [`ssh: Could not resolve hostname ${host}: Name or service not known`], exit: 255 };
  if (port !== '22') return { ok: false, out: [`ssh: connect to host ${host} port ${port}: Connection refused`], exit: 255 };
  // a node that takes no password logins (an Ansible node: keys only) says so at once
  if (spec !== undefined && Object.keys(spec.nodes?.[host]?.users ?? {}).length === 0) return { ok: false, out: [`${user}@${host}: Permission denied (publickey).`], exit: 255 };
  return { ok: true, user, host };
}

/**
 * Log in: the node's machine becomes the one the terminal is on, as `user`, in their home. Returns
 * what ssh prints first (the known-hosts line the first time a host is reached).
 */
export function sshLogin(work: SimState, spec: ScenarioSpec, user: string, host: string): string[] {
  const target = own(home(work).nodes, host);
  if (!target) return [`ssh: Could not resolve hostname ${host}: Name or service not known`];
  const out = work.sshLogins.some((l) => l.endsWith(`@${host}`)) ? [] : [`Warning: Permanently added '${host}' (ED25519) to the list of known hosts.`];
  const keep = carried(work);
  const leaving: SimState = { ...work, ssh: [] };
  const stack = [...work.ssh, { from: leaving, host }];
  const next = structuredClone(target);
  const dir = sshHome(user, own(spec.nodes?.[host]?.users ?? {}, user) ?? {});
  Object.assign(next, keep);
  next.user = user;
  next.home = dir;
  next.cwd = dir;
  next.oldpwd = dir;
  next.rootShell = null;
  next.shells = [];
  next.sudoOk = false;
  next.ssh = stack;
  next.logins = next.logins.map((l) => (l.self ? { ...l, user, from: work.host, tty: 'pts/1' } : l));
  next.sshLogins = [...keep.sshLogins, `${user}@${host}`];
  next.loginAt = keep.counters.commands;
  replace(work, next);
  return out;
}

/** Log out of a node: back to the machine before it. Returns the node's name. */
export function sshLogout(work: SimState): string {
  const stack = [...work.ssh];
  const top = stack.pop()!;
  const keep = carried(work);
  const here: SimState = { ...work, ssh: [] };
  const prev = top.from;
  const first = stack[0]?.from ?? prev;
  first.nodes = { ...first.nodes, [top.host]: here };
  Object.assign(prev, keep);
  prev.ssh = stack;
  replace(work, prev);
  return top.host;
}
