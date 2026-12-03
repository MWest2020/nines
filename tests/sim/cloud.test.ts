// The simulated cloud (src/sim/cloud.ts), the `cloud` command (src/sim/shell/cloud.ts) and the facts
// content asks about it (src/sim/facts.ts): the model on its own first, then the command on a small
// account, then the facts through a session. OpenTofu (`tofu`) has its own tests: tests/sim/tofu.test.ts.

import { describe, expect, it } from 'vitest';
import type { ScenarioSpec } from '../../src/content/types';
import { billTotal, buildResource, can, createCloud, HOURS_PER_MONTH, isOpen, parseRule, SIZES } from '../../src/sim/cloud';
import { complete } from '../../src/terminal/complete';
import { run, saveFile } from '../../src/sim/session';
import { FIXTURE, session, sh, t } from '../helpers';

const ACCOUNT: ScenarioSpec['cloud'] = {
  project: 'prod',
  projects: { prod: { region: 'nl-ams' }, lab: { region: 'de-fra' } },
  resources: {
    'bucket/assets': { acl: 'public-read', size: '10G', objects: 5 },
    'bucket/exports': { acl: 'public-read', size: '2G', objects: 3 },
    'vm/web-1': { size: 's-2', state: 'running', disk: '40G', subnet: 'web-a', security_groups: ['web-sg'] },
    'vm/gpu-1': { project: 'lab', size: 'gpu-1', state: 'running', disk: '100G' },
    'db/main': { size: 'db-s', state: 'running', storage: '50G' },
    'sg/web-sg': { vpc: 'net', ingress: ['tcp 443 from 0.0.0.0/0', 'tcp 22 from 0.0.0.0/0', 'tcp 1024-2048 from 10.0.0.0/16'] },
    'role/job': { policies: ['all', 'no-delete'] },
    'role/reader': { policies: ['read-assets'] },
    'policy/all': { statements: [{ allow: ['*'], on: ['*'] }] },
    'policy/no-delete': { statements: [{ deny: ['bucket.delete'], on: ['bucket/*'] }] },
    'policy/read-assets': { statements: [{ allow: ['bucket.read'], on: ['bucket/assets'] }] },
  },
  audit: ['2026-11-27 10:00:00  ann        set-acl bucket/exports public-read'],
};

const INFRA_TF = `provider "nines" {
  project = "prod"
}

resource "nines_vm" "web_1" {
  name = "web-1"
  size = "s-2"
}

resource "nines_security_group" "web" {
  name    = "web-sg"
  ingress = ["tcp 443 from 0.0.0.0/0"]
}

resource "nines_bucket" "new" {
  name = "new"
  acl  = "private"
}
`;

const SPEC: ScenarioSpec = {
  ...FIXTURE,
  cloud: ACCOUNT,
  files: { ...FIXTURE.files, '/home/dev/infra/main.tf': INFRA_TF },
  tofu: { dir: '/home/dev/infra', state: { 'nines_vm.web_1': { id: 'vm/web-1', was: { size: 's-1' } }, 'nines_security_group.web': 'sg/web-sg', 'nines_database.main': 'db/main' } },
};

describe('the cloud model', () => {
  it('bills running machines for 730 hours, disks always, buckets by size', () => {
    const c = createCloud(ACCOUNT!);
    const vm = SIZES['s-2']!.hour * HOURS_PER_MONTH + 40 * 0.08;
    const gpu = 5.5 * 730 + 100 * 0.08;
    const db = 0.05 * 730 + 50 * 0.1;
    expect(billTotal(c)).toBeCloseTo(vm + gpu + db + 12 * 0.02, 2);
    c.resources['vm/gpu-1']!.attrs['state'] = 'stopped';
    // a stopped VM still pays for its disk
    expect(billTotal(c)).toBeCloseTo(vm + 100 * 0.08 + db + 12 * 0.02, 2);
  });
  it('IAM: default deny, an allow grants, an explicit deny wins, prefixes match', () => {
    const c = createCloud(ACCOUNT!);
    expect(can(c, 'job', 'vm.delete', 'vm/web-1')).toMatchObject({ allowed: true, by: 'all' });
    expect(can(c, 'role/job', 'bucket.delete', 'bucket/exports')).toMatchObject({ allowed: false, deniedBy: 'no-delete' });
    expect(can(c, 'reader', 'bucket.read', 'bucket/assets').allowed).toBe(true);
    expect(can(c, 'reader', 'bucket.read', 'bucket/exports').allowed).toBe(false);
    expect(can(c, 'nobody', 'bucket.read', 'bucket/assets').allowed).toBe(false);
  });
  it('security groups: exact sources, single ports and ranges', () => {
    const c = createCloud(ACCOUNT!);
    expect(isOpen(c, 'web-sg', 22, '0.0.0.0/0')).toBe(true);
    expect(isOpen(c, 'sg/web-sg', 1500, '10.0.0.0/16')).toBe(true);
    expect(isOpen(c, 'web-sg', 1500, '0.0.0.0/0')).toBe(false);
    expect(isOpen(c, 'web-sg', 80, '0.0.0.0/0')).toBe(false);
    expect(parseRule('tcp 70000 from 0.0.0.0/0')).toBeNull();
    expect(parseRule('tcp 5432 from sg/app')).toMatchObject({ from: 5432, to: 5432, source: 'sg/app' });
  });
  it('builds resources with a provider\'s defaults and ignores what it does not know', () => {
    expect(buildResource('vm/x', {}, 'p', 'nl-ams')!.attrs['state']).toBe('running');
    expect(buildResource('bucket/x', {}, 'p', 'nl-ams')!.attrs['acl']).toBe('private');
    expect(buildResource('rocket/x', {}, 'p', 'nl-ams')).toBeNull();
    expect(buildResource('vm/__proto__', {}, 'p', 'nl-ams')).toBeNull();
  });
});

describe('the cloud command', () => {
  it('exists only where the scenario has a cloud, like nginx', () => {
    const plain = session(FIXTURE);
    expect(run(plain, 'cloud bill').exit).toBe(127);
    expect(run(plain, 'tofu plan').exit).toBe(127);
    expect(run(plain, 'terraform plan').exit).toBe(127);
    expect(sh(plain, 'help')).not.toMatch(/\bcloud\b/);
    const s = session(SPEC);
    expect(sh(s, 'help')).toMatch(/cloud/);
    expect(sh(s, 'cloud help')).toMatch(/buckets set-acl/);
  });
  it('lists per project, says where a resource lives, and lists every project on request', () => {
    const s = session(SPEC);
    expect(sh(s, 'cloud vms list')).toMatch(/web-1 +nl-ams +s-2 +running/);
    expect(sh(s, 'cloud vms list')).not.toMatch(/gpu-1/);
    expect(sh(s, 'cloud vms list --all-projects')).toMatch(/lab +gpu-1 +de-fra +gpu-1 +running +5\.500/);
    expect(sh(s, 'cloud vms stop gpu-1')).toMatch(/is in project lab, not prod\. Add --project lab/);
    expect(sh(s, 'cloud vms stop gpu-1 --project lab')).toMatch(/stopped\. Compute billing stopped; its 100G disk is still billed/);
    expect(sh(s, 'cloud projects list')).toMatch(/prod +nl-ams +\d+ +\(current\)/);
    expect(sh(s, 'cloud config set project lab')).toMatch(/Current project: lab/);
    expect(sh(s, 'cloud vms list')).toMatch(/gpu-1 +de-fra +gpu-1 +stopped/);
  });
  it('buckets: list with their ACL, warn about public ones, change the ACL, log who did it', () => {
    const s = session(SPEC);
    expect(sh(s, 'cloud buckets list')).toMatch(/exports +nl-ams +public-read +2G +3/);
    expect(sh(s, 'cloud buckets describe exports')).toMatch(/anyone on the internet can list and read/);
    expect(sh(s, 'cloud buckets set-acl exports secret')).toMatch(/private or public-read/);
    expect(sh(s, 'cloud buckets set-acl exports private')).toMatch(/acl public-read -> private/);
    expect(sh(s, 'cloud audit')).toMatch(/ann +set-acl bucket\/exports public-read\n.*you +set-acl bucket\/exports private/);
    expect(sh(s, 'cloud buckets delete nope')).toMatch(/not found in project prod/);
  });
  it('vms: resize to catalogue sizes only; sizes list shows the month at 730 hours', () => {
    const s = session(SPEC);
    expect(sh(s, 'cloud vms resize web-1 --size huge')).toMatch(/unknown vm size "huge"/);
    expect(sh(s, 'cloud vms resize web-1 --size db-m')).toMatch(/unknown vm size/);
    expect(sh(s, 'cloud vms resize web-1 --size m-4')).toMatch(/s-2 -> m-4 \(restarted to resize\)/);
    expect(sh(s, 'cloud sizes list')).toMatch(/gpu-1 +vm +8 +64 GiB +1 +5\.500 +€4,015\.00/);
  });
  it('security groups: describe says they are stateful, allow and revoke rules, refuse nonsense', () => {
    const s = session(SPEC);
    expect(sh(s, 'cloud sgs describe web-sg')).toMatch(/stateful[\s\S]*tcp 22 from 0\.0\.0\.0\/0[\s\S]*used by: +vm\/web-1/);
    expect(sh(s, 'cloud sgs revoke web-sg --port 22 --from 0.0.0.0/0')).toMatch(/removed tcp 22 from 0\.0\.0\.0\/0/);
    expect(sh(s, 'cloud sgs revoke web-sg --port 22 --from 0.0.0.0/0')).toMatch(/has no rule/);
    expect(sh(s, 'cloud sgs allow web-sg --port 5432 --from sg/app')).toMatch(/now allows tcp 5432 from sg\/app/);
    expect(sh(s, 'cloud sgs allow web-sg --port 99999 --from 0.0.0.0/0')).toMatch(/is not a rule/);
    expect(sh(s, 'cloud sgs allow web-sg --port 80 --from everywhere')).toMatch(/is not a rule/);
  });
  it('iam: describe roles, create, attach and detach policies, and check access like a simulator', () => {
    const s = session(SPEC);
    expect(sh(s, 'cloud iam roles describe job')).toMatch(/all\n +allow \* on \*\n +no-delete\n +deny bucket\.delete on bucket\/\*/);
    expect(sh(s, 'cloud iam can job bucket.delete bucket/exports')).toMatch(/DENIED: .*explicitly denied by no-delete/);
    const fails = s.state.counters.fails;
    run(s, 'cloud iam can job bucket.delete bucket/exports');
    expect(s.state.counters.fails).toBe(fails); // an answer, not a failed attempt
    expect(sh(s, 'cloud iam policies create w --allow bucket.write --on bucket/exports')).toMatch(/Created policy w:\n +allow bucket\.write on bucket\/exports/);
    expect(sh(s, 'cloud iam policies create w --allow x --on y')).toMatch(/already exists/);
    expect(sh(s, 'cloud iam policies create v --on bucket/exports')).toMatch(/needs --allow/);
    expect(sh(s, 'cloud iam attach w --role reader')).toMatch(/Attached w to reader/);
    expect(sh(s, 'cloud iam detach read-assets --role reader')).toMatch(/Detached read-assets from reader/);
    expect(sh(s, 'cloud iam can reader bucket.read bucket/assets')).toMatch(/DENIED: .*no policy allows it/);
    expect(sh(s, 'cloud iam can reader bucket.write bucket/exports')).toMatch(/ALLOWED: .*\(policy w\)/);
    expect(sh(s, 'cloud iam attach nope --role reader')).toMatch(/policy "nope" not found/);
  });
  it('bill and budgets: the run rate per resource, and an alert line once a budget is set', () => {
    const s = session(SPEC);
    const bill = sh(s, 'cloud bill');
    expect(bill.split('\n')[1]).toMatch(/^lab +vm\/gpu-1 +€4,023\.00/);
    expect(bill).toMatch(/Budget: none set/);
    expect(sh(s, 'cloud budgets set --monthly 0')).toMatch(/give a monthly amount/);
    expect(sh(s, 'cloud budgets set --monthly 500 --alert 90')).toMatch(/€500\.00 a month; an alert goes out at 90%/);
    expect(sh(s, 'cloud bill')).toMatch(/Budget: €500\.00 a month, alert at 90%: now at \d+% \(ALERT\)/);
  });
  it('flags and nouns it does not know get the usage, and --project must exist', () => {
    const s = session(SPEC);
    expect(sh(s, 'cloud rockets list')).toMatch(/unknown command "rockets"/);
    expect(sh(s, 'cloud vms list --project nope')).toMatch(/no project "nope"/);
    expect(run(s, 'cloud vms list --colour').exit).toBe(2);
  });
  it('tab-completes nouns, verbs and resource names', () => {
    const s = session(SPEC);
    expect(complete(s.state, 'cloud bu', 8).options).toEqual(['buckets', 'budgets']);
    expect(complete(s.state, 'cloud buc', 9).line).toBe('cloud buckets ');
    expect(complete(s.state, 'cloud buckets set', 17).line).toBe('cloud buckets set-acl ');
    expect(complete(s.state, 'cloud buckets set-acl ex', 24).line).toBe('cloud buckets set-acl exports ');
    expect(complete(s.state, 'tofu st', 7).line).toBe('tofu state ');
    expect(complete(session(FIXTURE).state, 'clo', 3).options).toEqual([]);
  });
});

describe('the cloud facts', () => {
  const spec: ScenarioSpec = {
    ...SPEC,
    objectives: [
      { id: 'private', text: 'o', done_when: 'cloud_value("bucket/exports", "acl") == "private"' },
      { id: 'least', text: 'o', done_when: '!cloud_can("role/job", "vm.delete", "vm/web-1")' },
      { id: 'ssh', text: 'o', done_when: '!cloud_open("sg/web-sg", 22, "0.0.0.0/0")' },
      { id: 'bill', text: 'o', done_when: 'cloud_bill < 200 && cloud_budget > 0' },
      { id: 'sync', text: 'o', done_when: 'tofu_pending == 0 && tofu_drift == 0' },
      { id: 'db', text: 'o', done_when: 'cloud_exists("db/main") && !cloud_destroyed("db/main")' },
    ],
    hints: [],
    events: [],
  };
  const done = (r: ReturnType<typeof run>) => r.objectives.filter((o) => o.done).map((o) => o.id);
  it('read the account as it changes', () => {
    const s = session(spec);
    expect(done(run(s, 'pwd'))).toEqual(['db']);
    expect(done(run(s, 'cloud buckets set-acl exports private'))).toContain('private');
    expect(done(run(s, 'cloud iam detach all --role job'))).toContain('least');
    expect(done(run(s, 'cloud sgs revoke web-sg --port 22 --from 0.0.0.0/0'))).toContain('ssh');
    run(s, 'cloud vms stop gpu-1 --project lab');
    expect(done(run(s, 'cloud budgets set --monthly 150'))).toContain('bill');
    run(s, 'cd ~/infra');
    run(s, 'tofu init');
    const r = run(s, 'tofu apply -auto-approve');
    expect(done(r)).toContain('sync');
    expect(done(r)).not.toContain('db');
  });
  it('tofu_pending is -1 while the configuration does not load', () => {
    const s = session({ ...spec, objectives: [{ id: 'broken', text: 'o', done_when: 'tofu_pending == -1' }] });
    expect(saveFile(s, '/home/dev/infra/main.tf', 'resource "nines_vm" "x" {\n').objectives[0]!.done).toBe(true);
  });
  it('need a cloud: the validator refuses them elsewhere (tests/content), and they are false without one', () => {
    const s = session({ ...FIXTURE, objectives: [{ id: 'x', text: 'o', done_when: 'cloud_exists("vm/x") || cloud_bill > 0 || tofu_drift > 0' }] });
    expect(run(s, 'pwd').objectives[0]!.done).toBe(false);
    expect(t('help.cloud')).not.toBe('help.cloud');
  });
});
