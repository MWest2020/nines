// The simulated Ansible (src/sim/ansible.ts, src/sim/shell/ansible.ts): ansible.cfg, INI and YAML
// inventories, host patterns, playbook parsing and its errors, templating and when, modules and their
// effects on the nodes, handlers, loops, --check, ad-hoc commands, and the PLAY RECAP.

import { describe, expect, it } from 'vitest';
import type { ScenarioSpec } from '../../src/content/types';
import { matchHosts, parseInventory, parsePlaybook, render, TemplateError, when } from '../../src/sim/ansible';
import { createSession, run, saveFile, type Session } from '../../src/sim/session';
import { content, FIXTURE, sh, t } from '../helpers';

const CTL: ScenarioSpec = { ...FIXTURE, distro: 'rhel', git: undefined, host: 'ctl-01', dirs: ['/home/dev/ans'], packages: { installed: ['ansible-core'] }, nodes: { node1: {}, node2: {}, node3: {} } };
const open = (): Session => {
  const s = createSession(CTL, { t, packages: content().packages });
  run(s, 'cd ~/ans');
  saveFile(s, '/home/dev/ans/ansible.cfg', '[defaults]\ninventory = ./inventory\nremote_user = root\n');
  saveFile(s, '/home/dev/ans/inventory', '[web]\nnode1 http_port=8080\nnode2\n\n[db]\nnode3\n\n[web:vars]\ngreeting=hello\n');
  return s;
};
const node = (s: Session, h: string) => s.state.nodes[h]!;

describe('inventories and patterns', () => {
  it('INI: groups, children, group and host vars, all and ungrouped', () => {
    const inv = parseInventory('lonely\n[web]\nnode1 a=1\nnode2\n[db]\nnode3\n[prod:children]\nweb\ndb\n[web:vars]\nb=2\n');
    expect(inv.groups).toMatchObject({ web: ['node1', 'node2'], db: ['node3'], prod: ['node1', 'node2', 'node3'], ungrouped: ['lonely'], all: ['lonely', 'node1', 'node2', 'node3'] });
    expect(inv.vars['node1']).toEqual({ a: '1', b: '2' });
    expect(parseInventory('[bad group]\nx\n').errors[0]).toMatch(/invalid section/);
  });
  it('YAML: all, children, hosts', () => {
    const inv = parseInventory('all:\n  children:\n    web:\n      hosts:\n        node1:\n        node2:\n    db:\n      hosts:\n        node3:\n          port: 3306\n');
    expect(inv.groups['web']).toEqual(['node1', 'node2']);
    expect(inv.vars['node3']).toEqual({ port: 3306 });
  });
  it('patterns: all, a group, a host, union, exclusion, intersection', () => {
    const inv = parseInventory('[web]\nn1\nn2\n[db]\nn3\nn2\n');
    expect(matchHosts(inv, 'all')).toEqual(['n1', 'n2', 'n3']);
    expect(matchHosts(inv, 'web:db')).toEqual(['n1', 'n2', 'n3']);
    expect(matchHosts(inv, 'web:!db')).toEqual(['n1']);
    expect(matchHosts(inv, 'web:&db')).toEqual(['n2']);
    expect(matchHosts(inv, 'n3')).toEqual(['n3']);
    expect(matchHosts(inv, 'nope')).toEqual([]);
  });
});

describe('templating and when', () => {
  const vars = { name: 'web', groups: { web: ['node1'] }, ansible_default_ipv4: { address: '10.0.0.5' }, list: ['a', 'b'] };
  it('substitutes variables with a few filters; an undefined one is an error', () => {
    expect(render('Hi {{ name | upper }} on {{ ansible_default_ipv4.address }}', vars)).toBe('Hi WEB on 10.0.0.5');
    expect(render('{{ list }}', vars)).toEqual(['a', 'b']);
    expect(render("{{ missing | default('x') }}", vars)).toBe('x');
    expect(() => render('{{ missing }}', vars)).toThrow(TemplateError);
    expect(() => render('{{ name | shell }}', vars)).toThrow(/No filter named 'shell'/);
  });
  it('when: comparisons, in, is defined, and/or/not', () => {
    expect(when("name == 'web'", vars)).toBe(true);
    expect(when("'node1' in groups['web']", vars)).toBe(true);
    expect(when('missing is defined', vars)).toBe(false);
    expect(when("name != 'web' or list is defined", vars)).toBe(true);
    expect(when(['name == "web"', 'not false'], vars)).toBe(true);
  });
});

describe('playbooks', () => {
  it('parse errors read like ansible-playbook', () => {
    expect(parsePlaybook('- hosts: all\n  tasks:\n  - name: x\n    dnf: name=y\n   bad: indent\n', 'p.yml')).toMatchObject({ error: expect.stringMatching(/^ERROR! We were unable to read either as JSON nor YAML[\s\S]*The error appears to be in 'p\.yml': line \d+/) });
    expect(parsePlaybook('- tasks: []\n', 'p.yml')).toEqual({ error: "ERROR! the field 'hosts' is required but was not set (play 1 in 'p.yml')" });
    expect(parsePlaybook('- hosts: all\n  tasks:\n    - dnf: name=x\n      copy: dest=/y\n', 'p.yml')).toMatchObject({ error: expect.stringMatching(/conflicting action statements: dnf, copy/) });
    expect(parsePlaybook('hosts: all\n', 'p.yml')).toMatchObject({ error: expect.stringMatching(/A playbook must be a list of plays, got a dict/) });
  });
  it('modules change the nodes; handlers run only when notified; loops and when; the recap counts', () => {
    const s = open();
    saveFile(s, '/home/dev/ans/site.yml', [
      '- hosts: web',
      '  vars:',
      '    users: [ann, bob]',
      '  tasks:',
      '    - name: httpd',
      '      dnf: {name: httpd, state: present}',
      '      notify: restart',
      '    - name: users',
      '      user: {name: "{{ item }}", groups: wheel, append: true}',
      '      loop: "{{ users }}"',
      '    - name: only node1',
      '      copy: {content: "port {{ http_port }} {{ greeting }}\\n", dest: /etc/motd, mode: "0640", owner: root}',
      '      when: inventory_hostname == "node1"',
      '    - name: dir',
      '      file: {path: /srv/app, state: directory, mode: "0755"}',
      '  handlers:',
      '    - name: restart',
      '      service: {name: httpd, state: restarted}',
    ].join('\n') + '\n');
    const out = sh(s, 'ansible-playbook site.yml');
    expect(out).toMatch(/TASK \[users\] \*+\nchanged: \[node1\] => \(item=ann\)\nchanged: \[node1\] => \(item=bob\)\nchanged: \[node2\] => \(item=ann\)/);
    expect(out).toMatch(/TASK \[only node1\] \*+\nchanged: \[node1\]\nskipping: \[node2\]/);
    expect(out).toMatch(/RUNNING HANDLER \[restart\] \*+\nchanged: \[node1\]\nchanged: \[node2\]/);
    expect(out).toMatch(/node1 +: ok=6 +changed=5 +unreachable=0 +failed=0 +skipped=0/);
    expect(out).toMatch(/node2 +: ok=5 +changed=4 +unreachable=0 +failed=0 +skipped=1/);
    expect(node(s, 'node1').fs['/etc/motd']).toMatchObject({ content: 'port 8080 hello\n', mode: 0o640 });
    expect(node(s, 'node3').pkg.installed['httpd']).toBeUndefined();
    // the second run is idempotent: nothing changed, so the handler does not run
    const again = sh(s, 'ansible-playbook site.yml');
    expect(again).not.toMatch(/RUNNING HANDLER/);
    expect(again).toMatch(/node1 +: ok=5 +changed=0/);
  });
  it('--check changes nothing; --syntax-check only parses; an unknown host is unreachable; a failure stops that host', () => {
    const s = open();
    saveFile(s, '/home/dev/ans/p.yml', '- hosts: db\n  tasks:\n    - dnf: name=mariadb-server\n    - dnf: name=no-such-thing\n    - debug: msg=never\n');
    expect(sh(s, 'ansible-playbook --syntax-check p.yml')).toBe('\nplaybook: p.yml');
    run(s, 'ansible-playbook -C p.yml');
    expect(node(s, 'node3').pkg.installed['mariadb-server']).toBeUndefined();
    const r = run(s, 'ansible-playbook p.yml');
    expect(r.exit).toBe(2);
    expect(r.out.join('\n')).toMatch(/fatal: \[node3\]: FAILED! => \{"changed": false, "msg": "No package matching 'no-such-thing' found available, installed or updated"\}\n\nNO MORE HOSTS LEFT/);
    expect(node(s, 'node3').pkg.installed['mariadb-server']).toBeDefined();
    saveFile(s, '/home/dev/ans/inventory', '[web]\nnode9\n');
    expect(sh(s, 'ansible-playbook p.yml')).toMatch(/skipping: no hosts matched/);
    expect(sh(s, 'ansible web -m ping')).toMatch(/^node9 \| UNREACHABLE! => \{/);
  });
  it('a template reads the facts; lineinfile replaces by regexp; firewalld permanent and immediate', () => {
    const s = open();
    saveFile(s, '/home/dev/ans/templates/i.j2', '{{ ansible_hostname }} {{ ansible_distribution_major_version }}\n');
    saveFile(s, '/home/dev/ans/p.yml', [
      '- hosts: node2',
      '  tasks:',
      '    - template: {src: i.j2, dest: /etc/issue}',
      '    - lineinfile: {path: /etc/issue, regexp: "^node2", line: "changed"}',
      '    - firewalld: {port: 8080/tcp, permanent: true, immediate: true, state: enabled}',
    ].join('\n') + '\n');
    run(s, 'ansible-playbook p.yml');
    expect(node(s, 'node2').fs['/etc/issue']).toMatchObject({ content: 'changed\n' });
    expect(node(s, 'node2').firewall!.runtime.ports).toContain('8080/tcp');
    expect(node(s, 'node2').firewall!.permanent.ports).toContain('8080/tcp');
  });
});

describe('review fixes', () => {
  it('a YAML inventory that is its own child ends; register keeps a result; shell writes with > and >>', () => {
    const inv = parseInventory('all:\n  children: &x\n    web:\n      hosts: {n1: {}}\n      children: *x\n');
    expect(inv.groups['web']).toEqual(['n1']);
    const s = open();
    saveFile(s, '/home/dev/ans/p.yml', [
      '- hosts: node1',
      '  tasks:',
      '    - shell: echo first > /tmp/f',
      '    - shell: echo second >> /tmp/f',
      '    - command: cat /tmp/f',
      '      register: out',
      '    - debug: var=out.stdout_lines',
      '    - debug: msg=changed',
      '      when: out.changed',
    ].join('\n') + '\n');
    const text = sh(s, 'ansible-playbook p.yml');
    expect(node(s, 'node1').fs['/tmp/f']).toMatchObject({ content: 'first\nsecond\n' });
    expect(text).toMatch(/"out\.stdout_lines": \["first","second"\]/);
    expect(text).toMatch(/"msg": "changed"/);
  });
});

describe('ad-hoc, inventory, doc', () => {
  it('ansible: ping, a module with args, a command; ansible-inventory --graph and --list', () => {
    const s = open();
    expect(sh(s, 'ansible db -m ping')).toBe('node3 | SUCCESS => {\n    "ansible_facts": {\n        "discovered_interpreter_python": "/usr/bin/python3"\n    },\n    "changed": false,\n    "ping": "pong"\n}');
    expect(sh(s, "ansible web -m dnf -a 'name=tree state=present'")).toMatch(/^node1 \| CHANGED => \{/);
    expect(sh(s, 'ansible node1 -a "rpm -q tree"')).toBe('node1 | CHANGED | rc=0 >>\ntree-1.8.0-10.el9.x86_64');
    expect(sh(s, 'ansible node1 -m command -a "cat /etc/passwd | wc -l"')).toMatch(/the command module runs no shell/);
    expect(sh(s, 'ansible-inventory --graph')).toBe('@all:\n  |--@ungrouped:\n  |--@web:\n  |  |--node1\n  |  |--node2\n  |--@db:\n  |  |--node3');
    expect(JSON.parse(sh(s, 'ansible-inventory --list'))).toMatchObject({ web: { hosts: ['node1', 'node2'] }, _meta: { hostvars: { node1: { http_port: '8080', greeting: 'hello' } } } });
    expect(sh(s, 'ansible-doc -l')).toMatch(/ansible\.builtin\.dnf/);
    expect(sh(s, 'ansible --version')).toMatch(/config file = \/home\/dev\/ans\/ansible\.cfg/);
  });
  it('ansible exists only where ansible-core is installed', () => {
    const s = createSession({ ...CTL, packages: {} }, { t, packages: content().packages });
    expect(sh(s, 'ansible all -m ping')).toMatch(/command not found/);
  });
});
