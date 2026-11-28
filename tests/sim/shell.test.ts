// The shell around the commands (src/sim/session.ts, src/sim/shell/parse.ts, files.ts): pipes
// through the text tools, command lists with exit codes, redirection into the virtual
// filesystem, variables, history expansion, and the files commands (touch, mkdir, cp, tee, cut).

import { describe, expect, it } from 'vitest';
import type { ScenarioSpec } from '../../src/content/types';
import { prompt, run, type Session } from '../../src/sim/session';
import { FIXTURE, session, sh } from '../helpers';

const fresh = (spec: ScenarioSpec = FIXTURE): Session => session(spec);
const cat = (s: Session, p: string): string | undefined => {
  const n = s.state.fs[p];
  return n?.type === 'file' ? n.content : undefined;
};

describe('pipes through the text tools', () => {
  it('grep, head, tail, wc, sort, uniq and cut read stdin', () => {
    const s = fresh();
    expect(sh(s, 'cat /etc/passwd | grep bash | cut -d: -f1')).toBe('root\ndev');
    expect(sh(s, 'cat /etc/passwd | cut -d: -f1,7 | head -n 2')).toBe('root:/bin/bash\ndaemon:/usr/sbin/nologin');
    expect(sh(s, 'cat /etc/passwd | wc -l')).toBe('7');
    expect(sh(s, 'cut -d: -f7 /etc/passwd | sort | uniq -c | sort -rn | head -1')).toMatch(/^\s+5 \/usr\/sbin\/nologin$/);
    expect(sh(s, 'cat notes.txt | tail -n 1')).toBe('Gamma');
    expect(sh(s, 'echo hello world | cut -c 1-5')).toBe('hello');
    expect(sh(s, 'journalctl -u web | grep -c error')).toBe('1');
  });
  it('a failed command in a pipe prints its error, and the next one reads nothing', () => {
    const s = fresh();
    const r = run(s, 'cat nope.txt | wc -l');
    expect(r.out).toEqual(['cat: nope.txt: No such file or directory', '0']);
    expect(r.exit).toBe(0); // the pipeline's status is its last command's, as in bash
  });
  it('a missing command in a pipe does not stop the rest', () => {
    const s = fresh();
    expect(run(s, 'nosuch | wc -l').out).toEqual(["nosuch: command not found. This machine's shell has no 'nosuch' (yet); help lists what it does have.", '0']);
  });
});

describe('command lists: ; && ||', () => {
  it('&& runs on success, || on failure, ; always; $? holds the last status', () => {
    const s = fresh();
    expect(sh(s, 'true && echo yes || echo no')).toBe('yes');
    expect(sh(s, 'false && echo yes || echo no')).toBe('no');
    expect(sh(s, 'false; echo $?')).toBe('1');
    expect(sh(s, 'ls nope; echo $?')).toBe("ls: cannot access 'nope': No such file or directory\n2");
    expect(sh(s, 'cd /var && pwd')).toBe('/var');
    expect(sh(s, 'cd /nope && pwd')).toMatch(/No such file or directory$/);
    expect(sh(s, 'grep -q zzz ~/notes.txt || echo absent')).toBe('absent');
    expect(sh(s, 'echo $?')).toBe('0');
  });
  it('#31 refused && ; now systemctl restart && systemctl status works', () => {
    const s = fresh();
    run(s, 'echo "port 8080" > /etc/app.conf');
    const r = run(s, 'systemctl restart web && systemctl is-active web');
    expect(r.out).toEqual(['active']);
    expect(s.state.services['web']!.state).toBe('active');
  });
  it('a failed attempt counts once per line', () => {
    const s = fresh();
    const before = s.state.counters.fails;
    run(s, 'false; ls nope; cat nope');
    expect(s.state.counters.fails).toBe(before + 1);
  });
});

describe('redirection into the virtual filesystem', () => {
  it('> writes, >> appends, < reads', () => {
    const s = fresh();
    expect(run(s, 'echo one > /tmp/x.txt').out).toEqual([]);
    run(s, 'echo two >> /tmp/x.txt');
    expect(cat(s, '/tmp/x.txt')).toBe('one\ntwo\n');
    expect(sh(s, 'wc -l < /tmp/x.txt')).toBe('2');
    run(s, 'grep -i gamma notes.txt > found.txt');
    expect(cat(s, '/home/dev/found.txt')).toBe('Gamma\n');
    run(s, 'sort -r < notes.txt > sorted.txt');
    expect(cat(s, '/home/dev/sorted.txt')).toBe('beta\nalpha\nGamma\n');
  });
  it('> truncates even when the command fails; errors stay on the screen unless 2> takes them', () => {
    const s = fresh();
    const r = run(s, 'cat nope > out.txt');
    expect(r.out).toEqual(['cat: nope: No such file or directory']);
    expect(cat(s, '/home/dev/out.txt')).toBe('');
    expect(run(s, 'cat nope 2> err.txt').out).toEqual([]);
    expect(cat(s, '/home/dev/err.txt')).toBe('cat: nope: No such file or directory\n');
    expect(run(s, 'cat nope 2>/dev/null').out).toEqual([]);
    expect(run(s, 'ls nope notes.txt > both.txt 2>&1').out).toEqual([]);
    expect(cat(s, '/home/dev/both.txt')).toMatch(/cannot access 'nope'/);
    run(s, 'cat nope &> all.txt');
    expect(cat(s, '/home/dev/all.txt')).toMatch(/No such file/);
    expect(run(s, 'echo hi > /dev/null').out).toEqual([]);
  });
  it('a bad target stops the command before it runs, as in bash', () => {
    const s = fresh();
    expect(sh(s, 'echo hi > /nope/x')).toBe('bash: /nope/x: No such file or directory');
    expect(sh(s, 'echo hi > /tmp')).toBe('bash: /tmp: Is a directory');
    expect(sh(s, 'rm notes.txt > /nope/x; ls notes.txt')).toMatch(/notes\.txt$/); // rm never ran
    expect(sh(s, 'wc -l < nope')).toBe('bash: nope: No such file or directory');
    expect(sh(s, 'echo x > $NOPE')).toBe('bash: $NOPE: ambiguous redirect');
  });
  it('a full disk refuses the write', () => {
    const full: ScenarioSpec = { ...FIXTURE, mounts: [{ path: '/', device: '/dev/sda1', size: '10G', base_used: '2G' }, { path: '/var', device: '/dev/sdb1', size: '850M', base_used: '0' }] };
    const s = fresh(full);
    expect(sh(s, 'echo hello >> /var/log/app.log')).toBe('bash: /var/log/app.log: No space left on device');
    expect(sh(s, 'echo hello >> /tmp/fine.log')).toBe('');
  });
  it('a size-only log appended to keeps its size and gains a tail', () => {
    const s = fresh();
    const before = (s.state.fs['/var/log/app.log'] as { size: number }).size;
    run(s, 'echo marker >> /var/log/app.log');
    expect((s.state.fs['/var/log/app.log'] as { size: number }).size).toBe(before + 7);
    expect(sh(s, 'tail -n 1 /var/log/app.log')).toBe('marker');
  });
  it('the editor sees what redirection wrote, and facts read it', () => {
    const s = fresh();
    run(s, 'echo "port 8080" > /etc/app.conf');
    expect(run(s, 'systemctl restart web').exit).toBe(0);
    expect(run(s, '').won).toBe(true);
  });
});

describe('variables', () => {
  it('export, $VAR, ${VAR}, env, unset; quotes decide splitting', () => {
    const s = fresh();
    expect(sh(s, 'echo $HOME $USER')).toBe('/home/dev dev');
    run(s, 'export GREETING="hi there"');
    expect(sh(s, 'echo $GREETING')).toBe('hi there');
    expect(sh(s, 'echo "${GREETING}!"')).toBe('hi there!');
    expect(sh(s, "echo '$GREETING'")).toBe('$GREETING');
    expect(sh(s, 'env | grep GREETING')).toBe('GREETING=hi there');
    expect(sh(s, 'printenv GREETING')).toBe('hi there');
    expect(sh(s, 'export | grep GREETING')).toBe('declare -x GREETING="hi there"');
    run(s, 'unset GREETING');
    expect(sh(s, 'echo "[$GREETING]"')).toBe('[]');
  });
  it('NAME=value sets a shell variable env does not show; export A=1 && echo $A expands late', () => {
    const s = fresh();
    run(s, 'COLOR=blue');
    expect(sh(s, 'echo $COLOR')).toBe('blue');
    expect(sh(s, 'env | grep COLOR')).toBe('');
    expect(sh(s, 'export A=1 && echo $A')).toBe('1');
    expect(sh(s, 'export PATH=$PATH:/opt/bin && echo $PATH')).toBe('/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin:/opt/bin');
    // a prefix assignment is for that command only
    expect(sh(s, 'TZ=UTC env | grep TZ')).toBe('TZ=UTC');
    expect(sh(s, 'echo "[$TZ]"')).toBe('[]');
    expect(sh(s, 'export 1BAD=x')).toBe("bash: export: `1BAD=x': not a valid identifier");
  });
  it('~ expands to home at the start of an unquoted word', () => {
    const s = fresh();
    expect(sh(s, 'echo ~ ~/x "~"')).toBe('/home/dev /home/dev/x ~');
  });
});

describe('history expansion', () => {
  it('sudo !! reruns the last line as root, and shows it', () => {
    const s = fresh();
    run(s, 'apt install -y tree');
    const r = run(s, 'sudo !!');
    expect(r.out[0]).toBe('sudo apt install -y tree');
    expect(r.exit).toBe(0);
    expect(s.state.history.at(-1)).toBe('sudo apt install -y tree');
    expect(sh(fresh(), '!!')).toBe('bash: !!: event not found');
    expect(sh(s, "echo '!!'")).toBe('!!');
  });
});

describe('files: touch, mkdir, rmdir, cp, tee', () => {
  it('create, copy and remove', () => {
    const s = fresh();
    expect(sh(s, 'touch a.txt && ls a.txt')).toBe('a.txt');
    expect(sh(s, 'mkdir -p deep/er/est && ls deep/er')).toBe('est/');
    expect(sh(s, 'mkdir deep')).toBe("mkdir: cannot create directory 'deep': File exists");
    expect(sh(s, 'mkdir x/y')).toBe("mkdir: cannot create directory 'x/y': No such file or directory");
    run(s, 'cp notes.txt deep/');
    expect(cat(s, '/home/dev/deep/notes.txt')).toBe('alpha\nbeta\nGamma\n');
    expect(sh(s, 'cp repo copy')).toBe("cp: -r not specified; omitting directory 'repo'");
    run(s, 'cp -r repo copy');
    expect(cat(s, '/home/dev/copy/README.md')).toBe('# repo\n');
    expect(sh(s, 'rmdir deep')).toBe("rmdir: failed to remove 'deep': Directory not empty");
    expect(sh(s, 'rmdir empty && ls empty')).toBe("ls: cannot access 'empty': No such file or directory");
  });
  it('tee writes and passes on; with sudo it is the classic way to write a root file', () => {
    const s = fresh();
    expect(sh(s, 'echo "port 8080" | sudo tee /etc/app.conf')).toBe('port 8080');
    expect(cat(s, '/etc/app.conf')).toBe('port 8080\n');
    run(s, 'echo more | tee -a /etc/app.conf > /dev/null');
    expect(cat(s, '/etc/app.conf')).toBe('port 8080\nmore\n');
  });
});

describe('extras from packages', () => {
  it('curl and wget reach this machine only', () => {
    const s = fresh({ ...FIXTURE, packages: { installed: ['curl', 'wget'] }, services: { nginx: { description: 'web', state: 'active' } }, files: { ...FIXTURE.files, '/var/www/html/index.html': '<h1>hi</h1>\n' } });
    expect(sh(s, 'curl localhost')).toBe('<h1>hi</h1>');
    expect(sh(s, 'curl -I http://127.0.0.1/')).toMatch(/^HTTP\/1\.1 200 OK\nServer: nginx\/1\.24\.0/);
    expect(sh(s, 'curl -s localhost/missing | grep -c 404')).toBe('2');
    expect(run(s, 'curl example.com').out).toEqual(['curl: (6) Could not resolve host: example.com']);
    expect(run(s, 'curl example.com').exit).toBe(6);
    expect(run(s, 'curl localhost:5000').out).toEqual(["curl: (7) Failed to connect to localhost port 5000 after 0 ms: Couldn't connect to server"]);
    run(s, 'wget -q localhost/index.html');
    expect(cat(s, '/home/dev/index.html')).toBe('<h1>hi</h1>\n');
  });
  it('ss and ip are always there; netstat after net-tools', () => {
    const s = fresh();
    expect(sh(s, 'ss -tlnp')).toMatch(/0\.0\.0\.0:22 .*sshd/);
    expect(sh(s, 'ip addr')).toMatch(/inet 10\.20\.0\.15\/24/);
    run(s, 'sudo apt install -y net-tools');
    expect(sh(s, 'netstat -tlnp')).toMatch(/LISTEN {6}412\/sshd/);
  });
  it('htop and ncdu draw one frame; rg searches like grep -rn', () => {
    const s = fresh({ ...FIXTURE, packages: { installed: ['htop', 'ncdu', 'ripgrep', 'cowsay'] } });
    expect(sh(s, 'htop')).toMatch(/PID USER/);
    expect(sh(s, 'ncdu /var')).toMatch(/\/log\n/);
    expect(sh(s, 'rg error /var/log')).toBe('/var/log/app.log\n2:error: disk');
    expect(sh(s, 'cowsay moo')).toMatch(/< moo >/);
  });
});

describe('prompt', () => {
  it("is $ for a user and # for root", () => {
    const s = fresh();
    expect(prompt(s.state)).toBe('dev@box:~$ ');
    run(s, 'sudo -i');
    expect(prompt(s.state)).toBe('root@box:~# ');
  });
});

describe('bounded and safe', () => {
  it('a long line, a huge write and runaway output are bounded', () => {
    const s = fresh();
    expect(sh(s, `echo ${'x'.repeat(2100)}`)).toMatch(/too long/);
    run(s, `echo ${'y'.repeat(1900)} > /tmp/big`);
    for (let i = 0; i < 10; i++) run(s, 'cat /tmp/big /tmp/big /tmp/big /tmp/big > /tmp/big2 && cat /tmp/big2 /tmp/big2 > /tmp/big');
    expect((s.state.fs['/tmp/big'] as { size: number }).size).toBeLessThanOrEqual(1024 * 1024);
    expect(sh(s, 'cat /tmp/big2 > /tmp/big3; echo $?')).toMatch(/^0$|^1$/m);
  });
  it('variables named after Object.prototype are just unset', () => {
    const s = fresh();
    expect(sh(s, 'echo "[$constructor][$__proto__][$toString]"')).toBe('[][][]');
    run(s, 'export __proto__=x');
    expect(sh(s, 'echo $__proto__')).toBe('x');
    expect(({} as Record<string, unknown>)['x']).toBeUndefined();
  });
});

describe('review findings (PR #36)', () => {
  it('a huge pipe is bounded and never throws out of run()', () => {
    const s = fresh();
    run(s, `echo ${'a'.repeat(1000)} > /tmp/g`);
    for (let i = 0; i < 9; i++) run(s, 'cat /tmp/g /tmp/g > /tmp/h && cp /tmp/h /tmp/g');
    expect(() => run(s, 'cat /tmp/g /tmp/g /tmp/g /tmp/g /tmp/g /tmp/g /tmp/g /tmp/g | wc -l')).not.toThrow();
    expect(Number(sh(s, 'cat /tmp/g /tmp/g | wc -l'))).toBeLessThanOrEqual(5000);
  });
  it('jq refuses nesting deeper than 256, as jq does', () => {
    const s = fresh({ ...FIXTURE, packages: { installed: ['jq'] }, files: { ...FIXTURE.files, '/tmp/deep.json': '['.repeat(60_000) + ']'.repeat(60_000) } });
    expect(() => run(s, 'jq . /tmp/deep.json')).not.toThrow();
    expect(sh(s, 'jq . /tmp/deep.json')).toMatch(/Exceeds depth limit for parsing/);
  });
  it('redirections are read left to right, like bash', () => {
    const s = fresh();
    expect(run(s, 'ls nope 2>&1 > out.txt').out).toEqual(["ls: cannot access 'nope': No such file or directory"]);
    expect(cat(s, '/home/dev/out.txt')).toBe('');
    expect(sh(s, 'grep x nope 2>&1 >/dev/null | wc -l')).toBe('1');
    expect(run(s, 'ls nope > both.txt 2>&1').out).toEqual([]);
    expect(cat(s, '/home/dev/both.txt')).toMatch(/cannot access 'nope'/);
  });
  it('a pattern that would backtrack for ages is refused at once', () => {
    const s = fresh();
    run(s, `echo ${'a'.repeat(40)}! > /tmp/re`);
    const t0 = performance.now();
    expect(run(s, "grep -E '(a+)+$' /tmp/re").exit).toBe(2);
    expect(run(s, `dpkg -l '${'*'.repeat(40)}x'`).exit).toBe(1);
    expect(run(s, `find / -name '${'*'.repeat(40)}x'`).exit).toBe(0);
    expect(performance.now() - t0).toBeLessThan(2000);
  });
  it('${VAR:-default} is refused kindly, not as a syntax error', () => {
    expect(sh(fresh(), 'echo ${A:-x}')).toMatch(/has no '\$\{VAR:-…\}'/);
  });
});

describe('sudo, after review', () => {
  const pw: ScenarioSpec = { ...FIXTURE, sudo: { password: 'hunter2' } };
  it('sudo -k <cmd> asks once, then runs', () => {
    const s = fresh(pw);
    expect(run(s, 'sudo -k whoami').question?.secret).toBe(true);
    const r = run(s, 'hunter2');
    expect(r.out).toEqual(['root']);
    expect(r.question).toBeUndefined();
  });
  it('the password is asked before anything in the pipeline runs, so nothing runs twice', () => {
    const s = fresh(pw);
    run(s, 'echo zz >> /tmp/log | sudo true');
    run(s, 'hunter2');
    expect(cat(s, '/tmp/log')).toBe('zz\n');
  });
  it('sudo -u yourself runs as you; sudo -l shows secure_path as sudo does', () => {
    const s = fresh();
    expect(sh(s, 'sudo -u dev whoami')).toBe('dev');
    expect(sh(s, 'sudo -l')).toMatch(/secure_path=\/usr\/local\/sbin\\:\/usr\/local\/bin\\:/);
  });
});
