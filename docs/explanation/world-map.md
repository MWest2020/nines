# The world map: towns, roads and Tech Leaders (design)

Mark, mail of 14 Dec 2026 (the franchise words left out, AGENTS.md rules 1 and 7): "I think I want a
[region]-type of map. Junior village being the [starting] town [...]. Then have different town, with a
Tech leader [...] per town [...]. we should have a bit of road between them, but real battles [...],
answer is damage, not enough knowledge is back to last town. each town should have a branch of tech, like
cloud, devops, etc etc and determines where you should go after the second town: medior. I understand
this is a large ask, so work on it on the sidelines. preview when you have stuff.. that way, it becomes a
real game".

This document is the design. M1 and M2 (section 8) are built behind the release flag `worldMap`, off in
production. Mark answered the five questions of section 9 on 15 Dec 2026 (issue #160), and asked for the
fights to be turn-based (section 3, The fight is turn-based); the rest is still a proposal.

**What we borrow and what we don't.** The structure is a genre convention: a starting town, short roads
with something on them, one leader per town who tests you, the next road opening when you win, a turn-based
fight. That is a concept, and concepts are fine (AGENTS.md rule 7). Names, characters, maps, art, music,
text, menus and the look of any existing game are not. In particular, from AGENTS.md rule 1 and DESIGN.md
"What we never do", all of which still apply:

- the leader is a **Tech Leader** (EN) / **Techleider** (NL), never a "gym" or "trainer";
- the fight is turn-based (Mark, 15 Dec 2026): three actions in a row of our own words (Answer, Backpack, Walk
  away), the leader's own moves, statuses and speed; never the franchise's menu words, its two-by-two box,
  creatures, effectiveness or fainting lines;
- the meters are our own plates (Confidence, and the leader's own word), never "HP", never bars over two
  sprites facing each other;
- losing is "Out of confidence" and a cup of coffee in the last town's café ("it happens to the best of us"),
  never fainting or blacking out;
- a leader gives a **badge** of its own and opens the next road (Mark's answer 1; AGENTS.md rule 1's third
  exception), with its own seal in the town's row of the Badges screen; no badge case, no gym;
- the battle screen is the war room we already have (DESIGN.md, The fight), with one new kind of move,
  typing a command, and the turn layer on top of it.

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
3. **Branch towns.** After Medior City the road forks, and each branch town is about one branch of tech with
   its own leader. The career path you choose there **suggests** a branch town (Mark: "Branch town should
   just be suggestions."); every branch road is open once Medior's leader is beaten. Senior Metropolis is
   where the branches meet again.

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
  choice (unchanged) suggests a branch town; it locks none (Mark's answer 3).
- **Branch towns**, one per career path, our own names in the Dutch-flavoured style of Kraakwijk and
  Grachtgarant: **Wolkenrand** (Cloud; platform), **Deployhaven** (DevOps and SRE: pipelines, releases,
  SLOs, on-call; devops and sre), **Knooppunt** (Networking: DNS, routing, firewalls, load balancers;
  systems), **Pixelplein** (Frontend: the browser, caching, accessibility, performance; swe) and
  **Kraakwijk** (Security; ethical), which already exists and gets a leader. Every branch road opens with
  the Medior leader's badge; your path only suggests where to go first. Nothing locks a player out (DESIGN.md,
  Career paths).
- **Senior Metropolis** opens with one branch leader's badge (Mark's answer 5: "one, I think"). Noor's
  interview then moves into Senior Metropolis as an ordinary battle (answer 2); until a branch town exists
  (M3) she keeps guarding its road.
- **Datadelta** (Data: SQL, pipelines, backups, privacy) is the one branch without a career path today; it
  comes last, open to everyone from Senior Metropolis.

The taxi (DESIGN.md, Taxi) stays, but only to towns the player has walked to once (`visited`, section 5):
the first time you go somewhere, you walk the road.

## 3. Tech Leader battles and interviews

A leader battle is a battle quest (`battle.yaml`, ARCHITECTURE.md, Battles) with a `leader` block. It
uses the war room, the plates, the moves, critical hits, hints and explanations exactly as every battle
does. What is different:

**The fight is turn-based (Mark, 15 Dec 2026, #160).** "I want the interviews, the terminal, and the tech
leader battles to be quite like a [classic monster-RPG] battle", with an action each turn, items, the leader's
own moves, damage as power times a modifier, status effects and speed order; "So, no [creatures] (yet). Just
Nines and the techlead." We write our own small loop in our stack (`src/battle/turns.ts`, pure, unit-tested,
on top of the engine that still grades every answer); concepts only, never a name, sprite, sound, UI or text of
any game or engine. While `worldMap` is on, every Tech Leader's fight and every interview (kind design) plays so:

- **A turn.** The question is on the table. The player picks one action from a row of three: **Answer** (the
  cards, or the `$` prompt: a right answer is damage), **Backpack** (an item) or **Walk away** (the fight ends,
  nothing recorded, nothing lost). The leader uses one move a turn. The quicker side goes first: the player's
  speed is 6, the leader's is in content (`turns.speed`, Hanneke 5, Marloes 6; ties go to the player), and
  statuses change it. A quicker leader moves before the player chooses; a slower one after the answer.
- **The leader's moves** (`turns.moves` in battle.yaml, used in turn, the ones marked `phase: 2` only after the
  first phase line): each has a name and a line in our words, a `power` (Confidence lost: power times the
  modifier, 1, or 1.5 in the leader's second phase) and maybe a status. Hanneke: Pager (8), Curveball (rattled),
  On-call week (4, on-call fatigue), and from her second phase Postmortem (8). Marloes: Deadline, Curveball,
  Hotfix Friday, Change freeze. An interviewer's moves (the defaults: Listens, Curveball, Takes notes) cost no
  Confidence, so an interview is still passed at 80% and a perfect play keeps 100%.
- **Statuses**, in words under the player's plate: **rattled** (after a curveball: the next miss costs half
  again, gone after that answer), **on-call fatigue** (4 Confidence at the end of each turn and 2 less speed,
  for 3 turns), **focused** (after a coffee: 2 more speed for 2 turns).
- **Items.** **Coffee**, carried in the backpack (save format 14 `bag`, at most five), bought for €15 at a café's
  counter (Café Localhost, the Byte Bakery, Kernel Koffie): +30 Confidence, ends on-call fatigue, makes you
  focused; it uses your action, so the leader still moves. The **haiku hint**: three short lines that strike a
  wrong card, set an order's first step or name a command's tool; it costs one AI token through the hint path
  every hint uses (core/tokens.ts, the key `haiku:<round>`, lowering the reward like any hint) and no action.
- **Fair by construction, turn by turn.** The validator plays every turn-based fight with its opponent's moves
  and no items: a perfect play wins, the worst loses, and a leader forgives two complete misses wherever they
  fall (a miss after the strongest modifiers costs at most a third of Confidence). Hanneke and Marloes have
  Confidence 160 for it; a third miss still loses.
- **On the battle scene (Mark, 15 Dec 2026).** "I want like in the picture. But instead of [the hero] Nines and
  instead of [the opponent] the tech lead." Every one of these fights plays on a battle scene in that genre's
  layout: the leader or interviewer from the front at the upper right, Nines from behind at the lower left, a box
  each with a name, a level and the meter, the turn told line by line in a message box, the menu beside it, our
  own figures, frames, words and jingles (DESIGN.md, The battle scene; AGENTS.md rule 1's exception).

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

**Losing: to the café.** Mark's answer 4: "be transferred to the local cafe and have someone say it happens to
the best or something". The end screen's only button is **Head back** (since 17 Dec 2026 it no longer lists what you keep: the café's
line says nothing is taken, and the player finds the rest out; DESIGN.md, 2–3 lines, then the fight); there is
no "Try again" on the spot. A line says you end up in the last town's café with a cup in your hands, the world
fades, and you stand in the café of the last town you walked into (`lastTown`, section 5; `cafe` per town in
content/roadmap.yaml: Café Localhost in Junior Village, the Byte Bakery in Medior City, Kernel Koffie in
Senior Metropolis), where its host (Dewi, Lotte, Floor) says it happens to the best of us. No money is taken.
A town without a café sends you to the leader's own `retreat` point. The next try has a new card order, and
hints come one try sooner (the `attempts` fact), so a player who is stuck gets help.

**Winning.** The quest's reward (money, XP, a Career Trail stone), the leader's **badge** (Mark's answer 1;
`content/badges.yaml leaders`, a seal of its own in the town's row of the Badges screen: Hanneke's Village
Operator, Marloes's Release Captain), and the road out of town opens: the leader's fight is the town's gate
(`trigger: {kind: gate, town}`), so the road's barrier lifts as any gate's does. Fighting a beaten leader again
is the long version (extra rounds, no reward), as for every battle.

**Encounters on the road.** Short street battles (three rounds, the normal 80% rule), started by talking
to someone on the road: a hiker with a laptop, a courier whose scanner will not connect. They are optional
and pay a little (about €60 and 10 XP); one of them introduces the typed command before the leader asks
for one. Nobody jumps out at the player; the existing pager (`trigger: pager`) may go off on a road map,
which is the closest thing to a surprise we want.

**More short fights, on the scene (Mark, 16 Dec 2026).** After playing the battle scene: "Wel moeten er daarna ook
wat meer van deze korte gevechten komen her en der." Five more street battles, each with a `turns` block of its own,
so they play on the battle scene (the validator allows `turns` on kind `stakeholder` since then; a street battle
without it keeps the war room): **Wout** (`uplink-wout`, a surveyor whose upload runs by hand and never from cron:
the log, `crontab -l`, cron's short PATH) and **Nienke** (`uplink-nienke`, a birdwatcher whose nest-box camera is off
after a power cut: enabled versus started, `systemctl enable --now`, the journal) on Uplink Road; **Mirthe**
(`village-mirthe`, the village's lost-pets page: the error log, `grep -i`, `tail -f`) at Junior Village's east edge
by the library lane; **Stijn** (`medior-stijn`, a food truck's menu board in CrashLoopBackOff: `kubectl logs
--previous`, config in the Deployment) and **Bregje** (`medior-bregje`, git in a team: a merge conflict, `git
status`, a rejected push) in Medior City. Three rounds each with one typed command, the normal 80% pass mark, moves
that cost nothing (a curveball only makes the next miss cost more), €40 to €60 and 8 to 12 XP, open from the start
(the Medior two behind the supporter gate like the city), never a gate. Tijs and Saar still play in the war room.

## 4. How it fits the intro and the quests

- **Tilde** (the new-game intro) gets one line on her last page, behind the flag: "In every town somebody
  keeps the lights on. They will want to see what you know before they let you down the road."
- **At home**, nothing changes: mom (or the wife or husband) still sends you to Femke.
- **Junior Village's quests are the leader's syllabus.** Femke's Disk full and Bas's service-down teach the
  disk and services rounds; the library's Shell Scout study the permissions round; the night pager the
  incident round. Since M2 Hanneke's challenge opens after three village quests (`requires`: Disk full, the
  service that is down and the broken pipeline, the three Ingrid asked for). Her rounds do not name a branch
  yet (a gap for M3).
- **Terminal quests stay the heart of the game.** A leader asks for a command; a quest makes you use it on
  a broken machine. The leader is the check that you learned it, not the lesson.
- **The gate interviews** become ordinary battles (Mark's answer 2): Ingrid's on Medior City's plaza since M2
  (a release overlay, `content/quests/rate-limiter-interview/release/worldMap.yaml`, changes her trigger, start
  and spot while the flag is on), Noor's in Senior Metropolis once a branch leader's badge opens it (M3 to M5).
  Where Ingrid stood at the village's east road, Dirk the road worker sends you to Hanneke.
- **The supporter gate** does not move: Junior Village and Uplink Road are free; Medior City and everything
  after it opens with the unlock, early players free as promised.

## 5. Save format

M1 needs no new format: a leader battle is a quest (its state is saved), its title goes into the existing
`titles`, and the retreat point is in the battle's content.

M2 brings **format 14** (built), with a migration that loses nothing:

| Field | Type | Meaning | Migration from 13 |
| ----- | ---- | ------- | ----------------- |
| `lastTown` | town id | the last town walked into on foot or by taxi; a lost leader battle sends you there | the town of the save's current map; `junior` if the map is no town (home, a road, an interior of the village) |
| `visited` | town ids | career towns reached at least once; a road walked stays open whoever guards it now (core/game.ts `roadOpen`) | Junior Village, the save's town, and each town whose gate interview the save has won (Ingrid's: Medior City; Noor's: Senior Metropolis), so a player past Ingrid keeps Medior City when Hanneke takes over the gate |
| `bag` | item id -> count | what the player carries for a fight (coffee, at most five) | empty |

Leaders beaten stay `quests[<leader>] = "done"`, roads open from that (no new list), and the encounters on
a road are quests too. A road map has no town; `lastTown` changes only on a town's own maps. The taxi does not
yet keep to visited towns (a gap for M3: the night bus is Kraakwijk's only way in).

## 6. Content per town

| | Quests | Street battles | Road encounters | Leader | Studies and badges |
| - | ------ | -------------- | --------------- | ------ | ------------------ |
| Junior Village (exists) | about 20 | 6 | 1 at its east edge (Mirthe, on the scene) | 8 rounds + 4 extra, 1 phase line | 4 (exist) |
| Uplink Road (M1) | — | — | 4 (3 rounds; Wout and Nienke on the scene) | — | — |
| Medior City (exists) | about 20 | 8 | 2 (Stijn and Bregje, on the scene) | 8 + 4, 1 phase line | 3 (exist) |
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
  road through the woods, two encounters (Tijs, a hiker with a laptop; Saar, a courier whose scanner will not
  connect), and at the end the relay hut with Hanneke, the Ops Leader. In the village the
  library lane runs on to the map's edge, where three trees stood; with the flag off it ends in a hedge there.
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
| **M2** | Uplink Road reaches Medior City; Hanneke is its gate, after three village quests; Ingrid's interview moves into Medior City; Medior's Delivery Leader (Marloes, the Release Captain badge); Petra's choice suggests a branch town; the turn layer (actions, moves, statuses, speed, coffee, the haiku hint) for leaders and interviews; leaders give badges; a lost leader fight ends in the café; save format 14 (`lastTown`, `visited`, `bag`) | built behind `worldMap` (PR of 15 Dec 2026): the road from home to Medior City is walkable, both leaders are fair turn by turn by the validator, an old save loses nothing (tests/core/worldmap.test.ts). Not in it: the taxi to visited towns only. Since 16 Dec 2026 (Mark: "I saw not connected roads") the roads are one network: the village's main street and its library lane both lead onto Uplink Road, Medior City's west end leads back onto it (doors marked `unless: worldMap` keep the old ways for a build without the flag), every pavement runs on to the map's edge, and `tests/world/roads.test.ts` checks that every way off an edge has a road on both sides and a way back beside where it arrives |
| **M3** | The first branch town and its road, with its leader: Mark picks which (default: Wolkenrand, Cloud, because the Cloud branch has the most content to move); Kraakwijk gets its leader | a player of that path can walk there, win and come back |
| **M4** | The other branch towns, one pull request series each, in Mark's order | each as M3 |
| **M5** | Senior Metropolis opens with a branch leader's title; a town-map screen in the menu (our own art: the sketch above, towns lit once visited); Datadelta | the world is one map you can walk end to end |

Each milestone ships behind `worldMap` to the hints preview first; production gets it when Mark says so,
in one switch, the way the intro went live.

## 9. Questions for Mark (answered 15 Dec 2026, #160)

Mark's answers, by mail: 1. "Yeah a tech leader should give the badge" (built: leader badges). 2. "yes"
(built for Ingrid; Noor with the branch towns). 3. "Branch town should just be suggestions." (built: Petra
suggests, nothing locks). 4. "yes. And be transferred to the local cafe and have someone say it happens to the
best or something" (built: the café, no money). 5. "one, I think" (Senior Metropolis opens with one branch
leader's badge, from M3 on). The questions as they were asked:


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
