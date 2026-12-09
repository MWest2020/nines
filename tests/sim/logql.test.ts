// The LogQL subset (src/sim/obs/logql.ts) over the observability fixture's log streams: the error
// line hides behind more than 30 newer retry warnings, so only a filtered query finds it.

import { describe, expect, it } from 'vitest';
import { jsonFields, logfmt, type LogQuery, type MetricQuery, parseLogQL, runLogQuery, runMetricQuery } from '../../src/sim/obs/logql';
import { EMPTY_TIMELINE, logLines } from '../../src/sim/obs/series';
import { OBS } from './obs-fixture';

const lines = logLines(OBS.observability!, EMPTY_TIMELINE, -3600, 0);
const log = (q: string, limit = 30) => runLogQuery(parseLogQL(q) as LogQuery, lines, limit);
const metric = (q: string) => runMetricQuery(parseLogQL(q) as MetricQuery, lines, 0);
const refused = (q: string): string => {
  try {
    parseLogQL(q);
  } catch (e) {
    return (e as Error).message;
  }
  return '';
};
const ERROR = 'lookup payments.internl: no such host';

describe('LogQL: finding the line that explains the outage', () => {
  it('an unfiltered query hits the limit and shows only retry warnings, newest first', () => {
    const r = log('{app="checkout"}');
    expect(r.limited).toBe(true);
    expect(r.lines).toHaveLength(30);
    expect(r.lines.some((l) => l.text.includes(ERROR))).toBe(false);
    expect(r.lines[0]!.t).toBeGreaterThan(r.lines[1]!.t);
  });
  it('a line filter, a regex, a parser with a label filter, or excluding the noise all find it', () => {
    for (const q of [
      '{app="checkout"} |= "no such host"',
      '{app="checkout", env="prod"} |= "error"',
      '{app=~"check.*"} |~ "(?i)no such host"',
      '{app="checkout"} | logfmt | level="error"',
      '{app="checkout"} != "retrying"',
      '{app="checkout"} |= "lookup" != "retrying"',
    ]) {
      const r = log(q);
      expect(r.lines.map((l) => l.text), q).toContain(`level=error msg="${ERROR}"`);
      expect(r.limited, q).toBe(false);
    }
  });
  it('a big enough limit finds it too, and a filter that matches nothing finds nothing', () => {
    expect(log('{app="checkout"}', 200).lines.some((l) => l.text.includes(ERROR))).toBe(true);
    expect(log('{app="checkout"} |= "No Such Host"').lines).toEqual([]);
    expect(log('{app="nope"}').lines).toEqual([]);
  });
  it('json lines: fields become labels; numbers compare', () => {
    expect(log('{app="shop"} | json | status >= 200', 5).lines).toHaveLength(5);
    expect(log('{app="shop"} | json | status > 200').lines).toEqual([]);
    expect(log('{app="shop"} | json | level="info"', 1).lines[0]!.all).toMatchObject({ level: 'info', msg: 'served', status: '200', app: 'shop' });
    expect(jsonFields('{"a":{"b":1},"c":"x"}')).toEqual({ a_b: '1', c: 'x' });
    expect(logfmt('level=warn msg="retrying payment call" attempt=3')).toEqual({ level: 'warn', msg: 'retrying payment call', attempt: '3' });
  });
  it('metric queries: count_over_time and rate, summed by labels, topk', () => {
    expect(metric('count_over_time({app="checkout"} |= "no such host" [1h])')).toEqual([{ labels: { app: 'checkout', env: 'prod' }, value: 1 }]);
    expect(metric('sum by (app) (count_over_time({env="prod"}[10m]))')).toEqual([
      { labels: { app: 'checkout' }, value: 30 },
      { labels: { app: 'shop' }, value: 10 },
    ]);
    expect(metric('sum(rate({app="checkout"}[10m]))')[0]!.value).toBeCloseTo(30 / 600, 6);
    expect(metric('topk(1, sum by (level) (count_over_time({app="checkout"} | logfmt [1h])))')[0]!.labels).toEqual({ level: 'warn' });
  });
});

describe('LogQL: what the real one refuses', () => {
  it('a selector is required, with a matcher that is not empty-compatible', () => {
    expect(refused('checkout |= "x"')).toMatch(/^parse error at line 1, col 1: syntax error: unexpected IDENTIFIER/);
    expect(refused('{app=~".*"}')).toMatch(/queries require at least one regexp or equality matcher that does not have an empty-compatible value/);
    expect(refused('{}')).toMatch(/empty-compatible/);
  });
  it('syntax errors name what came and what was expected', () => {
    expect(refused('{app=checkout}')).toBe('parse error at line 1, col 6: syntax error: unexpected IDENTIFIER, expecting STRING');
    expect(refused('{app="checkout"} |= no')).toMatch(/col 21: syntax error: unexpected IDENTIFIER, expecting STRING/);
    expect(refused('count_over_time({app="checkout"})')).toMatch(/unexpected CLOSE_PARENTHESIS, expecting \[/);
    expect(refused('{app="checkout"')).toMatch(/expecting } or ,/);
    expect(refused('{app="checkout"} | json | status > "500"')).toMatch(/unexpected STRING, expecting NUMBER/);
    expect(refused('{app="checkout"} | regexp "x"')).toMatch(/not simulated here/);
    expect(refused('{app="checkout"} |~ "(a+)+"')).toMatch(/invalid regex/);
  });
});

describe('LogQL: escapes (review of #107)', () => {
  it('an escape Go does not know is an error; a doubled backslash or backticks are fine', () => {
    expect(refused('{app="checkout"} |~ "\\d+"')).toMatch(/invalid char escape/);
    expect(refused('{app="checkout"} |~ "\\\\d+"')).toBe('');
    expect(refused('{app="checkout"} |~ `\\d+`')).toBe('');
    expect(log('{app="checkout"} |~ "attempt=\\\\d{3}$"', 5).lines).toHaveLength(5);
  });
});
