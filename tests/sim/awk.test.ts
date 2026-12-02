// The awk subset (src/sim/shell/awk.ts): what a player types to read logs and CSV files, and the
// refusals for what it does not have. Every program goes through the shell, quotes and all.

import { describe, expect, it } from 'vitest';
import type { ScenarioSpec } from '../../src/content/types';
import { scenarioEnv } from '../../src/sim/facts';
import { run } from '../../src/sim/session';
import { parseAwk } from '../../src/sim/shell/awk';
import { FIXTURE, session, sh } from '../helpers';

const SPEC: ScenarioSpec = {
  ...FIXTURE,
  files: {
    ...FIXTURE.files,
    '/home/dev/doors.log': [
      '2026-11-25 21:45:02 GARAGE in 3307 granted',
      '2026-11-25 22:41:10 SRV-B1 - V-12 granted',
      '2026-11-25 22:57:40 STAIR-B in 3307 granted',
      '2026-11-25 23:08:05 GARAGE out 3307 granted',
      '2026-11-25 23:31:55 LOBBY out 1102 denied',
      '',
    ].join('\n'),
    '/home/dev/staff.csv': 'badge,name,dept,car\n1102,Ton Verbeek,security,-\n3307,Lennart Bos,storage,KV-617-R\n3308,Fenna Bos,claims,KV-617-R\n',
    '/home/dev/prices.txt': 'tea 1.5\ncoffee 2\nsoup 3.25\n',
  },
};
const fresh = () => session(SPEC);

describe('awk: fields, patterns and print', () => {
  it('prints fields with OFS, and $0 for a pattern without an action', () => {
    const s = fresh();
    expect(sh(s, "awk '{print $3, $5}' doors.log")).toBe('GARAGE 3307\nSRV-B1 V-12\nSTAIR-B 3307\nGARAGE 3307\nLOBBY 1102');
    expect(sh(s, "awk '/STAIR/' doors.log")).toBe('2026-11-25 22:57:40 STAIR-B in 3307 granted');
    expect(sh(s, "awk '!/granted/' doors.log")).toBe('2026-11-25 23:31:55 LOBBY out 1102 denied');
    expect(sh(s, 'awk \'{print $1 "T" $2}\' doors.log | head -n 1')).toBe('2026-11-25T21:45:02');
  });
  it('-F splits on a separator; equality on a field; numbers compare as numbers', () => {
    const s = fresh();
    expect(sh(s, 'awk -F, \'$4 == "KV-617-R" {print $2}\' staff.csv')).toBe('Lennart Bos\nFenna Bos');
    expect(sh(s, "awk -F, '$1 == 3307' staff.csv")).toBe('3307,Lennart Bos,storage,KV-617-R');
    expect(sh(s, "awk -F , 'NR > 1 {print $2}' staff.csv")).toBe('Ton Verbeek\nLennart Bos\nFenna Bos');
    // a numeric field against a number is numeric: 10 > 9, not "10" < "9"
    expect(sh(s, "echo 10 | awk '$1 > 9 {print \"big\"}'")).toBe('big');
    // a time is not a number, so it compares as a string, which is what a log window needs
    expect(sh(s, 'awk \'$2 >= "22:50" && $2 <= "23:10" {print $2, $3, $5}\' doors.log')).toBe('22:57:40 STAIR-B 3307\n23:08:05 GARAGE 3307');
  });
  it('~ and !~ with a regex or a string; NR, NF and $NF', () => {
    const s = fresh();
    expect(sh(s, "awk '$5 ~ /^V-/ {print NR\": \"$3}' doors.log")).toBe('2: SRV-B1');
    expect(sh(s, 'awk \'$3 !~ "GARAGE|STAIR" {print $NF}\' doors.log')).toBe('granted\ndenied');
    expect(sh(s, "awk '{print NF, $(NF-1)}' doors.log | head -n 1")).toBe('6 3307');
  });
  it('counts and sums in END, with arrays and for-in', () => {
    const s = fresh();
    expect(sh(s, "awk '/3307/ {n++} END {print n}' doors.log")).toBe('3');
    expect(sh(s, "awk '{sum += $2} END {print sum}' prices.txt")).toBe('6.75');
    expect(sh(s, "awk '{c[$3]++} END {for (d in c) print d, c[d]}' doors.log")).toBe('GARAGE 2\nSRV-B1 1\nSTAIR-B 1\nLOBBY 1');
    expect(sh(s, "awk 'END {print NR}' doors.log")).toBe('5');
    expect(sh(s, "awk '$3 == \"GARAGE\" {print $5}' doors.log | sort | uniq -c")).toBe('      2 3307');
  });
  it('printf, sprintf and the string functions', () => {
    const s = fresh();
    expect(sh(s, 'awk \'{printf "%-6s|%5.2f\\n", $1, $2}\' prices.txt')).toBe('tea   | 1.50\ncoffee| 2.00\nsoup  | 3.25');
    expect(sh(s, "awk 'BEGIN {x = sprintf(\"%03d\", 7); print x, length(x), toupper(\"ab\"), substr(\"backup\", 3, 2), index(\"tapes\", \"p\"), int(3.9)}'")).toBe('007 3 AB ck 3 3');
    expect(sh(s, "awk 'BEGIN {n = split(\"a:b:c\", p, \":\"); print n, p[3]}'")).toBe('3 c');
    expect(sh(s, "awk 'BEGIN {print 1/3, 2^10, 7 % 3, -2^2}'")).toBe('0.333333 1024 1 -4');
  });
  it('if/else, while and for, next and exit, assignment to a field', () => {
    const s = fresh();
    expect(sh(s, "awk '{if ($2 > 2) print $1; else print \"cheap\"}' prices.txt")).toBe('cheap\ncheap\nsoup');
    expect(sh(s, "awk 'BEGIN {for (i = 1; i <= 3; i++) s = s i; print s}'")).toBe('123');
    expect(sh(s, "awk 'BEGIN {while (i < 3) i++; print i}'")).toBe('3');
    expect(sh(s, "awk 'NR == 1 {next} {print $1}' prices.txt")).toBe('coffee\nsoup');
    expect(sh(s, "awk '{print $1} NR == 2 {exit} END {print \"end\"}' prices.txt")).toBe('tea\ncoffee\nend');
    expect(sh(s, "awk '{$2 = \"-\"; print}' prices.txt | head -n 1")).toBe('tea -');
    expect(sh(s, "awk -v who=Bos 'index($0, who)' staff.csv | wc -l")).toBe('2');
  });
  it('reads stdin, several files and assignment operands', () => {
    const s = fresh();
    expect(sh(s, "cat prices.txt | awk '{print $1}'")).toBe('tea\ncoffee\nsoup');
    expect(sh(s, "awk 'FNR == 1 {print FILENAME}' prices.txt staff.csv")).toBe('prices.txt\nstaff.csv');
    expect(sh(s, "awk '{print x $1}' x=- prices.txt | head -n 1")).toBe('-tea');
  });
  it('opens the files it reads, for the opened() fact; the program is not a path', () => {
    const s = fresh();
    run(s, "awk -F, '{print $2}' staff.csv");
    const env = scenarioEnv({ state: () => s.state, initial: s.initial, spec: s.spec, hintBoost: 0 });
    expect(env.funcs['opened']!('/home/dev/staff.csv')).toBe(true);
    expect(env.funcs['opened']!('/home/dev/doors.log')).toBe(false);
    run(s, 'cut -d, -f2 doors.log');
    expect(env.funcs['opened']!('/home/dev/doors.log')).toBe(true);
  });
});

describe('awk: errors in the real tool style, and what it refuses', () => {
  it('syntax errors point at the place, exit 2 and count as a failed attempt', () => {
    const s = fresh();
    const r = run(s, "awk '{print $1' prices.txt");
    expect(r.exit).toBe(2);
    expect(r.out[0]).toBe('awk: cmd. line:1: {print $1');
    expect(r.out[1]).toMatch(/^awk: cmd\. line:1: {10}\^ unexpected newline or end of string$/);
    expect(s.state.counters.fails).toBe(1);
  });
  it('refuses getline, user functions, output redirection and sub/gsub, saying so', () => {
    const s = fresh();
    for (const prog of ['{getline x}', 'function f(a) {return a}', '{print $1 > "out.txt"}', '{print | "sort"}', '{gsub(/a/, "b")}', '/a/, /b/']) {
      const r = run(s, `awk '${prog}' prices.txt`);
      expect(r.exit, prog).toBe(2);
      expect(r.out.join('\n'), prog).toMatch(/this terminal's awk has no/);
    }
    expect(sh(s, "awk -f prog.awk prices.txt")).toMatch(/this terminal's awk has no -f progfile/);
    expect(sh(s, "awk '{foo(1)}' prices.txt")).toMatch(/function `foo' not defined/);
  });
  it('a missing file, a missing program, a bad option and missing printf arguments', () => {
    const s = fresh();
    expect(sh(s, "awk '{print}' nope.txt")).toBe("awk: fatal: cannot open file `nope.txt' for reading: No such file or directory");
    expect(run(s, 'awk').out[0]).toMatch(/^usage: awk \[-F sep\]/);
    expect(sh(s, "awk -q '{print}' prices.txt")).toMatch(/^awk: invalid option -- 'q'/);
    expect(sh(s, "awk 'BEGIN {printf \"%s %s\", 1}'")).toBe('awk: cmd. line:1: fatal: not enough arguments to satisfy format string');
    expect(sh(s, "awk 'BEGIN {print 1/0}'")).toBe('awk: cmd. line:1: fatal: division by zero attempted');
  });
  it('is bounded: an endless loop stops, a doubling string stops, a nested regex is refused', () => {
    const s = fresh();
    expect(sh(s, "awk 'BEGIN {while (1) n++}'")).toMatch(/ran too long/);
    expect(sh(s, "awk 'BEGIN {for (;;) {}}'")).toMatch(/ran too long/);
    expect(sh(s, "awk 'BEGIN {s = \"x\"; while (1) s = s s}'")).toMatch(/grew past 65536 characters/);
    expect(run(s, "awk '/(a+)+$/' prices.txt").exit).toBe(2);
  });
  it('long strings cost steps by length: printf without a newline, length, split and huge output all stop soon', () => {
    const s = fresh();
    const timed = (line: string) => {
      const t0 = performance.now();
      const out = sh(s, line);
      return { out, ms: performance.now() - t0 };
    };
    for (const prog of [
      'BEGIN { while (1) printf "x" }',
      'BEGIN { s = sprintf("%1000s", ""); while (length(s) < 60000) s = s s; while (1) n += length(s) }',
      'BEGIN { s = sprintf("%1000s", ""); while (length(s) < 9000) s = s s; while (1) n += split(s, a, "") }',
      'BEGIN { s = sprintf("%1000s", ""); while (length(s) < 60000) s = s s; while (1) print s }',
    ]) {
      const r = timed(`awk '${prog}' | wc -c`);
      expect(r.ms, prog).toBeLessThan(5000);
    }
    expect(sh(s, "awk 'BEGIN {printf \"%*d\", -200000000, 1}'")).toMatch(/format width too large/);
  });
  it('a separator with a group in it splits like awk; a new FS applies from the next line', () => {
    const s = fresh();
    expect(sh(s, "echo 'a,b;c' | awk -F '(,|;)' '{print $2, NF}'")).toBe('b 3');
    expect(sh(s, "awk 'BEGIN {print split(\"a,b\", p, /(,)/), p[2]}'")).toBe('2 b');
    expect(sh(s, "awk '{FS = \",\"} {print $1}' staff.csv | head -n 2")).toBe('badge,name,dept,car\n1102');
    expect(sh(s, "echo 65 | awk '{printf \"%c%.*s|\", $1, -1, \"xyz\"}'")).toBe('Axyz|');
    expect(run(s, "awk '/[[:constructor:]]/' prices.txt").exit).not.toBe(1);
  });
  it('never touches Object.prototype through names or keys', () => {
    const s = fresh();
    expect(sh(s, "awk 'BEGIN {a[\"__proto__\"] = 1; constructor = 2; print a[\"__proto__\"], constructor, length(a)}'")).toBe('1 2 1');
    expect(({} as Record<string, unknown>)['polluted']).toBeUndefined();
  });
  it('parses the programs a player types into a tree, without running anything', () => {
    expect(parseAwk('BEGIN {FS=","} $3 == "x" {print $1} END {print NR}').map((i) => i.kind)).toEqual(['begin', 'main', 'end']);
    expect(() => parseAwk('{print $1')).toThrow();
  });
});
