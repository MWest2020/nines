# Nines architecture

Nines is a static browser game that later ships as an Android app. The player walks a career
trail in a top-down pixel world and fixes simulated machines in an in-game terminal. This
document is the Architect's part of the brief: the modules, the terminal simulator, battles,
the condition language, the content schemas, saves, i18n, offline loading and the Android build.

Principles, in priority order:

1. **Content drives a small engine.** Quests, NPCs, dialogue, machines and win conditions are
   YAML in `/content`. The engine knows a fixed set of commands and facts; content combines
   them. Contributors never write JavaScript.
2. **Nothing leaves the device unless the player opts in.** Today the game makes no network
   calls at runtime: no tracking, no analytics, no ads. Saves live in `localStorage`. Content is
   bundled at build time. Since 27 Nov 2026 (AGENTS.md, rule 3) an optional online feature such
   as share-my-progress may come, opt-in and documented here before it ships.
3. **Pure core, thin shell.** The simulator, the condition language, saves and i18n are pure
   TypeScript with no DOM or Phaser imports, so they are unit-tested in Node. Phaser and the
   DOM only render and collect input.
4. **Boring and auditable.** Few dependencies, exact pins, short files, no code generation at
   runtime (`eval`, `new Function`), and checks in CI for the rules that matter.

## Modules

```
src/
  rules/          the condition language (pure)
    expr.ts         lexer, parser, type checker, evaluator
    registries.ts   which facts content may ask about, with their types
  sim/            the terminal simulator (pure)
    base.ts         the shared base machine: /etc, users, logins, the uptime
    time.ts         time relative to the player's now: SimClock, time tokens, strftime, the story's day
    state.ts        SimState and createState(scenario, carried flags)
    vfs.ts          filesystem queries and changes, globbing, disk usage
    path.ts, size.ts  path and size helpers
    ci.ts           the "nines-ci" pipeline validator
    cloud.ts        the simulated cloud account: resources, the catalogue and the bill, IAM,
                    security-group rules
    facts.ts        SCENARIO_FACTS implemented over SimState
    check.ts        fair grading of free text (an objective's `check`), with a note on what is wrong
    unknown.ts      the dev-only list of commands players typed that no machine has
    pkg.ts          the package manager's bookkeeping: distro, installed packages, which commands they bring
    shell/parse.ts  command line and flag parser: words, quotes, $VARS, | ; && ||, > >> < 2> 2>&1
    shell/util.ts   what commands share: the signature, flags, usage lines, the machine's clock
    shell/commands.ts  files, services, git, help and man; COMMANDS gathers every module
    shell/basic.ts  the base shell: whoami, id, hostname, uname, env, echo, date, uptime, head,
                    wc, sort, uniq, find, history, which
    shell/procs.ts  logins and processes: who, w, last, ps, kill, pkill, killall, logout
    shell/nginx.ts  nginx -t|-T|-v|-s and the config test systemctl runs before starting nginx
    shell/kubectl.ts  kubectl against the stored cluster model; a pod's node, the scheduler skipping
                    a node that is down or cordoned (place), a chaos shift's breaks in health()
    chaos.ts        a chaos shift (scenario `shift`): the clock is the command count, incidents
                    fire after their minute (a node down, a Deployment broken until a rollout
                    heals it), each minute samples the Service's endpoints for the score
    shell/cloud.ts  `cloud`, our own provider-agnostic cloud CLI, on SimState.cloud
    obs/promql.ts   a PromQL subset, parsed and evaluated over series that are functions of time
    obs/logql.ts    a LogQL subset: stream selectors, line filters, logfmt and json, label filters,
                    count_over_time and rate
    obs/series.ts   the scenario's series and log lines as functions of time (counters integrated
                    exactly, histograms with buckets), shaped by changes and effects
    obs/rules.ts    rule files checked as `promtool check rules` checks them
    obs/init.ts, obs/clock.ts  SimState.obs: the metric clock (step seconds per command),
                    incidents, loaded rules and alert states, replays, what the player queried
    shell/observe.ts  promtool, logcli, dashboard, and the HTTP APIs curl reaches on localhost
    shell/tofu.ts   `tofu` (and `terraform`, the same command): OpenTofu's CLI, init, plan
                    (-refresh-only for drift), apply with its "yes", import, state, fmt, validate
    tofu/hcl.ts     a small HCL parser (*.tf) with HCL's own error summaries, and the ╷│╵ frame
    tofu/config.ts  the root module: blocks and arguments checked as OpenTofu checks them,
                    variables, locals, references and outputs evaluated
    tofu/engine.ts  OpenTofu's model: state by address, refresh and drift, the plan, apply
    tofu/render.ts  plans, drift, state and outputs as OpenTofu prints them
    tofu/schema.ts  the fictional provider nines/nines: one resource type per cloud kind
    tofu/fmt.ts     `tofu fmt`'s layout
    session.ts      run a line, save a file, evaluate events, hints, objectives
    shell/pkgcmds.ts  apt, apt-get, apt-cache and dpkg (Debian-like), apk (Alpine-like)
    shell/dnf.ts    dnf and yum (one tool) and rpm's queries on an enterprise-Linux-like machine (rhel)
    admin.ts        an RHCSA-style machine's state: users and groups (in /etc/passwd and /etc/group),
                    modes, owners, ACLs, SELinux contexts and rules, firewalld, cron
    ansible.ts      Ansible: ansible.cfg, INI and YAML inventories, patterns, playbooks, templating,
                    when, the modules on the scenario's nodes, the PLAY RECAP
    shell/admin.ts  useradd, usermod, groupadd, passwd, id, chmod, chown, setfacl, getfacl, SELinux's
                    commands, firewall-cmd, crontab, at, hostnamectl, nmcli
    shell/storage.ts  lsblk, LVM, mkfs, mount, umount, findmnt, blkid, tar, gzip
    shell/ansible.ts  ansible, ansible-playbook, ansible-inventory, ansible-doc
    shell/rc.ts     the player's own shell: alias expansion, functions, ~/.bashrc and ~/.zshrc lines,
                    the prompt's escapes (PS1, PROMPT), alias, unalias, type, chsh, test, source, zsh
    shell/files.ts  writing files (redirection, tee, touch, mkdir, rmdir, cp), cut, export, unset, true, false
    shell/text.ts   tr and a small sed (s, p, d, q, = with line, $, /regex/ and range addresses)
    shell/extras.ts what packages bring: tree, jq, curl and wget (this machine only), htop, ncdu, rg,
                    netstat, ifconfig, route, neofetch, cowsay, sl; ip and ss on every machine
    tls.ts          release flag certQuest: TLS on a machine (scenario `tls`): certificates by PEM body,
                    what the running nginx loaded, a client's verdict (expired, chain, name), the
                    simulated CA's http-01 check through the loaded nginx config (The expired certificate)
    shell/tls.ts    release flag certQuest: openssl (s_client, x509, version) and certbot (certificates,
                    renew, certonly --webroot) over tls.ts and /etc/letsencrypt
    session.ts      run a command list, answer a question (sudo's password, apt's [Y/n]), save a
                    file, evaluate events, hints, objectives
  battle/         battles: someone questions the player (pure)
    engine.ts       BattleState, rounds, meters, retry, hints
    score.ts        scoring per question type, perfect and worst answers, explanations
    seed.ts         seeded hash, PRNG and shuffle (no Math.random)
    triggers.ts     pager rolls and town gates; whether a gate's town has a map yet
    screen.ts       what the battle screen shows: phases, picks, transcript, whiteboard, debrief
    fight.ts        the fight's names: opponent (name, meter label, opening line) with defaults,
                    attack lines, move labels, hit kinds, the incident screen's graph
  core/           game rules without rendering (pure)
    i18n.ts         t(key, params), locale choice
    save.ts         save format, versioning, migrations
    progress.ts     PROGRESS_FACTS implemented over the saved game
    game.ts         money, XP, quest completion, shop purchases, the Career Trail's state, hustles
    choice.ts       a dialogue choice's karma and flag
    karma.ts        karma, the meter, fines, the agency, community service, the seeded risk roll,
                    the contractor's multipliers
    tokens.ts       AI tokens: hints cost a token and scale a quest's reward
    persist.ts      the save slot over a key-value storage; never writes over a newer save
    talk.ts         what an NPC says, from the save
    drip.ts         the outfit: what may be worn, wearing it, fitting a loaded save, composing the
                    player's sheet from the drip layers (DESIGN.md, Drip)
    version.ts      the build's version as the menu shows it ("Nines 0.1.0 (7)")
    palette.ts      the palette by name (the art script has the same table; a test checks)
    ctf.ts          the CTF board in Kraakwijk: its columns, squares (quests with ctf), taken ones, the score
    taxi.ts         the taxi between town stands: destinations, the fare, never past a shut gate;
                    lines (Ctrl+Cab, the night bus to Kraakwijk), each with its stops, fare and arrival
    tester.ts       the hidden test route (docs/how-to/test-route.md), test builds only (#68:
                    NINES_TEST_ROUTE, TEST_ROUTE_BUILD): its switch outside the save, the list from
                    content/tester.yaml (places to jump to, features to open as a practice run that
                    changes no progress), its pages
    certs.ts        certificates (CK8A, CK8D, FCSA, FCE): a hands-on exam passed grants one; the
                    Certificates tab's view (DESIGN.md, Badges, certificates and the library)
    badges.ts       badges (called certificates until 30 Nov 2026): reading a study, granting a badge or
                    title when its quest is won, fitting a loaded save, the Badges screen's view
                    (DESIGN.md, Badges, certificates and the library)
    paywall.ts      the supporter gate (on since 2 Dec 2026; flags in paywall.json): which towns are
                    behind it, who passes (early players, an unlock)
    unlock.ts       the save's supporter unlock and the web unlock code (Ed25519, checked offline)
    billing.ts      how the unlock is bought: the Billing interface, no store, a mock Play store, the
                    website's code
    flags.ts        release flags (flags.json): wildEncounters, Mark's "A wild ..." lines (Battles);
                    cloudSave, off: no cloud save yet (content asks release("cloudSave"));
                    observatory, off: flagged content left out (Release flags in content);
                    mobileTerminal, on (11 Dec 2026): the terminal on a phone (The Phaser layer, TerminalOverlay)
                    newGameIntro, on (12 Dec 2026): the new-game intro (The new-game intro, below)
                    certQuest, off: the expired certificate (The expired certificate, below)
    camera.ts       why the scan view's camera failed, its line, and the routes that need no camera
    chiptune.ts     the jukebox's note text parsed into pitches and timings
    arcade.ts       Shell Sprint: a seeded deal of cards, the speed bonus, the best score per game
    boundary.ts     Boundary: a tiny seeded network (features, one hidden layer, gradient steps),
                    five datasets of our own, the loss, the decision field, a level's points
    oneliner.ts     One-liner and Reverse: a typed line run by the simulator on a cabinet's file
                    tree and its unseen twin, graded on output (spacing evened out), the points, a
                    seeded deal of puzzles
    challenge.ts    challenge mode: which quests have one, the goal line, the star kept once per
                    quest (`stars`), the Stars tab's rows (DESIGN.md, Challenge mode)
    intro.ts        the new-game intro (release flag newGameIntro): the answers (a name, Nines by
                    default; boy, girl or rather not say; an age), cleaned and kept in the save; who
                    waits downstairs (householdFor: mom under 18 and for rather not say, from 18 a
                    boy's wife or a girl's husband); who sees the intro
  world/          the map as a grid (pure)
    grid.ts         collision, objects (signs cover rectangles), facing, steps, reachability, gates
                    (closedGates, openMaps), what using a tile does (usableAt), a terminal's rack;
                    the validator uses it too
    signs.ts        which tiles are signs and doors (per sheet), Dutch name plates, the rack and
                    host name schemes (DESIGN.md, Signs and doors; Racks and hosts)
  terminal/       the terminal's input line without the DOM (pure)
    history.ts      up/down history with the line being typed kept as a draft
    complete.ts     Tab completion: the commands this machine has (installed packages), subcommands,
                    units, deployments, package names, paths; after |, ;, && and ||
    editor.ts       the friendly editor's buffer: tab lines and the gutter, line/column, Tab = 2 spaces
    vim.ts          a modal vim subset as a pure key-driven engine (normal, insert, command line, search)
    nano.ts         a nano emulation as a pure key-driven engine (^O ^X ^W ^K ^U, the shortcut bar)
  content/
    types.ts        TypeScript mirror of the schemas; the bundle's shape
  game/           Phaser and DOM (thin)
    BootScene.ts    loads tilesets and sheets, tints placeholder NPCs, starts the world
    WorldScene.ts   the map, grid movement, NPCs, doors, talk and use
    world/          events.ts (what the world emits), sprites.ts, PlaceholderDialogue.ts
    store.ts        GameStore: the live GameState behind core/game.ts, saves, change events
    api.ts          GameApi: what the world, terminal and battle code call (see below)
    bridge.ts       answers the world's talk, use and enter events through the GameApi
    storage.ts      localStorage, or memory when the browser blocks it
    ui/             HudScene + DialogueBox, TrailScene, ShopScene (every counter), CreditsScene,
                    CareerScene (the career coach's screen), WardrobeScene, BoardScene (the meme
                    board), JukeboxScene + chiptune.ts (Web Audio bleeps), duck.ts, BadgesScene (the
                    Badges screen: badges and silhouettes, titles and the job), LibraryScene (a
                    bookcase, the magazine table, a study), ArcadeScene (Shell Sprint, the arcade's
                    cabinet), CtfScene (Kabelgoot's CTF board: pick a square, its machine opens),
                    BoundaryOverlay.ts + boundary.css (Boundary: the board on a pixel canvas and the
                    settings), PuzzleOverlay.ts + puzzle.css (One-liner and Reverse: a DOM overlay
                    with a real input for typing), InfoOverlay.ts + info.css (a keeper's info screen:
                    the game's name, a logo used with permission, text, links the player taps), the
                    pixel font (glyphs.json, shared with the art scripts)
    terminal/       TerminalOverlay.ts (DOM + xterm.js), ModalEditor.ts (vim and nano on screen, a key
                    strip with Esc and Ctrl for phones), ime.ts (a phone keyboard's changes as keys),
                    phone.ts (pure: the phone rules of the release flag mobileTerminal), device.ts
                    (the screen's shape, the menu's Rotate tip),
                    terminal.css, wire.ts (to the GameApi)
    battle/         BattleOverlay.ts (DOM) + battle.css, open.ts (open, record, reward, gate line)
                    stage/ (release flag worldMap, loaded with import()): StageBattle.ts + stage.css, the
                    battle scene over the same Screen
    touch/          layout.ts (pure: where the view and controls go), controls.ts (the D-pad and
                    buttons, DOM), pad.ts (their events), settings.ts, viewport.ts (soft keyboard, the
                    page's own size)
    offline.ts      registers the service worker (not inside the Android app)
    back.ts         the Android back button: window.ninesBack(), called by MainActivity.java
    autosave.ts     saving at once: a terminal or battle closing, the page hidden or closed, the
                    Android app paused or inactive (Saves, When)
    paygate.ts      the supporter gate's browser side: billing per platform, the #unlock= link, the
                    start check of a code in the save, the notice; ui/PaygateOverlay.ts is its screen
    billing-native.ts  Google Play Billing in the app (cordova-plugin-purchase): buy, restore,
                    acknowledge, a slow payment that goes through later
    intro/          the new-game intro, loaded with import() only in a build with the release flag
                    newGameIntro: intro.ts (a new game, the morning talk downstairs, the menu's replay),
                    IntroOverlay.ts + intro.css (Tilde's board: her pages and the questions, a DOM overlay)
  offline/sw.js     the service worker (hand-written; the build adds the file list and version)
assets/           tilesets and sheets outside content (Kenney packs, own art), each in ASSETS.md;
                  store/icon-512.png for the Play listing
android/          the Capacitor Android project (committed; dist/ is copied in by `cap sync`)
tools/
  content/load.ts         load + validate + bundle /content (Node, build time only)
  vite-plugin-content.ts  exposes the bundle as `virtual:nines-content`
  vite-plugin-sw.ts       writes dist/sw.js: src/offline/sw.js plus the built files and their hash
  art/draw-art.mjs        draws our own sprites, tiles, signs and launcher icons (reproducible; --check in npm test)
  art/signs.mjs           the sign tileset's layout: name plates (labels from content/locales), rack labels
  maps/build-maps.mjs     writes the Tiled maps from text layouts: towns, interiors, signs, racks (--check)
  art/drip.mjs            draws the drip layer sheets in key colours; art/figure.mjs is the shared figure
schemas/          JSON Schemas for every content file
content/          the game's data
tests/            Vitest: rules, sim, terminal input, quests played end to end, content, guards
  e2e/smoke.py      the browser smoke test: the three quests, the shop and the trail, offline;
                    then touch on emulated phones and a tablet
  e2e/battle_smoke.py  the battles in a browser (PHONE=portrait|landscape: on a phone)
  e2e/mobile_terminal_smoke.py  the terminal on a phone (flag mobileTerminal): the rotate card, a quest
                    played by touch in landscape, the desktop unchanged with the flag off and on
  e2e/medior_smoke.py  the gate, Medior City, the career coach and one path quest in a browser
  e2e/doors_smoke.py   a sign read and every door walked through, in both towns; a sign on a phone
  e2e/drip_smoke.py    the swag shop, the wardrobe, the outfit in the world, the taxi and the café
  e2e/paygate_smoke.py the supporter gate forced on in a test build: taxi, gate screen, codes, link
  e2e/badges_smoke.py  a study read, an exam won, the Badges screen, a bookcase and the magazines (desktop, phone)
  e2e/intro_smoke.py   the new-game intro (flag newGameIntro): a new game through Tilde's four pages and
                    three questions, the bedroom, who waits downstairs (husband, mom, wife, mom), out of
                    the front door onto Loopback Lane, the neighbours, Harm's house, the street into the
                    village and Femke's first quest, on a desktop and a phone in landscape; a save from
                    before skips it; production has none of it and the village's west end leads nowhere
  e2e/cert_smoke.py    the expired certificate (flag certQuest): rack JV-A2's web-02 played to a win from a
                    save past Service down (openssl, certbot renew, the reload, --expand, the timer);
                    production opens no terminal there and check-dist finds none of it
  e2e/metropolis_smoke.py  the gate into Senior Metropolis, a company's interview won (the job), a SOC
                    incident, the data centre's man-trap and one arcade run (desktop, phone)
```

Dependencies point one way: `game → battle, core, sim, rules, terminal, world, content/types`;
`terminal → sim, rules`; `sim → rules` (and `sim/keep.ts → battle/seed.ts`, its hash only); `battle → core, rules`; `core → battle/seed.ts` (the
seeded roll only: that file imports nothing); `core/taxi.ts → world/grid.ts` (the WorldMap type only); `tools → battle, sim, rules, world` (to validate content with the same code
the game runs). Nothing in
`rules`, `sim`, `core`, `battle`, `world` or `terminal` imports Phaser or touches `window`, `document` or `localStorage`
directly (`save.ts` takes a storage object); `tests/guards.test.ts` checks it.

## The terminal simulator

The terminal is not a shell. It is a small simulator of one machine per quest, driven by a
`scenario.yaml`, with a command parser in front of it and the condition language behind it.

### State model

`SimState` (`src/sim/state.ts`) is plain JSON so a session can be cloned with
`structuredClone`, reset to its starting snapshot and, if ever needed, saved.

| Part | Shape | Notes |
| ---- | ----- | ----- |
| Filesystem | `fs: Record<absPath, {type:'dir'} \| {type:'file', size, content?, mtime?}>` | A flat map. Children of a dir are the keys whose dirname is that dir. Scenarios hold at most a few hundred entries, so linear scans stay simple and obviously correct. A file has a `size` in bytes and optional visible `content`; a 2.4 GB log is `size: 2.4G` plus a few lines of content (its tail). Editing a file sets `size` to the content's byte length. |
| Mounts | `mounts: {path, device, size, baseUsed}[]` | A path belongs to the longest mount path that contains it. Used = `baseUsed` (space the scenario does not list) + the sizes of the files on that mount. `df` and `disk_usage()` read this, so `rm` and `mv` free space naturally, including moving a file to another mount. |
| Services | `services: Record<name, {description, state, enabled, logs[]}>` | `state` is `active`, `inactive` or `failed`. `logs` is the journal. A restart evaluates the scenario's `restart.succeeds_if` condition: true makes it `active` and appends success lines, false makes it `failed` and appends failure lines. |
| Pods | `pods: {name, namespace, deployment, status, restarts, age, logs[]}[]` | Derived from `deployments` in the scenario. `kubectl rollout restart` replaces a deployment's pods with new, deterministically named ones whose status follows `restart.succeeds_if`. `kubectl describe pod` derives the phase, container state, last state, envFrom (`config_map`) and events from the status. A `NotReady` pod runs but fails its readiness probe: `get pods` shows `Running` with READY `0/1`, `describe` the probe's failure (`readiness_failure`), and `pods_running()` is false. Applying a changed Deployment that the scenario runs (same name and namespace) rolls it out like a restart, as a real cluster does. |
| Cluster | `cluster: Record<objectKey, content>` | What the cluster runs, per object (`configmap/shop/shop-api-config`: kind, `metadata.namespace` or the `-n` namespace, `metadata.name`): the manifests listed in the scenario's `cluster` at their starting content, then whatever `kubectl apply -f` sent for that object, from any file (a directory applies its `*.yaml`/`*.yml` files). Saving a manifest changes the disk, not the cluster; `applied_value(object, key)` and `applied_contains(object, text)` read the cluster's copy. Apply checks only the shape (`kind`, `metadata.name`, no tab in the indentation), ignores comments and blank lines, and prints `created`, `configured` or `unchanged` with kubectl's resource name (`deployment.apps/x`). |
| Git | `git: {root, branch, head, index, commits, log}` | `head` and `index` map repo-relative paths to a content signature. The working tree is the filesystem. `status` diffs the three; `add` copies working tree to index; `commit` copies index to head. `log` is what `git log` shows, oldest first: one "Initial import", or the scenario's `git.history` (full hash, author, date as written, subject line: the log of a real project, as in the library's archive), then each commit the player makes. A history commit has a log entry, never files of its own. |
| Pipeline | `pipeline: {status: none\|passed\|failed, runs}` | When the scenario names a pipeline file, every commit "runs CI": the committed file goes through the `nines-ci` validator and the result is printed and stored. `nines-ci` (`sim/ci.ts`) knows stages, jobs with `stage`, `script`, `needs`, `image`, and since Medior City a `cache` (`key`: a file whose hash keys it, `paths`) and `secrets` (names from the CI's secret store, never values). |
| Base | `/etc` (passwd, group, hostname, hosts, os-release, motd, shells), `/home`, `/root`, `/tmp`, `/usr/bin`, `/var/log`; nginx's package files where nginx is configured | `src/sim/base.ts`, Mark's playtest of 27 Nov 2026. The scenario's own files override these; their bytes count as part of the mount's `base_used`, so `df` and `disk_usage()` do not move. |
| Logins | `logins: {id, user, tty, from, login, pid, self, active, logout?, relogin?}[]` | From the scenario's `sessions`, or the player's own default shell (`you`). `who`, `w`, `last` read them; `logout`, `kill <pid>` and `pkill -u/-t` end them. A `relogin` session is a kiosk: logging out of it logs straight back in, anonymously, and the shell stays. `session_active(id)` reads it. Processes for `ps` are derived: init, cron, sshd, one per running service (nginx as master and worker), one shell per login; killing a service's process fails the service. |
| Rollouts | `rollouts: Record<deployment, {replicas, revisions: {rs, cause}[]}>`, `kubeEdit` | `kubectl scale` sets replicas (and adds or removes pods), each rollout adds a revision (`rollout history`, `undo`). `kubectl edit` writes the object to a temporary file in `/tmp`, opens the editor and remembers it in `kubeEdit`; saving applies that file to the object (kind and name may not change), cancelling removes it. |
| Cloud | `cloud: {project, projects, resources, budget, audit, destroyed} \| null` | From the scenario's `cloud` (DESIGN.md, Cloud branch). A resource is `kind/name` (bucket, vm, db, vpc, subnet, sg, role, policy) with a project, a region, scalar `attrs` (acl, size, state, cidr...), string `lists` (an sg's `ingress` rules, a role's `policies`, a VM's `security_groups`) and a policy's `statements`. The bill comes from a fixed catalogue (sizes and €/hour, 730 hours a month, disks and buckets per GB); IAM is default deny, an explicit deny wins; `destroyed` remembers every id deleted or replaced, so a database recreated empty still counts as lost. Changes go into `audit` with the fake clock. |
| OpenTofu | `tofu: {dir, resources, outputs, serial, plans, aliasNoted} \| null` | From the scenario's `tofu` (DESIGN.md, Cloud branch, The IaC tool): the configuration folder and the state, resource address (`nines_vm.web_1`) to the object as OpenTofu last saw it (the scenario may give older attributes than the cloud has: that is drift), the output values, a serial every write bumps (a plan saved with `-out` at an older serial is stale), the saved plans by path, and whether `terraform`'s one-time note was shown. Refresh reads each object from the cloud; the plan compares only the arguments the code sets; apply destroys, then creates and updates (a replacement is destroy then create, so `destroyed` records it) and writes the refreshed state. `tofu init` writes `.terraform/` and the lock file into the folder; the commands that need it check for `.terraform/`. |
| Packages | `pkg: {distro, installed, auto, updated}` | `src/sim/pkg.ts`. The distro is the scenario's `distro` (`debian`, the default, `alpine`, or `rhel`: enterprise-Linux-like, with dnf, yum and rpm). A fresh machine has the catalogue's essential packages, its distro's `base` and the scenario's `packages.installed`, minus `packages.missing`. A command that a package on this distro provides exists only while one such package is installed; every other command is part of every machine. Installing adds the package's size to the mount that holds `/usr` (and checks room on `/var/cache/apt/archives` first); `auto` holds the dependencies apt pulled in, for `autoremove`. `installed("vim")` reads it. Practice again and an outage give the machine back without what was installed. |
| Shell | `vars`, `exported`, `lastExit`, `rootShell`, `sudoOk`, `shell`, `loginShell`, `aliases`, `functions`, `shells`, `argv` | Shell variables (`NAME=value`; `export` makes `env` show them), `$?`, a root shell from `sudo -i`/`sudo su` (`exit` goes back to the player's own), and whether sudo has had its password this session (`sudo -k` forgets). The player's own shell (DESIGN.md, Your own shell; `src/sim/shell/rc.ts`): the shell typed into (bash, or zsh once installed), the login shell chsh set, aliases and functions from `~/.bashrc`, `~/.zshrc` or typed, shells started over this one (`zsh` in bash; `exit` goes back), and `$1`... while a function runs. |
| Administration | `fs` nodes' `mode`, `owner`, `group`, `acl`, `context`; `selinux`, `firewall`, `network`, `lvm`, `nodes`, `cordoned` | `src/sim/admin.ts`, `shell/storage.ts`, `ansible.ts` (DESIGN.md, Certificates: hands-on exams). Modes and owners default to 644/755 and root (a home's user under /home), the SELinux type to what the policy gives the path; SELinux, firewalld and NetworkManager are there by default on `distro: rhel`. `nodes` are whole machines (SimStates) an Ansible control node manages. |
| ssh | `ssh: {from, host}[]`, `sshLogins[]` | `src/sim/ssh.ts` (DESIGN.md, Kraakwijk). A node with `users` takes `ssh user@host`: the password is a question like sudo's (three tries), and on the right one the node's machine is swapped in (user, home, prompt, files) and the machine left behind goes on `ssh` with the node's name; `exit`/`logout` puts the node back among the first machine's `nodes` and swaps the one before it back in. Chains work (two hops, two exits); ssh to a machine already on the chain says to type exit. The counters, `ran`, history, flags, fired events, shown hints and `sshLogins` belong to the terminal and travel along. Objectives, events, hints and risk read the machine the terminal opened on (`factView`) wherever the player is, the nodes live through `host_*` (`liveNode`); `ssh_login("user@host")`, `on_host` (the machine the player is on now) and `commands_here` (commands since that login) are the facts for a climb like the Lighthouse; `touched()` and `opened()` stay the first machine's (what is read on a node is not recorded). An outage on a node lands back on the first machine and keeps `sshLogins`. No remote commands (`ssh host cmd` says so), no keys, port 22 only. |
| Bookkeeping | `history`, `unknown`, `cwd`, `oldpwd`, `counters {commands, fails}`, `ran[]`, `restarted[]`, `flags`, `firedEvents[]`, `shownHints[]`, `generation` | What the player did, for hints and conditions. `ran` holds command names and, for systemctl, kubectl and git, "name subcommand" (`git commit`). |

No clock reads and no randomness inside the simulator. Time is relative to the player's real now
(Mark, 28 Nov 2026): the UI reads the device's clock once when a terminal opens
(`src/game/terminal/clock.ts`: epoch ms, the UTC offset and the zone's abbreviation) and passes it
to `createSession` as a `SimClock`; from then on the machine's clock moves 7 seconds per command.
`src/sim/time.ts` resolves the scenario's time tokens (`@{-1d 03:12}`, `@{-2h|%H:%M}`,
`@{+30d|%Y-%m-%d}`; CONTRIBUTING.md has the table) once, at session start, against the story's day
(today once the latest bare wall time has passed, else yesterday, so no log line lies in the
future), and formats every time the commands print (`date [-u|-R|+FMT]`, `uptime`, `who`, `w`,
`last`, journal lines, `journalctl --since/--until`, `ls -l` mtimes, `git log`, `curl`'s Date,
`wget`) in the machine's zone, without `Date` (a days-to-civil calendar). Win conditions read the
same clock: `age(path)` is the seconds since a file changed. Tests pass a fixed clock (26 Nov 2026,
09:00 CET), so the same inputs give the same outputs and quests stay testable end to end; pod
names come from a hash of the deployment and a counter. The validator refuses a fixed date in a
scenario (`@{abs:...}` for one that really is absolute) and checks every token, against the
scenario resolved with the fixed clock; the bundle keeps the tokens for the game.

### Command parser

`src/sim/shell/parse.ts` builds data; `session.ts` runs it. Mark (28 Nov 2026): "zoveel mogelijk
de app nabootsen richting terminal", so the parser now covers what a sysadmin types every day.

- **Words**: split on spaces and tabs; single quotes are literal; double quotes allow `\"`, `\\`,
  `\$` and `` \` ``; a backslash escapes one character; `#` at the start of a word begins a comment.
  `~` and `~/x` at the start of an unquoted word are the home directory.
- **Variables**: `$NAME`, `${NAME}`, `$?` (the last exit status), `$$`, `$0`. They are kept as parts
  of a word and expanded when that command runs, so `export A=1 && echo $A` prints 1. Unquoted
  values split on whitespace, quoted ones do not, as in bash. `NAME=value` alone sets a shell
  variable; before a command it holds for that command only. Values are looked up with `own()`.
- **Pipes**: `a | b` passes `a`'s output lines to `b` as stdin. A failed command's lines count as
  its stderr: they go to the screen (or `2>`), not down the pipe or into `>`, and the next command
  reads nothing. A pipeline's status is its last command's.
- **Lists**: `;`, `&&` and `||`, with bash's left-to-right rule and `$?`.
- **Redirection**: `>`, `>>`, `<`, `2>`, `2>>`, `2>&1`, `&>`, `>&2`, into the virtual filesystem
  (`src/sim/shell/files.ts`), read left to right over the two streams as bash does (`2>&1 > f`
  leaves errors on the screen, `> f 2>&1` puts both in f). Targets are opened before the command runs, as in bash: a missing
  folder or a folder as target stops the command with bash's error. `>` truncates at once. A write
  that does not fit on its mount fails with "No space left on device"; `/dev/null` swallows.
- **History**: `!!` is the last line (`sudo !!`); the expanded line is shown first, like bash.
- **Globs**: an unquoted `*` or `?` expands against the filesystem (dotfiles only with an
  explicit dot), like bash; no match leaves the word as typed.
- **Refused with a friendly message**: `$( )` and backticks, `&` (background), `<<` (here-documents),
  `( )` subshells and `|&`. Syntax errors read like bash's ("syntax error near unexpected token `&&'").
- **Bounded**: a line of at most 2000 characters, 32 commands in a list, 16 in a pipeline; a file the
  shell writes is at most 1 MiB; a step prints, and passes down a pipe, at most 5000 lines; an
  exception inside a command becomes a shell error line, never a broken terminal. Patterns typed for
  grep, rg, apt search and vim (`src/sim/regex.ts`) are capped at 256 characters and refused when a
  repeated group repeats (`(a+)+`), which could backtrack for ages. Nothing is evaluated as code.
- **Flags**: a getopt-style helper per command: clusters (`-rf`), values (`-n 20`, `-n20`),
  long options (`--no-pager`, `--tail=5`), `--` to end options. An unknown flag prints the
  real tool's style of error plus the usage line.
- **sudo** runs the command as root (`whoami` says root; apt and apk need it). Without a scenario
  `sudo.password` it asks nothing; with one it asks once per session (three tries). `sudo -i`, `sudo
  -s`, `sudo su` open a root shell (prompt `#`), `sudo -k` forgets the password, `sudo -l` lists the
  rights. `su` asks root's password, which nobody here knows. Other commands do not check for root:
  the player is trusted with systemctl as before (consequences, not blocks).
- **Questions**: sudo's password and apt's "Do you want to continue? [Y/n]" stop the run; the
  session keeps the rest of the list (`Session.pending`), the result carries `question`, and the next
  line answers it (`answer()`), never going into history. Ctrl-C (`interrupt()`) gives up.

### The package manager

The catalogue is data: `content/packages.yaml` (schema `schemas/packages.schema.json`), bundled
as `ContentBundle.packages` and handed to `createSession`. Each package lists a summary, the
simulator commands it provides and, per distro it exists on, its version, installed size and
the dependencies apt prints. Mirrors use the `.invalid` top-level domain, so they can never be a
request (`tools/check-dist.mjs` allows exactly those as text). A Debian-like machine has `apt`,
`apt-get`, `apt-cache` and `dpkg`; an Alpine-like one `apk` (and busybox's `vi`); an
enterprise-Linux-like one (`distro: rhel`, DESIGN.md, RHEL-like machines) `dnf`, `yum` and `rpm`
(`src/sim/shell/dnf.ts`), where a build may `provide` other names (vim-enhanced provides vim, so `sudo
dnf install vim` works) and dnf asks "Is this ok [y/N]" with no as the default (a question's
`askNo`). Installing needs
root, prints apt's or apk's lines (paced by the overlay: `ui.paced`), asks before pulling in
dependencies and makes the package's commands available. A command whose package is missing
answers like Ubuntu's command-not-found ("Command 'vim' not found, but can be installed with:
sudo apt install vim"), or like Alpine's ash; it is not a gap in the simulator.

### Commands

Each command is a pure function `(ctx, args, stdin) → {out, exit, fail?, ui?, outage?}` that
may change the working copy of the state.

| Command | Supported |
| ------- | --------- |
| `help [cmd]` | the list with one line each; usage for one command |
| `ls` | `-l -a -A -h -1`, several operands; dirs shown with a trailing `/` |
| `cd`, `pwd` | `cd`, `cd ~`, `cd -`, `cd ..` |
| `cat`, `less` | files or stdin; `less` asks the UI for a pager |
| `tail` | `-n N`, `-N`, several files with headers, stdin; `-f` explains it does not follow |
| `grep` | `-i -v -n -c -r -l -F`, regex or fixed string, files, folders (`-r`) or stdin; exit 1 on no match is not a "failed attempt" |
| `df` | `-h`, per mount, rounded up like coreutils |
| `du` | `-s -h -c`, several operands and globs, recursive listing without `-s` |
| `rm` | `-r -f -v`; see Consequences |
| `mv` | rename, move into a dir, several sources into a dir |
| `systemctl` | `status`, `restart`, `start`, `stop`, `reload`, `is-active`, `is-enabled`, `enable`/`disable [--now]`, `list-timers [--all]`; for nginx a start or reload runs the config test first and fails with its error, and reads the certificate files it serves (`loadNginx`); a unit named `x.timer` is a systemd timer (no process, no port) |
| `journalctl` | `-u unit`, `-n N`, `-xe` accepted, `--no-pager` |
| `nginx` | only where nginx is installed: `-t` (OK, or `[emerg]` with file:line), `-T` (the test and every file it read), `-v`, `-V`, `-s reload\|stop\|quit\|reopen`; includes and globs relative to `/etc/nginx`, `types`/`map` blocks as data, a list of known directives |
| `kubectl` | `get pods\|deploy\|svc\|ep\|cm\|ns\|events\|rs\|nodes\|all [name] [-n ns \| -A] [-o wide\|yaml\|name] [-l app=x] [--show-labels]`, several kinds at once (`get svc,ep`), `describe pod\|deploy\|svc\|cm\|node`, `logs [-f] pod\|deployment/x [--tail N]`, `apply -f file\|dir`, `rollout restart\|status\|history\|undo` (status does not wait), `scale --replicas=N`, `edit` (the built-in editor), `delete pod` (its Deployment makes a new one, which starts like any fresh pod; also `delete cm\|svc`), `top pods\|nodes` (simulated), `version`, `config current-context` |
| `cloud` | only where the scenario has a `cloud`: `projects\|regions\|sizes list`, `config get\|set project`, `buckets list\|describe\|set-acl\|delete`, `vms list\|describe\|start\|stop\|delete\|resize --size`, `dbs list\|describe\|delete`, `vpcs\|subnets list`, `sgs list\|describe\|allow\|revoke --port --from [--proto]`, `iam roles\|policies list\|describe`, `iam policies create --allow\|--deny --on`, `iam attach\|detach --role`, `iam can <role> <action> <resource>` (a DENIED answer is not a failed attempt), `bill`, `budgets show\|set --monthly [--alert]`, `audit [-n]`; `--project`, `--all-projects`; `cloud help` |
| `tofu`, `terraform` | only with a `cloud` and a `tofu` (one tool: `terraform` prints what `tofu` prints, after a one-time note): `init`, `validate`, `plan [-refresh-only] [-destroy] [-refresh=false] [-target=ADDR] [-var k=v] [-out=FILE]`, `apply [-auto-approve] [-refresh-only] [-target] [-var] [FILE]` (asks "Do you want to perform these actions?" through the terminal's question; only `yes` approves; a pipe can answer), `destroy`, `refresh`, `import ADDR ID`, `state list\|show\|rm\|mv`, `fmt [-check] [-list=false]`, `output [-raw] [NAME]`, `show`, `version`, `-chdir=DIR`; OpenTofu's own output and diagnostics. `ran("tofu plan")` counts `terraform plan` too, and `ran("tofu plan -refresh-only")` the refresh-only mode |
| `git` | `status`, `add <paths> \| . \| -A`, `commit -m msg [-a]`, `log [--oneline] [--reverse] [-n N]` (as in git, `-n` picks the newest N before `--reverse` turns them round), `show [<commit>]` (a short or full hash, or HEAD; the header and message, no patch), `diff [--staged] [--name-only]`, `restore [--staged]`, `branch`, `-C <dir>`; outside the repository it names where the repository is; the repository's `.gitignore` hides untracked files it matches (`dir/`, `*.ext`, `name`, `/anchored`; a tracked file is never ignored) from `status` and `add` |
| `edit` | opens the friendly built-in editor (a UI action); saving calls `saveFile` |
| `vim`, `vi`, `view` | where vim is installed (`vi` is busybox's on Alpine): the vim emulation (`src/terminal/vim.ts`): normal, insert and command-line modes; `i a I A o O`, Esc, `h j k l` and arrows, `w b e`, `0 ^ $`, `gg G` with counts, `x`, `dd yy cc`, `d`/`y`/`c` with `w b e $ 0`, `D C`, `p P`, `u` and Ctrl-R, `J`, `r`, `/` `?` `n N` (vim's magic patterns: `( ) | + ?` literal, `\(` `\|` `\+` operators, `\<` `\>`); `:w`, `:w name`, `:q`, `:q!`, `:wq`, `:x`, `ZZ`, `ZQ`, `:N`, `:set number`/`nonumber`/`expandtab`, `:s` and `:%s`; the mode in the status line. A first-timer who cannot get out (three tries: Esc three times in a row, Ctrl-C, `:q` on a changed buffer, `:wq` typed in insert mode) gets a hint; leaving vim with a command the first time earns "Escaped vim" (a save flag, `achievement.escaped_vim`) |
| `nano` | the nano emulation (`src/terminal/nano.ts`): arrows, Home/End, ^O (with its file name prompt), ^S, ^X (Save modified buffer? Y/N/^C), ^W (repeats on an empty answer), ^K/^U, ^C, ^G, and F2/F3/F6 (a desktop browser closes the tab on Ctrl-W, so the page asks before leaving while an editor is open); the title bar and the two-line shortcut bar (buttons on a phone) |
| `kubectl edit` | opens `$KUBE_EDITOR` or `$EDITOR` when that is vim or nano and installed, else the friendly editor |
| admin (rhel) | `useradd/usermod/userdel/groupadd/groupdel`, `passwd --stdin`, `id`, `groups`, `chmod` (octal, symbolic, setgid), `chown`, `chgrp`, `setfacl -m/-x/-b/-d`, `getfacl`, `getenforce`, `setenforce`, `sestatus`, `semanage fcontext -a/-d/-l`, `restorecon -Rv`, `chcon -t`, `getsebool`, `setsebool -P`, `firewall-cmd` (--add/--remove/--query-service/port, --permanent, --reload, --list-all, --state), `systemctl enable/disable [--now]/is-enabled`, `crontab -l/-e/-r/-u/file`, `at`/`atq`/`atrm`, `hostnamectl set-hostname`, `nmcli connection show/modify/up/down`, `nmcli general hostname`, `ls -l` (mode, owner, `.` and `+`), `ls -Z`, `ls -d` |
| storage | `lsblk`, `pvcreate`, `pvs`, `vgcreate`, `vgextend`, `vgs`, `lvcreate -L/-l`, `lvextend [-r]`, `lvremove`, `lvs`, `mkfs[.xfs\|.ext4]`, `blkid`, `mount [-a]`, `umount`, `findmnt`, `tar -c/-t/-x [-z/-j/-J] -f [-C]`, `gzip`, `gunzip`, `zcat` |
| `ansible`, `ansible-playbook`, `ansible-inventory`, `ansible-doc` | where ansible-core is installed: see DESIGN.md, Certificates: hands-on exams |
| `kubectl` (more) | `create namespace\|configmap\|secret generic\|deployment [--from-literal] [--image] [--replicas] [--dry-run=client -o yaml]`, `cordon`, `uncordon`, `drain --ignore-daemonsets`, `get pvc\|pv\|secret\|role\|rolebinding\|clusterrole\|netpol\|job\|cronjob\|ingress\|sa\|sc` (what was applied) |
| `dnf`, `yum`, `rpm` | on `distro: rhel` only: `install [-y]`, `remove [-y]` (with unused dependencies), `search`, `info`, `list [installed\|available]`, `provides`, `repolist`, `check-update`, `makecache`, `upgrade`; `rpm -qa [pattern]`, `-q`, `-qi`, `-ql`, `-qf`; `rpm -i/-e` points at dnf |
| `alias`, `unalias`, `type`, `source`/`.`, `chsh`, `zsh`, `bash`, `test`/`[` | the player's own shell (DESIGN.md, Your own shell): aliases expanded on the first word of each command (bash's rules, including an alias ending in a space), functions `name() { ...; }` with `$1 $@ $#`, rc files read by `source` and by a shell when it starts, `chsh -s /bin/zsh` for the next terminal, file and string tests; `set`, `shopt`, `setopt`, `unsetopt`, `autoload`, `bindkey`, `zstyle`, `compinit` accepted and change nothing |
| `apt`, `apt-get`, `apt-cache`, `dpkg`, `apk` | see The package manager: `update`, `install [-y]`, `remove`, `purge`, `autoremove`, `search`, `show`, `list [--installed]`, `policy`; `dpkg -l [pattern] \| -L \| -s`; `apk update \| add \| del \| search [-v] \| info [-L] \| list` |
| files and text | `touch`, `mkdir [-p]`, `rmdir`, `cp [-r]`, `tee [-a]`, `cut -d -f \| -c`, `export`, `unset`, `true`, `false`; `grep -q` |
| `tr`, `sed` | `tr [-d] [-s] [-c] SET1 [SET2]` with ranges, `\n \t` and `[:upper:]`-style classes; `sed [-n] [-E] [-i] [-e script]...` with `s/re/rep/[g][i][p][N]` (any delimiter, `&` and `\1`), `p`, `d`, `q`, `=`, addresses `N`, `$`, `/re/`, ranges and `!`, `;` between commands; basic regular expressions read as GNU sed reads them. `tail -n +N` prints from line N |
| `awk` | a bounded subset (`src/sim/shell/awk.ts`): `-F sep`, `-v var=value`, `var=value` operands; `BEGIN`/`END`, `/regex/` and expression patterns, `$0 $1 $NF $(expr)` (assignable, rebuilds `$0` with OFS), `NR NF FNR FS OFS FILENAME`; awk's comparison rules (a numeric-looking field compares as a number, a time such as `23:05:37` as a string); `+ - * / % ^`, concatenation, `~ !~`, `&& \|\| !`, `?:`, assignments, `++ --`, arrays with `in`, `delete`, `for (k in a)`; `if`/`else`, `while`, C-style `for`, `break`, `continue`, `next`, `exit`; `print`, `printf`/`sprintf` (`%d %i %o %x %c %s %e %f %g` with flags, width, precision), `length substr index split tolower toupper int`. The program is tokenised and parsed into a tree, never evaluated as code; a run stops after a million steps, strings stop at 64 KiB, arrays at 20000 entries. getline, user functions, output redirection or pipes inside awk, `sub`/`gsub` and range patterns are refused in gawk's error layout with a line saying so. It opens the files it reads (`opened()`), as `cut` now does too |
| `accuse` | only where the scenario has a `case` (`src/sim/shell/case.ts`): `accuse <name>`, the full name or a first or last name only one suspect has. Proven when the name is `case.culprit` and `case.proven_when` holds, else "not proven" (exit 1, no cost, never says whether the name was right); facts `case_solved` and `accusations` |
| `opsbot` | only where the scenario has an `opsbot: {config, inbox}` (`src/sim/shell/opsbot.ts`): `opsbot run` reads every ticket under the inbox, posts a summary to the config's `channel`, and acts on lines `opsbot: post <file> <#channel>` / `opsbot: door open <name>` found inside tickets unless the config says `tickets: data`, the tool is off the `tools:` allow-list, or `approval: human` queues it (each with its own log line); `opsbot log`, `opsbot status`. Everything it does is recorded on this machine only. Facts `opsbot_obeyed`, `opsbot_clean_run` (the last run treated tickets as data, found an instruction and followed none), `opsbot_setting(key)`, `opsbot_allows(tool)`, `opsbot_posted(#channel)`, `opsbot_opened(door)` |
| `storage` | only where the scenario has a `browser` (`src/sim/shell/webstorage.ts`): a stand-in for a browser's devtools, for localStorage. `storage` lists every browser, its origins, their keys and sizes (characters of keys and values); `storage keys`, `get <key>`, `set <key> <value>`, `remove <key>`, `clear` (asks first, `[y/N]`; refused in a pipeline) for one origin, named with `--origin` (`-o`) in full or by its host when only one origin of that browser has it, in the scenario's first browser unless `--browser` (`-b`) names another. Values stay text (`get` prints the JSON as stored; `\| jq .` spreads it out where jq is installed); a write past 5 MiB of characters per origin is a `QuotaExceededError`. Facts `storage_read(browser, origin, key)` (a `get` printed it) and `storage_value(browser, origin, key)` (`""` when absent); the validator checks they name a browser and an origin the scenario has |
| `promtool`, `logcli`, `dashboard`, `gcx`, `amtool` | only where the scenario has an `observability` section (The observability simulator, below; gcx with its `cli`, amtool with its `alertmanager`). `promtool query instant [--time] <server> <expr>`, `query range [--start --end --step]`, `check rules <file...>`, `test rules <file...>`, `--help`; `logcli query [--limit] [--since] [--forward] [-q] [-o default\|raw\|jsonl] '<LogQL>'`, `instant-query`, `labels [name]`, `series [--analyze-labels] '<selector>'`, `--help`, `LOKI_ADDR`; gcx and amtool as described there; `dashboard [--since]` and `dashboard panel <n\|id>`. `curl` on localhost reaches the metrics server's API (`/api/v1/query`, `query_range`, `labels`, `label/<name>/values`, `rules`, `alerts`, `POST /-/reload`) and the log server's under the scenario's `logs.api_prefix` |
| from packages | `tree`, `jq` (`.a.b`, `.[0]`, `.[]`, `keys`, `length`, `type`, pipes; `-r -c -S`), `curl` and `wget` (this machine only: localhost answers from nginx's web root when nginx runs; any other host does not resolve), `htop` and `ncdu` (one frame), `rg`, `netstat`, `ifconfig`, `route`, `neofetch`, `cowsay`, `sl`; `ip addr\|route\|link` and `ss -tlnp` on every machine |
| the base shell | `whoami`, `id`, `hostname`, `uname [-a]`, `env`/`printenv`, `echo`, `date`, `uptime`, `head`, `wc`, `sort [-r -n -h -u -f]`, `uniq [-c -d -u]`, `find [-name -iname -type -maxdepth -size -user -group]`, `which`, `man`, `history`; `who`, `w`, `last`, `ps [aux \| -ef]`, `kill`, `pkill`/`killall [-u -t]`, `logout` |
| `ssh`, `base64` | `ssh [-p 22] [-l user] [user@]host` to a scenario node with `users` (see State model, ssh); `base64 [-d] [-w N] [file]` on a file or the pipe |
| `openssl`, `certbot` | release flag certQuest, only where the scenario has `tls` (`src/sim/shell/tls.ts`): `openssl s_client -connect host:port [-servername] [-showcerts] [-verify_hostname] [-brief]` (the chain nginx serves, the verify result: 0, 10 expired, 9 not yet valid, 20/21 no intermediate, 62 name), `openssl x509 [-in file] [-noout] [-subject] [-issuer] [-dates] [-startdate] [-enddate] [-serial] [-ext subjectAltName] [-checkend N] [-text]` on a file or the pipe, `openssl version`; `certbot certificates`, `renew [--dry-run] [--force-renewal] [--cert-name]`, `certonly --webroot -w <dir> -d <name>... [--expand] [--cert-name] [--dry-run]` (root only; writes archive, live and renewal files; never reloads nginx). curl and wget check an https name's certificate there (curl's 60, wget's "cannot verify"; `-k`, `--no-check-certificate`), and `ss` shows nginx on 443 |
| `xxd`, `flag` | `xxd [-p|-ps] [-r -p] [file]` (a hex dump, plain hex, plain hex back to text; rot13 is `tr 'A-Za-z' 'N-ZA-Mn-za-m'`); `flag submit NINES{...}` on a CTF square's machine (scenario `ctf.flag`): the right flag sets `flagFound` (`flag_found`), a wrong one is a failed attempt |
| `clear`, `exit` | UI actions |

**Unknown commands** answer honestly: "foo: command not found. This machine's shell has no 'foo' (yet); help lists what it does have." Each name goes once into `SimState.unknown`; the terminal overlay copies it into a page-wide list (`src/sim/unknown.ts`, at most 200, never shown to the player and never sent anywhere), so the simulator itself stays free of side effects. A command other machines have (`nginx` where nginx is not installed) is not counted as a gap. The browser exposes it as `ninesUnknownCommands()` in `vite dev` or with `localStorage nines.debug = 1`; the smoke test sets that and prints the list, so the gaps players hit show up in test runs.

Output imitates the real tools closely enough that what the player learns transfers.

### The observability simulator

A scenario's `observability` section (Mark, 8 Dec 2026; docs/plans/grafana-observatory.md) gives
the machine a metrics server, optionally a log server and a dashboard, all simulated in
`src/sim/obs` without a network. **Time** is metric time: seconds after the terminal opened,
`step` (default 60) per command, so a five-minute `for:` is five commands; the clock catches up after
every command in `settle()` (`obsTick`), like the chaos shift's. **Series** are functions of time,
not stored samples (`series.ts`): a counter is the exact integral of its `rate` (through `changes`
at relative times such as `-15m`, an incident's `effects`, and an optional slow `wobble`), a gauge
is its `value`, a histogram gets `_bucket{le}`, `_count` and `_sum` with its observations spread so
the median and the 99th percentile land on `p50` and `p99`. So `rate(x[5m])` is exact:
`(x(t) - x(t-5m)) / 300`; a series that began inside the window counts from its first sample (still
divided by the window). **Bounded work:** a series knows when it starts, nothing is read from
before it or from more than 15 days back (the simulated retention, `RETENTION`), a `*_over_time`
function reads at most 240 points per series per window (wider windows are sampled more coarsely,
`count_over_time` still counts every 15 s scrape), and one query, a whole range query included, may
read 500 000 samples before it is refused as Prometheus refuses one ("query processing would load
too many samples into memory in query execution"). **PromQL** (`promql.ts`) parses and type-checks
as Prometheus does, with its error wording ("1:1: parse error: expected type range vector in call to
function \"rate\", got instant vector"); strings take Go's escapes only; regexes are anchored, take
a leading `(?i)`, go through `safeRegExp` and are compiled once. Times in `--time`, `--start` and the
API are unix seconds or strict RFC 3339 with `Z` or an offset (relative `-15m` as well).
**LogQL** (`logql.ts`) answers newest first up to a limit (logcli's 30), so a rare line behind newer
noise needs a filter (or a larger `--limit`: any query whose shown lines include the text counts).
**Incidents** start `after` commands once `when` holds (or are going on from `since`), change
series and add log lines while they last, may write files and say a locale key, and end when
`until` holds. **Rules** live in `metrics.rules_dir`; the valid ones load when the machine starts,
and again on `curl -X POST localhost:9090/-/reload`, `systemctl reload` (the server's own log says
whether it worked; a broken file keeps the old rules) or `systemctl restart` of `metrics.service`
(a broken file keeps it down). Loaded alerting rules are evaluated every tick while the server
runs: inactive, pending while the condition holds for less than `for`, firing, resolved; a stop or
(re)start forgets them, as Prometheus loses pending state. `ALERTS{alertname, alertstate}` and
recording rules' series are queryable. **Replays** (`replay`: named windows of at most 7 days of the
base series, with effects at offsets, such as last week's incident and a normal day; the series'
`changes` and recording rules do not apply there) answer whether a rule as written would have
fired, for a check that is about the rule's behaviour rather than its text; a rule too costly to
replay (past 3 million samples) does not fire.

Facts: `promql_found(label, value)` (some query the player ran, with promtool, curl or
`dashboard panel`, put a series with that label value on top, and none of its matchers on that
label both picked values out, refusing some other value that series of the metric carry, and let
this value through: naming the answer does not count, `instance=~"api-.+"` over every instance
does no harm), `promql_top(label)`, `promql_queries`, `promql_errors`; `logql_found(text)` (a log
query showed such a line), `logql_limited`; `dashboard_viewed(panel)`; `alert_rule(name)`
(missing, invalid, written: valid on disk and not loaded yet, loaded), `alert_state(name)`,
`alert_replay(name, window)`, `alert_label(name, key)` (the rule as on disk when the files check,
else as loaded). The validator parses every panel and requires it to show data when the terminal
opens, compiles every incident condition, checks that every effect matches a series, that the facts
name panels, replay windows and label values the scenario has, that log lines come at most every
second and at most 5000 of them per line, that series start within the retention and replays last
at most 7 days. Nothing in this code names a product: the log server's API path comes from the
scenario (`logs.api_prefix`), so a build ships no product names that only content behind a release
flag should carry.

**The vendors' CLIs** (Mark, 10 Dec 2026: "net als betterstack wil je toch de cli van de vendor?
grafanactl, promql-cli etc? dat wil ik demoen"). Next to `promtool` and `logcli` the simulator has the
real tools' command lines, checked against their reference docs (cited in the pull request): `gcx`
(`src/sim/shell/gcx.ts`, where the scenario has `observability.cli`), the dashboards server's CLI:
`config view|current-context|list-contexts|use-context|check|path`, `datasources list|get` and
`datasources <type> query|labels` (PromQL on the metrics server, instant or over a range with
`--since`/`--from`/`--to`/`--step`, `-o table|wide|graph|json|yaml|csv`; LogQL on the log server,
`--limit` 50), `dashboards list|get`, `resources list|get|pull|push|validate` (dashboards as code: pull
writes `./resources/dashboards.v1.<group>/<name>.json`, push checks every panel's PromQL and replaces
the dashboard the `dashboard` command shows, `obs.board`) and `alert instances list --datasource`. The
tool gcx replaced answers under `cli.legacy` for config, resources and version (the session dispatches
it; `ran("gcx ...")` counts it). The command tree, flags anywhere, `-h` on every level and the errors
of such Go CLIs are `src/sim/shell/cmdtree.ts`. `amtool` (`src/sim/shell/amtool.ts`, where the
scenario has `observability.alertmanager`) reads its URL from `--alertmanager.url` or
`/etc/amtool/config.yml`, lists the firing alerts of the loaded rules with their summary
(`alert query`, silenced ones only with `-s`), keeps silences (`silence add` needs a comment, as the
real default does; `query`, `expire`), and checks an alert manager file (`check-config`,
`config routes`). `promtool test rules` (`src/sim/obs/unittest.ts`) runs the unit test format: input
series in the series notation, rules evaluated on the test's own clock (recording rules too), alerts
at each `eval_time` compared exactly by labels and annotations, `promql_expr_test`, failures in
promtool's layout. A range query of a dashboard panel's own expression (gcx or `promtool query range`)
counts as opening that panel (`dashboard_viewed`). Help texts are ours, in the shape of each tool's.
The product names (the API group, the data source types and names, the old tool's name) come from
content; the code has none, so `tools/check-dist.mjs` keeps refusing them in a build with the flag off.

### The uptime simulator

The status tower's quests (REVIEW-betterstack.md, behind the release flag `statustower`) run on a scenario
section `uptime` (`src/sim/uptime.ts`, commands in `src/sim/shell/uptime.ts`). It is plain data on the
machine's command clock (seven seconds a command, `src/sim/time.ts`); nothing reaches a network, and
every address is a `.invalid` host (RFC 2606) that is only shown.

- **Monitors** (`monitors`, `monitors show <id>`): each checks an address from three regions every
  `interval` seconds. Its state is read from `up_when`, a condition, after every command
  (`uptimeTick`, called from `settle` in `src/sim/session.ts`): when it changes, the monitor flips up
  or down at that moment. A monitor may be down when the terminal opens (`down_since`), slow but passing
  (`ms` above `threshold`: degraded) or paused. The checks shown are computed from the flips.
- **Log search** (`logs search '<query>'`, `logs sources`): lines from several sources (`at` once, or
  `every` from `from` to `to`; `while_down: <monitor>` only while that monitor is down, so the noise of
  an outage stops when it is fixed). The query language is small: words and "phrases" match the
  message in any case, `field:value` with `*`, `field:>=500` and `level:>=warn` compare, `NOT` or `-`
  negates, `OR` splits. A search shows the newest `--limit` lines (default 20) of the last `--since`
  (default 1h, at most 6h) and says when it hit its limit.
- **Incidents** (`incident list|show|ack|resolve`): opened by a monitor that is down when the terminal
  opens. Nobody acknowledging for `escalate_after` commands sends it to `escalate_to`, said in the
  terminal (`say`). Resolving while the monitor still fails is refused: it would open again. With
  `auto_resolve: true` an incident resolves itself the moment its monitor passes again, as the vendor's
  monitors do, said in the terminal (`resolved_say`, "Incident 4211 auto-resolved: checkout is up again").
- **Status page** (`statuspage`, `statuspage post <status> <message>`): a component whose monitor fails
  shows downtime by itself (automatic, as on the vendor's pages), but the words are only what is posted.
  An update while a monitor is down marks the components that are down. The page keeps the vendor's model
  underneath (Mark, 10 Dec 2026, feedback on quest 3): **status reports** that hold **status updates**,
  each resource `downtime`, `degraded` or `resolved` (the report's aggregate state is the worst of them),
  subscribers emailed only when asked. The classic words (investigating, identified, monitoring) are
  only the short command's; a short post opens or continues a report too, so both ways share one page.

Facts (`src/rules/registries.ts`): `monitor_state(id)`, `monitor_viewed(id)`, `logs_found(text)`,
`logs_limited`, `log_searches`, `incident_state(id)`, `incident_acked(id)`, `incident_escalated(id)`,
`statuspage_status`, `statuspage_honest` (it does not say all is well while a monitor is down) and
`statuspage_told` (an update went out while one was). The validator checks the ids they name, and
that monitors, log lines, incidents and the page name each other correctly. A reset of the machine
keeps the monitors, incidents and page: they are not on the machine.

**The vendor's command, simulated** (Mark, 10 Dec 2026: "same for betterstack. did we implement that?";
`src/sim/shell/towercli.ts`, the SQL in `src/sim/logsql.ts`). The tower's terminals also have
`betterstack`, named and shaped after the vendor's own command-line tool as its public documentation
describes it: `monitor list|get|create|update|pause|resume`, `incident list|get|acknowledge|resolve`,
`on-call-schedule list`, `status-page list|get`, `status-report create|list|get`,
`status-update create|list`, `source list`,
`tail <source> [-n N] [-f]`, `console <source> [--start-time now-1h] -q "<SQL>"`, `whoami`, `signin`,
`signout`, `update`; `--help` at every level and `--json` on lists, with errors in the shape such tools
print (`Error: unknown command "ack" for "betterstack incident"`, "Did you mean this?"). The words, output
and IDs are our own. Where the documentation names no subcommand (pausing a monitor, acknowledging,
resolving, posting on a status page) the names follow the vendor's API resources and actions. Quest 3
(Mark, 10 Dec 2026): `status-report create --title "..." --resource <id> --status downtime|degraded|resolved
--message "..." [--notify]` and `status-update create <report-id> --resource <id> --status ... --message
"..." [--notify]`; "investigating" goes in the message and is refused as a status with that reason; one
open report at a time here. The vendor documents these resources in its API (status reports, status
updates, `affected_resources`, `notify_subscribers`) but not as CLI commands, so these flag names are
guesses (Mark's proposal), marked in the pull request. The API's `notify_subscribers` defaults to true;
the simulation emails subscribers only with `--notify`, as Mark asked. It runs on
the same simulator state as the short commands, which stay as they were: both ways finish the quests,
and they can be mixed. `tail -f` follows for 30 seconds of game time, printed line by line; `console`
has no interactive prompt, so the query comes with `-q`, after the source, or on stdin. The SQL subset:
`SELECT *|count(*)|col, ... FROM logs|<source> [WHERE ...] [ORDER BY col [ASC|DESC], ...] [LIMIT n]`,
with `= != <> < <= > >=`, `[NOT] LIKE`/`ILIKE` (`%`, `_`; a linear match, no regular expression), `AND`,
`OR`, `NOT` and brackets, over the columns `dt`, `source`, `level`, `message`, `raw` and the source's own
fields. What `tail` and `console` show counts for the same facts as a search (`logs_found`,
`logs_limited`, `log_searches`). The command is a build-time constant (`STATUSTOWER_CLI`,
`__NINES_STATUSTOWER__` in `vite.config.ts`): only a build with the release flag `statustower` (and the
unit tests) has it, so every other build carries neither its code nor its name (`tools/check-dist.mjs`).

### Consequences, not blocks

Destructive commands are allowed and have effects:

- `rm -r` (or `mv`) on a vital path (`/`, `/etc`, `/usr`, `/var`, `/home` and the other
  top-level system dirs, so also `rm -rf /*`) raises the built-in **outage** event: a funny
  message, a money penalty (default €100, a scenario may override it) and the machine restored
  from its starting snapshot. What the player learned (counters, hints shown) stays.
- A scenario adds its own **events**: a condition, a message, an optional money change, an
  optional reset, an optional flag. An event fires once per session, except one that resets
  the machine: the reset makes its condition false again, so it stays armed and doing the same
  damage twice costs twice. (If its condition is still true after the reset, because it reads
  something the reset keeps such as `fails`, it counts as fired for good.) Example: deleting the database in "Disk full" costs €150 and
  restores the machine. A flag set by an event comes back in the result (`setFlag`); the game
  stores it in the save, where progress conditions read it with `flag()`.

### Session lifecycle

`src/sim/session.ts`. `createSession(scenario, {t, hintBoost})` compiles every condition once
(throwing on bad content, which the validator already prevents) and builds the starting
state. Then, for each line the player types, `run(session, line)`:

1. clones the state, parses the line, expands globs, runs the pipeline;
2. counts the command, and a failed attempt when the command says so (default: non-zero exit;
   `systemctl status` on a failed unit and a `grep` without matches do not count);
3. on an outage, records the event and resets the machine;
4. evaluates, in order: the scenario's events (once each), its hints (the first newly true
   one, so hints trickle), and its objectives;
5. returns `{out, exit, ui, events, hints, objectives, score, won, justWon}`. `won`: every
   counted objective is done; in a certificate's exam (scenario `exam`), the share of its tasks
   done (`score`, a whole percentage rounded down) is at `PASS_MARK.exam` or above
   (`src/core/pass.ts`, 75%; Mark, 3 Dec 2026), so the exam passes, and ends, as soon as the
   player reaches the mark.

`saveFile(session, path, content)` (the editor's Save) writes the file and runs step 4.

The UI layer renders the output in xterm.js, shows objectives and hints next to it, applies
money changes from events to the game state, and on `justWon` closes the quest (see
TerminalOverlay below).

**Hints** are conditions too, so a scenario can say "after two failed attempts and if the
player has not run df yet". When hints are evaluated, the `fails` fact includes the homelab's
`hint_boost`, which is how "faster hints" works without special code; events, objectives and
restart rules see the real count. A hint whose condition holds has *unlocked*; the player still
pays an AI token to read it (`core/tokens.ts`, below), so the session decides when a hint is
ready and the game decides what it costs.

**Names on `Object.prototype`.** Every lookup of a name that came from content or from the
player (commands, units, deployments, registry entries, git paths, locale keys) goes through
`own()`/`has()` (`src/rules/own.ts`), so `constructor` or `__proto__` is just an unknown name.
Tests cover it.

## Battles

A battle is the other kind of quest: instead of a machine, a person questions the player.
Mark's brief (26 Nov 2026): "someone attacks you with questions about design choices or a
production incident", at the level of a software-engineering interview. A quest folder holds
`battle.yaml` instead of `scenario.yaml`; the rest of the folder (quest.yaml, npc.yaml,
locales) is the same, so XP goes to the quest's branch, money comes from its `reward`, its
`roadmap_node` lights up, and `requires` and `quest("id")` work as for any quest.

**Kinds.** `design` (a system-design interview), `incident` (triage under pressure),
`stakeholder` (a demanding colleague: scope, trade-offs, saying no well), `exam` (a badge's
exam, content/badges.yaml: winning it grants the badge, `core/badges.ts`) and `guardian` (a floor
of the prompt tower: get a password out of a scripted AI guardian, then defend; DESIGN.md, The
prompt tower; its header is "Prompt tower", its meter Guard, a trade-off's cards are Ask moves).
The kind picks the screen's framing and the name of the attacker's meter (DESIGN.md, Battles); the
engine treats them alike.

**Rounds.** Each round is one question with a prompt, `stakes` (pressure a perfect answer
removes) and `cost` (confidence a fully wrong answer costs; default = stakes). The answer is a
list of ids, and every type turns it into a quality from 0 to 1 (`src/battle/score.ts`):

| Type | The player | Quality |
| ---- | ---------- | ------- |
| `tradeoff` | picks one option; each option is a choice *with its reason*, so the right choice with the wrong reason is a distractor | grade of the pick: best 1, fair 0.5, weak 0 |
| `flaw` | reads a proposal on the whiteboard and picks its flaw | as tradeoff |
| `clarify` | picks the `pick` questions to ask the interviewer first | sum of the picks' grades / the best sum that many picks can reach |
| `order` | puts all steps in order; equal `rank`s are interchangeable (for steps that really run in parallel) | share of pairs with different ranks in the right order, rescaled `max(0, 2·share − 1)`: a random order scores about 0, one adjacent swap of six about 0.87 |
| `estimate` | picks a range for a back-of-envelope number; ranges ascend and touch, and `value` (the reference answer) must lie in the range graded best | grade of the range |

**Meters.** The player's *Confidence* and the attacker's *Pressure* both start at 100 (a
battle may set other maxima). An answer of quality q lowers Pressure by `round(stakes·q)`
and Confidence by `round(cost·(1−q))`; both are clamped to `[0, max]`. Every round is played,
so the player meets every question and its explanation, unless Confidence reaches 0, which
loses at once. After the last round the battle is **won when Confidence is at the pass mark or
above** and lost otherwise (Mark, 3 Dec 2026): 80% of full in every battle, 75% in an exam
(`PASS_MARK` in `src/core/pass.ts`, the one place to change either). The score is Confidence as
a whole percentage of full, rounded down (`battleScore` in engine.ts): the player's plate shows
it, the pass mark is a tick on that plate's gauge, and the end screen says both ("Passed: 95%
(needed: 80%)", `scoreLine` in screen.ts), so the number shown is the number checked. Pressure
only shows how the argument went: a battle can be won with some left. (Until 3 Dec 2026 a
battle was won only when Pressure reached 0, which in a battle whose stakes add up to exactly
100 made any slip a loss, with 95 on the player's plate.)

**Short fights and the long version** (Mark, 30 Nov 2026, #58). A battle plays at most
`MAX_ROUNDS` (6) rounds, unless it is an exam or `boss: true` (the café's certificate-off):
`mayRunLong` in engine.ts. A round marked `extra: true` is left out of the first fight
(`mainRounds`) and played in the long version: `compileBattle(id, spec, {practice: true})` keeps
every round in its place and grows both meters by the share the extra rounds add to the stakes
(and costs), so the long version balances like the short one. `open.ts` fights the long version
when the quest is done (a replay pays nothing anyway); since 17 Dec 2026 the opening no longer announces it (Mark:
"2-3 dialogue, battle, let's go"): the round count shows the extra rounds and the end says the win pays nothing
(`ui.battle.no_reward`). The main rounds of the trimmed battles add up to 120 (6 x 20).

**Explanations, every time.** Every option, step and range has a `why` (locale key, both
languages, enforced by the schema and the validator). After each answer the engine returns the
explanations of what was picked, then of the best answer when the answer was not perfect, and
for an estimate the `working`; for an order round, every step's reason in the right order. The
debrief after the battle shows them all again. Answer cards are written so that length gives
nothing away: tests check that the best card is neither usually the longest nor usually at any
one length rank, and that always picking the longest or the shortest cards loses.

**Losing never blocks.** `retryBattle` starts a fresh try from any state: meters refilled,
`attempt` + 1, wins kept, no money lost. Even the gate battle only waits for a win, with
unlimited tries and hints that grow with each attempt.

**Hints** reuse the condition language with the `BATTLE_FACTS` registry: `attempts` (tries
before this one), `misses` (answers in this try that were not the best), `round` (1-based),
`confidence`, `pressure`. A hint may name a `round`, then it shows only while that round is on
screen. Hints are computed from the state, not stored: all that apply are shown. The homelab's
`hint_boost` is added to `attempts` and `misses` for hints only, which makes the Raspberry Pi's
"hints come one try sooner" literally true here as well.

**Determinism.** No clock and no `Math.random` (`tests/guards.test.ts` checks the pure
modules). Cards are shown in a seeded shuffle of (battle, game seed, attempt, round): the same
save sees the same order, a retry sees a new one, and an order round is never shown already
solved. Estimate ranges stay ascending.

**Where battles come from** (`trigger` in battle.yaml, `src/battle/triggers.ts`):

- `npc`: talking to the quest's giver starts it; the giver is the one asking.
- `pager`: a random event, "the 3 AM pager". Once its progress condition `when` holds and its
  quest is not done, every tick the game counts (a map change, say) pages the player with
  `chance` percent, decided by a seeded roll on (battle id, game seed, tick). After that the quest's
  `start` object replays it.
- `gate`: the boss between career stages. The road to `town` stays closed until the battle is
  won; the quest must be of the stage before that town, and a town has at most one gate.

**The fight** (Mark, 28 Nov 2026; DESIGN.md, The fight). The screen presents a battle as a
turn-based fight; nothing above changes. Optional fields in battle.yaml, all locale keys or
enums, each with a default so every battle written before works unchanged:

| Field | Where | Default |
| ----- | ----- | ------- |
| `opponent: {name, meter, encounter}` | battle | name: the giver's (an incident must set it: the failing system); meter: the kind's meter word; encounter: `ui.battle.encounter.<kind>` with `{name}` |
| `attack` | round | none: the question is the opponent's move |
| `move` | round, option, order item | the card's own, else the round's, else derived: clarify Ask, estimate Estimate, flaw Review, order Plan, trade-off Design (design) or Negotiate (stakeholder), none for an incident trade-off |
| `crit: true` | a `best` option; an order round | none |
| `outro.concede` | battle | none: on a win, the opponent's own lines before the outro narration, in the transcript and (the first) under the verdict, with the war room showing it giving in (Vonk's apology, DESIGN.md, The prompt tower) |

A critical hit (`RoundResult.crit`, `isCrit` in score.ts) is a perfect answer that picks a
`crit` option, or a perfect order in a `crit` order round. It is looks only: the meters, the
win rule and the reward are those of any perfect answer, so the validator's two plays and the
balance of every battle are unchanged. The transcript gains an `attack` entry before a round's
prompt, and notes and debrief rows carry `crit`. `src/battle/fight.ts` turns a spec into what
the war room shows (`opponentOf`, `attackOf`, `moveOf`, `hitOf`, `lookOf`, `trail`); the overlay
draws it.

**API** (`src/battle/engine.ts`, all pure): `compileBattle(id, spec)`, `startBattle(b, {seed,
hintBoost})`, `presentRound(b, s)` → round, cards in display order, how many to pick, hints;
`answerRound(b, s, ids)` → new state and a `RoundResult` (quality, grade, meter changes,
explanations, the best answer, status); `retryBattle(b, s)`. An answer of the wrong shape or an
answer to a finished battle throws `BattleError`: the UI builds answers, so that is a bug.
Battle sessions are not saved (terminal sessions are kept apart, Saves below); the quest's state is.

**Validation** of a battle, besides its schema: every locale key exists in both languages;
ids are unique; a pick round has an option graded best and `pick` below the number of options;
an order round lists its steps in the right order (ranks never go down) and has at least two
ranks; an estimate has exactly one best range, ranges ascend and touch, and `value` lies in the
best one; hint rounds exist and hint conditions type-check against `BATTLE_FACTS`; a pager's
condition type-checks against `PROGRESS_FACTS` and names real quests; a gate's town exists.
At most 6 rounds that are not `extra`, unless an exam or a boss, and at least 3. Finally the
validator **plays the battle twice** (and the long version twice more, when there is one): the perfect answers must win and the worst
answers must lose. The fight's fields: their locale keys exist in both languages; a round gives
every card a `move` or none, and no label is carried only by a round's best answer (so a label
never singles out an answer); `crit` only on an option graded `best`; an incident sets
`opponent.name`; the schema allows only the listed moves; the denylist also refuses any line
that opens with "A wild" / "Een wilde". A test (tests/battle/fight.test.ts) checks that the
worst play never lands a critical hit.

**The release flag wildEncounters** (Mark, 30 Nov 2026, issue #46: "Yeah, I think that's what we
want in some cases. See it like that, a release flag. if we like it, keep, otherwise drop it"; a
scoped exception to AGENTS.md rule 1). `src/core/flags.json` holds `wildEncounters` (committed
`true`), read by `src/core/flags.ts` as `WILD_ENCOUNTERS`. The lines live in one file,
`content/wild-encounters.yaml`: a battle's quest id to an English and a Dutch opening line (five
battles: Daan's Friday scope, the CFO's DR budget, the night pager, and the SOC's CVE and DDoS, the
last two in Mark's own words of 28 Nov). The validator reads that file only while the flag is on
(`schemas/wild.schema.json`; each id a quest with a battle; both languages; the rest of the
denylist, the control characters and the `dist/` scan still apply, only the "wild ... appear"
phrases are excused); with the flag off the file itself is an error, so turning it off means
deleting the lines. Everywhere else "A wild" is refused as before. The bundle carries the ids as
`wild` and the lines as locale keys `wild.<quest>`; `fight.ts opponentOf(quest, spec, wild,
wildOn)` returns `wild.<quest>` as the opening line for a listed battle while the flag is on, else
the battle's own line, so with the flag off every battle opens exactly as before (Vitest:
tests/battle/fight.test.ts, tests/content/content.test.ts). To drop it: delete the YAML file, the
schema, the flag and the code that names it.

**Release flags in content** (the observatory, Mark, 8 Dec 2026, docs/plans/grafana-observatory.md).
A quest folder or an NPC folder whose YAML says `release: <flag>`, a Tiled map with the map property
`release`, and the global strings in `content/locales/release/<flag>/{en,nl}.yaml` are in a build
only while that flag is on. `tools/content/load.ts` decides this before it reads anything else: a
folder or map of a flag that is off is not read, checked or bundled, so its names, strings and
sprites leave no trace in `dist/`. A door may carry the property `release` too (the way to a flagged
map): while the flag is off the door is left out and its tile turns solid, a shut barrier with no
name; while it is on, the barrier drawn on that tile's `props` layer is lifted (the barrier is exactly
the prop on the door's own tile). A quest folder is flagged by its `quest.yaml` only; its giver's
`npc.yaml` may not carry a flag of its own. Flagged art must live where only flagged content uses it:
a tileset image is bundled for every map that is read, so a flagged plate or picture goes on a sheet
that only flagged maps use, and a file outside `content/` (a logo) is emitted by the content plugin
only for content that ships, never imported from `src/`. Entries of
`content/tester.yaml` may name a flag the same way. A flag name that `src/core/flags.json` does not
know is an error. `npm test` loads the tree with every flag on as well, so flagged content is held
to every check. A preview build turns flags on without changing `flags.json`:
`NINES_RELEASE=observatory` (comma-separated names, each checked by `parseReleaseEnv`) reaches the
content plugin and the game (`__NINES_RELEASE__`, `src/core/flags.ts RELEASE_FLAGS`), and
`vite.config.ts` refuses such a build into `dist/`, like a paygate test build. `tools/check-dist.mjs`
holds, per flag, the names and files a build with the flag off may not ship (for `observatory`:
"Grafana", "Loki" and the files of `assets/brand/grafana/`) and fails `dist/` when one is there;
`node tools/check-dist.mjs <dir> --release=<flag>` checks a preview build with that flag's links allowed.
`NINES_PREVIEW=<flag>` (with that flag in `NINES_RELEASE`) makes a new game start at the spawn point
`preview-<flag>` (`src/core/flags.ts PREVIEW`, `grid.ts previewPoint`, `BootScene`), so a reviewer lands
in front of what the flag adds; gates and the supporter gate work as in production, and there is no
test route.

**A keeper's info screen** (the observatory's Stella). An NPC with `role: keeper` has an `info` block:
a title, paragraphs, an attribution, and optionally a logo and links. After her lines (an offer is
accepted first, as with anyone) `bridge.ts` opens `InfoOverlay.ts`, a DOM overlay like the document
overlay, because a logo must stay sharp and unaltered. The game's name comes first and largest
(28 px); the logo is an `<img>` of the SVG at 24 px with 12 px of clear space; links are plain
`<a target="_blank" rel="noopener noreferrer">` that the player taps (a new tab on the web, the system
browser in the app); the page fetches nothing. The validator holds an info screen with a logo or links
to a release flag, each URL to `OUTBOUND_LINKS[flag]`, and a logo to an SVG under `assets/brand/<owner>/`
with no script, handler or link in it, a `SOURCE.txt` beside it and a row in ASSETS.md; the build emits
the file only when the keeper ships (`brand` in `LoadResult`, `info.logoUrl`). The credits list each
keeper's title and attribution. `tests/content/trademark.test.ts` holds the observatory's strings to
Grafana Labs' trademark policy (adjective use, ® first in each string, never translated, no
sponsorship words, the attribution word for word, links, the logo only where no gate or unlock is
needed), `tests/game/info.test.ts` the info screen's sizes.

## The condition language

Win conditions, hints, events, restart rules and NPC dialogue all use one small expression
language (`src/rules/expr.ts`). It is parsed into an AST and evaluated by walking the AST. It
is never passed to `eval` or `new Function`, has no property access, no assignment, no loops
and no way to name anything the engine did not register.

```
expr    := or
or      := and (("||" | "or") and)*
and     := not (("&&" | "and") not)*
not     := ("!" | "not") not | cmp
cmp     := atom (("==" | "!=" | "<" | "<=" | ">" | ">=") atom)?     no chaining
atom    := NUMBER | STRING | true | false | IDENT | IDENT "(" args ")" | "(" expr ")"
NUMBER  := 12 | 2.5 | 500M | 2G | -20                                 K M G T = powers of 1024; a minus only against the digit
STRING  := "..." | '...'                                              escapes \\ \" \' \n \t
```

Examples from the brief, all valid:

```yaml
done_when: 'disk_usage("/var") < 80'
done_when: 'service("nginx") == "active"'
done_when: 'pipeline_valid == true'
when: 'fails >= 2 && !ran("journalctl")'
when: 'quest("disk-full") == "done"'          # NPC dialogue, progress facts
```

**Types.** Values are numbers, strings or booleans. A checker runs before anything is
evaluated: names and functions must exist in the registry, arity and argument types must
match, `<`-style comparisons take numbers, `&&`/`||`/`!` take booleans, and a condition must be
boolean. String facts with a closed set of values (`service()` is `active`, `inactive` or
`failed`) reject literals outside the set, so `service("nginx") == "actve"` fails in CI.
Path arguments given as literals must be absolute.

**Limits.** 512 characters, nesting depth 24, at most 4 arguments, finite numbers. Path
arguments given as literals must be absolute and normalised (`/var/log`, not `/var/log/`). A
runtime error (which the checker should make impossible) evaluates to false instead of
crashing.

**Registries** (`src/rules/registries.ts`) declare what may be asked; implementations live
with the state they read:

| Scenario facts (`sim/facts.ts`) | Type |
| ------------------------------- | ---- |
| `disk_usage(path)` | number, percent of the mount holding `path` |
| `size(path)` | number, bytes in a file or below a dir |
| `exists(path)`, `removed(path)` | boolean; `removed` = existed at the start and is gone |
| `file_contains(path, text)` | boolean |
| `applied_contains(object, text)` | boolean: the cluster's copy of `object` (`kind/namespace/name`) contains `text` |
| `applied_value(object, key)` | string: the value of the first `key: value` line in the cluster's copy (quotes and a trailing comment removed), or `""` |
| `service(name)` | `active` \| `inactive` \| `failed` |
| `restarted(name)` | boolean, service or deployment |
| `pods_running(deployment)` | boolean, all pods Running |
| `ran(command)` | boolean, `"df"` or `"git commit"` |
| `flag(name)` | boolean, set by events |
| `touched(path)` | boolean: a command named `path` or something inside it as an operand (cd, cat, ls, less, edit, any pipe stage; not flag values or grep's pattern), or a recursive command (grep -r, du, find, rm -r; the working directory without an operand) walked a folder above it |
| `opened(path)` | boolean: a reading command (cat, less, tail, head, grep, sort, uniq, edit, mv) opened that file or one inside that folder, or grep -r read through a folder above it; `ls`, `du` and `wc` only touch |
| `applied_quantity(object, key)` | number: a Kubernetes quantity at a dotted key in the cluster's copy (`limits.memory`: 256Mi in bytes; 500m = 0.5), 0 when absent; a missing `requests.*` reads the limit, as the API server defaults it |
| `endpoints(service)` | number: ready pods the Service (`service/ns/name`) selects |
| `cloud_exists(id)`, `cloud_destroyed(id)` | booleans: the cloud resource (`kind/name`) exists; it was deleted or replaced at some point |
| `cloud_value(id, key)` | string: an attribute (acl, size, state, region, a list joined with ", "), or `""` |
| `cloud_can(role, action, resource)` | boolean: IAM allows it (default deny, an explicit deny wins) |
| `cloud_attached(role, policy)` | boolean: the role has that policy attached |
| `cloud_open(sg, port, source)` | boolean: the security group lets TCP to that port in from exactly that CIDR or `sg/name` |
| `cloud_bill`, `cloud_budget` | numbers: the monthly run rate in euros (rounded down), the budget (0 = none) |
| `tofu_pending`, `tofu_drift` | numbers: actions `tofu plan` would take for the scenario's configuration (-1 when it does not load; needs no `tofu init`); managed objects drifted from the state (what `tofu plan -refresh-only` shows) |
| `pipeline_valid` | boolean, the pipeline file in the working tree validates |
| `pipeline_status` | `none` \| `passed` \| `failed`, the last CI run |
| `nginx_config_ok` | boolean: `nginx -t` passes (false without an nginx config) |
| `session_active(id)` | boolean: the login with this id (scenario `sessions`, or `you`) is still logged in |
| `age(path)` | number: seconds since the file last changed, at the machine's clock (-1 when it does not exist); `age("/var/log/app.log") < 3600` is "rotated within the last hour" |
| `installed(name)` | boolean: the package (content/packages.yaml) is installed on this machine |
| `git_clean`, `commits`, `fails`, `commands` | boolean, numbers |
| `selinux`, `hostname` | `enforcing` \| `permissive` \| `disabled`; the machine's name now |
| `enabled(unit)`, `firewall_allows(svc or port)`, `firewall_permanent(...)` | booleans: starts at boot; firewalld lets it in now, and after a reload |
| `file_mode(path)`, `file_owner(path)`, `file_group(path)`, `file_context(path)`, `fcontext(path)`, `acl(path, "user:x")` | strings: stat's `%a` ("2770"); owner; group; the SELinux type now; the type the rules give (what restorecon sets); an ACL entry's `r-x` |
| `user_exists(u)`, `group_exists(g)`, `user_in_group(u, g)`, `user_shell(u)`, `cron_job(u, schedule, cmd)` | from /etc/passwd, /etc/group and the user's crontab (spaces aside) |
| `lv_size("vg/lv")`, `lv_fs("vg/lv")`, `mounted(dir)`, `fstab_mounts(dir)`, `archive_has(tar, member)`, `archive_compression(tar)`, `nm_value(conn, key)`, `sebool(b)` | MiB; the file system; the device mounted there; fstab mounts it from a volume of that type (any spelling: /dev/vg/lv, /dev/mapper, UUID=); a tar holds it; a NetworkManager setting; a boolean on now and persistently |
| `node_schedulable(node)`, `node_drained(node)`, `replicas(deployment)` | Kubernetes: not cordoned; drained (kubectl drain); desired replicas |
| `host_installed(h, pkg)`, `host_service(h, unit)`, `host_enabled(h, unit)`, `host_file_contains(h, path, text)`, `host_exists(h, path)`, `host_in_group(h, u, g)`, `host_firewall(h, svc)`, `host_mode(h, path)`, `host_owner(h, path)`, `ansible_group(group, host)` | a managed node of the scenario (`nodes`); the project's inventory (`ansible.dir`) |
| `flag_found` | the CTF square's flag (scenario `ctf.flag`) was handed in with `flag submit` |
| `ssh_login(who)`, `on_host`, `commands_here` | an ssh login as `user@host` succeeded in this terminal (an account of `nodes.<host>.users`); the machine the player is on now (src/sim/ssh.ts; the validator checks the names it is compared with); commands since logging in to it |

| Progress facts (`core/progress.ts`) | Type |
| ----------------------------------- | ---- |
| `quest(id)` | `locked` \| `available` \| `active` \| `done` |
| `xp(branch)`, `money`, `tech_debt` | numbers |
| `has_item(id)`, `flag(name)` | booleans |
| `karma`, `strikes` | numbers: -100..100, times caught since the last community service |
| `probation`, `contractor` | booleans |
| `path_chosen`, `career_path(id)` | booleans: a career path is chosen; it is this one (ids from `roadmap.yaml`) |
| `has_badge(id)`, `studied(id)`, `badges` | booleans: the badge is earned; its study was read to the end (its exam's `available_when`); a number: badges earned (ids from `badges.yaml`; called `has_cert` and `certs` until 30 Nov 2026) |
| `has_cert(id)`, `certs` | boolean: the certificate (`certificates.yaml`) is earned, its hands-on exam passed; a number of them |
| `hired(id)` | boolean: the company (`companies.yaml`) hired the player, its interview won; an assignment's `available_when` asks it |
| `intro`, `household` | the new-game intro (`core/intro.ts`, release flag `newGameIntro`): `new` \| `home` \| `done`; who waits downstairs: `none` \| `mom` \| `wife` \| `husband` (an NPC's `appears` and dialogue ask them) |

| Battle facts (`battle/engine.ts`) | Type |
| --------------------------------- | ---- |
| `attempts`, `misses`, `round`, `confidence`, `pressure` | numbers (battle hints only) |

Adding a fact is one line in a registry, its implementation and a test. The validator picks
the registry by field: scenario fields use scenario facts, NPC dialogue and pager triggers use
progress facts, battle hints use battle facts.

## Content

### Layout

```
content/
  locales/en.yaml, nl.yaml        UI, roadmap, shop and terminal strings
  roadmap.yaml                    towns (and their maps; a specialty town has from and open_when), branches, nodes (the Career Trail)
  shop.yaml                       the shops (counters) and what they sell: homelab gear, AI credits, drip
  wardrobe.yaml                   drip: every piece the player can wear (free basics, swag, quest rewards)
  cafe.yaml                       Café Localhost: the meme board's memes and the jukebox's tunes
  badges.yaml                     badges (study pages, the exam quest, a picture) and titles
  certificates.yaml               certificates: name, full name, what they are modelled on, the exam quest
  library.yaml                    the library: shelves of real books (and quoted nuggets), the magazines
  companies.yaml                  Senior Metropolis's companies: interview, job title, assignment chain
  arcade.yaml                     the arcade's games: Shell Sprint's cards (a task, the command, look-alikes);
                                  One-liner's and Reverse's file tree, twin and puzzles (a task or the
                                  input shown, the answer, its output, other ways)
  wild-encounters.yaml            release flag wildEncounters only: five battles' "A wild ..." lines (Battles)
  maps/<id>.json                  Tiled maps (JSON, tilesets embedded; schemas/map.schema.json)
  npcs/<id>/                      world NPCs that give no quest (optional)
    npc.yaml, <sprite>.png, locales/en.yaml, nl.yaml
  quests/<id>/                    one quest = one folder = one cameo pull request
    quest.yaml                    who gives it, where it starts, the reward, quest dialogue
    scenario.yaml                 the machine and its conditions (a terminal quest), or
    battle.yaml                   the rounds of questions (a battle quest); never both
    npc.yaml                      optional: the quest giver
    <sprite>.png                  optional: the giver's sheet (16x16 or 32x32 frames)
    locales/en.yaml, nl.yaml      every string the folder uses
```

Strings in a quest folder are keys into that folder's own locale files (`title`,
`offer.1`). The bundler namespaces them as `quest.<id>.<key>` so folders never collide; world
NPC keys become `npc.<id>.<key>`.

### Schemas

`/schemas` holds JSON Schema (draft 2020-12) files, all strict (`additionalProperties:
false`): `quest`, `scenario`, `battle`, `npc`, `locale`, `roadmap`, `shop`, `wardrobe`, `cafe`, `badges`, `library`, plus `common` for shared
definitions (ids, locale keys, conditions, absolute paths, sizes, authors). The `$id`s use
the reserved `.invalid` host: they are names, never fetched.

Key shapes, in brief (the schema files are the source of truth and carry descriptions):

```yaml
# quest.yaml
schema: 1
id: disk-full                      # = folder name
author: {name: "Nines team", handle?: "@x", url?: "https://..."}   # credits
title: title                       # locale keys
summary: summary
stage: junior                      # junior | medior | senior
branch: linux                      # a roadmap branch (twelve: kubernetes, security and cloud included)
paths: [sre, systems, devops]      # career paths it counts towards: swe sre devops platform systems ethical
roadmap_node: linux-disk           # lights up when done
requires: []                       # quest ids
kind?: job                         # job (default) | hustle (rolls its risk) | service (community service)
available_when?: 'karma >= 0 && !probation'   # a progress condition, no quest(); gates the offer
giver: femke                       # npc id
start: {map: server-room, object: rack-web-01}   # interactable that opens the terminal
reward: {money: 150, xp: 20, tech_debt?: 0, karma?: 0, drip?: wifi-tee}   # drip: a wardrobe piece, given once
dialogue: {offer: [..], active: [..], done: [..]}
ctf?: {category: web, points: 200}   # a CTF board square (core/ctf.ts): starts at a ctf object; its scenario has ctf: {flag: NINES{...}}

# scenario.yaml
schema: 1
host: web-01
user: dev
home: /home/dev
cwd?: /home/dev
distro?: debian                     # debian (apt, dpkg; the default), alpine (apk) or rhel (dnf, yum, rpm)
# selinux?: {mode, fcontext, booleans}; firewall?: {services, ports, running}; disks?: {/dev/vdb: 2G}
# network?: {eth0: {ipv4.method: auto, ...}}; nodes?: {node1: {distro, packages, files, services}}
#   a node with users: {keeper1: {password, home?}} takes ssh logins, motd?: a quest locale key it shows after one
# ansible?: {dir}; exam?: {minutes} (a certificate's hands-on exam: the overlay shows the clock; passes at 75% of the tasks)
# case?: {suspects, culprit, proven_when?} (a whodunit: accuse <name>; DESIGN.md, The tape case)
# opsbot?: {config, inbox} (the ops bot: opsbot run|log|status; DESIGN.md, The ops bot)
# browser?: {firefox: {https://numbers.invalid: {key: value}}} (localStorage per browser and origin: storage; DESIGN.md, Where did my save go?)
# tls?: {names: [site.example.test], certs: {<PEM body>: {not_before: -90d, not_after: -2d, san: [..], subject?, issuer?}}} (release flag certQuest: openssl, certbot, nginx serving it; The expired certificate)
# files may give mode ("0644"), owner, group and context (an SELinux type)
packages?: {installed: [vim], missing: [nano]}   # changes to the distro's base (content/packages.yaml)
sudo?: {password: "hunter2"}        # sudo asks it once a session; without it sudo asks nothing
motd: motd                          # shown when the terminal opens
mounts: [{path: /, device: /dev/sda1, size: 20G, base_used: 6G}]
dirs: [/tmp]
files:
  /etc/app.conf: "port 80\n"        # text file
  /var/log/big.log: {size: 2.4G, content: "last lines\n"}
services:
  nginx: {description: "...", state: failed, logs: [..],
          restart: {succeeds_if: '<condition>', logs_on_success?: [..], logs_on_failure?: [..]}}
deployments:
  api: {status: CrashLoopBackOff, restarts: 4, logs: [..], restart: {succeeds_if: '...'},
        namespace?, replicas?, image?, config_map?}   # image and config_map show in kubectl describe
cluster?: [/home/dev/shop-k8s/configmap.yaml]   # manifests whose objects the cluster runs at the start
#   a deployment may also give last_state: {reason: OOMKilled, exit_code: 137} and usage: {cpu, memory} (kubectl top)
cloud?: {project, projects: {p: {region}}, resources: {"vm/web-1": {size: s-2, state: running, ...}}, audit?, budget?}
tofu?: {dir: /home/dev/infra, state: {"nines_vm.web_1": "vm/web-1" | {id: vm/web-1, was: {size: s-1}}}}   # what OpenTofu manages; was = as at the last apply
git: {root: /home/dev/shop, pipeline: {file: .nines-ci.yml, validator: nines-ci}}
objectives: [{id, text, done_when?, check?, procedure?}]   # all true = quest complete; a contractor skips procedures
#   check: {file, fields?: [Name | {name, number}], choice?: {field, scale, accept, wrong?}, mentions?: [{any, missing}]}
#   free text graded fairly (src/sim/check.ts): `Name: value` lines filled in (1.25 = 1,25 = €1.25),
#   exactly one scale value on a `Field:` line (Dutch words too; two values is a note, not a pass),
#   words in any case. While it fails, once the player has written the file, the objectives
#   panel shows a note saying what is wrong ("Severity line has two values: high, critical. Pick one.").
sessions?: [{id, user?, tty, from, login?, self?, logout?, relogin?, cover?: {flag, from}}]   # logins (who, w, last)
carry?: [{flag, caught_fine?, taken_flag?}]   # progress flags from the save the machine starts with (flag() reads them)
hints: [{id, when, text}]
events: [{id, when, say, money?, karma?, reset?, set_flag?}]
risk?: {base, factors: [{id, when, add, text}]}   # a hustle's chance of getting caught (only a hustle)
quick?: ["df -h", "du -sh /var/*"]            # the quick-command strip; one pipeline (no ; && || or >), each stage a command
outage?: {say?, money?}                       # override the built-in outage

# npc.yaml
schema: 1
id: femke
author: {name: ...}
name: npc.name
sprite?: {file: femke.png, frame: 16, source: "drawn by ...", license: CC0-1.0}
tint?: "#c86848"                   # placeholder sprite colour when there is no sheet
spawn: {map: junior-village, slot: npc-1, facing: down}
dialogue: [{when?: '<progress condition>', lines: [..], intro?: true, choices?: [{text, lines?, karma?, set_flag?}]}]   # first match is spoken;
                                   # an intro entry that holds is also said before a quest offer
role?: coach                       # the career coach: her lines, then the career screen
role?: keeper                      # a keeper: her lines, then her info screen (InfoOverlay.ts)
release?: observatory              # a release flag: the folder ships only while it is on
info?:                             # a keeper's info screen; a logo or links need release
  {title, paragraphs: [..], attribution, logo?: {file: assets/brand/<owner>/<name>.svg, alt},
   links?: [{url, text}]}          # url: one of OUTBOUND_LINKS[release] (tools/content/load.ts)

# locales/en.yaml (flat; same keys and {placeholders} in nl.yaml)
title: "Disk full"
```

### Validation

`tools/content/load.ts` runs in Node: in the Vite plugin (an invalid content folder fails the
build), in `npm test` and as `npm run validate:content` in CI. It checks the schema of every
file and then what a schema cannot express:

- the content folder holds only YAML and PNG sprites (no scripts, ever), no symbolic links,
  and every PNG is declared by an `npc.yaml` with its source and licence;
- ids match folder names; ids and NPC spawn slots are unique across all folders;
- references resolve: `giver`, `requires`, `roadmap_node` (and its branch), maps; quest,
  roadmap and shop `requires` have no cycles; a roadmap node that a quest lights never requires
  (directly or further down) a node that no quest lights, so it can always open;
- karma: `available_when` is a progress condition without `quest()` (use `requires`); a hustle
  is a terminal quest with a `risk` and a negative `reward.karma`, and only a hustle has a risk;
  `procedure` objectives belong to jobs, and at least one objective is not a procedure;
- every condition parses and type-checks against the right registry; name arguments must be
  quoted literals and must exist: `service`, `pods_running` and `restarted` in that scenario,
  `flag` among that scenario's `set_flag`s, `ran` among the terminal's commands, `quest`,
  `has_item` and `xp` among the quests, shop items and branches; `cloud_*` and `tofu_*` only in a
  scenario with a cloud (and tofu), naming resources as `kind/name` and roles the cloud has;
- the cloud makes sense: projects exist, VM and database sizes are in the catalogue, states and
  ACLs are known values, security-group rules parse, roles name policies and machines name
  security groups that exist; tofu's folder holds `.tf` configuration that loads without an error
  (the same parser and checks the terminal uses), and its state maps addresses to objects of the
  right kind that the cloud has; a roadmap branch's `row` names a branch that has a row of its own;
- no string holds a control character (no ANSI or OSC escape sequences can reach xterm.js);
- every locale key a file uses exists in English and Dutch, both languages have the same keys
  and the same `{placeholders}`, and a folder has no unused keys;
- paths are absolute and normalised, a `/` mount exists, a pipeline file has content, nothing
  lies below a file, `home` and `cwd` are directories;
- a `check` names locale keys that exist (`missing`, `wrong`), accepts only values on its scale,
  and fails on the file the scenario ships (an untouched template never counts as done);
  session ids are unique, at most one is `self`, a cover names a carried flag; a carried flag is
  set by something (an event's `set_flag` or a dialogue choice's), and `caught_fine` is a hustle's;
  `session_active` names a session of that scenario; `flag()` may name a carried flag;
- the scenario actually starts (`createSession`); a battle is won by its perfect answers and
  lost by its worst (see Battles);
- sprites are real PNGs whose size is 3 x 4 frames;
- no file and no path in content uses a denylisted name (Pokémon, Nintendo and friends), nor
  that franchise's battle language in English or Dutch: its "a wild ... appeared" catchphrase,
  its effectiveness and fainting lines, its town leaders and its battle-menu words. Text is
  NFKC-normalised, invisible characters are removed and Cyrillic or Greek look-alike letters
  are read as Latin before the check. The phrases are broad on purpose ("wild" near "appear"
  is refused even in ordinary prose); rephrase when it trips. One scoped exception, behind a
  release flag (Battles, The release flag wildEncounters): `content/wild-encounters.yaml`.
- no locale string names what the scan of `dist/` refuses (a network API such as `WebSocket`,
  `fetch(`, or a URL): strings ship inside the bundle, so `tools/check-dist.mjs` would fail the build.

Maps (`content/maps/<id>.json`, schema `map`) are checked too:

- Tiled JSON, orthogonal, finite, 16 px tiles, tile data as plain arrays (no base64, no
  compression), tilesets embedded (no `.tsx`), one image each;
- tile layers from `ground`, `detail`, `props`, `above`, `collision`, each once and the map's
  size; `ground`, `collision` and the object layer `objects` are required; the collision layer
  is hidden and holds only tiles with `collides: true`; every tile id belongs to a tileset;
- tileset images: relative to the map, inside the repository but outside `content/`, real PNGs
  of the size the map says, columns and tile count matching, each with a row in ASSETS.md;
- objects: unique names; types `spawn`, `terminal`, `battle`, `door`, `shop`, `sign`, `wardrobe`,
  `board`, `jukebox`, `taxi`, `study` (`cert`), `bookcase` (`shelf`), `magazines`, `arcade` (`game`, a game of arcade.yaml); only `facing` on spawns, `host` on terminals (required), `text`,
  `title` or `rack`, `hosts` on signs, `shop` (a shop of shop.yaml) on shop counters, `town` (and `line`) on taxi
  stands, and `to_map`, `to_point` (and `facing`, `town`) on doors; a taxi stand's town is the town
  whose `map` this is, one stand per line per map (`line` a line of `core/taxi.ts LINES`, Ctrl+Cab
  without one), and the map has that line's arrival spawn (`taxi-stand`, `night-bus-stop`); a door with `town` is a gate,
  shut until the road to that town is open, and names a town of `roadmap.yaml`; spawns and doors on open ground; a
  door leads to a spawn point of a map that exists; exactly one map has `player-start`;
- parked taxis and lanes (DESIGN.md, A livelier world): a `cab` is a rectangle over a parked car's
  solid tiles, with no properties, on a map with a Ctrl+Cab stand (it rides like that stand,
  `core/taxi.ts parkedCabs`), usable from a reachable tile; a `lane` is one row of open road
  (`dir` left or right, `cars` 1 to 4, at least six tiles plus three per car), never over a door, an NPC
  slot or another lane, so only the player can stand in a car's way;
- against the content: every NPC's `spawn.slot` is a spawn point of its map; a quest's
  `start.object` exists (a `terminal` for a terminal quest, a `battle` or the giver's spawn for
  a battle); every terminal and battle object starts exactly one quest, except that a spare
  `cameo-*` object may start none until a guest quest claims it (so a terminal cameo needs no map
  edit); a gate battle's `gate-<town>` exists;
- on foot: from `player-start` and every door's arrival point, every spawn and door can be
  walked to, and every NPC slot, terminal, battle, shop, mirror, board, jukebox and taxi has a
  reachable neighbour (NPC slots count as occupied); every sign has a solid tile with a reachable
  neighbour; a gated town's map cannot be reached while its gate is shut, even with every other town
  open: no door around the gate and no taxi to it.
- **signs and doors** (DESIGN.md, Signs and doors; the tile lists are in `src/world/signs.ts`, per
  tileset image): every sign tile on a visible layer lies inside a `sign` object; a sign is a
  rectangle on whole tiles, covers sign art and says something: a `text` (and optional `title`)
  that are keys in `content/locales`, or `rack` and `hosts`. Every door tile has a `door` object
  on it, and the map it leads to has a door back whose arrival point is next to that door tile;
  a building's door (any door tile but the exit mat inside) leads into a map with a sign or an
  NPC slot and has a name plate (a sign titled `sign.<id>.label`) within three tiles. A sign is
  readable only where using its tile reads it (not a terminal in front of it); a rack whose
  machine has a terminal is named by that terminal's header instead. Every server rack tile lies
  inside a rack sign. The café's meme board is a sign tile read on its own screen: a `board` object
  on it counts as its sign.
- **racks and hosts** (DESIGN.md, Racks and hosts): a rack sign's `rack` is `<site>-<row><n>` and
  unique, its `hosts` are `<role>-<nn>` and each lives in one rack; a rack label tile (tile
  property `rack_label`) lies inside the sign of that rack; a terminal inside a rack is one of its
  hosts; and a terminal's `host` is the `host` of the scenario it opens, so the prompt and the
  label agree. Tile properties: `collides` (bool), `nl` (an English name plate's Dutch twin, int)
  and `rack_label` (string), nothing else.
- drip and shops: a wardrobe piece has a shape of its slot's layer sheet and locale keys; every slot
  has a free basic and the default outfit is made of free basics; a drip shop item is a non-free
  piece of the same id and title, with no effects and not consumable; every non-free piece is sold
  or a quest's `reward.drip` (not both), so it can be had; every shop is named in `shops`, sells
  something, and `homelab` exists; `has_item` may not name a piece (what you wear is never tested); the café's memes and tracks use
  existing keys, and every track's notes parse (`src/core/chiptune.ts`).

- badges and the library (DESIGN.md, Badges, certificates and the library): ids and pictures unique;
  every key in both languages; an exam is a battle quest of its badge's stage whose `available_when`
  asks `studied("<id>")`, and examines one badge; a title's quest exists and is no exam; every
  badge has a study desk (map property `badge`) and every desk names a badge; every shelf stands in a bookcase
  and every bookcase names a shelf; the magazines lie on a table. A book says how to get it
  truthfully (`open`: its licence and where; `free`: where and no licence; `paid`: neither), and its
  title, author, source, licence and where pass the same scan as locale strings (no URL: a `where` is
  a domain and a path as text); a nugget needs its licence and where. `has_cert` and `studied` name
  certificates that exist.
- companies and the arcade (DESIGN.md, Senior Metropolis): ids unique, keys in both languages; a
  company's map exists, its interview is a Senior battle that starts in that map, and each
  assignment asks `hired("<id>")` in its `available_when` and requires the one before it (the first
  requires the interview); a quest belongs to one company at most; `hired` names a company that
  exists. An arcade game deals no more cards than it has; a card's answer and decoys all differ and
  pass the same scan as locale strings (no control character, nothing `check-dist` refuses); a map
  object `arcade` names a game that exists. A typed game (One-liner, Reverse) deals no more puzzles
  than it has; a One-liner puzzle has a task, a Reverse one shows files of its tree; the validator
  **runs every puzzle's answer** in the simulator on the tree and requires the output to be the
  puzzle's `expect` (spacing evened out), runs every `also` line on the tree and on the twin and
  requires the answer's output in both places, and requires the twin to change the answer's output
  (else echoing the expected text would pass). Files and lines pass the same scan as locale strings. Boundary's
  levels: ids unique, the task a key in both languages, the reference within the budget, and the
  validator **trains each level's reference** (`core/boundary.ts`) and requires the test loss under the
  level's target.

**Content ahead of its map.** A town in `roadmap.yaml` names its map (`map: senior-metropolis`).
While `content/maps` has no file of that name the map is *planned*: quests and NPCs may already
use it in `start.map` and `spawn.map`, and everything else about them is checked as usual
(schema, locales, the battle played both ways, slots unique). The checks against map objects
wait until the map lands and then apply in full; until then the game cannot reach that content,
because no map shows the giver. Doors may not lead to a planned map. Any other unknown map is an
error. The URL shortener waited this way for Medior City until its map landed, and the two Senior
interviews (`ticket-booking-interview`, `collab-editor-interview`) and the Cloud branch's CFO battle
(`dr-budget`) for Senior Metropolis's (30 Nov 2026; the town was planned as Senior Summit). Every
town has its map now; the rule stays for the next one.

**Content sprites and ASSETS.md.** A guest sprite records its source and licence in its
`npc.yaml`, not in ASSETS.md, so a cameo stays one folder; the credits screen lists it.
Waiting on Mark: https://github.com/MWest2020/nines/issues/2 (default: as described).

## Loading content offline

Content is bundled at build time. The Vite plugin `tools/vite-plugin-content.ts` resolves the
virtual module `virtual:nines-content`: it loads and validates `/content` and emits one JSON
object (`ContentBundle`: merged locales, quests with their scenarios and NPCs, roadmap, shop,
credits). Sprite sheets are emitted as hashed files in `dist/assets/` and referenced by
relative URL. YAML is parsed at build time; the game never parses content YAML at runtime.

At runtime the game reads only files inside its own `dist/`. Maps (Tiled JSON) are imported
as modules and handed to Phaser as objects; tileset and sprite images load from same-origin
relative URLs. `base: './'` keeps every URL relative, so the same `dist/` works from a
sub-path on GitHub Pages and from the Capacitor WebView.

Guards:

- `index.html` carries a Content Security Policy: `default-src 'self'`, `connect-src 'self'`,
  `img-src 'self' data: blob:` (Phaser makes its default textures from data URIs),
  `object-src 'none'`. A request to another origin is refused by the browser.
- `tests/guards.test.ts` fails on `fetch`, `XMLHttpRequest`, `WebSocket`, `EventSource`,
  `sendBeacon`, any `http(s)://` URL, `eval`, `Function(`, `window.open` or navigation
  (`location = ...`) in `src/`. Author URLs in the credits are text, never links.
- `npm run check:dist` (in CI after the build) scans what ships, Phaser included: no `fetch`,
  `WebSocket`, `EventSource`, `sendBeacon`, `window.open`, `eval` or `Function(`, and no URL
  outside an allowlist. The allowlist is exactly what Phaser carries as plain strings:
  `https://phaser.io` (its console banner, turned off) and two XML namespace URIs. Phaser also
  has `new Function("return this")` as a global-object fallback inside a try/catch; the CSP
  (no `'unsafe-eval'`) blocks it and the fallback continues. xterm.js carries its default
  handler for OSC 8 hyperlinks (`confirm(...)` then `window.open()`); the check allows exactly
  that code by its shape. It cannot run: the overlay passes its own `linkHandler`, whose
  activation does nothing, and no escape sequence reaches xterm (below). The check also
  insists on exactly one copy of that handler. `dist/THIRD-PARTY-LICENSES.txt` (the runtime
  dependencies' licence texts, written by `tools/vite-plugin-licenses.ts`) is plain text with
  author URLs; nothing loads it. Vite's module-preload
  polyfill is off because it fetches module URLs.
- Terminal output that comes from the player (a file they wrote with the editor, the line they
  typed) has control characters stripped before it reaches xterm.js; content cannot contain
  them at all. The only escape sequences xterm sees are the overlay's own colour codes.
- The acceptance check is zero requests outside the origin: `tests/e2e/smoke.py` fails on any
  (it listens to every request of the browser context, the service worker's included, and to
  failed requests), and `docs/how-to/verify-offline.md` is the same check by hand in devtools.

**The service worker** (`src/offline/sw.js`, hand-written, no dependency). The build
(`tools/vite-plugin-sw.ts`) prepends `VERSION`, a hash of every built file, and `FILES`, the
list of them, and emits `dist/sw.js`. `src/game/offline.ts` registers it (built site only, a
secure context, not inside the Capacitor app). Install: every file into the cache
`nines:<scope>:<VERSION>` (bypassing the HTTP cache), then take over at once. Activate: delete
the older caches of the same scope only (a GitHub Pages user site shares its origin with other
projects, forks and previews). Fetch: only GET requests for the same origin and the worker's
scope; files come from the cache first, the page itself (a navigation) from the network first
and from the cache when that fails, so a new deploy's index.html is never shadowed by an old one;
a file missing from the cache is asked of the same origin. That is the one `fetch` in the code
base, allowed by name, once, after the origin check, in `check:dist` and `tests/guards.test.ts`
(which also scans `src/**/*.js`); requests for other origins are not touched. A new deploy is a
new `VERSION`: the open page keeps running the files it already loaded, the next online load
runs the new build, and the new worker replaces the cache in the background.

**"Runs offline"** means: `dist/` served over HTTP(S) by any static host (GitHub Pages, a
sub-path included) keeps working with the network off once loaded, and the Capacitor app
works with no network at all. It does not mean opening `dist/index.html` from `file://`:
browsers refuse ES module scripts from `file://`, and that is not a target.

The runtime use of a YAML parser is the pipeline quest (the player's edited `.nines-ci.yml` has to
be parsed to be validated). That uses the same `yaml` package the build uses (no dependencies of its
own); it never sees content files. OpenTofu's `*.tf` files are read by our own HCL parser
(src/sim/tofu/hcl.ts), not a dependency.

## Saves

`src/core/save.ts`. One key, `nines.save`, in `localStorage`:

```json
{
  "format": "nines-save",
  "version": 14,
  "game": {
    "locale": "nl",
    "money": 350,
    "xp": {"linux": 20, "cicd": 25},
    "quests": {"disk-full": "done", "broken-pipeline": "active"},
    "items": ["raspberry-pi"],
    "flags": {},
    "tech_debt": 0,
    "seed": 2840192763,
    "ticks": 4,
    "claimed": [],
    "tokens": 2,
    "hints": {"service-down": ["hint.status"]},
    "path": null,
    "karma": -10,
    "strikes": 0,
    "caught": 1,
    "probation": false,
    "contractor": false,
    "earlyPlayer": true,
    "unlock": null,
    "badges": ["shell-scout"],
    "certs": [],
    "studied": ["shell-scout", "commit-keeper"],
    "titles": [],
    "dotfiles": {".bashrc": "alias ll='ls -l'\nexport EDITOR=vim\n"},
    "shell": "bash",
    "jobs": ["stuiverstroom"],
    "arcade": {"shell-sprint": 1340},
    "par": {"disk-full": 3, "service-down": 5},
    "stars": ["disk-full"],
    "intro": "done",
    "profile": {"name": "Robin", "gender": "girl", "age": 34, "household": "husband"},
    "lastTown": "medior",
    "visited": ["junior", "medior"],
    "bag": {"coffee": 2},
    "outfit": {"skin": "peach", "hair": "short", "hairColour": "black", "face": "none",
               "top": "longsleeve-grey", "bottom": "trousers-navy", "shoes": "sneakers-brick",
               "accessory": "headphones-gold"},
    "player": {"map": "junior-village", "x": 7, "y": 6, "facing": "down"}
  }
}
```

`seed` is chosen once for a new game by the game layer (the pure core has no randomness) and
fixes card orders and pager rolls; `ticks` counts pager ticks (map changes); `claimed` lists
the one-off event bonuses already paid (`<quest>/<event>`); `tokens` is the AI token balance,
`hints` the hints paid for per quest (by locale key), `path` the career path (null until Medior
City); `karma` (-100..100), `strikes` (times caught since the last community service), `caught`
(times caught ever, which with the seed fixes the next risk roll), `probation` and `contractor`
(DESIGN.md, Karma); `earlyPlayer` says the game started before any paywall existed (below);
`unlock` is the supporter unlock (null, `"play"` or a web unlock code; The supporter gate, below);
`outfit` is what the player wears (DESIGN.md, Drip; owned pieces are in `items`); `badges` the
badges earned, `certs` the certificates earned (hands-on exams), `studied` the studies read to their
end and `titles` the titles earned (DESIGN.md, Badges, certificates and the library); `dotfiles` the
player's shell configuration and `shell` their login shell (DESIGN.md, Your own shell); `jobs` the companies that hired the player, in order, and
`arcade` the best score per arcade game (DESIGN.md, Senior Metropolis); `par` the fewest commands a
terminal quest was won in, per quest (DESIGN.md, Par); `stars` the quests won in challenge mode
(DESIGN.md, Challenge mode); `intro` where the new-game intro stands (`new`, `home`, `done`) and
`profile` its answers, null until given (DESIGN.md, The new-game intro); `lastTown` the last career town
walked into, `visited` the career towns reached, and `bag` what the player carries for a fight (coffee),
since format 14 (docs/explanation/world-map.md, Save format).

- **Versioning.** `version` is the save format, not the game version. A format change bumps
  `SAVE_VERSION` and adds `MIGRATIONS[n]`, a pure function from version n to n+1; loading runs
  the chain. Version 2 (MVP build) added `seed`, `ticks` and `claimed`; `MIGRATIONS[1]` fills
  them in. Version 3 (27 Nov 2026) added `tokens`, `hints` and `path`; `MIGRATIONS[2]` gives an
  old save the new game's 3 tokens, counts no hint against any quest (they were free until now)
  and chooses no path. Version 4 (27 Nov 2026, karma) added `karma`, `strikes`, `caught`,
  `probation` and `contractor`; `MIGRATIONS[3]` starts an old save where a new game starts
  (karma 0, a clean record, employed). Karma is clamped to -100..100 and rounded; a broken
  count repairs to 0; the two flags are true only when stored as `true`. Version 5 (28 Nov 2026,
  free on Google Play first) added `earlyPlayer`; `MIGRATIONS[4]` sets it to `true` for every
  older save, and `newGame` sets it to `!PAYWALL_ENABLED` (`src/core/paywall.ts`, false today),
  so everyone who plays before a paywall exists carries the marker. Only a stored `true` counts.
  Version 6 (28 Nov 2026, drip) added `outfit`; `MIGRATIONS[5]` gives an older save the default
  outfit, which is the old player sprite pixel for pixel. Loading checks its shape only (known skin,
  hair, colour and face; piece ids as strings; a broken field takes the default's value,
  `core/drip.ts repairOutfit`); the store then swaps any piece the player does not own, or the
  content no longer has, for a free basic (`fitOutfit`). Version 7 (29 Nov 2026, the supporter
  gate, built switched off) added `unlock`; `MIGRATIONS[6]` gives an older save none (nobody had
  one) and never touches `earlyPlayer`. Loading keeps `"play"` or a string with the exact shape of a
  web unlock code (`core/unlock.ts repairUnlock`); anything else (true, a number, a garbled or
  foreign code) is null, never a pass. Version 8 (29 Nov 2026, certificates and the library) added
  `certs`, `studied` and `titles`; `MIGRATIONS[7]` gives an older save empty lists (no exam existed).
  Loading keeps strings only, each once; the store then grants what a done exam or the boss grants
  (`core/badges.ts fitBadges`), so a save never shows a won exam without its badge, and keeps an
  id the content no longer has, like a quest that is gone. Version 9 (30 Nov 2026, Senior
  Metropolis) added `jobs` and `arcade`; `MIGRATIONS[8]` gives an older save neither (no company or
  arcade existed). Loading keeps job ids as strings, each once, and whole non-negative scores only;
  the store hires the player for any interview that is done (`core/jobs.ts fitJobs`). Version 10
  (30 Nov 2026, Mark: "what certificates are, should be badges") renames: `MIGRATIONS[9]` moves
  `certs` to `badges` as it is and starts the new `certs` (hands-on certificate exams) empty, and adds
  `dotfiles` (empty) and `shell` (`bash`). Loading keeps only the known dotfile names
  (`core/save.ts DOTFILES`, the same list as `src/sim/shell/rc.ts PLAYER_DOTFILES`), strings of at
  most 16 KiB each, and `shell` only as `zsh` or `bash`. A passed hands-on exam fills `certs`
  (`core/certs.ts grantCert`; the store's `fitCerts` grants what a done exam grants). Version 11
  (2 Dec 2026, par on terminal quests) adds `par`; `MIGRATIONS[10]` starts it empty (no run was
  counted before). Loading keeps whole counts from 0 to 10000 only; a broken one is dropped. Version 12
  (2 Dec 2026, challenge mode) adds `stars`; `MIGRATIONS[11]` starts it empty (nobody could play a
  challenge before). Loading keeps quest ids as strings, each once. Version 14 (15 Dec 2026, the world
  map's M2 behind the release flag `worldMap`) adds `lastTown`, `visited` and `bag`; `MIGRATIONS[13]` sets
  the last town to the town of the map the save stands on (Junior Village on any other map), visits Junior
  Village, that town and each town whose gate interview the save has won (Ingrid's, Noor's), and leaves the
  backpack empty. A visited career town's road stays open whoever guards its gate (`core/game.ts roadOpen`),
  so a player past Ingrid keeps Medior City when Hanneke takes the gate over; `arrive` (on every map change)
  makes a town map the last town and visits it only while its road is open, so a test-route jump opens
  nothing. Loading keeps a non-empty last town, string town ids (else Junior Village) and whole counts from 1
  to 5 in the backpack, dropping the rest. Transfer progress leaves the three out of a code while they hold a
  new game's values (`core/transfer.ts compact`) and puts them back before checking, so a new game still fits
  one QR code. Version 13 (12 Dec 2026, the new-game
  intro behind the release flag `newGameIntro`) adds `intro` and `profile`; `MIGRATIONS[12]` sets `intro`
  to `done` and `profile` to null, so every save from before skips the intro and its player stays
  "Nines". A new game has `intro: "new"`. Loading keeps `new` and `home` and turns anything else into
  `done` (no intro by surprise); a profile keeps a cleaned name (`core/intro.ts cleanName`), a known
  gender (else `unsaid`) and a whole age from 1 to 120 (else no profile at all), and its household is
  recomputed from the age and the gender (`core/intro.ts householdFor`), whatever was stored: that is also
  how the saves of the first intro, which asked an adult who was at home (wife, husband or partner), move
  to the rule of 12 Dec 2026 (a stored `partner` becomes `mom`, `wife` or `husband`), with no format change. Transfer progress carries both (a
  `profile` may be null or an object, `core/transfer.ts NULL_OR_OBJECT`). Bad values are repaired (a missing, negative or fractional token count
  to 0, never a gift; non-string hint keys dropped); the store drops a `path` the roadmap does not
  have. A save from a newer version loads as `{kind: 'newer'}`: the game tells the player
  to update and does not autosave, so the newer save is never overwritten. `core/persist.ts`
  also checks before every write, so a newer version saving from another tab stops this one
  writing. When the browser refuses storage, the game plays on in memory.
- **Early players and a future paywall.** Mark, 28 Nov 2026: Nines ships free, with no
  paywall. If one comes, it sits at the Medior gate, and it **must let early players through for
  free**: the gate (built, switched off since 29 Nov 2026; The supporter gate, below) asks
  `mayPassMediorGate` in `src/core/paywall.ts`, which passes `earlyPlayer` saves, and the pull
  request that switches it on sets `enabled` in `src/core/paywall.json`.
  It must not change `MIGRATIONS[4]` (a format-4 save opened later is still an early player's)
  and must not reset the marker. **What the switch-on did (2 Dec 2026):** `enabled: true` changes
  neither; every save written while the gate was off says `earlyPlayer: true`, so every player
  with a save keeps every town (`tests/core/paygate.test.ts`, "nobody who has a save today is
  locked out"). A new game started on a device where an early player played is an early player
  too: `core/persist.ts earlyProof` reads the stored save when it is unreadable or from a newer
  version, `nines.save.unreadable.<n>` and `nines.save.before-import.<n>`, and takes a readable
  pre-5 save or one that says `earlyPlayer: true` (an unreadable text that still says
  `"earlyPlayer":true` counts) as proof; nothing else does. What it did not do: a Play-side proof
  for a reinstall or a new phone (Google Play has no free entitlement for past installers without
  a server of ours; Transfer progress before a reinstall keeps the marker), and imports stay
  honoured as they are (a genuine early save shared with someone else carries the marker: the
  web-honour level below). Limits it had to handle: the marker lives in `localStorage`, so a
  player could set it by hand (accepted for a game that is free today; there is no account to check
  against), and it is lost with the save: a reinstall, a new phone or cleared data (backup is off),
  and the recovered path, where an unreadable save starts a new game while the old one waits in
  `nines.save.unreadable.<n>`. Transfer progress (below) adds two more: a `.nines` file or QR
  code is a documented format with a public checksum, so anyone can write one with
  `earlyPlayer: true` (on Android, where the stored save is out of reach, this is a new way to edit
  it), and a genuine file made while the game is free carries the marker to any device or person
  who imports it. So a marker that came in by import is not proof on its own. That paywall pull
  request should treat a readable pre-5 or `earlyPlayer` save among those backups as proof, and choose a more durable proof for players
  who reinstall (for example a free Play-side entitlement granted to everyone who installed before
  the paywall) before it ships. `tests/core/paywall.test.ts` holds these rules. The gate itself is
  built and switched off (The supporter gate, below); this durability question belongs to the pull
  request that switches it on.
- **Robust loading.** After migration every field is checked and anything missing or of the
  wrong type falls back to a new game's value, so a hand-edited or partly broken save still
  loads. An unreadable save is copied to the next free `nines.save.unreadable.<n>` (never
  overwriting an earlier backup) before a new game starts, and the player is told.
- **What is not saved.** Battle sessions. Terminal sessions are kept apart from the save
  (Mark, 30 Nov 2026, #58), so the save format stays at its version and Transfer progress does
  not carry them: `src/sim/keep.ts` writes one JSON per quest under `nines.terminal.<quest>`
  (format `nines-terminal`, version 1) after every command and editor save, a moment after typing
  in the built-in editor (vim and nano on a save), on leaving (however the terminal closes) and on every
  save-now (below: the page hidden or closed, the app paused): the `SimState` (files, history, packages,
  cwd, variables), whose `clock` restarts the session on the same story day, the unlocked hints,
  the input history and line, the last 200 lines of the screen, and an open editor (the built-in
  one's text and original, or vim's or nano's whole state). It is removed when the quest is
  completed on that machine (paid, or a hustle caught) and on Start over; a machine left untouched
  is not kept. Reading it back refuses another format, version or quest, a scenario whose
  fingerprint (a hash of its bundled JSON) changed, and a state whose parts differ from what this
  version builds, so content and game updates can never strand a player in a half-finished
  scenario: the machine starts fresh. It also carries the save's seed and whether it was a
  practice run: a machine kept for another save (an import, a new game) or another kind of run
  starts fresh too. Over 1.5 million characters of JSON, it is not written. Quest ids are
  stable; a save that mentions a quest the content no longer has keeps the entry and ignores it.
- **When.** Every change to the save writes it on the spot, nothing is debounced or periodic
  (`GameStore.commit`): a quest taken or completed, a purchase, a hint paid for, wearing something, a
  taxi ride, a locale change, entering a map, a study, a battle recorded. On top of that, a
  save-now (`src/game/autosave.ts`; Mark, 1 Dec 2026: "we should save on exiting terminal") keeps
  every open terminal's machine first and then writes the save: when a terminal closes, however it
  closes (✕, B or back and "Leave? Your work is kept", `exit`, a finished quest), when a battle ends
  (won, lost or left), and whenever the game may stop running: `visibilitychange` to hidden (a tab
  switched away, the app backgrounded), `pagehide` while the page still shows (the tab closed, a
  reload; a tab already hidden saved when it hid, and saving again could write its old state over
  another tab's newer play), and in the Android app `pause` on the document, which Capacitor sends
  on every onPause, and `appStateChange` with `isActive: false` on the window (the activity
  stopped), which `MainActivity.java` sends through Capacitor's bridge under the name Capacitor's App
  plugin uses, without adding the plugin. Where the player stands
  is saved when they enter a map, so the game starts again at the last door taken.
- **No cloud save (yet), said in the game.** No server holds a copy: the save is this browser's
  `localStorage` for this origin, or the Android WebView's own storage in the app. Junior Village
  says so in its own words (DESIGN.md, Where did my save go?): a quest on a laptop at the building
  site teaches how a web app keeps state in `localStorage`, and Truus, the site's foreman, tells
  the player their save lives on their own device until the save server is finished, and points to
  Transfer progress. The release flag `cloudSave` (`src/core/flags.json`, off) changes her lines;
  the pull request that ships an opt-in cloud save (AGENTS.md rule 3) switches it on.

### Moving progress

Mark, 28 Nov 2026: progress moves between devices the way Bazibo does it, with no server. The menu's
"Transfer progress" (`src/game/ui/TransferOverlay.ts`) sends the save as a `.nines` file, as QR codes
on the screen or as a code to copy, and receives it from a file, the camera, a picture of
the QR codes, or pasted text. The player carries the code over themselves; the game makes no request.

- **The code** (`src/core/transfer.ts`, pure): `serialize(game)`, the versioned save document,
  deflated (CompressionStream; where a browser has none, `fflate`, loaded only then), behind a
  6-byte header (code format 1, a deflate flag, the CRC-32 of the JSON) and written in base45
  (RFC 9285), the QR "alphanumeric" alphabet. A file and a pasted code are `NINES:` + that text.
  QR codes carry it in parts of 600 characters: `N9` + a set id (4 hex, from the code's own bytes)
  + part and count (2 digits each) + `:` + the slice. A part is a version-13 QR code at error
  correction L, easy for a phone camera to read from another screen. A played save fits one or two
  codes; at most 30 are accepted. The sender cycles through them every 1.6 s (Pause, Previous and
  Next step by hand, for photos); the receiver collects them in any order and shows how many it
  has. The approach and the base45, CRC-32 and part format follow Bazibo's `web/js/transfer.js`.
- **Checks on everything that comes in**, before it can become a save: the text's length (at most
  30 x 1200 characters) and alphabet; the code format; the deflate flag; unpacking stops at 256 kB
  (a "zip bomb" is refused, with either inflater); the CRC-32; strict UTF-8 and `JSON.parse` only
  (never `eval`); `format: nines-save` and a save version this game knows: newer is "update the
  game first", older than 5 is refused (below); every key a short plain name (never `__proto__`,
  `constructor` or another `Object.prototype` name), at most four levels, 1000 entries per list or
  map, 20 000 values, strings of 200 characters and finite numbers up to 10^12; then
  `MIGRATIONS` up to `SAVE_VERSION`; then every field a new game has must be present with the same
  kind of value (fields of nested objects with fixed keys, like the player's position, too); then
  `deserialize`'s repairs, as for any stored save. Unknown fields are dropped. The checksum finds
  damage; it is not a signature: a player who edits the JSON and recomputes it gets their edit in.
  On the web that is no more than editing `localStorage`; in the Android app (no devtools in a
  release, backup off) it is a new way to edit the save. Accepted while the game is free; the
  early-player limits above say what a paywall must do about it.
- **The early-player marker stays the save's own.** Transfer codes exist since save format 5, so a
  code with an older save was never made by the game and is refused: no import ever runs
  `MIGRATIONS[4]`, which would make any save an early player. A format-5+ save keeps `earlyPlayer`
  only when it says `true`, and nothing of the receiving device's save is mixed in (an import
  replaces, it does not merge): importing a genuine save never mints the marker, and a device that
  had it keeps it in the backup below. The marker travels with the save, though, to whoever
  imports it (early-player limits, above). `tests/core/transfer.test.ts` holds these rules.
- **Import = replace, after a confirmation, with a backup.** The confirmation shows the incoming
  progress (quests done, money, XP) and, when this device has progress, this device's too and a
  warning. On Import, the running game is saved first, then `SaveSlot.replace` (`core/persist.ts`)
  copies the stored save to the next free `nines.save.before-import.<n>` (never overwritten), writes
  the import and a new `nines.save.import` mark, and from then on writes nothing more, so the old
  game cannot save over the import before the page reloads with it. Every slot checks that mark
  before it writes: a second tab of the game, opened before the import, stops saving (the menu
  says so) instead of writing its old state over the import. The backup can be restored by hand on
  the web (devtools); in the Android app it is out of the player's reach, until the saved games
  (below, release flag `saveSlots`) show every backup with a Restore button. Backups are a few kilobytes each and are not pruned. A device whose save is from a newer version refuses the import
  (that save is kept); a storage failure writes nothing.
- **Platforms.** Web and Android app alike: the camera (`getUserMedia`, video only) only while the
  scan view is open, asked for only when the player opens it, stopped when it closes or the page is
  hidden; frames are read in memory (BarcodeDetector where the browser has it, else `jsqr`, loaded
  only then) and never kept or sent. In the app (Mark, 30 Nov 2026, issue #43: "JA") the manifest
  declares `android.permission.CAMERA` and the WebView's request becomes Android's runtime dialog
  (Android, below). When the camera cannot be used, `src/core/camera.ts` (pure, tested) names why
  from the error (`denied`, `missing`, `busy`, `unsupported`) and the scan view says so, in the app
  pointing at Android's settings for a "no", with the routes that need no camera right under it: a
  picture of the codes, a `.nines` file, a pasted code. The app also saves files through Android's
  own save-as screen.

### Saved games (release flag saveSlots)

Mark, 22 Dec 2026: "Nines savegames". Behind the release flag `saveSlots` (`src/core/flags.json`, on in
production since Mark's mail of 23 Dec 2026, "Nines saves aan.": the website from that merge, the apps with their
next store build; to roll back, set it `false` there and nothing stored is lost), three named slots replace the one save, and
the menu's "Saved games" ("Opgeslagen spellen", `src/game/ui/SavesOverlay.ts`) shows them. No cloud save: that
waits on Mark's privacy decision (`cloudSave`).

- **Storage** (`src/core/slots.ts`, pure: the storage and the clock are passed in). `nines.saves.1`, `.2` and
  `.3` each hold a save document exactly like `nines.save` (`serialize`, migrated on load like any save).
  `nines.saves.index` is `{format: "nines-saves", version: 1, active, mirror, slots, rev}`: per slot the name
  the player gave (at most 24 characters, control characters dropped), the last town, all XP together and when
  it was last written; which slot plays; the fingerprint (length and FNV-1a) of what the slots last wrote to
  `nines.save`; and a revision per slot. The slots are the truth and the index a cache: an index that is not
  JSON or not ours is rebuilt from the slots (only the names are lost); one of a newer index version leaves the
  slots alone and the game plays `nines.save` as before.
- **The move, lossless and idempotent.** At the first start with slots, the text of `nines.save` is copied
  into `nines.saves.1` as it is, then the index is written, last. Storage that refuses either step (full,
  blocked) leaves everything as it was, the game plays `nines.save` this time (`core/persist.ts openSave`) and
  the move runs again at the next start; a move that runs again changes nothing. An unreadable save is kept
  once as `nines.save.unreadable.<n>` (an identical copy is never made twice) and slot 1 starts empty; a newer
  version's save moves as it is and stays read-only. Nothing ever removes `nines.save` or a backup.
- **Downgrade safety: slot 1 is mirrored.** Every write of slot 1 writes `nines.save` too (never over a newer
  version's save), so an older build, or this one with the flag off again, plays slot 1. When the slots find
  `nines.save` changed since they last wrote it (its fingerprint is not the mirror's), a build without slots
  played on: its game goes into slot 1 and what slot 1 held is kept as `nines.save.before-import.<n>` first;
  an unreadable one is kept as `nines.save.unreadable.<n>`. Slots 2 and 3 are not seen by such a build and
  not touched by it.
- **The autosave writes the slot being played** (`SaveBook.write`, behind the store's `SaveSlot`): the slot,
  then slot 1's mirror, then its line in the index. Before it writes it checks the slot's revision: a slot
  deleted, restored or imported into from another tab has a new one, and the tab that played it stops writing
  (the menu says so) instead of saving its old game over it.
- **The screen.** Continue (another slot: the running game is saved, the index says the slot plays, the page
  restarts), New game in an empty slot (after a confirmation; the new-game intro as for any new game), Rename,
  Delete (after a confirmation; never the slot being played) and Transfer per slot: Transfer progress
  (`TransferOverlay.ts`, unchanged codec) on that slot's game, and an import goes into that slot and plays it
  next. The backups (`nines.save.before-import.<n>` and `nines.save.unreadable.<n>`) are listed with what they
  hold; a readable one is restored into a slot the player picks, after a confirmation: the slot's own game is
  kept as the next `nines.save.before-import.<n>` first, the backup stays where it is, and the page restarts
  with that slot. One that this version cannot read is shown and kept. Keys as in the game's menu: the
  arrows, Enter, Escape (and Android's back).
- **What it does not do.** No cloud save, no sync between devices (Transfer progress stays the way); a
  terminal kept for a quest (`nines.terminal.<quest>`) belongs to the save whose seed it carries, so it starts
  fresh when another slot opens that quest; no limit on backups (they are a few kilobytes each). With the flag
  off a build carries none of the code, styles or texts (`tools/check-dist.mjs`).

### The supporter gate

Mark, 29 Nov 2026 ("klinkt goed"; DESIGN.md, Medior City, The supporter gate): built now, switched
off, one flag to switch on, at the Medior border, a one-time supporter unlock (Google Play Billing in
the app, Stripe plus a signed code on the website), early players free, and a notice a week before.

- **Flags** (`src/core/paywall.json`, read by `src/core/paywall.ts` and by the website's build):
  `enabled` (true since 2 Dec 2026) is the gate; `announce` (false; skipped at the switch-on) is the notice,
  with `announceDate` (the day it goes on, `en` and `nl`); `price` (`€1`, the web price; the app
  shows Google Play's own), `introPrice` (true since 3 Dec 2026: the gate screen's price line says it
  is an introductory price for now, `priceLine` in `paywall.ts`; whatever price it shows, the
  store's or the web's) and `productId` (`supporter_unlock`). A test build may override the two
  flags with `NINES_PAYGATE=on|off` and `NINES_PAYGATE_ANNOUNCE=on|off`, and bring a throwaway
  public key with `NINES_UNLOCK_TEST_KEY` (only together with `NINES_PAYGATE`). `vite.config.ts`
  refuses a test key without a forced gate, and refuses any of the three when the build goes into
  `dist/` (what deploys and what `npx cap sync` puts in the signed app), whoever builds it, by hand
  or in CI; `tools/check-dist.mjs` also fails a `dist/` that does not check codes against the
  issuer's key. Production builds set none of them.
- **The rule** is `core/game.ts townOpen`: the road is open (`roadOpen`, the gate battles as before;
  a specialty town such as Kraakwijk, `from` in roadmap.yaml, needs the road to its career town, its
  own gate if it has one, and its `open_when`, a progress condition without `quest()`; it is not on
  the Career Trail, and the validator checks its map cannot be reached while it is shut)
  and, while the gate is on, the town is Junior Village or the player passes it
  (`paywall.ts gateAllows`: `earlyPlayer` or an `unlock`). Every caller of townOpen follows: the
  barriers (`closedGates`), the reachable maps a save may stand on (`openMaps`), the taxi
  (`destinations`, `rideTaxi`, refused as `paywall`; leaving a town is never refused for the gate,
  so a player whose unlock was taken out in Medior City rides home), the Career Trail's stones and towns, and the
  career coach. Gate battles ask `gateWon`, not townOpen, so the rate-limiter interview stays free.
  `paywalled(town)` (road open, gate shut) is when the gate screen opens: walking into the barrier
  or pressing use at it (`WORLD_EVENTS.paygate`, once per bump), or asking Fenna for that town.
  With `enabled` false, townOpen is roadOpen for every save (`tests/core/paygate.test.ts`), new
  games are early players as before, no screen, menu row, notice or link handling exists, and the
  existing suite and browser smoke tests run unchanged.
- **The gate screen** (`src/game/ui/PaygateOverlay.ts`, DOM, like Transfer progress): what you get,
  what stays free, the price once, "early players pass for free", then the way in by platform
  (`src/game/paygate.ts billingFor`): the website gets the code field; the app gets Buy and Restore
  purchase through the `Billing` interface (`src/core/billing.ts`). An early player or an unlocked
  save opening it from the menu sees a thank-you instead.
- **Google Play Billing** (PLAY_STORE.md, In-app product): one non-consumable product,
  `supporter_unlock`, through `cordova-plugin-purchase` (`src/game/billing-native.ts`; its
  JavaScript is put in by the native shell, never bundled, and it adds `com.android.vending.BILLING`
  to the manifest). No receipt server: Play's own purchase record, read on the device, is the
  answer, and a purchase is acknowledged on the device as soon as Play approves it. Its answers go
  through `core/unlock.ts applyStoreAnswer`: owned writes `"play"` into the save; at start only
  "owned" is taken (a store that has not loaded every purchase must never take a paid unlock out);
  Restore purchase is the definitive answer, so "not owned" there (a refund, a save brought from
  another account) takes `"play"` back and leaves a web code alone; no answer (offline) changes
  nothing. A slow payment answers "pending"; `Billing.onOwned` writes the unlock when Play
  approves it later, also while the gate screen is open. Tests use `mockStore` and a pretend
  plugin (`tests/game/billing-native.test.ts`).
- **The web unlock code** (`src/core/unlock.ts`), Bazibo's design with Nines' own domain and key:
  `NINES1.` + base64url(16-byte payload: version 1, product 1, issued day, 10-byte id) + `.` +
  base64url(Ed25519 signature over `nines-unlock-v1` || payload). Strict base64url (one spelling per
  code), at most 400 characters looked at, checked offline with WebCrypto against
  `UNLOCK_PUBLIC_KEY` = `koZHTaYkA56WOIELtNgP_oli-QsGaAoL8b0u61-qPsw`; a revocation list of code ids
  (`REVOKED`, empty). The private key and the format note live in `~/.config/nines-unlock/` on the
  agents' host (mode 0600), never in a repo. A browser without Ed25519 gets "try a recent
  browser". Entry: the field on the gate screen, or the mail's link `#unlock=<code>` (taken at start
  and when pasted into an open tab (`hashchange`), and removed from the address with
  `history.replaceState`, also while the gate is off; the fragment never reaches a server
  log). Web only: the app never takes a code from a link and never shows the field.
- **A Bazibo code** (release flag `baziboCode`, on in production since Mark's mail of 29 Dec 2026, 23:56, "Ja live":
  the website from that merge, the apps from store version 1.1.0; his mail of 29 Dec 2026: "Nines ook op
  website en tussen bazibo unlock"). While the flag is on, the website's field and the `#unlock=` link also take
  Bazibo's one-time unlock, the `BZB1.` code that already opens Bazibo and Cortibo: Bazibo's format unchanged
  (the same 16-byte payload, product 1; Ed25519 over `bazibo-unlock-v1` || payload), checked offline against
  Bazibo's public key `BAZIBO_PUBLIC_KEY` = `Dpnm6nFTwx1A-kFUf7IMoz4SVUF-O_biI-edjvzpP_4` (the same as Bazibo's and
  Cortibo's), with its own revocation list `BAZIBO_REVOKED`, kept in step with Bazibo's `web/js/revoked.js` as
  Cortibo keeps its copy. The keys, domain strings and lists of the two families never cross: a NINES1 id never
  revokes a BZB1 code, a code signed over the other's domain or with the other's key is refused. Pasted bazibo.nl
  mail links (`https://bazibo.nl/#unlock=BZB1.…`) work too. A redeemed BZB1 code is stored in `unlock` like a
  NINES1 code and checked at every start. Nothing is sent: `countableCode` (`src/core/activation.ts`) counts only
  NINES1 codes, so with `codeActivation` on a BZB1 code is still never posted to our issuer; no request, no CSP
  entry. The gate screen says "Bought the full version of Bazibo? That code (it starts with BZB1.) opens Nines too"
  (website only). bazibo.nl's older `?unlock=` link form is taken for a BZB1 code too. A build-time constant
  (`BAZIBO_CODE`): a build without the flag carries neither Bazibo's key nor the flag's texts
  (`tools/check-dist.mjs`) and takes a BZB1 code as no code. A BZB1 code already in a save is kept there, dormant:
  `activeUnlock` (`src/core/unlock.ts`) says it opens nothing, and the gate (`hasUnlock`), the HUD, a new code and a
  store's "owned" all ask it, so turning the flag off and on again loses no unlock (a NINES1 code or a store
  purchase entered meanwhile takes the dormant code's place).
  In the apps (Mark's mail of 29 Dec 2026, "ja, ook in de apps. doen", #192; AGENTS.md rule 3's exception): with
  the same flag the Android and iOS apps take a code the player already has, NINES1 or BZB1, as Cortibo's and
  Bazibo's apps do (`appCodeEntry` in `src/game/paygate.ts`): the Android app under Buy and Restore on the gate
  screen and in menu › Settings › "Have a code?", the iOS app only there (`codeOnly`), never under Apple's buy
  button. Checked offline, stored like a web code, never counted (`checkActivation` returns in an app; the Android
  app has no INTERNET permission). No price, link, website or other app named in it. A store purchase and a code
  never take each other back (`applyStoreAnswer`). What it is worth: Bazibo's issuer counts a
  code's devices only where an app asks it to; Nines does not, so a shared BZB1 code opens Nines on any number of
  browsers (web-honour level, as above).
- **In the save.** A redeemed code or a Play purchase is written to `unlock` and saved at once; it
  moves with Transfer progress like the rest of the save. Nothing that touches `unlock` touches
  `earlyPlayer`: an unlock is never turned into an early player. At every start
  (`GameStore.checkUnlock`) a code in the save is checked against the key: a forged, garbled or
  revoked code is taken out; a browser that cannot check keeps it.
- **What it is worth, plainly: web-honour level.** There is no account and no server to ask. A code
  is checked against our key, so it cannot be forged, but one genuine code can be shared with
  anyone. `"play"` is honoured as written on the website (a transfer from the phone carries it, and
  so can a hand-made `.nines` file or a `localStorage` edit); in the app Google Play's answer can take
  it back. `earlyPlayer` has the same limits (above). This keeps honest players honest; it does not
  stop someone who edits their save, and it is not meant to.
- **The issuer** (internetnl-cli, next to Bazibo's issuer, MWest2020/internetnl-cli#29; Mark's "1. ok. 2.
  ok." of 15 Dec 2026 on the designs for #50 and #82): `NINES1.` codes signed with the Nines key, its own
  tables, limits and routes on the same pod behind api.westerweel.work. Two release flags use it, both off
  in production:
  - **`codeActivation`** (#50): after the offline check has already unlocked, the website counts the code
    once per browser: one POST of `{code, device}` to `https://api.westerweel.work/nines/activate`
    (`src/game/unlock-activate.ts`, loaded with `import()` only in a build with the flag; the CSP's
    `connect-src` names exactly that URL in such a build, `vite.config.ts`). `device` is 128 random bits
    in `localStorage` (`nines.device`), made only when a code is counted, next to the save and never in
    it, so Transfer progress never carries it. Per code id the device remembers `activated`, `pending`
    (no answer that counts: offline, a time-out, 5xx, the server off) or `retried` (`nines.activation`;
    `src/core/activation.ts`). At most 5 browsers per code, revoked by the issuer at 50. Only an explicit
    `limit` (409) or `revoked` (410) takes the code out of the save; everything else keeps the unlock and
    tries once more at a later start with a connection, then never again. A code that arrives with
    Transfer progress has no state on the new device, so it is counted there once. The issuer keeps a
    keyed hash of the device number, the code id and dates: no IP, no code, no e-mail. Never in an app:
    `checkActivation` returns at once in one (`inApp()`), the Android app has no internet permission, and
    the iOS app never takes a code. Rollback: the flag off (codes work offline only again; the unlock is
    in the save, nothing is lost).
  - **`webShop`** (#82): the website's gate screen gets "Support Nines, €1", a plain link (new tab) to the
    Stripe Payment Link from `tools/webshop/links.json` (`test` in a preview, `live` in production, which
    refuses to build with the flag on and no live link). After paying, Stripe redirects to the issuer's
    claim page (`https://api.westerweel.work/nines/claim`), which shows the code, an "Open Nines" button to
    `worldofnines.com/play/#unlock=<code>` and a QR, and the webhook mails the same code. The gate's web
    text then names the Android app's own way to buy. Only the website's branch of the gate screen asks
    for the button (`src/game/ui/webshop.ts`, the one module that names the link); the apps buy through
    their store and never show the link or the web price (`tests/ios.test.ts`,
    `tests/e2e/webshop_smoke.py` in app mode). With both flags off the gate's web text still says the
    website sells nothing and the code is checked on the device only, as before.
- **The notice** (`announce`): one dialogue at the next start, once per device
  (`nines.notice.paygate` in `localStorage`, next to the save, never in it), telling an early player
  they stay free (in the app without the web price: Google Play shows its own); and a line under the site's header on every page (`web/build.mjs`). It shows only
  while `enabled` is still false.

## i18n

- English and Dutch. Every player-facing string is a key in a locale file: global strings in
  `content/locales/`, quest strings in the quest folder. `t(key, params)` falls back to
  English, then to the key itself (visible, and the validator stops it from shipping).
- The first visit picks Dutch on a Dutch device (`navigator.languages`), English otherwise.
  The NL/EN toggle in the menu overrides it and is stored in the save.
- **The terminal boundary.** Messages are keys (`sh.*`). Those that imitate a real tool
  (`rm: cannot remove ...`, `On branch main`) keep the tool's English wording in `nl.yaml` too,
  because the player should learn the messages real systems print. Messages in the game's own
  voice (`sh.unsupported`, `sh.vi_note`), `help.*`, hints, objectives and dialogue are
  translated.
- **Not in locale files, on purpose:** the simulated machine's own output, which is the
  interface being taught rather than the game talking: command names and flags, usage syntax
  (`USAGE` in `commands.ts`), column headers (`df`, `kubectl get pods`), the `systemctl status`
  block, git's status labels (`modified:`, `new file:`, `deleted:`), commit lines, the
  `deployment.apps/x restarted` line, generated systemd journal lines, the `nines-ci`
  validator's messages and every log line or file in a `scenario.yaml`. These would be English
  on a Dutch server too. If Mark wants them translated, they move to `sh.*` keys.
- `tests/guards.test.ts` checks that every key used in `src/` exists in both languages.

### The grouped menu (release flag menuGroups)

DESIGN.md, The menu, grouped, has what the player sees. `src/game/ui/menu.ts` is pure: `flatRows` is the menu of
before (the flag off; the order HudScene had), `groupedRows(page)` the three pages, `backFrom` where Back goes;
`HudScene.openMenu(focus, page)` draws the rows of a page and `menuItem` gives each its label and action, so the
flat menu is the same code path. `MENU_GROUPS` is a build-time constant (`__NINES_MENU_GROUPS__`, vite.config.ts):
on in `src/core/flags.json` since Mark's mail of 23 Dec 2026 ("ja! veel beter. thx. live": the website from that
merge, the apps with their next store build; to roll back, set it `false` there), on with `NINES_RELEASE=menuGroups`
and on a dev server. Its four texts live in
`content/locales/release/menuGroups` and every use sits behind `MENU_GROUPS`, so a build without the flag carries
none of their keys (`tools/check-dist.mjs` refuses `ui.menu_groups.`). Checks: `tests/game/menu.test.ts` (every
combination of intro, phone, mentor, saved games, gate, supporter, test route: nothing lost, nothing twice, one
column) and `tests/e2e/menu_groups_smoke.py` (local; a desktop and a phone: Resume closes, Settings changes a
setting in place, Escape/B/Android back/the Back row/Left go one page up with the group in focus).

## The Phaser layer (MVP build)

- **WorldScene**: a Tiled map with layers `ground`, `detail`, `props` (under the characters),
  `above` (drawn over them: tree crowns, lamp heads) and `collision` (hidden; tiles with property
  `collides: true`), plus an object layer `objects` with named objects: spawn points
  (`type: spawn`: `player-start`, `npc-1..n`, `cameo-1..n` as free slots for guest NPCs,
  `gate-<town>`, and where doors arrive), terminals (`type: terminal`, named as a terminal
  quest's `start.object`; the server room keeps two spare racks, `cameo-rack-1` and
  `cameo-rack-2`, for terminal cameos, which do nothing until a quest claims one), battle
  starts (`type: battle`), doors (`type: door`, properties `to_map`, `to_point`), the shop
  counters (`type: shop`, property `shop`; the Homelab Store's inside) signs (`type: sign`, a rectangle over the
  sign's tiles: `text` and `title`, or `rack` and `hosts`), a mirror (`wardrobe`), the meme board
  (`board`), the jukebox (`jukebox`), taxi stands (`taxi`, property `town`), parked taxis (`cab`,
  a rectangle over the car) and lanes of ambient traffic (`lane`, `dir` and `cars`;
  `src/world/traffic.ts`, pure and tested: cars stay on their lane's tiles, fade in and out at its
  ends, keep a gap to the car ahead and stop for the player's tile; WorldScene draws them from `assets/sprites/cars.png` and draws none
  with `prefers-reduced-motion`; they are not in the walking grid). Tilesets are embedded in the map
  JSON. Grid movement on 16 px tiles, four directions: a tap turns, holding walks, one tile per
  250 ms; NPCs block their tile. Keyboard: arrows or WASD, Enter or Space to use or talk, Escape
  to close. Stepping onto a door fades to its map. The rack LEDs blink by swapping two tiles.
  Using a tile (`usableAt`) opens a terminal, battle or shop there first, and otherwise reads a
  sign that covers it, if the tile is solid (a plate, a board, a rack; never the door under a
  name plate). A tap on a sign walks to the nearest spot facing one of its solid tiles
  (`approachArea`) and reads it. Name plates are drawn in English in the map; each English tile
  names its Dutch twin (tile property `nl`), and WorldScene swaps them when the game speaks Dutch,
  at once when the language changes. A terminal in a rack passes the rack's id with the use
  event, and the terminal's header reads `web-01 · rack JV-A3`.
- **World events** (`src/game/world/events.ts`, on `game.events`): `world:talk` (an NPC, its
  quests), `world:use` (a terminal, battle or shop object and its quest, a mirror, board, jukebox or
  taxi with its properties and `travel` to leave without a door, or a sign and what it says; the bridge shows a sign's title and text, or a rack's id and hosts, in the dialogue box) and `world:enter` (map
  and position, for saves). Talk and use hand control over until the listener calls `done()`.
  `src/game/bridge.ts` answers them through the GameApi (the real dialogue box, the shop,
  saving the position). Only when nobody listens, as in a scene test, does the world fall back
  to its own placeholder dialogue box. The world reads strings (`api.t`, so the NL/EN toggle
  reaches it) and progress (`api.store.game`) from the GameApi, does not move or act while
  `api.isBusy()`, and reads Enter, Space and Escape through `freshKeys`. `WorldScene` takes a
  `WorldStart` (`map`, `x`, `y`, `facing`, or a spawn `point`); a saved spot that is no longer
  open ground falls back to `player-start`.
- **HudScene**: money, menu, roadmap button, the dialogue box. The bar has its own 12 px band
  above the view: the canvas is 240 x 172, and the world and the screens draw in the 240 x 160
  under it (their cameras' viewports start at y 12), so the bar never covers a row of the map.
  The menu also holds the touch-controls setting (Auto, On, Off; a device setting, kept under
  its own localStorage key `nines.controls`, not in the save).
- **Touch controls and layout** (`src/game/touch/`): DOM around the canvas, not in it, so the
  targets are real CSS pixels. `layout.ts` (pure, tested for phone and tablet shapes) places the
  canvas, scaled by a whole number from 2 up where that keeps 80% of the room and by the exact
  fit otherwise, and the controls: below the view in portrait, beside it in landscape, inside the
  safe-area insets. They show on touch screens and windows under 600 px wide, or as the setting
  says. The D-pad (144 px, a cross of 48 px arms; sliding a finger changes direction), the round
  A button (use, 64 px), the round B button (back, 56 px), lettered in the pixel font and big menu and Career Trail buttons (48 px) put out the held
  direction (`padState`, read by the world each frame like the arrow keys) and events on
  `game.events` (`pad:move`, `pad:use`, `pad:back`), which `keyboardNav` (every screen and the
  menu) and the HUD's dialogue box handle like their keys (Backspace backs out like Escape on the
  menu and screens; the menu's Keys entry lists A and B); for screen readers and switch access a
  click with no pointer before it does the same. A tap on the map walks the shortest
  grid path there (`findPath` in `src/world/grid.ts`; doors only as the goal); a tap on an NPC,
  a terminal, a battle object or the shop counter walks up to it (`approach`), faces it and uses
  it; a tap on a wall does nothing. **Across a counter** (Mark, 30 Nov 2026, #58): tiles whose
  tileset tile has `counter: true` (the counters, tables and desks of Roguelike Indoors, our desk
  and bar tiles; `tools/maps/build-maps.mjs`) are read into `WorldMap.counter`; facing one with
  nothing to use on it (`talksAcross`), the player talks to the person standing beyond it
  (`acrossCounter`), and a tap on that person walks to whichever side is shorter (`approachNpc`).
  The validator requires every NPC slot to be talkable from a reachable tile, next to it or across
  a counter, and refuses a slot behind a counter whose front is floor nobody can reach. A key or the D-pad takes over from a tap walk. No zoom or scroll: `touch-action: none` on
  the canvas and the controls, `manipulation` on the page and the overlays, no overscroll.
- **TerminalOverlay**: DOM, not canvas, so text is crisp and the Android soft keyboard works.
  xterm.js renders the output (ANSI colours for prompts and errors). Input is our own
  `<input>` under it (`autocapitalize=off`, `autocorrect=off`, `spellcheck=false`,
  `enterkeyhint=send`): xterm's hidden-textarea input is unreliable with Android IMEs. A strip
  of quick-command buttons fills the input; Tab completes commands and paths; ↑/↓ walk the
  history. The editor is a `<textarea>` with a line-number gutter that marks lines with tabs.
  Built (`src/game/terminal/`):
  - **Opening.** Using a `terminal` object runs `openQuestTerminal(api, quest)` from
    `bridge.ts`. A locked quest only says so; an available one is accepted first, so a player
    may fix the machine before talking to its giver. A done quest's machine opens again as a
    replay that pays nothing. One terminal at a time; a machine left half-way comes back as it was
    (`src/sim/keep.ts`; Saves, What is not saved), else a fresh one. The overlay holds the UI busy (`api.hold()`) while open.
  - **Input.** Our own `<input>`: Enter runs the line, Tab completes (`terminal/complete.ts`;
    several matches are listed in the output, like bash), ↑/↓ walk the history, Ctrl-C drops
    the line (`^C`), Ctrl-L clears. Keys typed in the overlay stop at its root, so Phaser's
    window listener never sees them. The Enter that opened the terminal is ignored until it is
    released, so it does not run an empty line.
  - **Quick strip.** Tab, ↑, ↓, then the keys phones hide (`| / - ~ *`, inserted at the
    cursor), then the scenario's `quick` lines (they fill the input; the player presses Enter),
    then `exit`. Buttons do not take focus, so the soft keyboard stays up.
  - **Side panel.** Objectives with a filled dot when done and a ring when open (shape, not
    only colour), and every hint unlocked so far with the latest one bright. Hints come from
    the scenario's conditions; `api.hintBoost()` goes into `createSession`, so the Raspberry Pi
    makes them come one try sooner. On a narrow screen the panel folds into a count in the
    header that opens it over the output.
  - **Consequences.** Every fired event (a scenario event or the built-in outage) is told in
    the overlay's own dialogue box, spoken by the quest's giver, with the money actually lost
    (`applyTerminalEvents`; money never goes below zero). Input waits until it is dismissed.
  - **Editor.** `edit <file>` opens the friendly editor over the terminal. The gutter
    marks lines that contain a tab with `⇥`, the status line names them, Tab inserts two
    spaces, Ctrl+S or Save calls `saveFile` and re-checks the objectives, Esc or Cancel
    discards.
  - **vim and nano** (`ModalEditor.ts`) draw the pure engines' state: the text with a block cursor
    (a bar in insert mode), vim's `~` lines and status line (mode, message, ruler), nano's title bar,
    status line and shortcut bar (each entry a button). Focus sits in a hidden catcher textarea that
    keeps the soft keyboard up: a hardware key is handled on keydown; an Android keyboard's text
    arrives as input events around a sentinel character (an emptied field is Backspace), so no key
    names are needed. Every input event becomes keys at once, also while the keyboard is still
    composing a word (`terminal/ime.ts textDelta`: what was taken off the end and what was added
    after the part that stayed the same). **Opening vim broke everything** (Mark's S23, 2 Dec 2026):
    a keyboard with predictions (Samsung Keyboard, Gboard) composes every word, and the editors read
    a word only once it was committed, so `i`, `dd` or `:wq` did nothing until a space or Enter and
    then arrived all at once. The field goes back to the sentinel between words, never during one
    (that would break the keyboard's composition), except when a strip key, a shortcut bar key or
    the back button acts: that ends the word, so a later rewrite of it (an auto-replace, a tapped
    suggestion) is never replayed in the mode the key left the editor in. A hardware dead key (`^`
    then `a`) still waits for its finished character. The text is drawn again when its box changes
    height (the keyboard opening or closing, a turn), and only the text box scrolls sideways to the
    cursor (`scrollIntoView` also scrolled the boxes around it and the page). A key strip under the
    text has Esc, a sticky Ctrl, Tab, `:`, `/` and the arrows, kept out of the screen's corners
    (Android, Corners). Every `:w` or ^O calls `saveFile`; kubectl edit's refusal keeps the editor open on the
    same text. The Android back button is Esc in vim and ^X in nano.
  - **Questions and paced output.** When a result carries `question` (sudo's password, apt's
    [Y/n]) the prompt shows it, the input becomes a password field for a password, and the next
    line goes to the session as the answer (never into history; Ctrl-C gives up). Output with
    `ui.paced` (apt and apk) prints a line at a time, slower on Get/Unpacking/Setting up lines,
    while the input waits.
  - **The win.** On `justWon` the overlay calls `completeQuest` (pays once, saves) and shows the
    done banner ("Assignment complete", "Quest complete!" and the reward) with two buttons: Close
    (focused) and Practice again. Practice again starts the same machine fresh in the same overlay
    (a "practice" tag in the header); the quest is done, so a win pays nothing and says so, hints
    are free and penalties still cost (Economy, below). A done quest's terminal opened from the
    world starts as a practice run too. After Close, `showQuestDone` plays the giver's done lines
    and the world takes control back. A battle's end screen offers Practice again after a win and
    Try again after a loss.
  - **Notes.** An objective with a `check` that still fails shows its note under it, in orange,
    once the player has written that file.
  - **Underscores.** xterm draws with `lineHeight: 1.2` (and `fit()` counts rows with it), so a
    glyph's descender stays inside its row: Mark's screenshots showed "[U_]" as "[U ]". The smoke
    test prints `a_b` and checks the underscore's pixels on a desktop and on an emulated phone.
  - **On a phone** (release flag `mobileTerminal`, on since Mark's "Mag door. met die aanpassingen" of
    11 Dec 2026, issue #137; Mark's mail of 11 Dec 2026: "scrolling a
    terminal screen is kinda difficult [...] detect when a screen is telephone size? Only accept
    landscape or something?"). Measured first on emulated phones (iPhone 13, Pixel 7, a 360 x 640
    Android; the first quest, an observatory and a status tower quest): 14 px letters gave 39 to 46
    columns in portrait and 55 to 72 in landscape (the side panel took 260 px on the wider phones); a
    finger on the output did not scroll it at all (xterm 6's own touch handling never moved it);
    with the soft keyboard up in landscape the output kept 8 px, not one line; nothing overflowed
    sideways (xterm wraps at its columns). `src/game/terminal/phone.ts` holds the pure rules (Vitest
    `tests/game/phone.test.ts`); the overlay applies them only when the flag is on and the device is a
    phone: a coarse pointer and a screen whose short side is under 500 CSS px (`screen.width`/`height`,
    which a keyboard does not change), decided once per terminal, and marks its root `nt-phone`. Every
    rule in `terminal.css` that changes the look sits under `.nt-phone`, so a tablet and a desktop get
    the terminal exactly as before, with the flag off or on (`tests/e2e/mobile_terminal_smoke.py`
    compares them).
    - **Landscape only.** Held upright (`screen.orientation`, else the orientation media query; never
      the page's shape, which a keyboard makes wide), a calm card says "Rotate your phone" over the
      terminal, which is `inert` meanwhile; the keyboard goes down. Close leaves the terminal, "Stay
      upright" keeps portrait (rotation lock, a phone in a stand). The card asks once per device (Mark,
      11 Dec 2026: "Keuze voor roteren 1 x vragen"): shown, it stores `nines.termRotate` = `asked` (a
      device setting like `nines.termFont`), and after that neither a turn back upright nor a later
      terminal brings it back, whether the player turned the phone or chose Stay upright. The menu's
      "Rotate tip" (Ask / Off, only on a phone in a build with the flag; `device.ts`) shows it once more.
      The card follows
      `resize`, `orientationchange` and `screen.orientation`'s change. The map stays playable in portrait:
      the measurement showed the view and the controls fit well (Mobile controls); only the terminal asks.
      There is no web app manifest (the game is a page with a service worker, not an installable PWA),
      so there is no manifest orientation to set; the Android app keeps both orientations.
    - **Letters.** The output's font is sized to about 80 columns (`autoFontSize`: between 10 and 14 px,
      in half pixels) from the output's width, measured with a 100 px probe of the same font. A− and A+ in
      the header, and a pinch on the output, set the player's own size (8 to 20 px), kept for the device
      under `nines.termFont` like `nines.controls`, never in the save. The objectives fold into the header
      on a phone at any width, so the output has the whole screen.
    - **Scrolling.** The output takes every touch itself (`touch-action: none`, listeners in the capture
      phase that stop the event, so neither xterm's own gesture code nor the page sees it): a drag moves
      whole lines (the rest carried to the next move), a flick coasts on and slows down (`coast`, none
      with `prefers-reduced-motion`), a pinch sizes the letters. A tap (no drag, no pinch, the finger within 10 px; handled on `touchend`, so xterm never sees a
      mousedown that would focus its own textarea) puts things
      away (Mark: "Klikken op de screen van terminal altijd de modal of keyboard weghalen"): the keyboard
      goes down, the objectives and hints panel closes, and a question that only asks whether to go on
      ("Leave?", the challenge offer) is answered the way that changes nothing (Stay, Not now). A quest's message and the done banner stay until their own button: they carry the
      quest's words and the reward. The input line itself raises the keyboard.
      The output follows its newest line while it is at the bottom and stays put once the player
      scrolled up; a round ↓ button (jump to the newest line) then shows over its bottom right; a
      command typed always goes back to the bottom.
    - **Keyboard.** `viewport.ts` already fits the overlay to the visual viewport. When the overlay is
      under 300 px tall (the keyboard up in landscape) it is `nt-compact`: the header folds away (the
      keyboard down or the back button brings it back), and from 560 px wide `nt-split` puts the input
      line and the quick strip in one row under the output, so the output keeps a few lines; the newest
      line is scrolled into view after every resize. The quick strip lives in the output's column on a
      phone for this.
    - **Touch keys.** Tab, ↑, ↓, `|`, `/` and `~`, then the quick commands (Mark, 11 Dec 2026: "^C esc
      knoppen kunnen weg [...] dashes ook. tilde is wel handig. * ook weg"; `insertKeys`): no `^C`, `Esc`,
      `-` or `*` on a phone (the first version had `^C` and `Esc`); a tablet and a desktop keep `| / - ~ *`.
      A quick command fills the input and leaves the keyboard as it is; a second tap on it within 400 ms
      sends it (`quickTap`: the second tap of the pair sends and is forgotten, so a double tap sends once,
      never twice), so a step needs no keyboard at all. A tablet and a desktop only fill, as before.
    - **Turning it off.** `src/core/flags.json` `mobileTerminal: false` gives a phone the terminal of
      before; a merge to main deploys it to GitHub Pages and worldofnines.com, the app gets it with its next
      version. The hints preview has it on regardless (`tools/preview/deploy.sh hints`).
  - **Look.** The device's monospace font (`ui-monospace, monospace`), DESIGN.md's terminal
    colours (prompt in ice, failed commands in orange). xterm is sized by measuring one cell in
    that font, without the fit addon. Every string is a locale key; the machine's own output
    stays as the real tools print it (i18n, The terminal boundary).
- **BattleOverlay** (`src/game/battle/`): DOM, like the terminal, over the dimmed world: the
  transcript, the whiteboard, the two meters, the answer cards (DESIGN.md, Battles). It renders
  a `Screen` from `src/battle/screen.ts`, which is pure and holds every rule the screen follows:
  three phases (answer, review with the explanations, end with the debrief), a pick-one round
  replaces its pick, a pick-many round refuses more than `pick`, an order round starts with
  every card and moves them, Send works only for a complete answer, and Try again calls
  `retryBattle`. Tries are counted per battle while the game runs (`attemptsAfter`, not saved),
  so a battle closed after a loss or half-way and opened again starts at the next attempt, with
  its hints and a new card order. Locale keys only, translated when drawn. The first `intro` line is the
  announcement (`PAGER 03:07 · ...`); the whiteboard of a design interview holds every prompt
  line before a round's question (the requirements so far) and, during a `flaw` round, only the
  proposal. The attacker's portrait is the giver's standing frame cropped to the head and drawn
  into a small canvas. Buttons are native, so mouse, touch and keyboard all work: arrows move
  between cards, Enter or Space picks; an order step is picked up with Space, moved with the
  arrows and put down with Space, or moved with its ↑/↓ buttons, or dragged by its handle
  (pointer events, so a finger works too); Escape leaves (nothing is recorded for a battle left
  half-way). Key presses inside the overlay are stopped on `window` in the capture phase, so
  Phaser never sees them.
- **Battle wiring** (`src/game/bridge.ts` → `src/game/battle/open.ts`): a talk whose
  conversation names a battle opens it (npc and gate triggers); a battle object (`meeting-room`,
  `on-call-laptop`) replays its quest's battle once the quest is active or done; `enterMap`
  returning a pager battle starts that quest and opens it at once. Each finished try calls
  `recordBattle`: a win pays once and shows the reward on the end screen, a loss keeps the quest
  active and costs nothing. After the overlay closes, the giver's done lines follow. The Medior
  gate is Ingrid herself (she stands on `gate-medior` and her quest's start object is that
  spot); while no map belongs to a gate's town (a map id equal to the town id or starting with
  it), winning, and talking to her afterwards, says that the town opens later. Medior City has
  its map since its own pull request, so the win opens the road itself (below).
- **Gates in the world** (`src/world/grid.ts` `closedGates`, `openMaps`): a door with a `town`
  property is the road to that town. While `townOpen` (core/game.ts) says no, WorldScene counts
  its tile as occupied (no step, no tap path) and draws the barrier from the `props` layer; the
  moment the gate battle is won the store change clears the barrier. Junior Village's road east
  has two such doors at (39,14) and (39,15). A save that stands on a map the player cannot walk to
  through open doors (hand-edited, say) starts at `player-start` instead, so no save skips a gate.
- **Drip** (`core/drip.ts`, `src/game/world/sprites.ts drawOutfit`): the boot scene loads the seven
  drip layer sheets and composes the player's sheet into a canvas texture (`sprite:player`) for the
  saved outfit; a store change of the outfit redraws it, so the world, the wardrobe's preview and the
  battle portrait (the head of the same texture) follow at once. The shop's try-on draws into its
  own texture.
- **The taxi** (`core/taxi.ts`, `bridge.ts`): using a stand shows the driver's line, then the open
  destinations (a shut town gets the gate's reason), pays the fare through `GameStore.rideTaxi`
  (refused for a shut town), and `travel`s to the other stand's `taxi-stand` spawn; `openMaps`
  counts rides with the same rule, so a save can never stand behind a shut gate by taxi either.
- **The career coach** (`src/game/ui/CareerScene.ts`, `core/game.ts` `choosePath` and
  `changePath`): an NPC with `role: coach` (Petra, `content/npcs/petra`) says her lines, then the
  bridge opens the career screen: one path per page with its pitch (left and right turn the
  pages), Choose, and a confirmation. Once a path is chosen the same screen offers a switch for
  `CAREER_CHANGE_FEE` (€300; issue 24's default), which keeps XP, quests and karma. When the
  choice changes she speaks again, and her dialogue (keyed on `career_path()`) names the mentor.
- **TrailScene**, **ShopScene** (one item per page, ‹ › to page; the items its counter sells, a
  try-on and Wear for drip), **CreditsScene**, **WardrobeScene**, **BoardScene**, **JukeboxScene**:
  canvas, driven by `roadmap.yaml`, `shop.yaml`, `wardrobe.yaml`, `cafe.yaml` and the bundle's `credits`. Canvas text uses our own pixel font, drawn from glyph
  rows in `src/game/ui/font.ts` (no font file); a character it lacks shows as `?`, and a test
  checks every locale string is covered. The trail draws one row per branch of the chosen town,
  except that a branch with `row` in roadmap.yaml shares another branch's row (`core/game.ts`
  `trailRows`); `tests/game/ui.test.ts` holds every town to six rows of five stones and every row
  label to its 100 px.
- **Economy** (`core/game.ts`, pure): completing a quest adds its money and XP (to its branch),
  plus `income_per_quest` from owned items; events add or subtract money, never below zero; a
  purchase subtracts the price and is refused without the money. Drip items are owned like
  homelab gear (in `items`) but have no effects; a quest's `reward.drip` adds its piece once. Every reward is paid once: a
  done quest stays done (a battle won again pays nothing), and a positive event pays once per
  quest and event however often the terminal is replayed; penalties cost every time.
  `tech_debt` from meme side-quests is stored for later world events, which will use progress
  conditions (`tech_debt >= 3`).
- **AI tokens** (`core/tokens.ts`, pure; DESIGN.md, AI tokens): asking for an unlocked hint costs
  `HINT_COST` (1) token and records the hint's locale key under `hints[quest]` (with no tokens
  and less money than the cheapest credits it costs no token but is still recorded); a quest's
  money and XP are paid at `rewardPercent(hints) = max(40, 100 − 20 × hints)` percent, counting
  only keys the quest still has, rounded down
  (`scaled`), never negative. A paid hint stays paid (a terminal opened again shows it free); a
  done quest's hints are free. Homelab income and tech debt are not scaled. The `Reward` carries
  `percent`, `hints` and the `full` amounts for the UI. Tokens come from a new game (3) and from
  consumable shop items (`consumable: true`, `effects.tokens`), which are never owned and can be
  bought again; a consumable has no other effect and nothing can require it.
- **Career paths** (`core/game.ts` `choosePath`): six paths in `roadmap.yaml`; a quest lists
  the paths it counts towards in `paths`. The choice is stored in the save (`path`, null until
  chosen), refused before the road to Medior City opens and once chosen; `changePath` switches
  for a fee. Content reads it through `path_chosen` and `career_path(id)`: the mentors' first
  quests open with `available_when: 'path_chosen'`, and a mentor's `intro` dialogue greets their
  own path differently from a side-quester (DESIGN.md, Medior City).
- **Dialogue choices** (`core/talk.ts`, `core/choice.ts`): an NPC dialogue entry may end in two
  or three choices, shown as a panel like the menu (`HudScene.choose`); a choice's `karma` goes
  through `changeKarma` (a gain is paid once per choice, `claimed` `choice/<key>`, so talking
  again cannot farm it), its `set_flag` into the save, then the NPC replies. Ans's desk
  (content/npcs/ans) is the social-engineering one: pocketing a library card sets
  `borrowed-card` (karma -10). The vending job `carry`s that flag: its kiosk login shows that
  card, its risk drops, and being caught with it adds `caught_fine` to the fine, takes the card and
  sets `taken_flag` (`card-taken`), so it never lies on Ans's desk again
  (`finishHustle(..., {caughtFine, confiscate, taken})`). Game mechanics only: a choice, never a method.
- **Karma** (`core/karma.ts`, pure; DESIGN.md, Karma): `reward.karma` and event `karma` go through
  `changeKarma` (bounds; a drop below zero reopens community service; a drop to -60 or below off
  probation brings the agency: a fine and probation). A hustle's terminal win calls
  `finishHustle(risk)`: `RunResult.risk` (sim/session.ts: base plus the factors that hold, 0 to
  100) is capped at 95 and checked against `riskRoll` (battle/seed.ts `roll` of the save's seed,
  the quest and `caught`). Clean pays through the same path as any quest; caught fines, costs
  karma and a strike and keeps the quest active; the second strike is an arrest (probation).
  `completeQuest` refuses a hustle. A service quest ends probation, wipes the strikes and lifts
  karma to at least 0; its XP and the homelab's income are paid once per save (`claimed`
  `service/<id>`). A hustle's first ending carries `lesson` (`claimed` `lesson/<id>`). A contractor (`contracted`: the flag, a job whose scenario has a `procedure`) skips `procedure`
  objectives (`createSession` `skipProcedures`), is paid `CONTRACT_PERCENT` (150) of the money
  and billed `DAMAGE_MULTIPLIER` (3) times every penalty. The terminal shows a hustle's heat, a
  contractor's tag and skipped procedures; the HUD toasts karma changes; the Career Trail's
  header draws the meter; the menu toggles "Work as".
- **The Career Trail's state** (`core/game.ts` `trail`): a node is done when a quest that names
  it is done; open when every node it requires is done and its town is open; locked otherwise.
  Towns lie on one road in roadmap order: a town is open when its gate battle is won and every
  town before it is open. XP is kept per branch and shown on the trail; content can gate on it
  with the `xp(branch)` progress fact (for example in NPC dialogue).

### The game API

Phaser code reaches the game state only through `GameApi` (`src/game/api.ts`), installed on
the game registry by `main.ts`; get it with `getGameApi(scene)`:

| Call | For | Does |
| ---- | --- | ---- |
| `talk(npcId)` | world | shows the NPC's lines (offer, reminder or own dialogue), accepts an offered quest; returns the conversation, whose `battle` names a battle quest to open |
| `showDialogue(lines)` | all | the dialogue box; lines are locale keys `{speaker?, text, params?}`; resolves when dismissed |
| `openShop(shop?)`, `openTrail()`, `openCredits()` | world, HUD | the screens; resolve when closed; a counter names its shop (default homelab) |
| `openWardrobe()`, `openBoard()`, `openJukebox()` | world, HUD | the wardrobe (also in the menu), the meme board, the jukebox |
| `choose(labels)` | world | a choice panel like the dialogue choices (the taxi's destinations); resolves with the index |
| `toast(key, params)` | all | a short line under the HUD |
| `startQuest(id)` | world | available becomes active; returns `started`, `active` or why it was refused |
| `completeQuest(id)` | terminal | pays at once (once only), saves, shows a reward toast; returns the `Reward`, or `null` if refused |
| `showQuestDone(reward)` | terminal, battle | the giver's done lines in the dialogue box, after the overlay has closed |
| `applyTerminalEvents(questId, events)` | terminal | money, karma and flags from `RunResult.events`; returns what changed and the agency's fine |
| `finishHustle(questId, risk)` | terminal | a hustle's win: roll, then pay (clean) or fine (caught, arrested); saves |
| `setContractor(on)` | HUD menu | work as an independent contractor or an employee; saves |
| `hintBoost()` | terminal, battle | pass to `createSession` and `startBattle` |
| `hintOffer(questId, key)`, `askHint(questId, key)` | terminal, battle | the price of an unlocked hint (`shown`, `free`, `ask` with the reward percent before and after, `broke`); pay a token and save at once |
| `recordBattle(id, 'won' \| 'lost')` | battle | won pays like `completeQuest`; lost costs nothing |
| `hold()` | terminal, battle | marks the UI busy while a DOM overlay is open; call the returned function to release |
| `enterMap(player)` | world | stores the position, counts a pager tick, saves; returns a pager battle to open or `null` |
| `setLocale(locale)`, `isBusy()`, `store`, `t` | all | language; whether a dialogue or screen is open (also the `nines-ui` event on `game.events`); the state; strings |

Keyboard input reaches every scene, so the world checks `isBusy()` before moving the player. A
release lands one game step late, so the Enter that closed a dialogue is not a fresh press for a
world that polls `JustDown`. UI key handlers ignore keys typed into a DOM field (the terminal).
Phaser may deliver one DOM key event to a listener twice when keys arrive within one frame, and
to a listener added meanwhile; UI listeners are wrapped in `freshKeys` (`ui/widgets.ts`).

## Android (Capacitor)

- `capacitor.config.ts` sets `appId` from `NINES_APP_ID`, default `work.westerweel.nines`
  (Mark's choice, the same pattern as his other apps), `webDir: 'dist'`, the game's background
  colour behind the WebView, and light system-bar icons. `android/app/build.gradle` reads the
  same `NINES_APP_ID` for `applicationId`; the Java namespace stays `work.westerweel.nines`.
- Flow: `npm ci && npm run build` → `npx cap sync android` copies `dist/` into
  `android/app/src/main/assets/public` (gitignored, like the generated
  `capacitor-cordova-android-plugins/`) → Gradle builds the APK or AAB. The rest of `android/` is
  committed source, as Capacitor intends. Capacitor 8.6.0, the Gradle wrapper 8.14.3 (with its
  distribution checksum), AGP 8.13.0, compile and target SDK 36, min SDK 24.
- Signing material never enters the repository: both `.gitignore` files exclude keystores, and
  the release signing config reads only `NINES_KEYSTORE`, `NINES_KEYSTORE_PASSWORD`,
  `NINES_KEY_ALIAS` and `NINES_KEY_PASSWORD` from the environment. With none set the release is
  unsigned (CI) and Gradle says so; with some set the build stops. `versionName` is
  `package.json`'s version; `versionCode` is `-PninesVersionCode=N` (default 1; a signed build
  requires it and refuses a `NINES_APP_ID` override). PLAY_STORE.md, Release, has the steps.
- Capacitor serves `dist/` from inside the APK through its local server
  (`https://localhost/`, answered by `WebViewLocalServer` in `shouldInterceptRequest`); no server,
  no network. The manifest removes `android.permission.INTERNET` (`tools:node="remove"`, so no
  library can merge it back), which makes the no-network promise enforceable by the OS: requests
  the WebView answers itself are expected to need no permission (WebView blocks network loads
  without it, and intercepted requests never reach the network), and anything else fails. That
  the game loads this way is to be confirmed on a real phone
  (https://github.com/MWest2020/nines/issues/20). The app declares one permission, `CAMERA` (below),
  with `android.hardware.camera` and its autofocus as `required="false"` features; CI fails if the
  built APK or the release manifest asks for any other, lacks CAMERA, or makes the camera required.
- No backup: `android:allowBackup="false"` and data extraction rules that exclude everything from
  cloud backup and device-to-device transfer (Android 12+). The save stays on the device, so Data
  safety stays "no data collected".
- The service worker is not registered in the app (`src/game/offline.ts` returns when
  `window.Capacitor` exists): the files are in the APK. Capacitor injects its bridge as a
  document-start script on any WebView that supports it (every Play-updated WebView); on an old
  one it falls back to an inline script, which our CSP blocks, and then the worker would
  register. Harmless (it only caches the app's own files, versioned per build), so accepted.
- Transfer progress (Saves, Moving progress). Export: the WebView saves no
  downloads by itself, so `MainActivity.java` sets a `DownloadListener` that accepts only the
  game's own `data:application/x-nines;base64,...` URLs (at most 1 MB) and hands the bytes to
  Android's save-as screen (`ActivityResultContracts.CreateDocument`, the Storage Access
  Framework): the player picks the place, and the app sees no other file. Import: Capacitor's file
  chooser (`BridgeWebChromeClient`, `ACTION_GET_CONTENT`) for `.nines` files and pictures. Live
  scanning (Mark, 30 Nov 2026, issue #43): `android.permission.CAMERA`, and no plugin. Capacitor
  8.6.0's `BridgeWebChromeClient.onPermissionRequest` maps the WebView's `VIDEO_CAPTURE` request to
  `Manifest.permission.CAMERA` and launches Android's runtime permission request, then grants or
  denies the WebView's request with the answer; the page is a secure context
  (`https://localhost/`), so `getUserMedia` exists. Nothing is requested at start: only opening
  "Scan QR codes" calls `getUserMedia`. A denial rejects it with `NotAllowedError` (also at once,
  after Android stops asking), which the scan view turns into its fallback. Untested on a device yet
  (https://github.com/MWest2020/nines/issues/20).
- No Capacitor plugins. Back button: `MainActivity.java` registers an `OnBackPressedCallback`
  that calls `window.ninesBack()` (`src/game/back.ts`): it closes the newest DOM overlay (the
  terminal, with the editor's Esc rule, or a battle, like Escape), else sends the on-screen back
  button's event while a screen, the menu or a dialogue is open. With nothing open it returns
  false and the app moves to the background (the game saves on the way: Saves, When). The callback
  is always enabled, so with predictive back (on at target SDK 36) the system shows no
  back-to-home preview animation; the press itself still arrives. Untested on a device yet.
- Orientation: both (no `screenOrientation`). The Phaser canvas (the 240x160 view and the HUD
  band) is scaled by an integer where possible (above); the controls take the remaining space:
  below the view in portrait, on both sides in landscape. **Turning the phone** (Mark's S23, 1 Dec
  2026: back in portrait the terminal stayed open and only `exit` closed it): the canvas was still
  placed for landscape when the screen narrowed, wider than the page, so Chrome zoomed the page out
  to fit it (scale 0.72, a 497 px wide window on a 360 px screen); the layout, measured from
  `innerWidth` (the zoomed-out visual viewport), then kept it that wide, and every overlay was
  stretched past the screen. Three guards, each enough alone: `minimum-scale=1` in the viewport
  meta (zooming in stays possible), `#game` `position: fixed` (a fixed box never widens the page),
  and the layout measured from the page's own size (`viewport.ts pageSize`, the layout viewport),
  run again a frame and 350 ms after `orientationchange`. `tests/e2e/rotate_smoke.py` checks it. The terminal overlay is a flex layout
  that shrinks when the soft keyboard opens: `interactive-widget=resizes-content` in the viewport
  meta shrinks the page in Chrome on Android, and where a browser only shrinks the visual
  viewport, `src/game/touch/viewport.ts` fits the overlay to it, so the input line and the quick
  strip stay above the keyboard. Target SDK 36 draws edge to edge; Capacitor's built-in
  SystemBars (insets as CSS) and the `env(safe-area-inset-*)` padding in `touch.css` keep the
  controls clear of the status and gesture bars.
- **Corners** (Mark's S23, 2 Dec 2026: "esc in de hoeken zat onder de google play button voor game
  statistics"). Android draws floating buttons of its own over a screen corner: the Game Dashboard
  (Pixel, Android 12+) and Samsung's Game Booster for apps Play lists as games, which Nines is
  (category Game, PLAY_STORE.md). There is no manifest or meta-data switch that keeps them away: they
  follow the game classification (no `android:appCategory` is set; the Play category decides), and
  only the player can turn the shortcut off (Pixel: Settings, Google, Game Dashboard; Samsung: Game
  Booster's settings, or remove Nines from Game Launcher). The Play category stays Game unless Mark
  says otherwise. So on a touch screen no key that matters lies within `--corner-clear` (56 CSS px)
  of a screen corner, the system bars counted in (`--clear-left`, `--clear-right` in index.html):
  the terminal's ✕, the editor's Save, a battle's ✕ and the licences' Close move in from the right
  edge, the terminal's quick strip and the editors' key strip start and end that far from both
  edges (a transparent border, so their keys never scroll into the gap), and in landscape the
  world's menu and Career Trail pair sits below the top-right square (`layout.ts`, `PAD.corner`). `tests/e2e/rotate_smoke.py`
  checks every overlay and the plain world in both orientations; `tests/e2e/editor_smoke.py` checks
  the editors with the keyboard up (then only the top corners are the screen's).
- **The version in the menu** (Mark, 2 Dec 2026, to see he runs the latest build): the menu's title
  row says "Nines 0.1.0 (7)", small and grey (`src/core/version.ts`). Vite puts package.json's
  version (the versionName), `NINES_VERSION_CODE` (the same N as Gradle's `-PninesVersionCode`) and
  the commit into the build, and writes them to `dist/version.json`; without a version code (the
  website) the label names the commit, "Nines 0.1.0 (f03b605)". A signed Gradle build stops when the
  web files in the app were built for another version code; CI builds its APK with the run number,
  like its versionCode.
- Licence notices: the app bundles AndroidX, Kotlin and Apache Cordova's Android framework
  (Apache 2.0) through Capacitor. AGP's packaging drops the libraries' own LICENSE and NOTICE
  files, so `android/app/licenses.gradle` (task `:app:ninesLicenses`) writes
  `android/licenses/THIRD-PARTY-LICENSES-ANDROID.txt` from the release runtime classpath: every
  external module with the licence its POM declares (parents followed), the upstream NOTICE texts
  kept in `android/licenses/notices/` (Cordova's and Kotlin's, from their tagged sources; the
  Maven artifacts carry none), and the full Apache 2.0 text. A licence it does not know stops the
  task, so a new kind is reviewed first. The file is committed; CI's `android` job runs the task
  with `-PninesLicensesCheck` and fails when it is stale (after a dependency bump: run the task
  and commit). No runtime SDK (no Google OSS licenses plugin). The Vite build copies it into
  `dist/` with the npm notices (`THIRD-PARTY-LICENSES.txt`) and a `licenses.html` that shows both;
  the menu's "Open source licences" opens that page in a sandboxed frame (`src/game/ui/DocOverlay.ts`),
  as "Privacy" opens `privacy.html` (from `site/`, also at the root of the Pages site and Play's
  privacy policy URL). Both pages have no scripts and a CSP of `default-src 'none'`;
  `tools/check-dist.mjs` checks that instead of their (quoted, never fetched) URLs, and
  `tests/store-docs.test.ts` checks the privacy page against the manifest.
- Launcher icon and splash: own art (`tools/art/draw-art.mjs`, the player on night blue), no
  Capacitor template images; the launch screen is the game's background colour.
- Target SDK: 36, the level Google Play requires for new apps and updates since 31 Aug 2026
  (PLAY_STORE.md, Target API level, with the link).
- CI: the `android` job builds the debug APK and the unsigned release AAB on every pull request
  and push to `main`, checks the APK's badging (CAMERA as the only permission, the camera not a
  required feature, target 36, no backup) and
  uploads both as workflow artifacts. No secrets.

## iOS (Capacitor)

The same `dist/` in a Capacitor iOS shell (`ios/`, committed; issue #98). Built, signed and uploaded
to TestFlight by `.github/workflows/ios.yml` on a macOS runner; never to App Review from there.
`capacitor.config.ts` keeps the Android app to the plugins it had (`android.includePlugins`): the
iOS-only `@capacitor/keyboard` shrinks the WebView above the soft keyboard. `src/game/native.ts`
tells the two apps apart; the App Store purchase uses the same plugin and product id as Google Play,
writes `'appstore'` into the save and stays behind `iosPurchase` in `src/core/paywall.json` until the
product exists in App Store Connect. Smart punctuation typed by an iPhone is made plain in every
field commands are typed into (`src/game/terminal/ime.ts`). Everything else, with the steps:
[docs/how-to/ios.md](docs/how-to/ios.md).

## The website (worldofnines.com)

Players first (Mark, 30 Nov 2026, #58): the main call is "Join the world of Nines" (NL "Stap in de
wereld van Nines"); `/for-organisations/` (NL `/nl/voor-organisaties/`) is for schools, bootcamps
and company academies, and the old `/for-schools/` pages redirect there (`_redirects`). A static site around the game, built by `web/build.mjs` (plain Node, no dependencies) into
`dist-site/` after the game's own build, with `dist/` copied to `dist-site/play/` unchanged (the
game's relative URLs and its service worker's scope make it run from that folder). Pages in English
and Dutch (`web/copy.mjs`), the game's pixel font turned into a WOFF file at build time
(`tools/site/pixel-font.mjs`), images drawn from the game's art or screenshotted from the game
(`tools/site/shots.py`). Every page has a CSP of `default-src 'none'` with `'self'` for scripts,
styles, images and fonts, so nothing loads from another origin; the build fails on a broken
internal link or a remote resource. Deployed to Cloudflare Pages by the `cloudflare` CI job. The
how-to, the deploy secrets and the domain steps: docs/how-to/site.md.

## The mentor-hint Worker (api.worldofnines.com)

The game's first server of its own (Mark's go of 10 Dec 2026, issue #114; docs/plans/claude-hints.md):
a Cloudflare Worker in `worker/hints/` with its own `package.json`, deployed by hand
(docs/how-to/mentor-hints-worker.md). `POST /v1/hint` takes `{quest, lang, level, hint, lines, id}` from
an allowed origin and answers a mentor hint written by Claude Haiku 5.5, or a 204 that makes the game
show its static hint. It holds the quests' text itself (`worker/hints/src/hint-pack.json`, written from
the content by `tools/hints/write-pack.mjs` and checked by `tests/hints/pack.test.ts`), so the endpoint
is no general-purpose model. Modules: `handler.ts` (the request, the kill switch `CLAUDE_HINTS`, every
fallback), `limits.ts` (the caps and the day's totals over a counter store), `counters.ts` (the one
Durable Object, SQLite), `prompt.ts` (the mentor's rules and the quest block, two cached system blocks),
`model.ts` (the SDK call), `check.ts` (the answer check), `cost.ts` (Haiku 5.5's prices). The secret
stripper `src/core/redact.ts` is shared with the game, which runs it before sending. Tests in
`tests/hints/` with the API mocked. Nothing of a request or an answer is stored or logged: counters
hold hashes and numbers, and expire.

### The mentor hint in the game (release flag mentorHints)

`MENTOR_HINTS` (`src/core/flags.ts`) is a build-time constant (`__NINES_MENTOR_HINTS__`, vite.config.ts):
off in `src/core/flags.json`, on in a preview built with `NINES_RELEASE=mentorHints`. With it on, and
only then: the CSP's `connect-src` gains `https://api.worldofnines.com/v1/hint`, the privacy page keeps
its `<!-- release:mentorHints -->` sections (`tools/vite-plugin-site.ts`; the website's copy never does),
the menu has the setting, and the terminal's wiring (`src/game/terminal/wire.ts`) gives the overlay a
`mentor` callback that loads `src/game/hints/mentor.ts` with `import()`. After a hint is paid for, the
overlay shows "…" and calls it with the hint's key, its number and the screen; `askMentor` shows the
one-time notice (the answer is the device setting `nines.hints.mentor`, never in the save), builds the
request with the pure `src/core/mentor.ts` (the last 40 lines, stripped by `src/core/redact.ts`, 200
characters each; a random id `nines.hints.id`, deleted when the setting goes off), posts it with an 8 s
timeout, and accepts only `{hint}` from a 200. Anything else is null and the static text. The text lives
for this visit only: a resumed machine shows the static hint. The Android app (`inApp()`) never gets the
callback. With the flag off the bundler drops all of it, and `tools/check-dist.mjs` refuses a `dist/`
that names Anthropic or Claude, the setting's key, or the URL; with it on, it allows exactly one `fetch`,
in the chunk with the endpoint, and checks the CSP. CI builds and checks that preview on every change.

## The new-game intro (release flag newGameIntro)

DESIGN.md, The new-game intro, has what the player sees. `NEW_GAME_INTRO` (`src/core/flags.ts`) is a
build-time constant (`__NINES_NEW_GAME_INTRO__`, vite.config.ts): on in `src/core/flags.json` since Mark's
"I liv it. go live" of 12 Dec 2026 (#144), so in production and in every preview. To roll back: set it
`false` there; a build is then without all of it again (a preview can still turn it on with
`NINES_RELEASE=newGameIntro`). With it on, and only then:

- the loader keeps what is marked `release: newGameIntro`: the two maps of the player's home
  (`home-upstairs`, `home-downstairs`, with their own sheet `assets/tiles/home.png`), the street the house
  stands on and the neighbours' two houses (`loopback-lane`, `lane-harm`, `lane-rik`), the three household
  NPCs (`content/npcs/home-*`), the four neighbours (`content/npcs/lane-*`), Junior Village's way onto the
  street (two doors and a spawn point, below) and the global strings in `content/locales/release/newGameIntro`;
- `BootScene` starts a new game (`core/intro.ts needsIntro`: intro `new`, no map entered yet or only the
  home) at `home-start` in the bedroom instead of `player-start`, and `main.ts` loads
  `src/game/intro/intro.ts` with `import()`, holding the world still until it has the screen;
- `installIntro` opens Tilde's board (`IntroOverlay.ts`) for such a game, saves the answers
  (`GameStore.answerIntro`: intro `home`, the profile, a new game's starting look), shows two lines of
  narration, and on every arrival downstairs while the intro is `home` starts the morning talk with the
  household NPC (`api.talk`), then sets the intro `done` (`GameStore.finishIntro`);
- the menu has "Replay the intro" (and `ninesOpen('intro')` with the debug switch): the board with the
  answers given before, then back to `home-start`; closing it changes nothing;
- `main.ts` starts a new game past the intro (intro `done`, in Junior Village) when localStorage has
  `nines.debug = 1` and `nines.debug.intro = skip`: the switch of the browser checks that play from the
  village (`PAST_INTRO` in `tests/e2e/smoke.py`); no player sets it, and `tests/e2e/intro_smoke.py`
  checks that production opens the board without it and skips it with it.

Two small engine pieces serve it and cost nothing while it is off: an NPC's `appears` (a progress
condition; WorldScene places the NPC only while it holds, and NPCs may share a slot only when each has
one), with the progress facts `intro` and `household`; and `openMaps` (`src/world/grid.ts`), which also
starts from a map with `home-start`, so the home counts as reachable and a reload there is not sent back
to the village. The house is a building on Loopback Lane (Mark, 12 Dec 2026: "we will need the house
build"): its door leads into the living room, whose front door leads back out onto its doorstep, and the
street runs east into the west end of Junior Village's main street. That way in is two release doors with
`barrier: none` and a spawn point with `release`, added to the village's objects and nothing else: with the
flag off the loader leaves them out and changes no tile, so the village is exactly the village without
them (`tests/world/lane.test.ts` builds both and compares); with it on the way is open from the start, also
in a preview with a password (`closedGates` and `tools/preview/barrier.ts` pass over a door with no barrier).
`ninesNpcs()` (the debug switch) lists who stands on the current map, for the browser check. `{player}` in any string is the player's name (`GameStore.t`; "Nines" unless the intro was
answered with another). The pager rolls nothing while the intro is `home`.

The answers are data like the language: in the save, on the device, in a transfer code, nowhere else. No
request is added; `tools/check-dist.mjs` refuses a `dist/` without the flag that carries the board, the
home's maps, the street, the neighbours or their sheet. CI builds and checks the flag-on copy and plays it in a browser
(`tests/e2e/intro_smoke.py`).

## The expired certificate (release flag certQuest)

DESIGN.md, The expired certificate, has the quest. `CERT_QUEST` (`src/core/flags.ts`) is a build-time
constant (`__NINES_CERT_QUEST__`, vite.config.ts), like the status tower's command: off in
`src/core/flags.json`, on in a preview built with `NINES_RELEASE=certQuest` (the hints preview,
`tools/preview/deploy.sh hints`) and in the unit tests. With it on, and only then:

- `COMMANDS` has `openssl` and `certbot` (`src/sim/shell/tls.ts`), available where the scenario has a `tls`
  section, with their usage lines and the help lines of `content/locales/release/certQuest`; the loader's
  command table follows the same flag (`tools/content/load.ts`, for `quick` lines and `ran()`);
- `loadNginx` (`src/sim/shell/nginx.ts`, every start, restart and reload of nginx, and the running nginx a
  machine starts with) runs `tlsLoad`, which reads the files the loaded config's `ssl_certificate` lines
  name: the certificate nginx serves is the one it read then, never what is on disk now;
- curl and wget check an https name the machine serves (`resolvesHere`), and `ss` lists nginx on 443;
- the facts `tls_ok(host)` and `tls_days_left(host)` answer (false and -9999 in a build without it);
- the loader keeps the quest folder (`release: certQuest`) and the server room's `rack-web-02` terminal
  (a terminal may now carry `release`, left out with its flag off like a spawn point; the tiles do not change).

**Certificates as data.** The scenario's `tls: {names, certs}` gives the host names that resolve to the
machine and, per PEM body (the text between BEGIN and END CERTIFICATE), the subject, issuer, validity
(relative times) and names. `SimState.tls` keeps them as epoch times, with every certificate certbot issues
here added (a deterministic body per issue), what nginx read per certificate path (`served`), and a counter.
The CA's intermediate (Example ACME CA, EA1) is built in. A chain is the served file's blocks: a leaf whose
issuer is EA1 needs EA1 behind it. Nothing is DER, nothing is decoded, no key is checked.

**certbot's files** are the real layout: `/etc/letsencrypt/renewal/<name>.conf` (read as certbot reads it:
the live paths, `authenticator`, `webroot_path`, `[[webroot_map]]`), `live/<name>/` and `archive/<name>/`
(numbered versions; no symlinks in the simulator, the live files are copies). A lineage's names are its
current certificate's. The CA's http-01 check (`acmeProblem`) asks the loaded nginx config for
`/.well-known/acme-challenge/<token>` on port 80: the server for the name (server_name, else the default
server), its longest matching prefix location (`root`, `alias`, or a `return`, which it follows to the same
name on 443 as the CA follows redirects), and compares the folder with the `-w` one: "Connection refused"
without a server on 80, a 404 for another folder. `serverBlocksOf` in `shell/nginx.ts` parses the server
blocks for it (exact and prefix locations; regex ones are left out).

With the flag off the bundler drops both modules and every call into them, the loader the quest, the rack's
terminal and the help lines, and `tools/check-dist.mjs` refuses a `dist/` that names the quest, the rack's
object, the site, certbot, /etc/letsencrypt or the CA. The scenario's https strings (`https://...example.test`,
nginx's `https://$host$request_uri`) are text the dist scan allows like `.invalid` mirrors: reserved names
that never resolve. CI builds the flag-on copy, checks it and plays it (`tests/e2e/cert_smoke.py`).

## Tech Leaders and typed commands (release flag worldMap)

docs/explanation/world-map.md has the design (Mark's mail of 14 Dec 2026: towns, roads, a Tech Leader per
town); DESIGN.md, The world map, what M1 shows. The engine's two new parts are generic and ship in every
build; the content that uses them (`release: worldMap`) does not.

**The command round** (`type: command` in battle.yaml): the player types one line at a `$` prompt. The answer
is `[line]` (at most 200 characters). `src/battle/score.ts commandWords` turns a line into words to compare,
split as a shell splits them (spaces and pipes outside quotes; quotes removed, so `'sport = :8080'` is one
word), a trailing `;` and a leading `sudo` dropped; per command of a pipeline, the command and the words
before its first option in order, then each option with the words after it as its values (`--lines=50` is
`--lines 50`, `-n50` is `-n 50`), in any order, and the options without values as a set of flags (a bundle
split: `-la` is `-l -a`; a bundle followed by values gives them to its last letter, as getopt does). A lone
`sudo`, an empty pipeline stage or an open quote is no command. A line equal to one of `accept` is quality 1, to
one of `fair` 0.5, anything else 0. Nothing is run, parsed as shell or evaluated. The explanations are
`fair_why` (after a fair line) and `why`; the screen shows the first `accept` line after an answer that was
not perfect (`Entry.note.shown`). The validator asks for the keys, `fair_why` when there are fair lines, and
no line that says what another already says; the validator's worst play types nothing.

**Kind leader** (a `leader` block: `retreat: {map, point}`, `phases: [{at, line}]`). `isLeader` in engine.ts:
the fight is won the moment the leader's meter (its `pressure`) reaches 0, lost when Confidence does or the
rounds run out with the leader standing; there is no pass mark (`scoreLine` says how it ended,
`hasPassMark` hides the plate's tick). An answer that takes the meter to or past a phase's share returns
its `phase` line (`RoundResult.phase`), which the screen puts in the transcript. A leader may run longer than
six rounds (`mayRunLong`). The validator holds a leader to the design's fairness rule (`leaderSlack`: the
main rounds' stakes add up to at least the meter plus the two biggest stakes, so two complete misses can be
made up for), no miss above a third of Confidence, phases from high to low, a talk trigger, and a retreat
that is a spawn point. A lost leader fight ends with "Head back" instead of Try again (`retreatOf`);
`openBattle` resolves with the retreat and the bridge says so (`ui.battle.leader.back`) and moves the player
there (`TalkEvent.travel`, the taxi's fade). The test route's practice fight never retreats.

**Content** (all `release: worldMap`): the map `uplink-road` (tools/maps/build-maps.mjs), the village's two
doors onto it at the east end of the library lane and the arrival spawn `uplink-road` (objects only; the
lane's pavement, the trees that made way for it and a hedge across its end are the only tile changes; the
hedge is the doors' barrier on the props layer, solid with the flag off and lifted with it on), the NPCs `tijs`, `saar` and `hanneke` (sprites from the drip layers,
tools/art/draw-art.mjs), the quests `uplink-tijs`, `uplink-saar` and `uplink-leader`, the leader badge
`village-operator` (a `release` in badges.yaml `leaders`, left out by the loader with its flag off; until M2 a
title) and `content/locales/release/worldMap`. M2 adds the road's gate to Medior City at its east end (doors
with `town: medior`; Hanneke's fight is that gate, `trigger: {kind: gate, town: medior}`), the NPCs `marloes`
and `dirk`, the quest `medior-leader` and its badge `release-captain`, two flagged spawns in Medior City
(`npc-10` for Ingrid, `npc-11` for Marloes), the cafés' coffee counters, Ingrid's release overlay and Petra's suggestion
lines (`worldmap.suggest.<path>`). `tools/check-dist.mjs` refuses a `dist/` that names any of it. CI builds the flag-on copy, checks it and plays it (`tests/e2e/worldmap_smoke.py`).

## The turn layer (release flag worldMap)

Mark, 15 Dec 2026 (#160): "I want the interviews, the terminal, and the tech leader battles to be quite like a
[classic monster-RPG] battle." Our own small loop, `src/battle/turns.ts`, pure and unit-tested
(tests/battle/turns.test.ts), on top of the engine, which still grades every answer and decides won or lost. It
ships in every build; the game turns it on only with `WORLD_MAP` (`src/core/flags.ts`), for a battle that
`isTurnBased`: kind leader, kind design (interviews) or one with a `turns` block.

- **Rules.** `turnRulesOf(quest, spec)`: the battle's `turns` block (`speed`, `moves: [{id, name, line, power,
  status?, phase?}]`, keys of the quest) or its kind's defaults (global keys `ui.battle.turn.move.*`; an
  interviewer's moves have power 0). `TurnState`: the turn number, the opponent's moves used so far (`acts`, the
  next is the next in its list among those of the current phase), the player's statuses with the turns left,
  and who moved first this turn.
- **A turn.** `beginTurn` decides speed (`PLAYER_SPEED` 6 plus the statuses' speed against `turns.speed`; ties
  to the player) and lets a quicker opponent `foeAct` at once; the player then answers (`answerTurn`: the
  engine's `answerRound` with `costMod`, 1.5 while rattled, which the answer ends) or drinks a coffee
  (`drinkCoffee`: +`COFFEE_HEAL` 30 up to full, fatigue gone, focused); a slower opponent acts after; `endTurn`
  drains on-call fatigue (4) and counts the statuses down. `foeAct` costs `round(power × mod)` Confidence, mod
  `PHASE_BOOST` 1.5 from a leader's second phase (`phaseOf`: one more per phase line passed), and Confidence 0
  is lost. Nothing is random.
- **Fairness.** `simulate(rules, battle, state, pick)` plays a fight to its end with one answer per round and
  no items. The content validator runs it for every turn-based fight: a perfect play wins, the worst loses,
  and a leader wins with two complete misses in any two rounds; a move's power after the boost is at most a
  third of Confidence, an interviewer's is 0, a move may wait only for a phase the fight has.
- **The screen** (`src/battle/screen.ts`): `openScreen(b, {turns, bag})` adds a `TurnView` and the phase
  `act` before `answer`; `choose` (answer, items), `back`, `useCoffee` (takes the action: review, then the next
  turn on the same round), `useHaiku`/`canHaiku`/`struck` (`src/battle/haiku.ts`: strike a weak card, else a
  fair one in a pick-one round; set an order's first step; name a command's tool; paid by the overlay first
  through the hint gate under `haikuKey(round)`, which `core/tokens.ts` counts as one of the quest's hints).
  New transcript entries: `turn`, `foe`, `item`, `drain`, `haiku`. A retry starts the turns over and keeps the
  backpack as spent. The overlay renders the act phase's row (Answer, Backpack, Walk away), the backpack, the
  statuses under the player's plate, the opponent's move in the caption and the transcript, and calls
  `useItem` so the store takes the coffee out of the save at once (`GameStore.useBagItem`).
- **Items in the world.** A shop item with `bag: true` (coffee, `release: worldMap`, `at: [cafe, bakery,
  koffie]`) goes into `GameState.bag`, at most `BAG_MAX` 5 (`buy` refuses `full`); the cafés' counters are
  shop objects with `release: worldMap` (left out by the loader with the flag off, like a flagged spawn or
  terminal), and a shop or item with `release` in shop.yaml likewise.
- **Losing to a leader** (`retreatTo` in `src/game/battle/open.ts`): the café of `GameState.lastTown` (a town's
  `cafe: {map, point, host}` in roadmap.yaml, checked by the validator), else the leader's `retreat`; the bridge
  says `ui.battle.leader.cafe`, travels, and on arrival the host says one of `ui.battle.leader.best.*`.
- **Leader badges** (`content/badges.yaml leaders`, `LeaderBadgeSpec`): `grant` and `fitBadges` give the badge
  of a beaten leader's quest into `badges`; `badgeCase` puts it at the end of its stage's row; the validator
  wants a battle of kind leader of the badge's stage, a seal of its own, and no title on the same quest.
- **Release overlays** (`content/quests/<id>/release/<flag>.yaml`, `schemas/overlay.schema.json`): while the flag
  is on, its `quest`, `battle` and `npc` fields replace those of the folder's files at the top level, and the
  result is checked against their schemas. Its locale keys count as used in every build. Ingrid's interview
  moves to Medior City's plaza this way under `worldMap`.

## The battle scene (release flag worldMap)

Mark, 15 Dec 2026 (DESIGN.md, The battle scene; AGENTS.md rule 1's exception of that day): a turn-based fight in
the genre's layout, our own figures and frames. Three parts, none of them in a build without the world map:

- **`src/battle/stage.ts`** (pure, `tests/battle/stage.test.ts`): `stageMessages(entries, shown, names)` retells
  the Screen's new transcript entries as the message box's lines, in order, each with an effect (`enter`,
  `foe-hit`, `foe-crit`, `me-hit`, `heal`, `phase`, `foe-out`, `me-out`) and the meter value to show once it is
  up, so a bar drains with its line; questions are not lines (`questionOf` gives the round's prompt for the menu
  and the panel). `endMessage` is the last line of a fight. `playerLevel(xp)` and `foeLevel(maxPressure)` are the
  boxes' cosmetic levels. `composeBack(sheet, outfitSpec)` dresses the player's back from
  `assets/sprites/battle/back.png` (a column per layer: body, top, hair, accessory; a row per drip shape; drip's key
  colours swapped with `core/drip.ts keySwap`, as the walking sheet is).
- **`src/game/battle/stage/StageBattle.ts`** + `stage.css`: `StageBattle extends BattleOverlay` (now exported, its
  members protected, its first render in `start()` so a subclass can build first). It keeps the overlay's
  Screen, cards, prompt, backpack, hints drawer, end screen, debrief, keys and back button; it moves the
  transcript behind a **Log** button, and adds the scene (backdrop, platforms drawn once on a canvas, the front
  figure as an `<img>`, the back on a canvas, the two boxes as meters), the message box with its typewriter and
  **Next**, and the menu. `set()` turns each step's new entries into lines and queues them; when the queue is
  empty in review it calls `S.next`, otherwise it shows the menu, the panel or the end. Lines go to a polite live
  region whole; with `prefers-reduced-motion` nothing types or moves. Jingles are `game/ui/chiptune.ts`'s
  `playTune` with our own notes; the ♪ setting is `nines.battle.sound` in `localStorage`.
- **Figures** (`tools/art/battle.mjs`, written and checked with the rest by `draw-art.mjs`): a front figure for
  every giver of a turn-based battle (40 × 48; `tests/battle/stage.test.ts` fails when one is missing from the
  script, the files or `StageBattle.ts`'s `FRONTS`) and the back sheet (48 × 40 per layer), drawn from shapes with an
  ink outline and a shade on the right, in the palette. They are imported with `?inline` (data URLs in the
  scene's chunk), so no file of them is emitted unless the chunk is.
- **Backdrops** (`tools/art/backdrop.mjs`; DESIGN.md, The battle scene, Backdrops): per theme a 192 × 96 base that
  repeats sideways and up to two see-through layers, `-blink` and `-drift`, in `assets/sprites/battle/backdrop/`.
  battle.yaml's `backdrop` (an enum in `schemas/battle.schema.json`, `BATTLE_BACKDROPS` in `src/content/types.ts`;
  the validator allows it only on a turn-based fight) picks one; `StageBattle.ts` imports each with `?inline` into
  its `BACKDROPS`, sets the scene's `--bd` to a whole multiple of 96 px for the scene's height, and animates the
  layers in CSS (steps for the lights, a slide of one picture's width for the drift); `tests/battle/backdrop.test.ts`
  holds the schema, the script, the files and the scene to the same list.
- **A fight from the address** (preview builds only; docs/how-to/preview.md): `?battle=<npc or quest>[&backdrop=<id>]`.
  `BATTLE_LINKS` (`__NINES_BATTLE_LINKS__`, true only with `NINES_PREVIEW` and the world map, so never in `dist/`)
  lets `src/main.ts` load `src/game/battlelink.ts` with a top-level `import()` before the game starts: no password
  (Mark, 16 Dec 2026: "For now, just leave the passwords. Tech leaders are not a secret."), a new game on a memory
  storage (the device's save is neither read nor written) turned into a test save by `src/core/battlelink.ts
  testSave` (pure: the fight's requirements done, the quest active, the towns walked, XP, money, tokens, two coffees,
  the player next to the opponent), and the fight opens on the first map's entry. What the preview's password keeps
  stays kept: while the barrier is shut on the device, `beforeBarrier` never stands the player past it (an opponent
  behind it is fought from in front of it, the spawn point `preview-gate`), and `src/game/linkvisit.ts` keeps the
  mentor hint (a paid model call; the game's own hint instead) and the save's transfer (the test save's early-player
  pass) out of the whole visit. `tools/check-dist.mjs` refuses its chunk and mark without `--battle-links`, which
  only `tools/preview/deploy.sh` (a preview with worldMap) and CI's world-map copy pass.

`open.ts` loads the module with `import()` behind `BATTLE_STAGE` (`__NINES_WORLD_MAP__`, defined by
`vite.config.ts` from the flag), only for a fight the turn layer plays (`turnRulesOf` not null), and passes the
NPC's id, the player's name, XP and outfit. With the flag off the bundler drops the import; `tools/check-dist.mjs`
refuses `StageBattle`, the scene's `nbs-` classes, the sound setting's key and the figures (by hash and inlined)
in such a build.

## Dependencies

Pinned exactly, each version published at least two weeks before it was added (checked with
`npm view <pkg> time`), the lockfile resolved with `npm install --before=<date>`.

| Package | Version | Where | Why |
| ------- | ------- | ----- | --- |
| phaser | 3.90.0 | runtime | the engine the brief names; the last Phaser 3 release |
| yaml | 2.9.1 | runtime + build | content at build time; the player's pipeline file at runtime; no dependencies |
| typescript | 5.9.3 | dev | stable; 6.x changes defaults and 7.x is the new native compiler, neither buys us anything yet |
| vite | 7.3.8 | dev | build; Node 20.19+ |
| vitest | 4.1.12 | dev | tests; 5.x needs Node 22, and the agents' host runs Node 20 |
| ajv | 8.20.0 | dev | JSON Schema validation, build time only (it generates code, so it never ships) |
| @types/node | 22.20.5 | dev | types for tools and tests |
| @xterm/xterm | 6.0.0 | runtime | the terminal's output renderer (MIT); no addons; published 22 Dec 2025, the current release |
| @capacitor/android | 8.6.0 | Android app only (in `dependencies` so its MIT notice ships in THIRD-PARTY-LICENSES.txt) | the native WebView shell that serves `dist/` inside the app; published 28 Oct 2026, the version Bazibo runs on the same toolchain |
| @capacitor/ios | 8.6.0 | iOS app only (in `dependencies` like the Android shell) | the native WKWebView shell for the iOS app (#98, docs/how-to/ios.md); the same version as Android and Bazibo's iOS app; published 28 Oct 2026 |
| @capacitor/keyboard | 8.0.6 | iOS app only (`android.includePlugins` in capacitor.config.ts keeps it out of the Android app) | shrinks the WebView above the iPhone's soft keyboard (`resize: 'native'`, what Chrome's resizes-content does on Android) and hides the form bar above it, so the terminal's input line and key strip sit right above the keys (MIT, Ionic; published 2 Oct 2026; the game calls it only through the bridge, `src/game/native.ts`, never bundled) |
| @capacitor/cli, @capacitor/core | 8.6.0 | dev | `npx cap sync android` and `npx cap sync ios`; core is what the CLI requires, the web code never imports it (Capacitor injects its bridge) |
| qrcode-generator | 2.0.4 | runtime | draws the QR codes of Transfer progress (MIT, Kazuhiko Arase; no dependencies); its npm package has no licence file, so the text is in `tools/licenses/` for the notices; published 7 Aug 2025; Bazibo uses the same library |
| jsqr | 1.4.0 | runtime, loaded only when the player scans or reads a picture | reads QR codes from camera frames and pictures where the browser has no BarcodeDetector (Apache-2.0, Cosmo Wolfe; no dependencies); the current release (2021); Bazibo uses it |
| cordova-plugin-purchase | 13.20.0 | the Android and iOS apps only (its JavaScript is put in by the native shell; in `dependencies` so `cap sync` installs it and its MIT notice ships) | Google Play Billing and, in the iOS app, StoreKit (#98) for the supporter unlock, no receipt server (MIT, Jean-Christophe Hoelt; Billing Library 9.0.0); published 27 Oct 2026; Bazibo ships it on the same toolchain; its npm package has no licence file, so the text is in `tools/licenses/` |
| fflate | 0.8.3 | runtime, loaded only without CompressionStream | the deflate fallback for Transfer progress (MIT; no dependencies); published 16 May 2026 |
| playwright (Python) | 1.65.1 | e2e only (CI and by hand), never shipped or in package.json | the browser smoke tests in `tests/e2e/`, hash-pinned in `tests/e2e/requirements.txt` |
| Pillow (Python) | 11.0.0 | by hand only (`uv run --with`), never shipped, not in package.json | encodes the website's screenshots as WebP in `tools/site/shots.py` |
| wrangler | 4.162.0 | CI only (`cloudflare` job, through `cloudflare/wrangler-action` and `npx`) | deploys `dist-site/` to Cloudflare Pages |
| @anthropic-ai/sdk | 1.14.0 | the mentor-hint Worker only (`worker/hints/package.json`), never in the game | the official SDK for the one Claude API call (MIT; published 24 Nov 2026); its three small dependencies come with it |
| wrangler | 3.114.17 | by hand only (`npx`, `worker/hints/deploy.sh`, `tools/preview/deploy.sh`), never in package.json | deploys the Worker and the previews; the last Wrangler 3, because Wrangler 4 needs Node 22.12 and the agents' host runs Node 20 (on Node 22.12+ the scripts take 4.162.0) |

## Testing and CI

- Vitest, in Node: the condition language, the parser, every command, the CI validator, saves,
  i18n, progress facts, the content validator (including that it rejects broken content), the
  guards, the three MVP quests played end to end on the real content files, the battle engine
  (every question type, meters in bounds, retry, hints, seeded cards, triggers) and every
  battle in content played perfectly, all wrong and at random.
- `.github/workflows/ci.yml` on every pull request and every push to `main`: `npm ci`, content
  validation, `npm test`, `npm run build`, `npm run check:dist`, the browser smoke tests; in a
  separate `android` job, the debug APK and the unsigned release AAB with a badging check,
  uploaded as workflow artifacts. Actions pinned to commit SHAs, read-only token, no secrets.
- `tests/e2e/smoke.py` (Python Playwright, no npm dependency): serves `dist/` under a sub-path.
  Desktop: loads the game once, waits for the service worker, goes offline and reloads, then
  (all offline) walks the player to Ravi's laptop and the two server-room racks with the
  keyboard (paths from the Tiled maps) and plays all three MVP quests by typing real commands,
  the editor and a database-deleting mistake included; buys the Raspberry Pi at the counter inside the Homelab Store
  with the quest money between the second and third quest, sees its €10 on the third reward,
  checks from the canvas pixels that exactly the three quests' own stones are lit on the Career
  Trail (right row, right place), then plays the sample cameo. Touch: on an emulated
  Pixel 7 in portrait it taps to walk to Ravi's laptop (the terminal opens), checks the input
  line and quick strip above a soft keyboard (both kinds, above), walks with the D-pad, uses a
  rack with the use button, and cycles the controls setting with the menu, D-pad, use and back
  buttons; in landscape it taps its way into the server room; on a 360x640 phone and a tablet it
  checks the layout. Every layout check: the controls show, every target is at least 48 CSS px,
  nothing covers the view, the page does not scroll. It fails on any request outside the origin,
  any failed request and any page error. CI runs it after `check:dist`; locally it runs under the
  memory cap in AGENTS.md, one browser at a time (`--only desktop|touch` runs one half).
- `tests/e2e/battle_smoke.py` (Python Playwright as well): serves `dist/` itself and plays the
  rate-limiter interview to a win, the Friday talk to a loss and a winning retry, the pager going
  off on a map entry, and the Dutch screen left half-way and opened again, by real key presses,
  clicks and a drag. It fails on any request that leaves the origin and on any page error. CI
  runs it after the terminal smoke test, then again with `PHONE=portrait` and `PHONE=landscape`
  on an emulated Pixel 7: the war room fits the screen, transcript, cards and both meters are on
  it, every button is at least 48 CSS px, and in portrait the hints open from the header count.
- `tests/e2e/doors_smoke.py` (Python Playwright, the same helpers): from a save with the road
  to Medior City open, reads the Office's name plate in Junior Village (the dialogue box opens),
  walks into every building door of the village (every door object on a door tile, both halves
  of a double door) and back out, checking that it lands inside at the entrance and comes out in
  front of the same door, reads rack JV-A1's label in the server room, then does the same in
  Medior City (the Byte Bakery's plate); on an emulated Pixel 7 in Dutch it checks the round A and
  B buttons (and their screen-reader labels) and reads a sign with A. Screenshots: a street with
  name plates per town, two interiors, the signs read. CI runs it after the Medior smoke test.
- `tests/e2e/cards_smoke.py` (Python Playwright): with `nines.debug = 1` the page has
  `ninesPreviewRound` (src/main.ts, `previewRound` in src/game/battle/open.ts: one round on its
  own, nothing recorded); it opens every round of every battle, extra rounds included, and
  measures every card and order step for sideways overflow, clipped or ellipsised text, cards that
  cannot be scrolled into full view, text under 12 px and contrast under 4.5:1, on a desktop
  (EN, NL), a Pixel 7 in portrait (EN, NL) and landscape (NL) and a 360 x 640 phone (NL). CI runs
  it after the battle smoke tests.
- `tests/e2e/insets_smoke.py` (Python Playwright; Mark's Samsung S23, 30 Nov 2026: Send under the
  back button): an S23-sized phone (360 x 780, DPR 3) in portrait and landscape, with no system
  bar, a gesture bar and the 3-button navigation given as Capacitor's `--safe-area-inset-*`
  variables; on the world, a battle round, a terminal, Transfer progress, the licences page, the
  shop and the wardrobe (opened with `ninesOpen`, debug only) it fails when an on-screen button
  intersects A or B while they show, reaches into the insets or is covered at its centre, or
  when the canvas reaches under the controls. CI runs it after the cards smoke test.
- `tests/e2e/rotate_smoke.py` (Python Playwright, insets_smoke.py's helpers; Mark's S23, 1 Dec 2026:
  "back to portrait leaves the terminal open"): the S23-sized phone with the 3-button navigation
  (moving with the phone) turns portrait, landscape, portrait, landscape, portrait with each overlay
  open: a terminal with work on it, the kept terminal's welcome back, vim, nano and the built-in
  editor, a certificate exam with its clock, a battle, the shop, the wardrobe, the badges, Transfer
  progress and the licences. After every turn the page is not zoomed and exactly the screen's size,
  the overlay's close control shows inside the screen minus the bars and is not covered, and every
  button passes insets_smoke.py's checks. Then each closes the normal way (✕ and Leave, the back
  button, Esc and `:q!`, ^X, Cancel, B, Close), and a terminal or battle closing has written the
  save (it is removed first) and kept the machine. Built before the fix it fails on the zoom. Since
  2 Dec 2026 it also fails on any key within 56 px of a screen corner (Android, Corners), the plain
  world included. CI runs it after the insets smoke test.
- `tests/e2e/editor_smoke.py` (Python Playwright, the helpers of the two scripts above; Mark's S23,
  2 Dec 2026: "vim openen brak ook alles"): vim, nano and the built-in editor on the S23-sized phone
  with an emulated Android keyboard that composes words (CDP `Input.imeSetComposition`, a space
  commits) and the page shrunk to 400 px (200 in landscape) while the keyboard is up. In vim, `i`
  must switch modes while still composed, words appear letter by letter, Esc from the strip, `:w`,
  turns with the keyboard up and down, `ggdd`, `:wq`, then `cat` shows the file; nano saves with ^X,
  Y, Enter; the built-in editor with Save. After every step: no zoom, the editor's keys on screen and
  out of the corners, the rows drawn again for the new height, focus in the editor; no page or
  console error, no request off the origin. Built before the fix it fails at the first `i`. CI runs
  it after the rotate smoke test.
- `tests/e2e/medior_smoke.py` (Python Playwright, the helpers of the two scripts above): serves
  `dist/` under `/nines/` and, in one page, walks into the shut gate (the save stays in Junior
  Village), wins the gate interview, walks through the gate into Medior City, talks to Petra,
  finds her career screen from the canvas pixels, pages to Systems Engineer with the arrow keys,
  chooses it and confirms (the save has the path), walks into The Stack and plays Wim's "One disk
  left" in the terminal. It fails on any request outside the origin and on any page error. CI
  runs it after the battle smoke tests.
- `tests/e2e/drip_smoke.py` (Python Playwright, the same helpers): from a save in Medior City with
  the gate won, buys the Bitterbal Conf hoodie at the swag shop (clicks › on the canvas), opens the
  wardrobe at the mirror, steps the hair and the top rows (the save's outfit says so), checks the
  hoodie's plum on the player in the world, rides Ctrl+Cab to Junior Village (the €5 fare, the
  arrival at the stand), walks into Café Localhost, opens the meme board and talks to Cora. It fails
  on any request outside the origin and on any page error. CI runs it after the Medior smoke test.
- `tests/e2e/transfer_smoke.py` (Python Playwright, one browser with Chromium's fake camera and a
  fresh context per device): exports a `.nines` file on a played device and imports it on a fresh
  one (same progress, the early-player marker still false); refuses a file with one character
  changed (the save unchanged); feeds the sender's QR codes, in reverse order, to the receiver as
  fake camera frames (Y4M, as Bazibo's coop test does), which imports with a warning and keeps its
  old save as `nines.save.before-import.1`, and checks that the camera is off afterwards; reads the
  same codes as pictures (the route without a camera); pastes a copied code and cancels. It fails on any
  request outside the origin and on any page error. CI runs it after the Medior smoke test.
- `tests/e2e/badges_smoke.py` (Python Playwright, the same helpers): on a desktop window in English
  and an emulated Pixel 7 in Dutch, from a save at the library: reads the Shell Scout study to its
  last page (the save has it studied), wins Willemijn's exam in the battle overlay (the save has the
  badge, €150 and 30 XP), opens the menu's Badges screen (one badge, six silhouettes), a
  bookcase and the magazine table; screenshots of each. CI runs it after the drip smoke test.
- `tests/e2e/paygate_smoke.py` (Python Playwright, the same helpers): makes a throwaway Ed25519 key
  (`tools/unlock/test-codes.mjs`), builds the game with `NINES_PAYGATE=on` and that key into
  `test-results/dist-paygate` (never `dist/`, which deploys), and plays: a player who started after
  the gate asks Ctrl+Cab for Medior City and gets the gate screen (price, early players, the code
  field, no Buy button on the web); walks into the gate (the screen again); a tampered code, a code
  signed for Bazibo's domain and a non-code are refused and the save stays without an unlock; a
  valid code unlocks (the save has it and is still not an early player) and the walk goes on into
  Medior City; an early player walks through without the screen; the `#unlock=` link unlocks at
  start and leaves the address bar. It fails on any request outside the origin and on any page
  error. CI runs it after the transfer smoke test. The default build's smoke tests above are the
  proof that the switched-off gate changes nothing.
