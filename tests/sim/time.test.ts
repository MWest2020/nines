// Time relative to the player's now (src/sim/time.ts; Mark, 28 Nov 2026): specs, formatting in the
// machine's zone and in UTC, day, month and year boundaries, the story's day, and the commands and
// facts that read the clock. Every test passes a fixed clock, so they stay deterministic.

import { describe, expect, it } from 'vitest';
import type { ScenarioSpec } from '../../src/content/types';
import { compile, test as holds } from '../../src/rules/expr';
import { SCENARIO_FACTS } from '../../src/rules/registries';
import { scenarioEnv } from '../../src/sim/facts';
import { createSession, run, type Session } from '../../src/sim/session';
import { absoluteDate, badTokens, civil, expandTimes, FIXED_CLOCK, formatTime, localEpoch, parseWhen, resolveSpec, type SimClock, storyDay, syslogTime } from '../../src/sim/time';
import { content, FIXTURE, sh, t } from '../helpers';

/** A clock at a local wall time in a zone (offset in minutes east of UTC). */
const at = (y: number, mo: number, d: number, h: number, mi: number, offset = 60, zone = 'CET'): SimClock => {
  const base: SimClock = { now: 0, offset, zone };
  return { ...base, now: localEpoch(base, y, mo, d, h, mi) };
};
const open = (spec: ScenarioSpec, clock: SimClock): Session => createSession(spec, { t, packages: content().packages, clock });
const fact = (s: Session, src: string) => holds(compile(src, SCENARIO_FACTS), scenarioEnv({ state: () => s.state, initial: s.initial, spec: s.spec, hintBoost: 0 }));

describe('specs and formats', () => {
  const c = FIXED_CLOCK; // Thu 26 Nov 2026 09:00 CET
  it('resolves now, durations, wall times and days', () => {
    expect(formatTime(c, resolveSpec(c, 'now')!)).toBe('Nov 26 09:00:00');
    expect(formatTime(c, resolveSpec(c, '-2h13m')!)).toBe('Nov 26 06:47:00');
    expect(formatTime(c, resolveSpec(c, '+30d')!, '%Y-%m-%d')).toBe('2026-12-26');
    expect(formatTime(c, resolveSpec(c, '-1d 03:12')!)).toBe('Nov 25 03:12:00');
    expect(formatTime(c, resolveSpec(c, '03:12:07')!)).toBe('Nov 26 03:12:07');
    expect(resolveSpec(c, 'yesterday')).toBeNull();
    expect(resolveSpec(c, '25:00')).toBeNull();
  });
  it('formats like strftime: weekday, month, day padding, zone and epoch', () => {
    const e = resolveSpec(c, 'now')!;
    expect(formatTime(c, e, '%a %b %e %H:%M:%S %Z %Y')).toBe('Thu Nov 26 09:00:00 CET 2026');
    expect(formatTime(c, e, '%A %d %B %j %I%p %z %s')).toBe('Thursday 26 November 330 09AM +0100 1795680000');
    expect(formatTime(c, resolveSpec(c, '+6d')!, '%b %e|%d')).toBe('Dec  2|02');
    expect(formatTime(c, e, '%d %J %Y')).toBe('26 november 2026');
  });
  it('date and date -u: local time with the right offset, and UTC', () => {
    const s = open(FIXTURE, at(2026, 11, 28, 14, 30, 60, 'CET'));
    expect(sh(s, 'date')).toBe('Sat Nov 28 14:30:00 CET 2026');
    expect(sh(s, 'date -u')).toBe('Sat Nov 28 13:30:07 UTC 2026'); // one command later: 7 seconds
    expect(sh(s, 'date +%z')).toBe('+0100');
    const ny = open(FIXTURE, at(2026, 11, 28, 9, 0, -300, 'EST'));
    expect(sh(ny, 'date -R')).toBe('Sat, 28 Nov 2026 09:00:00 -0500');
    expect(sh(ny, 'date -u +%H:%M')).toBe('14:00');
    const india = open(FIXTURE, at(2026, 11, 28, 9, 0, 330, 'IST'));
    expect(sh(india, 'date +"%H:%M %z"; date -u +%H:%M')).toBe('09:00 +0530\n03:30');
  });
});

describe('boundaries', () => {
  it('a day boundary: ten minutes before 00:05 is yesterday', () => {
    const c = at(2026, 11, 28, 0, 5);
    expect(formatTime(c, resolveSpec(c, '-10m')!, '%a %b %e %H:%M')).toBe('Fri Nov 27 23:55');
  });
  it('a month boundary: yesterday of 1 December is 30 November', () => {
    const c = at(2026, 12, 1, 0, 2);
    expect(formatTime(c, resolveSpec(c, '-1d 23:00')!, '%Y-%m-%d %H:%M')).toBe('2026-11-30 23:00');
    expect(formatTime(c, resolveSpec(c, '+30d')!, '%Y-%m-%d')).toBe('2026-12-31');
  });
  it('a year boundary, a leap day and the UTC date of a late local time', () => {
    const c = at(2027, 1, 1, 0, 2);
    expect(formatTime(c, resolveSpec(c, '-5m')!, '%Y-%m-%d %H:%M')).toBe('2026-12-31 23:57');
    const leap = at(2028, 3, 1, 12, 0);
    expect(formatTime(leap, resolveSpec(leap, '-1d 12:00')!, '%Y-%m-%d %j')).toBe('2028-02-29 060');
    // 23:30 in CET is still 22:30 UTC, the same day; in UTC+14 the UTC date is the day before
    const kiri = at(2026, 11, 28, 9, 0, 840, '+14');
    expect(formatTime(kiri, resolveSpec(kiri, '+0d 05:00')!, '!%Y-%m-%d')).toBe('2026-11-27');
  });
  it('civil() agrees with Date over centuries of epochs', () => {
    for (let e = -2_000_000_000_000; e < 4_000_000_000_000; e += 7_919_123_457) {
      const c = civil(e);
      const d = new Date(e);
      expect([c.year, c.month, c.day, c.hour, c.minute, c.second, c.weekday]).toEqual([d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate(), d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds(), d.getUTCDay()]);
    }
  });
  it('a log line without a year belongs to the year that puts it in the past', () => {
    const c = at(2027, 1, 1, 0, 30);
    expect(formatTime(c, syslogTime(c, c.now, 'Dec 31 23:50:00 host x: y')!, '%Y-%m-%d %H:%M')).toBe('2026-12-31 23:50');
    expect(formatTime(c, syslogTime(c, c.now, 'Jan  1 00:10:00 host x: y')!, '%Y-%m-%d %H:%M')).toBe('2027-01-01 00:10');
  });
});

describe("the story's day", () => {
  const texts = ['@{03:12:01} app-01 nginx failed', '@{06:00:03} shop-api started'];
  it('is today once the story has happened, yesterday before that: no log line from the future', () => {
    const morning = storyDay(at(2026, 11, 28, 10, 0), texts);
    expect(expandTimes(texts[0]!, morning)).toBe('Nov 28 03:12:01 app-01 nginx failed');
    const night = storyDay(at(2026, 11, 28, 1, 0), texts);
    expect(expandTimes(texts[0]!, night)).toBe('Nov 27 03:12:01 app-01 nginx failed');
    expect(expandTimes('@{-1d 22:40}', night)).toBe('Nov 26 22:40:00');
  });
  it('service-down at 01:00: the crash is last night, the order holds, and date is after it', () => {
    const s = open(content().quests.find((q) => q.id === 'service-down')!.scenario!, at(2026, 11, 28, 1, 0));
    const journal = sh(s, 'journalctl -u nginx --no-pager');
    expect(journal).toMatch(/^Nov 27 03:12:01 app-01 systemd\[1\]: Starting nginx/);
    expect(sh(s, 'date')).toBe('Sat Nov 28 01:00:07 CET 2026');
    expect(sh(s, 'cat /var/log/nginx/error.log')).toMatch(/^2026\/11\/27 03:12:01 \[emerg\]/);
  });
});

describe('the clock in commands and facts', () => {
  it('a restart logs the machine time; journalctl --since and --until filter on it', () => {
    const spec: ScenarioSpec = {
      ...FIXTURE,
      services: { web: { description: 'Web', state: 'failed', logs: ['@{-1d 22:00:00} box web[1]: old', '@{-2h} box web[1]: recent', '@{-5m} box web[1]: fresh'] } },
      objectives: [{ id: 'web', text: 'obj', done_when: 'service("web") == "active"' }],
      events: [],
    };
    const s = open(spec, at(2026, 11, 28, 14, 0));
    expect(sh(s, 'journalctl -u web --since "1 hour ago" --no-pager')).toBe('Nov 28 13:55:00 box web[1]: fresh');
    expect(sh(s, 'journalctl -u web --since today --no-pager')).toBe('Nov 28 12:00:00 box web[1]: recent\nNov 28 13:55:00 box web[1]: fresh');
    expect(sh(s, 'journalctl -u web -S yesterday -U 2026-11-28 --no-pager')).toBe('Nov 27 22:00:00 box web[1]: old');
    expect(sh(s, 'journalctl -u web --since "2026-11-28 13:00" --until 13:58 --no-pager')).toBe('Nov 28 13:55:00 box web[1]: fresh');
    expect(sh(s, 'journalctl -u web --since soonish')).toBe('Failed to parse timestamp: soonish');
    run(s, 'systemctl restart web');
    expect(sh(s, 'journalctl -u web -n 1 --no-pager')).toMatch(/^Nov 28 14:00:\d\d box systemd\[1\]: Started web\.service/);
  });
  it('ls -l shows mtimes; writing, touch and the editor set them; age() reads them', () => {
    const spec: ScenarioSpec = { ...FIXTURE, files: { ...FIXTURE.files, '/var/log/rotated.log': { content: 'x\n', mtime: '-30m' }, '/var/log/stale.log': { content: 'y\n', mtime: '-1d 03:00' } } };
    const s = open(spec, at(2026, 11, 28, 14, 0));
    expect(sh(s, 'ls -l /var/log/rotated.log')).toBe('-rw-r--r-- 1 root root          2 Nov 28 13:30 /var/log/rotated.log');
    expect(fact(s, 'age("/var/log/rotated.log") < 3600 && age("/var/log/stale.log") > 3600')).toBe(true);
    expect(fact(s, 'age("/nope") == -1')).toBe(true);
    run(s, 'touch /var/log/stale.log');
    expect(fact(s, 'age("/var/log/stale.log") < 60')).toBe(true);
    run(s, 'echo z >> /tmp/new.log');
    expect(sh(s, 'ls -l /tmp/new.log')).toMatch(/ Nov 28 14:00 \/tmp\/new\.log$/);
    // an old file shows its year instead of a time
    const old = open({ ...FIXTURE, files: { '/srv/ancient.txt': { content: 'a\n', mtime: '-400d' } } }, at(2026, 11, 28, 14, 0));
    expect(sh(old, 'ls -l /srv/ancient.txt')).toMatch(/ Oct 24  2025 \/srv\/ancient\.txt$/);
  });
  it('a win condition that compares times uses the same now: "rotated within the last hour"', () => {
    const spec: ScenarioSpec = {
      ...FIXTURE,
      files: { ...FIXTURE.files, '/var/log/app.log': { content: 'old\n', mtime: '-3h' } },
      objectives: [{ id: 'fresh', text: 'obj', done_when: 'age("/var/log/app.log") < 3600' }],
      events: [],
    };
    const s = open(spec, at(2026, 11, 28, 14, 0));
    expect(run(s, 'ls').won).toBe(false);
    expect(run(s, 'echo rotated > /var/log/app.log').won).toBe(true);
  });
  it('who, last and git log follow the clock', () => {
    const s = open(FIXTURE, at(2026, 12, 1, 0, 30));
    expect(sh(s, 'who')).toBe('dev      pts/0        2026-12-01 00:27 (10.20.0.7)');
    expect(sh(s, 'last')).toMatch(/Tue Dec  1 00:27 +still logged in/);
    run(s, 'cd repo && echo x > f && git add f && git commit -m "x"');
    expect(sh(s, "git log -n 1")).toMatch(/Date: {3}Tue Dec 1 00:30:\d\d 2026 \+0100/);
  });
  it('the same clock gives the same output: deterministic', () => {
    const a = open(FIXTURE, at(2026, 11, 28, 14, 0));
    const b = open(FIXTURE, at(2026, 11, 28, 14, 0));
    for (const line of ['date', 'uptime', 'last', 'ls -l /etc']) expect(sh(a, line)).toBe(sh(b, line));
  });
});

describe('the validator\'s rule: no fixed dates in scenarios', () => {
  it('finds fixed dates outside tokens and lets @{abs:...} through', () => {
    expect(absoluteDate('Nov 26 03:12:01 app-01 x')).toBe('Nov 26');
    expect(absoluteDate('2026/11/26 03:12:01 [emerg]')).toBe('2026/11/26');
    expect(absoluteDate('expires 2027-06-11')).toBe('2027-06-11');
    expect(absoluteDate('[26/Nov/2026:03:14:55 +0100]')).toBe('26/Nov/2026');
    expect(absoluteDate('Approved: 25 Nov 2026')).toBe('25 Nov 2026');
    expect(absoluteDate('@{-1d 03:12} and @{abs:CVE-2021-44228, published 2021-12-10}')).toBeNull();
    expect(expandTimes('@{abs:2021-12-10}', FIXED_CLOCK)).toBe('2021-12-10');
    expect(absoluteDate('port 8080, pid 812#812, version 1.24.0')).toBeNull();
  });
  it('reports tokens that are not times', () => {
    expect(badTokens('@{yesterday}')[0]!.why).toMatch(/is not a time/);
    expect(badTokens('@{-1d 03:12|%Y} @{now}')).toEqual([]);
  });
  it('parses journalctl times', () => {
    const c = at(2026, 11, 28, 14, 0);
    expect(formatTime(c, parseWhen(c, c.now, '2 hours ago')!, '%H:%M')).toBe('12:00');
    expect(formatTime(c, parseWhen(c, c.now, '-30min')!, '%H:%M')).toBe('13:30');
    expect(parseWhen(c, c.now, 'lunchtime')).toBeNull();
  });
});

describe('after review (PR #42)', () => {
  it('date knows %F %T %R and %-d', () => {
    const s = open(FIXTURE, at(2026, 12, 3, 7, 5));
    expect(sh(s, 'date "+%F %T|%R|%-d %b|%-H"')).toBe('2026-12-03 07:05:00|07:05|3 Dec|7');
  });
  it('no scenario shows a log line from the future, at any time of day, in any zone', () => {
    const zones: [number, string][] = [[60, 'CET'], [-480, 'PST'], [780, '+13'], [0, 'UTC'], [330, 'IST']];
    const hours = [0, 3, 8, 12, 23];
    for (const q of content().quests.filter((x) => x.scenario)) {
      for (const [offset, zone] of zones) {
        for (const h of hours) {
          const clock = at(2026, 12, 1, h, 30, offset, zone);
          const s = open(q.scenario!, clock);
          const now = clock.now + 60_000;
          const lines = [
            ...Object.values(s.state.services).flatMap((x) => x.logs),
            ...Object.entries(s.state.fs).filter(([p, n]) => p.startsWith('/var/log/') && n.type === 'file').flatMap(([, n]) => ((n as { content?: string }).content ?? '').split('\n')),
            ...s.state.pods.flatMap((p) => p.logs),
          ];
          for (const line of lines) {
            const syslog = syslogTime(clock, clock.now, line);
            const iso = /(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})Z/.exec(line);
            const t = syslog ?? (iso ? Date.UTC(+iso[1]!, +iso[2]! - 1, +iso[3]!, +iso[4]!, +iso[5]!, +iso[6]!) : null);
            if (t !== null) expect(t, `${q.id} at ${h}:30 ${zone}: ${line}`).toBeLessThanOrEqual(now);
          }
        }
      }
    }
  });
  it('insurer-cert accepts the new expiry without a leading zero (a one-digit day)', () => {
    const clock = at(2026, 11, 18, 10, 0);
    const s = open(content().quests.find((q) => q.id === 'insurer-cert')!.scenario!, clock);
    expect(sh(s, 'grep notAfter /etc/nginx/tls/2026/checks.txt | head -1')).toMatch(/notAfter=Jun {2}3 \d\d:59:59 2027 GMT/);
    const inv = '/home/ops/inventory/certificates.txt';
    const text = (s.state.fs[inv] as { content: string }).content;
    const today = formatTime(clock, clock.now, '%F');
    for (const written of ['Jun 3 2027', '3 Jun 2027', '3 juni 2027', '03-06-2027', '2027-06-03']) {
      const t = open(content().quests.find((q) => q.id === 'insurer-cert')!.scenario!, clock);
      run(t, `echo 'portal-01 ${written} CHG-2291' > ${inv}`);
      expect(fact(t, `!file_contains("${inv}", "${today}")`), written).toBe(true);
      expect(t.compiled.objectives[3]!.when ? holds(t.compiled.objectives[3]!.when, scenarioEnv({ state: () => t.state, initial: t.initial, spec: t.spec, hintBoost: 0 })) : false, written).toBe(true);
    }
    expect(text).toMatch(new RegExp(today));
  });
});
