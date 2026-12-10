// The observability tools (scenario `observability`, src/sim/obs): promtool (query instant, query
// range, check rules, test rules), logcli (query, instant-query, labels, series) and dashboard, which stands in for a
// dashboard's web page the way `storage` stands in for the browser's devtools: it prints the panels
// as text sparklines, and `dashboard panel <n|id>` the series behind one panel. The metrics and log
// servers' HTTP APIs answer curl on localhost (obsHttp, from src/sim/shell/extras.ts). Output is as
// the real tools print it; their help is in our own words. gcx (src/sim/shell/gcx.ts) and amtool
// (src/sim/shell/amtool.ts) build on this file. Nothing here reaches a network.

import type { ObservabilitySpec, ObsPanelSpec } from '../../content/types';
import { has } from '../../rules/own';
import type { SimState } from '../state';
import { formatTime } from '../time';
import { forgetAlerts, obsEpoch, obsNow, playerLogQuery, playerQuery, liveLogs, liveSource, reloadRules } from '../obs/clock';
import { LogQLError, parseLogQL, runLogQuery } from '../obs/logql';
import { dashboardOf, metricsService, serverUp, stepOf } from '../obs/init';
import { budget, evaluate, fmtLabels, fmtValue, type Labels, parse, parseDuration, PromQLError, unparen, type Value } from '../obs/promql';
import { checkRules } from '../obs/rules';
import { testRulesFile, type UnitFiles } from '../obs/unittest';
import { expandGlob } from '../vfs';
import { safeRegExp } from '../regex';
import { own } from '../../rules/own';
import { abs, type Command, type Ctx, fail, flags, isResult, ok, USAGE } from './util';

USAGE['promtool'] = 'promtool query instant [--time=TIME] <server> <expr> | query range [--start=TIME] [--end=TIME] [--step=DUR] <server> <expr> | check rules <file...> | test rules <test-file...> | --help';
USAGE['logcli'] = "logcli query [--limit=N] [--since=DUR] [--forward] [-q] [-o default|raw|jsonl] '<LogQL>' | instant-query '<LogQL metric query>' | labels [name] | series [--analyze-labels] '<selector>' | --help";
USAGE['dashboard'] = 'dashboard [--since=DUR] | dashboard panel <n|id> [--since=DUR]';

const LOCAL = new Set(['localhost', '127.0.0.1', '::1', '[::1]', '0.0.0.0']);
export const metricsPort = (o: ObservabilitySpec): number => o.metrics.port ?? 9090;
export const logsPort = (o: ObservabilitySpec): number => o.logs?.port ?? 3100;
export { metricsService, serverUp };

/** The ports the servers listen on while up, for ss and netstat (src/sim/shell/extras.ts listeners). */
export function obsListeners(s: SimState, o: ObservabilitySpec | undefined): { port: number; prog: string }[] {
  if (!o) return [];
  const out: { port: number; prog: string }[] = [];
  if (serverUp(s, o, 'metrics')) out.push({ port: metricsPort(o), prog: metricsService(o) });
  if (o.logs && serverUp(s, o, 'logs')) out.push({ port: logsPort(o), prog: o.logs.service ?? 'logs' });
  return out;
}

/** Unix seconds with three decimals, as Prometheus prints a sample's time. */
export const stampOf = (s: SimState, t: number): string => (obsEpoch(s) + t).toFixed(3);

/** A time the tools take (unix seconds, RFC 3339, or relative like -15m) as metric time. */
export function timeArg(s: SimState, o: ObservabilitySpec, raw: string): number | null {
  if (/^-?[0-9]+(ms|[smhdw])/.test(raw) && parseDuration(raw.replace(/^-/, '')) !== null) return obsNow(s, o) + (raw.startsWith('-') ? -1 : 1) * parseDuration(raw.replace(/^-/, ''))!;
  if (/^[0-9]+(\.[0-9]+)?$/.test(raw)) return Number(raw) - obsEpoch(s);
  const unix = rfc3339Seconds(raw);
  return unix === null ? null : unix - obsEpoch(s);
}

/** Unix seconds of a strict RFC 3339 time with Z or an offset (2026-01-01T00:00:00Z), as Prometheus takes it; null otherwise. */
export function rfc3339Seconds(raw: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})[Tt](\d{2}):(\d{2}):(\d{2})(\.\d+)?([Zz]|([+-])(\d{2}):(\d{2}))$/.exec(raw);
  if (!m) return null;
  const [y, mo, d, h, mi, se] = [m[1], m[2], m[3], m[4], m[5], m[6]].map(Number) as [number, number, number, number, number, number];
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || h > 23 || mi > 59 || se > 60) return null;
  const utc = Date.UTC(y, mo - 1, d, h, mi, se) / 1000 + Number(m[7] ?? 0);
  const off = m[9] === undefined ? 0 : (m[9] === '-' ? -1 : 1) * (Number(m[10]) * 60 + Number(m[11])) * 60;
  return utc - off;
}

/** The server a tool was pointed at: null when it is this machine's metrics server and it is up, else the error. */
export function dial(ctx: Ctx, o: ObservabilitySpec, server: string, port: number, path: string, which: 'metrics' | 'logs'): string | null {
  const m = /^(?:[a-z]+:\/\/)?([^/:]+|\[[^\]]+\])(?::(\d+))?\/?$/.exec(server);
  if (!m) return `parse ${JSON.stringify(server)}: invalid URI for request`;
  const host = m[1]!;
  const p = Number(m[2] ?? 80);
  const where = `${server.replace(/\/$/, '')}${path}`;
  if (!LOCAL.has(host) && host !== ctx.s.host) return `Post ${JSON.stringify(where)}: dial tcp: lookup ${host}: no such host`;
  if (p !== port || !serverUp(ctx.s, o, which)) return `Post ${JSON.stringify(where)}: dial tcp 127.0.0.1:${p}: connect: connection refused`;
  return null;
}

function printVector(s: SimState, v: Value, t: number): string[] {
  if (v.type === 'scalar') return [`scalar: ${fmtValue(v.value)} @[${stampOf(s, t)}]`];
  if (v.type === 'string') return [`string: ${v.value} @[${stampOf(s, t)}]`];
  if (v.type === 'matrix') return v.series.flatMap((x) => [`${fmtLabels(x.labels)} =>`, ...x.points.map(([u, y]) => `${fmtValue(y)} @[${stampOf(s, u)}]`)]);
  return v.samples.map((x) => `${fmtLabels(x.labels)} => ${fmtValue(x.value)} @[${stampOf(s, t)}]`);
}

/** How the server reports a failed query: a parse error is bad data, running out of room is an execution error. */
const errorOf = (msg: string): string => (/parse error/.test(msg) ? `bad_data: invalid parameter "query": ${msg}` : `execution: ${msg}`);
const apiError = (msg: string) => (/parse error/.test(msg) ? { status: 'error', errorType: 'bad_data', error: `invalid parameter "query": ${msg}` } : { status: 'error', errorType: 'execution', error: msg });

export function needObs(ctx: Ctx): ObservabilitySpec | null {
  return ctx.spec.observability && ctx.s.obs ? ctx.spec.observability : null;
}

/** promtool's help, per command: the shape of the real tool's, in our own words. */
const PROMTOOL_HELP: Record<string, string[]> = {
  '': ['Tooling for the Prometheus monitoring system: check and test rule files, and ask a server queries.', '', 'Flags:', '  -h, --help     Show help (also for a command: promtool <command> --help).', '      --version  Show the version.', '', 'Commands:', '  help [<command>...]', '    Show help.', '', '  check rules [<flags>] <rule-files>...', '    Check that rule files are valid: YAML, fields, PromQL.', '', '  test rules [<flags>] <test-rule-file>...', '    Unit tests for rules: series in, the alerts and values you expect out.', '', '  query instant [<flags>] <server> <expr>', '    One PromQL query, evaluated at one moment (now, or --time).', '', '  query range [<flags>] <server> <expr>', '    One PromQL query over a range (--start, --end, --step).', ''],
  'check rules': ['Check that rule files are valid: YAML, the fields of each group and rule, and the PromQL of each expr.', '', 'Args:', '  <rule-files>  The rule files to check.'],
  'test rules': ['Unit tests for rules. A test file names rule files, loads input series in the series notation', "('0+10x30' counts up by 10 for 30 steps, '_' is a missing sample) and says which alerts must fire", 'at each eval_time, with their labels and annotations, exactly.', '', 'Flags:', '  --run=RUN ...  Only test groups whose name matches this regex.', '', 'Args:', '  <test-rule-file>  The unit test files.'],
  'query instant': ['One PromQL query, evaluated at one moment.', '', 'Flags:', '  --time=TIME  When to evaluate it: RFC 3339 or unix seconds (default now).', '', 'Args:', '  <server>  The Prometheus server, e.g. localhost:9090.', '  <expr>    The PromQL expression.'],
  'query range': ['One PromQL query over a range: the value at every step.', '', 'Flags:', '  --start=START  The start: RFC 3339 or unix seconds (default 5 minutes before --end).', '  --end=END      The end (default now).', '  --step=STEP    The step, such as 15s or 1m.', '', 'Args:', '  <server>  The Prometheus server, e.g. localhost:9090.', '  <expr>    The PromQL expression.'],
};

const PROMTOOL_FLAGS = new Set(['time', 'start', 'end', 'step', 'version', 'help', 'run', 'debug', 'diff', 'header']);

const promtool: Command = (ctx, args) => {
  const o = needObs(ctx);
  if (!o) return fail([`promtool: command not found`], 127);
  // kingpin's errors for a flag it does not know
  for (const a of args) {
    if (a === '--') break;
    if (a.startsWith('--') && !PROMTOOL_FLAGS.has(a.slice(2).split('=')[0]!)) return fail([`promtool: error: unknown long flag '${a.split('=')[0]}', try --help`], 1);
    if (/^-[a-gi-z]/i.test(a)) return fail([`promtool: error: unknown short flag '${a.slice(0, 2)}', try --help`], 1);
  }
  const r = flags(ctx, 'promtool', args, { bool: 'h', long: { time: 'value', start: 'value', end: 'value', step: 'value', version: 'bool', help: 'bool', run: 'value', debug: 'bool', diff: 'bool', header: 'value' } });
  if (isResult(r)) return r;
  if (r.f['version']) return ok(['promtool, version 3.16.0 (branch: HEAD, revision: 7a3e5c1f)', '  build user:       root@buildkitsandbox', '  go version:       go1.25.5', '  platform:         linux/amd64']);
  const [group, sub, ...rest] = r.rest;
  const helpFor = (key: string) => ok([`usage: promtool ${key === '' ? '[<flags>] <command> [<args> ...]' : `${key} [<flags>] ${key === 'check rules' ? '<rule-files>...' : key === 'test rules' ? '<test-rule-file>...' : '<server> <expr>'}`}`, '', ...PROMTOOL_HELP[key]!]);
  const known = (k: string): string => (own(PROMTOOL_HELP, k) ? k : '');
  if (group === 'help') return helpFor(known(`${sub ?? ''} ${rest[0] ?? ''}`.trim()));
  if (r.f['help'] || r.f['h']) return helpFor(known(`${group ?? ''} ${sub ?? ''}`.trim()));
  if (group === 'test' && sub === 'rules') {
    if (rest.length === 0) return fail(["promtool: error: required argument 'test-rule-file' not provided, try --help"], 1);
    let re: RegExp | null = null;
    if (typeof r.f['run'] === 'string') {
      re = safeRegExp(String(r.f['run']));
      if (re === null) return fail([`promtool: error: invalid --run regex ${JSON.stringify(String(r.f['run']))}`], 1);
    }
    const files: UnitFiles = {
      read: (p) => {
        const n = ctx.s.fs[p];
        return n?.type === 'file' ? (n.content ?? '') : null;
      },
      glob: (p) => expandGlob(ctx.s, p).filter((x) => ctx.s.fs[x]?.type === 'file'),
    };
    const out: string[] = [];
    let failed = false;
    for (const f of rest) {
      const res = testRulesFile(f, abs(ctx, f), files, re);
      out.push(...res.lines);
      failed ||= res.failed;
    }
    return failed ? fail(out, 1) : ok(out);
  }
  if (group === 'check' && sub === 'rules') {
    if (rest.length === 0) return fail(['promtool: error: required argument \'rule-files\' not provided, try --help'], 1);
    const out: string[] = [];
    let bad = false;
    for (const f of rest) {
      out.push(`Checking ${f}`);
      const n = ctx.s.fs[abs(ctx, f)];
      if (!n || n.type !== 'file') {
        out.push('  FAILED:', `${f}: open ${f}: ${n ? 'is a directory' : 'no such file or directory'}`, '');
        bad = true;
        continue;
      }
      const c = checkRules(f, n.content ?? '');
      if (c.errors.length > 0) {
        out.push('  FAILED:', ...c.errors, '');
        bad = true;
      } else out.push(`  SUCCESS: ${c.rules.length} rules found`, '');
    }
    return bad ? fail(out, 1) : ok(out);
  }
  if (group === 'check') return fail([ctx.t('sh.obs_not_simulated', { what: `promtool check ${sub ?? ''}`.trim() })], 1);
  if (group === 'query' && (sub === 'instant' || sub === 'range')) {
    const [server, expr] = rest;
    if (rest.length > 2) return fail([`promtool: error: unexpected ${rest[2]}, try --help`], 1);
    if (server === undefined || expr === undefined) return fail([`promtool: error: required argument '${server === undefined ? 'server' : 'expr'}' not provided, try --help`], 1);
    const e = dial(ctx, o, server, metricsPort(o), sub === 'instant' ? '/api/v1/query' : '/api/v1/query_range', 'metrics');
    if (e) return fail([`query error: ${e}`], 1);
    const now = obsNow(ctx.s, o);
    if (sub === 'instant') {
      const t = r.f['time'] !== undefined ? timeArg(ctx.s, o, String(r.f['time'])) : now;
      if (t === null) return fail([`error parsing evaluation time: cannot parse ${JSON.stringify(String(r.f['time']))} to a valid timestamp`], 1);
      const q = playerQuery(ctx.s, o, expr, t);
      if (!q.ok) return fail([`query error: ${errorOf(q.error)}`], 1);
      return ok(printVector(ctx.s, q.value, t));
    }
    const end = r.f['end'] !== undefined ? timeArg(ctx.s, o, String(r.f['end'])) : now;
    const start = r.f['start'] !== undefined ? timeArg(ctx.s, o, String(r.f['start'])) : (end ?? now) - 300;
    const step = r.f['step'] !== undefined ? parseDuration(String(r.f['step'])) : Math.max(stepOf(o), Math.ceil(((end ?? now) - (start ?? now)) / 250));
    if (start === null || end === null || step === null || step <= 0) return fail(['query error: bad_data: invalid parameter "start", "end" or "step"'], 1);
    if (end < start) return fail(['query error: bad_data: end timestamp must not be before start time'], 1);
    if ((end - start) / step > 11000) return fail(['query error: bad_data: exceeded maximum resolution of 11,000 points per timeseries. Try decreasing the query resolution (?step=XX)'], 1);
    const q = playerQuery(ctx.s, o, expr, end);
    if (!q.ok) return fail([`query error: ${errorOf(q.error)}`], 1);
    const m = tryRange(ctx.s, o, expr, start, end, step);
    if (typeof m === 'string') return fail([`query error: execution: ${m}`], 1);
    notePanelQuery(ctx.s, o, expr);
    return ok(printRange(ctx.s, o, m));
  }
  if (group === undefined) return fail([ctx.t('sh.usage', { usage: USAGE['promtool']! })], 1);
  return fail([ctx.t('sh.obs_not_simulated', { what: `promtool ${group} ${sub ?? ''}`.trim() })], 1);
};

/** A range query as promtool prints it: each series, then its values with their times. */
function rangeMatrix(s: SimState, o: ObservabilitySpec, expr: string, start: number, end: number, step: number): Map<string, { labels: Labels; points: [number, number][] }> {
  const ast = parse(expr);
  const src = liveSource(s, o);
  const series = new Map<string, { labels: Labels; points: [number, number][] }>();
  // one budget for every step of the range: a range query too big to load is refused as a whole
  const b = budget();
  for (let t = start; t <= end + 1e-9; t += step) {
    const v = evaluate(ast, src, t, obsEpoch(s), b);
    const samples = v.type === 'vector' ? v.samples : v.type === 'scalar' ? [{ labels: {}, value: v.value }] : [];
    for (const x of samples) {
      const k = fmtLabels(x.labels);
      const e = series.get(k) ?? { labels: x.labels, points: [] };
      e.points.push([t, x.value]);
      series.set(k, e);
    }
  }
  return series;
}

/** A range query's series, or the error the server answers with. */
export function tryRange(s: SimState, o: ObservabilitySpec, expr: string, start: number, end: number, step: number): ReturnType<typeof rangeMatrix> | string {
  try {
    return rangeMatrix(s, o, expr, start, end, step);
  } catch (e) {
    if (e instanceof PromQLError) return e.message;
    throw e;
  }
}

function printRange(s: SimState, o: ObservabilitySpec, matrix: ReturnType<typeof rangeMatrix>): string[] {
  const out: string[] = [];
  for (const [k, x] of [...matrix].sort(([a], [b]) => (a < b ? -1 : 1))) out.push(`${k} =>`, ...x.points.map(([t, v]) => `${fmtValue(v)} @[${stampOf(s, t)}]`));
  return out;
}

/** A range query of a dashboard panel's own expression is that panel, looked at from the terminal
 *  (dashboard_viewed), as opening the panel in the browser is. */
export function notePanelQuery(s: SimState, o: ObservabilitySpec, expr: string): void {
  const d = dashboardOf(s, o);
  if (!d || !s.obs) return;
  const shape = (src: string): string | null => {
    try {
      return JSON.stringify(unparen(parse(src)));
    } catch (e) {
      if (e instanceof PromQLError) return null;
      throw e;
    }
  };
  const want = shape(expr);
  if (want === null) return;
  for (const p of d.panels) if (shape(p.expr) === want && !s.obs.viewed.includes(p.id)) s.obs.viewed.push(p.id);
}

// ---------------------------------------------------------------- logcli

/** RFC 3339 in the machine's zone, as logcli prints a line's time. */
export function rfc3339(s: SimState, t: number): string {
  const ms = (obsEpoch(s) + t) * 1000;
  const off = s.clock.offset;
  const sign = off < 0 ? '-' : '+';
  const zone = off === 0 ? 'Z' : `${sign}${String(Math.floor(Math.abs(off) / 60)).padStart(2, '0')}:${String(Math.abs(off) % 60).padStart(2, '0')}`;
  return `${formatTime(s.clock, ms, '%Y-%m-%dT%H:%M:%S')}${zone}`;
}

export const braces = (l: Labels): string => `{${Object.keys(l).sort().map((k) => `${k}=${JSON.stringify(l[k])}`).join(', ')}}`;

const LOGCLI_FLAGS = new Set(['limit', 'since', 'forward', 'quiet', 'output', 'addr', 'version', 'help', 'from', 'to', 'analyze-labels', 'org-id']);

/** logcli's help, per command: the shape of the real tool's, in our own words. */
const LOGCLI_HELP: Record<string, string[]> = {
  '': ['usage: logcli [<flags>] <command> [<args> ...]', '', 'Query the log server from the terminal, with LogQL.', '', 'Flags:', '  -h, --help           Show help (also for a command: logcli <command> --help).', '      --version        Show the version.', '  -q, --quiet          Leave out the query metadata (Common labels).', '  -o, --output=default  How to print lines: default, raw or jsonl.', '      --addr="localhost:3100"', '                       The log server to talk to$ADDR_ENV.', '      --org-id=ORG-ID  The tenant to ask as.', '', 'Commands:', '  help [<command>...]', '    Show help.', '', '  query [<flags>] <query>', '    Run a LogQL query over a range: log lines, newest first, or a metric query.', '', '  instant-query [<flags>] <query>', '    Run a LogQL metric query at one moment.', '', '  labels [<flags>] [<label>]', '    The label names, or the values of one label.', '', '  series [<flags>] <matcher>', '    The streams a stream selector matches (--analyze-labels: a summary of their labels).', ''],
  query: ['usage: logcli query [<flags>] <query>', '', 'Run a LogQL query over a range. Log lines come newest first, up to --limit.', '', 'Flags:', '  --limit=30     The most lines to return.', '  --since=1h     How far back to look.', '  --from=FROM    The start (RFC 3339), instead of --since.', '  --to=TO        The end (RFC 3339).', '  --forward      Oldest first.', '', 'Args:', "  <query>  The LogQL query, e.g. '{app=\"checkout\"} |= \"error\"'"],
  'instant-query': ['usage: logcli instant-query [<flags>] <query>', '', 'Run a LogQL metric query at one moment, such as count_over_time({app="x"}[5m]).', '', 'Args:', '  <query>  The LogQL metric query.'],
  labels: ['usage: logcli labels [<flags>] [<label>]', '', 'The label names the streams have, or with a name, the values of that label.', '', 'Flags:', '  --since=1h  How far back to look.', '', 'Args:', '  [<label>]  The label whose values to list.'],
  series: ['usage: logcli series [<flags>] <matcher>', '', 'The streams a stream selector matches, one label set per line.', '', 'Flags:', '  --since=1h         How far back to look.', '  --analyze-labels   A summary: how many values each label has, and in how many streams.', '', 'Args:', "  <matcher>  A stream selector, e.g. '{env=\"prod\"}'"],
};

const logcli: Command = (ctx, args) => {
  const o = needObs(ctx);
  if (!o || !o.logs) return fail([`logcli: command not found`], 127);
  for (const a of args) {
    if (a === '--') break;
    if (a.startsWith('--') && !LOGCLI_FLAGS.has(a.slice(2).split('=')[0]!)) return fail([`logcli: error: unknown long flag '${a.split('=')[0]}', try --help`], 1);
    if (/^-[a-gi-npr-z]/i.test(a)) return fail([`logcli: error: unknown short flag '${a.slice(0, 2)}', try --help`], 1);
  }
  const r = flags(ctx, 'logcli', args, { bool: 'qh', value: 'o', long: { limit: 'value', since: 'value', forward: 'bool', quiet: 'bool', output: 'value', addr: 'value', version: 'bool', help: 'bool', from: 'value', to: 'value', 'analyze-labels': 'bool', 'org-id': 'value' } });
  if (isResult(r)) return r;
  if (r.f['version']) return ok(['logcli, version 3.7.11 (branch: HEAD, revision: 2b8d4f0c)', '  go version:       go1.25.5', '  platform:         linux/amd64']);
  const [sub, ...rest] = r.rest;
  if (sub === 'help' || r.f['help'] || r.f['h']) {
    const key = sub === 'help' ? (rest[0] ?? '') : (sub ?? '');
    // the address's environment variable is named by content (logs.addr_env): the product's name stays out of code
    const envName = o.logs.addr_env;
    return ok((own(LOGCLI_HELP, key) ?? LOGCLI_HELP['']!).map((l) => l.replace('$ADDR_ENV', envName ? ` (also: the ${envName} environment variable)` : '')));
  }
  // --addr, else the environment variable content names (logs.addr_env), else the default
  const envName = o.logs.addr_env;
  const env = envName !== undefined && ctx.s.exported.includes(envName) ? own(ctx.s.vars, envName) : undefined;
  const addr = typeof r.f['addr'] === 'string' ? r.f['addr'] : env !== undefined && env !== '' ? env : `localhost:${logsPort(o)}`;
  const prefix = o.logs.api_prefix;
  const down = (path: string): string | null => {
    const e = dial(ctx, o, addr, logsPort(o), `${prefix}${path}`, 'logs');
    return e ? e.replace(/^Post /, 'Get ') : null;
  };
  let since = r.f['since'] !== undefined ? parseDuration(String(r.f['since'])) : 3600;
  if (since === null) return fail([`logcli: error: invalid duration for --since: ${String(r.f['since'])}`], 1);
  // --from and --to (RFC 3339): a window that ends at --to, and starts at --from instead of --since
  const nowT = obsNow(ctx.s, o);
  let end: number | undefined;
  for (const k of ['from', 'to'] as const) {
    if (r.f[k] === undefined) continue;
    const u = rfc3339Seconds(String(r.f[k]));
    if (u === null) return fail([`logcli: error: unable to parse time ${JSON.stringify(String(r.f[k]))}: use RFC 3339, e.g. 2026-01-01T00:00:00Z`], 1);
    if (k === 'to') end = u - obsEpoch(ctx.s);
  }
  if (r.f['from'] !== undefined) {
    const start = rfc3339Seconds(String(r.f['from']))! - obsEpoch(ctx.s);
    since = Math.max(1, (end ?? nowT) - start);
  }
  const mode = String(r.f['o'] ?? r.f['output'] ?? 'default');
  if (!['default', 'raw', 'jsonl'].includes(mode)) return fail([`logcli: error: enum value must be one of default,raw,jsonl, got '${mode}'`], 1);
  if (sub === 'series') {
    const sel = rest[0];
    if (sel === undefined) return fail(["logcli: error: required argument 'matcher' not provided, try --help"], 1);
    if (rest.length > 1) return fail([`logcli: error: unexpected ${rest[1]}, try --help`], 1);
    const e = down('/series');
    if (e) return fail([`Error doing request: ${e}`], 1);
    let q;
    try {
      // '{}' is every stream, as logcli series takes it (logcli series '{}' --analyze-labels)
      q = sel.replace(/\s/g, '') === '{}' ? { kind: 'log' as const, selector: [], stages: [] } : parseLogQL(sel);
    } catch (x) {
      if (x instanceof LogQLError) return fail([`Query failed: Error response from server: ${x.message} (<nil>) attempts remaining: 0`], 1);
      throw x;
    }
    if (q.kind !== 'log' || q.stages.length > 0) return fail(['Query failed: Error response from server: parse error : only stream selectors are allowed here, without a pipeline (<nil>) attempts remaining: 0'], 1);
    const now = obsNow(ctx.s, o);
    const seen = new Map<string, Labels>();
    for (const l of liveLogs(ctx.s, o, now - since, now)) {
      const hit = runLogQuery(q, [l], 1);
      if (hit.lines.length > 0) seen.set(braces(l.labels), l.labels);
    }
    const streams = [...seen.values()];
    if (r.f['analyze-labels'] !== true) return ok([...seen.keys()].sort());
    const names = [...new Set(streams.flatMap((x) => Object.keys(x)))].sort();
    const rows = names.map((n) => [n, String(new Set(streams.flatMap((x) => (x[n] !== undefined ? [x[n]!] : []))).size), String(streams.filter((x) => x[n] !== undefined).length)]);
    const w = [Math.max(10, ...rows.map((x) => x[0]!.length)), 13];
    return ok([`Total Streams:  ${streams.length}`, `Unique Labels:  ${names.length}`, '', `${'Label Name'.padEnd(w[0]!)}  ${'Unique Values'.padEnd(w[1]!)}  Found In Streams`, ...rows.map((x) => `${x[0]!.padEnd(w[0]!)}  ${x[1]!.padEnd(w[1]!)}  ${x[2]}`)]);
  }
  if (sub === 'labels') {
    const e = down(rest[0] ? `/label/${rest[0]}/values` : '/labels');
    if (e) return fail([`Error doing request: ${e}`], 1);
    return ok(labelValues(ctx.s, o, rest[0], since));
  }
  if (sub === 'query' || sub === 'instant-query') {
    const src = rest[0];
    if (src === undefined || rest.length > 1) return fail([`logcli: error: required argument 'query' not provided, try --help`], 1);
    const limit = r.f['limit'] !== undefined ? Number(r.f['limit']) : 30;
    if (!Number.isInteger(limit) || limit < 1) return fail([`logcli: error: strconv.ParseInt: parsing ${JSON.stringify(String(r.f['limit']))}: invalid syntax`], 1);
    const e = down(sub === 'query' ? '/query_range' : '/query');
    if (e) return fail([`Query failed: error sending request ${e}`], 1);
    const res = playerLogQuery(ctx.s, o, src, { since, limit, forward: r.f['forward'] === true, ...(end !== undefined ? { end } : {}) });
    if (!res.ok) return fail([`Query failed: Error response from server: ${res.error} (<nil>) attempts remaining: 0`], 1);
    const now = obsNow(ctx.s, o);
    if (res.kind === 'metric') {
      if (res.samples.length === 0) return ok(['[]']);
      return ok(['[', ...res.samples.map((x, i) => `  {"metric": ${JSON.stringify(x.labels)}, "value": [${(obsEpoch(ctx.s) + now).toFixed(3)}, "${fmtValue(x.value)}"]}${i < res.samples.length - 1 ? ',' : ''}`), ']']);
    }
    if (sub === 'instant-query') return fail(['Query failed: Error response from server: log queries are not supported as an instant query type, please change your query to a range query type (<nil>) attempts remaining: 0'], 1);
    const quiet = r.f['q'] === true || r.f['quiet'] === true;
    const lines = res.lines;
    if (mode === 'raw') return ok(lines.map((l) => l.text));
    if (mode === 'jsonl') return ok(lines.map((l) => JSON.stringify({ labels: l.labels, line: l.text, timestamp: rfc3339(ctx.s, l.t) })));
    // labels every line shares are said once, as logcli does
    const common: Labels = lines.length > 0 ? Object.fromEntries(Object.entries(lines[0]!.labels).filter(([k, v]) => lines.every((l) => l.labels[k] === v))) : {};
    const out = quiet || lines.length === 0 ? [] : [`Common labels: ${braces(common)}`];
    for (const l of lines) out.push(`${rfc3339(ctx.s, l.t)} ${braces(Object.fromEntries(Object.entries(l.labels).filter(([k]) => !(k in common))))} ${l.text}`);
    return ok(out);
  }
  if (sub === undefined) return fail([ctx.t('sh.usage', { usage: USAGE['logcli']! })], 1);
  return fail([ctx.t('sh.obs_not_simulated', { what: `logcli ${sub}` })], 1);
};

export function labelValues(s: SimState, o: ObservabilitySpec, name: string | undefined, since: number): string[] {
  const now = obsNow(s, o);
  const lines = liveLogs(s, o, now - since, now);
  if (name === undefined) return [...new Set(lines.flatMap((l) => Object.keys(l.labels)))].sort();
  return [...new Set(lines.flatMap((l) => (l.labels[name] !== undefined ? [l.labels[name]!] : [])))].sort();
}

// ---------------------------------------------------------------- dashboard

const SPARK = '▁▂▃▄▅▆▇█';

/** A value in a panel's unit. */
export function fmtUnit(v: number, unit: ObsPanelSpec['unit']): string {
  if (Number.isNaN(v)) return '-';
  const short = (x: number): string => (Math.abs(x) >= 100 ? x.toFixed(0) : Math.abs(x) >= 10 ? x.toFixed(1) : x.toFixed(2));
  switch (unit) {
    case 's':
      return `${short(v)}s`;
    case 'ms':
      return `${short(v)}ms`;
    case 'percent':
      return `${short(v * 100)}%`;
    case 'reqps':
      return `${short(v)} req/s`;
    default:
      return short(v);
  }
}

function legendOf(p: ObsPanelSpec, l: Labels): string {
  if (p.legend !== undefined && l[p.legend] !== undefined) return l[p.legend]!;
  const { __name__: _n, ...rest } = l;
  return Object.keys(rest).length === 0 ? (l['__name__'] ?? 'value') : Object.keys(rest).sort().map((k) => `${k}=${rest[k]}`).join(',');
}

interface PanelData {
  lines: { legend: string; points: number[] }[];
  times: number[];
}

function panelData(s: SimState, o: ObservabilitySpec, p: ObsPanelSpec, range: number, points: number): PanelData {
  const now = obsNow(s, o);
  const times = Array.from({ length: points }, (_, i) => now - range + (i * range) / (points - 1));
  const ast = parse(p.expr);
  const src = liveSource(s, o);
  const byLegend = new Map<string, number[]>();
  times.forEach((t, i) => {
    let v: Value;
    try {
      v = evaluate(ast, src, t, obsEpoch(s));
    } catch (e) {
      if (e instanceof PromQLError) return;
      throw e;
    }
    const samples = v.type === 'vector' ? v.samples : v.type === 'scalar' ? [{ labels: {}, value: v.value }] : [];
    for (const x of samples) {
      const k = legendOf(p, x.labels);
      const arr = byLegend.get(k) ?? new Array<number>(points).fill(NaN);
      arr[i] = x.value;
      byLegend.set(k, arr);
    }
  });
  const lines = [...byLegend].map(([legend, pts]) => ({ legend, points: pts })).sort((a, b) => (b.points[points - 1] ?? -Infinity) - (a.points[points - 1] ?? -Infinity) || (a.legend < b.legend ? -1 : 1));
  return { lines, times };
}

export function sparkline(points: number[], min: number, max: number): string {
  return points.map((v) => (Number.isNaN(v) ? ' ' : max === min ? SPARK[3]! : SPARK[Math.max(0, Math.min(7, Math.round(((v - min) / (max - min)) * 7)))]!)).join('');
}

const dashboard: Command = (ctx, args) => {
  const o = needObs(ctx);
  const d = o ? dashboardOf(ctx.s, o) : null;
  if (!o || !d) return fail([`dashboard: command not found`], 127);
  const r = flags(ctx, 'dashboard', args, { long: { since: 'value' } });
  if (isResult(r)) return r;
  const range = r.f['since'] !== undefined ? parseDuration(String(r.f['since'])) : parseDuration(d.range ?? '30m');
  if (range === null || range <= 0) return fail([ctx.t('sh.obs_bad_range', { range: String(r.f['since']) })], 1);
  const up = serverUp(ctx.s, o, 'metrics');
  const [sub, which, ...extra] = r.rest;
  if (sub === undefined) {
    const out = [ctx.t('sh.obs_dashboard_head', { title: d.title, range: String(r.f['since'] ?? d.range ?? '30m') })];
    d.panels.forEach((p, i) => {
      out.push('', `[${i + 1}] ${p.id}  ${p.title}${p.unit ? ` (${p.unit})` : ''}`);
      if (!up) {
        out.push(`    ${ctx.t('sh.obs_no_data')}`);
        return;
      }
      const data = panelData(ctx.s, o, p, range, 16);
      if (data.lines.length === 0) out.push(`    ${ctx.t('sh.obs_no_data')}`);
      const all = data.lines.flatMap((l) => l.points.filter((v) => !Number.isNaN(v)));
      const width = Math.max(...data.lines.map((l) => l.legend.length), 6);
      for (const l of data.lines.slice(0, 6)) out.push(`    ${l.legend.padEnd(width)}  ${sparkline(l.points, Math.min(...all), Math.max(...all))}  ${fmtUnit(l.points[l.points.length - 1] ?? NaN, p.unit)}`);
      if (data.lines.length > 6) out.push(`    ${ctx.t('sh.obs_more_series', { n: data.lines.length - 6 })}`);
    });
    out.push('', ctx.t('sh.obs_dashboard_more'));
    return ok(out);
  }
  if (sub !== 'panel' || which === undefined || extra.length > 0) return fail([ctx.t('sh.usage', { usage: USAGE['dashboard']! })], 2);
  const n = /^[0-9]+$/.test(which) ? Number(which) - 1 : d.panels.findIndex((p) => p.id === which);
  const p = d.panels[n];
  if (!p) return fail([ctx.t('sh.obs_no_panel', { panel: which, list: d.panels.map((x, i) => `${i + 1} ${x.id}`).join(', ') })], 1);
  const head = `${p.title}${p.unit ? ` (${p.unit})` : ''}`;
  if (!up) return ok([head, ctx.t('sh.obs_no_data')]);
  // the panel's query counts as a query the player ran (promql_found), as opening it in the browser would
  playerQuery(ctx.s, o, p.expr);
  if (!ctx.s.obs!.viewed.includes(p.id)) ctx.s.obs!.viewed.push(p.id);
  const data = panelData(ctx.s, o, p, range, 7);
  const out = [head, `  ${p.expr}`, ''];
  if (data.lines.length === 0) return ok([...out, ctx.t('sh.obs_no_data')]);
  const width = Math.max(...data.lines.map((l) => l.legend.length), 6);
  const ago = (t: number): string => {
    const sec = Math.round(obsNow(ctx.s, o) - t);
    return sec === 0 ? 'now' : `-${sec % 60 === 0 && sec >= 60 ? `${sec / 60}m` : `${sec}s`}`;
  };
  out.push(`${''.padEnd(width)}  ${data.times.map((t) => ago(t).padStart(8)).join('')}`);
  for (const l of data.lines) out.push(`${l.legend.padEnd(width)}  ${l.points.map((v) => fmtUnit(v, p.unit).padStart(8)).join('')}`);
  return ok(out);
};

// ---------------------------------------------------------------- the HTTP APIs, for curl

export interface ObsHttp {
  status: number;
  reason: string;
  type: string;
  body: string[];
}

function form(q: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of q.split('&')) {
    if (part === '') continue;
    const i = part.indexOf('=');
    const k = i < 0 ? part : part.slice(0, i);
    const v = i < 0 ? '' : part.slice(i + 1);
    try {
      out[decodeURIComponent(k.replace(/\+/g, ' '))] = decodeURIComponent(v.replace(/\+/g, ' '));
    } catch {
      out[k] = v;
    }
  }
  return out;
}

const json = (status: number, body: unknown): ObsHttp => ({ status, reason: status === 200 ? 'OK' : status === 400 ? 'Bad Request' : status === 404 ? 'Not Found' : status === 405 ? 'Method Not Allowed' : status === 422 ? 'Unprocessable Entity' : 'Internal Server Error', type: 'application/json', body: [JSON.stringify(body)] });
const text = (status: number, line: string): ObsHttp => ({ status, reason: status === 200 ? 'OK' : status === 404 ? 'Not Found' : status === 405 ? 'Method Not Allowed' : 'Internal Server Error', type: 'text/plain; charset=utf-8', body: line === '' ? [] : [line] });

/** Which observability server answers on this port, if any and up. */
export function obsServerAt(s: SimState, o: ObservabilitySpec | undefined, port: number): 'metrics' | 'logs' | null {
  if (!o || !s.obs) return null;
  if (port === metricsPort(o) && serverUp(s, o, 'metrics')) return 'metrics';
  if (o.logs && port === logsPort(o) && serverUp(s, o, 'logs')) return 'logs';
  return null;
}

/** An HTTP request to the metrics or log server. */
export function obsHttp(ctx: Ctx, which: 'metrics' | 'logs', method: string, path: string, query: string, data: string | undefined): ObsHttp {
  const o = ctx.spec.observability!;
  const params = { ...form(query), ...(data !== undefined && method === 'POST' ? form(data) : {}) };
  const now = obsNow(ctx.s, o);
  const epoch = obsEpoch(ctx.s);
  const at = (raw: string | undefined, fallback: number): number | null => (raw === undefined ? fallback : timeArg(ctx.s, o, raw));
  if (which === 'metrics') {
    if (path === '/-/reload') {
      if (method !== 'POST' && method !== 'PUT') return text(405, 'Only POST or PUT requests allowed');
      const errors = reloadRules(ctx.s, o);
      return errors.length > 0 ? text(500, `failed to reload config: one or more errors occurred while applying the new configuration: ${errors.join('; ')}`) : text(200, '');
    }
    if (path === '/-/healthy') return text(200, 'Prometheus Server is Healthy.');
    if (path === '/-/ready') return text(200, 'Prometheus Server is Ready.');
    if (path === '/api/v1/query' || path === '/api/v1/query_range') {
      const expr = params['query'];
      if (expr === undefined) return json(400, { status: 'error', errorType: 'bad_data', error: 'invalid parameter "query": unknown position: parse error: no expression found in input' });
      if (path === '/api/v1/query') {
        const t = at(params['time'], now);
        if (t === null) return json(400, { status: 'error', errorType: 'bad_data', error: `invalid parameter "time": cannot parse ${JSON.stringify(params['time'])} to a valid timestamp` });
        const q = playerQuery(ctx.s, o, expr, t);
        if (!q.ok) return json(/parse error/.test(q.error) ? 400 : 422, apiError(q.error));
        const v = q.value;
        const ts = epoch + t;
        const data2 =
          v.type === 'vector'
            ? { resultType: 'vector', result: v.samples.map((x) => ({ metric: x.labels, value: [ts, fmtValue(x.value)] })) }
            : v.type === 'matrix'
              ? { resultType: 'matrix', result: v.series.map((x) => ({ metric: x.labels, values: x.points.map(([u, y]) => [epoch + u, fmtValue(y)]) })) }
              : { resultType: v.type, result: [ts, v.type === 'scalar' ? fmtValue(v.value) : v.value] };
        return json(200, { status: 'success', data: data2 });
      }
      const end = at(params['end'], now);
      const start = at(params['start'], (end ?? now) - 300);
      const step = params['step'] !== undefined ? (parseDuration(params['step']) ?? (Number.isNaN(Number(params['step'])) ? null : Number(params['step']))) : null;
      if (start === null || end === null || step === null || step <= 0) return json(400, { status: 'error', errorType: 'bad_data', error: step === null ? 'invalid parameter "step": cannot parse "" to a valid duration' : 'invalid parameter "start" or "end"' });
      if ((end - start) / step > 11000) return json(400, { status: 'error', errorType: 'bad_data', error: 'exceeded maximum resolution of 11,000 points per timeseries. Try decreasing the query resolution (?step=XX)' });
      const q = playerQuery(ctx.s, o, expr, end);
      if (!q.ok) return json(/parse error/.test(q.error) ? 400 : 422, apiError(q.error));
      const m = tryRange(ctx.s, o, expr, start, end, step);
      if (typeof m === 'string') return json(422, apiError(m));
      return json(200, { status: 'success', data: { resultType: 'matrix', result: [...m.values()].map((x) => ({ metric: x.labels, values: x.points.map(([u, y]) => [epoch + u, fmtValue(y)]) })) } });
    }
    if (path === '/api/v1/labels') return json(200, { status: 'success', data: [...new Set(liveSource(ctx.s, o).list().flatMap((x) => Object.keys(x.labels)))].sort() });
    const lv = /^\/api\/v1\/label\/([a-zA-Z_][a-zA-Z0-9_]*)\/values$/.exec(path);
    if (lv) return json(200, { status: 'success', data: [...new Set(liveSource(ctx.s, o).list().flatMap((x) => (x.labels[lv[1]!] !== undefined && !Number.isNaN(x.at(now)) ? [x.labels[lv[1]!]!] : [])))].sort() });
    if (path === '/api/v1/rules') {
      const groups = new Map<string, { name: string; file: string; rules: unknown[] }>();
      for (const rule of ctx.s.obs!.loaded) {
        const g = groups.get(`${rule.file}\u0000${rule.group}`) ?? { name: rule.group, file: rule.file, rules: [] };
        const a = rule.alert !== undefined ? ctx.s.obs!.alerts[rule.alert] : undefined;
        g.rules.push(rule.alert !== undefined ? { state: a?.state === 'resolved' ? 'inactive' : (a?.state ?? 'inactive'), name: rule.alert, query: rule.expr, duration: rule.for, labels: rule.labels, health: 'ok', type: 'alerting' } : { name: rule.record, query: rule.expr, labels: rule.labels, health: 'ok', type: 'recording' });
        groups.set(`${rule.file}\u0000${rule.group}`, g);
      }
      return json(200, { status: 'success', data: { groups: [...groups.values()] } });
    }
    if (path === '/api/v1/alerts') {
      const alerts = Object.entries(ctx.s.obs!.alerts)
        .filter(([, a]) => a.state === 'pending' || a.state === 'firing')
        .map(([name, a]) => ({ labels: { alertname: name, ...(ctx.s.obs!.loaded.find((r) => r.alert === name)?.labels ?? {}) }, state: a.state, activeAt: formatTime(ctx.s.clock, (epoch + (a.since ?? now)) * 1000, '!%Y-%m-%dT%H:%M:%SZ', true) }));
      return json(200, { status: 'success', data: { alerts } });
    }
    return text(404, '404 page not found');
  }
  const prefix = o.logs!.api_prefix;
  if (!path.startsWith(`${prefix}/`)) return text(404, '404 page not found');
  const rest = path.slice(prefix.length);
  if (rest === '/query_range' || rest === '/query') {
    const src = params['query'];
    if (src === undefined) return text(400, 'parse error : syntax error: unexpected $end');
    const limit = params['limit'] !== undefined ? Number(params['limit']) : 100;
    const res = playerLogQuery(ctx.s, o, src, { since: 3600, limit: Number.isInteger(limit) && limit > 0 ? limit : 100, forward: params['direction'] === 'forward' });
    if (!res.ok) return text(400, res.error);
    if (res.kind === 'metric') return json(200, { status: 'success', data: { resultType: 'vector', result: res.samples.map((x) => ({ metric: x.labels, value: [epoch + now, fmtValue(x.value)] })) } });
    const streams = new Map<string, { stream: Labels; values: [string, string][] }>();
    for (const l of res.lines) {
      const k = braces(l.labels);
      const e = streams.get(k) ?? { stream: l.labels, values: [] };
      e.values.push([`${Math.round((epoch + l.t) * 1000)}000000`, l.text]);
      streams.set(k, e);
    }
    return json(200, { status: 'success', data: { resultType: 'streams', result: [...streams.values()] } });
  }
  if (rest === '/labels') return json(200, { status: 'success', data: labelValues(ctx.s, o, undefined, 3600) });
  const lv = /^\/label\/([a-zA-Z_][a-zA-Z0-9_]*)\/values$/.exec(rest);
  if (lv) return json(200, { status: 'success', data: labelValues(ctx.s, o, lv[1], 3600) });
  return text(404, '404 page not found');
}

export const OBS_COMMANDS: Record<string, Command> = { promtool, logcli, dashboard };

/** The metrics server's unit was reloaded (SIGHUP): load its rules, keep its alerts. Returns promtool's errors. */
export function onMetricsReload(s: SimState, o: ObservabilitySpec): string[] {
  return reloadRules(s, o);
}

/** The metrics server's unit was stopped, or (re)started: it forgets its alerts; a start loads the rules. */
export function onMetricsRestart(s: SimState, o: ObservabilitySpec, starting: boolean): string[] {
  forgetAlerts(s);
  return starting ? reloadRules(s, o) : [];
}

