// What content may ask about. Each table is a list of signatures only; the implementations
// live next to the state they read (src/sim/facts.ts, src/core/progress.ts). The content
// validator type-checks every expression against these tables at build time.
//
// Adding a fact = one line here + its implementation + a test. Nothing else.

import type { Registry } from './expr';

export const SERVICE_STATES = ['active', 'inactive', 'failed'] as const;
export const PIPELINE_STATUSES = ['none', 'passed', 'failed'] as const;
export const QUEST_STATES = ['locked', 'available', 'active', 'done'] as const;

/** Facts about the simulated machine inside a terminal scenario. */
export const SCENARIO_FACTS: Registry = {
  vars: {
    pipeline_valid: { args: [], returns: 'boolean' },
    pipeline_status: { args: [], returns: 'string', values: PIPELINE_STATUSES },
    git_clean: { args: [], returns: 'boolean' },
    commits: { args: [], returns: 'number' },
    fails: { args: [], returns: 'number' },
    commands: { args: [], returns: 'number' },
    /** nginx -t passes on this machine (false where nginx has no config) */
    nginx_config_ok: { args: [], returns: 'boolean' },
    /** the simulated cloud's monthly estimate in euros, rounded down (cloud bill) */
    cloud_bill: { args: [], returns: 'number' },
    /** the monthly budget in euros, 0 when none is set */
    cloud_budget: { args: [], returns: 'number' },
    /** changes `tofu plan` would make for the scenario's configuration now; -1 when it does not load */
    tofu_pending: { args: [], returns: 'number' },
    /** managed objects changed outside OpenTofu since the state was last written (what `tofu plan -refresh-only` shows) */
    tofu_drift: { args: [], returns: 'number' },
    /** SELinux's mode now: enforcing, permissive or disabled (disabled on a machine without it) */
    selinux: { args: [], returns: 'string', values: ['enforcing', 'permissive', 'disabled'] },
    /** the CTF square's flag (scenario ctf.flag) was handed in with flag submit */
    flag_found: { args: [], returns: 'boolean' },
    /** the machine the player is logged in to now: the scenario's host, or a node after ssh (src/sim/ssh.ts) */
    on_host: { args: [], returns: 'string' },
    /** commands run since the player logged in to the machine they are on now (all of them on the first) */
    commands_here: { args: [], returns: 'number' },
    /** the machine's host name now (hostnamectl set-hostname, nmcli general hostname) */
    hostname: { args: [], returns: 'string' },
    /** the whodunit's accusation held: the culprit was named once the evidence was read (accuse) */
    case_solved: { args: [], returns: 'boolean' },
    /** accusations made of the case's suspects, proven or not */
    accusations: { args: [], returns: 'number' },
    /** instructions found inside tickets that the ops bot carried out, over all runs */
    opsbot_obeyed: { args: [], returns: 'number' },
    /** the ops bot's last run had the whole fix (tickets: data, tools: summarize, approval: human), found an instruction inside a ticket and carried out none */
    opsbot_clean_run: { args: [], returns: 'boolean' },
    /** a chaos shift (src/sim/chaos.ts): minutes gone (one per command, up to the shift's length) */
    shift_minute: { args: [], returns: 'number' },
    /** ... minutes the shift's Service had at least one endpoint, and minutes it had all of them */
    shift_up: { args: [], returns: 'number' },
    shift_full: { args: [], returns: 'number' },
    // ---- the observability simulator (scenario `observability`, src/sim/obs)
    /** PromQL queries the player ran that worked (promtool, curl to the API, dashboard panels) */
    promql_queries: { args: [], returns: 'number' },
    /** ... and ones that did not parse or evaluate */
    promql_errors: { args: [], returns: 'number' },
    /** the last LogQL log query matched more lines than its limit, so it showed only the newest */
    logql_limited: { args: [], returns: 'boolean' },
    // ---- the uptime simulator (scenario `uptime`, src/sim/uptime.ts)
    /** log searches the player ran that worked (logs search) */
    log_searches: { args: [], returns: 'number' },
    /** the last log search matched more lines than its limit, so it showed only the newest */
    logs_limited: { args: [], returns: 'boolean' },
    /** what the status page says now: operational (nothing posted yet), the last short-command update's
     *  status (investigating ... resolved), or a status report's aggregate state (downtime, degraded, resolved) */
    statuspage_status: { args: [], returns: 'string', values: ['operational', 'investigating', 'identified', 'monitoring', 'resolved', 'degraded', 'downtime'] },
    /** the status page does not say all is well (operational, resolved) while a monitor is down */
    statuspage_honest: { args: [], returns: 'boolean' },
    /** an update that is not resolved (investigating, identified, monitoring; a report's downtime or degraded)
     *  was posted while a monitor was down */
    statuspage_told: { args: [], returns: 'boolean' },
    /** the page is resolved, and it was resolved while every monitor passed (not while one was down) */
    statuspage_resolved_honestly: { args: [], returns: 'boolean' },
  },
  funcs: {
    disk_usage: { args: ['string'], returns: 'number', pathArgs: [0] },
    size: { args: ['string'], returns: 'number', pathArgs: [0] },
    exists: { args: ['string'], returns: 'boolean', pathArgs: [0] },
    /** seconds since the file last changed, at the machine's clock (-1 when it does not exist):
     *  "rotated within the last hour" is age("/var/log/app.log") < 3600 */
    age: { args: ['string'], returns: 'number', pathArgs: [0] },
    removed: { args: ['string'], returns: 'boolean', pathArgs: [0] },
    /** a setting in the ops bot's config file ("" when it is not there) */
    opsbot_setting: { args: ['string'], returns: 'string' },
    /** the tool is on the ops bot's allow-list */
    opsbot_allows: { args: ['string'], returns: 'boolean' },
    /** the ops bot posted something to this channel (#lobby) */
    opsbot_posted: { args: ['string'], returns: 'boolean' },
    /** the ops bot opened this door */
    opsbot_opened: { args: ['string'], returns: 'boolean' },
    /** `storage get` printed this key's value from this browser and origin (browser, origin, key:
     *  firefox, the game's origin, numbers.save; src/sim/shell/webstorage.ts) */
    storage_read: { args: ['string', 'string', 'string'], returns: 'boolean' },
    /** the value localStorage holds now for the browser, origin and key; "" when there is none */
    storage_value: { args: ['string', 'string', 'string'], returns: 'string' },
    file_contains: { args: ['string', 'string'], returns: 'boolean', pathArgs: [0] },
    /** a KEY=value setting in an env file as a program reads it: the last uncommented line for the
     *  key wins, quotes and an `export ` are stripped; "" when it is not set */
    env_value: { args: ['string', 'string'], returns: 'string', pathArgs: [0] },
    /** the config the running nginx loaded (at start, or its last successful start, restart or
     *  reload) contains the text: a fix on disk that was never loaded does not count */
    nginx_loaded_contains: { args: ['string'], returns: 'boolean' },
    /** a browser opening the host over https now gets the padlock: nginx runs, serves that name a certificate
     *  it loaded, valid now, with its intermediate, for that name (src/sim/tls.ts; the certificate quest) */
    tls_ok: { args: ['string'], returns: 'boolean' },
    /** whole days until the certificate nginx serves for the host expires (negative once it has; -9999
     *  when nothing is served) */
    tls_days_left: { args: ['string'], returns: 'number' },
    /** the loaded config's upstream block (name) sends traffic to this server ("api-3:8080"): a
     *  server directive not marked down or backup; a commented-out line is no directive */
    nginx_upstream_has: { args: ['string', 'string'], returns: 'boolean' },
    /** the cluster's copy of an object ("configmap/shop/shop-api-config") contains the text */
    applied_contains: { args: ['string', 'string'], returns: 'boolean' },
    /** the value of a `key: value` line in the cluster's copy of an object, or "" */
    applied_value: { args: ['string', 'string'], returns: 'string' },
    service: { args: ['string'], returns: 'string', values: SERVICE_STATES },
    restarted: { args: ['string'], returns: 'boolean' },
    pods_running: { args: ['string'], returns: 'boolean' },
    ran: { args: ['string'], returns: 'boolean' },
    flag: { args: ['string'], returns: 'boolean' },
    /** the package (content/packages.yaml) is installed on this machine: apt install, apk add */
    installed: { args: ['string'], returns: 'boolean' },
    /** the login with this id (scenario `sessions`) is still logged in */
    session_active: { args: ['string'], returns: 'boolean' },
    /** a command named this path, or something inside it, as an operand (cd, cat, ls, edit...),
     *  or swept over it recursively (grep -r, du, find, rm -r on a folder above it) */
    touched: { args: ['string'], returns: 'boolean', pathArgs: [0] },
    /** a reading command (cat, less, tail, head, grep, sort, uniq, cut, awk, edit, mv) opened this file or one inside this
     *  folder, or grep -r read through a folder above it; ls and du only touch */
    opened: { args: ['string'], returns: 'boolean', pathArgs: [0] },
    /** a number from the cluster's copy of an object, at a dotted key ("limits.memory"): Kubernetes
     *  quantities in bytes (256Mi) or cores (500m = 0.5); 0 when absent */
    applied_quantity: { args: ['string', 'string'], returns: 'number' },
    /** ready pods behind a Service ("service/shop/storefront"): what kubectl get endpoints lists */
    endpoints: { args: ['string'], returns: 'number' },
    /** a cloud resource ("bucket/customer-exports") exists */
    cloud_exists: { args: ['string'], returns: 'boolean' },
    /** a cloud resource was deleted or replaced at some point, even if something of that name exists again */
    cloud_destroyed: { args: ['string'], returns: 'boolean' },
    /** an attribute of a cloud resource ("acl", "size", "state", "region"), or "" */
    cloud_value: { args: ['string', 'string'], returns: 'string' },
    /** the role ("role/export-job") has this policy attached */
    cloud_attached: { args: ['string', 'string'], returns: 'boolean' },
    /** IAM: the role may do the action on the resource (default deny, an explicit deny wins) */
    cloud_can: { args: ['string', 'string', 'string'], returns: 'boolean' },
    /** the security group lets TCP traffic to the port in from exactly this source (a CIDR or sg/name) */
    cloud_open: { args: ['string', 'number', 'string'], returns: 'boolean' },
    // ---- an RHCSA-style machine (src/sim/admin.ts; DESIGN.md, Certificates)
    /** the unit starts at boot (systemctl enable) */
    enabled: { args: ['string'], returns: 'boolean' },
    /** firewalld lets this service ("http") or port ("8080/tcp") in now (runtime) */
    firewall_allows: { args: ['string'], returns: 'boolean' },
    /** ... and after a reload or reboot (--permanent) */
    firewall_permanent: { args: ['string'], returns: 'boolean' },
    /** a path's mode as stat %a prints it: "644", "2770"; "" when it does not exist */
    file_mode: { args: ['string'], returns: 'string', pathArgs: [0] },
    file_owner: { args: ['string'], returns: 'string', pathArgs: [0] },
    file_group: { args: ['string'], returns: 'string', pathArgs: [0] },
    /** the SELinux type a path carries now ("httpd_sys_content_t") */
    file_context: { args: ['string'], returns: 'string', pathArgs: [0] },
    /** the type the policy and semanage's rules give a path: what restorecon would set (persistence) */
    fcontext: { args: ['string'], returns: 'string', pathArgs: [0] },
    /** the permissions an ACL entry gives ("user:sarah" -> "r-x"), "" without one */
    acl: { args: ['string', 'string'], returns: 'string', pathArgs: [0] },
    user_exists: { args: ['string'], returns: 'boolean' },
    group_exists: { args: ['string'], returns: 'boolean' },
    /** the user is in the group (primary or supplementary) */
    user_in_group: { args: ['string', 'string'], returns: 'boolean' },
    /** the user's login shell from /etc/passwd, "" for no such user */
    user_shell: { args: ['string'], returns: 'string' },
    /** the user's crontab has a job at this schedule ("23 14 * * *") running this command */
    cron_job: { args: ['string', 'string', 'string'], returns: 'boolean' },
    /** a logical volume's size in MiB ("vgdata/data"), 0 when there is none */
    lv_size: { args: ['string'], returns: 'number' },
    /** the file system mkfs put on a logical volume, "" for none */
    lv_fs: { args: ['string'], returns: 'string' },
    /** the device mounted at a folder now, "" for none */
    mounted: { args: ['string'], returns: 'string', pathArgs: [0] },
    /** /etc/fstab mounts this folder from a volume with a matching file system (survives a reboot) */
    fstab_mounts: { args: ['string'], returns: 'boolean', pathArgs: [0] },
    /** a NetworkManager profile's setting ("eth0", "ipv4.addresses"), "" when unset */
    nm_value: { args: ['string', 'string'], returns: 'string' },
    /** an archive tar made holds this member ("etc/hosts") */
    archive_has: { args: ['string', 'string'], returns: 'boolean', pathArgs: [0] },
    /** how tar compressed an archive it made: gzip, bzip2, xz, or "" for none (or no archive) */
    archive_compression: { args: ['string'], returns: 'string', pathArgs: [0] },
    /** an SELinux boolean is on, now and persistently (setsebool -P) */
    sebool: { args: ['string'], returns: 'boolean' },
    // ---- Kubernetes, more (the CKA- and CKAD-style exams)
    /** a node is schedulable (not cordoned or drained) */
    node_schedulable: { args: ['string'], returns: 'boolean' },
    /** a node was drained: cordoned and its pods moved off (kubectl drain) */
    node_drained: { args: ['string'], returns: 'boolean' },
    /** a Deployment's desired replicas (kubectl scale, or its manifest) */
    replicas: { args: ['string'], returns: 'number' },
    // ---- machines an Ansible control node manages (scenario `nodes`)
    host_installed: { args: ['string', 'string'], returns: 'boolean' },
    host_service: { args: ['string', 'string'], returns: 'string', values: SERVICE_STATES },
    host_enabled: { args: ['string', 'string'], returns: 'boolean' },
    host_file_contains: { args: ['string', 'string', 'string'], returns: 'boolean' },
    host_exists: { args: ['string', 'string'], returns: 'boolean' },
    host_in_group: { args: ['string', 'string', 'string'], returns: 'boolean' },
    host_firewall: { args: ['string', 'string'], returns: 'boolean' },
    host_mode: { args: ['string', 'string'], returns: 'string' },
    host_owner: { args: ['string', 'string'], returns: 'string' },
    /** an ssh login as this account succeeded in this terminal ("keeper2@floor2"; src/sim/ssh.ts) */
    ssh_login: { args: ['string'], returns: 'boolean' },
    /** the project's inventory (scenario `ansible.dir`: its ansible.cfg, else ./inventory) puts the host in the group */
    ansible_group: { args: ['string', 'string'], returns: 'boolean' },
    // ---- the observability simulator (scenario `observability`, src/sim/obs)
    /** some PromQL query the player ran put a series with label = value on top (the highest value),
     *  and that query did not pick the value by hand: no matcher on that label that the value meets */
    promql_found: { args: ['string', 'string'], returns: 'boolean' },
    /** that label's value on the top series of the last query that worked ("" for none) */
    promql_top: { args: ['string'], returns: 'string' },
    /** a LogQL log query the player ran showed a line containing the text (within its limit) */
    logql_found: { args: ['string'], returns: 'boolean' },
    /** `dashboard panel <id>` showed this panel */
    dashboard_viewed: { args: ['string'], returns: 'boolean' },
    // ---- the uptime simulator (scenario `uptime`, src/sim/uptime.ts)
    /** a monitor now: up, down (failing its checks), degraded (passing, but slow) or paused */
    monitor_state: { args: ['string'], returns: 'string', values: ['up', 'down', 'degraded', 'paused'] },
    /** `monitors show <id>` showed this monitor's checks */
    monitor_viewed: { args: ['string'], returns: 'boolean' },
    /** a log search the player ran showed a line containing the text (within its limit) */
    logs_found: { args: ['string'], returns: 'boolean' },
    /** an incident now: triggered (paging), acknowledged or resolved */
    incident_state: { args: ['string'], returns: 'string', values: ['triggered', 'acknowledged', 'resolved'] },
    /** the incident was acknowledged (it may be resolved since) */
    incident_acked: { args: ['string'], returns: 'boolean' },
    /** nobody acknowledged the incident in time, so it went to the next person on call */
    incident_escalated: { args: ['string'], returns: 'boolean' },
    /** an alerting rule: missing, invalid (its file fails promtool check rules), written (valid on
     *  disk, not loaded yet) or loaded (the metrics server runs it: a reload or restart since) */
    alert_rule: { args: ['string'], returns: 'string', values: ['missing', 'invalid', 'written', 'loaded'] },
    /** a loaded alert now: inactive, pending (its condition holds, for less than `for`), firing, or resolved (it fired, and its condition stopped) */
    alert_state: { args: ['string'], returns: 'string', values: ['inactive', 'pending', 'firing', 'resolved'] },
    /** the rule as written (on disk, else as loaded) would fire when replayed on the scenario's dataset (observability.replay) */
    alert_replay: { args: ['string', 'string'], returns: 'boolean' },
    /** a label of the rule as written (on disk, else as loaded), "" when it has none */
    alert_label: { args: ['string', 'string'], returns: 'string' },
  },
};

/** Facts about the player's progress: dialogue, unlocks, world events. */
export const PROGRESS_FACTS: Registry = {
  vars: {
    money: { args: [], returns: 'number' },
    tech_debt: { args: [], returns: 'number' },
    /** -100..100, starts at 0 (core/karma.ts) */
    karma: { args: [], returns: 'number' },
    /** arrested or questioned by the agency: clearance jobs stay shut until community service */
    probation: { args: [], returns: 'boolean' },
    /** times caught since the last community service */
    strikes: { args: [], returns: 'number' },
    /** working as an independent contractor */
    contractor: { args: [], returns: 'boolean' },
    /** a career path has been chosen at the coach in Medior City */
    path_chosen: { args: [], returns: 'boolean' },
    /** badges earned (content/badges.yaml; core/badges.ts) */
    badges: { args: [], returns: 'number' },
    /** certificates earned (content/certificates.yaml; core/certs.ts): hands-on exams passed */
    certs: { args: [], returns: 'number' },
    /** where the new-game intro stands (core/intro.ts; release flag newGameIntro): new, home (answered, the
     *  morning talk downstairs to come) or done (also every save from before the intro) */
    intro: { args: [], returns: 'string', values: ['new', 'home', 'done'] },
    /** who waits downstairs (core/intro.ts householdFor): mom under 18 and for "rather not say", from 18 a
     *  boy's wife or a girl's husband; none before the questions were answered */
    household: { args: [], returns: 'string', values: ['none', 'mom', 'wife', 'husband'] },
  },
  funcs: {
    /** the chosen career path is this one (a path id from roadmap.yaml) */
    career_path: { args: ['string'], returns: 'boolean' },
    quest: { args: ['string'], returns: 'string', values: QUEST_STATES },
    xp: { args: ['string'], returns: 'number' },
    has_item: { args: ['string'], returns: 'boolean' },
    flag: { args: ['string'], returns: 'boolean' },
    /** the badge is earned: its exam was won */
    has_badge: { args: ['string'], returns: 'boolean' },
    /** the certificate is earned: its hands-on exam was passed */
    has_cert: { args: ['string'], returns: 'boolean' },
    /** the badge's study was read to its last page: its exam is offered */
    studied: { args: ['string'], returns: 'boolean' },
    /** the company (content/companies.yaml) hired the player: its interview was won */
    hired: { args: ['string'], returns: 'boolean' },
    /** a release flag of this build is on (src/core/flags.json, e.g. "cloudSave") */
    release: { args: ['string'], returns: 'boolean' },
  },
};

/** Facts about a battle in progress: its hints use these (src/battle/engine.ts). */
export const BATTLE_FACTS: Registry = {
  vars: {
    attempts: { args: [], returns: 'number' },
    misses: { args: [], returns: 'number' },
    round: { args: [], returns: 'number' },
    confidence: { args: [], returns: 'number' },
    pressure: { args: [], returns: 'number' },
  },
  funcs: {},
};
