// The status tower's vendor-shaped command (src/sim/shell/towercli.ts) and its SQL subset
// (src/sim/logsql.ts): every subcommand, its --help, its errors, on the tower's real scenarios with the
// release flags statustower and observatory on. The quests played through it are in
// tests/quests/statustower.test.ts.

import { describe, expect, it } from 'vitest';
import type { ContentBundle } from '../../src/content/types';
import { releaseFlags } from '../../src/core/flags';
import { createTranslator } from '../../src/core/i18n';
import { like, parseSql, runSql, SqlError } from '../../src/sim/logsql';
import { createSession, run, type Session } from '../../src/sim/session';
import { COMMANDS, USAGE } from '../../src/sim/shell/commands';
import { sourceId } from '../../src/sim/shell/towercli';
import type { LogLine } from '../../src/sim/uptime';
import { loadContent } from '../../tools/content/load';
import { CONTENT_DIR, SCHEMA_DIR } from '../helpers';

let cached: ContentBundle | null = null;
const bundle = (): ContentBundle => {
  if (!cached) {
    const r = loadContent(CONTENT_DIR, SCHEMA_DIR, { release: releaseFlags(['observatory', 'statustower']) });
    if (!r.bundle) throw new Error(r.errors.join('\n'));
    cached = r.bundle;
  }
  return cached;
};
const open = (id: string, lang: 'en' | 'nl' = 'en'): Session => createSession(bundle().quests.find((q) => q.id === id)!.scenario!, { t: createTranslator(bundle().locales, lang), packages: bundle().packages });
const sh = (s: Session, line: string): string => run(s, line).out.join('\n');
const exit = (s: Session, line: string): number => run(s, line).exit;

describe('the command itself', () => {
  it('is in the unit tests\' build, with usage and a help line in both languages', () => {
    expect(COMMANDS['betterstack']).toBeDefined();
    expect(USAGE['betterstack']).toMatch(/^betterstack <command>/);
    for (const lang of ['en', 'nl'] as const) {
      const s = open('st-red-light', lang);
      expect(sh(s, 'help betterstack')).toMatch(/betterstack monitor list/);
      expect(sh(s, 'help')).toMatch(/\n {2}betterstack +/);
      expect(sh(s, 'man betterstack')).toMatch(/SYNOPSIS/);
    }
  });
  it('exists only where there are monitors', () => {
    const quest = bundle().quests.find((q) => q.scenario && !q.scenario.uptime)!;
    const s = createSession(quest.scenario!, { t: createTranslator(bundle().locales, 'en'), packages: bundle().packages });
    const r = run(s, 'betterstack monitor list');
    expect(r.exit).toBe(127);
    expect(r.out.join('\n')).toMatch(/command not found/);
    expect(sh(open('st-red-light'), 'which betterstack')).toMatch(/betterstack/);
  });
  it('--help at every level, and help <command>', () => {
    const s = open('st-honest-page');
    expect(sh(s, 'betterstack')).toMatch(/Usage:\n {2}betterstack <command> \[subcommand\] \[flags\]/);
    expect(sh(s, 'betterstack --help')).toMatch(/Commands:[\s\S]*monitor[\s\S]*console/);
    expect(sh(s, 'betterstack -h')).toBe(sh(s, 'betterstack --help'));
    for (const c of ['monitor', 'incident', 'on-call-schedule', 'status-page', 'status-report', 'status-update', 'source', 'tail', 'console', 'whoami', 'signin', 'signout', 'update']) {
      const h = sh(s, `betterstack ${c} --help`);
      expect(h, c).toMatch(new RegExp(`Usage:\\n {2}betterstack ${c}`));
      expect(sh(s, `betterstack help ${c}`), c).toBe(h);
    }
    expect(sh(s, 'betterstack monitor get --help')).toBe(sh(s, 'betterstack monitor --help'));
    expect(sh(s, 'betterstack monitor')).toBe(sh(s, 'betterstack monitor --help'));
  });
  it('unknown commands, subcommands and flags: an error, a suggestion, exit 1', () => {
    const s = open('st-honest-page');
    expect(sh(s, 'betterstack monitors')).toMatch(/^Error: unknown command "monitors" for "betterstack"\n\nDid you mean this\?\n +monitor\n/);
    expect(sh(s, 'betterstack incident ack 4211')).toMatch(/unknown command "ack" for "betterstack incident"[\s\S]*acknowledge/);
    expect(sh(s, 'betterstack monitor show checkout')).toMatch(/Did you mean this\?\n +get/);
    expect(sh(s, 'betterstack frobnicate')).toMatch(/^Error: unknown command "frobnicate" for "betterstack"\nRun 'betterstack --help' for usage\.$/);
    expect(sh(s, 'betterstack monitor list --colour')).toMatch(/^Error: unknown flag: --colour/);
    expect(sh(s, 'betterstack --nope')).toMatch(/^Error: unknown flag: --nope/);
    expect(sh(s, 'betterstack monitor --nope')).toMatch(/^Error: unknown flag: --nope/);
    expect(sh(s, 'betterstack terraform migrate')).toMatch(/not part of this simulation/);
    expect(sh(s, 'betterstack help help')).toBe(sh(s, 'betterstack --help'));
    // --json only where there is JSON to give: lists and get
    expect(sh(s, 'betterstack incident acknowledge 4211 --json')).toMatch(/^Error: unknown flag: --json/);
    expect(sh(s, 'betterstack status-page get --json')).toMatch(/^Error: unknown flag: --json/);
    expect(sh(s, 'betterstack tail shop --json')).toMatch(/unknown flag: --json|source "shop" not found/);
    expect(exit(s, 'betterstack frobnicate')).toBe(1);
  });
});

describe('monitor', () => {
  it('list: a table, the failing one counted; --json', () => {
    const s = open('st-red-light');
    const out = sh(s, 'betterstack monitor list');
    expect(out).toMatch(/^ID +NAME +STATUS +LAST CHECKED +RESPONSE/);
    expect(out).toMatch(/checkout +Checkout +down .*502 Bad Gateway/);
    expect(out).toMatch(/search +Search +degraded .*1840 ms \(slow\)/);
    expect(out).toMatch(/blog +Blog +paused +- +maintenance window/);
    expect(out).toMatch(/1 monitor is down/);
    const rows = JSON.parse(sh(s, 'betterstack monitor list --json')) as { id: string; status: string; error: string | null }[];
    expect(rows.find((r) => r.id === 'checkout')).toMatchObject({ status: 'down', error: '502 Bad Gateway' });
    expect(rows).toHaveLength(5);
  });
  it('get: the address, the status and the checks per region; it counts as viewed', () => {
    const s = open('st-red-light');
    const out = sh(s, 'betterstack monitor get checkout');
    expect(out).toMatch(/^Checkout \(checkout\)\n {2}URL +https:\/\/shop\.example\.invalid\/checkout/);
    expect(out).toMatch(/Status +down, since/);
    expect(out).toMatch(/ams +failed: 502 Bad Gateway/);
    expect(out).toMatch(/nyc +failed: 502 Bad Gateway/);
    expect(s.state.uptime!.viewed).toContain('checkout');
    expect(JSON.parse(sh(s, 'betterstack monitor get search --json'))).toMatchObject({ id: 'search', status: 'degraded', check_frequency: 30 });
    expect(sh(s, 'betterstack monitor get payments')).toMatch(/^Error: monitor "payments" not found \(404\)\. Monitor IDs here: storefront, checkout, search, images, blog/);
    expect(sh(s, 'betterstack monitor get')).toMatch(/needs a monitor ID/);
    expect(sh(s, 'betterstack monitor get a b')).toMatch(/takes one monitor ID/);
  });
  it('create: a monitor that then shows in the list; bad types and addresses are refused', () => {
    const s = open('st-red-light');
    expect(sh(s, 'betterstack monitor create --monitor-type status --url https://api.shop.example.invalid/health --name API')).toMatch(/^Created monitor api \(API\)\./);
    expect(sh(s, 'betterstack monitor list')).toMatch(/\napi +API +up /);
    expect(sh(s, 'betterstack monitor create --url https://api.shop.example.invalid/health --name API')).toMatch(/Created monitor api-2/);
    expect(sh(s, 'monitors')).toMatch(/\napi +up /);
    expect(sh(s, 'betterstack monitor create --monitor-type status')).toMatch(/required flag "url" not set/);
    expect(sh(s, 'betterstack monitor create --monitor-type banana --url https://x.example.invalid/')).toMatch(/invalid value "banana" for --monitor-type/);
    expect(sh(s, 'betterstack monitor create --monitor-type ping --url https://x.example.invalid/')).toMatch(/web addresses only/);
    expect(sh(s, 'betterstack monitor create --url ftp://x')).toMatch(/give a web address/);
    expect(sh(s, 'betterstack monitor create --url https://x.example.invalid/ --check-frequency 60')).toMatch(/unknown flag: --check-frequency/);
  });
  it('pause, resume and update --paused', () => {
    const s = open('st-red-light');
    expect(sh(s, 'betterstack monitor pause images')).toMatch(/Monitor images paused/);
    expect(sh(s, 'betterstack monitor list')).toMatch(/images +Images +paused +- +paused by you/);
    expect(sh(s, 'monitors show images')).toMatch(/Status +paused \(paused by you\)/);
    expect(sh(s, 'betterstack monitor resume blog')).toMatch(/Monitor blog resumed/);
    expect(sh(s, 'betterstack monitor list')).toMatch(/blog +Blog +up /);
    expect(sh(s, 'betterstack monitor update images --paused false')).toMatch(/resumed/);
    expect(sh(s, 'betterstack monitor update images --paused maybe')).toMatch(/invalid value "maybe" for --paused/);
    expect(sh(s, 'betterstack monitor update images')).toMatch(/nothing to update/);
    expect(sh(s, 'betterstack monitor update images --paused')).toMatch(/flag needs an argument: --paused/);
    // a pause stops the checks, not the outage: the status page still knows checkout is down
    const h = open('st-honest-page');
    run(h, 'betterstack monitor pause checkout');
    expect(sh(h, 'betterstack monitor list')).toMatch(/checkout +Checkout +paused/);
    run(h, 'betterstack status-report create --title "Checkout" --resource checkout --status downtime --message "On it."');
    expect(sh(h, 'betterstack status-update create 9101 --resource checkout --status resolved --message "Done?"')).toMatch(/Note: a monitor still fails its checks/);
    expect(sh(h, 'betterstack status-page get')).toMatch(/Checkout +checkout +Downtime \(automatic: its monitor fails\)/);
  });
});

describe('incident and on-call-schedule', () => {
  it('list, get, acknowledge, resolve (refused while the monitor fails)', () => {
    const s = open('st-honest-page');
    expect(sh(s, 'betterstack incident list')).toMatch(/^ID +NAME +CAUSE +STATUS +STARTED +ON CALL\n4211 +Checkout is down +connection refused +started +4m ago +paging you/);
    expect(JSON.parse(sh(s, 'betterstack incident list --json'))[0]).toMatchObject({ id: '4211', status: 'triggered', acknowledged_by: null });
    expect(sh(s, 'betterstack incident get 4211')).toMatch(/Status +started, not acknowledged/);
    expect(sh(s, 'betterstack incident acknowledge 4211')).toMatch(/^Incident 4211 acknowledged by you/);
    expect(sh(s, 'betterstack incident acknowledge 4211')).toMatch(/already acknowledged/);
    expect(sh(s, 'betterstack incident get 4211')).toMatch(/Acknowledged +\S+ \S+ by you/);
    const r = run(s, 'betterstack incident resolve 4211');
    expect(r.exit).toBe(1);
    expect(r.out.join('\n')).toMatch(/^Error: incident 4211: Checkout still fails its checks \(connection refused\)/);
    // checkout passes again: the incident resolves itself, and says so
    const fix = run(s, 'systemctl restart shop');
    expect(fix.events.map((e) => e.id)).toContain('uptime.4211.resolved');
    expect(sh(s, 'betterstack incident resolve 4211')).toMatch(/already resolved: it resolved itself at \S+, when Checkout passed its checks again/);
    expect(sh(s, 'betterstack incident get 4211')).toMatch(/Resolved +\S+ \S+, by itself: checkout passed its checks again/);
    expect(JSON.parse(sh(s, 'betterstack incident get 4211 --json'))).toMatchObject({ status: 'resolved', resolved_by: 'automatically (the monitor passed again)' });
    expect(sh(s, 'incident show 4211')).toMatch(/Resolved +\S+, by itself/);
    expect(sh(s, 'betterstack incident get 9999')).toMatch(/^Error: incident "9999" not found \(404\)\. Incident IDs here: 4211/);
    expect(sh(s, 'betterstack incident acknowledge')).toMatch(/takes one incident ID; betterstack incident list shows them/);
  });
  it('a machine without incidents says so', () => {
    expect(sh(open('st-red-light'), 'betterstack incident list')).toBe('No incidents.');
    expect(sh(open('st-red-light'), 'betterstack incident list --json')).toBe('[]');
  });
  it('on-call-schedule list: you now, and who comes next', () => {
    const s = open('st-honest-page');
    expect(sh(s, 'betterstack on-call-schedule list')).toMatch(/Primary +dev \(you\) +Sam \(next on call\)/);
    expect(JSON.parse(sh(s, 'betterstack on-call-schedule list --json'))[0]).toMatchObject({ on_call_now: 'dev (you)' });
  });
});

// Quest 3's model (Mark, 10 Dec 2026): a status report holds status updates; each resource is resolved,
// degraded or downtime; investigating goes in the message; subscribers only with --notify; a resource
// colours with its monitor by itself.
describe('status-page, status-report and status-update', () => {
  const CREATE = 'betterstack status-report create --title "Checkout errors" --resource checkout --status downtime --message "We\'re investigating failed payments."';
  it('list and get: each resource with its ID; red by itself while its monitor fails, with no words', () => {
    const s = open('st-honest-page');
    expect(sh(s, 'betterstack status-page list')).toMatch(/shop-status +Shop status +https:\/\/status\.shop\.example\.invalid\/ +downtime/);
    const page = sh(s, 'betterstack status-page get');
    expect(page).toMatch(/RESOURCE +ID +STATUS\n +Storefront +storefront +Operational\n +Checkout +checkout +Downtime \(automatic: its monitor fails\)/);
    expect(page).toMatch(/Checkout shows downtime by itself, from the monitor\. Visitors see the red, but no word from you yet/);
    expect(page).not.toMatch(/UPDATES/);
    expect(sh(s, 'betterstack status-page get shop-status')).toBe(page);
    expect(sh(s, 'betterstack status-page get other')).toMatch(/status page "other" not found/);
    expect(sh(open('st-red-light'), 'betterstack status-page list')).toBe('No status pages.');
    // the red goes away by itself once the monitor passes again
    run(s, 'systemctl restart shop');
    expect(sh(s, 'betterstack status-page get')).toMatch(/Checkout +checkout +Operational[\s\S]*All systems operational\./);
  });
  it('status-report create: a report with its first update; notify is off unless --notify', () => {
    const s = open('st-honest-page');
    const out = sh(s, CREATE);
    expect(out).toMatch(/^Created status report 9101 "Checkout errors" on https:\/\/status\.shop\.example\.invalid\/: Checkout downtime\./);
    expect(out).toMatch(/Message: We're investigating failed payments\./);
    expect(out).toMatch(/Subscribers are not notified \(add --notify to email them\)\./);
    expect(out).toMatch(/Next updates: betterstack status-update create 9101 --resource <id>/);
    const page = sh(s, 'betterstack status-page get');
    expect(page).toMatch(/Checkout +checkout +Downtime\n/);
    expect(page).toMatch(/Open report 9101 "Checkout errors" \(downtime\): We're investigating failed payments\./);
    expect(page).toMatch(/UPDATES \(newest first\)\n +\S+ +Downtime +We're investigating/);
    expect(sh(s, 'betterstack status-report list')).toMatch(/^ID +TITLE +STATE +STARTED +UPDATES\n9101 +Checkout errors +downtime +\S+ \S+ +1$/);
    expect(JSON.parse(sh(s, 'betterstack status-report list --json'))[0]).toMatchObject({ id: '9101', report_type: 'manual', aggregate_state: 'downtime', resolved_at: null });
    // one open report at a time here: the next words go to it as an update
    expect(sh(s, CREATE)).toMatch(/^Error: report 9101 \("Checkout errors"\) is still open on this page\.\nPost the next update to it: betterstack status-update create 9101/);
    const n = open('st-honest-page');
    expect(sh(n, `${CREATE} --notify`)).toMatch(/Subscribers are notified by email\./);
    expect(JSON.parse(sh(n, 'betterstack status-report get 9101 --json')).status_updates[0]).toMatchObject({ notify_subscribers: true, affected_resources: [{ status_page_resource_id: 'checkout', status: 'downtime' }] });
  });
  it('status-update create: the resources named change, the report resolves when none is left down', () => {
    const s = open('st-honest-page');
    run(s, 'betterstack status-report create --title "Shop trouble" --resource checkout,storefront --status degraded --message "Some pages are slow."');
    expect(sh(s, 'betterstack status-page get')).toMatch(/Storefront +storefront +Degraded\n +Checkout +checkout +Degraded/);
    expect(sh(s, 'betterstack status-update create 9101 --resource Checkout --status downtime --message "Checkout fails; investigating."')).toMatch(/Checkout downtime\.[\s\S]*Report 9101 stays open \(downtime\)\./);
    expect(sh(s, 'betterstack status-update create 9101 --resource storefront --status resolved --message "The storefront is fine."')).toMatch(/Report 9101 stays open \(downtime\)\./);
    expect(sh(s, 'betterstack status-page get')).toMatch(/Storefront +storefront +Operational\n +Checkout +checkout +Downtime/);
    run(s, 'systemctl restart shop');
    const r = sh(s, 'betterstack status-update create 9101 --resource checkout --status resolved --message "Checkout works again."');
    expect(r).toMatch(/Report 9101 is resolved: every resource in it is back\./);
    expect(r).not.toMatch(/Note:/);
    expect(sh(s, 'betterstack status-page get')).toMatch(/All systems operational\.\n\nUPDATES \(newest first\)\n +\S+ +Resolved +Checkout works again\./);
    expect(sh(s, 'betterstack status-update list 9101')).toMatch(/^ID +PUBLISHED +RESOURCES +NOTIFIED +MESSAGE\n9101-1 [\s\S]*9101-4 +\S+ \S+ +checkout resolved +no +Checkout works again\.$/);
    expect(sh(s, 'betterstack status-report get 9101')).toMatch(/^Status report 9101: Shop trouble\n +State +resolved, since \S+ \S+\n +Resources +checkout resolved, storefront resolved/);
    // a resolved report takes an update again (it reopens), and a new report may start
    expect(sh(s, 'betterstack status-update create 9101 --resource checkout --status degraded --message "Slow again."')).toMatch(/stays open \(degraded\)/);
  });
  it('a resolved update while the monitor still fails goes out, with a note', () => {
    const s = open('st-honest-page');
    run(s, CREATE);
    expect(sh(s, 'betterstack status-update create 9101 --resource checkout --status resolved --message "Early."')).toMatch(/Note: a monitor still fails its checks \(betterstack monitor list\)/);
    expect(sh(s, 'betterstack status-page get')).toMatch(/Checkout +checkout +Downtime \(automatic/);
  });
  it('refuses the classic words as a status and explains where they go; and other mistakes', () => {
    const s = open('st-honest-page');
    for (const w of ['investigating', 'identified', 'monitoring']) {
      const out = sh(s, `betterstack status-report create --title "x" --resource checkout --status ${w} --message "x"`);
      expect(out, w).toMatch(new RegExp(`^Error: invalid value "${w}" for --status: one of downtime, degraded, resolved\\n.*"${w}" is what you are doing, so it goes in --message`));
    }
    expect(sh(s, 'betterstack status-report create --title "x" --resource checkout --status panicking --message "x"')).toMatch(/invalid value "panicking"[^\n]*\n?$/);
    expect(sh(s, 'betterstack status-report create --resource checkout --status downtime --message "x"')).toMatch(/required flag "title" not set/);
    expect(sh(s, 'betterstack status-report create --title "x" --status downtime --message "x"')).toMatch(/required flag "resource" not set: which resource the update is about\. Resources here: storefront, checkout/);
    expect(sh(s, 'betterstack status-report create --title "x" --resource checkout --message "x"')).toMatch(/required flag "status" not set: downtime, degraded, resolved/);
    expect(sh(s, 'betterstack status-report create --title "x" --resource checkout --status downtime')).toMatch(/required flag "message" not set/);
    expect(sh(s, 'betterstack status-report create --title "x" --resource payments --status downtime --message "x"')).toMatch(/resource "payments" not found \(404\) on shop-status\. Resources here: storefront, checkout/);
    expect(sh(s, 'betterstack status-report create --title "x" --resource checkout --status downtime --message "x" --report-type maintenance')).toMatch(/manual reports only/);
    expect(sh(s, 'betterstack status-report create --title "x" --resource checkout --status downtime --message "x" --notify=yes')).toMatch(/^Error: flag --notify takes no value/);
    expect(sh(s, 'betterstack status-report create --title "x" --resource checkout --status operational --message "x"')).toMatch(/A resource that works again is resolved: --status resolved\./);
    expect(sh(s, 'betterstack status-report create --title "x" --resource checkout --status down --message "x"')).toMatch(/--status downtime\./);
    expect(sh(s, 'betterstack status-report create --title "x" --resource checkout --status downtime --message Investigating failed payments')).toMatch(/^Error: unexpected argument "failed": put the whole message in quotes/);
    expect(sh(s, 'betterstack status-update create --resource checkout --status resolved --message "x"')).toMatch(/needs a report ID; no reports yet/);
    expect(sh(s, 'betterstack status-update create 1 --resource checkout --status resolved --message "x"')).toMatch(/status report "1" not found/);
    expect(sh(s, 'betterstack status-report list')).toMatch(/No reports on shop-status yet/);
    expect(sh(s, 'betterstack status-report get 9101')).toMatch(/not found/);
    expect(sh(s, 'betterstack status-reports list')).toMatch(/Did you mean this\?\n +status-report/);
    expect(exit(s, 'betterstack status-update create 1 --resource checkout --status resolved --message "x"')).toBe(1);
  });
  it('one open report at a time: an update to another report is refused while one is open', () => {
    const s = open('st-honest-page');
    run(s, 'betterstack status-report create --title "Old" --resource storefront --status degraded --message "Slow."');
    run(s, 'betterstack status-update create 9101 --resource storefront --status resolved --message "Fine."');
    run(s, CREATE);
    for (const st of ['resolved', 'downtime']) {
      const r = run(s, `betterstack status-update create 9101 --resource storefront --status ${st} --message "x"`);
      expect(r.exit, st).toBe(1);
      expect(r.out.join('\n'), st).toMatch(/report 9102 \("Checkout errors"\) is the open one on this page; post to it instead/);
    }
    expect(sh(s, 'betterstack status-page list')).toMatch(/downtime/);
    expect(sh(s, 'betterstack status-report list')).toMatch(/9101 +Old +resolved[\s\S]*9102 +Checkout errors +downtime/);
  });
  it('a report about a healthy part only does not tell anyone about the outage', () => {
    const s = open('st-honest-page');
    const out = sh(s, 'betterstack status-report create --title "Slow" --resource storefront --status degraded --message "Pages are slow."');
    expect(out).toMatch(/Note: Checkout is down but not in this report: its visitors get no word\./);
    // the automatic downtime is never hidden behind a milder report
    expect(sh(s, 'betterstack status-page list')).toMatch(/shop-status .* downtime$/m);
    expect(sh(s, 'betterstack status-page get')).toMatch(/Storefront +storefront +Degraded\n +Checkout +checkout +Downtime \(automatic/);
  });
  it('a report created resolved while a monitor fails says so', () => {
    const s = open('st-honest-page');
    expect(sh(s, 'betterstack status-report create --title "x" --resource checkout --status resolved --message "Fine."')).toMatch(/Note: a monitor still fails its checks/);
  });
  it('the classic words after a partial resolve keep each resource as it was', () => {
    const s = open('st-honest-page');
    run(s, 'betterstack status-report create --title "Shop" --resource checkout --status degraded --message "Slow."');
    run(s, 'betterstack status-update create 9101 --resource storefront --status downtime --message "Storefront too."');
    run(s, 'betterstack status-update create 9101 --resource storefront --status resolved --message "Storefront is back."');
    run(s, 'statuspage post monitoring "A fix is out."');
    expect(JSON.parse(sh(s, 'betterstack status-report get 9101 --json')).affected_resources).toEqual([{ status_page_resource_id: 'checkout', status: 'degraded' }, { status_page_resource_id: 'storefront', status: 'resolved' }]);
    expect(sh(s, 'betterstack status-page get')).toMatch(/Storefront +storefront +Operational\n +Checkout +checkout +Monitoring/);
  });
  it('--json on status-update list and status-page list', () => {
    const s = open('st-honest-page');
    run(s, `${CREATE} --notify`);
    expect(JSON.parse(sh(s, 'betterstack status-update list 9101 --json'))).toEqual([expect.objectContaining({ id: '9101-1', affected_resources: { checkout: 'downtime' }, notify_subscribers: true, message: "We're investigating failed payments." })]);
    expect(JSON.parse(sh(s, 'betterstack status-page list --json'))[0]).toMatchObject({ id: 'shop-status', status: 'downtime', reports: 1 });
  });
  it('a machine kept from before reports: an open classic incident is closed the classic way first', () => {
    const s = open('st-honest-page');
    const u = s.state.uptime!;
    u.page = { status: 'investigating', affected: ['Checkout'], updates: [{ at: 0, status: 'investigating', text: 'Looking.', whileDown: true }] };
    expect(sh(s, 'betterstack status-report list')).toMatch(/No reports on shop-status yet/);
    expect(sh(s, CREATE)).toMatch(/^Error: the page has an open incident posted with statuspage post; close it first/);
    expect(sh(s, 'betterstack status-page get')).toMatch(/Checkout +checkout +Investigating[\s\S]*Incident: Looking\./);
    run(s, 'systemctl restart shop');
    expect(sh(s, 'statuspage resolve "Fixed."')).toMatch(/Resolved: Fixed\./);
    expect(sh(s, 'betterstack status-report list')).toMatch(/9101 +Fixed\. +resolved/);
  });
  it('the short statuspage and the reports share one page', () => {
    const s = open('st-honest-page');
    expect(sh(s, 'statuspage')).toMatch(/Checkout +Downtime \(automatic\)[\s\S]*no word from you yet: statuspage post/);
    run(s, 'statuspage post investigating "Checkout fails; we are on it."');
    expect(sh(s, 'betterstack status-report list')).toMatch(/9101 +Checkout fails; we are on it\. +downtime/);
    expect(sh(s, 'betterstack status-page get')).toMatch(/Checkout +checkout +Investigating/);
    run(s, 'systemctl restart shop');
    expect(sh(s, 'betterstack status-update create 9101 --resource checkout --status resolved --message "Fixed."')).toMatch(/Report 9101 is resolved/);
    expect(sh(s, 'statuspage')).toMatch(/All systems operational\.[\s\S]*Resolved +Fixed\./);
  });
});

describe('source, tail and console', () => {
  it('source list: names, steady IDs and lines', () => {
    const s = open('st-needle');
    const out = sh(s, 'betterstack source list');
    expect(out).toMatch(new RegExp(`${sourceId('shop')} +shop +\\d+`));
    expect(out).toMatch(/nginx +\d{3}/);
    expect(sourceId('shop')).toMatch(/^\d{6}$/);
    expect(sourceId('shop')).toBe(sourceId('shop'));
    expect(JSON.parse(sh(s, 'betterstack source list --json')).map((x: { name: string }) => x.name)).toEqual(['db', 'nginx', 'search', 'shop', 'worker']);
  });
  it('tail: the newest lines of one source, by name or ID; -n; it counts as a log view', () => {
    const s = open('st-needle');
    const out = run(s, 'betterstack tail nginx').out;
    expect(out).toHaveLength(20);
    expect(out.every((l) => /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d {2}(ERROR|INFO) /.test(l))).toBe(true);
    expect(s.state.uptime!.searches).toBe(1);
    expect(s.state.uptime!.limited).toBe(true);
    expect(run(s, `betterstack tail ${sourceId('db')} -n 3`).out).toHaveLength(3);
    expect(run(s, 'betterstack tail db -5').out).toHaveLength(5);
    expect(sh(s, 'betterstack tail shop -n 40')).toMatch(/FATAL +cannot open database: dial tcp 127\.0\.0\.1:5433/);
    expect(sh(s, 'betterstack tail mail')).toMatch(/source "mail" not found \(404\)\. Sources here: db \(\d+\), nginx/);
    expect(sh(s, 'betterstack tail')).toMatch(/needs a source/);
    expect(sh(s, 'betterstack tail shop -n 0')).toMatch(/from 1 to 500/);
  });
  it('tail -f follows for a while, printed line by line, and says it stopped', () => {
    const s = open('st-needle');
    const r = run(s, 'betterstack tail nginx -f');
    expect(r.ui?.paced).toBe(true);
    expect(r.out.length).toBeGreaterThan(20);
    expect(r.out.at(-1)).toMatch(/^-- followed nginx for 30s of game time \(\d+ new lines?\)/);
    expect(run(s, 'betterstack tail nginx --follow').ui?.paced).toBe(true);
  });
  it('console: SQL over one source, from -q, after the source, or on stdin', () => {
    const s = open('st-needle');
    const q = "SELECT dt, level, message FROM logs WHERE level = 'fatal'";
    const out = sh(s, `betterstack console shop -q "${q}"`);
    expect(out).toMatch(/^dt +level +message\n\S+ \S+ +fatal +cannot open database: dial tcp 127\.0\.0\.1:5433: connect: connection refused\n\n1 row\.$/);
    expect(sh(s, `betterstack console shop "${q}"`)).toBe(out);
    expect(sh(s, `echo "${q}" | betterstack console shop`)).toBe(out);
    expect(sh(s, `betterstack console ${sourceId('shop')} --query "${q.replace('logs', 'shop')}"`)).toBe(out);
    expect(sh(s, `betterstack console nginx -q "SELECT count(*) FROM logs WHERE message LIKE '%refused%'"`)).toMatch(/^count\(\)\n\d+\n\n1 row\.$/);
    expect(sh(s, `betterstack console db -q "SELECT dt, message FROM logs ORDER BY dt DESC LIMIT 2"`)).toMatch(/checkpoint complete[\s\S]*\n\n2 of \d+ rows \(LIMIT 2\)\.$/);
    expect(sh(s, `betterstack console nginx -q "SELECT level, status FROM logs WHERE status >= 500 LIMIT 1"`)).toMatch(/error +502/);
    expect(sh(s, `betterstack console shop -q "SELECT message FROM logs WHERE message ILIKE '%DATABASE%' AND NOT level = 'info'"`)).toMatch(/dial tcp/);
    expect(sh(s, 'betterstack console shop -q "SELECT * FROM logs WHERE level = \'FATAL\'"')).toMatch(/dt +source +level +message +status[\s\S]*fatal/);
    expect(sh(s, 'betterstack console shop --start-time now-30m -q "SELECT count(*) FROM logs"')).toMatch(/^count\(\)\n\d+/);
  });
  it('console without a query says how to give one; a bad query is explained', () => {
    const s = open('st-needle');
    expect(sh(s, 'betterstack console shop')).toMatch(/no interactive console: give the query with -q/);
    for (const [q, why] of [
      ["SELECT dt FROM logs WHERE colour = 'x'", /unknown column colour; columns here: dt, source, level, message, raw, status/],
      ['SELECT dt FROM mail', /unknown table mail: this console reads one source, as FROM logs or FROM shop/],
      ['SELECT dt FROM logs WHERE level = fatal', /fatal: a text value takes single quotes/],
      ["SELECT dt FROM logs WHERE message LIKE '%x", /is not closed/],
      ['DELETE FROM logs', /expected SELECT at the start/],
      ['SELECT dt FROM logs GROUP BY level', /SELECT \.\.\. FROM \.\.\. WHERE \.\.\. ORDER BY \.\.\. LIMIT only/],
      ['SELECT dt FROM logs LIMIT lots', /LIMIT takes a whole number/],
    ] as const) {
      const r = run(s, `betterstack console shop -q "${q}"`);
      expect(r.exit, q).toBe(1);
      expect(r.out.join('\n'), q).toMatch(/^Error: query failed: /);
      expect(r.out.join('\n'), q).toMatch(why);
    }
    expect(sh(s, 'betterstack console shop --start-time yesterday -q "SELECT dt FROM logs"')).toMatch(/invalid value "yesterday" for --start-time/);
    expect(sh(s, 'betterstack console shop --start-time now-24h -q "SELECT count(*) FROM logs"')).toMatch(/kept for 6h here/);
    expect(sh(s, 'betterstack console shop --start-time now-999999999999999999999d')).toMatch(/invalid value .* for --start-time|the last 6h/);
    expect(sh(s, 'betterstack console shop --start-time now-10s')).toMatch(/the last 1m/);
    const deep = `SELECT dt FROM logs WHERE ${'('.repeat(200)}level = 'x'${')'.repeat(200)}`;
    expect(sh(s, `betterstack console shop -q "${deep}"`)).toMatch(/^Error: query failed: the WHERE nests deeper than 32/);
  });
  it('a machine without logs has no sources', () => {
    const s = open('st-red-light');
    expect(sh(s, 'betterstack source list')).toBe('No log sources.');
    expect(sh(s, 'betterstack tail shop')).toMatch(/This team has no log sources/);
  });
});

describe('the account', () => {
  it('whoami, signout (then everything asks for a sign-in), signin, a token, update', () => {
    const s = open('st-red-light');
    expect(sh(s, 'betterstack whoami')).toMatch(/^dev \(dev@shop\.example\.invalid\)\nTeams: Shop on-call/);
    expect(sh(s, 'betterstack signout')).toMatch(/Signed out/);
    expect(sh(s, 'betterstack monitor list')).toMatch(/^Error: not signed in\. Run 'betterstack signin', or set BETTERSTACK_API_TOKEN\./);
    expect(sh(s, 'monitors')).toMatch(/checkout +DOWN/); // the short form is the game's own and needs no sign-in
    run(s, 'export BETTERSTACK_API_TOKEN=abc');
    expect(sh(s, 'betterstack monitor list')).toMatch(/checkout +Checkout +down/);
    run(s, 'unset BETTERSTACK_API_TOKEN');
    expect(sh(s, 'betterstack signin')).toMatch(/^Signed in as dev/);
    expect(sh(s, 'betterstack monitor list')).toMatch(/checkout +Checkout +down/);
    expect(sh(s, 'betterstack signin')).toMatch(/^Already signed in/);
    expect(sh(s, 'betterstack update')).toMatch(/up to date/);
    expect(sh(s, 'betterstack --version')).toMatch(/simulated/);
  });
});

describe('the SQL subset', () => {
  const L = (over: Partial<LogLine>): LogLine => ({ t: 1000, source: 'shop', level: 'info', text: 'order placed', fields: { status: 200 }, ...over });
  const lines = [L({ t: 1 }), L({ t: 2, level: 'fatal', text: 'dial tcp 127.0.0.1:5433 refused', fields: { status: 502 } }), L({ t: 3, level: 'warn', text: 'restarting (attempt 1)' })];
  const q = (sql: string) => runSql(parseSql(sql), lines, ['logs'], (t) => `t${t}`);
  it('SELECT, WHERE with = != < > LIKE ILIKE NOT AND OR and brackets, ORDER BY, LIMIT, count(*)', () => {
    expect(q("SELECT message FROM logs WHERE level = 'fatal'").rows.map((r) => r['message'])).toEqual(['dial tcp 127.0.0.1:5433 refused']);
    expect(q("SELECT dt FROM logs WHERE level != 'info'").rows).toHaveLength(2);
    expect(q("SELECT dt FROM logs WHERE level <> 'info'").rows).toHaveLength(2);
    expect(q('SELECT dt FROM logs WHERE status >= 500').rows).toHaveLength(1);
    expect(q('SELECT dt FROM logs WHERE status < 500').rows).toHaveLength(2);
    expect(q("SELECT dt FROM logs WHERE message LIKE '%5433%'").rows).toHaveLength(1);
    expect(q("SELECT dt FROM logs WHERE message LIKE '%DIAL%'").rows).toHaveLength(0);
    expect(q("SELECT dt FROM logs WHERE message ILIKE '%DIAL%'").rows).toHaveLength(1);
    expect(q("SELECT dt FROM logs WHERE message NOT LIKE 'order%'").rows).toHaveLength(2);
    expect(q("SELECT dt FROM logs WHERE NOT (level = 'info' OR level = 'warn')").rows).toHaveLength(1);
    expect(q("SELECT dt FROM logs WHERE level = 'info' OR level = 'warn' AND status = 502").rows).toHaveLength(1);
    expect(q('SELECT dt FROM logs ORDER BY dt DESC LIMIT 1').rows[0]!['dt']).toBe(3);
    expect(q('SELECT level, dt FROM logs ORDER BY level ASC, dt DESC').rows.map((r) => r['level'])).toEqual(['fatal', 'info', 'warn']);
    expect(q('SELECT count(*) FROM logs WHERE status = 200').rows).toEqual([{ 'count()': 2 }]);
    expect(q('SELECT * FROM logs;').columns).toEqual(['dt', 'source', 'level', 'message', 'status']);
    expect(q("select dt from logs where message like 'order%' limit 5").rows).toHaveLength(1);
    expect(q("SELECT raw FROM logs WHERE raw LIKE '%status=502%'").rows).toHaveLength(1);
    expect(q("SELECT message FROM logs WHERE message = 'it''s'").rows).toHaveLength(0);
  });
  it('refuses what it cannot run, with a reason', () => {
    for (const [sql, why] of [
      ['', /an empty query/],
      ['SELECT', /expected a column name/],
      ['SELECT dt', /expected FROM after the columns/],
      ['SELECT dt FROM', /expected a table after FROM/],
      ['SELECT dt FROM logs WHERE', /expected a column name/],
      ['SELECT dt FROM logs WHERE (level = \'x\'', /a \( is not closed/],
      ['SELECT dt FROM logs WHERE level', /expected a comparison/],
      ['SELECT dt FROM logs WHERE message LIKE 5', /LIKE takes a pattern in single quotes/],
      ['SELECT dt FROM logs WHERE message = "x"', /single quotes here/],
      ['SELECT count(dt) FROM logs', /only count\(\*\)/],
      ['SELECT dt FROM logs LIMIT 0', /LIMIT takes a whole number/],
      ['SELECT dt FROM logs ORDER dt', /expected BY after ORDER/],
      ['SELECT dt FROM logs WHERE message NOT = 1', /expected LIKE or ILIKE after NOT/],
      ['SELECT dt FROM logs # x', /unexpected "#"/],
    ] as const) expect(() => parseSql(sql), sql).toThrow(why);
    expect(() => q('SELECT dt FROM logs WHERE dt > 5')).toThrow(/dt is a time/);
    expect(() => q("SELECT dt FROM logs WHERE status = 'abc'")).toThrow(/compare it with a number/);
    expect(() => q("SELECT dt FROM logs WHERE status = ''")).toThrow(/compare it with a number/);
    expect(() => q("SELECT dt FROM logs WHERE dt LIKE '%08%'")).toThrow(/dt is a time/);
    expect(() => parseSql(`SELECT dt FROM logs WHERE ${'NOT '.repeat(100)}level = 'x'`)).toThrow(/nests deeper/);
    expect(() => q('SELECT dt FROM logs LIMIT 5000')).toThrow(/at most 1000/);
    expect(() => q('SELECT nope FROM logs')).toThrow(SqlError);
  });
  it('LIKE matches in linear time: % runs and an impossible tail return at once', () => {
    expect(like('a%b_c', 'axxbyc', false)).toBe(true);
    expect(like('a%b_c', 'axxbyyc', false)).toBe(false);
    expect(like('%', '', false)).toBe(true);
    const long = 'connect() failed (111: Connection refused) while connecting to upstream'.repeat(5);
    const t0 = Date.now();
    for (let i = 0; i < 2000; i++) expect(like('%a%b%c%d%e%f%Z', long, true)).toBe(false);
    expect(Date.now() - t0).toBeLessThan(2000);
  });
});
