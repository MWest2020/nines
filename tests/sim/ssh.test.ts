// ssh between a scenario's machines (src/sim/ssh.ts), base64 and find -user/-group: the commands
// the Lighthouse in Kraakwijk needs.

import { describe, expect, it } from 'vitest';
import type { ScenarioSpec } from '../../src/content/types';
import { compile, test as holds } from '../../src/rules/expr';
import { SCENARIO_FACTS } from '../../src/rules/registries';
import { scenarioEnv } from '../../src/sim/facts';
import { factView } from '../../src/sim/ssh';
import { prompt, run, type Session } from '../../src/sim/session';
import { FIXTURE, session, sh, steps } from '../helpers';

const NET: ScenarioSpec = {
  ...FIXTURE,
  nodes: {
    alpha: {
      distro: 'debian',
      users: { ann: { password: 'tulip-12' } },
      motd: 'motd.alpha',
      files: { '/home/ann/note.txt': 'hi from alpha\n' },
    },
    beta: {
      distro: 'debian',
      users: { bob: { password: 'reed-34', home: '/srv/bob' } },
      files: { '/srv/bob/key': 'beta key\n' },
    },
    ansible1: { distro: 'rhel' },
  },
};

const fact = (s: Session, src: string) => holds(compile(src, SCENARIO_FACTS), scenarioEnv({ state: () => factView(s.state), initial: s.initial, spec: s.spec, hintBoost: 0 }));

describe('ssh', () => {
  it('asks the password, logs in, shows the node and its motd, and exit comes back', () => {
    const s = session(NET);
    const ask = run(s, 'ssh ann@alpha');
    expect(ask.question).toEqual({ text: "ann@alpha's password: ", secret: true });
    const r = run(s, 'tulip-12');
    expect(r.out).toEqual(["Warning: Permanently added 'alpha' (ED25519) to the list of known hosts."]);
    expect(r.motd).toBe('motd.alpha');
    expect(r.question).toBeUndefined();
    expect(prompt(s.state)).toBe('ann@alpha:~$ ');
    expect(sh(s, 'pwd')).toBe('/home/ann');
    expect(sh(s, 'cat note.txt')).toBe('hi from alpha');
    expect(sh(s, 'hostname')).toBe('alpha');
    expect(sh(s, 'whoami')).toBe('ann');
    expect(sh(s, 'grep ann /etc/passwd')).toMatch(/^ann:x:\d+:\d+:ann:\/home\/ann:\/bin\/bash$/);
    // the machine the terminal opened on is not here
    expect(sh(s, 'cat /home/dev/notes.txt')).toMatch(/No such file/);
    const back = run(s, 'exit');
    expect(back.out).toEqual(['logout', 'Connection to alpha closed.']);
    expect(back.ui?.close).toBeUndefined();
    expect(prompt(s.state)).toBe('dev@box:~$ ');
    expect(sh(s, 'cat notes.txt')).toBe('alpha\nbeta\nGamma');
    // a second visit: no known-hosts line, and the node kept what was done there
    steps(s, 'ssh ann@alpha', 'tulip-12', 'echo kept > mine.txt', 'exit');
    run(s, 'ssh ann@alpha');
    expect(run(s, 'tulip-12').out).toEqual([]);
    expect(sh(s, 'cat mine.txt')).toBe('kept');
  });

  it('refuses a wrong password three times, then gives up with ssh\'s own line', () => {
    const s = session(NET);
    run(s, 'ssh ann@alpha');
    const one = run(s, 'nope');
    expect(one.out).toEqual(['Permission denied, please try again.']);
    expect(one.question?.secret).toBe(true);
    run(s, 'still-no');
    const three = run(s, 'tulip-13');
    expect(three.out).toEqual(['ann@alpha: Permission denied (publickey,password).']);
    expect(three.exit).toBe(255);
    expect(three.question).toBeUndefined();
    expect(prompt(s.state)).toBe('dev@box:~$ ');
    // an account the node does not have never gets in, whatever the password
    run(s, 'ssh root@alpha');
    expect(run(s, 'tulip-12').out).toEqual(['Permission denied, please try again.']);
  });

  it('chains: from one node to the next, a home other than /home, and two exits back', () => {
    const s = session(NET);
    steps(s, 'ssh ann@alpha', 'tulip-12', 'ssh -l bob beta', 'reed-34');
    expect(prompt(s.state)).toBe('bob@beta:~$ ');
    expect(sh(s, 'pwd')).toBe('/srv/bob');
    expect(sh(s, 'cat key')).toBe('beta key');
    // the way back is exit, not another ssh
    expect(sh(s, 'ssh ann@alpha')).toBe('You came here through alpha: type exit to go back to it.');
    expect(sh(s, 'ssh box')).toBe('You came here through box: type exit to go back to it.');
    expect(sh(s, 'ssh localhost')).toBe('You are on beta already.');
    expect(sh(s, 'exit')).toBe('logout\nConnection to beta closed.');
    expect(prompt(s.state)).toBe('ann@alpha:~$ ');
    expect(sh(s, 'logout')).toBe('logout\nConnection to alpha closed.');
    expect(prompt(s.state)).toBe('dev@box:~$ ');
    // and the plain exit closes the terminal again
    expect(run(s, 'exit').ui?.close).toBe(true);
  });

  it('says what it cannot do: an unknown host, another port, a remote command, no host', () => {
    const s = session(NET);
    expect(run(s, 'ssh ann@gamma')).toMatchObject({ out: ['ssh: Could not resolve hostname gamma: Name or service not known'], exit: 255 });
    expect(run(s, 'ssh -p 2222 ann@alpha')).toMatchObject({ out: ['ssh: connect to host alpha port 2222: Connection refused'], exit: 255 });
    expect(sh(s, 'ssh ann@alpha cat note.txt')).toBe('This terminal opens logins only: ssh ann@alpha, then run the command there.');
    expect(run(s, 'ssh')).toMatchObject({ out: ['usage: ssh [-p port] [-l login] [user@]hostname'], exit: 255 });
    expect(run(s, 'ssh -Z alpha').exit).toBe(255);
    expect(s.pending).toBeNull();
  });

  it('carries what belongs to the terminal: commands, history, logins; ssh_login() and host facts read the live machines', () => {
    const s = session(NET);
    run(s, 'ls');
    steps(s, 'ssh ann@alpha', 'tulip-12', 'touch here.txt');
    expect(s.state.counters.commands).toBe(3);
    expect(s.state.history).toEqual(['ls', 'ssh ann@alpha', 'touch here.txt']);
    expect(fact(s, 'ssh_login("ann@alpha")')).toBe(true);
    expect(fact(s, 'ssh_login("bob@beta")')).toBe(false);
    expect(fact(s, 'ran("ssh")')).toBe(true);
    // while logged in to alpha, alpha's machine is the live one
    expect(fact(s, 'host_exists("alpha", "/home/ann/here.txt")')).toBe(true);
    run(s, 'exit');
    expect(fact(s, 'host_exists("alpha", "/home/ann/here.txt")')).toBe(true);
    expect(fact(s, 'ssh_login("ann@alpha")')).toBe(true);
    expect(s.state.counters.commands).toBe(4);
  });

  it('objectives and events read the machine the terminal opened on, wherever the player is', () => {
    const s = session(NET);
    // the fixture's database event fires when /var/lib/db/data is gone: alpha has no such file,
    // and logging in there must not set it off
    steps(s, 'ssh ann@alpha', 'tulip-12');
    const r = run(s, 'ls');
    expect(r.events).toEqual([]);
    expect(fact(s, 'exists("/home/dev/notes.txt")')).toBe(true);
    expect(fact(s, 'exists("/home/ann/note.txt")')).toBe(false);
    expect(fact(s, 'host_exists("alpha", "/home/ann/note.txt")')).toBe(true);
  });

  it('a node without accounts (an Ansible node) takes no password login: refused at once', () => {
    const s = session(NET);
    expect(run(s, 'ssh root@ansible1')).toMatchObject({ out: ['root@ansible1: Permission denied (publickey).'], exit: 255 });
    expect(s.pending).toBeNull();
  });

  it('an outage on a node lands on the first machine, with its own logins, and keeps the ssh logins', () => {
    const s = session({ ...NET, events: [] });
    steps(s, 'ssh ann@alpha', 'tulip-12');
    const r = run(s, 'rm -rf /');
    expect(r.events.map((e) => e.id)).toEqual(['outage']);
    expect(prompt(s.state)).toBe('dev@box:~$ ');
    expect(s.state.ssh).toEqual([]);
    expect(fact(s, 'ssh_login("ann@alpha")')).toBe(true);
    expect(sh(s, 'who')).not.toContain('ann');
  });

  it('commands_here counts from the login to the machine the player is on, on_host names it', () => {
    const s = session(NET);
    steps(s, 'ls', 'pwd');
    expect(fact(s, 'commands_here == 2 && on_host == "box"')).toBe(true);
    steps(s, 'ssh ann@alpha', 'tulip-12');
    expect(fact(s, 'commands_here == 0 && on_host == "alpha"')).toBe(true);
    run(s, 'ls');
    expect(fact(s, 'commands_here == 1 && commands == 4')).toBe(true);
  });
});

describe('base64', () => {
  it('encodes a file and the pipe, and decodes back', () => {
    const s = session(FIXTURE);
    expect(sh(s, 'echo hello | base64')).toBe('aGVsbG8K');
    expect(sh(s, 'base64 notes.txt')).toBe('YWxwaGEKYmV0YQpHYW1tYQo=');
    expect(sh(s, 'echo aGVsbG8K | base64 -d')).toBe('hello');
    expect(sh(s, 'echo YWxwaGEKYmV0YQpHYW1tYQo= | base64 --decode')).toBe('alpha\nbeta\nGamma');
    expect(sh(s, "echo 'tulp' | base64 | base64 -d")).toBe('tulp');
    expect(run(s, 'echo not*base64 | base64 -d')).toMatchObject({ out: ['base64: invalid input'], exit: 1 });
    expect(run(s, 'base64 nope.txt')).toMatchObject({ out: ['base64: nope.txt: No such file or directory'], exit: 1 });
  });
  it('wraps at 76 columns, or as -w says', () => {
    const s = session({ ...FIXTURE, files: { ...FIXTURE.files, '/home/dev/long.txt': 'x'.repeat(100) } });
    const out = run(s, 'base64 long.txt').out;
    expect(out.length).toBe(2);
    expect(out[0]!.length).toBe(76);
    expect(run(s, 'base64 -w 0 long.txt').out.length).toBe(1);
  });
});

describe('find -user and -group', () => {
  it('finds by owner and group, with size', () => {
    const s = session({
      ...FIXTURE,
      files: {
        ...FIXTURE.files,
        '/srv/a.txt': { content: '12345\n', owner: 'kim', group: 'ops' },
        '/srv/b.txt': { content: '1234\n', owner: 'kim' },
        '/srv/c.txt': { content: '12345\n', owner: 'lou', group: 'ops' },
      },
    });
    expect(sh(s, 'find /srv -user kim')).toBe('/srv/a.txt\n/srv/b.txt');
    expect(sh(s, 'find /srv -user kim -size 6c')).toBe('/srv/a.txt');
    expect(sh(s, 'find /srv -group ops -type f')).toBe('/srv/a.txt\n/srv/c.txt');
    expect(run(s, 'find /srv -user').exit).toBe(1);
  });
});
