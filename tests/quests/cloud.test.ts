// The Cloud branch and the second round of CKAD (DESIGN.md, Cloud branch; Kubernetes learning
// path), played in the simulator on the real content files: the public bucket and the forgotten GPU
// (Junior), drift in Medior City, the two CKAD quests, and where players find all of it (the
// learning-branches boards, Petra, the Career Trail).

import { describe, expect, it } from 'vitest';
import type { QuestEntry, ScenarioSpec } from '../../src/content/types';
import { questKey } from '../../src/content/types';
import { completeQuest, type Rules, startQuest, stateOf, trail, trailRows } from '../../src/core/game';
import { newGame } from '../../src/core/save';
import { conversation } from '../../src/core/talk';
import { createSession, run, type RunResult, saveFile, type Session } from '../../src/sim/session';
import { content, sh, steps, t } from '../helpers';

const quest = (id: string): QuestEntry => {
  const q = content().quests.find((x) => x.id === id);
  if (!q) throw new Error(`no quest ${id}`);
  return q;
};
const scenario = (id: string): ScenarioSpec => quest(id).scenario!;
const open = (id: string, skipProcedures = false): Session => createSession(scenario(id), { t, skipProcedures });
const rules = (): Rules => content();
const ids = (r: RunResult) => r.events.map((e) => e.id);
const done = (r: RunResult) => r.objectives.filter((o) => o.done).map((o) => o.id);
const file = (s: Session, p: string) => (s.state.fs[p] as { content: string }).content;
const medior = (extra: Partial<ReturnType<typeof newGame>> = {}) => ({ ...newGame('en', 7), quests: { 'rate-limiter-interview': 'done' as const }, path: 'devops', ...extra });

describe('the Cloud branch in the bundle', () => {
  it('has a stone per quest on its own row in every town, mapped to the branch', () => {
    const b = content();
    const want: Record<string, [string, string, string]> = {
      'public-bucket': ['junior', 'cloud-security', 'cloud-laptop-bucket'],
      'gpu-cost-leak': ['junior', 'cloud-billing', 'cloud-laptop-bill'],
      'tofu-drift': ['medior', 'cloud-iac', 'stack-desk-cloud'],
      'vpc-review': ['medior', 'cloud-network', 'npc-9'],
      'dr-budget': ['senior', 'cloud-resilience', 'npc-3'],
    };
    for (const [id, [stage, node, object]] of Object.entries(want)) {
      expect(quest(id).quest, id).toMatchObject({ stage, branch: 'cloud', roadmap_node: node, start: { object } });
      expect(b.locales.en[questKey(id, 'title')], id).toBeTruthy();
      expect(b.locales.nl[questKey(id, 'title')], id).toBeTruthy();
    }
    for (const stage of ['junior', 'medior', 'senior'] as const) expect(trailRows(b.roadmap, stage).map((r) => r.id)).toContain('cloud');
  });
  it('Senior content stands in Senior Metropolis: Margriet in front of Stuiverstroom', () => {
    expect(quest('dr-budget').quest.start.map).toBe('senior-metropolis');
    expect(quest('dr-budget').npc?.spawn).toMatchObject({ map: 'senior-metropolis', slot: 'npc-3' });
    expect(content().maps.some((m) => m.id === 'senior-metropolis')).toBe(true);
  });
  it('opens in order: the bucket for everyone, the GPU after it, drift after the bucket and the gate', () => {
    let g = newGame('en', 3);
    expect(stateOf(g, rules(), 'public-bucket')).toBe('available');
    expect(stateOf(g, rules(), 'gpu-cost-leak')).toBe('locked');
    expect(conversation(g, content(), 'sem')?.lines).toEqual(['quest.gpu-cost-leak.npc.wait']);
    g = completeQuest(startQuest(g, rules(), 'public-bucket').game, rules(), 'public-bucket').game;
    expect(stateOf(g, rules(), 'gpu-cost-leak')).toBe('available');
    expect(stateOf(g, rules(), 'tofu-drift')).toBe('locked');
    expect(stateOf({ ...g, quests: { ...g.quests, 'rate-limiter-interview': 'done' }, path: 'sre' }, rules(), 'tofu-drift')).toBe('available');
    expect(conversation(medior(), content(), 'bram')?.lines).toEqual(['quest.tofu-drift.npc.junior']);
  });
});

describe('public-bucket: the bucket that went public (Junior)', () => {
  const LOG = '/home/dev/incident.log';
  it('a careful play: find it, close it, least privilege, one line in the log', () => {
    const s = open('public-bucket');
    expect(sh(s, 'cloud buckets list')).toMatch(/customer-exports +nl-ams +public-read/);
    expect(sh(s, 'cloud audit')).toMatch(/j\.devries +set-acl bucket\/customer-exports public-read/);
    expect(done(run(s, 'cloud buckets set-acl customer-exports private'))).toEqual(['private', 'assets']);
    expect(sh(s, 'cloud iam roles describe export-job')).toMatch(/admin-all\n +allow \* on \*/);
    run(s, 'cloud iam attach exports-write --role export-job');
    expect(done(run(s, 'cloud iam detach admin-all --role export-job'))).toEqual(expect.arrayContaining(['least', 'only']));
    expect(sh(s, 'cloud iam can export-job bucket.read bucket/db-backups')).toMatch(/^DENIED/);
    const r = saveFile(s, LOG, `${file(s, LOG)}customer-exports was public-read since yesterday 16:02; set it to private, export-job now only has exports-write.\n`);
    expect(r.won).toBe(true);
    expect(r.events).toEqual([]);
  });
  it('a policy of your own works too, but not one that lets the job change the ACL', () => {
    const s = open('public-bucket');
    run(s, 'cloud iam policies create exports-all --allow bucket.* --on bucket/customer-exports');
    run(s, 'cloud iam attach exports-all --role export-job');
    expect(done(run(s, 'cloud iam detach admin-all --role export-job'))).not.toContain('only');
    run(s, 'cloud iam detach exports-all --role export-job');
    run(s, 'cloud iam policies create exports-only --allow bucket.write --on bucket/customer-exports');
    expect(done(run(s, 'cloud iam attach exports-only --role export-job'))).toEqual(expect.arrayContaining(['least', 'only']));
  });
  it('the log line is graded fairly: it must name the bucket and the change', () => {
    const s = open('public-bucket');
    const r = saveFile(s, LOG, `${file(s, LOG)}closed the bucket\n`);
    expect(r.objectives.find((o) => o.id === 'log')?.note?.key).toBe('check.bucket');
  });
  it('closing the product photos costs sales; deleting a bucket costs the data and resets', () => {
    const s = open('public-bucket');
    expect(ids(run(s, 'cloud buckets set-acl shop-assets private'))).toEqual(['photos']);
    const r = run(s, 'cloud buckets delete customer-exports');
    expect(ids(r)).toEqual(['data-gone']);
    expect(r.events[0]).toMatchObject({ money: -150, reset: true });
    expect(s.state.cloud!.resources['bucket/customer-exports']).toBeDefined();
  });
  it('hints point the way without printing the answer', () => {
    const s = open('public-bucket');
    const r = steps(s, 'ls', 'pwd', 'whoami');
    expect(r.hints).toEqual(['hint.start']);
  });
});

describe('gpu-cost-leak: the €4,000 GPU (Junior)', () => {
  it('found from the bill, stopped in its own project, a budget set; the app untouched', () => {
    const s = open('gpu-cost-leak');
    expect(sh(s, 'cloud bill').split('\n')[1]).toMatch(/^ml-sandbox +vm\/gpu-train-7 +€4,031\.00/);
    expect(sh(s, 'cloud vms list')).not.toMatch(/gpu-train-7/);
    expect(sh(s, 'cloud vms stop gpu-train-7')).toMatch(/in project ml-sandbox/);
    expect(done(run(s, 'cloud vms stop gpu-train-7 --project ml-sandbox'))).toEqual(['leak', 'app']);
    expect(sh(s, 'cloud bill')).toMatch(/Monthly run rate: €117\.70/);
    const r = run(s, 'cloud budgets set --monthly 150');
    expect(r.won).toBe(true);
  });
  it('deleting the GPU VM fixes the bill too; stopping the app costs refunds and resets', () => {
    const s = open('gpu-cost-leak');
    expect(done(run(s, 'cloud vms delete gpu-train-7 --project ml-sandbox'))).toContain('leak');
    const r = run(s, 'cloud vms stop app-1');
    expect(ids(r)).toEqual(['app-down']);
    expect(s.state.cloud!.resources['vm/app-1']!.attrs['state']).toBe('running');
  });
  it('a budget so high it never fires does not count, and says why', () => {
    const s = open('gpu-cost-leak');
    const r = run(s, 'cloud budgets set --monthly 5000');
    expect(ids(r)).toEqual(['big-budget']);
    expect(done(r)).not.toContain('budget');
  });
});

describe('tofu-drift: init, plan, see the drift, reconcile, apply (Medior)', () => {
  const MAIN = '/home/dev/infra/main.tf';
  /** the code as a good play leaves it: the old address and name back, web-1 at m-4 */
  const fixed = (s: Session) =>
    file(s, MAIN)
      .replace('resource "nines_database" "orders_database" {\n  name            = "orders-database"', 'resource "nines_database" "orders_db" {\n  name            = "orders-db"')
      .replace('name            = "web-1"\n  size            = "s-2"', 'name            = "web-1"\n  size            = "m-4"');
  const start = (contractor = false) => {
    const s = open('tofu-drift', contractor);
    run(s, 'cd ~/infra');
    run(s, 'tofu init');
    return s;
  };
  it('the plan shows the trap: destroying orders-db and shrinking web-1; refresh-only shows the console changes', () => {
    const s = start();
    const p = sh(s, 'tofu plan');
    expect(p).toContain('  # nines_database.orders_db will be destroyed\n  # (because nines_database.orders_db is not in configuration)');
    expect(p).toContain('  # nines_database.orders_database will be created');
    expect(p).toContain('      ~ size            = "m-4" -> "s-2"');
    expect(p).toContain('Plan: 1 to add, 2 to change, 1 to destroy.');
    // a normal plan says nothing of drift; a refresh-only plan shows exactly the console's two changes
    expect(p).not.toContain('Objects have changed outside of OpenTofu');
    const d = sh(s, 'tofu plan -refresh-only');
    expect(d).toMatch(/# nines_security_group\.web has changed\n  ~ resource "nines_security_group" "web" \{\n        id      = "web-sg"\n      ~ ingress = \[\n          \+ "tcp 22 from 0\.0\.0\.0\/0",/);
    expect(d).toContain('# nines_vm.web_1 has changed');
    expect(d).toContain('      ~ size            = "s-2" -> "m-4"');
    // the debug VM is not in the state: OpenTofu does not see it
    expect(p + d).not.toMatch(/debug-lotte/);
  });
  it('applying blindly destroys production: €400, and the machine is put back', () => {
    const s = start();
    const r = run(s, 'tofu apply -auto-approve');
    expect(ids(r)).toEqual(['db-destroyed']);
    expect(r.events[0]).toMatchObject({ money: -400, reset: true });
    expect(s.state.cloud!.resources['db/orders-db']).toBeDefined();
    expect(s.state.cloud!.resources['db/orders-database']).toBeUndefined();
  });
  it('fixed code: the plan only closes SSH; apply, yes, commit, won', () => {
    const s = start();
    saveFile(s, MAIN, fixed(s));
    expect(sh(s, 'tofu plan')).toMatch(/OpenTofu will perform the following actions:\n\n  # nines_security_group\.web will be updated in-place[\s\S]*Plan: 0 to add, 1 to change, 0 to destroy\./);
    const q = run(s, 'tofu apply');
    expect(q.question?.text).toBe('  Enter a value: ');
    const a = run(s, 'yes');
    expect(done(a)).toEqual(['db', 'resize', 'ssh', 'sync']);
    expect(a.events).toEqual([]);
    run(s, 'git add main.tf');
    expect(run(s, 'git commit -m "infra: keep web-1 at m-4, close SSH, undo the rename"').won).toBe(true);
  });
  it('a moved block fixes the rename too: the new address, the old name, nothing destroyed', () => {
    const s = start(true);
    saveFile(s, MAIN, fixed(s).replace('resource "nines_database" "orders_db" {', 'moved {\n  from = nines_database.orders_db\n  to   = nines_database.orders_database\n}\n\nresource "nines_database" "orders_database" {'));
    expect(sh(s, 'tofu plan')).toContain('  # nines_database.orders_db has moved to nines_database.orders_database');
    expect(run(s, 'tofu apply -auto-approve').won).toBe(true);
    expect(s.state.cloud!.destroyed).toEqual([]);
  });
  it('terraform works the same, and the answer must be exactly yes', () => {
    const s = start(true);
    saveFile(s, MAIN, fixed(s));
    expect(run(s, 'terraform apply').out[0]).toMatch(/tofu and terraform work the same here/);
    expect(sh(s, 'Yes')).toBe('Apply cancelled.');
    run(s, 'terraform apply');
    expect(run(s, 'yes').won).toBe(true);
  });
  it('keeping the code at s-2 shrinks web-1 back: the incident again', () => {
    const s = start();
    saveFile(s, MAIN, fixed(s).replace('size            = "m-4"', 'size            = "s-2"'));
    const r = run(s, 'tofu apply -auto-approve');
    expect(ids(r)).toEqual(['shrunk']);
    expect(done(r)).not.toContain('resize');
  });
  it('closing SSH by hand in the console also works, once the state learns it', () => {
    const s = start();
    saveFile(s, MAIN, fixed(s));
    expect(done(run(s, 'cloud sgs revoke web-sg --port 22 --from 0.0.0.0/0'))).toEqual(['db', 'resize', 'ssh']);
    expect(sh(s, 'tofu plan')).toContain('No changes. Your infrastructure matches the configuration.');
    // the state still remembers s-2 and the old rules: that is drift until it is written
    expect(sh(s, 'tofu plan -refresh-only')).toContain('This is a refresh-only plan');
    run(s, 'tofu apply -refresh-only');
    expect(done(run(s, 'yes'))).toContain('sync');
  });
});

describe('the CKAD quests in Medior City', () => {
  it('service-selector: the Service selects the old label; fixed in the file and applied, three endpoints', () => {
    expect(quest('service-selector').quest).toMatchObject({ branch: 'kubernetes', roadmap_node: 'ckad-networking', giver: 'kim', start: { map: 'the-stack', object: 'stack-desk-platform' } });
    const s = open('service-selector');
    const f = '/home/dev/storefront-k8s/service.yaml';
    expect(done(saveFile(s, f, file(s, f).replace('app: shop-web', 'app: storefront')))).toEqual(['file']);
    expect(run(s, 'kubectl apply -f ~/storefront-k8s/service.yaml').won).toBe(true);
  });
  it('service-selector: a kubectl edit fixes the cluster but leaves the file, and says so', () => {
    const s = open('service-selector');
    const ed = run(s, 'kubectl edit svc/storefront -n shop').ui!.editor!;
    const r = saveFile(s, ed.path, ed.content.replace('app: shop-web', 'app: storefront'));
    expect(done(r)).toEqual(['endpoints']);
    expect(r.hints).toEqual(['hint.sync']);
  });
  it('service-selector: deleting the Service says what that breaks', () => {
    const s = open('service-selector');
    expect(ids(run(s, 'kubectl delete svc storefront -n shop'))).toEqual(['svc-deleted']);
  });
  it('oom-killed: a bigger limit with a fitting request runs; too small still OOMs; no limit runs but is refused', () => {
    expect(quest('oom-killed').quest).toMatchObject({ branch: 'kubernetes', roadmap_node: 'ckad-config-security', giver: 'jesse', requires: ['readiness-probe'] });
    const f = '/home/dev/billing-k8s/report-worker.yaml';
    const apply = (s: Session, text: string) => {
      saveFile(s, f, text);
      return run(s, 'kubectl apply -f ~/billing-k8s/report-worker.yaml');
    };
    let s = open('oom-killed');
    const base = file(s, f);
    let r = apply(s, base.replace('memory: 256Mi', 'memory: 384Mi'));
    expect(done(r)).toEqual([]);
    expect(sh(s, 'kubectl get pods -n billing')).toMatch(/CrashLoopBackOff/);
    // more CPU does not help, and the hint says so
    r = apply(s, base.replace('cpu: 500m', 'cpu: "2"'));
    expect(r.hints).toEqual(['hint.cpu']);
    s = open('oom-killed');
    r = apply(s, base.replace('memory: 128Mi', 'memory: 384Mi').replace('memory: 256Mi', 'memory: 512Mi'));
    expect(r.won).toBe(true);
    expect(sh(s, 'kubectl logs deployment/report-worker -n billing')).toMatch(/report written/);
    s = open('oom-killed');
    r = apply(s, base.replace(/\n {12}limits:\n {14}cpu: 500m\n {14}memory: 256Mi/, ''));
    expect(ids(r)).toEqual(['no-limit']);
    expect(done(r)).toEqual(['running']);
  });
});

describe('where players find the branches', () => {
  it('a board on Junior Village\'s main street and one where the road enters Medior City', () => {
    const b = content();
    const junior = b.npcs.find((n) => n.id === 'board-junior')!;
    const medior_ = b.npcs.find((n) => n.id === 'board-medior')!;
    expect(junior.spawn).toMatchObject({ map: 'junior-village', slot: 'npc-11' });
    expect(medior_.spawn).toMatchObject({ map: 'medior-city', slot: 'npc-8' });
    expect(junior.sprite).toMatchObject({ file: 'board.png', license: 'CC0-1.0' });
    const said = conversation(newGame('en', 1), b, 'board-junior')!.lines.map((k) => b.locales.en[k]!).join(' ');
    expect(said).toMatch(/KUBERNETES: Mila/);
    expect(said).toMatch(/CLOUD: Priya and Sem/);
    const there = conversation(medior(), b, 'board-medior')!.lines.map((k) => b.locales.en[k]!).join(' ');
    expect(there).toMatch(/Jesse[\s\S]*Kim[\s\S]*Bram[\s\S]*Selin/);
  });
  it('Petra names both branches before and after the path choice', () => {
    const b = content();
    expect(conversation(medior({ path: null }), b, 'petra')!.lines).toContain('npc.petra.intro.3');
    expect(b.locales.en['npc.petra.branches']).toMatch(/Kubernetes and Cloud/);
  });
  it('the Career Trail lists Kubernetes and Cloud as rows of their own, with every stone a quest lights', () => {
    const view = trail(newGame('en', 1), rules());
    const cloud = view.nodes.filter((n) => n.branch === 'cloud');
    expect(cloud.map((n) => n.id)).toEqual(['cloud-security', 'cloud-billing', 'cloud-iac', 'cloud-network', 'cloud-resilience', 'cloud-audit', 'cloud-tenant']);
    // each stone has its quest; two Junior and Medior stones are also lit by a certificate's exam (DESIGN.md, Certificates)
    expect(cloud.map((n) => n.litBy.map((l) => l.quest))).toEqual([['exam-cloud-pathfinder', 'public-bucket'], ['gpu-cost-leak'], ['tofu-drift'], ['exam-cloud-cartographer', 'vpc-review'], ['dr-budget'], ['audit-trail'], ['tenant-firewall']]);
    expect(view.nodes.find((n) => n.id === 'cloud-security')?.state).toBe('open');
    expect(view.nodes.find((n) => n.id === 'ckad-networking')?.litBy).toEqual([{ quest: 'exam-manifest-mechanic', state: 'locked' }, { quest: 'service-selector', state: 'locked' }]);
  });
});

describe('what the independent review found (PR 37)', () => {
  it('public-bucket: deny patches on top of admin-all do not count as least privilege', () => {
    const s = open('public-bucket');
    run(s, 'cloud iam policies create patch --deny bucket.set-acl,bucket.delete,bucket.read,vm.delete --on bucket/customer-exports,bucket/db-backups,vm/web-1');
    const r = run(s, 'cloud iam attach patch --role export-job');
    expect(done(r)).not.toContain('least');
  });
  it('oom-killed: a request left out defaults to the limit, and a quantity the API cannot parse is refused', () => {
    const f = '/home/dev/billing-k8s/report-worker.yaml';
    let s = open('oom-killed');
    const base = file(s, f);
    saveFile(s, f, base.replace(/\n {12}requests:\n {14}cpu: 100m\n {14}memory: 128Mi/, '').replace('memory: 256Mi', 'memory: 512Mi'));
    expect(run(s, 'kubectl apply -f ~/billing-k8s/report-worker.yaml').won).toBe(true);
    expect(sh(s, 'kubectl describe pods -n billing')).toMatch(/Requests:\n +cpu: +500m\n +memory: +512Mi/);
    s = open('oom-killed');
    saveFile(s, f, base.replace('memory: 256Mi', 'memory: 512MB'));
    const r = run(s, 'kubectl apply -f ~/billing-k8s/report-worker.yaml');
    expect(r.out.join('\n')).toMatch(/limits\[memory\]: Invalid value: "512MB": quantities must match/);
    expect(ids(r)).toEqual([]);
  });
  it('service-selector: a Service with no selector gets no endpoints, whatever its labels say', () => {
    const s = open('service-selector');
    const f = '/home/dev/storefront-k8s/service.yaml';
    saveFile(s, f, file(s, f).replace('  selector:\n    app: shop-web\n', '').replace('  namespace: shop\n', '  namespace: shop\n  labels:\n    app: storefront\n'));
    expect(done(run(s, 'kubectl apply -f ~/storefront-k8s/service.yaml'))).toEqual([]);
  });
  it('tofu: import needs the code to describe the resource; an unapproved apply saves no refreshed state', () => {
    const s = open('tofu-drift');
    run(s, 'cd ~/infra');
    run(s, 'tofu init');
    expect(sh(s, 'tofu import nines_vm.debug_lotte debug-lotte')).toMatch(/^Error: resource address "nines_vm\.debug_lotte" does not exist in the configuration\./);
    run(s, 'tofu apply');
    run(s, 'no');
    expect(sh(s, 'tofu plan -refresh-only')).toMatch(/nines_security_group\.web has changed[\s\S]*nines_vm\.web_1 has changed/);
  });
});
