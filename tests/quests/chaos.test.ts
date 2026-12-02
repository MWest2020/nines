// The chaos shift (content/quests/chaos-shift, DESIGN.md, The chaos shift): Rackwerf's evening shift
// at the NOC desk, played through. Every command is a minute; incidents after minutes 2, 5 and 8.

import { describe, expect, it } from 'vitest';
import { run, type RunResult } from '../../src/sim/session';
import { nodeOf } from '../../src/sim/shell/kubectl';
import { content, session, sh } from '../helpers';

const spec = () => content().quests.find((q) => q.id === 'chaos-shift')!.scenario!;
const play = (lines: string[]) => {
  const s = session(spec());
  let r: RunResult | null = null;
  const fired: string[] = [];
  for (const l of lines) {
    r = run(s, l);
    fired.push(...r.events.map((e) => e.id));
  }
  return { s, r: r!, fired };
};

/** A full solution: the node drained, the memory limit raised and applied, the release rolled back. */
export const SOLUTION = [
  'cat ~/handover.txt',
  'kubectl get pods -n parcels -o wide',
  'kubectl drain worker-1 --ignore-daemonsets',
  'kubectl get pods -n parcels',
  'kubectl describe pods -n parcels',
  "sed -i 's/memory: 256Mi/memory: 512Mi/' ~/track-k8s/deployment.yaml",
  'kubectl apply -f ~/track-k8s/deployment.yaml',
  'kubectl get pods -n parcels',
  'kubectl rollout undo deployment/track -n parcels',
  'kubectl get endpoints -n parcels',
  'kubectl get pods -n parcels',
  'kubectl get endpoints -n parcels',
];

describe('the chaos shift', () => {
  it('starts calm: three pods behind the Service, every node Ready', () => {
    const s = session(spec());
    expect(sh(s, 'kubectl get nodes')).not.toMatch(/NotReady/);
    expect(sh(s, 'kubectl get endpoints -n parcels')).toMatch(/track\s+10\.244\.\d+\.\d+:8080,.*,.*8080/);
    // worker-1 (all three pods) went down after minute 2: minute 3 is down
    expect(run(s, 'kubectl get pods -n parcels').shift).toMatchObject({ minute: 3, minutes: 12, up: 2, full: 2, endpoints: 0, want: 3 });
  });

  it('fires its incidents after the commands at minutes 2, 5 and 8, said by the pager', () => {
    const { fired } = play(Array.from({ length: 12 }, () => 'kubectl get pods -n parcels'));
    expect(fired).toEqual(['shift.node', 'shift.oom', 'shift.release']);
  });

  // every command is a minute, so the checks below read the machine directly where the clock matters
  it('a lost node: NotReady, its pods Unknown and no longer endpoints; a drain starts them on the other worker', () => {
    const { s } = play(['kubectl get nodes', 'kubectl get nodes']);
    expect(sh(s, 'kubectl get nodes')).toMatch(/worker-1\s+NotReady/); // minute 3
    expect(sh(s, 'kubectl get pods -n parcels')).toMatch(/0\/1\s+Unknown/); // 4
    const out = sh(s, 'kubectl drain worker-1 --ignore-daemonsets'); // 5: then the OOM kill
    expect(out).toMatch(/evicting pod parcels\/track-/);
    expect(out).toMatch(/node\/worker-1 drained/);
    expect(s.state.shift).toMatchObject({ minute: 5, up: 3, full: 3 });
    expect(s.state.pods.map((p) => nodeOf(p).name)).toEqual(['worker-2', 'worker-2', 'worker-2']);
    expect(sh(s, 'kubectl describe node worker-1')).toMatch(/Kubelet stopped posting node status/);
  });

  it('deleting the lost pods works too: the scheduler skips a node that does not report', () => {
    const { s } = play(['kubectl get nodes', 'kubectl get nodes']);
    const names = s.state.pods.map((p) => p.name);
    sh(s, `kubectl delete pod ${names.join(' ')} -n parcels`); // minute 3
    expect(s.state.pods.every((p) => nodeOf(p).name === 'worker-2' && p.status === 'Running')).toBe(true);
    expect(run(s, 'kubectl get endpoints -n parcels').shift).toMatchObject({ minute: 4, up: 4, endpoints: 3 });
  });

  it('the OOM kill: describe shows OOMKilled, 137; a restart alone does not help, the limit applied does', () => {
    const { s } = play(['true', 'true', 'kubectl drain worker-1 --ignore-daemonsets', 'true', 'true']); // the kill after 5
    expect(s.state.pods.every((p) => p.status === 'CrashLoopBackOff')).toBe(true);
    expect(sh(s, 'kubectl describe pods -n parcels')).toMatch(/Reason:\s+OOMKilled[\s\S]*Exit Code:\s+137/); // 6
    sh(s, 'kubectl rollout restart deployment/track -n parcels'); // 7
    expect(s.state.pods.every((p) => p.status === 'CrashLoopBackOff')).toBe(true);
    const s2 = play(['true', 'true', 'kubectl drain worker-1 --ignore-daemonsets', 'true', 'true', "sed -i 's/memory: 256Mi/memory: 512Mi/' ~/track-k8s/deployment.yaml"]).s;
    expect(sh(s2, 'kubectl apply -f ~/track-k8s/deployment.yaml')).toBe('deployment.apps/track configured'); // 7
    expect(s2.state.pods.every((p) => p.status === 'Running')).toBe(true);
  });

  it('a limit raised before the rush makes the OOM incident harmless', () => {
    const { s } = play(["sed -i 's/memory: 256Mi/memory: 640Mi/' ~/track-k8s/deployment.yaml", 'kubectl apply -f ~/track-k8s/deployment.yaml', 'kubectl drain worker-1 --ignore-daemonsets', 'true', 'true']);
    expect(s.state.shift?.fired).toContain('oom');
    expect(s.state.pods.every((p) => p.status === 'Running')).toBe(true);
  });

  const releaseOut = ['true', 'true', 'kubectl drain worker-1 --ignore-daemonsets', 'true', "sed -i 's/memory: 256Mi/memory: 512Mi/' ~/track-k8s/deployment.yaml", 'kubectl apply -f ~/track-k8s/deployment.yaml', 'true', 'true'];

  it('the bad release: ImagePullBackOff on a new revision; rollout history names it; undo puts the old one back', () => {
    const { s } = play(releaseOut);
    expect(s.state.pods.every((p) => p.status === 'ImagePullBackOff')).toBe(true);
    expect(sh(s, 'kubectl describe pods -n parcels')).toMatch(/track:4\.2\.0-rc1/);
    expect(sh(s, 'kubectl rollout history deployment/track -n parcels')).toMatch(/release train/);
    sh(s, 'kubectl rollout restart deployment/track -n parcels');
    expect(s.state.pods.every((p) => p.status === 'ImagePullBackOff')).toBe(true);
    sh(s, 'kubectl rollout undo deployment/track -n parcels');
    expect(s.state.pods.every((p) => p.status === 'Running')).toBe(true);
    expect(sh(s, 'kubectl describe pods -n parcels')).toMatch(/track:4\.1\.0/);
  });

  it('applying the manifest again also reverts the release (the file is the truth)', () => {
    const { s } = play(releaseOut);
    expect(sh(s, 'kubectl apply -f ~/track-k8s/deployment.yaml')).toBe('deployment.apps/track configured');
    expect(s.state.pods.every((p) => p.status === 'Running')).toBe(true);
  });

  it('an undo while the memory limit is still too small brings the OOM kill back, not the service', () => {
    const { s } = play(['true', 'true', 'kubectl drain worker-1 --ignore-daemonsets', 'true', 'true', 'true', 'true', 'true']);
    sh(s, 'kubectl rollout undo deployment/track -n parcels');
    expect(s.state.pods.every((p) => p.status === 'CrashLoopBackOff')).toBe(true);
    expect(sh(s, 'kubectl describe pods -n parcels')).toMatch(/OOMKilled/);
  });

  it('is won by the solution at minute 12 with the score: the minutes track had endpoints', () => {
    const { r } = play(SOLUTION);
    expect(r.won).toBe(true);
    // down only in minute 6 (the OOM kill until the apply): the node drained and the release rolled
    // back within the minute they came
    expect(r.shift).toEqual({ minute: 12, minutes: 12, up: 11, full: 11, over: true, endpoints: 3, want: 3 });
  });

  it('is not won before minute 12, nor after it while track is down', () => {
    expect(play(SOLUTION.slice(0, 11)).r.won).toBe(false);
    const idle = play(Array.from({ length: 14 }, () => 'kubectl get pods -n parcels'));
    expect(idle.r.won).toBe(false);
    expect(idle.r.shift).toMatchObject({ minute: 12, up: 2, full: 2, over: true, endpoints: 0 });
  });
});

describe('the chaos shift hints', () => {
  it('the solution needs none; a player who waits gets them in turn', () => {
    const s = session(spec());
    const hints: string[] = [];
    for (const l of SOLUTION) hints.push(...run(s, l).hints);
    expect(hints).toEqual([]);
    const idle = session(spec());
    const got: string[] = [];
    for (let i = 0; i < 12; i++) got.push(...run(idle, 'kubectl get pods -n parcels').hints);
    expect(got).toEqual(['hint.node', 'hint.oom', 'hint.release']);
  });
  it('a player who looked early still gets a hint once stuck: they read the cluster, not the history', () => {
    const s = session(spec());
    const got: string[] = [];
    for (const l of ['kubectl describe pods -n parcels', 'kubectl rollout history deployment/track -n parcels', 'kubectl drain worker-1 --ignore-daemonsets']) got.push(...run(s, l).hints);
    for (let i = 0; i < 9; i++) got.push(...run(s, 'kubectl get pods -n parcels').hints);
    expect(got).toEqual(['hint.oom', 'hint.release']);
  });
  it('a player who scales up for headroom can still hand over', () => {
    const lines = [...SOLUTION.slice(0, 9), 'kubectl scale deployment/track --replicas=4 -n parcels', 'true', 'true'];
    const { r } = play(lines);
    expect(r.won).toBe(true);
    expect(r.shift?.want).toBe(3);
  });
});
