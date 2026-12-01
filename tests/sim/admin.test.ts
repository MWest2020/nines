// An RHCSA-style machine's administration (src/sim/admin.ts, src/sim/shell/admin.ts, storage.ts):
// SELinux, firewall-cmd, users and groups, modes and ACLs, systemctl enable, cron, LVM and fstab,
// tar and gzip, nmcli. Deterministic, and checked by end state through the facts.

import { describe, expect, it } from 'vitest';
import type { ScenarioSpec } from '../../src/content/types';
import { compile, test as holds } from '../../src/rules/expr';
import { SCENARIO_FACTS } from '../../src/rules/registries';
import { scenarioEnv } from '../../src/sim/facts';
import { createSession, run, type Session } from '../../src/sim/session';
import { content, FIXTURE, sh, t } from '../helpers';

const RHEL: ScenarioSpec = {
  ...FIXTURE,
  distro: 'rhel',
  git: undefined,
  dirs: ['/srv', '/mnt'],
  disks: { '/dev/vdb': '1G' },
  files: { ...FIXTURE.files, '/srv/web/index.html': { content: 'hi\n', context: 'default_t' } },
};
const open = (spec: ScenarioSpec = RHEL): Session => createSession(spec, { t, packages: content().packages });
const fact = (s: Session, src: string) => holds(compile(src, SCENARIO_FACTS), scenarioEnv({ state: () => s.state, initial: s.initial, spec: s.spec, hintBoost: 0 }));

describe('SELinux', () => {
  it('getenforce, setenforce needs root, sestatus', () => {
    const s = open();
    expect(sh(s, 'getenforce')).toBe('Enforcing');
    expect(run(s, 'setenforce 0').exit).toBe(1);
    run(s, 'sudo setenforce 0');
    expect(sh(s, 'getenforce')).toBe('Permissive');
    expect(fact(s, 'selinux == "permissive"')).toBe(true);
    expect(sh(s, 'sestatus')).toMatch(/Current mode: +permissive/);
    // a machine without SELinux says so
    expect(sh(open({ ...FIXTURE, git: undefined }), 'getenforce')).toMatch(/not found/);
  });
  it('a rule from semanage lasts, chcon does not, and a moved file keeps its label', () => {
    const s = open();
    expect(sh(s, 'ls -Z /srv/web')).toBe('system_u:object_r:default_t:s0 index.html');
    run(s, 'sudo chcon -t httpd_sys_content_t /srv/web/index.html');
    expect(fact(s, 'file_context("/srv/web/index.html") == "httpd_sys_content_t" && fcontext("/srv/web/index.html") == "var_t"')).toBe(true);
    // a relabel puts back what the rules say
    expect(sh(s, 'sudo restorecon -v /srv/web/index.html')).toMatch(/Relabeled \/srv\/web\/index\.html from .*httpd_sys_content_t:s0 to .*var_t:s0/);
    run(s, "sudo semanage fcontext -a -t httpd_sys_content_t '/srv/web(/.*)?'");
    expect(sh(s, 'semanage fcontext -l -C')).toMatch(/\/srv\/web\(\/\.\*\)\? +all files +system_u:object_r:httpd_sys_content_t:s0/);
    run(s, 'sudo restorecon -R /srv/web');
    expect(fact(s, 'file_context("/srv/web/index.html") == "httpd_sys_content_t" && fcontext("/srv/web/index.html") == "httpd_sys_content_t"')).toBe(true);
    // mv from home keeps user_home_t (cp would take the new place's)
    run(s, 'mv ~/notes.txt /srv/web/');
    expect(fact(s, 'file_context("/srv/web/notes.txt") == "user_home_t"')).toBe(true);
    expect(sh(s, 'ls -l /srv/web/index.html')).toMatch(/^-rw-r--r--\. 1 root root/);
  });
  it('a pattern that could backtrack for ages is refused', () => {
    const s = open();
    for (const bad of ['(a+)+', '/srv/(.|.)*X', '/srv/(x|x)*y', 'srv/web']) expect(run(s, `sudo semanage fcontext -a -t httpd_sys_content_t '${bad}'`).exit, bad).toBe(1);
    for (const good of ['/srv/web(/.*)?', '/srv/www[^/]*/html(/.*)?', '/opt/app\\.d(/.*)?']) expect(run(s, `sudo semanage fcontext -a -t httpd_sys_content_t '${good}'`).exit, good).toBe(0);
    // grep refuses a repeated alternation too
    expect(run(s, "grep -E '(x|x)*y' ~/notes.txt").exit).not.toBe(0);
  });
});

describe('firewall-cmd', () => {
  it('runtime and permanent are separate; --reload makes the permanent one run', () => {
    const s = open();
    expect(sh(s, 'firewall-cmd --list-services')).toBe('cockpit dhcpv6-client ssh');
    expect(run(s, 'firewall-cmd --add-service=http').out[0]).toMatch(/Authorization failed/);
    expect(sh(s, 'sudo firewall-cmd --add-service=http --permanent')).toBe('success');
    expect(fact(s, 'firewall_allows("http")')).toBe(false);
    expect(fact(s, 'firewall_permanent("http")')).toBe(true);
    run(s, 'sudo firewall-cmd --reload');
    expect(fact(s, 'firewall_allows("http") && firewall_allows("80/tcp")')).toBe(true);
    expect(sh(s, 'sudo firewall-cmd --add-port=8080/tcp')).toBe('success');
    expect(sh(s, 'firewall-cmd --query-port=8080/tcp')).toBe('yes');
    expect(run(s, 'sudo firewall-cmd --add-service=htp').out[0]).toBe("Error: INVALID_SERVICE: 'htp' not among existing services");
    run(s, 'sudo systemctl stop firewalld');
    expect(sh(s, 'firewall-cmd --state')).toBe('not running');
    expect(fact(s, 'firewall_allows("http")')).toBe(false);
  });
});

describe('services, users, groups, modes and ACLs', () => {
  it('a package brings its unit; enable --now starts it', () => {
    const s = open();
    expect(run(s, 'systemctl status httpd').exit).toBe(4);
    run(s, 'sudo dnf install -y httpd');
    expect(sh(s, 'systemctl is-enabled httpd')).toBe('disabled');
    expect(sh(s, 'sudo systemctl enable --now httpd')).toBe('Created symlink /etc/systemd/system/multi-user.target.wants/httpd.service → /usr/lib/systemd/system/httpd.service.');
    expect(fact(s, 'service("httpd") == "active" && enabled("httpd")')).toBe(true);
    expect(s.state.fs['/var/www/html']?.type).toBe('dir');
  });
  it('useradd, usermod -aG, id and groups read /etc/passwd and /etc/group', () => {
    const s = open();
    run(s, 'sudo groupadd -g 3000 ops');
    run(s, 'sudo useradd -u 2001 -G ops,wheel alice');
    expect(sh(s, 'id alice')).toBe('uid=2001(alice) gid=2001(alice) groups=2001(alice),10(wheel),3000(ops)');
    run(s, 'sudo usermod -s /sbin/nologin alice');
    expect(fact(s, 'user_shell("alice") == "/sbin/nologin" && user_in_group("alice", "ops")')).toBe(true);
    run(s, 'sudo usermod -G ops alice');
    expect(sh(s, 'groups alice')).toBe('alice : alice ops');
    expect(sh(s, 'sudo useradd alice')).toBe("useradd: user 'alice' already exists");
    expect(run(s, 'useradd bob').exit).toBe(1);
    expect(sh(s, "echo 'pw' | sudo passwd --stdin alice")).toMatch(/all authentication tokens updated successfully/);
    expect(s.state.fs['/etc/shadow']?.type === 'file' && (s.state.fs['/etc/shadow'] as { content: string }).content).not.toMatch(/pw/);
  });
  it('chmod (octal and symbolic), chown, setfacl and getfacl', () => {
    const s = open();
    run(s, 'sudo groupadd team');
    run(s, 'sudo useradd sarah');
    run(s, 'sudo mkdir /srv/shared');
    run(s, 'sudo chown root:team /srv/shared');
    run(s, 'sudo chmod 770 /srv/shared');
    run(s, 'sudo chmod g+s /srv/shared');
    expect(fact(s, 'file_mode("/srv/shared") == "2770" && file_group("/srv/shared") == "team"')).toBe(true);
    run(s, 'sudo setfacl -m u:sarah:rx /srv/shared');
    expect(sh(s, 'getfacl /srv/shared')).toBe('# file: srv/shared\n# owner: root\n# group: team\n# flags: -s-\nuser::rwx\nuser:sarah:r-x\ngroup::rwx\nmask::rwx\nother::---');
    expect(sh(s, 'ls -ld /srv/shared')).toMatch(/^drwxrws---\+ 2 root team /);
    run(s, 'sudo setfacl -x u:sarah /srv/shared');
    expect(fact(s, 'acl("/srv/shared", "user:sarah") == ""')).toBe(true);
    expect(run(s, 'sudo chmod 99 /srv/shared').out[0]).toBe("chmod: invalid mode: '99'");
    // home files belong to their user by default
    expect(sh(s, 'ls -l ~/notes.txt')).toMatch(/ dev dev /);
  });
  it('crontab and cron_job(): the schedule and the command, spaces aside', () => {
    const s = open();
    run(s, 'sudo useradd natasha');
    run(s, "echo '23  14 * * *   /usr/local/bin/backup.sh' > /tmp/c");
    run(s, 'sudo crontab -u natasha /tmp/c');
    expect(sh(s, 'sudo crontab -u natasha -l')).toBe('23  14 * * *   /usr/local/bin/backup.sh');
    expect(fact(s, 'cron_job("natasha", "23 14 * * *", "/usr/local/bin/backup.sh")')).toBe(true);
    expect(fact(s, 'cron_job("natasha", "14 23 * * *", "/usr/local/bin/backup.sh")')).toBe(false);
    expect(run(s, 'crontab -e').ui?.editor?.path).toBe('/var/spool/cron/dev');
  });
});

describe('LVM, file systems, fstab', () => {
  it('pvcreate, vgcreate, lvcreate (rounding to 4 MiB extents), mkfs, mount, fstab, lvextend -r', () => {
    const s = open();
    expect(sh(s, 'sudo pvcreate /dev/vdb')).toBe('  Physical volume "/dev/vdb" successfully created.');
    run(s, 'sudo vgcreate vgdata /dev/vdb');
    expect(sh(s, 'sudo lvcreate -L 250M -n data vgdata')).toBe('  Rounding up size to full physical extent 252m.\n  Logical volume "data" created.');
    expect(run(s, 'sudo lvcreate -L 2G -n big vgdata').out[0]).toMatch(/insufficient free space/);
    run(s, 'sudo mkfs.xfs /dev/vgdata/data');
    expect(fact(s, 'lv_size("vgdata/data") == 252 && lv_fs("vgdata/data") == "xfs"')).toBe(true);
    run(s, 'sudo mkdir /mnt/data');
    const uuid = sh(s, 'sudo blkid /dev/mapper/vgdata-data').match(/UUID="([^"]+)"/)![1];
    run(s, `echo 'UUID=${uuid} /mnt/data xfs defaults 0 0' | sudo tee -a /etc/fstab`);
    expect(fact(s, 'fstab_mounts("/mnt/data") && mounted("/mnt/data") == ""')).toBe(true);
    run(s, 'sudo mount -a');
    expect(fact(s, 'mounted("/mnt/data") == "/dev/mapper/vgdata-data"')).toBe(true);
    expect(sh(s, 'df -h /mnt/data')).toMatch(/\/dev\/mapper\/vgdata-data .* \/mnt\/data/);
    expect(sh(s, 'sudo lvextend -r -L +100M /dev/vgdata/data')).toMatch(/changed from 252m \(63 extents\) to 352m \(88 extents\)/);
    // a wrong fs type in fstab does not count
    run(s, "echo '/dev/vgdata/data /mnt/x ext4 defaults 0 0' | sudo tee -a /etc/fstab");
    expect(fact(s, 'fstab_mounts("/mnt/x")')).toBe(false);
  });
});

describe('tar, gzip, nmcli, hostnamectl', () => {
  it('tar -czf strips the leading /, lists and extracts; gzip and gunzip', () => {
    const s = open();
    expect(sh(s, 'sudo tar -czf /root/etc.tar.gz /etc')).toBe("tar: Removing leading `/' from member names");
    expect(fact(s, 'archive_has("/root/etc.tar.gz", "etc/hosts") && archive_has("/root/etc.tar.gz", "/etc/passwd")')).toBe(true);
    expect(sh(s, 'sudo tar -tzf /root/etc.tar.gz | grep -c hosts')).toBe('1');
    run(s, 'mkdir /tmp/x');
    run(s, 'sudo tar -xzf /root/etc.tar.gz -C /tmp/x');
    expect(sh(s, 'cat /tmp/x/etc/hostname')).toBe('box');
    run(s, 'gzip ~/notes.txt');
    expect(sh(s, 'zcat ~/notes.txt.gz')).toBe('alpha\nbeta\nGamma');
    run(s, 'gunzip ~/notes.txt.gz');
    expect(sh(s, 'cat ~/notes.txt')).toBe('alpha\nbeta\nGamma');
  });
  it('nmcli con mod sets a profile; manual needs an address; hostnamectl names the machine', () => {
    const s = open();
    expect(run(s, 'sudo nmcli con mod eth0 ipv4.method manual').out[0]).toMatch(/cannot be empty for 'method=manual'/);
    run(s, 'sudo nmcli con mod eth0 ipv4.addresses 10.0.0.5/24 ipv4.gateway 10.0.0.1 ipv4.method manual +ipv4.dns 10.0.0.53');
    expect(fact(s, 'nm_value("eth0", "ipv4.addresses") == "10.0.0.5/24" && nm_value("eth0", "ipv4.dns") == "10.0.0.53"')).toBe(true);
    expect(sh(s, 'nmcli con show eth0')).toMatch(/ipv4\.method: +manual/);
    run(s, 'sudo hostnamectl set-hostname srv-01.lab.example');
    expect(sh(s, 'hostname')).toBe('srv-01.lab.example');
    expect(fact(s, 'hostname == "srv-01.lab.example"')).toBe(true);
  });
  it('review fixes: a port opens its service, userdel -r keeps system folders, tar -C and ../, compression', () => {
    const s = open();
    run(s, 'sudo firewall-cmd --permanent --add-port=80/tcp');
    run(s, 'sudo firewall-cmd --reload');
    expect(fact(s, 'firewall_allows("http") && firewall_permanent("http")')).toBe(true);
    run(s, 'sudo useradd -d / evil');
    expect(sh(s, 'sudo userdel -r evil')).toMatch(/is not a home directory this game removes/);
    expect(Object.keys(s.state.fs).length).toBeGreaterThan(20);
    run(s, 'sudo tar -czf /root/a.tgz -C / etc');
    expect(fact(s, 'archive_has("/root/a.tgz", "etc/hosts") && archive_compression("/root/a.tgz") == "gzip"')).toBe(true);
    run(s, 'sudo tar -cf /root/b.tar /etc');
    expect(fact(s, 'archive_compression("/root/b.tar") == ""')).toBe(true);
    run(s, 'cd /root');
    expect(sh(s, 'sudo tar -czf /tmp/c.tgz ../etc')).toMatch(/Removing leading/);
    expect(sh(s, 'tar -tzf /tmp/c.tgz | head -n 1')).toBe('etc/');
    run(s, 'mkdir -p /tmp/out');
    run(s, 'tar -xzf /tmp/c.tgz -C /tmp/out');
    expect(Object.keys(s.state.fs).every((k) => !k.includes('..'))).toBe(true);
    expect(s.state.fs['/tmp/out/etc/hosts']?.type).toBe('file');
    // nmcli refuses an invalid profile and keeps the old one
    run(s, 'sudo nmcli con mod eth0 ipv4.method manual');
    expect(fact(s, 'nm_value("eth0", "ipv4.method") == "auto"')).toBe(true);
    // the static host name is /etc/hostname, however it was written
    run(s, "echo 'srv-02.lab.example' | sudo tee /etc/hostname");
    expect(fact(s, 'hostname == "srv-02.lab.example"')).toBe(true);
  });
  it('is deterministic', () => {
    const lines = ['sudo pvcreate /dev/vdb', 'sudo vgcreate vg /dev/vdb', 'sudo lvcreate -l 50%FREE -n a vg', 'lvs', 'vgs', 'blkid', 'sudo useradd x', 'id x', 'nmcli con show'];
    const a = open();
    const b = open();
    for (const l of lines) expect(run(a, l).out).toEqual(run(b, l).out);
  });
});
