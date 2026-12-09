# Plan: the Grafana® Observatory (approved 8 Dec 2026)

Mark's prompt of 8 Dec 2026: a Grafana-themed building with four quests, behind a feature flag,
reviewable by Grafana Labs before release. Grafana Labs agreed on 8 Dec to the use of the logo and
brand under their trademark policy; written approval for commercial use (the €1 unlock) and for the
documentary snippets is not in yet. No game code is written before Mark's go.

**Go (Mark, 8 Dec 2026, 22:43):** "Ja, laten we voor nu het gebouw in junior village zetten. kunnen we
later altijd verhuizen. werk maar uit". The building goes in Junior Village. The other six questions
in section 7 take their defaults: the preview is built but not put online, the logo appears only on
the info screen, the incident call is a fifth quest, the building has the English name in both
languages, the documentary card links to its own page, and AGENTS.md gets the two scoped exceptions
(issue #104).

## 1. Where: Junior Village, on a hill north of the village (recommended)

Observability is a Medior branch on the Career Trail, so Medior City fits the roadmap best. But
everything after Junior Village is behind the supporter gate. If the building is behind it, the logo
may not appear there, and the content waits on the commercial-use answer that is not in yet.
Junior Village is the free showcase (Mark, 2 Dec: "junior town zo leuk mogelijk maken"), so a
meetup audience can play it without paying. On-call skills start there too: service-down and the
3 AM pager are Junior quests. A trail runs north through the trees between the server room and the
office to `observatory-hill` (an outdoor map) and on into `observatory` (a 15 x 10 interior). The
quests go on the paths sre, platform and devops. The Junior Trail is full (six rows), so the four
stones share the incident row, the way git shares cicd's row.

## 2. How it fits the existing patterns

- Maps: `juniorVillage()` plus two new builders in `tools/maps/build-maps.mjs` (they write
  `content/maps/observatory-hill.json` and `observatory.json`), the plate via `FACADES` in
  `tools/art/signs.mjs`, `sign.observatory.label/text` in both locales (DESIGN.md, Signs and doors).
- Art: own pixel art in `tools/art/draw-art.mjs`, in the 32-colour palette: a dome with a slit and a
  telescope; inside, wall screens with dashboard-like panels, the telescope, and the lobby's cinema
  screen. A `®` glyph is added to the pixel font (`src/game/ui/glyphs.json`).
- Keeper: an NPC (Stella, the observatory keeper) in `content/npcs/stella/npc.yaml`. She gives the
  quests, and talking to her opens the info screen (section 6).
- Quests: `content/quests/obs-first-light`, `obs-reading-stars`, `obs-logs-dark`, `obs-night-watch`
  (terminal quests: quest.yaml + scenario.yaml + locales), and `obs-night-call` (a battle,
  `kind: incident`). Entries go in `content/tester.yaml`.
- The simulator follows the `cloud`/`tofu` pattern: a new scenario section `observability:`
  (series, log streams, dashboards, rule files) in `schemas/scenario.schema.json`,
  `src/content/types.ts` and `src/sim/state.ts`. The commands exist only on machines whose scenario
  has the section.
  - `src/sim/obs/promql.ts` parses and evaluates a subset of PromQL: selectors with
    `= != =~ !~`, ranges, `rate`, `irate`, `increase`, `sum/avg/max/min/count by|without`, `topk`,
    `histogram_quantile`, arithmetic and comparisons.
  - `src/sim/obs/logql.ts` does the same for LogQL: the stream selector, `|= != |~ !~`,
    `| logfmt`, `| json`, label filters, `count_over_time` and `rate`.
  - `src/sim/obs/series.ts` generates the data. It is deterministic and runs on the command clock
    of `src/sim/time.ts`, like the chaos shift.
  - `src/sim/shell/observe.ts` holds the real CLIs (`promtool query instant|range`,
    `promtool check rules`, `logcli query|labels`), `curl` on `localhost:9090/3100` through
    `fetchLocal`, and `dashboard`. `dashboard` stands in for the web UI, the way `storage` stands
    in for devtools: it prints the panels as text sparklines, and `dashboard panel <n>` prints the
    series behind one panel.
  - Facts go in `src/rules/registries.ts` with tests: `promql_found(label, value)`,
    `logql_found(text)`, `dashboard_viewed(panel)`, `alert_rule(name)` (missing / invalid / loaded)
    and `alert_state(name)` (inactive / pending / firing / resolved). Nothing runs on a network.

## 3. The quests (success checks are semantic, so equivalent queries all pass)

| Quest | The player does | Done when | Hints (after failed attempts) |
| ----- | --------------- | --------- | ----------------------------- |
| Q1 First light | Checkout is slow. Opens the dashboard and finds the p99 panel where payments-db spikes first. The checkout-api line rises too, as a decoy. | `dashboard_viewed` on the latency panel, plus `~/incident.md` with `Culprit:` graded by the existing `check` (accepts "payments-db", "payments db", "the payments database"; refuses checkout-api, saying why) | no dashboard after 3 commands; overview seen but no panel opened; wrong culprit: "which line rose first?" |
| Q2 Reading the stars | Finds the instance that returns 5xx. Decoys: api-1 has the most traffic, api-2 has many 4xx. | `promql_found("instance","api-3:8080")`: a query the player ran puts api-3 on top and filters on 5xx (`code=~"5.."`, `"5.*"`, explicit codes, an error ratio, `topk`, `increase`). Then api-3 leaves the nginx upstream (existing nginx facts). | parse error twice: what `rate()` needs; no code matcher: "that is all traffic"; no `by (instance)`: "the sum folds instances together" |
| Q3 Logs in the dark | Checkout is down. A `logcli` query finds `lookup payments.internl: no such host`, among noisy retry WARNs. The player fixes `/etc/checkout/checkout.env` and runs `systemctl restart checkout` and `journalctl -u checkout`. | `logql_found("no such host")`, plus `service("checkout") == "active"` through the existing `restart.succeeds_if` | no line filter (the result hits the limit); line found but nothing edited: "the line names a setting"; restart without a fix |
| Q4 Night watch | Writes `/etc/prometheus/rules/checkout.yml`, checks it with `promtool check rules` and reloads. Later on the command clock a canary breaks: the alert goes pending, then firing, and the pager rings in the terminal. A rollback resolves it. | The rule is valid and loaded. Replayed on last week's incident it fires within its `for:`, and replayed on a normal day it stays quiet. It carries `severity: page`. Then `alert_state` reaches firing, then resolved. | promtool's own errors; a rule that never fires: "test it on last week"; a rule that fires on a normal day: "this pages you every night" |
| Q4 call | The page opens an incident call as a war-room battle: who leads, mitigate before root cause, when to resolve, the postmortem. | the battle engine as it is | the battle's own hints |

Tests: `tests/sim/promql.test.ts` and `logql.test.ts` (accepted variants and refused ones for every
check), `tests/sim/commands.test.ts`, the facts, a play-through `tests/quests/observatory.test.ts`
and `par`.

## 4. The flag and the preview

- `src/core/flags.json` gets `"observatory": false`. The name stays neutral so that no "Grafana"
  string ships while the flag is off. The content plugin leaves out everything marked
  `release: observatory` (quest folders, the keeper, both maps, the plate sheet, the logo, the
  credits line). With the flag off, the trail ends at a shut gate with no name on it.
  `check:dist` fails if a flag-off `dist/` contains "Grafana", "Loki" or the logo.
- The preview build is
  `NINES_RELEASE=observatory NINES_PREVIEW=observatory npm run build -- --outDir test-results/preview-observatory`.
  It has the flag on, and a new game starts in front of the observatory with the four quests open.
  The supporter gate works as in production. There is **no test route**, because that would open
  the paid towns to anyone with the link. Like the paygate test builds, it is refused into `dist/`.
- Hosting is open question 2. **Answered (Mark, 9 Dec 2026):** online for him to send to Grafana
  Labs, with a password on the barrier: `nines-observatory-preview.pages.dev`, noindex, no custom
  domain (docs/how-to/preview.md).

## 5. Trademark rules, and how each is met

1. **Adjective only** (also Loki®, a registered Grafana Labs mark). `tests/content/trademark.test.ts`
   lints the flagged locale text in both languages. "Grafana" must be followed by a noun from a
   list (dashboard, Observatory, building, alert rule, ...). It refuses `Grafana's`, `Grafanas`,
   lower case, and translations. The verbatim attribution and the documentary's title are exempt.
2. **® on first or most prominent use per screen.** The test checks the first use in every
   dialogue, sign, info screen and credits block.
3. **Never more prominent than Nines.** The plate is the same size as every other plate. There is
   no logo in the pixel world. On the info screen the Nines title sits above the logo, and the logo
   is no taller than that title.
4. **Not in the name, URL, domain, logo, meta tags or social accounts.** A test scans `index.html`,
   `web/`, `store/`, the site build and the manifest. The flag and the preview host are neutral.
5. **No logo behind the paywall or a login.** The logo appears only on the keeper's info screen in
   free Junior Village. A test checks that the observatory is reachable without `townOpen`. The
   preview has no password.
6. **Attribution verbatim** in the credits (while the flag is on) and on the info screen. A test
   compares the exact string.
7. **Links resolve to https://grafana.com/.** These are the only outbound links in the game:
   allow-listed exactly in `tests/guards.test.ts` and `check-dist`, opened in the system browser by
   the user's tap. The game still makes no requests of its own.
8. **No sponsorship.** The lint refuses "sponsor", "partner", "official", "endorsed" (and the Dutch
   words) in flagged content, except inside the attribution's own denial.

## 6. Logo, info screen, documentary

- I tested `grafana-logos.zip` from the brand page locally; nothing is in git. The guidelines want
  at least 24 px for the spiral or the wordmark, plus clear space. In a 240 x 160 world the wordmark
  is then 147 px wide (61% of the screen), and the spiral at 24 px turns either jagged
  (nearest-neighbour) or blurred and off-palette. So **the entrance sign is text: "Grafana®
  Observatory"**, in the game's font.
- The unaltered logo appears only on the keeper's **info screen**, a DOM overlay like the doc
  overlay where vectors render sharp. It is scaled only, with clear space, on ink. The screen
  explains Grafana®, Loki® and Prometheus, carries the attribution, and links to
  https://grafana.com/. The source and a licence note sit next to the file in
  `assets/brand/grafana/`, not in `/content`, because the logo is not CC0. ASSETS.md gets a row.
- **Documentary:** a cinema screen in the lobby (a sign) with a text card. On the info screen, a
  card links to the documentary. No footage, no download, no embed; a test checks that the flagged
  folders hold no media files.

## 7. Risks and open questions (answer with the word in brackets)

1. **Place:** Junior Village (free, logo allowed) or Medior City (best roadmap fit, but text only,
   no logo, and waiting on commercial approval). Default: Junior. [junior / medior]
2. **Public preview:** an unlisted Cloudflare Pages branch deploy, `observatory-preview.worldofnines.pages.dev`,
   with noindex and no password, deployed only by a manual workflow. It is a new public surface.
   Default: built, not put online until you say yes. [ja / nee]
3. **Logo only on the info screen**, text sign in the world. Default: as planned. [ok / geen-logo]
4. **The incident call as a fifth folder** (a battle) after Q4's terminal part. Default: yes. [ja / nee]
5. **Dutch name:** "Grafana® Observatory" in both languages. This avoids translating or compounding
   the mark (no "Grafana-observatorium"). Default: English in both. [ok / nl]
6. **Documentary link:** the policy says links in the marks resolve to https://grafana.com/. The
   documentary lives at grafana.com/story-of-grafana/. Default: the card links there, every
   "Grafana®" link goes to the homepage, and REVIEW.md asks Grafana. [ok / home]
7. **Two scoped exceptions in AGENTS.md**, citing your prompt. Rule 2: one non-CC0 asset, the logo,
   used with permission. Rule 3 and the guards: one outbound link. Default: written in the build PR.
   [ok / nee]
8. Known, no answer needed. The app is sold on Play, so Grafana may treat even the free part as
   commercial. REVIEW.md asks this, and the flag stays off until their written OK. Prometheus is a
   Linux Foundation mark: name only, like Kubernetes, no logo, no ®.

After the go: build, then REVIEW.md with screenshots and the rule checklist, then the talk (phase
7). Nothing goes to Grafana or the meetup without Mark.
