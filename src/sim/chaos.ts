// The chaos shift (DESIGN.md, The chaos shift; docs/explanation/learning-games-analysis.md, top 10
// #8, after the idea of keeping a cluster up while incidents get worse; nothing of that game is
// used: the scenario, its incidents and its names are ours). A scenario's `shift` puts the terminal
// on a clock: each command is a minute. After the command at minute `at` an incident fires: a node
// stops reporting, or a Deployment breaks (an OOM kill, a bad revision someone rolled out). After
// every minute the shift samples the Service: did it have at least one endpoint (up), did it have
// all its replicas (full)? That is the score. Pure and deterministic: the command count is the
// clock, never the wall clock, so a test plays a shift exactly as a player would.

import type { IncidentSpec, ShiftSpec } from '../content/types';
import { own, setOwn } from '../rules/own';
import { endpointCount, health, nodeOf, rollout, serviceApp } from './shell/kubectl';
import type { ShiftState } from './state';
import type { Ctx } from './shell/util';

/** What the shift shows: where the clock stands and the score so far. */
export interface ShiftView {
  minute: number;
  minutes: number;
  up: number;
  full: number;
  /** the shift's minutes are over (the score no longer changes) */
  over: boolean;
  /** endpoints the Service has now, and the replicas it should have */
  endpoints: number;
  want: number;
}

/** The replicas the Service should have behind it: those the scenario gives the Deployment it
 *  selects (scaling down does not lower the bar; scaling up only adds headroom). */
function wanted(ctx: Pick<Ctx, 's' | 'spec'>, shift: ShiftSpec): number {
  const app = serviceApp(ctx.s, shift.service);
  const spec = app === '' ? undefined : own(ctx.spec.deployments, app);
  return spec ? (spec.replicas ?? 1) : 0;
}

export function shiftView(ctx: Pick<Ctx, 's' | 'spec'>): ShiftView | null {
  const spec = ctx.spec.shift;
  const st = ctx.s.shift;
  if (!spec || !st) return null;
  return { minute: st.minute, minutes: spec.minutes, up: st.up, full: st.full, over: st.minute >= spec.minutes, endpoints: endpointCount(ctx.s, spec.service), want: wanted(ctx, spec) };
}

/**
 * The clock catches up with the commands counted: each new minute is first scored (the Service as
 * the player's command left it), then the incidents of that minute fire and change the cluster.
 * Returns the incidents that fired, oldest first. Past the shift's length nothing fires and the
 * score stands.
 */
export function tick(ctx: Ctx): IncidentSpec[] {
  const spec = ctx.spec.shift;
  const st = ctx.s.shift;
  if (!spec || !st) return [];
  const fired: IncidentSpec[] = [];
  while (st.minute < Math.min(ctx.s.counters.commands, spec.minutes)) {
    st.minute++;
    const eps = endpointCount(ctx.s, spec.service);
    if (eps > 0) st.up++;
    if (eps >= wanted(ctx, spec) && eps > 0) st.full++;
    for (const inc of spec.incidents) {
      if (inc.at !== st.minute || st.fired.includes(inc.id)) continue;
      st.fired.push(inc.id);
      strike(ctx, st, inc);
      fired.push(inc);
    }
    // a crash-looping pod keeps restarting while the minutes pass
    for (const p of ctx.s.pods) if (p.status === 'CrashLoopBackOff' || p.status === 'Error') p.restarts++;
  }
  return fired;
}

/** What an incident does to the cluster. */
function strike(ctx: Ctx, st: ShiftState, inc: IncidentSpec): void {
  if (inc.node_down !== undefined) {
    const node = inc.node_down;
    if (!st.down.includes(node)) st.down.push(node);
    // its pods stop reporting: Unknown, not ready, no longer endpoints
    ctx.s.pods = ctx.s.pods.map((p) => (p.status !== 'Pending' && nodeOf(p).name === node ? { ...p, status: 'Unknown' } : p));
    return;
  }
  const name = inc.deployment;
  const dep = name !== undefined ? own(ctx.spec.deployments, name) : undefined;
  if (name === undefined || !dep) return;
  setOwn(st.broken, name, [...(own(st.broken, name) ?? []), inc.id]);
  if (inc.rollout) {
    // someone rolled out a new revision: new pods, which never come up (rollout history names it)
    rollout(ctx, name, inc.rollout.cause);
    return;
  }
  // the running pods break where they stand (an OOM kill); a pod on a lost node stays lost
  const { status, logs } = health(ctx, name, dep);
  ctx.s.pods = ctx.s.pods.map((p) => (p.deployment === name && p.status !== 'Unknown' && p.status !== 'Pending' ? { ...p, status, logs: [...logs], restarts: p.restarts + 1 } : p));
}
