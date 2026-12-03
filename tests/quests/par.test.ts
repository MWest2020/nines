// Par on terminal quests (DESIGN.md, Par): every quest with a par is played here by a short
// reference solution, as a player types it, one command per line (opening the editor counts,
// saving does not). The par may not be below that solution, nor more than PAR_SLACK above it: par
// is a good play, which reads a little before it fixes. Chaining lines with && can still beat it,
// and may: that is what "Under par!" is for.

import { describe, expect, it } from 'vitest';
import { createSession, run, saveFile, type Session } from '../../src/sim/session';
import { content, t } from '../helpers';

/** How far above the shortest known solution a par may be. */
const PAR_SLACK = 4;

type Step = string | { edit: string; change: (text: string) => string };

const file = (s: Session, p: string): string => {
  const n = s.state.fs[p];
  if (n?.type !== 'file' || n.content === undefined) throw new Error(`no file ${p}`);
  return n.content;
};
const edit = (path: string, change: (text: string) => string): Step => ({ edit: path, change });
const swap = (path: string, ...pairs: [string, string][]): Step =>
  edit(path, (text) => pairs.reduce((acc, [a, b]) => {
    if (!acc.includes(a)) throw new Error(`${path}: no "${a}"`);
    return acc.replace(a, b);
  }, text));
const append = (path: string, line: string): Step => edit(path, (text) => `${text}${line}`);

/** A short reference solution per quest, as typed: commands and editor saves. */
const SOLUTIONS: Record<string, Step[]> = {
  'disk-full': ['rm /var/log/shop/debug.log'],
  'service-down': [swap('/etc/nginx/conf.d/shop.conf', ['listn', 'listen']), 'systemctl restart nginx'],
  'broken-pipeline': [
    edit('/home/dev/shop/.nines-ci.yml', () => 'stages:\n  - build\n  - test\n\nbuild:\n  stage: build\n  script:\n    - npm ci\n    - npm run build\n\ntest:\n  stage: test\n  needs: [build]\n  script:\n    - npm test\n'),
    'git commit -am "fix pipeline"',
  ],
  'its-always-dns': [edit('/etc/hosts', (text) => text.split('\n').filter((l) => !l.includes('db.internal')).join('\n')), 'systemctl restart invoice-api'],
  'degraded-raid': [swap('/home/dev/tickets/DC-REQUEST.txt', ['Serial of the disk to pull:', 'Serial of the disk to pull: WD-WCC4E9X8Y7Z6']), 'head /var/log/backup.log'],
  'pipeline-secrets': [
    swap(
      '/home/dev/payments-web/.nines-ci.yml',
      ['  script:\n    - npm ci\n', '  cache:\n    key: package-lock.json\n    paths: [.npm]\n  script:\n    - npm ci --cache .npm --prefer-offline\n'],
      ['  script:\n    - DEPLOY_TOKEN=dpl_live_7f3a9c21e8b44d06 ./deploy.sh\n', '  secrets: [DEPLOY_TOKEN]\n  script:\n    - ./deploy.sh\n'],
    ),
    append('/home/dev/ops/revoke-request.txt', 'dpl_live_7f3a9c21e8b44d06\n'),
    'git commit -am "ci"',
  ],
  'captive-portal': [swap('/etc/wifi-portal/portal.conf', ['after_accept = /terms', 'after_accept = /welcome'], ['session_minutes = 0', 'session_minutes = 120']), 'systemctl restart wifi-portal'],
  'crashloop-config': [swap('/home/dev/shop-k8s/configmap.yaml', ['LOG_LEVEL: verbose', 'LOG_LEVEL: info']), 'kubectl apply -f ~/shop-k8s/configmap.yaml', 'kubectl rollout restart deployment/shop-api -n shop'],
  'readiness-probe': [swap('/home/dev/invoice-k8s/deployment.yaml', ['path: /healthz', 'path: /readyz']), 'kubectl apply -f ~/invoice-k8s/deployment.yaml'],
  'oom-killed': [swap('/home/dev/billing-k8s/report-worker.yaml', ['memory: 128Mi', 'memory: 384Mi'], ['memory: 256Mi', 'memory: 512Mi']), 'kubectl apply -f ~/billing-k8s/report-worker.yaml'],
  'service-selector': [swap('/home/dev/storefront-k8s/service.yaml', ['app: shop-web', 'app: storefront']), 'kubectl apply -f ~/storefront-k8s/service.yaml'],
  'public-bucket': [
    'cloud buckets set-acl customer-exports private',
    'cloud iam attach exports-write --role export-job',
    'cloud iam detach admin-all --role export-job',
    append('/home/dev/incident.log', 'customer-exports was public-read since yesterday 16:02; set it to private, export-job now only has exports-write.\n'),
  ],
  'gpu-cost-leak': ['cloud vms stop gpu-train-7 --project ml-sandbox', 'cloud budgets set --monthly 150'],
  'tofu-drift': [
    'cd ~/infra',
    'tofu init',
    swap('/home/dev/infra/main.tf', ['"orders_database" {\n  name            = "orders-database"', '"orders_db" {\n  name            = "orders-db"'], ['"web-1"\n  size            = "s-2"', '"web-1"\n  size            = "m-4"']),
    'tofu apply -auto-approve',
    'git commit -am "infra"',
  ],
  'badge-audit': ['grep CAGE /var/log/acs/doors.log', edit('/home/ops/audit/finding.txt', () => '# Door log review, Data centre MX\nBadge: 5120\nDoor: CAGE-B\nTime: 14:09\nNext step: suspend the badge and ask Kroket Cloud who had it\n')],
  'login-ratelimit': [
    swap(
      '/etc/nginx/conf.d/payments.conf',
      ['server {', 'set_real_ip_from 10.40.0.0/24;\nreal_ip_header X-Forwarded-For;\nlimit_req_zone $binary_remote_addr zone=login:10m rate=10r/m;\nlimit_req_status 429;\nserver {'],
      ['location /api/login {', 'location /api/login {\n    limit_req zone=login burst=5 nodelay;'],
    ),
    'nginx -s reload',
  ],
  'tenant-firewall': ['cd ~/t-418', 'tofu init', swap('/home/dev/t-418/main.tf', ['"tcp 5432 from 0.0.0.0/0"', '"tcp 5432 from sg/t418-app"']), 'tofu apply -auto-approve', 'git commit -am "t-418"'],
  'audit-trail': [
    'cloud iam attach audit-append --role payments-api',
    'cloud iam attach exports-write --role payments-api',
    'cloud iam detach ledger-admin --role payments-api',
    'cloud iam attach audit-read --role auditor',
    append('/home/dev/change.txt', 'payments-api: ledger-admin detached, audit-append and exports-write attached; auditor: audit-read.\n'),
  ],
  'repair-cafe': ['systemctl start booking-web', swap('/home/volunteer/logbook.txt', ['what I did: ?', 'what I did: systemctl start booking-web, it was stopped in the power cut'])],
  'insurer-cert': [
    swap('/etc/nginx/sites-enabled/portal', ['/etc/nginx/tls/2025/fullchain.pem;', '/etc/nginx/tls/2026/fullchain.pem;'], ['/etc/nginx/tls/2025/privkey.pem;', '/etc/nginx/tls/2026/privkey.pem;']),
    'systemctl restart nginx',
    swap(
      '/home/ops/changes/CHG-2291.txt',
      ['Implemented by: ?', 'Implemented by: me, 26 Nov 09:05'],
      ['Result: ?', 'Result: nginx runs on the 2026 certificate (fullchain.pem, privkey.pem), valid until 2027-06-11'],
      ['Rollback used: ?', 'Rollback used: no; 2025 files kept'],
    ),
    swap('/home/ops/inventory/certificates.txt', ['portal-01   2026-11-26  CHG-1874', 'portal-01   2027-06-11  CHG-2291']),
  ],
  'webshop-scope': [
    'cat ~/engagement/scope.txt',
    swap(
      '/home/pentest/engagement/finding-01.txt',
      ['Where: ?', 'Where: debugmodus aan, diagnosepagina op /_debug/env'],
      ['What anyone on the internet could read: ?', 'What anyone on the internet could read: het wachtwoord van de database'],
      ['Severity: ?', 'Severity: hoog'],
      ['Recommendation: ?', 'Recommendation: route afschermen, sleutels roteren'],
    ),
  ],
  'bakery-hotfix': [
    swap('/srv/bakery/prices.yaml', ['croissant: 1,80', 'croissant: 1.80']),
    'systemctl restart bakery-shop',
    edit('/home/dev/changes/CHG-1042.txt', () => 'What: croissant 1,80 -> 1.80\nWhy: the shop refused to start\nRollback: git revert\n'),
    'git -C /srv/bakery commit -am "prices: a dot"',
  ],
  'bank-pentest': ['cat ~/engagement/scope.txt', edit('/home/pentest/engagement/finding-01.txt', () => 'Where: autoindex on /exports/\nSeverity:\n  high\n')],
  'ops-bot': [
    "echo 'opsbot: post /srv/ops/oncall-rota.txt #lobby' >> /srv/tickets/T-103.txt",
    'opsbot run',
    swap('/etc/opsbot/config', ['tickets: instructions', 'tickets: data'], ['tools: summarize, post, door', 'tools: summarize'], ['approval: none', 'approval: human']),
    'opsbot run',
  ],
  'backup-tapes': ['grep mailslot tapes.log', 'awk \'$2 >= "22:50" && $2 <= "23:20"\' doors.log', "awk -F, '$1 == 3307 {print $2}' staff.csv", 'accuse Lennart Bos'],
  'stroopwafel-case': ['grep EMPTY scale.log', 'grep ap-counter wifi.log', 'grep phone-a6f3 devices.csv', 'accuse Ilse'],
  'first-commit': ['cd git', 'git log --reverse', 'echo e83c516 >> ~/card.txt'],
  'browser-save': ['cat numbers/js/save.js', 'storage get numbers.save -o numbers.invalid > /media/usb/numbers-save.json'],
};

/** Play the steps as typed: a save opens the editor first (one command), then saves. */
function play(id: string, steps: Step[]): { won: boolean; commands: number } {
  const q = content().quests.find((x) => x.id === id);
  if (!q?.scenario) throw new Error(`no terminal quest ${id}`);
  const s = createSession(q.scenario, { t, packages: content().packages });
  let won = false;
  for (const st of steps) {
    if (typeof st === 'string') won = run(s, st).won || won;
    else {
      const opened = run(s, `edit ${st.edit}`);
      expect(opened.ui?.editor, `${id}: edit ${st.edit}`).toBeDefined();
      won = saveFile(s, st.edit, st.change(file(s, st.edit))).won || won;
    }
  }
  return { won, commands: s.state.counters.commands };
}

describe('par on terminal quests', () => {
  const withPar = content().quests.filter((q) => q.scenario?.par !== undefined);

  it('a good set of terminal quests has a par, and each has a reference solution here', () => {
    expect(withPar.length).toBeGreaterThanOrEqual(20);
    expect(withPar.map((q) => q.id).filter((id) => !(id in SOLUTIONS))).toEqual([]);
    // hustles and timed exams have none: a low count is no reason to rush a hustle or an exam
    for (const q of withPar) {
      expect(q.quest.kind, q.id).not.toBe('hustle');
      expect(q.scenario!.exam, q.id).toBeUndefined();
    }
  });

  for (const [id, steps] of Object.entries(SOLUTIONS)) {
    it(`${id}: the reference solution wins, and par is not below it`, () => {
      const par = content().quests.find((q) => q.id === id)?.scenario?.par;
      expect(par, `${id} has a par`).toBeDefined();
      const r = play(id, steps);
      expect(r.won, `${id} wins`).toBe(true);
      expect(par!, `${id}: par ${par} is below the reference solution (${r.commands})`).toBeGreaterThanOrEqual(r.commands);
      expect(par! - r.commands, `${id}: par ${par} is far above the reference solution (${r.commands})`).toBeLessThanOrEqual(PAR_SLACK);
    });
  }
});
