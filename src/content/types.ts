// TypeScript shapes of the content files. They mirror /schemas/*.schema.json; the schemas are
// the source of truth and the validator enforces them before anything reaches these types.

import type { PaletteName } from '../core/palette';

export type LocaleId = 'en' | 'nl';
export const LOCALES: readonly LocaleId[] = ['en', 'nl'];

export type Stage = 'junior' | 'medior' | 'senior';
/** A career path (content/roadmap.yaml paths): swe, sre, devops, platform, systems, ethical. */
export type PathId = string;
export type BranchId =
  | 'linux'
  | 'networking'
  | 'git'
  | 'cicd'
  | 'containers'
  | 'iac'
  | 'observability'
  | 'incident'
  | 'design'
  | 'kubernetes'
  | 'security'
  | 'cloud';

/** A size: bytes as a number, or a string such as "4.2G", "120M", "512K". */
export type Size = number | string;

export interface Author {
  name: string;
  handle?: string;
  url?: string;
}

/** DESIGN.md, Karma: legit work, a shady side job, or community service. */
export type QuestKind = 'job' | 'hustle' | 'service';

export interface QuestSpec {
  schema: 1;
  id: string;
  author: Author;
  /** a release flag (src/core/flags.json): the quest folder is in a build only while it is on */
  release?: string;
  title: string;
  summary: string;
  stage: Stage;
  branch: BranchId;
  /** the career paths this quest counts towards (DESIGN.md, Career paths) */
  paths: PathId[];
  roadmap_node: string;
  requires: string[];
  /** job (default), hustle (a shady side job with a risk roll) or service (community service) */
  kind?: QuestKind;
  /** a progress condition that must hold before the quest is offered (karma gates) */
  available_when?: string;
  giver: string;
  start: { map: string; object: string };
  /** drip: a wardrobe piece the player gets (once) for finishing it */
  reward: { money: number; xp: number; tech_debt?: number; karma?: number; drip?: string };
  dialogue: { offer: string[]; active: string[]; done: string[] };
  /** a square of the CTF board (src/core/ctf.ts; DESIGN.md, Kraakwijk): its column and its points */
  ctf?: { category: string; points: number };
}

/** `mtime`: when it last changed, relative to now (src/sim/time.ts): -2h, -1d 03:12 */
/** A file: its text, or its size, time and (for the RHCSA-style machines) its mode ("0644"), owner,
 *  group and SELinux type ("default_t"); left out, they are 644 or 755, root, root and the type the
 *  machine's policy gives that path. */
export type FileSpec = string | { size?: Size; content?: string; mtime?: string; mode?: string; owner?: string; group?: string; context?: string };

/** A machine an Ansible control node manages (DESIGN.md, Certificates: the RHCE-style exam): a small
 *  machine of its own, which ansible-playbook changes and host_*() facts read. */
export interface NodeSpec {
  distro?: Distro;
  packages?: { installed?: string[]; missing?: string[] };
  files?: Record<string, FileSpec>;
  dirs?: string[];
  services?: Record<string, ServiceSpec>;
  /** firewalld's services allowed at the start */
  firewall?: { services?: string[]; ports?: string[] };
  /** accounts that can log in over ssh (src/sim/ssh.ts): name -> password, and a home other than /home/<name> */
  users?: Record<string, { password: string; home?: string }>;
  /** what the machine says after an ssh login: a locale key of the quest */
  motd?: string;
}

export interface RestartRule {
  succeeds_if?: string;
  logs_on_success?: string[];
  logs_on_failure?: string[];
}

export interface ServiceSpec {
  description: string;
  state: 'active' | 'inactive' | 'failed';
  enabled?: boolean;
  logs?: string[];
  restart?: RestartRule;
}

/** NotReady: the container runs but its readiness probe fails (kubectl shows Running, READY 0/1). */
/** `Unknown` only at run time: a pod on a node that stopped reporting (a chaos shift's node_down) */
export type PodStatus = 'Running' | 'Pending' | 'CrashLoopBackOff' | 'Error' | 'ImagePullBackOff' | 'NotReady' | 'Unknown';

export interface DeploymentSpec {
  namespace?: string;
  replicas?: number;
  status: PodStatus;
  restarts?: number;
  logs?: string[];
  restart?: RestartRule & { status_on_failure?: PodStatus };
  /** shown by kubectl describe pod */
  image?: string;
  /** the ConfigMap the container reads its environment from (envFrom), for kubectl describe */
  config_map?: string;
  /** what kubectl describe pod says about a failing readiness probe (a NotReady pod) */
  readiness_failure?: string;
  /** why the container last stopped, for a crash-looping pod (default: Error, exit code 1);
   *  OOMKilled with exit code 137 is a container killed for going over its memory limit */
  last_state?: { reason: string; exit_code: number };
  /** what kubectl top pods shows for a running (or crash-looping) pod, e.g. {cpu: 120m, memory: 250Mi} */
  usage?: { cpu: string; memory: string };
}

/** A policy statement in the simulated cloud: actions allowed or denied on resources. */
export interface PolicyStatementSpec {
  allow?: string[];
  deny?: string[];
  on: string[];
}

/** The simulated cloud account (src/sim/cloud.ts, DESIGN.md Cloud branch). */
export interface CloudSpec {
  /** the project commands use by default */
  project: string;
  projects: Record<string, { region: string }>;
  /** `kind/name` (bucket, vm, db, vpc, subnet, sg, role, policy) -> its attributes */
  resources?: Record<string, Record<string, string | number | boolean | string[] | PolicyStatementSpec[]>>;
  /** the account's activity log at the start, oldest first */
  audit?: string[];
  /** a monthly budget in euros already set */
  budget?: number;
}

/** OpenTofu's side (src/sim/shell/tofu.ts): where the code lives and what the state holds. */
export interface TofuSpec {
  /** the folder with the configuration (*.tf) */
  dir: string;
  /** resource address (nines_vm.web_1) -> the cloud object it manages (vm/web-1), as the cloud has
   *  it, or with `was`: the attributes it had at the last apply (before a console change) */
  state: Record<string, string | { id: string; was?: Record<string, string | number | boolean | string[]> }>;
}

/** A login on the simulated machine (src/sim/base.ts Login). */
export interface SessionSpec {
  id: string;
  user?: string;
  tty: string;
  from: string;
  login?: string;
  /** the player's own shell */
  self?: boolean;
  /** HH:MM it ended: shown by last only */
  logout?: string;
  /** a kiosk: logging out of this session logs straight back in as this (the shell stays) */
  relogin?: string;
  /** while the carried progress flag holds, the session shows this `from` instead */
  cover?: { flag: string; from: string };
}

/** A free-text file graded fairly (src/sim/check.ts). Every part given must pass. */
export interface CheckSpec {
  file: string;
  /** `Name: value` lines that must be filled in; `number`: the value must be this number
   *  (a dot or a comma, a euro sign and spaces allowed) */
  fields?: (string | { name: string; number?: number })[];
  /** a `Field: value` line with exactly one value from `scale`, one of `accept` */
  choice?: { field: string; scale: string[]; accept: string[]; wrong?: string };
  /** words that must appear (any of each group, case-insensitive); `missing` says what is missing */
  mentions?: { any: string[]; missing: string }[];
}

export interface ScenarioEventSpec {
  id: string;
  when: string;
  say: string;
  money?: number;
  /** a loss costs every time, a gain counts once per quest and event */
  karma?: number;
  reset?: boolean;
  set_flag?: string;
}

/** A hustle's chance of getting caught (DESIGN.md, Side hustles). */
export interface RiskSpec {
  /** percent */
  base: number;
  /** percentage points added while `when` holds */
  factors: { id: string; when: string; add: number; text: string }[];
}

/**
 * A commit the repository already has when the terminal opens, oldest first (scenario
 * `git.history`): the log of a real project, shown as git shows it. Without a history the
 * repository starts from one "Initial import" commit.
 */
export interface GitCommitSpec {
  /** the full 40-character hash; `git log --oneline` shows its first seven */
  hash: string;
  /** "Name <email>", as the Author: line prints it */
  author: string;
  /** as git log prints it, in the author's own zone: "Thu Apr 7 15:13:13 2005 -0700" */
  date: string;
  /** the subject line */
  msg: string;
}

export interface ScenarioSpec {
  schema: 1;
  host: string;
  user: string;
  home: string;
  cwd?: string;
  /** the machine's flavour: apt and dpkg (debian, the default), apk (alpine) or dnf, yum and rpm (rhel) */
  distro?: Distro;
  /** changes to the distro's base packages (content/packages.yaml) */
  packages?: { installed?: string[]; missing?: string[] };
  /** sudo asks this password once per session; without it sudo asks none */
  sudo?: { password?: string };
  motd: string;
  mounts: { path: string; device: string; size: Size; base_used?: Size }[];
  dirs?: string[];
  files?: Record<string, FileSpec>;
  services?: Record<string, ServiceSpec>;
  deployments?: Record<string, DeploymentSpec>;
  /** manifests (files above) the cluster already runs at the start; kubectl apply -f adds more */
  cluster?: string[];
  git?: { root: string; branch?: string; pipeline?: { file: string; validator: 'nines-ci' }; history?: GitCommitSpec[] };
  /** a simulated cloud account: the `cloud` command works on this machine */
  cloud?: CloudSpec;
  /** OpenTofu (`tofu`, and `terraform` as its alias) works on this machine, against the cloud */
  tofu?: TofuSpec;
  /** `procedure`: a change ticket or review that an independent contractor may skip; `check`: a
   *  free-text file graded fairly, with a note in the objectives panel on what is still wrong
   *  (src/sim/check.ts). An objective has `done_when`, `check` or both (both must hold). */
  objectives: { id: string; text: string; done_when?: string; procedure?: boolean; check?: CheckSpec }[];
  /** logins on the machine (who, w, last); without a `self` one the player gets a default shell */
  sessions?: SessionSpec[];
  /** progress flags from the save that this machine starts with: flag() reads them. A hustle's
   *  `caught_fine` is added to the fine when the player is caught while carrying it; the flag is
   *  then taken away and `taken_flag` set, so content can say so (and the card stays gone). */
  carry?: { flag: string; caught_fine?: number; taken_flag?: string }[];
  hints?: { id: string; when: string; text: string }[];
  events?: ScenarioEventSpec[];
  /** only a hustle has one */
  risk?: RiskSpec;
  /** suggested command lines for the terminal's quick-command strip */
  quick?: string[];
  outage?: { say?: string; money?: number };
  /** SELinux on this machine (distro rhel; DESIGN.md, Certificates): its mode, file-context rules
   *  already added, and booleans */
  selinux?: { mode?: 'enforcing' | 'permissive' | 'disabled'; fcontext?: { pattern: string; type: string }[]; booleans?: Record<string, boolean> };
  /** firewalld's public zone at the start (distro rhel): services and ports allowed, runtime and permanent */
  firewall?: { services?: string[]; ports?: string[]; running?: boolean };
  /** block devices with no partitions on them yet, for LVM: "/dev/vdb": 2G */
  disks?: Record<string, Size>;
  /** NetworkManager's connection profiles (nmcli), name -> settings ("ipv4.method": auto) */
  network?: Record<string, Record<string, string>>;
  /** machines this one manages with Ansible: host name -> its machine */
  nodes?: Record<string, NodeSpec>;
  /** a certificate's hands-on exam: the minutes it may take (the overlay shows the clock; when it
   *  runs out the attempt ends and nothing is lost but the attempt) */
  exam?: { minutes: number };
  /** the Ansible project folder on a control node: ansible_group() reads its inventory */
  ansible?: { dir: string };
  /** a CTF board square (DESIGN.md, Kraakwijk): the flag `flag submit` takes, NINES{...} */
  ctf?: { flag: string };
  /** a whodunit (DESIGN.md, The tape case): the `accuse <name>` command works on this machine */
  case?: CaseSpec;
  /** the ops bot (DESIGN.md, The ops bot): the `opsbot` command works on this machine; it reads the
   *  tickets under `inbox` and its settings from `config` (a file of `key: value` lines) */
  opsbot?: { config: string; inbox: string };
  /** a browser's localStorage on this machine (DESIGN.md, Where did my save go?): the `storage` command, a
   *  stand-in for the browser's devtools, reads and writes it. Browser name -> origin
   *  (scheme, host and port) -> key -> value; values are strings, as in a browser. The first
   *  browser is the one `storage` looks in unless --browser names another */
  browser?: BrowserSpec;
  /** TLS certificates on this machine (DESIGN.md, The expired certificate; release flag certQuest): the
   *  `openssl` and `certbot` commands work here, nginx serves the certificate its config names, and curl
   *  checks it (src/sim/tls.ts) */
  tls?: TlsSpec;
  /** the commands a good play types (DESIGN.md, Par): the win card shows the count against it and
   *  the save keeps the best. Never below a reference solution (tests/quests/par.test.ts
   *  plays it) */
  par?: number;
  /** challenge mode (DESIGN.md, Challenge mode): a done quest may be played again with only this
   *  goal sentence (a locale key in the quest's folder), no objectives, no hints and no AI, for a
   *  cosmetic star. Never on an exam or a hustle (the validator refuses it) */
  challenge?: { goal: string };
  /** simulated metrics and logs (ARCHITECTURE.md, The observability simulator): promtool, logcli and
   *  dashboard work on this machine */
  observability?: ObservabilitySpec;
  /** simulated uptime monitors, a log search, on-call incidents and a status page (ARCHITECTURE.md,
   *  The uptime simulator): monitors, logs, incident and statuspage work on this machine */
  uptime?: UptimeSpec;
  /** a chaos shift (DESIGN.md, The chaos shift): incidents arrive on the shift's clock, one minute
   *  per command, and the score is how long a Service kept its endpoints (src/sim/chaos.ts) */
  shift?: ShiftSpec;
}

/** A shift with staged incidents (src/sim/chaos.ts). Deterministic: the clock is the command count. */
export interface ShiftSpec {
  /** the Service whose endpoints are the uptime: "service/<namespace>/<name>" */
  service: string;
  /** how many minutes (commands) the shift lasts; the score is counted over them */
  minutes: number;
  incidents: IncidentSpec[];
}

/**
 * One incident, fired after the command at minute `at`; `say` is a locale key in the quest's folder.
 * Exactly one kind: `node_down` (a worker stops reporting: its pods go Unknown until they are
 * rescheduled), or a broken `deployment` (its pods go to `status` until `until` holds at a rollout;
 * with `rollout` someone rolled out a bad revision, which `kubectl rollout undo` or applying the
 * manifest again reverts).
 */
export interface IncidentSpec {
  id: string;
  at: number;
  say: string;
  node_down?: string;
  deployment?: string;
  status?: 'CrashLoopBackOff' | 'ImagePullBackOff' | 'Error';
  /** why the container last stopped, for kubectl describe pod (OOMKilled, 137) */
  last_state?: { reason: string; exit_code: number };
  /** the bad revision: its image (describe pod) and its change cause (rollout history) */
  rollout?: { image: string; cause: string };
  /** the log lines of a broken pod */
  logs?: string[];
  /** a scenario condition: a rollout (apply, restart) while it holds brings healthy pods back */
  until?: string;
}

/** A machine's TLS certificates (src/sim/tls.ts). `names`: the host names that resolve to this machine
 *  (curl and openssl s_client reach them here). `certs`: the certificates on disk, by the text of their
 *  PEM body (the line between BEGIN and END CERTIFICATE in a file): who they are for, who issued them and
 *  when they are valid, times relative to now as in a file's mtime (-90d 03:12). `subject` defaults to
 *  "CN = " and the first name in `san`, `issuer` to the simulated CA's intermediate. */
export interface TlsSpec {
  names: string[];
  certs: Record<string, { subject?: string; issuer?: string; not_before: string; not_after: string; san: string[] }>;
}

/** localStorage per browser, then per origin (scheme, host and port), then key -> string value. */
export type BrowserSpec = Record<string, Record<string, Record<string, string>>>;

/** Who may be accused, who did it, and what the player must have read before an accusation holds.
 *  A wrong name, or the right one before the evidence is read, is "not proven": it costs nothing
 *  and never says which. */
export interface CaseSpec {
  /** full names as the case files write them ("Lennart Bos") */
  suspects: string[];
  /** one of `suspects` */
  culprit: string;
  /** a scenario condition (opened(...) of the files that prove it); without one, the name is enough */
  proven_when?: string;
}

/** A choice after an NPC's lines (src/core/talk.ts): what it costs or sets, and the reply. */
export interface DialogueChoice {
  text: string;
  lines?: string[];
  karma?: number;
  set_flag?: string;
}

/** A keeper's info screen (src/game/ui/InfoOverlay.ts): locale keys of the NPC, an unaltered logo
 *  used with permission, links the player may tap. Only behind a release flag. */
export interface InfoSpec {
  title: string;
  logo?: { file: string; alt: string };
  paragraphs: string[];
  links?: { url: string; text: string }[];
  /** a text card with a link (a placeholder: the observatory's documentary) */
  card?: { title: string; text: string; link: { url: string; text: string } };
  attribution: string;
  /** added by the build: the logo's same-origin URL in dist/ */
  logoUrl?: string;
}

export interface NpcSpec {
  schema: 1;
  id: string;
  author: Author;
  /** a release flag (src/core/flags.json): the NPC is in a build only while it is on */
  release?: string;
  /** a progress condition: the NPC stands in the world only while it holds (the household downstairs in
   *  the new-game intro, one of three by the player's answers); NPCs that share a slot each have one */
  appears?: string;
  /** keeper (role): her info screen */
  info?: InfoSpec;
  name: string;
  sprite?: { file: string; frame: 16 | 32; source: string; license: 'CC0-1.0' };
  tint?: string;
  spawn: { map: string; slot: string; facing?: 'up' | 'down' | 'left' | 'right' };
  /** intro: also said before a quest's offer, when it holds (src/core/talk.ts) */
  dialogue: { when?: string; lines: string[]; intro?: boolean; choices?: DialogueChoice[] }[];
  /** coach: talking opens the career coach's screen after the lines (DESIGN.md, Career paths) */
  role?: 'coach' | 'keeper';
  /** Set by the build for a world npc with a sheet: a same-origin URL in dist/. */
  spriteUrl?: string;
}

export type LocaleMap = Record<string, string>;

export interface RoadmapSpec {
  schema: 1;
  /** `map`: the town's map; a map named here that content/maps does not have yet is planned */
  /** `from`: a specialty town off the career road, reached from that career town (DESIGN.md,
   *  Kraakwijk); `open_when`: a progress condition its road also needs */
  /** `cafe`: where a lost Tech Leader fight brings the player (a spawn point) and who says it happens to the best of us */
  towns: { id: string; stage: Stage; title: string; map?: string; from?: string; open_when?: string; cafe?: { map: string; point: string; host: string } }[];
  /** `row`: drawn on another branch's row on the Career Trail (the screen holds six rows per town) */
  branches: { id: BranchId; title: string; row?: BranchId }[];
  /** the six career paths chosen at Medior City: title and a one-line pitch (locale keys) */
  paths: { id: PathId; title: string; pitch: string }[];
  nodes: { id: string; branch: BranchId; stage: Stage; title: string; requires: string[] }[];
}

export interface ShopItem {
  id: string;
  title: string;
  description: string;
  price: number;
  requires: string[];
  /** the shops that sell it (shop.yaml shops); default: the Homelab Store */
  at?: string[];
  /** bought again and again, never owned: its effects apply once per purchase (AI credits) */
  consumable?: boolean;
  /** a cosmetic: its id is a piece of content/wardrobe.yaml, and it has no effects (DESIGN.md, Drip) */
  drip?: boolean;
  /** carried in the backpack for a fight (GameState.bag, src/battle/turns.ts): bought again and again, up to BAG_MAX */
  bag?: boolean;
  /** a release flag: sold only while it is on (the loader leaves it out otherwise) */
  release?: string;
  effects: { income_per_quest?: number; hint_boost?: number; tokens?: number };
}

export interface ShopSpec {
  schema: 1;
  /** the counters in the world: a map object of type shop names one with its `shop` property */
  shops: { id: string; title: string; release?: string }[];
  items: ShopItem[];
}

/** The default shop of an item and of a shop object without a `shop` property. */
export const HOMELAB_SHOP = 'homelab';
export const shopsOf = (item: Pick<ShopItem, 'at'>): string[] => item.at ?? [HOMELAB_SHOP];

// ---- drip (schemas/wardrobe.schema.json): what the player can wear (DESIGN.md, Drip)

export type DripSlot = 'top' | 'bottom' | 'shoes' | 'accessory';
export type PaletteColour = PaletteName;

export interface DripPiece {
  id: string;
  slot: DripSlot;
  /** a shape of its slot's layer sheet (src/core/drip.ts SHAPES) */
  shape: string;
  colours: { main: PaletteColour; shade?: PaletteColour; accent?: PaletteColour };
  title: string;
  description: string;
  /** a free basic: everyone owns it from the start */
  free?: boolean;
  /** a line for the hint card while it is worn (the rubber duck): flavour only */
  hint_flavour?: string;
}

export interface WardrobeSpec {
  schema: 1;
  pieces: DripPiece[];
}

// ---- the meme café (schemas/cafe.schema.json): the meme board and the jukebox

export type MemeIcon = 'rack' | 'fire' | 'coffee' | 'duck' | 'terminal' | 'cloud' | 'laptop' | 'pager' | 'bug' | 'check' | 'cross' | 'yaml' | 'clock' | 'cert';

export interface MemeSpec {
  id: string;
  title: string;
  /** one to four panels, each a pixel icon drawn in code and a caption */
  panels: { icon: MemeIcon; text: string }[];
}

export interface TrackSpec {
  id: string;
  title: string;
  artist: string;
  /** beats per minute */
  tempo: number;
  /** notes as text: "C4 E4 G4 - C5", a dash is a rest; parsed by src/core/chiptune.ts, never run */
  notes: string;
}

export interface CafeSpec {
  schema: 1;
  memes: MemeSpec[];
  tracks: TrackSpec[];
}

// ---- badges (schemas/badges.schema.json): DESIGN.md, Badges, certificates and the library

/** An in-world badge (called a certificate before 30 Nov 2026): our own name, themed on a real
 *  exam's topics, never a vendor's. Earned at a study desk's exam, never from a town's boss. */
export interface BadgeSpec {
  id: string;
  /** locale keys: its name, what it covers, and where to get it (shown on its silhouette) */
  title: string;
  description: string;
  where: string;
  stage: Stage;
  /** the exam: a battle quest; winning it grants the badge (core/badges.ts) */
  exam: string;
  /** the study: pages (locale keys) read at a study desk, a map object `study` with `badge: <id>`;
   *  reading to the last page opens the exam */
  study: string[];
  /** its seal: a frame of assets/sprites/badges.png (tools/art/draw-art.mjs) */
  seal: number;
}

/** A title, earned by winning a quest (the local boss): shown in words with the badges,
 *  never as a seal (a title is not a badge from a town's boss: AGENTS.md rule 1). */
export interface TitleSpec {
  id: string;
  title: string;
  description: string;
  where: string;
  quest: string;
  /** a release flag (src/core/flags.ts): the title is listed only while it is on (removed by the loader) */
  release?: string;
}

/** A Tech Leader's badge (Mark, 15 Dec 2026, #160; AGENTS.md rule 1's third exception): beating the leader grants it. */
export interface LeaderBadgeSpec {
  id: string;
  title: string;
  description: string;
  where: string;
  stage: Stage;
  /** the Tech Leader's fight (a battle of kind leader) */
  quest: string;
  /** its seal: a frame of assets/sprites/badges.png */
  seal: number;
  /** a release flag: listed only while it is on (removed by the loader) */
  release?: string;
}

export interface BadgesSpec {
  schema: 1;
  badges: BadgeSpec[];
  titles: TitleSpec[];
  /** the Tech Leaders' badges (release flag worldMap) */
  leaders?: LeaderBadgeSpec[];
}

// ---- certificates (schemas/certificates.schema.json): DESIGN.md, Badges, certificates and the library

/** A certificate: a hands-on terminal exam modelled on a real exam's public objectives, under our own
 *  name (Mark, 1 Dec 2026: CK8A, CK8D, FCSA, FCE). Names are data here, not locale keys. */
export interface CertificateSpec {
  id: string;
  name: string;
  full_name: string;
  /** the real exam and its owner, for the small "modelled on" line */
  modelled_on: { exam: string; owner: string };
  description: string;
  domains: string;
  where: string;
  /** the exam: a terminal quest with exam.minutes; passing it grants the certificate (core/certs.ts) */
  exam: string;
}

export interface CertificatesSpec {
  schema: 1;
  certificates: CertificateSpec[];
}

// ---- companies (schemas/companies.schema.json): DESIGN.md, Senior Metropolis

/** A company in Senior Metropolis that hires the player: our own fictional name, never a real
 *  company's. Winning its interview (a battle quest) hires the player with the company's job
 *  title (the save's `jobs`, core/jobs.ts); its assignments are quests whose available_when asks
 *  hired("<id>"). */
export interface CompanySpec {
  id: string;
  /** locale keys: the company's name, one line on what it does, and the job title it hires for */
  name: string;
  pitch: string;
  title: string;
  /** the building: its interior map */
  map: string;
  /** the hiring interview: a battle quest */
  interview: string;
  /** the assignment chain, in order: quests that need the job */
  assignments: string[];
}

export interface CompaniesSpec {
  schema: 1;
  companies: CompanySpec[];
}

// ---- the arcade (schemas/arcade.schema.json): DESIGN.md, Senior Metropolis, The arcade

/** One card of Shell Sprint: a task in words, the command that does it, and look-alikes. Commands
 *  are the same in every language, so they are literal text; the task is a locale key. */
export interface ArcadeCardSpec {
  id: string;
  task: string;
  answer: string;
  decoys: string[];
}

/** A cabinet's game: a map object `arcade` with `game: <id>` opens it (core/arcade.ts). */
export interface ArcadeGameSpec {
  id: string;
  title: string;
  intro: string;
  /** cards per run */
  rounds: number;
  cards: ArcadeCardSpec[];
}

/** A puzzle of One-liner or Reverse (core/oneliner.ts). Commands are literal, the same in every
 *  language. `expect` is what `answer` prints on the game's tree (the validator runs it); `also`
 *  are other lines that print the same there and on the twin, shown after a pass. */
export interface TypedPuzzleSpec {
  id: string;
  /** locale key: the task in words (One-liner; optional for Reverse, where it is a nudge) */
  task?: string;
  /** Reverse: the files shown as the input, paths relative to the home folder */
  show?: string[];
  answer: string;
  expect: string;
  also?: string[];
}

/** A typed cabinet: One-liner (a task in words) or Reverse (an input and the output of a hidden
 *  pipeline). The player types a command line; the simulator runs it on `tree`, and again on the
 *  tree with `twin` laid over it, so a line that only echoes the answer does not pass. */
export interface TypedGameSpec {
  id: string;
  title: string;
  intro: string;
  rounds: number;
  mode: 'oneliner' | 'reverse';
  /** the files, paths relative to the home folder (/home/player), contents as text */
  tree: Record<string, string>;
  /** files laid over the tree for the second, unseen run: other contents, same shape */
  twin: Record<string, string>;
  puzzles: TypedPuzzleSpec[];
}

/** A level of Boundary (core/boundary.ts): a dataset, the hidden neurons it allows, the test loss
 *  to get under, and settings that clear it (the validator trains them). */
export interface BoundaryLevelSpec {
  id: string;
  data: 'camps' | 'ring' | 'corners' | 'bands' | 'spiral';
  /** locale key: what the level asks, in words */
  task: string;
  budget: number;
  target: number;
  reference: { features: ('x' | 'y' | 'x2' | 'y2' | 'xy' | 'r')[]; neurons: number; activation: 'tanh' | 'relu' | 'sigmoid'; rate: number; presses: number };
}

/** Boundary: train a tiny network to separate two colours, level by level (DESIGN.md, The arcade). */
export interface BoundaryGameSpec {
  id: string;
  title: string;
  intro: string;
  mode: 'boundary';
  levels: BoundaryLevelSpec[];
}

export type AnyArcadeGame = ArcadeGameSpec | TypedGameSpec | BoundaryGameSpec;
export const isTypedGame = (g: AnyArcadeGame): g is TypedGameSpec => 'puzzles' in g;
export const isBoundaryGame = (g: AnyArcadeGame): g is BoundaryGameSpec => 'levels' in g;

export interface ArcadeSpec {
  schema: 1;
  games: AnyArcadeGame[];
}

// ---- the test route (schemas/tester.schema.json; docs/how-to/test-route.md, src/core/tester.ts)

/** A place the test route jumps to: a spawn object on a map. */
export interface TesterPlaceSpec {
  id: string;
  title: string;
  map: string;
  point: string;
  /** a release flag (src/core/flags.json): the place is listed only while it is on */
  release?: string;
}

/** A feature the test route opens directly: exactly one of quest (practice run) or arcade.
 *  `challenge` (with a quest whose scenario has one): the practice run opens in challenge mode. */
export interface TesterFeatureSpec {
  id: string;
  title: string;
  quest?: string;
  arcade?: string;
  challenge?: true;
  /** a release flag (src/core/flags.json): the feature is listed only while it is on */
  release?: string;
}

export interface TesterSpec {
  schema: 1;
  places: TesterPlaceSpec[];
  features: TesterFeatureSpec[];
}

// ---- the library (schemas/library.schema.json): further reading per topic, and the magazine table

/** open: an openly licensed free edition; free: free to read, all rights reserved; paid: a book to buy or borrow */
export type BookAccess = 'open' | 'free' | 'paid';

/** A real book or documentation. Title, author and source are proper names, shown as published in
 *  both languages; `why` is ours, in both. Every claim here is checked against the source. */
export interface BookSpec {
  id: string;
  title: string;
  author: string;
  /** the names are the editors (shown with "(eds.)") */
  editors?: boolean;
  /** the publisher and year of the edition named, or the site that keeps it: proper names only */
  source: string;
  access: BookAccess;
  /** the free edition's licence as its notice says it (open only) */
  licence?: string;
  /** where the free edition is, as plain text (a domain, never a link: the game opens none) */
  where?: string;
  why: string;
}

/** A short quote from documentation whose licence allows it, with its attribution; `note` is ours. */
export interface NuggetSpec {
  id: string;
  /** verbatim, in the source's language */
  quote: string;
  source: string;
  licence: string;
  where: string;
  note: string;
}

export interface ShelfSpec {
  id: string;
  title: string;
  books: BookSpec[];
  nuggets?: NuggetSpec[];
}

/** An in-world headline for the magazine table: our own voice, no real company, no date. */
export interface MagazineSpec {
  id: string;
  headline: string;
  text: string;
}

export interface LibrarySpec {
  schema: 1;
  shelves: ShelfSpec[];
  magazines: MagazineSpec[];
}

// ---- battles (schemas/battle.schema.json): an encounter in which someone questions the player

/** exam: a badge's exam (content/badges.yaml), asked by an examiner. */
/** leader: a town's Tech Leader (docs/explanation/world-map.md; release flag worldMap): a knock-out
 *  fight with a `leader` block, won when the leader's meter reaches 0. */
export type BattleKind = 'design' | 'incident' | 'stakeholder' | 'exam' | 'guardian' | 'leader';
/** best = full credit, fair = half, weak = none. */
export type Grade = 'best' | 'fair' | 'weak';

/**
 * What kind of move an answer card is, shown as a label on the card (DESIGN.md, Battles: Moves).
 * Content may set it per card or per round; without it the screen derives one from the round
 * (src/battle/fight.ts). A label says what the move does, never whether it is right.
 */
export type MoveType =
  | 'diagnose'
  | 'mitigate'
  | 'escalate'
  | 'communicate'
  | 'negotiate'
  | 'document'
  | 'design'
  | 'ask'
  | 'estimate'
  | 'review'
  | 'plan';

export interface BattleOption {
  id: string;
  text: string;
  grade: Grade;
  why: string;
  /** the move's label; every option of a round sets one or none does */
  move?: MoveType;
  /** a best option that lands as a critical hit when picked (looks only: the meters are the same) */
  crit?: boolean;
}

interface RoundBase {
  id: string;
  /** what the attacker says before the question: context, then the question */
  prompt: string[];
  /** the opponent's move this turn, a short line shown above the question ("Error rate climbs to 31%!") */
  attack?: string;
  /** the move label of every card in this round, unless a card sets its own */
  move?: MoveType;
  /** pressure a perfect answer removes */
  stakes: number;
  /** confidence a fully wrong answer costs (default: stakes) */
  cost?: number;
  /** a practice round: only in the long version, played after the battle is won (Mark, 30 Nov 2026, #58) */
  extra?: boolean;
}

/** Pick the best trade-off, where an option is a choice together with its reason. */
export interface TradeoffRound extends RoundBase {
  type: 'tradeoff';
  options: BattleOption[];
}

/** Spot the flaw in a proposal shown on the whiteboard. */
export interface FlawRound extends RoundBase {
  type: 'flaw';
  proposal: string[];
  options: BattleOption[];
}

/** Choose what to ask first; pick is how many questions the player may ask. */
export interface ClarifyRound extends RoundBase {
  type: 'clarify';
  pick?: number;
  options: BattleOption[];
}

/** Put steps in order. Listed order is correct; equal ranks may come in either order. */
export interface OrderRound extends RoundBase {
  type: 'order';
  items: { id: string; text: string; why: string; rank?: number; move?: MoveType }[];
  /** a perfect order lands as a critical hit (looks only) */
  crit?: boolean;
}

/** Back-of-envelope: pick the range that holds the estimate. Ranges ascend and touch. */
export interface EstimateRound extends RoundBase {
  type: 'estimate';
  value: number;
  working: string;
  options: (BattleOption & { min: number; max?: number })[];
}

/**
 * Type one command line at a `$` prompt (docs/explanation/world-map.md, Questions and tasks). Graded
 * by comparing words, never by running it (src/battle/score.ts commandWords): `accept` lines are
 * full credit, `fair` lines half; anything else none. The first `accept` line is the answer shown.
 */
export interface CommandRound extends RoundBase {
  type: 'command';
  accept: string[];
  fair?: string[];
  /** why the answer is what it is: shown after every answer */
  why: string;
  /** why a fair line is only half right: shown after a fair answer, before `why` */
  fair_why?: string;
}

export type BattleRound = TradeoffRound | FlawRound | ClarifyRound | OrderRound | EstimateRound | CommandRound;

/** A Tech Leader's fight (kind leader; docs/explanation/world-map.md, Tech Leader battles). */
export interface BattleLeader {
  /** where a lost fight sends the player: a spawn point in the last town */
  retreat: { map: string; point: string };
  /** a line the leader says when their meter falls to `at` percent of full or below (1 to 99) */
  phases?: { at: number; line: string }[];
}

/**
 * A status the opponent's move puts on the player (src/battle/turns.ts, the turn layer; docs/explanation/
 * world-map.md, The fight is turn-based). Our own words: rattled (after a curveball: the next miss costs half
 * again), fatigue (on-call fatigue: Confidence drains each turn and the player is slower).
 */
export type MoveStatus = 'rattled' | 'fatigue';

/** One of the opponent's moves in a turn-based fight: it acts once a turn, in speed order. */
export interface OpponentMove {
  id: string;
  /** the move's name, shown on the caption ("Production incident") */
  name: string;
  /** what the opponent says or does as it uses the move */
  line: string;
  /** Confidence it costs the player: power times the modifier (1, or PHASE_BOOST from the leader's second phase) */
  power: number;
  /** a status it puts on the player */
  status?: MoveStatus;
  /** used only from this phase of a leader's fight on (2: after the first phase line) */
  phase?: number;
}

/** A turn-based fight's opponent (the turn layer, release flag worldMap): its speed and its moves, used in turn. */
export interface BattleTurns {
  /** the opponent's speed; the faster side acts first in a turn (the player's is PLAYER_SPEED, src/battle/turns.ts) */
  speed: number;
  moves: OpponentMove[];
}

export type BattleTrigger =
  | { kind: 'npc' }
  | { kind: 'pager'; when: string; chance: number }
  | { kind: 'gate'; town: string };

export interface BattleOpponent {
  /** the name on the opponent's plate (default: the giver's name; an incident must name its system) */
  name?: string;
  /** the label of the opponent's meter, e.g. "Scope" or "Error rate" (default: by kind) */
  meter?: string;
  /** the line that opens the fight (default: by kind, with the opponent's name) */
  encounter?: string;
}

/** The battle scene's backdrops (schemas/battle.schema.json; tools/art/backdrop.mjs BACKDROPS draws each). */
export const BATTLE_BACKDROPS = ['ops', 'delivery', 'cloud', 'deploy', 'road', 'city'] as const;
export type BattleBackdrop = (typeof BATTLE_BACKDROPS)[number];

export interface BattleSpec {
  schema: 1;
  kind: BattleKind;
  attacker: string;
  intro: string[];
  trigger: BattleTrigger;
  meters?: { confidence?: number; pressure?: number };
  /** a boss fight: like an exam it may run longer than MAX_ROUNDS */
  boss?: boolean;
  /** who or what the player is up against, as the fight shows it; every field has a default */
  opponent?: BattleOpponent;
  rounds: BattleRound[];
  /** a Tech Leader's fight: knock-out rules, phases and the way back to town (kind leader only) */
  leader?: BattleLeader;
  /** the opponent of a turn-based fight (the turn layer, release flag worldMap): its speed and moves; a
   *  leader or an interview without one uses its kind's defaults (src/battle/turns.ts) */
  turns?: BattleTurns;
  /** the battle scene's backdrop behind a turn-based fight (tools/art/backdrop.mjs; DESIGN.md, The battle scene,
   *  Backdrops); without it a Tech Leader's fight shows the server room and an interview the office */
  backdrop?: BattleBackdrop;
  hints?: { id: string; round?: string; when: string; text: string }[];
  /** concede: on a win, the opponent's own words before the outro (it gives in: Vonk's apology) */
  outro: { won: string[]; lost: string[]; concede?: string[] };
}

export interface QuestEntry {
  id: string;
  quest: QuestSpec;
  /** a terminal quest has a scenario, a battle quest a battle; never both */
  scenario?: ScenarioSpec;
  battle?: BattleSpec;
  npc?: NpcSpec;
  /** Set by the build for a quest that ships its own sprite: a same-origin URL in dist/. */
  spriteUrl?: string;
}

export interface Credit {
  name: string;
  handle?: string;
  url?: string;
  for: string[];
}

/** Everything the game needs, bundled as JSON at build time (virtual:nines-content). */
/** debian (apt), alpine (apk) or rhel: an enterprise-Linux-like machine with dnf, yum and rpm,
 *  generically named (Nines Enterprise Linux), never a vendor's (DESIGN.md, RHEL-like machines). */
export type Distro = 'debian' | 'alpine' | 'rhel';

/** One package as built for one distro (content/packages.yaml). */
export interface PackageBuild {
  /** the package's name on this distro, when it differs */
  name?: string;
  version: string;
  /** installed size in kB */
  size: number;
  depends?: string[];
  /** other names this build answers to (dnf install vim installs vim-enhanced, as on a real
   *  enterprise Linux, whose vim-enhanced provides vim) */
  provides?: string[];
  /** the rpm repository it comes from (dnf's Repository column): baseos, appstream or extras */
  repo?: string;
}

export interface PackageSpec {
  summary: string;
  essential?: boolean;
  /** simulator commands this package provides */
  commands: string[];
  debian?: PackageBuild;
  alpine?: PackageBuild;
  rhel?: PackageBuild;
  /** the service it runs (httpd, firewalld): installing it adds the unit, stopped and disabled */
  service?: { name: string; description: string };
  /** folders the package creates (httpd's /var/www/html) */
  dirs?: string[];
}

export interface DistroSpec {
  pretty: string;
  codename: string;
  mirror: string;
  base: string[];
}

/** content/packages.yaml: what the simulated apt and apk install from (src/sim/pkg.ts). */
export interface PackageCatalog {
  schema: 1;
  distros: Record<Distro, DistroSpec>;
  packages: Record<string, PackageSpec>;
}

export interface ContentBundle {
  /** content/packages.yaml */
  packages: PackageCatalog;
  /** Merged strings: global keys as written, quest keys as quest.<id>.<key>, npc keys as npc.<id>.<key>. */
  locales: Record<LocaleId, LocaleMap>;
  quests: QuestEntry[];
  npcs: NpcSpec[];
  roadmap: RoadmapSpec;
  shop: ShopSpec;
  wardrobe: WardrobeSpec;
  cafe: CafeSpec;
  /** content/badges.yaml: the badges, their studies and exams, and the titles */
  badges: BadgesSpec;
  /** content/certificates.yaml: the certificates and their hands-on exams */
  certificates: CertificatesSpec;
  /** content/library.yaml: the library's shelves (further reading) and its magazine table */
  library: LibrarySpec;
  /** content/companies.yaml: Senior Metropolis's employers, their interviews and assignments */
  companies: CompaniesSpec;
  /** content/arcade.yaml: the arcade's cabinets and their cards */
  arcade: ArcadeSpec;
  /** content/tester.yaml: the hidden test route's places and features (src/core/tester.ts) */
  tester: TesterSpec;
  /** content/wild-encounters.yaml: the battles with a flagged "A wild ... appeared!" opening line,
   *  as locale keys wild.<quest> (release flag wildEncounters, src/core/flags.ts); empty without it */
  wild: string[];
  credits: Credit[];
  /** Tiled maps from content/maps (see MapEntry below). */
  maps: MapEntry[];
}

export const questKey = (questId: string, key: string): string => `quest.${questId}.${key}`;
export const npcKey = (npcId: string, key: string): string => `npc.${npcId}.${key}`;

// ---- maps (schemas/map.schema.json): Tiled maps saved as JSON, tilesets embedded

export type TileLayerName = 'ground' | 'detail' | 'props' | 'above' | 'collision';
export type MapObjectType = 'spawn' | 'terminal' | 'battle' | 'door' | 'shop' | 'sign' | 'wardrobe' | 'board' | 'jukebox' | 'taxi' | 'study' | 'bookcase' | 'magazines' | 'arcade' | 'ctf' | 'cab' | 'lane';

export interface TiledProperty {
  name: string;
  type: string;
  value: string | boolean | number;
}

export interface TiledObject {
  id?: number;
  name: string;
  type: MapObjectType;
  x: number;
  y: number;
  width?: number;
  height?: number;
  rotation?: number;
  visible?: boolean;
  point?: boolean;
  properties?: TiledProperty[];
}

export interface TiledTileLayer {
  type: 'tilelayer';
  name: TileLayerName;
  id?: number;
  width: number;
  height: number;
  opacity?: number;
  visible?: boolean;
  x?: number;
  y?: number;
  data: number[];
}

export interface TiledObjectLayer {
  type: 'objectgroup';
  name: 'objects';
  id?: number;
  draworder?: 'topdown' | 'index';
  opacity?: number;
  visible?: boolean;
  x?: number;
  y?: number;
  objects: TiledObject[];
}

export interface TiledTileset {
  firstgid: number;
  name: string;
  /** relative to the map file in content/maps/ */
  image: string;
  imagewidth: number;
  imageheight: number;
  tilewidth: 16;
  tileheight: 16;
  columns: number;
  tilecount: number;
  margin?: 0;
  spacing?: 0 | 1;
  tiles?: { id: number; properties: TiledProperty[] }[];
}

export interface TiledMap {
  type: 'map';
  version?: string;
  tiledversion?: string;
  orientation: 'orthogonal';
  renderorder?: 'right-down';
  infinite: false;
  compressionlevel?: number;
  width: number;
  height: number;
  tilewidth: 16;
  tileheight: 16;
  nextlayerid?: number;
  nextobjectid?: number;
  backgroundcolor?: string;
  /** release: a release flag (src/core/flags.json); the map is in a build only while it is on */
  properties?: { name: 'release'; type: 'string'; value: string }[];
  layers: (TiledTileLayer | TiledObjectLayer)[];
  tilesets: TiledTileset[];
}

export interface MapEntry {
  /** the file name without .json */
  id: string;
  map: TiledMap;
  /** Set by the build: tileset name -> a same-origin URL in dist/. */
  images?: Record<string, string>;
}

// ---- the observability simulator (src/sim/obs; ARCHITECTURE.md, The observability simulator)

/** A label set of a series or a log stream. */
export type ObsLabels = Record<string, string>;

/** From `at` on (a time relative to the terminal opening, "-15m"), a series runs differently. */
export interface ObsChangeSpec {
  at: string;
  rate?: number;
  value?: number;
  factor?: number;
  p50?: number;
  p99?: number;
}

export interface ObsSeriesSpec {
  metric: string;
  type: 'counter' | 'gauge' | 'histogram';
  labels?: ObsLabels;
  /** counter: increase per second; histogram: observations per second */
  rate?: number;
  /** gauge: its value */
  value?: number;
  /** histogram: bucket bounds; +Inf is added */
  buckets?: number[];
  p50?: number;
  p99?: number;
  wobble?: number;
  /** the series exists from then on (default -6h) */
  from?: string;
  changes?: ObsChangeSpec[];
}

/** A change to every series of `metric` whose labels include `labels`. `from`/`to`: offsets into a replay window. */
export interface ObsEffectSpec {
  metric: string;
  labels?: ObsLabels;
  factor?: number;
  rate?: number;
  value?: number;
  p50?: number;
  p99?: number;
  from?: string;
  to?: string;
}

export interface ObsLogLineSpec {
  text: string;
  at?: string;
  every?: string;
  from?: string;
  to?: string;
}

export interface ObsIncidentSpec {
  id: string;
  when?: string;
  after?: number;
  since?: string;
  until?: string;
  effects?: ObsEffectSpec[];
  logs?: { labels: ObsLabels; every: string; text: string }[];
  files?: Record<string, string>;
  say?: string;
}

export interface ObsPanelSpec {
  id: string;
  title: string;
  expr: string;
  unit?: 's' | 'ms' | 'percent' | 'reqps' | 'short';
  legend?: string;
}

export interface ObservabilitySpec {
  /** seconds of metric time per command (default 60) */
  step?: number;
  metrics: { port?: number; service?: string; rules_dir?: string; series: ObsSeriesSpec[] };
  logs?: { port?: number; service?: string; api_prefix: string; addr_env?: string; streams: { labels: ObsLabels; lines: ObsLogLineSpec[] }[] };
  dashboard?: { title: string; range?: string; panels: ObsPanelSpec[] };
  incidents?: ObsIncidentSpec[];
  replay?: Record<string, { duration: string; effects?: ObsEffectSpec[] }>;
  /** the dashboards server and its command-line tool, gcx (src/sim/shell/gcx.ts): only a machine with
   *  this has gcx. Its product's names live here, in content behind the release flag, never in code. */
  cli?: ObsCliSpec;
  /** an alert manager next to the metrics server (amtool, src/sim/shell/amtool.ts): only a machine with
   *  this has amtool; it receives the firing alerts of the loaded rules */
  alertmanager?: { port?: number; service?: string };
}

/** The dashboards server's CLI as a scenario sets it up (ARCHITECTURE.md, The observability simulator). */
export interface ObsCliSpec {
  /** where the dashboards server answers (default 3000) */
  port?: number;
  /** the API group its resources carry: a dashboard is dashboard.<group>/v1 */
  api_group: string;
  /** the name of the tool gcx replaced: it answers the commands both have (config, resources, version) */
  legacy?: string;
  /** the context in the tool's config file (default: the machine's host name) */
  context?: string;
  /** its data sources: one for the metrics server, one for the log server; `type` is also the
   *  subcommand (gcx datasources <type> query) */
  datasources: { uid: string; name: string; type: string; serves: 'metrics' | 'logs' }[];
}

// ---- the uptime simulator (src/sim/uptime.ts; ARCHITECTURE.md, The uptime simulator)

/** A machine's uptime monitors, logs, incidents and status page: plain data, nothing reaches a network. */
export interface UptimeSpec {
  /** seconds between two checks of a monitor (default 30) */
  interval?: number;
  /** where the checks run from, three letters each (default ams, fra, nyc) */
  regions?: string[];
  monitors: UptimeMonitorSpec[];
  /** log lines the log search finds, from several sources */
  logs?: UptimeLogSpec[];
  /** on-call incidents, opened by a monitor that is down when the terminal opens */
  incidents?: UptimeIncidentSpec[];
  statuspage?: StatusPageSpec;
}

export interface UptimeMonitorSpec {
  /** what the commands call it: lower case, digits and hyphens */
  id: string;
  name: string;
  /** the address it checks: a .invalid host, so it can never be a request */
  url: string;
  /** a condition: the check passes while it holds (default: always) */
  up_when?: string;
  /** what a failed check says ("502 Bad Gateway", "connection refused") */
  error?: string;
  /** down when the terminal opens, since this long ago ("-6m") */
  down_since?: string;
  /** response time of a passing check, in ms (default 150) */
  ms?: number;
  /** above this many ms a passing check counts as slow: degraded (default 1000) */
  threshold?: number;
  /** paused by someone, with the reason the list shows ("maintenance window") */
  paused?: string;
}

export type UptimeLevel = 'debug' | 'info' | 'warn' | 'error' | 'fatal';

/** One log line, or one every `every` from `from` to `to` (relative times: "-40m"; to defaults to now). */
export interface UptimeLogSpec {
  source: string;
  level: UptimeLevel;
  text: string;
  at?: string;
  every?: string;
  from?: string;
  to?: string;
  /** only while this monitor is down (its down time, before and after the terminal opened) */
  while_down?: string;
  /** more fields a search can match (status: 502, user: checkout) */
  fields?: Record<string, string | number>;
}

export interface UptimeIncidentSpec {
  /** what incident ack and resolve take: digits */
  id: string;
  /** the monitor that opened it; it is open when the terminal opens */
  monitor: string;
  /** commands without an acknowledgement before it goes to the next person on call (default: never) */
  escalate_after?: number;
  /** who is next on call (default "the next person on call") */
  escalate_to?: string;
  /** a locale key of the quest, said in the terminal when it escalates */
  say?: string;
  /** it resolves itself once its monitor passes again, as the vendor's monitors do (default: only by hand) */
  auto_resolve?: boolean;
  /** a locale key of the quest, said in the terminal when it resolves itself */
  resolved_say?: string;
}

export interface StatusPageSpec {
  title: string;
  /** a .invalid address, shown only */
  url: string;
  /** what the page lists, each with the monitor behind it */
  components: { name: string; monitor?: string }[];
}
