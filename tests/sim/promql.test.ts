// The PromQL subset (src/sim/obs/promql.ts) over the observability fixture's series: what parses,
// what the real tool refuses (with its wording), and the answers promql_found relies on: for the
// 5xx question every fair query puts api-3 on top, and the decoys put someone else there.

import { describe, expect, it } from 'vitest';
import { bucketQuantile, fmtLabels, fmtValue, parse, parseDuration, query, topOf, type Value } from '../../src/sim/obs/promql';
import { seriesSource } from '../../src/sim/obs/series';
import { OBS } from './obs-fixture';

const src = seriesSource(OBS.observability!);
const at = (expr: string, t = 0): Value => query(expr, src, t);
const top = (expr: string, label = 'instance'): string | undefined => topOf(at(expr))?.labels[label];
const vector = (expr: string, t = 0) => {
  const v = at(expr, t);
  if (v.type !== 'vector') throw new Error(`not a vector: ${v.type}`);
  return v.samples;
};
const refused = (expr: string): string => {
  try {
    parse(expr);
  } catch (e) {
    return (e as Error).message;
  }
  return '';
};

describe('PromQL: the 5xx question has one answer, whatever the query looks like', () => {
  it('every fair query puts api-3 on top', () => {
    for (const q of [
      'sum by (instance) (rate(http_requests_total{code=~"5.."}[5m]))',
      'sum(rate(http_requests_total{code=~"5.."}[5m])) by (instance)',
      'sum by (instance) (rate(http_requests_total{code=~"5.*"}[5m]))',
      'sum by (instance) (rate(http_requests_total{code=~"500|503"}[1m]))',
      'rate(http_requests_total{code="500"}[5m])',
      'topk(1, sum by (instance) (rate(http_requests_total{code=~"5.."}[5m])))',
      'sum by (instance) (increase(http_requests_total{code=~"5.."}[10m]))',
      'sum by (instance) (irate(http_requests_total{code=~"5.."}[5m]))',
      'sum by (instance) (rate(http_requests_total{code=~"5..", instance=~"api-.*"}[5m])) / sum by (instance) (rate(http_requests_total{instance=~"api-.*"}[5m]))',
      'sort_desc(sum without (code) (rate(http_requests_total{code!~"[1-4].."}[5m])))',
    ]) expect(top(q), q).toBe('api-3:8080');
  });
  it('the decoys answer with another instance: all traffic, or everything that is not 2xx', () => {
    expect(top('sum by (instance) (rate(http_requests_total[5m]))')).toBe('api-1:8080');
    expect(top('sum by (instance) (rate(http_requests_total{code!~"2.."}[5m]))')).toBe('api-2:8080');
    expect(top('sum by (instance) (rate(http_requests_total{code=~"4.."}[5m]))')).toBe('api-2:8080');
    // no by (instance): the sum folds the instances together, so there is no instance to name
    expect(top('sum(rate(http_requests_total{code=~"5.."}[5m]))')).toBeUndefined();
  });
});

describe('PromQL: selectors, functions and operators', () => {
  it('matchers: = != =~ !~, regexes anchored as Prometheus does', () => {
    expect(vector('http_requests_total{instance="api-2:8080"}').length).toBe(3);
    expect(vector('http_requests_total{code=~"5"}').length).toBe(0); // anchored: "5" is not "500"
    expect(vector('http_requests_total{code=~"5.."}').length).toBe(3);
    expect(vector('http_requests_total{code!="200", instance!~"api-[12]:8080"}').map((s) => s.labels['code']).sort()).toEqual(['500', '500', '503']);
    expect(vector('{__name__="up"}').map((s) => s.value)).toEqual([1]);
  });
  it('rate is exact over the window; increase is rate times the window; offset looks back', () => {
    const r = vector('rate(http_requests_total{instance="api-3:8080", code="503"}[5m])')[0]!.value;
    expect(r).toBeCloseTo(1, 1);
    expect(vector('increase(http_requests_total{instance="api-3:8080", code="503"}[5m])')[0]!.value).toBeCloseTo(r * 300, 6);
    expect(vector('rate(http_requests_total[5m])')[0]!.labels['__name__']).toBeUndefined();
    expect(vector('http_requests_total{code="503"} offset 1h')[0]!.value).toBeLessThan(vector('http_requests_total{code="503"}')[0]!.value);
  });
  it('histograms: histogram_quantile finds the spike, and when each service rose', () => {
    const p99 = (t: number) => Object.fromEntries(vector('histogram_quantile(0.99, sum by (le, service) (rate(http_request_duration_seconds_bucket[5m])))', t).map((s) => [s.labels['service'], s.value]));
    const before = p99(-20 * 60);
    expect(before['payments-db']).toBeLessThan(0.2);
    expect(before['checkout-api']).toBeLessThan(0.5);
    const between = p99(-11 * 60);
    expect(between['payments-db']).toBeGreaterThan(1); // payments-db rose first (at -15m)
    expect(between['checkout-api']).toBeLessThan(0.5); // checkout-api followed (at -9m)
    const now = p99(0);
    expect(now['checkout-api']).toBeGreaterThan(1);
    expect(bucketQuantile(0.5, [{ le: 1, count: 50 }, { le: 2, count: 100 }, { le: Infinity, count: 100 }])).toBe(1);
  });
  it('aggregations: by and without, prefix or postfix, count, avg, min, max, topk, bottomk', () => {
    expect(vector('count by (instance) (http_requests_total{instance=~"api-.*"})').map((s) => [s.labels['instance'], s.value])).toEqual([['api-1:8080', 1], ['api-2:8080', 3], ['api-3:8080', 3]]);
    expect(vector('sum without (code) (rate(http_requests_total{instance="api-2:8080"}[5m]))')[0]!.labels).toEqual({ instance: 'api-2:8080' });
    expect(vector('max(rate(http_requests_total[5m]))').length).toBe(1);
    expect(vector('bottomk(2, rate(http_requests_total{instance=~"api-.*"}[5m]))').map((s) => s.labels['code'])).toEqual(['503', '500']);
    expect(vector('topk(2, rate(http_requests_total[5m]))').map((s) => s.labels['instance'])).toEqual(['api-1:8080', undefined]);
  });
  it('arithmetic and comparisons: scalars, vector and scalar, vector and vector with on/ignoring, bool', () => {
    expect(at('1 + 2 * 3')).toEqual({ type: 'scalar', value: 7 });
    expect(at('2 ^ 3 ^ 2')).toEqual({ type: 'scalar', value: 512 });
    expect(at('-2 ^ 2')).toEqual({ type: 'scalar', value: -4 });
    expect(at('1 > bool 2')).toEqual({ type: 'scalar', value: 0 });
    expect(vector('up * 100')[0]!.value).toBe(100);
    expect(vector('rate(http_requests_total{instance=~"api-.*"}[5m]) > 10').map((s) => s.labels['instance']).sort()).toEqual(['api-1:8080', 'api-2:8080', 'api-3:8080']);
    expect(vector('rate(http_requests_total{instance=~"api-.*"}[5m]) > bool 10').length).toBe(7);
    const ratio = vector('sum by (instance) (rate(http_requests_total{code=~"5.."}[5m])) / ignoring(code) sum by (instance) (rate(http_requests_total[5m]))');
    expect(ratio.find((s) => s.labels['instance'] === 'api-3:8080')!.value).toBeCloseTo(3 / 18, 1);
    expect(vector('up and on(job) up').length).toBe(1);
    expect(vector('up unless up').length).toBe(0);
    expect(vector('vector(1) or up').length).toBe(2);
  });
  it('many-to-many matching is refused with the real message', () => {
    expect(() => at('http_requests_total / on(instance) http_requests_total')).toThrow(/found duplicate series for the match group \{instance="api-2:8080"\}.*many-to-many matching not allowed/);
  });
});

describe('PromQL: what the real tool refuses, in its words', () => {
  it('rate needs a range, ranges need a selector, aggregations need instant vectors', () => {
    expect(refused('rate(http_requests_total)')).toBe('1:1: parse error: expected type range vector in call to function "rate", got instant vector');
    expect(refused('sum(rate(http_requests_total{code=~"5.."}))')).toMatch(/expected type range vector in call to function "rate"/);
    expect(refused('sum(http_requests_total[5m])')).toBe('1:1: parse error: expected type instant vector in aggregation expression, got range vector');
    expect(refused('rate(sum(http_requests_total)[5m])')).toMatch(/ranges only allowed for vector selectors/);
    expect(refused('http_requests_total[5]')).toMatch(/bad number or duration syntax: "5"/);
  });
  it('syntax: brackets, braces, grouping, unknown functions, empty selectors, scalar comparisons', () => {
    expect(refused('sum(rate(http_requests_total[5m])) by instance')).toMatch(/^1:\d+: parse error: unexpected identifier "instance" in grouping opts, expected "\("/);
    expect(refused('sum(rate(http_requests_total[5m])')).toMatch(/unclosed left parenthesis/);
    expect(refused('rate(http_requests_total[5m]))')).toMatch(/unexpected right parenthesis '\)'/);
    expect(refused('http_requests_total{code="500"')).toMatch(/in label matching/);
    expect(refused('http_requests_total{code=500}')).toMatch(/unexpected number "500" in label matching, expected string/);
    expect(refused('rates(http_requests_total[5m])')).toBe('1:1: parse error: unknown function with name "rates"');
    expect(refused('{code=~".*"}')).toMatch(/vector selector must contain at least one non-empty matcher/);
    expect(refused('1 > 2')).toMatch(/comparisons between scalars must use BOOL modifier/);
    expect(refused('')).toMatch(/no expression found in input/);
    expect(refused('up{code=~"(a+)+"}')).toMatch(/invalid regular expression/);
    expect(refused('label_replace(up, "a", "b", "c", "d")')).toMatch(/not simulated here/);
  });
  it('durations and printing', () => {
    expect(parseDuration('1h30m')).toBe(5400);
    expect(parseDuration('5')).toBeNull();
    expect(fmtLabels({ __name__: 'up', job: 'a', instance: 'b' })).toBe('up{instance="b", job="a"}');
    expect(fmtValue(0.1 + 0.2)).toBe('0.3');
    expect(fmtValue(1e-7)).toBe('0.0000001');
    expect(fmtValue(Infinity)).toBe('+Inf');
  });
});

describe('PromQL: bounded work, series that start late, escapes, parentheses (review of #107)', () => {
  it('a huge range reads only what exists; a query that would read too much is refused, fast', () => {
    const t0 = performance.now();
    const v = at('up[100000000w]');
    expect(v.type === 'matrix' && v.series[0]!.points.length).toBe(6 * 240); // from -6h (left-open), every 15 s
    const old = seriesSource({ metrics: { series: Array.from({ length: 10 }, (_, i) => ({ metric: 'g', type: 'gauge' as const, labels: { i: String(i) }, value: 1, from: '-15d' })) } });
    expect(() => query('g[100000000w]', old, 0)).toThrow('query processing would load too many samples into memory in query execution');
    expect(vector('count_over_time(up[1h])')[0]!.value).toBe(240);
    expect(vector('avg_over_time(up[1d])')[0]!.value).toBe(1);
    expect(query('count_over_time(g{i="1"}[100w])', old, 0)).toMatchObject({ type: 'vector', samples: [{ value: 15 * 86400 / 15 }] });
    expect(performance.now() - t0).toBeLessThan(3000);
  });
  it('rate and increase count from a series\' first sample when the window starts before it', () => {
    const inc = vector('increase(http_requests_total{instance="api-3:8080", code="503"}[1d])')[0]!.value;
    expect(inc).toBeGreaterThan(6 * 3600 * 0.9);
    expect(vector('rate(http_requests_total{instance="api-3:8080", code="503"}[1d])')[0]!.value).toBeCloseTo(inc / 86400, 9);
  });
  it('strings take Go\'s escapes only; a range in parentheses is still a range; filters with on() keep only those labels', () => {
    expect(refused('up{job=~"5\\d"}')).toBe("1:11: parse error: unknown escape sequence U+0064 'd'");
    expect(refused('up{job=~"5\\\\d"}')).toBe('');
    expect(refused('up{job=~`5\\d`}')).toBe('');
    expect(vector('rate((http_requests_total{code="503"}[5m]))')).toHaveLength(1);
    expect(vector('http_requests_total{instance="api-3:8080"} > on(instance, code) http_requests_total offset 1h')[0]!.labels).toEqual({ instance: 'api-3:8080', code: '200' });
  });
});
