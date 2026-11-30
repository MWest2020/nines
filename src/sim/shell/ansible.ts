// ansible, ansible-playbook, ansible-inventory and ansible-doc on a control node (DESIGN.md,
// Certificates: the RHCE-style exam). The work is in ../ansible.ts; this file reads the options,
// finds ansible.cfg and the inventory, and prints what the real tools print.

import { own } from '../../rules/own';
import {
  inventoryPath,
  kvArgs,
  matchHosts,
  MODULES,
  parseInventory,
  parsePlaybook,
  readConfig,
  runModule,
  runPlaybook,
  type ModuleEnv,
} from '../ansible';
import { dirname, normalize } from '../path';
import { writeFile } from '../state';
import type { SimState } from '../state';
import { parseLine, literal } from './parse';
import { abs, type CmdResult, type Command, type Ctx, fail, ok } from './util';

/** The terminal's commands, given by commands.ts once they exist (they include this file's). */
let table: Record<string, Command> = {};
export function useCommands(t: Record<string, Command>): void {
  table = t;
}

/** Run a command line on a managed node, as root (the command and shell modules). */
function execOn(ctx: Ctx): NonNullable<ModuleEnv['exec']> {
  return (node: SimState, line: string) => {
    const parsed = parseLine(line);
    if (!parsed.ok) return { out: [`/bin/sh: syntax error`], exit: 2 };
    const out: string[] = [];
    let exit = 0;
    for (const step of parsed.steps) {
      let stdin: string[] | null = null;
      let target: { path: string; append: boolean } | null = null;
      for (const sc of step.pipeline) {
        // > and >> into a file on the node (the shell module); other redirections are refused
        for (const r of sc.redirects) {
          const path = r.target ? literal(r.target) : null;
          if ((r.op !== '>' && r.op !== '>>') || !path || !path.startsWith('/')) return { out: [`/bin/sh: this terminal's shell module writes only > or >> into an absolute path`], exit: 2 };
          target = { path: normalize(path), append: r.op === '>>' };
        }
        const words = sc.words.map((w) => literal(w) ?? '');
        const name = words[0] ?? '';
        const cmd = own(table, name);
        if (!cmd || name.startsWith('ansible')) {
          out.push(`/bin/sh: ${name}: command not found`);
          return { out, exit: 127 };
        }
        const sub: Ctx = { ...ctx, s: node, root: true, interactive: false, confirmed: true };
        const r = cmd(sub, words.slice(1), stdin);
        exit = r.exit;
        stdin = r.out;
        if (r.exit !== 0 && (r.fail ?? true)) {
          out.push(...r.out);
          return { out, exit };
        }
      }
      if (target) {
        if (!node.fs[dirname(target.path)]) return { out: [...out, `/bin/sh: ${target.path}: No such file or directory`], exit: 1 };
        const old = target.append && node.fs[target.path]?.type === 'file' ? ((node.fs[target.path] as { content?: string }).content ?? '') : '';
        writeFile(node.fs, target.path, old + (stdin ?? []).map((l) => `${l}\n`).join(''));
      } else out.push(...(stdin ?? []));
    }
    return { out, exit };
  };
}

interface Common {
  inventory: string | null;
  limit: string | null;
  check: boolean;
  become: boolean;
  user: string | null;
  extra: Record<string, unknown>;
  verbose: boolean;
  rest: string[];
  bad?: string;
}

function common(args: string[], valueFlags: string[]): Common & { values: Record<string, string> } {
  const c: Common & { values: Record<string, string> } = { inventory: null, limit: null, check: false, become: false, user: null, extra: {}, verbose: false, rest: [], values: {} };
  for (let i = 0; i < args.length; i++) {
    const a = args[i]!;
    const eq = a.startsWith('--') ? a.indexOf('=') : -1;
    const name = eq > 0 ? a.slice(0, eq) : a;
    const val = () => (eq > 0 ? a.slice(eq + 1) : (args[++i] ?? ''));
    if (name === '-i' || name === '--inventory' || name === '--inventory-file') c.inventory = val();
    else if (name === '-l' || name === '--limit') c.limit = val();
    else if (name === '-C' || name === '--check') c.check = true;
    else if (name === '-b' || name === '--become') c.become = true;
    else if (name === '-u' || name === '--user') c.user = val();
    else if (name === '-e' || name === '--extra-vars') Object.assign(c.extra, kvArgs(val()));
    else if (/^-v+$/.test(name) || name === '--verbose') c.verbose = true;
    else if (name === '-K' || name === '--ask-become-pass' || name === '-k' || name === '--diff' || name === '-D') continue;
    else if (valueFlags.includes(name)) c.values[name] = val();
    else if (['--syntax-check', '--list-hosts', '--list-tasks', '--list', '--graph', '--version'].includes(name)) continue;
    else if (a.startsWith('-')) c.bad ??= a;
    else c.rest.push(a);
  }
  return c;
}

function loadInventory(ctx: Ctx, flag: string | null): { inv: ReturnType<typeof parseInventory>; path: string; cfg: ReturnType<typeof readConfig> } | CmdResult {
  const cfg = readConfig(ctx.s, ctx.s.cwd, ctx.s.home);
  const path = inventoryPath(cfg, flag, ctx.s.cwd);
  const n = ctx.s.fs[path];
  if (n?.type !== 'file') {
    return { inv: { groups: { all: [], ungrouped: [] }, vars: {}, errors: [] }, path, cfg };
  }
  const inv = parseInventory(n.content ?? '');
  if (inv.errors.length > 0) return fail([`[WARNING]:  * Failed to parse ${path} with ini plugin: ${inv.errors[0]}`, `[WARNING]: Unable to parse ${path} as an inventory source`, '[WARNING]: No inventory was parsed, only implicit localhost is available'], 1);
  return { inv, path, cfg };
}

const noInventory = (path: string): string[] => [`[WARNING]: Unable to parse ${path} as an inventory source`, '[WARNING]: No inventory was parsed, only implicit localhost is available'];

const VERSION = ['ansible [core 2.14.14]', '  config file = %CFG%', "  configured module search path = ['/home/student/.ansible/plugins/modules', '/usr/share/ansible/plugins/modules']", '  python version = 3.9.18', '  jinja version = 3.1.2', '  libyaml = True'];

/** ansible <pattern> -m <module> -a "<args>": one module on each matching host. */
const ansible: Command = (ctx, args) => {
  const c = common(args, ['-m', '--module-name', '-a', '--args']);
  if (args.includes('--version')) return ok(VERSION.map((l) => l.replace('%CFG%', readConfig(ctx.s, ctx.s.cwd, ctx.s.home).file ?? 'None')));
  if (c.bad) return fail([`usage: ansible [-h] [--version] [-v] [-b] [-i INVENTORY] [-l SUBSET] [-m MODULE_NAME] [-a MODULE_ARGS] pattern`, `ansible: error: unrecognized arguments: ${c.bad}`], 2);
  const pattern = c.rest[0];
  if (!pattern) return fail(['usage: ansible [-h] [--version] [-v] [-b] [-i INVENTORY] [-l SUBSET] [-m MODULE_NAME] [-a MODULE_ARGS] pattern', 'ansible: error: the following arguments are required: pattern'], 2);
  const loaded = loadInventory(ctx, c.inventory);
  if ('exit' in loaded) return loaded;
  const { inv, path, cfg } = loaded;
  const warn = ctx.s.fs[path]?.type === 'file' ? [] : noInventory(path);
  let hosts = matchHosts(inv, pattern);
  if (c.limit) hosts = hosts.filter((h) => matchHosts(inv, c.limit!).includes(h));
  if (args.includes('--list-hosts')) return ok([`  hosts (${hosts.length}):`, ...hosts.map((h) => `    ${h}`)]);
  if (hosts.length === 0) return { out: [...warn, '[WARNING]: No hosts matched, nothing to do'], exit: 0, fail: false };
  const module = c.values['-m'] ?? c.values['--module-name'] ?? 'command';
  const modArgs = c.values['-a'] ?? c.values['--args'] ?? '';
  if (module === 'command' && modArgs === '') return fail(['ERROR! No argument passed to command module'], 1);
  const out = [...warn];
  let exit = 0;
  const user = c.user ?? cfg.remoteUser ?? ctx.s.user;
  for (const h of hosts) {
    const node = own(ctx.s.nodes, h);
    if (!node) {
      out.push(`${h} | UNREACHABLE! => {`, '    "changed": false,', `    "msg": "Failed to connect to the host via ssh: ssh: Could not resolve hostname ${h}: Name or service not known",`, '    "unreachable": true', '}');
      exit = 4;
      continue;
    }
    const res = runModule(module, module === 'command' || module === 'shell' ? modArgs : kvArgs(modArgs), node, {
      catalog: ctx.catalog,
      control: ctx.s,
      base: ctx.s.cwd,
      vars: {},
      root: c.become || cfg.become || user === 'root',
      exec: execOn(ctx),
    });
    if (module === 'command' || module === 'shell') {
      out.push(`${h} | ${res.failed ? 'FAILED' : 'CHANGED'} | rc=${res.rc ?? (res.failed ? 1 : 0)} >>`, ...(res.stdout ?? (res.failed ? [res.failed] : [])));
      if (res.failed) exit = 2;
      continue;
    }
    if (res.failed) {
      out.push(`${h} | FAILED! => {`, '    "changed": false,', `    "msg": ${JSON.stringify(res.failed)}`, '}');
      exit = 2;
      continue;
    }
    out.push(`${h} | ${res.changed ? 'CHANGED' : 'SUCCESS'} => {`, '    "ansible_facts": {', '        "discovered_interpreter_python": "/usr/bin/python3"', '    },', `    "changed": ${res.changed}${module === 'ping' ? ',' : ''}`, ...(module === 'ping' ? ['    "ping": "pong"'] : []), '}');
  }
  return exit === 0 ? ok(out) : { out, exit, fail: true };
};

const ansiblePlaybook: Command = (ctx, args) => {
  const c = common(args, []);
  if (args.includes('--version')) return ok(VERSION.map((l) => l.replace('%CFG%', readConfig(ctx.s, ctx.s.cwd, ctx.s.home).file ?? 'None').replace('ansible [', 'ansible-playbook [')));
  if (c.bad) return fail(['usage: ansible-playbook [-h] [--version] [-v] [-b] [-C] [-i INVENTORY] [-l SUBSET] [--syntax-check] playbook [playbook ...]', `ansible-playbook: error: unrecognized arguments: ${c.bad}`], 2);
  if (c.rest.length === 0) return fail(['usage: ansible-playbook [-h] [--version] [-v] [-b] [-C] [-i INVENTORY] [-l SUBSET] [--syntax-check] playbook [playbook ...]', 'ansible-playbook: error: the following arguments are required: playbook'], 2);
  const loaded = loadInventory(ctx, c.inventory);
  if ('exit' in loaded) return loaded;
  const { inv, path, cfg } = loaded;
  const warn = ctx.s.fs[path]?.type === 'file' ? [] : noInventory(path);
  const out = [...warn];
  let failed = false;
  for (const file of c.rest) {
    const p = abs(ctx, file);
    const n = ctx.s.fs[p];
    if (n?.type !== 'file') return fail([...out, `ERROR! the playbook: ${file} could not be found`], 1);
    const parsed = parsePlaybook(n.content ?? '', p);
    if ('error' in parsed) return fail([...out, ...parsed.error.split('\n')], 4);
    if (args.includes('--syntax-check')) {
      out.push('', `playbook: ${file}`);
      continue;
    }
    if (args.includes('--list-hosts')) {
      out.push('', `playbook: ${file}`);
      parsed.plays.forEach((pl, i) => {
        const hosts = matchHosts(inv, pl.hosts);
        out.push('', `  play #${i + 1} (${pl.hosts}): ${pl.name ?? pl.hosts}\tTAGS: []`, `    pattern: ['${pl.hosts}']`, `    hosts (${hosts.length}):`, ...hosts.map((h) => `      ${h}`));
      });
      continue;
    }
    const plays = c.become ? parsed.plays.map((pl) => ({ ...pl, become: true })) : parsed.plays;
    const r = runPlaybook(plays, ctx.s.nodes, {
      inventory: inv,
      catalog: ctx.catalog,
      control: ctx.s,
      base: dirname(p),
      cfg,
      user: c.user ?? ctx.s.user,
      limit: c.limit,
      check: c.check,
      exec: execOn(ctx),
      extraVars: c.extra,
    });
    out.push('', ...r.out);
    failed ||= r.failed;
  }
  // ansible-playbook exits 2 when a host failed; the output is the transcript either way
  return failed ? { out, exit: 2, fail: true, ui: { paced: true } } : { out, exit: 0, ui: { paced: true } };
};

const ansibleInventory: Command = (ctx, args) => {
  const c = common(args, ['--host']);
  const loaded = loadInventory(ctx, c.inventory);
  if ('exit' in loaded) return loaded;
  const { inv, path } = loaded;
  const warn = ctx.s.fs[path]?.type === 'file' ? [] : noInventory(path);
  const groups = Object.keys(inv.groups).filter((g) => g !== 'all' && g !== 'ungrouped');
  if (args.includes('--graph')) {
    const out = [...warn, '@all:'];
    const ungrouped = inv.groups['ungrouped'] ?? [];
    out.push('  |--@ungrouped:', ...ungrouped.map((h) => `  |  |--${h}`));
    for (const g of groups) out.push(`  |--@${g}:`, ...(own(inv.groups, g) ?? []).map((h) => `  |  |--${h}`));
    return ok(out);
  }
  if (args.includes('--list')) {
    const data: Record<string, unknown> = { _meta: { hostvars: inv.vars }, all: { children: ['ungrouped', ...groups] } };
    for (const g of groups) data[g] = { hosts: own(inv.groups, g) };
    if ((inv.groups['ungrouped'] ?? []).length > 0) data['ungrouped'] = { hosts: inv.groups['ungrouped'] };
    return ok([...warn, ...JSON.stringify(data, null, 4).split('\n')]);
  }
  if (c.values['--host']) return ok(JSON.stringify(own(inv.vars, c.values['--host']) ?? {}, null, 4).split('\n'));
  return fail(['usage: ansible-inventory [-h] [--version] [-v] [-i INVENTORY] [--list | --host HOST | --graph]', 'ansible-inventory: error: No action selected, at least one of --host, --graph or --list needs to be specified.'], 2);
};

const DOCS: Record<string, string> = {
  ping: 'Try to connect to host, verify a usable python and return pong on success',
  debug: 'Print statements during execution (msg, var)',
  dnf: 'Manages packages with the dnf package manager (name, state: present|latest|absent)',
  yum: 'Manages packages with the yum package manager (name, state)',
  package: 'Generic OS package manager (name, state)',
  service: 'Manage services (name, state: started|stopped|restarted|reloaded, enabled)',
  systemd: 'Manage systemd units (name, state, enabled)',
  copy: 'Copy files to remote locations (dest, content or src, mode, owner, group)',
  template: 'Template a file out to a target host (src: a .j2 file, dest, mode, owner, group)',
  file: 'Manage files and file properties (path, state: directory|touch|absent|file, mode, owner, group)',
  user: 'Manage user accounts (name, groups, append, shell, uid, state)',
  group: 'Add or remove groups (name, gid, state)',
  lineinfile: 'Manage lines in text files (path, line, regexp, state, create)',
  firewalld: 'Manage arbitrary ports/services with firewalld (service or port, permanent, immediate, state: enabled|disabled)',
  command: 'Execute commands on targets (no shell: no pipes or redirects)',
  shell: 'Execute shell commands on targets',
};

const ansibleDoc: Command = (_ctx, args) => {
  if (args.includes('-l') || args.includes('--list')) return ok(MODULES.map((m) => `ansible.builtin.${m.padEnd(12)} ${own(DOCS, m) ?? ''}`.replace('ansible.builtin.firewalld', 'ansible.posix.firewalld   ')));
  const m = args.find((a) => !a.startsWith('-'))?.replace(/^ansible\.(builtin|posix)\./, '');
  if (!m) return fail(['usage: ansible-doc [-l] [module]'], 2);
  const d = own(DOCS, m);
  if (!d) return fail([`[WARNING]: module ${m} not found in this terminal (ansible-doc -l lists the ones it has)`], 1);
  return ok([`> ${m.toUpperCase()}`, '', `        ${d}`]);
};

export const ANSIBLE_COMMANDS: Record<string, Command> = {
  ansible,
  'ansible-playbook': ansiblePlaybook,
  'ansible-inventory': ansibleInventory,
  'ansible-doc': ansibleDoc,
};
