// The status tower's vendor-shaped command (REVIEW-betterstack.md; Mark, 10 Dec 2026: "same for betterstack.
// did we implement that?"): a simulation of the command-line tool on-call teams use with the tower's
// vendor, named as that tool is named, its commands, subcommands and flags shaped after the tool's public
// documentation (our own words and output). It runs on the uptime simulator (src/sim/uptime.ts) like the
// short commands monitors, logs, incident and statuspage (src/sim/shell/uptime.ts), which stay as they
// were: the fallback. Nothing reaches a network and no account exists.
//
// It ships only in a build with the release flag statustower (src/core/flags.ts STATUSTOWER_CLI, a
// build-time constant): commands.ts registers it only then, so every other build carries none of it and
// tools/check-dist.mjs keeps refusing the name there. Keep this module free of side effects at load.

import type { StatusPageSpec, UptimeIncidentSpec, UptimeMonitorSpec, UptimeSpec } from '../../content/types';
import { own } from '../../rules/own';
import { parseSql, runSql, SqlError } from '../logsql';
import { parseDuration } from '../obs/promql';
import { aggregate, allMonitors, intervalOf, type LogLine, logLines, MAX_WINDOW, monitorState, openReport, regionsOf, rememberShown, resourceId, RESOURCE_STATUSES, type ResourceStatus, stateSince, upAt, uptimeNow } from '../uptime';
import { ackIncident, ago, autoDown, componentStatus, createReport, headline, LABEL, resolveIncident, updateReport } from './uptime';
import { type CmdResult, type Command, type Ctx, fail, ok, timeOf } from './util';
import { parseFlags, type FlagSpec } from './parse';

/** The command's name, as the tool is called. */
export const TOWER_CLI = 'betterstack';
export const TOWER_CLI_USAGE = 'betterstack <command> [subcommand] [flags]: monitor, incident, on-call-schedule, status-page, status-report, status-update, source, tail, console, whoami (betterstack --help)';

const B = TOWER_CLI;
const NOTE = 'Simulated in Nines: no account, no network. The short forms monitors, logs, incident and statuspage work too.';

// ---------------------------------------------------------------- help

const ROOT_HELP = [
  `${B}: uptime monitors, incidents, on-call, status pages and logs from the terminal`,
  '',
  'Usage:',
  `  ${B} <command> [subcommand] [flags]`,
  '',
  'Commands:',
  '  monitor            list, get, create, update, pause and resume uptime monitors',
  '  incident           list, get, acknowledge and resolve incidents (they resolve themselves once the monitor passes)',
  '  on-call-schedule   who is on call now, and who is next',
  '  status-page        the public status pages: list, get',
  '  status-report      open a report on a status page: create, list, get',
  '  status-update      the next update in a report: create, list',
  '  source             the log sources: list',
  '  tail               print a log source\'s newest lines; -f follows it',
  '  console            run a SQL query over a log source',
  '  whoami             the signed-in user and team (signin, signout)',
  '  update             update this tool',
  '',
  'Flags:',
  '  -h, --help         help for any command, as in betterstack monitor --help',
  '      --json         after list or get: JSON instead of a table, as in betterstack incident list --json',
  '',
  NOTE,
];

type Help = { usage: string; about: string; subs?: [string, string][]; flags?: [string, string][]; examples?: string[] };

const HELP: Record<string, Help> = {
  monitor: {
    usage: `${B} monitor <subcommand> [flags]`,
    about: 'Uptime monitors: each checks an address from several regions, as often as every 30 seconds.',
    subs: [
      ['list', 'every monitor with its status, last check and response'],
      ['get <id>', 'one monitor: its address, status and last checks per region'],
      ['create --monitor-type status --url <url> [--name <name>]', 'a new monitor'],
      ['update <id> --paused true|false', 'pause or resume a monitor'],
      ['pause <id>, resume <id>', 'the same, shorter'],
    ],
    flags: [['--json', 'JSON instead of a table (list, get)']],
    examples: [`${B} monitor list`, `${B} monitor get checkout`],
  },
  incident: {
    usage: `${B} incident <subcommand> [flags]`,
    about: 'Incidents: a failing monitor opens one and pages whoever is on call until someone acknowledges it. Once the monitor passes again, the incident resolves itself.',
    subs: [
      ['list', 'the recent incidents and who has them'],
      ['get <id>', 'one incident: its cause, who acknowledged it, its monitor'],
      ['acknowledge <id>', 'take it: the paging stops, the incident is yours'],
      ['resolve <id>', 'close it by hand, once its monitor passes again (it also resolves itself then)'],
    ],
    flags: [['--json', 'JSON instead of a table (list, get)']],
    examples: [`${B} incident list`, `${B} incident acknowledge 4211`],
  },
  'on-call-schedule': {
    usage: `${B} on-call-schedule list [--json]`,
    about: 'Who is on call now, and who gets the page when nobody acknowledges it.',
    subs: [['list', 'the schedules and who is on call']],
  },
  'status-page': {
    usage: `${B} status-page <subcommand> [flags]`,
    about: 'The public status pages customers read. A resource turns red by itself while its monitor fails; what you know, the words, only gets there in a status report.',
    subs: [
      ['list', 'the status pages'],
      ['get [<id>]', 'what visitors see now: each resource, its ID and status, and the updates'],
    ],
    flags: [['--json', 'JSON instead of a table (list)']],
    examples: [`${B} status-page get`],
  },
  // The vendor's CLI documentation names no status-report or status-update command; these follow its
  // API (status reports holding status updates; per resource resolved, degraded or downtime;
  // notify_subscribers). The flag names --title, --resource, --status, --message, --notify and
  // --status-page are guesses (Mark's proposal of 10 Dec 2026), marked as such in the pull request.
  'status-report': {
    usage: `${B} status-report <subcommand> [flags]`,
    about: 'A status report tells customers about an incident on a status page: a title, the resources it hits with their status, and status updates. Statuses: downtime, degraded, resolved. What you are doing (investigating, a fix is out) goes in the message.',
    subs: [
      ['create --title "<title>" --resource <id> --status <status> --message "<text>" [--notify] [--status-page <id>]', 'open a report; its first update goes out with it'],
      ['list [--status-page <id>]', 'the reports, open and resolved'],
      ['get <report-id>', 'one report: its resources and its updates'],
    ],
    flags: [
      ['--resource <id>', 'a resource of the page (status-page get lists them); several: a,b'],
      ['--status <status>', 'downtime, degraded or resolved'],
      ['--notify', 'email the page\'s subscribers (off unless given)'],
    ],
    examples: [`${B} status-report create --title "Search is slow" --resource search --status degraded --message "Searches take long; we are investigating."`],
  },
  'status-update': {
    usage: `${B} status-update <subcommand> [flags]`,
    about: 'The next update in a status report. The resources you name take the new status; the others keep theirs. When none is left down or degraded, the report is resolved.',
    subs: [
      ['create <report-id> --resource <id> --status <status> --message "<text>" [--notify]', 'post an update to a report'],
      ['list <report-id>', 'the updates in a report'],
    ],
    flags: [
      ['--resource <id>', 'a resource of the page; several: a,b'],
      ['--status <status>', 'downtime, degraded or resolved'],
      ['--notify', 'email the page\'s subscribers (off unless given)'],
    ],
    examples: [`${B} status-update create 9101 --resource search --status resolved --message "Searches are fast again."`],
  },
  source: {
    usage: `${B} source list [--json]`,
    about: 'The log sources: every service on the box sends its lines to one of them. tail and console take a source\'s name or ID.',
    subs: [['list', 'the sources, their IDs and their lines in the last hour']],
  },
  tail: {
    usage: `${B} tail <source> [-n <lines>] [-f]`,
    about: 'Print a log source\'s newest lines. With -f it keeps following as lines arrive (here: for 30 seconds of game time).',
    flags: [
      ['-n, --lines <n>', 'how many lines (default 20, at most 500)'],
      ['-f, --follow', 'follow the source as lines arrive'],
    ],
    examples: [`${B} tail nginx -f`, `${B} tail shop -n 50`],
  },
  console: {
    usage: `${B} console <source> [--start-time now-1h] [-q "<SQL>"]`,
    about: 'Run SQL over a log source. This terminal has no interactive console: give the query with -q, after the source, or on stdin.',
    flags: [
      ['-q, --query <SQL>', 'the query: SELECT ... FROM logs [WHERE ...] [ORDER BY ...] [LIMIT n]'],
      ['--start-time <t>', 'how far back to look: now-30m, now-1h (default), now-6h at most here'],
    ],
    examples: [
      `${B} console shop -q "SELECT dt, level, message FROM logs WHERE level = 'fatal'"`,
      `${B} console nginx -q "SELECT count(*) FROM logs WHERE message LIKE '%refused%'"`,
      `${B} console db -q "SELECT dt, message FROM logs ORDER BY dt DESC LIMIT 5"`,
      'Columns: dt, source, level, message, raw, and each source\'s own fields (status). WHERE takes = != < > <= >=, LIKE and ILIKE (% and _), AND, OR, NOT and ( ).',
    ],
  },
  whoami: { usage: `${B} whoami`, about: 'The signed-in user and the team. signin and signout sign in and out.' },
  signin: { usage: `${B} signin`, about: 'Sign in (here: at once, no browser).' },
  signout: { usage: `${B} signout`, about: 'Sign out and forget the saved sign-in.' },
  update: { usage: `${B} update`, about: 'Update this tool to the newest version.' },
};

function helpOf(cmd: string): string[] {
  const h = HELP[cmd]!;
  const out = [h.about, '', 'Usage:', `  ${h.usage}`];
  if (h.subs) out.push('', 'Subcommands:', ...h.subs.map(([a, b]) => `  ${a}\n      ${b}`).flatMap((x) => x.split('\n')));
  if (h.flags) out.push('', 'Flags:', ...h.flags.map(([a, b]) => `  ${a.padEnd(20)} ${b}`));
  if (h.examples) out.push('', 'Examples:', ...h.examples.map((e) => `  ${e}`));
  out.push('', `Global flags: -h, --help. ${NOTE}`);
  return out;
}

// ---------------------------------------------------------------- errors

const err = (lines: string[], code = 1): CmdResult => fail(lines.map((l, i) => (i === 0 ? `Error: ${l}` : l)), code);

/** "Did you mean ...?" for a near miss: the short commands' words, and one or two letters off. */
const NEAR: Record<string, string> = { ack: 'acknowledge', show: 'get', ls: 'list', describe: 'get', monitors: 'monitor', incidents: 'incident', statuspage: 'status-page', 'status-pages': 'status-page', 'status-reports': 'status-report', 'status-updates': 'status-update', report: 'status-report', sources: 'source', logs: 'tail', search: 'console', query: 'console', sql: 'console', post: 'create', oncall: 'on-call-schedule', 'on-call': 'on-call-schedule', login: 'signin', logout: 'signout' };
function suggest(word: string, known: readonly string[]): string | undefined {
  const near = own(NEAR, word);
  if (near !== undefined && known.includes(near)) return near;
  const dist = (a: string, b: string): number => {
    const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array<number>(b.length).fill(0)]);
    for (let j = 1; j <= b.length; j++) d[0]![j] = j;
    for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i]![j] = Math.min(d[i - 1]![j]! + 1, d[i]![j - 1]! + 1, d[i - 1]![j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
    return d[a.length]![b.length]!;
  };
  return word.length <= 40 ? known.find((k) => dist(word, k) <= 2) : undefined;
}
function unknown(word: string, parent: string, known: readonly string[]): CmdResult {
  if (word.startsWith('-')) return err([`unknown flag: ${word.split('=')[0]}`, `Run '${parent} --help' for usage.`]);
  const s = suggest(word, known);
  return err([`unknown command "${word}" for "${parent}"`, ...(s ? ['', 'Did you mean this?', `        ${s}`, ''] : []), `Run '${parent} --help' for usage.`]);
}

/** Flags for one subcommand: --json everywhere, the rest as given. */
function flagsOf(cmd: string, args: string[], spec: FlagSpec, withJson = false): { f: Record<string, string | true>; rest: string[] } | CmdResult {
  const r = parseFlags(args, { ...spec, long: { ...(withJson ? { json: 'bool' as const } : {}), ...spec.long } });
  if (!r.ok) {
    const bad = r.bad.startsWith('--') ? r.bad.split('=')[0]! : r.bad;
    if (r.bad.includes('=') && spec.long?.[bad.slice(2)] === 'bool') return err([`flag ${bad} takes no value: give ${bad} alone, or leave it out`, `Run '${B} ${cmd} --help' for usage.`]);
    const known = Object.keys(spec.long ?? {}).length > 0 || spec.value || spec.bool;
    return err([`${known && (spec.long?.[bad.slice(2)] === 'value' || spec.value?.includes(bad.slice(1))) ? `flag needs an argument: ${bad}` : `unknown flag: ${bad}`}`, `Run '${B} ${cmd} --help' for usage.`]);
  }
  return { f: r.flags, rest: r.rest };
}
/** A shared action's failure (src/sim/shell/uptime.ts), in this tool's error shape. */
const asError = (r: CmdResult): CmdResult => (r.exit === 0 ? r : { ...r, out: r.out.map((l, i) => (i === 0 ? `Error: ${l}` : l)) });
const isRes = (x: unknown): x is CmdResult => typeof x === 'object' && x !== null && 'exit' in x;
const json = (v: unknown): CmdResult => ok(JSON.stringify(v, null, 2).split('\n'));

/** A table: a header and rows, each column as wide as its widest cell. */
function table(head: string[], rows: string[][]): string[] {
  const w = head.map((h, i) => Math.max(h.length, ...rows.map((r) => (r[i] ?? '').length)));
  const line = (r: string[]) => r.map((c, i) => (i === r.length - 1 ? c : c.padEnd(w[i]! + 2))).join('').trimEnd();
  return [line(head), ...rows.map(line)];
}

// ---------------------------------------------------------------- monitors

const STATUS: Record<string, string> = { up: 'up', down: 'down', degraded: 'degraded', paused: 'paused' };
const wobble = (key: string): number => [...key].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 997, 7) % 23;
const lastCheck = (spec: UptimeSpec, t: number): number => Math.floor(t / (intervalOf(spec) * 1000)) * intervalOf(spec) * 1000;
const iso = (ctx: Ctx, t: number): string => timeOf(ctx.s, '%F %T', t);

function monitorRow(ctx: Ctx, spec: UptimeSpec, m: UptimeMonitorSpec) {
  const u = ctx.s.uptime!;
  const now = uptimeNow(ctx.s);
  const st = monitorState(u, m, now);
  return {
    id: m.id,
    name: m.name,
    url: m.url,
    status: STATUS[st]!,
    last_checked_at: st === 'paused' ? null : iso(ctx, lastCheck(spec, now)),
    response_ms: st === 'up' || st === 'degraded' ? (m.ms ?? 150) : null,
    error: st === 'down' ? (m.error ?? 'connection timed out') : null,
    paused_reason: st === 'paused' ? (m.paused ?? 'paused by you') : null,
    since: st === 'paused' ? null : iso(ctx, stateSince(u, m.id, now)),
  };
}

function findMonitor(ctx: Ctx, spec: UptimeSpec, id: string | undefined, sub: string): UptimeMonitorSpec | CmdResult {
  const all = allMonitors(spec, ctx.s.uptime!);
  if (id === undefined) return err([`${sub} needs a monitor ID; ${B} monitor list shows them`]);
  const m = all.find((x) => x.id === id || x.name.toLowerCase() === id.toLowerCase());
  return m ?? err([`monitor "${id}" not found (404). Monitor IDs here: ${all.map((x) => x.id).join(', ')}`]);
}

function monitor(ctx: Ctx, spec: UptimeSpec, args: string[]): CmdResult {
  const u = ctx.s.uptime!;
  const [sub, ...a] = args;
  const SUBS = ['list', 'get', 'create', 'update', 'pause', 'resume'];
  if (sub === undefined) return ok(helpOf('monitor'));
  if (!SUBS.includes(sub)) return unknown(sub, `${B} monitor`, SUBS);
  const now = uptimeNow(ctx.s);
  if (sub === 'list') {
    const r = flagsOf('monitor list', a, {}, true);
    if (isRes(r)) return r;
    if (r.rest.length > 0) return err([`"${B} monitor list" takes no arguments, got ${r.rest.join(' ')}`]);
    const rows = allMonitors(spec, u).map((m) => monitorRow(ctx, spec, m));
    if (r.f['json']) return json(rows);
    const down = rows.filter((x) => x.status === 'down').length;
    return ok([
      ...table(
        ['ID', 'NAME', 'STATUS', 'LAST CHECKED', 'RESPONSE'],
        rows.map((x) => [x.id, x.name, x.status, x.last_checked_at === null ? '-' : ago(now - lastCheck(spec, now)), x.paused_reason ?? x.error ?? `${x.response_ms} ms${x.status === 'degraded' ? ' (slow)' : ''}`]),
      ),
      '',
      down === 0 ? 'All monitors are up.' : `${down} monitor${down === 1 ? ' is' : 's are'} down. ${B} monitor get <id> shows the last checks.`,
    ]);
  }
  if (sub === 'get') {
    const r = flagsOf('monitor get', a, {}, true);
    if (isRes(r)) return r;
    if (r.rest.length > 1) return err([`"${B} monitor get" takes one monitor ID, got ${r.rest.length}`]);
    const m = findMonitor(ctx, spec, r.rest[0], 'monitor get');
    if (isRes(m)) return m;
    if (!u.viewed.includes(m.id)) u.viewed.push(m.id);
    const row = monitorRow(ctx, spec, m);
    const step = intervalOf(spec) * 1000;
    const last = lastCheck(spec, now);
    const checks: { at: string; region: string; ok: boolean; response_ms: number | null; error: string | null }[] = [];
    if (row.status !== 'paused') {
      for (let k = 3; k >= 0; k--) {
        regionsOf(spec).forEach((region, i) => {
          const t = last - k * step + i * 2000;
          const up = upAt(u, m.id, t);
          checks.push({ at: timeOf(ctx.s, '%H:%M:%S', t), region, ok: up, response_ms: up ? (m.ms ?? 150) + wobble(`${m.id}${t - i * 2000}${region}`) - 11 : null, error: up ? null : (m.error ?? 'connection timed out') });
        });
      }
    }
    if (r.f['json']) return json({ ...row, monitor_type: 'status', check_frequency: intervalOf(spec), regions: regionsOf(spec), request_timeout_ms: m.threshold ?? 1000, checks });
    const open = (spec.incidents ?? []).filter((i) => i.monitor === m.id && own(u.incidents, i.id)?.state !== 'resolved');
    const out = [
      `${m.name} (${m.id})`,
      `  URL              ${m.url}`,
      `  Monitor type     status (HTTP GET, any 2xx passes)`,
      `  Check frequency  ${intervalOf(spec)}s, from ${regionsOf(spec).join(', ')}; slow above ${m.threshold ?? 1000} ms`,
      `  Status           ${row.status}${row.status === 'paused' ? ` (${row.paused_reason})` : `, since ${row.since} (${ago(now - stateSince(u, m.id, now))})`}`,
      ...open.map((i) => `  Incident         ${i.id}, ${own(u.incidents, i.id)!.state}: ${B} incident get ${i.id}`),
    ];
    if (checks.length > 0) out.push('', ...table(['CHECKED', 'REGION', 'RESULT'], checks.map((c) => [c.at, c.region, c.ok ? `ok ${c.response_ms} ms${(c.response_ms ?? 0) > (m.threshold ?? 1000) ? ' (slow)' : ''}` : `failed: ${c.error}`])).map((l) => `  ${l}`));
    return ok(out);
  }
  if (sub === 'create') {
    const r = flagsOf('monitor create', a, { long: { 'monitor-type': 'value', url: 'value', name: 'value', 'pronounceable-name': 'value' } });
    if (isRes(r)) return r;
    if (r.rest.length > 0) return err([`"${B} monitor create" takes flags only, got ${r.rest.join(' ')}`]);
    const type = String(r.f['monitor-type'] ?? 'status');
    const url = r.f['url'];
    if (url === undefined || url === true) return err(['required flag "url" not set', `Usage: ${B} monitor create --monitor-type status --url <url> [--name <name>]`]);
    const TYPES = ['status', 'expected_status_code', 'keyword', 'keyword_absence', 'ping', 'tcp', 'udp', 'smtp', 'pop', 'imap', 'dns', 'playwright'];
    if (!TYPES.includes(type)) return err([`invalid value "${type}" for --monitor-type: one of ${TYPES.join(', ')}`]);
    if (!['status', 'expected_status_code', 'keyword', 'keyword_absence'].includes(type)) return err([`--monitor-type ${type}: this simulation checks web addresses only; use status`]);
    if (!/^https?:\/\/[A-Za-z0-9.-]+(:\d+)?(\/\S*)?$/.test(url) || url.length > 200) return err([`--url ${url}: give a web address: http or https, a host, a path`]);
    const freq = intervalOf(spec);
    const all = allMonitors(spec, u);
    if (all.length >= 20) return err(['this team has 20 monitors, the most this simulation keeps']);
    const nameIn = r.f['name'] ?? r.f['pronounceable-name'];
    const name = typeof nameIn === 'string' && nameIn.trim() !== '' ? nameIn.trim().slice(0, 40) : url.replace(/^https?:\/\//, '').replace(/\/$/, '');
    const base = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 24) || 'monitor';
    let id = base;
    for (let n = 2; all.some((m) => m.id === id); n++) id = `${base}-${n}`;
    const m: UptimeMonitorSpec = { id, name, url, ms: 120 + wobble(url) * 3 };
    (u.created ??= []).push(m);
        return ok([`Created monitor ${id} (${name}).`, `  ${type} checks of ${url} every ${freq}s from ${regionsOf(spec).join(', ')}.`, `  ${B} monitor get ${id} shows its checks.`]);
  }
  // update, pause, resume
  const r = flagsOf(`monitor ${sub}`, a, sub === 'update' ? { long: { paused: 'value' } } : {});
  if (isRes(r)) return r;
  if (r.rest.length > 1) return err([`"${B} monitor ${sub}" takes one monitor ID, got ${r.rest.length}`]);
  const m = findMonitor(ctx, spec, r.rest[0], `monitor ${sub}`);
  if (isRes(m)) return m;
  let paused: boolean;
  if (sub === 'update') {
    const p = r.f['paused'];
    if (p === undefined) return err(['nothing to update: give --paused true or --paused false', `Run '${B} monitor --help' for usage.`]);
    if (p !== 'true' && p !== 'false') return err([`invalid value "${String(p)}" for --paused: true or false`]);
    paused = p === 'true';
  } else paused = sub === 'pause';
  (u.paused ??= {})[m.id] = paused;
  return ok([`Monitor ${m.id} ${paused ? 'paused: no checks, no alerts, until you resume it' : 'resumed: checks start again'}.`]);
}

// ---------------------------------------------------------------- incidents and on-call

function incidentRow(ctx: Ctx, spec: UptimeSpec, i: UptimeIncidentSpec) {
  const st = ctx.s.uptime!.incidents[i.id]!;
  const m = spec.monitors.find((x) => x.id === i.monitor);
  return {
    id: i.id,
    name: `${m?.name ?? i.monitor} is down`,
    monitor: i.monitor,
    cause: m?.error ?? 'connection timed out',
    status: st.state,
    started_at: iso(ctx, st.started),
    acknowledged_at: st.acked === undefined ? null : iso(ctx, st.acked),
    acknowledged_by: st.acked === undefined ? null : 'you',
    resolved_at: st.resolved === undefined ? null : iso(ctx, st.resolved),
    resolved_by: st.resolved === undefined ? null : st.auto ? 'automatically (the monitor passed again)' : 'you',
    escalated_to: st.escalated ? (i.escalate_to ?? 'the next person on call') : null,
  };
}

function incident(ctx: Ctx, spec: UptimeSpec, args: string[]): CmdResult {
  const u = ctx.s.uptime!;
  const [sub, ...a] = args;
  const SUBS = ['list', 'get', 'acknowledge', 'resolve'];
  if (sub === undefined) return ok(helpOf('incident'));
  if (!SUBS.includes(sub)) return unknown(sub, `${B} incident`, SUBS);
  const r = flagsOf(`incident ${sub}`, a, {}, sub === 'list' || sub === 'get');
  if (isRes(r)) return r;
  const incidents = spec.incidents ?? [];
  const now = uptimeNow(ctx.s);
  if (sub === 'list') {
    if (r.rest.length > 0) return err([`"${B} incident list" takes no arguments, got ${r.rest.join(' ')}`]);
    const rows = incidents.map((i) => incidentRow(ctx, spec, i));
    if (r.f['json']) return json(rows);
    if (rows.length === 0) return ok(['No incidents.']);
    return ok(table(['ID', 'NAME', 'CAUSE', 'STATUS', 'STARTED', 'ON CALL'], rows.map((x) => {
      const st = u.incidents[x.id]!;
      const who = x.status === 'triggered' ? (x.escalated_to ? `escalated to ${x.escalated_to}` : 'paging you') : x.status === 'acknowledged' ? 'you' : '-';
      return [x.id, x.name, x.cause, x.status === 'triggered' ? 'started' : x.status, ago(now - st.started), who];
    })));
  }
  if (r.rest.length !== 1) return err([`"${B} incident ${sub}" takes one incident ID${r.rest.length === 0 ? `; ${B} incident list shows them` : `, got ${r.rest.length}`}`]);
  const i = incidents.find((x) => x.id === r.rest[0]);
  if (!i || !own(u.incidents, i.id)) return err([`incident "${r.rest[0]}" not found (404)${incidents.length > 0 ? `. Incident IDs here: ${incidents.map((x) => x.id).join(', ')}` : ''}`]);
  if (sub === 'acknowledge') return asError(ackIncident(ctx, i, 'incident'));
  if (sub === 'resolve') return asError(resolveIncident(ctx, spec, i, 'incident'));
  const row = incidentRow(ctx, spec, i);
  if (r.f['json']) return json(row);
  const m = spec.monitors.find((x) => x.id === i.monitor);
  return ok([
    `Incident ${row.id}: ${row.name}`,
    `  Cause            ${row.cause}${m ? ` (${m.url})` : ''}`,
    `  Status           ${row.status === 'triggered' ? 'started, not acknowledged' : row.status}`,
    `  Started          ${row.started_at} (${ago(now - u.incidents[i.id]!.started)})`,
    ...(row.acknowledged_at ? [`  Acknowledged     ${row.acknowledged_at} by you`] : []),
    ...(row.escalated_to ? [`  Escalated        to ${row.escalated_to}: nobody acknowledged it in time`] : []),
    ...(row.resolved_at ? [`  Resolved         ${row.resolved_at}${u.incidents[i.id]!.auto ? `, by itself: ${i.monitor} passed its checks again` : ' by you'}`] : []),
    `  Monitor          ${i.monitor}, ${m && upAt(u, m.id, now) ? 'passing again' : 'still failing'}: ${B} monitor get ${i.monitor}`,
  ]);
}

function onCall(ctx: Ctx, spec: UptimeSpec, args: string[]): CmdResult {
  const [sub, ...a] = args;
  if (sub === undefined) return ok(helpOf('on-call-schedule'));
  if (sub !== 'list') return unknown(sub, `${B} on-call-schedule`, ['list']);
  const r = flagsOf('on-call-schedule list', a, {}, true);
  if (isRes(r)) return r;
  const next = [...new Set((spec.incidents ?? []).map((i) => i.escalate_to ?? 'the next person on call'))].join(', ') || 'nobody';
  const rows = [{ name: 'Primary', on_call_now: `${ctx.s.user} (you)`, escalates_to: next }];
  if (r.f['json']) return json(rows);
  return ok(table(['SCHEDULE', 'ON CALL NOW', 'ESCALATES TO'], rows.map((x) => [x.name, x.on_call_now, x.escalates_to])));
}

// ---------------------------------------------------------------- status pages

const pageId = (p: StatusPageSpec): string => p.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'status';

function pageOf(spec: UptimeSpec, id: string | true | undefined): StatusPageSpec | CmdResult {
  const page = spec.statuspage;
  if (!page) return err(['this team has no status pages']);
  if (id === undefined || id === pageId(page) || id === page.url) return page;
  return err([`status page "${String(id)}" not found (404). Status page IDs here: ${pageId(page)}`]);
}

function statusPage(ctx: Ctx, spec: UptimeSpec, args: string[]): CmdResult {
  const u = ctx.s.uptime!;
  const [sub, ...a] = args;
  if (sub === undefined) return ok(helpOf('status-page'));
  if (sub !== 'list' && sub !== 'get') return unknown(sub, `${B} status-page`, ['list', 'get']);
  const r = flagsOf(`status-page ${sub}`, a, {}, sub === 'list');
  if (isRes(r)) return r;
  const open = u.page.status !== 'operational' && u.page.status !== 'resolved';
  if (sub === 'list') {
    if (!spec.statuspage) return r.f['json'] ? json([]) : ok(['No status pages.']);
    const p = spec.statuspage;
    // what visitors see as a whole: an automatic downtime is never hidden behind a milder report
    const status = autoDown(ctx, spec, p).length > 0 ? 'downtime' : open ? LABEL[u.page.status].toLowerCase() : 'operational';
    const rows = [{ id: pageId(p), name: p.title, url: p.url, status, reports: (u.page.reports ?? []).length }];
    if (r.f['json']) return json(rows);
    return ok(table(['ID', 'NAME', 'URL', 'STATUS'], rows.map((x) => [x.id, x.name, x.url, x.status])));
  }
  if (r.rest.length > 1) return err([`"${B} status-page get" takes one status page ID, got ${r.rest.length}`]);
  const p = pageOf(spec, r.rest[0]);
  if (isRes(p)) return p;
  const out = [`${p.title} (${pageId(p)})  ${p.url}`, ''];
  out.push(...table(['RESOURCE', 'ID', 'STATUS'], p.components.map((c) => {
    const v = componentStatus(ctx, spec, c);
    return [c.name, resourceId(c.name), `${v.label}${v.auto ? ' (automatic: its monitor fails)' : ''}`];
  })).map((l) => `  ${l}`));
  const rep = openReport(u);
  out.push('', open && rep ? `Open report ${rep.id} "${rep.title}" (${aggregate(rep.resources)}): ${u.page.updates.at(-1)?.text ?? ''}` : headline(ctx, spec, p, `${B} status-report create --help`));
  if (u.page.updates.length > 0) {
    out.push('', 'UPDATES (newest first)');
    for (const x of [...u.page.updates].reverse()) out.push(`  ${timeOf(ctx.s, '%H:%M', x.at)}  ${LABEL[x.status].padEnd(14)}${x.text}`);
  }
  return ok(out);
}

/** --resource checkout or --resource checkout,storefront with --status: the page's resources by ID or name. */
function resourcesOf(p: StatusPageSpec, f: Record<string, string | true>, cmd: string): Record<string, ResourceStatus> | CmdResult {
  const want = f['resource'];
  const st = f['status'];
  const ids = p.components.map((c) => resourceId(c.name));
  if (want === undefined || want === true) return err([`required flag "resource" not set: which resource the update is about. Resources here: ${ids.join(', ')} (${B} status-page get)`, `Usage: ${HELP[cmd]!.subs![0]![0].replace(/^/, `${B} ${cmd} `)}`]);
  if (st === undefined || st === true) return err([`required flag "status" not set: ${RESOURCE_STATUSES.join(', ')}`]);
  if (!(RESOURCE_STATUSES as readonly string[]).includes(st)) {
    const w = st.toLowerCase();
    const classic = ['investigating', 'identified', 'monitoring'].includes(w);
    const why = classic ? [`A resource is downtime, degraded or resolved; "${st}" is what you are doing, so it goes in --message, as in --message "Investigating failed payments."`]
      : w === 'operational' || w === 'up' ? ['A resource that works again is resolved: --status resolved.']
      : w === 'down' || w === 'outage' ? ['A resource that is down is downtime: --status downtime.'] : [];
    return err([`invalid value "${st}" for --status: one of ${RESOURCE_STATUSES.join(', ')}`, ...why]);
  }
  const out: Record<string, ResourceStatus> = {};
  for (const w of want.split(',').map((x) => x.trim()).filter((x) => x !== '')) {
    const c = p.components.find((x) => resourceId(x.name) === w.toLowerCase() || x.name.toLowerCase() === w.toLowerCase() || x.monitor === w);
    if (!c) return err([`resource "${w}" not found (404) on ${pageId(p)}. Resources here: ${ids.join(', ')}`]);
    out[resourceId(c.name)] = st as ResourceStatus;
  }
  if (Object.keys(out).length === 0) return err([`--resource: give a resource ID. Resources here: ${ids.join(', ')}`]);
  return out;
}

const NO_MESSAGE = 'required flag "message" not set: what the people reading the page should know, in quotes';
/** --message "...": the words customers read. A stray word (an unquoted message) is refused, never guessed. */
function messageOf(f: Record<string, string | true>, rest: string[]): string | CmdResult {
  if (rest.length > 0) return err([`unexpected argument "${rest[0]}": put the whole message in quotes, as in --message "We are investigating failed payments."`]);
  const m = typeof f['message'] === 'string' ? f['message'].trim().slice(0, 280) : '';
  return m === '' ? err([NO_MESSAGE]) : m;
}

function reportOf(u: NonNullable<Ctx['s']['uptime']>, id: string | undefined, cmd: string) {
  const all = u.page.reports ?? [];
  if (id === undefined) return err([`${cmd} needs a report ID${all.length > 0 ? `; ${B} status-report list shows them` : `; no reports yet (${B} status-report create)`}`]);
  return all.find((x) => x.id === id) ?? err([`status report "${id}" not found (404)${all.length > 0 ? `. Report IDs here: ${all.map((x) => x.id).join(', ')}` : ''}`]);
}

function statusReport(ctx: Ctx, spec: UptimeSpec, args: string[]): CmdResult {
  const u = ctx.s.uptime!;
  const [sub, ...a] = args;
  if (sub === undefined) return ok(helpOf('status-report'));
  if (!['create', 'list', 'get'].includes(sub)) return unknown(sub, `${B} status-report`, ['create', 'list', 'get']);
  const long: FlagSpec['long'] = { 'status-page': 'value', ...(sub === 'create' ? { title: 'value', resource: 'value', status: 'value', message: 'value', notify: 'bool', 'report-type': 'value' } : {}) };
  const r = flagsOf(`status-report ${sub}`, a, { long }, sub !== 'create');
  if (isRes(r)) return r;
  const p = pageOf(spec, r.f['status-page']);
  if (isRes(p)) return p;
  const reports = u.page.reports ?? [];
  if (sub === 'list') {
    if (r.rest.length > 0) return err([`"${B} status-report list" takes no arguments, got ${r.rest.join(' ')}`]);
    const rows = reports.map((x) => ({ id: x.id, title: x.title, report_type: 'manual', aggregate_state: aggregate(x.resources), starts_at: iso(ctx, x.created), resolved_at: x.resolved === undefined ? null : iso(ctx, x.resolved), updates: u.page.updates.filter((y) => y.report === x.id).length }));
    if (r.f['json']) return json(rows);
    if (rows.length === 0) return ok([`No reports on ${pageId(p)} yet.`]);
    return ok(table(['ID', 'TITLE', 'STATE', 'STARTED', 'UPDATES'], rows.map((x) => [x.id, x.title, x.aggregate_state, x.starts_at, String(x.updates)])));
  }
  if (sub === 'get') {
    if (r.rest.length > 1) return err([`"${B} status-report get" takes one report ID, got ${r.rest.length}`]);
    const rep = reportOf(u, r.rest[0], 'status-report get');
    if (isRes(rep)) return rep;
    const ups = u.page.updates.filter((y) => y.report === rep.id);
    if (r.f['json']) return json({ id: rep.id, title: rep.title, report_type: 'manual', aggregate_state: aggregate(rep.resources), affected_resources: Object.entries(rep.resources).map(([id, status]) => ({ status_page_resource_id: id, status })), status_updates: ups.map((y) => ({ published_at: iso(ctx, y.at), message: y.text, affected_resources: Object.entries(y.resources ?? {}).map(([id, status]) => ({ status_page_resource_id: id, status })), notify_subscribers: y.notify === true })) });
    return ok([
      `Status report ${rep.id}: ${rep.title}`,
      `  State            ${aggregate(rep.resources)}${rep.resolved === undefined ? '' : `, since ${iso(ctx, rep.resolved)}`}`,
      `  Resources        ${Object.entries(rep.resources).map(([id, st]) => `${id} ${st}`).join(', ')}`,
      '',
      ...table(['PUBLISHED', 'RESOURCES', 'NOTIFIED', 'MESSAGE'], ups.map((y) => [timeOf(ctx.s, '%H:%M:%S', y.at), Object.entries(y.resources ?? {}).map(([id, st]) => `${id} ${st}`).join(', '), y.notify ? 'yes' : 'no', y.text])).map((l) => `  ${l}`),
    ]);
  }
  const title = r.f['title'];
  if (title === undefined || title === true || title.trim() === '') return err(['required flag "title" not set: a short title customers see, in quotes', `Usage: ${B} ${HELP['status-report']!.subs![0]![0].replace(/^/, 'status-report ')}`]);
  const type = r.f['report-type'];
  if (type !== undefined && type !== 'manual') return err([`--report-type ${String(type)}: this simulation writes manual reports only (maintenance is planned work, not an incident)`]);
  const res = resourcesOf(p, r.f, 'status-report');
  if (isRes(res)) return res;
  const msg = messageOf(r.f, r.rest);
  if (isRes(msg)) return msg;
  return asError(createReport(ctx, spec, p, title.trim().slice(0, 60), { resources: res, text: msg, notify: r.f['notify'] === true }, B));
}

function statusUpdate(ctx: Ctx, spec: UptimeSpec, args: string[]): CmdResult {
  const u = ctx.s.uptime!;
  const [sub, ...a] = args;
  if (sub === undefined) return ok(helpOf('status-update'));
  if (sub !== 'create' && sub !== 'list') return unknown(sub, `${B} status-update`, ['create', 'list']);
  const long: FlagSpec['long'] = { 'status-page': 'value', ...(sub === 'create' ? { resource: 'value', status: 'value', message: 'value', notify: 'bool' } : {}) };
  const r = flagsOf(`status-update ${sub}`, a, { long }, sub === 'list');
  if (isRes(r)) return r;
  const p = pageOf(spec, r.f['status-page']);
  if (isRes(p)) return p;
  const [id, ...words] = r.rest;
  const rep = reportOf(u, id, `status-update ${sub}`);
  if (isRes(rep)) return rep;
  if (sub === 'list') {
    if (words.length > 0) return err([`"${B} status-update list" takes one report ID, got ${r.rest.length}`]);
    const ups = u.page.updates.filter((y) => y.report === rep.id).map((y, n) => ({ id: `${rep.id}-${n + 1}`, published_at: iso(ctx, y.at), affected_resources: y.resources ?? {}, notify_subscribers: y.notify === true, message: y.text }));
    if (r.f['json']) return json(ups);
    return ok(table(['ID', 'PUBLISHED', 'RESOURCES', 'NOTIFIED', 'MESSAGE'], ups.map((y) => [y.id, y.published_at, Object.entries(y.affected_resources).map(([k, v]) => `${k} ${v}`).join(', '), y.notify_subscribers ? 'yes' : 'no', y.message])));
  }
  const res = resourcesOf(p, r.f, 'status-update');
  if (isRes(res)) return res;
  const msg = messageOf(r.f, words);
  if (isRes(msg)) return msg;
  return asError(updateReport(ctx, spec, p, rep, { resources: res, text: msg, notify: r.f['notify'] === true }, B));
}

// ---------------------------------------------------------------- logs: sources, tail, console

/** A source's ID: six digits from its name, so the same in every session. */
export const sourceId = (name: string): string => String(100000 + ([...name].reduce((a, c) => (a * 131 + c.charCodeAt(0)) % 899_993, 17) % 899_999));
const sourcesOf = (spec: UptimeSpec): string[] => [...new Set((spec.logs ?? []).map((l) => l.source))].sort();

function findSource(spec: UptimeSpec, want: string | undefined, cmd: string): string | CmdResult {
  const all = sourcesOf(spec);
  if (want === undefined) return err([`${cmd} needs a source: its name or ID (${B} source list)`]);
  const s = all.find((x) => x === want || sourceId(x) === want);
  return s ?? err([`source "${want}" not found (404). ${all.length > 0 ? `Sources here: ${all.map((x) => `${x} (${sourceId(x)})`).join(', ')}` : 'This team has no log sources.'}`]);
}

function source(ctx: Ctx, spec: UptimeSpec, args: string[]): CmdResult {
  const [sub, ...a] = args;
  if (sub === undefined) return ok(helpOf('source'));
  if (sub !== 'list') return unknown(sub, `${B} source`, ['list']);
  const r = flagsOf('source list', a, {}, true);
  if (isRes(r)) return r;
  const now = uptimeNow(ctx.s);
  const counts = new Map<string, number>(sourcesOf(spec).map((x) => [x, 0]));
  for (const l of logLines(ctx.s.uptime!, spec, now - 3600_000, now)) counts.set(l.source, (counts.get(l.source) ?? 0) + 1);
  const rows = [...counts].map(([name, lines]) => ({ id: sourceId(name), name, lines_last_hour: lines }));
  if (r.f['json']) return json(rows);
  if (rows.length === 0) return ok(['No log sources.']);
  return ok([...table(['ID', 'NAME', 'LINES (1h)'], rows.map((x) => [x.id, x.name, String(x.lines_last_hour)])), '', `${B} tail <name|id> prints the newest lines; ${B} console <name|id> runs SQL over them.`]);
}

const tailLine = (ctx: Ctx, l: LogLine): string => {
  const fields = Object.entries(l.fields).map(([k, v]) => `${k}=${v}`).join(' ');
  return `${iso(ctx, l.t)}  ${l.level.toUpperCase().padEnd(5)}  ${l.text}${fields ? `  ${fields}` : ''}`;
};

/** How long tail -f follows here, in game seconds. */
export const FOLLOW_FOR = 30;

function tail(ctx: Ctx, spec: UptimeSpec, args: string[]): CmdResult {
  const norm = args.flatMap((x) => (/^-\d+$/.test(x) ? ['-n', x.slice(1)] : [x]));
  const r = flagsOf('tail', norm, { bool: 'f', value: 'n', long: { follow: 'bool', lines: 'value' } });
  if (isRes(r)) return r;
  if (r.rest.length > 1) return err([`"${B} tail" takes one source, got ${r.rest.length}`]);
  const src = findSource(spec, r.rest[0], 'tail');
  if (isRes(src)) return src;
  const nRaw = r.f['n'] ?? r.f['lines'] ?? '20';
  const n = Number(nRaw);
  if (!Number.isInteger(n) || n < 1 || n > 500) return err([`invalid value "${String(nRaw)}" for -n: a whole number from 1 to 500`]);
  const u = ctx.s.uptime!;
  const now = uptimeNow(ctx.s);
  const all = logLines(u, spec, now - MAX_WINDOW * 1000, now).filter((l) => l.source === src);
  const shown = all.slice(-n);
  const follow = r.f['f'] === true || r.f['follow'] === true;
  const more = follow ? logLines(u, spec, now + 1, now + FOLLOW_FOR * 1000).filter((l) => l.source === src) : [];
  rememberShown(u, [...shown, ...more], all.length + more.length);
  const out = shown.length === 0 && more.length === 0 ? [`(no lines from ${src} in the last ${MAX_WINDOW / 3600}h)`] : [...shown, ...more].map((l) => tailLine(ctx, l));
  if (!follow) return ok(out);
  out.push(`-- followed ${src} for ${FOLLOW_FOR}s of game time (${more.length} new line${more.length === 1 ? '' : 's'}); the prompt comes back here, where a real terminal would wait for Ctrl+C --`);
  return { out, exit: 0, ui: { paced: true } };
}

/** "now-1h", "now-30m", "1h", or an absent flag (an hour): seconds back from now. */
function startOf(v: string | true | undefined): number | null {
  if (v === undefined) return 3600;
  if (v === true) return null;
  const m = /^(?:now-)?(\d+[smhd])$/.exec(v.trim());
  const d = m ? parseDuration(m[1]!) : null;
  return d === null || !Number.isFinite(d) || d < 1 ? null : d;
}

function consoleCmd(ctx: Ctx, spec: UptimeSpec, args: string[], stdin: string[] | null): CmdResult {
  const r = flagsOf('console', args, { value: 'q', long: { query: 'value', 'start-time': 'value', 'end-time': 'value' } });
  if (isRes(r)) return r;
  const [want, ...words] = r.rest;
  const src = findSource(spec, want, 'console');
  if (isRes(src)) return src;
  const back = startOf(r.f['start-time']);
  if (back === null) return err([`invalid value "${String(r.f['start-time'])}" for --start-time: as in now-30m, now-1h or now-6h`]);
  if (r.f['end-time'] !== undefined && r.f['end-time'] !== 'now') return err(['--end-time: only now in this simulation']);
  const qFlag = r.f['q'] ?? r.f['query'];
  const sql = (typeof qFlag === 'string' ? qFlag : words.length > 0 ? words.join(' ') : (stdin ?? []).join(' ')).trim();
  if (sql === '') {
    return ok([
      `Connected to source ${src} (${sourceId(src)}), the last ${Math.min(back, MAX_WINDOW) >= 3600 ? `${Math.round(Math.min(back, MAX_WINDOW) / 360) / 10}h` : `${Math.max(1, Math.round(back / 60))}m`}.`,
      'This terminal has no interactive console: give the query with -q, as in',
      `  ${B} console ${src} -q "SELECT dt, level, message FROM logs ORDER BY dt DESC LIMIT 10"`,
      `${B} console --help shows the columns and what WHERE takes.`,
    ]);
  }
  const u = ctx.s.uptime!;
  const now = uptimeNow(ctx.s);
  const window = Math.min(back, MAX_WINDOW);
  const lines = logLines(u, spec, now - window * 1000, now).filter((l) => l.source === src);
  const extra = (spec.logs ?? []).filter((l) => l.source === src).flatMap((l) => Object.keys(l.fields ?? {}));
  try {
    const q = parseSql(sql);
    const res = runSql(q, lines, ['logs', src, `t${sourceId(src)}_logs`], (t) => iso(ctx, t), extra);
    const shows = q.columns.some((c) => c === '*' || c === 'message' || c === 'raw');
    if (shows) rememberShown(u, res.lines, res.matched);
    else rememberShown(u, [], 0);
    const out = back > MAX_WINDOW ? [`(lines are kept for ${MAX_WINDOW / 3600}h here: queried the last ${MAX_WINDOW / 3600}h)`] : [];
    const cell = (v: string | number | undefined, c: string): string => (v === undefined ? '' : c === 'dt' && typeof v === 'number' ? iso(ctx, v) : String(v));
    if (res.rows.length === 0) return ok([...out, '0 rows.']);
    out.push(...table(res.columns, res.rows.map((row) => res.columns.map((c) => cell(row[c], c)))));
    const n = res.rows.length;
    out.push('', q.columns[0] === 'count()' ? '1 row.' : n < res.matched ? `${n} of ${res.matched} rows (LIMIT ${q.limit ?? `${n}, the default`}).` : `${n} row${n === 1 ? '' : 's'}.`);
    return ok(out);
  } catch (e) {
    if (!(e instanceof SqlError)) throw e;
    u.errors++;
    return err([`query failed: ${e.message}`], 1);
  }
}

// ---------------------------------------------------------------- the account

function account(ctx: Ctx, cmd: string): CmdResult {
  const u = ctx.s.uptime!;
  if (cmd === 'signout') {
    u.signedOut = true;
    return ok(['Signed out. The saved sign-in on this machine is gone.']);
  }
  if (cmd === 'signin') {
    const was = u.signedOut === true;
    u.signedOut = false;
    return ok([was ? `Signed in as ${ctx.s.user}, team Shop on-call. (Simulated: no browser opens.)` : `Already signed in as ${ctx.s.user}, team Shop on-call.`]);
  }
  if (cmd === 'update') return ok([`${B} is up to date. (This copy is part of the game and changes only with it.)`]);
  if (signedOut(ctx)) return err([`not signed in. Run '${B} signin', or set BETTERSTACK_API_TOKEN.`]);
  return ok([`${ctx.s.user} (${ctx.s.user}@shop.example.invalid)`, 'Teams: Shop on-call', '(A made-up account: this tool talks to the game, not to a service.)']);
}

const signedOut = (ctx: Ctx): boolean => ctx.s.uptime?.signedOut === true && (ctx.s.vars['BETTERSTACK_API_TOKEN'] ?? '') === '';

// ---------------------------------------------------------------- the command

const GROUPS = ['monitor', 'incident', 'on-call-schedule', 'status-page', 'status-report', 'status-update', 'source', 'tail', 'console', 'whoami', 'signin', 'signout', 'update', 'help'];

const cli: Command = (ctx, argsIn, stdin) => {
  const spec = ctx.s.uptime ? (ctx.spec.uptime ?? null) : null;
  if (!spec) return fail([`${B}: command not found`], 127);
  const help = argsIn.includes('--help') || argsIn.includes('-h');
  const args = argsIn.filter((x) => x !== '--help' && x !== '-h');
  const [cmd, ...rest] = args;
  if (cmd === undefined) return ok(ROOT_HELP);
  if (cmd === '--version' || cmd === 'version') return ok([`${B} (simulated in Nines)`]);
  if (cmd === 'help') {
    const topic = rest[0];
    if (topic === undefined) return ok(ROOT_HELP);
    if (topic === 'help') return ok(ROOT_HELP);
    return own(HELP, topic) ? ok(helpOf(topic)) : unknown(topic, B, GROUPS);
  }
  if (cmd.startsWith('-')) return err([`unknown flag: ${cmd.split('=')[0]}`, `Run '${B} --help' for usage.`]);
  if (!own(HELP, cmd)) {
    if (cmd === 'mcp' || cmd === 'terraform') return err([`"${B} ${cmd}" is not part of this simulation. Here: ${GROUPS.filter((g) => g !== 'help').join(', ')}`]);
    return unknown(cmd, B, GROUPS);
  }
  if (help) return ok(helpOf(cmd));
  if (['whoami', 'signin', 'signout', 'update'].includes(cmd)) return account(ctx, cmd);
  if (signedOut(ctx)) return err([`not signed in. Run '${B} signin', or set BETTERSTACK_API_TOKEN.`]);
  switch (cmd) {
    case 'monitor': return monitor(ctx, spec, rest);
    case 'incident': return incident(ctx, spec, rest);
    case 'on-call-schedule': return onCall(ctx, spec, rest);
    case 'status-page': return statusPage(ctx, spec, rest);
    case 'status-report': return statusReport(ctx, spec, rest);
    case 'status-update': return statusUpdate(ctx, spec, rest);
    case 'source': return source(ctx, spec, rest);
    case 'tail': return tail(ctx, spec, rest);
    default: return consoleCmd(ctx, spec, rest, stdin);
  }
};

export const TOWER_CLI_COMMANDS: Record<string, Command> = { [TOWER_CLI]: cli };
