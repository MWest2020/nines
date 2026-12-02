// Staged incidents in a scenario (src/sim/chaos.ts; scenario `shift`): the clock is the command
// count, incidents fire after their minute, the score samples the Service, kubectl shows what they
// did, and the validator checks the content. Pure and deterministic.

import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { ScenarioSpec } from '../../src/content/types';
import { compile } from '../../src/rules/expr';
import { SCENARIO_FACTS } from '../../src/rules/registries';
import { scenarioEnv } from '../../src/sim/facts';
import { run, saveFile } from '../../src/sim/session';
import { nodeOf, place } from '../../src/sim/shell/kubectl';
import { loadContent } from '../../tools/content/load';
import { CONTENT_DIR, content, FIXTURE, SCHEMA_DIR, session, sh } from '../helpers';
import { test as holds } from '../../src/rules/expr';

const shiftSpec = (): ScenarioSpec => content().quests.find((q) => q.id === 'chaos-shift')!.scenario!;

describe('the shift clock', () => {
  it('only counted commands move it: an empty line or a saved file does not', () => {
    const s = session(shiftSpec());
    run(s, '');
    run(s, '   ');
    expect(s.state.shift?.minute).toBe(0);
    run(s, 'ls');
    saveFile(s, '/home/dev/notes.txt', 'x\n');
    expect(s.state.shift?.minute).toBe(1);
  });
  it('stops at the shift length: the score stands, nothing fires after it', () => {
    const s = session(shiftSpec());
    for (let i = 0; i < 20; i++) run(s, 'true');
    expect(s.state.shift).toMatchObject({ minute: 12, fired: ['node', 'oom', 'release'] });
  });
  it('is the same for the same commands: two sessions, one result', () => {
    const lines = ['true', 'kubectl get pods -n parcels', 'kubectl drain worker-1 --ignore-daemonsets', 'true', 'true', 'true'];
    const a = session(shiftSpec());
    const b = session(shiftSpec());
    for (const l of lines) {
      run(a, l);
      run(b, l);
    }
    expect(a.state.shift).toEqual(b.state.shift);
    expect(a.state.pods).toEqual(b.state.pods);
  });
  it('a crash-looping pod counts restarts while the minutes pass', () => {
    const s = session(shiftSpec());
    for (const l of ['true', 'true', 'kubectl drain worker-1 --ignore-daemonsets', 'true', 'true']) run(s, l);
    expect(s.state.pods.every((p) => p.status === 'CrashLoopBackOff')).toBe(true);
    const before = s.state.pods.map((p) => p.restarts);
    run(s, 'true');
    expect(s.state.pods.map((p) => p.restarts)).toEqual(before.map((n) => n + 1));
  });
});

describe('the facts', () => {
  it('shift_minute, shift_up and shift_full read the shift; 0 without one', () => {
    const s = session(shiftSpec());
    run(s, 'true');
    run(s, 'true');
    run(s, 'true');
    const env = scenarioEnv({ state: () => s.state, initial: s.initial, spec: s.spec, hintBoost: 0 });
    expect(holds(compile('shift_minute == 3 && shift_up == 2 && shift_full == 2', SCENARIO_FACTS), env)).toBe(true);
    const f = session(FIXTURE);
    const fenv = scenarioEnv({ state: () => f.state, initial: f.initial, spec: f.spec, hintBoost: 0 });
    expect(holds(compile('shift_minute == 0 && shift_up == 0', SCENARIO_FACTS), fenv)).toBe(true);
    expect(f.state.shift).toBeNull();
    expect(run(f, 'ls').shift).toBeUndefined();
  });
});

describe('the scheduler', () => {
  it('puts a pod whose spread lands on a down or cordoned node on a worker that takes pods', () => {
    const s = session(shiftSpec());
    run(s, 'true');
    run(s, 'true'); // worker-1 down
    const pods = place(s.state, s.state.pods.map((p) => ({ ...p })));
    expect(pods.every((p) => p.node === 'worker-2')).toBe(true);
    s.state.cordoned.push('worker-2');
    // nowhere to go: Pending, never Running on a node that does not report
    expect(place(s.state, s.state.pods.map((p) => ({ ...p }))).every((p) => p.status === 'Pending')).toBe(true);
  });
  it('kubectl scale places its new pods too', () => {
    const s = session(shiftSpec());
    run(s, 'true');
    run(s, 'true');
    sh(s, 'kubectl scale deployment/track --replicas=6 -n parcels');
    const fresh = s.state.pods.filter((p) => p.status === 'Running');
    expect(fresh.length).toBe(3);
    expect(fresh.every((p) => nodeOf(p).name === 'worker-2')).toBe(true);
  });
  it('a reset of the NOC desk (an outage) keeps the cluster as the incidents left it', () => {
    const s = session(shiftSpec());
    run(s, 'true');
    run(s, 'true');
    const pods = structuredClone(s.state.pods);
    run(s, 'rm -rf --no-preserve-root /');
    expect(s.state.pods).toEqual(pods);
    expect(s.state.shift?.down).toEqual(['worker-1']);
  });
  it('kubectl get nodes: NotReady, and SchedulingDisabled once cordoned', () => {
    const s = session(shiftSpec());
    run(s, 'true');
    run(s, 'true');
    sh(s, 'kubectl cordon worker-1');
    expect(sh(s, 'kubectl get nodes')).toMatch(/worker-1\s+NotReady,SchedulingDisabled/);
  });
  it('a cluster without a shift keeps its fixed spread (as before): no placement, a drain moves nothing', () => {
    const s = session(content().quests.find((q) => q.id === 'service-selector')!.scenario!);
    const before = sh(s, 'kubectl get pods -n shop -o wide');
    sh(s, 'kubectl drain worker-2 --ignore-daemonsets');
    expect(sh(s, 'kubectl get pods -n shop -o wide')).toBe(before);
    sh(s, 'kubectl rollout restart deployment/storefront -n shop');
    expect(s.state.pods.every((p) => p.node === undefined)).toBe(true);
    expect(place(s.state, s.state.pods)).toBe(s.state.pods);
  });
});

describe('the validator', () => {
  let dir: string | null = null;
  afterEach(() => {
    if (dir) rmSync(dir, { recursive: true, force: true });
    dir = null;
  });
  const errorsAfter = (change: (text: string) => string): string => {
    dir = mkdtempSync(join(tmpdir(), 'nines-chaos-'));
    cpSync(CONTENT_DIR, dir, { recursive: true });
    const p = join(dir, 'quests/chaos-shift/scenario.yaml');
    writeFileSync(p, change(readFileSync(p, 'utf8')));
    return loadContent(dir, SCHEMA_DIR).errors.join('\n');
  };
  it('needs a Service the cluster runs', () => {
    expect(errorsAfter((s) => s.replace('service: service/parcels/track', 'service: service/parcels/tracker'))).toMatch(/the cluster runs no such Service/);
  });
  it('keeps incidents inside the shift, each of one kind, on a known node or deployment', () => {
    expect(errorsAfter((s) => s.replace('{id: node, at: 2,', '{id: node, at: 12,'))).toMatch(/leaves no minute of the shift/);
    expect(errorsAfter((s) => s.replace('selector:\n        app: track', 'selector:\n        app: tracker'))).toMatch(/selects no deployment of this scenario/);
    expect(errorsAfter((s) => s.replace('node_down: worker-1}', 'node_down: worker-1, deployment: track}'))).toMatch(/exactly one of node_down or deployment/);
    expect(errorsAfter((s) => s.replace('node_down: worker-1}', 'node_down: worker-7}'))).toMatch(/no worker of the cluster/);
    expect(errorsAfter((s) => s.replace('      deployment: track\n      status: CrashLoopBackOff', '      deployment: tracker\n      status: CrashLoopBackOff'))).toMatch(/no deployment "tracker"/);
  });
  it('a broken deployment needs a way back: until, or a rollout an undo reverts', () => {
    expect(errorsAfter((s) => s.replace(/      until: '[^']*'\n/, ''))).toMatch(/nothing would ever heal it/);
    expect(errorsAfter((s) => s.replace('      rollout: {image:', "      until: 'commands > 1'\n      rollout: {image:"))).toMatch(/until would be ignored/);
  });
  it('checks until as a scenario condition, and the shift facts only where there is a shift', () => {
    expect(errorsAfter((s) => s.replace(/      until: '[^']*'\n/, "      until: 'no_such_fact > 1'\n"))).toMatch(/no_such_fact/);
    dir = mkdtempSync(join(tmpdir(), 'nines-chaos-'));
    cpSync(CONTENT_DIR, dir, { recursive: true });
    const p = join(dir, 'quests/disk-full/scenario.yaml');
    writeFileSync(p, readFileSync(p, 'utf8').replace("done_when: 'service(\"nginx\") == \"active\"'", "done_when: 'shift_minute > 1'"));
    expect(loadContent(dir, SCHEMA_DIR).errors.join('\n')).toMatch(/this scenario has no shift/);
  });
});
