// The observability simulator's clock, rules and facts (src/sim/obs/clock.ts, src/sim/facts.ts),
// played in the terminal on the fixture: promql_found and its decoys, logql_found behind the limit,
// dashboard_viewed, and an alert rule from written to loaded, pending, firing and resolved, with
// the replays that tell a rule that pages on an incident from one that pages every night.

import { describe, expect, it } from 'vitest';
import type { ScenarioSpec } from '../../src/content/types';
import { scenarioEnv } from '../../src/sim/facts';
import { replays } from '../../src/sim/obs/clock';
import { checkRules } from '../../src/sim/obs/rules';
import { run, saveFile, type Session } from '../../src/sim/session';
import { session, sh } from '../helpers';
import { OBS, RULE } from './obs-fixture';

const facts = (s: Session) => scenarioEnv({ state: () => s.state, initial: s.initial, spec: s.spec, hintBoost: 0 });
const fn = (s: Session, name: string, ...args: string[]) => facts(s).funcs[name]!(...args);
const v = (s: Session, name: string) => facts(s).vars[name]!();
const q = (expr: string) => `promtool query instant localhost:9090 '${expr}'`;
const RULES = '/etc/prometheus/rules/checkout.yml';

describe('promql_found: the player found it, by the result, not by naming it', () => {
  it('a query that puts api-3 on top counts; the decoys and hand-picked selectors do not', () => {
    const s = session(OBS);
    run(s, q('sum by (instance) (rate(http_requests_total[5m]))'));
    expect(fn(s, 'promql_found', 'instance', 'api-1:8080')).toBe(true);
    expect(fn(s, 'promql_found', 'instance', 'api-3:8080')).toBe(false);
    run(s, q('rate(http_requests_total{instance="api-3:8080"}[5m])'));
    run(s, q('sum by (instance) (rate(http_requests_total{instance=~"api-3.*", code=~"5.."}[5m]))'));
    // absent() of a metric that does not exist names the value outright: no find either
    run(s, q('absent(nope{instance="api-3:8080"})'));
    expect(fn(s, 'promql_found', 'instance', 'api-3:8080')).toBe(false);
    expect(fn(s, 'promql_top', 'instance')).toBe('api-3:8080');
    expect(run(s, q('sum by (instance) (rate(http_requests_total{code=~"5.."}[5m]))')).objectives[0]!.done).toBe(true);
    expect(v(s, 'promql_queries')).toBe(5);
    expect(v(s, 'promql_errors')).toBe(0);
    run(s, q('rate(http_requests_total)'));
    expect(v(s, 'promql_errors')).toBe(1);
    expect(fn(s, 'promql_top', 'constructor')).toBe('');
  });
  it('through curl to the HTTP API too, URL-encoded or as a form', () => {
    const s = session(OBS);
    const out = sh(s, `curl -s 'localhost:9090/api/v1/query?query=sum%20by%20(instance)%20(rate(http_requests_total%7Bcode%3D~%225..%22%7D%5B5m%5D))'`);
    expect(JSON.parse(out)).toMatchObject({ status: 'success', data: { resultType: 'vector' } });
    expect(fn(s, 'promql_found', 'instance', 'api-3:8080')).toBe(true);
    const bad = JSON.parse(sh(s, `curl -s localhost:9090/api/v1/query -d 'query=rate(up)'`));
    expect(bad).toMatchObject({ status: 'error', errorType: 'bad_data' });
    expect(bad.error).toMatch(/expected type range vector/);
  });
});

describe('logql_found and logql_limited', () => {
  it('the unfiltered query hits the limit; a filter finds the line', () => {
    const s = session(OBS);
    run(s, `logcli query '{app="checkout"}'`);
    expect(v(s, 'logql_limited')).toBe(true);
    expect(fn(s, 'logql_found', 'no such host')).toBe(false);
    run(s, `logcli query '{app="checkout"} |= "no such host"'`);
    expect(v(s, 'logql_limited')).toBe(false);
    expect(fn(s, 'logql_found', 'no such host')).toBe(true);
  });
  it('the HTTP API under the scenario\'s prefix answers too', () => {
    const s = session(OBS);
    const out = JSON.parse(sh(s, `curl -s 'localhost:3100/logs/api/v1/query_range?query=%7Bapp%3D%22checkout%22%7D%20%7C%3D%20%22no%20such%20host%22'`));
    expect(out.data.resultType).toBe('streams');
    expect(fn(s, 'logql_found', 'payments.internl')).toBe(true);
    expect(sh(s, 'curl -s localhost:3100/nope')).toBe('404 page not found');
  });
});

describe('dashboard_viewed', () => {
  it('the overview shows every panel; only dashboard panel counts as opening one', () => {
    const s = session(OBS);
    run(s, 'dashboard');
    expect(fn(s, 'dashboard_viewed', 'latency')).toBe(false);
    run(s, 'dashboard panel 2');
    expect(fn(s, 'dashboard_viewed', 'latency')).toBe(true);
    expect(fn(s, 'dashboard_viewed', 'traffic')).toBe(false);
  });
});

describe('alert rules: written, checked, loaded, pending, firing, resolved', () => {
  it('the whole night watch, on the command clock', () => {
    const s = session(OBS);
    expect(fn(s, 'alert_rule', 'CheckoutErrors')).toBe('missing');
    saveFile(s, RULES, RULE.replace('for: 5m', 'for: 5x'));
    expect(fn(s, 'alert_rule', 'CheckoutErrors')).toBe('invalid');
    expect(sh(s, `promtool check rules ${RULES}`)).toMatch(/FAILED:\n.*rule 1, "CheckoutErrors": not a valid duration string: "5x"/);
    saveFile(s, RULES, RULE);
    expect(fn(s, 'alert_rule', 'CheckoutErrors')).toBe('written');
    expect(sh(s, `promtool check rules ${RULES}`)).toBe(`Checking ${RULES}\n  SUCCESS: 1 rules found\n`);
    expect(fn(s, 'alert_label', 'CheckoutErrors', 'severity')).toBe('page');
    expect(fn(s, 'alert_replay', 'CheckoutErrors', 'incident')).toBe(true);
    expect(fn(s, 'alert_replay', 'CheckoutErrors', 'normal')).toBe(false);
    // the reload loads it; two commands later the canary goes out
    expect(sh(s, 'curl -s -X POST localhost:9090/-/reload')).toBe('');
    expect(fn(s, 'alert_rule', 'CheckoutErrors')).toBe('loaded');
    expect(fn(s, 'alert_state', 'CheckoutErrors')).toBe('inactive');
    run(s, 'ls');
    const started = run(s, 'ls');
    expect(started.events.map((e) => e.id)).toEqual(['obs.canary']);
    expect(sh(s, 'cat /srv/checkout/VERSION')).toBe('2.4.0-canary');
    const states: string[] = [];
    for (let i = 0; i < 9; i++) {
      run(s, 'ls');
      states.push(String(fn(s, 'alert_state', 'CheckoutErrors')));
    }
    expect(states).toContain('pending');
    expect(states[states.length - 1]).toBe('firing');
    expect(sh(s, q('ALERTS'))).toMatch(/ALERTS\{alertname="CheckoutErrors", alertstate="firing", severity="page"\} => 1/);
    expect(JSON.parse(sh(s, 'curl -s localhost:9090/api/v1/alerts')).data.alerts[0]).toMatchObject({ state: 'firing', labels: { alertname: 'CheckoutErrors', severity: 'page' } });
    // the rollback ends the incident; once the 5m window has drained, the alert resolves
    saveFile(s, '/srv/checkout/VERSION', '2.3.9\n');
    for (let i = 0; i < 8; i++) run(s, 'ls');
    expect(fn(s, 'alert_state', 'CheckoutErrors')).toBe('resolved');
  });
  it('replays tell an alert that never fires and one that pages every night', () => {
    const o = OBS.observability!;
    const expr = RULE.match(/expr: (.*)/)![1]!;
    expect(replays(o, { expr, for: 300 }, 'incident')).toBe(true);
    expect(replays(o, { expr, for: 1800 }, 'incident')).toBe(false); // longer than the incident
    expect(replays(o, { expr, for: 60 }, 'normal')).toBe(true); // the nightly blip pages you
    expect(replays(o, { expr, for: 300 }, 'normal')).toBe(false);
    expect(replays(o, { expr: expr.replace('> 0.05', '> 0.5'), for: 0 }, 'incident')).toBe(false); // a threshold it never reaches
    expect(replays(o, { expr, for: 300 }, 'nope')).toBe(false);
  });
  it('a reload with a broken file keeps the rules loaded before; systemctl reload and restart load them too', () => {
    const s = session(OBS);
    saveFile(s, RULES, 'groups:\n  - name: x\n    rules:\n      - alert: A\n        expr: rate(up)\n');
    expect(sh(s, 'curl -s -X POST localhost:9090/-/reload')).toMatch(/^failed to reload config: .*could not parse expression: 1:1: parse error: expected type range vector/);
    expect(fn(s, 'alert_rule', 'A')).toBe('invalid');
    expect(sh(s, 'sudo systemctl reload prometheus')).toBe('');
    expect(sh(s, 'journalctl -u prometheus')).toMatch(/level=error msg="Error reloading config"/);
    expect(sh(s, 'sudo systemctl restart prometheus')).toMatch(/Job for prometheus.service failed|failed/i);
    expect(sh(s, q('up'))).toMatch(/connection refused/);
    saveFile(s, RULES, RULE);
    expect(sh(s, 'sudo systemctl restart prometheus')).toBe('');
    expect(fn(s, 'alert_rule', 'CheckoutErrors')).toBe('loaded');
    expect(sh(s, 'curl -s localhost:9090/-/reload')).toBe('Only POST or PUT requests allowed');
  });
  it('promtool check rules: promtool\'s errors for YAML, missing fields and bad expressions', () => {
    expect(checkRules('r.yml', 'groups:\n  - name: a\n    rules:\n      - expr: up\n').errors).toEqual(['r.yml: group "a", rule 1, "": one of \'record\' or \'alert\' must be set']);
    expect(checkRules('r.yml', 'groups:\n  - name: a\n    rules:\n      - alert: X\n').errors).toEqual(['r.yml: group "a", rule 1, "X": field \'expr\' must be set in rule']);
    expect(checkRules('r.yml', 'groups:\n  - name: a\n    rules:\n      - alert: X\n        expr: sum(up\n').errors[0]).toMatch(/could not parse expression: 1:7: parse error: unclosed left parenthesis/);
    expect(checkRules('r.yml', 'groups:\n  - name: a\n    rules:\n      - alert: X\n        expr: up\n        severity: page\n').errors[0]).toMatch(/field severity not found in type rulefmt.RuleNode/);
    expect(checkRules('r.yml', 'groups:\n- name: a\n  rules:\n  - alert: X\n   expr: up\n').errors[0]).toMatch(/^r\.yml: yaml: line \d+/);
    expect(checkRules('r.yml', 'groups:\n  - name: a\n  - name: a\n').errors).toEqual(['r.yml: a: repeated in the same file']);
    expect(checkRules('r.yml', 'groups:\n  - name: a\n    rules:\n      - record: job:up:sum\n        expr: sum by (job) (up)\n').rules[0]).toMatchObject({ record: 'job:up:sum' });
  });
});

describe('the machine without observability', () => {
  it('has no promtool, logcli or dashboard, and its facts say so', () => {
    const plain: ScenarioSpec = { ...OBS, observability: undefined } as unknown as ScenarioSpec;
    delete (plain as { observability?: unknown }).observability;
    const s = session(plain);
    expect(run(s, 'promtool --version').exit).toBe(127);
    expect(run(s, 'dashboard').exit).toBe(127);
    expect(fn(s, 'alert_state', 'X')).toBe('inactive');
    expect(fn(s, 'alert_rule', 'X')).toBe('missing');
    expect(fn(s, 'promql_found', 'a', 'b')).toBe(false);
  });
});

describe('review of #107: fair matchers, stopped servers, strict times, costly replays', () => {
  it('promql_found: a matcher that picks nothing out of the instances does not count against the player', () => {
    for (const fair of ['sum by (instance) (rate(http_requests_total{instance=~"api-.+", code=~"5.."}[5m]))', 'sum by (instance) (rate(http_requests_total{instance!="", code=~"5.."}[5m]))']) {
      const s = session(OBS);
      run(s, q(fair));
      expect(fn(s, 'promql_found', 'instance', 'api-3:8080'), fair).toBe(true);
    }
    const s = session(OBS);
    run(s, q('sum by (instance) (rate(http_requests_total{instance=~"api-[23].*", code=~"5.."}[5m]))'));
    expect(fn(s, 'promql_found', 'instance', 'api-3:8080')).toBe(false);
  });
  it('a stopped metrics server evaluates no alerts, and a stop or restart forgets them', () => {
    const s = session(OBS);
    saveFile(s, RULES, RULE.replace('for: 5m', 'for: 0'));
    run(s, 'sudo systemctl reload prometheus');
    for (let i = 0; i < 5; i++) run(s, 'ls');
    expect(fn(s, 'alert_state', 'CheckoutErrors')).toBe('firing');
    run(s, 'sudo systemctl stop prometheus');
    expect(fn(s, 'alert_state', 'CheckoutErrors')).toBe('inactive');
    for (let i = 0; i < 3; i++) run(s, 'ls');
    expect(fn(s, 'alert_state', 'CheckoutErrors')).toBe('inactive');
    run(s, 'sudo systemctl start prometheus');
    expect(fn(s, 'alert_state', 'CheckoutErrors')).toBe('firing'); // for: 0 fires on the first evaluation after the start
  });
  it('times are unix seconds or strict RFC 3339 with a zone', () => {
    const s = session(OBS);
    expect(sh(s, `promtool query instant --time=2026-11-26T07:00:00Z localhost:9090 up`)).toBe('up{job="checkout"} => 1 @[1795676400.000]');
    expect(sh(s, `promtool query instant --time=2026-11-26T08:00:00+01:00 localhost:9090 up`)).toBe('up{job="checkout"} => 1 @[1795676400.000]');
    expect(sh(s, `promtool query instant --time=1795676400 localhost:9090 up`)).toBe('up{job="checkout"} => 1 @[1795676400.000]');
    expect(sh(s, `promtool query instant --time=2026-11-26T08:00:00 localhost:9090 up`)).toMatch(/^error parsing evaluation time/);
    expect(sh(s, `promtool query instant '--time=Nov 26 2026' localhost:9090 up`)).toMatch(/^error parsing evaluation time/);
    expect(sh(s, `promtool query instant localhost:9090 up extra`)).toBe('promtool: error: unexpected extra, try --help');
  });
  it('a range query too big to load is refused fast, by promtool and by the API', () => {
    const s = session(OBS);
    const t0 = performance.now();
    expect(sh(s, `promtool query range --start=-3h --step=1s localhost:9090 'avg_over_time(http_requests_total[1h])'`)).toBe('query error: execution: query processing would load too many samples into memory in query execution');
    expect(JSON.parse(sh(s, `curl -s 'localhost:9090/api/v1/query_range?query=avg_over_time(http_requests_total%5B1h%5D)&start=1795669200&end=1795680000&step=1'`))).toMatchObject({ status: 'error', errorType: 'execution' });
    expect(performance.now() - t0).toBeLessThan(5000);
  });
  it('a costly rule replays within bounds; for: 0 is a valid duration', () => {
    const t0 = performance.now();
    const o = OBS.observability!;
    expect(typeof replays(o, { expr: 'avg_over_time(http_requests_total{code="500"}[1d]) > 100', for: 0 }, 'normal')).toBe('boolean');
    expect(performance.now() - t0).toBeLessThan(8000);
    expect(checkRules('r.yml', 'groups:\n  - name: a\n    rules:\n      - alert: X\n        expr: up\n        for: 0\n').errors).toEqual([]);
  });
});
