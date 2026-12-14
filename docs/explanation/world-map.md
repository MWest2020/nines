# The world map: towns, roads and Tech Leaders (design)

Mark, mail of 14 Dec 2026 (the franchise words left out, AGENTS.md rules 1 and 7): "I think I want a
[region]-type of map. Junior village being the [starting] town [...]. Then have different town, with a
Tech leader [...] per town [...]. we should have a bit of road between them, but real battles [...],
answer is damage, not enough knowledge is back to last town. each town should have a branch of tech, like
cloud, devops, etc etc and determines where you should go after the second town: medior. I understand
this is a large ask, so work on it on the sidelines. preview when you have stuff.. that way, it becomes a
real game".

This document is the design. The first slice (M1, section 8) is built behind the release flag
`worldMap`, off in production. Everything else here is a proposal; section 9 lists the questions only
Mark can answer, each with the default we build with if he does not.

**What we borrow and what we don't.** The structure is a genre convention: a starting town, short roads
with something on them, one leader per town who tests you, the next road opening when you win, a turn-based
fight. That is a concept, and concepts are fine (AGENTS.md rule 7). Names, characters, maps, art, music,
text, menus and the look of any existing game are not. In particular, from AGENTS.md rule 1 and DESIGN.md
"What we never do", all of which still apply:

- the leader is a **Tech Leader** (EN) / **Techleider** (NL), never a "gym" or "trainer";
- the meters are our own plates (Confidence, and the leader's own word), never "HP", never bars over two
  sprites facing each other;
- losing is "Out of confidence" and a walk back to town in our words, never fainting or blacking out;
- a leader gives a **title** in words and opens the next road; a badge is still earned only at a study
  desk's exam (rule 1's second exception says so in as many words; question 1 asks Mark whether to change it);
- the battle screen is the war room we already have (DESIGN.md, The fight), with one new kind of move:
  typing a command.

## 1. What exists, and what changes

Today the world is a line: Loopback Lane (home) → Junior Village → a gate interview (Ingrid, the rate
limiter) → Medior City → a gate interview (Noor) → Senior Metropolis, plus Kraakwijk (the night bus from
Medior City), and two flagged hills north of the village (Observatory Hill, Tower Ridge). The roads between
towns are a door at the map's edge: you step through the barrier and you are there. The career path is
chosen at Medior City (Petra), and opens that path's mentor and quests in the same city.

The world map keeps every town, quest and NPC, and changes three things:

1. **Roads.** Between towns there is a short road map with something on it: one or two people who stop
   you for a quick battle (three rounds), a sign, sometimes a pager that goes off on the way. A road is a
   walk of under a minute; it gives the world distance, not grind.
2. **Tech Leaders.** Each town has one leader, the person who keeps that town's systems running, with a
   fight that is harder and longer than a street battle and plays by its own rules (section 3). Beating
   the leader opens the road out of town. The gate interviews stay, as a town's ordinary battles.
3. **Branch towns.** After Medior City the road forks. The career path you choose there decides which
   branch town is "yours" (its road opens first), and each branch town is about one branch of tech with
   its own leader. Senior Metropolis is where the branches meet again.

## 2. The map

```
                    Observatory Hill ── Tower Ridge            (release flags observatory, statustower)
                           │
  Loopback Lane ──── JUNIOR VILLAGE                                   [leader: Ops, Hanneke]
   (home, No. 1)           │  library lane, east end
                           ╘══ Uplink Road ══╗                        (2 encounters; M1 ends at the relay hut)
                                             ║
                                       MEDIOR CITY                    [leader: Delivery]
                                             │  Petra: choose a path
            ┌──────────────┬─────────────────┼─────────────────┬──────────────────┐
            │              │                 │                 │                  │
       Wolkenrand     Deployhaven        Knooppunt         Pixelplein        (night bus N3)
       Cloud          DevOps / SRE       Networking        Frontend           Kraakwijk
       [platform]     [devops, sre]      [systems]         [swe]              Security [ethical]
            │              │                 │                 │                  │
            └──────────────┴────────┬────────┴─────────────────┴──────────────────┘
                                    │   any branch leader's title
                             SENIOR METROPOLIS                        [the architects' council, later]
                                    │
                                Datadelta                             Data (open to everyone, later)
```

- **Junior Village** is the starting town, free for everyone (DESIGN.md, Medior City: the supporter gate).
  Its leader is Hanneke, the **Ops Leader**: Linux, the shell, services, logs, disks and a first incident,
  the things every quest in the village teaches.
- **Uplink Road** leaves the village at the east end of the library lane and runs to Medior City. It is
  free like the village; the supporter gate stays at Medior City's edge. In M1 it ends at a relay hut, a
  half-built road and a sign ("Medior City: road works until M2").
- **Medior City** keeps everything it has. Its leader is the **Delivery Leader** (Git in a team, CI/CD,
  containers, a first Kubernetes question): the generalist's last test before the branches. Petra's path
  choice (unchanged) decides which branch road opens first.
- **Branch towns**, one per career path, our own names in the Dutch-flavoured style of Kraakwijk and
  Grachtgarant: **Wolkenrand** (Cloud; platform), **Deployhaven** (DevOps and SRE: pipelines, releases,
  SLOs, on-call; devops and sre), **Knooppunt** (Networking: DNS, routing, firewalls, load balancers;
  systems), **Pixelplein** (Frontend: the browser, caching, accessibility, performance; swe) and
  **Kraakwijk** (Security; ethical), which already exists and gets a leader. Every branch town is open to
  everyone once its road is: your path's road opens with the Medior leader, the others with your own
  branch town's leader. Nothing locks a player out for good (DESIGN.md, Career paths).
- **Senior Metropolis** opens with any branch leader's title (question 5). Noor's interview stays in
  Medior City as an ordinary battle.
- **Datadelta** (Data: SQL, pipelines, backups, privacy) is the one branch without a career path today; it
  comes last, open to everyone from Senior Metropolis.

The taxi (DESIGN.md, Taxi) stays, but only to towns the player has walked to once (`visited`, section 5):
the first time you go somewhere, you walk the road.

## 3. Tech Leader battles

A leader battle is a battle quest (`battle.yaml`, ARCHITECTURE.md, Battles) with a `leader` block. It
uses the war room, the plates, the moves, critical hits, hints and explanations exactly as every battle
does. What is different:

**Answer is damage.** The leader has a meter of their own (Hanneke's is **Resolve**; a leader may name
theirs) that starts at, say, 120. A good answer deals the round's stakes as damage (the number pops over
her plate: "Resolve -20"); a half-right one deals half and costs some Confidence; a wrong one costs
Confidence (the round's cost) and deals nothing. Every answer shows its explanation, as now.

**Knock-out, not a pass mark.** An ordinary battle plays every round and is won at 80% Confidence. A
leader battle ends the moment one side runs out:

- the leader's meter reaches 0: **won**. She is stamped **Handed over** ("Hanneke hands you the keys") and
  says the title she gives;
- your Confidence reaches 0: **out of confidence**;
- the rounds run out with the leader still standing: also lost ("Hanneke still has questions").

**Fair by construction.** The validator holds every leader battle to these rules, so balance is checked,
not hoped for:

- a perfect play wins, the worst play loses (as for every battle);
- **a leader forgives two misses**: the stakes of all main rounds add up to at least the leader's meter
  plus the two biggest stakes, so a player who gets two questions completely wrong can still win;
- the cost of a miss is at most a third of full Confidence, so no single answer ends the fight;
- every round names its branch (`topic`), and from M2 the town must have a quest or a study on that
  branch: the leader only asks what the town teaches.

Hanneke's numbers: Resolve 120, eight rounds of stakes 20 and cost 30, Confidence 100. A perfect play wins
in round 6; two misses still win in round 8; three misses lose (the rounds run out); four misses lose at
once (Confidence 0).

**Phases.** A leader changes gear as their meter drops: `phases: [{at: 50, line}]` shows a line when the
meter falls to 50% ("Hanneke opens the runbook. 'Fine. Production questions.'") and the war room marks it
(phase 2 of 2 in the header). The rounds are ordered easy to hard, so phase 2 is where the hard ones are.
From M3, a phase may also change the leader's move set (rounds tagged with a phase are drawn only in it).

**Questions and tasks.** Every turn the leader asks a question or gives a task:

| Move | What the player does | Graded |
| ---- | -------------------- | ------ |
| multiple choice (the existing `tradeoff`, `flaw`, `order`, `estimate`, `clarify`) | picks cards | as now (score.ts) |
| **type a command** (`command`, new) | types one command line at a `$` prompt | against the round's accepted commands: best 1, fair 0.5, anything else 0 |

A command round is graded by comparing words, never by running anything and never with `eval`: the line is
trimmed, runs of spaces count as one, a leading `sudo` is ignored when the task does not need root, short
flags may come in any order or together (`ls -la` = `ls -al` = `ls -l -a`) and options may come in any
order after the command. The content lists every reasonable way (`accept`) and the half-right ones
(`fair`: `systemctl restart nginx` when `reload` was asked for); after the answer the screen shows one
right line and the explanation. A leader asks for commands the village's terminals actually teach, so a
player who played the quests has typed them before. (The arcade's One-liner runs the line in the
simulator instead; a leader's command is about knowing the tool, so words are enough, and they are fast and
predictable on a phone.)

**Hints cost tokens**, as everywhere (DESIGN.md, AI tokens): a leader battle has hints like any battle
(after a miss, or on a second try), each a card with the price first, -1 token and -20% of the reward.
The mentor hint (release flag `mentorHints`) stays terminal-only.

**Losing: back to the last town.** "Out of confidence. You head back to Junior Village to regroup." The
end screen says what you keep (everything: money, quests, items, badges, tokens) and what you lose (this
fight: the leader is back at full Resolve). Its only button is **Back to the village**; there is no "Try
again" on the spot. The world fades and you stand in the last town you walked into (`lastTown`, section 5;
in M1 the battle's own `retreat` point, the east end of the library lane), with a walk back up the road. No
money is taken (question 4). The next try has a new card order, and hints come one try sooner (the
`attempts` fact), so a player who is stuck gets help.

**Winning.** The quest's reward (money, XP, a Career Trail stone), the leader's **title** (the Badges
screen's title row, `content/badges.yaml titles`, as Cora's Localhost Legend), and the road out of town
opens (from M2: the road's barrier is a door with `leader: <quest>`, like a gate's `town`). Fighting a
beaten leader again is the long version (extra rounds, no reward), as for every battle.

**Encounters on the road.** Short street battles (three rounds, the normal 80% rule), started by talking
to someone on the road: a hiker with a laptop, a courier whose scanner will not connect. They are optional
and pay a little (about €60 and 10 XP); one of them introduces the typed command before the leader asks
for one. Nobody jumps out at the player; the existing pager (`trigger: pager`) may go off on a road map,
which is the closest thing to a surprise we want.

## 4. How it fits the intro and the quests

- **Tilde** (the new-game intro) gets one line on her last page, behind the flag: "In every town somebody
  keeps the lights on. They will want to see what you know before they let you down the road."
- **At home**, nothing changes: mom (or the wife or husband) still sends you to Femke.
- **Junior Village's quests are the leader's syllabus.** Femke's Disk full and Bas's service-down teach the
  disk and services rounds; the library's Shell Scout study the permissions round; the night pager the
  incident round. From M2 Hanneke's challenge opens after three village quests (`available_when`), and her
  rounds name their branch, so the validator can check the village teaches it. In M1 she is open from the
  start, so the preview can be played in five minutes.
- **Terminal quests stay the heart of the game.** A leader asks for a command; a quest makes you use it on
  a broken machine. The leader is the check that you learned it, not the lesson.
- **The gate interviews** (Ingrid, Noor) become ordinary battles in the towns they guard now (question 2).
- **The supporter gate** does not move: Junior Village and Uplink Road are free; Medior City and everything
  after it opens with the unlock, early players free as promised.

## 5. Save format

M1 needs no new format: a leader battle is a quest (its state is saved), its title goes into the existing
`titles`, and the retreat point is in the battle's content.

M2 brings **format 14**, with a migration that loses nothing:

| Field | Type | Meaning | Migration from 13 |
| ----- | ---- | ------- | ----------------- |
| `lastTown` | town id | the last town walked into on foot or by taxi; a lost leader battle sends you there | the town of the save's current map; `junior` if the map is no town (home, a road, an interior of the village) |
| `visited` | town ids | towns reached at least once; the taxi goes only there | every town whose road is open today (so nobody loses a taxi ride they had) |

Leaders beaten stay `quests[<leader>] = "done"`, roads open from that (no new list), and the encounters on
a road are quests too. A road map has no town; `lastTown` changes only on a town's own maps.

## 6. Content per town

| | Quests | Street battles | Road encounters | Leader | Studies and badges |
| - | ------ | -------------- | --------------- | ------ | ------------------ |
| Junior Village (exists) | about 20 | 6 | — | 8 rounds + 4 extra, 1 phase line | 4 (exist) |
| Uplink Road (M1) | — | — | 2 (3 rounds) | — | — |
| Medior City (exists) | about 20 | 8 | — | 8 + 4, 1 phase line | 3 (exist) |
| Each branch town (new) | 4 to 6: three terminal, one or two battles, one side job | 2 | 2 on its road | 10 + 4, 2 phase lines | 1 (new or moved from Medior) |
| Senior Metropolis (exists) | as now | as now | 2 on the way in | later | — |

A branch town is roughly the size of Kraakwijk (a 32 x 24 map, one building with an interior, four to six
NPCs) and its road a 40 x 12 strip. In engineering effort, a branch town is three pull requests: the map and
NPCs; the quests (each played in a test, as now); the leader and the road. With six branch towns that is the
better part of a month on the sidelines; the order is Mark's call (section 8).

Every leader round, like every round, has an explanation for every answer in both languages, and the leader
asks only what their town teaches.

## 7. What M1 builds (behind `worldMap`)

- **Release flag `worldMap`**, off in `src/core/flags.json`. Content marked `release: worldMap` (the road's
  map, its people, Hanneke's quest, the global strings) is left out of a build without it, the village's door
  onto the road is left out too, and `tools/check-dist.mjs` refuses `dist/` when a trace of it is there. The
  hints preview turns it on (`tools/preview/deploy.sh hints`).
- **Uplink Road** (`content/maps/uplink-road.json`): from the east end of Junior Village's library lane, a
  road through the woods, two encounters (Tijs, a hiker with a laptop; Yara, a courier whose scanner will not
  connect), and at the end the relay hut with Hanneke, the Ops Leader. The village changes by two trees: the
  library lane runs on to the map's edge, which with the flag off is just the edge of the village.
- **Hanneke's battle**: eight rounds, five with cards and three typed commands, Resolve 120, Confidence 100,
  one phase line at 50%, knock-out rules, two hints, a title (Village Operator / Dorpsoperator) and a reward.
  Losing sends you back to the east end of the library lane.
- **The engine**: the `command` round (score.ts, schema, validator), the `leader` block (knock-out, the
  fairness checks above, phases, retreat), the war room's command line with a `$` prompt, the phase line, the
  "Back to the village" end screen.

## 8. Milestones

| | What | Done when |
| - | ---- | --------- |
| **M1** | One road out of Junior Village with two encounters; Hanneke's leader battle (cards and typed commands, damage, phases, knock-out, retreat, title); the `worldMap` flag | in the hints preview, Mark has played it |
| **M2** | Uplink Road reaches Medior City (the village's east road becomes the road's start); Hanneke opens it, after three village quests; Ingrid's interview moves into Medior City; Medior's Delivery Leader; Petra's choice opens the first branch road; save format 14 (`lastTown`, `visited`); the taxi only to visited towns | the road from home to Medior City is walkable, both leaders are fair by the validator, an old save loses nothing |
| **M3** | The first branch town and its road, with its leader: Mark picks which (default: Wolkenrand, Cloud, because the Cloud branch has the most content to move); Kraakwijk gets its leader | a player of that path can walk there, win and come back |
| **M4** | The other branch towns, one pull request series each, in Mark's order | each as M3 |
| **M5** | Senior Metropolis opens with a branch leader's title; a town-map screen in the menu (our own art: the sketch above, towns lit once visited); Datadelta | the world is one map you can walk end to end |

Each milestone ships behind `worldMap` to the hints preview first; production gets it when Mark says so,
in one switch, the way the intro went live.

## 9. Questions for Mark

1. **The leader's prize.** AGENTS.md rule 1 says a badge is never handed out by a town's leader. Should a
   Tech Leader give a badge of its own after all (a third exception to rule 1), or a title in words?
   Default: a title, and the road opens; badges stay at the study desks.
2. **The gates.** Should Hanneke replace Ingrid's rate-limiter interview as the way to Medior City (M2)?
   Default: yes; Ingrid's interview moves into Medior City as an ordinary battle, Noor's likewise for Senior.
3. **Branch towns.** One branch town per career path (Cloud, DevOps/SRE, Networking, Frontend, Security
   = Kraakwijk), Data later for everyone? Default: yes, in that order after Medior, starting with Cloud.
4. **The price of losing.** Should losing to a leader cost money, as a "taxi home"? Default: no; it costs
   the walk back and the fight, nothing else.
5. **Senior Metropolis.** What opens it once the branches exist: one branch leader's title, or two?
   Default: one (your own path's), so a player can reach the top without doing every branch.
