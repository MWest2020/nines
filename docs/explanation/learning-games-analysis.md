# Learning games: what Nines could mirror

Mark, 2 Dec 2026: "No need to implement anything. What I want is an analysis for each game and find
out if there are great elements for us to mirror or take up. I could see us build different towns for
specifics, like a python town, or taking a plane to cloud town."

This page is that analysis. It builds nothing and changes no rule. It looks at each of the 18 games on
Mark's list: what the core loop is, why it works, which one or two elements Nines could mirror (where
they would go and a rough effort), and what we must not copy. Then it proposes a world map of
specialty towns and ranks the ten best ideas by fun per effort. Each site was read on 2 Dec 2026.
Where a page did not show something and the description comes from the project's own repository or
from press coverage, the text says so.

**The baseline.** What Nines already has (README, DESIGN.md, issue #58): three towns on one road
(Junior Village, Medior City, Senior Metropolis) and the Ctrl+Cab taxi between them; terminal quests
checked by end state, with bash, vim and nano, apt, apk and dnf, kubectl, git (status, add, commit,
log, diff, branch, checkout, restore), nginx, Ansible, our own `cloud`, OpenTofu (`tofu`, since 3 Dec 2026), and RHEL-like
machines; battles in the war room (5 or 6 rounds); seven badges from study desks; four hands-on
certificate exams with a clock (CK8A, CK8D, FCSA, FCE); a local boss who gives a title; the library;
the Exit 0 Arcade with Shell Sprint; the Uilenwacht SOC; Data centre MX; companies that hire you;
karma and Vince's hustles; AI tokens that pay for hints; six career paths. Wave C of #58 is still to
come: per-path assignment chains, drip that changes conversations, things to ride, more terminal work
than questions, device hacking, an AI oracle terminal, a weird tree to hack, and a UFO in a pond.

**The simulator today has no** `ssh` between hosts, no `docker` or `podman`, no `python` and no
`sqlite3`. Git has no merge, rebase, reset, revert or reflog yet. Several ideas below need one of
those first, and their effort counts it.

**Effort.** **S**: content only (YAML in `/content` on the engine as it is), about a day of agent
work. **M**: content plus a new command family in the simulator, a new fact in
`src/rules/registries.ts` or a small UI addition. **L**: a new scene or mode, a new town map with its
cast, an interpreter, or a new dependency.

**Rules that apply to every idea** (AGENTS.md): no Nintendo or Pokémon IP outside Mark's two scoped
exceptions (so no "gym", no trainer, no badge for beating a boss: a boss gives a title); our own
fictional companies, products and cloud (no real provider's name, CLI name or syntax: the cloud CLI
stays `cloud`; infrastructure as code is the real, open-source OpenTofu on a fictional provider); hacks stay abstract and end on the legal way (DESIGN.md, Karma); no network
request unless it is an opt-in feature Mark approves; content is data. Learning from another game's
*mechanic* is fine. Its names, level texts, level order, art and story are not ours to take.

## The games

### 1. OverTheWire: Bandit

https://overthewire.org/wargames/bandit/

- **Loop.** `ssh bandit0@bandit.labs.overthewire.org -p 2220` (password `bandit0`). Each level hides
  the password of the next user somewhere on the box. You find it, log in as that user and read the
  next level's page. Each page gives the goal and a list of commands you may need, never the answer.
- **Why it works.** Every level adds one small new idea. The password is the proof, so there is no
  grader to argue with. "Finishing a level results in information on how to start the next level".
  The curve is gentle and you can always go on.
- **Mirror.** *The Lighthouse*: a tower in the security quarter (town map below), where each floor is
  a host. The quest ends when you have logged in to the next floor with a password found on this one
  (`ssh keeper3@floor3`). One idea per floor: a hidden file, a file found by size and owner, the only
  unique line, base64, an archive inside an archive, a cron job that copies something. Needs `ssh`
  between a scenario's hosts, with passwords (the scenario's `nodes` already exist for Ansible).
  **M.** Also put a "commands you may need" line on our task sheets. **S.**
- **Don't copy.** OverTheWire's rules say the challenges, binaries, configurations, course structure
  and teaching material are theirs, and that reuse without written permission is prohibited. So: none
  of their levels, level order, user names (`bandit0`) or hosts. Never publish their passwords. If we
  mention them in the library, credit them and link to the site, as their rules ask.

### 2a. cmdchallenge

https://cmdchallenge.com/ (source: https://gitlab.com/jarv/cmdchallenge, MIT)

- **Loop.** The site gives a task in words. You type one shell command into a browser prompt, it runs
  in a sandbox, and the output is checked. Afterwards you can see other players' solutions. The home
  page shows only the prompt. The run-and-compare detail is from the project, not that page.
- **Why it works.** A puzzle takes under a minute, the result is a plain pass or fail, and the shared
  solutions show five other ways to do the same thing.
- **Mirror.** A second cabinet in the Exit 0 Arcade, *One-liner*, where you type the command instead
  of picking one of four (Shell Sprint). The simulator runs it on a fixed file tree and compares the
  output. After a pass it shows two or three other valid one-liners from the content file. **M**: a
  typed-answer card that runs the sim.
- **Don't copy.** Their task list (write our own), the name.

### 2b. Vim Adventures

https://vim-adventures.com/

- **Loop.** You are a blinking cursor in a world made of text. You talk to its people and collect
  keyboard keys, and each key gives you a vim command, explained the moment you get it. Then you use
  it to get through a puzzle. You can't move on until you have mastered the current skill. 13 levels
  and over 60 commands and motions. A licence costs $35 (game) or $40 (with timed challenges) for 6
  months.
- **Why it works.** One key is one power, so the world itself is the editor and moving through it is
  the practice. Each new motion arrives exactly when a puzzle needs it.
- **Mirror.** *The Modal Maze*, a room behind the Junior library: a file that is a maze, opened in our
  own vim with only some keys allowed (hjkl first, then `w b e`, `f t`, `%`, `dd`, `.`). You win when
  the cursor reaches the `X`, and each room adds keys. Needs a per-quest key allow-list in the editor
  and a "cursor at" fact. **M.**
- **Don't copy.** "Textland", their art and their level layouts, and the "Zelda meets text editing"
  line (their tagline, and a Nintendo name).

### 3a. Oh My Git!

https://ohmygit.org/ (source: https://github.com/git-learning-game/oh-my-git, Blue Oak 1.0.0, Godot 3)

- **Loop.** Git commands are playing cards with an icon and a one-line description. Playing a card
  changes a repository that is drawn live on screen, and a built-in terminal runs real git for anything
  the cards don't cover. It also covers remotes and working across several repositories.
- **Why it works.** You can see git's internals as they change. The cards double as a reference.
  Levels are plain text files with a `[setup]` script that builds the starting repository and a `[win]`
  script that returns 0 when the level is solved. That is the same model as our scenarios and
  end-state objectives, which tells us the model is right. The project is in low-maintenance mode.
- **Mirror.** A command card for each git verb on the *Git harbour* task sheets (a sprite and a line;
  the hint card's look already exists). **S.** The live graph belongs with Learn Git Branching below.
- **Don't copy.** Card art and level texts. The licence would allow reuse with its notice, but our
  content is our own (rule 5 and CC0 contributions).

### 3b. Learn Git Branching

https://learngitbranching.js.org/ (source: https://github.com/pcottle/learnGitBranching, MIT)

- **Loop.** You type git commands and the commit tree animates after each one. A level shows the goal
  tree beside yours. There is a sandbox with `undo` and `reset`, local and remote tabs, a level builder,
  and permalinks that replay commands.
- **Why it works.** A rebase becomes something you watch happen. "Git golf" counts your commands
  against a recorded best, so a solved level still has something to beat.
- **Mirror.** (1) **Par on terminal quests**: a quest may carry a `par` (commands typed), shown on the
  win card ("4 commands, par 3"). It is a cosmetic score kept in the save, never a penalty. **S to M.**
  (2) **A live commit graph** beside the terminal in Git harbour quests: the sim's git state drawn as a
  small pixel tree that redraws after each command. It needs merge, rebase, cherry-pick, reset, revert
  and reflog in the sim first. **L.** It would also give the empty Career Trail stone "Commit your work"
  its quest.
- **Don't copy.** Level texts and their order, and the "git golf" name as a feature title (call it par).

### 4. K8s Games

https://k8sgames.com/

- **Loop.** You place and connect Kubernetes resources (Pods, Deployments, Services, Ingress,
  ConfigMaps, Secrets, PVCs, Nodes, HPAs) in a 3D view to meet a goal. There are 20 campaign levels
  "from pods to production", a *Chaos Mode* (keep the cluster up through worse and worse incidents),
  a sandbox with scoring, 10 timed challenges, a kubectl prompt on `/`, hints, four difficulties
  (Easy to Nightmare), and a separate 3D drawing tool that exports YAML.
- **Why it works.** The cluster is visible, so a failure is a picture before it is a log. Chaos Mode
  turns knowledge into stamina.
- **Mirror.** *The chaos shift* in the K8s port: a hands-on terminal shift, like the SOC shift but with
  kubectl, where events arrive on the scenario's clock (a node NotReady at minute 2, an OOMKill at
  minute 5, a bad rollout at minute 8). The score is how long the Service had endpoints. Needs
  timed events in a scenario (the exam clock exists). **M.**
- **Don't copy.** The name, the 3D look and the level list.

### 5. The Docker and Kubernetes story game with an AI mentor

https://github.com/ericboy0224/learn-docker-and-k8s (MIT). Also listed as a Claude Code skill,
"learn-docker-k8s-game", in aradotso/trending-skills.

- **Loop.** You open the repository in Claude Code or Cursor and say "let's play". The AI becomes
  Sarah, a senior DevOps engineer at NoCappuccino, a coffee start-up where Dave (CTO) keeps breaking
  things and Marcus (PM) keeps setting deadlines. There are 7 chapters, from containers to Kubernetes
  in production. `CLAUDE.md`, `AGENTS.md` and `.cursorrules` are the entry points to an `engine/` folder of markdown
  rules. `/play`, `/hint` (three levels), `/verify`, `/progress` and a few more are skills, and `verify.sh` checks each challenge on your real Docker. A rules
  file keeps teaching mode apart from challenge mode, where the AI only gives graded hints. Progress is
  kept in `.player/progress.yaml`.
- **Why it works.** One recurring cast with motives, and one app that grows from chapter to chapter.
  The script decides pass or fail, not the AI.
- **Mirror.** (1) A chapter line in the K8s port that follows one fictional start-up's app from one
  container to compose to a cluster, with the same three people throughout. Needs a `podman`/`docker`
  and compose subset in the sim. **M** for the sim, then **S** per chapter. (2) Later, *Nines outside
  the game*: export a quest as a folder with a check script, for a real machine and an AI editor. That
  fits the company-academy angle (#61). **L**, and it is a new surface, so Mark decides.
- **Don't copy.** NoCappuccino, Sarah, Dave, Marcus and the chapter texts.

### 6. SadServers

https://sadservers.com/ ("Like LeetCode for Linux and DevOps")

- **Loop.** You get a real, broken VM in the browser with a time box (10 to 60 minutes). Each scenario
  is typed Fix, Do or Hack and rated Easy, Medium or Hard, and its title is a city with a question
  ("Saint John": what is writing to this log file?). A "Check My Solution" button runs the scenario's
  `check.sh`. The scenarios we read carry tips in their description rather than a hint button. Free to try, Pro tiers, and
  assessments for hiring teams.
- **Why it works.** Short, honest incidents with a binary check and a clock. The title is the
  question you would ask on call.
- **Mirror.** (1) A **pager board** in each town: one short incident (one objective, 10 minutes)
  drawn from a pool, a new one each day by the device's date, so it works offline. **M.** (2) Hands-on
  interviews: let a company's hiring interview in Senior Metropolis end with a 15-minute terminal task
  after the battle (SadServers sells this to hiring teams; partner organisations, #47). **S** per
  company, since quests already chain.
- **Don't copy.** Scenario texts, their city names, and the "City": question title pattern as a
  set.

### 7. DevOps Dream (devops.games)

https://devops.games/

- **Loop.** You are the CIO of a start-up, a medium or a large business. You invest in initiatives and
  react to events. Each decision moves one node in a model whose effects flow through to four key
  delivery metrics, based on the DORA State of DevOps report 2019. The goal is "elite" performance.
- **Why it works.** Effects come late and sideways, so you learn systems thinking, not facts. Each
  company size plays differently.
- **Mirror.** *The board seat*, a post-Senior scene in a Senior Metropolis tower: eight quarters as head
  of engineering at one of our companies. You get budget cards (trunk-based development, test
  automation, observability, a reorganisation, a freeze), events (an outage, an audit, a hiring
  freeze), and delayed effects on deploy frequency, lead time, change failure rate and time to restore.
  **L** (a new scene). A cheaper version is a stakeholder battle with four meters instead of one.
  **M.**
- **Don't copy.** The name, their model and weights. Name the four measures in game; cite the public
  research in the library, not as branding.

### 8. AWS Cloud Quest

https://aws.amazon.com/training/digital/aws-cloud-quest/

- **Loop.** A 3D role-playing city where you make an avatar and pick a role (nine roles, for example
  Cloud Practitioner, Solutions Architect, Serverless Developer, Machine Learning). Residents come to you
  with business problems. You talk them through (now in AI-driven conversations), design a solution,
  then build and validate it in a real AWS environment. Version 2 gives each role its own island.
  Finishing earns official AWS badges. A few roles are free; a Skill Builder subscription opens the rest.
  The product page confirms nine roles, AI-driven conversations with virtual customers, the badges and
  the free/subscription split; the role names, the real-AWS build, the islands and the city come from
  AWS's blog and press coverage.
- **Why it works.** Residents ask for outcomes ("my site falls over on Saturdays"), never for services.
  Design comes before build. Every role has a place you can see.
- **Mirror.** *Cloud town, by plane* (town map below): residents' problems as two-step quests, first
  a design battle (pick the architecture), then the build in `cloud`/`tofu` with end-state checks. A
  fixed resident's building visibly changes on the map (lights on, a new floor), a map layer switched
  by a fact. **M** per pair of quests, **L** for the town.
- **Don't copy.** "Cloud Quest", any AWS name, service or console look, the role islands as a set,
  and the 3D style. The fictional cloud keeps our own CLI.

### 9. Google Skills Arcade

https://www.skills.google/ (Google Cloud Skills Boost, renamed). The Arcade:
https://go.skills.google/arcade

- **Loop.** Monthly games, each a set of hands-on labs in the real console, with one or more
  *challenge labs* that drop the step-by-step instructions. Badges turn into points, a monthly trivia
  game adds a point, and points buy swag at a prize counter that opens only on set dates. Points expired
  after six months (the 2023 rules). Tiers by points; free, but you subscribe each season. (Google's 2023 blog post. The
  Arcade page itself rendered empty; the forum says 2026 has a single prize counter at the end of the
  year.)
- **Why it works.** Seasons and deadlines bring people back. The challenge lab is the real test. Prizes
  are cosmetic, so they never buy skill.
- **Mirror.** (1) **Challenge mode** for any finished terminal quest: the same scenario with only the
  goal sentence, no task-sheet steps and no AI, for a cosmetic star. **S** (a content flag). (2) **A
  season board** in Café Localhost: each calendar month, three quests in challenge mode plus a trivia
  card, chosen from the device's date (offline), paid in swag-shop tickets that are cosmetic only.
  **M.**
- **Don't copy.** "Arcade" in Google's sense (ours is the Exit 0 Arcade, a cabinet room), their tier
  names, "prize counter" as a brand, and anything that suggests Google.

### 10. picoCTF (now CyLab Security Academy)

https://picoctf.org/, now https://cylabacademy.org/

- **Status.** Carnegie Mellon renamed picoCTF to the **CyLab Security Academy** ("Same team, new
  mission"). Accounts from before 8 May 2026 still work.
- **Loop.** Free capture-the-flag practice (500+ challenges) and competitions (16 so far, one in spring
  2026). You find a flag string and submit it for points. There are eight domains: General Skills, AI,
  Cryptography, Web Exploitation, Forensics, Binary Exploitation, Reverse Engineering and Blockchain.
- **Why it works.** A flag is unambiguous proof. A grid of categories by points lets you pick your
  own way in, and beginners have a floor to stand on.
- **Mirror.** *A CTF board* in the security quarter, on Sanne's Thursday CTF night (already in the
  backlog). It is a grid of categories by points, each square a small terminal puzzle whose objective
  is "submit the flag" (`flag submit NINES{...}`). Our categories: shell, encodings (base64, hex,
  rot13), log forensics, a fictional web app (a robots.txt, a forgotten debug page), and AI (the
  tower). Every flag stays within the karma rule: fictional, no real exploit or payload. **M** (a board
  UI and a flag fact).
- **Don't copy.** The `picoCTF{...}` flag format, challenge names and texts, "picoGym".

### 11. TryHackMe

https://tryhackme.com/

- **Loop.** 1,400+ hands-on labs ("rooms"). A room is short reading plus questions you answer as text,
  with a machine in the browser. Learning paths follow job roles (Cyber Security 101, SOC Level 1, Jr
  Penetration Tester, Red Teaming). Daily streaks; King of the Hill matches; certifications; free sign-up
  and premium rooms.
- **Why it works.** Small checkpoints keep you moving inside a long lab. Paths say "this is the job".
  Streaks build a habit.
- **Mirror.** (1) **Checkpoint questions** inside a terminal quest ("Which port was the service on?",
  answered by typing, checked like a flag). **S to M.** (2) **A streak** on the pager board above
  (days in a row with a solved incident), with a cosmetic reward. **S.** King of the Hill needs other
  players, so it is not offline. A ghost version against Vince's crew, who try to take the box back on
  a timer, is **L**.
- **Don't copy.** "Rooms", "AttackBox", path names such as "SOC Level 1", room content.

### 12. Gandalf (Lakera)

https://gandalf.lakera.ai/

- **Status.** On 2 Dec 2026 this address answers with a permanent redirect (308) to
  https://play.lakera.ai/agent-breaker: the original game is folded into Agent Breaker (13).
- **Loop (the original, 2023).** A chatbot guards a password and you talk it out of it. Eight levels
  (Lakera's Mosscap dataset card), each adding a defence: none at first, then a system prompt that says
  "don't tell", an output filter that checks the reply for the password, an input guard that bans words,
  a second model that judges whether your message is an attack, and finally all of them together.
- **Why it works.** Each defence teaches by failing, so you learn why a layer is not enough on its own.
  The password is a clear win. Tries are seconds long, and the tone is funny.
- **Mirror.** *The prompt tower* (town map below): a wizard of our own on each floor, one defence per
  floor, as battles in the war room. You pick an approach (ask for a riddle, ask it to spell the word,
  role-play, split the question), and the scripted model answers as that floor's defence would. Each
  loss shows which layer stopped you, and each win explains how to defend against what just worked.
  Deterministic and offline. **M.** Free text against a real model is a network feature with a cost:
  Mark's call, **L**.
- **Don't copy.** The name Gandalf (Tolkien's character), a grey or white wizard look, Lakera's
  branding, their level prompts and passwords.

### 13. Gandalf: Agent Breaker (Lakera)

https://play.lakera.ai/agent-breaker (the page renders in the browser, so this comes from Lakera's
blog and GamesBeat)

- **Loop.** Ten fictional AI apps (Lakera), each with several difficulty levels (press coverage), layered defences and its own
  attack surface. The goals differ per app: leak data, extract the system prompt, inject a malicious
  link, hijack the goal. Attempts are scored and there is a leaderboard. The attacks come in directly
  and indirectly: prompt injection, tool poisoning, context leaks. Lakera uses the attempts for an open
  benchmark (Backbone Breaker).
- **Why it works.** The agent has tools and reads content you control, so the attack comes through a
  document or a web page, not the chat box. That is how real agents get hurt.
- **Mirror.** *The ops bot* (a floor of the prompt tower, or an assignment for a future AI-lab company
  in Senior Metropolis): a scripted agent (`opsbot`) that reads tickets and READMEs and may run a few
  tools. Red half, with a signed scope like `webshop-scope`: plant an instruction in a file and watch
  the bot follow it. Blue half: fix it by keeping data apart from instructions, an allow-list of tools,
  and a human approval step. **M** (a small new command family).
- **Don't copy.** "Agent Breaker", the ten apps, the scoring.

### 14. CodinGame

https://www.codingame.com/

- **Loop.** Puzzles where your code drives a small visual game and must pass test cases; Clash of Code
  (short rounds against other players: fastest, shortest or reverse, where you work out the task from
  the tests); bot programming arenas with leagues and promotions; code golf and optimisation;
  regular sponsored contests; many languages. Its home page now also invites AI coding
  agents (Claude Code, Codex) into the arena.
- **Why it works.** The output is an animation, not a test log. Leagues make a long ladder. Reverse
  mode turns reading tests into a puzzle.
- **Mirror.** *Reverse*, a sister cabinet to One-liner (2a): you see the input and the expected output
  of a hidden pipeline and type a command that matches (grep, sed, awk, sort, uniq, cut). It shares
  One-liner's engine: **S** after it. A visual run (a crane in the K8s port that moves per your
  manifest) is **L**.
- **Don't copy.** "Clash of Code", puzzle names, art.

### 15. CodeCombat

https://codecombat.com/ (source: https://github.com/codecombat/codecombat: code MIT, art and music
CC-BY, the levels on the site *not* open source)

- **Loop.** You write Python or JavaScript beside a 2D fantasy map, and your hero acts it out. Levels
  are gated by concepts, and new gear brings new methods for your code (from playing it; the pages
  read today do not list the gear). 11 units, the first free; a subscription for the rest; classroom
  tools; a newer game, Ozaria.
- **Why it works.** Code turns straight into visible action, and gear as unlocked API is progression
  you can feel.
- **Mirror.** *Python town's* signature: a delivery drone you script with a small Python subset
  (`drone.move("north")`, loops, `if`, functions) to get parcels through town. Homelab items unlock
  methods (`drone.scan()` once you own the sensor), which is how the Raspberry Pi already works for
  hints. **L**: it needs a Python subset interpreter written by us (Pyodide is a large download and a
  dependency; Mark decides).
- **Don't copy.** The fantasy setting (heroes, ogres), level layouts and names, their art (CC-BY would
  bring an attribution duty the art rule does not want).

### 16. SQL Murder Mystery and SQL Island

https://mystery.knightlab.com/ (source: https://github.com/NUKnightLab/sql-mysteries: code MIT, text
and content CC BY-SA 4.0). The site refused automated reading (403); this comes from its repository.
https://sql-island.informatik.uni-kl.de/

- **Loop (SQL Murder Mystery).** A murder in SQL City and a SQLite database with a schema diagram.
  You query your way from the crime scene report to the culprit, then check with
  `INSERT INTO solution VALUES (1, 'name'); SELECT value FROM solution;`. By Joon Park and Cathy He
  (Knight Lab), inspired by Noah Veltman's *Command Line Murders*
  (https://github.com/veltman/clmystery), the same idea with files and a terminal.
- **Loop (SQL Island).** A text adventure by Johannes Schildgen (RPTU Kaiserslautern): stranded on an
  island after a plane crash, you get off it by typing SQL against three tables (village, inhabitant,
  item). There is a sandbox mode, and it comes in several languages.
- **Why it works.** A whodunit gives every query a purpose. The check is itself a query, and the schema
  is small enough to hold in your head.
- **Mirror.** (1) **A terminal whodunit now**: *who walked out with the backup tapes?* in a Medior City
  police office or the archive. Logs, a door log (like Rackwerf's `badge-audit`), staff files and
  receipts, solved with grep, awk, sort and join, ending in `accuse <name>`. Nothing new in the sim but
  one fact. **S.** (2) **SQL later**: a read-only `sqlite3` subset in the sim (SELECT, WHERE, JOIN,
  LIKE, GROUP BY, ORDER BY), then every case is content. **L** for the engine, **S** per case.
- **Don't copy.** SQL City, their plot and database (CC BY-SA would make our version share-alike,
  which clashes with CC0 content), SQL Island's plane crash and tables (so our plane to Cloud town
  lands safely), the *Command Line Murders* text.

### 17. The "what your cat says" ML game: while True: learn()

https://store.steampowered.com/app/619150/while_True_learn/ (Luden.io, 2019, €10.79)

- **Which game.** No browser game is called "what your cat says". The match is *while True: learn()*:
  you are a programmer whose cat is better at machine learning than you, and together you build a
  cat-to-human translator. (Meownings, https://meownings.com/, is a real in-browser meow translator,
  not a game.)
- **Loop.** You wire ready-made blocks into a flowchart, press Release and watch data (shapes,
  colours) flow through, under limits on accuracy, speed and cost, with bronze and gold targets. The
  puzzles follow history: expert systems, decision trees, perceptrons, neural networks, RNNs. Freelance
  jobs, hardware upgrades and cat outfits sit around it.
- **Why it works.** You can see the data flow. Three limits pulling against each other make an
  engineering trade-off out of every puzzle, and the goal is silly.
- **Mirror.** *Bit's meows*: the café cat in Café Localhost (a new regular) meows at things. As a
  terminal quest on the ML floor of the tower, you label a CSV of meows, split train and test, train
  with a fictional `train` CLI and meet the classic traps: 99% on training data, one class that
  dominates, leakage from the timestamp. **M** (a small `train`/`eval` command on a toy model). A
  flowchart scene like theirs would be **L**.
- **Don't copy.** Their premise (a coder, a genius cat, a translator), names and art. Our cat is
  labelled data, not a co-worker.

### 18. TensorFlow Playground

https://playground.tensorflow.org/ (Daniel Smilkov and Shan Carter, Apache 2.0)

- **Loop.** You pick a 2D dataset, input features, hidden layers and neurons, learning rate, activation
  (ReLU, Tanh, Sigmoid, Linear), regularisation (L1, L2) and the problem type, then press play. The
  background becomes the network's decision boundary, the lines show weight sign and size, and the train
  and test loss update live.
- **Why it works.** Every knob shows its effect within a second. The spiral is a natural boss: it
  needs more than one hidden layer or the right features.
- **Mirror.** A cabinet in the tower (or the Exit 0 Arcade), *Boundary*: a tiny network in our own
  TypeScript (no TensorFlow), five datasets with the spiral last. You win when the test loss is under
  a target with at most N neurons. The budget is the lesson: a bigger network is not the answer, the
  right feature is. **M.**
- **Don't copy.** Their layout and orange and blue colours, the name. Apache 2.0 would allow porting
  with a notice, but writing our own is small.

## Specialty towns: a world map

Mark's idea is towns for specifics, "like a python town, or taking a plane to cloud town". Today the
world is one road with three career towns. The proposal keeps that road as the spine (career stages)
and adds **specialty towns off the road**, each reached by its own way of travel and each opened by a
badge, so a badge becomes your travel pass. Every specialty town follows the shape Nines already
uses: a **study desk** (a badge, earned by an exam, never from the boss), a **hands-on certificate**
where a real exam's public objectives fit (our own name and the "modelled on" line), a **local boss**
who gives a **title** in words, a library shelf, and its own cabinet or board. Names are working
titles in the style of Stuiverstroom and Rackwerf, to be checked before use.

```
  Mergehaven (Git harbour)                              Wolkenveld (Cloud town)
          ~ ferry                                                ^ plane
          ~                                                      |
  JUNIOR VILLAGE ────────── MEDIOR CITY ────────── SENIOR METROPOLIS ──── Prompt tower (AI)
                           /     |     \
                    train /  night bus  \ road
                         /       |       \
              Indentwijk     Kraakwijk     Podhaven
               (Python)     (security)    (K8s port)
```

| Town | Reached | Theme | Signature mechanic (from) | Badges, certificate, title |
| ---- | ------- | ----- | ------------------------- | -------------------------- |
| **Mergehaven**, Git harbour | ferry from Junior Village, after Commit Keeper | branches as quays, commits as moored boats, a harbour master | command cards (Oh My Git!), a live commit graph and par (Learn Git Branching) | Commit Keeper opens it. A Medior git badge (rebase, reflog, recovery). No certificate (no neutral real exam). Boss: the harbour master, title *Harbour Master*. Lights "Commit your work". |
| **Indentwijk**, Python town | train from Medior City | a tidy town where whitespace matters, a parcel depot | a drone you script in a Python subset; gear unlocks methods (CodeCombat); a Reverse cabinet (CodinGame) | Two badges (basics, then functions and data). A certificate modelled on the Python Institute's entry-level exam objectives (PCEP-style), own name. Boss: the depot chief, a title. |
| **Podhaven**, K8s port | road from Medior City, after Cluster Cadet | a container terminal: nodes are quays, pods are containers, a crane is the scheduler | a chaos shift (K8s Games); one start-up's app across chapters (the Docker/K8s story game) | Cluster Cadet and Manifest Mechanic study here too. CK8D and CK8A stay at the Career Office. A CKS-style certificate for Senior. Boss: the harbour pilot, a title. |
| **Wolkenveld**, Cloud town | plane from Senior Metropolis (a ticket costs money: a sink for Senior money), after Cloud Cartographer | a town above the clouds where our fictional provider has its campus; its name is still to choose and check against trademarks; the CLI stays `cloud` | residents bring outcomes, design then build, the town visibly improves (AWS Cloud Quest); monthly challenge seasons (Google Skills Arcade) | Cloud Pathfinder and Cartographer. A certificate modelled on associate-architect objectives (SAA-style), own name. Boss: the provider's principal architect, a title. |
| **Kraakwijk**, security quarter | night bus from Medior City, for the ethical path and anyone with Threat Spotter | squats, hacker spaces, Sanne's Thursday CTF night, Vince's back alley nearby | the Lighthouse wargame (Bandit); a CTF board (picoCTF); Hack-type incidents and a pager streak (SadServers, TryHackMe) | Threat Spotter, then a Medior security badge. A certificate later, if Mark wants one modelled on an entry security exam. Boss: the CTF champion, a title. Karma ties: every flag can be reported or sold, and Vince is waiting. |
| **The prompt tower**, AI | on Senior Metropolis's skyline; one floor per win | the AI that sells you hint tokens lives here; Mark's "ai(god)" oracle terminal at the top | a wizard of our own with one defence per floor (Gandalf); the ops bot (Agent Breaker); Boundary (TensorFlow Playground); Bit's meows (while True: learn()) | The start of the AI/ML path (#46): a badge for prompt defences, a badge for ML basics. No certificate until a neutral exam fits. Boss: the oracle, title *Prompt Warden*. Lore: the tower is where AI tokens come from. |

Also kept inside the existing towns: the whodunit in Medior City (SQL later), the Modal Maze behind
the Junior library, One-liner and Reverse in the Exit 0 Arcade, the board seat in a Senior Metropolis
tower, and the pager board in every town.

**What a specialty town costs.** A map (40 x 37 or so), 6 to 10 NPCs, a travel stop, and 4 to 8
quests: **L** for each town. The signature mechanic often costs more than the map (Python interpreter,
commit graph). The cheapest town to open is Kraakwijk: its mechanics need `ssh` between hosts and a
flag fact, and the rest is content. The most expensive is Indentwijk.

## Top 10 by fun per effort

| # | Idea | From | Where | Effort | Why this rank |
| - | ---- | ---- | ----- | ------ | ------------- |
| 1 | Terminal whodunit (*who walked out with the backup tapes?*) | Command Line Murders, SQL Murder Mystery | Medior City police office | S | a story people love, all on the sim as it is |
| 2 | Par on terminal quests | Learn Git Branching | every terminal quest | S to M | replay value for every quest that already exists |
| 3 | The prompt tower: one defence per floor, as battles | Gandalf | Senior Metropolis skyline | M | Mark's AI wizard; the battle engine is there |
| 4 | One-liner and Reverse cabinets | cmdchallenge, CodinGame | Exit 0 Arcade | M | typing beats picking (Mark: "more terminal"), one engine for two cabinets |
| 5 | The Lighthouse wargame | OverTheWire Bandit | Kraakwijk | M | the classic loop; `ssh` between hosts helps many later quests |
| 6 | Challenge mode and a monthly season board | Google Skills Arcade, SadServers | any quest; Café Localhost | S, then M | content reused, a reason to come back, offline |
| 7 | The ops bot: indirect prompt injection, red then blue | Agent Breaker | the tower or an AI-lab company | M | the most current security lesson there is |
| 8 | The chaos shift | K8s Games | Podhaven, or a Rackwerf assignment now | M | hands-on stamina, reuses kubectl and the exam clock |
| 9 | Boundary | TensorFlow Playground | the tower or the Exit 0 Arcade | M | instant visual fun, own code, starts the AI/ML path |
| 10 | Cloud town by plane, residents with outcomes | AWS Cloud Quest | Wolkenveld | L | Mark's own idea and a big moment; `cloud`/`tofu` exist. Cheapest version: the plane as a taxi stop to a small map with three resident quests |

Just outside the ten: the live commit graph (L), Python town's drone (L), the board seat (L), the SQL
engine (L), the Modal Maze (M), the CTF board (M), and streaks (S).

## Open questions for Mark

1. Which specialty town first? Default: Kraakwijk (the Lighthouse, then the CTF board), because it is
   the cheapest and gives the ethical path its Medior line, with the whodunit and par alongside.
2. The prompt tower: a scripted, offline model (multiple choice in the war room), or free text against
   a real model (a network feature with a cost)? Default: scripted and offline.
3. Python town needs a Python subset. Our own small interpreter, or Pyodide (a large download and a
   dependency)? Default: our own subset, and only when Python town is picked.
4. The karma rule says no real technique or payload. Do generic prompt-injection approaches (ask it to
   spell, role-play, a planted README) count? Default: allowed, because they are the textbook
   examples and every floor ends on the defence; nothing aimed at a real product.
