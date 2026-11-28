// `cloud`: our own, provider-agnostic cloud CLI against the simulated account (src/sim/cloud.ts).
// Generic nouns and verbs, never a real provider's command name or syntax:
//
//   cloud projects list | config get project | config set project <p> | regions list | sizes list
//   cloud buckets list | describe <b> | set-acl <b> private|public-read | delete <b>
//   cloud vms list | describe <vm> | start|stop|delete <vm> | resize <vm> --size <s>
//   cloud dbs list | describe <db> | delete <db>
//   cloud vpcs list | subnets list | sgs list | sgs describe <sg>
//   cloud sgs allow|revoke <sg> --port <p> --from <cidr|sg/name> [--proto tcp|udp]
//   cloud iam roles list | roles describe <r> | policies list | policies describe <p>
//   cloud iam policies create <p> --allow <a,b> --on <r,s> | iam attach|detach <p> --role <r>
//   cloud iam can <role> <action> <resource>
//   cloud bill | budgets show | budgets set --monthly <euros> [--alert <percent>] | audit [-n N]
//
// `--project <p>` scopes a list or a change to another project; `--all-projects` lists them all.
// The tool's own output stays English, like every simulated tool (ARCHITECTURE.md, i18n).

import { own, setOwn } from '../../rules/own';
import {
  billLines, billTotal, buildResource, can, type CloudResource, type CloudState, HOURS_PER_MONTH, parseRule,
  PRICES, REGIONS, ruleText, SIZES, stmtText,
} from '../cloud';
import { clockTime } from '../base';
import { type CmdResult, type Command, type Ctx, fail, flags, isResult, ok, USAGE } from './util';

const NAME = /^[a-z0-9][a-z0-9-]{0,40}$/;

function table(rows: string[][]): string[] {
  const widths = rows[0]!.map((_, i) => Math.max(...rows.map((r) => (r[i] ?? '').length)));
  return rows.map((r) => r.map((c, i) => (i === r.length - 1 ? c : c.padEnd(widths[i]! + 2))).join('').trimEnd());
}

const euro = (n: number): string => `€${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

function log(c: CloudState, ctx: Ctx, what: string): void {
  c.audit.push(`2026-11-28 ${clockTime(ctx.s.counters.commands)}  you        ${what}`);
}

function of(c: CloudState, kind: string, project: string | null): CloudResource[] {
  return Object.values(c.resources)
    .filter((r) => r.kind === kind && (project === null || r.project === project))
    .sort((a, b) => a.project.localeCompare(b.project) || a.name.localeCompare(b.name));
}

const notFound = (kind: string, name: string, project: string): CmdResult =>
  fail([`ERROR: ${kind} "${name}" not found in project ${project}. List them with: cloud ${kind === 'bucket' ? 'buckets' : kind === 'vm' ? 'vms' : kind === 'db' ? 'dbs' : kind === 'sg' ? 'sgs' : kind + 's'} list`]);

function find(c: CloudState, kind: string, name: string | undefined, project: string): CloudResource | CmdResult {
  if (!name) return fail([`ERROR: name the ${kind}.`, `Usage: ${USAGE['cloud']}`]);
  const r = own(c.resources, `${kind}/${name}`);
  // a name is unique per kind across the account; a resource elsewhere says where it is
  if (r && r.project !== project) return fail([`ERROR: ${kind} "${name}" is in project ${r.project}, not ${project}. Add --project ${r.project}.`]);
  return r ?? notFound(kind, name, project);
}

const projectCol = (all: boolean, r: CloudResource) => (all ? [r.project] : []);

function describe(r: CloudResource): string[] {
  const out = [`name:      ${r.name}`, `kind:      ${r.kind}`, `project:   ${r.project}`, `region:    ${r.region}`];
  for (const [k, v] of Object.entries(r.attrs)) out.push(`${(k + ':').padEnd(10)} ${v}`);
  for (const [k, v] of Object.entries(r.lists)) {
    out.push(`${k}:`);
    out.push(...(v.length > 0 ? v.map((x) => `  - ${x}`) : ['  (none)']));
  }
  if (r.kind === 'vm' || r.kind === 'db') {
    const size = own(SIZES, r.attrs['size'] ?? '');
    if (size) out.push(`price:     €${size.hour.toFixed(3)} per hour while running (${size.cpu} vCPU, ${size.memory}${size.gpu ? `, ${size.gpu} GPU` : ''})`);
  }
  if (r.kind === 'policy') out.push('statements:', ...r.statements.map((s) => `  - ${stmtText(s)}`));
  return out;
}

// ------------------------------------------------------------------ per noun

function buckets(ctx: Ctx, c: CloudState, verb: string | undefined, args: string[], project: string, all: boolean): CmdResult {
  if (verb === 'list' || verb === undefined) {
    const list = of(c, 'bucket', all ? null : project);
    if (list.length === 0) return ok([`No buckets in project ${project}.`]);
    return ok(table([[...(all ? ['PROJECT'] : []), 'NAME', 'REGION', 'ACL', 'SIZE', 'OBJECTS'], ...list.map((r) => [...projectCol(all, r), r.name, r.region, r.attrs['acl'] ?? 'private', r.attrs['size'] ?? '0', r.attrs['objects'] ?? '0'])]));
  }
  const b = find(c, 'bucket', args[0], project);
  if (isResult(b)) return b;
  switch (verb) {
    case 'describe': {
      const out = describe(b);
      if (b.attrs['acl'] === 'public-read') out.push('', 'WARNING: anyone on the internet can list and read every object in this bucket.');
      return ok(out);
    }
    case 'set-acl': {
      const acl = args[1];
      if (acl !== 'private' && acl !== 'public-read') return fail(['ERROR: the acl is private or public-read.', 'Usage: cloud buckets set-acl <bucket> private|public-read']);
      const before = b.attrs['acl'];
      b.attrs['acl'] = acl;
      log(c, ctx, `set-acl bucket/${b.name} ${acl}`);
      return ok([before === acl ? `Bucket ${b.name} was already ${acl}.` : `Bucket ${b.name}: acl ${before} -> ${acl}.`]);
    }
    case 'delete':
      delete c.resources[`bucket/${b.name}`];
      if (!c.destroyed.includes(`bucket/${b.name}`)) c.destroyed.push(`bucket/${b.name}`);
      log(c, ctx, `delete bucket/${b.name}`);
      return ok([`Deleted bucket ${b.name} and its ${b.attrs['objects'] ?? '0'} objects.`]);
    default:
      return fail([`ERROR: unknown buckets command "${verb}".`, 'Usage: cloud buckets list | describe <b> | set-acl <b> private|public-read | delete <b>']);
  }
}

function machines(ctx: Ctx, c: CloudState, kind: 'vm' | 'db', verb: string | undefined, args: string[], project: string, all: boolean, size: string | undefined): CmdResult {
  const noun = kind === 'vm' ? 'vms' : 'dbs';
  if (verb === 'list' || verb === undefined) {
    const list = of(c, kind, all ? null : project);
    if (list.length === 0) return ok([`No ${noun} in project ${project}.`]);
    return ok(table([
      [...(all ? ['PROJECT'] : []), 'NAME', 'REGION', 'SIZE', 'STATE', '€/HOUR', 'SUBNET', ...(kind === 'vm' ? ['OWNER'] : [])],
      ...list.map((r) => {
        const s = own(SIZES, r.attrs['size'] ?? '');
        return [...projectCol(all, r), r.name, r.region, r.attrs['size'] ?? '?', r.attrs['state'] ?? '?', s ? s.hour.toFixed(3) : '?', r.attrs['subnet'] ?? '-', ...(kind === 'vm' ? [r.attrs['owner'] ?? '-'] : [])];
      }),
    ]));
  }
  const r = find(c, kind, args[0], project);
  if (isResult(r)) return r;
  const id = `${kind}/${r.name}`;
  switch (verb) {
    case 'describe':
      return ok(describe(r));
    case 'start':
    case 'stop': {
      const want = verb === 'start' ? 'running' : 'stopped';
      if (r.attrs['state'] === want) return ok([`${r.name} is already ${want}.`]);
      r.attrs['state'] = want;
      log(c, ctx, `${verb} ${id}`);
      return ok([`${r.name}: ${want}.${want === 'stopped' && kind === 'vm' && r.attrs['disk'] ? ` Compute billing stopped; its ${r.attrs['disk']} disk is still billed.` : ''}`]);
    }
    case 'delete':
      delete c.resources[id];
      if (!c.destroyed.includes(id)) c.destroyed.push(id);
      log(c, ctx, `delete ${id}`);
      return ok([`Deleted ${kind} ${r.name}${kind === 'vm' && r.attrs['disk'] ? ` and its ${r.attrs['disk']} disk` : ''}${kind === 'db' ? ' and all of its data' : ''}.`]);
    case 'resize': {
      if (kind !== 'vm') break;
      if (size === undefined) return fail(['ERROR: give the new size: --size <size>. cloud sizes list shows them.']);
      const s = own(SIZES, size);
      if (!s || s.kind !== 'vm') return fail([`ERROR: unknown vm size "${size}". cloud sizes list shows them.`]);
      const before = r.attrs['size'];
      r.attrs['size'] = size;
      log(c, ctx, `resize ${id} ${before} -> ${size}`);
      return ok([`${r.name}: ${before} -> ${size}${r.attrs['state'] === 'running' ? ' (restarted to resize)' : ''}.`]);
    }
    default:
      break;
  }
  return fail([`ERROR: unknown ${noun} command "${verb}".`, `Usage: cloud ${noun} list | describe <name> | start|stop|delete <name>${kind === 'vm' ? ' | resize <name> --size <size>' : ''}`]);
}

function sgs(ctx: Ctx, c: CloudState, verb: string | undefined, args: string[], project: string, all: boolean, f: Record<string, string | true>): CmdResult {
  if (verb === 'list' || verb === undefined) {
    const list = of(c, 'sg', all ? null : project);
    if (list.length === 0) return ok([`No security groups in project ${project}.`]);
    return ok(table([[...(all ? ['PROJECT'] : []), 'NAME', 'VPC', 'INGRESS RULES'], ...list.map((r) => [...projectCol(all, r), r.name, r.attrs['vpc'] ?? '-', String(r.lists['ingress']?.length ?? 0)])]));
  }
  const g = find(c, 'sg', args[0], project);
  if (isResult(g)) return g;
  if (verb === 'describe') {
    const users = Object.values(c.resources).filter((r) => r.lists['security_groups']?.includes(g.name)).map((r) => `${r.kind}/${r.name}`);
    return ok([
      `name:      ${g.name}`, `project:   ${g.project}`, `vpc:       ${g.attrs['vpc'] ?? '-'}`,
      'ingress (allowed in; replies to allowed traffic go back out by themselves: security groups are stateful):',
      ...((g.lists['ingress'] ?? []).length > 0 ? g.lists['ingress']!.map((x) => `  - ${x}`) : ['  (none: nothing gets in)']),
      'egress:    all traffic out allowed',
      `used by:   ${users.length > 0 ? users.join(', ') : '(nothing)'}`,
    ]);
  }
  if (verb === 'allow' || verb === 'revoke') {
    const port = f['port'];
    const from = f['from'];
    const proto = typeof f['proto'] === 'string' ? f['proto'] : 'tcp';
    if (typeof port !== 'string' || typeof from !== 'string') return fail([`ERROR: give --port <port> and --from <cidr | sg/name>.`, `Usage: cloud sgs ${verb} <sg> --port 443 --from 0.0.0.0/0`]);
    const rule = ruleText(proto, port, from);
    if (!parseRule(rule) || !(/^\d{1,3}(\.\d{1,3}){3}\/\d{1,2}$/.test(from) || /^sg\/[a-z0-9-]+$/.test(from))) return fail([`ERROR: "${rule}" is not a rule: a port (443) or range (1024-65535), from a CIDR (10.0.0.0/16) or a group (sg/web-sg).`]);
    const list = g.lists['ingress'] ?? [];
    if (verb === 'allow') {
      if (list.includes(rule)) return ok([`${g.name} already allows ${rule}.`]);
      g.lists['ingress'] = [...list, rule];
      log(c, ctx, `allow sg/${g.name} ${rule}`);
      return ok([`${g.name}: now allows ${rule}.`]);
    }
    if (!list.includes(rule)) return fail([`ERROR: ${g.name} has no rule "${rule}". cloud sgs describe ${g.name} lists its rules.`]);
    g.lists['ingress'] = list.filter((x) => x !== rule);
    log(c, ctx, `revoke sg/${g.name} ${rule}`);
    return ok([`${g.name}: removed ${rule}.`]);
  }
  return fail([`ERROR: unknown sgs command "${verb}".`, 'Usage: cloud sgs list | describe <sg> | allow|revoke <sg> --port <p> --from <cidr>']);
}

function iam(ctx: Ctx, c: CloudState, args: string[], project: string, f: Record<string, string | true>): CmdResult {
  const [noun, verb, name] = args;
  const csv = (v: string | true | undefined) => (typeof v === 'string' ? v.split(',').map((x) => x.trim()).filter((x) => x !== '') : []);
  if (noun === 'roles') {
    if (verb === 'list' || verb === undefined) {
      const list = of(c, 'role', null);
      return ok(list.length === 0 ? ['No roles.'] : table([['ROLE', 'POLICIES', 'USED BY'], ...list.map((r) => [r.name, (r.lists['policies'] ?? []).join(',') || '-', r.attrs['used_by'] ?? '-'])]));
    }
    if (verb === 'describe') {
      const r = own(c.resources, `role/${name ?? ''}`);
      if (!r) return fail([`ERROR: role "${name ?? ''}" not found. cloud iam roles list shows them.`]);
      const lines = [`role:      ${r.name}`, `used by:   ${r.attrs['used_by'] ?? '-'}`, 'policies:'];
      for (const p of r.lists['policies'] ?? []) {
        const pol = own(c.resources, `policy/${p}`);
        lines.push(`  ${p}`, ...(pol?.statements ?? []).map((s) => `    ${stmtText(s)}`));
      }
      if ((r.lists['policies'] ?? []).length === 0) lines.push('  (none: this role may do nothing)');
      return ok(lines);
    }
    return fail(['Usage: cloud iam roles list | describe <role>']);
  }
  if (noun === 'policies') {
    if (verb === 'list' || verb === undefined) {
      const list = of(c, 'policy', null);
      return ok(list.length === 0 ? ['No policies.'] : table([['POLICY', 'STATEMENTS', 'ATTACHED TO'], ...list.map((p) => [p.name, String(p.statements.length), of(c, 'role', null).filter((r) => r.lists['policies']?.includes(p.name)).map((r) => r.name).join(',') || '-'])]));
    }
    if (verb === 'describe') {
      const p = own(c.resources, `policy/${name ?? ''}`);
      if (!p) return fail([`ERROR: policy "${name ?? ''}" not found. cloud iam policies list shows them.`]);
      return ok([`policy:    ${p.name}`, ...(p.attrs['description'] ? [`about:     ${p.attrs['description']}`] : []), 'statements:', ...p.statements.map((s) => `  - ${stmtText(s)}`)]);
    }
    if (verb === 'create') {
      if (!name || !NAME.test(name)) return fail(['ERROR: name the policy (lower case, digits and dashes).', 'Usage: cloud iam policies create <name> --allow <action,...> --on <resource,...>']);
      if (own(c.resources, `policy/${name}`)) return fail([`ERROR: policy "${name}" already exists.`]);
      const allow = csv(f['allow']);
      const deny = csv(f['deny']);
      const on = csv(f['on']);
      if ((allow.length === 0 && deny.length === 0) || on.length === 0) return fail(['ERROR: a policy needs --allow (or --deny) actions and --on resources, e.g. --allow bucket.write --on bucket/customer-exports']);
      const r = buildResource(`policy/${name}`, { statements: [{ ...(allow.length ? { allow } : {}), ...(deny.length ? { deny } : {}), on }] }, project, own(c.projects, project)?.region ?? REGIONS[0])!;
      setOwn(c.resources, `policy/${name}`, r);
      log(c, ctx, `create policy/${name}`);
      return ok([`Created policy ${name}:`, ...r.statements.map((s) => `  ${stmtText(s)}`)]);
    }
    return fail(['Usage: cloud iam policies list | describe <policy> | create <name> --allow <actions> --on <resources>']);
  }
  if (noun === 'attach' || noun === 'detach') {
    const policy = verb;
    const role = f['role'];
    if (!policy || typeof role !== 'string') return fail([`Usage: cloud iam ${noun} <policy> --role <role>`]);
    const r = own(c.resources, `role/${role}`);
    if (!r) return fail([`ERROR: role "${role}" not found.`]);
    if (!own(c.resources, `policy/${policy}`)) return fail([`ERROR: policy "${policy}" not found.`]);
    const list = r.lists['policies'] ?? [];
    if (noun === 'attach') {
      if (list.includes(policy)) return ok([`${policy} is already attached to ${role}.`]);
      r.lists['policies'] = [...list, policy];
    } else {
      if (!list.includes(policy)) return fail([`ERROR: ${policy} is not attached to ${role}.`]);
      r.lists['policies'] = list.filter((p) => p !== policy);
    }
    log(c, ctx, `${noun} policy/${policy} role/${role}`);
    return ok([`${noun === 'attach' ? 'Attached' : 'Detached'} ${policy} ${noun === 'attach' ? 'to' : 'from'} ${role}.`]);
  }
  if (noun === 'can') {
    const [, role, action, resource] = args;
    if (!role || !action || !resource) return fail(['Usage: cloud iam can <role> <action> <resource>   e.g. cloud iam can export-job bucket.write bucket/customer-exports']);
    if (!own(c.resources, `role/${role.replace(/^role\//, '')}`)) return fail([`ERROR: role "${role}" not found.`]);
    const v = can(c, role, action, resource);
    return v.allowed
      ? ok([`ALLOWED: ${role} may ${action} on ${resource} (policy ${v.by}).`])
      : { out: [`DENIED: ${role} may not ${action} on ${resource} (${v.deniedBy ? `explicitly denied by ${v.deniedBy}` : 'no policy allows it'}).`], exit: 1, fail: false };
  }
  return fail([`Usage: ${USAGE['cloud']}`]);
}

function bill(c: CloudState): CmdResult {
  const lines = billLines(c);
  const total = billTotal(c);
  const out = table([['PROJECT', 'RESOURCE', '€/MONTH', 'WHAT'], ...lines.map((l) => [l.project, l.id, euro(l.euros), l.what])]);
  out.push('', `Monthly run rate: ${euro(total)} (what a month costs with today's resources: running machines x ${HOURS_PER_MONTH} h; disks €${PRICES.disk}/GB, buckets €${PRICES.bucket}/GB a month)`);
  if (c.budget) {
    const pct = Math.round((total / c.budget.monthly) * 100);
    out.push(`Budget: ${euro(c.budget.monthly)} a month, alert at ${c.budget.alert}%: now at ${pct}%${pct >= c.budget.alert ? ' (ALERT)' : ''}.`);
  } else out.push('Budget: none set. Nobody gets an alert, whatever this costs. (cloud budgets set --monthly <euros>)');
  return ok(out);
}

function budgets(ctx: Ctx, c: CloudState, verb: string | undefined, f: Record<string, string | true>): CmdResult {
  if (verb === 'show' || verb === undefined) return ok([c.budget ? `Monthly budget ${euro(c.budget.monthly)}, alert at ${c.budget.alert}%.` : 'No budget set.']);
  if (verb === 'set') {
    const monthly = Number(f['monthly']);
    const alert = f['alert'] === undefined ? 80 : Number(f['alert']);
    if (!Number.isFinite(monthly) || monthly <= 0) return fail(['ERROR: give a monthly amount in euros: --monthly 500']);
    if (!Number.isInteger(alert) || alert < 1 || alert > 100) return fail(['ERROR: --alert is a percentage from 1 to 100.']);
    c.budget = { monthly: Math.round(monthly), alert };
    log(c, ctx, `budget set ${Math.round(monthly)} alert ${alert}%`);
    return ok([`Budget set: ${euro(Math.round(monthly))} a month; an alert goes out at ${alert}%.`]);
  }
  return fail(['Usage: cloud budgets show | set --monthly <euros> [--alert <percent>]']);
}

// ------------------------------------------------------------------ the command

const HELP = [
  'cloud: the account on this machine. Usage: cloud <noun> <verb> [name] [--flags]',
  '',
  '  projects list            config get project | config set project <p>    regions list   sizes list',
  '  buckets list             buckets describe <b>     buckets set-acl <b> private|public-read',
  '  vms list                 vms describe <vm>        vms start|stop|delete <vm>   vms resize <vm> --size <s>',
  '  dbs list                 dbs describe <db>        vpcs list   subnets list',
  '  sgs list                 sgs describe <sg>        sgs allow|revoke <sg> --port <p> --from <cidr|sg/name>',
  '  iam roles list           iam roles describe <r>   iam policies list   iam policies describe <p>',
  '  iam policies create <p> --allow <action,...> --on <resource,...>',
  '  iam attach|detach <policy> --role <r>             iam can <role> <action> <resource>',
  '  bill                     budgets show             budgets set --monthly <euros> [--alert <percent>]',
  '  audit [-n N]             who changed what, and when',
  '',
  '  --project <p> works on another project; --all-projects lists every project.',
  '  Actions look like bucket.read, bucket.write, bucket.set-acl, vm.stop; resources like bucket/<name>, vm/<name>; * matches all.',
];

export const cloud: Command = (ctx, args) => {
  const c = ctx.s.cloud;
  if (!c) return fail([ctx.t('sh.not_found', { cmd: 'cloud' })], 127);
  const r = flags(ctx, 'cloud', args, {
    value: 'n',
    long: { project: 'value', 'all-projects': 'bool', size: 'value', port: 'value', from: 'value', proto: 'value', allow: 'value', deny: 'value', on: 'value', role: 'value', monthly: 'value', alert: 'value', help: 'bool' },
  });
  if (isResult(r)) return r;
  const { f, rest } = r;
  const projectFlag = f['project'];
  const project = typeof projectFlag === 'string' ? projectFlag : c.project;
  if (!own(c.projects, project)) return fail([`ERROR: no project "${project}". cloud projects list shows yours.`]);
  const all = f['all-projects'] === true;
  const [noun, verb, ...more] = rest;
  const size = typeof f['size'] === 'string' ? f['size'] : undefined;
  if (noun === undefined || noun === 'help' || f['help'] === true) return ok(HELP);
  switch (noun) {
    case 'projects':
      return ok(table([['PROJECT', 'REGION', 'RESOURCES', ''], ...Object.entries(c.projects).map(([p, v]) => [p, v.region, String(Object.values(c.resources).filter((x) => x.project === p).length), p === c.project ? '(current)' : ''])]));
    case 'config':
      if (verb === 'get') return ok([c.project]);
      if (verb === 'set' && more[0] === 'project' && more[1]) {
        if (!own(c.projects, more[1])) return fail([`ERROR: no project "${more[1]}". cloud projects list shows yours.`]);
        c.project = more[1];
        return ok([`Current project: ${more[1]}.`]);
      }
      return fail(['Usage: cloud config get project | cloud config set project <project>']);
    case 'regions':
      return ok(table([['REGION', 'WHERE'], ...[['nl-ams', 'Amsterdam'], ['de-fra', 'Frankfurt'], ['ie-dub', 'Dublin'], ['us-east', 'Virginia'], ['sg-sin', 'Singapore']]]));
    case 'sizes':
      return ok(table([['SIZE', 'FOR', 'vCPU', 'MEMORY', 'GPU', '€/HOUR', '€/MONTH (730 h)'], ...Object.entries(SIZES).map(([n, s]) => [n, s.kind, String(s.cpu), s.memory, String(s.gpu ?? 0), s.hour.toFixed(3), euro(s.hour * HOURS_PER_MONTH)])]));
    case 'buckets':
      return buckets(ctx, c, verb, more, project, all);
    case 'vms':
      return machines(ctx, c, 'vm', verb, more, project, all, size);
    case 'dbs':
      return machines(ctx, c, 'db', verb, more, project, all, size);
    case 'vpcs': {
      const list = of(c, 'vpc', all ? null : project);
      return ok(list.length === 0 ? [`No VPCs in project ${project}.`] : table([[...(all ? ['PROJECT'] : []), 'VPC', 'REGION', 'CIDR'], ...list.map((v) => [...projectCol(all, v), v.name, v.region, v.attrs['cidr'] ?? '-'])]));
    }
    case 'subnets': {
      const list = of(c, 'subnet', all ? null : project);
      return ok(list.length === 0 ? [`No subnets in project ${project}.`] : table([[...(all ? ['PROJECT'] : []), 'SUBNET', 'VPC', 'CIDR', 'ROUTE TO INTERNET'], ...list.map((s) => [...projectCol(all, s), s.name, s.attrs['vpc'] ?? '-', s.attrs['cidr'] ?? '-', s.attrs['public'] === 'true' ? 'yes (public)' : 'no (private)'])]));
    }
    case 'sgs':
      return sgs(ctx, c, verb, more, project, all, f);
    case 'iam':
      return iam(ctx, c, [verb ?? '', ...more].filter((x, i) => i > 0 || x !== ''), project, f);
    case 'bill':
      return bill(c);
    case 'budgets':
      return budgets(ctx, c, verb, f);
    case 'audit': {
      const n = typeof f['n'] === 'string' ? Math.max(1, Number(f['n']) || 20) : 20;
      const lines = c.audit.slice(-n);
      return ok(lines.length === 0 ? ['(no activity)'] : ['WHEN                 WHO        WHAT', ...lines]);
    }
    default:
      return fail([`ERROR: unknown command "${noun}".`, `Usage: ${USAGE['cloud']}`]);
  }
};
