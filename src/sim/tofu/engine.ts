// What `tofu` does to the state and the simulated cloud (DESIGN.md, Cloud branch, The IaC tool),
// pure and plain JSON like the rest of SimState. OpenTofu's model, cut down:
//
// - The state maps resource addresses (nines_vm.web_1) to the object as OpenTofu last saw it.
// - Refresh reads every object in the state from the cloud. What differs is drift: changed
//   outside OpenTofu. A refresh-only plan shows all of it; applying one writes it to the state and
//   changes nothing in the cloud. A normal plan only mentions drift a changing resource reads.
// - The plan compares the code with the refreshed state: + create (in the code, not the state),
//   ~ update in place, -/+ replace (an argument that cannot change in place, such as name or
//   subnet), - destroy (in the state, not in the code). An object in the cloud that the state does
//   not know is invisible: creating one with its name fails at apply, the way a provider refuses a
//   duplicate; `tofu import` brings it under management first.
// - Apply runs the plan, then saves the refreshed state with the changes in it.

import { buildResource, type CloudResource, type CloudState, LIST_ATTRS, parseRule, REGIONS, SIZES } from '../cloud';
import type { Diag } from './hcl';
import { EvalError, Evaluator, isUnknown, outputKind, resourceRefs, type SimDiag, type TfConfig, type TfResource, UNKNOWN, type Unknown, type Val } from './config';
import { TYPES } from './schema';

/** What OpenTofu remembers: managed objects by address, output values, and a serial that every
 *  write bumps (a saved plan made at an older serial is stale). */
export interface TofuState {
  dir: string;
  resources: Record<string, CloudResource>;
  outputs: Record<string, Val>;
  /** for list outputs: a set (from a resource's set attribute) or a tuple (a list literal) */
  outputKinds: Record<string, 'set' | 'tuple'>;
  serial: number;
  /** plans saved with -out, by absolute path: what was planned and against which serial */
  plans: Record<string, SavedPlan>;
  /** the one-time note about `terraform` was shown in this session */
  aliasNoted: boolean;
}

export interface SavedPlan {
  /** the plan as it was made: applied as it is, never planned again */
  plan: Plan;
  serial: number;
  /** the configuration the plan was made from, file by file */
  files: Record<string, string>;
}

export type PlanMode = 'normal' | 'refresh-only' | 'destroy';

/** A displayed value: a string (numbers and bools too, typed by the schema), a set, or unknown. */
export type DVal = string | string[] | Unknown;
export type Obj = Record<string, DVal>;

export interface Change {
  addr: string;
  type: string;
  action: 'create' | 'update' | 'replace' | 'delete' | 'move';
  before: Obj | null;
  after: Obj | null;
  /** the arguments that force the replacement */
  forces: string[];
  /** delete: the code no longer has it */
  gone?: true;
  movedFrom?: string;
  createFirst?: true;
}

export interface Drift {
  addr: string;
  type: string;
  before: Obj;
  /** null: deleted outside OpenTofu */
  after: Obj | null;
  /** the attributes a normal plan mentions (relevant to a change); all in refresh-only mode */
  shown: string[] | 'all';
}

export interface OutputChange {
  name: string;
  before: Val | undefined;
  after: Val | undefined;
  sensitive: boolean;
}

export interface Plan {
  mode: PlanMode;
  changes: Change[];
  drift: Drift[];
  outputs: OutputChange[];
  /** the state after refresh and moves, before any change */
  refreshed: Record<string, CloudResource>;
  targets: string[];
  vars: Record<string, string>;
  serial: number;
  /** warnings to print before the plan (-target) */
  warnings: Diag[];
}

export const cloudId = (r: Pick<CloudResource, 'kind' | 'name'>): string => `${r.kind}/${r.name}`;
export const typeOf = (addr: string): string => addr.slice(0, addr.indexOf('.'));

/** The scenario's state at the start: each address -> a cloud object, optionally as it was at the
 *  last apply (before someone clicked in the console). */
export function createTofu(spec: { dir: string; state: Record<string, string | { id: string; was?: Record<string, string | number | boolean | string[]> }> }, cloud: CloudState | null): TofuState {
  const resources: Record<string, CloudResource> = {};
  for (const [addr, v] of Object.entries(spec.state)) {
    const id = typeof v === 'string' ? v : v.id;
    const cur = cloud && Object.hasOwn(cloud.resources, id) ? cloud.resources[id]! : null;
    const base = cur ? structuredClone(cur) : buildResource(id, {}, cloud?.project ?? 'default', 'nl-ams');
    if (!base) continue;
    const was = typeof v === 'string' ? undefined : v.was;
    for (const [k, x] of Object.entries(was ?? {})) {
      if (LIST_ATTRS[base.kind].includes(k)) setOwn(base.lists, k, Array.isArray(x) ? x.map(String) : [String(x)]);
      else if (k === 'project' || k === 'region') base[k] = String(x);
      else setOwn(base.attrs, k, String(x));
    }
    setOwn(resources, addr, base);
  }
  return { dir: spec.dir, resources, outputs: {}, outputKinds: {}, serial: 1, plans: {}, aliasNoted: false };
}

function setOwn<T>(rec: Record<string, T>, key: string, value: NoInfer<T>): void {
  Object.defineProperty(rec, key, { value, writable: true, enumerable: true, configurable: true });
}

/** An object as the state and plans show it: id, name, project, region and its attributes. */
export function objOf(r: CloudResource): Obj {
  const o: Obj = { id: r.name, name: r.name, project: r.project, region: r.region };
  for (const [k, v] of Object.entries(r.attrs)) setOwn(o, k, v);
  for (const [k, v] of Object.entries(r.lists)) setOwn(o, k, [...v]);
  return o;
}

const sameSet = (a: string[], b: string[]): boolean => a.length === b.length && [...a].sort().join('\n') === [...b].sort().join('\n');
export function sameVal(a: DVal | undefined, b: DVal | undefined): boolean {
  if (isUnknown(a) || isUnknown(b)) return false;
  if (Array.isArray(a) || Array.isArray(b)) return Array.isArray(a) && Array.isArray(b) && sameSet(a, b);
  return (a ?? null) === (b ?? null);
}

/** Read the managed objects from the cloud: the refreshed state, and what changed outside. */
export function refresh(c: CloudState, t: TofuState): { refreshed: Record<string, CloudResource>; drift: Drift[] } {
  const refreshed: Record<string, CloudResource> = {};
  const drift: Drift[] = [];
  for (const addr of Object.keys(t.resources).sort()) {
    const was = t.resources[addr]!;
    const id = cloudId(was);
    const now = Object.hasOwn(c.resources, id) ? c.resources[id]! : null;
    if (!now) {
      drift.push({ addr, type: typeOf(addr), before: objOf(was), after: null, shown: 'all' });
      continue;
    }
    setOwn(refreshed, addr, structuredClone(now));
    const b = objOf(was);
    const a = objOf(now);
    if ([...new Set([...Object.keys(a), ...Object.keys(b)])].some((k) => !sameVal(own(b, k), own(a, k)))) drift.push({ addr, type: typeOf(addr), before: b, after: a, shown: 'all' });
  }
  return { refreshed, drift };
}

/** How many managed objects changed outside OpenTofu since the state was written (the tofu_drift fact). */
export const driftCount = (c: CloudState, t: TofuState): number => refresh(c, t).drift.length;

const own = <T>(rec: Record<string, T>, k: string): T | undefined => (Object.hasOwn(rec, k) ? rec[k] : undefined);

/** Provider-side checks on a desired object (the nines provider's own validation). */
function validate(r: TfResource, want: Obj, c: CloudState): void {
  const kind = TYPES[r.type]!.kind;
  const fail = (key: string, summary: string): never => {
    const a = own(r.args, key);
    throw new EvalError({ severity: 'error', summary, detail: '', file: r.file, line: (a ?? r).pos.line, context: r.context, address: r.addr });
  };
  const str = (k: string): string | undefined => {
    const v = own(want, k);
    return typeof v === 'string' && own(r.args, k) ? v : undefined;
  };
  const size = str('size');
  if (size !== undefined && (kind === 'vm' || kind === 'db')) {
    const valid = Object.entries(SIZES).filter(([, s]) => s.kind === kind).map(([n]) => n);
    if (!valid.includes(size)) fail('size', `expected size to be one of [${valid.map((x) => `"${x}"`).join(' ')}], got ${size}`);
  }
  const region = str('region');
  if (region !== undefined && !(REGIONS as readonly string[]).includes(region)) fail('region', `expected region to be one of [${REGIONS.map((x) => `"${x}"`).join(' ')}], got ${region}`);
  const project = str('project');
  if (project !== undefined && !Object.hasOwn(c.projects, project)) fail('project', `project "${project}" not found`);
  const acl = str('acl');
  if (acl !== undefined && acl !== 'private' && acl !== 'public-read') fail('acl', `expected acl to be one of ["private" "public-read"], got ${acl}`);
  const state = str('state');
  if (state !== undefined && state !== 'running' && state !== 'stopped') fail('state', `expected state to be one of ["running" "stopped"], got ${state}`);
  for (const k of ['disk', 'storage']) {
    const v = str(k);
    if (v !== undefined && !/^\d+(\.\d+)?[KMGT]?$/.test(v)) fail(k, `invalid value for ${k} (a size such as "40G"), got ${v}`);
  }
  const ingress = own(want, 'ingress');
  if (Array.isArray(ingress) && own(r.args, 'ingress')) for (const rule of ingress) if (!parseRule(rule)) fail('ingress', `invalid ingress rule "${rule}": write a rule as "tcp 443 from 0.0.0.0/0", "tcp 1024-65535 from 10.0.0.0/16" or "tcp 5432 from sg/web-sg"`);
}

/** The object the code describes for one resource, given what is known now. */
function desired(r: TfResource, ev: Evaluator, c: CloudState): Obj {
  const o: Obj = {};
  for (const key of Object.keys(r.args)) {
    const v = ev.arg(r, key);
    if (v !== null) setOwn(o, key, v);
  }
  const project = own(o, 'project') ?? ev.provider('project') ?? c.project;
  setOwn(o, 'project', project);
  if (!own(o, 'region')) setOwn(o, 'region', (typeof project === 'string' && Object.hasOwn(c.projects, project) ? c.projects[project]!.region : null) ?? ev.provider('region') ?? 'nl-ams');
  return o;
}

export interface PlanOpts {
  mode: PlanMode;
  targets: string[];
  vars: Record<string, string>;
  /** false: plan against the state as it is, without reading the cloud (-refresh=false) */
  refresh: boolean;
}

/** The evaluator for a plan: references to a resource read the code, else the (refreshed) state. */
function evaluatorFor(cfg: TfConfig, c: CloudState, state: Record<string, CloudResource>, vars: Record<string, string>): Evaluator {
  const ev: Evaluator = new Evaluator(cfg, vars, (addr, attr) => {
    const r = cfg.resources[addr]!;
    const have = own(state, addr);
    if (attr === 'id') {
      if (!have) return UNKNOWN;
      const name = ev.arg(r, 'name');
      return name === have.name ? have.name : UNKNOWN;
    }
    const v = ev.arg(r, attr);
    if (v !== null) return isUnknown(v) ? UNKNOWN : v;
    if (attr === 'project') return ev.provider('project') ?? c.project;
    if (attr === 'region') return desired(r, ev, c)['region'] as string;
    if (!have) return UNKNOWN;
    const o = objOf(have);
    const x = own(o, attr);
    return x === undefined ? null : (x as Val);
  });
  return ev;
}

const matchesTarget = (addr: string, targets: string[]): boolean => targets.length === 0 || targets.some((t) => t === addr || addr.startsWith(`${t}.`));

/** Make a plan. Errors come back as OpenTofu's diagnostics. */
export function makePlan(c: CloudState, t: TofuState, cfg: TfConfig, opts: PlanOpts): { plan: Plan } | { diags: SimDiag[] } {
  const { refreshed, drift } = opts.refresh ? refresh(c, t) : { refreshed: structuredClone(t.resources), drift: [] as Drift[] };
  // moved blocks: an object in the state at `from` now lives at `to`, untouched
  const movedTo = new Map<string, string>();
  for (const m of cfg.moved) {
    if (own(refreshed, m.from) && !own(refreshed, m.to) && own(cfg.resources, m.to) && !own(cfg.resources, m.from)) {
      setOwn(refreshed, m.to, refreshed[m.from]!);
      delete refreshed[m.from];
      movedTo.set(m.to, m.from);
    }
  }
  const ev = evaluatorFor(cfg, c, refreshed, opts.vars);
  const changes: Change[] = [];
  const warnings: Diag[] = [];
  if (opts.targets.length > 0) {
    warnings.push({
      severity: 'warning',
      summary: 'Resource targeting is in effect',
      detail: 'You are creating a plan with either the -target option or the -exclude option, which means that the result of this plan may not represent all of the changes requested by the current configuration.\n\nThe -target and -exclude options are not for routine use, and are provided only for exceptional situations such as recovering from errors or mistakes, or when OpenTofu specifically suggests to use it as part of an error message.',
    });
  }
  try {
    if (opts.mode === 'normal') {
      for (const addr of Object.keys(cfg.resources).sort()) {
        if (!matchesTarget(addr, opts.targets)) continue;
        const r = cfg.resources[addr]!;
        const want = desired(r, ev, c);
        validate(r, want, c);
        const have = own(refreshed, addr);
        if (!have) {
          changes.push({ addr, type: r.type, action: 'create', before: null, after: { id: UNKNOWN, ...want }, forces: [] });
          continue;
        }
        const before = objOf(have);
        const ignore = r.lifecycle.ignoreChanges;
        const changed = Object.keys(want).filter((k) => (ignore === 'all' ? false : !ignore.includes(k)) && !sameVal(own(before, k), own(want, k)));
        const from = movedTo.get(addr);
        if (changed.length === 0) {
          if (from) changes.push({ addr, type: r.type, action: 'move', before, after: before, forces: [], movedFrom: from });
          continue;
        }
        const forces = changed.filter((k) => TYPES[r.type]!.replace.includes(k));
        const after: Obj = { ...before };
        for (const k of changed) setOwn(after, k, want[k]!);
        if (forces.length > 0) {
          after['id'] = UNKNOWN;
          if (prevents(r, ev)) throw preventDestroy(r);
          changes.push({ addr, type: r.type, action: 'replace', before, after, forces, ...(from ? { movedFrom: from } : {}), ...(r.lifecycle.createBeforeDestroy ? { createFirst: true as const } : {}) });
        } else changes.push({ addr, type: r.type, action: 'update', before, after, forces: [], ...(from ? { movedFrom: from } : {}) });
      }
      for (const addr of Object.keys(refreshed).sort()) {
        if (own(cfg.resources, addr) || !matchesTarget(addr, opts.targets)) continue;
        changes.push({ addr, type: typeOf(addr), action: 'delete', before: objOf(refreshed[addr]!), after: null, forces: [], gone: true });
      }
    } else if (opts.mode === 'destroy') {
      for (const addr of Object.keys(refreshed).sort()) {
        if (!matchesTarget(addr, opts.targets)) continue;
        const r = own(cfg.resources, addr);
        if (r && prevents(r, ev)) throw preventDestroy(r);
        changes.push({ addr, type: typeOf(addr), action: 'delete', before: objOf(refreshed[addr]!), after: null, forces: [] });
      }
    }
    changes.sort((a, b) => (a.addr < b.addr ? -1 : a.addr > b.addr ? 1 : 0));
    // drift a normal plan mentions: attributes of drifted objects that a changing resource reads
    if (opts.mode !== 'refresh-only') {
      const read = new Map<string, Set<string>>();
      for (const ch of changes) {
        const r = own(cfg.resources, ch.addr);
        if (!r || ch.action === 'move') continue;
        for (const a of Object.values(r.args)) for (const ref of resourceRefs(a.expr, cfg)) read.set(ref.addr, (read.get(ref.addr) ?? new Set()).add(ref.attr));
      }
      for (const d of drift) {
        const attrs = read.get(d.addr);
        d.shown = attrs ? [...attrs].filter((k) => !sameVal(own(d.before, k), d.after ? own(d.after, k) : undefined)) : [];
      }
    }
    // outputs: what apply would store
    const outputs: OutputChange[] = [];
    if (opts.mode !== 'destroy') {
      const after = opts.mode === 'refresh-only' ? refreshed : applyPreview(refreshed, changes, cfg, c);
      const oev = evaluatorFor(cfg, c, after, opts.vars);
      for (const name of Object.keys(cfg.outputs).sort()) {
        const v = opts.mode === 'normal' && changes.length > 0 ? oev.output(name) : evaluatorFor(cfg, c, refreshed, opts.vars).output(name);
        const was = own(t.outputs, name);
        if (was === undefined || JSON.stringify(was) !== JSON.stringify(v)) outputs.push({ name, before: was, after: v, sensitive: cfg.outputs[name]!.sensitive });
      }
      for (const name of Object.keys(t.outputs).sort()) if (!own(cfg.outputs, name)) outputs.push({ name, before: t.outputs[name], after: undefined, sensitive: false });
    } else for (const name of Object.keys(t.outputs).sort()) outputs.push({ name, before: t.outputs[name], after: undefined, sensitive: false });
    return { plan: { mode: opts.mode, changes, drift, outputs, refreshed, targets: opts.targets, vars: opts.vars, serial: t.serial, warnings } };
  } catch (e) {
    if (e instanceof EvalError) return { diags: [e.diag] };
    throw e;
  }
}

/** lifecycle.prevent_destroy: a literal, or an expression evaluated now (OpenTofu 1.13). */
function prevents(r: TfResource, ev: Evaluator): boolean {
  const p = r.lifecycle.preventDestroy;
  if (typeof p === 'boolean') return p;
  const v = ev.value(p, { file: r.file, context: r.context });
  return v === true || v === 'true';
}

function preventDestroy(r: TfResource): EvalError {
  return new EvalError({
    severity: 'error',
    summary: 'Resource instance cannot be destroyed',
    detail: `Resource instance ${r.addr} has prevent_destroy set, but the plan calls for it to be destroyed.\n\nTo proceed, either disable prevent_destroy for this resource or exclude instances of this resource from this round using:\n    -exclude="${r.addr}"`,
    // OpenTofu points at the block's header and finds no enclosing block there: no ", in ..." part
    file: r.file,
    line: r.pos.line,
  });
}

/** The state as it would be after the plan, with unknown ids still unknown: for output values. */
function applyPreview(refreshed: Record<string, CloudResource>, changes: Change[], cfg: TfConfig, c: CloudState): Record<string, CloudResource> {
  const out = { ...refreshed };
  for (const ch of changes) {
    if (ch.action === 'delete') delete out[ch.addr];
    else if (ch.after && !isUnknown(ch.after['name'])) {
      const r = toResource(ch.type, ch.after, c);
      if (r) setOwn(out, ch.addr, r);
    }
  }
  void cfg;
  return out;
}

/** A cloud object from a desired object (an apply's create or replace). */
function toResource(type: string, o: Obj, c: CloudState): CloudResource | null {
  const kind = TYPES[type]!.kind;
  const raw: Record<string, string | string[]> = {};
  for (const [k, v] of Object.entries(o)) if (k !== 'id' && k !== 'name' && !isUnknown(v)) setOwn(raw, k, v);
  const name = o['name'];
  if (typeof name !== 'string') return null;
  const project = typeof o['project'] === 'string' ? o['project'] : c.project;
  return buildResource(`${kind}/${name}`, raw, project, typeof o['region'] === 'string' ? o['region'] : 'nl-ams');
}

export interface ApplyStep {
  addr: string;
  op: 'create' | 'update' | 'delete';
  id: string;
}

export interface ApplyResult {
  steps: ApplyStep[];
  /** provider errors, per resource */
  errors: Diag[];
  added: number;
  changed: number;
  destroyed: number;
}

/** Order: everything that goes away first (newest dependants first), then creates and updates by
 *  kind (networks before what lives in them), as a dependency graph would. */
const KIND_ORDER = ['vpc', 'subnet', 'sg', 'policy', 'role', 'bucket', 'vm', 'db'];
const kindRank = (type: string): number => KIND_ORDER.indexOf(TYPES[type]?.kind ?? 'vm');

/**
 * Run a plan against the cloud and the state. The state becomes the refreshed one with every
 * change in it; a refresh-only plan only writes the refreshed state. Values a create could not know
 * at plan time (a new resource's id) are worked out as the resources come into being.
 */
export function applyPlan(c: CloudState, t: TofuState, cfg: TfConfig, plan: Plan, audit: (line: string) => void): ApplyResult {
  const state = plan.refreshed;
  const res: ApplyResult = { steps: [], errors: [], added: 0, changed: 0, destroyed: 0 };
  const gone = plan.changes.filter((ch) => ch.action === 'delete' || (ch.action === 'replace' && !ch.createFirst)).sort((a, b) => kindRank(b.type) - kindRank(a.type) || (a.addr < b.addr ? -1 : 1));
  const made = plan.changes.filter((ch) => ch.action !== 'delete' && ch.action !== 'move').sort((a, b) => kindRank(a.type) - kindRank(b.type) || (a.addr < b.addr ? -1 : 1));
  const destroy = (addr: string) => {
    const r = state[addr]!;
    const id = cloudId(r);
    delete c.resources[id];
    delete state[addr];
    if (!c.destroyed.includes(id)) c.destroyed.push(id);
    res.steps.push({ addr, op: 'delete', id: r.name });
    res.destroyed++;
    audit(`delete ${id}`);
  };
  for (const ch of gone) destroy(ch.addr);
  for (const ch of made) {
    const r = cfg.resources[ch.addr]!;
    const ev = evaluatorFor(cfg, c, state, plan.vars);
    let want: Obj;
    try {
      want = desired(r, ev, c);
    } catch (e) {
      if (e instanceof EvalError) {
        res.errors.push({ ...e.diag, address: ch.addr });
        continue;
      }
      throw e;
    }
    if (ch.action === 'create' || ch.action === 'replace') {
      const obj = toResource(r.type, want, c);
      if (!obj) continue;
      const id = cloudId(obj);
      if (Object.hasOwn(c.resources, id)) {
        const noun = TYPES[r.type]!.noun;
        res.errors.push({
          severity: 'error',
          summary: `creating ${noun} "${obj.name}": a ${noun} with this name already exists in project ${obj.project}`,
          detail: `To manage the existing ${noun} with OpenTofu, import it into the state: tofu import ${ch.addr} ${obj.name}`,
          file: r.file,
          line: r.pos.line,
          context: r.context,
          address: ch.addr,
        });
        continue;
      }
      const old = ch.action === 'replace' && ch.createFirst ? own(state, ch.addr) : undefined;
      setOwn(c.resources, id, obj);
      res.steps.push({ addr: ch.addr, op: 'create', id: obj.name });
      res.added++;
      audit(`create ${id}`);
      if (old) destroy(ch.addr);
      setOwn(state, ch.addr, structuredClone(obj));
      continue;
    }
    const have = state[ch.addr]!;
    const live = c.resources[cloudId(have)];
    if (!live) continue;
    const ignore = r.lifecycle.ignoreChanges;
    for (const [k, v] of Object.entries(want)) {
      if (k === 'name' || isUnknown(v) || (ignore !== 'all' && ignore.includes(k)) || ignore === 'all') continue;
      if (k === 'project' || k === 'region') live[k] = v as string;
      else if (Array.isArray(v)) setOwn(live.lists, k, [...v]);
      else setOwn(live.attrs, k, v);
    }
    setOwn(state, ch.addr, structuredClone(live));
    res.steps.push({ addr: ch.addr, op: 'update', id: live.name });
    res.changed++;
    audit(`update ${cloudId(live)}`);
  }
  t.resources = state;
  // outputs, from the state as it is now
  if (plan.mode !== 'destroy') {
    const ev = evaluatorFor(cfg, c, state, plan.vars);
    const outputs: Record<string, Val> = {};
    const kinds: Record<string, 'set' | 'tuple'> = {};
    for (const name of Object.keys(cfg.outputs).sort()) {
      try {
        setOwn(outputs, name, ev.output(name));
        const k = outputKind(cfg, name);
        if (k) setOwn(kinds, name, k);
      } catch (e) {
        if (!(e instanceof EvalError)) throw e;
      }
    }
    t.outputs = outputs;
    t.outputKinds = kinds;
  } else {
    t.outputs = {};
    t.outputKinds = {};
  }
  t.serial++;
  return res;
}

