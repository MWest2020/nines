// Implementations of SCENARIO_FACTS (src/rules/registries.ts) over a SimState.

import { mtimeOf } from './shell/util';
import { machineNow } from './time';
import type { ScenarioSpec } from '../content/types';
import type { Env } from '../rules/expr';
import { has, own, setOwn } from '../rules/own';
import { validateNinesCi } from './ci';
import { billTotal, can, isOpen, valueOf, drift } from './cloud';
import { manifestQuantity, manifestValue } from './manifest';
import { endpointCount } from './shell/kubectl';
import { planFor } from './shell/terra';
import { nginxTest } from './shell/nginx';
import { isUnder, join } from './path';
import { signature, type SimState } from './state';
import { diskUsage, sizeOf } from './vfs';

export function pipelineFile(spec: ScenarioSpec, s: SimState): string | null {
  if (!spec.git?.pipeline || !s.git) return null;
  return join(s.git.root, spec.git.pipeline.file);
}

export function gitChanges(s: SimState) {
  const g = s.git;
  const staged: string[] = [];
  const unstaged: string[] = [];
  const untracked: string[] = [];
  if (!g) return { staged, unstaged, untracked };
  const work: Record<string, string> = {};
  for (const [p, n] of Object.entries(s.fs)) {
    const sig = signature(n);
    if (sig !== undefined && p.startsWith(g.root === '/' ? '/' : g.root + '/')) {
      setOwn(work, p.slice(g.root === '/' ? 1 : g.root.length + 1), sig);
    }
  }
  for (const p of new Set([...Object.keys(g.head), ...Object.keys(g.index)])) {
    if (own(g.head, p) !== own(g.index, p)) staged.push(p);
  }
  for (const p of Object.keys(g.index)) if (own(work, p) !== own(g.index, p)) unstaged.push(p);
  for (const p of Object.keys(work)) if (!has(g.index, p)) untracked.push(p);
  return { staged: staged.sort(), unstaged: unstaged.sort(), untracked: untracked.sort() };
}

export interface FactSource {
  state: () => SimState;
  initial: SimState;
  spec: ScenarioSpec;
  hintBoost: number;
}

export function scenarioEnv(src: FactSource): Env {
  const s = src.state;
  return {
    vars: {
      pipeline_valid: () => {
        const f = pipelineFile(src.spec, s());
        const n = f ? s().fs[f] : undefined;
        return n?.type === 'file' && n.content !== undefined && validateNinesCi(n.content).ok;
      },
      pipeline_status: () => s().pipeline.status,
      git_clean: () => {
        const c = gitChanges(s());
        return c.staged.length + c.unstaged.length + c.untracked.length === 0;
      },
      commits: () => s().git?.commits ?? 0,
      fails: () => s().counters.fails + src.hintBoost,
      commands: () => s().counters.commands,
      nginx_config_ok: () => nginxTest(s())?.ok ?? false,
      cloud_bill: () => {
        const c = s().cloud;
        return c ? Math.floor(billTotal(c)) : 0;
      },
      cloud_budget: () => s().cloud?.budget?.monthly ?? 0,
      terra_pending: () => planFor(s())?.length ?? -1,
      terra_drift: () => {
        const st = s();
        return st.cloud && st.terra ? drift(st.cloud, st.terra).length : 0;
      },
    },
    funcs: {
      disk_usage: (p) => diskUsage(s(), String(p)),
      size: (p) => sizeOf(s(), String(p)),
      exists: (p) => s().fs[String(p)] !== undefined,
      removed: (p) => src.initial.fs[String(p)] !== undefined && s().fs[String(p)] === undefined,
      nginx_loaded_contains: (text) => s().nginxLoaded.includes(String(text)),
      file_contains: (p, needle) => {
        const n = s().fs[String(p)];
        return n?.type === 'file' && (n.content ?? '').includes(String(needle));
      },
      applied_contains: (obj, needle) => {
        const applied = own(s().cluster, String(obj));
        return applied !== undefined && applied.includes(String(needle));
      },
      applied_value: (obj, key) => manifestValue(own(s().cluster, String(obj)) ?? '', String(key)),
      applied_quantity: (obj, key) => {
        const text = own(s().cluster, String(obj)) ?? '';
        const k = String(key);
        // a request left out defaults to the limit (the API server fills it in)
        const v = manifestQuantity(text, k);
        return v === 0 && k.startsWith('requests.') ? manifestQuantity(text, `limits.${k.slice('requests.'.length)}`) : v;
      },
      endpoints: (svc) => endpointCount(s(), String(svc)),
      cloud_exists: (id) => own(s().cloud?.resources, String(id)) !== undefined,
      cloud_destroyed: (id) => s().cloud?.destroyed.includes(String(id)) ?? false,
      cloud_value: (id, key) => valueOf(own(s().cloud?.resources, String(id)), String(key)),
      cloud_attached: (role, policy) => {
        const r = own(s().cloud?.resources, String(role).startsWith('role/') ? String(role) : `role/${String(role)}`);
        return r?.lists['policies']?.includes(String(policy)) ?? false;
      },
      cloud_can: (role, action, res) => {
        const c = s().cloud;
        return c ? can(c, String(role), String(action), String(res)).allowed : false;
      },
      cloud_open: (sg, port, source) => {
        const c = s().cloud;
        return c ? isOpen(c, String(sg), Number(port), String(source)) : false;
      },
      service: (name) => own(s().services, String(name))?.state ?? 'inactive',
      restarted: (name) => s().restarted.includes(String(name)),
      pods_running: (dep) => {
        const pods = s().pods.filter((p) => p.deployment === String(dep));
        return pods.length > 0 && pods.every((p) => p.status === 'Running');
      },
      ran: (cmd) => s().ran.includes(String(cmd)),
      flag: (name) => own(s().flags, String(name)) === true,
      age: (p) => {
        const st = s();
        if (!st.fs[String(p)]) return -1;
        return Math.max(0, Math.floor((machineNow(st.clock, st.counters.commands) - mtimeOf(st, String(p))) / 1000));
      },
      installed: (name) => own(s().pkg.installed, String(name)) !== undefined,
      session_active: (id) => s().logins.some((l) => l.id === String(id) && l.active),
      touched: (p) => {
        const want = String(p);
        const st = s();
        return st.touched.some((x) => x === want || isUnder(x, want)) || st.swept.some((x) => x === want || isUnder(want, x));
      },
      opened: (p) => {
        const want = String(p);
        const st = s();
        return st.opened.some((x) => x === want || isUnder(x, want)) || st.read.some((x) => isUnder(want, x));
      },
    },
  };
}
