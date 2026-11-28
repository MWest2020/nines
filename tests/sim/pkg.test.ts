// The package manager (src/sim/pkg.ts, src/sim/shell/pkgcmds.ts): apt and dpkg on a Debian-like
// machine, apk on an Alpine-like one; installing makes commands available, needs sudo, asks
// before pulling in dependencies, and is part of the machine (a fresh session starts without it).

import { describe, expect, it } from 'vitest';
import type { ScenarioSpec } from '../../src/content/types';
import { compile, test as holds } from '../../src/rules/expr';
import { SCENARIO_FACTS } from '../../src/rules/registries';
import { scenarioEnv } from '../../src/sim/facts';
import { createSession, run, type Session } from '../../src/sim/session';
import { content, FIXTURE, session, sh, t } from '../helpers';

const fresh = (spec: ScenarioSpec = FIXTURE): Session => session(spec);
const alpine: ScenarioSpec = { ...FIXTURE, distro: 'alpine', git: undefined };
const fact = (s: Session, src: string) => holds(compile(src, SCENARIO_FACTS), scenarioEnv({ state: () => s.state, initial: s.initial, spec: s.spec, hintBoost: 0 }));

describe('apt on a Debian-like machine', () => {
  it('a missing command says how to install it, like Ubuntu', () => {
    const s = fresh();
    const r = run(s, 'vim notes.txt');
    expect(r.exit).toBe(127);
    expect(r.out).toEqual(["Command 'vim' not found, but can be installed with:", 'sudo apt install vim']);
    // not a gap in the simulator: the command exists, the package is not installed
    expect(s.state.unknown).toEqual([]);
    expect(sh(fresh(), 'curl localhost')).toMatch(/sudo apt install curl/);
    expect(sh(fresh(), 'netstat -tlnp')).toMatch(/sudo apt install net-tools/);
  });
  it('installing needs root: without sudo apt cannot take its lock', () => {
    const s = fresh();
    const r = run(s, 'apt install vim');
    expect(r.exit).toBe(100);
    expect(r.out.join('\n')).toMatch(/Could not open lock file \/var\/lib\/dpkg\/lock-frontend - open \(13: Permission denied\)\nE: Unable to acquire the dpkg frontend lock .*are you root\?/);
    expect(fact(s, 'installed("vim")')).toBe(false);
    expect(sh(s, 'apt update')).toMatch(/Unable to lock directory \/var\/lib\/apt\/lists\//);
  });
  it('sudo apt install asks before pulling in dependencies, then installs, paced', () => {
    const s = fresh();
    const r = run(s, 'sudo apt install vim');
    expect(r.question).toEqual({ text: 'Do you want to continue? [Y/n] ', secret: false });
    expect(r.ui?.paced).toBe(true);
    const text = r.out.join('\n');
    expect(text).toMatch(/^Reading package lists\.\.\. Done\nBuilding dependency tree\.\.\. Done\nReading state information\.\.\. Done/);
    expect(text).toMatch(/The following additional packages will be installed:\n {2}vim-common vim-runtime libgpm2 libsodium23/);
    expect(text).toMatch(/The following NEW packages will be installed:\n {2}libgpm2 libsodium23 vim vim-common vim-runtime/);
    expect(text).toMatch(/0 upgraded, 5 newly installed, 0 to remove and 0 not upgraded\./);
    expect(text).toMatch(/After this operation, 3\.9 MB of additional disk space will be used\./);
    expect(fact(s, 'installed("vim")')).toBe(false);
    const y = run(s, '');
    const after = y.out.join('\n');
    expect(after).toMatch(/^Get:1 http:\/\/deb\.nines\.invalid\/debian bookworm\/main amd64 vim-common/);
    expect(after).toMatch(/Unpacking vim \(2:9\.0\.1378-2\) \.\.\./);
    expect(after).toMatch(/Setting up vim \(2:9\.0\.1378-2\) \.\.\.\nupdate-alternatives: using \/usr\/bin\/vim\.basic to provide \/usr\/bin\/vi \(vi\) in auto mode/);
    expect(after).not.toMatch(/Reading package lists/); // the part before the question is not printed twice
    expect(y.question).toBeUndefined();
    expect(fact(s, 'installed("vim")')).toBe(true);
    expect(run(s, 'vim notes.txt').ui?.editor).toEqual({ path: '/home/dev/notes.txt', content: 'alpha\nbeta\nGamma\n', mode: 'vim' });
    expect(run(s, 'vi notes.txt').ui?.editor?.mode).toBe('vim');
    expect(sh(s, 'which vim')).toBe('/usr/bin/vim');
    expect(sh(s, 'sudo apt install vim')).toMatch(/vim is already the newest version \(2:9\.0\.1378-2\)\.\n0 upgraded, 0 newly installed/);
  });
  it('n aborts; -y skips the question; a package without dependencies asks nothing', () => {
    const s = fresh();
    run(s, 'sudo apt install vim');
    const n = run(s, 'n');
    expect(n.out).toEqual(['Abort.']);
    expect(fact(s, 'installed("vim")')).toBe(false);
    expect(run(s, 'sudo apt install -y vim').question).toBeUndefined();
    expect(fact(s, 'installed("vim")')).toBe(true);
    const tree = run(s, 'sudo apt install tree');
    expect(tree.question).toBeUndefined();
    expect(tree.out.join('\n')).toMatch(/Setting up tree \(2\.1\.0-1\) \.\.\./);
    expect(sh(s, 'tree -L 1 /home')).toBe('/home\n└── dev\n\n1 directory, 0 files');
  });
  it('in a pipeline or with redirection apt cannot ask, so it aborts as it would without a terminal', () => {
    const s = fresh();
    const r = run(s, 'sudo apt install vim | cat');
    expect(r.out.at(-1)).toBe('Do you want to continue? [Y/n] Abort.');
    expect(r.question).toBeUndefined();
  });
  it('unknown packages, apt-get, search, show, list, dpkg -l', () => {
    const s = fresh();
    expect(sh(s, 'sudo apt install vimm')).toMatch(/E: Unable to locate package vimm$/);
    expect(run(s, 'sudo apt-get install -y jq').exit).toBe(0);
    expect(sh(s, 'echo \'{"a":{"b":[1,2]}}\' | jq .a.b[1]')).toBe('2');
    expect(sh(s, 'apt search json')).toMatch(/^Sorting\.\.\. Done\nFull Text Search\.\.\. Done\njq\/bookworm 1\.6-2\.1 amd64 \[installed\]\n {2}lightweight and flexible command-line JSON processor/);
    expect(sh(s, 'apt-cache search editor')).toMatch(/nano - small, friendly text editor inspired by Pico\nvim - Vi IMproved - enhanced vi editor/);
    expect(sh(s, 'apt show htop')).toMatch(/^Package: htop\nVersion: 3\.2\.2-2/);
    expect(sh(s, 'apt list --installed')).toMatch(/^Listing\.\.\. Done\n.*nano\/bookworm,now 7\.2-1\+deb12u1 amd64 \[installed\]/s);
    const dpkg = sh(s, 'dpkg -l');
    expect(dpkg).toMatch(/\|\|\/ Name +Version +Architecture Description/);
    expect(dpkg).toMatch(/\nii {2}jq +1\.6-2\.1 +amd64 +lightweight/);
    expect(dpkg).toMatch(/\nii {2}libjq1 /); // its dependency
    expect(sh(s, 'dpkg -l | grep nano')).toMatch(/^ii {2}nano /);
    expect(sh(s, 'dpkg -l vim')).toBe('dpkg-query: no packages found matching vim');
    expect(sh(s, 'dpkg -L jq')).toMatch(/\/usr\/bin\/jq/);
    expect(sh(s, 'dpkg -s jq')).toMatch(/Status: install ok installed/);
  });
  it('remove, purge and autoremove; essential packages are refused', () => {
    const s = fresh();
    run(s, 'sudo apt install -y vim');
    const r = run(s, 'sudo apt remove vim');
    expect(r.question?.text).toBe('Do you want to continue? [Y/n] ');
    expect(r.out.join('\n')).toMatch(/The following packages were automatically installed and are no longer required:\n.*vim-common.*\nUse 'sudo apt autoremove' to remove them\.\nThe following packages will be REMOVED:\n {2}vim/);
    expect(run(s, 'y').out.join('\n')).toMatch(/Removing vim \(2:9\.0\.1378-2\) \.\.\./);
    expect(fact(s, 'installed("vim")')).toBe(false);
    expect(sh(s, 'vim x')).toMatch(/not found, but can be installed/);
    expect(sh(s, 'sudo apt autoremove')).toMatch(/Removing vim-common/);
    expect(sh(s, 'sudo apt remove -y coreutils')).toMatch(/E: Removing essential system-critical packages is not permitted/);
    expect(sh(s, 'sudo apt remove -y nano && nano x')).toMatch(/Removing nano .*\n(.*\n)*Command 'nano' not found/);
  });
  it('the disk must have room: apt says so on a full /var', () => {
    const full: ScenarioSpec = { ...FIXTURE, mounts: [{ path: '/', device: '/dev/sda1', size: '10G', base_used: '2G' }, { path: '/var', device: '/dev/sdb1', size: '850M', base_used: '0' }] };
    const s = fresh(full);
    expect(sh(s, 'sudo apt install -y htop')).toMatch(/E: You don't have enough free space in \/var\/cache\/apt\/archives\/\.$/);
    expect(fact(s, 'installed("htop")')).toBe(false);
  });
  it('installed packages take space on the disk that holds /usr, and give it back', () => {
    const s = fresh();
    const before = s.state.mounts[0]!.baseUsed;
    run(s, 'sudo apt install -y vim');
    expect(s.state.mounts[0]!.baseUsed - before).toBe(3901 * 1024);
    run(s, 'sudo apt remove -y vim');
    expect(s.state.mounts[0]!.baseUsed).toBe(before);
  });
  it('package state is the machine\'s: a fresh session (Practice again) starts without it', () => {
    const s = fresh();
    run(s, 'sudo apt install -y vim');
    expect(fact(s, 'installed("vim")')).toBe(true);
    expect(fact(fresh(), 'installed("vim")')).toBe(false);
    // an outage restores the machine, packages included
    run(s, 'rm -rf /');
    expect(fact(s, 'installed("vim")')).toBe(false);
  });
  it('a scenario adds and removes base packages', () => {
    const s = fresh({ ...FIXTURE, packages: { installed: ['vim', 'curl'], missing: ['nano'] } });
    expect(fact(s, 'installed("vim") && installed("curl") && !installed("nano")')).toBe(true);
    expect(sh(s, 'nano x')).toMatch(/sudo apt install nano/);
  });
  it('apt update fetches the (simulated) lists', () => {
    const s = fresh();
    const r = run(s, 'sudo apt update');
    expect(r.out[0]).toBe('Hit:1 http://deb.nines.invalid/debian bookworm InRelease');
    expect(r.out).toContain('Get:3 http://security.nines.invalid/debian-security bookworm-security InRelease [48.0 kB]');
    expect(r.out.at(-1)).toBe('All packages are up to date.');
    expect(r.ui?.paced).toBe(true);
  });
  it('as root no sudo is needed, and the hint says apt without sudo', () => {
    const s = fresh({ ...FIXTURE, user: 'root', home: '/root' });
    expect(sh(s, 'htop')).toBe("Command 'htop' not found, but can be installed with:\napt install htop");
    expect(run(s, 'apt install -y htop').exit).toBe(0);
  });
});

describe('apk on an Alpine-like machine', () => {
  it('has apk, not apt; busybox vi is there, vim and nano are not', () => {
    const s = fresh(alpine);
    expect(sh(s, 'apt install vim')).toMatch(/^apt: command not found/);
    expect(sh(s, 'dpkg -l')).toMatch(/^dpkg: command not found/);
    expect(run(s, 'vi notes.txt').ui?.editor?.mode).toBe('vim');
    expect(sh(s, 'vim notes.txt')).toBe("-ash: vim: not found\n(Alpine's shell says only that. Packages come from apk: apk add vim)");
    expect(sh(s, 'nano x')).toMatch(/^-ash: nano: not found/);
  });
  it('apk add, del, search and info', () => {
    const s = fresh(alpine);
    expect(sh(s, 'apk add vim')).toMatch(/^ERROR: Unable to lock database: Permission denied/);
    const add = run(s, 'sudo apk add vim');
    expect(add.question).toBeUndefined();
    expect(add.out).toEqual(['(1/3) Installing xxd (1.0-r0)', '(2/3) Installing vim-common (1.0-r0)', '(3/3) Installing vim (9.1.0414-r0)', 'Executing busybox-1.36.1-r29.trigger', 'OK: 21 MiB in 7 packages']);
    expect(run(s, 'vim x').ui?.editor?.mode).toBe('vim');
    expect(sh(s, 'apk search -v jq')).toBe('jq-1.7.1-r0 - lightweight and flexible command-line JSON processor');
    expect(sh(s, 'apk search procps')).toBe('procps-ng-4.0.4-r0');
    expect(sh(s, 'apk info')).toMatch(/\nvim$/m);
    expect(sh(s, 'apk info -L vim')).toMatch(/^vim-9\.1\.0414-r0 contains:\nusr\/bin\/vim/);
    expect(sh(s, 'sudo apk add nope')).toMatch(/^ERROR: unable to select packages:\n {2}nope \(no such package\):/);
    expect(sh(s, 'sudo apk del vim')).toMatch(/Purging vim \(9\.1\.0414-r0\)/);
    expect(fact(s, 'installed("vim")')).toBe(false);
    expect(sh(s, 'sudo apk del busybox')).toMatch(/is a dependency of alpine-base/);
    expect(sh(s, 'sudo apk update')).toMatch(/OK: 24166 distinct packages available/);
  });
});

describe('sudo', () => {
  const withPassword: ScenarioSpec = { ...FIXTURE, sudo: { password: 'hunter2' } };
  it('asks no password by default, and runs the command as root', () => {
    const s = fresh();
    expect(run(s, 'sudo whoami').out).toEqual(['root']);
    expect(sh(s, 'whoami')).toBe('dev');
    expect(sh(s, 'sudo id')).toMatch(/^uid=0\(root\)/);
  });
  it('with a scenario password: asks once, three tries, then gives up', () => {
    const s = fresh(withPassword);
    const r = run(s, 'sudo whoami');
    expect(r.question).toEqual({ text: '[sudo] password for dev: ', secret: true });
    expect(r.out).toEqual([]);
    const wrong = run(s, 'letmein');
    expect(wrong.out).toEqual(['Sorry, try again.']);
    expect(wrong.question?.secret).toBe(true);
    expect(run(s, 'hunter2').out).toEqual(['root']);
    // remembered for the session
    expect(run(s, 'sudo whoami').question).toBeUndefined();
    run(s, 'sudo -k');
    run(s, 'sudo whoami');
    run(s, 'a');
    run(s, 'b');
    const gave = run(s, 'c');
    expect(gave.out).toEqual(['sudo: 3 incorrect password attempts']);
    expect(gave.question).toBeUndefined();
    expect(s.state.history).not.toContain('hunter2'); // passwords never go into history
  });
  it('the password then the [Y/n]: both questions in a row, and the rest of the line runs after', () => {
    const s = fresh(withPassword);
    expect(run(s, 'sudo apt install vim && echo done').question?.secret).toBe(true);
    expect(run(s, 'hunter2').question?.text).toBe('Do you want to continue? [Y/n] ');
    const y = run(s, 'Y');
    expect(y.out.at(-1)).toBe('done');
    expect(fact(s, 'installed("vim")')).toBe(true);
  });
  it('sudo -i opens a root shell; exit goes back', () => {
    const s = fresh();
    run(s, 'sudo -i');
    expect(sh(s, 'whoami')).toBe('root');
    expect(sh(s, 'pwd')).toBe('/root');
    expect(run(s, 'apt install -y tree').exit).toBe(0);
    expect(run(s, 'exit').out).toEqual(['logout']);
    expect(sh(s, 'whoami')).toBe('dev');
    expect(sh(s, 'pwd')).toBe('/home/dev');
    run(s, 'sudo su');
    expect(sh(s, 'pwd')).toBe('/home/dev');
    expect(run(s, 'logout').out).toEqual(['logout']);
  });
  it('su asks root\'s password, which nobody here knows', () => {
    const s = fresh();
    expect(run(s, 'su').question).toEqual({ text: 'Password: ', secret: true });
    expect(run(s, 'guess').out).toEqual(['su: Authentication failure']);
  });
  it('sudo -l, bad options and sudo alone', () => {
    const s = fresh();
    expect(sh(s, 'sudo -l')).toMatch(/User dev may run the following commands on box:\n {4}\(ALL : ALL\) ALL/);
    expect(sh(s, 'sudo -Z ls')).toMatch(/^sudo: invalid option -- 'Z'/);
    expect(run(s, 'sudo').exit).toBe(1);
  });
});

describe('the installed() fact', () => {
  it('type-checks in conditions and the validator knows the package names', () => {
    expect(() => compile('installed("vim")', SCENARIO_FACTS)).not.toThrow();
    const s = createSession(FIXTURE, { t, packages: content().packages });
    expect(fact(s, 'installed("nano") && !installed("vim")')).toBe(true);
    expect(fact(s, 'installed("constructor")')).toBe(false);
  });
});
