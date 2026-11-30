// An enterprise-Linux-like machine (DESIGN.md, RHEL-like machines; src/sim/shell/dnf.ts): dnf and
// yum install from the catalogue, ask "Is this ok [y/N]" (default no), need root, and rpm queries
// what is there. Mark, 30 Nov 2026: "I would at least want a sudo dnf install vim to be possible".

import { describe, expect, it } from 'vitest';
import type { ScenarioSpec } from '../../src/content/types';
import { compile, test as holds } from '../../src/rules/expr';
import { SCENARIO_FACTS } from '../../src/rules/registries';
import { scenarioEnv } from '../../src/sim/facts';
import { run, type Session } from '../../src/sim/session';
import { FIXTURE, session, sh } from '../helpers';

const rhel: ScenarioSpec = { ...FIXTURE, distro: 'rhel', git: undefined };
const fresh = (spec: ScenarioSpec = rhel): Session => session(spec);
const fact = (s: Session, src: string) => holds(compile(src, SCENARIO_FACTS), scenarioEnv({ state: () => s.state, initial: s.initial, spec: s.spec, hintBoost: 0 }));

describe('dnf on an enterprise-Linux-like machine', () => {
  it('is that kind of machine: os-release, the wheel group, no apt, only vi', () => {
    const s = fresh();
    expect(sh(s, 'cat /etc/os-release')).toMatch(/NAME="Nines Enterprise Linux"\nVERSION="9\.4"\nID="nines-el"\nID_LIKE="rhel centos fedora"/);
    expect(sh(s, 'grep wheel /etc/group')).toBe('wheel:x:10:dev');
    expect(sh(s, 'apt install vim')).toMatch(/^-bash: apt: command not found|command not found/);
    expect(sh(s, 'apk add vim')).toMatch(/command not found/);
    // vim is not there, and the shell says where it comes from
    const r = run(s, 'vim notes.txt');
    expect(r.exit).toBe(127);
    expect(r.out[0]).toBe('-bash: vim: command not found');
    expect(r.out[1]).toMatch(/sudo dnf install vim/);
    // vi is (vim-minimal)
    expect(run(s, 'vi notes.txt').ui?.editor?.mode).toBe('vim');
  });

  it('dnf install needs root', () => {
    const s = fresh();
    const r = run(s, 'dnf install vim');
    expect(r.exit).toBe(1);
    expect(r.out).toEqual(['Error: This command has to be run with superuser privileges (under the root user on most systems).']);
    expect(fact(s, 'installed("vim")')).toBe(false);
  });

  it('sudo dnf install vim: the transaction, "Is this ok [y/N]", then installed; vim works', () => {
    const s = fresh();
    const r = run(s, 'sudo dnf install vim');
    expect(r.question).toEqual({ text: 'Is this ok [y/N]: ', secret: false });
    const text = r.out.join('\n');
    expect(text).toMatch(/^Last metadata expiration check: 0:12:34 ago on Thu 26 Nov 2026 08:47:26 CET\.\nDependencies resolved\./);
    expect(text).toMatch(/Installing:\n vim-enhanced +x86_64 +2:8\.2\.2637-20\.el9_1 +appstream/);
    expect(text).toMatch(/Installing dependencies:\n gpm-libs .*\n vim-common .*\n vim-filesystem /);
    expect(text).toMatch(/Transaction Summary\n=+\nInstall  4 Packages/);
    expect(fact(s, 'installed("vim")')).toBe(false);
    const y = run(s, 'y');
    const after = y.out.join('\n');
    expect(after).toMatch(/^Downloading Packages:/);
    expect(after).toMatch(/Installing +: vim-enhanced-8\.2\.2637-20\.el9_1 +4\/4/);
    expect(after).toMatch(/Installed:\n[\s\S]*vim-enhanced-8\.2\.2637-20\.el9_1\.x86_64/);
    expect(after).toMatch(/Complete!$/);
    expect(after).not.toMatch(/Last metadata/); // the part before the question is not printed twice
    expect(fact(s, 'installed("vim")')).toBe(true);
    expect(run(s, 'vim notes.txt').ui?.editor).toEqual({ path: '/home/dev/notes.txt', content: 'alpha\nbeta\nGamma\n', mode: 'vim' });
    expect(sh(s, 'sudo dnf install vim-enhanced')).toMatch(/Package vim-enhanced-8\.2\.2637-20\.el9_1\.x86_64 is already installed\.\nDependencies resolved\.\nNothing to do\.\nComplete!/);
  });

  it('the default answer is no: Enter aborts, and -y does not ask', () => {
    const s = fresh();
    run(s, 'sudo dnf install tree');
    const no = run(s, '');
    expect(no.out).toEqual(['Operation aborted.']);
    expect(fact(s, 'installed("tree")')).toBe(false);
    const yes = run(s, 'sudo dnf -y install tree');
    expect(yes.question).toBeUndefined();
    expect(yes.out.join('\n')).toMatch(/Install  1 Package\n[\s\S]*Complete!/);
    expect(fact(s, 'installed("tree")')).toBe(true);
    expect(sh(s, 'tree -L 1 /home')).toMatch(/dev/);
  });

  it('yum is dnf; an unknown package is "No match for argument"', () => {
    const s = fresh();
    expect(sh(s, 'sudo yum install -y jq')).toMatch(/Installing:\n jq /);
    expect(fact(s, 'installed("jq")')).toBe(true);
    const r = run(s, 'sudo dnf install -y htop');
    expect(r.exit).toBe(1);
    // htop is not in the base repositories of such a machine (it would come from an extra repository)
    expect(r.out.slice(-2)).toEqual(['No match for argument: htop', 'Error: Unable to find a match: htop']);
  });

  it('dnf remove takes the unused dependencies along and refuses protected packages', () => {
    const s = fresh();
    run(s, 'sudo dnf install -y vim');
    const r = run(s, 'sudo dnf remove vim');
    expect(r.question?.text).toBe('Is this ok [y/N]: ');
    expect(r.out.join('\n')).toMatch(/Removing:\n vim-enhanced[\s\S]*Removing unused dependencies:\n gpm-libs[\s\S]*Remove  4 Packages/);
    expect(run(s, 'y').out.join('\n')).toMatch(/Erasing +: vim-enhanced[\s\S]*Removed:[\s\S]*Complete!/);
    expect(fact(s, 'installed("vim")')).toBe(false);
    expect(sh(s, 'rpm -qa | grep -c vim-common')).toBe('0');
    expect(sh(s, 'sudo dnf remove -y sudo')).toMatch(/removing the following protected packages: sudo/);
  });

  it('search, info, list installed, provides, repolist, check-update', () => {
    const s = fresh();
    expect(sh(s, 'dnf search vim')).toMatch(/=+ Name Matched: vim =+\nvim-enhanced\.x86_64 : Vi IMproved - enhanced vi editor\nvim-minimal\.x86_64 : A minimal version of the VIM editor/);
    expect(sh(s, 'dnf info vim')).toMatch(/Available Packages\nName {9}: vim-enhanced\nEpoch {8}: 2\nVersion {6}: 8\.2\.2637\nRelease {6}: 20\.el9_1\nArchitecture : x86_64[\s\S]*Repository {3}: appstream/);
    expect(sh(s, 'dnf info bash')).toMatch(/Installed Packages\nName {9}: bash[\s\S]*Repository {3}: @System/);
    const installed = sh(s, 'dnf list installed');
    expect(installed).toMatch(/^Last metadata[^\n]*\nInstalled Packages\n/);
    expect(installed).toMatch(/\nbash\.x86_64 +5\.1\.8-9\.el9 +@System/);
    expect(installed).not.toMatch(/vim-enhanced/);
    expect(sh(s, 'dnf provides vim')).toMatch(/vim-enhanced-2:8\.2\.2637-20\.el9_1\.x86_64 : Vi IMproved[\s\S]*Repo {8}: appstream/);
    expect(sh(s, 'dnf repolist')).toBe('repo id                        repo name\nappstream                      Nines Enterprise Linux 9 - AppStream\nbaseos                         Nines Enterprise Linux 9 - BaseOS\nextras                         Nines Enterprise Linux 9 - Extras packages');
    const cu = run(s, 'dnf check-update');
    expect(cu.exit).toBe(0);
    expect(run(s, 'dnf frobnicate').out[0]).toBe('No such command: frobnicate. Please use /usr/bin/dnf --help');
  });

  it('is deterministic: the same lines give the same output', () => {
    const a = fresh();
    const b = fresh();
    for (const line of ['sudo dnf install vim', 'y', 'rpm -qa', 'dnf list installed', 'rpm -qi vim-enhanced']) expect(run(a, line).out).toEqual(run(b, line).out);
  });
});

describe('rpm queries', () => {
  it('rpm -qa lists name-version-release.arch; -q, -qi, -ql, -qf', () => {
    const s = fresh();
    const all = sh(s, 'rpm -qa');
    expect(all).toMatch(/^bash-5\.1\.8-9\.el9\.x86_64$/m);
    expect(all).not.toMatch(/vim-enhanced/);
    expect(run(s, 'rpm -q vim-enhanced')).toMatchObject({ exit: 1, out: ['package vim-enhanced is not installed'] });
    run(s, 'sudo dnf install -y vim');
    expect(sh(s, 'rpm -q vim-enhanced')).toBe('vim-enhanced-8.2.2637-20.el9_1.x86_64');
    expect(sh(s, 'rpm -qa | grep vim')).toBe('vim-common-8.2.2637-20.el9_1.x86_64\nvim-enhanced-8.2.2637-20.el9_1.x86_64\nvim-filesystem-8.2.2637-20.el9_1.x86_64\nvim-minimal-8.2.2637-20.el9_1.x86_64');
    expect(sh(s, 'rpm -qi vim-enhanced')).toMatch(/^Name {8}: vim-enhanced\nEpoch {7}: 2\nVersion {5}: 8\.2\.2637\nRelease {5}: 20\.el9_1\nArchitecture: x86_64/);
    expect(sh(s, 'rpm -ql vim-enhanced')).toMatch(/^\/usr\/bin\/vim$/m);
    expect(sh(s, 'rpm -qf /usr/bin/vim')).toBe('vim-enhanced-8.2.2637-20.el9_1.x86_64');
    expect(sh(s, 'sudo rpm -i foo.rpm')).toMatch(/use dnf install/);
  });
  it('patterns are bounded: a run of stars cannot hang rpm or dnf; --info is a long option', () => {
    const s = fresh();
    const stars = '*'.repeat(40) + 'Z';
    const t0 = Date.now();
    expect(run(s, `rpm -qa '${stars}'`).exit).toBe(1);
    expect(run(s, `dnf list '${stars}'`).exit).toBe(1);
    expect(Date.now() - t0).toBeLessThan(2000);
    expect(sh(s, 'rpm -q --info bash')).toMatch(/^Name {8}: bash/);
    expect(sh(s, 'rpm -qf constructor')).toMatch(/No such file or directory/);
  });
  it('rpm and dnf exist only on such a machine', () => {
    expect(sh(session(FIXTURE), 'rpm -qa')).toMatch(/not found/);
    expect(sh(session(FIXTURE), 'dnf install vim')).toMatch(/not found/);
    expect(sh(session({ ...FIXTURE, distro: 'alpine', git: undefined }), 'yum install vim')).toMatch(/not found/);
  });
});
