// The simulated cloud (DESIGN.md, Cloud branch): a small, provider-agnostic account that the
// `cloud` command reads and changes and that OpenTofu (`tofu`, src/sim/tofu/) plans and applies against.
// Our own names and syntax, never a real provider's. Pure and plain JSON, like the rest of
// SimState: no clock, no randomness, no network.
//
// The model, per resource (`kind/name`): a project and a region, scalar attributes (a bucket's
// acl, a VM's size and state), string lists (a security group's ingress rules, a role's
// policies, a VM's security groups) and, for a policy, its statements. The monthly bill is
// computed from the catalogue below; IAM is default deny, an allow grants, an explicit deny
// always wins.

import type { CloudSpec, PolicyStatementSpec } from '../content/types';
import { has, own, setOwn } from '../rules/own';
import { parseSize } from './size';

export const CLOUD_KINDS = ['bucket', 'vm', 'db', 'vpc', 'subnet', 'sg', 'role', 'policy'] as const;
export type CloudKind = (typeof CLOUD_KINDS)[number];

/** Attributes that are lists of strings, per kind; everything else is a scalar. */
export const LIST_ATTRS: Record<CloudKind, readonly string[]> = {
  bucket: [],
  vm: ['security_groups'],
  db: ['security_groups'],
  vpc: [],
  subnet: [],
  sg: ['ingress'],
  role: ['policies'],
  policy: [],
};

/** Changing one of these replaces the resource (destroy, then create): a new disk, empty data. */
export const REPLACE_ATTRS: Record<CloudKind, readonly string[]> = {
  bucket: ['region'],
  vm: ['subnet', 'region'],
  db: ['subnet', 'region', 'engine'],
  vpc: ['cidr', 'region'],
  subnet: ['vpc', 'cidr'],
  sg: ['vpc'],
  role: [],
  policy: [],
};

export interface Statement {
  effect: 'allow' | 'deny';
  actions: string[];
  resources: string[];
}

export interface CloudResource {
  kind: CloudKind;
  name: string;
  project: string;
  region: string;
  attrs: Record<string, string>;
  lists: Record<string, string[]>;
  statements: Statement[];
}

export interface CloudState {
  /** the project commands use when no --project is given (cloud config set project) */
  project: string;
  projects: Record<string, { region: string }>;
  resources: Record<string, CloudResource>;
  /** a monthly budget in euros and the percentage at which it alerts; null = none */
  budget: { monthly: number; alert: number } | null;
  /** the account's activity log, oldest first: the scenario's lines, then the player's */
  audit: string[];
  /** every resource id ever deleted or replaced, so a database recreated empty still counts as lost */
  destroyed: string[];
}

// ------------------------------------------------------------------ the catalogue

/** Machine sizes and their on-demand price per hour, in euros. */
export const SIZES: Record<string, { kind: 'vm' | 'db'; cpu: number; memory: string; gpu?: number; hour: number }> = {
  's-1': { kind: 'vm', cpu: 1, memory: '2 GiB', hour: 0.012 },
  's-2': { kind: 'vm', cpu: 2, memory: '4 GiB', hour: 0.024 },
  'm-4': { kind: 'vm', cpu: 4, memory: '16 GiB', hour: 0.096 },
  'm-8': { kind: 'vm', cpu: 8, memory: '32 GiB', hour: 0.192 },
  'gpu-1': { kind: 'vm', cpu: 8, memory: '64 GiB', gpu: 1, hour: 5.5 },
  'db-s': { kind: 'db', cpu: 2, memory: '4 GiB', hour: 0.05 },
  'db-m': { kind: 'db', cpu: 4, memory: '16 GiB', hour: 0.2 },
  'db-l': { kind: 'db', cpu: 8, memory: '64 GiB', hour: 0.8 },
};
/** A month of a resource that runs all the time: 24 x 365 / 12, what pricing calculators use. */
export const HOURS_PER_MONTH = 730;
/** Euros per GB per month. A stopped VM still pays for its disk. */
export const PRICES = { disk: 0.08, dbStorage: 0.1, bucket: 0.02 } as const;
export const REGIONS = ['nl-ams', 'de-fra', 'ie-dub', 'us-east', 'sg-sin'] as const;

const GB = 1024 ** 3;
const gb = (v: string | undefined): number => {
  if (!v) return 0;
  try {
    return parseSize(v) / GB;
  } catch {
    return 0;
  }
};

// ------------------------------------------------------------------ building it

export const resourceId = (r: Pick<CloudResource, 'kind' | 'name'>): string => `${r.kind}/${r.name}`;

export function splitId(id: string): { kind: CloudKind; name: string } | null {
  const m = /^([a-z]+)\/([a-z0-9][a-z0-9-]*)$/.exec(id);
  if (!m || !(CLOUD_KINDS as readonly string[]).includes(m[1]!)) return null;
  return { kind: m[1] as CloudKind, name: m[2]! };
}

type SpecValue = string | number | boolean | string[] | PolicyStatementSpec[];

function statementsOf(raw: unknown): Statement[] {
  if (!Array.isArray(raw)) return [];
  const out: Statement[] = [];
  for (const s of raw as PolicyStatementSpec[]) {
    if (typeof s !== 'object' || s === null) continue;
    if (s.allow) out.push({ effect: 'allow', actions: [...s.allow], resources: [...s.on] });
    if (s.deny) out.push({ effect: 'deny', actions: [...s.deny], resources: [...s.on] });
  }
  return out;
}

/** A resource from its id and the attributes content (or an OpenTofu configuration) gives it. */
export function buildResource(id: string, raw: Record<string, SpecValue>, project: string, projectRegion: string): CloudResource | null {
  const k = splitId(id);
  if (!k) return null;
  const r: CloudResource = { kind: k.kind, name: k.name, project, region: projectRegion, attrs: {}, lists: {}, statements: [] };
  for (const [key, value] of Object.entries(raw)) {
    if (key === 'project' && typeof value === 'string') r.project = value;
    else if (key === 'region' && typeof value === 'string') r.region = value;
    else if (key === 'statements') r.statements = statementsOf(value);
    else if (LIST_ATTRS[k.kind].includes(key)) setOwn(r.lists, key, Array.isArray(value) ? value.map(String) : [String(value)]);
    else if (!Array.isArray(value)) setOwn(r.attrs, key, String(value));
  }
  for (const key of LIST_ATTRS[k.kind]) if (!has(r.lists, key)) setOwn(r.lists, key, []);
  // defaults a provider would fill in
  if ((k.kind === 'vm' || k.kind === 'db') && !has(r.attrs, 'state')) r.attrs['state'] = 'running';
  if (k.kind === 'bucket' && !has(r.attrs, 'acl')) r.attrs['acl'] = 'private';
  return r;
}

export function createCloud(spec: CloudSpec): CloudState {
  const projects: Record<string, { region: string }> = {};
  for (const [p, v] of Object.entries(spec.projects)) setOwn(projects, p, { region: v.region });
  const resources: Record<string, CloudResource> = {};
  for (const [id, raw] of Object.entries(spec.resources ?? {})) {
    const project = typeof raw['project'] === 'string' ? raw['project'] : spec.project;
    const r = buildResource(id, raw, project, own(projects, project)?.region ?? 'nl-ams');
    if (r) setOwn(resources, id, r);
  }
  return {
    project: spec.project,
    projects,
    resources,
    budget: spec.budget !== undefined ? { monthly: spec.budget, alert: 80 } : null,
    audit: [...(spec.audit ?? [])],
    destroyed: [],
  };
}

// ------------------------------------------------------------------ questions about it

/** One resource's attribute as a string: scalars, lists joined with ", ", project and region. */
export function valueOf(r: CloudResource | undefined, key: string): string {
  if (!r) return '';
  if (key === 'project') return r.project;
  if (key === 'region') return r.region;
  if (has(r.lists, key)) return own(r.lists, key)!.join(', ');
  return own(r.attrs, key) ?? '';
}

/** A monthly estimate, per resource, in euros (cents rounded). */
export function billLines(c: CloudState): { id: string; project: string; what: string; euros: number }[] {
  const out: { id: string; project: string; what: string; euros: number }[] = [];
  for (const [id, r] of Object.entries(c.resources)) {
    const size = own(SIZES, r.attrs['size'] ?? '');
    let euros = 0;
    const parts: string[] = [];
    if (r.kind === 'vm') {
      const running = r.attrs['state'] === 'running';
      if (running && size) {
        euros += size.hour * HOURS_PER_MONTH;
        parts.push(`${r.attrs['size']} ${HOURS_PER_MONTH} h x €${size.hour.toFixed(3)}`);
      } else parts.push(`${r.attrs['size'] ?? '?'} stopped: no compute`);
      const disk = gb(r.attrs['disk']);
      if (disk > 0) {
        euros += disk * PRICES.disk;
        parts.push(`disk ${disk} GB`);
      }
    } else if (r.kind === 'db') {
      if (r.attrs['state'] === 'running' && size) {
        euros += size.hour * HOURS_PER_MONTH;
        parts.push(`${r.attrs['size']} ${HOURS_PER_MONTH} h x €${size.hour.toFixed(3)}`);
      }
      const storage = gb(r.attrs['storage']);
      if (storage > 0) {
        euros += storage * PRICES.dbStorage;
        parts.push(`storage ${storage} GB`);
      }
    } else if (r.kind === 'bucket') {
      const stored = gb(r.attrs['size']);
      euros += stored * PRICES.bucket;
      parts.push(`${stored} GB stored`);
    } else continue;
    out.push({ id, project: r.project, what: parts.join(', '), euros: Math.round(euros * 100) / 100 });
  }
  return out.sort((a, b) => b.euros - a.euros || a.id.localeCompare(b.id));
}

export const billTotal = (c: CloudState): number => Math.round(billLines(c).reduce((s, l) => s + l.euros, 0) * 100) / 100;

/** Does an action or resource pattern match? "*", an exact name, or a prefix ending in "*". */
function matches(pattern: string, value: string): boolean {
  if (pattern === '*') return true;
  if (pattern.endsWith('*')) return value.startsWith(pattern.slice(0, -1));
  return pattern === value;
}

/** IAM: may this role do this action on this resource? Default deny; an explicit deny wins. */
export function can(c: CloudState, role: string, action: string, resource: string): { allowed: boolean; by: string | null; deniedBy: string | null } {
  const roleId = role.startsWith('role/') ? role : `role/${role}`;
  const r = own(c.resources, roleId);
  let by: string | null = null;
  let deniedBy: string | null = null;
  for (const p of r?.lists['policies'] ?? []) {
    const policy = own(c.resources, `policy/${p}`);
    for (const s of policy?.statements ?? []) {
      if (!s.actions.some((a) => matches(a, action)) || !s.resources.some((x) => matches(x, resource))) continue;
      if (s.effect === 'deny') deniedBy ??= p;
      else by ??= p;
    }
  }
  return { allowed: by !== null && deniedBy === null, by, deniedBy };
}

/** An ingress rule: "tcp 443 from 0.0.0.0/0", "tcp 1024-65535 from 10.0.0.0/16", "tcp 5432 from sg/web-sg". */
export function parseRule(rule: string): { proto: string; from: number; to: number; source: string } | null {
  const m = /^(tcp|udp|all) (all|\d{1,5}(?:-\d{1,5})?) from (\S+)$/.exec(rule.trim());
  if (!m) return null;
  const [lo, hi] = m[2] === 'all' ? [0, 65535] : m[2]!.split('-').map(Number);
  const to = hi ?? lo!;
  if (lo! > 65535 || to > 65535 || lo! > to) return null;
  return { proto: m[1]!, from: lo!, to, source: m[3]! };
}

export const ruleText = (proto: string, port: string, source: string): string => `${proto} ${port} from ${source}`;

/** Is TCP traffic to `port` open from exactly this source (a CIDR or sg/name) in this group? */
export function isOpen(c: CloudState, sg: string, port: number, source: string): boolean {
  const g = own(c.resources, sg.startsWith('sg/') ? sg : `sg/${sg}`);
  return (g?.lists['ingress'] ?? []).some((rule) => {
    const r = parseRule(rule);
    return r !== null && (r.proto === 'tcp' || r.proto === 'all') && r.source === source && port >= r.from && port <= r.to;
  });
}

export const stmtText = (s: Statement): string => `${s.effect} ${s.actions.join(',')} on ${s.resources.join(',')}`;
