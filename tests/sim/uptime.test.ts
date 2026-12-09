// The uptime simulator's log search language (src/sim/uptime.ts): accepted forms and refused ones.

import { describe, expect, it } from 'vitest';
import { checkFields, type LogLine, matches, parseSearch, SearchError } from '../../src/sim/uptime';
import type { UptimeSpec } from '../../src/content/types';

const line = (over: Partial<LogLine> = {}): LogLine => ({ t: 0, source: 'shop', level: 'fatal', text: 'cannot open database: dial tcp 127.0.0.1:5433: connect: connection refused', fields: { status: 502 }, ...over });
const hit = (q: string, l: LogLine = line()) => matches(parseSearch(q), l);
const SPEC: UptimeSpec = { monitors: [], logs: [{ source: 'shop', level: 'info', at: '-1m', text: 'x', fields: { status: 200, user: 'kim' } }] };

describe('the log search language', () => {
  it('words and phrases match the message, in any case', () => {
    expect(hit('database')).toBe(true);
    expect(hit('DATABASE refused')).toBe(true);
    expect(hit('"connection refused"')).toBe(true);
    expect(hit('"refused connection"')).toBe(false);
    expect(hit('dial*5433')).toBe(true);
  });
  it('fields: exact with wildcards, numbers and levels compared', () => {
    expect(hit('source:shop')).toBe(true);
    expect(hit('source:SH*')).toBe(true);
    expect(hit('source:nginx')).toBe(false);
    expect(hit('level:fatal')).toBe(true);
    expect(hit('level:error')).toBe(false);
    expect(hit('level:>=error')).toBe(true);
    expect(hit('level:<warn')).toBe(false);
    expect(hit('status:>=500')).toBe(true);
    expect(hit('status:<500')).toBe(false);
    expect(hit('message:"dial tcp"')).toBe(true);
    expect(hit('user:kim')).toBe(false); // a field this line does not have
  });
  it('NOT, a leading minus, AND and OR', () => {
    expect(hit('-source:nginx database')).toBe(true);
    expect(hit('NOT source:shop')).toBe(false);
    expect(hit('NOT NOT source:shop')).toBe(true);
    expect(hit('source:nginx OR level:fatal')).toBe(true);
    expect(hit('source:nginx AND level:fatal')).toBe(false);
    expect(hit('source:nginx OR source:db')).toBe(false);
  });
  it('refuses what it cannot read, with a reason', () => {
    for (const [q, why] of [
      ['', /empty search/],
      ['"open', /quote is not closed/],
      ['OR x', /OR needs a term on both sides/],
      ['x OR', /OR needs a term on both sides/],
      ['x NOT', /NOT needs a term after it/],
      ['source:', /needs a value/],
    ] as const) expect(() => parseSearch(q), q).toThrow(why);
    expect(() => matches(parseSearch('status:>=lots'), line())).toThrow(/compare with a number/);
    expect(() => matches(parseSearch('message:>x'), line())).toThrow(/no comparisons/);
  });
  it('knows the fields of the scenario', () => {
    expect(() => checkFields(parseSearch('user:kim status:200 source:x level:info'), SPEC)).not.toThrow();
    expect(() => checkFields(parseSearch('colour:red'), SPEC)).toThrow(SearchError);
  });
});
