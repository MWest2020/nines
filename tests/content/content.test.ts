// The content validator: `npm run validate:content` runs this file, CI runs it on every push.

import { appendFileSync, cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { DENYLIST, DENYLIST_BUT_WILD, loadContent, WILD_FILE, wildEncountersFlag } from '../../tools/content/load';
import { CONTENT_DIR, ROOT, SCHEMA_DIR } from '../helpers';
import { releaseFlags } from '../../src/core/flags';

/** Every temporary copy a test makes, all removed after the test: one test may copy the content
 *  many times (each errorsAfter call), and only removing the last copy filled /tmp. */
const made: string[] = [];
const temp = (prefix: string): string => {
  const d = mkdtempSync(join(tmpdir(), prefix));
  made.push(d);
  return d;
};
afterEach(() => {
  for (const d of made.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe('the content in this repository', () => {
  it('is valid', () => {
    const { errors } = loadContent(CONTENT_DIR, SCHEMA_DIR);
    expect(errors, errors.join('\n')).toEqual([]);
  });
  it('is valid with every release flag on, so flagged content is checked too (src/core/flags.ts)', () => {
    const { errors } = loadContent(CONTENT_DIR, SCHEMA_DIR, { release: releaseFlags(Object.keys(releaseFlags([]))) });
    expect(errors, errors.join('\n')).toEqual([]);
  });
  it('with the observatory flag off, the bundle has no trace of Grafana Labs\' marks (docs/plans/grafana-observatory.md)', () => {
    const { bundle, sprites, tilesets } = loadContent(CONTENT_DIR, SCHEMA_DIR, { release: releaseFlags([]) });
    expect(releaseFlags([]).observatory).toBe(false);
    expect(JSON.stringify(bundle)).not.toMatch(/grafana|\bloki\b/i);
    expect(JSON.stringify({ sprites, tilesets })).not.toMatch(/grafana|\bloki\b/i);
  });
});

describe('the validator rejects broken content', () => {
  let dir = '';
  const copy = () => {
    dir = temp('nines-content-');
    cpSync(CONTENT_DIR, dir, { recursive: true });
    return dir;
  };
  const edit = (file: string, fn: (s: string) => string) => {
    const p = join(dir, file);
    writeFileSync(p, fn(readFileSync(p, 'utf8')));
  };
  const errorsAfter = (file: string, fn: (s: string) => string) => {
    copy();
    edit(file, fn);
    return loadContent(dir, SCHEMA_DIR, { root: ROOT }).errors.join('\n');
  };
  afterEach(() => {
    if (dir) rmSync(dir, { recursive: true, force: true });
  });

  it('turns: a street battle may be turn-based (Mark, 16 Dec 2026), with moves that cost nothing; an incident may not', () => {
    const turns = (moves: string) => (s: string) => s.replace('opponent: {meter: opponent.meter, encounter: opponent.encounter}\n', `opponent: {meter: opponent.meter, encounter: opponent.encounter}\nturns:\n  speed: 4\n  moves:\n${moves}`);
    const free = '    - {id: ask, name: intro.1, line: intro.1, power: 0}\n    - {id: curve, name: intro.1, line: intro.2, power: 0, status: rattled}\n';
    expect(errorsAfter('quests/friday-scope/battle.yaml', turns(free))).toBe('');
    expect(errorsAfter('quests/friday-scope/battle.yaml', turns('    - {id: hit, name: intro.1, line: intro.1, power: 4}\n'))).toMatch(/"hit" costs Confidence; only a leader's moves may/);
    expect(errorsAfter('quests/friday-scope/battle.yaml', turns('    - {id: tired, name: intro.1, line: intro.1, power: 0, status: fatigue}\n'))).toMatch(/"tired" costs Confidence; only a leader's moves may/);
    expect(errorsAfter('quests/night-pager/battle.yaml', (s) => s.replace(/^rounds:\n/m, `turns:\n  speed: 4\n  moves:\n${free}rounds:\n`))).toMatch(/turns: a incident battle is not turn-based/);
  });
  it('schema: unknown fields and wrong types', () => {
    expect(errorsAfter('quests/disk-full/quest.yaml', (s) => s + 'script: "alert(1)"\n')).toMatch(/must NOT have additional properties/);
    expect(errorsAfter('quests/disk-full/quest.yaml', (s) => s.replace('money: 150', 'money: lots'))).toMatch(/money must be integer/);
  });
  it('packages: scenario names, installed() and the catalogue are checked', () => {
    expect(errorsAfter('quests/disk-full/scenario.yaml', (s) => s.replace('host: ', 'packages: {installed: [vimm]}\nhost: '))).toMatch(/packages\.installed: "vimm" is not a package on debian/);
    expect(errorsAfter('quests/disk-full/scenario.yaml', (s) => s.replace('host: ', 'packages: {missing: [coreutils]}\nhost: '))).toMatch(/"coreutils" is essential/);
    expect(errorsAfter('quests/disk-full/scenario.yaml', (s) => s.replace('host: ', 'distro: alpine\npackages: {installed: [sl]}\nhost: '))).toMatch(/"sl" is not a package on alpine/);
    expect(errorsAfter('quests/disk-full/scenario.yaml', (s) => s.replace('!ran("df")', '!installed("vimm")'))).toMatch(/no such package on debian/);
    expect(errorsAfter('quests/disk-full/scenario.yaml', (s) => s.replace('!ran("df")', '!installed("vim")'))).toBe('');
    expect(errorsAfter('packages.yaml', (s) => s.replace('commands: [tree]', 'commands: [treee]'))).toMatch(/"treee" is not a command of this terminal/);
    expect(errorsAfter('packages.yaml', (s) => s.replace('mirror: "http://deb.nines.invalid/debian"', 'mirror: "http://deb.debian.org/debian"'))).toMatch(/mirror/);
    expect(errorsAfter('packages.yaml', (s) => s.replace('base: [nano, git', 'base: [nope, git'))).toMatch(/"nope" is not a package on debian/);
  });
  it('times: a fixed date in a scenario is refused, a relative one or @{abs:...} is fine (Mark, 28 Nov 2026)', () => {
    expect(errorsAfter('quests/service-down/scenario.yaml', (s) => s.replace('@{03:12:01} app-01 systemd[1]: Starting', 'Nov 26 03:12:01 app-01 systemd[1]: Starting'))).toMatch(/services\.nginx\.logs\[0\]: "Nov 26" is a fixed date; write it relative to now/);
    expect(errorsAfter('quests/service-down/scenario.yaml', (s) => s.replace('Night shift handover (Bas):', 'Night shift handover (Bas), see CVE @{abs:2021-12-10}:'))).toBe('');
    expect(errorsAfter('quests/service-down/scenario.yaml', (s) => s.replace('@{03:12:01} app-01 systemd[1]: Starting', '@{last night} app-01 systemd[1]: Starting'))).toMatch(/"last night" is not a time/);
    expect(errorsAfter('quests/vending-prices/scenario.yaml', (s) => s.replace('login: "-2m"', 'login: "two minutes ago"'))).toMatch(/login must match pattern/);
    expect(errorsAfter('quests/service-down/scenario.yaml', (s) => s.replace('@{03:12:01} app-01 systemd[1]: Starting', '@{+1d 03:12:01} app-01 systemd[1]: Starting'))).toMatch(/lies after now; a log only holds the past/);
    expect(errorsAfter('quests/service-down/scenario.yaml', (s) => s.replace('Night shift handover (Bas):', 'Night shift handover (Bas, 26.11.2026):'))).toMatch(/"26\.11\.2026" is a fixed date/);
    expect(errorsAfter('quests/service-down/scenario.yaml', (s) => s.replace('@{03:12:01} app-01 systemd[1]: Starting', '@{03:12:01|%Q} app-01 systemd[1]: Starting'))).toMatch(/"%Q" is not a format/);
    expect(errorsAfter('quests/service-down/locales/en.yaml', (s) => s.replace('failed to start at @{03:12:01|%H:%M}', 'failed to start on Nov 26'))).toMatch(/motd: "Nov 26" is a fixed date/);
  });
  it('quick commands must start with a command of the terminal and parse', () => {
    expect(errorsAfter('quests/disk-full/scenario.yaml', (s) => s.replace('  - df -h\n', '  - btop\n'))).toMatch(/quick\[0\]: "btop" must parse as one pipeline .*every stage/);
    expect(errorsAfter('quests/disk-full/scenario.yaml', (s) => s.replace('  - df -h\n', '  - "df -h | btop"\n'))).toMatch(/quick\[0\]/);
    expect(errorsAfter('quests/disk-full/scenario.yaml', (s) => s.replace('  - df -h\n', '  - "df -h && rm -rf /"\n'))).toMatch(/quick\[0\]/);
    expect(errorsAfter('quests/disk-full/scenario.yaml', (s) => s.replace('  - df -h\n', '  - "df\\e[31m"\n'))).toMatch(/quick|control/);
  });
  it('a folder name must match the id', () => {
    expect(errorsAfter('quests/disk-full/quest.yaml', (s) => s.replace('id: disk-full', 'id: disk-empty'))).toMatch(/must equal the folder name/);
  });
  it('conditions must parse and type-check', () => {
    expect(errorsAfter('quests/disk-full/scenario.yaml', (s) => s.replace('disk_usage("/var") < 80', 'disk_usage("/var") < "80"'))).toMatch(/cannot compare/);
    expect(errorsAfter('quests/disk-full/scenario.yaml', (s) => s.replace('service("nginx") == "active"', 'service("ngnix") == "active"'))).toMatch(/no such service/);
    expect(errorsAfter('quests/disk-full/npc.yaml', (s) => s.replace('== "done"', '== "finished"'))).toMatch(/never a value/);
    // release("<flag>") names a release flag of src/core/flags.json
    expect(errorsAfter('quests/browser-save/npc.yaml', (s) => s.replace('release("cloudSave")', 'release("cloudSaves")'))).toMatch(/no such release flag/);
    // storage facts need a browser, and name a browser and an origin it has
    expect(errorsAfter('quests/browser-save/scenario.yaml', (s) => s.replace('storage_read("firefox", "https://numbers.invalid"', 'storage_read("safari", "https://numbers.invalid"'))).toMatch(/no browser "safari"/);
    expect(errorsAfter('quests/browser-save/scenario.yaml', (s) => s.replace('storage_read("firefox", "https://numbers.invalid"', 'storage_read("firefox", "https://numbers.test"'))).toMatch(/has no origin "https:\/\/numbers.test"/);
    expect(errorsAfter('quests/disk-full/scenario.yaml', (s) => s.replace('disk_usage("/var") < 80', 'storage_value("a", "https://b", "c") == ""'))).toMatch(/this scenario has no browser/);
    expect(errorsAfter('quests/browser-save/scenario.yaml', (s) => s.replace('    https://planner.invalid:', '    https://Planner.example:'))).toMatch(/must match pattern/);
  });
  it('locale keys must exist in both languages with the same placeholders', () => {
    expect(errorsAfter('quests/disk-full/locales/nl.yaml', (s) => s.replace(/^title: .*$/m, ''))).toMatch(/missing key "title"/);
    expect(errorsAfter('quests/disk-full/quest.yaml', (s) => s.replace('summary: summary', 'summary: summery'))).toMatch(/unknown locale key "summery"/);
    expect(errorsAfter('locales/nl.yaml', (s) => s.replace('€{amount}', '€{bedrag}'))).toMatch(/placeholders/);
    expect(errorsAfter('quests/disk-full/locales/en.yaml', (s) => s + 'spare: "x"\n')).toMatch(/unused key "spare"/);
  });
  it('locale strings may not name what the scan of dist/ refuses', () => {
    expect(errorsAfter('quests/disk-full/locales/en.yaml', (s) => s.replace(/^title: .*$/m, 'title: "A WebSocket walks into a bar"'))).toMatch(/"title" contains .*WebSocket.*check-dist/);
    expect(errorsAfter('quests/disk-full/locales/nl.yaml', (s) => s.replace(/^title: .*$/m, 'title: "Zie https://example.org"'))).toMatch(/"title" contains .*https/);
  });
  it('references must resolve', () => {
    expect(errorsAfter('quests/disk-full/quest.yaml', (s) => s.replace('roadmap_node: linux-disk', 'roadmap_node: linux-nope'))).toMatch(/unknown roadmap_node/);
    expect(errorsAfter('quests/disk-full/quest.yaml', (s) => s.replace('requires: []', 'requires: [nope]'))).toMatch(/requires unknown quest/);
    expect(errorsAfter('quests/disk-full/npc.yaml', (s) => s.replace('slot: npc-1', 'slot: npc-2'))).toMatch(/spawn slot junior-village\/npc-2 is taken twice/);
  });
  // the observability simulator (src/sim/obs): its section and its facts
  const obsYaml = () => {
    const OBS_YAML = `observability:
  metrics:
    rules_dir: /etc/prometheus/rules
    series:
      - {metric: up, type: gauge, value: 1}
      - {metric: http_requests_total, type: counter, labels: {code: "500"}, rate: 1}
  dashboard:
    title: T
    panels:
      - {id: errors, title: Errors, expr: "sum(rate(http_requests_total[5m]))"}
  incidents:
    - {id: blip, when: 'commands >= 2', after: 1, effects: [{metric: http_requests_total, factor: 5}], until: 'commands >= 6'}
  replay:
    incident: {duration: 30m, effects: [{metric: http_requests_total, factor: 5, from: 5m}]}
`;
    const withObs = (s: string) => s + OBS_YAML;
    return { withObs };
  };
  it('observability: a valid section loads; panels, incidents, effects and series are checked', () => {
    const { withObs } = obsYaml();
    expect(errorsAfter('quests/disk-full/scenario.yaml', withObs)).toBe('');
    expect(errorsAfter('quests/disk-full/scenario.yaml', (s) => withObs(s).replace('sum(rate(http_requests_total[5m]))', 'rate(up)'))).toMatch(/observability\.dashboard\.panels\[0\] \(errors\): 1:1: parse error: expected type range vector in call to function "rate"/);
    expect(errorsAfter('quests/disk-full/scenario.yaml', (s) => withObs(s).replace('{metric: http_requests_total, factor: 5}', '{metric: http_errors_total, factor: 5}'))).toMatch(/an effect changes "http_errors_total", which is no series/);
    expect(errorsAfter('quests/disk-full/scenario.yaml', (s) => withObs(s).replace("when: 'commands >= 2'", "when: 'comands >= 2'"))).toMatch(/observability\.incidents\[0\]\.when/);
    expect(errorsAfter('quests/disk-full/scenario.yaml', (s) => withObs(s).replace('{metric: up, type: gauge, value: 1}', '{metric: up, type: gauge}'))).toMatch(/a gauge needs a value/);
  }, 60000);
  it('observability: nothing that could hang the game, and every effect and panel touches real data', () => {
    const { withObs } = obsYaml();
    const logs = (line: string) => (s: string) => withObs(s) + `  logs:\n    api_prefix: /api/v1\n    streams:\n      - labels: {app: a}\n        lines:\n          - ${line}\n`;
    expect(errorsAfter('quests/disk-full/scenario.yaml', logs('{every: 0s, text: x}'))).toMatch(/a log line every 0s; the shortest is 1s/);
    expect(errorsAfter('quests/disk-full/scenario.yaml', logs('{every: 1s, from: "-6h", text: x}'))).toMatch(/makes 21600 lines; at most 5000/);
    expect(errorsAfter('quests/disk-full/scenario.yaml', (s) => withObs(s).replace('duration: 30m', 'duration: 8d'))).toMatch(/a replay window is at most 7 days/);
    expect(errorsAfter('quests/disk-full/scenario.yaml', (s) => withObs(s).replace('{metric: http_requests_total, factor: 5}', '{metric: http_requests_total, labels: {code: "503"}, factor: 5}'))).toMatch(/an effect on "http_requests_total" with labels \{"code":"503"\} matches no series/);
    expect(errorsAfter('quests/disk-full/scenario.yaml', (s) => withObs(s).replace('sum(rate(http_requests_total[5m]))', 'sum(rate(http_request_total[5m]))'))).toMatch(/panels\[0\] \(errors\): shows no data when the terminal opens/);
    expect(errorsAfter('quests/disk-full/scenario.yaml', (s) => withObs(s.replace('disk_usage("/var") < 80', 'promql_found("code", "503")')))).toMatch(/promql_found\("code", "503"\): no series of this scenario has code="503"/);
    expect(errorsAfter('quests/disk-full/scenario.yaml', (s) => withObs(s.replace('disk_usage("/var") < 80', 'promql_found("instance", "x")')))).toMatch(/no series of this scenario has the label "instance"/);
  }, 90000);
  it('observability: its facts need the section and name what it has', () => {
    const { withObs } = obsYaml();
    expect(errorsAfter('quests/disk-full/scenario.yaml', (s) => withObs(s.replace('disk_usage("/var") < 80', 'dashboard_viewed("latency")')))).toMatch(/dashboard_viewed\("latency"\): no such panel/);
    expect(errorsAfter('quests/disk-full/scenario.yaml', (s) => withObs(s.replace('disk_usage("/var") < 80', 'alert_replay("CheckoutErrors", "normal")')))).toMatch(/alert_replay\(\.\.\., "normal"\): no such dataset/);
    expect(errorsAfter('quests/disk-full/scenario.yaml', (s) => withObs(s.replace('disk_usage("/var") < 80', 'alert_state("CheckoutErrors") == "firing"')))).toBe('');
    expect(errorsAfter('quests/disk-full/scenario.yaml', (s) => withObs(s.replace('disk_usage("/var") < 80', 'alert_state("CheckoutErrors") == "burning"')))).toMatch(/never a value/);
    expect(errorsAfter('quests/disk-full/scenario.yaml', (s) => s.replace('disk_usage("/var") < 80', 'promql_found("instance", "api-3:8080")'))).toMatch(/this scenario has no observability section/);
    expect(errorsAfter('quests/disk-full/scenario.yaml', (s) => withObs(s.replace('disk_usage("/var") < 80', 'logql_found("no such host")')))).toMatch(/this scenario has no logs/);
  }, 60000);
  it('the content folder holds data only', () => {
    copy();
    writeFileSync(join(dir, 'quests', 'disk-full', 'hack.js'), 'fetch("https://example.com")');
    expect(loadContent(dir, SCHEMA_DIR, { root: ROOT }).errors.join('\n')).toMatch(/unexpected file/);
  });
  it('names that would point at someone else\'s IP are refused', () => {
    expect(errorsAfter('quests/disk-full/locales/en.yaml', (s) => s.replace('Hi, I\'m Femke', 'Gotta catch them, like Pokémon'))).toMatch(/IP rule/);
  });
  it('keys that exist on Object.prototype are still unknown keys', () => {
    expect(errorsAfter('quests/disk-full/quest.yaml', (s) => s.replace('offer: [offer.1, offer.2]', 'offer: [offer.1, offer.2, constructor]'))).toMatch(/unknown locale key "constructor"/);
    expect(errorsAfter('shop.yaml', (s) => s.replace('description: item.raspberry_pi.desc', 'description: constructor'))).toMatch(/unknown locale key "constructor"/);
  });
  it('paths in conditions must be normalised', () => {
    expect(errorsAfter('quests/disk-full/scenario.yaml', (s) => s.replace('disk_usage("/var")', 'disk_usage("/var/")'))).toMatch(/normalised/);
  });
  it('the cloud and OpenTofu: catalogue sizes, rules, references, a configuration that loads, and facts only where there is a cloud', () => {
    const sc = 'quests/tofu-drift/scenario.yaml';
    expect(errorsAfter(sc, (s) => s.replace('vm/web-2: {size: s-2,', 'vm/web-2: {size: xl,'))).toMatch(/cloud vm\/web-2: size must be a vm size of the catalogue/);
    expect(errorsAfter(sc, (s) => s.replace('"tcp 5432 from sg/web-sg"]}', '"tcp 5432 from anywhere please"]}'))).toMatch(/is not a rule/);
    expect(errorsAfter(sc, (s) => s.replace('security_groups: [db-sg]}', 'security_groups: [nope-sg]}'))).toMatch(/cloud db\/orders-db: no sg\/nope-sg/);
    expect(errorsAfter(sc, (s) => s.replace('    nines_vm.web_2: vm/web-2\n', '    nines_vm.web_2: vm/web-9\n'))).toMatch(/tofu\.state nines_vm\.web_2: vm\/web-9 is not in the cloud/);
    expect(errorsAfter(sc, (s) => s.replace('    nines_vm.web_2: vm/web-2\n', '    nines_vm.web_2: db/orders-db\n'))).toMatch(/tofu\.state nines_vm\.web_2: db\/orders-db is not a nines_vm/);
    // the configuration must load as OpenTofu loads it: a syntax error, an unknown argument
    expect(errorsAfter(sc, (s) => s.replace('      size            = "s-2"\n      subnet          = nines_subnet.web_a.name', '      size            = "s-2"\n      subnet          = nines_subnet.web_a.name,'))).toMatch(/tofu: main\.tf line \d+: Unexpected comma after argument/);
    expect(errorsAfter(sc, (s) => s.replace('      cidr = "10.30.0.0/16"', '      cidrs = "10.30.0.0/16"'))).toMatch(/tofu: main\.tf line \d+: Unsupported argument: An argument named "cidrs" is not expected here\. Did you mean "cidr"\?/);
    expect(errorsAfter(sc, (s) => s.replace("done_when: 'tofu_pending == 0 && tofu_drift == 0'", "done_when: 'tofu_pending == 0 && tofu_drift == 0 && terra_drift == 0'"))).toMatch(/terra_drift/);
    expect(errorsAfter(sc, (s) => s.replace("cloud_exists(\"db/orders-db\")", "cloud_exists(\"orders-db\")"))).toMatch(/name a cloud resource as kind\/name/);
    expect(errorsAfter('quests/public-bucket/scenario.yaml', (s) => s.replace('cloud_can("role/export-job", "bucket.write"', 'cloud_can("role/nobody", "bucket.write"'))).toMatch(/no such role in this scenario's cloud/);
    expect(errorsAfter('quests/disk-full/scenario.yaml', (s) => s.replace(/^objectives:\n/m, 'objectives:\n  - {id: c, text: obj.var, done_when: \'cloud_exists("vm/x")\'}\n'))).toMatch(/this scenario has no cloud/);
    expect(errorsAfter('roadmap.yaml', (s) => s.replace('row: cicd}', 'row: rockets}'))).toMatch(/row/);
    expect(errorsAfter('quests/disk-full/scenario.yaml', (s) => s.replace(/^objectives:\n/m, 'objectives:\n  - {id: c, text: obj.var, done_when: \'cloud_bill < 200\'}\n'))).toMatch(/cloud_bill < 200: this scenario has no cloud/);
    expect(errorsAfter('roadmap.yaml', (s) => s.replace('row: cicd}', 'row: security}'))).toMatch(/must be a branch with its own row/);
  });
  it('names in conditions must exist and be quoted', () => {
    expect(errorsAfter('quests/disk-full/npc.yaml', (s) => s.replace('quest("disk-full")', 'quest("dsk-full")'))).toMatch(/no such quest/);
    expect(errorsAfter('quests/disk-full/npc.yaml', (s) => s.replace('quest("disk-full") == "done"', 'has_item("lambo")'))).toMatch(/no such shop item/);
    expect(errorsAfter('quests/disk-full/npc.yaml', (s) => s.replace('quest("disk-full") == "done"', 'xp("cooking") > 1'))).toMatch(/no such branch/);
    expect(errorsAfter('quests/disk-full/scenario.yaml', (s) => s.replace('!ran("df")', '!ran("btop")'))).toMatch(/not a command/);
    expect(errorsAfter('quests/disk-full/scenario.yaml', (s) => s.replace('!ran("df")', '!flag("nope")'))).toMatch(/no event in this scenario sets that flag/);
    expect(errorsAfter('quests/disk-full/scenario.yaml', (s) => s.replace('service("nginx") == "active"', 'service(pipeline_status) == "active"'))).toMatch(/needs a quoted name/);
  });
  it('a stone a quest lights never needs a stone that no quest lights', () => {
    expect(errorsAfter('roadmap.yaml', (s) => s.replace('title: node.linux.services, requires: [linux-disk]', 'title: node.linux.services, requires: [observability-logs]'))).toMatch(
      /node "linux-services" is lit by a quest but needs "observability-logs", which no quest lights/,
    );
  });

  it('karma: gates are progress conditions without quest(); risk is a hustle\'s, and a hustle has one', () => {
    const q = 'quests/vending-prices/quest.yaml';
    const sc = 'quests/vending-prices/scenario.yaml';
    expect(errorsAfter(q, (s) => s.replace("available_when: 'karma <= 20'", "available_when: 'quest(\"disk-full\") == \"done\"'"))).toMatch(/available_when may not use quest\(\)/);
    expect(errorsAfter(q, (s) => s.replace("available_when: 'karma <= 20'", "available_when: 'disk_usage(\"/\") > 3'"))).toMatch(/available_when: unknown function "disk_usage"/);
    expect(errorsAfter(q, (s) => s.replace('kind: hustle', 'kind: job'))).toMatch(/risk belongs to a hustle; this quest is a job/);
    expect(errorsAfter(q, (s) => s.replace('karma: -20}', 'karma: 5}'))).toMatch(/a hustle costs karma/);
    expect(errorsAfter(sc, (s) => s.slice(0, s.indexOf('risk:')))).toMatch(/a hustle is a terminal quest whose scenario has a risk/);
    expect(errorsAfter(sc, (s) => s.replace("when: 'fails >= 3'", "when: 'fails >= \"3\"'"))).toMatch(/risk\.factors\[2\]\.when/);
    expect(errorsAfter(sc, (s) => s.replace('text: risk.beeping', 'text: risk.nope'))).toMatch(/unknown locale key "risk.nope"/);
    expect(errorsAfter(sc, (s) => s.replace('id: beeping', 'id: hr'))).toMatch(/risk factor ids must be unique/);
    expect(errorsAfter(sc, (s) => s.replace('base: 20', 'base: 99'))).toMatch(/base must be <= 95/);
  });
  it('CTF squares: a terminal quest that starts at the board, with a flag in our format and an objective that asks for it', () => {
    const q = 'quests/ctf-radio/quest.yaml';
    const sc = 'quests/ctf-radio/scenario.yaml';
    expect(errorsAfter(q, (s) => s.replace('start: {map: hackerspace, object: ctf-board}', 'start: {map: hackerspace, object: npc-1}'))).toMatch(/"npc-1" in hackerspace is a spawn, expected ctf/);
    expect(errorsAfter(q, (s) => s.replace('category: encodings', 'category: crypto'))).toMatch(/must be equal to one of the allowed values/);
    expect(errorsAfter(sc, (s) => s.replace('flag: NINES{b4se_s1xty_f0ur}', 'flag: FLAG{b4se}'))).toMatch(/must match pattern/);
    expect(errorsAfter(sc, (s) => s.replace('done_when: flag_found', 'done_when: commands > 3'))).toMatch(/an objective asks flag_found/);
    expect(errorsAfter(q, (s) => s.replace(/ctf: \{category: encodings, points: 100\}\n/, ''))).toMatch(/ctf\.flag is for a CTF square/);
  });
  it('ssh logins: ssh_login() names an account a node has, and a node\'s motd is a quest locale key', () => {
    const f = 'quests/lighthouse/scenario.yaml';
    expect(errorsAfter(f, (s) => s.replace('done_when: ssh_login("stoker@floor1")', 'done_when: ssh_login("stoker@floor9")'))).toMatch(/name an ssh login as user@host/);
    expect(errorsAfter(f, (s) => s.replace('done_when: ssh_login("stoker@floor1")', 'done_when: ssh_login("root@floor1")'))).toMatch(/no such account on floor1/);
    expect(errorsAfter(f, (s) => s.replace('on_host == "floor2"', 'on_host == "flor2"'))).toMatch(/on_host == "flor2": no such machine/);
    expect(errorsAfter(f, (s) => s.replace('motd: floor3.motd', 'motd: floor3.banner'))).toMatch(/floor3\.banner/);
    expect(errorsAfter(f, (s) => s.replace('  floor6:\n', '  floor0:\n'))).toMatch(/node "floor0" has the name of the machine itself/);
  });
  it('karma: procedures are a job\'s, and a contractor still has work to do', () => {
    const sc = 'quests/bakery-hotfix/scenario.yaml';
    expect(errorsAfter(sc, (s) => s.replace("{id: shop, text: obj.shop, done_when", "{id: shop, text: obj.shop, procedure: true, done_when"))).toMatch(/at least one objective must not be a procedure/);
    expect(errorsAfter('quests/repair-cafe/scenario.yaml', (s) => s.replace('{id: logbook, text: obj.logbook, done_when', '{id: logbook, text: obj.logbook, procedure: true, done_when'))).toMatch(/procedure objectives are a job's \(a contractor skips them\); this quest is a service/);
    expect(errorsAfter('quests/disk-full/quest.yaml', (s) => s.replace('paths: [sre, systems, devops]', 'paths: [sre, hacker]'))).toMatch(/must be equal to one of the allowed values/);
  });
  it('the ops bot: its config is a file and its inbox a folder of the machine, and its facts need it', () => {
    const f = 'quests/ops-bot/scenario.yaml';
    expect(errorsAfter(f, (s) => s.replace('opsbot: {config: /etc/opsbot/config', 'opsbot: {config: /etc/opsbot/conf'))).toMatch(/opsbot.config "\/etc\/opsbot\/conf" is not a file of this machine/);
    expect(errorsAfter(f, (s) => s.replace('inbox: /srv/tickets}', 'inbox: /srv/tix}'))).toMatch(/opsbot.inbox "\/srv\/tix" is not a folder of this machine/);
    expect(errorsAfter(f, (s) => s.replace('opsbot: {config: /etc/opsbot/config, inbox: /srv/tickets}\n', ''))).toMatch(/this scenario has no opsbot/);
  });
  it('playtest fields: checks, sessions, carried flags and dialogue choices are validated', () => {
    const v = 'quests/vending-prices/scenario.yaml';
    const b = 'quests/bank-pentest/scenario.yaml';
    // a check must not pass on the template it ships, and its keys must exist
    expect(errorsAfter(b, (s) => s.replace('accept: [high, critical]', 'accept: [high, critical, nope]'))).toMatch(/must be equal to pattern|every accepted value must be on the scale/);
    expect(errorsAfter(b, (s) => s.replace('missing: check.where_path', 'missing: check.nope'))).toMatch(/unknown locale key "check.nope"/);
    expect(errorsAfter(b, (s) => s.replace('Severity: ?', 'Severity: high').replace('Where: ?', 'Where: autoindex on /exports/'))).toMatch(/check passes on the file as shipped/);
    expect(errorsAfter(b, (s) => s.replace('    check:\n      file: /home/pentest/engagement/finding-01.txt\n      choice:', '    check:\n      file: /home/pentest/engagement/finding-01.txt\n      nope:'))).toMatch(/additional properties|must have required property/);
    // sessions and carried flags
    expect(errorsAfter(v, (s) => s.replace(`when: 'session_active("card") && !flag`, `when: 'session_active("kard") && !flag`))).toMatch(/no such session in this scenario/);
    expect(errorsAfter(v, (s) => s.replace('{flag: borrowed-card, caught_fine: 150, taken_flag: card-taken}', '{flag: stolen-car, caught_fine: 150}'))).toMatch(/cover.flag "borrowed-card" must be listed under carry|nothing sets the progress flag "stolen-car"/);
    expect(errorsAfter(v, (s) => s.replace('id: before, user: guest, tty: pts/0', 'id: card, user: guest, tty: pts/1'))).toMatch(/session ids must be unique/);
    // a dialogue choice's keys must exist
    expect(errorsAfter('npcs/ans/npc.yaml', (s) => s.replace('text: choice.leave', 'text: choice.nope'))).toMatch(/unknown locale key "choice.nope"/);
  });
  it('requirements may not form a cycle', () => {
    copy();
    edit('quests/disk-full/quest.yaml', (s) => s.replace('requires: []', 'requires: [service-down]'));
    edit('quests/service-down/quest.yaml', (s) => s.replace('requires: []', 'requires: [disk-full]'));
    expect(loadContent(dir, SCHEMA_DIR, { root: ROOT }).errors.join('\n')).toMatch(/quest requirements form a cycle/);
    expect(errorsAfter('roadmap.yaml', (s) => s.replace('title: node.linux.disk, requires: []', 'title: node.linux.disk, requires: [linux-services]'))).toMatch(/roadmap node requirements form a cycle/);
  });
  it('control characters, symlinks, stray images and stray files in maps/ are refused', () => {
    expect(errorsAfter('quests/disk-full/locales/en.yaml', (s) => s.replace('title: "Disk full"', 'title: "Disk \\e]8;;https://x.test\\e\\\\full"'))).toMatch(/control characters/);
    copy();
    symlinkSync('/etc/passwd', join(dir, 'quests', 'disk-full', 'link.yaml'));
    writeFileSync(join(dir, 'quests', 'disk-full', 'stray.png'), Buffer.alloc(24));
    writeFileSync(join(dir, 'maps', 'village.tmx'), '<map/>');
    writeFileSync(join(dir, 'maps', 'junior-village.json'), 'not json');
    const errs = loadContent(dir, SCHEMA_DIR, { root: ROOT }).errors.join('\n');
    expect(errs).toMatch(/symbolic links are not allowed/);
    expect(errs).toMatch(/no npc.yaml declares this image/);
    expect(errs).toMatch(/maps\/village.tmx: unexpected file/);
    expect(errs).toMatch(/maps\/junior-village.json: JSON:/);
  });
  it('the IP denylist covers every string and path, not just locale text', () => {
    expect(errorsAfter('quests/disk-full/scenario.yaml', (s) => s.replace('description: PostgreSQL RDBMS', 'description: Pokemon RDBMS'))).toMatch(/IP rule/);
  });
  it('machines must make sense', () => {
    expect(errorsAfter('quests/disk-full/scenario.yaml', (s) => s.replace('dirs: [/tmp, /var/tmp, /var/cache/nginx]', 'dirs: [/tmp, /var/tmp, /var/cache/nginx, /home/dev/NOTES.txt/inner]'))).toMatch(/lies below the file/);
  });
  it('battles: a quest folder has a scenario or a battle, never both', () => {
    copy();
    cpSync(join(dir, 'quests', 'disk-full', 'scenario.yaml'), join(dir, 'quests', 'night-pager', 'scenario.yaml'));
    expect(loadContent(dir, SCHEMA_DIR, { root: ROOT }).errors.join('\n')).toMatch(/not both/);
  });
  it('battles: shape, locale keys and explanations are checked', () => {
    const f = 'quests/rate-limiter-interview/battle.yaml';
    expect(errorsAfter(f, (s) => s.replace('type: clarify', 'type: quiz'))).toMatch(/battle.yaml: .*rounds\/0/);
    expect(errorsAfter(f, (s) => s.replace('why: clarify.key.why}', '}'))).toMatch(/must have required property 'why'/);
    expect(errorsAfter(f, (s) => s.replace('why: clarify.key.why', 'why: clarify.key.wy'))).toMatch(/unknown locale key "clarify.key.wy"/);
    expect(errorsAfter('quests/rate-limiter-interview/locales/nl.yaml', (s) => s.replace(/^outage\.retry\.why: .*$/m, ''))).toMatch(/missing key "outage.retry.why"/);
    expect(errorsAfter(f, (s) => s.replace('    pick: 2\n', '    pick: 2\n    script: "alert(1)"\n'))).toMatch(/additional properties/);
  });
  it('battles: grades, ranges and orders must make sense', () => {
    const f = 'quests/rate-limiter-interview/battle.yaml';
    expect(errorsAfter(f, (s) => s.replace('{id: bucket, grade: best', '{id: bucket, grade: fair'))).toMatch(/round "algorithm": needs an option graded best/);
    expect(errorsAfter(f, (s) => s.replace('value: 1736', 'value: 580'))).toMatch(/value 580 is not in the range graded best/);
    expect(errorsAfter(f, (s) => s.replace('min: 1000, max: 10000', 'min: 1200, max: 10000'))).toMatch(/must end where "thousands" starts/);
    expect(errorsAfter('quests/night-pager/battle.yaml', (s) => s.replace('why: steps.declare.why, rank: 1}', 'why: steps.declare.why, rank: 3}'))).toMatch(/ranks must not go down/);
  });
  it('battles as fights: opponent, attack lines, moves and crit marks are checked', () => {
    const f = 'quests/night-pager/battle.yaml';
    // every fight word is a locale key in both languages
    expect(errorsAfter(f, (s) => s.replace('attack: first.attack', 'attack: first.atack'))).toMatch(/unknown locale key "first.atack"/);
    expect(errorsAfter('quests/night-pager/locales/nl.yaml', (s) => s.replace(/^opponent\.meter: .*$/m, ''))).toMatch(/missing key "opponent.meter"/);
    expect(errorsAfter(f, (s) => s.replace('opponent: {name: opponent.name,', 'opponent: {name: opponent.name, look: dragon,'))).toMatch(/additional properties/);
    // moves come from a fixed list, and a round labels every card or none
    expect(errorsAfter(f, (s) => s.replace('move: diagnose', 'move: tackle'))).toMatch(/must be equal to one of the allowed values/);
    expect(errorsAfter(f, (s) => s.replace('{id: ack, grade: best,', '{id: ack, move: escalate, grade: best,'))).toMatch(/round "first": give every card a move or none \(1 of 4/);
    expect(errorsAfter(f, (s) => s.replace('{id: ack, grade: best, text: first.ack.text, why: first.ack.why}', '{id: ack, move: escalate, grade: best, text: first.ack.text, why: first.ack.why}').replace(/\{id: (code|restart|wait), grade: weak,/g, '{id: $1, move: diagnose, grade: weak,'))).toMatch(/round "first": only the best answer is labelled "escalate"/);
    // an incident names the system it fights
    expect(errorsAfter(f, (s) => s.replace('opponent: {name: opponent.name, ', 'opponent: {'))).toMatch(/an incident names its opponent/);
    // only a best option can be a critical hit
    expect(errorsAfter(f, (s) => s.replace('{id: fine, grade: weak, text: blame.fine.text, why: blame.fine.why}', '{id: fine, grade: weak, text: blame.fine.text, why: blame.fine.why, crit: true}'))).toMatch(/option "fine" is marked crit but graded weak/);
    // the fight's own lines pass the same IP check as everything else
    expect(errorsAfter('quests/night-pager/locales/en.yaml', (s) => s.replace('PAGE: checkout-api is on fire.', 'A wild checkout-api appeared!'))).toMatch(/IP rule/);
    expect(errorsAfter('quests/friday-scope/locales/en.yaml', (s) => s.replace(/^opponent\.encounter: .*$/m, 'opponent.encounter: "A wild PRODUCT MANAGER blocks your path."'))).toMatch(/IP rule/);
    expect(errorsAfter('quests/friday-scope/locales/nl.yaml', (s) => s.replace(/^opponent\.encounter: .*$/m, 'opponent.encounter: "Een wilde PRODUCTMANAGER verspert je de weg."'))).toMatch(/IP rule/);
  });
  it('battles as fights: a battle without any fight fields still loads', () => {
    // (an incident must name its system; any other kind may leave out every fight field)
    const strip = (s: string) => s.replace(/^opponent: .*\n/m, '').replace(/^    (attack|move|crit): .*\n/gm, '').replace(/, crit: true\}/g, '}');
    expect(errorsAfter('quests/friday-scope/battle.yaml', strip)).toMatch(/unused key "opponent.encounter"/);
    copy();
    edit('quests/friday-scope/battle.yaml', strip);
    for (const l of ['en', 'nl']) edit(`quests/friday-scope/locales/${l}.yaml`, (s) => s.replace(/^(opponent\.[a-z]+|[a-z]+\.attack): .*\n/gm, ''));
    expect(loadContent(dir, SCHEMA_DIR, { root: ROOT }).errors).toEqual([]);
  });
  it('battles: a perfect play must win and the worst play must lose', () => {
    // a perfect play keeps Confidence full, so it always wins since the pass mark (src/core/pass.ts);
    // mistakes that cost almost nothing let the worst play pass too
    expect(errorsAfter('quests/friday-scope/battle.yaml', (s) => s.replaceAll('    stakes: 20', '    stakes: 20\n    cost: 2'))).toMatch(/the worst play ends won/);
  });
  it('battles: at most 6 rounds unless an exam or a boss; the rest wait as practice (Mark, 30 Nov 2026, #58)', () => {
    // url-shortener keeps two of its eight rounds as practice; without the marks it is too long
    expect(errorsAfter('quests/url-shortener/battle.yaml', (s) => s.replaceAll('    extra: true\n', ''))).toMatch(/8 rounds; a street, NPC or quest battle has at most 6/);
    // the café's boss may run longer, but only while it is a boss
    expect(errorsAfter('quests/cert-off/battle.yaml', (s) => s.replace('boss: true\n', ''))).toMatch(/7 rounds; a street, NPC or quest battle has at most 6/);
    // and only a local boss (a quest that grants a title) may be a boss
    expect(errorsAfter('quests/url-shortener/battle.yaml', (s) => s.replace('kind: design', 'kind: design\nboss: true'))).toMatch(/boss: true is for a local boss/);
    // an exam may run longer too
    expect(errorsAfter('quests/url-shortener/battle.yaml', (s) => s.replaceAll('    extra: true\n', '').replace('kind: design', 'kind: exam'))).not.toMatch(/at most 6/);
    // the first fight still needs a few rounds
    expect(errorsAfter('quests/tabs-vs-spaces/battle.yaml', (s) => s.replace(/^(    stakes: \d+)$/gm, '$1\n    extra: true'))).toMatch(/only 0 rounds are not extra/);
    // an extra round is checked like any other
    expect(errorsAfter('quests/url-shortener/battle.yaml', (s) => s.replace('{id: aside, grade: best', '{id: aside, grade: weak'))).toMatch(/round "cache": needs an option graded best/);
  });
  it('battles: triggers and hints refer to things that exist', () => {
    expect(errorsAfter('quests/rate-limiter-interview/battle.yaml', (s) => s.replace('town: medior', 'town: atlantis'))).toMatch(/unknown town "atlantis"/);
    expect(errorsAfter('quests/rate-limiter-interview/battle.yaml', (s) => s.replace('town: medior', 'town: senior'))).toMatch(/must be a quest of the stage before it/);
    expect(errorsAfter('quests/night-pager/battle.yaml', (s) => s.replace('quest(\"service-down\")', 'quest(\"servce-down\")'))).toMatch(/no such quest/);
    expect(errorsAfter('quests/night-pager/battle.yaml', (s) => s.replace('round: budget', 'round: budgett'))).toMatch(/no round "budgett"/);
    expect(errorsAfter('quests/night-pager/battle.yaml', (s) => s.replace("when: 'confidence <= 40'", "when: 'fails >= 2'"))).toMatch(/unknown name "fails"/);
  });
  it('the franchise battle catchphrase and battle words are refused, in both languages', () => {
    const en = 'quests/night-pager/locales/en.yaml';
    const nl = 'quests/night-pager/locales/nl.yaml';
    expect(errorsAfter(en, (s) => s.replace('PAGER 03:07', 'A wild production incident appeared! 03:07'))).toMatch(/IP rule/);
    expect(errorsAfter(nl, (s) => s.replace('PAGER 03:07', 'Een wild productie-incident verschijnt! 03:07'))).toMatch(/IP rule/);
    expect(errorsAfter(en, (s) => s.replace('Textbook.', "It's super effective!"))).toMatch(/IP rule/);
    expect(errorsAfter(en, (s) => s.replace('Textbook.', 'The pager fainted.'))).toMatch(/IP rule/);
    expect(errorsAfter(en, (s) => s.replace('Textbook.', 'FIGHT  BAG  RUN'))).toMatch(/IP rule/);
  });
  it('release flag wildEncounters: the flagged file is accepted only while the flag is on', () => {
    // as committed: on (Mark, 30 Nov 2026, #46)
    expect(wildEncountersFlag()).toBe(true);
    copy();
    expect(loadContent(dir, SCHEMA_DIR, { root: ROOT, wildEncounters: true }).errors).toEqual([]);
    const off = loadContent(dir, SCHEMA_DIR, { root: ROOT, wildEncounters: false });
    expect(off.errors.join('\n')).toMatch(/wild-encounters\.yaml: the release flag wildEncounters is off/);
    expect(off.bundle).toBeNull();
    // off, with the file deleted: everything as before, no flagged lines in the bundle
    rmSync(join(dir, WILD_FILE));
    const dropped = loadContent(dir, SCHEMA_DIR, { root: ROOT, wildEncounters: false });
    expect(dropped.errors).toEqual([]);
    expect(dropped.bundle!.wild).toEqual([]);
    expect(Object.keys(dropped.bundle!.locales.en).filter((k) => k.startsWith('wild.'))).toEqual([]);
  });
  // release flags (src/core/flags.ts; the observatory, docs/plans/grafana-observatory.md): content
  // marked with a flag is in a build only while the flag is on, and leaves no trace while it is off
  const OFF = releaseFlags([]);
  const ON = releaseFlags(['observatory']);
  const load = (release: Record<string, boolean>) => loadContent(dir, SCHEMA_DIR, { root: ROOT, release });
  it('release flags: a flagged NPC folder (and its sprite) is in the bundle only while the flag is on', () => {
    copy();
    edit('npcs/evi/npc.yaml', (s) => s.replace('id: evi\n', 'id: evi\nrelease: observatory\n'));
    const off = load(OFF);
    expect(off.errors).toEqual([]);
    expect(off.bundle!.npcs.some((n) => n.id === 'evi')).toBe(false);
    expect(off.sprites.some((x) => x.id === 'evi')).toBe(false);
    expect(Object.keys(off.bundle!.locales.en).filter((k) => k.startsWith('npc.evi.'))).toEqual([]);
    const on = load(ON);
    expect(on.errors).toEqual([]);
    expect(on.bundle!.npcs.find((n) => n.id === 'evi')?.release).toBe('observatory');
    expect(on.sprites.some((x) => x.id === 'evi')).toBe(true);
  });
  it('release flags: global strings in locales/release/<flag> ship only while it is on, and may not shadow a key', () => {
    copy();
    mkdirSync(join(dir, 'locales', 'release', 'observatory'), { recursive: true });
    appendFileSync(join(dir, 'locales', 'release', 'observatory', 'en.yaml'), 'sign.flagged.text: "A flagged sign."\n');
    appendFileSync(join(dir, 'locales', 'release', 'observatory', 'nl.yaml'), 'sign.flagged.text: "Een bord achter een vlag."\n');
    const off = load(OFF);
    expect(off.errors).toEqual([]);
    expect(JSON.stringify(off.bundle)).not.toContain('sign.flagged');
    const on = load(ON);
    expect(on.errors).toEqual([]);
    expect(on.bundle!.locales.nl['sign.flagged.text']).toBe('Een bord achter een vlag.');
  });
  it('release flags: flagged global strings need both languages and may not shadow a key; off, they are not read', () => {
    copy();
    mkdirSync(join(dir, 'locales', 'release', 'observatory'), { recursive: true });
    appendFileSync(join(dir, 'locales', 'release', 'observatory', 'en.yaml'), 'sign.flagged.text: "A flagged sign."\n');
    appendFileSync(join(dir, 'locales', 'release', 'observatory', 'nl.yaml'), 'sign.other.text: "x"\n');
    expect(load(ON).errors.join('\n')).toMatch(/missing key "sign\.flagged\.text"/);
    appendFileSync(join(dir, 'locales', 'release', 'observatory', 'en.yaml'), 'ui.menu.title: "x"\n');
    appendFileSync(join(dir, 'locales', 'release', 'observatory', 'nl.yaml'), 'ui.menu.title: "x"\n');
    expect(load(ON).errors.join('\n')).toMatch(/"ui\.menu\.title" is also a key of content\/locales\/en\.yaml/);
    // off, a broken flagged folder is not read at all
    expect(load(OFF).errors).toEqual([]);
  });
  it('release flags: a flagged door is a shut barrier while the flag is off, and a door with its barrier for the world to lift while it is on', () => {
    copy();
    // the road to Senior Metropolis's first barrier, as if it guarded a flagged map
    edit('maps/medior-city.json', (s) => s.replace(/("name": "road-to-metropolis-1",[\s\S]*?"properties": \[)/, '$1\n        {"name": "release", "type": "string", "value": "observatory"},'));
    const at = (b: ReturnType<typeof load>['bundle'], layer: string) => {
      const m = b!.maps.find((x) => x.id === 'medior-city')!.map;
      const l = m.layers.find((x) => x.name === layer) as { data: number[] };
      return l.data[14 * m.width + 43];
    };
    const off = load(OFF);
    expect(off.errors).toEqual([]);
    const offMap = off.bundle!.maps.find((x) => x.id === 'medior-city')!.map;
    expect(JSON.stringify(offMap)).not.toContain('road-to-metropolis-1');
    expect(at(off.bundle, 'collision')).not.toBe(0);
    const on = load(ON);
    expect(on.errors).toEqual([]);
    const onMap = JSON.stringify(on.bundle!.maps.find((x) => x.id === 'medior-city')!.map);
    expect(onMap).toContain('road-to-metropolis-1');
    // the door keeps its release and its barrier: the world lifts it (src/world/grid.ts closedGates),
    // unless a preview's password keeps it shut (src/core/previewgate.ts)
    expect(onMap).toContain('"release"');
    expect(at(on.bundle, 'props')).not.toBe(0);
  });
  it('release flags: a flagged quest folder ships only while its flag is on; its giver carries no flag of its own', () => {
    copy();
    edit('quests/collab-editor-interview/quest.yaml', (s) => s.replace('id: collab-editor-interview\n', 'id: collab-editor-interview\nrelease: observatory\n'));
    const off = load(OFF);
    expect(off.errors).toEqual([]);
    expect(off.bundle!.quests.some((q) => q.id === 'collab-editor-interview')).toBe(false);
    expect(Object.keys(off.bundle!.locales.en).filter((k) => k.startsWith('quest.collab-editor-interview.'))).toEqual([]);
    expect(load(ON).bundle!.quests.some((q) => q.id === 'collab-editor-interview')).toBe(true);
    // the folder is flagged by quest.yaml only
    edit('quests/collab-editor-interview/npc.yaml', (s) => s.replace(/^id: /m, 'release: observatory\nid: '));
    expect(load(ON).errors.join('\n')).toMatch(/a quest folder's release is in its quest\.yaml/);
  });
  it('release flags: a flagged map is left out while its flag is off, and a door into it fails closed', () => {
    copy();
    edit('maps/library.json', (s) => s.replace('{\n "compressionlevel": -1,', '{\n "compressionlevel": -1,\n "properties": [{"name": "release", "type": "string", "value": "observatory"}],'));
    // the village's door into it has no release of its own: an error, never a door into nothing
    expect(load(OFF).errors.join('\n')).toMatch(/door "library-door" leads to unknown map "library"/);
    const on = load(ON);
    expect(on.errors).toEqual([]);
    expect(on.bundle!.maps.find((m) => m.id === 'library')!.map.properties).toBeUndefined();
  });
  it('release flags: an unknown flag is refused, and release is for doors, spawn points, terminals and shops only among map objects', () => {
    expect(errorsAfter('npcs/evi/npc.yaml', (s) => s.replace('id: evi\n', 'id: evi\nrelease: observatorium\n'))).toMatch(/release: "observatorium" is not a release flag of src\/core\/flags\.json/);
    expect(errorsAfter('maps/junior-village.json', (s) => s.replace(/("name": "stand-mirror",[\s\S]*?"type": "wardrobe")/, '$1, "properties": [{"name": "release", "type": "string", "value": "observatory"}]'))).toMatch(/object "stand-mirror": release is for a door \(the way to a flagged map\), a spawn point, a terminal or a shop, not a wardrobe/);
  });
  it('release flags: barrier none is for a release door, and is none or nothing', () => {
    // Loopback Lane's way out of the village (release newGameIntro, barrier none)
    expect(errorsAfter('maps/junior-village.json', (s) => s.replace(/"value": "none"/, '"value": "tape"'))).toMatch(/door "loopback-lane-1": barrier is "none" or left out/);
    expect(errorsAfter('maps/junior-village.json', (s) => s.replace(/("name": "library-door",[\s\S]*?"properties": \[)/, '$1\n        {"name": "barrier", "type": "string", "value": "none"},'))).toMatch(/door "library-door": barrier is for a release door/);
  });
  it('release flag wildEncounters: the flag excuses the phrase, in that file only', () => {
    // the same phrase anywhere else is still refused, flag on or not
    copy();
    edit('quests/friday-scope/locales/en.yaml', (s) => s.replace(/^opponent\.encounter: .*$/m, 'opponent.encounter: "A wild product manager appeared!"'));
    expect(loadContent(dir, SCHEMA_DIR, { root: ROOT, wildEncounters: true }).errors.join('\n')).toMatch(/friday-scope\/locales\/en\.yaml.*IP rule/);
    // the flagged lines are still held to the rest of the denylist
    expect(errorsAfter(WILD_FILE, (s) => s.replace('A wild CFO appeared!', 'A wild Pikachu appeared!'))).toMatch(/dr-budget\.en uses a name or phrase/);
    expect(errorsAfter(WILD_FILE, (s) => s.replace('Ten minutes, no agenda.', "It's super effective!"))).toMatch(/dr-budget\.en uses a name or phrase/);
    // a battle that exists, both languages
    expect(errorsAfter(WILD_FILE, (s) => s + 'disk-full:\n  en: "A wild disk appeared!"\n  nl: "Een wilde schijf verschijnt!"\n')).toMatch(/"disk-full" is not a quest with a battle/);
    expect(errorsAfter(WILD_FILE, (s) => s.replace(/^  nl: "Een wilde CFO.*\n/m, ''))).toMatch(/must have required property 'nl'/);
    expect(DENYLIST_BUT_WILD.test('A wild CFO appeared!')).toBe(false);
    expect(DENYLIST.test('A wild CFO appeared!')).toBe(true);
  });
  it('the denylist sees through dots, word order, invisible and look-alike characters', () => {
    for (const text of [
      'A wild ... appeared!',
      'A wild Mr. Mime appeared!',
      'Er verschijnt een wilde bug!',
      'A w\u200Bild outage appeared!',
      'A w\u0456ld outage appeared!',
      'Poke\u0301mon',
    ]) {
      expect(DENYLIST.test(text), text).toBe(true);
    }
  });
  it('badges stay earned at a desk (AGENTS.md rule 1, Mark 30 Nov 2026): no badge case, gym badge or town leader\'s badge', () => {
    for (const text of ['Open your badge case.', 'De badgekoffer is vol.', 'Eight gym badges!', 'Beat the town leader for his badge', 'Badges from town leaders']) expect(DENYLIST.test(text), text).toBe(true);
    for (const text of ['Badge earned: Shell Scout', 'Your badges are in the menu, under Badges.', 'Badge in at the lifts.']) expect(DENYLIST.test(text), text).toBe(false);
  });
  it('the denylist leaves ordinary engineering prose alone', () => {
    for (const text of ['Retrying blindly is not very effective.', 'Dat is niet erg effectief.', 'A super effective cache.', 'Run the job, then check the bag of tasks.']) {
      expect(DENYLIST.test(text), text).toBe(false);
    }
  });
  it('sprites must be PNGs of the right size', () => {
    copy();
    writeFileSync(join(dir, 'quests', 'disk-full', 'femke.png'), 'not a png');
    expect(loadContent(dir, SCHEMA_DIR, { root: ROOT }).errors.join('\n')).toMatch(/not a PNG/);
    const png = Buffer.alloc(24);
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(png);
    png.writeUInt32BE(16, 16);
    png.writeUInt32BE(16, 20);
    writeFileSync(join(dir, 'quests', 'disk-full', 'femke.png'), png);
    expect(loadContent(dir, SCHEMA_DIR, { root: ROOT }).errors.join('\n')).toMatch(/must be 48x64/);
  });
});

describe('the validator checks maps', () => {
  let dir = '';
  type Json = Record<string, any>;
  const copy = () => {
    dir = temp('nines-maps-');
    cpSync(CONTENT_DIR, dir, { recursive: true });
    return dir;
  };
  const editMap = (id: string, fn: (m: Json) => void) => {
    const p = join(dir, 'maps', `${id}.json`);
    const m = JSON.parse(readFileSync(p, 'utf8')) as Json;
    fn(m);
    writeFileSync(p, JSON.stringify(m));
  };
  const layer = (m: Json, name: string): Json => (m.layers as Json[]).find((l) => l.name === name)!;
  const obj = (m: Json, name: string): Json => (layer(m, 'objects').objects as Json[]).find((o) => o.name === name)!;
  const errorsAfterMap = (id: string, fn: (m: Json) => void, root = ROOT) => {
    copy();
    editMap(id, fn);
    return loadContent(dir, SCHEMA_DIR, { root }).errors.join('\n');
  };
  afterEach(() => {
    if (dir) rmSync(dir, { recursive: true, force: true });
  });

  it('schema: Tiled options we do not read are refused', () => {
    expect(errorsAfterMap('server-room', (m) => (layer(m, 'ground').encoding = 'base64'))).toMatch(/additional properties/);
    expect(errorsAfterMap('server-room', (m) => (m.tilesets[0].source = 'urban.tsx'))).toMatch(/additional properties/);
    expect(errorsAfterMap('server-room', (m) => (m.infinite = true))).toMatch(/infinite must be equal to constant/);
    expect(errorsAfterMap('server-room', (m) => (obj(m, 'exit').type = 'teleporter'))).toMatch(/must be equal to one of the allowed values/);
  });
  it('tile layers have the map\'s size and use known tiles', () => {
    expect(errorsAfterMap('server-room', (m) => layer(m, 'detail').data.pop())).toMatch(/layer "detail" has 149 tiles, the map needs 150/);
    expect(errorsAfterMap('server-room', (m) => (layer(m, 'detail').data[20] = 99999))).toMatch(/tile id 99999 at \(5,1\) is in no tileset/);
    expect(errorsAfterMap('server-room', (m) => (m.layers = (m.layers as Json[]).filter((l) => l.name !== 'collision')))).toMatch(/needs a layer "collision"/);
    expect(errorsAfterMap('server-room', (m) => (layer(m, 'collision').visible = true))).toMatch(/collision layer must be hidden/);
  });
  it('the collision layer holds only colliding tiles', () => {
    expect(errorsAfterMap('server-room', (m) => (layer(m, 'collision').data[16] = 1))).toMatch(/collision layer: the tile at \(1,1\) has no property collides/);
  });
  it('tileset images are PNGs inside the repository, the right size, listed in ASSETS.md', () => {
    expect(errorsAfterMap('server-room', (m) => (m.tilesets[0].image = '../../../etc/tiles.png'))).toMatch(/lies outside the repository/);
    expect(errorsAfterMap('server-room', (m) => (m.tilesets[3].image = '../quests/disk-full/femke.png'))).toMatch(/live outside content/);
    expect(errorsAfterMap('server-room', (m) => (m.tilesets[3].image = '../../assets/tiles/missing.png'))).toMatch(/not found/);
    expect(errorsAfterMap('server-room', (m) => ((m.tilesets[3].imagewidth = 144), (m.tilesets[3].columns = 9), (m.tilesets[3].tilecount = 45)))).toMatch(/is 128x80, the map says 144x80/);
    expect(errorsAfterMap('server-room', (m) => (m.tilesets[3].tilecount = 17))).toMatch(/has 8 columns and 40 tiles/);
    const fakeRoot = mkdtempSync(join(tmpdir(), 'nines-root-'));
    try {
      cpSync(join(ROOT, 'assets'), join(fakeRoot, 'assets'), { recursive: true });
      writeFileSync(join(fakeRoot, 'ASSETS.md'), '| File | Source | Author | Licence | Notes |\n');
      expect(errorsAfterMap('server-room', () => undefined, fakeRoot)).toMatch(/nines-tiles.png has no row with a source and a licence in ASSETS.md/);
      writeFileSync(join(fakeRoot, 'ASSETS.md'), readFileSync(join(ROOT, 'ASSETS.md'), 'utf8').replace('| Nines team | CC0 1.0 | server racks', '| Nines team | CC BY 4.0 | server racks'));
      expect(errorsAfterMap('server-room', () => undefined, fakeRoot)).toMatch(/nines-tiles.png is licensed "CC BY 4.0" in ASSETS.md; tiles must be CC0/);
    } finally {
      rmSync(fakeRoot, { recursive: true, force: true });
    }
  });
  it('objects: names unique, properties per type, spawns and doors on open ground', () => {
    expect(errorsAfterMap('server-room', (m) => (obj(m, 'rack-app-01').name = 'rack-web-01'))).toMatch(/object name "rack-web-01" is used twice/);
    expect(errorsAfterMap('server-room', (m) => (obj(m, 'rack-web-01').properties = [{ name: 'facing', type: 'string', value: 'up' }]))).toMatch(/may not have the property "facing"/);
    expect(errorsAfterMap('server-room', (m) => (obj(m, 'entrance').properties = [{ name: 'facing', type: 'string', value: 'north' }]))).toMatch(/facing must be up, down, left or right/);
    expect(errorsAfterMap('server-room', (m) => ((obj(m, 'entrance').x = 72), (obj(m, 'entrance').y = 56)))).toMatch(/spawn "entrance" stands on a collision tile/);
    expect(errorsAfterMap('server-room', (m) => (obj(m, 'exit').properties = [{ name: 'to_map', type: 'string', value: 'junior-village' }]))).toMatch(/door "exit" needs the properties to_map and to_point/);
  });
  it('doors lead to a spawn point in a map that exists', () => {
    // a map that does not exist is no place to walk to
    expect(errorsAfterMap('server-room', (m) => (obj(m, 'exit').properties[0].value = 'far-city'))).toMatch(/leads to unknown map "far-city"/);
    // a gate door names a town of the roadmap
    expect(errorsAfterMap('junior-village', (m) => (obj(m, 'road-to-medior-1').properties[2].value = 'mediorr'))).toMatch(/door "road-to-medior-1": town "mediorr" is not a town in roadmap.yaml/);
    expect(errorsAfterMap('server-room', (m) => (obj(m, 'rack-web-01').properties = [{ name: 'town', type: 'string', value: 'medior' }]))).toMatch(/may not have the property "town"/);
    // a door into Medior City without town: medior would walk around the gate
    expect(errorsAfterMap('junior-village', (m) => (obj(m, 'road-to-medior-1').properties = obj(m, 'road-to-medior-1').properties.slice(0, 2)))).toMatch(
      /medior-city can be reached without winning the gate to medior/,
    );
    expect(errorsAfterMap('server-room', (m) => (obj(m, 'exit').properties[1].value = 'nowhere'))).toMatch(/leads to "nowhere", which is no spawn point/);
  });
  it('npc spawn slots and quest starts exist in the map, with the right type', () => {
    copy();
    writeFileSync(join(dir, 'quests', 'disk-full', 'npc.yaml'), readFileSync(join(dir, 'quests', 'disk-full', 'npc.yaml'), 'utf8').replace('slot: npc-1', 'slot: npc-99'));
    expect(loadContent(dir, SCHEMA_DIR, { root: ROOT }).errors.join('\n')).toMatch(/spawn: map junior-village has no object "npc-99"/);
    writeFileSync(join(dir, 'quests', 'disk-full', 'npc.yaml'), readFileSync(join(dir, 'quests', 'disk-full', 'npc.yaml'), 'utf8').replace('slot: npc-99', 'slot: player-start'));
    expect(loadContent(dir, SCHEMA_DIR, { root: ROOT }).errors.join('\n')).toMatch(/spawn.slot "player-start" must be npc-<n>, cameo-<n> or gate-<town>/);
    expect(errorsAfterMap('server-room', (m) => Object.assign(obj(m, 'rack-web-01'), { type: 'battle', properties: undefined }))).toMatch(/start: "rack-web-01" in server-room is a battle, expected terminal/);
    expect(errorsAfterMap('server-room', (m) => (obj(m, 'rack-web-01').name = 'rack-db-01'))).toMatch(/map server-room has no object "rack-web-01"/);
  });
  it('a town\'s map that does not exist yet is planned: content may name it, any other unknown map is refused', () => {
    const errorsAfterFiles = (edits: Record<string, (s: string) => string>) => {
      copy();
      for (const [file, fn] of Object.entries(edits)) writeFileSync(join(dir, file), fn(readFileSync(join(dir, file), 'utf8')));
      return loadContent(dir, SCHEMA_DIR, { root: ROOT }).errors.join('\n');
    };
    // every shipped town has its map since Senior Metropolis; plan a fourth town for the test
    const plan = (s: string) => s.replace('  - {id: kraakwijk,', '  - {id: far, stage: senior, title: town.senior, map: far-city}\n  - {id: kraakwijk,');
    const toFar = (s: string) => s.replace('map: junior-village', 'map: far-city').replace('slot: npc-1', 'slot: npc-9');
    // roadmap.yaml plans far-city for a town, so an NPC may already stand there
    expect(errorsAfterFiles({ 'quests/disk-full/npc.yaml': toFar, 'roadmap.yaml': plan })).toBe('');
    expect(errorsAfterFiles({ 'quests/disk-full/npc.yaml': (s) => s.replace('map: junior-village', 'map: far-cty'), 'roadmap.yaml': plan })).toMatch(
      /npc.yaml: unknown map "far-cty" \(neither in content\/maps nor planned/,
    );
    expect(errorsAfterFiles({ 'quests/disk-full/npc.yaml': toFar })).toMatch(/disk-full\/npc.yaml: unknown map "far-city"/);
    // a planned map is no door target: a door needs a real spawn point
    copy();
    writeFileSync(join(dir, 'roadmap.yaml'), plan(readFileSync(join(dir, 'roadmap.yaml'), 'utf8')));
    const room = JSON.parse(readFileSync(join(dir, 'maps', 'server-room.json'), 'utf8'));
    obj(room, 'exit').properties[0].value = 'far-city';
    writeFileSync(join(dir, 'maps', 'server-room.json'), JSON.stringify(room));
    expect(loadContent(dir, SCHEMA_DIR, { root: ROOT }).errors.join('\n')).toMatch(/leads to unknown map "far-city"/);
  });
  it('every terminal starts a quest, and a gate battle has its gate', () => {
    expect(errorsAfterMap('server-room', (m) => (layer(m, 'objects').objects as Json[]).push({ name: 'rack-db-01', type: 'terminal', x: 88, y: 88, properties: [{ name: 'host', type: 'string', value: 'db-01' }] }))).toMatch(/terminal "rack-db-01" starts no quest/);
    expect(errorsAfterMap('junior-village', (m) => (obj(m, 'gate-medior').name = 'gate-medior-city'))).toMatch(/no map has the object "gate-medior"/);
  });
  it('a spare cameo-* terminal may wait for its guest; any other terminal starts exactly one quest', () => {
    // the server room keeps spare racks for terminal cameos: unclaimed, they are fine
    expect(errorsAfterMap('server-room', () => undefined)).toBe('');
    // the same rack under an ordinary name must start a quest
    expect(errorsAfterMap('server-room', (m) => (obj(m, 'cameo-rack-2').name = 'rack-db-01'))).toMatch(/terminal "rack-db-01" starts no quest/);
    // two quests on one machine: the second could never be opened
    copy();
    const q = join(dir, 'quests', 'service-down', 'quest.yaml');
    writeFileSync(q, readFileSync(q, 'utf8').replace('object: rack-app-01', 'object: rack-web-01'));
    expect(loadContent(dir, SCHEMA_DIR, { root: ROOT }).errors.join('\n')).toMatch(/terminal "rack-web-01" is the start of more than one quest \(disk-full, service-down\)/);
  });
  it('everything can be reached on foot', () => {
    // wall the rack row in: the tiles in front of rack-web-01 and its neighbours become solid
    const solid = (m: Json) => (m.tilesets as Json[]).find((t) => t.name === 'nines-tiles')!.firstgid as number;
    const err = errorsAfterMap('server-room', (m) => {
      for (let x = 1; x <= 13; x++) layer(m, 'collision').data[4 * 15 + x] = solid(m);
    });
    expect(err).toMatch(/terminal "rack-web-01" at \(4,3\) cannot be reached on foot/);
    expect(errorsAfterMap('junior-village', (m) => (obj(m, 'server-room-door').properties[0].value = 'junior-village'))).toMatch(/door "server-room-door" leads to "entrance", which is no spawn point|the player can never get here/);
  });
  // DESIGN.md, Signs and doors: every sign is readable, every building can be entered
  const tilesetGid = (m: Json, name: string) => (m.tilesets as Json[]).find((t) => t.name === name)!.firstgid as number;
  it('every sign tile lies under a sign object with a text in both languages', () => {
    // the rack plan's whiteboard without its sign object
    const drop = (name: string) => (m: Json) => {
      const l = layer(m, 'objects');
      l.objects = (l.objects as Json[]).filter((o) => o.name !== name);
    };
    expect(errorsAfterMap('server-room', drop('rack-plan'))).toMatch(/the sign tile at \(7,0\) on layer "detail" has no sign object: every sign must be readable/);
    // a new signpost on the street, without a sign
    expect(errorsAfterMap('junior-village', (m) => (layer(m, 'detail').data[15 * 40 + 25] = tilesetGid(m, 'kenney-tiny-town') + 83))).toMatch(/the sign tile at \(25,15\)/);
    // a name plate's text must exist in the locales
    expect(errorsAfterMap('medior-city', (m) => (obj(m, 'sign-bakery').properties[1].value = 'sign.bakery.txt'))).toMatch(/unknown locale key "sign.bakery.txt"/);
    // a sign needs something to say, sits on whole tiles, covers sign art and can be read on foot
    expect(errorsAfterMap('medior-city', (m) => (obj(m, 'bus-stop').properties = []))).toMatch(/sign "bus-stop" needs a text/);
    expect(errorsAfterMap('medior-city', (m) => (obj(m, 'bus-stop').x += 4))).toMatch(/sign "bus-stop" must be a rectangle on whole tiles/);
    expect(errorsAfterMap('medior-city', (m) => (obj(m, 'bus-stop').y += 16))).toMatch(/sign "bus-stop" covers no sign tile/);
    expect(
      errorsAfterMap('server-room', (m) => {
        for (const x of [6, 7, 8]) layer(m, 'collision').data[2 * 15 + x] = tilesetGid(m, 'nines-tiles');
      }),
    ).toMatch(/sign "rack-plan" at \(7,0\) cannot be read/);
  });
  it('every door tile has a door into a building, and that building\'s way out lands in front of it', () => {
    // the office's door without its door object: a decorative door is refused
    const drop = (name: string) => (m: Json) => {
      const l = layer(m, 'objects');
      l.objects = (l.objects as Json[]).filter((o) => o.name !== name);
    };
    expect(errorsAfterMap('junior-village', drop('office-door-2'))).toMatch(/the door tile at \(18,12\) on layer "detail" has no door object: every door leads into a building/);
    // the bakery's way out lands somewhere else in town
    expect(errorsAfterMap('byte-bakery', (m) => (obj(m, 'exit').properties[1].value = 'career-exit'))).toMatch(/door "bakery-door" leads into byte-bakery, but no door there leads back out in front of it/);
    // an exit mat inside is a door tile too
    expect(errorsAfterMap('village-office', drop('exit'))).toMatch(/the door tile at \(7,9\) on layer "ground" has no door object/);
    // a building has a name plate outside and something to look at inside
    expect(errorsAfterMap('medior-city', drop('sign-bakery'))).toMatch(/door "bakery-door" at \(37,10\) has no name plate on its building/);
    expect(
      errorsAfterMap('byte-bakery', (m) => {
        const l = layer(m, 'objects');
        l.objects = (l.objects as Json[]).filter((o) => o.name !== 'menu-board' && o.name !== 'npc-1');
        layer(m, 'detail').data[1 * 15 + 9] = 0;
      }),
    ).toMatch(/door "bakery-door" leads into byte-bakery, which has nothing to look at and nobody to talk to/);
  });
  it('racks and hosts: <site>-<row><n> racks, <role>-<nn> hosts, and the label agrees with the machine', () => {
    const prop = (o: Json, name: string) => (o.properties as Json[]).find((p) => p.name === name)!;
    expect(errorsAfterMap('server-room', (m) => (prop(obj(m, 'rack-jv-a1'), 'rack').value = 'A1'))).toMatch(/rack "A1" must be <site>-<row><n>/);
    expect(errorsAfterMap('server-room', (m) => (prop(obj(m, 'rack-jv-a1'), 'hosts').value = 'db-01, database'))).toMatch(/host "database" must be <role>-<nn>/);
    expect(errorsAfterMap('server-room', (m) => (prop(obj(m, 'rack-jv-a1'), 'rack').value = 'JV-A2'))).toMatch(/rack JV-A2 is also in server-room|the rack label A1 at \(2,2\) is not inside a rack sign for rack <site>-A1/);
    expect(errorsAfterMap('server-room', (m) => (prop(obj(m, 'rack-jv-a1'), 'hosts').value = 'web-01'))).toMatch(/host web-01 is in rack JV-A\d and in rack JV-A\d/);
    // the terminal's label and the machine it opens must agree: rack, terminal and scenario
    expect(errorsAfterMap('server-room', (m) => (prop(obj(m, 'rack-web-01'), 'host').value = 'web-09'))).toMatch(
      /terminal "rack-web-01" is host web-09, but rack JV-A3 lists web-01[\s\S]*terminal "rack-web-01" is labelled host web-09, but quest disk-full opens the machine web-01/,
    );
    expect(errorsAfterMap('server-room', (m) => (obj(m, 'rack-web-01').properties = []))).toMatch(/terminal "rack-web-01" needs the property host/);
    // a rack drawn without its sign has no label and no hosts
    const dropRack = (m: Json) => {
      const l = layer(m, 'objects');
      l.objects = (l.objects as Json[]).filter((o) => o.name !== 'rack-jv-b3');
      layer(m, 'props').data[5 * 15 + 4] = 0; // and its label
    };
    expect(errorsAfterMap('server-room', dropRack)).toMatch(/the server rack at \(4,5\) on layer "detail" has no rack sign/);
    copy();
    const sc = join(dir, 'quests', 'disk-full', 'scenario.yaml');
    writeFileSync(sc, readFileSync(sc, 'utf8').replace('host: web-01', 'host: web-07'));
    expect(loadContent(dir, SCHEMA_DIR, { root: ROOT }).errors.join('\n')).toMatch(/terminal "rack-web-01" is labelled host web-01, but quest disk-full opens the machine web-07/);
  });
  it('exactly one map has the player-start', () => {
    expect(errorsAfterMap('junior-village', (m) => (obj(m, 'player-start').name = 'player-begin'))).toMatch(/exactly one map needs a spawn point "player-start"/);
  });
  it('the IP denylist covers maps too', () => {
    expect(errorsAfterMap('server-room', (m) => (obj(m, 'rack-web-01').name = 'pikachu'))).toMatch(/IP rule/);
  });
});

// ---- drip, the swag shops, the café and the taxi (DESIGN.md, Drip, Swag shop, The meme café, Taxi)
describe('the validator checks drip, shops, the café and taxis', () => {
  let dir = '';
  type Json = Record<string, any>;
  const copy = () => {
    dir = temp('nines-drip-');
    cpSync(CONTENT_DIR, dir, { recursive: true });
  };
  const errorsAfter = (file: string, fn: (s: string) => string) => {
    copy();
    const p = join(dir, file);
    writeFileSync(p, fn(readFileSync(p, 'utf8')));
    return loadContent(dir, SCHEMA_DIR, { root: ROOT }).errors.join('\n');
  };
  const errorsAfterMap = (id: string, fn: (m: Json) => void) => {
    copy();
    const p = join(dir, 'maps', `${id}.json`);
    const m = JSON.parse(readFileSync(p, 'utf8')) as Json;
    fn(m);
    writeFileSync(p, JSON.stringify(m));
    return loadContent(dir, SCHEMA_DIR, { root: ROOT }).errors.join('\n');
  };
  const obj = (m: Json, name: string): Json => ((m.layers as Json[]).find((l) => l.name === 'objects')!.objects as Json[]).find((o) => o.name === name)!;
  afterEach(() => {
    if (dir) rmSync(dir, { recursive: true, force: true });
  });

  it('drip is cosmetic: a sold piece has no effects and is no free basic', () => {
    expect(errorsAfter('shop.yaml', (s) => s.replace('at: [swag], drip: true, effects: {}}\n  - {id: hackathon', 'at: [swag], drip: true, effects: {hint_boost: 1}}\n  - {id: hackathon'))).toMatch(/drip has no effects/);
    expect(errorsAfter('wardrobe.yaml', (s) => s.replace('description: drip.yaml_tee.desc}', 'description: drip.yaml_tee.desc, free: true}'))).toMatch(/"yaml-tee" is a free basic, it is not sold/);
  });
  it('a piece has a shape of its slot, and every piece can be had', () => {
    expect(errorsAfter('wardrobe.yaml', (s) => s.replace('shape: tee-heart, colours: {main: paper', 'shape: cap, colours: {main: paper'))).toMatch(/no shape "cap" for top/);
    expect(errorsAfter('wardrobe.yaml', (s) => s + '  - {id: lost-sock, slot: shoes, shape: socks, colours: {main: paper}, title: drip.logo_socks, description: drip.logo_socks.desc}\n')).toMatch(/"lost-sock" is neither free, sold .* nor a quest's reward.drip/);
  });
  it('everyone can dress from the start: a free basic per slot, and the default outfit is free', () => {
    expect(errorsAfter('wardrobe.yaml', (s) => s.replace(/free: true}\n(?=  - \{id: (headphones|glasses|cap-sky))/g, '}\n').replace('description: drip.cap_sky.desc, free: true}', 'description: drip.cap_sky.desc}'))).toMatch(/at least one free basic for accessory|default outfit wears "headphones-gold"/);
  });
  it('nothing may test what the player wears: has_item refuses a wardrobe piece', () => {
    expect(errorsAfter('npcs/cora/npc.yaml', (s) => s.replace(`quest("captive-portal") == "done"`, `has_item("yaml-tee")`))).toMatch(/has_item\("yaml-tee"\): a wardrobe piece is cosmetic/);
  });
  it('a quest gives a piece of its own, and shop counters name a shop that exists', () => {
    expect(errorsAfter('quests/captive-portal/quest.yaml', (s) => s.replace('drip: wifi-tee', 'drip: yaml-tee'))).toMatch(/reward.drip "yaml-tee" is also sold/);
    expect(errorsAfterMap('junior-village', (m) => (obj(m, 'swag-stand').properties[0].value = 'mall'))).toMatch(/no shop "mall" in shop.yaml/);
  });
  it('jukebox tracks are notes, not code', () => {
    expect(errorsAfter('cafe.yaml', (s) => s.replace('notes: "E4 G4 A4', 'notes: "E4 H4 A4'))).toMatch(/notes must match pattern|is not a note/);
  });
  it('the meme board is a sign tile read on its own screen: without its board object it is an unread sign', () => {
    expect(errorsAfterMap('cafe-localhost', (m) => {
      const objects = (m.layers as Json[]).find((l) => l.name === 'objects')!.objects as Json[];
      objects.splice(objects.findIndex((o) => o.name === 'meme-board'), 1);
    })).toMatch(/the sign tile at \(3,1\)/);
  });
  it('a taxi stands in its own town, so it follows that town\'s gate', () => {
    expect(errorsAfterMap('medior-city', (m) => (obj(m, 'taxi').properties[0].value = 'junior'))).toMatch(/town junior's map is junior-village, not medior-city/);
    expect(errorsAfterMap('medior-city', (m) => delete obj(m, 'taxi').properties)).toMatch(/needs the property town/);
    expect(errorsAfterMap('medior-city', (m) => (obj(m, 'taxi-stand').name = 'cab-rank'))).toMatch(/needs the spawn point "taxi-stand"/);
  });
  it('a line (the night bus to Kraakwijk) is a known line, one stop per map, with its own arrival point', () => {
    const line = (m: Json, name: string) => (obj(m, name).properties as Json[]).find((p) => p.name === 'line')!;
    expect(errorsAfterMap('medior-city', (m) => (line(m, 'night-bus').value = 'tram'))).toMatch(/line "tram" is not a line/);
    expect(errorsAfterMap('medior-city', (m) => (obj(m, 'night-bus-stop').name = 'bus-shelter'))).toMatch(/stop of line night-bus needs the spawn point "night-bus-stop"/);
    // a stop that is no longer on the night bus is a second taxi stand on the map
    expect(errorsAfterMap('medior-city', (m) => (obj(m, 'night-bus').properties = (obj(m, 'night-bus').properties as Json[]).filter((p) => p.name !== 'line')))).toMatch(/one taxi stand per map/);
  });
  it('a parked taxi covers its car and rides like the stand, so it needs a Ctrl+Cab stand on its map', () => {
    const objects = (m: Json) => (m.layers as Json[]).find((l) => l.name === 'objects')!.objects as Json[];
    expect(errorsAfterMap('medior-city', (m) => (obj(m, 'cab-boulevard').y -= 16))).toMatch(/cab "cab-boulevard": the tile \(22,15\) is no car/);
    expect(errorsAfterMap('medior-city', (m) => (obj(m, 'cab-boulevard').properties = [{ name: 'town', type: 'string', value: 'senior' }]))).toMatch(/object "cab-boulevard" \(cab\) may not have the property "town"/);
    // without the stand, a parked taxi would be a way round the stand's rules
    expect(errorsAfterMap('junior-village', (m) => objects(m).splice(objects(m).findIndex((o) => o.name === 'taxi'), 1))).toMatch(/a parked taxi \(cab\) rides like the map's Ctrl\+Cab stand, and this map has none/);
  });
  it('a lane of traffic is one row of open road, off doors and NPC slots, with a direction and a few cars', () => {
    const prop = (o: Json, name: string) => (o.properties as Json[]).find((p) => p.name === name)!;
    expect(errorsAfterMap('junior-village', (m) => (prop(obj(m, 'lane-east'), 'dir').value = 'up'))).toMatch(/lane "lane-east" needs dir: left or right/);
    expect(errorsAfterMap('junior-village', (m) => (prop(obj(m, 'lane-east'), 'cars').value = '9'))).toMatch(/lane "lane-east": cars must be 1 to 4/);
    expect(errorsAfterMap('junior-village', (m) => (obj(m, 'lane-east').height = 32))).toMatch(/lane "lane-east" is one row of tiles high/);
    expect(errorsAfterMap('junior-village', (m) => (obj(m, 'lane-west').y += 16))).toMatch(/lane "lane-west" crosses another lane/);
    expect(errorsAfterMap('junior-village', (m) => (obj(m, 'lane-west').x -= 16))).toMatch(/runs over the NPC slot "npc-7" at \(15,14\)/);
    expect(errorsAfterMap('junior-village', (m) => (obj(m, 'lane-west').y += 32))).toMatch(/lane "lane-west" runs over the solid tile/);
    expect(errorsAfterMap('medior-city', (m) => ((obj(m, 'lane-east').x = 0), (obj(m, 'lane-east').width += 16)))).toMatch(/runs over the door "back-to-village-2"/);
  });
  it('a specialty town: from a career town, open_when a progress condition, and no way in while it is shut', () => {
    const road = "  - {id: kraakwijk, stage: medior, title: town.kraakwijk, map: kraakwijk, from: medior, open_when: 'career_path(\"ethical\") || has_badge(\"threat-spotter\")'}";
    const roadmap = (fn: (s: string) => string) => errorsAfter('roadmap.yaml', (s) => {
      expect(s).toContain(road);
      return fn(s);
    });
    expect(roadmap((s) => s.replace('from: medior', 'from: atlantis'))).toMatch(/town kraakwijk: from "atlantis" is not a town/);
    expect(roadmap((s) => s.replace('from: medior', 'from: kraakwijk'))).toMatch(/must be a town on the career road/);
    expect(roadmap((s) => s.replace('has_badge(\"threat-spotter\")', 'has_badge(\"lockpick\")'))).toMatch(/no such badge/);
    expect(roadmap((s) => s.replace('career_path(\"ethical\")', 'quest(\"lighthouse\") == \"done\"'))).toMatch(/open_when may not use quest\(\)/);
    expect(roadmap((s) => s.replace('map: junior-village,', "map: junior-village, open_when: 'karma > 0',"))).toMatch(/open_when is for a specialty town/);
    // a door into Kraakwijk that does not follow the town would skip its gate
    expect(errorsAfterMap('medior-city', (m) => {
      (m.layers as Json[]).find((l) => l.name === 'objects')!.objects.push({ id: 999, name: 'short-cut', type: 'door', x: 8, y: 8, width: 0, height: 0, point: true, rotation: 0, visible: true, properties: [{ name: 'to_map', type: 'string', value: 'kraakwijk' }, { name: 'to_point', type: 'string', value: 'night-bus-stop' }] });
    })).toMatch(/kraakwijk can be reached while the road to kraakwijk is shut/);
  });
});

describe('the validator: badges and the library (DESIGN.md, Badges, certificates and the library)', () => {
  let dir = '';
  type Json = Record<string, unknown>;
  const copy = () => {
    dir = temp('nines-content-');
    cpSync(CONTENT_DIR, dir, { recursive: true });
  };
  const errorsAfter = (file: string, fn: (s: string) => string) => {
    copy();
    const p = join(dir, file);
    writeFileSync(p, fn(readFileSync(p, 'utf8')));
    return loadContent(dir, SCHEMA_DIR, { root: ROOT }).errors.join('\n');
  };
  const errorsAfterMap = (id: string, fn: (m: Json) => void) => {
    copy();
    const p = join(dir, 'maps', `${id}.json`);
    const m = JSON.parse(readFileSync(p, 'utf8')) as Json;
    fn(m);
    writeFileSync(p, JSON.stringify(m));
    return loadContent(dir, SCHEMA_DIR, { root: ROOT }).errors.join('\n');
  };
  const obj = (m: Json, name: string): Json => ((m.layers as Json[]).find((l) => l.name === 'objects')!.objects as Json[]).find((o) => o.name === name)!;
  afterEach(() => {
    if (dir) rmSync(dir, { recursive: true, force: true });
  });

  it('an exam opens after its study, is a battle of its badge\'s stage, and examines one badge', () => {
    expect(errorsAfter('quests/exam-shell-scout/quest.yaml', (s) => s.replace(`available_when: 'studied("shell-scout")'`, `available_when: 'karma >= 0'`))).toMatch(/the exam of "shell-scout" opens after its study: available_when must ask studied\("shell-scout"\)/);
    expect(errorsAfter('quests/exam-shell-scout/quest.yaml', (s) => s.replace('stage: junior', 'stage: medior'))).toMatch(/badge "shell-scout" is junior, its exam "exam-shell-scout" medior/);
    expect(errorsAfter('badges.yaml', (s) => s.replace('exam: exam-commit-keeper', 'exam: exam-shell-scout'))).toMatch(/"exam-shell-scout" is the exam of more than one badge/);
    expect(errorsAfter('badges.yaml', (s) => s.replace('exam: exam-commit-keeper', 'exam: disk-full'))).toMatch(/the exam "disk-full" must be a battle/);
    expect(errorsAfter('badges.yaml', (s) => s.replace('seal: 1', 'seal: 0'))).toMatch(/seal 0 is used twice/);
    expect(errorsAfter('badges.yaml', (s) => s.replace('title: badge.shell-scout.title', 'title: badge.shell-scout.name'))).toMatch(/unknown locale key "badge\.shell-scout\.name"/);
  });
  it('conditions name badges that exist', () => {
    expect(errorsAfter('npcs/gerrit/npc.yaml', (s) => s.replace('has_badge("threat-spotter")', 'has_badge("cissp")'))).toMatch(/has_badge\("cissp"\): no such badge/);
    expect(errorsAfter('quests/exam-shell-scout/quest.yaml', (s) => s.replace('studied("shell-scout")', 'studied("shell-scuot")'))).toMatch(/studied\("shell-scuot"\): no such badge/);
  });
  it('every badge has a study desk, every desk a badge, every shelf a bookcase and every bookcase a shelf', () => {
    expect(errorsAfterMap('library', (m) => ((obj(m, 'study-shell-scout').properties as Json[])[0]!.value = 'kcna-prep'))).toMatch(/study desk "study-shell-scout" needs the property badge: a badge of badges.yaml[\s\S]*badge "shell-scout" has no study desk/);
    expect(errorsAfterMap('library', (m) => ((obj(m, 'bookcase-git').properties as Json[])[0]!.value = 'gti'))).toMatch(/bookcase "bookcase-git" needs the property shelf[\s\S]*shelf "git" stands in no bookcase/);
    expect(errorsAfterMap('library', (m) => (obj(m, 'magazines').type = 'board'))).toMatch(/the magazines lie on no table/);
  });
  it('a book says how to get it truthfully, names no link, and quotes only with a licence', () => {
    expect(errorsAfter('library.yaml', (s) => s.replace('access: open, licence: "CC BY-NC-SA 3.0", where: "git-scm.com/book"', 'access: open, where: "git-scm.com/book"'))).toMatch(/book "pro-git": an open edition needs its licence and where it is/);
    expect(errorsAfter('library.yaml', (s) => s.replace('source: "Addison-Wesley, 2010", access: paid', 'source: "Addison-Wesley, 2010", access: paid, where: "continuousdelivery.com"'))).toMatch(/book "continuous-delivery": a paid book has no free edition/);
    expect(errorsAfter('library.yaml', (s) => s.replace('where: "hpbn.co"', 'where: "https://hpbn.co"'))).toMatch(/where must match pattern/);
    expect(errorsAfter('library.yaml', (s) => s.replace('source: "O\'Reilly, 2013"', 'source: "O\'Reilly, see https://example.org"'))).toMatch(/which the scan of dist\/ refuses/);
    expect(errorsAfter('library.yaml', (s) => s.replace(/nuggets:\n      - \{id: pods, quote: "[^"]+", source: "[^"]+", licence: "[^"]+", /, 'nuggets:\n      - {id: pods, quote: "x", source: "y", '))).toMatch(/must have required property 'licence'/);
  });
});

describe('the validator: Senior Metropolis, its companies and the arcade (DESIGN.md, Senior Metropolis)', () => {
  let dir = '';
  type Json = Record<string, unknown>;
  const copy = () => {
    dir = temp('nines-content-');
    cpSync(CONTENT_DIR, dir, { recursive: true });
  };
  const errorsAfter = (file: string, fn: (s: string) => string) => {
    copy();
    const p = join(dir, file);
    writeFileSync(p, fn(readFileSync(p, 'utf8')));
    return loadContent(dir, SCHEMA_DIR, { root: ROOT }).errors.join('\n');
  };
  const errorsAfterMap = (id: string, fn: (m: Json) => void) => {
    copy();
    const p = join(dir, 'maps', `${id}.json`);
    const m = JSON.parse(readFileSync(p, 'utf8')) as Json;
    fn(m);
    writeFileSync(p, JSON.stringify(m));
    return loadContent(dir, SCHEMA_DIR, { root: ROOT }).errors.join('\n');
  };
  const obj = (m: Json, name: string): Json => ((m.layers as Json[]).find((l) => l.name === 'objects')!.objects as Json[]).find((o) => o.name === name)!;
  afterEach(() => {
    if (dir) rmSync(dir, { recursive: true, force: true });
  });

  it('a company hires with a Senior battle in its own building, and its assignments need the job, in order', () => {
    expect(errorsAfter('companies.yaml', (s) => s.replace('interview: rackwerf-interview', 'interview: tenant-firewall'))).toMatch(/the interview "tenant-firewall" must be a battle/);
    expect(errorsAfter('quests/rackwerf-interview/quest.yaml', (s) => s.replace('stage: senior', 'stage: medior'))).toMatch(/the interview "rackwerf-interview" is medior; Metropolis hires seniors/);
    expect(errorsAfter('companies.yaml', (s) => s.replace('map: rackwerf-office', 'map: stuiverstroom-office'))).toMatch(/the interview starts on rackwerf-office, not in the company's building \(stuiverstroom-office\)/);
    expect(errorsAfter('quests/tenant-firewall/quest.yaml', (s) => s.replace(`available_when: 'hired("rackwerf")'`, `available_when: 'karma >= 0'`))).toMatch(/an assignment of "rackwerf" needs the job: available_when must ask hired\("rackwerf"\)/);
    expect(errorsAfter('quests/badge-audit/quest.yaml', (s) => s.replace('requires: [tenant-firewall]', 'requires: [rackwerf-interview]'))).toMatch(/assignment 2 of "rackwerf" follows "tenant-firewall": requires must name it/);
    expect(errorsAfter('companies.yaml', (s) => s.replace('assignments: [tenant-firewall, badge-audit]', 'assignments: [tenant-firewall, audit-trail]'))).toMatch(/quest "audit-trail" belongs to more than one company/);
    expect(errorsAfter('quests/badge-audit/quest.yaml', (s) => s.replace('hired("rackwerf")', 'hired("rackwork")'))).toMatch(/hired\("rackwork"\): no such company/);
    expect(errorsAfter('quests/rackwerf-interview/quest.yaml', (s) => s.replace('requires: [ticket-booking-interview]', 'requires: [url-shortener]'))).toMatch(/the interview "rackwerf-interview" must require the gate into its town \(ticket-booking-interview\)/);
    expect(errorsAfter('quests/rackwerf-interview/quest.yaml', (s) => s.replace('requires: [ticket-booking-interview]', 'requires: [url-shortener]'))).toMatch(/the interview "rackwerf-interview" must require the gate into its town \(ticket-booking-interview\)/);
  });
  it('an arcade cabinet plays a game of arcade.yaml, whose cards have four different commands and ship nothing the dist scan refuses', () => {
    expect(errorsAfterMap('exit-0-arcade', (m) => ((obj(m, 'cabinet-shell-sprint').properties as Json[])[0]!.value = 'pong'))).toMatch(/arcade cabinet "cabinet-shell-sprint" needs the property game: a game of arcade.yaml/);
    expect(errorsAfter('arcade.yaml', (s) => s.replace('answer: "df -h", decoys: ["du -sh"', 'answer: "df -h", decoys: ["df -h"'))).toMatch(/card "disk": the answer and its decoys must all differ/);
    expect(errorsAfter('arcade.yaml', (s) => s.replace('answer: "dig example.test"', 'answer: "curl https://example.test"'))).toMatch(/which the scan of dist\/ refuses/);
    expect(errorsAfter('arcade.yaml', (s) => s.replace('rounds: 8', 'rounds: 20'))).toMatch(/deals 20 cards a run but has 17/);
    expect(errorsAfter('arcade.yaml', (s) => s.replace('task: arcade.card.dns', 'task: arcade.card.dnss'))).toMatch(/unknown locale key "arcade\.card\.dnss"/);
  });
  it('One-liner and Reverse: every answer runs and prints what the puzzle expects, the other lines agree on the tree and the twin, and the twin changes the output', () => {
    // the answer's output must be the expected one
    expect(errorsAfter('arcade.yaml', (s) => s.replace('expect: "17"', 'expect: "18"'))).toMatch(/puzzle "words": the answer prints\n17\nbut expect says\n18/);
    // another line that prints something else on the tree
    expect(errorsAfter('arcade.yaml', (s) => s.replace('also: ["cat notes.txt | wc -w"]', 'also: ["wc -w notes.txt"]'))).toMatch(/puzzle "words": "wc -w notes.txt" does not print what the answer prints on the tree/);
    // a line that matches only on the tree (a hard-coded port) is caught by the twin
    expect(errorsAfter('arcade.yaml', (s) => s.replace(`also: ["sed 's/port=[0-9]*/port=9090/' config/app.conf"]`, `also: ["sed 's/port=8080/port=9090/' config/app.conf"]`))).toMatch(/puzzle "new-port": "sed 's\/port=8080\/port=9090\/' config\/app.conf" prints what the answer prints on the tree, but not on the twin/);
    // a twin that leaves the answer's output as it was would let an echo pass
    expect(errorsAfter('arcade.yaml', (s) => s.replace('        buy coffee.\n        check the backups twice.\n', '        deploy friday? no.\n        rotate the logs before the disk fills.\n        ask roos for the high score sheet.\n'))).toMatch(/puzzle "(words|shout)": the answer prints the same on the twin as on the tree/);
    // a Reverse puzzle shows files of the tree; a One-liner puzzle has a task
    expect(errorsAfter('arcade.yaml', (s) => s.replace('show: [names.txt]', 'show: [nemas.txt]'))).toMatch(/shows "nemas.txt", which is not in the tree/);
    expect(errorsAfter('arcade.yaml', (s) => s.replace('        task: arcade.puzzle.words\n', ''))).toMatch(/puzzle "words": a One-liner puzzle needs a task/);
    expect(errorsAfter('arcade.yaml', (s) => s.replace('task: arcade.puzzle.words', 'task: arcade.puzzle.wordz'))).toMatch(/unknown locale key "arcade\.puzzle\.wordz"/);
    expect(errorsAfter('arcade.yaml', (s) => s.replace('answer: "wc -w < notes.txt"', 'answer: "cat notes.txt | wc -w"'))).toMatch(/puzzle "words": the answer and the other lines must all differ/);
    expect(errorsAfterMap('exit-0-arcade', (m) => ((obj(m, 'cabinet-one-liner').properties as Json[])[0]!.value = 'two-liner'))).toMatch(/arcade cabinet "cabinet-one-liner" needs the property game/);
  });
  it('the road back from the Metropolis keeps the Medior gate: no door into Medior City without town: medior', () => {
    expect(errorsAfterMap('senior-metropolis', (m) => {
      for (const n of ['back-to-city-1', 'back-to-city-2', 'back-to-city-3']) obj(m, n).properties = (obj(m, n).properties as Json[]).filter((p) => p.name !== 'town');
    })).toMatch(/medior-city can be reached without winning the gate to medior/);
  });
});
