// The status tower's quests (REVIEW-betterstack.md), played in the simulator on the real content with
// the release flags statustower and observatory on (the tower is reached through Observatory Hill): a
// good play within par, the decoys refused, the hints after failed attempts, and the flag-off build.

import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { ContentBundle, QuestEntry } from '../../src/content/types';
import { releaseFlags } from '../../src/core/flags';
import { createTranslator } from '../../src/core/i18n';
import { stateOf } from '../../src/core/game';
import { newGame } from '../../src/core/save';
import { conversation } from '../../src/core/talk';
import { createSession, run, type RunResult, saveFile, type Session } from '../../src/sim/session';
import { isSolid, readMap } from '../../src/world/grid';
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
const quest = (id: string): QuestEntry => bundle().quests.find((q) => q.id === id)!;
const open = (id: string, hintBoost = 0): Session => createSession(quest(id).scenario!, { t: createTranslator(bundle().locales, 'en'), hintBoost, packages: bundle().packages });
const sh = (s: Session, line: string): string => run(s, line).out.join('\n');
const done = (r: RunResult): string[] => r.objectives.filter((o) => o.done).map((o) => o.id);
const file = (s: Session, p: string): string => (s.state.fs[p] as { content: string }).content;
const hintsOf = (r: RunResult, id: string): string[] => r.hints.map((h) => h.replace(`quest.${id}.`, ''));
const IDS = ['st-red-light', 'st-needle', 'st-honest-page'];

/** Par as tests/quests/par.test.ts holds it: not below the reference solution, at most 4 above it. */
function parFits(id: string, commands: number): void {
  const par = quest(id).scenario!.par!;
  expect(par, `${id} par`).toBeGreaterThanOrEqual(commands);
  expect(par - commands, `${id} par slack`).toBeLessThanOrEqual(4);
}

describe('the status tower quests in the bundle', () => {
  it('are three folders behind the flag, given by Uma: Red light first, the other two after it', () => {
    for (const id of IDS) {
      expect(quest(id).quest).toMatchObject({ release: 'statustower', giver: 'uma', stage: 'junior', branch: 'incident' });
      expect(quest(id).quest.start.map).toBe('status-tower');
    }
    const g = newGame('en', 1);
    expect(IDS.map((id) => stateOf(g, bundle(), id))).toEqual(['available', 'locked', 'locked']);
    expect(conversation(g, bundle(), 'uma')?.offer).toBe('st-red-light');
    g.quests['st-red-light'] = 'done';
    expect(IDS.map((id) => stateOf(g, bundle(), id))).toEqual(['done', 'available', 'available']);
  });
  it("the hall has the stairs up with Klara's sign (16 Dec 2026): solid, read from the floor, the floor above not open", () => {
    const entry = bundle().maps.find((m) => m.id === 'status-tower')!;
    const hall = readMap('status-tower', entry.map);
    const stairs = hall.objects.find((o) => o.name === 'stairs-up')!;
    expect(stairs).toMatchObject({ type: 'sign' });
    expect(stairs.props.text).toBe('sign.statustower.stairs');
    for (const y of [1, 2, 3]) expect(isSolid(hall, 13, y), `13,${y}`).toBe(true);
    expect(isSolid(hall, 12, 3)).toBe(false); // read from beside it
    expect(hall.objects.filter((o) => o.type === 'door').map((o) => o.name)).toEqual(['exit']);
    const t = createTranslator(bundle().locales, 'en');
    expect(t('sign.statustower.stairs')).toMatch(/^Upstairs: Cloud\..*Coming soon\.$/);
    expect(createTranslator(bundle().locales, 'nl')('sign.statustower.stairs')).toMatch(/^Boven: Cloud\./);
  });
  it("the sign and Uma's info screen carry Better Stack's own copy (Klara, 16 Dec 2026), in her order", () => {
    const uma = bundle().npcs.find((n) => n.id === 'uma')!;
    expect(uma.info!.paragraphs).toEqual(['info.tower', 'info.headless', 'info.monitors', 'info.oncall', 'info.cli', 'info.simulated']);
    const t = createTranslator(bundle().locales, 'en');
    expect(t('sign.statustower.text')).toBe('The Better Stack Status Tower. Infrastructure for software builders and their agents: practice monitors, logs, on-call and status pages here. Uma, the keeper, is inside.');
    expect(t('sign.statustower.stairs')).toBe('Upstairs: Cloud. Enterprise-grade Dell hardware for your servers, Kubernetes and managed databases, all drivable by you or your agent. Coming soon.');
    expect(t('npc.uma.info.tower')).toBe('This tower is named after Better Stack, infrastructure for software builders and their agents. Cloud servers, Kubernetes and databases. Headless observability for logs, metrics, traces, errors and web events. Incident management, on-call and status pages. Everything you use inside is our own simulation, written for this game.');
    expect(t('npc.uma.info.headless')).toBe('Better Stack does observability headless: your agents need a fast API, not another dashboard. Logs, metrics, traces, errors and website events are all queryable with SQL, straight from Claude Code, Codex or OpenCode. Try it on the terminals: betterstack console runs SQL over the logs.');
    expect(t('npc.uma.info.monitors')).toBe('An uptime monitor checks an address from several places around the world, as often as every 30 seconds. When the checks fail, the monitor turns red and opens an incident. A log search then helps you find out why.');
    expect(t('npc.uma.info.cli')).toBe('The terminals in here have a betterstack command, inspired by the command-line tool Better Stack makes for builders and their agents: betterstack monitor list, betterstack incident acknowledge, betterstack status-report create, betterstack tail, betterstack console for SQL over the logs. Ours is a simulation that talks to no account and no server.');
  });
  it('are left out of a build with the flag off, and so are the ridge, the tower and Uma', () => {
    for (const on of [[], ['observatory']]) {
      const off = loadContent(CONTENT_DIR, SCHEMA_DIR, { release: releaseFlags(on) }).bundle!;
      const text = JSON.stringify(off);
      expect(text).not.toMatch(/better\s*stack/i);
      expect(text).not.toMatch(/st-red-light|st-needle|st-honest-page|"uma"|tower-ridge|status-tower|statustower\.png/);
    }
  });
});

describe('Red light: the failing monitor, not the slow one', () => {
  const INCIDENT = '/home/dev/incident.md';
  const name = (s: Session, v: string) => saveFile(s, INCIDENT, file(s, INCIDENT).replace('Monitor:', `Monitor: ${v}`));
  it('a good play: the list, checkout\'s checks, checkout named (par)', () => {
    const s = open('st-red-light');
    const list = sh(s, 'monitors');
    expect(list).toMatch(/checkout +DOWN .*502 Bad Gateway +down for 6m/);
    expect(list).toMatch(/search +degraded .*1840 ms \(slow\)/);
    expect(list).toMatch(/blog +paused .*maintenance window/);
    const show = sh(s, 'monitors show checkout');
    expect(show).toMatch(/ams +FAIL +502 Bad Gateway/);
    expect(show).toMatch(/nyc +FAIL +502 Bad Gateway/);
    const r = name(s, 'checkout');
    expect(done(r)).toEqual(['checks', 'monitor']);
    expect(r.won).toBe(true);
    parFits('st-red-light', 3);
  });
  it('refuses the slow monitor and the paused one, and says why', () => {
    for (const v of ['search', 'blog', 'the search page']) {
      const s = open('st-red-light');
      run(s, 'monitors show checkout');
      const r = name(s, v);
      expect(r.won, v).toBe(false);
      expect(r.objectives.find((o) => o.id === 'monitor')?.note?.key, v).toBe('check.wrong');
    }
  });
  it('accepts checkout however it is written', () => {
    for (const v of ['checkout', 'Checkout', 'the checkout monitor (502)']) {
      const s = open('st-red-light');
      run(s, 'monitors show checkout');
      expect(name(s, v).won, v).toBe(true);
    }
  });
  it('hints: the list after three commands without it, then the checks', () => {
    const s = open('st-red-light');
    run(s, 'ls');
    run(s, 'cat ~/support-ticket.txt');
    expect(hintsOf(run(s, 'pwd'), 'st-red-light')).toContain('hint.list');
    expect(hintsOf(run(s, 'monitors'), 'st-red-light')).toContain('hint.show');
  });
  it('an unknown monitor is said plainly', () => {
    const s = open('st-red-light');
    expect(run(s, 'monitors show payments').out.join('\n')).toMatch(/no monitor "payments"\. Monitors: storefront, checkout, search, images, blog/);
  });
});

describe('Needle in the logs: the app\'s own fatal line, under the noise', () => {
  const fix = (s: Session) => run(s, "sed -i 's/DB_PORT=5433/DB_PORT=5432/' /etc/shop/shop.env");
  it('a good play: search the app\'s errors, fix the port, restart (par)', () => {
    const s = open('st-needle');
    const out = sh(s, "logs search 'source:shop level:>=error'");
    expect(out).toMatch(/shop +FATAL cannot open database: dial tcp 127\.0\.0\.1:5433/);
    expect(out).not.toMatch(/nginx/);
    fix(s);
    const r = run(s, 'systemctl restart shop');
    expect(done(r)).toEqual(['found', 'up']);
    expect(r.won).toBe(true);
    expect(sh(s, 'monitors')).toMatch(/checkout +up /);
    parFits('st-needle', 3);
  });
  it('an unfiltered search for errors hits its limit on nginx\'s 502s, and the hint points at the app', () => {
    const s = open('st-needle');
    const r = run(s, "logs search 'level:error'");
    const out = r.out.join('\n');
    expect(out).toMatch(/Showing the newest 20 of \d+ matching lines/);
    expect(out).not.toMatch(/5433/);
    expect(hintsOf(r, 'st-needle')).toContain('hint.symptom');
  });
  it('other searches find the line too: a phrase, a word, OR, NOT, a wider limit', () => {
    for (const q of ["'\"connection refused\" -source:nginx'", "'database'", "'level:fatal OR source:db'", "'NOT source:nginx level:>=error source:shop'", "--limit 200 'level:>=error'", "'source:sh* level:fatal'"]) {
      const s = open('st-needle');
      const r = run(s, `logs search ${q}`);
      expect(done(r), q).toContain('found');
    }
  });
  it('the database says which port it listens on; the noise stops once the shop runs', () => {
    const s = open('st-needle');
    expect(sh(s, "logs search 'source:db port'")).toMatch(/port 5432/);
    fix(s);
    run(s, 'systemctl restart shop');
    for (let i = 0; i < 4; i++) run(s, 'true');
    const recent = sh(s, "logs search --since 20s 'source:nginx level:error'");
    expect(recent).toMatch(/No lines match/);
  });
  it('a restart without the fix fails, and says so', () => {
    const s = open('st-needle');
    run(s, "logs search 'source:shop level:fatal'");
    const r = run(s, 'systemctl restart shop');
    expect(r.exit).not.toBe(0);
    expect(hintsOf(r, 'st-needle')).toContain('hint.again');
    expect(done(r)).toEqual(['found']);
  });
  it('bad searches are explained, never a crash', () => {
    const s = open('st-needle');
    expect(sh(s, "logs search 'colour:red'")).toMatch(/unknown field "colour"; fields here: source, level, message, status/);
    expect(sh(s, "logs search '\"unclosed'")).toMatch(/a quote is not closed/);
    expect(sh(s, "logs search 'OR level:error'")).toMatch(/OR needs a term on both sides/);
    expect(sh(s, "logs search 'level:>=loud'")).toMatch(/level: one of debug, info, warn, error, fatal/);
    expect(sh(s, 'logs search')).toMatch(/give a query/);
    expect(sh(s, "logs search --since soon 'x'")).toMatch(/--since takes a duration/);
  });
  it('status:>=500 compares numbers', () => {
    const s = open('st-needle');
    const out = sh(s, "logs search --limit 5 'status:>=500'");
    expect(out).toMatch(/nginx +ERROR .*status=502/);
    expect(out).not.toMatch(/status=200/);
  });
});

describe('The honest page with the short commands (the fallback): acknowledge, tell, fix, resolve', () => {
  const tell = (s: Session) => run(s, 'statuspage post investigating "Checkout is failing; we are looking into it."');
  it('a good play in the runbook\'s order (par); the incident resolves itself once checkout passes', () => {
    const s = open('st-honest-page');
    expect(sh(s, 'incident list')).toMatch(/4211 +Checkout +triggered .*paging you/);
    expect(sh(s, 'incident ack 4211')).toMatch(/acknowledged by you/);
    // red by itself (the monitor), but no word on the page yet
    expect(sh(s, 'statuspage')).toMatch(/Checkout +Downtime \(automatic\)[\s\S]*no word from you yet/);
    tell(s);
    expect(sh(s, 'statuspage')).toMatch(/Checkout +Investigating[\s\S]*Storefront +Operational|Storefront +Operational[\s\S]*Checkout +Investigating/);
    const fix = run(s, 'systemctl restart shop');
    expect(fix.events.find((e) => e.id === 'uptime.4211.resolved')?.say).toBe('say.autoresolved');
    expect(createTranslator(bundle().locales, 'en')('quest.st-honest-page.say.autoresolved')).toBe('Incident 4211 auto-resolved: checkout is up again.');
    expect(done(fix)).toEqual(['ack', 'tell', 'fix']);
    expect(sh(s, 'incident resolve 4211')).toMatch(/already resolved: it resolved itself/);
    const r = run(s, 'statuspage post resolved "Checkout works again. Sorry for the trouble."');
    expect(done(r)).toEqual(['ack', 'tell', 'fix', 'close']);
    expect(r.won).toBe(true);
    expect(sh(s, 'statuspage')).toMatch(/All systems operational\.[\s\S]*Resolved +Checkout works again/);
    parFits('st-honest-page', 7);
  });
  it('resolving the incident while checkout still fails is refused', () => {
    const s = open('st-honest-page');
    run(s, 'incident ack 4211');
    const r = run(s, 'incident resolve 4211');
    expect(r.exit).toBe(1);
    expect(r.out.join('\n')).toMatch(/still fails its checks \(connection refused\)/);
    expect(sh(s, 'incident show 4211')).toMatch(/Status +acknowledged/);
  });
  it('a page that says resolved while checkout is down does not count, and the hint says why', () => {
    const s = open('st-honest-page');
    run(s, 'incident ack 4211');
    tell(s);
    const r = run(s, 'statuspage resolve "All fixed!"');
    expect(r.out.join('\n')).toMatch(/a monitor still fails its checks/);
    expect(hintsOf(r, 'st-honest-page')).toContain('hint.early');
    // played on to the end, the lie still does not count: the page was resolved while it was down
    const lied = run(s, 'systemctl restart shop');
    expect(done(lied)).not.toContain('close');
    expect(lied.won).toBe(false);
    // telling the truth and resolving it again, now that checkout passes, does
    run(s, 'statuspage post monitoring "A fix is out; we are watching it."');
    const honest = run(s, 'statuspage resolve "Checkout works again."');
    expect(done(honest)).toEqual(['ack', 'tell', 'fix', 'close']);
    expect(honest.won).toBe(true);
    // telling the truth only after the fact does not count either: an update posted while it was up
    const late = open('st-honest-page');
    run(late, 'incident ack 4211');
    run(late, 'systemctl restart shop');
    run(late, 'statuspage post investigating "Checkout had a problem."');
    const r2 = run(late, 'statuspage resolve "Fixed."');
    expect(done(r2)).not.toContain('tell');
    expect(r2.won).toBe(false);
  });
  it('nobody acknowledges: it escalates to Sam after seven commands, and is still the player\'s to take', () => {
    const s = open('st-honest-page');
    let r = run(s, 'ls');
    for (let i = 0; i < 6; i++) r = run(s, 'pwd');
    expect(r.events.some((e) => e.id === 'uptime.4211')).toBe(true);
    expect(sh(s, 'incident list')).toMatch(/escalated to Sam \(next on call\)/);
    expect(sh(s, 'incident ack 4211')).toMatch(/after it went to Sam/);
  });
  it('fixed before anyone acknowledged or told: it resolves itself, and the game says for free how to start over', () => {
    const s = open('st-honest-page');
    run(s, 'ls');
    run(s, 'pwd');
    const r = run(s, 'systemctl restart shop');
    expect(r.events.map((e) => e.id)).toEqual(['uptime.4211.resolved', 'missed', 'untold']);
    // no paid hint that is wrong now (the pager no longer rings, checkout is not red, no report is open)
    expect(r.hints).toEqual([]);
    expect(run(s, 'pwd').hints).toEqual([]);
    expect(sh(s, 'incident ack 4211')).toMatch(/is resolved \(by itself, before anyone acknowledged it\); there is nothing to acknowledge\.\nTo practise taking it: leave the terminal, come back and choose Start over\./);
    expect(done(run(s, 'true'))).not.toContain('ack');
    const t = createTranslator(bundle().locales, 'en');
    expect(t('quest.st-honest-page.event.missed')).toMatch(/Start over/);
    expect(t('quest.st-honest-page.event.untold')).toMatch(/Start over/);
  });
  it('a report about the healthy storefront only does not count as telling customers', () => {
    const s = open('st-honest-page');
    run(s, 'betterstack incident acknowledge 4211');
    const r = run(s, 'betterstack status-report create --title "Slow" --resource storefront --status degraded --message "Slow pages."');
    expect(done(r)).toEqual(['ack']);
    const fix = run(s, 'systemctl restart shop');
    expect(fix.events.map((e) => e.id)).toContain('untold');
    expect(run(s, 'betterstack status-update create 9101 --resource storefront --status resolved --message "Fine."').won).toBe(false);
  });
  it('the hints: acknowledge it, then the page, then close the page too', () => {
    const s = open('st-honest-page');
    run(s, 'ls');
    run(s, 'pwd');
    expect(hintsOf(run(s, 'cat ~/runbook.md'), 'st-honest-page')).toContain('hint.ack');
    const seen = [run(s, 'incident ack 4211'), run(s, 'statuspage'), run(s, 'incident show 4211')].flatMap((r) => hintsOf(r, 'st-honest-page'));
    expect(seen).toContain('hint.page');
    tell(s);
    expect(hintsOf(run(s, 'systemctl restart shop'), 'st-honest-page')).toContain('hint.close');
  });
  it('the page refuses an update without a message or with a made-up status', () => {
    const s = open('st-honest-page');
    expect(sh(s, 'statuspage post investigating')).toMatch(/needs a message/);
    expect(sh(s, 'statuspage post panicking "help"')).toMatch(/one of investigating, identified, monitoring, resolved/);
    expect(sh(s, 'statuspage post downtime "help"')).toMatch(/one of investigating, identified, monitoring, resolved/);
    expect(sh(s, 'statuspage resolve "nothing"')).toMatch(/no open incident to resolve/);
  });
});

// The same three quests played through the tower's vendor-shaped command (src/sim/shell/towercli.ts;
// Mark, 10 Dec 2026: "same for betterstack"), which the quests now teach first; the plays above, with the
// short commands, are the fallback and must keep working.
describe('the quests through betterstack', () => {
  it('Red light: monitor list, monitor get, the file (par)', () => {
    const s = open('st-red-light');
    expect(sh(s, 'betterstack monitor list')).toMatch(/checkout +Checkout +down/);
    expect(sh(s, 'betterstack monitor get checkout')).toMatch(/failed: 502 Bad Gateway/);
    const f = '/home/dev/incident.md';
    const r = saveFile(s, f, file(s, f).replace('Monitor:', 'Monitor: checkout'));
    expect(done(r)).toEqual(['checks', 'monitor']);
    expect(r.won).toBe(true);
    parFits('st-red-light', 3);
  });
  it('Red light: the hints name betterstack, and stop nagging once it ran', () => {
    const s = open('st-red-light');
    run(s, 'ls');
    run(s, 'cat ~/support-ticket.txt');
    expect(hintsOf(run(s, 'pwd'), 'st-red-light')).toContain('hint.list');
    const r = run(s, 'betterstack monitor list');
    expect(hintsOf(r, 'st-red-light')).toContain('hint.show');
    expect(hintsOf(r, 'st-red-light')).not.toContain('hint.list');
    const t = createTranslator(bundle().locales, 'en');
    expect(t('quest.st-red-light.hint.list')).toMatch(/betterstack monitor list/);
  });
  it('Needle: tail shows the flood, a console query finds the line, fix, restart (par)', () => {
    const s = open('st-needle');
    const tail = run(s, 'betterstack tail nginx');
    expect(tail.out.join('\n')).not.toMatch(/5433/);
    expect(hintsOf(tail, 'st-needle')).toContain('hint.symptom');
    const r1 = run(s, `betterstack console shop -q "SELECT dt, level, message FROM logs WHERE level = 'fatal'"`);
    expect(r1.out.join('\n')).toMatch(/dial tcp 127\.0\.0\.1:5433/);
    expect(done(r1)).toEqual(['found']);
    run(s, "sed -i 's/DB_PORT=5433/DB_PORT=5432/' /etc/shop/shop.env");
    const r = run(s, 'systemctl restart shop');
    expect(done(r)).toEqual(['found', 'up']);
    expect(r.won).toBe(true);
    expect(sh(s, 'betterstack monitor list')).toMatch(/checkout +Checkout +up /);
    parFits('st-needle', 4);
  });
  it('Needle: a longer tail of the app finds it too, and tail db tells the port', () => {
    const s = open('st-needle');
    expect(done(run(s, 'betterstack tail shop -n 40'))).toContain('found');
    expect(sh(s, 'betterstack tail db')).toMatch(/port 5432/);
    const t = open('st-needle');
    run(t, 'ls');
    run(t, 'pwd');
    expect(hintsOf(run(t, 'cat ~/handover.txt'), 'st-needle')).toContain('hint.start');
    expect(sh(t, 'cat ~/handover.txt')).toMatch(/betterstack source list/);
  });
  it('The honest page: acknowledge, a status report, fix (it resolves itself), a resolved update, all with betterstack (par)', () => {
    const s = open('st-honest-page');
    expect(sh(s, 'betterstack incident list')).toMatch(/4211 +Checkout is down .*paging you/);
    expect(done(run(s, 'betterstack incident acknowledge 4211'))).toEqual(['ack']);
    expect(sh(s, 'betterstack status-page get')).toMatch(/Checkout +checkout +Downtime \(automatic: its monitor fails\)[\s\S]*no word from you yet/);
    expect(done(run(s, 'betterstack status-report create --title "Checkout errors" --resource checkout --status downtime --message "We\'re investigating failed payments."'))).toEqual(['ack', 'tell']);
    const fix = run(s, 'systemctl restart shop');
    expect(fix.events.some((e) => e.id === 'uptime.4211.resolved')).toBe(true);
    expect(hintsOf(fix, 'st-honest-page')).toContain('hint.close');
    expect(sh(s, 'betterstack incident get 4211')).toMatch(/Resolved .*by itself/);
    const r = run(s, 'betterstack status-update create 9101 --resource checkout --status resolved --message "Fixed."');
    expect(done(r)).toEqual(['ack', 'tell', 'fix', 'close']);
    expect(r.won).toBe(true);
    parFits('st-honest-page', 6);
  });
  it('The honest page: the shortest play is four commands, and the old status words are refused with a reason', () => {
    const s = open('st-honest-page');
    run(s, 'betterstack incident acknowledge 4211');
    const bad = run(s, 'betterstack status-report create --title "Checkout" --resource checkout --status investigating --message "Looking."');
    expect(bad.exit).toBe(1);
    expect(done(bad)).toEqual(['ack']);
    run(s, 'betterstack status-report create --title "Checkout" --resource checkout --status downtime --message "Investigating failed payments."');
    run(s, 'systemctl restart shop');
    expect(run(s, 'betterstack status-update create 9101 --resource checkout --status resolved --message "Fixed."').won).toBe(true);
  });
  it('The honest page: an early resolved update does not count, until the truth is told and it is resolved again', () => {
    const s = open('st-honest-page');
    run(s, 'betterstack incident acknowledge 4211');
    run(s, 'betterstack status-report create --title "Checkout" --resource checkout --status downtime --message "Looking."');
    const r = run(s, 'betterstack status-update create 9101 --resource checkout --status resolved --message "All fixed!"');
    expect(hintsOf(r, 'st-honest-page')).toContain('hint.early');
    expect(run(s, 'systemctl restart shop').won).toBe(false);
    run(s, 'betterstack status-update create 9101 --resource checkout --status degraded --message "A fix is out; we are watching it."');
    expect(run(s, 'betterstack status-update create 9101 --resource checkout --status resolved --message "Checkout works again."').won).toBe(true);
  });
  it('both ways mixed: the short commands and betterstack share one state', () => {
    const s = open('st-honest-page');
    run(s, 'incident ack 4211');
    expect(sh(s, 'betterstack incident get 4211')).toMatch(/Acknowledged/);
    run(s, 'betterstack status-report create --title "Checkout" --resource checkout --status downtime --message "On it."');
    expect(sh(s, 'statuspage')).toMatch(/Checkout +Downtime\n[\s\S]*Incident: On it\./);
    run(s, 'systemctl restart shop');
    expect(run(s, 'statuspage resolve "Fixed."').won).toBe(true);
    // and the other way round: a short post, a betterstack update closes it
    const t = open('st-honest-page');
    run(t, 'betterstack incident acknowledge 4211');
    run(t, 'statuspage post investigating "Checkout fails; we are on it."');
    run(t, 'systemctl restart shop');
    expect(run(t, 'betterstack status-update create 9101 --resource checkout --status resolved --message "Fixed."').won).toBe(true);
  });
  it('the runbook, the quick commands and the hints teach the report model, never the classic words as a status', () => {
    const q = quest('st-honest-page');
    const runbook = q.scenario!.files!['/home/dev/runbook.md'] as string;
    expect(runbook).toMatch(/status-report create --title "\.\.\." --resource <id> --status downtime --message/);
    expect(runbook).toMatch(/status-update create <report-id> --resource <id> --status resolved/);
    expect(runbook).toMatch(/--notify/);
    expect(runbook).not.toMatch(/--status investigating/);
    expect(q.scenario!.quick).toContain('betterstack status-report create --help');
    const t = createTranslator(bundle().locales, 'en');
    for (const k of ['hint.page', 'hint.close', 'hint.early']) expect(t(`quest.st-honest-page.${k}`), k).not.toMatch(/--status investigating/);
    expect(t('npc.uma.info.oncall')).toMatch(/status report/);
  });
  it('no quest suggests nano: the quick commands and texts say edit or vim', () => {
    for (const id of IDS) {
      const q = quest(id);
      expect(q.scenario!.quick ?? [], id).not.toContainEqual(expect.stringMatching(/\bnano\b/));
      for (const l of ['en', 'nl'] as const) for (const [k, v] of Object.entries(bundle().locales[l])) if (k.startsWith(`quest.${id}.`)) expect(v, `${l} ${k}`).not.toMatch(/\bnano\b/);
      expect(JSON.stringify(q.scenario)).not.toMatch(/\bnano\b/);
    }
    expect(quest('st-red-light').scenario!.quick).toContain('edit ~/incident.md');
  });
});

describe('the validator on auto_resolve', () => {
  const errorsAfter = (change: (text: string) => string): string => {
    const dir = mkdtempSync(join(tmpdir(), 'nines-tower-'));
    try {
      cpSync(CONTENT_DIR, dir, { recursive: true });
      const p = join(dir, 'quests/st-honest-page/scenario.yaml');
      writeFileSync(p, change(readFileSync(p, 'utf8')));
      return loadContent(dir, SCHEMA_DIR, { release: releaseFlags(['observatory', 'statustower']) }).errors.join('\n');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  };
  it('resolved_say needs auto_resolve, and a locale key the quest has', () => {
    expect(errorsAfter((s) => s.replace('auto_resolve: true, ', ''))).toMatch(/resolved_say is said when it resolves itself; give auto_resolve: true/);
    expect(errorsAfter((s) => s.replace('resolved_say: say.autoresolved', 'resolved_say: say.nothing'))).toMatch(/say\.nothing/);
    expect(errorsAfter((s) => s.replace(`, up_when: 'service("shop") == "active"'`, ''))).toMatch(/auto_resolve needs its monitor "checkout" to come back up \(up_when\)/);
    expect(errorsAfter((s) => s.replace('- {name: Storefront, monitor: storefront}', '- {name: Check out, monitor: storefront}').replace('- {name: Checkout, monitor: checkout}', '- {name: Check-out, monitor: checkout}'))).toMatch(/two names give the same resource ID/);
    expect(errorsAfter((s) => s)).not.toMatch(/st-honest-page/);
  });
});
