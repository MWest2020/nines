// Commands that packages bring (content/packages.yaml) and the small network view every machine
// has: tree, jq, curl and wget (this machine only: there is no network), htop (one frame),
// netstat, ifconfig and route (net-tools), ip and ss (iproute2), ncdu (one sorted listing), rg,
// neofetch, cowsay and sl. sudo and su are handled by the session (they wrap another command); the
// entries here only exist so which, help and Tab know them.
//
// No network, ever: a URL that is not this machine answers like a host that does not resolve.

import { safeRegExp } from '../regex';
import { has, own } from '../../rules/own';
import { KERNEL, pidOf } from '../base';
import { basename, join } from '../path';
import { formatHuman } from '../size';
import { isDir, listDir, sizeOf, subtree } from '../vfs';
import { processes } from './procs';
import { asText, writeText } from './files';
import { obsHttp, obsListeners, obsServerAt } from './observe';
import { abs, type Command, type Ctx, fail, fileLines, flags, isResult, ok, timeOf, USAGE } from './util';
import { CERT_QUEST } from '../../core/flags';
import { CA_INTERMEDIATE, clientProblem, resolvesHere, servesHttps } from '../tls';

// ------------------------------------------------------------------ tree

const tree: Command = (ctx, args) => {
  const r = flags(ctx, 'tree', args, { bool: 'adfF', value: 'L' });
  if (isResult(r)) return r;
  const depth = r.f['L'] !== undefined ? Number(r.f['L']) : Infinity;
  if (!(depth >= 1)) return fail(['tree: Invalid level, must be greater than 0.']);
  const roots = r.rest.length > 0 ? r.rest : ['.'];
  const out: string[] = [];
  let dirs = 0;
  let files = 0;
  const walk = (dir: string, prefix: string, level: number) => {
    const names = listDir(ctx.s, dir).filter((n) => r.f['a'] || !n.startsWith('.'));
    const shown = r.f['d'] ? names.filter((n) => isDir(ctx.s, join(dir, n))) : names;
    shown.forEach((n, i) => {
      const p = join(dir, n);
      const lastOne = i === shown.length - 1;
      const d = isDir(ctx.s, p);
      out.push(`${prefix}${lastOne ? '└── ' : '├── '}${r.f['f'] ? p : n}${d && r.f['F'] ? '/' : ''}`);
      if (d) {
        dirs++;
        if (level < depth) walk(p, prefix + (lastOne ? '    ' : '│   '), level + 1);
      } else files++;
    });
  };
  for (const a of roots) {
    const p = abs(ctx, a);
    if (!isDir(ctx.s, p)) {
      out.push(`${a}  [error opening dir]`);
      continue;
    }
    out.push(a);
    walk(p, '', 1);
  }
  out.push('', `${dirs} director${dirs === 1 ? 'y' : 'ies'}${r.f['d'] ? '' : `, ${files} file${files === 1 ? '' : 's'}`}`);
  return ok(out);
};

// ------------------------------------------------------------------ jq

type Json = null | boolean | number | string | Json[] | { [k: string]: Json };

/** A jq filter: a pipe of steps. The subset: . .a .a.b .["a"] .[0] .[] keys length type, and |. */
function jqApply(filter: string, input: Json): Json[] | string {
  const stages = filter.split('|').map((x) => x.trim());
  let values: Json[] = [input];
  for (const stage of stages) {
    if (stage === '' || stage === '.') continue;
    const next: Json[] = [];
    for (const v of values) {
      if (stage === 'keys') {
        if (v === null || typeof v !== 'object') return `jq: error (at <stdin>:0): ${jqType(v)} (${short(v)}) has no keys`;
        next.push(Array.isArray(v) ? v.map((_, i) => i) : Object.keys(v).sort());
        continue;
      }
      if (stage === 'length') {
        next.push(v === null ? 0 : typeof v === 'string' ? [...v].length : Array.isArray(v) ? v.length : typeof v === 'object' ? Object.keys(v).length : Math.abs(v as number));
        continue;
      }
      if (stage === 'type') {
        next.push(jqType(v));
        continue;
      }
      if (!stage.startsWith('.')) return `jq: error: ${stage}/0 is not defined at <top-level>, line 1:`;
      // .a.b["c"][0][]
      const path = /\.([A-Za-z_][A-Za-z0-9_]*)|\[(\d+)\]|\["([^"]*)"\]|\[\]|\./gy;
      let cur: Json[] = [v];
      let m: RegExpExecArray | null;
      let pos = 0;
      while (pos < stage.length && (m = path.exec(stage)) !== null) {
        pos = path.lastIndex;
        const key = m[1] ?? m[3];
        const idx = m[2];
        const all = m[0] === '[]';
        if (m[0] === '.') continue;
        const after: Json[] = [];
        for (const c of cur) {
          if (all) {
            if (c === null || typeof c !== 'object') return `jq: error (at <stdin>:0): Cannot iterate over ${jqType(c)}${c === null ? '' : ` (${short(c)})`}`;
            after.push(...(Array.isArray(c) ? c : Object.values(c)));
          } else if (key !== undefined) {
            if (c === null) after.push(null);
            else if (typeof c !== 'object' || Array.isArray(c)) return `jq: error (at <stdin>:0): Cannot index ${jqType(c)} with "${key}"`;
            else after.push(has(c, key) ? c[key]! : null);
          } else if (idx !== undefined) {
            if (c === null) after.push(null);
            else if (!Array.isArray(c)) return `jq: error (at <stdin>:0): Cannot index ${jqType(c)} with number`;
            else after.push(c[Number(idx)] ?? null);
          }
        }
        cur = after;
      }
      if (pos !== stage.length) return `jq: error: syntax error, unexpected INVALID_CHARACTER (Unix shell quoting issues?) at <top-level>, line 1:\n${filter}`;
      next.push(...cur);
    }
    values = next;
  }
  return values;
}

const jqType = (v: Json): string => (v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v);
const short = (v: Json): string => JSON.stringify(v).slice(0, 11) + (JSON.stringify(v).length > 11 ? '...' : '');

const jq: Command = (ctx, args, stdin) => {
  const r = flags(ctx, 'jq', args, { bool: 'rcSe', long: { 'raw-output': 'bool', 'compact-output': 'bool', 'sort-keys': 'bool' } });
  if (isResult(r)) return r;
  const filter = r.rest[0] ?? '.';
  let text: string;
  if (r.rest.length > 1) {
    const got = fileLines(ctx, 'jq', r.rest[1]!);
    if ('error' in got) return fail([`jq: error: Could not open ${r.rest[1]}: No such file or directory`], 2);
    text = got.lines.join('\n');
  } else if (stdin) text = stdin.join('\n');
  else return fail(['Usage:\tjq [OPTIONS] FILTER [FILES...]', "Use jq --help for help with command-line options,", 'or see the jq manpage (man jq).'], 2);
  if (text.length > 200_000) return fail(['jq: error: input too large for this terminal'], 2);
  // jq's own limit: nesting deeper than 256 is refused (and keeps JSON.stringify's recursion bounded)
  let depth = 0;
  let inString = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (ch === '\\') i++;
      else if (ch === '"') inString = false;
    } else if (ch === '"') inString = true;
    else if (ch === '[' || ch === '{') {
      if (++depth > 256) return fail(['jq: error (at <stdin>:0): Exceeds depth limit for parsing'], 2);
    } else if (ch === ']' || ch === '}') depth--;
  }
  let input: Json;
  try {
    input = JSON.parse(text) as Json;
  } catch {
    return fail(['jq: error (at <stdin>:1): Cannot parse the input as JSON'], 2);
  }
  const res = jqApply(filter, input);
  if (typeof res === 'string') return fail(res.split('\n'), res.includes('syntax error') ? 3 : 5);
  const compact = r.f['c'] || r.f['compact-output'];
  const raw = r.f['r'] || r.f['raw-output'];
  const sortKeys = r.f['S'] || r.f['sort-keys'];
  const sorted = (v: Json): Json => (v === null || typeof v !== 'object' ? v : Array.isArray(v) ? v.map(sorted) : Object.fromEntries(Object.keys(v).sort().map((k) => [k, sorted(v[k]!)])));
  const out: string[] = [];
  for (const v of res) {
    const w = sortKeys ? sorted(v) : v;
    if (raw && typeof w === 'string') out.push(...w.split('\n'));
    else out.push(...JSON.stringify(w, null, compact ? undefined : 2).split('\n'));
  }
  return ok(out);
};

// ------------------------------------------------------------------ network: this machine only

/** Ports the machine's running services listen on. */
export function listeners(ctx: Ctx): { port: number; proto: 'tcp' | 'tcp6'; addr: string; prog: string; pid: number }[] {
  const known: Record<string, number> = { nginx: 80, apache2: 80, postgresql: 5432, postgres: 5432, mysql: 3306, mariadb: 3306, redis: 6379, 'redis-server': 6379, sshd: 22 };
  const list = [{ port: 22, proto: 'tcp' as const, addr: '0.0.0.0', prog: 'sshd', pid: 412 }];
  // the metrics and log servers of an observability scenario, on their own ports (src/sim/shell/observe.ts)
  const obs = obsListeners(ctx.s, ctx.spec.observability);
  for (const o of obs) list.push({ port: o.port, proto: 'tcp', addr: '0.0.0.0', prog: o.prog, pid: pidOf(o.prog, 600, 900) });
  for (const [name, svc] of Object.entries(ctx.s.services).sort()) {
    if (svc.state !== 'active' || obs.some((o) => o.prog === name) || name.endsWith('.timer')) continue;
    const port = own(known, name) ?? 8000 + (pidOf(name, 0, 1000) % 1000);
    list.push({ port, proto: 'tcp', addr: own(known, name) !== undefined ? '0.0.0.0' : '127.0.0.1', prog: name, pid: pidOf(name, 600, 900) });
    // nginx with TLS certificates (the certificate quest, src/sim/tls.ts) serves https as well
    if (CERT_QUEST && name === 'nginx' && servesHttps(ctx.s)) list.push({ port: 443, proto: 'tcp', addr: '0.0.0.0', prog: name, pid: pidOf(name, 600, 900) });
  }
  return list;
}

const LOCAL = new Set(['localhost', '127.0.0.1', '::1', '[::1]', '0.0.0.0']);

/** The web root nginx serves: the first `root` in its site configs, else /var/www/html. */
function webRoot(ctx: Ctx): string {
  const confs = Object.keys(ctx.s.fs).filter((p) => /^\/etc\/nginx\/(conf\.d\/[^/]+\.conf|sites-enabled\/[^/]+|nginx\.conf)$/.test(p)).sort();
  for (const p of confs) {
    const n = ctx.s.fs[p];
    const m = n?.type === 'file' ? /^\s*root\s+([^;\s]+)\s*;/m.exec(n.content ?? '') : null;
    if (m) return m[1]!;
  }
  return '/var/www/html';
}

interface Http {
  status: number;
  reason: string;
  body: string[];
  type: string;
}

type Fetch = { ok: true; res: Http } | { ok: false; code: number; error: string };

function fetchLocal(ctx: Ctx, url: string, method = 'GET', data?: string): Fetch {
  const m = /^(?:(https?):\/\/)?([^/:]+|\[[^\]]+\])(?::(\d+))?(\/[^\s?#]*)?(?:\?([^\s#]*))?/.exec(url);
  if (!m) return { ok: false, code: 3, error: `URL rejected: Malformed input to a URL function` };
  const scheme = m[1] ?? 'http';
  const host = m[2]!;
  const port = Number(m[3] ?? (scheme === 'https' ? 443 : 80));
  const path = m[4] ?? '/';
  if (!LOCAL.has(host) && host !== ctx.s.host && !(CERT_QUEST && resolvesHere(ctx.s, host))) return { ok: false, code: 6, error: `Could not resolve host: ${host}` };
  const listening = listeners(ctx).find((l) => l.port === port);
  if (!listening) return { ok: false, code: 7, error: `Failed to connect to ${host} port ${port} after 0 ms: Couldn't connect to server` };
  if (listening.prog === 'sshd') return { ok: false, code: 1, error: 'Received HTTP/0.9 when not allowed' };
  // the metrics and log servers answer their HTTP APIs (src/sim/shell/observe.ts)
  const server = obsServerAt(ctx.s, ctx.spec.observability, port);
  if (server) return { ok: true, res: obsHttp(ctx, server, method, path, m[5] ?? '', data) };
  if (listening.prog !== 'nginx' && listening.prog !== 'apache2') {
    return { ok: true, res: { status: 200, reason: 'OK', type: 'application/json', body: [`{"service":"${listening.prog}","status":"ok"}`] } };
  }
  const root = webRoot(ctx);
  let file = root + (path.endsWith('/') ? `${path}index.html` : path);
  if (isDir(ctx.s, file)) file = `${file}/index.html`;
  const n = ctx.s.fs[file.replace(/\/+/g, '/')];
  if (!n || n.type !== 'file') {
    return { ok: true, res: { status: 404, reason: 'Not Found', type: 'text/html', body: ['<html>', '<head><title>404 Not Found</title></head>', '<body>', '<center><h1>404 Not Found</h1></center>', '<hr><center>nginx/1.24.0</center>', '</body>', '</html>'] } };
  }
  const body = n.content === undefined ? [] : n.content.replace(/\n$/, '').split('\n');
  return { ok: true, res: { status: 200, reason: 'OK', type: file.endsWith('.json') ? 'application/json' : file.endsWith('.html') ? 'text/html' : 'text/plain', body } };
}

const curl: Command = (ctx, args) => {
  const r = flags(ctx, 'curl', args, { bool: 'IisSfLkv', value: 'oXHd', long: { head: 'bool', include: 'bool', silent: 'bool', fail: 'bool', location: 'bool', insecure: 'bool', verbose: 'bool', output: 'value', request: 'value', header: 'value', data: 'value' } });
  if (isResult(r)) return r;
  const url = r.rest[0];
  if (!url) return fail(["curl: try 'curl --help' or 'curl --manual' for more information"], 2);
  const data = (r.f['d'] ?? r.f['data']) as string | undefined;
  const method = String(r.f['X'] ?? r.f['request'] ?? (data !== undefined ? 'POST' : r.f['I'] || r.f['head'] ? 'HEAD' : 'GET')).toUpperCase();
  const silent = r.f['s'] || r.f['silent'];
  // https on a machine with TLS certificates (the certificate quest): curl checks what nginx serves
  const tlsError = CERT_QUEST && ctx.s.tls ? curlTls(ctx, url, r.f['k'] === true || r.f['insecure'] === true) : null;
  if (tlsError) return { out: silent && !r.f['S'] ? [] : tlsError.lines, exit: tlsError.code, fail: true };
  const got = fetchLocal(ctx, url, method, data);
  if (!got.ok) return { out: silent && !r.f['S'] ? [] : [`curl: (${got.code}) ${got.error}`], exit: got.code, fail: true };
  const res = got.res;
  if ((r.f['f'] || r.f['fail']) && res.status >= 400) return { out: silent && !r.f['S'] ? [] : [`curl: (22) The requested URL returned error: ${res.status}`], exit: 22, fail: true };
  const headers = [`HTTP/1.1 ${res.status} ${res.reason}`, 'Server: nginx/1.24.0', `Date: ${timeOf(ctx.s, '!%a, %d %b %Y %H:%M:%S GMT')}`, `Content-Type: ${res.type}`, `Content-Length: ${asText(res.body).length}`, 'Connection: keep-alive', ''];
  if (r.f['I'] || r.f['head']) return ok(headers);
  const body = r.f['i'] || r.f['include'] ? [...headers, ...res.body] : res.body;
  const outFile = (r.f['o'] ?? r.f['output']) as string | undefined;
  if (outFile) {
    const e = writeText(ctx.s, abs(ctx, outFile), outFile, asText(res.body), false, 'curl');
    if (e) return fail([`curl: (23) Failure writing output to destination`]);
    return ok(silent ? [] : ['  % Total    % Received % Xferd  Average Speed   Time    Time     Time  Current', '                                 Dload  Upload   Total   Spent    Left  Speed', `100  ${String(asText(res.body).length).padStart(5)}  100  ${String(asText(res.body).length).padStart(5)}    0     0   812k      0 --:--:-- --:--:-- --:--:--  812k`]);
  }
  return ok(body);
};

/** What curl says when an https URL's certificate does not check out (src/sim/tls.ts), or null. */
function curlTls(ctx: Ctx, url: string, insecure: boolean): { code: number; lines: string[] } | null {
  const m = /^https:\/\/([^/:\s]+)(?::(\d+))?/.exec(url);
  if (!m || !resolvesHere(ctx.s, m[1]!)) return null;
  const host = m[1]!;
  const p = clientProblem(ctx.s, host, Number(m[2] ?? 443));
  if (!p) return null;
  // no TLS server on the port, or none that sends a certificate: -k does not help
  if (p.kind === 'refused') return { code: 7, lines: [`curl: (7) Failed to connect to ${host} port ${m[2] ?? 443} after 0 ms: Couldn't connect to server`] };
  if (p.kind === 'handshake') return { code: 35, lines: ['curl: (35) OpenSSL/3.0.13: error:0A000410:SSL routines::sslv3 alert handshake failure'] };
  if (insecure) return null;
  const more = ['', 'curl failed to verify the legitimacy of the server and therefore could not', 'establish a secure connection to it.'];
  if (p.kind === 'expired') return { code: 60, lines: ['curl: (60) SSL certificate problem: certificate has expired', ...more] };
  if (p.kind === 'not-yet') return { code: 60, lines: ['curl: (60) SSL certificate problem: certificate is not yet valid', ...more] };
  if (p.kind === 'issuer') return { code: 60, lines: ['curl: (60) SSL certificate problem: unable to get local issuer certificate', ...more] };
  return { code: 60, lines: [`curl: (60) SSL: no alternative certificate subject name matches target host name '${host}'`, ...more] };
}

/** What wget says when an https URL's certificate does not check out, or null. */
function wgetTls(ctx: Ctx, url: string, insecure: boolean): string[] | null {
  const m = /^https:\/\/([^/:\s]+)(?::(\d+))?/.exec(url);
  if (!m || !resolvesHere(ctx.s, m[1]!)) return null;
  const host = m[1]!;
  const p = clientProblem(ctx.s, host, Number(m[2] ?? 443));
  if (!p) return null;
  if (p.kind === 'refused') return [`failed: Connection refused.`];
  if (p.kind === 'handshake') return ['Unable to establish SSL connection.'];
  if (insecure) return null;
  const issuer = (p.leaf?.issuer || CA_INTERMEDIATE).split(', ').reverse().join(',').replace(/ = /g, '=');
  const why = p.kind === 'expired' ? '  Issued certificate has expired.' : p.kind === 'not-yet' ? '  Issued certificate not yet valid.' : p.kind === 'issuer' ? '  Unable to locally verify the issuer\'s authority.' : `  The certificate's owner does not match hostname '${host}'`;
  return [`ERROR: cannot verify ${host}'s certificate, issued by '${issuer}':`, why, `To connect to ${host} insecurely, use \`--no-check-certificate'.`];
}

const wget: Command = (ctx, args) => {
  const r = flags(ctx, 'wget', args, { bool: 'qS', value: 'O', long: { quiet: 'bool', 'no-check-certificate': 'bool' } });
  if (isResult(r)) return r;
  const url = r.rest[0];
  if (!url) return fail(['wget: missing URL', 'Usage: wget [OPTION]... [URL]...'], 1);
  const host = /^(?:https?:\/\/)?([^/:]+)/.exec(url)?.[1] ?? url;
  const stampNow = timeOf(ctx.s, '%Y-%m-%d %H:%M:%S');
  const head = [`--${stampNow}--  ${url}`];
  const tlsError = CERT_QUEST && ctx.s.tls ? wgetTls(ctx, url, r.f['no-check-certificate'] === true) : null;
  if (tlsError) {
    const connect = `Connecting to ${host} (${host})|10.20.0.15|:443...`;
    const refused = tlsError[0]!.startsWith('failed:');
    return { out: [...head, `Resolving ${host} (${host})... 10.20.0.15`, refused ? `${connect} ${tlsError[0]}` : `${connect} connected.`, ...(refused ? [] : tlsError)], exit: refused ? 4 : 5, fail: true };
  }
  const got = fetchLocal(ctx, url);
  if (!got.ok) {
    if (got.code === 6) return { out: [...head, `Resolving ${host} (${host})... failed: Temporary failure in name resolution.`, `wget: unable to resolve host address '${host}'`], exit: 4, fail: true };
    return { out: [...head, `Connecting to ${host} (${host})|127.0.0.1|... failed: Connection refused.`], exit: 4, fail: true };
  }
  const name = (r.f['O'] as string | undefined) ?? (basename(/^(?:https?:\/\/)?[^/]+(\/[^?#]*)?/.exec(url)?.[1] ?? '/') || 'index.html');
  const port = /^[a-z]+:\/\/[^/:]+:(\d+)/.exec(url)?.[1] ?? (url.startsWith('https:') ? '443' : '80');
  const out = [...head, `Connecting to ${host} (${host})|127.0.0.1|:${port}... connected.`, `HTTP request sent, awaiting response... ${got.res.status} ${got.res.reason}`];
  if (got.res.status >= 400) return { out: [...out, `${stampNow} ERROR ${got.res.status}: ${got.res.reason}.`], exit: 8, fail: true };
  const e = name === '-' ? null : writeText(ctx.s, abs(ctx, name), name, asText(got.res.body), false, 'wget');
  if (e) return fail([...out, e.replace(/^wget: /, '')], 3);
  if (name === '-') return ok(got.res.body);
  return ok(r.f['q'] || r.f['quiet'] ? [] : [...out, `Length: ${asText(got.res.body).length} [${got.res.type}]`, `Saving to: '${name}'`, '', `${name}          100%[===================>]  ${asText(got.res.body).length}  --.-KB/s    in 0s`, '', `${stampNow} (812 KB/s) - '${name}' saved [${asText(got.res.body).length}/${asText(got.res.body).length}]`]);
};

const ADDR = '10.20.0.15';

const ip: Command = (ctx, args) => {
  const what = args.find((a) => !a.startsWith('-')) ?? '';
  if (what === 'a' || what === 'addr' || what === 'address') {
    return ok([
      '1: lo: <LOOPBACK,UP,LOWER_UP> mtu 65536 qdisc noqueue state UNKNOWN group default qlen 1000',
      '    link/loopback 00:00:00:00:00:00 brd 00:00:00:00:00:00',
      '    inet 127.0.0.1/8 scope host lo',
      '       valid_lft forever preferred_lft forever',
      '2: eth0: <BROADCAST,MULTICAST,UP,LOWER_UP> mtu 1500 qdisc fq_codel state UP group default qlen 1000',
      '    link/ether 52:54:00:9e:04:15 brd ff:ff:ff:ff:ff:ff',
      `    inet ${ADDR}/24 brd 10.20.0.255 scope global eth0`,
      '       valid_lft forever preferred_lft forever',
    ]);
  }
  if (what === 'r' || what === 'route') return ok(['default via 10.20.0.1 dev eth0 proto static', `10.20.0.0/24 dev eth0 proto kernel scope link src ${ADDR}`]);
  if (what === 'link' || what === 'l') return ok(['1: lo: <LOOPBACK,UP,LOWER_UP> mtu 65536 qdisc noqueue state UNKNOWN mode DEFAULT group default qlen 1000', '2: eth0: <BROADCAST,MULTICAST,UP,LOWER_UP> mtu 1500 qdisc fq_codel state UP mode DEFAULT group default qlen 1000']);
  return fail(['Usage: ip [ OPTIONS ] OBJECT { COMMAND | help }', 'where  OBJECT := { address | link | route }'], 255);
};

const ss: Command = (ctx) => {
  const rows = listeners(ctx).map((l) => `${'LISTEN'.padEnd(7)}0      511    ${`${l.addr}:${l.port}`.padEnd(21)} 0.0.0.0:*     users:(("${l.prog}",pid=${l.pid},fd=6))`);
  return ok(['State  Recv-Q Send-Q Local Address:Port     Peer Address:Port Process', ...rows]);
};

const netstat: Command = (ctx) => {
  const rows = listeners(ctx).map((l) => `tcp        0      0 ${`${l.addr}:${l.port}`.padEnd(23)} 0.0.0.0:*               LISTEN      ${l.pid}/${l.prog}`);
  return ok(['Active Internet connections (only servers)', 'Proto Recv-Q Send-Q Local Address           Foreign Address         State       PID/Program name', ...rows]);
};

const ifconfig: Command = () =>
  ok([
    'eth0: flags=4163<UP,BROADCAST,RUNNING,MULTICAST>  mtu 1500',
    `        inet ${ADDR}  netmask 255.255.255.0  broadcast 10.20.0.255`,
    '        ether 52:54:00:9e:04:15  txqueuelen 1000  (Ethernet)',
    '',
    'lo: flags=73<UP,LOOPBACK,RUNNING>  mtu 65536',
    '        inet 127.0.0.1  netmask 255.0.0.0',
    '        loop  txqueuelen 1000  (Local Loopback)',
  ]);

const route: Command = () =>
  ok(['Kernel IP routing table', 'Destination     Gateway         Genmask         Flags Metric Ref    Use Iface', 'default         10.20.0.1       0.0.0.0         UG    0      0        0 eth0', '10.20.0.0       0.0.0.0         255.255.255.0   U     0      0        0 eth0']);

// ------------------------------------------------------------------ one-frame tools

const htop: Command = (ctx) => {
  const procs = processes(ctx);
  return ok([
    '  0[||                    3.1%]   Tasks: ' + `${procs.length}, 0 thr; 1 running`,
    '  1[|                     1.3%]   Load average: 0.08 0.05 0.01',
    '  Mem[|||||||       412M/3.83G]   Uptime: 3 days, 12:53:07',
    '  Swp[                   0K/0K]',
    '',
    '    PID USER       PRI  NI  VIRT   RES   SHR S  CPU% MEM%   TIME+  Command',
    ...procs.map((p) => `${String(p.pid).padStart(7)} ${p.user.padEnd(10)}  20   0 ${p.kind === 'service' ? ' 220M  42M' : '  17M 4864 '} 3712 S   0.0  0.1  0:00.42 ${p.cmd}`),
    '',
    ctx.t('sh.htop_note'),
  ]);
};

const ncdu: Command = (ctx, args) => {
  const dir = abs(ctx, args.find((a) => !a.startsWith('-')) ?? '.');
  if (!isDir(ctx.s, dir)) return fail([`Error: could not open ${dir}`]);
  const rows = listDir(ctx.s, dir)
    .map((n) => ({ n, p: join(dir, n) }))
    .map((x) => ({ ...x, size: sizeOf(ctx.s, x.p), d: isDir(ctx.s, x.p) }))
    .sort((a, b) => b.size - a.size);
  const total = rows.reduce((s, r) => s + r.size, 0);
  const bar = (n: number) => '#'.repeat(total === 0 ? 0 : Math.round((n / total) * 10)).padEnd(10);
  return ok([
    `ncdu 1.18 ~ Use the arrow keys to navigate, press ? for help`,
    `--- ${dir} ${'-'.repeat(Math.max(3, 50 - dir.length))}`,
    ...rows.map((r) => `${formatHuman(r.size).padStart(9)} [${bar(r.size)}] ${r.d ? '/' : ' '}${r.n}`),
    ` Total disk usage: ${formatHuman(total)}  Items: ${rows.length + subtree(ctx.s, dir).length}`,
    ctx.t('sh.ncdu_note'),
  ]);
};

/** rg: grep -rn with ripgrep's look (file headers, line numbers), smart case. */
const rg: Command = (ctx, args, stdin) => {
  const r = flags(ctx, 'rg', args, { bool: 'inlcFwS', long: { 'ignore-case': 'bool', 'files-with-matches': 'bool', count: 'bool', 'fixed-strings': 'bool' } });
  if (isResult(r)) return r;
  const pattern = r.rest[0];
  if (pattern === undefined) return fail(['error: The following required arguments were not provided:', '    <PATTERN>'], 2);
  const lower = pattern === pattern.toLowerCase();
  const src = r.f['F'] || r.f['fixed-strings'] ? pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') : pattern;
  const re = safeRegExp(src, r.f['i'] || r.f['ignore-case'] || (lower && !r.f['S']) ? 'i' : '');
  if (!re) return fail([`rg: regex parse error:`, `    ${pattern}`], 2);
  if (r.rest.length === 1 && stdin) return stdin.some((l) => re.test(l)) ? ok(stdin.filter((l) => re.test(l))) : { out: [], exit: 1, fail: false };
  const roots = r.rest.length > 1 ? r.rest.slice(1) : ['.'];
  const out: string[] = [];
  for (const a of roots) {
    const p = abs(ctx, a);
    const files = isDir(ctx.s, p) ? subtree(ctx.s, p).filter((k) => ctx.s.fs[k]?.type === 'file' && !basename(k).startsWith('.')) : ctx.s.fs[p] ? [p] : [];
    if (files.length === 0 && !ctx.s.fs[p]) {
      out.push(`rg: ${a}: No such file or directory (os error 2)`);
      continue;
    }
    for (const f of files.sort()) {
      const n = ctx.s.fs[f];
      if (n?.type !== 'file' || n.content === undefined) continue;
      const hits = n.content.split('\n').map((l, i) => [i + 1, l] as const).filter(([, l]) => re.test(l));
      if (hits.length === 0) continue;
      const shown = a === '.' ? f.slice(ctx.s.cwd === '/' ? 1 : ctx.s.cwd.length + 1) : f;
      if (r.f['l'] || r.f['files-with-matches']) out.push(shown);
      else if (r.f['c'] || r.f['count']) out.push(`${shown}:${hits.length}`);
      else {
        if (out.length > 0) out.push('');
        out.push(shown, ...hits.map(([i, l]) => `${i}:${l}`));
      }
    }
  }
  return out.length > 0 ? ok(out) : { out, exit: 1, fail: false };
};

const neofetch: Command = (ctx) => {
  const alpine = ctx.s.pkg.distro === 'alpine';
  const d = ctx.catalog.distros[ctx.s.pkg.distro];
  const logo = alpine ? ['       .hddddddddddddddddddddddh.    ', '      :dddddddddddddddddddddddddd:   ', '     /dddddddddddddddddddddddddddd/  ', '    +dddddddddddddddddddddddddddddd+ ', '   `sdddddddddddddddddddddddddddddds`'] : ['       _,met$$$$$gg.          ', '    ,g$$$$$$$$$$$$$$$P.       ', '  ,g$$P"     """Y$$.".        ', " ,$$P'              `$$$.     ", "',$$P       ,ggs.     `$$b:   "];
  const info = [`${ctx.s.user}@${ctx.s.host}`, '-'.repeat(ctx.s.user.length + ctx.s.host.length + 1), `OS: ${d.pretty} x86_64`, `Kernel: ${KERNEL.release}`, 'Uptime: 3 days, 12 hours, 53 mins', `Packages: ${Object.keys(ctx.s.pkg.installed).length + Object.keys(ctx.s.pkg.auto).length} (${alpine ? 'apk' : 'dpkg'})`, 'Shell: bash 5.2.15', 'Memory: 412MiB / 3923MiB'];
  return ok(info.map((l, i) => `${(logo[i] ?? ' '.repeat(logo[0]!.length))} ${l}`));
};

const cowsay: Command = (_ctx, args, stdin) => {
  const text = (args.length > 0 ? args.join(' ') : (stdin ?? []).join(' ')).slice(0, 200) || 'Moo.';
  const width = Math.min(40, text.length);
  const lines: string[] = [];
  for (let i = 0; i < text.length; i += width) lines.push(text.slice(i, i + width).padEnd(width));
  const box = lines.length === 1 ? [`< ${lines[0]} >`] : lines.map((l, i) => (i === 0 ? `/ ${l} \\` : i === lines.length - 1 ? `\\ ${l} /` : `| ${l} |`));
  return ok([` ${'_'.repeat(width + 2)}`, ...box, ` ${'-'.repeat(width + 2)}`, '        \\   ^__^', '         \\  (oo)\\_______', '            (__)\\       )\\/\\', '                ||----w |', '                ||     ||']);
};

const sl: Command = () =>
  ok([
    '      ====        ________                ___________',
    '  _D _|  |_______/        \\__I_I_____===__|_________|',
    '   |(_)---  |   H\\________/ |   |        =|___ ___|',
    '   /     |  |   H  |  |     |   |         ||_| |_||',
    '  |      |  |   H  |__--------------------| [___] |',
    '  | ________|___H__/__|_____/[][]~\\_______|       |',
    '  |/ |   |-----------I_____I [][] []  D   |=======|_',
    '__/ =| o |=-~~\\  /~~\\  /~~\\  /~~\\ ____Y___________|__',
    ' |/-=|___|=    ||    ||    ||    |_____/~\\___/',
    '  \\_/      \\O=====O=====O=====O_/      \\_/',
  ]);

/** Never run: the session handles sudo and su before the command table. */
const wrapper: Command = (ctx) => fail([ctx.t('sh.usage', { usage: 'sudo <command>' })]);

export const EXTRA_COMMANDS: Record<string, Command> = {
  tree,
  jq,
  curl,
  wget,
  ip,
  ss,
  netstat,
  ifconfig,
  route,
  htop,
  ncdu,
  rg,
  neofetch,
  cowsay,
  sl,
  sudo: wrapper,
  su: wrapper,
  // never run either: the session logs in to another machine (src/sim/ssh.ts)
  ssh: (ctx) => fail([ctx.t('sh.usage', { usage: USAGE['ssh']! })], 255),
};
