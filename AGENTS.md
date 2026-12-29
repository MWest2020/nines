# Rules for agents working on Nines

Read this, then ARCHITECTURE.md and DESIGN.md, before changing anything. These rules come
from Mark's brief (26 Nov 2026, rule 3 revised 27 Nov 2026, two scoped exceptions to rule 1 on
30 Nov 2026, scoped exceptions to rules 2 and 3 on 8 Dec 2026, a scoped exception to rule 3 on 10 Dec
2026, a third and a fourth scoped exception to rule 1 and one to rule 3 on 15 Dec 2026, a fifth to rule 1 on 16 Dec 2026); a reviewer blocks a pull request
that breaks one.

## Hard constraints

1. **No Nintendo or Pokémon IP.** No sprites, names, sounds, UI or creatures that could be
   recognised as Pokémon; no creature collecting or battling, no "trainer"/"gym"/badge framing,
   no look-alike dialogue boxes or menus (DESIGN.md lists what to avoid). Only own pixel art or
   CC0 assets (for example Kenney.nl). The content validator refuses a denylist of names; that
   is a floor, not the check.
   Battles (Mark, 26 Nov 2026) are engineering conversations, not creature fights, and follow
   this rule in full: our own announcement, layout and meter names (DESIGN.md, Battles). Since
   28 Nov 2026 they are presented as turn-based fights (a war room with the opponent in view,
   attack lines, move labels, critical hits) in our own words and layout, never the
   franchise's catchphrase, HP boxes, effectiveness or fainting lines (DESIGN.md, The fight).
   **Scoped exception (Mark, 30 Nov 2026, issue #46):** "Yeah, I think that's what we want in some
   cases. See it like that, a release flag. if we like it, keep, otherwise drop it". The "A wild
   ... appeared!" opening line, and only that phrase, may open a few battles while the release
   flag `wildEncounters` (`src/core/flags.json`) is on. The lines live only in
   `content/wild-encounters.yaml`, which the validator accepts only under the flag; everywhere
   else the phrase is still refused, and nothing else of the franchise comes back with it
   (DESIGN.md, The fight).
   **Scoped exception (Mark, 30 Nov 2026, issue #58):** "Right now, what certificates are, should be
   badges. the certificates should mirror CKA, CKAD RHCSA RHCE for ansible". The seven awards earned
   at a study desk's exam (Shell Scout and the others, `content/badges.yaml`) are called **badges**,
   and the word "badge" may name them, their screen and their toasts. That is all that comes back:
   a badge is earned by passing an exam at a desk, or (the third exception, below) by beating a Tech
   Leader, never for beating a town's boss (a boss gives a title, in words), and there is no badge case,
   no gym and no trainer (DESIGN.md, Badges, certificates and the library). The word certificate is kept for
   hands-on terminal exams modelled on real exams' public objectives: our own names, a "modelled on"
   line, no logo and nothing that implies endorsement (DESIGN.md, Badges, certificates and the library).
   **Scoped exception (Mark, 15 Dec 2026, issue #160, the world map; release flag `worldMap`):** "Yeah a
   tech leader should give the badge", and "I want the interviews, the terminal, and the tech leader
   battles to be quite like a [classic monster-RPG] battle [...] So, no [creatures] (yet). Just Nines and
   the techlead." Two things come back, as concepts in our own words and layout. (a) A town's **Tech
   Leader** gives a badge of its own when beaten (`content/badges.yaml` `leaders`: Village Operator,
   Release Captain), with its own seal on the Badges screen, in the town's row; still no badge case, no
   gym, no trainer, and the franchise's "gym/town leader" wording stays refused by the validator. (b) A Tech
   Leader's fight and an interview (and, since 16 Dec 2026, a short street battle with its own `turns` block) are **turn-based** (`src/battle/turns.ts`): each turn the player picks
   one of three actions in a row of square buttons, **Answer**, **Backpack** and **Walk away** (never the
   franchise's menu words or its two-by-two box), and the opponent uses one of its own moves (a production
   incident, a curveball, an on-call week), which may cost Confidence (power times a modifier) and put a
   status on the player (rattled, on-call fatigue); the quicker side acts first. Items are our own: coffee
   from a café's counter, and a haiku hint paid with an AI token. Nothing else returns: no creatures, no
   catching, no party, no HP boxes, no effectiveness or fainting lines, no battle music or cries
   (DESIGN.md, The fight is turn-based). We wrote our own small loop; no engine, name, sprite, sound, UI
   or text of any game or project is used, and none is named in the game (rule 7).
   **Scoped exception (Mark, 15 Dec 2026, on the turn-based fights of #160, with a screenshot of a classic
   handheld battle screen):** "Yeah, this is still like the interview mechanism. [...] I want like in the
   picture. But instead of [the hero] Nines and instead of [the opponent] the tech lead. I have seen people do
   it." While the release flag `worldMap` is on, a Tech Leader's fight and an interview play on a battle scene (and,
   since Mark's mail of 16 Dec 2026, "Wel moeten er daarna ook wat meer van deze korte gevechten komen her en der", a
   short street battle with a `turns` block of its own)
   in that genre's layout: the opponent from the front on a platform at the upper right with a box (name, a
   level, its meter), the player from behind on a platform at the lower left with theirs, a message box along
   the bottom that types each line, a menu beside it, slide-ins, hits, bars that drain, the opponent giving in,
   a short jingle (DESIGN.md, The battle scene). That layout is all that comes back: every figure, frame,
   sound, word and name is our own (tools/art/battle.mjs, our palette, our square boxes, our three-item menu
   Answer · Backpack · Walk away, our meters Confidence and Resolve, Doubt and the rest), never the franchise's
   sprites, fonts, box shapes, sounds, menu words, "HP", "fainted", "used ...!", "It's super effective" or any
   of its text. Every other battle keeps the war room, and with the flag off the scene is not in the build. On the
   scene the turn layer's row of (b) becomes that menu beside the message box, a level shows in each box and
   three short jingles of our own play: those three points of (b) and of DESIGN.md's Never list give way here.
   **Scoped exception (Mark, 16 Dec 2026, his mail on the battle scene):** "Moves niet onder elkaar, maar 2×2, snap
   je?" On the battle scene (release flag `worldMap`) a pick round's answer cards, the moves, stand two by two
   instead of one under the other. That is all that comes back: the menu stays our three items Answer · Backpack ·
   Walk away beside the message box, never a two-by-two box of menu words; the cards keep our own frames, words and
   move labels; an order round and the war room keep one column (DESIGN.md, The battle scene).
2. **Every asset is recorded.** A row in ASSETS.md (path, source, author, licence) in the same
   commit that adds the file. `npm test` fails on an unlisted binary outside `content/`. A
   quest sprite records its source and licence in its `npc.yaml` (licence `CC0-1.0`).
   **Scoped exception (Mark, 8 Dec 2026, issue #104, the Grafana Observatory):** "Grafana Labs has
   said we may use their logo and brand in line with their trademark policy" and "Download the logo
   from https://explore.grafana.com/brand and put the source and licence note next to the asset".
   One asset that is not ours and not CC0 may ship: the unaltered Grafana logo, in
   `assets/brand/grafana/` (never in `content/`), with its source and a licence note next to it and
   a row in ASSETS.md. It is used with Grafana Labs' permission under their
   trademark policy, only behind the release flag `observatory`, only on the observatory keeper's
   info screen and never behind the supporter gate. It is scaled only: no recolouring, cropping,
   redrawing or pixelating. Every other asset stays our own or CC0.
3. **Privacy kept sensible; network features opt-in.** Nines is not a children's app (Mark,
   27 Nov 2026), so "no network" is no longer absolute: optional online features such as
   share-my-progress may come (DESIGN.md, Share my progress). What stays: no third-party
   analytics, no ads and no tracking unless Mark asks for them; no fonts or scripts from a CDN.
   **Scoped exception (Mark, 8 Dec 2026, issue #104, the Grafana Observatory):** "An info screen or NPC
   (an "observatory keeper") at the entrance that explains what Grafana, Loki and Prometheus are,
   with a link that resolves to https://grafana.com/", and for the documentary "a text card with a
   link to the documentary" (https://grafana.com/story-of-grafana/). Behind the release flag
   `observatory`, the keeper's info screen may carry outbound links to Grafana Labs' site:
   https://grafana.com/ and the documentary's page, https://grafana.com/story-of-grafana/, and no
   others (every link in the mark's name goes to the homepage; REVIEW.md asks Grafana Labs whether the
   documentary's own page is fine, a default accepted with Mark's go of 8 Dec, 22:43). A link is a plain link
   that the player taps and that opens in the system browser. The game itself still makes no request:
   nothing is fetched, embedded or prefetched, and the CSP stays as it is. The content validator
   (`OUTBOUND_LINKS` in `tools/content/load.ts`), `tests/guards.test.ts` and `tools/check-dist.mjs`
   allow exactly these two URLs, and only behind the flag.
   **Scoped exception (Mark, 10 Dec 2026, issue #114, the mentor hint):** "GO. Use Claude Haiku 5.5 via the
   Cloudflare Worker as planned: opt-in, zero storage, hard cap of $1 per day, fallback to the static
   hints." Behind the release flag `mentorHints`, and only after the player has said yes to its notice,
   a paid hint in a quest's terminal may make one request: a POST to
   https://api.worldofnines.com/v1/hint (our Worker, `worker/hints/`), with the quest, the language, the
   hint's number and key, the terminal's last 40 lines after the secret stripper (`src/core/redact.ts`)
   and a random id. That is the only request: `fetch` once, in `src/game/hints/mentor.ts`, loaded with
   `import()` behind the flag; the CSP allows exactly that URL, and only in a build with the flag
   (`vite.config.ts`); `tests/guards.test.ts` and `tools/check-dist.mjs` allow exactly it, and a build
   without the flag carries none of it. Web only: the Android app keeps its missing INTERNET permission.
   Until Anthropic agrees to be named, no Claude or Anthropic name, logo or badge in the game, the site,
   release notes or social posts; the notice and the privacy page name Anthropic as the API provider.
   **Scoped exception (Mark, 15 Dec 2026, issues #50 and #82):** "1. ok. 2. ok." on the two designs
   (counting web codes per device on our issuer; buying the unlock on the website with a € 1 Stripe Payment
   Link). Behind the release flag `codeActivation`, and only on the website, a web unlock code the player
   entered or opened may be counted once per browser: one POST to https://api.westerweel.work/nines/activate
   with the code and a random device number (`nines.device`, made only then). That is the only request:
   `fetch` once, in `src/game/unlock-activate.ts`, loaded with `import()` behind the flag; the CSP allows
   exactly that URL, and only in a build with the flag; `tests/guards.test.ts` and `tools/check-dist.mjs`
   allow exactly it. Entering a code is the player's opt-in, and the gate screen says what is sent before
   the Unlock button. Offline first: only the server's explicit "limit" or "revoked" takes the unlock out.
   Behind the release flag `webShop`, and only on the website, the gate screen may carry one outbound link:
   our Stripe Payment Link (`tools/webshop/links.json`), a plain link the player taps. Never in an app: the
   Android and iOS apps never send a code, never show the link or the web price.
   **Scoped exception (Mark, 29 Dec 2026, issue #192, his mail "ja, ook in de apps. doen"):** behind the release
   flag `baziboCode`, the apps take a code the player already has (a NINES1 code, or a Bazibo `BZB1.` code), as
   Cortibo's and Bazibo's apps do: checked offline on the device and stored like a web code, never sent anywhere.
   The Android app shows the field under Buy and Restore on the gate screen and in the menu's Settings as "Have a
   code?"; the iOS app only in Settings, never under Apple's buy button (App Store Review Guideline 3.1.3(b),
   multiplatform services: the same unlock stays for sale as the in-app purchase). No price, link, website or other
   app is named in it before a code is in (Google Play's payments policy section 4; Guideline 3.1.1; Bazibo's
   `docs/reference/store-compliance.md`). Everything else above still holds in the apps.
   Every network feature is opt-in (off until the player turns it on), documented in
   ARCHITECTURE.md and PLAY_STORE.md (Data safety) before it ships, and approved by Mark when it
   adds a server or a public endpoint. Until such a feature lands the game makes no requests
   beyond its own files: saves stay in `localStorage`, the CSP in `index.html` stays strict and
   `tests/guards.test.ts` stays green. Loosen either only in the pull request that adds the
   feature, never to make something else work.
4. **Fully static.** `npm ci && npm run build` produces `dist/`, which must run from GitHub
   Pages (a sub-path) and offline inside the Android app. Relative URLs only (`base: './'`).
5. **Content is data, not code.** Quests, NPCs, dialogue, scenarios and conditions live in
   `/content` as YAML (plus PNG sprites and Tiled JSON). Contributors never write JavaScript.
   When content needs something new, add a fact to `src/rules/registries.ts` (with its
   implementation and a test) or a command to the simulator, never a script hook in content.
   Conditions are parsed by `src/rules/expr.ts`; nothing is ever passed to `eval` or
   `new Function`.
6. **Boring and auditable.** Few dependencies. Every version pinned exactly and published at
   least two weeks before you add it: check with `npm view <pkg> time`, install with
   `npm install --save-exact --before=<today minus 14 days> <pkg>@<version>`. Justify a new
   dependency in the pull request and in ARCHITECTURE.md's table. Actions pinned to commit SHAs.
   The README stays short.
7. **Concepts from other games, never their pieces or names** (Mark, 2 Dec 2026: "nooit iets direct
   overnemen, het concept mag, nooit concrete stukken zonder attributie", then "geen bron zonder
   toestemming, dus ook niet noemen. Mogelijk als het opensource was en de licentie het toestaat, dan
   wel"). Learning from another game's mechanic is fine; its levels, level order, texts, data, art and
   names are not ours. The games we learned from are named only in
   docs/explanation/learning-games-analysis.md, never in game text, credits, the store listing, the
   site, release notes, code comments or design notes (`tests/sources.test.ts` is the floor of that
   check). Two exceptions, both rare: a concrete piece from an open-source work whose licence allows
   reuse, with the attribution that licence asks (that attribution may name the work, in ASSETS.md
   and the credits), or a source whose owner gave written permission; better none. A reviewer checks
   this on every pull request.

## Machine load (shared host)

The agents' host is an LXC with 4 CPUs and 10 GB RAM, shared with other agents that run
browsers.

- **One browser at a time**, and only under the memory cap, with a hard timeout:

  ```sh
  timeout -s KILL 900 systemd-run --user --scope -q -p MemoryMax=1500M -p MemorySwapMax=0 \
    npx playwright test
  ```

  The same prefix for any other browser or headless Chrome. If another agent's browser is
  running (`pgrep -fa chrom`), wait.
- No long-running dev servers. If you need `vite preview` for a browser check, start it inside
  the same capped scope and stop it when the check ends.
- `npm ci`, `npm run build` and `npm test` are fine; run them one at a time, not in parallel.
- Phase 1 (architecture) used no browser at all.

## Working agreements

- Use the global git identity (`git config --global`); don't override `user.email`. Push over SSH. Small commits, one concern
  each. Work on a branch in a worktree; open a pull request; wait for green CI; merge with
  `gh pr merge --squash --delete-branch --match-head-commit <sha>`. A pull request whose separate
  commits are the point (the fourth-quest proof: one commit that only adds a cameo folder) merges
  with `--rebase` instead, so those commits survive on main.
- Tests: the parser and the condition language have tests for every change. A new command gets
  tests in `tests/sim/commands.test.ts`. A new quest gets a play-through in `tests/quests/`.
- `docs/reference/roadmap.yml` is the overview's source: when work changes what "done" means
  or finishes an item, update it in the same pull request. An item is done only with evidence
  (a merged PR, a CI run, a document).
- A decision only Mark can take: open an issue labelled `waiting-on-mark` with the question as
  the title, a link, and a line `Default: ...`; then continue with the default.
- Never commit secrets or signing material. Android signing comes from environment variables
  (`NINES_KEYSTORE`, `NINES_KEYSTORE_PASSWORD`, `NINES_KEY_ALIAS`, `NINES_KEY_PASSWORD`).
- Android builds (Gradle) are heavy: one at a time, memory-capped and without a daemon:
  `systemd-run --user --scope -q -p MemoryMax=3G -p MemorySwapMax=0 ./gradlew --no-daemon ...`,
  then `./gradlew --stop`. Check `pgrep -f 'GradleDaemon|gradlew'` first and wait if one runs.
- The app id is `work.westerweel.nines` (Mark, 26 Nov 2026), configurable with `NINES_APP_ID`.
- The iOS app (#98) is built only by `.github/workflows/ios.yml` and goes to TestFlight only; a
  submission to App Review, and copying signing secrets into a repository, wait for Mark's word. In the
  iOS app buying goes through the App Store only: no web price or link to another way to pay, and a code
  field only in Settings behind the release flag `baziboCode` (rule 3's exception of 29 Dec 2026;
  [docs/how-to/ios.md](docs/how-to/ios.md)).
- GitHub Pages deploys main to https://mwest2020.github.io/nines/ (Mark's "mag openbaar", 26 Nov
  2026). Two previews on their own Cloudflare Pages projects (`*.pages.dev`, noindex, a password on the
  barrier) are the only others: the observatory's (Mark, 9 Dec 2026: "Ja, maar dit enkel beschikbaar voor
  mij, maar wel bespeelbaar") and, for the Better Stack demo, the status tower's with both buildings (Mark,
  9 Dec 2026: "We need to set up a Better Stack building", in the same password-protected preview or a
  second preview project); and the mentor hint's preview, `nines-hints-preview` (Mark's go of 10 Dec 2026 on
  issue #114, the plan's question 5), the one origin the Worker at api.worldofnines.com answers;
  docs/how-to/preview.md. Any other new public surface needs his explicit go-ahead.
- Hints cost AI tokens (DESIGN.md, AI tokens). A new hint in content costs the player a token,
  so it must be worth one: point the way, never just print the answer.

## Acceptance (from the brief)

- `npm ci && npm run build` produces a static site that runs offline.
- `npm test` passes; content validation runs in CI.
- All three MVP quests completable on desktop and on an Android device.
- A fourth quest needs only a new `/content` folder (proved by a sample cameo in its own commit).
- ASSETS.md lists a source and licence for every asset.
- No runtime network requests: verified in the browser's devtools and documented (until an
  opt-in network feature lands under rule 3).
