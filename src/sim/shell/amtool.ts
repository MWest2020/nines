// amtool, the alert manager's command-line tool (scenario `observability.alertmanager`): the alerts the
// metrics server's loaded rules fire (alert query), silences (silence add, query, expire) and a config
// file check (check-config). The alert manager is simulated next to the metrics server: it holds the
// firing alerts of src/sim/obs/clock.ts, and its silences live in SimState.obs.silences. Commands and
// flags follow the real tool; the help is in our own words. Nothing here reaches a network.

import { parse as parseYaml } from 'yaml';
import type { ObservabilitySpec } from '../../content/types';
import { own } from '../../rules/own';
import type { SimState } from '../state';
import { formatTime } from '../time';
import { obsEpoch, obsNow } from '../obs/clock';
import type { Silence } from '../obs/init';
import { parseDuration } from '../obs/promql';
import { rfc3339Seconds } from './observe';
import { safeRegExp } from '../regex';
import { abs, type CmdResult, type Command, type Ctx, fail, ok, USAGE } from './util';

USAGE['amtool'] = "amtool [--alertmanager.url=URL] alert [query] [-s] [-i] [matchers...] | silence add -c '<comment>' [-d 1h] <matchers...> | silence [query] [-q] [--expired] | silence expire <id...> | check-config <file> | config routes";

const DEFAULT_PORT = 9093;
const CONFIG_FILES = (home: string): string[] => [`${home}/.config/amtool/config.yml`, '/etc/amtool/config.yml'];

/** kingpin's flag shapes: long names (some with a short letter), bool or value. */
interface KFlag {
  long: string;
  short?: string;
  value?: boolean;
  help: string;
}
const GLOBAL: KFlag[] = [
  { long: 'help', short: 'h', help: 'Show help, also for a command (amtool <command> --help).' },
  { long: 'version', help: "Show the tool's version." },
  { long: 'verbose', short: 'v', help: 'Say more about what it does.' },
  { long: 'alertmanager.url', value: true, help: 'The alert manager to talk to.' },
  { long: 'output', short: 'o', value: true, help: 'How to print: simple, extended or json.' },
  { long: 'timeout', value: true, help: 'How long a command may take.' },
  { long: 'version-check', help: "Check the alert manager's version (--no-version-check to skip)." },
];
const SUB: Record<string, KFlag[]> = {
  'alert query': [
    { long: 'silenced', short: 's', help: 'Show silenced alerts too.' },
    { long: 'inhibited', short: 'i', help: 'Show inhibited alerts too.' },
    { long: 'active', short: 'a', help: 'Show active alerts.' },
    { long: 'unprocessed', short: 'u', help: 'Show unprocessed alerts.' },
    { long: 'receiver', short: 'r', value: true, help: 'Only alerts for this receiver (a regex).' },
  ],
  'silence add': [
    { long: 'author', short: 'a', value: true, help: 'Who creates it (default: your user name).' },
    { long: 'require-comment', help: 'Refuse a silence without a comment (on by default).' },
    { long: 'duration', short: 'd', value: true, help: 'How long it lasts (default 1h).' },
    { long: 'start', value: true, help: 'When it starts, RFC 3339.' },
    { long: 'end', value: true, help: 'When it ends, RFC 3339 (instead of --duration).' },
    { long: 'comment', short: 'c', value: true, help: 'Why: the people on call read this.' },
  ],
  'silence query': [
    { long: 'expired', help: 'Show expired silences instead of active ones.' },
    { long: 'quiet', short: 'q', help: 'Print the IDs only.' },
    { long: 'within', value: true, help: 'With --expired: those that ended within this long.' },
  ],
  'silence expire': [],
  'check-config': [],
  'config routes': [{ long: 'config.file', value: true, help: 'Read the routing tree from this file instead of the running alert manager.' }],
};

const err = (msg: string): CmdResult => fail([`amtool: error: ${msg}`], 1);

/** Parse flags the kingpin way: --flag, --flag=value, --flag value, -x, -xvalue, --no-<bool>. */
function parseK(args: string[], defs: KFlag[]): { f: Record<string, string | boolean>; rest: string[] } | CmdResult {
  const f: Record<string, string | boolean> = {};
  const rest: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i]!;
    if (a === '--') {
      rest.push(...args.slice(i + 1));
      break;
    }
    if (a.startsWith('--')) {
      const eq = a.indexOf('=');
      let name = eq < 0 ? a.slice(2) : a.slice(2, eq);
      let neg = false;
      let d = defs.find((x) => x.long === name);
      if (!d && name.startsWith('no-')) {
        d = defs.find((x) => x.long === name.slice(3) && !x.value);
        neg = d !== undefined;
      }
      if (!d) return err(`unknown long flag '--${name}'`);
      if (!d.value) {
        f[d.long] = !neg;
        continue;
      }
      const v = eq >= 0 ? a.slice(eq + 1) : args[++i];
      if (v === undefined) return err(`expected argument for flag '--${d.long}'`);
      f[d.long] = v;
      continue;
    }
    if (a.startsWith('-') && a.length > 1 && !/^-[0-9]/.test(a)) {
      const d = defs.find((x) => x.short === a[1]);
      if (!d) return err(`unknown short flag '-${a[1]}'`);
      if (!d.value) {
        // stacked short booleans (-as, -si), as kingpin reads them
        for (const c of a.slice(1)) {
          const b = defs.find((x) => x.short === c);
          if (!b) return err(`unknown short flag '-${c}'`);
          if (b.value) return err(`expected argument for flag '-${c}'`);
          f[b.long] = true;
        }
        continue;
      }
      const v = a.length > 2 ? a.slice(2) : args[++i];
      if (v === undefined) return err(`expected argument for flag '-${d.short}'`);
      f[d.long] = v;
      continue;
    }
    rest.push(a);
  }
  return { f, rest };
}

const COMMANDS_HELP: [string, string][] = [
  ['help [<command>...]', 'Show help.'],
  ['alert query [<flags>] [<matcher-groups>...]', 'List the alerts the alert manager holds; silenced ones only with -s.'],
  ['silence add [<flags>] [<matcher-groups>...]', 'Silence alerts that match, for a while, with a comment. Prints the silence ID.'],
  ['silence query [<flags>] [<matcher-groups>...]', 'List the silences.'],
  ['silence expire [<silence-ids>...]', 'End silences now.'],
  ['check-config <check-files>...', "Check an alert manager configuration file."],
  ['config routes', 'Show the routing tree of the configuration.'],
];

function help(path: string): string[] {
  const flagsOf = (list: KFlag[]) => {
    const left = (d: KFlag) => `${d.short ? `-${d.short}, ` : '    '}--${d.long}${d.value ? '=VALUE' : ''}`;
    const w = Math.max(...list.map((d) => left(d).length)) + 2;
    return list.map((d) => `  ${left(d).padEnd(w)}${d.help}`);
  };
  const own2 = own(SUB, path);
  const out = [`usage: amtool [<flags>] ${path === '' ? '<command> [<args> ...]' : `${path} [<flags>] [<args> ...]`}`, '', path === '' ? "Talk to the alert manager: its alerts, its silences and its configuration." : COMMANDS_HELP.find(([c]) => c.startsWith(path))?.[1] ?? '', '', 'Flags:', ...flagsOf(GLOBAL), ...(own2 && own2.length > 0 ? ['', 'Command flags:', ...flagsOf(own2)] : [])];
  if (path === '') out.push('', 'Commands:', ...COMMANDS_HELP.flatMap(([c, h]) => [`  ${c}`, `    ${h}`, '']));
  return out;
}

/** A matcher as amtool takes it: name=value, name!=value, name=~regex, name!~regex, quotes allowed; a bare word is an alertname. */
export function parseMatchers(words: string[]): [string, string, string][] | string {
  const out: [string, string, string][] = [];
  const joined = words.join(' ').trim();
  const inner = /^\{(.*)\}$/.exec(joined)?.[1];
  const parts = inner !== undefined ? inner.split(',').map((x) => x.trim()).filter((x) => x !== '') : words;
  parts.forEach((w, i) => {
    const m = /^([a-zA-Z_][a-zA-Z0-9_]*)\s*(=~|!~|!=|=)\s*(.*)$/.exec(w);
    if (!m) {
      if (i === 0 && /^[a-zA-Z_:][a-zA-Z0-9_:]*$/.test(w)) out.push(['alertname', '=', w]);
      else out.push(['', '', w]);
      return;
    }
    out.push([m[1]!, m[2]!, m[3]!.replace(/^"(.*)"$/, '$1').replace(/^'(.*)'$/, '$1')]);
  });
  const bad = out.find((x) => x[0] === '');
  if (bad) return `bad matcher format: ${bad[2]}`;
  for (const [, op, v] of out) if ((op === '=~' || op === '!~') && safeRegExp(`^(?:${v})$`) === null) return `invalid regular expression in matcher: ${v}`;
  return out;
}

const matchOne = ([name, op, v]: [string, string, string], labels: Record<string, string>): boolean => {
  const have = labels[name] ?? '';
  switch (op) {
    case '=':
      return have === v;
    case '!=':
      return have !== v;
    case '=~':
      return safeRegExp(`^(?:${v})$`)?.test(have) ?? false;
    default:
      return !(safeRegExp(`^(?:${v})$`)?.test(have) ?? false);
  }
};
const matchAll = (ms: [string, string, string][], labels: Record<string, string>): boolean => ms.every((m) => matchOne(m, labels));

interface AmAlert {
  labels: Record<string, string>;
  annotations: Record<string, string>;
  startsAt: number;
  silencedBy: string[];
}

/** The alerts the alert manager holds now: the firing alerts of the loaded rules, with their silences. */
export function amAlerts(s: SimState, o: ObservabilitySpec): AmAlert[] {
  const obs = s.obs;
  if (!obs) return [];
  const now = obsNow(s, o);
  const out: AmAlert[] = [];
  for (const [name, a] of Object.entries(obs.alerts)) {
    if (a.state !== 'firing') continue;
    const rule = obs.loaded.find((r) => r.alert === name);
    const labels = { alertname: name, ...(rule?.labels ?? {}) };
    const silencedBy = (obs.silences ?? []).filter((x) => x.start <= now && now < x.end && matchAll(x.matchers, labels)).map((x) => x.id);
    out.push({ labels, annotations: rule?.annotations ?? {}, startsAt: a.fired ?? a.since ?? now, silencedBy });
  }
  return out.sort((x, y) => (x.labels['alertname']! < y.labels['alertname']! ? -1 : 1));
}

const stamp = (s: SimState, t: number): string => `${formatTime(s.clock, (obsEpoch(s) + t) * 1000, '!%Y-%m-%d %H:%M:%S')} UTC`;
const fmtMatchers = (ms: [string, string, string][]): string => ms.map(([n, op, v]) => `${n}${op}${JSON.stringify(v)}`).join(' ');

function columns(head: string[], rows: string[][]): string[] {
  const w = head.map((h, i) => Math.max(h.length, ...rows.map((r) => (r[i] ?? '').length)));
  const line = (r: string[]) => r.map((c, i) => c.padEnd(w[i]!)).join('  ').trimEnd();
  return [line(head), ...rows.map(line)];
}

/** A silence ID: UUID-shaped, the same for the same silence in the same game. */
function silenceId(seed: string): string {
  let h = 0x811c9dc5;
  const hex: string[] = [];
  for (let round = 0; round < 4; round++) {
    for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 0x01000193) >>> 0;
    h = Math.imul(h ^ round, 0x01000193) >>> 0;
    hex.push(h.toString(16).padStart(8, '0'));
  }
  const x = hex.join('');
  return `${x.slice(0, 8)}-${x.slice(8, 12)}-4${x.slice(13, 16)}-a${x.slice(17, 20)}-${x.slice(20, 32)}`;
}

/** Read amtool's config file(s): alertmanager.url, author, comment_required, output. */
function config(ctx: Ctx): Record<string, unknown> {
  for (const p of CONFIG_FILES(ctx.s.home)) {
    const n = ctx.s.fs[p];
    if (n?.type !== 'file') continue;
    try {
      const d: unknown = parseYaml(n.content ?? '');
      if (d && typeof d === 'object' && !Array.isArray(d)) return d as Record<string, unknown>;
    } catch {
      return {};
    }
  }
  return {};
}

const amtool: Command = (ctx, args) => {
  const o = ctx.spec.observability;
  if (!o?.alertmanager || !ctx.s.obs) return fail(['amtool: command not found'], 127);
  // the command path: the words that name it, before its own flags and arguments
  // the words before the command's own flags: skip global flags (and a global flag's value)
  const words: string[] = [];
  for (let i = 0; i < args.length && words.length < 2; i++) {
    const a = args[i]!;
    if (a.startsWith('-')) {
      const g = GLOBAL.find((d) => (a.startsWith('--') ? d.long === a.slice(2) : d.short === a.slice(1)));
      if (g?.value && !a.includes('=')) i++;
      continue;
    }
    words.push(a);
  }
  let path = '';
  const first = words[0];
  if (first === 'alert' || first === 'alerts') path = 'alert query';
  else if (first === 'silence' || first === 'silences') path = ['add', 'query', 'expire', 'import', 'update'].includes(words[1] ?? '') ? `silence ${words[1]}` : 'silence query';
  else if (first === 'check-config') path = 'check-config';
  else if (first === 'config') {
    // amtool config (show) and config routes test are real commands this terminal does not simulate
    if (words[1] !== 'routes') return fail([ctx.t('sh.obs_not_simulated', { what: `amtool config ${words[1] ?? 'show'}` })], 1);
    path = 'config routes';
  }
  else if (first === 'help') return ok(help(words.slice(1).join(' ').replace(/^alert$/, 'alert query').replace(/^silence$/, 'silence query')));
  else if (first !== undefined) {
    const r0 = parseK(args, GLOBAL);
    if ('exit' in r0) return r0;
    return err(`expected command but got "${first}"`);
  }
  const defs = [...GLOBAL, ...(own(SUB, path) ?? [])];
  const r = parseK(args, defs);
  if ('exit' in r) return r;
  const { f } = r;
  // drop the words that named the command (the first non-flag words, which parseK keeps in order)
  const rest = [...r.rest];
  const drop = path.startsWith('alert') ? (rest[1] === 'query' ? 2 : 1) : path.startsWith('silence') ? (['add', 'query', 'expire', 'import', 'update'].includes(rest[1] ?? '') ? 2 : 1) : path === 'config routes' ? (rest[1] === 'routes' ? 2 : 1) : 1;
  rest.splice(0, drop);
  if (f['help'] === true) return ok(help(path));
  if (path === 'config routes' && rest[0] !== undefined && rest[0] !== 'show') return fail([ctx.t('sh.obs_not_simulated', { what: `amtool config routes ${rest[0]}` })], 1);
  if (f['version'] === true) return ok(['amtool, version 0.35.1 (branch: HEAD, revision: 8f2c1a6e)', '  go version:       go1.25.5', '  platform:         linux/amd64']);
  if (path === '') return ok(help(''));
  const cfg = config(ctx);
  if (path === 'check-config') return checkConfig(ctx, rest);
  // config routes --config.file: the routing tree of a file, without asking the alert manager
  if (path === 'config routes' && typeof f['config.file'] === 'string') return routes(ctx, abs(ctx, f['config.file']), f['config.file']);
  if (path === 'silence import' || path === 'silence update') return fail([ctx.t('sh.obs_not_simulated', { what: `amtool ${path}` })], 1);
  // every other command talks to the alert manager
  const url = typeof f['alertmanager.url'] === 'string' ? f['alertmanager.url'] : typeof cfg['alertmanager.url'] === 'string' ? cfg['alertmanager.url'] : undefined;
  if (url === undefined) return fail(['amtool: error: required flag --alertmanager.url not provided'], 1);
  // with or without a scheme: this game's content writes no URL with one (tests/guards.test.ts)
  const m = /^(?:(https?):\/\/)?([^/:]+|\[[^\]]+\])(?::(\d+))?\/?$/.exec(url);
  if (!m) return err(`parse "${url}": invalid URL`);
  const host = m[2]!;
  const port = Number(m[3] ?? (m[1] === 'https' ? 443 : 80));
  const want = o.alertmanager.port ?? DEFAULT_PORT;
  const api = path.startsWith('alert') ? '/api/v2/alerts' : path === 'config routes' ? '/api/v2/status' : '/api/v2/silences';
  if (!['localhost', '127.0.0.1', '::1', '[::1]', ctx.s.host].includes(host)) return err(`Get "${url.replace(/\/$/, '')}${api}": dial tcp: lookup ${host}: no such host`);
  const unit = o.alertmanager.service;
  const up = unit === undefined || own(ctx.s.services, unit) === undefined || own(ctx.s.services, unit)!.state === 'active';
  if (port !== want || !up) return err(`Get "${url.replace(/\/$/, '')}${api}": dial tcp 127.0.0.1:${port}: connect: connection refused`);
  const format = String(f['output'] ?? cfg['output'] ?? 'simple');
  if (!['simple', 'extended', 'json'].includes(format)) return err(`enum value must be one of simple,extended,json, got '${format}'`);
  const obs = ctx.s.obs;
  const now = obsNow(ctx.s, o);

  if (path === 'alert query') {
    const ms = parseMatchers(rest);
    if (typeof ms === 'string') return err(ms);
    // as amtool decides: with none of -a -s -i -u, the active alerts; -s alone: the silenced ones only
    const anyState = ['active', 'silenced', 'inhibited', 'unprocessed'].some((k) => f[k] === true);
    const showActive = anyState ? f['active'] === true : true;
    const showSilenced = f['silenced'] === true;
    let receiverRe: RegExp | null = null;
    if (typeof f['receiver'] === 'string') {
      receiverRe = safeRegExp(`^(?:${f['receiver']})$`);
      if (!receiverRe) return err(`invalid regular expression in --receiver: ${f['receiver']}`);
    }
    const tree = receiverRe ? checkAm(amFile(ctx)) : null;
    const alerts = amAlerts(ctx.s, o).filter((a) => matchAll(ms, a.labels) && (a.silencedBy.length === 0 ? showActive : showSilenced) && (!receiverRe || (tree !== null && typeof tree !== 'string' && receiverRe.test(receiverOf(tree, a.labels)))));
    if (format === 'json') return ok([JSON.stringify(alerts.map((a) => ({ labels: a.labels, annotations: a.annotations, startsAt: stamp(ctx.s, a.startsAt), status: { state: a.silencedBy.length > 0 ? 'suppressed' : 'active', silencedBy: a.silencedBy, inhibitedBy: [] } })))]);
    if (format === 'extended') return ok(columns(['Labels', 'Annotations', 'Starts At', 'Ends At', 'Generator URL', 'State'], alerts.map((a) => [Object.entries(a.labels).map(([k, v]) => `${k}="${v}"`).join(' '), Object.entries(a.annotations).map(([k, v]) => `${k}="${v}"`).join(' '), stamp(ctx.s, a.startsAt), stamp(ctx.s, now + 240), `${ctx.s.host}:9090/graph`, a.silencedBy.length > 0 ? 'suppressed' : 'active'])));
    return ok(columns(['Alertname', 'Starts At', 'Summary', 'State'], alerts.map((a) => [a.labels['alertname']!, stamp(ctx.s, a.startsAt), a.annotations['summary'] ?? '', a.silencedBy.length > 0 ? 'suppressed' : 'active'])));
  }

  const silences = (obs.silences ??= []);
  if (path === 'silence add') {
    const ms = parseMatchers(rest);
    if (typeof ms === 'string') return err(ms);
    if (ms.length === 0) return err('no matchers specified');
    const requireComment = f['require-comment'] !== undefined ? f['require-comment'] === true : cfg['comment_required'] !== false && cfg['require-comment'] !== false;
    const comment = typeof f['comment'] === 'string' ? f['comment'] : '';
    let start = now;
    if (typeof f['start'] === 'string') {
      const u = rfc3339Seconds(f['start']);
      if (u === null) return err(`parsing time "${f['start']}" as "2006-01-02T15:04:05Z07:00": cannot parse`);
      start = u - obsEpoch(ctx.s);
    }
    let end: number;
    if (typeof f['end'] === 'string') {
      const u = rfc3339Seconds(f['end']);
      if (u === null) return err(`parsing time "${f['end']}" as "2006-01-02T15:04:05Z07:00": cannot parse`);
      end = u - obsEpoch(ctx.s);
    } else {
      const d = parseDuration(String(f['duration'] ?? '1h'));
      if (d === null) return err(`not a valid duration string: "${String(f['duration'])}"`);
      if (d <= 0) return err('silence duration must be greater than 0');
      end = start + d;
    }
    if (start >= end) return err('silence cannot start after it ends');
    if (requireComment && comment.trim() === '') return err('comment required by config');
    const author = typeof f['author'] === 'string' ? f['author'] : typeof cfg['author'] === 'string' ? cfg['author'] : ctx.s.user;
    const id = silenceId(`${ctx.s.host}${silences.length}${fmtMatchers(ms)}${now}`);
    const sil: Silence = { id, matchers: ms, comment, author, start, end };
    silences.push(sil);
    if (silences.length > 50) silences.splice(0, silences.length - 50);
    return ok([id]);
  }
  if (path === 'silence query') {
    const ms = parseMatchers(rest);
    if (typeof ms === 'string') return err(ms);
    const expired = f['expired'] === true;
    let within = Infinity;
    if (typeof f['within'] === 'string') {
      const w = parseDuration(f['within']);
      if (w === null) return err(`time: invalid duration "${f['within']}"`);
      within = w;
    }
    // a query matcher picks a silence that has a matcher on that label whose value it matches
    const list = silences.filter((x) => (expired ? x.end <= now && now - x.end <= within : x.end > now) && ms.every((q) => x.matchers.some((y) => y[0] === q[0] && matchOne(q, { [q[0]]: y[2] }))));
    if (f['quiet'] === true) return ok(list.map((x) => x.id));
    if (format === 'json') return ok([JSON.stringify(list.map((x) => ({ id: x.id, matchers: x.matchers.map(([n, op, v]) => ({ name: n, value: v, isRegex: op.includes('~'), isEqual: !op.startsWith('!') })), startsAt: stamp(ctx.s, x.start), endsAt: stamp(ctx.s, x.end), createdBy: x.author, comment: x.comment, status: { state: x.end <= now ? 'expired' : x.start > now ? 'pending' : 'active' } })))]);
    return ok(columns(['ID', 'Matchers', 'Ends At', 'Created By', 'Comment'], list.map((x) => [x.id, fmtMatchers(x.matchers), stamp(ctx.s, x.end), x.author, x.comment])));
  }
  if (path === 'silence expire') {
    if (rest.length === 0) return err('no silence IDs specified');
    for (const id of rest) {
      const x = silences.find((y) => y.id === id);
      if (!x) return err(`[DELETE /silence/{silenceID}][404] deleteSilenceNotFound`);
      if (x.end > now) x.end = now;
    }
    return ok([]);
  }
  // config routes: the running alert manager's routing tree (it was started with this file)
  return routes(ctx, AM_FILE, AM_FILE);
};

const AM_FILE = '/etc/alertmanager/alertmanager.yml';
const amFile = (ctx: Ctx, p = AM_FILE): string => (ctx.s.fs[p]?.type === 'file' ? ((ctx.s.fs[p] as { content?: string }).content ?? '') : '');

/** The receiver an alert goes to: the first child route whose matchers all match, else the root's. */
function receiverOf(c: Exclude<ReturnType<typeof checkAm>, string>, labels: Record<string, string>): string {
  return c.routes.find((r) => matchAll(r.matchers, labels))?.receiver ?? c.receiver;
}

function routes(ctx: Ctx, path: string, shown: string): CmdResult {
  if (ctx.s.fs[path]?.type !== 'file') return err(`open ${shown}: no such file or directory`);
  const c = checkAm(amFile(ctx, path));
  if (typeof c === 'string') return err(c);
  return ok(['Routing tree:', `└── default-route  receiver: ${c.receiver}`, ...c.routes.map((r, i) => `    ${i === c.routes.length - 1 ? '└──' : '├──'} {${fmtMatchers(r.matchers).replace(/ /g, ',')}}  receiver: ${r.receiver}`)]);
}

/** An alert manager config, checked enough for check-config: its route, receivers and the receivers routes use. */
function checkAm(text: string): { receiver: string; receivers: string[]; routes: { matchers: [string, string, string][]; receiver: string }[]; inhibit: number; templates: number; global: boolean } | string {
  let d: unknown;
  try {
    d = parseYaml(text);
  } catch (e) {
    return `yaml: ${(e as Error).message.split('\n')[0]}`;
  }
  if (!d || typeof d !== 'object' || Array.isArray(d)) return 'no route provided in config';
  const c = d as Record<string, unknown>;
  const route = c['route'] as Record<string, unknown> | undefined;
  if (!route || typeof route !== 'object') return 'no routes provided';
  const receivers = Array.isArray(c['receivers']) ? (c['receivers'] as Record<string, unknown>[]).map((r) => String(r?.['name'] ?? '')) : [];
  if (receivers.some((r) => r === '')) return 'missing name in receiver';
  const root = typeof route['receiver'] === 'string' ? route['receiver'] : '';
  if (root === '') return 'root route must specify a default receiver';
  const routes: { matchers: [string, string, string][]; receiver: string }[] = [];
  for (const item of Array.isArray(route['routes']) ? (route['routes'] as unknown[]) : []) {
    if (typeof item !== 'object' || item === null || Array.isArray(item)) return 'invalid route: a child route must be a map';
    const r = item as Record<string, unknown>;
    const ms = parseMatchers(Array.isArray(r['matchers']) ? (r['matchers'] as unknown[]).map(String) : []);
    if (typeof ms === 'string') return ms;
    routes.push({ matchers: ms, receiver: typeof r['receiver'] === 'string' ? r['receiver'] : root });
  }
  for (const name of [root, ...routes.map((r) => r.receiver)]) if (!receivers.includes(name)) return `undefined receiver "${name}" used in route`;
  return { receiver: root, receivers, routes, inhibit: Array.isArray(c['inhibit_rules']) ? c['inhibit_rules'].length : 0, templates: Array.isArray(c['templates']) ? c['templates'].length : 0, global: c['global'] !== undefined };
}

function checkConfig(ctx: Ctx, files: string[]): CmdResult {
  if (files.length === 0) return err("required argument 'check-files' not provided");
  const out: string[] = [];
  let bad = false;
  for (const f of files) {
    const n = ctx.s.fs[abs(ctx, f)];
    out.push(`Checking '${f}'`);
    if (n?.type !== 'file') {
      out.push(`  FAILED: open ${f}: ${n ? 'is a directory' : 'no such file or directory'}`, '');
      bad = true;
      continue;
    }
    const c = checkAm(n.content ?? '');
    if (typeof c === 'string') {
      out.push(`  FAILED: ${c}`, '');
      bad = true;
      continue;
    }
    out.push('  SUCCESS', 'Found:', ...(c.global ? [' - global config'] : []), ' - route', ` - ${c.inhibit} inhibit rules`, ` - ${c.receivers.length} receivers`, ` - ${c.templates} templates`, '');
  }
  return bad ? fail(out, 1) : ok(out);
}

export const AMTOOL_COMMANDS: Record<string, Command> = { amtool };
