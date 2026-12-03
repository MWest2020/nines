// The fictional provider behind `tofu` (DESIGN.md, Cloud branch, The IaC tool): nines/nines, one
// resource type per kind of the simulated cloud (src/sim/cloud.ts). The cloud is ours, so the
// provider and its resource types are ours too; no real provider's name appears. OpenTofu itself
// (its CLI, its language, its messages) is the real thing.

import type { CloudKind } from '../cloud';

export const PROVIDER = 'nines/nines';
export const PROVIDER_SOURCE = 'registry.opentofu.org/nines/nines';
export const PROVIDER_VERSION = '1.4.0';
export const TOFU_VERSION = '1.13.11';

export type AttrType = 'string' | 'number' | 'bool' | 'set';

export interface TypeSchema {
  kind: CloudKind;
  /** what the provider calls it in its own error messages */
  noun: string;
  /** the arguments the code may set (name is required); `id` is computed */
  args: Record<string, AttrType>;
  /** arguments whose change replaces the object: a new one is created, the old destroyed */
  replace: readonly string[];
}

const where = { project: 'string', region: 'string' } as const;

export const TYPES: Record<string, TypeSchema> = {
  nines_bucket: { kind: 'bucket', noun: 'bucket', args: { name: 'string', ...where, acl: 'string' }, replace: ['name', 'project', 'region'] },
  nines_vm: {
    kind: 'vm',
    noun: 'VM',
    args: { name: 'string', ...where, size: 'string', state: 'string', disk: 'string', subnet: 'string', security_groups: 'set', owner: 'string' },
    replace: ['name', 'project', 'region', 'subnet'],
  },
  nines_database: {
    kind: 'db',
    noun: 'database',
    args: { name: 'string', ...where, size: 'string', state: 'string', storage: 'string', engine: 'string', subnet: 'string', security_groups: 'set' },
    replace: ['name', 'project', 'region', 'subnet', 'engine'],
  },
  nines_vpc: { kind: 'vpc', noun: 'VPC', args: { name: 'string', ...where, cidr: 'string' }, replace: ['name', 'project', 'region', 'cidr'] },
  nines_subnet: { kind: 'subnet', noun: 'subnet', args: { name: 'string', ...where, vpc: 'string', cidr: 'string', public: 'bool' }, replace: ['name', 'project', 'region', 'vpc', 'cidr'] },
  nines_security_group: { kind: 'sg', noun: 'security group', args: { name: 'string', ...where, vpc: 'string', ingress: 'set' }, replace: ['name', 'project', 'region', 'vpc'] },
  nines_iam_role: { kind: 'role', noun: 'role', args: { name: 'string', ...where, policies: 'set', used_by: 'string' }, replace: ['name', 'project'] },
  nines_iam_policy: { kind: 'policy', noun: 'policy', args: { name: 'string', ...where, description: 'string' }, replace: ['name', 'project'] },
};

export const TYPE_OF_KIND = Object.fromEntries(Object.entries(TYPES).map(([t, s]) => [s.kind, t])) as Record<CloudKind, string>;

/** The type of an attribute as state and plans show it: computed ones too (a bucket's objects). */
export function attrType(type: string, key: string): AttrType {
  const s = Object.hasOwn(TYPES, type) ? TYPES[type]! : undefined;
  if (s && Object.hasOwn(s.args, key)) return s.args[key]!;
  if (key === 'objects') return 'number';
  if (key === 'public') return 'bool';
  if (key === 'security_groups' || key === 'ingress' || key === 'policies') return 'set';
  return 'string';
}
