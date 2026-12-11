// gcx, the dashboards server's command-line tool (scenario `observability.cli`, ARCHITECTURE.md, The
// observability simulator): its contexts, its data sources (a PromQL query on the metrics server, a
// LogQL query on the log server, their labels), its dashboards, its alert instances, and dashboards as
// code (resources get, pull, validate and push, the files in ./resources). The tool it replaced answers
// under its own name (`cli.legacy`) for the commands both have: config, resources and version.
//
// Commands, flags and the order of things follow the real tool's reference; the output is simulated
// against the scenario's data, and the help is in our own words. The product's names come from content
// (cli.api_group, the data sources' types), never from this file: a build with the release flag off
// ships no trace of them (tools/check-dist.mjs). Nothing here reaches a network.

import { parse as parseYaml, stringify } from 'yaml';
import type { ObsCliSpec, ObservabilitySpec } from '../../content/types';
import { join } from '../path';
import { ensureDir } from '../state';
import { isDir } from '../vfs';
import { safeRegExp } from '../regex';
import { obsEpoch, obsNow, playerLogQuery, playerQuery } from '../obs/clock';
import { boardName, dashboardOf, type PushedDashboard, serverUp, stepOf } from '../obs/init';
import { fmtLabels, fmtValue, type Labels, parse, parseDuration, PromQLError, type Value } from '../obs/promql';
import { writeText } from './files';
import { extent, type FlagDef, runTree, table, type TreeFlags, type TreeNode, usageErr } from './cmdtree';
import { abs, type CmdResult, type Command, type Ctx, fail, ok, USAGE } from './util';
import { braces, dial, labelValues, logsPort, metricsPort, notePanelQuery, rfc3339, sparkline, timeArg, tryRange } from './observe';

USAGE['gcx'] = "gcx config view|current-context|list-contexts|use-context <name> | datasources list | datasources <type> query '<expr>' [--since DUR] [-o table|graph|json] | datasources <type> labels [-l name] | dashboards list|get <name> [-o yaml] | resources get|pull|push|validate [dashboards[/name]] [-p ./resources] | alert instances list [--datasource uid] | version";

const VERSION = 'v1.10.0';
/** YAML as the tool prints it: no folded lines, so a query can be copied as it is. */
const toYaml = (v: unknown): string => stringify(v, { lineWidth: 0 });
/** A value for a person to read: four significant digits. */
const short = (v: number): string => (Number.isFinite(v) ? fmtValue(Number(v.toPrecision(4))) : fmtValue(v));
const COMMIT = '4c1e9a7b2d';
const GLOBALS: FlagDef[] = [
  { long: 'context', kind: 'value', help: 'name of the context to use' },
  { long: 'config', kind: 'value', help: 'path to the configuration file to use' },
  { long: 'no-color', kind: 'bool', help: 'disable color output' },
  { long: 'verbose', short: 'v', kind: 'bool', help: 'verbose mode' },
];
const out = (formats: string[], def: string): FlagDef => ({ long: 'output', short: 'o', kind: 'value', help: `output format, one of: ${formats.join(', ')}`, def, choices: formats });

/** A list as the tool prints it: a table, or the rows as objects (keys from the headers) in JSON or YAML. */
function listOut(f: TreeFlags, head: string[], rows: string[][], empty?: string): CmdResult {
  const format = String(f['output'] ?? 'table');
  if (format === 'json' || format === 'yaml') {
    const data = rows.map((r) => Object.fromEntries(head.map((h, i) => [h.toLowerCase().replace(/ /g, '_'), r[i] ?? ''])));
    return ok(format === 'json' ? JSON.stringify(data, null, 2).split('\n') : toYaml(data).trimEnd().split('\n'));
  }
  if (rows.length === 0 && empty !== undefined) return ok([empty]);
  return ok(table(head, rows));
}
const DS_FLAG = (type: string): FlagDef => ({ long: 'datasource', short: 'd', kind: 'value', help: `the ${type} data source's UID (the context's default when left out)` });
const TIME_FLAGS: FlagDef[] = [
  { long: 'from', kind: 'value', help: "start time: RFC 3339, unix seconds, or relative such as 'now-1h'" },
  { long: 'to', kind: 'value', help: "end time: RFC 3339, unix seconds, or relative such as 'now'" },
  { long: 'since', kind: 'value', help: 'how far back from --to (or now): 30m, 6h, 7d; not with --from' },
  { long: 'step', kind: 'value', help: "the query's resolution, such as 15s or 1m" },
  { long: 'expr', kind: 'value', help: 'the query, instead of the positional argument' },
  { long: 'error-on-empty', kind: 'bool', help: 'fail when the query returns nothing' },
];
const PATH_FLAG: FlagDef = { long: 'path', short: 'p', kind: 'array', type: 'strings', help: 'folders on disk to read resources from', def: '[./resources]' };
const ON_ERROR: FlagDef = { long: 'on-error', kind: 'value', help: 'what to do when a resource fails: ignore, fail (go on, exit 4 at the end) or abort', def: 'fail' };

const cliOf = (ctx: Ctx): { o: ObservabilitySpec; c: ObsCliSpec } | null => {
  const o = ctx.spec.observability;
  return o?.cli && ctx.s.obs ? { o, c: o.cli } : null;
};
const contextName = (ctx: Ctx, c: ObsCliSpec): string => c.context ?? ctx.s.host;
const server = (c: ObsCliSpec): string => `localhost:${c.port ?? 3000}`;

/** A time as gcx takes it: now, now-1h, RFC 3339 or unix seconds; metric time, or null. */
function timeOf(ctx: Ctx, o: ObservabilitySpec, raw: string): number | null {
  const now = obsNow(ctx.s, o);
  if (raw === 'now') return now;
  const rel = /^now-(.+)$/.exec(raw);
  if (rel) {
    const d = parseDuration(rel[1]!);
    return d === null ? null : now - d;
  }
  if (/^-/.test(raw)) return null;
  return timeArg(ctx.s, o, raw);
}

// ---------------------------------------------------------------- data sources

type DS = ObsCliSpec['datasources'][number];

function pickDs(ctx: Ctx, c: ObsCliSpec, type: string, f: TreeFlags, path: string): DS | CmdResult {
  const uid = typeof f['datasource'] === 'string' ? f['datasource'] : undefined;
  if (uid === undefined) {
    const d = c.datasources.find((x) => x.type === type);
    return d ?? fail([`Error: no ${type} data source in context "${contextName(ctx, c)}": pass one with -d UID`], 1);
  }
  const d = c.datasources.find((x) => x.uid === uid);
  if (!d) return fail([`Error: data source "${uid}" not found`, `Run '${path.split(' ')[0]} datasources list' to see the data sources.`], 1);
  if (d.type !== type) return fail([`Error: data source "${uid}" is of type ${d.type}, not ${type}`], 1);
  return d;
}
const isDs = (x: DS | CmdResult): x is DS => 'uid' in x;

/** The query window from --time, or --from/--to/--since/--step; an error in the tool's words. */
function window(ctx: Ctx, o: ObservabilitySpec, f: TreeFlags, path: string, defaultSince: number | null): { kind: 'instant'; t: number } | { kind: 'range'; start: number; end: number; step: number } | CmdResult {
  const has = (k: string) => typeof f[k] === 'string';
  if (has('since') && has('from')) return usageErr('--since and --from are mutually exclusive', path);
  if (has('time') && (has('from') || has('to') || has('since'))) return usageErr('--time cannot be combined with --from, --to or --since', path);
  const now = obsNow(ctx.s, o);
  if (has('time')) {
    const t = timeOf(ctx, o, String(f['time']));
    return t === null ? usageErr(`invalid --time "${String(f['time'])}": use RFC 3339, unix seconds or now-<duration>`, path) : { kind: 'instant', t };
  }
  if (!has('from') && !has('to') && !has('since') && defaultSince === null) return { kind: 'instant', t: now };
  const end = has('to') ? timeOf(ctx, o, String(f['to'])) : now;
  if (end === null) return usageErr(`invalid --to "${String(f['to'])}"`, path);
  let start: number | null;
  if (has('from')) start = timeOf(ctx, o, String(f['from']));
  else {
    const since = has('since') ? parseDuration(String(f['since'])) : (defaultSince ?? 3600);
    if (since === null || since <= 0) return usageErr(`invalid --since "${String(f['since'])}": a duration such as 30m or 6h`, path);
    start = end - since;
  }
  if (start === null) return usageErr(`invalid --from "${String(f['from'])}"`, path);
  if (start >= end) return usageErr('the start time must be before the end time', path);
  let step = Math.max(stepOf(o), Math.ceil((end - start) / 40 / 60) * 60);
  if (has('step')) {
    const s = parseDuration(String(f['step']));
    if (s === null || s <= 0) return usageErr(`invalid --step "${String(f['step'])}"`, path);
    step = s;
  }
  if ((end - start) / step > 11000) return fail(['Error: query failed: exceeded maximum resolution of 11,000 points per timeseries. Try a larger --step'], 1);
  return { kind: 'range', start, end, step };
}

const relLabel = (sec: number): string => (sec <= 0 ? 'now' : sec % 3600 === 0 ? `-${sec / 3600}h` : sec % 60 === 0 ? `-${sec / 60}m` : `-${Math.round(sec)}s`);

function promQuery(ctx: Ctx, o: ObservabilitySpec, c: ObsCliSpec, f: TreeFlags, args: string[], path: string): CmdResult {
  const d = pickDs(ctx, c, c.datasources.find((x) => x.serves === 'metrics')?.type ?? '', f, path);
  if (!isDs(d)) return d;
  const expr = typeof f['expr'] === 'string' ? f['expr'] : args[0];
  if (expr === undefined || expr.trim() === '') return usageErr('a query expression is required: pass it as an argument or with --expr', path);
  if (args.length > (typeof f['expr'] === 'string' ? 0 : 1)) return usageErr(`accepts at most 1 arg(s), received ${args.length}`, path);
  const format = String(f['output'] ?? 'table');
  if (!['table', 'wide', 'json', 'yaml', 'csv', 'graph'].includes(format)) return usageErr(`unknown output format "${format}"`, path);
  const w = window(ctx, o, f, path, format === 'graph' ? 3600 : null);
  if ('exit' in w) return w;
  const down = dial(ctx, o, `localhost:${metricsPort(o)}`, metricsPort(o), w.kind === 'instant' ? '/api/v1/query' : '/api/v1/query_range', 'metrics');
  if (down) return fail([`Error: query failed: data source "${d.uid}": ${down}`], 1);
  const epoch = obsEpoch(ctx.s);
  if (w.kind === 'instant') {
    const q = playerQuery(ctx.s, o, expr, w.t);
    if (!q.ok) return fail([`Error: query failed: ${q.error}`], 1);
    const v = q.value;
    if (f['error-on-empty'] === true && ((v.type === 'vector' && v.samples.length === 0) || (v.type === 'matrix' && v.series.length === 0))) return fail(['Error: the query returned no results'], 1);
    return ok(printInstant(v, w.t + epoch, epoch, format));
  }
  const q = playerQuery(ctx.s, o, expr, w.end);
  if (!q.ok) return fail([`Error: query failed: ${q.error}`], 1);
  const m = tryRange(ctx.s, o, expr, w.start, w.end, w.step);
  if (typeof m === 'string') return fail([`Error: query failed: ${m}`], 1);
  notePanelQuery(ctx.s, o, expr);
  const series = [...m.values()].sort((a, b) => (fmtLabels(a.labels) < fmtLabels(b.labels) ? -1 : 1));
  if (series.length === 0) return f['error-on-empty'] === true ? fail(['Error: the query returned no results'], 1) : ok(format === 'json' ? [JSON.stringify({ status: 'success', data: { resultType: 'matrix', result: [] } }, null, 2)] : ['No data.']);
  if (format === 'json' || format === 'yaml') {
    const data = { status: 'success', data: { resultType: 'matrix', result: series.map((x) => ({ metric: x.labels, values: x.points.map(([t, y]) => [t + epoch, fmtValue(y)]) })) } };
    return ok(format === 'json' ? JSON.stringify(data, null, 2).split('\n') : toYaml(data).trimEnd().split('\n'));
  }
  if (format === 'csv') return ok(['series,timestamp,value', ...series.flatMap((x) => x.points.map(([t, y]) => `"${fmtLabels(x.labels).replace(/"/g, '""')}",${t + epoch},${fmtValue(y)}`))]);
  const now = obsNow(ctx.s, o);
  if (format === 'graph') {
    const ext = extent((function* () {
      for (const x of series) for (const [, y] of x.points) yield y;
    })());
    if (!ext) return ok(['No data.']);
    const { lo, hi } = ext;
    const times: number[] = [];
    for (let t = w.start; t <= w.end + 1e-9; t += w.step) times.push(t);
    const name = (l: Labels) => fmtLabels(l);
    const width = series.reduce((m, x) => Math.max(m, name(x.labels).length), 0);
    const lines = series.map((x) => {
      const byT = new Map(x.points.map(([t, y]) => [Math.round(t), y]));
      const pts = times.map((t) => byT.get(Math.round(t)) ?? NaN);
      return `${name(x.labels).padEnd(width)}  ${sparkline(pts, lo, hi)}  ${short(x.points[x.points.length - 1]?.[1] ?? NaN)}`;
    });
    const axisLen = times.length;
    const mid = relLabel(now - times[Math.floor(axisLen / 2)]!);
    const left = relLabel(now - times[0]!);
    const right = relLabel(now - times[axisLen - 1]!);
    const axis = `${left}${' '.repeat(Math.max(1, Math.floor(axisLen / 2) - left.length))}${mid}`;
    return ok([`${expr}`, `min ${short(lo)}, max ${short(hi)}, step ${relLabel(w.step).slice(1)}`, '', ...lines, `${''.padEnd(width)}  ${axis.padEnd(Math.max(axis.length + 1, axisLen - right.length))}${right}`]);
  }
  const rows = series.map((x) => {
    const ys = x.points.map(([, y]) => y);
    const e = extent(ys) ?? { lo: NaN, hi: NaN };
    const base = [fmtLabels(x.labels), short(ys[0] ?? NaN), short(ys[ys.length - 1] ?? NaN), short(e.lo), short(e.hi)];
    // wide: the first time the series rose above half its range, the moment a panel's eye catches
    if (format === 'wide') {
      const { lo, hi } = e;
      const k = x.points.findIndex(([, y]) => hi > lo && y >= lo + (hi - lo) / 2);
      base.push(String(x.points.length), k < 0 ? '-' : relLabel(now - x.points[k]![0]));
    }
    return base;
  });
  return ok(table(['SERIES', 'FIRST', 'LAST', 'MIN', 'MAX', ...(format === 'wide' ? ['POINTS', 'ROSE AT'] : [])], rows));
}

function printInstant(v: Value, ts: number, epoch: number, format: string): string[] {
  const data = v.type === 'vector' ? { resultType: 'vector', result: v.samples.map((x) => ({ metric: x.labels, value: [ts, fmtValue(x.value)] })) } : v.type === 'matrix' ? { resultType: 'matrix', result: v.series.map((x) => ({ metric: x.labels, values: x.points.map(([t, y]) => [t + epoch, fmtValue(y)]) })) } : { resultType: v.type, result: [ts, v.type === 'scalar' ? fmtValue(v.value) : v.value] };
  if (format === 'json') return JSON.stringify({ status: 'success', data }, null, 2).split('\n');
  if (format === 'yaml') return toYaml({ status: 'success', data }).trimEnd().split('\n');
  if (v.type === 'scalar' || v.type === 'string') return format === 'csv' ? ['value', String(v.type === 'scalar' ? fmtValue(v.value) : v.value)] : table(['VALUE'], [[v.type === 'scalar' ? fmtValue(v.value) : v.value]]);
  const rows: [string, string][] = v.type === 'vector' ? v.samples.map((x) => [fmtLabels(x.labels), fmtValue(x.value)]) : v.series.map((x) => [fmtLabels(x.labels), `${x.points.length} samples, last ${fmtValue(x.points[x.points.length - 1]?.[1] ?? NaN)}`]);
  if (rows.length === 0) return ['No data.'];
  if (format === 'csv') return ['series,value', ...rows.map(([a, b]) => `"${a.replace(/"/g, '""')}",${b}`)];
  return table(['SERIES', 'VALUE'], rows);
}

function promLabels(ctx: Ctx, o: ObservabilitySpec, c: ObsCliSpec, f: TreeFlags, path: string): CmdResult {
  const d = pickDs(ctx, c, c.datasources.find((x) => x.serves === 'metrics')?.type ?? '', f, path);
  if (!isDs(d)) return d;
  const down = dial(ctx, o, `localhost:${metricsPort(o)}`, metricsPort(o), '/api/v1/labels', 'metrics');
  if (down) return fail([`Error: data source "${d.uid}": ${down}`], 1);
  const q = playerQuery(ctx.s, o, typeof f['metric'] === 'string' ? String(f['metric']) : '{__name__=~".+"}');
  if (!q.ok) return fail([`Error: ${q.error}`], 1);
  const samples = q.value.type === 'vector' ? q.value.samples : [];
  const label = typeof f['label'] === 'string' ? String(f['label']) : undefined;
  const vals = label === undefined ? [...new Set(samples.flatMap((x) => Object.keys(x.labels)))].sort() : [...new Set(samples.flatMap((x) => (x.labels[label] !== undefined ? [x.labels[label]!] : [])))].sort();
  const format = String(f['output'] ?? 'table');
  if (format === 'json') return ok([JSON.stringify(vals)]);
  return ok(table([label === undefined ? 'LABEL' : 'VALUE'], vals.map((x) => [x])));
}

function logsQuery(ctx: Ctx, o: ObservabilitySpec, c: ObsCliSpec, f: TreeFlags, args: string[], path: string): CmdResult {
  const d = pickDs(ctx, c, c.datasources.find((x) => x.serves === 'logs')?.type ?? '', f, path);
  if (!isDs(d)) return d;
  const src = typeof f['expr'] === 'string' ? f['expr'] : args[0];
  if (src === undefined || src.trim() === '') return usageErr('a query expression is required: pass it as an argument or with --expr', path);
  if (args.length > (typeof f['expr'] === 'string' ? 0 : 1)) return usageErr(`accepts at most 1 arg(s), received ${args.length}`, path);
  const format = String(f['output'] ?? 'table');
  if (!['table', 'wide', 'raw', 'json', 'yaml', 'csv'].includes(format)) return usageErr(`unknown output format "${format}"`, path);
  const limitRaw = f['limit'] ?? '50';
  const limit = Number(limitRaw);
  if (!/^[0-9]+$/.test(String(limitRaw))) return usageErr(`invalid argument "${String(limitRaw)}" for "--limit" flag: strconv.ParseInt: parsing "${String(limitRaw)}": invalid syntax`, path);
  const w = window(ctx, o, f, path, 3600);
  if ('exit' in w) return w;
  if (w.kind !== 'range') return usageErr('logs are read over a range: use --since, or --from and --to', path);
  const down = dial(ctx, o, `localhost:${logsPort(o)}`, logsPort(o), `${o.logs?.api_prefix ?? ''}/query_range`, 'logs');
  if (down) return fail([`Error: query failed: data source "${d.uid}": ${down.replace(/^Post /, 'Get ')}`], 1);
  const now = obsNow(ctx.s, o);
  const res = playerLogQuery(ctx.s, o, src, { since: Math.max(1, w.end - w.start), end: w.end, limit: limit === 0 ? 100 : limit });
  if (!res.ok) return fail([`Error: query failed: ${res.error}`], 1);
  if (res.kind === 'metric') {
    if (res.samples.length === 0) return ok(['No data.']);
    if (format === 'json') return ok(JSON.stringify({ status: 'success', data: { resultType: 'vector', result: res.samples.map((x) => ({ metric: x.labels, value: [obsEpoch(ctx.s) + now, fmtValue(x.value)] })) } }, null, 2).split('\n'));
    return ok(table(['SERIES', 'VALUE'], res.samples.map((x) => [braces(x.labels), fmtValue(x.value)])));
  }
  const lines = res.lines;
  if (lines.length === 0) return f['error-on-empty'] === true ? fail(['Error: the query returned no results'], 1) : ok(['No logs.']);
  if (format === 'raw') return ok(lines.map((l) => l.text));
  if (format === 'json' || format === 'yaml') {
    const data = lines.map((l) => ({ timestamp: rfc3339(ctx.s, l.t), labels: l.labels, line: l.text }));
    return ok(format === 'json' ? JSON.stringify(data, null, 2).split('\n') : toYaml(data).trimEnd().split('\n'));
  }
  if (format === 'csv') return ok(['timestamp,line', ...lines.map((l) => `${rfc3339(ctx.s, l.t)},"${l.text.replace(/"/g, '""')}"`)]);
  const rows = lines.map((l) => [rfc3339(ctx.s, l.t), ...(format === 'wide' ? [braces(l.labels)] : []), l.text]);
  const head = ['TIME', ...(format === 'wide' ? ['LABELS'] : []), 'LINE'];
  return ok([...table(head, rows), ...(res.limited ? ['', `(showing the newest ${lines.length} lines: the --limit; there are more)`] : [])]);
}

function logsLabels(ctx: Ctx, o: ObservabilitySpec, c: ObsCliSpec, f: TreeFlags, path: string): CmdResult {
  const d = pickDs(ctx, c, c.datasources.find((x) => x.serves === 'logs')?.type ?? '', f, path);
  if (!isDs(d)) return d;
  const down = dial(ctx, o, `localhost:${logsPort(o)}`, logsPort(o), `${o.logs?.api_prefix ?? ''}/labels`, 'logs');
  if (down) return fail([`Error: data source "${d.uid}": ${down.replace(/^Post /, 'Get ')}`], 1);
  const label = typeof f['label'] === 'string' ? String(f['label']) : undefined;
  const vals = labelValues(ctx.s, o, label, 3600);
  return listOut(f, [label === undefined ? 'LABEL' : 'VALUE'], vals.map((x) => [x]));
}

// ---------------------------------------------------------------- dashboards as resources

const GRID_UNIT: Record<string, string> = { s: 's', ms: 'ms', percent: 'percentunit', reqps: 'reqps', short: 'short' };
const UNIT_BACK: Record<string, 's' | 'ms' | 'percent' | 'reqps' | 'short'> = { s: 's', ms: 'ms', percentunit: 'percent', percent: 'percent', reqps: 'reqps', short: 'short', none: 'short' };

const dashGroup = (c: ObsCliSpec): string => `dashboard.${c.api_group}`;
const dashApi = (c: ObsCliSpec): string => `${dashGroup(c)}/v1`;
/** The folder gcx resources pull writes dashboards into: {plural}.{version}.{group}. */
const dashDir = (c: ObsCliSpec): string => `dashboards.v1.${dashGroup(c)}`;

function resourceOf(c: ObsCliSpec, d: PushedDashboard): Record<string, unknown> {
  const metrics = c.datasources.find((x) => x.serves === 'metrics');
  return {
    apiVersion: dashApi(c),
    kind: 'Dashboard',
    metadata: { name: boardName(d.title), namespace: 'default', resourceVersion: String(d.version) },
    spec: {
      title: d.title,
      time: { from: `now-${d.range ?? '30m'}`, to: 'now' },
      panels: d.panels.map((p, i) => ({
        id: i + 1,
        type: 'timeseries',
        title: p.title,
        ...(p.unit ? { fieldConfig: { defaults: { unit: GRID_UNIT[p.unit] } } } : {}),
        targets: [{ refId: 'A', ...(metrics ? { datasource: { type: metrics.type, uid: metrics.uid } } : {}), expr: p.expr, ...(p.legend ? { legendFormat: `{{${p.legend}}}` } : {}) }],
      })),
    },
  };
}

/** A selector of resources (dashboards, dashboards/a,b, dashboard.dashboards/a, dashboards.v1.<group>/a): the kind and the names, or an error. */
function selector(c: ObsCliSpec, raw: string): { kind: 'dashboards' | 'folders'; names: string[] } | string {
  const [kindPart, names] = raw.split('/', 2) as [string, string | undefined];
  const k = kindPart.toLowerCase();
  const kinds: Record<string, 'dashboards' | 'folders'> = {};
  for (const [plural, single] of [['dashboards', 'dashboard'], ['folders', 'folder']] as const) {
    for (const alias of [plural, single, `${single}.${plural}`, `${plural}.${single}.${c.api_group}`, `${plural}.v1.${single}.${c.api_group}`, `${plural}.v1beta1.${single}.${c.api_group}`]) kinds[alias] = plural;
  }
  const kind = kinds[k];
  if (!kind) return `the server doesn't have a resource type "${kindPart}"`;
  return { kind, names: names === undefined || names === '' ? [] : names.split(',') };
}

function resourcesGet(ctx: Ctx, c: ObsCliSpec, o: ObservabilitySpec, f: TreeFlags, args: string[], path: string): CmdResult {
  const format = String(f['output'] ?? 'text');
  if (!['text', 'wide', 'json', 'yaml'].includes(format)) return usageErr(`unknown output format "${format}"`, path);
  const sels = args.length === 0 ? ['dashboards', 'folders'] : args;
  const found: Record<string, unknown>[] = [];
  const errors: string[] = [];
  const d = dashboardOf(ctx.s, o);
  for (const raw of sels) {
    const sel = selector(c, raw);
    if (typeof sel === 'string') {
      errors.push(`Error: ${sel}`);
      continue;
    }
    if (sel.kind === 'folders') {
      for (const n of sel.names) errors.push(`Error: folders "${n}" not found`);
      continue;
    }
    const all = d ? [resourceOf(c, d)] : [];
    if (sel.names.length === 0) found.push(...all);
    for (const n of sel.names) {
      const hit = all.find((r) => (r['metadata'] as { name: string }).name === n);
      if (hit) found.push(hit);
      else errors.push(`Error: dashboards.${dashGroup(c)} "${n}" not found`);
    }
  }
  const outLines: string[] = [];
  if (found.length > 0) {
    if (format === 'json') outLines.push(...JSON.stringify(found.length === 1 ? found[0] : { items: found }, null, 2).split('\n'));
    else if (format === 'yaml') outLines.push(...toYaml(found.length === 1 ? found[0] : { items: found }).trimEnd().split('\n'));
    else {
      const rows = found.map((r) => {
        const m = r['metadata'] as { name: string; namespace: string; resourceVersion: string };
        const spec = r['spec'] as { title: string; panels: unknown[] };
        return ['Dashboard', m.name, m.namespace, ...(format === 'wide' ? [spec.title, String(spec.panels.length), m.resourceVersion] : [])];
      });
      outLines.push(...table(['KIND', 'NAME', 'NAMESPACE', ...(format === 'wide' ? ['TITLE', 'PANELS', 'VERSION'] : [])], rows));
    }
  } else if (errors.length === 0) outLines.push('No resources found.');
  if (errors.length > 0) return fail([...outLines, ...errors], f['on-error'] === 'ignore' ? 0 : 1);
  return ok(outLines);
}

function resourcesPull(ctx: Ctx, c: ObsCliSpec, o: ObservabilitySpec, f: TreeFlags, args: string[], path: string): CmdResult {
  const format = String(f['output'] ?? 'json');
  if (!['json', 'yaml'].includes(format)) return usageErr(`unknown output format "${format}". Valid formats are: json, yaml`, path);
  const dirs = (f['path'] as string[] | undefined) ?? ['./resources'];
  const dir = dirs[dirs.length - 1]!;
  const d = dashboardOf(ctx.s, o);
  const want = args.length === 0 ? ['dashboards'] : args;
  const pulled: { file: string; text: string }[] = [];
  const errors: string[] = [];
  for (const raw of want) {
    const sel = selector(c, raw);
    if (typeof sel === 'string') {
      errors.push(`Error: ${sel}`);
      continue;
    }
    if (sel.kind === 'folders') continue;
    const all = d ? [resourceOf(c, d)] : [];
    const pick = sel.names.length === 0 ? all : all.filter((r) => sel.names.includes((r['metadata'] as { name: string }).name));
    for (const n of sel.names) if (!all.some((r) => (r['metadata'] as { name: string }).name === n)) errors.push(`Error: dashboards.${dashGroup(c)} "${n}" not found`);
    for (const r of pick) {
      const name = (r['metadata'] as { name: string }).name;
      pulled.push({ file: join(join(dir, dashDir(c)), `${name}.${format}`), text: format === 'json' ? `${JSON.stringify(r, null, 2)}\n` : toYaml(r) });
    }
  }
  for (const p of pulled) {
    const where = abs(ctx, p.file);
    const parent = where.slice(0, where.lastIndexOf('/')) || '/';
    if (!isDir(ctx.s, abs(ctx, dir)) && ctx.s.fs[abs(ctx, dir)] !== undefined) return fail([`Error: ${dir}: not a directory`], 1);
    ensureDir(ctx.s.fs, parent);
    const e = writeText(ctx.s, where, p.file, p.text, false, 'gcx');
    if (e) errors.push(`Error: ${e}`);
  }
  const lines = [`${pulled.length} resource${pulled.length === 1 ? '' : 's'} pulled, ${errors.length} error${errors.length === 1 ? '' : 's'}`, ...pulled.map((p) => `  ${p.file}`), ...errors];
  return errors.length > 0 && f['on-error'] !== 'ignore' ? fail(lines, 4) : ok(lines);
}

/** The resource files under the folders, read and checked: dashboards to push, and the errors per file. */
function readResources(ctx: Ctx, c: ObsCliSpec, current: PushedDashboard | null, dirs: string[]): { files: { file: string; board: PushedDashboard; name: string }[]; errors: string[] } {
  const files: { file: string; board: PushedDashboard; name: string }[] = [];
  const errors: string[] = [];
  for (const dir of dirs) {
    const root = abs(ctx, dir);
    if (!isDir(ctx.s, root)) {
      errors.push(`Error: open ${dir}: no such file or directory`);
      continue;
    }
    const prefix = root === '/' ? '/' : `${root}/`;
    const paths = Object.keys(ctx.s.fs)
      .filter((p) => p.startsWith(prefix) && ctx.s.fs[p]!.type === 'file' && /\.(json|ya?ml)$/.test(p))
      .sort();
    for (const p of paths) {
      const shown = `${dir.replace(/\/$/, '')}/${p.slice(prefix.length)}`;
      const r = checkResource(c, current, (ctx.s.fs[p] as { content?: string }).content ?? '');
      if (typeof r === 'string') errors.push(`${shown}: ${r}`);
      else files.push({ file: shown, ...r });
    }
  }
  return { files, errors };
}

/** One resource file as the server would take it: a dashboard, or what is wrong with it. */
function checkResource(c: ObsCliSpec, before: PushedDashboard | null, text: string): { board: PushedDashboard; name: string } | string {
  let data: unknown;
  try {
    data = parseYaml(text);
  } catch (e) {
    return `could not parse: ${(e as Error).message.split('\n')[0]}`;
  }
  if (typeof data !== 'object' || data === null || Array.isArray(data)) return 'not a resource: expected an object with apiVersion, kind, metadata and spec';
  const r = data as Record<string, unknown>;
  const api = String(r['apiVersion'] ?? '');
  if (api === '') return "apiVersion is required";
  if (!api.startsWith(`${dashGroup(c)}/`)) return `no resource type for apiVersion "${api}"`;
  if (!/\/v(1|1beta1|0alpha1|2beta1)$/.test(api)) return `unknown version in apiVersion "${api}"`;
  if (r['kind'] !== 'Dashboard') return `kind "${String(r['kind'] ?? '')}" is not served by ${api}`;
  const meta = r['metadata'] as Record<string, unknown> | undefined;
  const name = typeof meta?.['name'] === 'string' ? meta['name'] : '';
  if (!/^[a-z0-9]([-a-z0-9]*[a-z0-9])?$/.test(name)) return `metadata.name "${name}": must be lower case letters, digits and hyphens`;
  const spec = r['spec'] as Record<string, unknown> | undefined;
  if (typeof spec !== 'object' || spec === null) return 'spec is required';
  const title = spec['title'];
  if (typeof title !== 'string' || title.trim() === '') return 'spec.title is required';
  const panels = spec['panels'];
  if (!Array.isArray(panels)) return 'spec.panels must be a list';
  if (panels.length > 12) return 'spec.panels: at most 12 panels on this server';
  const out: PushedDashboard['panels'] = [];
  const ids = new Set<string>();
  for (let i = 0; i < panels.length; i++) {
    const p = panels[i] as Record<string, unknown>;
    const at = `spec.panels[${i}]`;
    if (typeof p !== 'object' || p === null) return `${at}: not a panel`;
    if (typeof p['title'] !== 'string' || p['title'].trim() === '') return `${at}.title is required`;
    const targets = p['targets'];
    if (!Array.isArray(targets) || targets.length === 0) return `${at}.targets: a panel needs a query`;
    const t = targets[0] as Record<string, unknown>;
    const expr = typeof t?.['expr'] === 'string' ? t['expr'] : '';
    if (expr.trim() === '') return `${at}.targets[0].expr is required`;
    try {
      parse(expr);
    } catch (e) {
      if (e instanceof PromQLError) return `${at}.targets[0].expr: ${e.message}`;
      throw e;
    }
    const unitRaw = (p['fieldConfig'] as { defaults?: { unit?: unknown } } | undefined)?.defaults?.unit;
    const unit = typeof unitRaw === 'string' ? UNIT_BACK[unitRaw] : undefined;
    if (typeof unitRaw === 'string' && unit === undefined) return `${at}.fieldConfig.defaults.unit "${unitRaw}": not a unit this server draws (s, ms, percentunit, reqps, short)`;
    const legendRaw = typeof t['legendFormat'] === 'string' ? t['legendFormat'] : '';
    const legend = /^\{\{\s*([a-zA-Z_][a-zA-Z0-9_]*)\s*\}\}$/.exec(legendRaw)?.[1];
    // a panel keeps the short id the dashboard command knows it by; a new one gets one from its title
    const n = typeof p['id'] === 'number' ? p['id'] : i + 1;
    const known = (before?.panels ?? []).concat([])[n - 1]?.id;
    let id = known ?? boardName(p['title']).slice(0, 30);
    while (ids.has(id)) id = `${id}-${i + 1}`;
    ids.add(id);
    out.push({ id, title: p['title'], expr, ...(unit ? { unit } : {}), ...(legend ? { legend } : {}) });
  }
  const from = ((spec['time'] as { from?: unknown } | undefined)?.from ?? 'now-30m') as string;
  const range = /^now-(\d+[smhd])$/.exec(String(from))?.[1];
  return { name, board: { title, ...(range ? { range } : {}), panels: out, version: 0 } };
}

function resourcesPush(ctx: Ctx, c: ObsCliSpec, o: ObservabilitySpec, f: TreeFlags, args: string[], path: string, validateOnly: boolean): CmdResult {
  const dirs = (f['path'] as string[] | undefined) ?? ['./resources'];
  const format = String(f['output'] ?? 'text');
  if (validateOnly && !['text', 'json', 'yaml'].includes(format)) return usageErr(`unknown output format "${format}"`, path);
  const sels: { kind: string; names: string[] }[] = [];
  for (const raw of args) {
    const sel = selector(c, raw);
    if (typeof sel === 'string') return fail([`Error: ${sel}`], 1);
    sels.push(sel);
  }
  const { files, errors } = readResources(ctx, c, dashboardOf(ctx.s, o), dirs);
  const wanted = files.filter((x) => sels.length === 0 || sels.some((sel) => sel.kind === 'dashboards' && (sel.names.length === 0 || sel.names.includes(x.name))));
  // the server knows one dashboard: a new name would be a second one, which this simulator does not keep
  const current = dashboardOf(ctx.s, o);
  const okFiles: typeof wanted = [];
  for (const x of wanted) {
    if (current && x.name !== boardName(current.title) && boardName(x.board.title) !== boardName(current.title)) errors.push(`${x.file}: a second dashboard is not simulated here: keep metadata.name "${boardName(current.title)}"`);
    else okFiles.push(x);
  }
  if (validateOnly) {
    if (format === 'json' || format === 'yaml') {
      const data = { valid: okFiles.map((x) => x.file), errors };
      return { ...(format === 'json' ? ok(JSON.stringify(data, null, 2).split('\n')) : ok(toYaml(data).trimEnd().split('\n'))), ...(errors.length > 0 ? { exit: 4, fail: true } : {}) };
    }
    const lines = [...okFiles.map((x) => `${x.file}: valid`), ...errors.map((e) => `${e}`)];
    if (wanted.length === 0 && errors.length === 0) lines.push('No resources found.');
    return errors.length > 0 && f['on-error'] !== 'ignore' ? fail(lines, 4) : ok(lines);
  }
  if (errors.length > 0 && f['on-error'] === 'abort') return fail([errors[0]!], 1);
  const dry = f['dry-run'] === true;
  const lines: string[] = [];
  let pushed = 0;
  for (const x of okFiles) {
    const was = dashboardOf(ctx.s, o);
    // the same dashboard, whatever the file spells out that the server would assume (a 30m range)
    const norm = (d: PushedDashboard) => JSON.stringify([d.title, d.range ?? '30m', d.panels.map((p) => [p.id, p.title, p.expr, p.unit ?? '', p.legend ?? ''])]);
    const same = was !== null && norm(was) === norm(x.board);
    if (!dry && !same && ctx.s.obs) ctx.s.obs.board = { ...x.board, version: (was?.version ?? 0) + 1 };
    pushed++;
    lines.push(`${dry ? '(dry run) ' : ''}dashboards.${dashGroup(c)}/${x.name} ${same ? 'unchanged' : 'updated'}`);
  }
  lines.push(`${pushed} resource${pushed === 1 ? '' : 's'} ${dry ? 'would be pushed' : 'pushed'}, ${errors.length} error${errors.length === 1 ? '' : 's'}`, ...errors);
  return errors.length > 0 && f['on-error'] !== 'ignore' ? fail(lines, 4) : ok(lines);
}

function dashboardsGet(ctx: Ctx, c: ObsCliSpec, o: ObservabilitySpec, f: TreeFlags, args: string[], path: string): CmdResult {
  const format = String(f['output'] ?? 'table');
  if (!['table', 'wide', 'json', 'yaml'].includes(format)) return usageErr(`unknown output format "${format}"`, path);
  if (args.length !== 1) return usageErr(`accepts 1 arg(s), received ${args.length}`, path);
  const d = dashboardOf(ctx.s, o);
  if (!d || boardName(d.title) !== args[0]) return fail([`Error: dashboards.${dashGroup(c)} "${args[0]}" not found`], 1);
  const r = resourceOf(c, d);
  if (format === 'json') return ok(JSON.stringify(r, null, 2).split('\n'));
  if (format === 'yaml') return ok(toYaml(r).trimEnd().split('\n'));
  if (format === 'wide') return ok(table(['PANEL', 'TITLE', 'UNIT', 'QUERY'], d.panels.map((p, i) => [String(i + 1), p.title, p.unit ?? '-', p.expr])));
  return ok(table(['NAME', 'TITLE', 'PANELS', 'VERSION'], [[boardName(d.title), d.title, String(d.panels.length), String(d.version)]]));
}

// ---------------------------------------------------------------- alert instances

function alertInstances(ctx: Ctx, c: ObsCliSpec, o: ObservabilitySpec, f: TreeFlags, path: string): CmdResult {
  const format = String(f['output'] ?? 'table');
  if (!['table', 'wide', 'json', 'yaml'].includes(format)) return usageErr(`unknown output format "${format}"`, path);
  const uid = typeof f['datasource'] === 'string' ? String(f['datasource']) : undefined;
  // without --datasource: the server's own (managed) rules, of which this one has none
  if (uid === undefined) return format === 'json' ? ok(['[]']) : format === 'yaml' ? ok(['[]']) : ok(['No alert instances found.']);
  const d = c.datasources.find((x) => x.uid === uid);
  if (!d) return fail([`Error: data source "${uid}" not found`], 1);
  if (d.serves !== 'metrics') return fail([`Error: data source "${uid}" has no alerting rules`], 1);
  if (!serverUp(ctx.s, o, 'metrics')) return fail([`Error: data source "${uid}": Get "localhost:${metricsPort(o)}/api/v1/rules": dial tcp 127.0.0.1:${metricsPort(o)}: connect: connection refused`], 1);
  const state = typeof f['state'] === 'string' ? String(f['state']) : undefined;
  if (state !== undefined && !['firing', 'pending', 'inactive'].includes(state)) return usageErr(`invalid --state "${state}": one of firing, pending, inactive`, path);
  const nameRe = typeof f['name'] === 'string' ? safeRegex(String(f['name'])) : null;
  if (nameRe === 'bad') return usageErr(`invalid --name regex "${String(f['name'])}"`, path);
  const obs = ctx.s.obs!;
  const rows = obs.loaded
    .filter((r) => r.alert !== undefined)
    .map((r) => {
      const a = obs.alerts[r.alert!];
      const st = a?.state === 'pending' || a?.state === 'firing' ? a.state : 'inactive';
      return { name: r.alert!, group: r.group, state: st, since: a?.since ?? null, labels: r.labels };
    })
    .filter((x) => (state === undefined || x.state === state) && (nameRe === null || (nameRe instanceof RegExp && nameRe.test(x.name))) && (typeof f['group'] !== 'string' || x.group === f['group']));
  if (format === 'json' || format === 'yaml') {
    const data = rows.map((x) => ({ alertname: x.name, group: x.group, state: x.state, labels: x.labels }));
    return ok(format === 'json' ? JSON.stringify(data, null, 2).split('\n') : toYaml(data).trimEnd().split('\n'));
  }
  if (rows.length === 0) return ok(['No alert instances found.']);
  const now = obsNow(ctx.s, o);
  return ok(table(['NAME', 'STATE', 'ACTIVE FOR', ...(format === 'wide' ? ['GROUP', 'LABELS'] : [])], rows.map((x) => [x.name, x.state, x.since === null ? '-' : now - x.since <= 0 ? '0s' : relLabel(now - x.since).replace(/^-/, ''), ...(format === 'wide' ? [x.group, braces(x.labels)] : [])])));
}

const safeRegex = (src: string): RegExp | 'bad' => safeRegExp(`^(?:${src})$`) ?? 'bad';

// ---------------------------------------------------------------- config and version

function configView(ctx: Ctx, c: ObsCliSpec, f: TreeFlags, path: string): CmdResult {
  const format = String(f['output'] ?? 'yaml');
  if (!['yaml', 'json'].includes(format)) return usageErr(`unknown output format "${format}"`, path);
  const name = contextName(ctx, c);
  const ds: Record<string, string> = {};
  for (const d of c.datasources) ds[d.type] = d.uid;
  const data = { version: 1, 'current-context': name, contexts: { [name]: { stack: name } }, stacks: { [name]: { __product__: { server: server(c), token: '**REDACTED**' }, datasources: ds } } };
  // the stack's server block carries the product's name as its key; it comes from content
  const text = (format === 'json' ? JSON.stringify(data, null, 2) : toYaml(data).trimEnd()).replace(/__product__/g, c.api_group.split('.')[0]!);
  return ok(text.split('\n'));
}

function version(f: TreeFlags, path: string, prog: string): CmdResult {
  const format = String(f['output'] ?? 'text');
  if (!['text', 'json', 'yaml'].includes(format)) return usageErr(`unknown output format "${format}"`, path);
  const data = { version: prog === 'gcx' ? VERSION : 'v0.1.9', commit: COMMIT, buildDate: '2026-12-07T11:17:36Z', goVersion: 'go1.25.5', os: 'linux', arch: 'amd64' };
  if (format === 'json') return ok(JSON.stringify(data, null, 2).split('\n'));
  if (format === 'yaml') return ok(toYaml(data).trimEnd().split('\n'));
  return ok([`${prog} ${data.version} (commit ${data.commit}, built ${data.buildDate}, ${data.goVersion} ${data.os}/${data.arch})`]);
}

// ---------------------------------------------------------------- the tree

function tree(ctx: Ctx, prog: string, legacy: boolean): TreeNode | null {
  const got = cliOf(ctx);
  if (!got) return null;
  const { o, c } = got;
  const needCtx = (f: TreeFlags, path: string, run: () => CmdResult): CmdResult => {
    if (typeof f['context'] === 'string' && f['context'] !== contextName(ctx, c)) return fail([`Error: context "${String(f['context'])}" not found in the configuration`], 1);
    if (typeof f['config'] === 'string' && !ctx.s.fs[abs(ctx, String(f['config']))]) return fail([`Error: open ${String(f['config'])}: no such file or directory`], 1);
    void path;
    return run();
  };
  const config: TreeNode = {
    name: 'config',
    short: 'Show and switch the contexts the tool connects with',
    children: [
      { name: 'view', short: 'Print the configuration in use', flags: [out(['yaml', 'json'], 'yaml'), { long: 'minify', kind: 'bool', help: 'only what the current context uses' }], run: (f, a, p) => (a.length > 0 ? usageErr(`unknown command "${a[0]}" for "${p}"`, p) : needCtx(f, p, () => configView(ctx, c, f, p))) },
      { name: 'current-context', short: 'Print the name of the current context', flags: [out(['text', 'json', 'yaml'], 'text')], run: (f, _a, p) => needCtx(f, p, () => (f['output'] === 'json' ? ok([JSON.stringify(contextName(ctx, c))]) : ok([contextName(ctx, c)]))) },
      { name: 'list-contexts', short: 'List the contexts in the configuration', flags: [out(['table', 'json', 'yaml'], 'table')], run: (f, _a, p) => needCtx(f, p, () => listOut(f, ['CURRENT', 'NAME', 'SERVER'], [['*', contextName(ctx, c), server(c)]])) },
      {
        name: 'use-context',
        aliases: ['use'],
        args: '[CONTEXT_NAME]',
        short: 'Switch to another context',
        flags: [out(['text', 'json', 'yaml'], 'text')],
        run: (f, a, p) => {
          if (a.length !== 1) return usageErr('a context name is required (there is no terminal picker here)', p);
          if (a[0] !== contextName(ctx, c)) return fail([`Error: context "${a[0]}" not found in the configuration`], 1);
          return needCtx(f, p, () => ok([`Switched to context "${a[0]}".`]));
        },
      },
      { name: 'check', short: 'Check that each context can reach its server', run: (f, _a, p) => needCtx(f, p, () => ok([`Context ${contextName(ctx, c)}: ${server(c)}, token auth`, '  server reachable, version 12.4.0', '  credentials accepted', 'All contexts OK.'])) },
      { name: 'path', short: 'Print where the configuration file is', run: () => ok([`${ctx.s.home}/.config/${prog}/config.yaml`]) },
    ],
  };
  const resources: TreeNode = {
    name: 'resources',
    short: 'Dashboards and other resources as files: get, pull, validate, push',
    children: [
      { name: 'list', short: 'List the kinds of resources the server has', flags: [out(['text', 'wide', 'json', 'yaml'], 'text')], run: (f, _a, p) => needCtx(f, p, () => listOut(f, ['KIND', 'GROUP', 'VERSION'], [['dashboards', dashGroup(c), 'v1'], ['folders', `folder.${c.api_group}`, 'v1']])) },
      { name: 'get', args: '[RESOURCE_SELECTOR]...', short: 'Print resources from the server', flags: [out(['text', 'wide', 'json', 'yaml'], 'text'), ON_ERROR], run: (f, a, p) => needCtx(f, p, () => resourcesGet(ctx, c, o, f, a, p)) },
      { name: 'pull', args: '[RESOURCE_SELECTOR]...', short: 'Write resources from the server to files', flags: [out(['json', 'yaml'], 'json'), { ...PATH_FLAG, kind: 'array', type: 'string', help: 'the folder to write the resources into', def: './resources' }, ON_ERROR], run: (f, a, p) => needCtx(f, p, () => resourcesPull(ctx, c, o, f, a, p)) },
      { name: 'push', args: '[RESOURCE_SELECTOR]...', short: 'Create or update resources on the server from files', flags: [PATH_FLAG, { long: 'dry-run', kind: 'bool', help: 'show what would change, change nothing' }, ON_ERROR], run: (f, a, p) => needCtx(f, p, () => resourcesPush(ctx, c, o, f, a, p, false)) },
      { name: 'validate', args: '[RESOURCE_SELECTOR]...', short: 'Check resource files against the server, change nothing', flags: [PATH_FLAG, out(['text', 'json', 'yaml'], 'text'), ON_ERROR], run: (f, a, p) => needCtx(f, p, () => resourcesPush(ctx, c, o, f, a, p, true)) },
    ],
  };
  const versionNode: TreeNode = { name: 'version', short: 'Print the version', flags: [out(['text', 'json', 'yaml'], 'text')], run: (f, _a, p) => version(f, p, prog) };
  const versionText = (): string[] => version({}, prog, prog).out;
  // the older tool has --version but no version command; gcx has both
  if (legacy) return { name: prog, short: `${prog}: the earlier command-line tool for dashboards as code; gcx is its successor (search and replace ${prog} with gcx)`, children: [config, resources], version: versionText };

  const dsNodes: TreeNode[] = c.datasources.map((d) => {
    const metrics = d.serves === 'metrics';
    return {
      name: d.type,
      short: `Query the ${d.type} data source`,
      children: [
        {
          name: 'query',
          args: '[EXPR]',
          short: metrics ? 'Run a PromQL query: instant by default, over a range with --since or --from' : 'Run a LogQL query over a range (the last hour by default)',
          flags: [DS_FLAG(d.type), ...TIME_FLAGS, ...(metrics ? [{ long: 'time', kind: 'value' as const, help: 'evaluation time of an instant query; not with --from, --to or --since' }] : [{ long: 'limit', kind: 'value' as const, type: 'int', help: 'the most log lines to return (0: the server default)', def: '50' }]), out(metrics ? ['table', 'wide', 'graph', 'json', 'yaml', 'csv'] : ['table', 'wide', 'raw', 'json', 'yaml', 'csv'], 'table')],
          run: (f, a, p) => needCtx(f, p, () => (metrics ? promQuery(ctx, o, c, f, a, p) : logsQuery(ctx, o, c, f, a, p))),
        },
        {
          name: 'labels',
          short: 'List the label names, or the values of one label',
          flags: [DS_FLAG(d.type), { long: 'label', short: 'l', kind: 'value', help: 'the values of this label (leave out for the names)' }, ...(metrics ? [{ long: 'metric', kind: 'value' as const, help: 'only series of this metric' }] : []), out(['table', 'json'], 'table')],
          run: (f, a, p) => needCtx(f, p, () => (a.length > 0 ? usageErr(`unknown command "${a[0]}" for "${p}"`, p) : metrics ? promLabels(ctx, o, c, f, p) : logsLabels(ctx, o, c, f, p))),
        },
      ],
    };
  });
  return {
    name: prog,
    short: `${prog} talks to the dashboards server from the terminal: its data sources, dashboards, alerts and resources as code.`,
    version: versionText,
    children: [
      {
        name: 'alert',
        short: 'Alert rules and the alerts they raise',
        children: [
          {
            name: 'instances',
            short: 'Alert instances: what the rules raise now',
            children: [
              {
                name: 'list',
                short: 'List alert instances (the server-managed rules, or a data source rules with --datasource)',
                flags: [{ long: 'datasource', kind: 'value', help: "a data source's UID: list the alerts of its own rules" }, { long: 'state', kind: 'value', help: 'only firing, pending or inactive', choices: ['firing', 'pending', 'inactive'] }, { long: 'name', kind: 'value', help: 'only rules whose name matches this regex' }, { long: 'group', kind: 'value', help: 'only this rule group' }, { long: 'folder', kind: 'value', help: "only this folder's rules (the data source's rules have none)" }, { long: 'rule', kind: 'value', help: "only this rule's UID" }, out(['table', 'wide', 'json', 'yaml'], 'table')],
                run: (f, _a, p) => needCtx(f, p, () => alertInstances(ctx, c, o, f, p)),
              },
            ],
          },
          { name: 'rules', short: 'The server-managed alert rules', children: [{ name: 'list', short: 'List the server-managed alert rules', flags: [out(['table', 'wide', 'json', 'yaml'], 'table'), { long: 'state', kind: 'value', help: 'only firing, pending or inactive', choices: ['firing', 'pending', 'inactive'] }], run: (f, _a, p) => needCtx(f, p, () => listOut(f, ['UID', 'TITLE', 'STATE'], [], 'No alert rules found. (The rules of this machine live in its metrics server: gcx alert instances list --datasource <uid>.)')) }] },
        ],
      },
      config,
      {
        name: 'dashboards',
        short: 'List and read dashboards',
        children: [
          { name: 'list', aliases: ['ls'], short: 'List the dashboards', flags: [out(['table', 'wide', 'json', 'yaml'], 'table'), { long: 'limit', kind: 'value', type: 'int', help: 'the most to list', def: '50' }], run: (f, _a, p) => needCtx(f, p, () => { const d = dashboardOf(ctx.s, o); const lim = Number(f['limit'] ?? 50); if (!/^[0-9]+$/.test(String(f['limit'] ?? 50))) return usageErr(`invalid argument "${String(f['limit'])}" for "--limit" flag`, p); return listOut(f, ['NAME', 'TITLE', 'PANELS'], d && lim !== -1 ? [[boardName(d.title), d.title, String(d.panels.length)]] : [], 'No dashboards found.'); }) },
          { name: 'get', args: '<name>', short: 'Print one dashboard: -o yaml shows its panels and their queries', flags: [out(['table', 'wide', 'json', 'yaml'], 'table')], run: (f, a, p) => needCtx(f, p, () => dashboardsGet(ctx, c, o, f, a, p)) },
        ],
      },
      {
        name: 'datasources',
        short: 'The data sources and their queries',
        children: [
          { name: 'list', short: 'List the data sources', flags: [{ long: 'type', short: 't', kind: 'value', help: 'only this type' }, { long: 'name', kind: 'value', help: 'only names containing this' }, out(['table', 'json', 'yaml'], 'table')], run: (f, _a, p) => needCtx(f, p, () => listOut(f, ['UID', 'NAME', 'TYPE', 'URL'], c.datasources.filter((d) => (typeof f['type'] !== 'string' || d.type === f['type']) && (typeof f['name'] !== 'string' || d.name.toLowerCase().includes(String(f['name']).toLowerCase()))).map((d) => [d.uid, d.name, d.type, `localhost:${d.serves === 'metrics' ? metricsPort(o) : logsPort(o)}`]))) },
          {
            name: 'get',
            args: 'UID',
            short: 'Print one data source (-o yaml or json: as a manifest)',
            flags: [out(['text', 'json', 'yaml'], 'text')],
            run: (f, a, p) =>
              needCtx(f, p, () => {
                if (a.length !== 1) return usageErr(`accepts 1 arg(s), received ${a.length}`, p);
                const d = c.datasources.find((x) => x.uid === a[0]);
                if (!d) return fail([`Error: data source "${a[0]}" not found`], 1);
                const url = `localhost:${d.serves === 'metrics' ? metricsPort(o) : logsPort(o)}`;
                const data = { uid: d.uid, name: d.name, type: d.type, url, access: 'proxy' };
                if (f['output'] === 'json') return ok(JSON.stringify(data, null, 2).split('\n'));
                if (f['output'] === 'yaml') return ok(toYaml(data).trimEnd().split('\n'));
                return ok([`UID:    ${d.uid}`, `Name:   ${d.name}`, `Type:   ${d.type}`, `URL:    ${url}`, 'Access: proxy']);
              }),
          },
          ...dsNodes,
        ],
      },
      { name: 'resources', short: resources.short, children: resources.children },
      versionNode,
    ],
  };
}

const runAs =
  (legacy: boolean): ((prog: string) => Command) =>
  (prog) =>
  (ctx, args) => {
    const t = tree(ctx, prog, legacy);
    if (!t) return fail([`${prog}: command not found`], 127);
    return runTree(t, args, GLOBALS);
  };

/** gcx, where the scenario has a dashboards server (observability.cli). */
export const gcx: Command = runAs(false)('gcx');
/** The tool gcx replaced, under the name content gives it (cli.legacy); the session calls it. */
export const legacyCli = (name: string): Command => runAs(true)(name);

export const GCX_COMMANDS: Record<string, Command> = { gcx };
