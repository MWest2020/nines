// The shared base every simulated machine starts from (Mark's playtest, 27 Nov 2026: "basic
// commands should just be there"). A scenario only adds or overrides: its files win over these,
// its sessions join the logins, its services become processes. Pure and deterministic.
//
// The base is a small Debian-like box: /etc with passwd, group, hostname, hosts, os-release and a
// motd; /home, /root, /tmp, /usr/bin, /var/log; the logins `who` shows and the processes `ps`
// lists. Its files are small and count as part of the mount's `base_used`, so a scenario's disk
// numbers (df, disk_usage) do not move.

import type { ScenarioSpec } from '../content/types';
import { resolveSpec, type SimClock } from './time';

export const BASE_DIRS = ['/bin', '/etc', '/home', '/root', '/tmp', '/usr/bin', '/usr/sbin', '/var/log'];

/** The kernel every machine runs, for uname and os-release. */
export const KERNEL = { release: '6.8.0-nines', version: '#1 SMP PREEMPT_DYNAMIC Thu Nov 19 06:00:00 UTC 2026', machine: 'x86_64' } as const;

/** How long every machine has been up when the terminal opens: 3 days, 12:53. */
export const UPTIME_MS = ((3 * 24 + 12) * 60 + 53) * 60_000;

/** A login session: who, w and last show it; kill, pkill and logout end it. */
export interface Login {
  /** scenario id (session_active() asks about it); the player's own default is "you" */
  id: string;
  user: string;
  tty: string;
  /** where from: an address, a desk, "library card 4417" */
  from: string;
  /** epoch ms (src/sim/time.ts) */
  login: number;
  pid: number;
  /** the player's own shell */
  self: boolean;
  active: boolean;
  /** epoch ms when it ended, for last */
  logout?: number;
  /** a kiosk logs you straight back in, anonymously, when you log out: the shell stays */
  relogin?: string;
}

interface User {
  name: string;
  uid: number;
  home: string;
  shell: string;
  gecos: string;
}

/** System accounts, then the scenario's user and anyone else who logs in. */
export function usersOf(spec: ScenarioSpec): User[] {
  const users: User[] = [
    { name: 'root', uid: 0, home: '/root', shell: '/bin/bash', gecos: 'root' },
    { name: 'daemon', uid: 1, home: '/usr/sbin', shell: '/usr/sbin/nologin', gecos: 'daemon' },
    { name: 'bin', uid: 2, home: '/bin', shell: '/usr/sbin/nologin', gecos: 'bin' },
    { name: 'sys', uid: 3, home: '/dev', shell: '/usr/sbin/nologin', gecos: 'sys' },
    { name: 'www-data', uid: 33, home: '/var/www', shell: '/usr/sbin/nologin', gecos: 'www-data' },
    { name: 'nobody', uid: 65534, home: '/nonexistent', shell: '/usr/sbin/nologin', gecos: 'nobody' },
  ];
  const add = (name: string, home: string) => {
    if (!users.some((u) => u.name === name)) users.push({ name, uid: 1000 + users.filter((u) => u.uid >= 1000 && u.uid < 65534).length, home, shell: '/bin/bash', gecos: name });
  };
  add(spec.user, spec.home);
  for (const s of spec.sessions ?? []) add(s.user ?? spec.user, `/home/${s.user ?? spec.user}`);
  return users;
}

export const uidOf = (spec: ScenarioSpec, name: string): number | undefined => usersOf(spec).find((u) => u.name === name)?.uid;

/** The base files, path -> content. The scenario's own files replace any of them. */
export function baseFiles(spec: ScenarioSpec, mirror = ''): Record<string, string> {
  const users = usersOf(spec);
  const passwd = users.map((u) => `${u.name}:x:${u.uid}:${u.uid === 65534 ? 65534 : u.uid}:${u.gecos}:${u.home}:${u.shell}`).join('\n') + '\n';
  const rhel = spec.distro === 'rhel';
  const groups = [
    ...users.filter((u) => u.uid < 1000 || u.uid === 65534).map((u) => `${u.name === 'nobody' ? (rhel ? 'nobody' : 'nogroup') : u.name}:x:${u.uid}:`),
    // an enterprise Linux gives sudo to the wheel group; Debian to sudo
    rhel ? `wheel:x:10:${spec.user}` : `sudo:x:27:${spec.user}`,
    `adm:x:4:${spec.user}`,
    ...users.filter((u) => u.uid >= 1000 && u.uid < 65534).map((u) => `${u.name}:x:${u.uid}:`),
  ].join('\n') + '\n';
  return {
    '/etc/hostname': `${spec.host}\n`,
    '/etc/hosts': `127.0.0.1 localhost\n127.0.1.1 ${spec.host}\n::1 localhost ip6-localhost ip6-loopback\n`,
    '/etc/passwd': passwd,
    '/etc/group': groups,
    '/etc/shells': '/bin/sh\n/bin/bash\n',
    ...(rhel ? RHEL_FILES(spec, mirror) : {}),
    '/etc/os-release': rhel ? RHEL_OS_RELEASE : [
      'PRETTY_NAME="Nines Linux 1.0 (junior)"',
      'NAME="Nines Linux"',
      'VERSION_ID="1.0"',
      'VERSION="1.0 (junior)"',
      'ID=nines',
      'ID_LIKE=debian',
      '',
    ].join('\n'),
    '/etc/motd': rhel ? `Welcome to ${spec.host} (Nines Enterprise Linux 9.4, ${KERNEL.release} ${KERNEL.machine}).\nBe kind to this machine; it is the only one it has.\n` : `Welcome to ${spec.host} (Nines Linux 1.0, ${KERNEL.release} ${KERNEL.machine}).\nBe kind to this machine; it is the only one it has.\n`,
    // where nginx is installed, its package's own include files are there too
    ...(spec.files?.['/etc/nginx/nginx.conf'] !== undefined ? NGINX_PACKAGE_FILES : {}),
  };
}

/** An enterprise-Linux-like machine's os-release (DESIGN.md, RHEL-like machines): our own generic
 *  name; ID_LIKE names the family, as every such distro's does, so scripts and players know what
 *  kind of machine it is. */
const RHEL_OS_RELEASE = [
  'NAME="Nines Enterprise Linux"',
  'VERSION="9.4"',
  'ID="nines-el"',
  'ID_LIKE="rhel centos fedora"',
  'VERSION_ID="9.4"',
  'PLATFORM_ID="platform:el9"',
  'PRETTY_NAME="Nines Enterprise Linux 9.4"',
  'ANSI_COLOR="0;32"',
  '',
].join('\n');

/** What such a machine has besides: its release file and the dnf configuration. */
const RHEL_FILES = (spec: ScenarioSpec, mirror: string): Record<string, string> => ({
  '/etc/nines-release': 'Nines Enterprise Linux release 9.4\n',
  '/etc/dnf/dnf.conf': '[main]\ngpgcheck=1\ninstallonly_limit=3\nclean_requirements_on_remove=True\nbest=True\nskip_if_unavailable=False\n',
  '/etc/yum.repos.d/nines.repo': ['baseos', 'appstream', 'extras'].map((r) => `[${r}]\nname=Nines Enterprise Linux $releasever - ${r}\nbaseurl=${mirror}/${r}/$basearch/os/\ngpgcheck=1\nenabled=1\n`).join('\n'),
  '/etc/sudoers.d/wheel': `%wheel ALL=(ALL) ALL\n# ${spec.user} is in wheel (/etc/group)\n`,
});

/** The include files the nginx package ships (abridged), for configs that include them. */
const NGINX_PACKAGE_FILES: Record<string, string> = {
  '/etc/nginx/mime.types': 'types {\n  text/html html htm;\n  text/css css;\n  application/javascript js;\n  application/json json;\n  image/png png;\n}\n',
  '/etc/nginx/uwsgi_params': 'uwsgi_param QUERY_STRING $query_string;\nuwsgi_param REQUEST_METHOD $request_method;\nuwsgi_param REQUEST_URI $request_uri;\nuwsgi_param REMOTE_ADDR $remote_addr;\n',
  '/etc/nginx/fastcgi_params': 'fastcgi_param QUERY_STRING $query_string;\nfastcgi_param REQUEST_METHOD $request_method;\nfastcgi_param REQUEST_URI $request_uri;\n',
  '/etc/nginx/proxy_params': 'proxy_set_header Host $http_host;\nproxy_set_header X-Real-IP $remote_addr;\nproxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;\n',
};

/** The logins at the start: the scenario's sessions, or the player's own shell. Their times are
 *  relative to now (`login: -2m`, `logout: -1h12m`; a bare 08:12 is on the story's day). */
export function baseLogins(spec: ScenarioSpec, flags: Record<string, boolean>, clock: SimClock): Login[] {
  const at = (s: string | undefined, fallback: number): number => (s === undefined ? fallback : (resolveSpec(clock, s) ?? fallback));
  const listed = spec.sessions ?? [];
  const logins: Login[] = listed.map((s, i) => {
    const covered = s.cover !== undefined && flags[s.cover.flag] === true;
    return {
      id: s.id,
      user: s.user ?? spec.user,
      tty: s.tty,
      from: covered ? s.cover!.from : s.from,
      login: at(s.login, clock.now - 3 * 60_000),
      pid: 2101 + i * 37,
      self: s.self === true,
      active: s.logout === undefined,
      ...(s.logout !== undefined ? { logout: at(s.logout, clock.now - 60_000) } : {}),
      ...(s.relogin !== undefined ? { relogin: s.relogin } : {}),
    };
  });
  if (!logins.some((l) => l.self)) {
    logins.push({ id: 'you', user: spec.user, tty: 'pts/0', from: '10.20.0.7', login: clock.now - 3 * 60_000, pid: 2101 + logins.length * 37, self: true, active: true });
  }
  return logins;
}

/** A small stable number from a name, for process ids. */
export function pidOf(name: string, base: number, span: number): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < name.length; i++) {
    h ^= name.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return base + (h % span);
}
