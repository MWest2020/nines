// A simulated Ansible for the RHCE-style exam (DESIGN.md, Certificates; Mark, 30 Nov 2026: "RHCE for
// ansible"): ansible.cfg, an INI or YAML inventory, host patterns, playbooks (plays, tasks, handlers,
// loops, simple when, {{ templating }}) and a subset of modules applied to the scenario's managed
// nodes (SimState.nodes): ping, dnf/yum/package, service/systemd, copy, template, file, user, group,
// lineinfile, firewalld, command/shell and debug. The player writes the playbook and inventory in vim
// or nano; ansible-playbook prints ok/changed/failed per host and the PLAY RECAP, as the real one
// does. Nothing is evaluated as code: YAML is parsed as data, templates only substitute variables
// with a few filters, and `when` understands a few comparisons. Deterministic.

import { parseDocument } from 'yaml';
import type { PackageCatalog } from '../content/types';
import { has, own, setOwn } from '../rules/own';
import { addGroup, addUser, applyChmod, changeUser, firewallAllows, groupOf, groupsOfUser, putFile, removeUser, setGroups, userOf } from './admin';
import { applyInstall, applyRemove, isInstalled, planInstall, resolvePackage } from './pkg';
import { dirname, join, normalize } from './path';
import { safeRegExp } from './regex';
import type { SimState } from './state';

// ------------------------------------------------------------------ configuration and inventory

export interface AnsibleConfig {
  /** the ansible.cfg read, or null for none */
  file: string | null;
  inventory: string | null;
  remoteUser: string | null;
  become: boolean;
}

const text = (s: SimState, p: string): string | null => {
  const n = s.fs[p];
  return n?.type === 'file' ? (n.content ?? '') : null;
};

/** ansible.cfg as Ansible finds it: in the working directory, then ~/.ansible.cfg, then /etc/ansible. */
export function readConfig(s: SimState, cwd: string, home: string): AnsibleConfig {
  for (const p of [join(cwd, 'ansible.cfg'), join(home, '.ansible.cfg'), '/etc/ansible/ansible.cfg']) {
    const t = text(s, p);
    if (t === null) continue;
    let section = '';
    const cfg: AnsibleConfig = { file: p, inventory: null, remoteUser: null, become: false };
    for (const raw of t.split('\n')) {
      const line = raw.replace(/[#;].*$/, '').trim();
      const sec = /^\[([^\]]+)\]$/.exec(line);
      if (sec) {
        section = sec[1]!.trim();
        continue;
      }
      const kv = /^([a-z_]+)\s*=\s*(.*)$/.exec(line);
      if (!kv) continue;
      const [, k, v] = kv as unknown as [string, string, string];
      if (section === 'defaults' && (k === 'inventory' || k === 'hostfile')) cfg.inventory = normalize(v.startsWith('/') ? v : v.startsWith('~') ? home + v.slice(1) : join(dirname(p), v));
      if (section === 'defaults' && k === 'remote_user') cfg.remoteUser = v;
      if (section === 'privilege_escalation' && k === 'become') cfg.become = /^(true|yes|1)$/i.test(v);
    }
    return cfg;
  }
  return { file: null, inventory: null, remoteUser: null, become: false };
}

export interface Inventory {
  /** group -> its hosts (children's hosts included), in the order they were written */
  groups: Record<string, string[]>;
  /** host -> its variables (host vars, then group vars under them) */
  vars: Record<string, Record<string, unknown>>;
  /** what went wrong reading it */
  errors: string[];
}

const HOST = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
const GROUP = /^[A-Za-z_][A-Za-z0-9_]*$/;

/** An inventory file: INI (the usual) or YAML (all: hosts:, children:). */
export function parseInventory(content: string): Inventory {
  const inv: Inventory = { groups: { all: [], ungrouped: [] }, vars: {}, errors: [] };
  const direct: Record<string, string[]> = {};
  const children: Record<string, string[]> = {};
  const groupVars: Record<string, Record<string, unknown>> = {};
  const addHost = (group: string, host: string, vars: Record<string, unknown> = {}) => {
    if (!has(direct, group)) setOwn(direct, group, []);
    if (!own(direct, group)!.includes(host)) own(direct, group)!.push(host);
    if (!has(inv.vars, host)) setOwn(inv.vars, host, {});
    for (const [k, v] of Object.entries(vars)) setOwn(own(inv.vars, host)!, k, v);
  };
  const trimmed = content.trimStart();
  if (/^(---\s*\n)?\s*[A-Za-z_]+:\s*(\n|$)/.test(trimmed) && !trimmed.startsWith('[')) {
    const doc = parseDocument(content, { uniqueKeys: false });
    if (doc.errors.length > 0) return { ...inv, errors: [`YAML: ${doc.errors[0]!.message.split('\n')[0]}`] };
    const walk = (name: string, node: unknown, seen: string[]) => {
      // a group that is its own child (a YAML alias pointing back up) ends here
      if (!GROUP.test(name) || seen.includes(name) || seen.length > 20) return;
      if (!has(direct, name)) setOwn(direct, name, []);
      if (node === null || typeof node !== 'object') return;
      const g = node as Record<string, unknown>;
      const hosts = g['hosts'];
      if (hosts && typeof hosts === 'object') for (const [h, v] of Object.entries(hosts)) if (HOST.test(h)) addHost(name, h, v && typeof v === 'object' ? (v as Record<string, unknown>) : {});
      if (g['vars'] && typeof g['vars'] === 'object') setOwn(groupVars, name, g['vars'] as Record<string, unknown>);
      const kids = g['children'];
      if (kids && typeof kids === 'object') {
        for (const [c, v] of Object.entries(kids)) {
          if (!GROUP.test(c)) continue;
          setOwn(children, name, [...(own(children, name) ?? []), c]);
          walk(c, v, [...seen, name]);
        }
      }
    };
    const data = doc.toJS({ maxAliasCount: 50 }) as unknown;
    if (data && typeof data === 'object') for (const [k, v] of Object.entries(data)) walk(k, v, []);
  } else {
    let section: { name: string; kind: 'hosts' | 'children' | 'vars' } = { name: 'ungrouped', kind: 'hosts' };
    content.split('\n').forEach((raw, i) => {
      const line = raw.replace(/\s[#;].*$/, '').replace(/^[#;].*$/, '').trim();
      if (line === '') return;
      const sec = /^\[([^\]]+)\]$/.exec(line);
      if (sec) {
        const [name, kind] = sec[1]!.split(':') as [string, string | undefined];
        if (!GROUP.test(name) || (kind !== undefined && kind !== 'children' && kind !== 'vars')) {
          inv.errors.push(`line ${i + 1}: invalid section entry: '${sec[1]}'`);
          return;
        }
        section = { name, kind: (kind as 'children' | 'vars' | undefined) ?? 'hosts' };
        if (!has(direct, name)) setOwn(direct, name, []);
        return;
      }
      if (section.kind === 'children') {
        if (GROUP.test(line)) setOwn(children, section.name, [...(own(children, section.name) ?? []), line]);
        return;
      }
      if (section.kind === 'vars') {
        const kv = /^([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(line);
        if (kv) setOwn(groupVars, section.name, { ...(own(groupVars, section.name) ?? {}), [kv[1]!]: kv[2]!.replace(/^["']|["']$/g, '') });
        return;
      }
      const [host, ...pairs] = line.split(/\s+/);
      if (!host || !HOST.test(host)) {
        inv.errors.push(`line ${i + 1}: Expected key=value host variable assignment, got: ${host ?? ''}`);
        return;
      }
      const vars: Record<string, unknown> = {};
      for (const p of pairs) {
        const kv = /^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/.exec(p);
        if (kv) setOwn(vars, kv[1]!, kv[2]!.replace(/^["']|["']$/g, ''));
      }
      addHost(section.name, host, vars);
    });
  }
  // a group's hosts include its children's (depth-first, cycles cut)
  const resolve = (g: string, seen: string[]): string[] => {
    if (seen.includes(g)) return [];
    const out = [...(own(direct, g) ?? [])];
    for (const c of own(children, g) ?? []) for (const h of resolve(c, [...seen, g])) if (!out.includes(h)) out.push(h);
    return out;
  };
  const allGroups = new Set([...Object.keys(direct), ...Object.keys(children)]);
  const grouped = new Set<string>();
  for (const g of allGroups) {
    if (g === 'all' || g === 'ungrouped') continue;
    const hosts = resolve(g, []);
    setOwn(inv.groups, g, hosts);
    hosts.forEach((h) => grouped.add(h));
  }
  const everyone = Object.keys(inv.vars);
  inv.groups['ungrouped'] = (own(direct, 'ungrouped') ?? []).filter((h) => !grouped.has(h));
  inv.groups['all'] = everyone;
  // group vars sit under host vars
  for (const [g, gv] of Object.entries(groupVars)) {
    for (const h of own(inv.groups, g) ?? []) setOwn(inv.vars, h, { ...gv, ...own(inv.vars, h)! });
  }
  return inv;
}

/** The inventory file to read: -i, else ansible.cfg's, else /etc/ansible/hosts. */
export function inventoryPath(cfg: AnsibleConfig, flag: string | null, cwd: string): string {
  if (flag) return normalize(flag.startsWith('/') ? flag : join(cwd, flag));
  return cfg.inventory ?? '/etc/ansible/hosts';
}

/** Host pattern: all, a group, a host, several joined by : or , with ! and & as Ansible has them. */
export function matchHosts(inv: Inventory, pattern: string): string[] {
  const parts = pattern.split(/[:,]/).filter((p) => p !== '');
  let out: string[] = [];
  for (const p of parts) {
    const neg = p.startsWith('!');
    const and = p.startsWith('&');
    const name = p.replace(/^[!&]/, '');
    const hosts = name === 'all' || name === '*' ? (inv.groups['all'] ?? []) : has(inv.groups, name) ? own(inv.groups, name)! : has(inv.vars, name) ? [name] : [];
    if (neg) out = out.filter((h) => !hosts.includes(h));
    else if (and) out = out.filter((h) => hosts.includes(h));
    else for (const h of hosts) if (!out.includes(h)) out.push(h);
  }
  return out;
}

/** The ansible_group(group, host) fact: the project's inventory puts the host in the group. */
export function inventoryHas(s: SimState, dir: string, home: string, group: string, host: string): boolean {
  const cfg = readConfig(s, dir, home);
  const t = text(s, inventoryPath(cfg, null, dir));
  if (t === null) return false;
  return (own(parseInventory(t).groups, group) ?? []).includes(host);
}

// ------------------------------------------------------------------ templating

export class TemplateError extends Error {}

/** Facts a host reports (Gathering Facts): enough for templates and when. */
export function factsOf(host: string, node: SimState): Record<string, unknown> {
  const ip = `10.20.1.${10 + (host.split('').reduce((a, c) => a + c.charCodeAt(0), 0) % 200)}`;
  return {
    inventory_hostname: host,
    inventory_hostname_short: host.split('.')[0],
    ansible_hostname: node.host.split('.')[0],
    ansible_fqdn: node.host.includes('.') ? node.host : `${node.host}.lab.example`,
    ansible_nodename: node.host,
    ansible_default_ipv4: { address: ip, interface: 'eth0' },
    ansible_distribution: 'Nines',
    ansible_distribution_major_version: '9',
    ansible_distribution_version: '9.4',
    ansible_os_family: 'RedHat',
    ansible_memtotal_mb: 1771,
    ansible_processor_vcpus: 2,
    ansible_kernel: '6.8.0-nines',
  };
}

/** A dotted or bracketed path into the variables: ansible_default_ipv4.address, groups['web']. */
function lookup(vars: Record<string, unknown>, path: string): unknown {
  const parts = path.replace(/\[['"]?([^'"\]]+)['"]?\]/g, '.$1').split('.').filter((x) => x !== '');
  let v: unknown = vars;
  for (const p of parts) {
    if (v === null || typeof v !== 'object' || !Object.prototype.hasOwnProperty.call(v, p)) return undefined;
    v = (v as Record<string, unknown>)[p];
  }
  return v;
}

/** One {{ expression }}: a variable path, a quoted string, with | upper | lower | default('x') | int | join(', '). */
function expr(src: string, vars: Record<string, unknown>): unknown {
  const [head, ...filters] = src.split('|').map((x) => x.trim());
  let v: unknown;
  const q = /^(['"])(.*)\1$/.exec(head ?? '');
  if (q) v = q[2];
  else if (/^-?\d+$/.test(head ?? '')) v = Number(head);
  else v = lookup(vars, head ?? '');
  for (const f of filters) {
    const m = /^([a-z_]+)(?:\((.*)\))?$/.exec(f);
    if (!m) throw new TemplateError(`template error while templating string: unexpected '${f}'`);
    const arg = m[2] !== undefined ? m[2].trim().replace(/^(['"])(.*)\1$/, '$2') : undefined;
    switch (m[1]) {
      case 'default':
      case 'd':
        if (v === undefined) v = arg ?? '';
        break;
      case 'upper': v = String(v ?? '').toUpperCase(); break;
      case 'lower': v = String(v ?? '').toLowerCase(); break;
      case 'int': v = Number.parseInt(String(v ?? '0'), 10) || 0; break;
      case 'string': v = String(v ?? ''); break;
      case 'trim': v = String(v ?? '').trim(); break;
      case 'join': v = Array.isArray(v) ? v.join(arg ?? '') : String(v ?? ''); break;
      case 'length': v = Array.isArray(v) || typeof v === 'string' ? v.length : 0; break;
      default: throw new TemplateError(`template error while templating string: No filter named '${m[1]}'.`);
    }
  }
  if (v === undefined) throw new TemplateError(`'${head}' is undefined`);
  return v;
}

/** {{ var }} substituted in text; "{{ x }}" alone keeps x's type (a list stays a list). */
export function render(value: unknown, vars: Record<string, unknown>, depth = 0): unknown {
  if (depth > 10) return value;
  if (typeof value === 'string') {
    if (!value.includes('{{')) return value;
    if (value.length > 20_000) throw new TemplateError('template too large for this terminal');
    const whole = /^\s*\{\{\s*([^{}]+?)\s*\}\}\s*$/.exec(value);
    if (whole) return expr(whole[1]!, vars);
    return value.replace(/\{\{\s*([^{}]+?)\s*\}\}/g, (_m, e: string) => {
      const v = expr(e, vars);
      return typeof v === 'object' ? JSON.stringify(v) : String(v);
    });
  }
  if (Array.isArray(value)) return value.map((x) => render(x, vars, depth + 1));
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) setOwn(out, k, render(v, vars, depth + 1));
    return out;
  }
  return value;
}

/** `when`: true, false, a variable, ==, !=, in, not in, is defined, is not defined, and/or. */
export function when(cond: unknown, vars: Record<string, unknown>): boolean {
  if (typeof cond === 'boolean') return cond;
  if (Array.isArray(cond)) return cond.every((c) => when(c, vars));
  const src = String(cond).trim().replace(/^\{\{\s*|\s*\}\}$/g, '');
  const ors = src.split(/\s+or\s+/);
  if (ors.length > 1) return ors.some((x) => when(x, vars));
  const ands = src.split(/\s+and\s+/);
  if (ands.length > 1) return ands.every((x) => when(x, vars));
  let m = /^not\s+(.*)$/.exec(src);
  if (m) return !when(m[1]!, vars);
  m = /^(.+?)\s+is\s+(not\s+)?defined$/.exec(src);
  if (m) return (lookup(vars, m[1]!.trim()) !== undefined) !== (m[2] !== undefined);
  m = /^(.+?)\s*(==|!=)\s*(.+)$/.exec(src);
  if (m) {
    const a = value(m[1]!, vars);
    const b = value(m[3]!, vars);
    return (String(a) === String(b)) === (m[2] === '==');
  }
  m = /^(.+?)\s+(not\s+in|in)\s+(.+)$/.exec(src);
  if (m) {
    const a = value(m[1]!, vars);
    const b = value(m[3]!, vars);
    const inside = Array.isArray(b) ? b.map(String).includes(String(a)) : String(b).includes(String(a));
    return inside === (m[2] === 'in');
  }
  const v = value(src, vars);
  return v === true || (typeof v === 'string' && /^(true|yes|1)$/i.test(v)) || (typeof v === 'number' && v !== 0);
}

function value(src: string, vars: Record<string, unknown>): unknown {
  const s = src.trim();
  const q = /^(['"])(.*)\1$/.exec(s);
  if (q) return q[2];
  if (/^-?\d+(\.\d+)?$/.test(s)) return Number(s);
  if (s === 'true' || s === 'True') return true;
  if (s === 'false' || s === 'False') return false;
  const list = /^\[(.*)\]$/.exec(s);
  if (list) return list[1]!.split(',').map((x) => value(x, vars));
  const v = lookup(vars, s);
  if (v === undefined) throw new TemplateError(`The conditional check '${s}' failed. The error was: '${s}' is undefined`);
  return v;
}

// ------------------------------------------------------------------ modules

export interface ModuleResult {
  changed: boolean;
  failed?: string;
  /** extra lines for -v and for debug */
  msg?: string;
  /** command and shell: stdout */
  stdout?: string[];
  rc?: number;
  skipped?: boolean;
}

export interface ModuleEnv {
  catalog: PackageCatalog;
  /** the control node: copy's src and template's src are read from here */
  control: SimState;
  /** where relative src paths start: the playbook's folder */
  base: string;
  vars: Record<string, unknown>;
  root: boolean;
  /** run a command line on the node (command and shell); injected by the shell module */
  exec?: (node: SimState, line: string) => { out: string[]; exit: number };
}

const yes = (v: unknown): boolean => v === true || (typeof v === 'string' && /^(yes|true|on|1)$/i.test(v));
const list = (v: unknown): string[] => (Array.isArray(v) ? v.map(String) : typeof v === 'string' ? v.split(',').map((x) => x.trim()).filter((x) => x !== '') : v === undefined || v === null ? [] : [String(v)]);

/** mode: '0644', '644', 0644 parsed by YAML 1.2 as 644, or u=rw,g=r,o=r. */
function modeArg(v: unknown, current: number, isDir: boolean): number | null {
  if (v === undefined || v === null) return null;
  const s = String(v);
  if (/^0?[0-7]{3,4}$/.test(s)) return parseInt(s, 8);
  return applyChmod(s, current, isDir);
}

const needRoot = (env: ModuleEnv): ModuleResult | null => (env.root ? null : { changed: false, failed: 'This command has to be run under the root user.' });

/** key=value pairs of a module given as a string (ad-hoc -a, or dnf: name=httpd state=present). */
export function kvArgs(s: string): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const re = /([A-Za-z_][A-Za-z0-9_]*)=("([^"]*)"|'([^']*)'|\S+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(s)) !== null) setOwn(out, m[1]!, m[3] ?? m[4] ?? m[2]!);
  return out;
}

function metaChange(node: SimState, path: string, a: Record<string, unknown>): boolean | string {
  const n = node.fs[path];
  if (!n) return false;
  let changed = false;
  const mode = modeArg(a['mode'], n.mode ?? (n.type === 'dir' ? 0o755 : 0o644), n.type === 'dir');
  if (a['mode'] !== undefined && mode === null) return `mode must be in octal or symbolic form`;
  if (mode !== null && mode !== (n.mode ?? (n.type === 'dir' ? 0o755 : 0o644))) {
    n.mode = mode;
    changed = true;
  }
  if (a['owner'] !== undefined) {
    const o = String(a['owner']);
    if (!userOf(node, o)) return `chown failed: failed to look up user ${o}`;
    if ((n.owner ?? 'root') !== o) {
      n.owner = o;
      changed = true;
    }
  }
  if (a['group'] !== undefined) {
    const g = String(a['group']);
    if (!groupOf(node, g)) return `chgrp failed: failed to look up group ${g}`;
    if ((n.group ?? 'root') !== g) {
      n.group = g;
      changed = true;
    }
  }
  return changed;
}

function writeContent(node: SimState, dest: string, content: string, a: Record<string, unknown>): ModuleResult {
  const path = normalize(dest);
  if (node.fs[path]?.type === 'dir') return { changed: false, failed: `Destination ${dest} is a directory` };
  if (!node.fs[dirname(path)]) return { changed: false, failed: `Destination directory ${dirname(path)} does not exist` };
  const old = node.fs[path];
  const same = old?.type === 'file' && (old.content ?? '') === content;
  if (!same) putFile(node, path, content);
  const meta = metaChange(node, path, a);
  if (typeof meta === 'string') return { changed: !same, failed: meta };
  return { changed: !same || meta };
}

export function runModule(name: string, rawArgs: unknown, node: SimState, env: ModuleEnv): ModuleResult {
  const a: Record<string, unknown> = typeof rawArgs === 'string' ? kvArgs(rawArgs) : rawArgs && typeof rawArgs === 'object' ? (rawArgs as Record<string, unknown>) : {};
  const mod = name.replace(/^ansible\.(builtin|posix)\./, '').replace(/^community\.general\./, '');
  switch (mod) {
    case 'ping':
      return { changed: false, msg: 'pong' };
    case 'debug': {
      if (a['var'] !== undefined) return { changed: false, msg: `"${String(a['var'])}": ${JSON.stringify(lookup(env.vars, String(a['var'])) ?? 'VARIABLE IS NOT DEFINED!')}` };
      return { changed: false, msg: `"msg": ${JSON.stringify(a['msg'] ?? 'Hello world!')}` };
    }
    case 'dnf':
    case 'yum':
    case 'package': {
      const r = needRoot(env);
      if (r) return r;
      const names = list(a['name']);
      const state = String(a['state'] ?? 'present');
      if (names.length === 0) return { changed: false, failed: 'missing required arguments: name' };
      if (['present', 'installed', 'latest'].includes(state)) {
        const plan = planInstall(env.catalog, node, names);
        if (plan.unknown.length > 0) return { changed: false, failed: `No package matching '${plan.unknown[0]}' found available, installed or updated` };
        if (plan.install.length === 0) return { changed: false, msg: 'Nothing to do' };
        applyInstall(env.catalog, node, plan);
        return { changed: true, msg: `Installed: ${plan.install.join(', ')}` };
      }
      if (['absent', 'removed'].includes(state)) {
        const keys = names.map((n) => resolvePackage(env.catalog, node.pkg.distro, n)).filter((k): k is string => k !== undefined && isInstalled(node, k));
        if (keys.length === 0) return { changed: false, msg: 'Nothing to do' };
        if (keys.some((k) => own(env.catalog.packages, k)?.essential)) return { changed: false, failed: 'The operation would result in removing protected packages' };
        applyRemove(env.catalog, node, keys);
        return { changed: true, msg: `Removed: ${keys.join(', ')}` };
      }
      return { changed: false, failed: `value of state must be one of: absent, installed, latest, present, removed, got: ${state}` };
    }
    case 'service':
    case 'systemd':
    case 'systemd_service': {
      const r = needRoot(env);
      if (r) return r;
      const svcName = String(a['name'] ?? '').replace(/\.service$/, '');
      const svc = own(node.services, svcName);
      if (!svc) return { changed: false, failed: `Could not find the requested service ${svcName}: host` };
      let changed = false;
      const state = a['state'] === undefined ? undefined : String(a['state']);
      if (state !== undefined && !['started', 'stopped', 'restarted', 'reloaded'].includes(state)) return { changed: false, failed: `value of state must be one of: reloaded, restarted, started, stopped, got: ${state}` };
      if (state === 'started' && svc.state !== 'active') (svc.state = 'active'), (changed = true);
      if (state === 'stopped' && svc.state !== 'inactive') (svc.state = 'inactive'), (changed = true);
      if (state === 'restarted' || state === 'reloaded') (svc.state = 'active'), (changed = true);
      if (svcName === 'firewalld' && node.firewall && state !== undefined) {
        node.firewall.running = svc.state === 'active';
        if (state !== 'stopped') node.firewall.runtime = structuredClone(node.firewall.permanent);
      }
      if (a['enabled'] !== undefined && yes(a['enabled']) !== svc.enabled) (svc.enabled = yes(a['enabled'])), (changed = true);
      return { changed };
    }
    case 'copy': {
      const dest = a['dest'];
      if (typeof dest !== 'string') return { changed: false, failed: 'missing required arguments: dest' };
      if (!env.root && !dest.startsWith('/tmp')) return { changed: false, failed: `Destination ${dirname(dest)} not writable` };
      let content: string;
      if (a['content'] !== undefined) content = String(a['content']);
      else if (typeof a['src'] === 'string') {
        const src = normalize(a['src'].startsWith('/') ? a['src'] : join(env.base, a['src']));
        const n = env.control.fs[src];
        if (n?.type !== 'file') return { changed: false, failed: `Could not find or access '${a['src']}' on the Ansible Controller.` };
        content = n.content ?? '';
      } else return { changed: false, failed: 'src (or content) is required' };
      return writeContent(node, dest, content, a);
    }
    case 'template': {
      const dest = a['dest'];
      const src = a['src'];
      if (typeof dest !== 'string' || typeof src !== 'string') return { changed: false, failed: 'missing required arguments: dest, src' };
      if (!env.root && !dest.startsWith('/tmp')) return { changed: false, failed: `Destination ${dirname(dest)} not writable` };
      const p = normalize(src.startsWith('/') ? src : [join(join(env.base, 'templates'), src), join(env.base, src)].find((x) => env.control.fs[normalize(x)]?.type === 'file') ?? join(env.base, src));
      const n = env.control.fs[p];
      if (n?.type !== 'file') return { changed: false, failed: `Could not find or access '${src}'` };
      let content: string;
      try {
        content = String(render(n.content ?? '', env.vars));
      } catch (e) {
        return { changed: false, failed: `AnsibleUndefinedVariable: ${(e as Error).message}` };
      }
      return writeContent(node, dest, content, a);
    }
    case 'file': {
      const raw = a['path'] ?? a['dest'] ?? a['name'];
      if (typeof raw !== 'string') return { changed: false, failed: 'missing required arguments: path' };
      const path = normalize(raw);
      const state = String(a['state'] ?? (node.fs[path] ? (node.fs[path]!.type === 'dir' ? 'directory' : 'file') : 'file'));
      const r = path.startsWith('/tmp') ? null : needRoot(env);
      if (r) return r;
      let changed = false;
      if (state === 'absent') {
        if (!node.fs[path]) return { changed: false };
        for (const k of Object.keys(node.fs)) if (k === path || k.startsWith(path + '/')) delete node.fs[k];
        return { changed: true };
      }
      if (state === 'directory') {
        if (node.fs[path]?.type === 'file') return { changed: false, failed: `${path} already exists as a file` };
        if (!node.fs[path]) {
          let cur = path;
          const missing: string[] = [];
          while (!node.fs[cur]) {
            missing.push(cur);
            cur = dirname(cur);
          }
          for (const m of missing) node.fs[m] = { type: 'dir' };
          changed = true;
        }
      } else if (state === 'touch') {
        if (!node.fs[dirname(path)]) return { changed: false, failed: `Error, could not touch target: [Errno 2] No such file or directory: '${path}'` };
        if (!node.fs[path]) putFile(node, path, '');
        changed = true;
      } else if (state === 'file') {
        if (!node.fs[path]) return { changed: false, failed: `file (${path}) is absent, cannot continue` };
      } else return { changed: false, failed: `value of state must be one of: absent, directory, file, hard, link, touch, got: ${state}` };
      const meta = metaChange(node, path, a);
      if (typeof meta === 'string') return { changed, failed: meta };
      return { changed: changed || meta };
    }
    case 'user': {
      const r = needRoot(env);
      if (r) return r;
      const name = String(a['name'] ?? '');
      if (name === '') return { changed: false, failed: 'missing required arguments: name' };
      if (String(a['state'] ?? 'present') === 'absent') {
        if (!userOf(node, name)) return { changed: false };
        removeUser(node, name, yes(a['remove']));
        return { changed: true };
      }
      let changed = false;
      const groups = a['groups'] === undefined ? null : list(a['groups']);
      if (!userOf(node, name)) {
        const e = addUser(node, name, {
          ...(a['uid'] !== undefined ? { uid: Number(a['uid']) } : {}),
          ...(a['group'] !== undefined ? { group: String(a['group']) } : {}),
          ...(a['shell'] !== undefined ? { shell: String(a['shell']) } : {}),
          ...(a['home'] !== undefined ? { home: String(a['home']) } : {}),
          ...(a['comment'] !== undefined ? { comment: String(a['comment']) } : {}),
        });
        if (e) return { changed: false, failed: e.replace(/^useradd: /, 'useradd: ') };
        changed = true;
      } else {
        const u = userOf(node, name)!;
        const want = { ...(a['shell'] !== undefined && String(a['shell']) !== u.shell ? { shell: String(a['shell']) } : {}), ...(a['uid'] !== undefined && Number(a['uid']) !== u.uid ? { uid: Number(a['uid']) } : {}), ...(a['comment'] !== undefined && String(a['comment']) !== u.gecos ? { comment: String(a['comment']) } : {}) };
        if (Object.keys(want).length > 0) {
          const e = changeUser(node, name, want);
          if (e) return { changed: false, failed: e };
          changed = true;
        }
      }
      if (groups !== null) {
        const before = groupsOfUser(node, name).slice(1).sort().join(',');
        const e = setGroups(node, name, groups, yes(a['append']));
        if (e) return { changed, failed: `Group ${groups.find((g) => !groupOf(node, g)) ?? ''} does not exist` };
        if (groupsOfUser(node, name).slice(1).sort().join(',') !== before) changed = true;
      }
      if (a['password'] !== undefined) changed = true;
      return { changed };
    }
    case 'group': {
      const r = needRoot(env);
      if (r) return r;
      const name = String(a['name'] ?? '');
      if (groupOf(node, name)) return { changed: false };
      if (String(a['state'] ?? 'present') === 'absent') return { changed: false };
      const e = addGroup(node, name, a['gid'] !== undefined ? Number(a['gid']) : undefined);
      return e ? { changed: false, failed: e } : { changed: true };
    }
    case 'lineinfile': {
      const raw = a['path'] ?? a['dest'];
      if (typeof raw !== 'string') return { changed: false, failed: 'missing required arguments: path' };
      const path = normalize(raw);
      const r = needRoot(env);
      if (r && !path.startsWith('/tmp')) return r;
      const n = node.fs[path];
      if (!n && !yes(a['create'])) return { changed: false, failed: `Destination ${raw} does not exist !` };
      if (n?.type === 'dir') return { changed: false, failed: `Destination ${raw} is a directory !` };
      const before = n?.type === 'file' ? (n.content ?? '') : '';
      const lines = before === '' ? [] : before.replace(/\n$/, '').split('\n');
      let re: RegExp | null = null;
      if (a['regexp'] !== undefined) {
        const src = String(a['regexp']);
        re = safeRegExp(src);
        if (!re) return { changed: false, failed: `regexp is not a valid (or is too complex a) regular expression: ${src}` };
      }
      const state = String(a['state'] ?? 'present');
      if (state === 'absent') {
        const kept = lines.filter((l) => (re ? !re.test(l) : l !== String(a['line'] ?? '')));
        if (kept.length === lines.length) return { changed: false };
        putFile(node, path, kept.join('\n') + (kept.length > 0 ? '\n' : ''));
        return { changed: true };
      }
      const line = a['line'] === undefined ? null : String(a['line']);
      if (line === null) return { changed: false, failed: 'line is required with state=present' };
      let idx = -1;
      if (re) for (let i = 0; i < lines.length; i++) if (re.test(lines[i]!)) idx = i;
      if (idx < 0) idx = lines.indexOf(line);
      if (idx >= 0) {
        if (lines[idx] === line) return { changed: false };
        lines[idx] = line;
      } else if (a['insertbefore'] === 'BOF') lines.unshift(line);
      else lines.push(line);
      putFile(node, path, lines.join('\n') + '\n');
      metaChange(node, path, a);
      return { changed: true };
    }
    case 'firewalld': {
      const r = needRoot(env);
      if (r) return r;
      const f = node.firewall;
      if (!f) return { changed: false, failed: 'firewalld is not installed' };
      const svc = a['service'] === undefined ? null : String(a['service']);
      const port = a['port'] === undefined ? null : String(a['port']);
      if (!svc && !port) return { changed: false, failed: 'one of the following is required: service, port, rich_rule, interface, source, masquerade, ...' };
      const state = String(a['state'] ?? '');
      if (!['enabled', 'disabled'].includes(state)) return { changed: false, failed: 'state is required: enabled or disabled' };
      const permanent = yes(a['permanent']);
      const immediate = yes(a['immediate']) || !permanent;
      if (!f.running && immediate) return { changed: false, failed: 'firewall is not currently running, unable to perform immediate actions without a running firewall daemon' };
      let changed = false;
      for (const zone of [...(permanent ? [f.permanent] : []), ...(immediate ? [f.runtime] : [])]) {
        const listOf = svc ? zone.services : zone.ports;
        const v = (svc ?? port)!;
        if (state === 'enabled' && !listOf.includes(v)) (listOf.push(v), (changed = true));
        if (state === 'disabled' && listOf.includes(v)) (listOf.splice(listOf.indexOf(v), 1), (changed = true));
      }
      void firewallAllows;
      return { changed };
    }
    case 'command':
    case 'shell':
    case 'raw': {
      const cmd = typeof rawArgs === 'string' ? rawArgs : String(a['cmd'] ?? a['_raw_params'] ?? '');
      if (cmd.trim() === '') return { changed: false, failed: 'no command given' };
      if (mod === 'command' && /[|;&<>]/.test(cmd)) return { changed: false, failed: `[Errno 2] No such file or directory: b'${cmd.split(/\s+/)[0]}' (the command module runs no shell: use shell for pipes and redirects)` };
      if (!env.exec) return { changed: false, failed: 'this terminal cannot run commands on the node' };
      const r = env.exec(node, cmd);
      return { changed: true, stdout: r.out, rc: r.exit, ...(r.exit !== 0 ? { failed: 'non-zero return code' } : {}) };
    }
    default:
      return { changed: false, failed: `couldn't resolve module/action '${name}'. This often indicates a misspelling, missing collection, or incorrect module path. (This terminal has: ${MODULES.join(', ')}.)` };
  }
}

export const MODULES = ['ping', 'debug', 'dnf', 'yum', 'package', 'service', 'systemd', 'copy', 'template', 'file', 'user', 'group', 'lineinfile', 'firewalld', 'command', 'shell'];

// ------------------------------------------------------------------ playbooks

export interface Task {
  name?: string;
  module: string;
  args: unknown;
  loop?: unknown;
  when?: unknown;
  notify?: string[];
  become?: boolean;
  register?: string;
  ignoreErrors?: boolean;
}

export interface Play {
  name?: string;
  hosts: string;
  become?: boolean;
  remoteUser?: string;
  vars: Record<string, unknown>;
  gather: boolean;
  tasks: Task[];
  handlers: Task[];
}

const TASK_KEYS = new Set(['name', 'loop', 'with_items', 'when', 'notify', 'become', 'register', 'ignore_errors', 'tags', 'vars', 'listen', 'become_user', 'changed_when', 'failed_when', 'delegate_to', 'no_log']);

function toTask(raw: unknown, where: string): Task | string {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return `${where}: a task must be a dictionary`;
  const t = raw as Record<string, unknown>;
  const modules = Object.keys(t).filter((k) => !TASK_KEYS.has(k));
  if (modules.length === 0) return `${where}: no module/action detected in task.`;
  if (modules.length > 1) return `${where}: conflicting action statements: ${modules.slice(0, 2).join(', ')}`;
  const module = modules[0]!;
  if (module === 'block' || module === 'include_tasks' || module === 'import_tasks' || module === 'roles' || module === 'import_playbook') return `${where}: '${module}' is not supported in this terminal (yet)`;
  return {
    ...(typeof t['name'] === 'string' ? { name: t['name'] } : {}),
    module,
    args: t[module],
    ...(t['loop'] !== undefined ? { loop: t['loop'] } : t['with_items'] !== undefined ? { loop: t['with_items'] } : {}),
    ...(t['when'] !== undefined ? { when: t['when'] } : {}),
    ...(t['notify'] !== undefined ? { notify: list(t['notify']) } : {}),
    ...(t['become'] !== undefined ? { become: yes(t['become']) } : {}),
    ...(typeof t['register'] === 'string' ? { register: t['register'] } : {}),
    ...(t['ignore_errors'] !== undefined ? { ignoreErrors: yes(t['ignore_errors']) } : {}),
  };
}

/** A playbook's plays, or the error ansible-playbook would print (with the line when YAML says it). */
export function parsePlaybook(content: string, file: string): { plays: Play[] } | { error: string } {
  const doc = parseDocument(content, { uniqueKeys: true });
  if (doc.errors.length > 0) {
    const e = doc.errors[0]!;
    const line = e.linePos?.[0];
    return { error: `ERROR! We were unable to read either as JSON nor YAML, these are the errors we got from each:\nSyntax Error while loading YAML.\n  ${(e.message.split('\n')[0] ?? '').replace(/ at line \d+, column \d+:?$/, '')}\n\nThe error appears to be in '${file}': line ${line?.line ?? 1}, column ${line?.col ?? 1}` };
  }
  const data = doc.toJS({ maxAliasCount: 50 }) as unknown;
  if (!Array.isArray(data)) return { error: `ERROR! A playbook must be a list of plays, got a ${data === null ? 'NoneType' : typeof data === 'object' ? 'dict' : typeof data} instead\n\nThe error appears to be in '${file}': line 1, column 1` };
  const plays: Play[] = [];
  for (const [i, raw] of data.entries()) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { error: `ERROR! play ${i + 1} in '${file}' must be a dictionary` };
    const p = raw as Record<string, unknown>;
    if (p['hosts'] === undefined) return { error: `ERROR! the field 'hosts' is required but was not set (play ${i + 1} in '${file}')` };
    const tasks: Task[] = [];
    const handlers: Task[] = [];
    for (const [key, out] of [['pre_tasks', tasks], ['tasks', tasks], ['post_tasks', tasks], ['handlers', handlers]] as const) {
      const v = p[key];
      if (v === undefined || v === null) continue;
      if (!Array.isArray(v)) return { error: `ERROR! A malformed block was encountered while loading ${key}` };
      for (const [j, t] of v.entries()) {
        const task = toTask(t, `ERROR! ${key}[${j + 1}] in play ${i + 1} of '${file}'`);
        if (typeof task === 'string') return { error: task };
        out.push(task);
      }
    }
    if (p['roles'] !== undefined) return { error: `ERROR! roles are not supported in this terminal (yet): write the tasks in the play (play ${i + 1} in '${file}')` };
    plays.push({
      ...(typeof p['name'] === 'string' ? { name: p['name'] } : {}),
      hosts: Array.isArray(p['hosts']) ? p['hosts'].map(String).join(':') : String(p['hosts']),
      ...(p['become'] !== undefined ? { become: yes(p['become']) } : {}),
      ...(typeof p['remote_user'] === 'string' ? { remoteUser: p['remote_user'] } : {}),
      vars: p['vars'] && typeof p['vars'] === 'object' ? (p['vars'] as Record<string, unknown>) : {},
      gather: p['gather_facts'] === undefined ? true : yes(p['gather_facts']),
      tasks,
      handlers,
    });
  }
  return { plays };
}

const banner = (title: string): string => {
  const head = `${title} `;
  return head + '*'.repeat(Math.max(3, 79 - head.length));
};

export interface RunOptions {
  inventory: Inventory;
  catalog: PackageCatalog;
  control: SimState;
  base: string;
  cfg: AnsibleConfig;
  /** the control node's user (who ansible connects as without remote_user) */
  user: string;
  limit: string | null;
  check: boolean;
  exec?: ModuleEnv['exec'];
  extraVars: Record<string, unknown>;
}

interface Recap {
  ok: number;
  changed: number;
  unreachable: number;
  failed: number;
  skipped: number;
  rescued: number;
  ignored: number;
}

/** Run a playbook against the nodes (changing them, unless --check): its output and whether it failed. */
export function runPlaybook(plays: Play[], nodes: Record<string, SimState>, o: RunOptions): { out: string[]; failed: boolean } {
  const out: string[] = [];
  const recap: Record<string, Recap> = {};
  const r = (h: string): Recap => {
    if (!has(recap, h)) setOwn(recap, h, { ok: 0, changed: 0, unreachable: 0, failed: 0, skipped: 0, rescued: 0, ignored: 0 });
    return own(recap, h)!;
  };
  const dead = new Set<string>();
  /** what a task's `register` kept, per host: result.changed, result.rc, result.stdout_lines */
  const registered: Record<string, Record<string, unknown>> = {};
  const work = o.check ? structuredClone(nodes) : nodes;
  for (const play of plays) {
    out.push(banner(`PLAY [${play.name ?? play.hosts}]`), '');
    let hosts = matchHosts(o.inventory, play.hosts);
    if (o.limit) {
      const lim = matchHosts(o.inventory, o.limit);
      hosts = hosts.filter((h) => lim.includes(h));
    }
    if (hosts.length === 0) {
      out.push('skipping: no hosts matched', '');
      continue;
    }
    const root = play.become ?? o.cfg.become;
    const user = play.remoteUser ?? o.cfg.remoteUser ?? o.user;
    const varsOf = (h: string, extra: Record<string, unknown> = {}): Record<string, unknown> => ({
      ...factsOf(h, own(work, h) ?? o.control),
      groups: o.inventory.groups,
      hostvars: Object.fromEntries((o.inventory.groups['all'] ?? []).map((x) => [x, { ...own(o.inventory.vars, x), ...(own(work, x) ? factsOf(x, own(work, x)!) : {}) }])),
      ...own(o.inventory.vars, h),
      ...play.vars,
      ...own(registered, h),
      ...o.extraVars,
      ...extra,
    });
    if (play.gather) {
      out.push(banner('TASK [Gathering Facts]'));
      for (const h of hosts) {
        if (dead.has(h)) continue;
        if (!own(work, h)) {
          out.push(`fatal: [${h}]: UNREACHABLE! => {"changed": false, "msg": "Failed to connect to the host via ssh: ssh: Could not resolve hostname ${h}: Name or service not known", "unreachable": true}`);
          r(h).unreachable++;
          dead.add(h);
          continue;
        }
        out.push(`ok: [${h}]`);
        r(h).ok++;
      }
      out.push('');
    }
    const notified = new Map<string, string[]>();
    const runTask = (task: Task, handler: boolean, only?: string[]) => {
      const label = task.name ?? task.module;
      out.push(banner(`${handler ? 'RUNNING HANDLER' : 'TASK'} [${label}]`));
      for (const h of hosts) {
        if (dead.has(h) || (only && !only.includes(h))) continue;
        const node = own(work, h);
        if (!node) {
          out.push(`fatal: [${h}]: UNREACHABLE! => {"changed": false, "msg": "Failed to connect to the host via ssh", "unreachable": true}`);
          r(h).unreachable++;
          dead.add(h);
          continue;
        }
        const env = (extra: Record<string, unknown>): ModuleEnv => ({
          catalog: o.catalog,
          control: o.control,
          base: o.base,
          vars: varsOf(h, extra),
          root: (task.become ?? root) || user === 'root',
          ...(o.exec ? { exec: o.exec } : {}),
        });
        let items: unknown[] | null = null;
        if (task.loop !== undefined) {
          try {
            const l = render(task.loop, varsOf(h));
            items = Array.isArray(l) ? l.slice(0, 50) : null;
            if (!items) throw new TemplateError(`Invalid data passed to 'loop', it requires a list, got this instead: ${String(l)}`);
          } catch (e) {
            out.push(`fatal: [${h}]: FAILED! => {"msg": ${JSON.stringify((e as Error).message)}}`);
            r(h).failed++;
            dead.add(h);
            continue;
          }
        }
        const runs = items ?? [undefined];
        let changedAny = false;
        let last: ModuleResult | null = null;
        let failed: string | null = null;
        let skippedAll = true;
        const lines: string[] = [];
        for (const item of runs) {
          const extra = item === undefined ? {} : { item };
          let args: unknown;
          try {
            if (task.when !== undefined && !when(task.when, varsOf(h, extra))) {
              lines.push(item === undefined ? `skipping: [${h}]` : `skipping: [${h}] => (item=${typeof item === 'object' ? JSON.stringify(item) : String(item)})`);
              continue;
            }
            args = render(task.args, varsOf(h, extra));
          } catch (e) {
            failed = `The task includes an option with an undefined variable. The error was: ${(e as Error).message}`;
            break;
          }
          skippedAll = false;
          const res = runModule(task.module, args, node, env(extra));
          last = res;
          const tag = item === undefined ? '' : ` => (item=${typeof item === 'object' ? JSON.stringify(item) : String(item)})`;
          if (res.failed) {
            failed = res.failed;
            if (res.stdout) failed += `", "rc": ${res.rc ?? 1}, "stdout": "${res.stdout.join('\\n')}`;
            break;
          }
          if (res.changed) changedAny = true;
          if (task.module.endsWith('debug') && res.msg) lines.push(`ok: [${h}]${tag} => {`, `    ${res.msg}`, '}');
          else lines.push(`${res.changed ? 'changed' : 'ok'}: [${h}]${tag}`);
        }
        if (task.register) {
          if (!has(registered, h)) setOwn(registered, h, {});
          setOwn(own(registered, h)!, task.register, {
            changed: changedAny,
            failed: failed !== null,
            skipped: skippedAll && failed === null,
            rc: last?.rc ?? (failed !== null ? 1 : 0),
            stdout: (last?.stdout ?? []).join('\n'),
            stdout_lines: last?.stdout ?? [],
            msg: failed ?? last?.msg ?? '',
          });
        }
        if (failed !== null) {
          out.push(...lines, `fatal: [${h}]: FAILED! => {"changed": false, "msg": ${JSON.stringify(failed)}}`);
          if (task.ignoreErrors) {
            out.push('...ignoring');
            r(h).ignored++;
          } else {
            r(h).failed++;
            dead.add(h);
          }
          continue;
        }
        if (skippedAll) {
          out.push(...(items ? [...lines, `skipping: [${h}]`] : lines));
          r(h).skipped++;
          continue;
        }
        // a loop prints a line per item, then the task's own result
        out.push(...lines);
        if (changedAny) {
          r(h).changed++;
          for (const n of task.notify ?? []) notified.set(n, [...(notified.get(n) ?? []), h]);
        }
        r(h).ok++;
      }
      out.push('');
    };
    for (const task of play.tasks) {
      if (hosts.every((h) => dead.has(h))) {
        out.push(banner('NO MORE HOSTS LEFT'), '');
        break;
      }
      runTask(task, false);
    }
    for (const hd of play.handlers) {
      const whoFor = notified.get(hd.name ?? '');
      if (whoFor && whoFor.length > 0) runTask(hd, true, whoFor);
    }
  }
  out.push(banner('PLAY RECAP'));
  for (const h of Object.keys(recap).sort()) {
    const x = own(recap, h)!;
    out.push(`${h.padEnd(26)} : ok=${String(x.ok).padEnd(4)} changed=${String(x.changed).padEnd(4)} unreachable=${String(x.unreachable).padEnd(4)} failed=${String(x.failed).padEnd(4)} skipped=${String(x.skipped).padEnd(4)} rescued=${String(x.rescued).padEnd(4)} ignored=${x.ignored}   `.trimEnd());
  }
  out.push('');
  return { out, failed: Object.values(recap).some((x) => x.failed > 0 || x.unreachable > 0) };
}

export { addGroup, firewallAllows };
