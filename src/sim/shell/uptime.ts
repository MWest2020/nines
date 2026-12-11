// The uptime simulator's commands (scenario `uptime`, src/sim/uptime.ts): monitors (the list and one
// monitor's last checks), logs (a search over every source, and the sources), incident (list, show,
// ack, resolve) and statuspage (what visitors see, and posting an update). Output is plain text, made
// up but shaped like the hosted tools on-call teams use; nothing here reaches a network.

import type { StatusPageSpec, UptimeIncidentSpec, UptimeMonitorSpec, UptimeSpec } from '../../content/types';
import { own } from '../../rules/own';
import { parseDuration } from '../obs/promql';
import { aggregate, allMonitors, anyDown, downComponents, intervalOf, LEGACY_STATUSES, type LogLine, logLines, MAX_WINDOW, monitorState, openReport, type PageStatus, playerSearch, regionsOf, resourceId, type ResourceStatus, stateSince, type StatusReport, upAt, uptimeNow } from '../uptime';
import { type CmdResult, type Command, type Ctx, fail, flags, isResult, ok, timeOf, USAGE } from './util';

USAGE['monitors'] = 'monitors | monitors show <id>';
USAGE['logs'] = "logs search [--since=DUR] [--limit=N] '<query>' | logs sources";
USAGE['incident'] = 'incident [list] | incident show <id> | incident ack <id> | incident resolve <id>';
USAGE['statuspage'] = 'statuspage | statuspage post <investigating|identified|monitoring|resolved> <message>';

/** This machine's uptime section, or null where the scenario has none (the commands are not there). */
const need = (ctx: Ctx): UptimeSpec | null => (ctx.s.uptime ? (ctx.spec.uptime ?? null) : null);
const notFound = (cmd: string) => fail([`${cmd}: command not found`], 127);

/** "12s ago", "6m ago", "1h 5m ago". */
export function ago(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s}s ago`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ago`;
  return `${Math.floor(m / 60)}h ${m % 60}m ago`;
}

const pad = (s: string, n: number): string => (s.length >= n ? `${s} ` : s.padEnd(n));
const STATE_WORD: Record<string, string> = { up: 'up', down: 'DOWN', degraded: 'degraded', paused: 'paused' };

/** A steady wobble per monitor, check and region: response times that look measured. */
const wobble = (key: string): number => [...key].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 997, 7) % 23;

/** The time of the last check (ms) at or before t. */
const lastCheck = (spec: UptimeSpec, t: number): number => Math.floor(t / (intervalOf(spec) * 1000)) * intervalOf(spec) * 1000;

function result(spec: UptimeSpec, u: NonNullable<Ctx['s']['uptime']>, m: UptimeMonitorSpec, t: number, region: string): string {
  if (!upAt(u, m.id, t)) return `FAIL  ${m.error ?? 'connection timed out'}`;
  const ms = (m.ms ?? 150) + wobble(`${m.id}${t}${region}`) - 11;
  return `ok    ${ms} ms${ms > (m.threshold ?? 1000) ? ' (slow)' : ''}`;
}

const monitors: Command = (ctx, args) => {
  const spec = need(ctx);
  if (!spec) return notFound('monitors');
  const u = ctx.s.uptime!;
  const now = uptimeNow(ctx.s);
  const [sub, id, ...extra] = args;
  if (sub === undefined || sub === 'list') {
    const rows = allMonitors(spec, u).map((m) => {
      const st = monitorState(u, m, now);
      const last = st === 'paused' ? '-' : ago(now - lastCheck(spec, now));
      const resp = st === 'paused' ? (m.paused ?? 'paused by you') : st === 'down' ? (m.error ?? 'connection timed out') : `${m.ms ?? 150} ms${st === 'degraded' ? ' (slow)' : ''}`;
      const since = st === 'paused' ? '' : `${st === 'down' ? 'down' : 'up'} for ${ago(now - stateSince(u, m.id, now)).replace(/ ago$/, '')}`;
      return `${pad(m.id, 12)}${pad(STATE_WORD[st]!, 10)}${pad(last, 10)}${pad(resp, 24)}${since}`;
    });
    const down = allMonitors(spec, u).filter((m) => monitorState(u, m, now) === 'down').length;
    return ok([`${pad('MONITOR', 12)}${pad('STATUS', 10)}${pad('CHECKED', 10)}${pad('RESPONSE', 24)}FOR`, ...rows, '', down === 0 ? 'All monitors passing.' : `${down} monitor${down === 1 ? '' : 's'} failing. monitors show <id> for its last checks.`]);
  }
  if (sub === 'show') {
    if (id === undefined || extra.length > 0) return fail([`usage: ${USAGE['monitors']}`], 2);
    const m = allMonitors(spec, u).find((x) => x.id === id);
    if (!m) return fail([`monitors: no monitor "${id}". Monitors: ${allMonitors(spec, u).map((x) => x.id).join(', ')}`], 1);
    if (!u.viewed.includes(m.id)) u.viewed.push(m.id);
    const st = monitorState(u, m, now);
    const out = [
      `${m.name}  (${m.id})`,
      `  URL        ${m.url}`,
      `  Checks     HTTP GET every ${intervalOf(spec)}s from ${regionsOf(spec).join(', ')}; slow above ${m.threshold ?? 1000} ms`,
      `  Status     ${STATE_WORD[st]}${st === 'paused' ? ` (${m.paused ?? 'paused by you'})` : `, since ${timeOf(ctx.s, '%H:%M:%S', stateSince(u, m.id, now))} (${ago(now - stateSince(u, m.id, now))})`}`,
    ];
    const inc = (spec.incidents ?? []).filter((i) => i.monitor === m.id && own(u.incidents, i.id)?.state !== 'resolved');
    for (const i of inc) out.push(`  Incident   ${i.id} (${own(u.incidents, i.id)!.state}): incident show ${i.id}`);
    if (st !== 'paused') {
      out.push('', '  LAST CHECKS');
      const step = intervalOf(spec) * 1000;
      const last = lastCheck(spec, now);
      for (let k = 7; k >= 0; k--) {
        const t = last - k * step;
        regionsOf(spec).forEach((r, i) => out.push(`  ${timeOf(ctx.s, '%H:%M:%S', t + i * 2000)}  ${r}  ${result(spec, u, m, t + i * 2000, r)}`));
      }
    }
    return ok(out);
  }
  return fail([`monitors: unknown command "${sub}"`, `usage: ${USAGE['monitors']}`], 2);
};

const fmtLine = (ctx: Ctx, l: LogLine): string => {
  const fields = Object.entries(l.fields).map(([k, v]) => `${k}=${v}`).join(' ');
  return `${timeOf(ctx.s, '%b %d %H:%M:%S', l.t)}  ${pad(l.source, 9)}${pad(l.level.toUpperCase(), 6)}${l.text}${fields ? `  ${fields}` : ''}`;
};

const logs: Command = (ctx, args) => {
  const spec = need(ctx);
  if (!spec || !spec.logs) return notFound('logs');
  const r = flags(ctx, 'logs', args, { long: { since: 'value', limit: 'value' } });
  if (isResult(r)) return r;
  const [sub, ...rest] = r.rest;
  const since = r.f['since'] !== undefined ? parseDuration(String(r.f['since'])) : 3600;
  if (since === null || since < 1) return fail([`logs: --since takes a duration such as 30m or 2h, not ${String(r.f['since'])}`], 2);
  if (sub === 'sources') {
    const now = uptimeNow(ctx.s);
    const counts = new Map<string, number>();
    for (const l of (spec.logs ?? []).map((x) => x.source)) counts.set(l, 0);
    for (const l of logLines(ctx.s.uptime!, spec, now - Math.min(since, MAX_WINDOW) * 1000, now)) counts.set(l.source, (counts.get(l.source) ?? 0) + 1);
    return ok([`${pad('SOURCE', 12)}LINES (last ${String(r.f['since'] ?? '1h')})`, ...[...counts].sort().map(([s, n]) => `${pad(s, 12)}${n}`)]);
  }
  if (sub !== 'search') return fail([`usage: ${USAGE['logs']}`], 2);
  if (rest.length === 0) return fail(['logs search: give a query, in quotes: logs search \'source:checkout level:error\''], 2);
  const limit = r.f['limit'] !== undefined ? Number(r.f['limit']) : 20;
  if (!Number.isInteger(limit) || limit < 1 || limit > 500) return fail([`logs: --limit takes a whole number from 1 to 500`], 2);
  const res = playerSearch(ctx.s, spec, rest.join(' '), since, limit);
  if (!res.ok) return fail([`logs search: ${res.error}`], 1);
  const capped = since > MAX_WINDOW ? [`(logs are kept for ${MAX_WINDOW / 3600}h here: searched the last ${MAX_WINDOW / 3600}h)`] : [];
  if (res.total === 0) return ok([...capped, `No lines match in the last ${since > MAX_WINDOW ? `${MAX_WINDOW / 3600}h` : String(r.f['since'] ?? '1h')}.`]);
  const out = [...capped, ...res.lines.map((l) => fmtLine(ctx, l))];
  out.push('', res.total > res.lines.length ? `Showing the newest ${res.lines.length} of ${res.total} matching lines. Narrow the search, or --limit for more.` : `${res.total} matching line${res.total === 1 ? '' : 's'}.`);
  return ok(out);
};

const incident: Command = (ctx, args) => {
  const spec = need(ctx);
  if (!spec || !spec.incidents) return notFound('incident');
  const u = ctx.s.uptime!;
  const now = uptimeNow(ctx.s);
  const [sub = 'list', id, ...extra] = args;
  const name = (monitor: string) => spec.monitors.find((m) => m.id === monitor)?.name ?? monitor;
  if (sub === 'list') {
    const rows = spec.incidents.map((i) => {
      const st = u.incidents[i.id]!;
      const who = st.state === 'triggered' ? (st.escalated ? `escalated to ${i.escalate_to ?? 'the next person on call'}` : 'paging you') : st.state === 'acknowledged' ? 'you' : '-';
      return `${pad(i.id, 7)}${pad(name(i.monitor), 16)}${pad(st.state, 14)}${pad(ago(now - st.started), 10)}${who}`;
    });
    return ok([`${pad('ID', 7)}${pad('MONITOR', 16)}${pad('STATUS', 14)}${pad('STARTED', 10)}ON CALL`, ...rows]);
  }
  if (id === undefined || extra.length > 0 || !['show', 'ack', 'acknowledge', 'resolve'].includes(sub)) return fail([`usage: ${USAGE['incident']}`], 2);
  const i = spec.incidents.find((x) => x.id === id);
  const st = i ? own(u.incidents, i.id) : undefined;
  if (!i || !st) return fail([`incident: no incident ${id}. incident list shows them.`], 1);
  const m = spec.monitors.find((x) => x.id === i.monitor);
  if (sub === 'show') {
    const out = [
      `Incident ${i.id}: ${name(i.monitor)} is down`,
      `  Cause      ${m?.error ?? 'connection timed out'} (${m?.url ?? ''})`,
      `  Status     ${st.state}`,
      `  Started    ${timeOf(ctx.s, '%H:%M:%S', st.started)} (${ago(now - st.started)})`,
    ];
    if (st.acked !== undefined) out.push(`  Acked      ${timeOf(ctx.s, '%H:%M:%S', st.acked)} by you`);
    if (st.escalated) out.push(`  Escalated  to ${i.escalate_to ?? 'the next person on call'}: nobody acknowledged it in time`);
    if (st.resolved !== undefined) out.push(`  Resolved   ${timeOf(ctx.s, '%H:%M:%S', st.resolved)}${st.auto ? `, by itself: ${i.monitor} passed its checks again` : ' by you'}`);
    out.push(`  Monitor    ${m && upAt(u, m.id, now) ? 'passing again' : 'still failing'}: monitors show ${i.monitor}`);
    return ok(out);
  }
  if (sub === 'ack' || sub === 'acknowledge') return ackIncident(ctx, i, 'incident');
  return resolveIncident(ctx, spec, i, 'incident');
};

/** Acknowledge an incident (incident ack, and the vendor-shaped command): the paging stops. */
export function ackIncident(ctx: Ctx, i: UptimeIncidentSpec, cmd: string): CmdResult {
  const st = own(ctx.s.uptime!.incidents, i.id)!;
  if (st.state === 'resolved') return fail([`${cmd} ${i.id} is resolved${st.auto && st.acked === undefined ? ' (by itself, before anyone acknowledged it)' : ''}; there is nothing to acknowledge.`, ...(st.auto && st.acked === undefined ? ['To practise taking it: leave the terminal, come back and choose Start over.'] : [])], 1);
  if (st.state === 'acknowledged') return ok([`Incident ${i.id} is already acknowledged by you.`]);
  st.state = 'acknowledged';
  st.acked = uptimeNow(ctx.s);
  return ok([`Incident ${i.id} acknowledged by you${st.escalated ? `, after it went to ${i.escalate_to ?? 'the next person on call'}` : ''}. The paging stops; the incident is yours.`]);
}

/** Resolve an incident, refused while its monitor still fails (incident resolve, and the vendor-shaped command). */
export function resolveIncident(ctx: Ctx, spec: UptimeSpec, i: UptimeIncidentSpec, cmd: string): CmdResult {
  const u = ctx.s.uptime!;
  const st = own(u.incidents, i.id)!;
  const now = uptimeNow(ctx.s);
  const m = spec.monitors.find((x) => x.id === i.monitor);
  const name = m?.name ?? i.monitor;
  if (st.state === 'resolved') return ok([`Incident ${i.id} is already resolved${st.auto && st.resolved !== undefined ? `: it resolved itself at ${timeOf(ctx.s, '%H:%M:%S', st.resolved)}, when ${name} passed its checks again` : ''}.`]);
  if (m && !upAt(u, m.id, now)) {
    st.refused++;
    return fail([`${cmd} ${i.id}: ${name} still fails its checks (${m.error ?? 'connection timed out'}).`, 'Resolving now would only open a new incident at the next check. Fix it first, then watch the monitor pass.'], 1);
  }
  st.state = 'resolved';
  st.resolved = now;
  const mins = Math.max(1, Math.round((now - st.started) / 60000));
  return ok([`Incident ${i.id} resolved by you, ${mins} minute${mins === 1 ? '' : 's'} after it started.`]);
}

export const LABEL: Record<PageStatus, string> = { operational: 'Operational', investigating: 'Investigating', identified: 'Identified', monitoring: 'Monitoring', resolved: 'Resolved', degraded: 'Degraded', downtime: 'Downtime' };

type LegacyStatus = (typeof LEGACY_STATUSES)[number];
const isLegacy = (st: PageStatus): st is LegacyStatus => (LEGACY_STATUSES as readonly string[]).includes(st);
const pageOpen = (u: NonNullable<Ctx['s']['uptime']>): boolean => u.page.status !== 'operational' && u.page.status !== 'resolved';

/**
 * What one component of the page shows now: its status in what was posted (a short-command update, or the
 * open report's resource status), else downtime by itself while its monitor fails (the vendor colours a
 * resource with its monitor's incident: auto), else operational. The words on the page stay the player's.
 */
export function componentStatus(ctx: Ctx, spec: UptimeSpec, c: StatusPageSpec['components'][number]): { label: string; auto: boolean } {
  const u = ctx.s.uptime!;
  if (pageOpen(u)) {
    if (isLegacy(u.page.status)) {
      if (u.page.affected.includes(c.name)) return { label: LABEL[u.page.status], auto: false };
    } else {
      const rs = own(openReport(u)?.resources, resourceId(c.name));
      if (rs !== undefined && rs !== 'resolved') return { label: LABEL[rs], auto: false };
    }
  }
  const now = uptimeNow(ctx.s);
  const down = c.monitor !== undefined && spec.monitors.some((m) => m.id === c.monitor && m.paused === undefined && !upAt(u, m.id, now));
  return down ? { label: 'Downtime', auto: true } : { label: 'Operational', auto: false };
}

/** The components shown red only by their monitor, with nothing posted about them. */
export const autoDown = (ctx: Ctx, spec: UptimeSpec, page: StatusPageSpec): string[] => page.components.filter((c) => componentStatus(ctx, spec, c).auto).map((c) => c.name);

/** The page's headline: the open incident's last words, the red no one wrote about, or all is well. */
export function headline(ctx: Ctx, spec: UptimeSpec, page: StatusPageSpec, how: string): string {
  const u = ctx.s.uptime!;
  if (pageOpen(u)) return `Incident: ${u.page.updates.at(-1)?.text ?? ''}`;
  const red = autoDown(ctx, spec, page);
  if (red.length > 0) return `${red.join(', ')} ${red.length === 1 ? 'shows' : 'show'} downtime by itself, from the monitor. Visitors see the red, but no word from you yet: ${how}.`;
  return 'All systems operational.';
}

const statuspage: Command = (ctx, args) => {
  const spec = need(ctx);
  const page = spec?.statuspage;
  if (!spec || !page) return notFound('statuspage');
  const u = ctx.s.uptime!;
  const [sub = 'show', status, ...words] = args;
  if (sub === 'show') {
    const out = [`${page.title}  ${page.url}`, ''];
    for (const c of page.components) {
      const v = componentStatus(ctx, spec, c);
      out.push(`  ${pad(c.name, 18)}${v.label}${v.auto ? ' (automatic)' : ''}`);
    }
    out.push('', headline(ctx, spec, page, 'statuspage post <status> <message>'));
    if (u.page.updates.length > 0) {
      out.push('', 'UPDATES (newest first)');
      for (const x of [...u.page.updates].reverse()) out.push(`  ${timeOf(ctx.s, '%H:%M', x.at)}  ${pad(LABEL[x.status], 14)}${x.text}`);
    }
    return ok(out);
  }
  if (sub !== 'post' && sub !== 'resolve') return fail([`usage: ${USAGE['statuspage']}`], 2);
  const st = (sub === 'resolve' ? 'resolved' : status) as PageStatus | undefined;
  const text = (sub === 'resolve' ? [status ?? '', ...words] : words).join(' ').trim();
  if (st === undefined || !isLegacy(st)) return fail([`statuspage post: the status is one of investigating, identified, monitoring, resolved`, `usage: ${USAGE['statuspage']}`], 2);
  if (text === '') return fail([`statuspage post: an update needs a message for the people reading the page, in quotes`], 2);
  return postPage(ctx, spec, page, st, text, 'statuspage');
};

/** A new report's ID: four digits, the same in every session. */
const reportId = (u: NonNullable<Ctx['s']['uptime']>): string => String(9101 + (u.page.reports ?? []).length);

/**
 * Post an update on the status page with the short command (statuspage post): the classic words. It is
 * kept as a status report too (one is opened if none is), so the vendor-shaped status-report and
 * status-update commands see it and can carry on from it: the two ways share one page.
 */
export function postPage(ctx: Ctx, spec: UptimeSpec, page: StatusPageSpec, st: LegacyStatus, text: string, cmd: string, list = 'monitors'): CmdResult {
  const u = ctx.s.uptime!;
  const now = uptimeNow(ctx.s);
  const open = pageOpen(u);
  if (st === 'resolved' && !open) return fail([`${cmd}: the page has no open incident to resolve.`], 1);
  const down = anyDown(ctx.s, spec);
  if (!open) u.page.affected = downComponents(ctx.s, page, spec);
  if (!open && u.page.affected.length === 0) u.page.affected = page.components.map((c) => c.name);
  let rep = openReport(u);
  if (!rep) {
    rep = { id: reportId(u), title: text.slice(0, 60), created: now, resources: {} };
    (u.page.reports ??= []).push(rep);
  }
  // the classic words name no resource status: a resource already down or degraded keeps its status,
  // one not yet in the report is down; resolved resolves them all
  for (const name of u.page.affected) {
    const k = resourceId(name);
    const was = own(rep.resources, k);
    rep.resources[k] = st === 'resolved' ? 'resolved' : was === 'degraded' || was === 'downtime' ? was : 'downtime';
  }
  if (st === 'resolved') for (const k of Object.keys(rep.resources)) rep.resources[k] = 'resolved';
  if (aggregate(rep.resources) === 'resolved') rep.resolved = now;
  u.page.status = st;
  const covers = downComponents(ctx.s, page, spec).every((c) => u.page.affected.includes(c));
  u.page.updates.push({ at: now, status: st, text, whileDown: down, report: rep.id, resources: { ...rep.resources }, notify: false, covers });
  return ok([`Posted to ${page.url}: ${LABEL[st]}: ${text}`, ...(st === 'resolved' && down ? [`Note: a monitor still fails its checks (${list}).`] : [])]);
}

export interface ReportPost {
  resources: Record<string, ResourceStatus>;
  text: string;
  notify: boolean;
}

const notified = (n: boolean): string => (n ? 'Subscribers are notified by email.' : 'Subscribers are not notified (add --notify to email them).');
const names = (page: StatusPageSpec, resources: Record<string, ResourceStatus>): string => Object.entries(resources).map(([id, st]) => `${page.components.find((c) => resourceId(c.name) === id)?.name ?? id} ${st}`).join(', ');

/** After a report changed: a note when it says resolved while a monitor fails, or leaves out a component
 *  that is down (its resource stays red by itself, without a word). */
function stillDown(ctx: Ctx, spec: UptimeSpec, page: StatusPageSpec, rep: StatusReport, cli: string): string[] {
  const down = downComponents(ctx.s, page, spec);
  if (down.length === 0) return [];
  if (aggregate(rep.resources) === 'resolved') return [`Note: a monitor still fails its checks (${cli} monitor list).`];
  const missing = down.filter((c) => {
    const st = own(rep.resources, resourceId(c));
    return st === undefined || st === 'resolved';
  });
  return missing.length > 0 ? [`Note: ${missing.join(', ')} ${missing.length === 1 ? 'is' : 'are'} down but not in this report: ${missing.length === 1 ? 'its' : 'their'} visitors get no word.`] : [];
}

/** The page after a report changed: its aggregate state, and the components it names. */
function settlePage(ctx: Ctx, spec: UptimeSpec, page: StatusPageSpec, rep: StatusReport, post: ReportPost): void {
  const u = ctx.s.uptime!;
  const now = uptimeNow(ctx.s);
  const agg = aggregate(rep.resources);
  if (agg === 'resolved') rep.resolved = now;
  else delete rep.resolved;
  u.page.status = agg;
  const marked = (c: StatusPageSpec['components'][number]): boolean => {
    const st = own(rep.resources, resourceId(c.name));
    return st !== undefined && st !== 'resolved';
  };
  u.page.affected = page.components.filter(marked).map((c) => c.name);
  const covers = downComponents(ctx.s, page, spec).every((name) => u.page.affected.includes(name));
  u.page.updates.push({ at: now, status: agg, text: post.text, whileDown: anyDown(ctx.s, spec), report: rep.id, resources: { ...post.resources }, notify: post.notify, covers });
}

/** Open a status report (the vendor-shaped status-report create): a title, resources with a status, and its
 *  first update. One open report at a time here; the next update goes to it with status-update create. */
export function createReport(ctx: Ctx, spec: UptimeSpec, page: StatusPageSpec, title: string, post: ReportPost, cli: string): CmdResult {
  const u = ctx.s.uptime!;
  const open = openReport(u);
  if (open) return fail([`report ${open.id} ("${open.title}") is still open on this page.`, `Post the next update to it: ${cli} status-update create ${open.id} --resource <id> --status <status> --message "..."`], 1);
  if (pageOpen(u)) return fail(['the page has an open incident posted with statuspage post; close it first (statuspage resolve "...").'], 1);
  const rep: StatusReport = { id: reportId(u), title, created: uptimeNow(ctx.s), resources: { ...post.resources } };
  (u.page.reports ??= []).push(rep);
  settlePage(ctx, spec, page, rep, post);
  const agg = aggregate(rep.resources);
  return ok([
    `Created status report ${rep.id} "${title}" on ${page.url}: ${names(page, post.resources)}.`,
    `  Message: ${post.text}`,
    `  ${notified(post.notify)}`,
    ...(agg === 'resolved' ? [] : [`Next updates: ${cli} status-update create ${rep.id} --resource <id> --status <status> --message "..."`]),
    ...stillDown(ctx, spec, page, rep, cli),
  ]);
}

/** Post a status update to a report (the vendor-shaped status-update create): the resources named take the
 *  new status, the others keep theirs; when none is left down or degraded, the report is resolved. */
export function updateReport(ctx: Ctx, spec: UptimeSpec, page: StatusPageSpec, rep: StatusReport, post: ReportPost, cli: string): CmdResult {
  const u = ctx.s.uptime!;
  const open = openReport(u);
  if (open && open !== rep) return fail([`report ${open.id} ("${open.title}") is the open one on this page; post to it instead (${cli} status-update create ${open.id} ...).`], 1);
  Object.assign(rep.resources, post.resources);
  settlePage(ctx, spec, page, rep, post);
  const agg = aggregate(rep.resources);
  return ok([
    `Posted status update to report ${rep.id} "${rep.title}": ${names(page, post.resources)}.`,
    `  Message: ${post.text}`,
    `  ${notified(post.notify)}`,
    agg === 'resolved' ? `Report ${rep.id} is resolved: every resource in it is back.` : `Report ${rep.id} stays open (${agg}).`,
    ...stillDown(ctx, spec, page, rep, cli),
  ]);
}

export const UPTIME_COMMANDS: Record<string, Command> = { monitors, logs, incident, statuspage };
