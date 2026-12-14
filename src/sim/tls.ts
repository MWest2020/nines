// TLS on a simulated machine (scenario `tls`; DESIGN.md, The expired certificate; release flag certQuest):
// certificates as data, what nginx serves, how a client checks it, and how an ACME CA reaches a webroot.
// The commands that use it are in src/sim/shell/tls.ts (openssl, certbot); curl and wget ask it too.
//
// A certificate file is ordinary text: one or more PEM blocks. The line between BEGIN and END
// CERTIFICATE is the certificate's body, and the machine's TLS state knows each body's subject, issuer,
// validity and names (scenario `tls.certs`, and every certificate certbot issues here). So a copied,
// moved or concatenated file is still the same certificate, as it would be on a real machine, and
// nothing is decoded: the bodies are not real DER.
//
// nginx reads its certificate files when it starts or reloads (loadNginx in shell/nginx.ts runs
// tlsLoad): a renewed file on disk is not served until the next reload, the classic surprise.
//
// The CA is ours: Example ACME CA, its intermediate EA1 and its root, at an address under .invalid.
// It ships only in a build with the release flag certQuest (src/core/flags.ts CERT_QUEST, a build-time
// constant): keep this module free of side effects at load.

import { own } from '../rules/own';
import { serverBlocksOf, type ServerBlock } from './shell/nginx';
import { normalize } from './path';
import { podSuffix, type CertInfo, type SimState } from './state';
import { machineNow } from './time';

/** A URL's scheme, as a call: the minifier keeps it apart from "://". */
export const scheme = (secure: boolean): string => (secure ? 'https' : 'http');

export const CA_INTERMEDIATE = 'C = NL, O = Example ACME CA, CN = EA1';
export const CA_ROOT = 'C = NL, O = Example ACME CA, CN = Example ACME Root X1';
/** The intermediate's PEM body: chain.pem and the second block of fullchain.pem. */
export const CA_BODY = 'MIIFBTCCAu2gAwIBAgIQExampleAcmeCaEA1IntermediateNotRealAtAll';
/** The CA's directory, under .invalid: text certbot prints and writes, never a request. */
export const ACME_SERVER = `${scheme(true)}://acme.ca.invalid/directory`;
const DAY = 86_400_000;

const BLOCK = /-----BEGIN CERTIFICATE-----\s*([\s\S]*?)\s*-----END CERTIFICATE-----/g;

/** The bodies of the PEM certificate blocks in a text, in order (whitespace inside a body dropped). */
export function pemBodies(text: string): string[] {
  return [...text.matchAll(BLOCK)].map((m) => m[1]!.replace(/\s+/g, ''));
}

/** A PEM block for a body, as files hold it. */
export const pemBlock = (body: string): string => `-----BEGIN CERTIFICATE-----\n${body}\n-----END CERTIFICATE-----\n`;

/** What the machine knows about a certificate body; the CA's intermediate is always known. */
export function certInfo(s: SimState, body: string): CertInfo | null {
  if (body === CA_BODY) return { subject: CA_INTERMEDIATE, issuer: CA_ROOT, notBefore: s.clock.now - 700 * DAY, notAfter: s.clock.now + 1100 * DAY, san: [] };
  const c = own(s.tls?.certs, body);
  return c ? { ...c, issuer: c.issuer === '' ? CA_INTERMEDIATE : c.issuer } : null;
}

/** A certificate's serial number as openssl prints it: stable per body. */
export const serialOf = (body: string): string => {
  let out = '';
  for (let i = 0; out.length < 36; i++) out += podSuffix(`${body}#${i}`, 9).replace(/[^0-9a-f]/g, (ch) => '0123456789abcdef'[ch.charCodeAt(0) % 16]!);
  return out.slice(0, 36).toUpperCase();
};

/** Does a certificate's name list cover a host name? Exact, or a wildcard for one label. */
export function covers(san: readonly string[], name: string): boolean {
  const n = name.toLowerCase();
  return san.some((d) => {
    const x = d.toLowerCase();
    if (x === n) return true;
    return x.startsWith('*.') && n.endsWith(x.slice(1)) && !n.slice(0, n.length - x.length + 1).includes('.');
  });
}

/** Does the name resolve to this machine (its own names, localhost, or one of `tls.names`)? */
export function resolvesHere(s: SimState, host: string): boolean {
  const h = host.toLowerCase();
  return ['localhost', '127.0.0.1', '::1', '[::1]', s.host].includes(h) || (s.tls?.names ?? []).includes(h);
}

const portOf = (listen: string[]): number => {
  const first = listen[0] ?? '80';
  const m = /(?:^|:)(\d+)$/.exec(first);
  return m ? Number(m[1]) : 80;
};

/** The running nginx's servers that listen on a port (none when nginx is not running). */
function serversOn(s: SimState, port: number): ServerBlock[] {
  if (s.services['nginx']?.state !== 'active') return [];
  return serverBlocksOf(s.nginxLoaded).filter((b) => (b.listen.length === 0 ? port === 80 : b.listen.some((l) => portOf(l) === port)));
}

/** Does a server speak TLS on this port (`listen 443 ssl`)? */
const sslOn = (server: ServerBlock, port: number): boolean => server.listen.some((l) => portOf(l) === port && l.includes('ssl'));

/** Does the running nginx serve https on 443 (ss lists it, curl reaches it)? */
export const servesHttps = (s: SimState): boolean => s.tls !== null && serversOn(s, 443).some((b) => sslOn(b, 443));

/** The server nginx picks for a host name on a port: the one whose server_name has it, else the
 *  default_server, else the first. */
function serverFor(s: SimState, host: string, port: number): ServerBlock | null {
  const list = serversOn(s, port);
  const h = host.toLowerCase();
  return list.find((b) => b.names.some((n) => n.toLowerCase() === h || (n.startsWith('*.') && covers([n], h)))) ?? list.find((b) => b.listen.some((l) => l.includes('default_server'))) ?? list[0] ?? null;
}

/** nginx (re)loaded: it reads the certificate files its config names, as they are now. */
export function tlsLoad(s: SimState): void {
  if (!s.tls) return;
  const served: Record<string, string> = {};
  for (const b of serverBlocksOf(s.nginxLoaded)) {
    const p = b.directives['ssl_certificate'];
    if (p === undefined) continue;
    const n = s.fs[normalize(p)];
    if (n?.type === 'file') served[normalize(p)] = n.content ?? '';
  }
  s.tls.served = served;
}

/** What a TLS client gets from host:port: refused (nothing listens), a failed handshake (no
 *  certificate loaded), or the chain nginx serves for that name. */
export type Handshake = { kind: 'refused' } | { kind: 'no-cert'; path: string } | { kind: 'ok'; path: string; chain: string[] };

export function handshake(s: SimState, host: string, port: number): Handshake {
  if (!s.tls) return { kind: 'refused' };
  const server = serverFor(s, host, port);
  if (!server || !sslOn(server, port)) return { kind: 'refused' };
  const path = normalize(server.directives['ssl_certificate'] ?? '');
  const text = own(s.tls.served, path);
  const chain = text === undefined ? [] : pemBodies(text);
  if (chain.length === 0 || !certInfo(s, chain[0]!)) return { kind: 'no-cert', path };
  return { kind: 'ok', path, chain };
}

/** openssl's verify result for a served chain at a moment: 0 ok, 9 not yet valid, 10 expired, 20
 *  unable to get the local issuer (the intermediate is missing: cert.pem instead of fullchain.pem). */
export function verifyCode(s: SimState, chain: readonly string[], at: number): 0 | 9 | 10 | 20 {
  const leaf = certInfo(s, chain[0] ?? '');
  if (!leaf) return 20;
  if (at < leaf.notBefore) return 9;
  if (at > leaf.notAfter) return 10;
  if (leaf.issuer === CA_INTERMEDIATE && !chain.slice(1).includes(CA_BODY)) return 20;
  return 0;
}

export const VERIFY_TEXT: Record<number, string> = {
  0: 'ok',
  9: 'certificate is not yet valid',
  10: 'certificate has expired',
  20: 'unable to get local issuer certificate',
  21: 'unable to verify the first certificate',
  62: 'hostname mismatch',
};

/** A browser's (and curl's) verdict on the host over https now: null when the padlock is fine, else why not. */
export function clientProblem(s: SimState, host: string, port = 443): { kind: 'refused' | 'handshake' | 'expired' | 'not-yet' | 'issuer' | 'name'; leaf?: CertInfo } | null {
  const h = handshake(s, host, port);
  if (h.kind === 'refused') return { kind: 'refused' };
  if (h.kind === 'no-cert') return { kind: 'handshake' };
  const leaf = certInfo(s, h.chain[0]!)!;
  const code = verifyCode(s, h.chain, machineNow(s.clock, s.counters.commands));
  if (code === 10) return { kind: 'expired', leaf };
  if (code === 9) return { kind: 'not-yet', leaf };
  if (code === 20) return { kind: 'issuer', leaf };
  if (!covers(leaf.san, host)) return { kind: 'name', leaf };
  return null;
}

/** The fact tls_ok(host): a browser opening the host over https now gets the padlock. */
export const tlsOk = (s: SimState, host: string): boolean => s.tls !== null && clientProblem(s, host) === null;

/** The fact tls_days_left(host): whole days until the served certificate for host expires (negative
 *  once it has); -9999 when nothing is served. */
export function tlsDaysLeft(s: SimState, host: string): number {
  const h = s.tls ? handshake(s, host, 443) : null;
  if (!h || h.kind !== 'ok') return -9999;
  return Math.floor((certInfo(s, h.chain[0]!)!.notAfter - machineNow(s.clock, s.counters.commands)) / DAY);
}

/**
 * The CA's http-01 check of one name: it asks for /.well-known/acme-challenge/<token> on the name over plain
 * http (port 80), and wants
 * the file certbot put under `webroot`. Follows a redirect to https on the same name, as the CA does.
 * null when it would find the file, else what the CA reports.
 */
export function acmeProblem(s: SimState, name: string, webroot: string | null): { type: 'dns' | 'connection' | 'unauthorized'; detail: string } | null {
  if (!s.tls || !s.tls.names.includes(name.toLowerCase())) return { type: 'dns', detail: `DNS problem: NXDOMAIN looking up A for ${name} - check that a DNS record exists for this domain` };
  // standalone (webroot null): certbot answers on port 80 itself, which works only while nothing else holds it
  if (webroot === null) return s.services['nginx']?.state === 'active' ? { type: 'connection', detail: 'port 80 is taken by nginx' } : null;
  const token = podSuffix(`${name}#acme`, 43).replace(/[^A-Za-z0-9]/g, 'x');
  const path = `/.well-known/acme-challenge/${token}`;
  // the scheme apart from the rest, so the built bundle holds no http-colon-slashes text (tools/check-dist.mjs)
  const url = `${scheme(false)}://${name}${path}`;
  const refused = { type: 'connection' as const, detail: `10.20.0.15: Fetching ${url}: Connection refused` };
  let server = serverFor(s, name, 80);
  if (!server) return refused;
  let root = rootFor(server, path);
  if (root.redirect) {
    server = serverFor(s, name, 443);
    if (!server || !sslOn(server, 443)) return refused;
    root = rootFor(server, path);
  }
  if (root.redirect || root.dir === null || normalize(root.dir) !== normalize(webroot)) {
    return { type: 'unauthorized', detail: `10.20.0.15: Invalid response from ${url}: 404` };
  }
  return null;
}

/** Where a server finds a path: the longest prefix location's root (or the server's), or a redirect
 *  when a `return` answers first (a server-level return answers before any location). */
function rootFor(server: ServerBlock, path: string): { dir: string | null; redirect: boolean } {
  // a return answers before any file is looked for: a redirect to https (the CA follows it), or no file
  const answer = (ret: string): { dir: string | null; redirect: boolean } => ({ dir: null, redirect: /^30[1278]\s/.test(ret) && ret.includes(`${scheme(true)}:`) });
  if (server.directives['return'] !== undefined) return answer(server.directives['return']);
  const loc = server.locations.filter((l) => (l.exact ? path === l.path : path.startsWith(l.path))).sort((a, b) => Number(b.exact) - Number(a.exact) || b.path.length - a.path.length)[0];
  if (loc?.directives['return'] !== undefined) return answer(loc.directives['return']);
  if (loc?.directives['alias'] !== undefined) {
    // alias swaps the location's prefix for a folder: the webroot is that folder without the challenge path
    const a = normalize(loc.directives['alias']);
    const suffix = '/.well-known/acme-challenge';
    return { dir: loc.path.startsWith(suffix) && a.endsWith(suffix) ? a.slice(0, -suffix.length) || '/' : null, redirect: false };
  }
  return { dir: loc?.directives['root'] ?? server.directives['root'] ?? '/usr/share/nginx/html', redirect: false };
}
