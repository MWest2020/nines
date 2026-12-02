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
const medior = (extra: Partial<ReturnType<typeof newGame>> = {}) => ({ ...newGame('en', 3), money: 50, quests: { 'rate-limiter-interview': 'done' as const }, ...extra });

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

  it('is Wessel\'s quest in the Lighthouse, in both languages, with a floor sheet on every floor', () => {
    const q = quest();
    expect(q.quest).toMatchObject({ stage: 'medior', branch: 'security', giver: 'wessel', start: { map: 'lighthouse', object: 'lighthouse-console' }, reward: { money: 400, xp: 50 } });
    expect(q.quest.reward.karma).toBeUndefined();
    expect(q.npc?.spawn).toMatchObject({ map: 'lighthouse', slot: 'npc-1' });
    const { en, nl } = content().locales;
    for (const k of ['title', 'motd', 'floor6.motd', 'hint.floor6']) {
      expect(en[questKey('lighthouse', k)], k).toBeTruthy();
      expect(nl[questKey('lighthouse', k)], k).toBeTruthy();
    }
    expect(Object.keys(q.scenario!.nodes!)).toEqual(['floor1', 'floor2', 'floor3', 'floor4', 'floor5', 'floor6']);
  });

  it('plays through: seven floors, one idea each, every password found on the floor below', () => {
    const s = open();
    expect(prompt(s.state)).toBe('keeper0@floor0:~$ ');
    expect(sh(s, 'cat floor.txt')).toContain('Commands you may need: ls, cat, base64 -d, ssh');

    // floor 0: the postcard is base64
    expect(sh(s, 'base64 -d postcard.b64')).toContain("The key for keeper1's shift is: kelp-anchor-31");
    let r = climb(s, 'keeper1@floor1', 'kelp-anchor-31');
    expect(r.motd).toBe('floor1.motd');
    expect(r.objectives.find((o) => o.id === 'floor1')?.done).toBe(true);
    expect(prompt(s.state)).toBe('keeper1@floor1:~$ ');

    // floor 1: a hidden file in the drawer
    expect(sh(s, 'ls drawer')).toBe('matches.txt\nsocks.txt');
    expect(sh(s, 'ls -a drawer')).toContain('.spare-key');
    expect(sh(s, 'cat drawer/.spare-key')).toBe('gull-ledger-58');
    climb(s, 'keeper2@floor2', 'gull-ledger-58');

    // floor 2: a cron job copies the key somewhere
    expect(sh(s, 'ls /etc/cron.d')).toBe('lamp-handover');
    expect(sh(s, 'cat /etc/cron.d/lamp-handover')).toContain('/usr/local/bin/lamp-handover.sh');
    expect(sh(s, 'cat /usr/local/bin/lamp-handover.sh')).toContain('/var/spool/lamp/handover-0300.txt');
    expect(sh(s, 'cat /etc/lighthouse/floor3.key')).toContain('No such file');
    expect(sh(s, 'cat /var/spool/lamp/handover-0300.txt')).toBe('tide-signal-04');
    climb(s, 'keeper3@floor3', 'tide-signal-04');

    // floor 3: the only line that appears once
    expect(sh(s, 'sort foghorn.log | uniq -u')).toBe('mist-compass-92');
    climb(s, 'keeper4@floor4', 'mist-compass-92');

    // floor 4: an archive inside an archive
    expect(sh(s, 'tar -tf crate.tar.gz')).toContain('crate/box.tar');
    sh(s, 'tar -xzf crate.tar.gz');
    sh(s, 'cd crate');
    expect(sh(s, 'cat packing-list.txt')).toContain('Inside the tin');
    sh(s, 'tar -xf box.tar');
    expect(sh(s, 'gunzip box/tin.gz')).toBe('');
    expect(sh(s, 'cat box/tin')).toBe('salt-beacon-66');
    climb(s, 'keeper5@floor5', 'salt-beacon-66');

    // floor 5: owned by keeper6 and exactly 16 bytes; the owner alone or the size alone is not enough
    expect(sh(s, 'find / -user keeper6 -type f').split('\n').length).toBeGreaterThan(3);
    expect(sh(s, 'find / -size 16c -type f').split('\n').length).toBeGreaterThan(1);
    expect(sh(s, 'find / -user keeper6 -size 16c')).toBe('/srv/quay/.berth-4');
    expect(sh(s, 'cat /srv/quay/.berth-4')).toBe('storm-keeper-19');
    r = climb(s, 'keeper6@floor6', 'storm-keeper-19');
    expect(r.motd).toBe('floor6.motd');
    expect(r.won).toBe(true);
    expect(r.justWon).toBe(true);
    expect(prompt(s.state)).toBe('keeper6@floor6:~$ ');

    // and all the way down again
    for (let n = 6; n >= 1; n--) expect(sh(s, 'exit')).toBe(`logout\nConnection to floor${n} closed.`);
    expect(prompt(s.state)).toBe('keeper0@floor0:~$ ');
    expect(run(s, 'ls').won).toBe(true);
  });

  it('a password from the wrong floor opens nothing, and a floor up the chain is reached with exit', () => {
    const s = open();
    run(s, 'ssh keeper2@floor2');
    expect(run(s, 'kelp-anchor-31').out).toEqual(['Permission denied, please try again.']);
    run(s, 'x');
    run(s, 'y');
    climb(s, 'keeper1@floor1', 'kelp-anchor-31');
    expect(sh(s, 'ssh keeper0@floor0')).toBe('You came here through floor0: type exit to go back to it.');
  });

  it('offers a hint for the floor the player is on, never for another', () => {
    const s = open();
    const hints: string[] = [];
    for (const l of ['ls', 'pwd', 'whoami']) hints.push(...run(s, l).hints);
    expect(hints).toEqual(['hint.floor1']);
    climb(s, 'keeper1@floor1', 'kelp-anchor-31');
    const more: string[] = [];
    for (const l of ['ls', 'ls drawer', 'pwd']) more.push(...run(s, l).hints);
    expect(more).toEqual(['hint.floor2']);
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
