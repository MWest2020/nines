// Kraakwijk, the security quarter (DESIGN.md, Kraakwijk): the night bus from Medior City and its
// gate (the ethical hacker path or the Threat Spotter badge), and the Lighthouse played through in
// the simulator on the real content: every floor's password found the way the floor means.

import { describe, expect, it } from 'vitest';
import { questKey } from '../../src/content/types';
import { completeQuest, roadOpen, type Rules, startQuest, townOpen, trail } from '../../src/core/game';
import { newGame } from '../../src/core/save';
import { destinations, LINES, rideTaxi, taxiStands, TAXI_LINE } from '../../src/core/taxi';
import { openMaps, readMap } from '../../src/world/grid';
import { prompt, run, type RunResult, type Session } from '../../src/sim/session';
import { content, session, sh } from '../helpers';

const rules = (): Rules => content();
const worlds = () => content().maps.map((m) => readMap(m.id, m.map));
const busStops = () => taxiStands(worlds(), 'night-bus');
/** A save in Medior City: the rate-limiter interview is won. */
// an early player (started before the supporter gate): this is about the road, not the gate (tests/core/paygate.test.ts)
const medior = (extra: Partial<ReturnType<typeof newGame>> = {}) => ({ ...newGame('en', 3, false), money: 50, quests: { 'rate-limiter-interview': 'done' as const }, ...extra });

describe('Kraakwijk: the night bus and its gate', () => {
  it('is a specialty town off Medior City, not a stop on the career road or the Career Trail', () => {
    const town = content().roadmap.towns.find((t) => t.id === 'kraakwijk');
    expect(town).toMatchObject({ from: 'medior', map: 'kraakwijk', stage: 'medior' });
    expect(trail(newGame('en'), rules()).towns.map((t) => t.id)).toEqual(['junior', 'medior', 'senior']);
    // Senior Metropolis still only needs Noor's interview, whatever Kraakwijk does
    const senior = medior({ quests: { 'rate-limiter-interview': 'done', 'ticket-booking-interview': 'done' } });
    expect(roadOpen(senior, rules(), 'senior')).toBe(true);
    expect(roadOpen(senior, rules(), 'kraakwijk')).toBe(false);
  });

  it('opens for the ethical hacker path or the Threat Spotter badge, once the road to Medior City is open', () => {
    expect(townOpen(medior(), rules(), 'kraakwijk')).toBe(false);
    expect(townOpen(medior({ path: 'ethical' }), rules(), 'kraakwijk')).toBe(true);
    expect(townOpen(medior({ path: 'sre' }), rules(), 'kraakwijk')).toBe(false);
    expect(townOpen(medior({ path: 'sre', badges: ['threat-spotter'] }), rules(), 'kraakwijk')).toBe(true);
    // never before Medior City itself: a badge or a path does not jump the first gate
    expect(townOpen({ ...newGame('en'), path: 'ethical', badges: ['threat-spotter'] }, rules(), 'kraakwijk')).toBe(false);
  });

  it('the night bus runs between its two stops only, for its own fare, and the taxi never goes there', () => {
    expect(busStops()).toEqual(expect.arrayContaining([
      { map: 'medior-city', town: 'medior' },
      { map: 'kraakwijk', town: 'kraakwijk' },
    ]));
    expect(busStops().length).toBe(2);
    expect(taxiStands(worlds()).map((s) => s.town)).toEqual(['junior', 'medior', 'senior']);
    expect(taxiStands(worlds(), TAXI_LINE).some((s) => s.map === 'kraakwijk')).toBe(false);
    for (const s of busStops()) {
      const w = worlds().find((x) => x.id === s.map)!;
      expect(w.objects.find((o) => o.name === LINES['night-bus']!.arrival)?.type, s.map).toBe('spawn');
    }
    const shut = medior({ path: 'sre' });
    expect(destinations(shut, rules(), busStops(), 'medior-city')).toEqual([{ map: 'kraakwijk', town: 'kraakwijk', open: false, paywalled: false }]);
    expect(rideTaxi(shut, rules(), busStops(), 'medior-city', 'kraakwijk', false, 'night-bus')).toMatchObject({ ok: false, reason: 'closed' });
    const ok = rideTaxi(medior({ path: 'ethical' }), rules(), busStops(), 'medior-city', 'kraakwijk', false, 'night-bus');
    expect(ok).toMatchObject({ ok: true, fare: 2 });
    expect(ok.ok && ok.game.money).toBe(48);
    const back = rideTaxi(medior({ path: 'ethical', money: 1 }), rules(), busStops(), 'kraakwijk', 'medior-city', false, 'night-bus');
    expect(back).toMatchObject({ ok: true, fare: 0 });
  });

  it('the map, the Lighthouse and the hackerspace are out of reach until the road is open', () => {
    const shut = openMaps(worlds(), (t) => townOpen(medior({ path: 'sre' }), rules(), t));
    for (const m of ['kraakwijk', 'lighthouse', 'hackerspace']) expect(shut.has(m), m).toBe(false);
    const open = openMaps(worlds(), (t) => townOpen(medior({ path: 'ethical' }), rules(), t));
    for (const m of ['kraakwijk', 'lighthouse', 'hackerspace']) expect(open.has(m), m).toBe(true);
  });
});

describe('the Lighthouse', () => {
  const quest = () => content().quests.find((q) => q.id === 'lighthouse')!;
  const open = (): Session => session(quest().scenario!);
  const climb = (s: Session, user: string, password: string): RunResult => {
    const ask = run(s, `ssh ${user}`);
    expect(ask.question?.secret, user).toBe(true);
    return run(s, password);
  };

  it('is Wessel\'s quest in the Lighthouse, in both languages, with a note on every floor', () => {
    const q = quest();
    expect(q.quest).toMatchObject({ stage: 'medior', branch: 'security', giver: 'wessel', start: { map: 'lighthouse', object: 'lighthouse-console' }, reward: { money: 400, xp: 50 } });
    expect(q.quest.reward.karma).toBeUndefined();
    expect(q.npc?.spawn).toMatchObject({ map: 'lighthouse', slot: 'npc-1' });
    const { en, nl } = content().locales;
    for (const k of ['title', 'motd', 'floor6.motd', 'hint.floor6', 'obj.floor6']) {
      expect(en[questKey('lighthouse', k)], k).toBeTruthy();
      expect(nl[questKey('lighthouse', k)], k).toBeTruthy();
    }
    expect(Object.keys(q.scenario!.nodes!)).toEqual(['floor1', 'floor2', 'floor3', 'floor4', 'floor5', 'floor6']);
  });

  it('plays through: seven floors, a different leak on each, every password found on the floor below', () => {
    const s = open();
    expect(prompt(s.state)).toBe('porter@floor0:~$ ');
    expect(sh(s, 'cat floor.txt')).toContain('What helped me up here: ls -a, cat, ssh');

    // floor 0: a password typed on a command line stays in the shell's history
    expect(sh(s, 'ls')).not.toContain('.bash_history');
    expect(sh(s, 'ls -a')).toContain('.bash_history');
    expect(sh(s, 'cat .bash_history')).toContain("echo 'stoker:kelp-anchor-31' | sudo chpasswd");
    let r = climb(s, 'stoker@floor1', 'kelp-anchor-31');
    expect(r.motd).toBe('floor1.motd');
    expect(r.objectives.find((o) => o.id === 'floor1')?.done).toBe(true);
    expect(prompt(s.state)).toBe('stoker@floor1:~$ ');

    // floor 1: a Kubernetes-style Secret is only base64
    const secret = sh(s, 'cat lamp-deploy/secret.yaml');
    const encoded = /password: (\S+)/.exec(secret)![1]!;
    expect(sh(s, `echo ${encoded} | base64 -d`)).toBe('gull-ledger-58');
    climb(s, 'watcher@floor2', 'gull-ledger-58');

    // floor 2: a debug log prints the next password
    expect(sh(s, 'systemctl status foghorn')).toContain('failed');
    expect(sh(s, 'journalctl -u foghorn')).toContain('as clerk with password tide-signal-04');
    climb(s, 'clerk@floor3', 'tide-signal-04');

    // floor 3: the config was cleaned, the editor's backup was not
    expect(sh(s, 'cat /etc/lighthouse/keepers.conf')).toContain('signaller_password = ********');
    expect(sh(s, 'ls -l /etc/lighthouse')).toContain('keepers.conf.bak');
    expect(sh(s, 'cat /etc/lighthouse/keepers.conf.bak')).toContain('signaller_password = mist-compass-92');
    climb(s, 'signaller@floor4', 'mist-compass-92');

    // floor 4: git logs in with a ~/.netrc that anyone on the machine can read
    expect(sh(s, 'cat beacon/.git/config')).toContain('url = https://git.lighthouse.invalid/beacon.git');
    expect(sh(s, 'ls')).not.toContain('.netrc');
    expect(sh(s, 'ls -a')).toContain('.netrc');
    expect(sh(s, 'cat .netrc')).toContain('password salt-beacon-66');
    climb(s, 'lampist@floor5', 'salt-beacon-66');

    // floor 5: the share's credentials file is readable by everyone
    expect(sh(s, 'cat /etc/fstab')).toContain('credentials=/etc/lighthouse/nas.cred');
    expect(sh(s, 'ls -l /etc/lighthouse/nas.cred')).toMatch(/^-rw-r--r--/);
    expect(sh(s, 'cat /etc/lighthouse/nas.cred')).toContain('password=storm-keeper-19');
    r = climb(s, 'keeper@floor6', 'storm-keeper-19');
    expect(r.motd).toBe('floor6.motd');
    expect(r.won).toBe(true);
    expect(r.justWon).toBe(true);
    expect(prompt(s.state)).toBe('keeper@floor6:~$ ');

    // and all the way down again
    for (let n = 6; n >= 1; n--) expect(sh(s, 'exit')).toBe(`logout\nConnection to floor${n} closed.`);
    expect(prompt(s.state)).toBe('porter@floor0:~$ ');
    expect(run(s, 'ls').won).toBe(true);
  });

  it('a password from the wrong floor opens nothing, and a floor down the chain is reached with exit', () => {
    const s = open();
    run(s, 'ssh watcher@floor2');
    expect(run(s, 'kelp-anchor-31').out).toEqual(['Permission denied, please try again.']);
    run(s, 'x');
    run(s, 'y');
    climb(s, 'stoker@floor1', 'kelp-anchor-31');
    expect(sh(s, 'ssh porter@floor0')).toBe('You came here through floor0: type exit to go back to it.');
  });

  it('offers a hint for the floor the player is on, only after a few tries there', () => {
    const s = open();
    const hints: string[] = [];
    for (const l of ['ls', 'pwd', 'whoami']) hints.push(...run(s, l).hints);
    expect(hints).toEqual([]);
    hints.push(...run(s, 'cat floor.txt').hints);
    expect(hints).toEqual(['hint.floor1']);
    for (const l of ['ls', 'ls', 'ls', 'ls', 'ls', 'ls']) run(s, l);
    // many commands on floor 0 do not unlock floor 1's hint the moment you arrive there
    const arrive = climb(s, 'stoker@floor1', 'kelp-anchor-31');
    expect(arrive.hints).toEqual([]);
    const more: string[] = [];
    for (const l of ['ls', 'ls lamp-deploy', 'pwd']) more.push(...run(s, l).hints);
    expect(more).toEqual([]);
    more.push(...run(s, 'whoami').hints);
    expect(more).toEqual(['hint.floor2']);
  });

  it('an outage on a floor sends the player down, but keeps the floors already reached', () => {
    const s = open();
    climb(s, 'stoker@floor1', 'kelp-anchor-31');
    const r = run(s, 'rm -rf /');
    expect(prompt(s.state)).toBe('porter@floor0:~$ ');
    expect(r.objectives.find((o) => o.id === 'floor1')?.done).toBe(true);
    expect(sh(s, 'who')).not.toContain('stoker');
  });

  it('pays its reward once done, with no karma either way', () => {
    let g = medior({ path: 'ethical' });
    const started = startQuest(g, rules(), 'lighthouse');
    expect(started.ok).toBe(true);
    g = started.game;
    const done = completeQuest(g, rules(), 'lighthouse');
    expect(done.ok).toBe(true);
    if (!done.ok) return;
    expect(done.game.money - g.money).toBe(400);
    expect(done.game.karma).toBe(g.karma);
  });
});
