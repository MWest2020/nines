// Senior Metropolis (DESIGN.md, Senior Metropolis), on the real content files: the gate and the
// road, the map and its buildings, the two companies that hire you (interview, job title in the
// save, assignment chains played in the simulator), the SOC shift, the data centre, mentoring and
// the cafés.

import { describe, expect, it } from 'vitest';
import type { QuestEntry, ScenarioSpec } from '../../src/content/types';
import { completeQuest, type Rules, startQuest, stateOf, townOpen } from '../../src/core/game';
import { jobsHeld } from '../../src/core/jobs';
import { progressEnv } from '../../src/core/progress';
import { newGame, type GameState } from '../../src/core/save';
import { conversation } from '../../src/core/talk';
import { compile, test } from '../../src/rules/expr';
import { PROGRESS_FACTS } from '../../src/rules/registries';
import { createSession, run, type RunResult, saveFile, type Session } from '../../src/sim/session';
import { openMaps, readMap } from '../../src/world/grid';
import { content, t } from '../helpers';

const quest = (id: string): QuestEntry => {
  const q = content().quests.find((x) => x.id === id);
  if (!q) throw new Error(`no quest ${id}`);
  return q;
};
const scenario = (id: string): ScenarioSpec => quest(id).scenario!;
const open = (id: string): Session => createSession(scenario(id), { t });
const rules = (): Rules => content();
const done = (r: RunResult) => r.objectives.filter((o) => o.done).map((o) => o.id);
const ids = (r: RunResult) => r.events.map((e) => e.id);
const file = (s: Session, p: string) => (s.state.fs[p] as { content: string }).content;
const worlds = () => content().maps.map((m) => readMap(m.id, m.map));
const world = (id: string) => worlds().find((w) => w.id === id)!;
const holds = (src: string, g: GameState) => test(compile(src, PROGRESS_FACTS), progressEnv(g, content().quests.map((q) => q.quest)));

/** A save that has reached Senior Metropolis: both gates won, a path chosen. */
const metropolis = (extra: Partial<GameState> = {}): GameState => ({
  ...newGame('en', 11, false), // an early player: the road, not the supporter gate
  path: 'sre',
  quests: { 'rate-limiter-interview': 'done', 'url-shortener': 'done', 'ticket-booking-interview': 'done' },
  ...extra,
});
const finish = (g: GameState, id: string): GameState => {
  const r = completeQuest(startQuest(g, rules(), id).game, rules(), id);
  if (!r.ok) throw new Error(`${id}: ${r.reason}`);
  return r.game;
};

const BUILDINGS = ['stuiverstroom-office', 'conflictmarker', 'rackwerf-office', 'datacenter-mx', 'soc-uilenwacht', 'kernel-koffie', 'exit-0-arcade', 'prompt-tower'];

describe('the road to Senior Metropolis', () => {
  it("opens with Noor's interview at Medior City's east end, after the URL shortener and a chosen path", () => {
    const city = metropolis({ quests: { 'rate-limiter-interview': 'done' }, path: null });
    expect(stateOf(city, rules(), 'ticket-booking-interview')).toBe('locked');
    const ready = { ...city, path: 'sre', quests: { ...city.quests, 'url-shortener': 'done' as const } };
    expect(stateOf(ready, rules(), 'ticket-booking-interview')).toBe('available');
    expect(townOpen(ready, rules(), 'senior')).toBe(false);
    expect(townOpen(metropolis(), rules(), 'senior')).toBe(true);
    // the gate doors on the boulevard lead to the Metropolis, and back
    const gates = world('medior-city').objects.filter((o) => o.type === 'door' && o.props.town === 'senior');
    expect(gates.map((d) => d.props.to_map)).toEqual(['senior-metropolis', 'senior-metropolis', 'senior-metropolis']);
    expect(world('medior-city').objects.find((o) => o.name === 'gate-senior')?.type).toBe('spawn');
  });
  it('keeps the Metropolis and its buildings out of reach until the gate is won, and opens all of them after', () => {
    const shut = openMaps(worlds(), (town) => townOpen(metropolis({ quests: { 'rate-limiter-interview': 'done' } }), rules(), town));
    for (const id of ['senior-metropolis', ...BUILDINGS]) expect(shut.has(id), id).toBe(false);
    const open_ = openMaps(worlds(), (town) => townOpen(metropolis(), rules(), town));
    for (const id of ['senior-metropolis', ...BUILDINGS]) expect(open_.has(id), id).toBe(true);
  });
});

describe('the map', () => {
  it('is denser than Medior City: seven buildings with a door, a name plate and an interior with something in it', () => {
    const m = world('senior-metropolis');
    expect([m.width, m.height]).toEqual([52, 40]);
    const doors = m.objects.filter((o) => o.type === 'door' && o.props.to_map !== 'medior-city');
    expect(doors.map((d) => d.props.to_map).sort()).toEqual([...BUILDINGS].sort());
    for (const d of doors) {
      // a name plate within three tiles (the validator's rule, checked again here by hand)
      const plate = m.objects.find((o) => o.type === 'sign' && /^sign\.[a-z0-9-]+\.label$/.test(o.props.title ?? '') && Math.abs(o.x - d.x) <= 3 && Math.abs(o.y - d.y) <= 3);
      expect(plate, d.name).toBeDefined();
      const inside = world(d.props.to_map!);
      expect(inside.objects.some((o) => o.type === 'door' && o.props.to_map === 'senior-metropolis'), d.props.to_map).toBe(true);
      expect(inside.objects.some((o) => o.type === 'sign' || /^npc-\d+$/.test(o.name)), d.props.to_map).toBe(true);
    }
    // a taxi stand of its own: the third stop
    expect(m.objects.find((o) => o.type === 'taxi')?.props.town).toBe('senior');
  });
  it('the data centre names its racks MX-<row><n> and its hosts <role>-<nn>, with badge readers, a man-trap, a cage and the visitor log to read', () => {
    const dc = world('datacenter-mx');
    const racks = dc.objects.filter((o) => o.type === 'sign' && o.props.rack);
    expect(racks.map((r) => r.props.rack)).toEqual(['MX-A1', 'MX-A2', 'MX-A3', 'MX-A4', 'MX-A5', 'MX-A6', 'MX-B1', 'MX-B2', 'MX-B3', 'MX-B4']);
    for (const r of racks) for (const h of r.props.hosts!.split(', ')) expect(h).toMatch(/^[a-z][a-z0-9]*(-[a-z0-9]+)*-\d{2}$/);
    const texts = dc.objects.filter((o) => o.type === 'sign' && o.props.text).map((o) => o.props.text);
    expect(texts).toEqual(expect.arrayContaining(['sign.datacenter-mx.badge-outer', 'sign.datacenter-mx.badge-inner', 'sign.datacenter-mx.badge-cage', 'sign.datacenter-mx.visitor-log', 'sign.datacenter-mx.cameras', 'sign.datacenter-mx.rules']));
    const en = content().locales.en;
    for (const w of ['man-trap', 'visitor', 'cage', 'tailgating']) expect(texts.map((k) => en[k!]).join(' ').toLowerCase(), w).toContain(w);
  });
});

describe('companies that hire you', () => {
  it('two fictional companies, each with an interview in its building, a job title and an assignment chain', () => {
    const { companies } = content().companies;
    expect(companies.map((c) => [c.id, c.map, c.interview, c.assignments])).toEqual([
      ['stuiverstroom', 'stuiverstroom-office', 'stuiverstroom-interview', ['login-ratelimit', 'audit-trail']],
      ['rackwerf', 'rackwerf-office', 'rackwerf-interview', ['tenant-firewall', 'badge-audit']],
    ]);
    for (const c of companies) {
      expect(quest(c.interview).battle, c.id).toBeDefined();
      for (const a of c.assignments) expect(quest(a).scenario, a).toBeDefined();
    }
  });
  it('winning the interview hires you: the job is in the save, its title on the Certificates screen, and the assignments open in order', () => {
    let g = metropolis();
    expect(stateOf(g, rules(), 'login-ratelimit')).toBe('locked');
    expect(holds('hired("stuiverstroom")', g)).toBe(false);
    const r = completeQuest(startQuest(g, rules(), 'stuiverstroom-interview').game, rules(), 'stuiverstroom-interview');
    expect(r.ok && r.reward.job).toBe('stuiverstroom');
    g = r.ok ? r.game : g;
    expect(g.jobs).toEqual(['stuiverstroom']);
    expect(jobsHeld(g, content())).toEqual([{ company: 'stuiverstroom', name: 'company.stuiverstroom.name', title: 'company.stuiverstroom.title' }]);
    expect(content().locales.en['company.stuiverstroom.title']).toBe('Senior Payments Engineer');
    expect(holds('hired("stuiverstroom")', g)).toBe(true);
    expect(stateOf(g, rules(), 'login-ratelimit')).toBe('available');
    expect(stateOf(g, rules(), 'audit-trail')).toBe('locked');
    g = finish(g, 'login-ratelimit');
    expect(stateOf(g, rules(), 'audit-trail')).toBe('available');
    // the other company's work needs its own job
    expect(stateOf(g, rules(), 'tenant-firewall')).toBe('locked');
    g = finish(g, 'rackwerf-interview');
    expect(g.jobs).toEqual(['stuiverstroom', 'rackwerf']);
    expect(stateOf(g, rules(), 'tenant-firewall')).toBe('available');
    // hired once: replaying nothing hires twice
    expect(completeQuest(g, rules(), 'rackwerf-interview').ok).toBe(false);
  });
  it('Anouk and Kees offer the interview, then the work', () => {
    const g = metropolis();
    expect(conversation(g, content(), 'anouk')).toMatchObject({ offer: 'stuiverstroom-interview', battle: 'stuiverstroom-interview' });
    const hired = finish(g, 'stuiverstroom-interview');
    expect(conversation(hired, content(), 'anouk')?.offer).toBe('login-ratelimit');
    expect(conversation(g, content(), 'kees')).toMatchObject({ offer: 'rackwerf-interview', battle: 'rackwerf-interview' });
  });
});

describe('Stuiverstroom: limit the logins (nginx)', () => {
  const CONF = '/etc/nginx/conf.d/payments.conf';
  const fixed = (s: Session, realIp = true) =>
    file(s, CONF)
      .replace('server {', `${realIp ? 'set_real_ip_from 10.40.0.0/24;\nreal_ip_header X-Forwarded-For;\n' : ''}limit_req_zone $binary_remote_addr zone=login:10m rate=10r/m;\nlimit_req_status 429;\nserver {`)
      .replace('location /api/login {', 'location /api/login {\n    limit_req zone=login burst=5 nodelay;');
  it('is played: real client address, a zone, the limit on the login, 429, tested and reloaded', () => {
    const s = open('login-ratelimit');
    expect(run(s, 'nginx -t').exit).toBe(0);
    saveFile(s, CONF, fixed(s));
    expect(run(s, 'nginx -t').exit).toBe(0);
    expect(done(run(s, 'ls'))).toEqual(['real-ip', 'zone', 'login', 'status']);
    const r = run(s, 'nginx -s reload');
    expect(r.won).toBe(true);
    expect(ids(r)).toEqual([]);
  });
  it('without the real client address the limit hits everyone, and a restart drops payments', () => {
    const s = open('login-ratelimit');
    saveFile(s, CONF, fixed(s, false));
    const r = run(s, 'systemctl reload nginx');
    expect(ids(r)).toContain('everyone');
    expect(r.won).toBe(false);
    expect(ids(run(s, 'systemctl restart nginx'))).toContain('restart');
  });
  it('what counts is what nginx runs: a reload before the edit loads nothing new, a reload after it does', () => {
    const s = open('login-ratelimit');
    run(s, 'systemctl reload nginx');
    saveFile(s, CONF, fixed(s));
    const r = run(s, 'ls');
    expect(done(r)).not.toContain('live');
    expect(r.won).toBe(false);
    expect(run(s, 'systemctl reload nginx').won).toBe(true);
  });
  it('a limit inside the server block but outside http fails nginx -t, and nothing goes live', () => {
    const s = open('login-ratelimit');
    saveFile(s, CONF, file(s, CONF).replace('location /api/login {', 'location /api/login {\n    limit_req zone=login burst=5 nodelay'));
    expect(run(s, 'nginx -t').exit).not.toBe(0);
    expect(run(s, 'systemctl reload nginx').won).toBe(false);
  });
});

describe('Stuiverstroom: an audit trail nobody can erase (cloud IAM)', () => {
  it('is played: narrow policies attached, the broad one detached, the auditors given read, the change noted', () => {
    const s = open('audit-trail');
    run(s, 'cloud iam attach audit-append --role payments-api');
    run(s, 'cloud iam attach exports-write --role payments-api');
    let r = run(s, 'cloud iam detach ledger-admin --role payments-api');
    expect(done(r)).toEqual(['writes', 'erase']);
    expect(ids(r)).toEqual([]);
    r = run(s, 'cloud iam attach audit-read --role auditor');
    expect(done(r)).toEqual(['writes', 'erase', 'auditors']);
    r = saveFile(s, '/home/dev/change.txt', `${file(s, '/home/dev/change.txt')}payments-api: ledger-admin detached, audit-append and exports-write attached; auditor: audit-read.\n`);
    expect(r.won).toBe(true);
  });
  it('taking ledger-admin away first stops the audit trail, and deleting a bucket resets the machine', () => {
    const s = open('audit-trail');
    expect(ids(run(s, 'cloud iam detach ledger-admin --role payments-api'))).toContain('stopped');
    const t2 = open('audit-trail');
    const r = run(t2, 'cloud buckets delete ledger-exports');
    expect(ids(r)).toContain('gone');
  });
});

describe('Rackwerf: a tenant\'s open database (OpenTofu)', () => {
  const MAIN = '/home/dev/t-418/main.tf';
  it('is played: the rule fixed in the code, the console change reverted by apply, then committed', () => {
    const s = open('tenant-firewall');
    run(s, 'cd ~/t-418');
    expect(run(s, 'tofu init').exit).toBe(0);
    // the console's SSH rule is drift: a refresh-only plan shows it
    expect(run(s, 'tofu plan -refresh-only').out.join('\n')).toMatch(/# nines_security_group\.app has changed[\s\S]*\+ "tcp 22 from 0\.0\.0\.0\/0"/);
    saveFile(s, MAIN, file(s, MAIN).replace('"tcp 5432 from 0.0.0.0/0"', '"tcp 5432 from sg/${nines_security_group.app.name}"'));
    expect(run(s, 'tofu plan').out.join('\n')).toContain('Plan: 0 to add, 2 to change, 0 to destroy.');
    run(s, 'tofu apply');
    let r = run(s, 'yes');
    expect(done(r)).toEqual(['db', 'ssh', 'sync']);
    run(s, 'git add main.tf');
    r = run(s, 'git commit -m "t-418: database only from the app servers"');
    expect(r.won).toBe(true);
  });
  it('closing 443 darkens the shop', () => {
    const s = open('tenant-firewall');
    run(s, 'cd ~/t-418');
    run(s, 'tofu init');
    saveFile(s, MAIN, file(s, MAIN).replace('ingress = ["tcp 443 from 0.0.0.0/0"]', 'ingress = ["tcp 443 from 10.60.0.0/16"]'));
    expect(ids(run(s, 'tofu apply -auto-approve'))).toContain('dark');
  });
});

describe('Rackwerf: read the door log (data centre security)', () => {
  const F = '/home/ops/audit/finding.txt';
  it('is played: the badge that opened a cage after leaving, the door, the time and the next step', () => {
    const s = open('badge-audit');
    expect(run(s, 'grep CAGE /var/log/acs/doors.log').out.join('\n')).toContain('badge=5120');
    expect(done(run(s, 'ls'))).toEqual(['log']);
    const r = saveFile(s, F, '# Door log review, Data centre MX\nBadge: 5120\nDoor: CAGE-B\nTime: 14:09\nNext step: suspend the badge and ask Kroket Cloud who had it\n');
    expect(r.won).toBe(true);
  });
  it('the loud alarm is not the answer, and the panel says what is still missing', () => {
    const s = open('badge-audit');
    run(s, 'cat /var/log/acs/doors.log');
    const r = saveFile(s, F, 'Badge: 2203\nDoor: MT-B\nTime: 14:07\nNext step: talk to him\n');
    expect(r.won).toBe(false);
    const badge = r.objectives.find((o) => o.id === 'badge')!;
    expect(badge.done).toBe(false);
    expect(badge.note?.key).toBe('ui.check.wrong_number');
    expect(r.objectives.find((o) => o.id === 'next')!.note?.key).toBe('check.action');
  });
});

describe('the SOC shift, the data centre and mentoring', () => {
  it('a shift is three incidents at three consoles, in order, given by Hanna; the encounter lines are our own', () => {
    let g = metropolis();
    const shift = ['soc-cve', 'soc-ddos', 'soc-stuffing'];
    expect(shift.map((id) => quest(id).quest.start)).toEqual([1, 2, 3].map((n) => ({ map: 'soc-uilenwacht', object: `soc-console-${n}` })));
    for (const id of shift) {
      expect(quest(id).battle?.kind, id).toBe('incident');
      expect(conversation(g, content(), 'hanna')?.offer, id).toBe(id);
      g = finish(g, id);
    }
    const en = content().locales.en;
    expect(en['quest.soc-cve.opponent.encounter']).toBe('CVE-in-the-wild hits your edge proxy.');
    expect(en['quest.soc-ddos.opponent.encounter']).toBe('Traffic spike: 40× normal from three ASNs.');
    for (const id of shift) expect(en[`quest.${id}.opponent.encounter`]).not.toMatch(/^A wild/i);
  });
  it('the data centre battle is about tailgating, at Joost\'s desk', () => {
    expect(quest('dc-tailgate').quest).toMatchObject({ giver: 'joost', start: { map: 'datacenter-mx', object: 'npc-1' }, branch: 'security' });
    const text = Object.entries(content().locales.en).filter(([k]) => k.startsWith('quest.dc-tailgate.')).map(([, v]) => v).join(' ').toLowerCase();
    for (const w of ['man-trap', 'badge', 'visitor', 'escort', 'log']) expect(text, w).toContain(w);
  });
  it('a junior and a medior to mentor: Pim in Kernel Koffie, Lieke in Conflict Marker, who battles you', () => {
    expect(quest('mentor-pim').quest).toMatchObject({ giver: 'pim', start: { map: 'kernel-koffie', object: 'npc-4' } });
    expect(quest('mentor-lieke').quest).toMatchObject({ giver: 'lieke', start: { map: 'conflictmarker', object: 'npc-4' } });
    expect(quest('mentor-lieke').battle?.kind).toBe('design');
    const g = metropolis();
    expect(conversation(g, content(), 'lieke')).toMatchObject({ offer: 'mentor-lieke', battle: 'mentor-lieke' });
  });
  it('pays in the Senior band (DESIGN.md, Reward bands): €550 to €800 and 60 to 100 XP', () => {
    const senior = content().quests.filter((q) => q.quest.stage === 'senior');
    expect(senior.length).toBeGreaterThanOrEqual(14);
    for (const q of senior) {
      expect(q.quest.reward.money, q.id).toBeGreaterThanOrEqual(550);
      expect(q.quest.reward.money, q.id).toBeLessThanOrEqual(800);
      expect(q.quest.reward.xp, q.id).toBeGreaterThanOrEqual(60);
      expect(q.quest.reward.xp, q.id).toBeLessThanOrEqual(100);
    }
    // the gate itself is the last Medior battle and pays at the top of the Medior band
    expect(quest('ticket-booking-interview').quest.reward).toEqual({ money: 500, xp: 50 });
  });
});

describe('the cafés and the arcade', () => {
  it('two cafés with regulars dressed from the drip layers, and an arcade with a cabinet', () => {
    const npcs = content().npcs;
    for (const [map, people] of [
      ['kernel-koffie', ['floor', 'teun', 'noa', 'pim']],
      ['conflictmarker', ['sjoerd', 'evi', 'gijs', 'lieke']],
    ] as const) {
      const here = npcs.filter((n) => n.spawn.map === map);
      expect(here.map((n) => n.id).sort(), map).toEqual([...people].sort());
      for (const n of here) expect(n.sprite?.source, n.id).toMatch(/drip layers/);
    }
    // four cabinets: Reverse, Shell Sprint, One-liner and Boundary (DESIGN.md, The arcade)
    const cabinets = world('exit-0-arcade').objects.filter((o) => o.type === 'arcade');
    expect(cabinets.map((c) => c.props.game)).toEqual(['reverse', 'shell-sprint', 'one-liner', 'boundary']);
  });
});
