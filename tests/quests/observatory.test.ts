// The observatory's quests (the observatory plan, docs/plans/grafana-observatory.md, section 3),
// played in the simulator on the real content with the release flag observatory on: for every
// success check the variants that must pass and the decoys that must not, the hints after failed
// attempts, par (DESIGN.md, Par), and the incident call's battle.

import { describe, expect, it } from 'vitest';
import type { ContentBundle, QuestEntry } from '../../src/content/types';
import { releaseFlags } from '../../src/core/flags';
import { createTranslator } from '../../src/core/i18n';
import { stateOf } from '../../src/core/game';
import { newGame } from '../../src/core/save';
import { conversation } from '../../src/core/talk';
import { createSession, run, type RunResult, saveFile, type Session } from '../../src/sim/session';
import { loadContent } from '../../tools/content/load';
import { envValue } from '../../src/sim/facts';
import { CONTENT_DIR, SCHEMA_DIR } from '../helpers';

let cached: ContentBundle | null = null;
const bundle = (): ContentBundle => {
  if (!cached) {
    const r = loadContent(CONTENT_DIR, SCHEMA_DIR, { release: releaseFlags(['observatory']) });
    if (!r.bundle) throw new Error(r.errors.join('\n'));
    cached = r.bundle;
  }
  return cached;
};
const quest = (id: string): QuestEntry => bundle().quests.find((q) => q.id === id)!;
const open = (id: string, hintBoost = 0): Session => createSession(quest(id).scenario!, { t: createTranslator(bundle().locales, 'en'), hintBoost, packages: bundle().packages });
const sh = (s: Session, line: string): string => run(s, line).out.join('\n');
const done = (r: RunResult): string[] => r.objectives.filter((o) => o.done).map((o) => o.id);
const file = (s: Session, p: string): string => (s.state.fs[p] as { content: string }).content;
const hintsOf = (r: RunResult, id: string): string[] => r.hints.map((h) => h.replace(`quest.${id}.`, ''));
const IDS = ['obs-first-light', 'obs-reading-stars', 'obs-logs-dark', 'obs-night-watch', 'obs-night-call'];

describe('the observatory quests in the bundle', () => {
  it('are five folders behind the flag, given by Stella, open from the start but the call', () => {
    for (const id of IDS) {
      expect(quest(id).quest).toMatchObject({ release: 'observatory', giver: 'stella', stage: 'junior', branch: 'incident' });
      expect(quest(id).quest.start.map).toBe('observatory');
    }
    const g = newGame('en', 1);
    for (const id of IDS.slice(0, 4)) expect(stateOf(g, bundle(), id)).toBe('available');
    expect(stateOf(g, bundle(), 'obs-night-call')).toBe('locked');
    expect(conversation(g, bundle(), 'stella')?.offer).toBe('obs-first-light');
  });
  it('are left out of a build with the flag off', () => {
    const off = loadContent(CONTENT_DIR, SCHEMA_DIR, { release: releaseFlags([]) }).bundle!;
    expect(off.quests.filter((q) => q.id.startsWith('obs-'))).toEqual([]);
    expect(JSON.stringify(off)).not.toMatch(/obs-first-light|obs-night-call|stella/);
  });
});

/** Par as tests/quests/par.test.ts holds it: not below the reference solution, at most 4 above it. */
function parFits(id: string, commands: number): void {
  const par = quest(id).scenario!.par!;
  expect(par, `${id} par`).toBeGreaterThanOrEqual(commands);
  expect(par - commands, `${id} par slack`).toBeLessThanOrEqual(4);
}

describe('First light: the latency panel, and the service that rose first', () => {
  const INCIDENT = '/home/dev/incident.md';
  const culprit = (s: Session, line: string) => saveFile(s, INCIDENT, file(s, INCIDENT).replace('Culprit:', `Culprit: ${line}`));
  it('a good play: the overview, the latency panel, payments-db first (par)', () => {
    const s = open('obs-first-light');
    expect(sh(s, 'dashboard')).toMatch(/\[3\] latency +p99 latency by service/);
    const panel = sh(s, 'dashboard panel latency');
    // the table shows the order: payments-db climbs at -15m, checkout-api only at -5m
    expect(panel).toMatch(/payments-db +0\.10s +0\.10s +0\.10s +1\.\d\ds/);
    expect(panel).toMatch(/checkout-api +0\.25s +0\.25s +0\.25s +0\.25s +0\.25s +1\.\d\ds/);
    const r = culprit(s, 'payments-db');
    expect(r.won).toBe(true);
    parFits('obs-first-light', 3);
  });
  it('accepts the culprit however it is written, and the median panel counts too', () => {
    for (const line of ['payments-db', 'payments db', 'the payments database', 'Payments-DB (p99 from 0.1s to 1.9s at -15m)']) {
      const s = open('obs-first-light');
      run(s, 'dashboard panel 4');
      expect(culprit(s, line).won, line).toBe(true);
    }
  });
  it('refuses checkout-api (the decoy), and says why; two names are no answer', () => {
    const s = open('obs-first-light');
    run(s, 'dashboard panel latency');
    const r = culprit(s, 'checkout-api');
    expect(r.won).toBe(false);
    expect(r.objectives.find((o) => o.id === 'culprit')?.note?.key).toBe('check.wrong');
    // the note (free, no token) says which line to look at; no hint is spent on it
    expect(hintsOf(r, 'obs-first-light')).toEqual([]);
    expect(culprit(s, 'payments-db or checkout-api').won).toBe(false);
    // a right culprit with the decoy named as evidence wins, and no hint fires on it
    const t = open('obs-first-light');
    run(t, 'dashboard panel latency');
    const won = saveFile(t, INCIDENT, file(t, INCIDENT).replace('Culprit:', 'Culprit: payments-db').replace('Evidence:', 'Evidence: checkout-api rose 6 minutes later'));
    expect(won.won).toBe(true);
    expect(hintsOf(won, 'obs-first-light')).toEqual([]);
  });
  it('the culprit alone is not enough: the panel must be looked at', () => {
    const s = open('obs-first-light');
    const r = culprit(s, 'payments-db');
    expect(r.won).toBe(false);
    expect(done(r)).toEqual(['culprit']);
  });
  it('hints: no dashboard after 3 commands; the overview but no panel', () => {
    const s = open('obs-first-light');
    run(s, 'ls');
    run(s, 'cat README');
    expect(hintsOf(run(s, 'pwd'), 'obs-first-light')).toEqual(['hint.dashboard']);
    expect(hintsOf(run(s, 'dashboard'), 'obs-first-light')).toEqual(['hint.panel']);
  });
});

describe('Reading the stars: the instance that returns 5xx, out of the upstream', () => {
  const q = (expr: string) => `promtool query instant localhost:9090 '${expr}'`;
  const API = '/etc/nginx/conf.d/api.conf';
  it('a good play: a 5xx query puts api-3 on top, api-3 leaves the upstream (par)', () => {
    const s = open('obs-reading-stars');
    expect(sh(s, q('sum by (instance) (rate(http_requests_total{code=~"5.."}[5m]))'))).toMatch(/^\{instance="api-3:8080"\} => 4\.5/);
    saveFile(s, API, file(s, API).replace('  server api-3:8080;\n', ''));
    const r = run(s, 'systemctl reload nginx');
    expect(r.won).toBe(true);
    parFits('obs-reading-stars', 3);
  });
  it('accepts every fair way to ask: 5.., 5.*, explicit codes, a ratio, topk, increase, curl', () => {
    const fair = [
      'sum by (instance) (rate(http_requests_total{code=~"5.*"}[5m]))',
      'sum by (instance) (rate(http_requests_total{code=~"500|503"}[5m]))',
      'sum(rate(http_requests_total{code=~"5.."}[5m])) by (instance) / sum(rate(http_requests_total[5m])) by (instance)',
      'topk(1, sum by (instance) (rate(http_requests_total{code=~"5.."}[5m])))',
      'sum by (instance) (increase(http_requests_total{code=~"5.."}[10m]))',
      'rate(http_requests_total{code="500"}[5m])',
    ];
    for (const expr of fair) {
      const s = open('obs-reading-stars');
      expect(done(run(s, q(expr))), expr).toEqual(['found']);
    }
    const s = open('obs-reading-stars');
    expect(done(run(s, `curl -s 'localhost:9090/api/v1/query?query=sum+by+(instance)(rate(http_requests_total{code=~"5.."}[5m]))'`))).toEqual(['found']);
  });
  it('refuses the decoys: all traffic (api-1), 4xx (api-2), non-2xx (api-2), and selecting api-3 itself', () => {
    const unfair: [string, string | null][] = [
      ['sum by (instance) (rate(http_requests_total[5m]))', 'hint.all'],
      ['sum by (instance) (rate(http_requests_total{code=~"4.."}[5m]))', 'hint.client'],
      ['sum by (instance) (rate(http_requests_total{code!~"2.."}[5m]))', 'hint.client'],
      ['rate(http_requests_total{instance="api-3:8080"}[5m])', null],
      ['topk(1, rate(http_requests_total{instance=~"api-3.*", code=~"5.."}[5m]))', null],
      // ranking by total traffic never finds it: api-3 is neither the busiest nor the quietest, and
      // none of its series is the quietest single series either
      ['bottomk(1, sum by (instance) (rate(http_requests_total[5m])))', null],
      ['bottomk(1, rate(http_requests_total[5m]))', null],
    ];
    for (const [expr, hint] of unfair) {
      const s = open('obs-reading-stars');
      const r = run(s, q(expr));
      expect(done(r), expr).toEqual([]);
      if (hint) expect(hintsOf(r, 'obs-reading-stars'), expr).toEqual([hint]);
    }
  });
  it("the quick list's up query is no wrong answer: it costs no hint", () => {
    const s = open('obs-reading-stars');
    expect(hintsOf(run(s, q('up')), 'obs-reading-stars')).toEqual([]);
  });
  it('hints: rate() after two parse errors; a sum that folds the instances together', () => {
    let s = open('obs-reading-stars');
    run(s, q('rate(http_requests_total)'));
    expect(hintsOf(run(s, q('sum(rate(http_requests_total{code=~"5.."}))')), 'obs-reading-stars')).toEqual(['hint.rate']);
    s = open('obs-reading-stars');
    run(s, q('sum(rate(http_requests_total[5m]))'));
    expect(hintsOf(run(s, q('sum(rate(http_requests_total{code=~"5.."}[5m]))')), 'obs-reading-stars')).toEqual(['hint.fold']);
  });
  it('the upstream: commented out or marked down counts once reloaded; taking out everyone does not', () => {
    for (const change of [(t: string) => t.replace('  server api-3:8080;', '  # server api-3:8080;'), (t: string) => t.replace('server api-3:8080;', 'server api-3:8080 down;')]) {
      const s = open('obs-reading-stars');
      run(s, q('topk(1, sum by (instance) (rate(http_requests_total{code=~"5.."}[5m])))'));
      saveFile(s, API, change(file(s, API)));
      expect(done(run(s, 'ls'))).toEqual(['found']); // not reloaded yet: nginx still sends traffic to api-3
      expect(run(s, 'nginx -s reload').won).toBe(true);
    }
    const s = open('obs-reading-stars');
    saveFile(s, API, file(s, API).replace(/  server api-[12]:8080;\n/g, ''));
    const r = run(s, 'systemctl reload nginx');
    expect(r.events.map((e) => e.id)).toContain('all-out');
    expect(done(r)).toEqual([]);
  });
});

describe('Logs in the dark: the one line that explains it, then the fix', () => {
  const ENV = '/etc/checkout/checkout.env';
  const fix = (s: Session) => saveFile(s, ENV, file(s, ENV).replace('payments.internl', 'payments.internal'));
  it('a good play: a filtered query finds the line, the host fixed, checkout restarted (par)', () => {
    const s = open('obs-logs-dark');
    expect(sh(s, `logcli query '{app="checkout"} |= "error"'`)).toMatch(/lookup payments\.internl: no such host/);
    fix(s);
    const r = run(s, 'systemctl restart checkout');
    expect(r.won).toBe(true);
    expect(sh(s, 'journalctl -u checkout')).toMatch(/payments reachable/);
    parFits('obs-logs-dark', 3);
  });
  it('accepts the realistic filters: |= error, != retrying, |~ host, logfmt and a level label filter', () => {
    for (const lq of ['{app="checkout"} |= "error"', '{app="checkout"} != "retrying"', '{app="checkout"} |~ "no such host"', '{app="checkout"} | logfmt | level="error"', '{env="prod"} |= "lookup"']) {
      const s = open('obs-logs-dark');
      expect(done(run(s, `logcli query '${lq}'`)), lq).toEqual(['found']);
    }
  });
  it('refuses the unfiltered query: it hits the limit with retries only, and says so', () => {
    const s = open('obs-logs-dark');
    const r = run(s, `logcli query '{app="checkout"}'`);
    expect(r.out.join('\n')).not.toMatch(/no such host/);
    expect(done(r)).toEqual([]);
    expect(hintsOf(r, 'obs-logs-dark')).toEqual(['hint.limit']);
    // a bigger limit reaches it: that is a fair way too
    expect(done(run(s, `logcli query --limit 200 '{app="checkout"}'`))).toEqual(['found']);
  });
  it('the setting as an env file reads it: quoted counts; commented out, overridden or a longer name does not', () => {
    const cases: [string, boolean][] = [
      ['PAYMENTS_HOST="payments.internal"', true],
      ["export PAYMENTS_HOST='payments.internal'", true],
      ['PAYMENTS_HOST=payments.internl\n#PAYMENTS_HOST=payments.internal', false],
      ['PAYMENTS_HOST=payments.internal\nPAYMENTS_HOST=payments.internl', false],
      ['PAYMENTS_HOST=payments.internal.evil', false],
    ];
    for (const [line, up] of cases) {
      const s = open('obs-logs-dark');
      saveFile(s, ENV, file(s, ENV).replace('PAYMENTS_HOST=payments.internl', line));
      const r = run(s, 'systemctl restart checkout');
      expect(r.objectives.find((o) => o.id === 'up')?.done, line).toBe(up);
      if (!up) expect(hintsOf(r, 'obs-logs-dark'), line).toEqual(['hint.again']);
    }
  });
  it('the crash loop retries until checkout runs again, then the retries stop', () => {
    const s = open('obs-logs-dark');
    fix(s);
    run(s, 'systemctl restart checkout');
    for (const l of ['ls', 'pwd', 'id']) run(s, l);
    expect(sh(s, `logcli query --since 30m --limit 1000 '{app="checkout"}'`)).toMatch(/retrying payment call/);
    expect(sh(s, `logcli query --since 2m '{app="checkout"}'`)).not.toMatch(/retrying payment call/);
  });
  it('a restart without the fix fails again, and the hint says to fix the setting first', () => {
    const s = open('obs-logs-dark');
    const r = run(s, 'systemctl restart checkout');
    expect(r.objectives.find((o) => o.id === 'up')?.done).toBe(false);
    expect(hintsOf(r, 'obs-logs-dark')).toEqual(['hint.again']);
    // found, then nothing edited: the line names a setting
    const t = open('obs-logs-dark');
    run(t, `logcli query '{app="checkout"} |= "error"'`);
    for (const l of ['ls', 'pwd', 'whoami', 'id']) run(t, l);
    expect(hintsOf(run(t, 'uptime'), 'obs-logs-dark')).toEqual(['hint.setting']);
  });
});

describe('Night watch: an alert that fires on the incident, stays quiet at night, pages and resolves', () => {
  const FILE = '/etc/prometheus/rules/checkout.yml';
  const NAME = 'CheckoutHighErrorRate';
  const rule = (expr: string, forDur: string, labels = '          severity: page\n') =>
    `groups:\n  - name: checkout\n    rules:\n      - alert: ${NAME}\n        expr: ${expr}\n        for: ${forDur}\n        labels:\n${labels}        annotations:\n          summary: Checkout returns errors\n`;
  const RATIO = 'sum(rate(http_requests_total{service="checkout",code=~"5.."}[5m])) / sum(rate(http_requests_total{service="checkout"}[5m])) > 0.05';
  const write = (s: Session, text: string) => saveFile(s, FILE, text);
  /** Commands until a condition holds, at most `max`; returns the results seen. */
  const until = (s: Session, ok: (r: RunResult) => boolean, max = 15): RunResult[] => {
    const seen: RunResult[] = [];
    for (let i = 0; i < max; i++) {
      const r = run(s, `curl -s localhost:9090/api/v1/alerts`);
      seen.push(r);
      if (ok(r)) break;
    }
    return seen;
  };
  it('a good play: write, check, reload; the canary pages; a rollback resolves it', () => {
    const s = open('obs-night-watch');
    write(s, rule(RATIO, '5m'));
    expect(sh(s, `promtool check rules ${FILE}`)).toMatch(/SUCCESS: 1 rules found/);
    let r = run(s, 'curl -X POST localhost:9090/-/reload');
    expect(done(r)).toEqual(['written', 'tuned', 'loaded']);
    const night = until(s, (x) => x.events.some((e) => e.id === 'pager-rings'));
    const events = night.flatMap((x) => x.events.map((e) => e.id));
    // the canary goes out, the alert goes pending, then the pager rings, in that order
    expect(events.indexOf('obs.canary')).toBeGreaterThanOrEqual(0);
    expect(events.indexOf('goes-pending')).toBeGreaterThan(events.indexOf('obs.canary'));
    expect(events.indexOf('pager-rings')).toBeGreaterThan(events.indexOf('goes-pending'));
    expect(file(s, '/srv/checkout/VERSION')).toBe('1.42.0-canary\n');
    saveFile(s, '/srv/checkout/VERSION', '1.41.0\n');
    run(s, 'systemctl restart checkout');
    const after = until(s, (x) => x.won);
    r = after.at(-1)!;
    expect(r.won).toBe(true);
    expect(after.flatMap((x) => x.events.map((e) => e.id))).toContain('all-clear');
  });
  it('a rollback before the page does not end the night: the canary stays on, pages, and a rollback then resolves it', () => {
    const s = open('obs-night-watch');
    write(s, rule(RATIO, '5m'));
    run(s, `promtool check rules ${FILE}`);
    run(s, 'curl -X POST localhost:9090/-/reload');
    const pending = until(s, (x) => x.events.some((e) => e.id === 'goes-pending'));
    expect(pending.at(-1)!.events.map((e) => e.id)).toContain('goes-pending');
    const saved = saveFile(s, '/srv/checkout/VERSION', '1.41.0\n');
    const early = run(s, 'systemctl restart checkout');
    expect([...saved.events, ...early.events].map((e) => e.id)).toContain('early');
    const night = until(s, (x) => x.won, 25);
    expect(night.flatMap((x) => x.events.map((e) => e.id))).toEqual(expect.arrayContaining(['pager-rings', 'all-clear']));
    expect(night.at(-1)!.won).toBe(true);
  });
  it('a rule fixed on disk after a reload is not the rule Prometheus runs until the next reload', () => {
    const s = open('obs-night-watch');
    write(s, rule(RATIO, '5m', '          severity: ticket\n'));
    run(s, `promtool check rules ${FILE}`);
    expect(done(run(s, 'curl -X POST localhost:9090/-/reload'))).toEqual(['written', 'loaded']);
    write(s, rule(RATIO, '5m'));
    const r = run(s, `promtool check rules ${FILE}`);
    expect(done(r)).toEqual(['written', 'tuned']);
    expect(done(run(s, 'curl -X POST localhost:9090/-/reload'))).toEqual(['written', 'tuned', 'loaded']);
  });
  it('accepts another fair rule: an absolute 5xx rate for 4 minutes, also reloaded with systemctl', () => {
    const s = open('obs-night-watch');
    write(s, rule('sum(rate(http_requests_total{service="checkout",code=~"5.."}[5m])) > 3', '4m'));
    run(s, `promtool check rules ${FILE}`);
    expect(done(run(s, 'sudo systemctl reload prometheus'))).toEqual(['written', 'tuned', 'loaded']);
  });
  it('refuses a rule that pages every night, one that never fires on the incident, one without severity: page', () => {
    const cases: [string, string, string][] = [
      [rule(RATIO, '1m'), 'hint.noisy', 'fires on the 03:00 blip'],
      [rule(RATIO, '30m'), 'hint.never', 'longer than the incident'],
      [rule(RATIO.replace('> 0.05', '> 0.5'), '5m'), 'hint.never', 'threshold above the incident'],
      [rule(RATIO, '5m', '          severity: ticket\n'), 'hint.severity', 'no page'],
    ];
    for (const [text, hint, why] of cases) {
      const s = open('obs-night-watch');
      // the hint comes as soon as the file is saved (a hint is shown on the step that makes it true)
      const saved = write(s, text);
      const r = run(s, `promtool check rules ${FILE}`);
      expect(done(r), why).toEqual(['written']);
      expect([...hintsOf(saved, 'obs-night-watch'), ...hintsOf(r, 'obs-night-watch')], why).toEqual([hint]);
    }
  });
  it('a broken file: promtool says what is wrong, and the hint points at promtool', () => {
    const s = open('obs-night-watch');
    const saved = write(s, rule('sum(rate(http_requests_total{code=~"5.."}[5m]) > 0.05', '5m'));
    const r = run(s, `promtool check rules ${FILE}`);
    expect(r.out.join('\n')).toMatch(/FAILED/);
    expect(done(r)).toEqual([]);
    expect([...hintsOf(saved, 'obs-night-watch'), ...hintsOf(r, 'obs-night-watch')]).toEqual(['hint.check']);
  });
  it('written but not reloaded: no page ever comes, and the hint says Prometheus reads rules on reload', () => {
    const s = open('obs-night-watch');
    write(s, rule(RATIO, '5m'));
    run(s, `promtool check rules ${FILE}`);
    const seen = until(s, () => false, 10);
    expect(seen.some((x) => x.events.some((e) => e.id === 'obs.canary'))).toBe(false);
    expect(seen.flatMap((x) => hintsOf(x, 'obs-night-watch'))).toContain('hint.reload');
  });
});

describe('The night call: the incident call after the page', () => {
  it('is a battle that the page opens once Night watch is done, given by Stella', () => {
    const b = quest('obs-night-call').battle!;
    expect(b.kind).toBe('incident');
    expect(b.trigger).toMatchObject({ kind: 'pager', when: 'quest("obs-night-watch") == "done"' });
    expect(quest('obs-night-call').quest.requires).toEqual(['obs-night-watch']);
    const g = { ...newGame('en', 1), quests: { 'obs-night-watch': 'done' as const } };
    expect(stateOf(g, bundle(), 'obs-night-call')).toBe('available');
    // who leads, mitigate first, the order, when to resolve, the update, the postmortem
    expect(b.rounds.map((r) => r.id)).toEqual(['lead', 'mitigate', 'steps', 'resolve', 'update', 'blame']);
  });
});

describe('env_value: a setting as a program reads an env file', () => {
  it('skips comments, strips quotes and export, and the last line wins', () => {
    expect(envValue('A=1\n# A=2\n', 'A')).toBe('1');
    expect(envValue('export A="x y"\n', 'A')).toBe('x y');
    expect(envValue("A='q'\nA=r # note\n", 'A')).toBe('r');
    expect(envValue('A="q" # fixed\n', 'A')).toBe('q');
    expect(envValue('AB=1\n', 'A')).toBe('');
    expect(envValue('', 'A')).toBe('');
  });
});

// Mark, 10 Dec 2026: "net als betterstack wil je toch de cli van de vendor? grafanactl, promql-cli etc?
// dat wil ik demoen." Every quest is solved with the real tools as well as with the dashboard: gcx
// (and its predecessor's name), promtool, logcli and amtool, with the same checks and decoys.
describe('the CLI path: every quest solved with the vendors\' own tools', () => {
  const LATENCY = 'histogram_quantile(0.99, sum by (le, service) (rate(http_request_duration_seconds_bucket[5m])))';
  it('First light with gcx: the panel query from the dashboard, drawn over 30 minutes, then the culprit (par)', () => {
    const s = open('obs-first-light');
    const yaml = sh(s, 'gcx dashboards get checkout-overview -o yaml');
    expect(yaml).toContain(`expr: ${LATENCY}`);
    const g = run(s, `gcx datasources prometheus query '${LATENCY}' --since 30m -o graph`);
    expect(g.out.join('\n')).toMatch(/\{service="payments-db"\} +▁+█+/);
    expect(done(g)).toEqual(['panel']);
    // the graph shows the order: payments-db's line jumps earlier than checkout-api's
    const row = (svc: string) => g.out.find((l) => l.startsWith(`{service="${svc}"}`))!;
    expect(row('payments-db').indexOf('█')).toBeLessThan(row('checkout-api').indexOf('█'));
    const won = saveFile(s, '/home/dev/incident.md', file(s, '/home/dev/incident.md').replace('Culprit:', 'Culprit: payments-db'));
    expect(won.won).toBe(true);
    parFits('obs-first-light', 3);
  });
  it('First light: promtool query range of the panel counts too; the older CLI pulls the dashboard as code', () => {
    const s = open('obs-first-light');
    expect(done(run(s, `promtool query range --start=-30m --step=1m localhost:9090 '${LATENCY}'`))).toEqual(['panel']);
    const t = open('obs-first-light');
    expect(sh(t, 'grafanactl resources pull dashboards')).toMatch(/^1 resource pulled, 0 errors\n {2}\.\/resources\/dashboards\.v1\.dashboard\.grafana\.app\/checkout-overview\.json$/);
    expect(sh(t, 'gcx resources validate')).toMatch(/checkout-overview\.json: valid/);
    // a hint points from gcx to the panel's query when the player has gcx but no panel yet
    const u = open('obs-first-light');
    for (const l of ['gcx dashboards list', 'gcx datasources list', 'ls', 'pwd']) run(u, l);
    expect(hintsOf(run(u, 'id'), 'obs-first-light')).toEqual(['hint.cli']);
  });
  it('Reading the stars with gcx: the 5xx query finds api-3, the decoys do not', () => {
    const s = open('obs-reading-stars');
    expect(done(run(s, `gcx datasources prometheus query 'sum by (instance) (rate(http_requests_total{code=~"5.."}[5m]))'`))).toEqual(['found']);
    const t = open('obs-reading-stars');
    const r = run(t, `gcx datasources prometheus query 'sum by (instance) (rate(http_requests_total[5m]))'`);
    expect(done(r)).toEqual([]);
    expect(hintsOf(r, 'obs-reading-stars')).toEqual(['hint.all']);
  });
  it('Logs in the dark with gcx and logcli: the streams, the filtered line, the fix (par)', () => {
    const s = open('obs-logs-dark');
    expect(sh(s, `logcli series '{env="prod"}'`)).toBe('{app="cart", env="prod"}\n{app="checkout", env="prod"}');
    const all = run(s, `gcx datasources loki query '{app="checkout"}'`);
    expect(done(all)).toEqual([]);
    expect(hintsOf(all, 'obs-logs-dark')).toEqual(['hint.limit']);
    expect(done(run(s, `gcx datasources loki query '{app="checkout"} |= "error"'`))).toEqual(['found']);
    saveFile(s, '/etc/checkout/checkout.env', file(s, '/etc/checkout/checkout.env').replace('payments.internl', 'payments.internal'));
    expect(run(s, 'systemctl restart checkout').won).toBe(true);
  });
  it('Night watch with promtool test rules and amtool: the team\'s test, the page, the rollback', () => {
    const FILE = '/etc/prometheus/rules/checkout.yml';
    const good = 'groups:\n  - name: checkout\n    rules:\n      - alert: CheckoutHighErrorRate\n        expr: sum(rate(http_requests_total{service="checkout",code=~"5.."}[5m])) / sum(rate(http_requests_total{service="checkout"}[5m])) > 0.05\n        for: 5m\n        labels:\n          severity: page\n        annotations:\n          summary: Checkout is failing requests\n';
    const s = open('obs-night-watch');
    saveFile(s, FILE, good);
    const t = run(s, 'promtool test rules ~/checkout_test.yml');
    expect(t.out).toEqual(['Processing test file: /home/dev/checkout_test.yml', '  SUCCESS', '']);
    expect(done(t)).toEqual(['written', 'tuned']);
    expect(done(run(s, 'curl -X POST localhost:9090/-/reload'))).toEqual(['written', 'tuned', 'loaded']);
    let paged = false;
    for (let i = 0; i < 15 && !paged; i++) paged = run(s, 'gcx alert instances list --datasource prometheus').out.join('\n').includes('firing');
    expect(paged).toBe(true);
    expect(sh(s, 'amtool alert query')).toMatch(/^CheckoutHighErrorRate +.* UTC +Checkout is failing requests +active$/m);
    saveFile(s, '/srv/checkout/VERSION', '1.41.0\n');
    run(s, 'systemctl restart checkout');
    let won = false;
    for (let i = 0; i < 15 && !won; i++) won = run(s, 'amtool alert query').won;
    expect(won).toBe(true);
    expect(sh(s, 'amtool alert query')).toBe('Alertname  Starts At  Summary  State');
  });
  it("Night watch: the team's test tells a noisy rule and a slow one, in promtool's words", () => {
    const FILE = '/etc/prometheus/rules/checkout.yml';
    const rule = (forDur: string, thr = '0.05') => `groups:\n  - name: checkout\n    rules:\n      - alert: CheckoutHighErrorRate\n        expr: sum(rate(http_requests_total{service="checkout",code=~"5.."}[5m])) / sum(rate(http_requests_total{service="checkout"}[5m])) > ${thr}\n        for: ${forDur}\n        labels:\n          severity: page\n        annotations:\n          summary: Checkout is failing requests\n`;
    const s = open('obs-night-watch');
    saveFile(s, FILE, rule('1m'));
    // pages on the backup blip: the normal night's group fails
    expect(sh(s, 'promtool test rules ~/checkout_test.yml')).toMatch(/FAILED:\n {4}name: a normal night with the backup blip,\n {4}alertname: CheckoutHighErrorRate, time: 1[2-7]m, \n {8}exp:\[\], \n {8}got:\[/);
    saveFile(s, FILE, rule('5m', '0.5'));
    expect(sh(s, 'promtool test rules ~/checkout_test.yml')).toMatch(/name: last week's incident,\n {4}alertname: CheckoutHighErrorRate, time: 25m, [\s\S]*got:\[\]/);
    // the hints point at the test file too
    expect(file(s, '/home/dev/README')).toMatch(/promtool test rules ~\/checkout_test\.yml/);
  });
  it('the quick commands suggest edit, never nano, and name the real tools', () => {
    for (const id of IDS.slice(0, 4)) {
      const quick = quest(id).scenario!.quick ?? [];
      expect(quick.join('\n'), id).not.toMatch(/\bnano\b/);
      expect(quick.join('\n'), id).toMatch(/\b(gcx|amtool|promtool|logcli)\b/);
    }
  });
});
