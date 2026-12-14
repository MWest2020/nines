// openssl and certbot on a machine with TLS certificates (scenario `tls`; src/sim/tls.ts; DESIGN.md, The
// expired certificate). What a junior types to see why a site says "Your connection is not private", and
// to fix it:
//   openssl s_client -connect host:443 [-servername name] [-showcerts] [-verify_hostname name] [-brief]
//   openssl x509 [-in file] [-noout] [-subject] [-issuer] [-dates] [-startdate] [-enddate] [-serial]
//                [-ext subjectAltName] [-checkend seconds] [-text]          (a file, or the pipe)
//   openssl version
//   certbot certificates | renew [--dry-run] [--force-renewal] [--cert-name n]
//   certbot certonly --webroot -w <dir> -d <name> [-d <name>...] [--expand] [--cert-name n] [--dry-run]
// Output is shaped like the real tools' so what the player learns transfers; the texts are our own. The CA
// is the simulated Example ACME CA (src/sim/tls.ts); nothing reaches a network.
//
// certbot keeps its files as a real one does: /etc/letsencrypt/renewal/<name>.conf (what to renew and
// how: the webroot per name), /etc/letsencrypt/live/<name>/ (what nginx points at) and
// /etc/letsencrypt/archive/<name>/ (every version). A renewal writes new files and touches nothing
// else: nginx serves the new certificate only after a reload (src/sim/tls.ts tlsLoad).
//
// Ships only in a build with the release flag certQuest (src/core/flags.ts CERT_QUEST): commands.ts
// registers it only then. Keep this module free of side effects at load.

import { own } from '../../rules/own';
import { normalize } from '../path';
import { writeFile, type SimState } from '../state';
import { acmeProblem, ACME_SERVER, CA_BODY, CA_INTERMEDIATE, CA_ROOT, certInfo, covers, handshake, pemBlock, pemBodies, resolvesHere, serialOf, VERIFY_TEXT, verifyCode } from '../tls';
import { type CmdResult, type Command, type Ctx, abs, fail, nowOf, ok, timeOf } from './util';

const DAY = 86_400_000;
const LE = '/etc/letsencrypt';
const RULE = '- - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - -';
const DEBUG_LOG = 'Saving debug log to /var/log/letsencrypt/letsencrypt.log';
/** openssl's date: "Dec 12 02:12:00 2026 GMT" */
const gmt = (s: SimState, at: number): string => timeOf(s, '!%b %e %H:%M:%S %Y GMT', at);

export const TLS_USAGE: Record<string, string> = {
  openssl: 'openssl s_client -connect <host>:443 [-servername <name>] [-showcerts] | x509 [-in <file>] -noout [-subject] [-issuer] [-dates] [-ext subjectAltName] [-checkend <seconds>] | version',
  certbot: 'certbot certificates | renew [--dry-run] [--force-renewal] | certonly --webroot -w <dir> -d <name> [-d <name>...] [--expand] [--cert-name <name>] [--dry-run]',
};

// ---------------------------------------------------------------- openssl

/** The value after a flag (-in file), or undefined. */
const valueAfter = (args: readonly string[], ...names: string[]): string | undefined => {
  for (let i = 0; i < args.length - 1; i++) if (names.includes(args[i]!)) return args[i + 1];
  return undefined;
};

function x509(ctx: Ctx, args: string[], stdin: string[] | null): CmdResult {
  const known = new Set(['-in', '-noout', '-subject', '-issuer', '-dates', '-startdate', '-enddate', '-serial', '-ext', '-checkend', '-text', '-nameopt', '-inform', '-fingerprint', '-sha256', '-purpose', '-email']);
  for (let i = 0; i < args.length; i++) {
    const a = args[i]!;
    if (!known.has(a)) return fail([`x509: Unknown option or message digest: ${a.replace(/^-/, '')}`, 'x509: Use -help for summary.']);
    if (['-in', '-ext', '-checkend', '-nameopt', '-inform'].includes(a)) i++;
  }
  const file = valueAfter(args, '-in');
  let text: string;
  if (file !== undefined) {
    const p = abs(ctx, file);
    const n = ctx.s.fs[p];
    if (!n || n.type !== 'file') return fail([`Could not open file or uri for loading certificate from ${file}`, `${n?.type === 'dir' ? 'Is a directory' : 'No such file or directory'}`, 'Unable to load certificate']);
    if (!ctx.s.opened.includes(p)) ctx.s.opened.push(p);
    text = n.content ?? '';
  } else if (stdin !== null) text = stdin.join('\n');
  else return fail(['Could not read certificate from <stdin>', 'Unable to load certificate']);
  const body = pemBodies(text)[0];
  const c = body === undefined ? null : certInfo(ctx.s, body);
  if (!c || body === undefined) return fail([`Could not read certificate from ${file ?? '<stdin>'}`, 'Unable to load certificate']);
  const out: string[] = [];
  const has = (f: string) => args.includes(f);
  if (has('-text')) {
    out.push(
      'Certificate:',
      '    Data:',
      '        Version: 3 (0x2)',
      `        Serial Number:`,
      `            ${serialOf(body).toLowerCase().match(/../g)!.join(':')}`,
      '        Signature Algorithm: ecdsa-with-SHA384',
      `        Issuer: ${c.issuer}`,
      '        Validity',
      `            Not Before: ${gmt(ctx.s, c.notBefore)}`,
      `            Not After : ${gmt(ctx.s, c.notAfter)}`,
      `        Subject: ${c.subject}`,
      '        Subject Public Key Info:',
      '            Public Key Algorithm: id-ecPublicKey',
      '                Public-Key: (256 bit)',
      '        X509v3 extensions:',
      ...(c.san.length > 0 ? ['            X509v3 Subject Alternative Name: ', `                ${c.san.map((d) => `DNS:${d}`).join(', ')}`] : ['            X509v3 Basic Constraints: critical', '                CA:TRUE, pathlen:0']),
    );
  }
  if (has('-serial')) out.push(`serial=${serialOf(body)}`);
  if (has('-subject')) out.push(`subject=${c.subject}`);
  if (has('-issuer')) out.push(`issuer=${c.issuer}`);
  if (has('-dates') || has('-startdate')) out.push(`notBefore=${gmt(ctx.s, c.notBefore)}`);
  if (has('-dates') || has('-enddate')) out.push(`notAfter=${gmt(ctx.s, c.notAfter)}`);
  if (has('-fingerprint')) out.push(`sha256 Fingerprint=${serialOf(`${body}#fp`).padEnd(64, '0').slice(0, 64).match(/../g)!.join(':')}`);
  const ext = valueAfter(args, '-ext');
  if (ext !== undefined) {
    const wanted = ext.split(',').map((x) => x.trim());
    if (wanted.includes('subjectAltName')) {
      if (c.san.length > 0) out.push('X509v3 Subject Alternative Name: ', `    ${c.san.map((d) => `DNS:${d}`).join(', ')}`);
      else out.push('No extensions in certificate');
    }
  }
  if (!has('-noout')) out.push(...pemBlock(body).replace(/\n$/, '').split('\n'));
  const checkend = valueAfter(args, '-checkend');
  if (checkend !== undefined) {
    if (!/^\d+$/.test(checkend)) return fail([`x509: Invalid number "${checkend}" for option -checkend`]);
    const expires = nowOf(ctx.s) + Number(checkend) * 1000 > c.notAfter;
    out.push(expires ? 'Certificate will expire' : 'Certificate will not expire');
    return { out, exit: expires ? 1 : 0, fail: false };
  }
  return ok(out);
}

function sClient(ctx: Ctx, args: string[]): CmdResult {
  const connect = valueAfter(args, '-connect');
  if (connect === undefined) return fail(['s_client: -connect <host>:<port> is missing here (this terminal has no default host)', 's_client: Use -help for summary.']);
  const m = /^([^:\s]+|\[[^\]]+\])(?::(\d+))?$/.exec(connect);
  if (!m) return fail([`s_client: Invalid -connect argument: ${connect}`]);
  const host = m[1]!;
  const port = Number(m[2] ?? 443);
  const sni = valueAfter(args, '-servername') ?? host;
  if (!resolvesHere(ctx.s, host)) return fail([`BIO_lookup_ex:system lib:...: Name or service not known`, `connect:errno=0`]);
  const h = handshake(ctx.s, sni, port);
  if (h.kind === 'refused') return fail([`${host.includes(':') ? host : `${host}:${port}`}: Connection refused`, 'connect:errno=111']);
  if (h.kind === 'no-cert') return fail(['CONNECTED(00000003)', `${ctx.s.host}:error:0A000410:SSL routines:ssl3_read_bytes:sslv3 alert handshake failure`, '---', 'no peer certificate available', '---']);
  const chain = h.chain;
  const leaf = certInfo(ctx.s, chain[0]!)!;
  let code: number = verifyCode(ctx.s, chain, nowOf(ctx.s));
  const checkName = valueAfter(args, '-verify_hostname');
  if (code === 0 && checkName !== undefined && !covers(leaf.san, checkName)) code = 62;
  const infos = chain.map((b) => certInfo(ctx.s, b)).filter((x) => x !== null);
  const out: string[] = ['CONNECTED(00000003)'];
  // the verify callback, root first, as openssl prints it
  if (code === 20) {
    out.push(`depth=0 ${leaf.subject}`, 'verify error:num=20:unable to get local issuer certificate', 'verify return:1', `depth=0 ${leaf.subject}`, 'verify error:num=21:unable to verify the first certificate', 'verify return:1', `depth=0 ${leaf.subject}`, 'verify return:1');
  } else {
    out.push(`depth=2 ${CA_ROOT}`, 'verify return:1', `depth=1 ${CA_INTERMEDIATE}`, 'verify return:1', `depth=0 ${leaf.subject}`);
    if (code === 10) out.push('verify error:num=10:certificate has expired', `notAfter=${gmt(ctx.s, leaf.notAfter)}`, 'verify return:1', `depth=0 ${leaf.subject}`, `notAfter=${gmt(ctx.s, leaf.notAfter)}`);
    if (code === 9) out.push('verify error:num=9:certificate is not yet valid', `notBefore=${gmt(ctx.s, leaf.notBefore)}`, 'verify return:1', `depth=0 ${leaf.subject}`, `notBefore=${gmt(ctx.s, leaf.notBefore)}`);
    if (code === 62) out.push('verify error:num=62:hostname mismatch', 'verify return:1', `depth=0 ${leaf.subject}`);
    out.push('verify return:1');
  }
  if (args.includes('-brief')) {
    return { out: ['CONNECTION ESTABLISHED', 'Protocol version: TLSv1.3', 'Ciphersuite: TLS_AES_256_GCM_SHA384', `Peer certificate: ${leaf.subject}`, 'Hash used: SHA256', 'Signature type: ecdsa_secp256r1_sha256', `Verification: ${code === 0 ? 'OK' : VERIFY_TEXT[code]}`, 'Server Temp Key: X25519, 253 bits', 'DONE'], exit: 0 };
  }
  out.push('---', 'Certificate chain');
  infos.forEach((c, i) => {
    out.push(` ${i} s:${c.subject}`, `   i:${c.issuer}`, `   a:PKEY: id-ecPublicKey, ${i === 0 ? 256 : 384} (bit); sigalg: ecdsa-with-SHA384`, `   v:NotBefore: ${gmt(ctx.s, c.notBefore)}; NotAfter: ${gmt(ctx.s, c.notAfter)}`);
    if (args.includes('-showcerts')) out.push(...pemBlock(chain[i]!).replace(/\n$/, '').split('\n'));
  });
  out.push('---', 'Server certificate', ...pemBlock(chain[0]!).replace(/\n$/, '').split('\n'), `subject=${leaf.subject}`, `issuer=${leaf.issuer}`, '---', 'No client certificate CA names sent', 'Peer signing digest: SHA256', 'Peer signature type: ECDSA', 'Server Temp Key: X25519, 253 bits', '---', `SSL handshake has read ${1180 + chain.length * 1010} bytes and written 393 bytes`, `Verification${code === 0 ? ': OK' : ` error: ${VERIFY_TEXT[code]}`}`, '---', 'New, TLSv1.3, Cipher is TLS_AES_256_GCM_SHA384', 'Server public key is 256 bit', 'This TLS version forbids renegotiation.', 'Compression: NONE', 'Expansion: NONE', 'No ALPN negotiated', 'Early data was not sent', `Verify return code: ${code} (${VERIFY_TEXT[code]})`, '---', 'DONE');
  return { out, exit: 0 };
}

export const openssl: Command = (ctx, args, stdin) => {
  const [sub, ...rest] = args;
  if (sub === 'version' || sub === '-version') return ok(['OpenSSL 3.0.13 30 Jan 2024 (Library: OpenSSL 3.0.13 30 Jan 2024)']);
  if (sub === 'x509') return x509(ctx, rest, stdin);
  if (sub === 's_client') return sClient(ctx, rest);
  if (sub === undefined || sub === 'help' || sub === '-help') return ok(['help:', '', 'Standard commands (in this terminal)', 's_client          version           x509', '', 'Try openssl s_client -connect <host>:443, or openssl x509 -in <file> -noout -dates']);
  return fail([`Invalid command '${sub}'; type "help" for a list.`]);
};

// ---------------------------------------------------------------- certbot

/** One certificate certbot manages: its renewal file, the live paths and the webroot per name. */
interface Lineage {
  name: string;
  conf: string;
  cert: string;
  fullchain: string;
  privkey: string;
  chain: string;
  authenticator: string;
  webroot: Record<string, string>;
  /** webroot_path: the folder for a name the map does not list */
  webrootPath: string | null;
}

/** The lineages: one per /etc/letsencrypt/renewal/<name>.conf, read as certbot reads them. */
function lineages(s: SimState): Lineage[] {
  const out: Lineage[] = [];
  for (const p of Object.keys(s.fs).sort()) {
    const m = /^\/etc\/letsencrypt\/renewal\/([^/]+)\.conf$/.exec(p);
    const n = s.fs[p];
    if (!m || n?.type !== 'file') continue;
    const name = m[1]!;
    const l: Lineage = { name, conf: p, cert: `${LE}/live/${name}/cert.pem`, fullchain: `${LE}/live/${name}/fullchain.pem`, privkey: `${LE}/live/${name}/privkey.pem`, chain: `${LE}/live/${name}/chain.pem`, authenticator: 'webroot', webroot: {}, webrootPath: null };
    let section = '';
    for (const raw of (n.content ?? '').split('\n')) {
      const line = raw.replace(/#.*$/, '').trim();
      if (line === '') continue;
      if (line.startsWith('[')) {
        section = line;
        continue;
      }
      const kv = /^([^=]+?)\s*=\s*(.*)$/.exec(line);
      if (!kv) continue;
      const [k, v] = [kv[1]!, kv[2]!.trim()];
      if (section === '[[webroot_map]]') l.webroot[k.toLowerCase()] = v;
      else if (section === '') {
        if (k === 'cert' || k === 'fullchain' || k === 'privkey' || k === 'chain') l[k] = normalize(v);
      } else if (k === 'authenticator') l.authenticator = v;
      else if (k === 'webroot_path') l.webrootPath = v.split(',')[0]!.trim() || null;
    }
    out.push(l);
  }
  return out;
}

/** The certificate a lineage holds now (its cert file's first block), or null. */
function current(s: SimState, l: Lineage): { body: string; info: NonNullable<ReturnType<typeof certInfo>> } | null {
  const n = s.fs[l.cert];
  const body = n?.type === 'file' ? pemBodies(n.content ?? '')[0] : undefined;
  const info = body === undefined ? null : certInfo(s, body);
  return info && body !== undefined ? { body, info } : null;
}

const NOT_ROOT = ['The following error was encountered:', "[Errno 13] Permission denied: '/var/log/letsencrypt/.certbot.lock'", 'Either run as root, or set --config-dir, --work-dir, and --logs-dir to writeable paths.'];

const isoDate = (s: SimState, at: number): string => timeOf(s, '!%Y-%m-%d %H:%M:%S+00:00', at);

function certificates(ctx: Ctx): CmdResult {
  const all = lineages(ctx.s);
  if (all.length === 0) return ok([DEBUG_LOG, '', 'No certificates found.']);
  const out = [DEBUG_LOG, '', RULE, 'Found the following certs:'];
  const now = nowOf(ctx.s);
  for (const l of all) {
    const c = current(ctx.s, l);
    out.push(`  Certificate Name: ${l.name}`);
    if (!c) {
      out.push(`    (could not read ${l.cert}: this lineage is broken)`);
      continue;
    }
    const days = Math.floor((c.info.notAfter - now) / DAY);
    out.push(
      `    Serial Number: ${serialOf(c.body).toLowerCase().replace(/^0+/, '')}`,
      '    Key Type: ECDSA',
      `    Domains: ${c.info.san.join(' ')}`,
      `    Expiry Date: ${isoDate(ctx.s, c.info.notAfter)} (${c.info.notAfter < now ? 'INVALID: EXPIRED' : `VALID: ${days} day${days === 1 ? '' : 's'}`})`,
      `    Certificate Path: ${l.fullchain}`,
      `    Private Key Path: ${l.privkey}`,
    );
  }
  out.push(RULE);
  return ok(out);
}

/** Issue a certificate for `domains` into a lineage (new or existing): every name is checked by the CA
 *  first, through its webroot, or (webroot null: standalone) through certbot's own server on port 80.
 *  Returns the CA's problems, or the new certificate's expiry. */
function issue(ctx: Ctx, name: string, domains: string[], webroot: Record<string, string> | null, dry: boolean): { problems: { domain: string; type: string; detail: string }[] } | { notAfter: number } {
  const problems: { domain: string; type: string; detail: string }[] = [];
  for (const d of domains) {
    const dir = webroot === null ? null : own(webroot, d);
    const p = dir === undefined ? { type: 'unauthorized', detail: `no webroot for ${d}` } : acmeProblem(ctx.s, d, dir);
    if (p) problems.push({ domain: d, ...p });
  }
  if (problems.length > 0) return { problems };
  const now = nowOf(ctx.s);
  const notBefore = now - 3_600_000;
  const notAfter = notBefore + 90 * DAY;
  if (dry) return { notAfter };
  const tls = ctx.s.tls!;
  tls.issued += 1;
  const body = `MIIDzjCCA1SgAwIBAgISA${serialOf(`${name}#${tls.issued}#${now}`).slice(0, 18)}NinesSimulatedCert${tls.issued}`;
  tls.certs[body] = { subject: `CN = ${domains[0]}`, issuer: '', notBefore, notAfter, san: [...domains] };
  // the next version in the archive, and the live files pointing at it
  const archive = `${LE}/archive/${name}`;
  const versions = Object.keys(ctx.s.fs).filter((p) => p.startsWith(`${archive}/cert`) && /cert\d+\.pem$/.test(p)).map((p) => Number(/cert(\d+)\.pem$/.exec(p)![1]));
  const v = Math.max(0, ...versions) + 1;
  const key = `-----BEGIN PRIVATE KEY-----\nMIGHAgEAMBMGByqGSM49AgEGCCqGSM49AwEHBG0wawIBAQQgNinesSimulatedKey${name.length}v${v}\n-----END PRIVATE KEY-----\n`;
  const files: Record<string, string> = { cert: pemBlock(body), chain: pemBlock(CA_BODY), fullchain: pemBlock(body) + pemBlock(CA_BODY), privkey: key };
  for (const [k, text] of Object.entries(files)) {
    writeFile(ctx.s.fs, `${archive}/${k}${v}.pem`, text, undefined, now);
    writeFile(ctx.s.fs, `${LE}/live/${name}/${k}.pem`, text, undefined, now);
  }
  writeFile(ctx.s.fs, `${LE}/renewal/${name}.conf`, renewalConf(name, webroot, domains), undefined, now);
  return { notAfter };
}

/** A renewal file as certbot writes it: where the files are, and how to renew (webroot per name, or
 *  standalone: certbot's own server on port 80). */
export function renewalConf(name: string, webroot: Record<string, string> | null, domains: string[]): string {
  const first = webroot === null ? null : (own(webroot, domains[0] ?? '') ?? Object.values(webroot)[0] ?? '/var/www/html');
  const how = webroot === null || first === null ? ['authenticator = standalone', `server = ${ACME_SERVER}`, 'key_type = ecdsa'] : ['authenticator = webroot', `webroot_path = ${first},`, `server = ${ACME_SERVER}`, 'key_type = ecdsa', '[[webroot_map]]', ...domains.map((d) => `${d} = ${own(webroot, d) ?? first}`)];
  return [
    '# renew_before_expiry = 30 days',
    'version = 2.9.0',
    `archive_dir = ${LE}/archive/${name}`,
    `cert = ${LE}/live/${name}/cert.pem`,
    `privkey = ${LE}/live/${name}/privkey.pem`,
    `chain = ${LE}/live/${name}/chain.pem`,
    `fullchain = ${LE}/live/${name}/fullchain.pem`,
    '',
    '# Options used in the renewal process',
    '[renewalparams]',
    'account = 7c3e9a1f04b2d8e6a5c1f09b3d7e2a48',
    ...how,
    '',
  ].join('\n');
}

function problemLines(problems: { domain: string; type: string; detail: string }[], standalone = false): string[] {
  return [
    `Certbot failed to authenticate some domains (authenticator: ${standalone ? 'standalone' : 'webroot'}). The Certificate Authority reported these problems:`,
    ...problems.flatMap((p) => [`  Domain: ${p.domain}`, `  Type:   ${p.type}`, `  Detail: ${p.detail}`, '']),
    ...(standalone
      ? ['Hint: the CA could not reach certbot\'s temporary server on port 80. Nothing else may hold port 80 while it runs.', '']
      : ['Hint: the CA could not download the challenge file certbot put in the webroot. Each name must serve', '/.well-known/acme-challenge/ over http (port 80) from the folder given with --webroot-path/-w.', '']),
  ];
}

const PORT_80_TAKEN = 'Could not bind TCP port 80 because it is already in use by another process on this system (such as a web server). Please stop the program in question and then try again.';

function renew(ctx: Ctx, args: string[]): CmdResult {
  const dry = args.includes('--dry-run');
  const force = args.includes('--force-renewal') || args.includes('--renew-by-default');
  const only = valueAfter(args, '--cert-name');
  const all = lineages(ctx.s).filter((l) => only === undefined || l.name === only);
  if (only !== undefined && all.length === 0) return fail([DEBUG_LOG, `No certificate found with name ${only} (expected ${LE}/renewal/${only}.conf).`]);
  if (all.length === 0) return ok([DEBUG_LOG, '', 'No simulated renewals were attempted.']);
  const now = nowOf(ctx.s);
  const out = [DEBUG_LOG, ''];
  const done: string[] = [];
  const failed: string[] = [];
  const skipped: string[] = [];
  let parseFailures = 0;
  for (const l of all) {
    out.push(RULE, `Processing ${l.conf}`, RULE);
    const c = current(ctx.s, l);
    if (!c) {
      out.push(`Renewal configuration file ${l.conf} is broken: ${l.cert} holds no certificate. Skipping.`);
      failed.push(`${l.fullchain} (parsefail)`);
      parseFailures++;
      continue;
    }
    if (!dry && !force && c.info.notAfter - now > 30 * DAY) {
      out.push('Certificate not yet due for renewal', '');
      skipped.push(`${l.fullchain} expires on ${timeOf(ctx.s, '!%Y-%m-%d', c.info.notAfter)} (skipped)`);
      continue;
    }
    const standalone = l.authenticator === 'standalone';
    if (l.authenticator !== 'webroot' && !standalone) {
      out.push(`Could not choose appropriate plugin: The requested ${l.authenticator} plugin does not appear to be installed`, '');
      failed.push(`${l.fullchain} (failure)`);
      continue;
    }
    const domains = c.info.san;
    if (standalone && ctx.s.services['nginx']?.state === 'active') {
      out.push(PORT_80_TAKEN, `Failed to renew certificate ${l.name} with error: Could not bind TCP port 80.`, '');
      failed.push(`${l.fullchain} (failure)`);
      continue;
    }
    const webroot: Record<string, string> = {};
    for (const d of domains) {
      const w = own(l.webroot, d) ?? l.webrootPath;
      if (w !== null && w !== undefined) webroot[d] = w;
    }
    out.push(`${dry ? 'Simulating renewal of' : 'Renewing'} an existing certificate for ${andList(domains)}`, '');
    const r = issue(ctx, l.name, domains, standalone ? null : webroot, dry);
    if ('problems' in r) {
      out.push(...problemLines(r.problems, standalone), `Failed to renew certificate ${l.name} with error: Some challenges have failed.`, '');
      failed.push(`${l.fullchain} (failure)`);
    } else done.push(`${l.fullchain} (success)`);
  }
  out.push(RULE);
  if (skipped.length > 0) out.push('The following certificates are not due for renewal yet:', ...skipped.map((x) => `  ${x}`));
  if (done.length > 0) out.push(`Congratulations, all ${dry ? 'simulated ' : ''}renewals succeeded: `, ...done.map((x) => `  ${x}`));
  if (failed.length > 0) out.push(`${done.length > 0 ? 'The following' : 'All'} ${dry ? 'simulated ' : ''}renewals failed${done.length > 0 ? ':' : '. The following certificates could not be renewed:'}`, ...failed.map((x) => `  ${x}`));
  if (done.length === 0 && failed.length === 0) out.push('No renewals were attempted.');
  out.push(RULE);
  if (failed.length > 0) return { out: [...out, `${failed.length - parseFailures} renew failure(s), ${parseFailures} parse failure(s)`], exit: 1, fail: true };
  return ok(out);
}

const andList = (xs: readonly string[]): string => (xs.length <= 1 ? (xs[0] ?? '') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`);

function certonly(ctx: Ctx, args: string[]): CmdResult {
  if (args.includes('--nginx') || args.includes('--apache')) return pluginMissing(args.includes('--nginx') ? 'nginx' : 'apache');
  const standalone = args.includes('--standalone') && !args.includes('--webroot');
  if (standalone) {
    if (ctx.s.services['nginx']?.state === 'active') return fail([DEBUG_LOG, PORT_80_TAKEN]);
  } else if (!args.includes('--webroot')) {
    return fail([DEBUG_LOG, 'How would you like to authenticate with the ACME CA?', RULE, '1: Spin up a temporary webserver (standalone)', '2: Place files in webroot directory (webroot)', RULE, 'Missing command line flag or config entry for this setting: say how, with --webroot -w <folder> (or --standalone).']);
  }
  // -w applies to the -d that follow it, as in certbot; -d takes a name or a comma-separated list
  const domains: string[] = [];
  const webroot: Record<string, string> = {};
  let w: string | null = null;
  for (let i = 0; i < args.length; i++) {
    const a = args[i]!;
    const v = args[i + 1];
    if ((a === '-w' || a === '--webroot-path') && v !== undefined) {
      w = normalize(abs(ctx, v));
      i++;
    } else if ((a === '-d' || a === '--domains' || a === '--domain') && v !== undefined) {
      for (const d of v.split(',').map((x) => x.trim().toLowerCase()).filter((x) => x !== '')) {
        if (!/^[a-z0-9.*-]+$/.test(d)) return fail([DEBUG_LOG, `Requested domain ${d} is not a FQDN because it contains an invalid character.`]);
        if (!domains.includes(d)) domains.push(d);
        if (w !== null) webroot[d] = w;
        else if (!standalone) return fail([DEBUG_LOG, `Missing command line flag or config entry for this setting: Input the webroot for ${d}: (give -w <folder> before -d)`]);
      }
      i++;
    } else if (a === '--cert-name') i++;
  }
  if (domains.length === 0) return fail([DEBUG_LOG, 'Please specify --domains, or --installer that will help in domain names autodiscovery, or --cert-name for an existing certificate name.']);
  const dry = args.includes('--dry-run');
  const named = valueAfter(args, '--cert-name');
  const all = lineages(ctx.s);
  // which lineage: the one named, else one with exactly these names, else one these names extend
  const same = (l: Lineage) => {
    const c = current(ctx.s, l);
    return c !== null && c.info.san.length === domains.length && c.info.san.every((d) => domains.includes(d));
  };
  const within = (l: Lineage) => {
    const c = current(ctx.s, l);
    return c !== null && c.info.san.every((d) => domains.includes(d));
  };
  let target = named !== undefined ? all.find((l) => l.name === named) : all.find(same);
  let verb = 'Renewing an existing certificate';
  if (target === undefined && named === undefined) {
    const sub = all.find(within);
    if (sub) {
      if (!args.includes('--expand')) {
        const c = current(ctx.s, sub)!;
        return fail([DEBUG_LOG, `You have an existing certificate that contains a portion of the domains you requested (ref: ${sub.conf})`, '', `It contains these names: ${c.info.san.join(', ')}`, '', `You requested these names for the new certificate: ${domains.join(', ')}.`, '', 'Do you want to expand and replace this existing certificate with the new certificate?', 'Missing command line flag or config entry for this setting: say so with --expand (or name it with --cert-name).']);
      }
      target = sub;
    }
  }
  if (target !== undefined) {
    const c = current(ctx.s, target);
    if (c && same(target) && !dry && !args.includes('--force-renewal') && c.info.notAfter - nowOf(ctx.s) > 30 * DAY) {
      return ok([DEBUG_LOG, 'Certificate not yet due for renewal; no action taken.', `(${target.fullchain} is valid until ${timeOf(ctx.s, '!%Y-%m-%d', c.info.notAfter)}; --force-renewal renews it anyway)`]);
    }
  } else verb = 'Requesting a certificate';
  const name = target?.name ?? named ?? freeName(ctx.s, domains[0]!);
  const r = issue(ctx, name, domains, standalone ? null : webroot, dry);
  const head = [DEBUG_LOG, `${dry ? 'Simulating a certificate request' : verb} for ${andList(domains)}`, ''];
  if ('problems' in r) return { out: [...head, ...problemLines(r.problems, standalone), 'Some challenges have failed.'], exit: 1, fail: true };
  if (dry) return ok([...head, 'The dry run was successful.']);
  const timer = ctx.s.services['certbot.timer'];
  return ok([
    ...head,
    'Successfully received certificate.',
    `Certificate is saved at: ${LE}/live/${name}/fullchain.pem`,
    `Key is saved at:         ${LE}/live/${name}/privkey.pem`,
    `This certificate expires on ${timeOf(ctx.s, '!%Y-%m-%d', r.notAfter)}.`,
    'These files will be updated when the certificate renews.',
    '',
    'NEXT STEPS:',
    '- The web server still has the old certificate in memory: reload it to serve this one.',
    timer && timer.enabled && timer.state === 'active' ? '- certbot.timer renews certificates in the background.' : '- Nothing renews this certificate in the background yet: see systemctl list-timers --all.',
    RULE,
  ]);
}

/** A new lineage's name: the first domain, or with -0001 when that is taken. */
function freeName(s: SimState, first: string): string {
  let name = first;
  for (let i = 1; s.fs[`${LE}/renewal/${name}.conf`] !== undefined; i++) name = `${first}-${String(i).padStart(4, '0')}`;
  return name;
}

const pluginMissing = (p: string): CmdResult => fail([DEBUG_LOG, `Could not choose appropriate plugin: The requested ${p} plugin does not appear to be installed`, `The requested ${p} plugin does not appear to be installed`]);

export const certbot: Command = (ctx, args) => {
  if (args.includes('--version') || args.includes('-v') && args.length === 1) return ok(['certbot 2.9.0']);
  if (args.includes('-h') || args.includes('--help') || args[0] === 'help') {
    return ok(['certbot [SUBCOMMAND] [options] [-d DOMAIN] [-d DOMAIN] ...', '', 'Certbot can obtain and install HTTPS/TLS/SSL certificates. In this terminal:', '', '  certificates    Display information about certificates you have from Certbot', '  renew           Renew all previously obtained certificates that are near expiry', '  certonly        Obtain or renew a certificate, but do not install it', '', '  --dry-run       Test "renew" or "certonly" without saving any certificates to disk', '  --webroot -w    Place files in a server\'s webroot folder for authentication', '  -d DOMAINS      Comma-separated list of domains to obtain a certificate for', '  --expand        Replace an existing certificate with one that has more names', '  --cert-name     The name of the certificate (see certbot certificates)']);
  }
  const sub = args[0]?.startsWith('-') ? undefined : args[0];
  const rest = sub === undefined ? args : args.slice(1);
  if (!ctx.root) return fail(NOT_ROOT);
  if (sub === 'certificates') return certificates(ctx);
  if (sub === 'renew') return renew(ctx, rest);
  if (sub === 'certonly') return certonly(ctx, rest);
  if (sub === undefined || sub === 'run' || sub === 'install') {
    if (rest.includes('--nginx') || rest.includes('--apache')) return pluginMissing(rest.includes('--nginx') ? 'nginx' : 'apache');
    return fail([DEBUG_LOG, 'Certbot doesn\'t know how to automatically configure the web server on this system. However, it can still get a certificate for you: run "certbot certonly" to do so.']);
  }
  if (sub === 'delete' || sub === 'revoke') return fail([DEBUG_LOG, `certbot ${sub}: not here. Nothing in this ticket needs a certificate ${sub === 'delete' ? 'deleted' : 'revoked'}.`]);
  return fail([`certbot: error: unrecognized arguments: ${sub}`, 'usage: certbot [SUBCOMMAND] [options] [-d DOMAIN] [-d DOMAIN] ...']);
};

/** The commands, for commands.ts (only in a build with the release flag certQuest). */
export const TLS_COMMANDS: Record<string, Command> = { openssl, certbot };
