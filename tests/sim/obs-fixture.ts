// A machine with metrics and logs for the observability tests (src/sim/obs): the data the four
// observatory quests need, in small. Not a test file itself (vitest runs *.test.ts).

import type { ScenarioSpec } from '../../src/content/types';

const req = (instance: string, code: string, rate: number) => ({ metric: 'http_requests_total', type: 'counter' as const, labels: { instance, code }, rate, wobble: 0.05 });

export const RULE = `groups:
  - name: checkout
    rules:
      - alert: CheckoutErrors
        expr: sum(rate(http_requests_total{service="checkout",code=~"5.."}[5m])) / sum(rate(http_requests_total{service="checkout"}[5m])) > 0.05
        for: 5m
        labels:
          severity: page
        annotations:
          summary: Checkout returns errors
`;

export const OBS: ScenarioSpec = {
  schema: 1,
  host: 'mon-01',
  user: 'dev',
  home: '/home/dev',
  motd: 'motd',
  mounts: [{ path: '/', device: '/dev/sda1', size: '20G', base_used: '5G' }],
  packages: { installed: ['curl'] },
  dirs: ['/etc/prometheus/rules'],
  files: {
    '/etc/checkout/checkout.env': 'PAYMENTS_HOST=payments.internl\n',
    '/srv/checkout/VERSION': '2.3.9\n',
    '/etc/prometheus/rules/base.yml': 'groups:\n  - name: base\n    rules:\n      - record: instance:errors:rate5m\n        expr: sum by (instance) (rate(http_requests_total{code=~"5.."}[5m]))\n',
  },
  services: {
    prometheus: { description: 'Monitoring system and time series database', state: 'active' },
    logs: { description: 'Log aggregation', state: 'active' },
    checkout: { description: 'Checkout', state: 'failed', restart: { succeeds_if: 'file_contains("/etc/checkout/checkout.env", "payments.internal")' } },
  },
  observability: {
    step: 60,
    metrics: {
      rules_dir: '/etc/prometheus/rules',
      series: [
        req('api-1:8080', '200', 50),
        req('api-2:8080', '200', 20),
        req('api-2:8080', '404', 6),
        req('api-2:8080', '429', 2),
        req('api-3:8080', '200', 15),
        req('api-3:8080', '500', 2),
        req('api-3:8080', '503', 1),
        { metric: 'http_requests_total', type: 'counter', labels: { service: 'checkout', code: '200' }, rate: 30 },
        { metric: 'http_requests_total', type: 'counter', labels: { service: 'checkout', code: '500' }, rate: 0.1 },
        { metric: 'http_request_duration_seconds', type: 'histogram', labels: { service: 'payments-db' }, rate: 20, buckets: [0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5], p50: 0.02, p99: 0.08, changes: [{ at: '-15m', p50: 0.6, p99: 1.9 }] },
        { metric: 'http_request_duration_seconds', type: 'histogram', labels: { service: 'checkout-api' }, rate: 40, buckets: [0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5], p50: 0.05, p99: 0.22, changes: [{ at: '-9m', p50: 0.4, p99: 1.6 }] },
        { metric: 'up', type: 'gauge', labels: { job: 'checkout' }, value: 1 },
      ],
    },
    logs: {
      service: 'logs',
      api_prefix: '/logs/api/v1',
      streams: [
        {
          labels: { app: 'checkout', env: 'prod' },
          lines: [
            { every: '20s', from: '-40m', text: 'level=warn msg="retrying payment call" attempt={n}' },
            { at: '-14m', text: 'level=error msg="lookup payments.internl: no such host"' },
          ],
        },
        { labels: { app: 'shop', env: 'prod' }, lines: [{ every: '1m', from: '-30m', text: '{"level":"info","msg":"served","status":200}' }] },
      ],
    },
    dashboard: {
      title: 'Checkout overview',
      panels: [
        { id: 'traffic', title: 'Requests per second', expr: 'sum(rate(http_requests_total[5m]))', unit: 'reqps' },
        { id: 'latency', title: 'p99 latency by service', expr: 'histogram_quantile(0.99, sum by (le, service) (rate(http_request_duration_seconds_bucket[5m])))', unit: 's', legend: 'service' },
      ],
    },
    incidents: [
      {
        id: 'canary',
        when: 'alert_rule("CheckoutErrors") == "loaded"',
        after: 2,
        effects: [{ metric: 'http_requests_total', labels: { service: 'checkout', code: '500' }, rate: 6 }],
        logs: [{ labels: { app: 'checkout', env: 'prod' }, every: '30s', text: 'level=error msg="payment provider returned 502" version=2.4.0-canary' }],
        files: { '/srv/checkout/VERSION': '2.4.0-canary\n' },
        until: 'file_contains("/srv/checkout/VERSION", "2.3.9")',
        say: 'event.canary',
      },
    ],
    replay: {
      incident: { duration: '30m', effects: [{ metric: 'http_requests_total', labels: { service: 'checkout', code: '500' }, rate: 6, from: '10m', to: '25m' }] },
      normal: { duration: '24h', effects: [{ metric: 'http_requests_total', labels: { service: 'checkout', code: '500' }, rate: 6, from: '3h', to: '3h2m' }] },
    },
  },
  objectives: [{ id: 'found', text: 'obj', done_when: 'promql_found("instance", "api-3:8080")' }],
};
