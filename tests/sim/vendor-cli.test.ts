// The observability vendors' command-line tools as the observatory teaches them (src/sim/shell/gcx.ts,
// amtool.ts, observe.ts, src/sim/obs/unittest.ts): gcx and the tool it replaced, amtool, promtool's
// test rules and help, logcli's series and help. Per command: the parse, the flags, the output and
// the errors a wrong flag or a wrong query gets. The fixture's names are neutral (example.app,
// oldctl, logstore): the product names come from content, never from code.

import { describe, expect, it } from 'vitest';
import type { ScenarioSpec } from '../../src/content/types';
import { scenarioEnv } from '../../src/sim/facts';
import { expandValues } from '../../src/sim/obs/unittest';
import { run, saveFile, type Session } from '../../src/sim/session';
import { parseMatchers } from '../../src/sim/shell/amtool';
import { session, sh } from '../helpers';
import { OBS, RULE } from './obs-fixture';

const SPEC: ScenarioSpec = {
  ...OBS,
  services: { ...OBS.services, alertmanager: { description: 'Alert manager', state: 'active' } },
  files: {
    ...OBS.files,
    '/etc/amtool/config.yml': 'alertmanager.url: localhost:9093\nauthor: dev\n',
    '/etc/alertmanager/alertmanager.yml': 'route:\n  receiver: mail\n  routes:\n    - matchers: [\'severity="page"\']\n      receiver: pager\nreceivers:\n  - name: mail\n  - name: pager\n',
  },
  observability: {
    ...OBS.observability!,
    cli: {
      api_group: 'example.app',
      legacy: 'oldctl',
      context: 'lab',
      datasources: [
        { uid: 'prom', name: 'Metrics', type: 'prometheus', serves: 'metrics' },
        { uid: 'logs', name: 'Logs', type: 'logstore', serves: 'logs' },
      ],
    },
    alertmanager: { service: 'alertmanager' },
    logs: { ...OBS.observability!.logs!, addr_env: 'LOGS_ADDR' },
  },
};
const facts = (s: Session) => scenarioEnv({ state: () => s.state, initial: s.initial, spec: s.spec, hintBoost: 0 });
const fn = (s: Session, name: string, ...args: string[]) => facts(s).funcs[name]!(...args);
const LATENCY = 'histogram_quantile(0.99, sum by (le, service) (rate(http_request_duration_seconds_bucket[5m])))';
const RULES = '/etc/prometheus/rules/checkout.yml';

describe('gcx: the tree, help and the errors of a Go CLI', () => {
  it('lists its commands, and -h on every level', () => {
    const s = session(SPEC);
    const root = sh(s, 'gcx');
    for (const c of ['alert', 'config', 'dashboards', 'datasources', 'resources', 'version']) expect(root).toMatch(new RegExp(`^  ${c} `, 'm'));
    expect(sh(s, 'gcx datasources prometheus query --help')).toMatch(/Usage:\n {2}gcx datasources prometheus query \[EXPR\] \[flags\]/);
    expect(sh(s, 'gcx datasources -h')).toMatch(/^ {2}logstore /m);
    // help is our own words: no line of the real reference
    expect(sh(s, 'gcx --help')).not.toMatch(/Kubernetes-compatible/);
  });
  it('refuses an unknown flag, shorthand, command, a missing value and a bad output format', () => {
    const s = session(SPEC);
    let r = run(s, 'gcx datasources prometheus query up --bogus');
    expect(r.exit).toBe(1);
    expect(r.out).toEqual(['Error: unknown flag: --bogus', "Run 'gcx datasources prometheus query --help' for usage."]);
    expect(sh(s, 'gcx dashboards list -x')).toMatch(/^Error: unknown shorthand flag: 'x' in -x/);
    expect(sh(s, 'gcx dashbords list')).toMatch(/^Error: unknown command "dashbords" for "gcx"/);
    expect(sh(s, 'gcx datasources prometheus query up --since')).toMatch(/flag needs an argument: --since/);
    r = run(s, 'gcx datasources prometheus query up -o pie');
    expect(r.exit).toBe(1);
    expect(r.out[0]).toMatch(/unknown output format "pie"/);
    expect(sh(s, 'gcx datasources prometheus query up --since 1h --from now-2h')).toMatch(/mutually exclusive/);
    expect(sh(s, 'gcx datasources prometheus query up --time now --since 1h')).toMatch(/--time cannot be combined/);
  });
  it('is there only where the scenario has a dashboards server', () => {
    const { cli: _c, ...noCli } = SPEC.observability!;
    const s = session({ ...SPEC, observability: noCli });
    expect(run(s, 'gcx').exit).toBe(127);
    expect(run(s, 'oldctl').exit).toBe(127);
    expect(sh(session(SPEC), 'which gcx oldctl')).toMatch(/gcx\n.*oldctl/);
  });
});

describe('gcx datasources: PromQL and LogQL through the dashboards server', () => {
  it('lists and gets the data sources', () => {
    const s = session(SPEC);
    expect(sh(s, 'gcx datasources list')).toMatch(/^UID +NAME +TYPE +URL\nprom +Metrics +prometheus +localhost:9090\nlogs +Logs +logstore +localhost:3100$/);
    expect(sh(s, 'gcx datasources list -t logstore')).not.toMatch(/prom /);
    expect(sh(s, 'gcx datasources get prom')).toMatch(/Type: +prometheus/);
    expect(sh(s, 'gcx datasources get nope')).toMatch(/not found/);
  });
  it('an instant query counts as a query the player ran (promql_found), as promtool does', () => {
    const s = session(SPEC);
    const out = sh(s, `gcx datasources prometheus query 'sum by (instance) (rate(http_requests_total{code=~"5.."}[5m]))'`);
    expect(out).toMatch(/^SERIES +VALUE\n\{instance="api-3:8080"\} +2\.9\d*$/m);
    expect(fn(s, 'promql_found', 'instance', 'api-3:8080')).toBe(true);
    expect(JSON.parse(sh(s, "gcx datasources prometheus query 'up' -o json"))).toMatchObject({ status: 'success', data: { resultType: 'vector' } });
    expect(sh(s, "gcx datasources prometheus query --expr 'up' -o csv")).toBe('series,value\n"up{job=""checkout""}",1');
  });
  it('a range query draws a graph, and running a panel query over a range is opening that panel', () => {
    const s = session(SPEC);
    expect(fn(s, 'dashboard_viewed', 'latency')).toBe(false);
    // an instant query of the same expression is not the panel: a panel is a range
    run(s, `gcx datasources prometheus query '${LATENCY}'`);
    expect(fn(s, 'dashboard_viewed', 'latency')).toBe(false);
    const g = sh(s, `gcx datasources prometheus query '${LATENCY}' --since 30m -o graph`);
    expect(g).toMatch(/^\{service="checkout-api"\} +[▁▂▃▄▅▆▇█ ]+ +\d/m);
    expect(g).toMatch(/-30m .* now$/m);
    expect(fn(s, 'dashboard_viewed', 'latency')).toBe(true);
    // the same query written differently (spacing, parentheses) is the same panel; promtool's range too
    const t = session(SPEC);
    run(t, `promtool query range localhost:9090 '(${LATENCY.replace(/, /g, ',').replace('(0.99,', '( 0.99 ,')})'`);
    expect(fn(t, 'dashboard_viewed', 'latency')).toBe(true);
    expect(sh(s, `gcx datasources prometheus query '${LATENCY}' --since 30m -o wide`)).toMatch(/ROSE AT/);
  });
  it('a wrong query, a wrong data source and a server that is down get the errors a user sees', () => {
    const s = session(SPEC);
    expect(sh(s, "gcx datasources prometheus query 'rate(http_requests_total)'")).toMatch(/^Error: query failed: .*expected type range vector/);
    expect(sh(s, 'gcx datasources prometheus query')).toMatch(/a query expression is required/);
    expect(sh(s, "gcx datasources prometheus query -d nope 'up'")).toMatch(/data source "nope" not found/);
    expect(sh(s, "gcx datasources prometheus query -d logs 'up'")).toMatch(/is of type logstore, not prometheus/);
    run(s, 'sudo systemctl stop prometheus');
    expect(sh(s, "gcx datasources prometheus query 'up'")).toMatch(/connect: connection refused/);
  });
  it('LogQL: a query finds the line (logql_found), hits its limit of 50, raw and labels', () => {
    const s = session(SPEC);
    const few = run(s, `gcx datasources logstore query '{app="checkout"}' --limit 10`);
    expect(few.out.at(-1)).toMatch(/newest 10 lines/);
    expect(fn(s, 'logql_found', 'no such host')).toBe(false);
    expect(sh(s, `gcx datasources logstore query '{app="checkout"}' --since 2h`)).toMatch(/newest 50 lines/);
    expect(sh(s, `gcx datasources logstore query '{app="checkout"} |= "no such host"' -o raw`)).toBe('level=error msg="lookup payments.internl: no such host"');
    expect(fn(s, 'logql_found', 'no such host')).toBe(true);
    expect(sh(s, 'gcx datasources logstore labels')).toBe('LABEL\napp\nenv');
    expect(sh(s, 'gcx datasources logstore labels -l app')).toBe('VALUE\ncheckout\nshop');
    expect(sh(s, `gcx datasources logstore query '{app="checkout"' `)).toMatch(/^Error: query failed: /);
    expect(sh(s, `gcx datasources logstore query '{app="x"}' --limit ten`)).toMatch(/invalid argument "ten" for "--limit"/);
  });
});

describe('gcx dashboards and resources: dashboards as code', () => {
  it('lists and gets the dashboard, its panels and their queries in YAML (no folded lines)', () => {
    const s = session(SPEC);
    expect(sh(s, 'gcx dashboards list')).toMatch(/checkout-overview +Checkout overview +2/);
    const y = sh(s, 'gcx dashboards get checkout-overview -o yaml');
    expect(y).toMatch(/^apiVersion: dashboard\.example\.app\/v1$/m);
    expect(y).toContain(`expr: ${LATENCY}`);
    expect(sh(s, 'gcx dashboards get nope')).toMatch(/not found/);
    expect(sh(s, 'gcx resources get dashboards')).toMatch(/^KIND +NAME +NAMESPACE\nDashboard +checkout-overview +default$/);
    expect(sh(s, 'gcx resources get dashboards.v1.dashboard.example.app/checkout-overview -o json')).toMatch(/"kind": "Dashboard"/);
    expect(sh(s, 'gcx resources get widgets')).toMatch(/doesn't have a resource type "widgets"/);
  });
  it('pull, edit, validate, push: the dashboard command shows the pushed dashboard', () => {
    const s = session(SPEC);
    const pulled = run(s, 'gcx resources pull dashboards');
    expect(pulled.out[0]).toBe('1 resource pulled, 0 errors');
    const file = '/home/dev/resources/dashboards.v1.dashboard.example.app/checkout-overview.json';
    const text = (s.state.fs[file] as { content: string }).content;
    expect(JSON.parse(text).spec.panels).toHaveLength(2);
    expect(sh(s, 'gcx resources validate')).toMatch(/checkout-overview\.json: valid/);
    // a broken query is refused with PromQL's error, and nothing changes
    saveFile(s, file, text.replace('sum(rate(http_requests_total[5m]))', 'sum(rate(http_requests_total))'));
    const bad = run(s, 'gcx resources push');
    expect(bad.exit).toBe(4);
    expect(bad.out.join('\n')).toMatch(/spec\.panels\[0\]\.targets\[0\]\.expr: .*range vector/);
    // a new title and a new panel go through, and the dashboard (the browser stand-in) shows them
    const doc = JSON.parse(text);
    doc.spec.title = 'Checkout overview';
    doc.spec.panels.push({ id: 3, type: 'timeseries', title: '5xx ratio', fieldConfig: { defaults: { unit: 'percentunit' } }, targets: [{ refId: 'A', expr: 'sum(rate(http_requests_total{code=~"5.."}[5m])) / sum(rate(http_requests_total[5m]))' }] });
    saveFile(s, file, JSON.stringify(doc, null, 2));
    expect(sh(s, 'gcx resources push --dry-run')).toMatch(/\(dry run\) .*updated\n1 resource would be pushed, 0 errors/);
    expect(sh(s, 'dashboard')).not.toMatch(/5xx ratio/);
    expect(sh(s, 'gcx resources push -p ./resources')).toMatch(/updated\n1 resource pushed, 0 errors/);
    expect(sh(s, 'dashboard')).toMatch(/\[3\] 5xx-ratio +5xx ratio \(percent\)/);
    expect(sh(s, 'gcx dashboards get checkout-overview')).toMatch(/checkout-overview +Checkout overview +3 +2/);
    // pushing the same again changes nothing
    expect(sh(s, 'gcx resources push')).toMatch(/unchanged/);
  });
  it('the tool it replaced answers config and resources under its own name, and nothing else', () => {
    const s = session(SPEC);
    expect(sh(s, 'oldctl resources get dashboards')).toMatch(/checkout-overview/);
    expect(sh(s, 'oldctl config current-context')).toBe('lab');
    expect(sh(s, 'oldctl --help')).toMatch(/gcx is its successor/);
    expect(sh(s, 'oldctl datasources list')).toMatch(/^Error: unknown command "datasources" for "oldctl"/);
    // ran("gcx resources") counts it, as terraform counts for tofu
    run(s, 'oldctl resources pull');
    expect(s.state.ran).toContain('gcx resources');
  });
  it('config: view (the token hidden), contexts, use-context, a wrong --context', () => {
    const s = session(SPEC);
    const v = sh(s, 'gcx config view');
    expect(v).toMatch(/current-context: lab/);
    expect(v).toMatch(/token: "\*\*REDACTED\*\*"/);
    expect(v).toMatch(/^ {4}example:$/m);
    expect(sh(s, 'gcx config list-contexts')).toMatch(/\* +lab +localhost:3000/);
    expect(sh(s, 'gcx config use-context lab')).toBe('Switched to context "lab".');
    expect(sh(s, 'gcx config use-context prod')).toMatch(/context "prod" not found/);
    expect(sh(s, 'gcx --context prod dashboards list')).toMatch(/context "prod" not found/);
    expect(sh(s, 'gcx version')).toMatch(/^gcx v1\.\d+\.\d+ /);
  });
});

describe('gcx alert instances and amtool: the page, as the tools show it', () => {
  const load = (s: Session) => {
    saveFile(s, RULES, RULE);
    run(s, 'curl -X POST localhost:9090/-/reload');
    for (let i = 0; i < 12; i++) run(s, 'true');
  };
  it('the data source rules with --datasource; the server-managed ones have none', () => {
    const s = session(SPEC);
    expect(sh(s, 'gcx alert instances list')).toBe('No alert instances found.');
    expect(sh(s, 'gcx alert instances list --datasource prom')).toBe('No alert instances found.');
    load(s);
    expect(sh(s, 'gcx alert instances list --datasource prom')).toMatch(/^NAME +STATE +ACTIVE FOR\nCheckoutErrors +firing +\d+m$/);
    expect(sh(s, 'gcx alert instances list --datasource prom --state pending')).toBe('No alert instances found.');
    expect(sh(s, 'gcx alert instances list --datasource prom --state broken')).toMatch(/unknown value for --state/);
  });
  it('amtool alert query shows the firing alert with its summary; a silence hides it until -s', () => {
    const s = session(SPEC);
    expect(sh(s, 'amtool alert query')).toBe('Alertname  Starts At  Summary  State');
    load(s);
    expect(sh(s, 'amtool alert query')).toMatch(/^CheckoutErrors +\d{4}-\d\d-\d\d \d\d:\d\d:\d\d UTC +Checkout returns errors +active$/m);
    expect(sh(s, 'amtool alert query alertname=Other')).toBe('Alertname  Starts At  Summary  State');
    expect(sh(s, 'amtool alert query -o extended')).toMatch(/severity="page"/);
    expect(sh(s, 'amtool silence add alertname=CheckoutErrors')).toBe('amtool: error: comment required by config');
    const id = sh(s, "amtool silence add -c 'known: the canary' -d 30m alertname=CheckoutErrors");
    expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-a[0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(sh(s, 'amtool alert query')).not.toMatch(/CheckoutErrors/);
    expect(sh(s, 'amtool alert query -s')).toMatch(/CheckoutErrors .* suppressed/);
    expect(sh(s, 'amtool silence query -q')).toBe(id);
    expect(sh(s, 'amtool silence query')).toMatch(/alertname="CheckoutErrors" .* dev +known: the canary/);
    expect(run(s, `amtool silence expire ${id}`).exit).toBe(0);
    expect(sh(s, 'amtool silence query -q')).toBe('');
    expect(sh(s, 'amtool alert query')).toMatch(/CheckoutErrors .* active/);
  });
  it('the url from the flag or the config file; the errors of a missing url, a wrong one, a stopped server', () => {
    const s = session({ ...SPEC, files: { ...SPEC.files, '/etc/amtool/config.yml': '' } });
    expect(sh(s, 'amtool alert query')).toBe('amtool: error: required flag --alertmanager.url not provided');
    expect(sh(s, 'amtool --alertmanager.url=http://localhost:9093 alert query')).toMatch(/^Alertname/);
    expect(sh(s, 'amtool --alertmanager.url=http://localhost:9094 alert query')).toMatch(/dial tcp 127\.0\.0\.1:9094: connect: connection refused/);
    expect(sh(s, 'amtool --alertmanager.url=http://am.example alert query')).toMatch(/lookup am\.example: no such host/);
    const t = session(SPEC);
    run(t, 'sudo systemctl stop alertmanager');
    expect(sh(t, 'amtool alert query')).toMatch(/connection refused/);
  });
  it('flags, matchers, help, check-config and the routing tree', () => {
    const s = session(SPEC);
    expect(sh(s, 'amtool alert query --bogus')).toBe("amtool: error: unknown long flag '--bogus'");
    expect(sh(s, 'amtool silence add -c x')).toBe('amtool: error: no matchers specified');
    expect(sh(s, 'amtool nope')).toMatch(/expected command but got "nope"/);
    expect(sh(s, 'amtool --help')).toMatch(/^usage: amtool \[<flags>\] <command>/);
    expect(sh(s, 'amtool silence add --help')).toMatch(/--comment=VALUE/);
    expect(sh(s, 'amtool check-config /etc/alertmanager/alertmanager.yml')).toMatch(/SUCCESS\nFound:\n - route\n - 0 inhibit rules\n - 2 receivers/);
    saveFile(s, '/tmp/bad.yml', 'route:\n  receiver: nobody\nreceivers:\n  - name: mail\n');
    const bad = run(s, 'amtool check-config /tmp/bad.yml');
    expect(bad.exit).toBe(1);
    expect(bad.out.join('\n')).toMatch(/FAILED: undefined receiver "nobody" used in route/);
    expect(sh(s, 'amtool config routes')).toMatch(/default-route +receiver: mail\n.*\{severity="page"\} +receiver: pager/);
    expect(parseMatchers(['Foo', 'severity=~"pa.*"'])).toEqual([['alertname', '=', 'Foo'], ['severity', '=~', 'pa.*']]);
    expect(parseMatchers(['{a="1", b!="2"}'])).toEqual([['a', '=', '1'], ['b', '!=', '2']]);
    expect(parseMatchers(['a=1', '=x'])).toMatch(/bad matcher format/);
  });
});

describe('promtool test rules: unit tests for rules', () => {
  const TEST = (exp: string, evalTime = '25m') => `rule_files:\n  - ${RULES}\nevaluation_interval: 1m\ntests:\n  - name: incident\n    interval: 1m\n    input_series:\n      - series: 'http_requests_total{service="checkout", code="200"}'\n        values: '0+1800x40'\n      - series: 'http_requests_total{service="checkout", code="500"}'\n        values: '0+6x10 420+360x14 5466+6x15'\n    alert_rule_test:\n      - eval_time: ${evalTime}\n        alertname: CheckoutErrors\n        exp_alerts:${exp}\n`;
  const PAGE = '\n          - exp_labels: {severity: page}\n            exp_annotations: {summary: Checkout returns errors}';
  it('the series notation', () => {
    expect(expandValues('1+2x3')).toEqual([1, 3, 5, 7]);
    expect(expandValues('10-1x2 _ stale')).toEqual([10, 9, 8, null, 'stale']);
    expect(expandValues('5x2 _x2 -1')).toEqual([5, 5, 5, null, null, -1]);
    expect(expandValues('1e3 Inf')).toEqual([1000, Infinity]);
    expect(expandValues('1+x2')).toBe('invalid value "1+x2"');
  });
  it('passes when the alert fires as expected, with labels and annotations', () => {
    const s = session(SPEC);
    saveFile(s, RULES, RULE);
    saveFile(s, '/home/dev/t.yml', TEST(PAGE));
    const r = run(s, 'promtool test rules t.yml');
    expect(r.out).toEqual(['Processing test file: t.yml', '  SUCCESS', '']);
    expect(r.exit).toBe(0);
    expect(s.state.ran).toContain('promtool test');
  });
  it("fails in promtool's words: what it expected, what it got", () => {
    const s = session(SPEC);
    saveFile(s, RULES, RULE);
    // before the incident nothing fires, but the test expects a page
    saveFile(s, '/home/dev/t.yml', TEST(PAGE, '9m'));
    const r = run(s, 'promtool test rules t.yml');
    expect(r.exit).toBe(1);
    expect(r.out.join('\n')).toBe(['Processing test file: t.yml', '  FAILED:', '    name: incident,', '    alertname: CheckoutErrors, time: 9m, ', '        exp:[', '            0:', '              Labels:{alertname="CheckoutErrors", severity="page"}', '              Annotations:{summary="Checkout returns errors"}', '            ], ', '        got:[]', '', ''].join('\n'));
    // annotations are compared exactly, as promtool compares them
    saveFile(s, '/home/dev/t.yml', TEST('\n          - exp_labels: {severity: page}'));
    expect(sh(s, 'promtool test rules t.yml')).toMatch(/exp:\[[\s\S]*Annotations:\{\}[\s\S]*got:\[[\s\S]*summary="Checkout returns errors"/);
  });
  it('the rule file, a broken rule file, a broken series, recording rules and promql_expr_test', () => {
    const s = session(SPEC);
    saveFile(s, '/home/dev/t.yml', TEST(PAGE));
    // the fixture has a base.yml but not this file
    expect(sh(s, 'promtool test rules t.yml')).toMatch(/FAILED:\n {2}open \/etc\/prometheus\/rules\/checkout\.yml: no such file or directory/);
    saveFile(s, RULES, RULE.replace('> 0.05', '> > 0.05'));
    expect(sh(s, 'promtool test rules t.yml')).toMatch(/could not parse expression/);
    saveFile(s, RULES, 'groups:\n  - name: rec\n    rules:\n      - record: job:errors:ratio\n        expr: sum(rate(http_requests_total{code="500"}[5m])) / sum(rate(http_requests_total[5m]))\n');
    saveFile(s, '/home/dev/e.yml', `rule_files: [${RULES}]\ntests:\n  - input_series:\n      - {series: 'http_requests_total{code="200"}', values: '0+90x10'}\n      - {series: 'http_requests_total{code="500"}', values: '0+10x10'}\n    promql_expr_test:\n      - expr: job:errors:ratio\n        eval_time: 10m\n        exp_samples:\n          - labels: 'job:errors:ratio'\n            value: 0.1\n`);
    expect(sh(s, 'promtool test rules e.yml')).toMatch(/SUCCESS/);
    saveFile(s, '/home/dev/e.yml', `rule_files: [${RULES}]\ntests:\n  - input_series:\n      - {series: 'http_requests_total{code=~"200"}', values: '1'}\n`);
    expect(sh(s, 'promtool test rules e.yml')).toMatch(/could not parse series/);
    expect(sh(s, 'promtool test rules')).toBe("promtool: error: required argument 'test-rule-file' not provided, try --help");
    expect(sh(s, 'promtool test rules nope.yml')).toMatch(/open nope\.yml: no such file or directory/);
  });
});

describe('promtool and logcli: help, flags, series', () => {
  it("promtool's help per command, and kingpin's errors", () => {
    const s = session(SPEC);
    expect(sh(s, 'promtool --help')).toMatch(/^usage: promtool \[<flags>\] <command>[\s\S]*test rules \[<flags>\] <test-rule-file>\.\.\./);
    expect(sh(s, 'promtool query instant --help')).toMatch(/^usage: promtool query instant \[<flags>\] <server> <expr>/);
    expect(sh(s, 'promtool help test rules')).toMatch(/series notation/);
    expect(sh(s, "promtool query instant localhost:9090 up --tim=now")).toBe("promtool: error: unknown long flag '--tim', try --help");
    expect(sh(s, 'promtool --version')).toMatch(/^promtool, version 3\./);
  });
  it('logcli series lists the streams, --analyze-labels sums them up; help; LOKI_ADDR', () => {
    const s = session(SPEC);
    expect(sh(s, `logcli series '{env="prod"}'`)).toBe('{app="checkout", env="prod"}\n{app="shop", env="prod"}');
    expect(sh(s, `logcli series --analyze-labels '{app="checkout"}'`)).toMatch(/^Total Streams: +1\nUnique Labels: +2\n\nLabel Name +Unique Values +Found In Streams\napp +1 +1\nenv +1 +1$/);
    expect(sh(s, `logcli series '{env="prod"} |= "x"'`)).toMatch(/only stream selectors/);
    expect(sh(s, 'logcli series')).toMatch(/required argument 'matcher'/);
    expect(sh(s, 'logcli --help')).toMatch(/^usage: logcli \[<flags>\] <command>/);
    expect(sh(s, 'logcli help query')).toMatch(/^usage: logcli query/);
    expect(sh(s, `logcli query --bogus '{app="shop"}'`)).toBe("logcli: error: unknown long flag '--bogus', try --help");
    expect(sh(s, 'logcli --help')).toMatch(/also: the LOGS_ADDR environment variable/);
    run(s, 'export LOGS_ADDR=localhost:3999');
    expect(sh(s, `logcli query '{app="shop"}'`)).toMatch(/127\.0\.0\.1:3999: connect: connection refused/);
  });
});

describe('after review: the details a person who knows these tools would try', () => {
  it('gcx: --version and version, help <command>, stacked -vh, -o choices, data source get -o yaml', () => {
    const s = session(SPEC);
    expect(sh(s, 'gcx --version')).toMatch(/^gcx v1\./);
    expect(sh(s, 'oldctl --version')).toMatch(/^oldctl v0\./);
    expect(sh(s, 'oldctl version')).toMatch(/unknown command "version" for "oldctl"/);
    expect(sh(s, 'gcx help dashboards get')).toMatch(/Usage:\n {2}gcx dashboards get <name> \[flags\]/);
    expect(sh(s, 'gcx help nope')).toMatch(/^Unknown help topic/);
    expect(sh(s, 'gcx dashboards list -vh')).toMatch(/Usage:/);
    expect(sh(s, 'gcx datasources list -o bogus')).toMatch(/unknown output format "bogus"/);
    expect(JSON.parse(sh(s, 'gcx datasources list -o json'))[0]).toMatchObject({ uid: 'prom', type: 'prometheus' });
    expect(sh(s, 'gcx datasources get prom -o yaml')).toMatch(/^uid: prom\nname: Metrics/);
    expect(sh(s, 'gcx datasources get')).toMatch(/accepts 1 arg\(s\), received 0/);
    expect(sh(s, 'gcx alert instances list -o json')).toBe('[]');
    expect(sh(s, 'gcx alert instances list --datasource prom --state broken')).toMatch(/unknown value for --state "broken"/);
  });
  it('gcx: a graph of nothing but NaN says no data; a matrix in JSON carries unix times', () => {
    const s = session(SPEC);
    expect(sh(s, "gcx datasources prometheus query 'up / 0 * 0 / 0' --since 10m -o graph")).toBe('No data.');
    const j = JSON.parse(sh(s, "gcx datasources prometheus query 'up[5m]' -o json"));
    expect(j.data.resultType).toBe('matrix');
    expect(j.data.result[0].values[0][0]).toBeGreaterThan(1_000_000_000);
  });
  it('pull and push with no edits changes nothing, and the panels keep their ids', () => {
    const s = session(SPEC);
    run(s, 'gcx resources pull');
    expect(sh(s, 'gcx resources push')).toMatch(/unchanged\n1 resource pushed, 0 errors/);
    expect(sh(s, 'dashboard panel latency')).toMatch(/p99 latency by service/);
  });
  it('gcx and logcli: --to ends a log window; logcli -o is checked; series {} is every stream', () => {
    const s = session(SPEC);
    const at = (min: number) => new Date((Math.floor(s.state.clock.now / 1000) + min * 60) * 1000).toISOString().replace(/\.\d+Z$/, 'Z');
    // the error line is at -14m: a window that ends at -20m does not reach it
    expect(sh(s, `logcli query --from=${at(-40)} --to=${at(-20)} '{app="checkout"} |= "no such host"'`)).toBe('');
    expect(sh(s, `logcli query --from=${at(-40)} --to=${at(-10)} '{app="checkout"} |= "no such host"'`)).toMatch(/no such host/);
    expect(sh(s, `gcx datasources logstore query '{app="checkout"} |= "no such host"' --from ${at(-40)} --to ${at(-20)}`)).toBe('No logs.');
    expect(sh(s, `logcli query -o json '{app="shop"}'`)).toMatch(/must be one of default,raw,jsonl/);
    expect(sh(s, `logcli series '{}'`)).toBe('{app="checkout", env="prod"}\n{app="shop", env="prod"}');
    expect(sh(s, `logcli series '{app="shop"}' '{app="x"}'`)).toMatch(/unexpected \{app="x"\}/);
  });
  it('amtool: -s alone shows the silenced only, -as both; regex matchers on silences; --receiver; config routes', () => {
    const s = session(SPEC);
    saveFile(s, RULES, RULE);
    run(s, 'curl -X POST localhost:9090/-/reload');
    for (let i = 0; i < 12; i++) run(s, 'true');
    expect(sh(s, 'amtool alert query -s')).toBe('Alertname  Starts At  Summary  State');
    run(s, "amtool silence add -c 'canary' alertname=CheckoutErrors");
    expect(sh(s, 'amtool alert query -s')).toMatch(/CheckoutErrors .* suppressed/);
    expect(sh(s, 'amtool alert query -as')).toMatch(/CheckoutErrors .* suppressed/);
    expect(sh(s, 'amtool silence query -q alertname=~"Nope"')).toBe('');
    expect(sh(s, 'amtool silence query -q alertname=~"Checkout.*"')).toMatch(/^[0-9a-f-]{36}$/);
    expect(sh(s, 'amtool alert query -s -r pager')).toMatch(/CheckoutErrors/);
    expect(sh(s, 'amtool alert query -s -r mail')).not.toMatch(/CheckoutErrors/);
    expect(sh(s, 'amtool config routes --config.file=/etc/alertmanager/alertmanager.yml')).toMatch(/^Routing tree:/);
    expect(sh(s, 'amtool config show')).toMatch(/not simulated/);
    expect(sh(s, 'amtool config routes test severity=page')).toMatch(/not simulated/);
    expect(sh(s, 'amtool alert query --no-bogus')).toBe("amtool: error: unknown long flag '--no-bogus'");
    saveFile(s, '/tmp/null.yml', 'route:\n  receiver: mail\n  routes:\n    -\nreceivers:\n  - name: mail\n');
    expect(sh(s, 'amtool check-config /tmp/null.yml')).toMatch(/FAILED: invalid route/);
  });
  it('promtool test rules: a huge repeat is refused before it is built; {} labels, Inf, ../ paths, fuzzy_compare', () => {
    expect(expandValues('0+1x999999999')).toMatch(/too many samples/);
    expect(expandValues('_x999999999')).toMatch(/too many samples/);
    expect(expandValues('0+1e3x2')).toEqual([0, 1000, 2000]);
    const s = session(SPEC);
    saveFile(s, RULES, 'groups:\n  - name: g\n    rules:\n      - record: ratio\n        expr: sum(rate(http_requests_total{code="500"}[5m])) / sum(rate(http_requests_total[5m]))\n');
    saveFile(s, '/etc/prometheus/tests/t.yml', `rule_files: [../rules/checkout.yml]\nfuzzy_compare: true\ntests:\n  - input_series:\n      - {series: 'http_requests_total{code="200"}', values: '0+90x10'}\n      - {series: 'http_requests_total{code="500"}', values: '0+10x10'}\n    promql_expr_test:\n      - {expr: 'sum(rate(http_requests_total{code="500"}[5m])) / sum(rate(http_requests_total[5m]))', eval_time: 10m, exp_samples: [{labels: '{}', value: 0.1}]}\n      - {expr: 'vector(1) / 0', eval_time: 1m, exp_samples: [{labels: '{}', value: +Inf}]}\n`);
    expect(sh(s, 'promtool test rules /etc/prometheus/tests/t.yml')).toMatch(/SUCCESS/);
    saveFile(s, '/etc/prometheus/tests/t.yml', `rule_files: [../rules/checkout.yml]\ntests:\n  - promql_expr_test:\n      - {expr: 'vector(1)', eval_time: soon, exp_samples: []}\n`);
    expect(sh(s, 'promtool test rules /etc/prometheus/tests/t.yml')).toMatch(/not a valid duration string: "soon"/);
  });
  it('completion offers a tool\'s subcommands only where the tool is', async () => {
    const { complete } = await import('../../src/terminal/complete');
    const { content } = await import('../helpers');
    const { cli: _c, ...noCli } = SPEC.observability!;
    const without = session({ ...SPEC, observability: noCli });
    const withIt = session(SPEC);
    const opts = (x: Session) => complete(x.state, 'gcx ', 4, content().packages).options;
    expect(opts(withIt)).toEqual(expect.arrayContaining(['dashboards', 'datasources']));
    expect(opts(without)).not.toContain('dashboards');
  });
});
