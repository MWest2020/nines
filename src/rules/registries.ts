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
    /** changes `terra plan` would make for the scenario's configuration now; -1 when it does not load */
    terra_pending: { args: [], returns: 'number' },
    /** managed resources changed outside terra since the last apply (terra drift) */
    terra_drift: { args: [], returns: 'number' },
  },
  funcs: {
    disk_usage: { args: ['string'], returns: 'number', pathArgs: [0] },
    size: { args: ['string'], returns: 'number', pathArgs: [0] },
    exists: { args: ['string'], returns: 'boolean', pathArgs: [0] },
    /** seconds since the file last changed, at the machine's clock (-1 when it does not exist):
     *  "rotated within the last hour" is age("/var/log/app.log") < 3600 */
    age: { args: ['string'], returns: 'number', pathArgs: [0] },
    removed: { args: ['string'], returns: 'boolean', pathArgs: [0] },
    file_contains: { args: ['string', 'string'], returns: 'boolean', pathArgs: [0] },
    /** the config the running nginx loaded (at start, or its last successful start, restart or
     *  reload) contains the text: a fix on disk that was never loaded does not count */
    nginx_loaded_contains: { args: ['string'], returns: 'boolean' },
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
    /** a reading command (cat, less, tail, head, grep, sort, uniq, edit, mv) opened this file or one inside this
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
    /** certificates earned (content/certificates.yaml; core/certs.ts) */
    certs: { args: [], returns: 'number' },
  },
  funcs: {
    /** the chosen career path is this one (a path id from roadmap.yaml) */
    career_path: { args: ['string'], returns: 'boolean' },
    quest: { args: ['string'], returns: 'string', values: QUEST_STATES },
    xp: { args: ['string'], returns: 'number' },
    has_item: { args: ['string'], returns: 'boolean' },
    flag: { args: ['string'], returns: 'boolean' },
    /** the certificate is earned: its exam was won */
    has_cert: { args: ['string'], returns: 'boolean' },
    /** the certificate's study was read to its last page: its exam is offered */
    studied: { args: ['string'], returns: 'boolean' },
    /** the company (content/companies.yaml) hired the player: its interview was won */
    hired: { args: ['string'], returns: 'boolean' },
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
