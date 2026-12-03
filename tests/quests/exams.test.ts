// The certificates' hands-on exams (DESIGN.md, Badges, certificates and the library; content/
// certificates.yaml): CK8A, CK8D, FCSA and FCE (Mark, 1 Dec 2026), each a timed terminal quest of
// several tasks checked by end state, played to the end in the simulator on the real content.
// What opens each exam, what passing grants, and that a half-done machine is not a pass.

import { describe, expect, it } from 'vitest';
import type { QuestEntry, ScenarioSpec } from '../../src/content/types';
import { certCards, certOfExam, fitCerts, grantCert } from '../../src/core/certs';
import { completeQuest, stateOf } from '../../src/core/game';
import { newGame } from '../../src/core/save';
import { createSession, run, type RunResult, saveFile, type Session } from '../../src/sim/session';
import { PASS_MARK, percentOf } from '../../src/core/pass';
import { content, t } from '../helpers';
import { wrap } from '../../src/game/ui/font';

const quest = (id: string): QuestEntry => content().quests.find((x) => x.id === id)!;
const scenario = (id: string): ScenarioSpec => quest(id).scenario!;
const open = (id: string): Session => createSession(scenario(id), { t, packages: content().packages });
const done = (r: RunResult) => r.objectives.filter((o) => o.done).map((o) => o.id);
function play(s: Session, ...lines: string[]): RunResult {
  let r = run(s, '');
  for (const l of lines) {
    r = run(s, l);
    // a question (dnf's [y/N]) is answered yes
    while (r.question) r = run(s, 'y');
  }
  return r;
}

describe('the certificates in content', () => {
  it('four, named as Mark decided, each modelled on a real exam with its owner, and a timed terminal exam', () => {
    const certs = content().certificates.certificates;
    expect(certs.map((c) => [c.name, c.full_name, c.modelled_on.exam])).toEqual([
      ['CK8D', 'Certified K8s Developer', 'CKAD'],
      ['CK8A', 'Certified K8s Administrator', 'CKA'],
      ['FCSA', 'Fez Certified System Administrator', 'RHCSA'],
      ['FCE', 'Fez Certified Engineer (Ansible)', 'RHCE'],
    ]);
    for (const c of certs) {
      const q = quest(c.exam);
      expect(q.scenario?.exam?.minutes, c.id).toBeGreaterThanOrEqual(45);
      expect(q.quest.start).toMatchObject({ map: 'career-office' });
      expect(q.scenario!.objectives.length, c.id).toBeGreaterThanOrEqual(6);
      // the "modelled on" line names the real exam and says it is not affiliated or endorsed
      const line = t('ui.certs.modelled_on', { exam: c.modelled_on.exam, owner: t(c.modelled_on.owner) });
      expect(line).toMatch(new RegExp(`Modelled on the ${c.modelled_on.exam} exam objectives\\. Not affiliated with or endorsed by`));
      // the name is never the real exam's
      expect(c.name).not.toBe(c.modelled_on.exam);
    }
  });
  it('the Certificates tab shows the modelled-on line whole and where the exam is, in both languages', () => {
    for (const locale of ['en', 'nl'] as const) {
      const map = content().locales[locale];
      const tr = (k: string, p: Record<string, string> = {}) => (map[k] ?? k).replace(/\{(\w+)\}/g, (_m, n: string) => p[n] ?? `{${n}}`);
      for (const c of content().certificates.certificates) {
        const small = wrap(tr('ui.certs.modelled_on', { exam: c.modelled_on.exam, owner: tr(c.modelled_on.owner) }), 208);
        // the layout of BadgesScene's drawCerts: four 10-pixel rows, the full name, the small line, then where
        const top = 6 + 17 + 4 * 10 + 3 + 12 + small.length * 10;
        const room = Math.floor((6 + 148 - 3 - top) / 10);
        expect(small.length, `${locale} ${c.id}`).toBeLessThanOrEqual(4);
        expect(wrap(tr(c.where), 208).length, `${locale} ${c.id}: ${tr(c.where)}`).toBeLessThanOrEqual(room);
        expect(tr(c.modelled_on.owner)).not.toMatch(/^cert\./);
      }
    }
    expect(t('ui.certs.modelled_on', { exam: 'CKA', owner: t('cert.owner.linux-foundation') })).toBe('Modelled on the CKA exam objectives. Not affiliated with or endorsed by the Linux Foundation or the CNCF.');
  });
  it('badges and the first certificate open the exams', () => {
    const g = (over = {}) => ({ ...newGame('en', 3), ...over });
    expect(stateOf(g(), content(), 'exam-fcsa')).toBe('locked');
    expect(stateOf(g({ badges: ['shell-scout', 'threat-spotter'] }), content(), 'exam-fcsa')).toBe('available');
    expect(stateOf(g({ badges: ['manifest-mechanic'] }), content(), 'exam-ck8d')).toBe('available');
    expect(stateOf(g({ badges: ['manifest-mechanic'] }), content(), 'exam-ck8a')).toBe('locked');
    expect(stateOf(g({ badges: ['manifest-mechanic', 'cluster-cadet'] }), content(), 'exam-ck8a')).toBe('available');
    expect(stateOf(g({ badges: ['shell-scout', 'threat-spotter'] }), content(), 'exam-fce')).toBe('locked');
    expect(stateOf(g({ certs: ['fcsa'] }), content(), 'exam-fce')).toBe('available');
  });
  it('passing grants the certificate once, with a toast-worthy reward, and the Certificates tab shows it', () => {
    const start = { ...newGame('en', 3), badges: ['shell-scout', 'threat-spotter'], quests: { 'exam-fcsa': 'active' as const } };
    const r = completeQuest(start, content(), 'exam-fcsa');
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.game.certs).toEqual(['fcsa']);
    expect(r.reward.cert).toBe('fcsa');
    expect(grantCert(r.game, content(), 'exam-fcsa').cert).toBeNull();
    expect(certOfExam(content(), 'exam-fce')?.id).toBe('fce');
    const view = certCards(r.game, content(), (q) => stateOf(r.game, content(), q));
    expect(view.cards.map((c) => [c.name, c.state])).toEqual([['CK8D', 'locked'], ['CK8A', 'locked'], ['FCSA', 'earned'], ['FCE', 'open']]);
    expect(fitCerts({ ...newGame('en', 1), quests: { 'exam-ck8d': 'done' } }, content()).certs).toEqual(['ck8d']);
  });
});

describe('FCSA: ten tasks on an enterprise Linux server (modelled on the RHCSA objectives)', () => {
  it('is won by end state, with sudo dnf install vim among the first steps', () => {
    const s = open('exam-fcsa');
    const r = play(
      s,
      'cat ~/exam.txt',
      'sudo dnf install vim httpd',
      'sudo systemctl enable --now httpd',
      'sudo firewall-cmd --add-service=http --permanent',
      'sudo firewall-cmd --reload',
      "sudo semanage fcontext -a -t httpd_sys_content_t '/srv/web(/.*)?'",
      'sudo restorecon -Rv /srv/web',
      'sudo groupadd sysadmins',
      'sudo useradd -G sysadmins natasha',
      'sudo useradd -G sysadmins harry',
      'sudo useradd -s /sbin/nologin sarah',
      'sudo mkdir /srv/shared',
      'sudo chgrp sysadmins /srv/shared',
      'sudo chmod 2770 /srv/shared',
      'sudo setfacl -m u:sarah:rx /srv/shared',
      "echo '23 14 * * * /usr/local/bin/backup.sh' > /tmp/cron",
      'sudo crontab -u natasha /tmp/cron',
      'sudo pvcreate /dev/vdb',
      'sudo vgcreate vgdata /dev/vdb',
      'sudo lvcreate -L 512M -n data vgdata',
      'sudo mkfs.xfs /dev/vgdata/data',
      'sudo mkdir /mnt/data',
      "echo '/dev/mapper/vgdata-data /mnt/data xfs defaults 0 0' | sudo tee -a /etc/fstab",
      'sudo mount -a',
      'sudo tar -czf /root/etc-backup.tar.gz /etc',
      'sudo hostnamectl set-hostname srv-01.lab.example',
      'sudo nmcli con mod eth0 ipv4.addresses 10.20.0.50/24 ipv4.gateway 10.20.0.1 ipv4.method manual',
      'sudo nmcli con up eth0',
    );
    expect(done(r)).toEqual(['packages', 'httpd', 'firewall', 'selinux', 'users', 'shared', 'cron', 'lvm', 'archive', 'network']);
    expect(r.won).toBe(true);
  });
  it('a shortcut is not a pass: permissive SELinux, chcon without a rule, a mount without fstab, firewall only at runtime', () => {
    const s = open('exam-fcsa');
    const r = play(
      s,
      'sudo setenforce 0',
      'sudo chcon -t httpd_sys_content_t /srv/web/index.html',
      'sudo firewall-cmd --add-service=http',
      'sudo pvcreate /dev/vdb',
      'sudo vgcreate vgdata /dev/vdb',
      'sudo lvcreate -L 512M -n data vgdata',
      'sudo mkfs.xfs /dev/vgdata/data',
      'sudo mkdir /mnt/data',
      'sudo mount /dev/vgdata/data /mnt/data',
    );
    expect(r.events.map((e) => e.id).concat(s.state.firedEvents)).toContain('permissive');
    expect(done(r)).not.toContain('selinux');
    expect(done(r)).not.toContain('firewall');
    expect(done(r)).not.toContain('lvm');
    // fixing each one properly counts
    const r2 = play(s, 'sudo setenforce 1', "sudo semanage fcontext -a -t httpd_sys_content_t '/srv/web(/.*)?'", 'sudo firewall-cmd --runtime-to-permanent');
    expect(done(r2)).toEqual(expect.arrayContaining(['selinux', 'firewall']));
    // an uncompressed tar is not the gzip-compressed archive; /usr/sbin/nologin is as good as /sbin/nologin
    expect(done(play(s, 'sudo tar -cf /root/etc-backup.tar.gz /etc'))).not.toContain('archive');
    expect(done(play(s, 'sudo tar -czf /root/etc-backup.tar.gz -C / etc'))).toContain('archive');
    expect(done(play(s, 'sudo groupadd sysadmins', 'sudo useradd -G sysadmins natasha', 'sudo useradd -G sysadmins harry', 'sudo useradd -s /usr/sbin/nologin sarah'))).toContain('users');
  });
});

describe('FCE: three servers configured with Ansible (modelled on the RHCE objectives)', () => {
  it('is won by playbooks that get the nodes there', () => {
    const s = open('exam-fce');
    run(s, '');
    run(s, 'cd ~/ansible');
    saveFile(s, '/home/student/ansible/ansible.cfg', '[defaults]\ninventory = ./inventory\nremote_user = root\n');
    saveFile(s, '/home/student/ansible/inventory', '[web]\nnode1\nnode2\n\n[db]\nnode3\n');
    saveFile(s, '/home/student/ansible/templates/index.html.j2', 'Welcome to {{ ansible_hostname }}\n');
    saveFile(
      s,
      '/home/student/ansible/site.yml',
      [
        '- name: web',
        '  hosts: web',
        '  tasks:',
        '    - name: httpd',
        '      dnf: {name: httpd, state: present}',
        '    - service: name=httpd state=started enabled=true',
        '    - ansible.posix.firewalld: {service: http, permanent: true, immediate: true, state: enabled}',
        '    - template: {src: index.html.j2, dest: /var/www/html/index.html}',
        '- name: db',
        '  hosts: db',
        '  tasks:',
        '    - dnf: {name: mariadb-server, state: latest}',
        '    - systemd: {name: mariadb, state: started, enabled: yes}',
        '    - lineinfile: {path: /etc/my.cnf.d/server.cnf, line: bind-address=127.0.0.1, create: true}',
        '- name: everyone',
        '  hosts: all',
        '  tasks:',
        '    - user: {name: devops, groups: wheel, append: true}',
      ].join('\n') + '\n',
    );
    const r = run(s, 'ansible-playbook site.yml');
    if (process.env.DBG) console.log(r.out.join('\n'));
    const text = r.out.join('\n');
    expect(text).toMatch(/PLAY RECAP \*+\nnode1 +: ok=7 +changed=5 +unreachable=0 +failed=0/);
    expect(done(r)).toEqual(['inventory', 'packages', 'services', 'firewall', 'template', 'users', 'lineinfile']);
    expect(r.won).toBe(true);
    // a second run changes nothing
    expect(run(s, 'ansible-playbook site.yml').out.join('\n')).toMatch(/node1 +: ok=7 +changed=0 +unreachable=0 +failed=0/);
  });
  it('without root on the nodes the package task fails, and the recap says so', () => {
    const s = open('exam-fce');
    run(s, 'cd ~/ansible');
    saveFile(s, '/home/student/ansible/ansible.cfg', '[defaults]\ninventory = ./inventory\n');
    saveFile(s, '/home/student/ansible/inventory', 'node1\n');
    saveFile(s, '/home/student/ansible/p.yml', '- hosts: all\n  tasks:\n    - dnf: name=httpd\n');
    const r = run(s, 'ansible-playbook p.yml');
    expect(r.exit).toBe(2);
    expect(r.out.join('\n')).toMatch(/fatal: \[node1\]: FAILED! => \{"changed": false, "msg": "This command has to be run under the root user\."\}[\s\S]*failed=1/);
  });
});

describe('CK8A and CK8D: hands-on Kubernetes (modelled on the CKA and CKAD objectives)', () => {
  it('pass at 75% of the tasks (src/core/pass.ts): CK8A at 5 of 7 is 71% and open, at 6 of 7 85% and passed', () => {
    const s = open('exam-ck8a');
    expect(run(s, '').score).toEqual({ percent: 0, need: PASS_MARK.exam });
    saveFile(s, '/home/student/exam/web-svc.yaml', (s.state.fs['/home/student/exam/web-svc.yaml'] as { content: string }).content.replace('app: wbe', 'app: web'));
    saveFile(s, '/home/student/pvc.yaml', 'apiVersion: v1\nkind: PersistentVolumeClaim\nmetadata:\n  name: data\n  namespace: shop\nspec:\n  accessModes: [ReadWriteOnce]\n  storageClassName: standard\n  resources:\n    requests:\n      storage: 1Gi\n');
    const five = play(s, 'kubectl scale deployment/web --replicas=3 -n shop', 'kubectl apply -f ~/exam/web-svc.yaml', 'kubectl drain worker-2 --ignore-daemonsets', 'kubectl apply -f ~/pvc.yaml', 'kubectl create namespace monitoring');
    expect(done(five)).toHaveLength(5);
    expect([five.score, five.won]).toEqual([{ percent: 71, need: 75 }, false]);
    saveFile(s, '/home/student/exam/api-config.yaml', (s.state.fs['/home/student/exam/api-config.yaml'] as { content: string }).content.replace('"five-four-three-two"', '"5432"'));
    play(s, 'kubectl apply -f ~/exam/api-config.yaml');
    const six = run(s, 'kubectl rollout restart deployment/api -n shop');
    expect(done(six)).toHaveLength(6);
    expect([six.score, six.won, six.justWon]).toEqual([{ percent: 85, need: 75 }, true, true]);
    // a quest that is not an exam has no score and still wants every task
    expect(run(createSession(content().quests.find((q) => q.scenario && !q.scenario.exam)!.scenario!, { t }), '').score).toBeUndefined();
  });
  it('the pass mark leaves room for one missed task in every certificate exam, never for half of them', () => {
    for (const c of content().certificates.certificates) {
      const n = scenario(c.exam).objectives.length;
      expect(percentOf(n - 1, n), c.id).toBeGreaterThanOrEqual(PASS_MARK.exam);
      expect(percentOf(Math.ceil(n / 2), n), c.id).toBeLessThan(PASS_MARK.exam);
    }
  });
  it('CK8A: troubleshooting, scale, a node out, a PVC, RBAC and a namespace', () => {
    const s = open('exam-ck8a');
    run(s, '');
    saveFile(s, '/home/student/exam/web-svc.yaml', (s.state.fs['/home/student/exam/web-svc.yaml'] as { content: string }).content.replace('app: wbe', 'app: web'));
    saveFile(s, '/home/student/exam/api-config.yaml', (s.state.fs['/home/student/exam/api-config.yaml'] as { content: string }).content.replace('"five-four-three-two"', '"5432"'));
    saveFile(s, '/home/student/pvc.yaml', 'apiVersion: v1\nkind: PersistentVolumeClaim\nmetadata:\n  name: data\n  namespace: shop\nspec:\n  accessModes: [ReadWriteOnce]\n  storageClassName: standard\n  resources:\n    requests:\n      storage: 1Gi\n');
    saveFile(s, '/home/student/rbac.yaml', 'apiVersion: rbac.authorization.k8s.io/v1\nkind: Role\nmetadata:\n  name: pod-reader\n  namespace: shop\nrules:\n  - apiGroups: [""]\n    resources: [pods]\n    verbs: [get, list, watch]\n');
    saveFile(s, '/home/student/rb.yaml', 'apiVersion: rbac.authorization.k8s.io/v1\nkind: RoleBinding\nmetadata:\n  name: read-pods\n  namespace: shop\nsubjects:\n  - kind: User\n    name: jane\nroleRef:\n  kind: Role\n  name: pod-reader\n  apiGroup: rbac.authorization.k8s.io\n');
    const r = play(
      s,
      'kubectl scale deployment/web --replicas=3 -n shop',
      'kubectl apply -f ~/exam/web-svc.yaml',
      'kubectl apply -f ~/exam/api-config.yaml',
      'kubectl rollout restart deployment/api -n shop',
      'kubectl drain worker-2 --ignore-daemonsets',
      'kubectl apply -f ~/pvc.yaml',
      'kubectl apply -f ~/rbac.yaml',
      'kubectl apply -f ~/rb.yaml',
      'kubectl create namespace monitoring',
    );
    expect(done(r)).toEqual(['scale', 'endpoints', 'crashloop', 'drain', 'pvc', 'rbac', 'namespace']);
    expect(run(s, 'kubectl get nodes').out.join('\n')).toMatch(/worker-2 +Ready,SchedulingDisabled/);
    expect(run(s, 'kubectl get pvc -n shop').out.join('\n')).toMatch(/^NAME +AGE\ndata /);
  });
  it('CK8A: a cordon alone is not a drain; kubectl -n before create works', () => {
    const s = open('exam-ck8a');
    expect(done(play(s, 'kubectl cordon worker-2'))).not.toContain('drain');
    expect(done(play(s, 'kubectl drain worker-2 --ignore-daemonsets'))).toContain('drain');
    expect(done(play(s, 'kubectl -n default create namespace monitoring'))).toContain('namespace');
    const d = open('exam-ck8d');
    expect(run(d, 'kubectl -n apps create deployment frontend --image nginx:1.27 --replicas 2').out[0]).toBe('deployment.apps/frontend created');
  });
  it('CK8D: imperative and declarative both count', () => {
    const s = open('exam-ck8d');
    run(s, '');
    const checkout = (s.state.fs['/home/student/exam/checkout.yaml'] as { content: string }).content.replace(
      '            - containerPort: 8080\n',
      '            - containerPort: 8080\n          readinessProbe:\n            httpGet:\n              path: /healthz\n              port: 8080\n          resources:\n            limits:\n              memory: 256Mi\n              cpu: 500m\n',
    );
    expect(checkout).toMatch(/readinessProbe/);
    saveFile(s, '/home/student/exam/checkout.yaml', checkout);
    saveFile(s, '/home/student/exam/catalog.yaml', (s.state.fs['/home/student/exam/catalog.yaml'] as { content: string }).content.replace('ngnix', 'nginx'));
    saveFile(s, '/home/student/cj.yaml', 'apiVersion: batch/v1\nkind: CronJob\nmetadata:\n  name: report\n  namespace: apps\nspec:\n  schedule: "*/15 * * * *"\n  jobTemplate:\n    spec:\n      template:\n        spec:\n          containers:\n            - name: report\n              image: busybox\n          restartPolicy: OnFailure\n');
    const dry = run(s, 'kubectl create deployment frontend --image=nginx:1.27 --replicas=2 -n apps --dry-run=client -o yaml');
    expect(dry.out.join('\n')).toMatch(/^apiVersion: apps\/v1\nkind: Deployment\nmetadata:\n  name: frontend\n  namespace: apps/);
    const r = play(
      s,
      'kubectl create deployment frontend --image=nginx:1.27 --replicas=2 -n apps',
      'kubectl create configmap frontend-config --from-literal=MODE=production -n apps',
      'kubectl create secret generic db-creds --from-literal=password=s3cret -n apps',
      'kubectl apply -f ~/exam/checkout.yaml',
      'kubectl apply -f ~/cj.yaml',
      'kubectl apply -f ~/exam/catalog.yaml',
    );
    if (process.env.DBG) console.log(done(r), r.out);
    expect(done(r)).toEqual(['frontend', 'configmap', 'secret', 'probe', 'cronjob', 'catalog']);
    expect(r.won).toBe(true);
  });
});
