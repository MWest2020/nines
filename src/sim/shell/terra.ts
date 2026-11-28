// `terra`: our own small infrastructure-as-code tool (DESIGN.md, Cloud branch). It reads the
// configuration in the working directory (every *.yaml file with a `resources:` map), compares
// it with what it manages (the state) and with the real cloud (src/sim/cloud.ts), and shows or
// makes the difference:
//
//   terra plan               what apply would do: + create, ~ change, -/+ replace, - destroy
//   terra apply [--yes]      refresh the state, then do the plan; without --yes it only shows it
//   terra drift              managed resources changed outside terra since the last apply
//   terra state list | show <id>     what terra manages
//   terra import <id>        start managing a resource that already exists
//
// The configuration format, our own (YAML):
//
//   project: shop-prod                 default project (and its region) for new resources
//   resources:
//     vm/web-1:                        kind/name; only the attributes written here are compared
//       size: m-4
//       security_groups: [web-sg]
//     sg/web-sg:
//       ingress: ["tcp 443 from 0.0.0.0/0"]
//
// Like real IaC tools: a resource in the state but not in the code is destroyed; a resource in
// the cloud but not in the state is invisible to terra; the name is the cloud name, so renaming a
// resource in the code means destroying the old one and creating a new, empty one.

import { parseDocument } from 'yaml';
import { has, own } from '../../rules/own';
import {
  applyAction, type Change, type CloudState, drift, plan, type PlanAction, splitId, type TerraConfig, type TerraState,
} from '../cloud';
import { join } from '../path';
import type { SimState } from '../state';
import { listDir } from '../vfs';
import { clockTime } from '../base';
import { type CmdResult, type Command, type Ctx, fail, flags, isResult, ok, USAGE } from './util';

const isMap = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** The configuration in a folder, or the errors that stop terra reading it. */
export function loadConfig(s: SimState, dir: string): { config: TerraConfig } | { errors: string[]; none?: true } {
  const files = listDir(s, dir).filter((n) => /\.ya?ml$/.test(n) && s.fs[join(dir, n)]?.type === 'file').sort();
  const cfg: TerraConfig = { project: s.cloud?.project ?? 'default', region: 'nl-ams', resources: {}, files: [] };
  const errors: string[] = [];
  for (const name of files) {
    const node = s.fs[join(dir, name)];
    const text = node?.type === 'file' ? (node.content ?? '') : '';
    const doc = parseDocument(text, { uniqueKeys: true });
    if (doc.errors.length > 0) {
      const e = doc.errors[0]!;
      const line = e.linePos?.[0]?.line;
      errors.push(`Error: ${name}${line ? ` line ${line}` : ''}: ${(e.message.split('\n')[0] ?? e.message).replace(/ at line \d+, column \d+:?$/, '')}`);
      continue;
    }
    const data: unknown = doc.toJS();
    if (!isMap(data) || !isMap(data['resources'])) continue; // not a terra file
    cfg.files.push(name);
    if (typeof data['project'] === 'string') cfg.project = data['project'];
    if (typeof data['region'] === 'string') cfg.region = data['region'];
    for (const [id, attrs] of Object.entries(data['resources'])) {
      if (!splitId(id)) {
        errors.push(`Error: ${name}: "${id}" is not a resource: write kind/name, e.g. vm/web-1 (kinds: bucket, vm, db, vpc, subnet, sg, role, policy)`);
        continue;
      }
      if (!isMap(attrs)) {
        errors.push(`Error: ${name}: ${id} needs its attributes as a map (key: value lines under it)`);
        continue;
      }
      if (has(cfg.resources, id)) {
        errors.push(`Error: ${id} is written twice (in ${name} and an earlier file)`);
        continue;
      }
      Object.defineProperty(cfg.resources, id, { value: attrs, enumerable: true, writable: true, configurable: true });
    }
  }
  if (errors.length > 0) return { errors };
  if (cfg.files.length === 0) return { errors: [], none: true };
  return { config: cfg };
}

/** The plan for the scenario's configuration folder, for the facts; null when it does not load. */
export function planFor(s: SimState): PlanAction[] | null {
  if (!s.cloud || !s.terra) return null;
  const r = loadConfig(s, s.terra.dir);
  return 'config' in r ? plan(s.cloud, s.terra, r.config) : null;
}

const show = (v: string | string[]): string => (Array.isArray(v) ? `[${v.map((x) => `"${x}"`).join(', ')}]` : `"${v}"`);

function changeLines(changes: Change[]): string[] {
  const out: string[] = [];
  for (const ch of changes) {
    if (Array.isArray(ch.from) && Array.isArray(ch.to)) {
      const gone = ch.from.filter((x) => !(ch.to as string[]).includes(x));
      const added = ch.to.filter((x) => !(ch.from as string[]).includes(x));
      out.push(`      ${ch.key}:`, ...gone.map((x) => `        - "${x}"`), ...added.map((x) => `        + "${x}"`));
    } else out.push(`      ${ch.key}: ${show(ch.from)} -> ${show(ch.to)}`);
  }
  return out;
}

function planLines(actions: PlanAction[]): string[] {
  if (actions.length === 0) return ['No changes. The cloud matches the code.'];
  const out: string[] = ['terra will:', ''];
  for (const a of actions) {
    if (a.op === 'create') out.push(`  + ${a.id}  (create)${a.exists ? '  !! it already exists in the cloud but not in the state: terra import ' + a.id : ''}`);
    else if (a.op === 'destroy') out.push(`  - ${a.id}  (destroy: in the state, not in the code)`);
    else if (a.op === 'replace') out.push(`-/+ ${a.id}  (replace: destroy, then create a new one)`, ...changeLines(a.changes));
    else out.push(`  ~ ${a.id}  (change in place)`, ...changeLines(a.changes));
  }
  const n = (op: string) => actions.filter((a) => a.op === op || (op === 'create' && a.op === 'replace') || (op === 'destroy' && a.op === 'replace')).length;
  out.push('', `Plan: ${n('create')} to create, ${actions.filter((a) => a.op === 'update').length} to change, ${n('destroy')} to destroy.`);
  return out;
}

function needConfig(ctx: Ctx): { config: TerraConfig; c: CloudState; t: TerraState } | CmdResult {
  const c = ctx.s.cloud;
  const t = ctx.s.terra;
  if (!c || !t) return fail([ctx.t('sh.not_found', { cmd: 'terra' })], 127);
  const r = loadConfig(ctx.s, ctx.s.cwd);
  if ('errors' in r) {
    if (r.none) return fail([`Error: no terra configuration in ${ctx.s.cwd} (no .yaml file with resources:).`, ctx.t('sh.terra_where', { dir: t.dir })]);
    return fail(r.errors);
  }
  return { config: r.config, c, t };
}

export const terra: Command = (ctx, args) => {
  const r = flags(ctx, 'terra', args, { bool: 'y', long: { yes: 'bool', 'auto-approve': 'bool' } });
  if (isResult(r)) return r;
  const { f, rest } = r;
  const usage = () => fail([`Usage: ${USAGE['terra']}`]);
  const c = ctx.s.cloud;
  const t = ctx.s.terra;
  if (!c || !t) return fail([ctx.t('sh.not_found', { cmd: 'terra' })], 127);
  switch (rest[0]) {
    case 'plan': {
      const n = needConfig(ctx);
      if (isResult(n)) return n;
      return ok(planLines(plan(n.c, n.t, n.config)), { pager: true });
    }
    case 'apply': {
      const n = needConfig(ctx);
      if (isResult(n)) return n;
      // like a real apply: first bring the state up to date with the real cloud (refresh); the
      // refreshed state is only saved when the apply goes ahead (or there is nothing to apply)
      const unrefreshed = structuredClone(n.t.managed);
      for (const id of Object.keys(n.t.managed)) {
        const now = own(n.c.resources, id);
        if (now) Object.defineProperty(n.t.managed, id, { value: structuredClone(now), enumerable: true, writable: true, configurable: true });
        else delete n.t.managed[id];
      }
      const actions = plan(n.c, n.t, n.config);
      if (actions.length === 0) return ok(['No changes. The cloud matches the code; the state is refreshed.']);
      if (f['yes'] !== true && f['y'] !== true && f['auto-approve'] !== true) {
        n.t.managed = unrefreshed;
        return { out: [...planLines(actions), '', ctx.t('sh.terra_confirm')], exit: 1, fail: false };
      }
      const clash = actions.find((a) => a.op === 'create' && a.exists);
      if (clash) n.t.managed = unrefreshed;
      if (clash) return fail([`Error: ${clash.id} already exists in the cloud and terra does not manage it. Nothing was changed.`, `Bring it under terra first: terra import ${clash.id}`]);
      const out: string[] = [];
      for (const a of actions) {
        applyAction(n.c, n.t, n.config, a);
        const verb = a.op === 'create' ? 'created' : a.op === 'destroy' ? 'destroyed' : a.op === 'replace' ? 'replaced (destroyed and created anew)' : 'changed';
        out.push(`${a.id}: ${verb}`);
        n.c.audit.push(`2026-11-28 ${clockTime(ctx.s.counters.commands)}  terra      ${a.op} ${a.id}`);
      }
      const count = (ops: string[]) => actions.filter((a) => ops.includes(a.op)).length;
      out.push('', `Applied: ${count(['create', 'replace'])} created, ${count(['update'])} changed, ${count(['destroy', 'replace'])} destroyed.`);
      return ok(out);
    }
    case 'drift': {
      const d = drift(c, t);
      if (d.length === 0) return ok(['No drift: every managed resource is as terra last left it.']);
      const out = ['Changed outside terra since the last apply (state -> the real cloud):', ''];
      for (const x of d) {
        if (x.gone) out.push(`  ! ${x.id}  deleted outside terra`);
        else out.push(`  ~ ${x.id}`, ...changeLines(x.changes));
      }
      out.push('', `${d.length} resource${d.length === 1 ? '' : 's'} drifted. terra plan shows what applying the code would do about it.`);
      return ok(out, { pager: true });
    }
    case 'state': {
      if (rest[1] === 'list') return ok(Object.keys(t.managed).sort());
      if (rest[1] === 'show' && rest[2]) {
        const m = own(t.managed, rest[2]);
        if (!m) return fail([`Error: ${rest[2]} is not in the state. terra state list shows what terra manages.`]);
        return ok([`# ${rest[2]} as terra last saw it`, `project: ${m.project}`, `region: ${m.region}`, ...Object.entries(m.attrs).map(([k, v]) => `${k}: ${v}`), ...Object.entries(m.lists).map(([k, v]) => `${k}: [${v.join(', ')}]`)]);
      }
      return fail(['Usage: terra state list | terra state show <kind/name>']);
    }
    case 'import': {
      const id = rest[1];
      if (!id || !splitId(id)) return fail(['Usage: terra import <kind/name>   e.g. terra import vm/web-3']);
      const now = own(c.resources, id);
      if (!now) return fail([`Error: ${id} does not exist in the cloud.`]);
      if (has(t.managed, id)) return fail([`Error: ${id} is already managed by terra.`]);
      // like real IaC tools: the code must describe it first, or there is nothing to import it into
      const n = needConfig(ctx);
      if (isResult(n)) return n;
      if (!has(n.config.resources, id)) return fail([`Error: ${id} is not in the configuration. Write ${id} in the code first, then import it.`]);
      Object.defineProperty(t.managed, id, { value: structuredClone(now), enumerable: true, writable: true, configurable: true });
      return ok([`Imported ${id}: terra manages it from now on. terra plan shows where the code and the cloud still differ.`]);
    }
    case 'version':
      return ok(['terra 0.9.0 (Nines)']);
    default:
      return usage();
  }
};

