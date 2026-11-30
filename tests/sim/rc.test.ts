// The player's own shell (DESIGN.md, Your own shell; src/sim/shell/rc.ts): ~/.bashrc and ~/.zshrc
// read when a terminal opens and by source, aliases, exported variables, the prompt, simple
// functions, zsh installed and started or chosen with chsh, and what goes back to the save.

import { describe, expect, it } from 'vitest';
import type { ScenarioSpec } from '../../src/content/types';
import { expandAliases, functionDef, rcLines } from '../../src/sim/shell/rc';
import { createSession, prompt, run, saveFile, shellChanges, type Session } from '../../src/sim/session';
import { content, FIXTURE, sh, t } from '../helpers';

const open = (opts: { dotfiles?: Record<string, string>; shell?: 'bash' | 'zsh' } = {}, spec: ScenarioSpec = FIXTURE): Session =>
  createSession(spec, { t, packages: content().packages, ...opts });

const BASHRC = [
  '# my .bashrc',
  "alias ll='ls -l'",
  "alias gs='git status'",
  'export EDITOR=vim',
  "PS1='[\\u@\\h \\W]\\$ '",
  'greet() { echo "hello, $1"; }',
  'mkcd() {',
  '  mkdir -p "$1"',
  '  cd "$1"',
  '}',
  'if [ -f ~/.bash_aliases ]; then',
  '  . ~/.bash_aliases',
  'fi',
  '[ -f ~/.bash_aliases ] && . ~/.bash_aliases',
].join('\n');

describe('alias expansion (text only)', () => {
  const a = { ll: 'ls -l', gs: 'git status', ls: 'ls -F', sudo: 'sudo ', l: 'll -a' };
  it('expands the first word of each command, never the same alias twice, never quoted', () => {
    expect(expandAliases('ll /tmp', a)).toBe('ls -F -l /tmp');
    expect(expandAliases('cat x | ll; gs && echo ll', a)).toBe('cat x | ls -F -l; git status && echo ll');
    expect(expandAliases("'ll' /tmp", a)).toBe("'ll' /tmp");
    expect(expandAliases('\\ll', a)).toBe('\\ll');
    expect(expandAliases('l', a)).toBe('ls -F -l -a');
    // an alias ending in a space makes the next word a candidate: sudo ll
    expect(expandAliases('sudo ll /root', a)).toBe('sudo  ls -F -l /root');
    expect(expandAliases('FOO=1 ll', a)).toBe('FOO=1 ls -F -l');
    expect(expandAliases('echo "ll; gs" # ll', a)).toBe('echo "ll; gs" # ll');
  });
  it('function definitions and an rc file\'s lines', () => {
    expect(functionDef('greet() { echo hi; }')).toEqual({ name: 'greet', body: 'echo hi' });
    expect(functionDef('function up { cd ..; ls; }')).toEqual({ name: 'up', body: 'cd ..; ls' });
    expect(functionDef('echo {a,b}')).toBeNull();
    const lines = rcLines(BASHRC);
    expect(lines.map((l) => l.kind)).toEqual(['run', 'run', 'run', 'run', 'function', 'function', 'skip', 'run']);
    expect(lines[5]).toEqual({ n: 7, kind: 'function', name: 'mkcd', body: 'mkdir -p "$1"; cd "$1"' });
    expect(lines[6]).toEqual({ n: 11, kind: 'skip', what: 'if' });
  });
});

describe('~/.bashrc follows the player into a terminal', () => {
  it('is written into the home and read before the first prompt: aliases, exports, PS1, functions', () => {
    const s = open({ dotfiles: { '.bashrc': BASHRC } });
    expect(s.state.counters).toEqual({ commands: 0, fails: 0 });
    expect(s.startup).toEqual(['~/.bashrc: line 11: this terminal does not run \'if\' blocks (yet); skipped to their end']);
    expect(sh(s, 'cat ~/.bashrc')).toBe(BASHRC);
    expect(prompt(s.state)).toBe('[dev@box ~]$ ');
    expect(sh(s, 'll notes.txt')).toMatch(/^-rw-r--r-- .* notes\.txt$/);
    expect(sh(s, 'alias')).toBe("alias gs='git status'\nalias ll='ls -l'");
    expect(sh(s, 'type ll')).toBe("ll is aliased to `ls -l'");
    expect(sh(s, 'echo $EDITOR')).toBe('vim');
    expect(sh(s, 'env | grep EDITOR')).toBe('EDITOR=vim');
    expect(sh(s, 'greet world')).toBe('hello, world');
    run(s, 'mkcd /tmp/new');
    expect(s.state.cwd).toBe('/tmp/new');
    expect(prompt(s.state)).toBe('[dev@box new]$ ');
    // reading the rc file is not something the player did
    expect(s.state.history).toEqual(['cat ~/.bashrc', 'll notes.txt', 'alias', 'type ll', 'echo $EDITOR', 'env | grep EDITOR', 'greet world', 'mkcd /tmp/new']);
    expect(s.state.counters.commands).toBe(8);
    expect(s.state.ran).not.toContain('export');
  });
  it('a scenario\'s own .bashrc wins and stays the scenario\'s; no dotfiles leaves the home as it was', () => {
    const spec: ScenarioSpec = { ...FIXTURE, files: { ...FIXTURE.files, '/home/dev/.bashrc': "alias rm='rm -i'\n" } };
    const s = open({ dotfiles: { '.bashrc': BASHRC } }, spec);
    expect(sh(s, 'cat ~/.bashrc')).toBe("alias rm='rm -i'");
    expect(sh(s, 'alias')).toBe("alias rm='rm -i'");
    run(s, "echo \"alias ll='ls -l'\" >> ~/.bashrc");
    expect('.bashrc' in shellChanges(s).dotfiles).toBe(false);
    expect(open().state.fs['/home/dev/.bashrc']).toBeUndefined();
  });
  it('typed aliases and functions work, unalias forgets; source reads a changed file', () => {
    const s = open();
    run(s, "alias la='ls -A'");
    expect(sh(s, 'la /home/dev | grep -c notes')).toBe('1');
    run(s, 'unalias la');
    expect(sh(s, 'la')).toMatch(/la: command not found/);
    run(s, 'hi() { echo "hi $1 ($#)"; }');
    expect(sh(s, 'hi there you')).toBe('hi there (2)');
    expect(sh(s, 'type hi')).toMatch(/^hi is a function\nhi \(\) /);
    run(s, "echo \"alias ll='ls -l'\" > ~/.bashrc");
    expect(sh(s, 'll')).toMatch(/command not found/);
    run(s, 'source ~/.bashrc');
    expect(sh(s, 'type ll')).toBe("ll is aliased to `ls -l'");
    run(s, "echo \"PS1='\\w > '\" >> ~/.bashrc");
    run(s, '. ~/.bashrc');
    expect(prompt(s.state)).toBe('~ > ');
    expect(sh(s, 'source ~/nope')).toBe('bash: /home/dev/nope: No such file or directory');
  });
  it('prompt escapes: colours dropped, \\t from the machine\'s clock, $VARS, root\'s #', () => {
    const s = open({ dotfiles: { '.bashrc': "PS1='\\[\\e[1;32m\\]\\u@\\H\\[\\e[0m\\]:\\w \\A\\$ '\n" } });
    expect(prompt(s.state)).toBe('dev@box:~ 09:00$ ');
    run(s, 'sudo -i');
    expect(prompt(s.state)).toMatch(/^root@box:~ \d\d:\d\d# $/);
  });
  it('a file that sources itself ends; as the terminal opens only configuring lines run', () => {
    const loop = open({ dotfiles: { '.bashrc': 'source ~/.bashrc\n' } });
    expect(loop.startup.join('\n')).toMatch(/sourced too deeply/);
    const busy = open({ dotfiles: { '.bashrc': "alias ok='echo ok'\nrm -rf /\necho hi > ~/made-by-rc.txt\nf() { f; f; f; }\nf\nexport X=1\n" } });
    expect(busy.startup).toEqual([
      '~/.bashrc: line 2: not run as the terminal opens (only aliases, exports, the prompt and options are); type it, or source the file',
      '~/.bashrc: line 3: not run as the terminal opens (only aliases, exports, the prompt and options are); type it, or source the file',
      '~/.bashrc: line 5: not run as the terminal opens (only aliases, exports, the prompt and options are); type it, or source the file',
    ]);
    expect(busy.state.fs['/home/dev/made-by-rc.txt']).toBeUndefined();
    expect(sh(busy, 'ls /etc | head -n 1')).not.toBe('');
    expect([sh(busy, 'ok'), sh(busy, 'echo $X')]).toEqual(['ok', '1']);
  });
  it('a function that calls itself over and over stops after a bounded number of commands', () => {
    const s = open();
    run(s, 'f() { f; f; f; }');
    const r = run(s, 'f');
    expect(r.out.join('\n')).toMatch(/maximum function nesting level exceeded \(16\)|stopped after 2000 commands/);
    expect(r.out.length).toBeLessThan(5000);
    expect(sh(s, 'echo still here')).toBe('still here');
  });
});

describe('zsh and chsh', () => {
  it('zsh is a package: install it, start it (it reads ~/.zshrc, its own prompt), exit goes back', () => {
    const s = open({ dotfiles: { '.zshrc': "alias k='kubectl'\nPROMPT='%F{cyan}%n%f %1~ %# '\nsetopt autocd\nautoload -Uz compinit && compinit\n", '.bashrc': "alias ll='ls -l'\n" } });
    expect(sh(s, 'zsh')).toMatch(/Command 'zsh' not found, but can be installed with:\nsudo apt install zsh/);
    run(s, 'sudo apt install -y zsh');
    expect(sh(s, 'zsh')).toBe('');
    expect(s.state.shell).toBe('zsh');
    expect(prompt(s.state)).toBe('dev ~ % ');
    expect(sh(s, 'type k')).toBe("k is aliased to `kubectl'");
    expect(sh(s, 'echo $0')).toBe('zsh');
    run(s, 'exit');
    expect(s.state.shell).toBe('bash');
    expect(prompt(s.state)).toBe('dev@box:~$ ');
    expect(sh(s, 'type k')).toBe('bash: type: k: not found');
    expect(sh(s, 'type ll')).toBe("ll is aliased to `ls -l'");
  });
  it('chsh -s /bin/zsh needs zsh, changes /etc/passwd and the login shell the game keeps', () => {
    const s = open();
    expect(sh(s, 'chsh -s /bin/zsh')).toMatch(/^chsh: \/bin\/zsh is an invalid shell\n\(zsh is not installed on this machine: sudo apt install zsh\)$/);
    run(s, 'sudo apt install -y zsh');
    expect(run(s, 'chsh -s /bin/zsh').exit).toBe(0);
    expect(sh(s, 'grep ^dev: /etc/passwd')).toMatch(/:\/bin\/zsh$/);
    expect(sh(s, 'echo $SHELL')).toBe('/bin/zsh');
    expect(shellChanges(s)).toEqual({ dotfiles: { '.bashrc': null, '.zshrc': null, '.bash_aliases': null, '.profile': null, '.vimrc': null, '.nanorc': null }, shell: 'zsh' });
    // and back to bash in the same terminal: the save hears that too
    run(s, 'chsh -s /bin/bash');
    expect(shellChanges(s).shell).toBe('bash');
  });
  it('the next terminal starts in zsh where it is installed, and says so where it is not', () => {
    const zshMachine: ScenarioSpec = { ...FIXTURE, packages: { installed: ['zsh'] } };
    const s = open({ shell: 'zsh', dotfiles: { '.zshrc': "PROMPT='%n@%m %~ %# '\n" } }, zshMachine);
    expect(s.state.shell).toBe('zsh');
    expect(prompt(s.state)).toBe('dev@box ~ % ');
    expect(sh(s, 'grep ^dev: /etc/passwd')).toMatch(/:\/bin\/zsh$/);
    const plain = open({ shell: 'zsh' });
    expect(plain.state.shell).toBe('bash');
    expect(plain.startup).toEqual(['(Your login shell is zsh, but this machine has no zsh: bash it is. Install zsh here to use it.)']);
  });
});

describe('what goes back to the save', () => {
  it('a changed, new or deleted own dotfile, from the editor or a redirect', () => {
    const s = open({ dotfiles: { '.bashrc': "alias ll='ls -l'\n" } });
    // every own dotfile as it stands, the save compares; no login shell before chsh
    expect(shellChanges(s)).toEqual({ dotfiles: { ...{ '.bashrc': null, '.zshrc': null, '.bash_aliases': null, '.profile': null, '.vimrc': null, '.nanorc': null }, '.bashrc': "alias ll='ls -l'\n" } });
    saveFile(s, '/home/dev/.bashrc', "alias ll='ls -lh'\n");
    run(s, "echo 'set number' > ~/.vimrc");
    expect(shellChanges(s).dotfiles).toMatchObject({ '.bashrc': "alias ll='ls -lh'\n", '.vimrc': 'set number\n' });
    // put back as it was: reported as it is, so the save takes the old text back too
    saveFile(s, '/home/dev/.bashrc', "alias ll='ls -l'\n");
    expect(shellChanges(s).dotfiles['.bashrc']).toBe("alias ll='ls -l'\n");
    run(s, 'rm ~/.bashrc');
    expect(shellChanges(s).dotfiles['.bashrc']).toBeNull();
  });
  it('is deterministic: the same rc file and lines give the same output', () => {
    const a = open({ dotfiles: { '.bashrc': BASHRC } });
    const b = open({ dotfiles: { '.bashrc': BASHRC } });
    for (const line of ['ll', 'greet you', 'mkcd /tmp/x', 'alias']) expect(run(a, line).out).toEqual(run(b, line).out);
    expect(prompt(a.state)).toBe(prompt(b.state));
  });
});
