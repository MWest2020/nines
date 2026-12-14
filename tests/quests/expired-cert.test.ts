// The expired certificate (release flag certQuest; DESIGN.md, The expired certificate), played in the
// simulator on the real content with the flag on: the quest in the bundle and Bas's offer, a good play,
// the lessons on the way (nginx serves what it read at its last reload, a certificate covers only its
// names, certbot needs root and --expand), the hints, the damage event, and the build with the flag off.

import { describe, expect, it } from 'vitest';
import type { ContentBundle, QuestEntry } from '../../src/content/types';
import { releaseFlags } from '../../src/core/flags';
import { createTranslator } from '../../src/core/i18n';
import { stateOf } from '../../src/core/game';
import { newGame } from '../../src/core/save';
import { conversation } from '../../src/core/talk';
import { createSession, run, saveFile, type RunResult, type Session } from '../../src/sim/session';
import { loadContent } from '../../tools/content/load';
import { CONTENT_DIR, SCHEMA_DIR } from '../helpers';

let cached: ContentBundle | null = null;
const bundle = (): ContentBundle => {
  if (!cached) {
    const r = loadContent(CONTENT_DIR, SCHEMA_DIR, { release: releaseFlags(['certQuest']) });
    if (!r.bundle) throw new Error(r.errors.join('\n'));
    cached = r.bundle;
  }
  return cached;
};
const ID = 'expired-cert';
const SITE = 'juniorvillage.example.test';
const WWW = `www.${SITE}`;
const LIVE = `/etc/letsencrypt/live/${SITE}`;
const EXPAND = `sudo certbot certonly --webroot -w /var/www/village -d ${SITE} -d ${WWW} --expand`;
const quest = (): QuestEntry => bundle().quests.find((q) => q.id === ID)!;
const open = (hintBoost = 0): Session => createSession(quest().scenario!, { t: createTranslator(bundle().locales, 'en'), hintBoost, packages: bundle().packages });
const sh = (s: Session, line: string): string => run(s, line).out.join('\n');
const done = (r: RunResult): string[] => r.objectives.filter((o) => o.done).map((o) => o.id);
const hintsOf = (r: RunResult): string[] => r.hints.map((h) => h.replace(`quest.${ID}.`, ''));
const file = (s: Session, p: string): string => (s.state.fs[p] as { content: string }).content;

describe('the expired certificate in the bundle', () => {
  it('is a junior quest behind the flag, given by Bas after his first outage, on rack JV-A2', () => {
    expect(quest().quest).toMatchObject({ release: 'certQuest', giver: 'bas', stage: 'junior', requires: ['service-down'], start: { map: 'server-room', object: 'rack-web-02' } });
    const room = bundle().maps.find((m) => m.id === 'server-room')!;
    expect(JSON.stringify(room)).toContain('"rack-web-02"');
    const g = newGame('en', 1);
    expect(stateOf(g, bundle(), ID)).toBe('locked');
    expect(conversation(g, bundle(), 'bas')?.offer).toBe('service-down');
    g.quests['service-down'] = 'done';
    expect(stateOf(g, bundle(), ID)).toBe('available');
    expect(conversation(g, bundle(), 'bas')?.offer).toBe(ID);
  });

  it('is left out of a build with the flag off: the quest, its rack terminal and the commands\' help', () => {
    const off = loadContent(CONTENT_DIR, SCHEMA_DIR, { release: releaseFlags([]) });
    expect(off.errors).toEqual([]);
    const text = JSON.stringify(off.bundle);
    expect(text).not.toMatch(/expired-cert|juniorvillage|rack-web-02|certbot|letsencrypt/i);
    // the server room is the room without the flag: the same tiles, one object fewer
    const on = bundle().maps.find((m) => m.id === 'server-room')!;
    const was = off.bundle!.maps.find((m) => m.id === 'server-room')!;
    expect(JSON.stringify(was).length).toBeLessThan(JSON.stringify(on).length);
    expect(JSON.stringify(on).replace(/,?\{[^{}]*"rack-web-02"[^{}]*(\{[^{}]*\}[^{}]*)*\}/, '')).toContain('"rack-web-01"');
  });
});

describe('playing the expired certificate', () => {
  it('a good play wins within par', () => {
    const s = open();
    for (const line of ['cat ~/ticket.txt', `curl -I https://${SITE}`, 'sudo certbot certificates', EXPAND, 'sudo systemctl reload nginx']) run(s, line);
    const r = run(s, 'sudo systemctl enable --now certbot.timer');
    expect(done(r)).toEqual(['site', 'www', 'timer']);
    expect(r.won).toBe(true);
    expect(s.state.counters.commands).toBeLessThanOrEqual(quest().scenario!.par!);
  });

  it('shows the problem the way a browser and openssl see it', () => {
    const s = open();
    expect(sh(s, `curl https://${SITE}`)).toContain('curl: (60) SSL certificate problem: certificate has expired');
    const c = sh(s, `openssl s_client -connect ${SITE}:443`);
    expect(c).toContain('verify error:num=10:certificate has expired');
    expect(c).toContain('Verify return code: 10 (certificate has expired)');
    // the pipe: s_client's certificate into x509, as people type it
    expect(sh(s, 'openssl s_client -connect localhost:443 | openssl x509 -noout -enddate')).toMatch(/^notAfter=\w{3} [ \d]\d \d\d:\d\d:\d\d 2026 GMT$/);
    const x = sh(s, `openssl x509 -in ${LIVE}/cert.pem -noout -subject -dates -ext subjectAltName`);
    expect(x).toContain(`subject=CN = ${SITE}`);
    expect(x).toContain('X509v3 Subject Alternative Name: \n    DNS:juniorvillage.example.test');
    expect(x).not.toContain('DNS:www.');
    expect(run(s, `openssl x509 -in ${LIVE}/cert.pem -noout -checkend 0`).exit).toBe(1);
    expect(sh(s, 'sudo certbot certificates')).toContain('(INVALID: EXPIRED)');
    expect(sh(s, 'systemctl list-timers --all')).toMatch(/n\/a +n\/a .* certbot\.timer +certbot\.service/);
    expect(sh(s, 'ss -tlnp')).toContain('0.0.0.0:443');
  });

  it('certbot needs root, and a renewal is not served until nginx reloads', () => {
    const s = open();
    const notRoot = run(s, 'certbot renew');
    expect(notRoot.exit).toBe(1);
    expect(notRoot.out.join('\n')).toContain('Either run as root');
    // a dry run changes nothing
    expect(sh(s, 'sudo certbot renew --dry-run')).toContain('Congratulations, all simulated renewals succeeded');
    expect(file(s, `${LIVE}/cert.pem`)).toContain('OldCertNotRealAtAll01');
    const renewed = run(s, 'sudo certbot renew');
    expect(renewed.out.join('\n')).toContain('Congratulations, all renewals succeeded');
    expect(file(s, `${LIVE}/cert.pem`)).not.toContain('OldCertNotRealAtAll01');
    expect(s.state.fs[`/etc/letsencrypt/archive/${SITE}/cert2.pem`]).toBeDefined();
    // the files are new, the server is not: the lesson
    expect(done(renewed)).toEqual([]);
    expect(hintsOf(renewed)).toContain('hint.reload');
    expect(sh(s, `curl https://${SITE}`)).toContain('certificate has expired');
    const reloaded = run(s, 'sudo systemctl reload nginx');
    expect(done(reloaded)).toEqual(['site']);
    expect(sh(s, `openssl s_client -connect ${SITE}:443`)).toContain('Verify return code: 0 (ok)');
    // and renewing again is not due
    expect(sh(s, 'sudo certbot renew')).toContain('Certificate not yet due for renewal');
  });

  it('www needs a certificate with www in it: certbot asks for --expand, then nginx reloads', () => {
    const s = open();
    for (const line of ['sudo certbot renew', 'sudo systemctl reload nginx']) run(s, line);
    expect(sh(s, `curl https://${WWW}`)).toContain(`SSL: no alternative certificate subject name matches target host name '${WWW}'`);
    // s_client checks the name only when asked
    expect(sh(s, `openssl s_client -connect ${WWW}:443 -verify_hostname ${WWW}`)).toContain('Verify return code: 62 (hostname mismatch)');
    const ask = run(s, EXPAND.replace(' --expand', ''));
    expect(ask.exit).toBe(1);
    expect(ask.out.join('\n')).toContain('--expand');
    const got = run(s, EXPAND);
    expect(got.out.join('\n')).toContain('Successfully received certificate.');
    expect(sh(s, `openssl x509 -in ${LIVE}/cert.pem -noout -ext subjectAltName`)).toContain(`DNS:${SITE}, DNS:${WWW}`);
    expect(file(s, `/etc/letsencrypt/renewal/${SITE}.conf`)).toContain(`${WWW} = /var/www/village`);
    expect(done(run(s, 'sudo systemctl reload nginx'))).toEqual(['site', 'www']);
  });

  it('the CA cannot check a name when port 80 does not serve the webroot', () => {
    const s = open();
    // the wrong folder: the challenge file is not where nginx looks
    const wrong = run(s, `sudo certbot certonly --webroot -w /var/www/html -d ${SITE} -d ${WWW} --expand`);
    expect(wrong.exit).toBe(1);
    expect(wrong.out.join('\n')).toMatch(/Type: {3}unauthorized\n {2}Detail: .*\.well-known\/acme-challenge\/\S+: 404/);
    // nothing on port 80 at all
    run(s, 'sudo systemctl stop nginx');
    const refused = run(s, 'sudo certbot renew');
    expect(refused.out.join('\n')).toContain('Connection refused');
    expect(refused.out.join('\n')).toContain('1 renew failure(s)');
    expect(file(s, `${LIVE}/cert.pem`)).toContain('OldCertNotRealAtAll01');
  });

  it('nginx pointed at cert.pem alone sends no intermediate: an incomplete chain', () => {
    const s = open();
    for (const line of ['sudo certbot renew']) run(s, line);
    run(s, 'edit /etc/nginx/sites-enabled/village');
    saveFile(s, '/etc/nginx/sites-enabled/village', file(s, '/etc/nginx/sites-enabled/village').replace(`${SITE}/fullchain.pem`, `${SITE}/cert.pem`));
    const r = run(s, 'sudo systemctl reload nginx');
    expect(done(r)).toEqual([]);
    expect(sh(s, `curl https://${SITE}`)).toContain('unable to get local issuer certificate');
    expect(sh(s, `openssl s_client -connect ${SITE}:443`)).toContain('verify error:num=20:unable to get local issuer certificate');
  });

  it('turning the timer on is the third objective, and needs root', () => {
    const s = open();
    expect(run(s, 'systemctl enable --now certbot.timer').out.join('\n')).toContain('Access denied');
    const r = run(s, 'sudo systemctl enable --now certbot.timer');
    expect(r.out.join('\n')).toContain('timers.target.wants/certbot.timer');
    expect(done(r)).toEqual(['timer']);
    expect(sh(s, 'systemctl status certbot.timer')).toContain('Active: active (waiting)');
    // a timer is no process and listens nowhere
    expect(sh(s, 'ps aux')).not.toContain('certbot.timer');
  });

  it('hints point the way: look first, then who renews, then reload, www and the timer', () => {
    const s = open();
    let r = run(s, 'ls');
    for (const line of ['pwd', 'ls /etc']) r = run(s, line);
    expect(hintsOf(r)).toContain('hint.look');
    for (const line of [`curl https://${SITE}`, 'date']) r = run(s, line);
    expect(hintsOf(r)).toContain('hint.who');
    for (const line of ['sudo certbot certificates', 'ls /etc/letsencrypt']) r = run(s, line);
    expect(hintsOf(r)).toContain('hint.renew');
    for (const line of ['sudo certbot renew', 'sudo systemctl reload nginx']) r = run(s, line);
    expect(hintsOf(r)).toContain('hint.www');
    for (const line of [EXPAND, 'sudo systemctl reload nginx']) r = run(s, line);
    expect(hintsOf(r)).toContain('hint.timer');
  });

  it('deleting certbot\'s files for the site costs a re-setup and puts the machine back', () => {
    const s = open();
    const r = run(s, `sudo rm /etc/letsencrypt/renewal/${SITE}.conf`);
    expect(r.events.map((e) => e.id)).toContain('certs-gone');
    expect(s.state.fs[`/etc/letsencrypt/renewal/${SITE}.conf`]).toBeDefined();
  });
});
