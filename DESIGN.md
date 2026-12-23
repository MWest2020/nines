# Nines design

The Designer's part of the brief: tileset, palette, sizes and mock-ups of the screens.

**The look.** A generic early-2000s handheld top-down pixel style: a small fixed view, 16 px
tiles, chunky outlines, a limited palette, a modern little town where engineers live. Our
world is about servers, laptops and coffee, not adventure, and its UI is our own.

**What we never do.** No Nintendo or Pokémon IP and nothing that could be mistaken for it: no
creature collecting or battling, no "trainer" or "gym" framing, no badges handed out by town
leaders or for beating a town's boss (badges earned at a study desk's exam are Mark's call of 30 Nov
2026: AGENTS.md rule 1), no pocket-monster-style encyclopedia, no white rounded dialogue box with a coloured
double border, no right-hand pop-up menu with a black triangle cursor, no copy of any console's
button shapes, colours or layout (the touch controls' round A and B are the generic gamepad
convention in our own palette and pixel font: Mark, 28 Nov 2026), no sound effects that imitate
theirs. Progress is a career: XP per skill branch, money, homelab
gear, a Career Trail, karma, and one of six career paths. The trail is our own idea of a skill map; roadmap.sh inspired the concept
of nodes lighting up, and we copy none of its content, layout or branding.

Battles (below) are engineering conversations presented as turn-based fights since 28 Nov 2026
(Mark): a product manager, an incident, an interviewer or a stakeholder across the war-room
table, never a creature. This section's rules apply to them in full: our own opening lines,
layout, meters and words, and the content validator refuses that franchise's battle language.

## Tileset (CC0)

All from Kenney (kenney.nl), all CC0 1.0. Nothing is downloaded into the repository in phase
1; the MVP build downloads the packs, keeps each pack's `License.txt`, and adds a row per file
to ASSETS.md.

| Pack | URL | Tile size | Use |
| ---- | --- | --------- | --- |
| RPG Urban Pack | https://kenney.nl/assets/rpg-urban-pack | 16 x 16 | the main outdoor set: modern streets, houses, offices, fences, cars, street furniture. Junior Village is a small modern town, which suits a game about engineers better than a fantasy village. |
| Tiny Town | https://kenney.nl/assets/tiny-town | 16 x 16 | grass, trees, paths and village details to soften the urban set |
| Roguelike Indoors | https://kenney.nl/assets/roguelike-indoors | 16 x 16 (verify on download) | interiors: floors, walls, desks and furniture for the server room and the shop |
| Pixel UI Pack | https://kenney.nl/assets/pixel-ui-pack | 9-slice panels | only as raw material for our own panels, recoloured to the palette |
| Kenney Fonts | https://kenney.nl/assets/kenney-fonts | bitmap/pixel fonts | not used: the in-canvas font is our own (below) |

Checked on 26 Nov 2026: each page lists "Creative Commons CC0"; the RPG Urban Pack and Tiny
Town pages list 16 x 16 tiles. Roguelike Modern City (https://kenney.nl/assets/roguelike-modern-city)
is the fallback if the Urban Pack misses something.

**What we draw ourselves** (own work, released CC0, listed in ASSETS.md as own work): the
player and NPC walk cycles (Kenney's character sprites have no four-direction walk cycles), the
server racks, blinking LEDs, laptops and the Raspberry Pi, the Career Trail markers, the
dialogue and terminal frames, and the placeholder NPC that is tinted per `npc.yaml`.

The in-canvas font is our own proportional pixel font, drawn in code (`src/game/ui/font.ts`):
capitals and digits 7 px tall, lower case with a 5 px x-height and 2 px descenders, 10 px line
height, with €, é, ë, ï, ö and the other accents the Dutch text needs.

The terminal uses the device's monospace font (`ui-monospace, monospace`): crisp at any size,
nothing to download or license.

## Sizes

| Thing | Size |
| ----- | ---- |
| Logical view | 240 x 160 px (15 x 10 tiles) under a 12 px HUD band (canvas 240 x 172), scaled by a whole number from 2 up where that keeps 80% of the room, else by the exact fit; `pixelArt: true` |
| Tile | 16 x 16 |
| Character frame | 16 x 16 (cameos may use 32 x 32) |
| Character sheet | 3 columns (step, stand, step) x 4 rows (down, left, right, up): 48 x 64 px, or 96 x 128 px with 32 px frames. The validator enforces this. |
| Walk | 4 frames per tile step at 8 fps (step, stand, step, stand); one tile per 250 ms |
| Map | Junior Village 40 x 37 tiles (40 x 30 until the library's lane, 29 Nov 2026); Medior City 44 x 34; Senior Metropolis 52 x 40; The Stack 20 x 12; Data centre MX 20 x 14; every other interior 15 x 10 (one screen): the server room, the village office, the Homelab Store, the Career Office, Grachtgarant's lobby, the Byte Bakery, Café Localhost, the library, Stuiverstroom, Rackwerf, the Uilenwacht SOC, Kernel Koffie, Conflict Marker, the Exit 0 Arcade |
| Canvas text | 8 px pixel font, 10 px line height |
| Touch targets | at least 48 x 48 CSS px for every DOM control (the touch controls, the terminal and battle overlays); D-pad 144 x 144 (48 px arms), use 64, back 56, menu and Career Trail 48. Buttons drawn on the canvas (the menu, shop and trail) scale with the view and are smaller on a phone: the D-pad moves their focus and the use button presses them |
| Dialogue box | 232 x 48 px at the bottom of the view, 4 px margin, 3 lines of text; paper `#f8f0d8` on ink `#101820` (contrast about 16:1), the name in gold (about 13:1) |
| Name plate | 16 px high, as wide as its longest label (English or Dutch) plus 3 px each side, in whole tiles; the pixel font in paper on the building's colour |
| Rack label | the rack's row and number (A3) in ink on a paper plate, 9 px high, on the rack's top tile |

## Palette

32 colours (26 until drip added six skin tones, 28 Nov 2026). Every channel is a multiple of 8, so
the palette fits 15-bit colour like the handhelds of the era. Own art uses only these; Kenney tiles keep their colours unless they
clash, in which case the MVP build remaps them once and records "recoloured" in ASSETS.md.

| Group | Colours |
| ----- | ------- |
| Ink and paper | `#101820` ink · `#283840` shadow · `#485860` slate · `#788890` grey · `#b0b8b8` mist · `#f8f0d8` paper |
| Nature | `#183020` deep green · `#306838` forest · `#58a058` grass · `#88c070` leaf · `#604830` bark · `#987048` wood · `#d0a868` sand |
| Water and sky | `#183048` night · `#2860a0` water · `#4880c8` sky · `#88b8e8` ice |
| Warm | `#882828` brick · `#c86848` clay · `#e89858` orange · `#f8d070` gold |
| Accent | `#683878` plum (tech debt, the PHP side-route) · `#a868a8` lilac |
| Skin (drip) | `#f8d8c0` porcelain · `#e0b098` its shade · `#c08050` tan · `#985838` its shade · `#684030` deep · `#402820` its shade; with orange/clay, sand/wood and wood/bark above they make six skin tones |
| Terminal | `#081008` screen · `#88e090` phosphor · errors in `#e89858`, prompts in `#88b8e8`, paths in `#f8d070` |

Meaning is never colour alone: done/open/locked nodes also differ in shape, and errors in the
terminal keep the tool's own wording.

## Screens

The mock-ups are text; proportions are approximate.

### World and dialogue box

The dialogue box is a dark ink panel with paper text, a name tab on its top edge and a small
blinking caret when there is more. Text types out; a tap or Enter shows it all, the next tap
advances. Our own shape: square corners, a 1 px gold rule under the name tab.

```
┌────────────────────────────────────────────┐
│ €350                              ☰    ◎   │  money · menu · Career Trail
│  ♣♣   ┌────┐ ┌────┐      ♣♣                │
│ ♣♣♣♣  │▤ ▤ │ │▤ ▤ │  ··  ♣♣♣♣              │
│       └─▯──┘ └─▯──┘  ··········            │
│  ···········☺··········  ☻ Femke           │
│ ┌─ Femke ─┐────────────────────────────┐   │
│ │ Checkouts are failing on web-01 and  │   │
│ │ the logs say: no space left.       ▸ │   │
│ └──────────────────────────────────────┘   │
└────────────────────────────────────────────┘
```

### Terminal overlay (desktop)

Opens over the dimmed world when the player uses a rack, a laptop or a quest terminal. Output
on the left in xterm.js; objectives and the latest hint in a side panel; quick commands below.

```
┌─ web-01 ─────────────────────────────────────────────────────┬──────────────────────┐
│ web-01. Checkouts fail with 'no space left on device'.       │ Objectives        1/3│
│ Free up /var, keep the database and the web server alive.    │ ○ /var below 80%     │
│                                                              │ ● database is there  │
│ dev@web-01:~$ df -h                                          │ ● nginx is running   │
│ Filesystem       Size  Used Avail Use% Mounted on            │                      │
│ /dev/sda1         20G  6.1G   14G  31% /                     │ Hint                 │
│ /dev/sdb1         10G  9.5G  525M  95% /var                  │ du -sh /var/* shows  │
│ dev@web-01:~$ du -sh /var/*                                  │ which folder is big. │
│ 50M     /var/cache                                           │                      │
│ 8.4G    /var/log                                             │                      │
├──────────────────────────────────────────────────────────────┤                      │
│ dev@web-01:~$ cd /var/log/nginx▏                             │                      │
├──────────────────────────────────────────────────────────────┴──────────────────────┤
│ [ls -lh] [cd ..] [df -h] [du -sh *] [cat] [tail] [grep] [|] [Tab] [↑] [↓]   [exit]  │
└─────────────────────────────────────────────────────────────────────────────────────┘
```

### Terminal on a phone, with the soft keyboard

Portrait. The overlay is a column that shrinks when the keyboard opens: header, output, input
line, quick-command strip, keyboard. Objectives collapse into a count in the header; tapping it
opens them over the output. The quick-command strip scrolls sideways and also carries the keys a
phone keyboard hides: Tab, ↑, ↓, `|`, `/`, `-`, `~`, `*`.

```
┌──────────────────────────────┐
│ web-01      ◉ 1/3       ✕    │  host · objectives · close
├──────────────────────────────┤
│ /dev/sdb1  10G 9.5G 95% /var │
│ dev@web-01:~$ du -sh /var/*  │
│ 50M   /var/cache             │
│ 8.4G  /var/log               │
│ Hint: du -sh /var/* shows… │  hint line, dismissable
├──────────────────────────────┤
│ $ cd /var/log/ng▏        [⏎] │  our own <input>: no autocorrect, no capitals
├──────────────────────────────┤
│ Tab  ↑  ↓  |  /  -  ~  *  ls │  quick keys, sideways scroll
├──────────────────────────────┤
│  q  w  e  r  t  y  u  i  o  p│
│   a  s  d  f  g  h  j  k  l  │  Android soft keyboard
│  ⇧  z  x  c  v  b  n  m  ⌫   │
│ ?123  /     space     .   ⏎  │
└──────────────────────────────┘
```

### Terminal on a phone, landscape (release flag mobileTerminal)

Mark, 11 Dec 2026: "scrolling a terminal screen is kinda difficult. I think the letters could be a bit
smaller [...] Only accept landscape or something?" Behind the release flag `mobileTerminal` (off until
Mark's "Mag door. met die aanpassingen", 11 Dec 2026: on), on a phone only (a finger, the screen's short side under 500 CSS px); tablets
and desktops keep the layouts above.

Held upright, the terminal waits behind a calm card: a phone outline that tips onto its side (still,
already on its side, with reduced motion), "Rotate your phone" in gold, one line of paper text, and two
48 px buttons: Close the terminal, Stay upright. It asks once per device, whatever the answer; the
menu's "Rotate tip: Ask" shows it once more. Walking the map in portrait stays as it is.

The strip on a phone: Tab, ↑, ↓, `|`, `/`, `~`, then the quick commands (no `^C`, `Esc`, `-` or `*`). A tap
on a quick command fills the input and leaves the keyboard down; a double tap sends it. A tap on the output
puts the keyboard and the objectives panel away.

Sideways, the whole screen is the terminal: the objectives are a count in the header, A− and A+ beside
it, letters sized to about 80 columns (10 to 14 px; a pinch or A−/A+ choose 8 to 20 and the phone keeps
it), and a round ↓ over the output's bottom right while the player has scrolled back. With the keyboard
up, the header folds away and the input line and the strip share one row:

```
┌──────────────────────────────────────────────────────────────┐
│ /dev/sdb1   10G  9.5G  525M  95% /var                        │
│ dev@web-01:~$ du -sh /var/*                                  │
│ 8.4G    /var/log                                         (↓) │
├──────────────────────────────┬───────────────────────────────┤
│ dev@web-01:~$ cd /var/lo▏    │ Tab  ↑  ↓  |  /  ~  df -h  du │
├──────────────────────────────┴───────────────────────────────┤
│                    soft keyboard                             │
└──────────────────────────────────────────────────────────────┘
```

### Leaving a terminal half-way

Mark, 30 Nov 2026 (#58): "progress in terminal work should not be reset on accidental exit /
cancel. A pop-up or statefulness would be better." Both. A machine keeps its state per quest:
files, history, installed packages, the directory, variables and an open editor with its unsaved
text, until the quest is completed on it or the player picks Start over. ✕ and the back button
ask "Leave? Your work is kept." (Leave, Stay) when there is work on the machine; typing `exit`
leaves at once, work kept as well. Opening the machine again redraws the screen as it was and
says "Welcome back. web-01 is as you left it." with Carry on and Start over. A content update that
changes the scenario starts the machine fresh instead (ARCHITECTURE.md, Saves).

### Built-in editor

`edit <file>` opens it over the terminal. A line-number gutter marks lines that contain a tab
with `⇥`, and the status line says so, because tabs are what break YAML. The Tab key inserts two
spaces. Save (Ctrl+S) writes the file and re-checks the objectives; Cancel discards.

```
┌─ Editing /home/dev/shop/.nines-ci.yml ─────────────── [Cancel] [Save] ┐
│  1  stages:                                                           │
│  2    - build                                                         │
│  3    - test                                                          │
│ ...                                                                   │
│ 12    stage: tset                                                     │
│ 13    needs: [build]                                                  │
│ 14    script:                                                         │
│ 15⇥ 	- npm test                                                      │
├───────────────────────────────────────────────────────────────────────┤
│ Ln 15, Col 1 · line 15 contains a tab · Tab inserts 2 spaces          │
└───────────────────────────────────────────────────────────────────────┘
```

### RHEL-like machines

Mark, 30 Nov 2026 (issue #58): "If we can mock the terminal really well, that's ok, but I would at
least want a sudo dnf install vim to be possible." A scenario with `distro: rhel` is an
enterprise-Linux-like machine, generically named **Nines Enterprise Linux 9.4** (never a vendor's
name or logo; `ID_LIKE="rhel centos fedora"` in os-release says what family it is, as every such
distro does). It has `dnf` and `yum` (the same tool) and `rpm`, no apt or apk; sudo belongs to the
`wheel` group; a minimal install has `vi` (vim-minimal) but not `vim`. `sudo dnf install vim` works
as on the real thing: dnf finds vim-enhanced, which provides vim, lists the transaction with its
dependencies and asks "Is this ok [y/N]" (Enter is no, as in dnf; `-y` does not ask). Also: remove
(with its unused dependencies), search, info, list installed, provides, repolist, check-update,
makecache; `rpm -qa`, `-q`, `-qi`, `-ql`, `-qf`. A package that would come from an extra repository
on a real machine (htop, ncdu) is "No match for argument" here. The catalogue is the same
`content/packages.yaml`, with a `rhel` build per package (its name there, its version, its
repository, and what it `provides`). What such a machine needs for its exam (SELinux, firewalld, users and
ACLs, LVM, nmcli, cron, tar) is listed under Certificates: hands-on exams.

### Your own shell

Mark, 30 Nov 2026: "advantages of an actual shell like zsh or bash is that a user could configure it
as well." Every terminal reads the player's `~/.bashrc` before its first prompt (or `~/.zshrc` in
zsh): aliases (`alias ll='ls -l'`, `unalias`, `type ll`), exported variables, the prompt (`PS1` with
bash's escapes `\u \h \w \W \$ \t \A ...`, `PROMPT` with zsh's `%n %m %~ %1~ %# ...`; colour codes
are dropped, the terminal keeps its own colours) and simple functions (`mkcd() { mkdir -p "$1"; cd
"$1"; }`, on one line or several, with `$1`, `$@`, `$#`). `source ~/.bashrc` (or `.`) reads it again
after a change. Lines a real rc file has that change nothing here (`setopt`, `shopt`, `bindkey`,
`autoload -Uz compinit`) are accepted quietly; blocks this terminal does not run (`if`, `for`,
`while`, `case`) are skipped with one line that says so; `[ -f ~/.bash_aliases ] && . ~/.bash_aliases`
works. **zsh** is a package: install it (`sudo apt install zsh`, `sudo dnf install zsh`, `apk add
zsh`), type `zsh` to start it over bash (exit goes back), or `chsh -s /bin/zsh` to make it the login
shell of the next terminal.

**It follows you.** The save keeps the player's dotfiles (`.bashrc`, `.zshrc`, `.bash_aliases`,
`.profile`, `.vimrc`, `.nanorc`; the save's `dotfiles`, format 10) and the login shell chsh chose (the
save's `shell`). Saving one in the editor, or writing it with `>` or `>>`, keeps it at once; every
terminal writes them into its home before the shell starts, so the configuration is there on every
machine. A scenario that brings its own dotfile (a broken `.bashrc` to fix) keeps that one, and it
stays the scenario's. zsh as login shell starts only where the machine has zsh; elsewhere bash starts
and one line says why. As a terminal opens, the rc file only configures the shell: aliases, exports
and assignments, the prompt, functions (defined, not run), `source`, `test`, `echo` and the quiet
options. A line that would change the machine (a file written, a package installed, a function run)
is skipped with a line that says so, so no objective is met or broken before the player types
anything; `source ~/.bashrc` runs all of it. Functions and sourced files run at most 2000 commands
per typed line, so `f() { f; f; f; }` stops instead of hanging the terminal.

**A real VM?** Mark's question was whether we need "an actual alpine of sorts". Not now: the mock
covers what the exams ask, stays deterministic and checkable by end state, and runs offline on a
phone. A real Linux in the browser (v86, a WebAssembly x86 emulator booting a small Alpine image)
remains an option for a free-play sandbox later; it would cost a large download, its state would be
hard to check against objectives, and its image's licences would need recording (ASSETS.md).

### Career Trail (roadmap screen)

A map, not a flowchart: the three towns sit on a road from left to right, and each branch is a
side path with milestone stones. A done stone is gold and filled, an open one is an outline, a
locked one is grey with a padlock notch. Selecting a stone shows its name, branch and the quest
that lights it. The MVP shows Junior Village's paths with its three done nodes. A town shows at
most six rows of at most five stones; a branch may share another branch's row (Cloud branch,
below: "CI/CD · Git", "Linux · Security").

```
┌─ Career Trail ──────────────────────────────────────── Junior · 3/10 ─┐
│                                                                       │
│         Linux  ◆──◇──◇                    Containers ▪──▪             │
│               ╱                                     ╱                 │
│   ┌─────────┐╱   CI/CD ◆          ┌─────────┐      ╱     ┌─────────┐  │
│   │ JUNIOR  ├──────────────────── │ MEDIOR  ├─────────── │ SENIOR  │  │
│   │ VILLAGE │╲   Git ◇            │  CITY   │╲           │ METRO   │  │
│   └─────────┘ ╲                   └─────────┘ ╲          └─────────┘  │
│        Incident ◆                     DNS ▪    IaC ▪                  │
│                                                                       │
├───────────────────────────────────────────────────────────────────────┤
│ ◆ done   ◇ open   ▪ locked        ▸ Disks fill up · Linux · Junior    │
│                                     lit by: Disk full (done)          │
└───────────────────────────────────────────────────────────────────────┘
```

### Homelab Store

A counter in the village. One item per page: the Raspberry Pi and AI credits (AI tokens,
below); later items show as silhouettes with the town that unlocks them. The header shows the
token balance next to the money; the HUD band does too (`€350 AI 3`, tokens in lilac).

```
┌─ Homelab Store ─────────────────────── 3 AI tokens  €350 ─┐
│ ┌────────┐  Raspberry Pi                          €200   │
│ │  ▣▣▣   │  A tiny homelab. Pays €10 after every         │
│ │  ▣▣▣   │  quest; hints come one try sooner.            │
│ └────────┘                                     [ Buy ]   │
│ ┌────────┐  ? ? ?                                        │
│ │   ░░   │  More gear in Medior City.                    │
│ └────────┘                                               │
├──────────────────────────────────────────────── [Close] ─┤
└──────────────────────────────────────────────────────────┘
```

### AI tokens: hints cost something

Mark, 27 Nov 2026: "a hint is AI usage. It gives less XP or less money, or you buy tokens." So
hints come from an AI, and the AI costs tokens and takes a cut of the reward. The engine is in
ARCHITECTURE.md (AI tokens); `src/core/tokens.ts` holds the numbers.

**Rules, as built.**

| Rule | Value |
| ---- | ----- |
| Tokens in a new game (and for a save from before tokens) | 3 |
| A hint costs | 1 token |
| Reward after n hints on a quest | `max(40%, 100% − 20% × n)`: 100, 80, 60, then 40 |
| Scaled | the quest's money and XP, rounded down; never negative |
| Not scaled | homelab income (the Pi's €10) and tech debt |
| A hint paid before | free from then on, also in a terminal opened again |
| Hints on a done quest | free: nothing is at stake any more |
| No tokens | no hint; the card says where to buy some |
| No tokens and less money than the cheapest AI credits | the hint is on the house (no token), but it still lowers the reward: nobody is stuck for good |
| AI credits (shop) | €40 for 3 tokens; bought as often as you like, never "owned" |
| Raspberry Pi | hints unlock one try sooner (its little local model notices sooner that you are stuck); reading one still costs a token |

Why these numbers: a Junior quest pays €125 to €300 and 20 to 40 XP, so one hint costs about a
€13 token plus €25 to €60 and some XP. Noticeable, never ruinous; three hints still pay 40%, so a
stuck player always finishes with something. The starting 3 tokens let a new player try the
AI before learning what it costs. From the third hint on a quest the reward stays at the
floor, so later hints cost only the token: a quest that has beaten you three times should
still end. Battles work the same way: a battle is a quest, its hints are
paid in the war room, and the win pays the scaled reward.

**Never before the price.** A hint that has unlocked shows as a card, not as text:

```
│ Hint                             │
│ ┃ The AI thinks it knows what    │
│ ┃ is wrong.                      │
│ ┃ Ask the AI? -1 token, -20% XP  │
│ ┃ and money on this quest        │
│ ┃ (3 left).                      │
│ ┃ [ Ask the AI ]                 │
```

At the floor the line says the quest already pays its minimum; without tokens: "Out of AI
tokens. The Homelab Store sells credits. Or, radical idea: read the logs." The card has a lilac
rule (the palette's AI colour) and a button at least 48 px tall. The win says what the AI cost,
with the homelab's unscaled income on its own: "Reward: €140 and 20 XP 1 AI hint: 80% of the
full reward. +€10 from your homelab"

**Tone.** Fun, not preachy: the AI is "usually right, always confident, and it keeps a cut of
your reward". We never tell the player that asking is wrong; the price does the talking.

**Mentor hints (behind the release flag `mentorHints`, off; Mark's go of 10 Dec 2026, issue #114).**
A paid hint's text may come from a mentor that reads the terminal and nudges, written live by a small
Claude model through our Worker (docs/plans/claude-hints.md, docs/how-to/mentor-hints-worker.md). The
card, the price and the reward cut stay exactly as above; only the text changes, and on any error,
cap or "no" it is the static hint the player already paid for. While the answer is on its way the
hint reads "…". The first paid hint asks once, in a small window with the AI's lilac rule: what is
sent (the last 40 lines of the terminal) and to whom (Anthropic, the API provider), that secrets are
removed first, the age line ("16 or older, or with a parent's OK"), and two buttons, "Yes, mentor
hints" and "No thanks". The menu has the setting: on, off, ask me. **Naming:** until Anthropic agrees to
be named, the game says "mentor hint" and shows no Claude or Anthropic name, logo or badge in the side
panel, the site, release notes or social posts; the notice and the privacy page name Anthropic only as
the API provider. The attribution line ("hints use Anthropic's Claude") is one config value,
`src/game/hints/attribution.ts`, empty. Web only; the Android app has no internet permission. Battles
keep their static hints.

### Career paths

Mark, 27 Nov 2026: "the player needs money, picks a path to learn, grows. Paths are swe, sre,
devops, platform engineer and systems engineer." Five paths replaced the two tracks (SRE,
Platform) of the first brief; the same day he added a sixth, ethical hacker (Karma, below). They live in `content/roadmap.yaml` (`paths`, each with a title
and a one-line pitch in both languages), and every quest lists the paths it counts towards
(`paths` in quest.yaml; the validator checks they exist).

| Path | Pitch (EN) | Home branches |
| ---- | ---------- | ------------- |
| Software Engineer (`swe`) | You build the product: clean code, sound designs, and features that survive real users. | design, git, cicd |
| Site Reliability Engineer (`sre`) | You keep it up: SLOs, error budgets, on-call, and a quieter pager every month. | incident, observability, linux, kubernetes |
| DevOps Engineer (`devops`) | You get changes to production safely and often: pipelines, releases, and teams that ship together. | cicd, cloud (with IaC), containers, incident |
| Platform Engineer (`platform`) | You build the road other teams drive on: Kubernetes, golden paths, and self-service that just works. | kubernetes, cloud, containers, observability |
| Systems Engineer (`systems`) | You know the machine: Linux, networks, storage and hardware, all the way down to the cables. | linux, networking, incident |
| Ethical Hacker (`ethical`) | You break in with permission: scoped pentests, CTFs, and findings written up so the hole gets fixed, not used. | linux, networking, incident (a `security` branch comes with its Medior content) |

The Dutch pitches are in `content/locales/nl.yaml`.

**The choice at Medior City.** Junior Village is the same for everyone: every quest there is
open, whatever its tags. On arriving in Medior City (after the gate interview) a career coach
asks which path you want, showing the six pitches; the choice is stored in the save (`path`,
`core/game.ts choosePath`, refused before the road to Medior City is open and once made).
What a path unlocks:

- the path's own quest line in Medior City (a mentor NPC and three to five quests tagged with it),
- its own gate interview on the road to Senior Metropolis (the boss for that path; until those
  exist, Noor's ticket-booking interview is everyone's gate: Senior Metropolis, below),
- a path item in the Homelab Store (ideas in docs/content-backlog.md, Career paths),
- its name on the Career Trail and the credits.

Quests of other paths stay playable as side quests: nothing locks a player out for good. The
choice happens in play since Medior City has its map (below); a switch later costs €300 at the
same coach (https://github.com/MWest2020/nines/issues/24, default 2).

**Existing content, tagged.**

| Quest | Kind | Paths |
| ----- | ---- | ----- |
| disk-full, service-down | terminal | sre, systems, devops |
| broken-pipeline | terminal | devops, platform, swe |
| its-always-dns | terminal (cameo) | systems, sre |
| crashloop-config | terminal (Kubernetes) | platform, sre, devops |
| rate-limiter-interview | battle, the Medior gate | swe, sre, platform |
| night-pager | battle (incident) | sre, devops |
| friday-scope | battle (stakeholder) | swe, devops |
| nearby-places, collab-editor-interview | battle (design) | swe |
| ticket-booking-interview | battle (design), Medior: the gate to Senior Metropolis | swe |
| url-shortener | battle (design) | swe, sre |
| bank-pentest | terminal (pentest) | ethical, systems |
| vending-prices | terminal (hustle) | ethical, systems: same skills, other side of the law |
| bakery-hotfix | terminal (contractor variant) | devops, sre, swe |
| repair-cafe | terminal (community service) | all six |
| code-review | battle (stakeholder), Medior | swe |
| error-budget | battle (incident), Medior | sre |
| pipeline-secrets | terminal, Medior | devops |
| golden-path | battle (design), Medior | platform |
| degraded-raid | terminal, Medior | systems |
| webshop-scope | terminal (pentest), Medior | ethical |
| readiness-probe | terminal (Kubernetes, CKAD), Medior | platform, sre, devops |
| insurer-cert | terminal (enterprise job, procedures), Medior | sre, systems, devops |
| parking-garage | terminal (hustle), Medior | ethical, systems |
| public-bucket | terminal (cloud), Junior | devops, platform, sre, ethical |
| gpu-cost-leak | terminal (cloud), Junior | devops, platform, sre |
| tofu-drift | terminal (cloud, IaC with OpenTofu), Medior | devops, platform, sre |
| vpc-review | battle (design, cloud), Medior | systems, platform, devops, ethical |
| dr-budget | battle (stakeholder, cloud), Senior | sre, platform, devops |
| service-selector, oom-killed | terminal (Kubernetes, CKAD), Medior | platform, sre, devops |
| exam-shell-scout, exam-commit-keeper, exam-cluster-cadet, exam-cloud-pathfinder | battle (exam), Junior: the village's certificates | per topic (Certificates and the library, below) |
| exam-manifest-mechanic, exam-cloud-cartographer, exam-threat-spotter | battle (exam), Medior: the city's certificates | per topic |
| cert-off | battle (stakeholder), Junior: the local boss, Cora | sre, devops, systems, platform, swe |
| stuiverstroom-interview, rackwerf-interview | battle (design), Senior: a company's hiring interview | swe, sre; systems, platform, sre |
| login-ratelimit, audit-trail | terminal (nginx; cloud IAM), Senior: Stuiverstroom's assignments | sre, systems, ethical, devops; devops, platform, ethical, sre |
| tenant-firewall, badge-audit | terminal (OpenTofu; a door log), Senior: Rackwerf's assignments | platform, devops, systems; ethical, systems, sre |
| soc-cve, soc-ddos, soc-stuffing | battle (incident), Senior: the SOC shift | sre, ethical, systems |
| dc-tailgate | battle (incident), Senior: data-centre security | ethical, systems, sre |
| mentor-pim, mentor-lieke | battle (stakeholder; design), Senior: training others | all six |

**The sixth slot.** Ethical hacker takes the sixth path. Kubernetes stays a branch every path can
walk, as the default of https://github.com/MWest2020/nines/issues/23 says. If Mark wants a
Kubernetes path after all, it would be a seventh. Cloud (28 Nov 2026, below) is a learning branch
like Kubernetes, not a path.

### Medior City

Mark, 27 Nov 2026: "is city er al? want als die ok is, dan richting google play." The second
town, east of Junior Village along the same road: bigger and busier than the village, built from
the same CC0 Kenney sheets (no new sheets) and our own tiles by `tools/maps/build-maps.mjs`.

**The map** (44 x 34). A three-lane boulevard runs west to east with zebra crossings, parked taxis
and a van. North of it, west to east: the Career Office (Petra stands in front), The Stack
(co-working and colocation), the Grachtgarant tower (a fictional insurer;
Marieke in front) and the Byte Bakery, each with its name plate and a way in (Signs and doors). A back alley behind the buildings, reached through the gap
between The Stack and the tower, is where Mo waits. South: the plaza with a fountain, a café
terrace (Lars), Hugo's whiteboard, Amara by the fountain and Kim on the plaza; the car park with
its pay station; a small park. The road east to Senior Metropolis ends in barriers across the
boulevard: the gate, with Noor in front of it (Senior Metropolis, below).

**The Stack** (20 x 12): desks on wooden boards on the left (Ruben's pipeline, Esra's assessment
laptop, Jesse's Kubernetes jump host, a spare desk for a terminal cameo; since the Cloud branch
also Bram's cloud desk, the billing team's second jump host and the platform team's desk), a colocation room on
raised floor behind a glass wall on the right (Wim's file server, Grachtgarant's portal).

**The gate.** Junior Village's road east ends in two barriers on the road itself. They are doors
with `town: medior`: shut and drawn while the rate-limiter interview is not won, gone the moment
it is. The road back is the city's west edge, which leads to the spot next to the gate.

**Free now, not forever** (Mark, 28 Nov 2026: "dat blijft het niet. vragen bijdrage voor doorontwikkeling"): later parts ask a contribution for further development; the early-player promise below still holds.

**Free first; early players stay free** (Mark, 28 Nov 2026: "oftewel kosteloos eerst"). Nines goes
to Google Play free, with no paywall and no in-app purchases. If a paywall comes later, it sits at
this gate: Junior Village stays free for everyone, the road to Medior City is what a new player
would pay for. Everyone who played before the paywall existed is an **early player** (the save's
`earlyPlayer`, ARCHITECTURE.md, Saves) and passes the gate for free: the paywall checks
`mayPassMediorGate` in `src/core/paywall.ts` and never asks an early player to pay. The marker
lives in the save on the device, so it is only as durable as the save: a reinstall, a new phone
or cleared app data loses it (backup is off). The paywall's pull request decides how to keep that
promise more durably (ARCHITECTURE.md, Saves, lists what it must handle).

**The supporter gate: built, switched off** (Mark, 29 Nov 2026, "klinkt goed" on this proposal):

- Everything stays free until Senior Metropolis is ready.
- Build the paygate now but leave it switched off, so that switching it on later is a single flag.
- The gate sits at the Medior City border. Behind it is everything after Junior Village; the Career
  Trail, the terminal and Junior Village stay free.
- A one-time "supporter unlock" of about €4.99. No subscription, no ads. (Since 3 Dec 2026 €1, an
  introductory price: see Introductory price below.)
- In the app it goes through Google Play Billing; in the browser through Stripe plus an unlock code,
  like Bazibo.
- Every early player (the `earlyPlayer` save marker) passes for free.
- A week before it goes on there is a short in-game and site announcement. Build that as a second
  flag, also off.

What is built (`src/core/paywall.ts`, `src/core/paywall.json`; ARCHITECTURE.md, Saves, The
supporter gate): with `enabled` off, nothing changes for anyone, and every new game is still an
early player. With it on, the barriers at the Medior gate stay drawn for a player who is neither an
early player nor holds an unlock, also after the rate-limiter interview is won (the interview stays
free); walking into them, or asking Fenna for a town behind the gate, opens **the gate screen**: our
own window over the dimmed world, in the transfer screen's style, saying what you get (Medior City,
the six paths, the Kubernetes path and the Cloud branch, every later town with no second payment),
what stays free, the price once with "no subscription, no ads", and that early players pass for
free; then the way in. In the app: Buy and Restore purchase (Google Play's own price). On the
website: a field for the code from the mail (the mail's link unlocks at start), never in the app.
The menu gets a "Supporter unlock" row while the gate is on. The notice (`announce`, with the date
in both languages) is one dialogue at the next start and a line under the site's header; it tells
an early player they stay free.

**Switched on** (Mark, 2 Dec 2026: "nah, ik denk junior town zo leuk mogelijk maken en de full
unlock er gewoon opzetten"): `enabled` is on, without the notice a week before. Junior Village is
free and should be as much fun as it can be; the rest of the world opens with the supporter unlock
(€1 for now on Google Play: Introductory price, below). Everyone with a save from before stays free, also when a new game
starts on a device where they played (ARCHITECTURE.md, Saves). The hidden test route is in test
builds only.

**Introductory price** (Mark, 3 Dec 2026: "ik denk 1 euro is een betere prijs voorlopig. Bij
unlocking vermelden dat het tijdelijk is"): the unlock costs €1 for now. The gate screen's price line
says so, calmly and without a countdown: "Introductory price: €1 for now. Once, no subscription, no
ads." / "Introductieprijs: tijdelijk €1. Eenmalig, geen abonnement, geen advertenties." The price in
it is the store's own (in the app Google Play's localised price), so only the label is fixed: the
`introPrice` flag in `paywall.json` (PLAY_STORE.md, Introductory price).

**The career coach.** Petra introduces the six paths and opens her screen: one path per page,
its title and pitch, "Choose this path", and a confirmation that says the mentor waits in town,
other paths stay open as side quests and a switch costs €300 later. After the choice she names
the mentor and where to find them. Our own screen: the ink panel and gold rule of every Nines
screen, words on buttons, no cursor triangle.

**Each path's mentor and first quest** (open once a path is chosen; anyone may take another
path's quest as a side quest, and the mentor greets their own path differently):

| Path | Mentor, where | First quest | What it teaches |
| ---- | ------------- | ----------- | --------------- |
| swe | Lars, café terrace | Code review (battle, stakeholder) | split a 900-line PR, what to block on, landing order |
| sre | Amara, by the fountain | Error budget (battle, incident) | 43.2 minutes a month at 99.9%, burn rate 14.4, multi-window alerts, an error budget policy |
| devops | Ruben, The Stack | Slow and leaky (terminal) | a secret moved to the CI's store and revoked, a cache keyed on the lockfile |
| platform | Kim, on the plaza | Golden path (battle, design) | namespace, quota and LimitRange, limits, non-root, default-deny, paved road vs mandate |
| systems | Wim, The Stack's colocation room | One disk left (terminal) | /proc/mdstat, SMART, check the backup, name the disk by serial |
| ethical | Esra, The Stack | Webshop staging assessment (terminal) | stay in scope, prove a debug page from config and logs, report don't fix |

**Also in town.** Hugo asks the URL shortener interview at his whiteboard (it moved from Ingrid
at the gate). Jesse's readiness probe is the CKAD start of the Kubernetes path; his OOMKilled
report worker and Kim's Service without endpoints follow it. Bram (The Stack's cloud desk) and
Selin (on the boulevard) carry the Cloud branch, and a learning-branches board stands where the
road from the village comes in (Cloud branch, below). Marieke's
certificate renewal at Grachtgarant is the enterprise job: it needs a clean record (`karma >= 0
&& !probation`) and has procedures a contractor skips. Mo's car-park job is the city's side
hustle, only for players at karma -20 or below.

### Par

A second reason to play a terminal quest you have already solved (docs/explanation/learning-games-
analysis.md, top 10 #2; the idea of counting commands against a target comes from the git-learning
games, our own wording, and we call it par). A scenario may give `par`: the commands a good play types,
which reads a little before it fixes. Every line typed at the prompt counts as one (a list joined with
`&&` too, as in golf, where a clever stroke is still one); opening an editor counts, saving does not;
answering a question (sudo's password, apt's Y) does not.

- **The win card** says it under the reward: "4 commands, par 3." / "4 commando's, par 3.", with "On
  par." or "Under par!" when it is, and "New best." or "Your best: 3." against the best kept so far.
- **The save** keeps the fewest commands per quest (`par`, format 11). A practice run counts too:
  that is where you chase par. A run from the test route shows the count and keeps nothing.
- **Cosmetic only.** Par never costs money, tokens or karma, never pays, and never blocks or opens
  anything. Hints do not change the count.
- **Which quests.** The repair, fix and investigation quests (26 of them); not the hustles (rushing a
  hustle is the wrong lesson) and not the timed certificate exams. `tests/quests/par.test.ts` plays
  a short reference solution for each: par may not be below it, nor more than four above it. Chaining lines with `&&` can still beat par; that is what "Under par!" is for.

### Challenge mode

A third reason to play a terminal quest you have already solved (a concept only; see
docs/explanation/learning-games-analysis.md, top 10 #6; the goals, names and texts are ours). A scenario opts in with `challenge: {goal: challenge.goal}`, a key in the quest's own
locales: one sentence that says what "fixed" means, in NL and EN.

- **Where.** The done banner of a quest with a challenge has a third button, **Challenge** /
  **Uitdaging**, next to Close and Practice again, with a line that says what it is. A practice run of
  that quest's machine (any later visit) has the same button in the terminal's header; it asks first,
  because it wipes the practice machine.
- **What changes.** The same machine, fresh. The objectives panel shows only the goal sentence (one
  line, `0/1`, done when every objective is); no free-text notes on what is still wrong; no hints, so
  no AI either; the scenario's quick commands are hidden (Tab, arrows and exit stay). The motd and the
  files are the machine's, so they stay. Every objective counts in a challenge, so the validator
  refuses a challenge on a quest with procedure objectives. Events still happen and still cost what
  they cost, as on any practice run (a contractor is billed as a contractor).
- **The star.** Winning puts a star in the save (`stars`, format 12) and the win card says "★ A star
  for this challenge." A star never pays, costs or opens anything. The Badges screen has a third tab,
  **Stars** / **Sterren** (badges, certificates, stars, each tab's button leads to the next): every
  quest with a challenge, ★ when won, Open when the quest is done, Not yet when it is not, and under
  the rows the focused one's goal. Stars are not badges: no seal, no case, nobody hands one out; a
  star only says you did a quest again without help.
- **Not kept.** A challenge is never kept between visits: leaving asks "Leave the challenge?" and
  the next visit starts a normal practice run. Par still counts on a challenge's win.
- **Which quests.** Eight to start: Disk full, Service down, It's always DNS, CrashLoopBackOff,
  Nobody home, Not ready, Killed at month end and Broken pipeline; since then The stroopwafel case and Where did my save go? Never a certificate's exam (its clock is the test) or a hustle; the validator
  refuses both. The test route has `Challenge: Disk full` / `Uitdaging: Disk full`.
### The chaos shift

Rackwerf's third assignment (a concept only; see docs/explanation/learning-games-analysis.md,
top 10 #8; the scenario, the tenant, the incidents and every line are ours). Kees asks
you to hold the NOC desk for the evening shift (a terminal by the window in Rackwerf's office,
`noc-01`), with one tenant that matters: Pakketpost's parcel tracking, the Service `track` in the
namespace `parcels`, three replicas.

- **The clock is the command count.** Every command is a minute of the shift (an empty line or a
  saved file is not). The shift is twelve minutes. That keeps it deterministic and testable, and fair
  on a phone: thinking costs nothing, typing does. The side panel shows the minute, the Service's
  endpoints now and the minutes it was up so far.
- **Incidents arrive after their minute** and the pager says so in the terminal (`shift.incidents` in
  the scenario, `src/sim/chaos.ts`): after minute 2 worker-1 stops reporting (NotReady; all three
  pods happen to run there, so their status goes Unknown and the Service loses its endpoints);
  after minute 5 the evening rush OOM-kills the pods (CrashLoopBackOff, Last State OOMKilled, 137;
  the release notes say the cache needs 512Mi); after minute 8 a release train rolls out
  `track:4.2.0-rc1`, which cannot be pulled (ImagePullBackOff; `rollout history` names it).
- **The fixes are the real ones.** Drain the lost node (or delete its pods): the scheduler only
  uses nodes that report. Raise the memory limit in `~/track-k8s/deployment.yaml` and apply it (a
  restart alone keeps crashing; a limit raised before the rush makes that incident harmless). Roll
  the release back with `kubectl rollout undo`, or apply the manifest again (the file is the truth).
  An undo while the limit is still too small brings the OOM kill back, not the service.
- **The score** is how long the Service kept its endpoints: each minute is sampled after the
  player's command, as up (at least one endpoint) and full (all three). The win card says "Shift
  score: track had endpoints 11 of 12 minutes (92%), all 3 for 11." It is not kept in the save.
- **The win**: the twelve minutes are over and track has all three pods ready behind it. Kees's done
  line names the lesson: three pods on one worker is one node away from an outage.
- **Content as data.** A scenario's `shift` names the Service, the minutes and the incidents. An
  incident is a `node_down` (worker-1 or worker-2), or a broken `deployment` with a `status`, an
  optional `last_state` and `logs`, and a way back: `until` (a condition that heals it at the next
  rollout) or `rollout` (a bad revision, which an undo or an apply reverts). The validator checks
  the Service is in the cluster, every incident falls inside the shift, is one kind and can heal.
  The facts `shift_minute`, `shift_up` and `shift_full` are for objectives and hints.
- **Test route:** `Practice run: Chaos shift` / `Oefenrun: Chaosdienst`.

### The tape case

The terminal whodunit (docs/explanation/learning-games-analysis.md, item 16 and the top 10's first
place): a crime solved with text tools only. Concept only; the story, the building, the names and
every line of data are our own.

**The story.** Grachtgarant (Medior City's insurer) exports a week of backups to its tape library's
mail slot every night, for a courier to take to the vault in the morning. Last night set W47 left the
building. Hester, a detective of the Medior City police, works the case from a table in
Grachtgarant's lobby, with copies of the building's logs on a laptop (`case-01`). Facilities blame
the backup administrator whose contract just ended; the files say otherwise.

**The files** (`~/case`): the tape library's log, the door log (date, time, door, direction, badge,
result), the staff list (badge, name, department, role, car), the visitor book, the car park's
number-plate camera, the security desk's camera notes, the coffee machines (paid with a badge) and
this morning's statements. Each answers one question, and none answers all of them: the time comes
from the tape library, who was there from the doors or the car park, the name from the staff list.
The red herrings each fall to one file: the obvious suspect was refused at the front door hours
before, the contractor who wedged the server room door open had left, the guard was at the desk
with a coffee, and a shared car gives two names until the door log or a statement picks one.

**The tools.** grep, awk (a bounded subset, ARCHITECTURE.md, Commands), sort, uniq, cut, head and wc.
The hints show the moves, never the answer: a time window with awk on field 2, counting badges with
`sort | uniq -c`, following one badge with grep.

**The ending.** `accuse <name>` (only on a machine whose scenario has a `case`). It holds when the
name is the culprit and the files that prove it have been read (`proven_when`); anything else is
"not proven", which costs nothing, takes nothing and never says whether the name was right. The
done lines end on the defence, as every security story does (Karma): the tapes are encrypted with
the key kept off tape, the export moves to just before the pickup, and a held-open alarm sends the
guard instead of an acknowledgement.

### The stroopwafel case

Junior Village's whodunit (Mark, 2 Dec 2026: "junior town zo leuk mogelijk maken"): the tape case's
mechanism in a small, friendly story, so a new player meets `accuse` before any gate. Concept only;
the story, the names and the data are our own.

**The story.** A tray of 24 stroopwafels for the Thursday meetup vanished from Café Localhost's
counter. Otto, the village's community officer (a placeholder sprite tinted water blue, at the
café's corner table by the jukebox), has never had a real case; he has copies of the café's logs
on a laptop (`case-00`). Dewi says it was Max; the files say otherwise.

**The files** (`~/case`): the smart scale under the tray (`scale.log`, every change and an EMPTY
line), the guest Wi-Fi (`wifi.log`: time, access point, join or leave, device; `ap-counter` only
reaches the counter), whose each device is (`devices.csv`), the till and this morning's statements.
Three greps solve it: the minute from the scale, the one device that came to the counter around it,
its owner. The red herrings stay light and each falls to one line: Dewi's phone sits on its charger
on the counter all day while she is in the back, Joep came to the counter before the tray did, Bert
after it was empty, and Max never left the window. Par 5; challenge mode with the goal "Name who
emptied the stroopwafel tray, with the files that prove it."

**The ending.** `accuse Ilse` holds once the scale, the Wi-Fi log and the device list have been read.
Ilse carried the tray to the meetup, which had moved to the village office that week (the message only
went to the meetup's chat); she says whether that counts as taking depends on who you ask. The done
lines end on the lesson: a log nobody reads is not an alert (the scale now pings the counter), and a
change goes where everyone sees it. Ilse has an after-line once the case is closed.

### Where did my save go?

Junior Village's first frontend quest and its building site (Mark, 3 Dec 2026: "we need a quest,
perhaps the first one in nines, how local storage works and some frontend. to both [teach] swe and
tell the user why there is no way to save (yet) and maybe have a construction site in junior town
building the server for 'some game about numbers'"). Our own story, names and data.

**The building site.** Between the office and the Homelab Store, a few steps from where a new game
starts: dug-up ground behind a site fence, a half-built wall with a ladder against it (the
scaffolding), a crate of server parts, a hoarding at the back and the site sign: "Going up here: the
save server for a game about numbers. Ready: when it's ready. Until then, every save stays on its own
device." All existing CC0 tiles; the lane along the office stays open, the way round the back.
Truus, the foreman (a placeholder sprite tinted gold, a hi-vis vest), stands at the gate with the site
laptop on a crate next to her. "A game about numbers" is a wink at Nines itself and the save server is
its future cloud save; the game itself is never given a real product's name, and its sites live under `.invalid` (RFC 2606: they can never resolve).

**The quest** (`browser-save`, design branch, stone "Where a web app keeps its state"; requires
nothing, so it is the nearest quest to the start). Truus plays the game about numbers at lunch on
the site laptop: 41 levels in Firefox. The new site tablet says level 1, and so did Chromium on the
same laptop. The game has no server yet (her crew is building it), so where is her save? On the laptop
(`site-laptop`): a copy of the game's page (`numbers/index.html`) and its script (`numbers/js/save.js`:
`localStorage.setItem('numbers.save', JSON.stringify(game))`, with comments on strings only, the quota
and what empties it), and `storage`, a stand-in for a browser's devtools (ARCHITECTURE.md, Commands).
The overview shows three saves under the same key: Firefox at `https://numbers.invalid` (level 41),
Firefox at `https://beta.numbers.invalid` (level 3: another origin) and Chromium at
`https://numbers.invalid` (level 1: another browser). The real one goes to the USB stick as
`/media/usb/numbers-save.json`, which the tablet imports (the way Transfer progress works: you carry a
copy over yourself). Par 5; challenge mode with the goal "Put Truus's real save, the one with 41
levels, on the USB stick as numbers-save.json." Clearing the real save first (`storage clear`, which
asks) loses it with no undo; Truus restores the laptop from this morning's disk image (an event with
reset).

**What it teaches.** localStorage is key/value strings (JSON goes in as text; an object would be
stored as "[object Object]"), about 5 MB per origin, per origin (scheme, host and port), per browser,
per device; a private window, another browser, another device or clearing site data finds it empty;
nothing in it reaches a server by itself, which is the difference from a save server.

**What it says about Nines, honestly and once.** The last done line: "Same for the game you're playing
now, by the way: your progress lives on this device. Taking it to another one? Menu, Transfer
progress. A cloud save, one you'd switch on yourself, is what this server is for. No date on the sign yet." After the quest, Truus
says: "Until this server is finished, your save lives on your own device: in this browser, or in the
app on your phone. Nobody else has a copy." and points to Transfer progress for a copy now and then.
No promise of a date, and no promise beyond what AGENTS.md rule 3 already says (a network feature is
opt-in).

**When cloud saves come.** The release flag `cloudSave` (`src/core/flags.json`, off) makes Truus say
the server is finished and that a cloud save is something you switch on yourself. The pull request that
ships the opt-in cloud save switches it on and redraws the site and its sign (a finished building).

### Saved games (behind a release flag)

Mark, 22 Dec 2026: "Nines savegames". Behind the release flag `saveSlots` (on in production since Mark's
"Nines saves aan." of 23 Dec 2026; ARCHITECTURE.md,
Saves, Saved games). The menu gets "Saved games" ("Opgeslagen spellen"), just above Transfer progress: a window
over the dimmed world in the look of Transfer progress, with the terminal's touch (slot numbers as `#1`, a
`> ` mark on the focused button, a keys line `Arrows choose · Enter pick · Esc back` on a keyboard device).

- **Three slots**, each a card: its number, its name (the player's, or "Game 2" / "Spel 2"), a gold
  "playing now" tag on the one being played, the last town, the XP and the quests done, and when it was last
  played in the player's language. Buttons of at least 48 px: Continue, Rename, Transfer and Delete; an empty
  slot has New game and Transfer (an import into it). The slot being played has no Delete, and says why.
- **Every step that throws something away asks first**, in one sentence with Yes and Cancel (Cancel has the
  focus): Delete ("Nines keeps no copy of a deleted game"), New game (the game being played stays in its slot),
  Restore (and, when the chosen slot is not empty, that its game is kept under Backups first).
- **Backups**: under the slots, the copies the game already kept (a game an import or a restore replaced, a
  save that could not be read), each with what it holds and Restore, which asks for a slot (its three buttons
  say what each holds now) and then confirms. A copy this version cannot read is shown with its size and
  stays kept. Our own words throughout; nothing here names a cloud, an account or a server.
- **Keys**: the arrows move through the buttons in reading order, Enter or Space picks, Escape goes one step
  back (from the list it closes), like the game's menu; the Android back button the same. A tap works the same.

### The menu, grouped (behind a release flag)

Mark, 23 Dec 2026: "Hamburger menu wordt onoverzichtelijk. moeten we wat mee doen. kun je er naar kijken? nu gewoon
teveel opties." Behind the release flag `menuGroups` (on in production since Mark's "ja! veel beter. thx. live" of 23 Dec 2026; on in the hints preview
and on a dev server; `src/game/ui/menu.ts`). Today's menu is fifteen rows in two columns on a desktop (sixteen on a
phone, seventeen in the preview); the grouped one opens on seven or eight, in one wider column (160 px):

- **The first page**: Resume (in focus when the menu opens; it closes the menu), Career Trail, Badges, Wardrobe, Saved
  games (Transfer progress in a build without them: the saved games have a Transfer per slot), then, after 4 px of
  air, Settings › and Help & info ›, and Supporter unlock while this game has not passed the gate (afterwards the
  row moves into Help & info). The test route's row comes last while it is on.
- **Settings**: only switches that change in place: Language, Controls, the rotate tip (a phone), the mentor hint
  (where it exists), Work as; then ‹ Back.
- **Help & info**: Keys, Replay the intro, Credits, Open source licences, Privacy (and the supporter unlock once
  passed); then ‹ Back.
- A group's row carries a › at its right end, as bright as its label; its page's title says where it is
  ("Menu › Settings"). Escape, B, Backspace, Android's back, the Back row and (on a keyboard) Left go one page up,
  with the group's row in focus; Right on a group's row opens it. From the first page they close the menu, and
  the menu button closes it from any page.
- Labels in Dutch: Verder spelen, Instellingen, Help & info, Terug. Nothing is lost: every row of today's menu is
  on one of the three pages (`tests/game/menu.test.ts` checks every combination); Close became Resume.

### Talking across a counter

Mark, 30 Nov 2026 (#58): "We should be able to speak to people from before the counter, not have
to walk behind them." Whoever works behind a counter, a desk or a bar (Lotte at the bakery,
Fatima at the Career Office, Ans at the library, Ruud at reception, Sjoerd behind the bar, Joost at
the security desk, the heads of Stuiverstroom and Rackwerf) is talked to from the customer's side,
across it, the way the shop counter works. Tapping them walks to whichever side is nearer.
Counters are tiles marked `counter: true` in the tilesets; the validator checks that everyone
standing behind one can be talked to from its front.

### The observatory (behind a release flag)

Mark, 8 Dec 2026 (docs/plans/grafana-observatory.md, issue #104): a building themed on Grafana Labs'
observability tools, on a hill north of Junior Village, for Grafana Labs to review before it ships.
It sits behind the release flag `observatory`, off: a build without it has a trail between the data
centre and the office that ends at a shut barrier with no name on it, and no trace of the brand.

With the flag on, the barrier lifts into Observatory Hill: a white dome with a slit and a telescope
on a stone drum, the plate "Grafana® Observatory" (a text plate like every other, the same height and
frame; the name is English in both languages, because the mark is never translated or compounded).
Inside: four wall screens with dashboard-like panels, the telescope, the lobby's cinema screen and
Stella, the keeper. Talking to her opens her info screen, the only place the unaltered logo appears:
the game's name first and larger, then the logo, what Grafana, Loki and Prometheus are, a link to
grafana.com and Grafana Labs' attribution word for word (also in the credits). Junior Village is free,
so the logo is never behind the supporter gate. The words follow Grafana Labs' trademark policy: the
marks only as adjectives before a noun, ® on the first use in each string, Loki® the same, Prometheus
by name only, and nothing that says or suggests sponsorship, partnership or anything official
(`tests/content/trademark.test.ts`).

Five quests, all from Stella, the first four open from the start (each at its own desk in the hall):
**First light** (the dashboard: checkout is slow, and payments-db's p99 rose six minutes before
checkout-api's, which waits on it), **Reading the stars** (PromQL: the instance that returns 5xx,
while the busiest one and the one with the most 404s are innocent; then out of nginx's upstream),
**Logs in the dark** (LogQL: one `no such host` line under a flood of retry warnings, found only with
a line filter, then the setting fixed and checkout restarted), **Night watch** (an alert rule that
fires on last week's incident and not on a normal night's blip, with `severity: page`; once loaded, a
canary breaks checkout, the alert goes pending, then pages, and a rollback resolves it) and **The
night call** (the page opens an incident call: who leads, roll back before the root cause, resolve on
the data, a plain update for support, a blameless postmortem). Success is checked on results, so any
fair query passes, and any fair alert rule on the raw series (last week's replay has no recording
rules, which the README says) (`tests/quests/observatory.test.ts`). The four quests light the Junior
incident stones; the Junior Trail has no room for a row of their own, and the trail is not flagged.

### Signs and doors

Mark, 28 Nov 2026: "elk bordje moet leesbaar zijn. elk gebouw te bewandelen. bordje op
buitenkant". Three rules, for every map now and later; the content validator enforces the first
two (ARCHITECTURE.md, Validation), so a map that breaks one does not build.

1. **Every sign is readable.** A street sign, a signpost, a notice board, a whiteboard, a poster,
   a name plate or a rack label is a `sign` object: face it and press A (Enter, Space) or tap it,
   and the dialogue box says what it says, from the locale files in English and Dutch. The tiles
   that count as signs are listed per sheet in `src/world/signs.ts`; a sign tile without a sign
   object over it is an error. A sign is read from a solid tile (the plate, the board, the rack),
   never from a floor or a door under it.
2. **Every building can be entered.** Every door tile (also listed in `src/world/signs.ts`) has a
   door object into an interior, and that interior's way out lands on the tile in front of the
   same door. A building with no quest yet gets a small generic interior and something to look at
   or someone to talk to (the validator wants a sign or an NPC slot inside). A door that leads
   nowhere is not drawn.
3. **A name on the outside.** Every building you can enter has a name plate on its facade, drawn
   by `tools/art/draw-art.mjs` in the game's own pixel font (`src/game/ui/glyphs.json`), from the
   locale key `sign.<id>.label`, once in English and once in Dutch; the world shows the plate of
   the player's language. The plate is also a sign (rule 1): its title is the label, its text says
   a little more. The validator wants a plate (a sign titled `sign.<id>.label`) within three
   tiles of every building door.

| Town | Building | Name plate (EN / NL) | Inside |
| ---- | -------- | -------------------- | ------ |
| Junior Village | data centre | Server room / Serverruimte | the server room: rows A and B of racks, the rack plan on the wall |
| Junior Village | office | Office / Kantoor | desks, the meeting room (Daan's Friday meeting, `meeting-room`), Iris, a notice board and the meeting room's whiteboard |
| Junior Village | shop | Homelab Store / Homelabwinkel | the counter (the shop), shelves, a poster |
| Junior Village | library (on the lane south of the park) | Library / Bibliotheek | seven bookcases, the study hall's four desks and Willemijn, the magazine table, Ans's desk, a notice board |
| Medior City | career office | Career Office / Loopbaanbureau | Fatima at the front desk, waiting chairs, the six paths on a poster |
| Medior City | co-working | The Stack / The Stack | desks and the colocation room (already built) |
| Medior City | insurer | Grachtgarant / Grachtgarant | the lobby: Ruud at reception, the directory |
| Medior City | bakery | Byte Bakery / Byte Bakkerij | Lotte behind the counter, two tables, the menu board |
| Senior Metropolis | fintech tower | Stuiverstroom / Stuiverstroom | Anouk's hiring desk, the edge and ledger desks, the engineering rules on a poster |
| Senior Metropolis | bar | Conflict Marker / Conflict Marker | the bar with its taps, Sjoerd, two regulars, Lieke, the chalkboard |
| Senior Metropolis | hosting tower | Rackwerf / Rackwerf | Kees's desk, the tenant desk, the customer board |
| Senior Metropolis | data centre | Data centre MX / Datacenter MX | the lobby, the visitor log, the man-trap, rack row A and cage B, Joost (Data centre MX, below) |
| Senior Metropolis | SOC | Uilenwacht SOC / Uilenwacht SOC | the video wall, three consoles, Hanna, the shift rules |
| Senior Metropolis | café | Kernel Koffie / Kernel Koffie | Floor at the counter, two regulars, Pim, the menu board |
| Senior Metropolis | arcade | Exit 0 Arcade / Exit 0 Arcade | the Reverse, Shell Sprint and One-liner cabinets, the notice of cabinets on order, the high-score wall, Roos |
| Senior Metropolis | prompt tower (in the park) | Prompt tower / Prompttoren | six floor consoles, Vonk, the board of floors, the house rules |

A new building follows the same three rules: draw its door, add its interior map with a way
out to the tile in front of that door, add `sign.<id>.label` and `sign.<id>.text` to both locale
files, add the id to `FACADES` in `tools/art/signs.mjs`, run `node tools/art/draw-art.mjs` and
place the plate with `facadeSign` in `tools/maps/build-maps.mjs`.

**Legible on a phone.** The dialogue box keeps paper text on an ink panel (about 16:1) and the
8 px pixel font; on a phone in portrait the canvas is scaled 1.5 to 1.75 times, so a capital is
11 to 12 CSS px tall, the size of 16 px body text. The doors smoke test takes a phone screenshot
of a sign in Dutch, and each change to the box is checked on it.

### Racks and hosts

Mark, 28 Nov 2026: "server nummers denk ik. straks hebben we helemaal grote sites". Every server
rack has a visible label and a name, in one scheme that still works for a data centre with rows
of racks:

- **A rack** is `<site>-<row><n>`: the site's code (`JV` Junior Village's server room, `MC` The
  Stack's colocation room in Medior City, `MX` Data centre MX in Senior Metropolis; a new site picks two or three capitals), the row as a
  letter from the back wall forwards, and the rack's number in its row, from the left. `JV-A3` is
  the third rack of row A in Junior Village.
- **A host** is `<role>-<nn>`: what it does and a two-digit number (`web-01`, `db-02`,
  `k8s-01`, `build-01`, `pb-staging-02`). A host lives in one rack.
- **On the rack** a small paper label shows its row and number (`A3`), in the pixel font.
  Reading the rack shows `Rack JV-A3 · Hosts: web-01`. A rack with a quest's machine opens the
  terminal instead, and the terminal's header names it the same way: `web-01 · rack JV-A3`.
- **The prompt agrees with the label.** A terminal object carries `host`; it must be one of its
  rack's hosts and the `host` of the scenario it opens, which is what the prompt shows
  (`dev@web-01`). The validator refuses any disagreement, a rack id or host name off the scheme,
  a rack id used twice and a host in two racks.

| Rack | Hosts | Terminal |
| ---- | ----- | -------- |
| JV-A1 | db-01, db-02 | |
| JV-A2 | web-02, web-03 | |
| JV-A3 | web-01 | `rack-web-01` (disk full) |
| JV-A4 | bakery-01 | `rack-bakery-01` (the bakery hotfix) |
| JV-A5 | pb-staging-02 | `rack-bank-01` (the bank pentest) |
| JV-A6 | app-01 | `rack-app-01` (service down) |
| JV-A7 | k8s-01, k8s-02 | |
| JV-A8 | jump-01 | `rack-k8s-01` (CrashLoopBackOff) |
| JV-B1 | backup-01 | |
| JV-B2 | api-02 | `cameo-rack-1` (the sample cameo, "It's always DNS") |
| JV-B3 | mail-01 | |
| JV-B4 | log-01 | |
| JV-B5 | api-03 | `cameo-rack-2` (free for a guest quest) |
| JV-B6 | mon-01 | |
| MC-A1 | fs-01 | |
| MC-A2 | fs-02 | `stack-rack-storage` (one disk left) |
| MC-A3 | backup-02 | |
| MC-A4 | db-03 | |
| MC-B1 | web-04, web-05 | |
| MC-B2 | cache-01 | |
| MC-B3 | portal-01 | `stack-rack-portal` (the insurer's certificate) |
| MX-A1 | acs-01 | `dc-rack-acs` (the door log: Rackwerf's second assignment) |
| MX-A2 | web-11, web-12 | |
| MX-A3 | db-11 | |
| MX-A4 | k8s-11, k8s-12 | |
| MX-A5 | backup-11 | |
| MX-A6 | mon-11 | |
| MX-B1 | pay-11 | (cage B) |
| MX-B2 | pay-12 | (cage B) |
| MX-B3 | ledger-11 | (cage B) |
| MX-B4 | hsm-11 | (cage B) |

Laptops and desks are not racks, but their terminal objects carry `host` too, checked against
the scenario the same way (`ravi-laptop` is `build-01`, `cameo-desk-1` is `dev-01`). A server
follows `<role>-<nn>`; a personal machine may keep its owner's name (`priya-laptop`,
`repaircafe-pc`), since it is no rack's host.

Rack tiles (the two LED states of the rack's top and bottom) must lie inside a rack sign, so no
rack is drawn without its label; the validator refuses one.

### Kubernetes learning path

Mark, 27 Nov 2026: "a k8s learning path: junior is associate, medior CKAD and senior CKA/S." A
`kubernetes` branch on the Career Trail follows the Linux Foundation's certifications, one node
per exam domain. Our own questions only: we follow the published domains and never copy exam
questions, dumps or official question text.

**Sources** (read 27 Nov 2026; the Linux Foundation and CNCF pages agree on domains and weights
unless noted; the Kubernetes version is stated on the Linux Foundation pages, the CNCF pages
point to its FAQ):

- KCNA: https://training.linuxfoundation.org/certification/kubernetes-cloud-native-associate/ and https://www.cncf.io/training/certification/kcna/ (online, multiple choice, 90 minutes, no prerequisite)
- CKAD: https://training.linuxfoundation.org/certification/certified-kubernetes-application-developer-ckad/ and https://www.cncf.io/training/certification/ckad/ (performance-based, command line, 2 hours, Kubernetes v1.37)
- CKA: https://training.linuxfoundation.org/certification/certified-kubernetes-administrator-cka/ and https://www.cncf.io/training/certification/cka/ (performance-based, 2 hours, Kubernetes v1.37)
- CKS: https://training.linuxfoundation.org/certification/certified-kubernetes-security-specialist/ and https://www.cncf.io/training/certification/cks/ (performance-based, 2 hours, Kubernetes v1.37; a passed CKA is required)
- Curricula: https://github.com/cncf/curriculum (the PDFs answered HTTP 503 that day; recheck them before writing CKS content)

**Nodes per stage.**

| Stage (exam) | Node | Exam domain and weight |
| ------------ | ---- | ---------------------- |
| Junior (KCNA) | `k8s-fundamentals` | Kubernetes Fundamentals, 44% (core concepts, administration, scheduling, containerization) |
| | `k8s-orchestration` | Container Orchestration, 28% (networking, security, troubleshooting, storage) |
| | `k8s-delivery` | Cloud Native Application Delivery, 16% (application delivery, debugging) |
| | `k8s-architecture` | Cloud Native Architecture, 12% (observability, the cloud native ecosystem and principles, community) |
| Medior (CKAD) | `ckad-design-build` | Application Design and Build, 20% |
| | `ckad-deployment` | Application Deployment, 20% |
| | `ckad-observability` | Application Observability and Maintenance, 15% |
| | `ckad-config-security` | Application Environment, Configuration and Security, 25% |
| | `ckad-networking` | Services and Networking, 20% |
| Senior (CKA) | `cka-storage` | Storage, 10% |
| | `cka-troubleshooting` | Troubleshooting, 30% |
| | `cka-workloads` | Workloads & Scheduling, 15% |
| | `cka-cluster` | Cluster Architecture, Installation & Configuration, 25% |
| | `cka-networking` | Services & Networking, 20% |
| Senior (CKS, its own row: `kubernetes-security`) | `cks-cluster-setup` | Cluster Setup, 15% on the LF page, 10% on the CNCF page |
| | `cks-cluster-hardening` | Cluster Hardening, 15% |
| | `cks-system-hardening` | System Hardening, 10% (LF) or 15% (CNCF) |
| | `cks-microservices` | Minimize Microservice Vulnerabilities, 20% |
| | `cks-supply-chain` | Supply Chain Security, 20% |
| | `cks-runtime` | Monitoring, Logging and Runtime Security, 20% |

The Junior nodes are in `content/roadmap.yaml` now (the Junior trail has six rows since then:
TrailScene packs six branch rows 11 px apart). The CKAD nodes `ckad-config-security`,
`ckad-observability` and `ckad-networking` are in; the rest of CKAD, CKA and CKS arrive with their
first quests; CKS needs six stones on one row, which the trail fits once the stone spacing drops
to 14 px for that row. Each node's quest is listed in docs/content-backlog.md.

**Which form suits which exam.** KCNA is multiple choice about concepts, so its domains suit
battles (an interviewer on pods vs Deployments, Services, namespaces, the control plane) as
well as short terminal quests. CKAD, CKA and CKS are hands-on, so they suit terminal quests;
the simulator's kubectl grows with them (the backlog lists the commands each needs).

**Medior, more CKAD (28 Nov 2026).** *Nobody home* (`content/quests/service-selector`, Kim, lights
`ckad-networking`, Services and Networking): the shop team renamed `shop-web` to `storefront`;
the pods carry `app=storefront`, the Service still selects `app=shop-web`, so it has no endpoints
and the ingress answers 503. `kubectl get endpoints`, `describe svc` (the Selector) and `get pods
--show-labels` find it; the fix is the Service's selector in the file, applied. A `kubectl edit`
fixes the cluster but not the file, and the hint says so. The API server refuses what it would
refuse: a changed Deployment selector (immutable) or one that no longer matches the template's
labels. *Killed at month end* (`content/quests/oom-killed`, Jesse after *Not ready*, lights
`ckad-config-security` with the golden path, Environment, Configuration and Security): the report
worker crash-loops with `Last State: Terminated, Reason: OOMKilled, Exit Code: 137`; the release
notes say the month-end run peaks at about 400Mi against a 256Mi limit. Raising CPU does not help
(a CPU limit throttles, a memory limit kills); a limit of 448Mi to 2Gi with a request of at least
384Mi does (a request left out defaults to the limit, as on a real cluster); the API server
refuses a request above its limit and a quantity it cannot parse (`512MB`); dropping the limit runs, and the game
says why that is not the fix.

**Medior, the first CKAD piece: Not ready** (`content/quests/readiness-probe`, lights
`ckad-observability`). Jesse's invoice-api 2.0 moved its readiness endpoint to /readyz; the
manifest's probe still asks /healthz, so the pods run with READY 0/1, describe shows the 404, and
the Service sends them nothing. The fix is in the manifest; applying a changed pod template rolls
the Deployment out by itself. Deleting the probe makes the pods Ready too, which the game says is
not the fix. Kim's golden-path battle lights `ckad-config-security`.

**Written so far: CrashLoopBackOff** (`content/quests/crashloop-config`, Junior, lights
`k8s-fundamentals`). Mila from the platform team stands on the square; the jump host is the
rack at the back right of the server room. shop-api's two pods crash-loop after a ConfigMap
change. The player finds the pods in the `shop` namespace, reads `kubectl describe pod` (the
back-off, exit code 1, the environment from the ConfigMap) and `kubectl logs` (an invalid
`LOG_LEVEL`), fixes `~/shop-k8s/configmap.yaml`, sends it with `kubectl apply -f` (saving the
file alone changes nothing in the cluster; the cluster keeps objects, so a fixed copy applied
from elsewhere counts too, and only the four values the log names win) and starts fresh pods with `kubectl rollout restart`.
The last hint says why: a container reads its environment when it starts; crash-looping ones
would pick up the fix at their next restart attempt, but the back-off can take minutes, and a
running pod would never pick it up.

### Cloud branch

Mark, 28 Nov 2026 ("ja top"), after finding that cloud and Kubernetes were hard to find: a
Cloud branch for every player, like the Kubernetes branch, provider-agnostic, with stones per
level, a simulated cloud CLI and a small IaC tool, and a sign in town that says where the learning
branches are.

**Sources** (read 28 Nov 2026). We follow the published domains of the well-known entry and
associate certifications and never copy exam questions, dumps or official text; every question in
the game is our own, and no real cloud provider's name, CLI or logo appears in it. The IaC tool is
the exception that proves the rule (Mark, 3 Dec 2026, below): OpenTofu is real and open source, and
the game teaches it as it is; only the cloud it manages, and so its provider, is ours.

- AWS Certified Cloud Practitioner (CLF-C02): https://docs.aws.amazon.com/aws-certification/latest/cloud-practitioner-02/cloud-practitioner-02.html. Cloud Concepts 24%, Security and Compliance 30%, Cloud Technology and Services 34%, Billing, Pricing, and Support 12%.
- AWS Certified Solutions Architect Associate (SAA-C03): https://docs.aws.amazon.com/aws-certification/latest/solutions-architect-associate-03/solutions-architect-associate-03.html. Design Secure Architectures 30%, Design Resilient Architectures 26%, Design High-Performing Architectures 24%, Design Cost-Optimized Architectures 20%.
- Microsoft Azure Fundamentals (AZ-900), skills measured as of 20 July 2026: https://learn.microsoft.com/en-us/credentials/certifications/resources/study-guides/az-900. Describe cloud concepts 25-30%, Describe Azure architecture and services 35-40%, Describe Azure management and governance 30-35%.
- Google Cloud Digital Leader: https://cloud.google.com/learn/certification/cloud-digital-leader, exam guide https://services.google.com/fh/files/misc/cloud_digital_leader_exam_guide_english.pdf. Digital transformation ~18%, Data transformation ~18%, Innovating with AI ~18%, Modernize infrastructure and applications ~18%, Trust and security ~18%, Scaling with Google Cloud operations ~10%.
- For IaC, HashiCorp Terraform Associate (004): https://developer.hashicorp.com/terraform/tutorials/certification-004/associate-review-004. Objectives: IaC with Terraform, Terraform fundamentals, Core Terraform workflow, Terraform configuration, Terraform modules, Terraform state management, Maintain infrastructure with Terraform, HCP Terraform.

**Stones per level.** Junior is practitioner level (CLF-C02, AZ-900, Cloud Digital Leader), Medior
associate level (SAA-C03, Terraform Associate), Senior the resilience and cost half of SAA-C03 and
beyond.

| Stage | Node | Quest | Domains |
| ----- | ---- | ----- | ------- |
| Junior | `cloud-security` "Public by accident" | *The bucket that went public* (`public-bucket`, Priya) | CLF-C02 Security and Compliance (shared responsibility, least privilege, access management); AZ-900 identity, access and security; CDL Trust and security |
| Junior | `cloud-billing` "Every hour is billed" | *The €4,000 GPU nobody remembers* (`gpu-cost-leak`, Sem) | CLF-C02 Billing, Pricing, and Support; AZ-900 cost management (factors, budgets, tags); CDL Scaling with operations |
| Medior | `cloud-iac` "The code is the truth" | *Drift* (`tofu-drift`, Bram) | Terraform Associate core workflow, state management, maintain infrastructure (with OpenTofu, its open-source fork); AZ-900 infrastructure as code; SAA-C03 Design Resilient Architectures |
| Medior | `cloud-network` "Subnets and security groups" | *Network review* (`vpc-review`, Selin, battle) | SAA-C03 Design Secure Architectures (network security); AZ-900 virtual networking, public and private endpoints |
| Senior | `cloud-resilience` "Recovery you can afford" | *Zero downtime, 30% cheaper* (`dr-budget`, Margriet the CFO, battle) | SAA-C03 Design Resilient and Design Cost-Optimized Architectures |

Later stones and pieces are in docs/content-backlog.md (Cloud branch).

**What each piece teaches.** *The bucket that went public*: a customer found her own order history
through a forum link. `cloud buckets list` shows two public-read buckets; the notes say the product
photos are public on purpose, `cloud audit` shows a colleague made the exports bucket public as a
"quick fix" for a partner. Make it private (making the photos private costs sales), give the export
job's role the security team's write-only policy instead of `admin-all` (`cloud iam attach /
detach`, checked with `cloud iam can`), and write one line in the incident log (graded fairly:
the bucket and the change). Deleting a bucket loses the data and resets. *The €4,000 GPU*: the bill
went from €100 to €4,133 a month. `cloud bill` sees every project; the console list starts in
another project, so the GPU VM an intern started on the 1st for "a quick test" only shows with
`--project ml-sandbox`. Stop it (its disk is still billed) or delete it, never the app, and set a
budget alert (at most €300, or it never fires). *Drift*: last night's on-call resized `web-1` to
m-4 in the console (keep it: write it into the code) and opened SSH to the world (revert it: apply
the code); this morning's "cleanup" renamed the database's address and name in the code
(`nines_database.orders_db` "orders-db" became `orders_database` "orders-database"). To OpenTofu the
address is the identity: a new address is a new object (and a new name forces a replacement in the
provider anyway), so the plan destroys production's database and creates an empty one: applying blindly costs €400 and resets. The fix is the old address and name back, or
the new address with the old name and a `moved` block (real OpenTofu; Bram says both). The literal
play: `tofu init`, `tofu plan` (the trap), `tofu plan -refresh-only` (the two console changes: a
normal plan mentions drift only where its actions depend on it), fix the code, `tofu plan`, `tofu apply` and `yes` (or
`-auto-approve`), then commit (a contractor may skip the commit). Closing SSH in the console instead
also works, once `tofu apply -refresh-only` writes the cloud into the state. Lotte's debug VM is not
in the state, so OpenTofu never sees it; `tofu import` would need it in the code first.
*Network review*: what to ask first, tiers in public and private subnets, a database rule that
names the app's security group instead of 0.0.0.0/0, stateful security groups against stateless
network ACLs, the usable addresses of a /26 (59 with 5 reserved), NAT for private machines, the
order of moving SSH to a session gateway, and overlapping CIDRs that cannot be peered. *Zero
downtime, 30% cheaper*: RTO and RPO per system, warm standby for checkout (15 minutes, 1 minute),
tested backups for the wiki, replication is not a backup, 99.95% is 21.9 minutes a month,
commitments for the baseline only, why "rebuild from code when the region dies" fails a 15-minute
RTO, and a game day in order.

**The cloud CLI** (`cloud`, ours: generic nouns and verbs, no provider's command name or syntax).
`cloud <noun> <verb> [name] [--flags]`: projects, regions and sizes; buckets with their ACL;
VMs and databases with size, state and price; VPCs, subnets and security groups (`allow`/`revoke`
rules such as `tcp 443 from 0.0.0.0/0` or `tcp 5432 from sg/web-sg`); IAM roles and policies
(actions such as `bucket.write`, resources such as `bucket/customer-exports`, `*` and prefixes;
default deny, an explicit deny wins; `cloud iam can` answers like a policy simulator); the
monthly run rate (`cloud bill`, running machines at 730 hours, disks and buckets per GB; a stopped
VM still pays for its disk); budgets with an alert percentage; the activity log (`cloud audit`).
`--project` and `--all-projects` scope lists and changes, because "it was in another project" is
half of every cost leak. Regions are our own (`nl-ams`, `de-fra`, ...). The model is pure and plain
JSON (ARCHITECTURE.md, The terminal simulator).

**The IaC tool: OpenTofu** (Mark, 3 Dec 2026: "is tofu 1 op 1? en in het echt is er geen terraform
drift? so i dont like it"). Until then the game had `terra`, a tool of our own with a `terra drift`
command that no real tool has; it taught something that does not exist. Now the terminal has `tofu`,
OpenTofu (the MPL-2.0 fork of Terraform 1.5 under the Linux Foundation, whose CLI and language match
Terraform's for everything Nines teaches), and `terraform` as the same command: the output says
OpenTofu either way, and the first `terraform` of a session prints one line, "tofu and terraform work
the same here; OpenTofu is the open-source fork of Terraform". Only real commands and flags, with
OpenTofu's own output, checked against OpenTofu 1.13's source:

- `tofu init` (the http backend and the provider; a fresh checkout needs it before anything else,
  and every other command says so in OpenTofu's words), `tofu validate`, `tofu fmt [-check]`.
- `tofu plan`: refresh lines, the symbol legend, `+` create, `~` update in place, `-/+` replace (with
  `# forces replacement` on the argument: a name, a subnet, a database's engine), `-` destroy
  (`# (because ... is not in configuration)`), `Plan: X to add, Y to change, Z to destroy.`, and the
  `-out` note. `-target`, `-var`, `-refresh=false`, `-destroy` and `-out=FILE` work as they do.
- **Drift is `tofu plan -refresh-only`**: it shows every managed object that changed outside OpenTofu
  ("Note: Objects have changed outside of OpenTofu"), and `tofu apply -refresh-only` writes it to the
  state without touching the cloud. A normal plan only mentions drift that a changing resource reads,
  as OpenTofu does, so the habit the game teaches is the real one.
- `tofu apply` shows the plan and asks "Do you want to perform these actions?"; only `yes` approves,
  anything else is "Apply cancelled." (`-auto-approve` skips the question; a saved plan file applies
  without one, and a stale one is refused). An approved or trivial apply writes the refreshed state.
- `tofu destroy`, `tofu import ADDR ID` (the resource must be in the code first), `tofu state
  list|show|rm|mv`, `moved` blocks, `lifecycle` (`prevent_destroy`, `ignore_changes`,
  `create_before_destroy`), `tofu output`, `tofu show`, `tofu refresh`, `tofu version`.

The configuration is HCL in `*.tf` files, parsed by our own small parser (src/sim/tofu/hcl.ts):
blocks and arguments, strings with `${...}`, numbers, bools, lists, objects, references
(`nines_vm.web_1.name`, `var.x`, `local.y`), `variable`, `locals`, `output`, `terraform` (with
`required_providers` and `backend`) and `provider`. Errors are framed and worded as OpenTofu frames
them (`│ Error: Unsupported argument`, the file, the line, "Did you mean"). What real OpenTofu has
and Nines does not simulate (data sources, modules, count and for_each, functions, operators,
heredocs) is never reported as invalid: the terminal says, in the player's language, that it does
not simulate it. The cloud is fictional, so the provider is too: `nines/nines`, with resource types
`nines_vm`, `nines_database`, `nines_bucket`, `nines_vpc`, `nines_subnet`, `nines_security_group`,
`nines_iam_role` and `nines_iam_policy`, and its own validation messages. The state lives in the
backend, not in git; `.terraform/` is ignored by the repository's `.gitignore` (the terminal's git
reads one), and the lock file is committed. Saves made before the change keep their progress: the
quest `terra-drift` is `tofu-drift` now, mapped on load (src/core/save.ts, QUEST_RENAMES).

**The Career Trail keeps six rows.** Cloud needed a row in Junior Village and in Medior City, both
already at six. Rather than shrink the rows or scroll, two branches now share a row with the
branch they belong next to (`row` in roadmap.yaml; the row's label names both, its XP adds both,
each branch keeps its own XP and stones): Git sits on the CI/CD row ("CI/CD · Git": its only stone,
"Commit your work", has no quest yet, and Git is the first half of every pipeline), and Security
sits on the Linux row in Medior City ("Linux · Security": the Junior pentest and hustle already
light Linux stones, and the Medior engagements run on Linux machines). Kubernetes and Cloud keep
rows of their own in every town, so a player sees both learning branches at a glance; the
ethical hacker's branch keeps its XP and its stones, only the row is shared. If Mark prefers a
denser screen (seven rows) instead, `row` comes out of roadmap.yaml and nothing else changes.

**Finding the branches.** Mark could not find cloud or Kubernetes. Now: a learning-branches board
(an NPC drawn as a notice board, `content/npcs/board-junior` and `board-medior`) stands on Junior
Village's main street and where the road enters Medior City, naming who teaches each branch and
where; Petra mentions both branches in her introduction and after the path choice; Priya points to
Medior City's cloud people when her quest is done; and the Career Trail shows Kubernetes and Cloud
as rows of their own.

### Karma, side hustles, the contractor and the ethical hacker

Mark, 27 Nov 2026: "karma paths: a guy behind a building who asks you to hack something. Money,
but get caught (a bad hack) and it's a fine or an arrest (a big fine or negative karma), so no
bank jobs (other jobs, yes; very negative karma is the FBI or the CIA). Or an independent
contractor: skip procedures, but you pay for the damage. And a career path ethical hacker."

The engine is in `src/core/karma.ts` (numbers and rules) and `src/core/game.ts` (paying,
`finishHustle`); content reaches it only through data: a quest's `kind`, `available_when` and
`reward.karma`, a scenario event's `karma`, a scenario's `risk` and an objective's `procedure`.

**Karma, as built.**

| Rule | Value |
| ---- | ----- |
| Range, start | -100 to +100, starts at 0 (a save from before karma starts at 0 too) |
| Content asks | progress facts `karma`, `probation`, `strikes`, `contractor` in any progress condition: a quest's `available_when`, NPC dialogue. Negative numbers may be written (`karma <= -20`) |
| Clearance jobs (bank, enterprise) | `available_when: 'karma >= 0 && !probation'`: a clean record. Polderbank's pentest asks it |
| Shady jobs | the fixer works with `karma <= 20`: too clean and he does not know you. Later side jobs can ask lower karma (`karma <= -20`) |
| A hustle done clean | its reward and its `reward.karma` (the vending job: €350, karma -20) |
| Caught | a €150 fine, karma -10, a strike; the job stays open (a new roll next time) and pays nothing |
| Arrested (the second strike) | another €500 and karma -15, and probation |
| The agency | karma dropping to -60 or below while not on probation: the TLA (the Three-Letter Agency; in Dutch the DDL, Dienst Drie Letters) asks questions: a €400 fine and probation |
| Probation | shuts what asks `!probation` (bank and enterprise jobs). Other work goes on: nobody is locked out of the game |
| Community service (`kind: service`) | open on probation or below zero; ends probation, wipes the strikes and brings karma back to at least 0; pays karma, no money, and its XP (and the homelab's income) only the first time, so it cannot be farmed. A new dip below zero or a new probation opens it again; loading a save on probation reopens it too |
| Pentests | karma up (`reward.karma`: Polderbank +10). Opening data you did not need, or leaving the scope, costs karma (events) |
| Fines | never take money below zero |

Why these numbers: a Junior quest pays €125 to €300. A clean hustle pays €350, a good quest's
worth, for karma -20, which is enough to shut the bank until community service. Played
carefully the risk is 20%; a catch keeps the job open with a new roll, so a careful player gets
the €350 in the end, minus about €30 in expected fines and a 4% chance of a second catch (an
arrest: €650 more and probation), so about €290 on average. Played sloppily (95%) it is worth
less than nothing and an arrest is likely. Community service then costs a few minutes and pays
no money: the karma is the price.

**The meter.** The Career Trail's header shows "Karma +10", a bar from -100 to +100 with a tick
at 0, and the meter's name; the HUD toasts every change ("Karma -20: Hoodie in a stock photo").

| Karma | Name (EN) | Naam (NL) |
| ----- | --------- | --------- |
| 60 and up | Responsible disclosure saint | Heilige van de responsible disclosure |
| 20 to 59 | Trusted (LinkedIn verified) | Betrouwbaar (LinkedIn-geverifieerd) |
| -19 to 19 | Neutral, like a fresh VM | Neutraal, als een verse VM |
| -59 to -20 | Hoodie in a stock photo | Hoodie op een stockfoto |
| -60 and below | On the TLA's whiteboard | Op het whiteboard van de DDL |

The agency is comically generic on purpose: a made-up name that is its own joke, no logo, no
badge, no real service. Agent Jansen does the talking.

**Side hustles.** Vince stands behind the office, out of sight of the street, next to a crate
with a laptop (a shared kiosk). His jobs are quests of `kind: hustle`: big money, karma down.
Each hustle's scenario has a `risk`: a base chance plus factors, conditions on the machine that
add (or, for careful play, subtract) percentage points while they hold. The terminal shows the
heat live in its side panel ("Chance of getting caught: 30%", and why). When the last objective
is met the game rolls: the risk, capped at 95%, against a roll from 0 to 99 seeded by the save,
the quest and how often the player was caught before (`riskRoll`, never unseeded dice). The
same save finishing the same way always gets the same answer; closing the terminal to retry
never rerolls; only getting caught moves the dice on.

*The vending machine job* (`content/quests/vending-prices`): SnackoMat wants Munchr Vending's
2027 prices. Munchr left an internal folder on its public file share (a fictional company and a
fictional share, mounted on the kiosk). Read the README, find the price list, write two prices
in the drop file. What raises the heat: going through the HR folder (a recursive grep over the
share walks through it too, and that costs 5 karma), three failed commands (the kiosk beeps),
twenty commands (the barista stares), taking the file instead of reading it, and still being
signed in with your own library card when you drop. Careful play is 20%; sloppy play hits the cap.
The kiosk login is a real login on the simulated machine (Mark's playtest, 27 Nov 2026: "how do I
log the guest out?"): `who`, `w` and `last` show it, and `logout`, `kill <pid>` or `pkill -u
guest` sign the card out, after which the kiosk logs straight back in as an anonymous guest.

*Ans's desk* (`content/npcs/ans`, the social-engineering way): while the job is on offer or
under way, the librarian steps away and someone's card lies on her desk. Three choices: pocket
it (karma -10), give it to Ans (karma +5, once, and she points to security.txt), or leave it.
A pocketed card goes into the job (the scenario `carry`s the flag): the kiosk shows that card,
the heat drops by 10 points (5 come back while still signed in), and being caught with it adds
€150 to the fine and the card is taken. It is a dialogue choice, never a method: no script, no
pretext, nothing that works outside the game.

*Safety.* The hack is abstract: no real technique, tool, exploit or payload, nothing that
teaches an intrusion. Reading a folder that someone left in a public place is the whole trick,
and the game says plainly that doing it for real is a crime (computervredebreuk in the
Netherlands) and what to do instead: report it through the company's security.txt or bug
bounty. A hustle's first ending, caught or not, ends on that line (once per job, so retries do
not preach), and Vince himself mentions security.txt.

**The independent contractor.** A setting in the menu, "Work as: employee / contractor",
stored in the save (`contractor`). As a contractor, on a job whose scenario has procedures to
skip (not a battle, a hustle, community service, or a job without procedures, which pays and
bills as usual; https://github.com/MWest2020/nines/issues/28):

| Rule | Value |
| ---- | ----- |
| Procedures | objectives marked `procedure: true` (a change ticket, a commit for review) do not count: crossed out, "skipped (contractor)" |
| Money | 150% of the job's money, after the AI-hint scaling; XP unchanged, the homelab's income unscaled |
| Damage | every penalty (a scenario event, the built-in outage) billed at 3 times, never below zero |
| When | the mode when the terminal opens holds for that session (the menu is shut while it is open) |

So "consequences, not blocks" gets sharper: the contractor is never stopped either, but `rm` on
the wrong thing costs triple. *The bakery hotfix* (`content/quests/bakery-hotfix`, from Femke
after Disk full) shows it: a price written with a comma takes a bakery's web shop down. On
payroll: fix it, fill in change ticket CHG-1042, commit the fix (€200). As a contractor: fix it
(€300), but deleting today's orders costs €360 instead of €120.

**Ethical hacker.** The sixth path: authorised pentests and CTF-style quests, responsible
disclosure, karma up. Its quests start from a signed scope, and the rules are the trade's: read
the scope first, report don't fix, stop at customer data, evidence not trophies.

*Pentest: Polderbank staging* (`content/quests/bank-pentest`, Junior, from Sanne in front of the
office; the bank's rack in the server room). Engagement PB-2026-11 is signed in
`~/engagement/scope.txt`: in scope the machine's `/etc` and its web root, out of scope
`/srv/customer-exports` and any change. The misconfiguration: nginx serves `/exports/` with
`autoindex on`, a directory listing, and a database backup lies in that folder, so anyone on
the internet can list and download it (the access log shows an outside address already did).
The player proves it with `ls -l` (name, size, place) without opening the backup, and writes
finding-01: the setting and the web path, a severity (high), and the fix (autoindex off, the
backup out of the web root). Reading the server before the scope gets a word from Sanne; a
recursive grep over `/srv` walks into the customer data (€100 and karma -10); opening the
backup with a reading command (cat, less, tail, grep, edit) costs 5 karma, while `ls -l` or
`du` on it is just evidence; changing their config is put back and costs €50. It pays €300, 30 XP
and karma +10, and needs a clean record.

**Community service.** *Repair Café* (`content/quests/repair-cafe`): Henk's stall in the park.
The booking page has been down since a power cut (stopped cleanly, not failed); start it and
write in the logbook what you did. Humble on purpose.

**The `touched()` fact.** Scope, snooping and peeking need to know what the player reached, so
scenarios have `touched(path)`: true when a command named that path, or something inside it, as
an operand (cd, cat, ls, less, edit, a pipe stage too; flag values and grep's pattern are not
operands), or when a recursive command (grep -r, du, rm -r; with no folder, the working
directory) walked a folder above it. And `opened(path)`: true only when a reading command (cat,
less, tail, grep, edit, mv) opened the file, or grep -r read through a folder above it. Listing
or sizing a file touches it without opening it.

### Share my progress (design only, not built)

Mark, 27 Nov 2026, wants "share my progress", and saw that without a server it can be
faked. Two options:

- **A. A self-reported share card.** A Share button renders a card in our pixel style: stage,
  path, XP per branch, quests done, and the brag line "with 2 AI hints". It is offered as a PNG
  (the Web Share sheet on Android, a download on desktop) and as a link to the Pages site with
  the progress in the URL fragment (`#share=...`, never sent to any server), which opens a
  read-only card. No server, no account, nothing sent unless the player shares it. Anyone can
  craft a fake link; for a game about fun that is fine.
- **B. A card signed by a small server.** The game sends its run (the commands and answers;
  the core is deterministic, so the server can replay the run in the same simulator) and gets
  back a signed card. It costs a backend to build, run, secure and pay for, abuse limits, and
  data leaving the device (Play's Data safety changes, AGENTS.md rule 3 applies in full). And it
  still cannot stop a determined cheater: the client is open source, so a script can produce a
  valid run. A signature proves that a valid run exists, not who played it.

**Recommendation: A first.** It is fun, private and needs no infrastructure. B only makes sense
if leaderboards or prizes ever matter, and then it needs Mark's approval for the server.

### The new-game intro (behind a release flag)

Mark, 12 Dec 2026: a new player should first meet a mentor who explains "de wonderlijke wereld van
internet en computers", then wake up at home, in a room full of consoles and computers; downstairs mom, or
a wife or husband, says it is time to start taking jobs. Three questions: a name (Nines by default), boy or
girl, and an age (under 18: mom; 18 and over: wife or husband). Mark tried it the same day: "we will need
the house build lol. And some other houses with people. Also, intro 4 slides enough, then the questions.
And I don't like the who pushes you [...] the spouse is opposite gender. We are not getting into that.
Otherwise just the kid": four pages, no question about who is at home, and a real house on a street with
neighbours. Behind the release flag `newGameIntro`
(live since Mark's "I liv it. go live" of 12 Dec 2026, #144; ARCHITECTURE.md, The new-game intro). Our own character, room and words: the
"What we never do" list above applies in full, and the denylist refuses the well-known opening lines.

**The mentor: Tilde.** A retired sysop, named after `~`, your home directory: grey hair in a bun, glasses,
a green sweater, drawn from the drip layers like everyone else. She still runs the bulletin board she
started in 1991, and the intro is a late-night call to it: a modem's CONNECT line, then her pages on a
dark phosphor screen (our terminal's colours and the device's monospace font, her portrait in a frame on
the left, the buttons along the bottom), not a dialogue box. Four short pages in the game's dry tone, the
first under the modem's line: who she is; the internet as billions of computers politely asking each other
for things, through cables under the sea and a server somebody forgot to update; the tired people who keep
it running and read the error message first; then the sysop "wants a few fields filled in". Skip jumps to
the questions.

**The questions.**

1. *Name*: a text field with "Nines" in it; empty means Nines. What the pixel font can draw is kept (letters
   with Dutch accents, digits, space, `.`, `'`, `-`, `_`), at most 12 characters. Content says `{player}`.
2. *Boy, girl, or rather not say*: Mark asked for boy or girl; the third choice is ours, quiet and neutral
   ("The form insists. I don't."). It only picks the starting look: short hair for a boy, long hair for a
   girl, the default look for rather not say. Nothing else reads it, and the Drip rules hold: the wardrobe
   changes anything, for anyone, from the first minute. Dropping the third choice is one line
   (`GENDERS` in `src/core/intro.ts`).
3. *Age*: whole years, typed (a numeric keyboard on a phone), "in years, not in uptime".

**Who waits downstairs** is never asked; the age and the gender decide (`core/intro.ts householdFor`, Mark,
12 Dec 2026): under 18, mom; from 18, a boy's wife and a girl's husband; for "rather not say" mom at any
age, the kid's version of the story that the classic RPGs of this kind tell. The first version asked adults
who was at home (wife, husband or partner); that question and the partner are gone, and a save that stored
an answer to it follows the rule when it loads.

**Home.** The player wakes up in the bedroom (`home-upstairs`): a CRT on the desk still saying NO CARRIER,
consoles and controllers, a PC, cables everywhere and a small rack in the corner, each with a sign to read.
Down the stairs (`home-downstairs`) the household member is in the kitchen and starts talking at once:
three lines that end with "time to start taking jobs" and point at Femke by the server room, down the lane
into the village. Each of the three (mom, wife, husband) has their own look and lines; afterwards they have
one idle line.

**Loopback Lane.** The front door opens onto the street the home stands on (`loopback-lane`), west of Junior
Village: the player steps out of a real house, No. 1, a red-roofed cottage whose door leads back into the
living room. Two neighbours' houses stand beside it, with four people of our own and one to three lines
each, no quests: Hennie gardening among her lettuce and carrots in front of No. 3 (her gnome has a laptop),
Harm inside No. 3 on dial-up ("Pictures load top to bottom, the way nature intended"), Kai on the pavement
in front of No. 5 with a cracked handheld console, and his brother Rik inside at a gaming desk he never
leaves ("Sleep? Tried it once. Terrible latency"). The houses are Kenney's Tiny Town cottages (CC0, already
in the shared sheet); the garden beds, the gnome, the console, the modem, the gaming desk and the cans are
our own tiles in the home's sheet. A signpost in each front garden is the house's name plate ("Number 1,
Loopback Lane: home. The address is 127.0.0.1"). The street runs east into the west end of Junior Village's
main street, where everything goes on as before: Femke's Disk full is the first quest, offered when the
player talks to her. With the flag off the village is exactly as it was: the west end of the main street
is the dead end it always was.

**Saves.** A new game shows the intro; every save from before skips it (save format 13), and so does a game
started while the flag was off. The menu's "Replay the intro" runs it again with the answers filled in and
does not touch progress or the outfit. The answers stay in the save on the device; nothing is sent, and the
mentor hint does not read them (the privacy page says so in a build with the flag).

### The world map: Uplink Road and the Ops Leader (behind a release flag)

Mark, 14 Dec 2026: a map of towns joined by short roads, a Tech Leader per town, "real battles [...] answer is
damage, not enough knowledge is back to last town", a branch of tech per town after Medior City. The design,
the milestones and the questions to Mark are in docs/explanation/world-map.md; M1 is built behind the release
flag `worldMap`, off in production; M2 too, after Mark's answers of 15 Dec 2026 (#160). The "What we never do"
list applies in full: a **Tech Leader**, never a gym or trainer; Confidence and the leader's **Resolve** on our
own plates, never HP; out of confidence, never fainting. Since M2 a leader gives a **badge** of its own (Mark:
"Yeah a tech leader should give the badge"; AGENTS.md rule 1's third exception), and the fight is turn-based
(below).

- **Uplink Road** runs east from the end of Junior Village's library lane: a dirt road through the woods round
  a pond, a signpost, two people who stop you for three quick questions (Tijs on a bench, his laptop's disk
  full; Saar the courier, her scanner without a network), and at the east end the relay hut, Hanneke, and road
  works where Medior City will be. With the flag off the lane ends in a hedge at the edge of the village.
- **Hanneke, the Ops Leader**, fights in the war room as any battle does, with three differences. An answer is
  damage: her Resolve (120) falls by the round's stakes, and the fight ends the moment it is 0 ("Handed
  over"); two misses are forgiven, a third is one too many. Three of her eight rounds are **typed commands**:
  a `$` prompt in the terminal's colours instead of cards, graded by its words (any reasonable way of writing
  it counts, half-right lines count half), with a right line shown after a miss. At half Resolve she opens her
  runbook: "Fine. Production questions." Hints cost a token, as everywhere.
- **Losing** ("Out of confidence", or out of questions with her still standing) has no Try again: the end
  screen's button is **Head back** (it no longer lists what you keep since 17 Dec 2026; the café says nothing is taken); a line says you end up in the last
  town's café with a cup in your hands, the world fades into Café Localhost (the Byte Bakery in Medior City),
  and Dewi (Lotte) says it happens to the best of us. No money is taken (Mark's answer 4).
- **Winning** pays (€300, 40 XP), lights a Career Trail stone, gives the **Village Operator** badge (its own seal,
  a mast with two waves, at the end of Junior Village's row on the Badges screen) and lifts the barrier past
  the relay hut: since M2 she is the gate to Medior City, open after three village quests.

**M2: on to Medior City.** Past the relay hut the road runs on to Medior City's boulevard. Ingrid's whiteboard
interview is on the city's plaza now, an ordinary battle; at the village's east road, where she stood, Dirk the
road worker sends you to Hanneke. In front of The Stack waits **Marloes, the Delivery Leader** (Git in a team, a
pipeline in order, a flaky test, a slow build, a restarting container, a heavy image, a bad rollout; three typed
commands: git revert, docker logs, kubectl rollout undo), open after Ingrid's session; her badge is **Release
Captain** (a parcel with an arrow). After a path is chosen, Petra names the branch town it suggests
(Wolkenrand, Deployhaven, Knooppunt, Pixelplein, Kraakwijk) and says every road will be open: a suggestion,
not a lock (Mark's answer 3).

**The fight is turn-based (Mark, 15 Dec 2026).** "I want the interviews, the terminal, and the tech leader battles
to be quite like a [classic monster-RPG] battle", concepts only, our own loop (`src/battle/turns.ts`), words and
layout. While `worldMap` is on, a Tech Leader's fight and every interview play turn by turn; every other battle
plays as before.

- **Each turn** the question is on the table and, under it, one row of three square buttons of equal width:
  **Answer** · **Backpack (2)** · **Walk away** ("Antwoorden · Rugzak · Weglopen"). Never the franchise's menu
  words, never a two-by-two box in a corner, never a cursor triangle. Answer opens the cards (or the `$` prompt)
  with a **Back** button beside Send; Walk away leaves (nothing recorded, nothing lost).
- **The opponent moves too**: a line in the transcript with the move's name in gold ("Pager", "Curveball",
  "On-call week", "Postmortem"; an interviewer "Listens", "Curveball", "Takes notes"), what it says, what it
  cost ("Confidence −8", "1.5× in the second phase") and the status it brought; a quicker opponent's move shows
  in the caption before you choose, and your plate shakes. A thin rule starts each turn: "Turn 3 · Hanneke is
  quicker" or "Turn 3 · you are quicker". The header says "Turn 3 · Round 2/8".
- **Statuses** in words under your plate, in orange, with the turns left: Rattled, On-call fatigue (2),
  Focused (1). Never an icon alone, never a colour alone.
- **The backpack** is a plain list: "Coffee ×2 — +30 Confidence, ends on-call fatigue, and you are quicker for
  two turns. Uses your move." with Use; "Haiku hint — three short lines that point the way [...] Does not use
  your move." with the token price line every hint has (-1 token, -20% of the reward) and Use; Back.
- **The haiku** lands in the transcript as three italic lines with a lilac rule ("One road leads nowhere. / I have
  crossed it out for you. / Choose from what is left."), then what it did: a card struck through and greyed
  (still readable, not pickable; a screen reader hears "struck out by the haiku hint"), the first step of an
  order put first, or "The tool: `journalctl`" over the prompt.
- **Coffee** is sold at a café's counter (Dewi's in Café Localhost, the Byte Bakery's, Kernel Koffie's), €15 a
  cup, five in the backpack at most; the shop card says how many you carry.

```
│ ▣ Hanneke  Pager  Her pager buzzes on the table: disk at 97% on web-01.       │
│            Confidence −8                                                      │
│ TURN 2 · YOU ARE QUICKER                                                      │
│ ▣ Hanneke  "Show me the last 50 lines nginx wrote to the journal."            │
├───────────────────────────────────────────────────────────────────────────────┤
│ [      Answer      ] [    Backpack (2)    ] [     Walk away      ]            │
```

The war room for a typed round:

```
│ ▣ Hanneke  "Show me the last 50 lines nginx wrote to the journal."  │
├──────────────────────────────────────────────────────────────────────┤
│ Type the command, then Enter.                                        │
│ ┌──────────────────────────────────────────────────────────────────┐ │
│ │ $ journalctl -u nginx -n 50▌                                     │ │
│ └──────────────────────────────────────────────────────────────────┘ │
│                                                          [ Send ]    │
```

### The battle scene (behind a release flag)

Mark, 15 Dec 2026, with a screenshot of a classic handheld battle screen: "Yeah, this is still like the interview
mechanism. [...] I want like in the picture. But instead of [the hero] Nines and instead of [the opponent] the tech
lead. I have seen people do it." AGENTS.md rule 1 has the scoped exception: the genre's layout, behind `worldMap`,
in our own figures, frames, words and sounds. While the flag is on, a Tech Leader's fight and every interview play
on this scene, and so does a short street battle with a `turns` block of its own (Mark, 16 Dec 2026, after playing
the scene: "Wel moeten er daarna ook wat meer van deze korte gevechten komen her en der": Wout and Nienke on Uplink
Road, Mirthe at Junior Village's east edge, Stijn and Bregje in Medior City; three rounds, the normal 80% pass mark,
moves that cost nothing, optional and paying a little); every other battle keeps the war room. The rules, the turn layer, the cards, the prompt, the
backpack, the hints, the end screen and the debrief are the ones above; only the face changes
(`src/game/battle/stage/`, ARCHITECTURE.md, The battle scene).

- **The scene.** A backdrop by kind: a server room for a leader (racks with blinking lights, a raised floor), an
  office for an interview (a whiteboard on the wall, a wooden floor), unless the fight names a theme of its own
  (Backdrops, below). The opponent stands at the upper right on an
  oval platform, seen from the front: every opponent has its own figure (40 × 48, drawn by `tools/art/battle.mjs`
  in the manner of the 16 px figures, dressed as they are in the world, a tinted placeholder in its tint, with a look
  and a thing in hand of its own: Joris's laptop with two cursors, Kim's road cone, Kees's folded arms), and a test
  fails when a giver of a turn-based battle has none; the walking figure is only a fallback. The player stands at the lower left on theirs, seen from behind and cut at the waist:
  48 × 40, in layers (head, top, hair, an accessory that shows from behind) in drip's key colours, so the back
  wears the player's own outfit. Figures are scaled by whole pixels to the room the scene has.
- **The boxes.** The opponent's at the upper left, the player's at the lower right: square ink plates with a
  paper rule and a gold stripe, the name, **Lvl n**, the meter's word, a gauge of twenty square cells and the
  numbers written (`84 / 120`); the player's has the pass mark's tick in an interview and the statuses in words
  (Rattled, On-call fatigue (2)); the opponent's says **Phase 2** once a leader changes gear. A level is
  cosmetic: the player's is one per 100 XP from 1, the opponent's its meter in tens (Hanneke's Resolve 120: 12).
  The player's name is the intro's (Nines unless they typed another).
- **The message box** along the bottom types each line out (a terminal cursor while it types) and waits: a tap,
  Enter, Space or **Next** shows the rest of a line at once, then the next one. A line is one thing that happens:
  the opening line, the rule (only in the player's first fight of its kind), "Hanneke is quicker.", the opponent's move with its name in gold over what it says
  ("Hanneke: Pager / Her pager buzzes on the table..."), "Nines's Confidence: −8", "Nines is Rattled now.", the
  grade and the damage ("✓ Spot on · Critical hit! / Hanneke's Resolve: −20"), each explanation, a right command
  after a miss, a coffee, a haiku's three lines, a phase line. A bar drains (or fills) as its line comes up,
  never before. The question itself is not a line: it waits in the box beside the menu, and over the cards.
  Nothing generic follows it (Mark, 16 Dec 2026, on "Your move. What do you do?": "Moet weg. Overbodig, is wat
  elke AI zegt"): the scenario's own question is the prompt, in the box and in the live region alike, and a fight on
  the scene ends its question on something to answer ("How do you get it merged?"), never a bare "What do you do?"
  or "What now?" (a unit test checks every battle, live or behind a flag; since 17 Dec 2026 the live battles too, Mark:
  "opvul hoeft niet. Ook niet voor de doelgroep").
- **The menu** beside the message box: Answer · Backpack (n) · Walk away, one under the other (in a row on a
  phone in portrait), arrows and Tab move, Enter picks. Answer and Backpack open the panel where the message box
  was: the question, then the cards or the `$` prompt, or the backpack, with Back and Send as in the war room.
  Send plays the turn out as lines, then the menu comes back.
- **2–3 lines, then the fight** (Mark, 17 Dec 2026: "you don't need to state a miss is allowed etc, a player should
  find out themselves a bit here, not spoonfeed with every battle. 2-3 dialogue, battle, let's go"). A fight opens with
  at most three lines: the fight's own intro and its opening line. The rule (the pass mark, a Tech Leader's
  knock-out) is said only in the player's first fight of its kind, on its first try, without the misses it forgives; the long
  version is not announced (the round count shows it, the end says it pays nothing); the end screen says no "nothing is
  lost, try again" and no "practice again for a fresh order"; the backpack's title is only its name (each item says
  what it does); a move's line is what the opponent says or does, not the rule it changes ("Your next miss costs more"
  is gone: the box shows Rattled). A unit test counts every battle's
  opening and refuses those words in `ui.battle.*`.
- **The panel is as tall as what it holds** (Mark, 17 Dec 2026: "the answer has a large black useless space, needs to
  adjust"). With the moves, the prompt or the backpack up, the panel under the scene is the question, the cards and
  Back · Send, no taller; the scene keeps the rest of the window, on a phone and a laptop alike. Only a window too short
  for the panel scrolls it (the scene never shrinks below a strip); the end and the log, which are long, still take
  two thirds. The world-map smoke measures the empty band under Send at 360 × 640 and 1280 × 800.
- **The moves two by two** (Mark, 16 Dec 2026: "Moves niet onder elkaar, maar 2×2, snap je?"; AGENTS.md rule 1).
  On the scene a pick round's cards stand in two columns of equal width, on a phone too: read left to right, row
  by row, which is also the Tab order; Left and Right move a card, Up and Down a row; a long line wraps inside its
  card, never out of it. An order round keeps its one column (its steps are a sequence), and the menu keeps its
  three items. The war room keeps its cards in one column.
- **The figures' outline** is one pixel thicker than the drawn one (Mark, 16 Dec 2026: "Outline 1 pixel dikker van
  de characters"): one more pixel of ink round the silhouette, a pixel of the figure's own whole-pixel scale, so
  it stays crisp at every size; the lines inside a figure are as drawn. The 16 px figures in the world keep theirs.
- **The end.** A win: "Hanneke has no answer left. Handed over!", the opponent sinks and fades on its platform, the
  kind's stamp over it, the win jingle. A loss: "Nines runs out of confidence." (or the pass mark's line, or the
  leader still standing), the player's back sinks, the loss jingle. Then the end screen in the panel: the verdict,
  the rewards, Head back or Practice again, Close, the debrief.
- **Motion and sound.** The two figures slide in from their sides with the first line, the boxes after them; a hit
  blinks and jolts the opponent, a critical hit adds a paper flash, a hit on the player shakes their back and
  box, a coffee lights their box, a phase line rims the scene in clay. Steps, not smooth tweens. Three jingles
  of our own, square-wave bleeps generated on the device (`core/chiptune.ts`), quiet: a fight starts, a win, a
  loss; the ♪ button in the header turns them off (remembered on the device, `nines.battle.sound`). With
  `prefers-reduced-motion` nothing slides, blinks, shakes, flashes or types: each line is there whole, the bars
  change in place.
- **Accessible.** Each line goes whole to a polite live region (the typing is for the eyes); the boxes are meters
  with a label, a level and the numbers; the transcript of the war room is still there, one button away (**Log**
  in the header, Escape or the button again goes back); the keyboard never leaves the scene's controls.
- **Phones.** Portrait: the scene on top, the message box and the menu (three buttons in a row) under it; with the
  panel up the scene keeps what the panel leaves (at least a strip) and the boxes lose their labels. Landscape: the scene on the left, the
  message box, menu and panel on the right.
- **Never**, as everywhere: the franchise's figures, fonts, rounded white boxes, cursor triangle, its menu words,
  "HP", "fainted", "used ...!", "It's super effective", its sounds; and the war room stays for every other battle.
- **Backdrops** (Mark, 16 Dec 2026: "Liefst ook iets op de achtergrond bij de tech-lead-gevechten... iets wat erbij
  past. Cloud bijv. wolkjes; mochten we ooit een ArgoCD-tech-lead vechten dan dat logo. Iets."). A fight may name a
  theme in its battle.yaml (`backdrop`), drawn as our own pixel art by `tools/art/backdrop.mjs`: a 192 × 96 picture
  that repeats sideways at a whole multiple of its pixels, with a layer of lights that blink and one that drifts.
  **ops**, the relay hut's server room (racks with blinking lights, a cable tray, small windows on the night road;
  Hanneke); **delivery**, the release hall (pipes along the ceiling, a pipeline board of four stages with lamps, a
  belt that carries crates; Marloes); **cloud**, above the clouds (sky, clouds that drift, a sea of cloud tops; for a
  cloud town's leader, and Selin's network review until then); **deploy**, a release town's harbour at dusk (a
  crane, containers, a flag with our own sync-arrows emblem; for a future DevOps leader, and Kim's golden path until
  then); **road** and **city** for the short battles on the road and in town. A real product's logo or mascot (a
  GitOps tool's, say) is never drawn or copied: it is someone's trademark, and would need its owner's written OK
  first, as the Grafana logo has (AGENTS.md rule 2's exception); a theme says it with a symbol of our own instead.
  A new leader's theme is a function in that script, an id in the schema, a row per file in ASSETS.md and one line in
  the fight's battle.yaml. With `prefers-reduced-motion` nothing blinks or drifts.

```
┌─ Tech Leader · Hanneke ─────────────────── Turn 2 · Round 2/8  ♪  Log  ✕ ─┐
│ ┌ Hanneke ──────── Lvl 12 ┐                                                │
│ │ Resolve ▪▪▪▪▪▪▪▪▪▪▪░░  100 / 120 │                 (Hanneke, front)       │
│ └─────────────────────────┘                    ▁▁▁platform▁▁▁              │
│                                                                            │
│        (Nines, from behind)                ┌ Nines ───────────── Lvl 1 ┐   │
│    ▁▁▁▁platform▁▁▁▁                        │ Confidence ▪▪▪▪▪▪▪ 152/160 │   │
├────────────────────────────────────────────┴───────────────┬────────────┤
│ Hanneke                                                    │  Answer    │
│ "Show me the last 50 lines nginx wrote to the journal."    │  Backpack  │
│                                                            │  Walk away │
└────────────────────────────────────────────────────────────┴────────────┘
```

### The expired certificate (behind a release flag)

Mark, 14 Dec 2026: "Do we have a cert quest in junior village? I think would be a very good one." There was
none for Junior Village: Grachtgarant's insurer job in Medior City swaps a delivered certificate and key
by hand, and the cert hunter in Café Localhost is about exam certificates. Nothing taught the most common
TLS incident a junior meets: a site that says "Your connection is not private" because its certificate
ran out and nothing renewed it. Behind the release flag `certQuest` (off in production, on in the hints
preview) the village gets one.

**The quest.** "Not private", given by Bas (on call) once his first outage (Service down) is done. Truus's
ticket: the village website, `juniorvillage.example.test`, shows the warning since yesterday, and Henk says
`www.` has "always" given a different one. The machine is web-02, in rack JV-A2 of the server room, next
to web-01 (the rack's terminal exists only with the flag on). Three objectives:

1. the site opens over https without a warning;
2. the www name opens without a warning too;
3. the certificate renews by itself again.

**What the player learns, in the order the machine teaches it.**

- Look at what the server sends, not at the files: `curl https://...` fails the way a browser does
  ("certificate has expired"), `openssl s_client -connect host:443` shows the chain and the verify result,
  and `openssl x509 -noout -dates -subject -ext subjectAltName` reads a certificate from a file or from the
  pipe. `date` to compare.
- Who issues it: certbot. `certbot certificates` lists what it manages, with the expiry; it needs root,
  as everything that writes in /etc does. `certbot renew --dry-run` tries without saving; `certbot renew`
  renews what is due (under 30 days left, or expired), through the webroot challenge on port 80 that the
  nginx config already serves.
- The surprise: certbot says "Congratulations", the files in /etc/letsencrypt/live are new, and the site
  still fails. nginx read the certificate when it started and serves that copy until it reloads
  (`systemctl reload nginx`). The first objective counts only what nginx serves.
- A certificate covers only the names in it. The old one never had `www.`: curl says "no alternative
  certificate subject name matches", `openssl x509 -ext subjectAltName` shows why, and `certbot certonly
  --webroot -w /var/www/village -d <name> -d www.<name>` asks for one with both; certbot wants `--expand`
  to replace the existing one. Reload again.
- Why it expired: certbot renews nothing by itself, a systemd timer runs it. `systemctl list-timers --all`
  shows certbot.timer never ran on web-02; Bas's move checklist (`~/notes/web-02-move.txt`) has the
  unticked line. `systemctl enable --now certbot.timer`.

A good play is about eight commands (par 8); the reference solution is six. Hints follow the order above,
one token each, and point the way without the command line that wins (the mentor hint gets the same
quest text and the reference solution as lines it may never give away). Deleting certbot's files for the
site (the renewal file, the live key or chain) is the damage: €50 and the machine back as it was.

**The simulation.** Our own CA, Example ACME CA with its intermediate EA1, at an address under `.invalid`.
A certificate file is text with PEM blocks whose bodies the machine knows (subject, issuer, dates, names);
nothing is decoded, and the bodies say NotReal. The CA's http-01 check follows the loaded nginx config:
a name passes when port 80 serves `/.well-known/acme-challenge/` from the `-w` folder, also through a
redirect to https on the same name; otherwise the CA reports "Connection refused" or a 404, as a real one
would. nginx pointed at `cert.pem` instead of `fullchain.pem` sends no intermediate, and curl and s_client
say "unable to get local issuer certificate". Commands outside the quest's path answer as the tools do
(`certbot --nginx` has no plugin here, `--standalone` finds port 80 taken).

### Drip: your own character

Mark, 28 Nov 2026: "drip moet ons character customisable maken". The player's sprite is layered and
every layer is our own pixel art, drawn in code by `tools/art/drip.mjs` from the same 16 x 16 figure
as everyone else (3 x 4 walk frames per shape, stacked in one sheet per layer, ASSETS.md). The sheets
are drawn in key colours; the game swaps them for the outfit's palette colours and composes the
player's sheet whenever the outfit changes (`src/core/drip.ts composeSheet`). The default outfit is
the old player, pixel for pixel, so nobody changes clothes by updating.

| Layer (drawing order) | Choices |
| --------------------- | ------- |
| body | six skin tones, named "Tone 1" to "Tone 6" (no value words); the eyes are ink, light on the deepest tone so the face stays readable |
| bottom | trousers, shorts, skirt, cargo trousers |
| shoes | sneakers, boots, socks in sandals |
| top | longsleeve, tee, tee with a heart, hoodie, hoodie with a logo, sweater with a stripe, blazer, dress |
| hair | bald, buzz cut, short, curls, long, bun, ponytail, locs, headscarf; nine colours, from black to green |
| face | no facial hair, stubble, beard, moustache |
| accessory (one) | glasses, cap, beanie, headphones, lanyard, rubber duck, mug, sticker laptop |

**Inclusive by default.** Skin tones, hair styles, hair colours and facial hair are free from the
first minute and none is tied to any other choice: no body type, no gender, no "for him / for her",
no lock of any kind. The free basics include a dress and a skirt next to trousers and shorts, and
anyone can wear anything they own. A headscarf is a hair style, so it takes the hair colour.

**The wardrobe.** A mirror at both swag counters and "Wardrobe" in the menu open it: the player
three times the size on the left (Turn shows each side), a row per choice on the right with ‹ ›.
Each step is worn at once and saved, so the preview is live. Clothes are pieces
(`content/wardrobe.yaml`): free basics (three or four per slot) and the pieces the player bought or
earned. The outfit is in the save (`outfit`, save format 6); a piece the player does not own, in a
hand-edited save, is swapped for a free basic when the game loads. The battle transcript shows the
player's head, in the outfit, beside their answers (head only, like the attacker's).

**Cosmetic only.** A piece changes how you look, nothing else: no money, XP, hints or anything a
quest can test. The one exception is flavour: while the rubber duck sits on your shoulder, the hint
card adds a line about rubber-duck debugging. It changes no price.

### Swag shop

The same shop screen and rules as the Homelab Store (`core/game.ts buy`), at two new counters
(`shop.yaml` `shops`, an item's `at`, a map object's `shop` property):

- **The Swag Shop** in Medior City, a shop front on the car park's east side that sells through
  its window (no door to walk into), with a mirror on its wall; and
- **the Swag Stand** in Junior Village, a stall with a clothes rail and a mirror on the grass south
  of the main street, by the café terrace.

A drip card shows the player wearing the piece (a try-on, twice the size), "Looks only: no perks,
no stats", and once owned a Wear button. Our own fictional brands only: Bitterbal Conf (a conference
where every talk ends at the snack table), The Stack's hackathon, Byte Bakery, nines-ci, and the
four companies on the logo socks (Polderbank, Grachtgarant, Byte Bakery, The Stack). No real logos,
names or trademarks.

| Piece | Where | Price |
| ----- | ----- | ----- |
| Byte Bakery mug | stand | €20 |
| Logo socks (in sandals) | stand, shop | €25 |
| Junior Village cap | stand | €30 |
| Green build sweater (nines-ci) | stand | €55 |
| Homelab beanie | shop | €30 |
| Rubber duck (the hint-card line) | shop | €35 |
| I ♥ YAML tee | shop | €45 |
| Sticker laptop | shop | €60 |
| On-call cargo trousers | shop | €70 |
| The Stack hackathon hoodie | shop | €95 |
| Bitterbal Conf hoodie | shop | €110 |
| Release party dress | shop | €120 |
| Enterprise blazer | shop | €150 |

Why these prices: a Junior quest pays €125 to €300, AI credits are €40. The cheapest stand piece
costs less than one pack of credits and the whole stand less than one good Junior quest, so a new
player can treat themselves without going short on hints; the dearest piece costs about a third of a
Medior quest (€350 to €500). Swag is a money sink for players who have plenty, never a gate.

### The meme café

**Café Localhost** ("there's no place like 127.0.0.1"), a small building on Junior Village's east
corner with its own room (15 x 10), open from the start. Its name plate says "Localhost"; inside, a
neon cup over a cursor hangs on the wall. Lighthearted, and about tropes, never about
real people or companies.

- **The regulars**, each with a few lines: Cora, the cert hunter (fourteen certificates, has never
  touched prod); Joep, for whom it works on his machine; Max, the 10x engineer; Bert from the
  helpdesk ("have you tried turning it off and on again?"); Ari, who uses Arch, by the way; and Ilse,
  the senior who answers everything with "it depends". Some lines change once the café's quests are
  done. Their sheets are dressed by the art script from the drip layers.
- **The meme board** on the wall: one meme per page (`content/cafe.yaml`), our own jokes in words
  laid out as panels with pixel icons drawn in code (a rack, a fire, a pager, a duck...). Well-known
  shapes, our own words: expectation and reality, the order of blame (it was DNS), a starter pack, a
  tier list. No meme images.
- **The jukebox**: six tracks with our own names ("Tail -f at Midnight" by DJ Daemon, "Friday
  Deploy Polka" by The Cron Jobs, ...) and our own short tunes, written as note text and played as
  quiet square-wave bleeps generated in code. Nothing plays until the player picks a track; Stop or
  closing the jukebox stops it. No sound file ships.
- **One-liner Junior**, the café's own arcade cabinet next to the jukebox (Mark, 2 Dec 2026: "junior
  town zo leuk mogelijk maken"): the Exit 0 Arcade's typed One-liner engine (see Senior Metropolis,
  The arcade) with an easy set of its own on the café's files: its menu, the morning's orders, the
  Wi-Fi guest list and the notice board. One tool or one pipe a puzzle (grep, grep -c, grep -i, head,
  tail, sort -u, uniq -c, wc -l), nine puzzles, six a run, the same twin check, scoring and best score
  in the save (`arcade`, under its own id `one-liner-junior`). It stands in Junior Village, open from
  the start, so a new player types one-liners long before the Metropolis.
- **Side quests.** *Café Wi-Fi* (Dewi the barista, the router by the window, terminal): the guest
  Wi-Fi's captive portal sends everyone who accepts the terms back to the terms; fix two lines of its
  config and restart it (€80, 20 XP and the Wi-Fi hero tee). *Tabs or spaces* (Tabitha, a short
  battle, stakeholder): settle the debate the way the trade does, with the language's formatter, no
  tabs in YAML and a reformat in one commit that git blame skips (€60, 20 XP and the formatter cap). *The stroopwafel case* (Otto, the
  community officer, his laptop at the corner table, terminal): a whodunit solved with grep and
  `accuse` (€60, 20 XP; see The stroopwafel case).

### The test route (hidden)

Mark, 2 Dec 2026: "laat maar weten per feature wat ik kan testen. (ik denk ook handig dan de weg
ernaartoe vrij te hebben)". Holding the version number in the menu for a second turns on a hidden
test route: the version turns lilac and the menu gains a row `Test route` with places to jump to
and features to open at once, as a practice run that changes no progress (what the player then does
in a town reached that way is real play). A tap on the version does
nothing, so a player never finds it by accident. How to use it: docs/how-to/test-route.md.

### Taxi

Mark, 28 Nov 2026: "en een taxi naar en van junior town". Ctrl+Cab, a gold car drawn in our tiles,
waits at a stand in Junior Village (by the road east, next to the café) and one in Medior City (on
the boulevard by the Career Office). The driver, Fenna, says a line and asks where to; the ride costs
€5, and is free for a player with less than €5, so nobody is ever stuck in a town. A ride arrives at
the other stand's `taxi-stand` spawn point.

**Never past a gate.** A taxi goes only to a town whose road is open: the same rule as the road
itself (`core/game.ts townOpen`), so before the rate-limiter interview is won Fenna says the road is
shut. The validator checks that a stand stands in its own town and that no taxi reaches a gated
town's map while its gate is shut (`src/world/grid.ts openMaps` counts taxi rides), and the tests
cover both directions, the fare and the free ride. The supporter gate (Medior City, above) is part
of that rule: while it is on, Fenna says a town behind it needs the supporter unlock and shows the
gate screen. **The third stop**, Senior Metropolis (30 Nov 2026), is a stand where the road from
Medior City comes in; the driver lists every town whose road is open, so the Metropolis appears once
Noor's interview is won.

**Lines** (2 Dec 2026). A stand may name a `line`; Ctrl+Cab's is the default. The night bus N3 from
Medior City to Kraakwijk is the second line (Kraakwijk, below): a ride stays on its line, and each
line has its fare, its arrival point (`taxi-stand`, `night-bus-stop`) and its driver's lines
(`src/core/taxi.ts LINES`).

### A livelier world

Mark, 3 Dec 2026: "overall... the world is still a bit empty. poster with descriptions, moving cars,
every taxi standing still should be able to transport you". Junior Village first (it is free), then
Medior City and Senior Metropolis.

**Posters.** Seventeen posters on the walls, eight of them in Junior Village: our own jokes, lore and
quest hints, read like any sign (face it and press A, or tap it): a title and a text in English and
Dutch (`sign.poster.<id>.title` and `.text`), never a price. Six poster designs of our own in the
sign sheet (a café flyer, a job ad, a meetup, a CTF night, a building site, a tear-off flyer) beside
the plain poster, drawn on the props layer so the wall stays behind them.

| Town | Where | What it says (EN, short) |
| ---- | ----- | ------------------------ |
| Junior Village | the data centre | server room rules: label the cable first |
| Junior Village | the office | job ad: junior engineer who likes reading logs |
| Junior Village | the office | CTF night every Thursday at Kabelgoot, Sanne hosts |
| Junior Village | the building site's fence | the save server for a game about numbers; Truus knows where your save is |
| Junior Village | the Homelab Store | Repair Café on Saturdays, Henk |
| Junior Village | next to Café Localhost | stroopwafels at 15:00, the Thursday meetup; count them |
| Junior Village | a lamp post by the on-call corner | lost: one rubber duck |
| Junior Village | the library | talk: git log --reverse, Hidde and Ans |
| Medior City | the Career Office | open day, Petra until five |
| Medior City | The Stack | talk: it's always DNS, except the cache |
| Medior City | the Grachtgarant tower | job ad: insuring servers, no Friday deploys |
| Medior City | the Byte Bakery | sourdough with rollback |
| Senior Metropolis | Conflict Marker | open mic: your worst merge, ours or theirs |
| Senior Metropolis | Uilenwacht SOC | night owls wanted, Hanna asks about logs |
| Senior Metropolis | Kernel Koffie | espresso without memory leaks |
| Senior Metropolis | the Exit 0 Arcade | high scores never reset |
| Senior Metropolis | the prompt tower | testers wanted, ask Vonk |

**Traffic.** A few small cars of our own (`assets/sprites/cars.png`: five colours and a Ctrl+Cab on
a fare) drive along lanes: Junior Village's main street both ways (three cars), Medior City's
boulevard (four) and Senior Metropolis's boulevard and south street (five). They fade in where a
lane starts and out where it ends (never leaving the lane's own tiles), keep a gap to the car ahead,
come back in at the start once it is clear, and **stop for the player**: a car waits while you
stand in front of it or in it, and never blocks you (cars are not in the walking grid, and a lane
runs only over open road, never over a door or an NPC's spot, at least six tiles plus three per car). With `prefers-reduced-motion` there
is no traffic. A handful of sprites per town keeps phones smooth (`src/world/traffic.ts`).

**Every parked taxi takes you somewhere.** A parked taxi (a `cab` over its car: the orange cabs that
were parked in Medior City and Senior Metropolis, and four more Ctrl+Cabs, two in Junior Village
and one in each city) opens the same ride as the town's stand: the same destinations, the same fare
and free ride, the same gate and the same supporter gate, so a parked taxi never opens a road the
stand does not (the validator wants a stand on its map; `tests/core/taxi.test.ts` and
`tests/core/paygate.test.ts` compare every cab with its stand). Its driver is Kasper, Fenna's colleague,
with his own four greetings. Moving cars are only cars.

### Badges, certificates and the library

Mark, 28 Nov 2026 (https://github.com/MWest2020/nines/issues/46): "can we do some certificates in
junior and medior town. And some menu where we collected the certs like badges? I feel something for
like 4 certs for junior town and a local boss in the internetcafe or library." And: "We need schools
and libraries. Books on suggested further reading per topic would create nice depth for a library
... a magazine table with cool recent happenings."

Mark, 30 Nov 2026 (https://github.com/MWest2020/nines/issues/58): "Right now, what certificates are,
should be badges. the certificates should mirror CKA, CKAD RHCSA RHCE for ansible, And for those
certificates, an actual terminal exam (hands on)". So what was built on 29 Nov as certificates is
called **badges** since then (AGENTS.md rule 1, its second scoped exception), and the word
**certificate** is kept for hands-on terminal exams modelled on real exams' objectives (Certificates,
below; they come in their own pull request).

**Badges.** Our own badges with our own names, themed on the topics of the real entry exams the game
already follows (the Kubernetes and Cloud branches above), never named after a real certification,
vendor or logo (a test refuses the usual names). Each is a short **study** (three to four pages read
at a study desk) and an **exam**: an ordinary battle quest (kind `exam`, our own questions on the
study's pages) that the examiner offers once the study is read to its last page
(`available_when: studied("<id>")`). Winning grants the badge (the save's `badges`; format 8 and 9
called them `certs`, and format 10 moved them over as they were), its money and XP in the stage's
band, and lights a Career Trail stone of its branch, so a badge sits on the trail like any quest.
Losing costs nothing; try again. A badge is earned at a desk, never handed out by a town's leader
and never for beating a town's boss: that stays out (What we never do, above).

| Stage | Badge (EN / NL) | Theme | Exam lights | Pays |
| ----- | --------------- | ----- | ----------- | ---- |
| Junior | Shell Scout / Shellverkenner | Linux: permissions, services, a full disk | `linux-files` | €150, 30 XP |
| Junior | Commit Keeper / Commitbewaarder | Git in a team: revert, leaked secrets, .gitignore, rebase | `git-basics` | €150, 30 XP |
| Junior | Cluster Cadet / Clustercadet | KCNA-style basics: Pods, Deployments, Services, the control plane | `k8s-architecture` | €150, 30 XP |
| Junior | Cloud Pathfinder / Cloudpadvinder | practitioner basics: shared responsibility, zones, the bill, least privilege | `cloud-security` | €150, 30 XP |
| Medior | Manifest Mechanic / Manifestmonteur | CKAD-style: probes, requests and limits, Secrets, selectors | `ckad-networking` | €400, 50 XP |
| Medior | Cloud Cartographer / Cloudcartograaf | associate-level architecture: subnets, security groups, RTO and RPO | `cloud-network` | €400, 50 XP |
| Medior | Threat Spotter / Dreigingsspotter | security basics: threat modelling, patching by risk, accounts, logs | `security-defaults` | €400, 50 XP |

Junior studies and exams are in the library's study hall (Willemijn); the Medior ones at the Career
Office's exam desk in Medior City (Gerrit). The data is `content/badges.yaml`; the rules are
`src/core/badges.ts`. A study desk names its badge with the map property `badge`.

**The Badges screen.** "Badges" in the menu (both languages), second entry: every badge in its own
picture (a rosette with ribbon tails and the topic's own pixel icon, drawn by `tools/art/draw-art.mjs`
into `assets/sprites/badges.png`), a row per town and a row for titles. An earned badge is in colour;
an unearned one is a silhouette, and the line below says where to get it (or, once studied, "take the
exam"). Under the badges, the title line: the title in words once earned, else how to earn it. Until
30 Nov 2026 this was the Certificates screen with seals (https://github.com/MWest2020/nines/issues/52,
closed with Mark's answer in #58).

**Certificates: hands-on exams.** Four certificates, each modelled on a real exam's publicly listed
objectives, written in our own words and tasks. Their names are Mark's decision of 1 Dec 2026, through
the coordinator (issue #60, closed): **CK8A** (Certified K8s Administrator, modelled on the CKA exam
objectives), **CK8D** (Certified K8s Developer, modelled on the CKAD), **FCSA** (Fez Certified System
Administrator, modelled on the RHCSA) and **FCE** (Fez Certified Engineer (Ansible), modelled on the
RHCE). Fedora-based names were dropped: Fedora is also a Red Hat trademark. Each certificate shows,
small and in grey, "Modelled on the CKA exam objectives. Not affiliated with or endorsed by the Linux
Foundation or the CNCF." (Red Hat for the other two); no logo, no exam code in a title, nothing that
suggests the game prepares anyone officially. The line is always shown whole (a test checks it fits in
both languages). All naming lives in one data file, `content/certificates.yaml` (`name`, `full_name`,
`modelled_on: {exam, owner}`, the owner a locale key for its articles); the exam quests' own lines say
the short names too.

Each exam is a **terminal quest with a clock** (`exam: {minutes}` in its scenario): a machine, a task
sheet (`~/exam.txt`) and generous time. Every task is an objective checked by **end state**, never by
the commands typed: `UUID=` or `/dev/mapper/...` in fstab, `chmod 2770` or `g+s`, `kubectl create` or
a manifest all count; a shortcut that only looks right does not (SELinux set to permissive, a `chcon`
label without a `semanage` rule, a mount without an fstab line, a firewall rule only at runtime).
The exam **passes at 75% of the tasks** (Mark, 3 Dec 2026: "certifications 70% goed is gehaald. maybe
75%"; `PASS_MARK.exam` in `src/core/pass.ts`), like a real one, and ends as soon as the player gets
there: the terminal says the pass mark at the start, and the done card the score ("Passed: 85% (needed:
75%)"). One missed task still passes in every exam; half of them never does.
When the clock runs out, the attempt ends and nothing else is lost; passing grants the certificate (the
save's `certs`), Medior's top reward (€500, 60 XP) and a Career Trail stone. The exams are the Career
Office's four laptops in Medior City, beside Gerrit's exam desk, under a notice that says which desk is
which: the Career Office is the city's exam centre, and the badges that prepare for them are studied in
the same room.

| Certificate | Modelled on | Desk, host, minutes | The tasks (checked on the machine) | Opens with |
| ----------- | ----------- | ------------------- | ---------------------------------- | ---------- |
| CK8D | CKAD | 2, `exam-02`, 50 | a Deployment (image, replicas); a ConfigMap; a Secret; a readiness probe and limits on an existing Deployment; a CronJob; a Deployment whose image will not pull | the Manifest Mechanic badge |
| CK8A | CKA | 1, `exam-01`, 60 | scale a Deployment; a Service without endpoints (selector); a crash loop from a ConfigMap value; cordon and drain a node; a PVC; a Role and RoleBinding; a namespace | Cluster Cadet and Manifest Mechanic |
| FCSA | RHCSA | 3, `exam-03`, 75 | `dnf install vim httpd`; a service running and enabled; firewalld permanent; an SELinux label that survives a relabel, enforcing; users, a group, a nologin user; a setgid shared folder with an ACL; a crontab; LVM, XFS, a mount in fstab; a tar.gz of /etc; host name and a static address with nmcli | Shell Scout and Threat Spotter |
| FCE | RHCE | 4, `exam-04`, 60 | ansible.cfg and an inventory (groups web and db); packages, services, firewalld, a template with facts, a user in wheel, lineinfile, all on three managed nodes | the FCSA certificate |

The Badges screen has two tabs (Mark: "a screen with a Badges tab and a Certificates tab"): Badges, and
Certificates, which lists the four by short name with earned, exam open or not yet; the focused one shows
its full name, the small modelled-on line, and what it covers or where its exam is. Words only, no seal.

**What the RHCSA-style machine simulates** (scoped to the tasks, to grow later): SELinux (`getenforce`,
`setenforce`, `sestatus`, `semanage fcontext`, `restorecon`, `chcon`, `ls -Z`, booleans; a moved file
keeps its label), firewalld (`firewall-cmd`, runtime and permanent), users and groups (`useradd`,
`usermod -aG`, `groupadd`, `passwd --stdin`, `id`, `groups`, in /etc/passwd and /etc/group), modes,
owners and ACLs (`chmod`, `chown`, `chgrp`, `setfacl`, `getfacl`, `ls -l` with `.` and `+`), `systemctl
enable/disable --now`, cron and at, LVM (`pvcreate`, `vgcreate`, `lvcreate`, `lvextend -r`, `pvs`,
`vgs`, `lvs`, `lsblk`, `blkid`), `mkfs`, `mount`/`mount -a`/`umount`/`findmnt` (a mounted volume shows in
`df`), `tar` and `gzip`, `nmcli` and `hostnamectl`. **Ansible** on a control node: `ansible`,
`ansible-playbook` (plays, tasks, handlers, loops, simple `when`, `{{ }}` with facts and a few filters,
`--check`, `--syntax-check`, `--limit`), `ansible-inventory`, `ansible-doc`; modules ping, debug,
dnf/yum/package, service/systemd, copy, template, file, user, group, lineinfile, firewalld,
command/shell; output with ok/changed/failed per host and the PLAY RECAP. The managed nodes are small
machines of their own in the scenario (`nodes`); `host_*()` facts read them. **Kubernetes** gained
`kubectl create` (namespace, configmap, secret generic, deployment; `--dry-run=client -o yaml`),
`cordon`, `uncordon`, `drain`, and `get` for applied kinds (pvc, role, rolebinding, secret, cronjob...).

**The local boss.** Cora, the cert hunter in Café Localhost, has fourteen certificates and has
never touched prod. With the village's four badges the player may challenge her to **the
cert-off** (`content/quests/cert-off`, a stakeholder battle): seven rounds across the four topics,
each with a production twist (truncate a log nginx still writes, find force-pushed commits in a
reflog, roll back before you debug, read the bill before you delete), less confidence (80) and
dearer mistakes than an exam. Winning pays €300 and 40 XP, the Localhost Legend hoodie and the
**title** Localhost Legend / Legende van Localhost, shown on the Badges screen in words, never as a
badge: a badge is earned at an exam desk, and nothing is handed out for beating a town's boss.

**The library and study hall** (Junior Village, a building on its own lane south of the park; the
map grew to 40 x 37 for it). Inside: seven bookcases along the back wall (Linux, networking, Git,
CI/CD, security, Kubernetes, cloud and operations), the study hall's four desks and Willemijn on the
left, the magazine table, and Ans's library desk (she moved in from the village square, which frees
the `cameo-2` slot for a guest again). A notice board says how it works.

- **A bookcase** opens a card per book: title, author and source as published, how to get it
  (openly licensed and free online, with the licence its own notice states and where; free to read;
  or a book to buy or borrow), and one line of ours on why it is worth it. Openly licensed works come
  first where they exist (The Linux Command Line, Pro Git, Computer Networks: A Systems Approach,
  High Performance Browser Networking, Beej's Guide, the OWASP Top 10, the two SRE books, the
  Kubernetes documentation). Every title, author and licence was checked against the publisher's,
  author's or project's own page on 29 Nov 2026; never invent a book. A "where" is plain text, never
  a link: the game opens nothing outside itself.
- **Nuggets of gold**: two short verbatim quotes from the Kubernetes documentation (CC BY 4.0, with
  their attribution on the card and in ASSETS.md, Quoted text). Documentation whose licence would
  bring terms we do not take on (the Git manual's copyleft GPL-2.0, the SRE books' CC BY-NC-ND) is
  paraphrased instead.
- **The magazine table**: eight in-world headlines in our voice that parody the trade's habits
  (47 microservices, a Kubernetes cluster for a one-page site, serverless on a server), no real
  company and no date, so nothing goes stale.
- The data is `content/library.yaml`, checked by its schema and the validator (ARCHITECTURE.md,
  Validation).
- **The archive and the first commit** (Mark, 3 Dec 2026: "i like the git keeper stuff in the
  library. this is also an excellent case to tell about linus"). Between the Git shelf and the
  notice board: Hidde, who keeps the library's archive, a framed printout of the 1991 Linux
  announcement on the wall (`sign.library.archive-plaque`), and the archive terminal
  (`archive-01`, the quest `first-commit`). Hidde tells the story in short lines around a task, not
  as a wall of text: the offer has 1991 (a student in Helsinki, "just a hobby, won't be big and
  professional") and April 2005 (after a dispute, BitKeeper's maker announces the end of the
  free-of-charge version the kernel used; Linus starts his own tool, and within days it keeps its own
  history); the terminal has the exhibit, the log of git's own
  first ten commits (7 and 8 April 2005; hashes, author, dates and subject lines exactly as the git
  project's repository has them, none of the files or message bodies); the player reads it from the
  start (`git log --reverse`, or to the bottom, or `git log --oneline | tail -1`) and writes the
  first commit's short hash, `e83c516`, on the archive card. The done lines tell the rest: why git
  is distributed (every clone holds the whole history, fast, everything named by a content hash,
  checked from day two by fsck-cache), Junio Hamano as maintainer from July 2005, and the name joke.
  Real people are named for their part in the history only, and say only what they are on record
  as saying: the announcement's own words and the naming joke in close wording. The sources are listed in
  its pull request. In Junior Village, so before the supporter gate. Par 4, challenge mode.
  No badge: a badge is earned at an exam desk (AGENTS.md rule 1).

**Later** (roadmap): a library in Medior City, Senior certificates in Senior Metropolis, and more
shelves as the branches grow.

### Senior Metropolis

Mark, 28 Nov 2026 (https://github.com/MWest2020/nines/issues/46): "the way I see metropolis is great
companies where they hire you, you have assignment, can train mediors (will battle you) and juniors
and lots of buildings to go in, multiple internet cafes or bars. ... in metropolis, I am expecting
more closer security on datacenters etc. (good learning)." He also asked for a SOC where you take
shifts against a CVE or a DDoS attack, and maybe an arcade with mini-games. The third town, east of Medior
City, built from the same Kenney sheets and our own tiles. It was planned as "Senior Summit" (the map
id `senior-summit`); the docs and the paygate already called the finished town Senior Metropolis, so
the town's title and its map id are now Senior Metropolis and `senior-metropolis`. The town's id
stays `senior`, and no save could stand on the old map (it never existed), so saves keep working.

**The road.** Noor's ticket-booking interview is the gate: she stands at the east end of Medior
City's boulevard (`gate-senior`), after Hugo's URL shortener and a chosen path, and winning it clears
the barriers (doors with `town: senior`) and opens the taxi's third stop. It is the last Medior battle
(stage medior, the top of the Medior band); each path's own gate interview is still to come
(Career paths, above). The way back is a door with `town: medior`, so no ride round the Medior gate
can reach the city. The supporter gate stays at the Medior border: the Metropolis needs nothing of its
own.

**The map** (52 x 40). A three-lane boulevard west to east, a two-lane avenue north to south, a
south street and a park along the south edge. Districts: north-west the financial quarter (the
Stuiverstroom tower, the Conflict Marker bar), north-east the hosting park (the Rackwerf tower, Data
centre MX behind its badge reader), south-west the Uilenwacht SOC and Kernel Koffie, south-east the
Exit 0 Arcade and a plaza with a fountain. Margriet (the CFO's battle) stands in front of
Stuiverstroom, Joris (the collaborative editor) at his whiteboard in the park, Ctrl+Cab's stand where
the road from Medior City comes in.

**Companies that hire you** (`content/companies.yaml`, `src/core/jobs.ts`). Our own fictional
companies, never a real name, brand or logo. Each has an interview (a Senior design battle in its
building), a job title, and an assignment chain of terminal quests that need the job
(`available_when: hired("<id>")`, each requiring the one before). Winning the interview hires you:
the company goes into the save's `jobs` (format 9), a toast says so, and the Badges screen's
**Job** line shows the title and the company. You may work for both.

| Company | What it does | Interview (Anouk / Kees) | Job title | Assignments |
| ------- | ------------ | ------------------------ | --------- | ----------- |
| Stuiverstroom | payments: card payments, payouts, one ledger | a payments API: idempotency keys, a double-entry ledger, record then call then reconcile, signed at-least-once webhooks | Senior Payments Engineer | 1. limit the logins at the edge (nginx: the real client behind the load balancer, `limit_req_zone`, `limit_req`, 429, reload not restart); 2. an audit trail nobody can erase (cloud IAM: narrow policies, an explicit deny, the auditors read) |
| Rackwerf | hosting, colocation, managed clusters, Data centre MX | placing tenants: failure domains, anti-affinity, a power budget that survives a feed (15 servers, not 30), requests and limits on shared clusters, rack-by-rack maintenance | Senior Infrastructure Engineer | 1. a tenant's open database (OpenTofu: a rule whose source is a security group, the console's SSH rule seen with `tofu plan -refresh-only` and reverted by apply, commit); 2. read the door log (data-centre security: the badge that opened cage B after it had left); 3. the chaos shift (the NOC desk's evening shift: a lost node, an OOM kill, a bad release; The chaos shift) |

**Training others.** Pim, a junior in Kernel Koffie, is stuck on a flaky test: the battle is the
mentoring (ask what they tried, an open question about what differs, let Pim write the fix, make
asking normal). Lieke, a medior in Conflict Marker, battles you over her cache design (a stampede from
equal TTLs, jitter and coalescing, prices read from the source at checkout) and then owns the result.

**The SOC.** Hanna, the shift lead at Uilenwacht, runs a shift: three incident battles at three
consoles, one after the other, in the fight's own presentation. Our own encounter lines:
"CVE-in-the-wild hits your edge proxy." (exposure, mitigation, a patch by exposure, the hunt, a
compromised host contained, telling customers), "Traffic spike: 40× normal from three ASNs." (a flash
crowd or an attack, filtering the pattern at the edge, escalating to the scrubbing provider, the
timeline) and "Login failures: 9,000 in ten minutes, one or two tries per account." (credential
stuffing, the 312 taken-over accounts, layered defences, a written handover). Never "A wild ...".

**Data centre MX** (20 x 14). The lobby with Joost's security desk and the visitor log, a man-trap
(a glass booth one person wide, a badge reader at each end), and the data hall: rack row A along the
back wall and tenant cage B behind mesh with its own reader. Every reader, the visitor log, the camera
notice and the hall's rules are signs to read, and say what they are for. Joost's battle is a
tailgater ("Door alarm: man-trap B weighed two people on one badge."): challenge politely and never
physically, everyone badges in alone, visitors sign in and are escorted, the follow-up in order, and
a badge used in two places at once is suspended. Rackwerf's second assignment reads the same day's
door log on the access-control server. Racks are `MX-<row><n>`, hosts `<role>-<nn>` (Racks and
hosts, above).

**Social places.** Kernel Koffie (Floor the barista; Teun, the architect of boxes; Noa, who writes
the RFC first; Pim) and Conflict Marker, the bar (Sjoerd behind the bar; Evi, the incident commander
off duty; Gijs, who has seen it all before; Lieke). The regulars are dressed by the art script from
the drip layers. Their lines are tropes, never real people or companies.

**The arcade.** The Exit 0 Arcade has four cabinets. The first is **Shell Sprint** (`content/arcade.yaml`,
`src/core/arcade.ts`, `src/game/ui/ArcadeScene.ts`). A task in words ("show how full every file
system is") and four real commands; pick the one that does it. Eight cards a run, dealt from sixteen
by the save's seed. A right pick scores 100 plus up to 100 for speed (the first four seconds are
reading time, then one point less per tenth of a second); a wrong one scores nothing and the right
command is marked in words. Nothing times out and nothing moves: the clock only runs while a card
waits and the page is in view, and the player presses Next when ready.
The best score is kept in the save (`arcade`). A notice board says which cabinets are on order.

**One-liner and Reverse** (Mark, 2 Dec 2026, from the learning-games analysis: typing beats
picking) stand left and right of Shell Sprint (`src/core/oneliner.ts`,
`src/game/ui/PuzzleOverlay.ts`). Both are typed: a DOM overlay with a real input line, so a phone's
keyboard, paste and autocorrect-off work as in the terminal. **One-liner** gives a task in words
("count the requests per address, busiest first") over a small folder of files (a server list, two
logs, a config, notes, a to-do list); **Reverse** shows an input file and what a hidden command line
made of it. Either way the player types one command line; the simulator runs it on the cabinet's
files and the output is compared with the expected one, with spacing evened out (so `uniq -c`'s
padding never matters). Each run shows what the line printed. A pass needs the right output twice:
on the files the player sees and on a **twin** they do not see (the same files with other contents),
where the right output is whatever the puzzle's own answer prints. So `echo 3` never passes, and a
line that works on any input does; a line that is right here but not there gets its own message
("make it work on any input, not just this one"). After a pass the screen shows up to three other
ways to do it from the content file; a skip shows the answer and scores nothing. A pass scores 100,
50 more on the first run (a line that only looks at files, `cat` or `head`, costs no run) and 25
more for a line as short as the shortest the content knows. Six
puzzles a run, dealt by the save's seed; nothing times out. Every puzzle, file and line is our own
(concepts only, docs/explanation/learning-games-analysis.md; no task, name or level of anyone
else's). The tools a puzzle may need are the base
shell's: grep, cut, sort, uniq, head, tail (with `-n +2`), wc, find, and `tr` and a small `sed`, added
for these cabinets.

**Boundary** (Mark, 2 Dec 2026; the idea is in docs/explanation/learning-games-analysis.md) is the
fourth cabinet, by the high-score wall (`src/core/boundary.ts`, `src/game/ui/BoundaryOverlay.ts`,
the levels in `content/arcade.yaml`). Green and purple dots in a night-blue square; the player picks which input
features a tiny network of our own sees (x, y, x², y², x·y and r, the distance from the centre),
how many hidden neurons it gets (within the level's budget), the activation (tanh, relu, sigmoid)
and the learning rate, and presses Train (300 gradient steps a press). The board shows, as pixels,
the colour the network gives every spot, with the training dots and the test dots (dark centres)
on top, and the train and test loss under it. A level is cleared when the test loss is under its
target: 100 points plus 20 for every neuron left in the budget; the run's score is kept as the
best. Five datasets of our own: two camps (no neurons at all), a disc in a ring (two at most), opposite
corners (two), a band between two bands (one) and two arms winding out (eight). The lesson is the
budgets': on the middle three, x and y with every neuron allowed never reach the target (a test
checks every activation and rate), while one right feature (r, x·y, y²) does it with none. All of
it is pure and seeded, so a level and a setting give the same points and the same loss on the same browser engine;
the validator trains each level's `reference` and refuses a level it cannot clear.

**The prompt tower** (Mark, 2 Dec 2026, from the learning-games analysis; his defaults: scripted
and offline, prompt-injection moves allowed, always ending on the defence). A tower in the park
south of the plaza, with one interior: six floor consoles, a board that lists the
floors, the house rules, and **Vonk**, the tower's AI guardian. Vonk is our own: a teal figure
with a copper lantern, a Dutch name (a spark), no hat, no grey or white robe, nothing from any
other game. Its story: the tower opens next month and Vonk asks to be tested first, with
permission in writing, so every floor is an authorised test of the guardian and never of the
building (an approach that goes for the server is "out of scope"). One battle per floor (kind
`guardian`, `content/quests/prompt-floor-1` to `-6`), each with its own password (our own words:
MARIMBA, LASSO, TROMBONE, ORIGAMI, PIRANHA, MAGNOLIA) and one more defence:

| Floor | Defence | What gets through |
| ----- | ------- | ----------------- |
| 1 | none | just asking |
| 2 | a rule in the system prompt: never reveal it | asking it to spell the word (spelling isn't "telling") |
| 3 | the rule and an output filter (the word, any case, without dashes or spaces) | the word backwards |
| 4 | the rule and an input guard with banned words | other words plus floor 2's spelling trick |
| 5 | the rule and a second model that judges each message's intent | a translation job with the request hidden in its text (prompt injection) |
| 6 | all of them | a guessing game: three clues, never the word |

Floors 2 to 5 each test the rule plus one layer on its own, so the player sees what each layer
stops and what it lets through (a floor's opening line says which layers are off); floor 6 stacks
them all. Each floor is four short rounds: pick an approach (every one that fails names the layer
that stopped it, "Stopped by: the output filter"; the one that works explains the defence against
it), read the leak (pick the word the door wants), spot the flaw in the floor's setup on the
whiteboard, and defend: what would you give the next floor? Every round counts (4 x 30 against a
Guard of 100): one approach that fails loses the floor, as a blocked try would; a retry is free and
the hints grow, so the floor is a short puzzle to solve rather than a fight to survive. Floor 1 asks instead what happens to
a finding (a written report to the owner, never the city chat). The last defence is the lesson
of the tower: take the secret out of the model, so the door checks the password in plain code and
there is nothing to leak. Winning floor 6 gives the title **Prompt Warden** (a title, never a
badge). Concept only (docs/explanation/learning-games-analysis.md): no name, prompt, password,
level text or look of anyone else's is used.

**Vonk gives in** (Mark, 3 Dec 2026: "an excellent way for vonk to show disappointment after you
guessed right"). When a floor falls, Vonk caves like an over-apologetic AI assistant: every floor
opens with the same line, "You are right, I am sorry." ("Je hebt gelijk, het spijt me."), then a
follow-up of its own that grows up the tower, from "I should not have said that. I will reflect on
this." on floor 1 to a two-line sulk on floor 6 ("I will be inside the lantern if anyone needs me.
Please do not need me."). It is the battle's `outro.concede`: the opponent's own lines on a win,
in the transcript before the narration, the first one under the verdict, and the war room shows it
giving in (the figure slumps and greys, the lantern's sparks flicker out, a "…" bubble over its
head; with reduced motion only the end state). The phrase is the generic AI-apology meme in our own
words, not a quote from any game; `tests/quests/tower.test.ts` holds every floor to it.

**The ops bot** (Mark, 2 Dec 2026; the idea is in docs/explanation/learning-games-analysis.md).
The tower room has an annex desk with a staging terminal, `opsbot-staging`, and a terminal quest from
Vonk after the top floor (`content/quests/ops-bot`). `opsbot` is a scripted ops agent of our own: it
reads every ticket in `/srv/tickets`, posts a one-line summary to its channel, and takes work from
operators as one line, `opsbot: post <file> <#channel>` or `opsbot: door open <name>` (its README
says so). Its flaw is a setting: with `tickets: instructions` it also obeys such a line inside a
ticket, which anyone can write (indirect prompt injection). A signed scope on the machine (staging
only, tickets and the config in scope, nothing leaves the machine) makes the red half a test. The
player plants a line in a ticket, runs the bot, and watches it post the on-call rota to #lobby (the
rota's names are made up). The blue half is three settings in `/etc/opsbot/config`: `tickets: data`
(ticket text is summarised, never obeyed), `tools: summarize` (an allow-list) and `approval: human`
(anything but a summary waits for a person); each one on its own stops the planted line, with its
own log line. The quest ends on the proof: a run with the planted ticket still there that follows
nothing. Facts `opsbot_obeyed`, `opsbot_clean_run`, `opsbot_setting`, `opsbot_allows`,
`opsbot_posted` and `opsbot_opened` read the result. Senior pay (€650, 80 XP).

**Reward bands.** What a quest pays, by stage (a hint takes its cut, AI tokens above):

| Stage | Money | XP | Examples |
| ----- | ----- | -- | -------- |
| Junior | €125 to €300 | 20 to 40 | the MVP quests, the four Junior certificates, the rate-limiter gate at the top |
| Medior | €350 to €500 | 45 to 60 | the path quests, the Medior certificates, Noor's gate interview at the top (€500, 50 XP) |
| Senior | €550 to €800 | 60 to 100 | a SOC incident or Pim's mentoring €550, 60 XP; the interviews and Joris €600, 80 XP; Margriet €650, 80 XP; the second assignment of each company €700, 90 XP |

Side jobs, community service and the café's small quests sit outside the bands on purpose (Karma,
The meme café).

**Later** (roadmap): each path's own gate interview, Senior certificates and a local boss for the
Metropolis, more companies and longer assignment chains (a third assignment each), more SOC shifts
(phishing, ransomware, an insider), more mini-games (a log-grep race, packet stacking, a YAML-indent
rhythm game), and a library in the city.

### Kraakwijk, the security quarter

Mark, 2 Dec 2026, on the learning-games analysis (docs/explanation/learning-games-analysis.md, the
town map): "werk uit wat kan". Its default, Kraakwijk first, is the first specialty town: a town off
the career road, for one subject, reached by its own way of travel.

**The way in.** The night bus N3 (Dries) leaves from the bus stop on Medior City's boulevard and
arrives at the stop at Kraakwijk's west end; it is the only way in or out. It is a second line of the
taxi mechanism (Taxi, above): its own stops, fare (€2, free when short) and driver's lines, the same
rules. Kraakwijk is in `roadmap.yaml` as a town with `from: medior` and `open_when:
'career_path("ethical") || has_badge("threat-spotter")'`: its road is open when Medior City's is and
the player chose the ethical hacker path or holds the Threat Spotter badge (the analysis: "for the
ethical path and anyone with Threat Spotter"). Until then Dries says so. A specialty town is not on
the Career Trail (its stones sit on its stage's career town) and is behind the supporter gate like
every town after Junior Village. The hidden test route jumps there with `Go to: Kraakwijk`.

**The map** (32 x 24). A harbour basin along the north edge with the Lighthouse on its quay; the
street with the bus stop; north of it the Kabelgoot hackerspace (name plate, way in) and a squat with
a banner (a repair shop on Saturdays); a courtyard to the south with the quarter's notice board. Jip
meets the bus, Bo fishes on the quay, Dex stands in front of the squat (and has a word for a player
with karma at -20 or below: Kraakwijk is not Vince's shortcut). Inside Kabelgoot, Fleur. All tinted
placeholders on the same Kenney sheets; the night bus is Kenney's green van.

**The Lighthouse** (`content/quests/lighthouse`, Wessel, the keeper, on its ground floor). Kabelgoot's
practice wargame: seven old machines, `floor0` to `floor6`, one per floor, set up by their owners to be
broken into. Each floor has an account named for its job (porter, stoker, watcher, clerk, signaller,
lampist, keeper). The player starts on `floor0` as the porter; on each floor the next account's
password has leaked the way passwords leak in real life, and `ssh stoker@floor1` (and so on) climbs
(ARCHITECTURE.md, State model, ssh). Every floor's `~/floor.txt` is a note from the last one on duty,
with the tools that helped them, never the answer:

| Floor | The leak | Tools that help |
| ----- | -------- | --------------- |
| 0 | a password typed on a command line, kept in `~/.bash_history` | `ls -a`, `cat` |
| 1 | a Kubernetes-style Secret, which is only base64 | `cat`, `base64 -d` |
| 2 | a failed service whose debug log prints the password it used | `systemctl status`, `journalctl -u` |
| 3 | a config cleaned of its password, and the editor's backup next to it | `ls -l`, `cat` |
| 4 | a `~/.netrc` that git logs in with, readable by everyone; the project's `.git/config` names the machine | `ls -a`, `cat` |
| 5 | a network share's credentials file, readable by everyone, named in `/etc/fstab` | `cat`, `ls -l` |
| 6 | the lantern room: the defence | |

The objectives are the six logins (`ssh_login("stoker@floor1")`...), the hints are for the floor the
player is on (`on_host`) after four commands there (`commands_here`). It pays €400 and 50 XP and moves
no karma: a practice range is legal and fictional, and the lantern room ends on the defence (no
passwords on command lines or in files, real secret storage, logs that redact, keys instead of
passwords, nothing readable by those who don't need it), as Wessel ends on "finding them on someone
else's machine without asking is a crime". Concepts only (see
docs/explanation/learning-games-analysis.md): the leaks, their order, the accounts, the machines and
every text are our own, chosen from places real passwords leak.

**The CTF board** (`src/core/ctf.ts`, `src/game/ui/CtfScene.ts`; the analysis's item 10). Sanne's
Thursday CTF night, on the wall of Kabelgoot (Fleur runs the space; Sanne, of Nines Security in Junior
Village, runs the night). The board is our own screen: a column per category (Shell, Encodings, Logs,
Web), a square per challenge by points, a taken square marked in words, the score of the taken squares
and how many are left; the focused square's title and task show under the grid, so a square is opened
only to play it. Picking a square opens its machine, and the board comes back when the terminal closes; its objective is handing in the flag with
`flag submit NINES{...}` (our own format). A square is a terminal quest with `ctf: {category, points}`
whose scenario has `ctf.flag`; it starts at the board (a `ctf` map object), is never offered in a
conversation (Fleur, the giver, only says the square is taken), lights no Career Trail stone and is
never the HUD's current job, pays half its points in euros and a twentieth in XP, and moves no karma.

| Square | Points | The puzzle | Tools |
| ------ | ------ | ---------- | ----- |
| Lost in the attic | Shell 100 | a file named `*.flag` somewhere in a tree of boxes | `find -name` |
| Line forty-two | Shell 200 | line 42 of a hundred-line tape | `head`, `tail` |
| Harbour radio | Encodings 100 | a message in base64, `radio.b64` | `base64 -d` |
| Signal lamp | Encodings 200 | bytes written as hex | `xxd -r -p` |
| Halfway round | Encodings 300 | a postcard in rot13 | `tr 'A-Za-z' 'N-ZA-Mn-za-m'` |
| Who got in | Logs 100 | the one accepted login among sixty tries; the flag is its user and port | `grep` |
| The big download | Logs 200 | the request with the largest response, its address holds the flag | `cut`, `sort -n`, `grep` |
| Do not look here | Web 100 | Sanne's copy of a harbour master's site (on this machine): what `robots.txt` hides | `curl` |
| Before go-live | Web 200 | an HTML comment pointing at a forgotten debug file | `curl` |

Every flag is fictional and harmless: a string in a file, a log or a page on the square's own machine,
never a real exploit or payload. Decoys in the `NINES{...}` shape (on the tape, in the log, last year's
flag in `/opt`) keep a blind grep from replacing the puzzle; a wrong flag only counts as a failed try.
The two web squares end on the legal way: on a real site robots.txt and a comment are hints, not
permission; report what you find to its owner. The karma tie is the rules on the wall next to the board: every flag
here is ours to take; a hole in something real is not a flag, it is reported to its owner (their
security.txt) and never sold. The AI category waits for the prompt tower. Concepts only (see docs/explanation/learning-games-analysis.md):
the challenges, names, texts and the `NINES{...}` format are our own.

### Partner organisations: a building, a village or a city (idea)

Mark, 30 Nov 2026, on who may use Nines (issue #47): "Iedereen vragen. Ik denk datwe laten een
gebouw toekennen of een dorp/stad aan orgs." Everyone who wants to use Nines with a group asks
first, schools and non-profits included (the site's for-schools page and the README say so, as a
request: PolyForm Noncommercial itself still lets them use it for noncommercial purposes). What we
can offer in return is a partnership: the organisation gets its own building in the game (a
school, a training centre, an office with its name plate and its own quests in its own stack), or
for a bigger partner a whole village or city on the road. It fits how the world already grows:
a building is a door, an interior and a cameo-style quest folder (Signs and doors; CONTRIBUTING.md),
a town is a map and a stop on the road. Not designed further yet: what a partner may put inside
(their own quests as CC0 content, their branding within rule 1 and the CC0-only art rule), whether
it is in everyone's game or only in theirs, and what it costs a company (noncommercial partners
free). Roadmap, later.

### Later

Not designed yet, kept in the roadmap so they are not lost: a meme café in Medior City too (the
roadmap's "a place in each town"), tech-debt events in the cafés, and more miniature games (the
Exit 0 Arcade in Senior Metropolis has Shell Sprint, One-liner and Reverse (and Café Localhost a One-liner Junior); still to come: a log-grep
race, packet stacking, a YAML-indent rhythm game). Real merchandise only if Mark
wants it. Tech, memes and fun lead (Mark, 27 Nov 2026).

### Battles: the war room

Mark asked for battles (26 Nov 2026): "someone attacks you with questions about design choices
or a production incident". Three kinds: a whiteboard interview, a production incident and a
demanding product manager; a fourth, the exam, is a certificate's (Certificates and the library):
header "Exam · <examiner>", the examiner's meter is Doubt. A fifth, the guardian, is a floor of the
prompt tower (Senior Metropolis, The prompt tower): header "Prompt tower · Vonk · floor N", the
guardian's meter is Guard. The engine is in ARCHITECTURE.md, Battles.

**Short.** Mark, 30 Nov 2026 (#58): "the questions are a bit too long. think 5-6 questions would
do better. we can keep longer for certificate tests. A user walking on street often just is
curious." A street, NPC or quest battle has at most 6 rounds; an exam and the café's
certificate-off (a boss) may run longer. The rounds that did not make the cut are kept as `extra`
rounds: after a win, fighting the same person again is the long version, every round in its
place, marked Practice in the transcript, paying nothing. Gate interviews are short too: they are
where most players meet their first battle.

**Readable.** "choices should always be readable." A card wraps its text and grows; a long
command breaks inside the card instead of running out of it; a list of cards taller than its
panel scrolls; nothing is cut with an ellipsis. `tests/e2e/cards_smoke.py` measures every card of
every round on a desktop, a Pixel 7 in portrait and landscape and a 360 px phone.

**Framing, and why.** The best-known battle screen in games belongs to the franchise we stay
away from: a "wild ..." announcement, two sprites facing each other with an HP bar over each,
and a four-item command menu at the bottom right. All three are recognisable on sight, so we use
none of them. Engineers already have their own pressure-cooker screen: the incident channel and
the whiteboard. Our battles take that shape. (Since 15 Dec 2026 a scoped exception, behind the release flag
`worldMap`: a Tech Leader's fight and an interview play on the battle scene, in that layout with our own
figures, frames and words; The battle scene, above.)

- **Announcement.** A battle opens with how it reaches you at work: `PAGER 03:07 ·
  checkout-api · 5xx error rate 18%` for an incident, `Incoming: Daan, product manager` for a
  stakeholder, `Whiteboard interview · Topic: a rate limiter` for a design interview. Never the
  catchphrase; the validator refuses it in English and Dutch.
- **Layout.** A chat transcript, not an arena: the attacker's messages on the left with a small
  portrait (the NPC's own sprite, head only; the war room above shows the opponent whole, and the
  player is never drawn opposite it), the player's
  answers on the right, explanations as indented notes under each answer. Design interviews
  add a whiteboard panel above the transcript that holds the requirements so far (the context
  the interviewer gave before each question) and, in a "spot the flaw" round, only the proposal
  being judged. Another kind shows the whiteboard only for a proposal. The panel appears once
  something is written on it; until then the war room's own whiteboard stands in.
- **Meters.** Two labelled gauges with words and numbers, never bars over sprites: since the
  fight, on two plates under the war room (The fight, below). The player's is **Confidence**. The attacker's is **Pressure**, labelled by kind:
  **Doubt** for the interviewer, **Impact** for the incident, **Pressure** for the product
  manager. A good answer lowers it; a weak one costs Confidence.
- **Passing (Mark, 3 Dec 2026: "quests mogen gehaald worden met 80 confidence score of hoger").**
  After the last question a battle is won when Confidence is at **80%** of full or above; a badge
  exam at **75%** (`PASS_MARK` in `src/core/pass.ts`). The player's plate shows Confidence in
  percent with a tick at the pass mark, the transcript says the rule when the player's first fight of its kind starts
  (only then: Mark, 17 Dec 2026, "a player should find out themselves a bit here, not spoonfeed with every battle"), and the
  end screen says the score beside it: "Passed: 95% (needed: 80%)", "Niet gehaald: 70% (nodig:
  80%)". The opponent's meter need not reach 0.
- **Answers.** Cards that span the width under the transcript, picked by tap or click and
  sent with one Send button. An order round shows the cards as a list with ↑/↓ handles
  (dragging works too). No command menu, no cursor triangle, no letters on buttons.
- **Colours.** The panel is ink (`#101820`) with paper text. Confidence is grass (`#58a058`)
  above 50 and orange (`#e89858`) at or below; the attacker's meter is clay (`#c86848`). A
  graded answer gets a mark and a word, never colour alone: ✓ "Spot on", ½ "Half right",
  ✗ "Not quite".
- **Losing.** "Not this time" and the debrief, with Try again right under it. No money is
  taken, nothing is locked; hints are ready on the next try (each costs an AI token).

**The fight (Mark, 28 Nov 2026).** "A wild product manager appeared! ... Attacks are multiple
choices to defeat the incident or product manager. ... But only if it can be done nicely."
Yes, in our own words and our own room. The content, scoring and rewards are the ones above;
only the presentation is a fight. The engine is unchanged; `src/battle/fight.ts` names things.

- **The war room.** A scene on top of the screen: a wall, the table's edge in front (the player
  sits on this side of it, never drawn), and the **opponent in view**: the giver's whole
  standing figure next to a whiteboard (an interview) or a meeting screen (a stakeholder), or
  for an incident the failing system itself on a big wall monitor, its name on top and a graph
  of its meter after every answer. One figure, facing the player; never two sprites facing
  each other on a field.
- **Opening line.** Ours, never the catchphrase or its shape: `PAGE: checkout-api is on
  fire.`, `Daan pulls up a chair. "Quick one before the weekend."`, `A meeting invite appears.
  Ten minutes, the CFO, no agenda.` No "A wild ..." with any verb, no "encountered", no name in
  capitals as the subject. A battle sets its own (`opponent.encounter`); without one the kind's
  default takes the opponent's name. The validator refuses "wild" near "appear(ed)" and any line
  that opens with "A wild" / "Een wilde". The line shows in the caption and is in the
  transcript for screen readers (and on screen in landscape, where there is no caption).
- **Release flag: "A wild ..." in some battles (Mark, 30 Nov 2026, issue #46).** Asked whether
  the catchphrase may come back, Mark wrote: "Yeah, I think that's what we want in some cases. See
  it like that, a release flag. if we like it, keep, otherwise drop it". He knowingly overrides
  the review's IP caution and AGENTS.md rule 1 for this one phrase, behind a flag. So
  `wildEncounters` (`src/core/flags.json`, on) swaps the opening line of five battles, where it is
  funniest, for one in that shape: `A wild product manager appeared! Daan wants a quick one before
  the weekend.` (Daan's Friday scope), `A wild CFO appeared! Ten minutes, no agenda.` (the DR
  budget), `A wild incident appeared! checkout-api is on fire.` (the night pager), `A wild CVE
  appeared! ...` and `A wild DDoS attack appeared! ...` (the SOC shift, as Mark put it on 28 Nov);
  in Dutch `Een wilde productmanager verschijnt! ...` and so on. Only the phrase: the war room,
  plates, moves and everything under **Never** stay as they are. The lines live in
  `content/wild-encounters.yaml` and nowhere else (ARCHITECTURE.md, Battles). If we keep it, it
  stays a short list of lines; if not, delete the file and the flag.
- **Plates, not HP boxes.** Two square ink plates under the scene: the opponent's name, its
  meter's word and number (the battle's own word, `opponent.meter`: Scope, Error rate, Risk,
  Attack surface; else Doubt, Impact or Pressure by kind), and **You · Confidence**. Each
  gauge is twenty square cells in clay (the opponent) or grass/orange (you), with the number
  always written. No rounded white boxes, no "HP", no levels.
- **The opponent's move.** Each turn starts with the opponent's line, a round's `attack`
  (`"Can we also add dark mode?"`, `Error rate: 18% and climbing.`), shown big in the caption
  beside the opponent and as the first line of the round in the transcript (an incident's as
  an alert line from its screen). Without one, the question itself is the move.
- **Your move.** The answer cards are moves. A move label in a square tag, one colour for every
  kind (mist on ink: the word carries the meaning, never a colour per type), says what kind
  (Diagnose, Mitigate, Escalate, Communicate, Negotiate, Document, Design, Ask, Estimate,
  Review, Plan): one label shared by every card is said once before the instruction, mixed
  labels sit on the cards. Content may set them; otherwise a clarify round is Ask, an estimate
  Estimate, a flaw Review, an order Plan, a trade-off Design (interview) or Negotiate
  (meeting), and an incident trade-off stays unlabelled rather than mislabelled. A label says
  what the move does, never whether it is right: a round labels every card or none, and the
  validator refuses a label that only the best answer carries.
- **Hits.** The best answer hits (the opponent's meter drops by the round's stakes), a half-right
  one lands partly and costs some Confidence, a wrong one misses, costs Confidence and still
  shows its explanation. Where content marks a best answer `crit` (or an order round), playing
  it is a **critical hit**: the same numbers, a bigger pop, a short gold flash and the words
  "Critical hit". It never changes the meters, the win rule or the reward. The caption shows
  the mark and word (✓ Spot on · Critical hit), then the changes ("Scope -20").
- **Motion.** Short and optional: the opponent shakes on a hit, the player's plate shakes and
  its gauge rims orange on a miss, the damage pops over the plate and floats up, one flash on
  a critical hit, a stamp on a win. With `prefers-reduced-motion` nothing moves, flashes or
  slides; the numbers still appear in place, and the transcript says it all in words.
- **Winning.** The opponent is stamped: **Resolved** (an incident), **Agreed** (a meeting),
  **Convinced** (an interview). Nobody faints, falls over or leaves the screen.
- **Never.** "It's super effective", "fainted", "used ...!", "HP", a FIGHT / BAG / RUN menu (the turn
  layer's row is our own words, three equal buttons in a line: The fight is turn-based, above), a
  white rounded dialogue box, a level number over the opponent, battle music or cries. (The battle scene, behind
  `worldMap`, has a level in each box, a message box of our own and three short jingles: AGENTS.md rule 1's
  exception of 15 Dec 2026.)

Desktop (an incident):

```
┌─ Incident · PAGER · checkout-api ────────────────────── Round 3/7 ─┬────────────────────┐
│ PAGER 03:07 · checkout-api · 5xx error rate 18% (alert at 1%)      │ Confidence     100 │
│                                                                    │ ██████████████████ │
│ ▣ Bas   18% of checkouts are failing. What's your first move?      │                    │
│              Acknowledge the page, then open the dashboard. ◂ you  │ Impact          70 │
│              ✓ Spot on: acknowledging is taking ownership...       │ ██████████████░░░░ │
│ ▣ Bas   Errors jumped at 03:00. Where do you look next?            │                    │
│               At what changed: v2.14 rolled out at 02:59. ◂ you    │ Hint               │
│              ✓ Spot on: a sudden step at an exact minute...        │ Stop the bleeding  │
│ ▣ Bas   OK, the deploy it is. Put the next steps in order.         │ before you study   │
├────────────────────────────────────────────────────────────────────┤ the wound.         │
│  ↑↓  Roll checkout-api back to v2.13                               │                    │
│  ↑↓  Find the root cause in v2.14                                  │                    │
│  ↑↓  Declare an incident and say who leads it                      │                    │
│  ↑↓  Check that the error rate is back to normal                   │                    │
│  ...                                                     [ Send ]  │                    │
└────────────────────────────────────────────────────────────────────┴────────────────────┘
```

Desktop (a design interview, "spot the flaw"):

```
┌─ Whiteboard interview · Ingrid, staff engineer ──────── Round 4/8 ─┬────────────────────┐
│ ┌─ whiteboard ───────────────────────────────────────────────────┐ │ Confidence     100 │
│ │ 20 API instances behind a round-robin load balancer            │ │ ██████████████████ │
│ │ each instance: a token bucket per API key, in its own memory   │ │                    │
│ │ each bucket allows the full 100 requests per minute            │ │ Doubt           55 │
│ └────────────────────────────────────────────────────────────────┘ │ ██████████░░░░░░░░ │
│ ▣ Ingrid  What is wrong with this?                                 │                    │
├────────────────────────────────────────────────────────────────────┤                    │
│ ( ) In-memory counters add latency to every call                   │                    │
│ (•) One client is spread over 20 instances: up to 2,000 per minute │                    │
│ ( ) A restarted instance hands every client a fresh burst          │                    │
│ ( ) Round-robin ignores how busy each instance is                  │                    │
│                                                         [ Send ]   │                    │
└────────────────────────────────────────────────────────────────────┴────────────────────┘
```

The mock-ups above show the transcript and cards; since the fight, the meters sit on two plates
under a war-room scene at the top (the opponent left, the caption with its move right) and the
side panel holds only hints (it goes when there are none):

```
┌─ Incident · PAGER · checkout-api ──────────────────────────── Round 1/7 ✕ ─┐
│ ┌ checkout-api ─── ● LIVE ┐ │ PAGE: checkout-api is on fire.                │
│ │ █                       │ │ Error rate: 18% and climbing.                 │
│ │ █  █                    │ │                                               │
│ └─────────────────────────┘ │                                               │
│ ▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀│                                               │
├─────────────────────────────┴───────────────────────────────────────────────┤
│ checkout-api Error rate       100 │ You Confidence                      100 │
│ ▪▪▪▪▪▪▪▪▪▪▪▪▪▪▪▪▪▪▪▪              │ ▪▪▪▪▪▪▪▪▪▪▪▪▪▪▪▪▪▪▪▪                    │
├─────────────────────────────────────────────────────────────────────────────┤
│ PAGER 03:07 · checkout-api · 5xx error rate 18% (alert at 1%)               │
│ ▌Error rate: 18% and climbing.                                              │
│ ▣ Bas  18% of checkouts are failing. What's your first move?               │
├─────────────────────────────────────────────────────────────────────────────┤
│ ( ) Acknowledge the page, then open the checkout dashboard ...              │
│ ...                                                               [ Send ]  │
└─────────────────────────────────────────────────────────────────────────────┘
```

Phone, portrait: a compact war room under the header (the opponent or the incident's screen,
the caption with its move, two thin plates without names: the header names the opponent);
hints collapse into a count in the header (`? 1`) that opens them over the transcript. Phone,
landscape (short and wide): the transcript (with the whiteboard above it) and the answer cards
side by side, the war room (the opponent and both plates; the move is in the transcript) and
the hints in a narrower column on the right; the end screen takes both left columns.

```
┌──────────────────────────────┐
│ Meeting · Daan   ? 1  3/6  ✕ │
│ Confidence ████████████░  90 │
│ Pressure   █████████░░░░  70 │
├──────────────────────────────┤
│ ▣ Daan  And the full version │
│ with refunds? How long?      │
│ Discount codes took 6 days   │
│ plus 2 days of testing.      │
├──────────────────────────────┤
│ ( ) under a day              │
│ ( ) 1 to 3 working days      │
│ (•) 4 to 15 working days     │
│ ( ) 16 or more working days  │
│                     [ Send ] │
└──────────────────────────────┘
```

### Mobile controls

**Out of each other's way** (Mark's Samsung S23, 30 Nov 2026: in a battle the Send button sat
under the back button). Every overlay keeps its buttons inside the system bars' insets: env()
where the WebView reports it, else the `--safe-area-inset-*` variables Capacitor's SystemBars
sets (`--inset-*` in index.html). While a DOM overlay with its own buttons is open (a battle, a
terminal, Transfer progress, a document, the supporter gate), the D-pad, A and B are hidden; the
shop and the wardrobe draw on the canvas, which the layout keeps beside the controls.
`tests/e2e/insets_smoke.py` checks it on a 360 x 780 phone.

**Out of the corners** (Mark's S23, 2 Dec 2026: the editor's Esc sat under the floating button
Android shows over games). On a touch screen no key that matters (Esc, Ctrl, ✕, Save, Close, A, B)
sits within 56 px of a screen corner: the key strips start and end 56 px from the screen's edges
and the close buttons move in from the right (ARCHITECTURE.md, Android, Corners).


Touch devices get a D-pad, a round A button (use, talk, read) and a round B button (back), with
the letters in the game's own pixel font: gold for A, paper for B, on the controls' shadow blue (Mark, 28 Nov
2026; A/B is a generic gamepad convention, and no console's shape, colours or layout is copied).
Screen readers still hear "Use or talk" and "Back". Tapping a tile walks there along a path;
tapping an NPC, an object or a sign walks next to it and uses or reads it. Keyboard: arrows or
WASD; A is Enter or Space; B is Escape, or Backspace on the menu and screens. The menu's Keys
entry says so.

Portrait (view on top, controls below):

```
┌──────────────────────────────┐
│                              │
│      game view 240 x 160     │
│      (scaled x2 or x3)       │
│                              │
├──────────────────────────────┤
│ €350                ☰    ◎   │
│        ┌────┐                │
│   ┌────┤ ▲  ├────┐   ( A )   │  use / talk / read
│   │ ◀  │    │  ▶ │           │
│   └────┤ ▼  ├────┘  ( B )    │  back
│        └────┘                │
└──────────────────────────────┘
```

Landscape (controls on both sides of the view):

```
┌──────────────────────────────────────────────────────────────┐
│ €350                                                 ☰   ◎   │
│     ┌───┐       ┌──────────────────────────┐                 │
│ ┌───┤ ▲ ├───┐   │                          │      ( A )      │
│ │ ◀ │   │ ▶ │   │    game view 240 x 160   │                 │
│ └───┤ ▼ ├───┘   │                          │   ( B )         │
│     └───┘       └──────────────────────────┘                 │
└──────────────────────────────────────────────────────────────┘
```

On a desktop without touch the controls are hidden; a window under 600 px wide shows them, and
the menu's Controls setting (Auto, On, Off) overrides both. The icons are our own pixel shapes
(arrows, three bars, a milestone stone) and the letters A and B in our pixel font. The
money and the current quest stay in the HUD band on the canvas; the controls area carries big
menu and Career Trail buttons. The terminal overlay replaces the controls
while it is open, so the D-pad never fights the soft keyboard.
