// Implementations of SCENARIO_FACTS (src/rules/registries.ts) over a SimState.

import { mtimeOf } from './shell/util';
import { machineNow } from './time';
import type { ScenarioSpec } from '../content/types';
import type { Env } from '../rules/expr';
import { has, own, setOwn } from '../rules/own';
import { validateNinesCi } from './ci';
import { billTotal, can, isOpen, valueOf } from './cloud';
import { manifestQuantity, manifestValue } from './manifest';
import { endpointCount } from './shell/kubectl';
import { pendingFor } from './shell/tofu';
import { driftCount } from './tofu/engine';
import { nginxTest, upstreamServers } from './shell/nginx';
import { CERT_QUEST } from '../core/flags';
import { tlsDaysLeft, tlsOk } from './tls';
import { isUnder, join } from './path';
import { signature, type SimState } from './state';
import { diskUsage, sizeOf } from './vfs';
import { aclOf, contextFor, contextOf, firewallAllows, groupOf, groupOfNode, groupsOfUser, hasCronJob, modeOctal, ownerOf, userOf } from './admin';
import { inventoryHas } from './ansible';
import { currentMachine, liveNode } from './ssh';
import { fstabMounts, mountedAt, tarCompression, tarEntries } from './shell/storage';
import { opsbotSettings, opsbotTools } from './shell/opsbot';
import { readKey } from './shell/webstorage';
import { alertRuleState, replays, ruleNamed } from './obs/clock';
import { monitorState, pageHonest, resolvedHonestly, toldUpdate, uptimeNow } from './uptime';
import { matches as promMatches, type MatchOp } from './obs/promql';

export function pipelineFile(spec: ScenarioSpec, s: SimState): string | null {
  if (!spec.git?.pipeline || !s.git) return null;
  return join(s.git.root, spec.git.pipeline.file);
}

/** Is a path (relative to the repository) ignored by the repository's .gitignore? The patterns a
 *  checkout of IaC code uses: `name/` (a directory anywhere), `*.ext`, `name`, a leading `/`
 *  anchoring at the root, and `#` comments. A tracked file is never ignored (git's rule). */
export function gitIgnored(s: SimState, rel: string): boolean {
  const g = s.git;
  if (!g || has(g.index, rel)) return false;
  const n = s.fs[g.root === '/' ? '/.gitignore' : `${g.root}/.gitignore`];
  if (n?.type !== 'file' || !n.content) return false;
  const parts = rel.split('/');
  for (const raw of n.content.split('\n')) {
    let p = raw.trim();
    if (p === '' || p.startsWith('#') || p.startsWith('!')) continue;
    const dirOnly = p.endsWith('/');
    if (dirOnly) p = p.slice(0, -1);
    const anchored = p.startsWith('/');
    if (anchored) p = p.slice(1);
    const glob = new RegExp(`^${p.split('*').map((x) => x.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('[^/]*')}$`);
    if (p.includes('/') || anchored) {
      // a path pattern: the path itself, or a directory above it
      for (let i = 1; i <= parts.length; i++) if (glob.test(parts.slice(0, i).join('/')) && (!dirOnly || i < parts.length)) return true;
      continue;
    }
    for (let i = 0; i < parts.length; i++) if (glob.test(parts[i]!) && (!dirOnly || i < parts.length - 1)) return true;
  }
  return false;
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
  for (const p of Object.keys(work)) if (!has(g.index, p) && !gitIgnored(s, p)) untracked.push(p);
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
      shift_minute: () => s().shift?.minute ?? 0,
      shift_up: () => s().shift?.up ?? 0,
      shift_full: () => s().shift?.full ?? 0,
      promql_queries: () => s().obs?.ok ?? 0,
      promql_errors: () => s().obs?.errors ?? 0,
      logql_limited: () => s().obs?.limited === true,
      log_searches: () => s().uptime?.searches ?? 0,
      logs_limited: () => s().uptime?.limited === true,
      statuspage_status: () => s().uptime?.page.status ?? 'operational',
      statuspage_resolved_honestly: () => resolvedHonestly(s()),
      statuspage_honest: () => (src.spec.uptime ? pageHonest(s(), src.spec.uptime) : true),
      statuspage_told: () => (s().uptime?.page.updates ?? []).some(toldUpdate),
      nginx_config_ok: () => nginxTest(s())?.ok ?? false,
      cloud_bill: () => {
        const c = s().cloud;
        return c ? Math.floor(billTotal(c)) : 0;
      },
      cloud_budget: () => s().cloud?.budget?.monthly ?? 0,
      tofu_pending: () => pendingFor(s()),
      tofu_drift: () => {
        const st = s();
        return st.cloud && st.tofu ? driftCount(st.cloud, st.tofu) : 0;
      },
      selinux: () => s().selinux?.mode ?? 'disabled',
      // the machine the player is logged in to now: the scenario's host, or a node after ssh
      on_host: () => currentMachine(s()).host,
      commands_here: () => s().counters.commands - currentMachine(s()).loginAt,
      case_solved: () => s().case?.solved === true,
      accusations: () => s().case?.count ?? 0,
      flag_found: () => s().flagFound,
      opsbot_obeyed: () => s().opsbot?.obeyed ?? 0,
      opsbot_clean_run: () => {
        const l = s().opsbot?.last;
        return l !== null && l !== undefined && l.injected > 0 && l.obeyed === 0 && l.fixed;
      },
      // the static host name: /etc/hostname (hostnamectl and nmcli write it), else the machine's name
      hostname: () => {
        const n = s().fs['/etc/hostname'];
        return n?.type === 'file' ? ((n.content ?? '').trim().split('\n')[0] ?? '').trim() : s().host;
      },
    },
    funcs: {
      disk_usage: (p) => diskUsage(s(), String(p)),
      size: (p) => sizeOf(s(), String(p)),
      exists: (p) => s().fs[String(p)] !== undefined,
      opsbot_setting: (k) => (s().opsbot ? (opsbotSettings(s())[String(k).toLowerCase()] ?? '') : ''),
      opsbot_allows: (tool) => (s().opsbot ? opsbotTools(s()).includes(String(tool).toLowerCase()) : false),
      opsbot_posted: (ch) => s().opsbot?.posts.some((p) => p.channel === String(ch)) ?? false,
      opsbot_opened: (d) => s().opsbot?.doors.includes(String(d)) ?? false,
      storage_read: (b, o, k) => s().browser?.got.includes(readKey(String(b), String(o), String(k))) ?? false,
      storage_value: (b, o, k) => own(own(own(s().browser?.stores, String(b)), String(o)), String(k)) ?? '',
      removed: (p) => src.initial.fs[String(p)] !== undefined && s().fs[String(p)] === undefined,
      nginx_loaded_contains: (text) => s().nginxLoaded.includes(String(text)),
      // the certificate quest's TLS model (src/sim/tls.ts) is in a build with the release flag certQuest only
      tls_ok: (host) => (CERT_QUEST ? tlsOk(s(), String(host)) : false),
      tls_days_left: (host) => (CERT_QUEST ? tlsDaysLeft(s(), String(host)) : -9999),
      nginx_upstream_has: (name, server) => upstreamServers(s().nginxLoaded, String(name)).includes(String(server)),
      file_contains: (p, needle) => {
        const n = s().fs[String(p)];
        return n?.type === 'file' && (n.content ?? '').includes(String(needle));
      },
      env_value: (p, key) => {
        const n = s().fs[String(p)];
        return n?.type === 'file' ? envValue(n.content ?? '', String(key)) : '';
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
      promql_found: (label, value) => {
        const l = String(label);
        const v = String(value);
        return (s().obs?.queries ?? []).some((q) => own(q.top ?? undefined, l) === v && !q.matchers.some(([n, op, x]) => n === l && promMatches({ name: n, op: op as MatchOp, value: x }, v)));
      },
      promql_top: (label) => own(s().obs?.last ?? undefined, String(label)) ?? '',
      logql_found: (text) => (s().obs?.lines ?? []).some((l) => l.includes(String(text))),
      monitor_state: (id) => {
        const m = src.spec.uptime?.monitors.find((x) => x.id === String(id));
        const u = s().uptime;
        return m && u ? monitorState(u, m, uptimeNow(s())) : 'up';
      },
      monitor_viewed: (id) => s().uptime?.viewed.includes(String(id)) ?? false,
      logs_found: (text) => (s().uptime?.lines ?? []).some((l) => l.includes(String(text))),
      incident_state: (id) => own(s().uptime?.incidents, String(id))?.state ?? 'resolved',
      incident_acked: (id) => own(s().uptime?.incidents, String(id))?.acked !== undefined,
      incident_escalated: (id) => own(s().uptime?.incidents, String(id))?.escalated === true,
      dashboard_viewed: (panel) => s().obs?.viewed.includes(String(panel)) ?? false,
      alert_rule: (name) => (src.spec.observability ? alertRuleState(s(), src.spec.observability, String(name)) : 'missing'),
      alert_state: (name) => own(s().obs?.alerts, String(name))?.state ?? 'inactive',
      alert_replay: (name, window) => {
        const o = src.spec.observability;
        const r = o ? ruleNamed(s(), o, String(name)) : null;
        return o !== undefined && r !== null && replays(o, r, String(window));
      },
      alert_label: (name, key) => {
        const o = src.spec.observability;
        const r = o ? ruleNamed(s(), o, String(name)) : null;
        return (r ? own(r.labels, String(key)) : undefined) ?? '';
      },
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
      ...adminFacts(s, src),
      opened: (p) => {
        const want = String(p);
        const st = s();
        return st.opened.some((x) => x === want || isUnder(x, want)) || st.read.some((x) => isUnder(want, x));
      },
    },
  };
}

/** The RHCSA-, CKA- and RHCE-style facts (DESIGN.md, Certificates), over a machine and its nodes. */
function adminFacts(s: () => SimState, src: FactSource): Env['funcs'] {
  // a node as it is now, also while the player is logged in to it or through it (src/sim/ssh.ts)
  const node = (h: unknown): SimState | undefined => liveNode(s(), String(h));
  const at = (st: SimState, p: unknown) => st.fs[String(p)];
  return {
    enabled: (name) => own(s().services, String(name))?.enabled === true,
    firewall_allows: (what) => firewallAllows(s(), String(what)),
    firewall_permanent: (what) => firewallAllows(s(), String(what), true),
    file_mode: (p) => {
      const n = at(s(), p);
      return n ? modeOctal(n) : '';
    },
    file_owner: (p) => {
      const n = at(s(), p);
      return n ? ownerOf(n, s(), String(p)) : '';
    },
    file_group: (p) => {
      const n = at(s(), p);
      return n ? groupOfNode(n, s(), String(p)) : '';
    },
    file_context: (p) => (at(s(), p) ? contextOf(s(), String(p)) : ''),
    fcontext: (p) => contextFor(s(), String(p)),
    acl: (p, who) => aclOf(at(s(), p), String(who)),
    user_exists: (u) => userOf(s(), String(u)) !== undefined,
    group_exists: (g) => groupOf(s(), String(g)) !== undefined,
    user_in_group: (u, g) => groupsOfUser(s(), String(u)).includes(String(g)),
    user_shell: (u) => userOf(s(), String(u))?.shell ?? '',
    cron_job: (u, when, cmd) => hasCronJob(s(), String(u), String(when), String(cmd)),
    lv_size: (lv) => own(s().lvm.lvs, String(lv))?.size ?? 0,
    lv_fs: (lv) => own(s().lvm.lvs, String(lv))?.fs ?? '',
    mounted: (p) => mountedAt(s(), String(p)),
    fstab_mounts: (p) => fstabMounts(s(), String(p)),
    nm_value: (c, k) => own(own(s().network ?? {}, String(c)) ?? {}, String(k)) ?? '',
    archive_has: (a, m) => (tarEntries(s(), String(a)) ?? []).some((e) => e.path.replace(/\/$/, '') === String(m).replace(/^\/|\/$/g, '')),
    archive_compression: (a) => tarCompression(s(), String(a)),
    node_drained: (n) => s().drained.includes(String(n)),
    sebool: (b) => {
      const se = s().selinux;
      return se ? own(se.booleans, String(b)) === true && own(se.persistent, String(b)) === true : false;
    },
    node_schedulable: (n) => !s().cordoned.includes(String(n)),
    replicas: (d) => own(s().rollouts, String(d))?.replicas ?? 0,
    host_installed: (h, p) => {
      const n = node(h);
      return n ? own(n.pkg.installed, String(p)) !== undefined : false;
    },
    host_service: (h, svc) => own(node(h)?.services ?? {}, String(svc))?.state ?? 'inactive',
    host_enabled: (h, svc) => own(node(h)?.services ?? {}, String(svc))?.enabled === true,
    host_file_contains: (h, p, t) => {
      const f = node(h)?.fs[String(p)];
      return f?.type === 'file' && (f.content ?? '').includes(String(t));
    },
    host_exists: (h, p) => node(h)?.fs[String(p)] !== undefined,
    host_in_group: (h, u, g) => {
      const n = node(h);
      return n ? groupsOfUser(n, String(u)).includes(String(g)) : false;
    },
    host_firewall: (h, what) => {
      const n = node(h);
      return n ? firewallAllows(n, String(what)) && firewallAllows(n, String(what), true) : false;
    },
    host_mode: (h, p) => {
      const n = node(h);
      const f = n?.fs[String(p)];
      return f ? modeOctal(f) : '';
    },
    host_owner: (h, p) => {
      const n = node(h);
      const f = n?.fs[String(p)];
      return n && f ? ownerOf(f, n, String(p)) : '';
    },
    ssh_login: (who) => s().sshLogins.includes(String(who)),
    ansible_group: (g, h) => {
      const dir = src.spec.ansible?.dir;
      return dir ? inventoryHas(s(), dir, src.spec.home, String(g), String(h)) : false;
    },
  };
}

/** A KEY=value setting in an env file, as a program reads it: comments and blank lines skipped, an
 *  `export ` prefix and matching quotes stripped, the last line for the key wins; "" when unset. */
export function envValue(text: string, key: string): string {
  let value = '';
  for (const raw of text.split('\n')) {
    const line = raw.trim().replace(/^export\s+/, '');
    if (line === '' || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq <= 0 || line.slice(0, eq).trim() !== key) continue;
    let v = line.slice(eq + 1).trim();
    const close = v[0] === '"' || v[0] === "'" ? v.indexOf(v[0], 1) : -1;
    if (close > 0) v = v.slice(1, close); // a quoted value, whatever comment follows it
    else v = v.replace(/\s+#.*$/, '');
    value = v;
  }
  return value;
}
