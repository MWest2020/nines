# Review: the Grafana® Observatory in World of Nines

This page is for Grafana Labs, to review the observatory before it ships. Nothing here is released.
The observatory sits behind a release flag that is **off** in every build that players get: the
website, the Android app on Google Play and the app's test tracks. It stays off until Grafana Labs
says in writing that it is fine, and Mark Westerweel, who makes the game, gives the go. The game's
source repository is public, so this page and its screenshots can be seen there; the game itself
does not show the observatory to anyone outside the password-protected preview that Mark sends you.

World of Nines (Nines) is a small pixel-art game for people who work in terminals. Players walk
around a town and fix simulated servers with real commands. Grafana Labs pays us nothing, and we do
not ask it to. We use the Grafana name so that the game looks like the tools SREs really use.

> The Grafana Labs Marks are trademarks of Grafana Labs, and are used with Grafana Labs' permission.
> We are not affiliated with, endorsed or sponsored by Grafana Labs or its affiliates.

## What it is

- **Where.** On a hill north of Junior Village, the free first town. No purchase, login or password
  is needed to get there in the released game (the online preview has a password on the trail, see
  How to see it). With the flag off, the trail ends at a shut barrier with no name on it.
- **The building.** A dome with a telescope (our own pixel art) and the plate "Grafana®
  Observatory". The plate is text in the game's own font, the same height and frame as every other
  plate in the game. We use the English name in both English and Dutch, so the mark is never
  translated or compounded. There is no logo anywhere in the pixel world.
- **Stella, the keeper.** Talking to her opens her **info screen**. It is the only place the logo
  appears, and it shows:
  - the game's own name, first and larger;
  - the unaltered Grafana logo (the orange spiral, the brand page's mark for the Grafana product),
    drawn as a vector at 24 px with clear space, on near-black, next to the paragraph about the
    Grafana® software;
  - what Grafana® software, Grafana® Loki® log aggregation and Prometheus are;
  - one link to https://grafana.com/;
  - a text card for the documentary (see below);
  - the attribution, word for word.
- **Five quests.** The tools are simulated inside the game; no real service is contacted and nothing
  leaves the device. Each quest can be solved with a dashboard stand-in and with the command-line tools
  people use for real: `gcx` (Grafana Labs' CLI; `grafanactl`, the tool it replaces, answers its config
  and resources commands), `promtool`, `logcli` and `amtool`. The commands and flags are the real ones,
  the output is simulated from the game's own data, and the help texts are in our own words:
  1. **First light.** A dashboard: find the panel where latency rises, and name the service that rose
     first. On the command line: `gcx dashboards get checkout-overview -o yaml` shows the panels and
     their PromQL, `gcx datasources prometheus query '<expr>' --since 30m -o graph` draws one;
     `gcx resources pull` and `push` keep the dashboard as code.
  2. **Reading the stars.** A PromQL query to find the instance that returns 5xx; then take it out of
     the load balancer. With `promtool query instant` or `gcx datasources prometheus query`.
  3. **Logs in the dark.** A LogQL query to find the one line that explains an outage; then fix the
     setting and restart. With `logcli query` (and `logcli series`) or `gcx datasources loki query`.
  4. **Night watch.** Write an alert rule, check it with `promtool check rules`, test it with the team's
     unit test (`promtool test rules`) and load it. It must fire on last week's incident and stay quiet
     on a normal night. Then a canary breaks checkout, the alert pages (`amtool alert query`,
     `gcx alert instances list`), and a rollback resolves it.
  5. **The night call.** The page opens an incident call, played as a short war-room battle.
- **The documentary.** We asked to use short clips from *The Story of Grafana*. That permission is
  not granted, so the game has none: no footage, no download, no embed. The lobby's cinema screen
  and a card on the info screen show text only, with a link to the documentary's page.
- **Credits.** The game's credits list the attribution, word for word.

## How to see it

Mark sends you the preview's link and a password. A new game in the preview starts in Junior Village,
just below the barrier on the trail north: walk into the barrier, type the password, and walk up the
trail to the observatory. The password is only there because the preview is unreleased; it is a
speed bump, not a login, and the released game has none. The preview is not indexed by search
engines and has no domain of its own.

The same preview runs from any static file server. From a checkout of the repository:

```sh
npm ci
NINES_RELEASE=observatory NINES_PREVIEW=observatory npm run build -- --outDir test-results/preview-observatory
npx vite preview --outDir test-results/preview-observatory
```

A new game in that build starts in front of the observatory (no password). Everything else works as
in the released game.

## Screenshots

Taken from the preview build by `tests/e2e/observatory_smoke.py`, in a browser at 960 x 640.

| | |
| --- | --- |
| ![Observatory Hill: the dome, the plate and the trail](docs/review/observatory/en-01-hill.png) | ![The plate's sign, read in the game](docs/review/observatory/en-02-sign.png) |
| The hill, where a local preview build's new game starts | The plate, read in the game's dialogue box |
| ![Inside: wall screens, the telescope, the cinema screen and the desks](docs/review/observatory/en-03-inside.png) | ![Stella, the keeper](docs/review/observatory/en-04-keeper.png) |
| Inside the observatory | Stella's first line; her info screen opens after it |
| ![The info screen: the game's name, the logo, the text](docs/review/observatory/en-05-info.png) | ![The info screen's end: the documentary card and the attribution](docs/review/observatory/en-06-info-end.png) |
| The info screen | Its end: the documentary card and the attribution |
| ![The credits, with the attribution](docs/review/observatory/en-07-credits.png) | ![Het infoscherm in het Nederlands](docs/review/observatory/nl-05-info.png) |
| The credits | The info screen in Dutch |
| ![First light: the latency panel](docs/review/observatory/en-08-first-light.png) | ![Reading the stars: a PromQL query](docs/review/observatory/en-09-reading-stars.png) |
| Quest 1, First light | Quest 2, Reading the stars |
| ![Logs in the dark: a LogQL query](docs/review/observatory/en-10-logs-dark.png) | ![Night watch: last week's incident](docs/review/observatory/en-11-night-watch.png) |
| Quest 3, Logs in the dark | Quest 4, Night watch |
| ![The night call: the incident battle](docs/review/observatory/en-12-night-call.png) | ![With the flag off: the shut barrier](docs/review/observatory/off-00-barrier.png) |
| The night call, its first round (the commander's answer picked) | With the flag off, the trail ends at a barrier |

## Trademark checklist

Each rule from the Grafana Labs trademark policy, as it was passed to us, with where and how the
game meets it. The tests run on every change in CI.

| Rule | Where it is met | Checked by |
| --- | --- | --- |
| **1. An adjective before a noun.** Never a verb, plural or possessive; no abbreviations or translations. | Every text: "the Grafana® Observatory", "Grafana® dashboards", "Grafana® Loki® log aggregation". The building's name is English in Dutch as well, with no compounds such as "Grafana-observatorium". One exception: the documentary's own title, *The Story of Grafana*, is quoted as Grafana Labs wrote it (question 4). | `tests/content/trademark.test.ts` checks every string behind the flag, in English and Dutch: the mark exactly as written, followed by a noun, never lower case, plural, possessive, hyphenated or part of a word. |
| **2. "Grafana®" on the first or most prominent use on a screen.** | Each dialogue line, sign, paragraph and card carries ® on its first use: the plate, the info screen's title, Stella's lines, the quest texts. "Grafana Labs", the company name, carries none, and neither does the quoted documentary title (on the cinema sign and the card's heading). Loki® follows the same rule. | Same test: the first use in every string carries ®. |
| **3. Never more prominent than World of Nines branding.** | No logo in the pixel world. The plate has the same size and style as every other plate; on the hill, as in front of every building, the plate is the most visible text on screen (question 2). On the info screen the game's name comes first at 28 px, and the logo below it is 24 px. | `tests/game/info.test.ts` checks the sizes and the order; the screenshots above show them. |
| **4. Not in the game's name, URL, domain, logo, meta tags or social accounts.** | The game is "Nines", at worldofnines.com and on Google Play as Nines. The flag, the folders and the build setting have neutral names (`observatory`). No domain, store listing or account of the game names the marks. | `tests/content/trademark.test.ts` scans `index.html`, the website's sources, the store texts and the Android manifest. `tools/check-dist.mjs` fails a build whose page head, manifest or version file names the marks, with the flag on or off. With the flag off, it also fails any build that contains "Grafana", "Loki" or the logo file at all. |
| **5. No logo behind the paywall or a login.** | The logo appears only on Stella's info screen in Junior Village, which is free and needs no login. The paid towns never show it. The released game has no password; the online preview has one on the trail's barrier, only while it is unreleased. | A test shuts every town and gate and checks that the observatory can still be reached; another checks that the logo is on that one screen only. |
| **6. The attribution, verbatim, in the credits and on the info screen.** | The info screen's last paragraph, and the credits' last block. It is the same English sentence in the Dutch version. | A test compares the exact string in both languages; the browser check reads it from the info screen, and the credits screenshot shows it. |
| **7. All links to Grafana resolve to https://grafana.com/.** | The info screen's link "Visit grafana.com" goes to https://grafana.com/. The documentary card links to https://grafana.com/story-of-grafana/ (see question 4). These are the game's only outbound links. Each opens in the system browser when the player taps it; the game itself sends no requests, except in the online preview: there an opt-in mentor hint (off until the player says yes to its notice) sends the last terminal lines, with secrets removed, to the game's own hint service (`api.worldofnines.com`). It names no Grafana Labs mark and links nowhere. | An allowlist of exactly these two URLs in the content validator, `tests/guards.test.ts` and `tools/check-dist.mjs`, valid only with the flag on. |
| **8. Nothing says or suggests "sponsored by", "partner" or "official".** | The texts say that the tools are simulated. The attribution's own denial is the only place these words appear. | The policy test refuses sponsor, partner, official, endorsed, affiliated, certified, approved, authorized, powered by, and the Dutch equivalents. |
| **The logo: unaltered, from your brand page.** | `assets/brand/grafana/grafana-spiral-orange.svg`, byte for byte as downloaded from https://explore.grafana.com/brand (sha256 in `SOURCE.txt`). It is scaled only: no recolouring, cropping, redrawing or pixelating. It is shown at the brand page's minimum of 24 px, with half its height as clear space, on near-black. | A guard test checks the file's sha256, and that it is the only asset in the game that is not our own or CC0. |
| **Prometheus.** | A Linux Foundation mark: the name only, with no logo and no ®. Its tools (`promtool`, `amtool`) are named as commands. | |
| **Tool names in the terminal.** | `gcx`, `grafanactl`, `logcli`, `promtool` and `amtool` appear only as the commands a player types, and in the simulated tools' output: nominative use, never as a product name of ours, never with ® (a command is typed as it is). The same goes for the API group of a dashboard (`dashboard.grafana.app/v1`) and the data source type `loki` in `gcx datasources loki query`: they are identifiers, like a domain. Their help texts are written by us; no documentation text is copied. The names that carry your marks (`grafanactl`, the API group, the data source type `loki`, the log server's address variable `LOKI_ADDR`) live in content behind the flag (`observability.cli` and `observability.logs` in the quests' scenarios), never in the game's code, so a build with the flag off ships none of them. The generic tool names (`gcx`, `logcli`, `promtool`, `amtool`) are in the game's code and its help list, which shows a tool only on a machine that has it; no machine outside the observatory has them. | `tests/content/trademark.test.ts` treats the command name, the API group and the data source type like the domain; `tools/check-dist.mjs` refuses "grafana" and "loki" (also inside an identifier such as `LOKI_ADDR`) anywhere in a build with the flag off. |

## Questions for Grafana Labs

1. **Commercial use.** On the web and on Google Play, Junior Village, where the observatory is, is
   free. A one-time €1 supporter unlock opens the later towns: on Google Play through Google Play,
   on the web through a code from our website once that shop opens. Is this use fine under your
   permission, or do you need a separate written agreement for commercial use?
2. **The building's name.** The policy says not to use the marks as part of a product or service
   name. "Grafana® Observatory" is the name of a place inside the game, not of the game or a product.
   Is that acceptable, or would you prefer a description on the plate, such as "Observatory" with
   "Grafana® dashboards inside"?
3. **The logo.** We used the product mark (the orange spiral) on the info screen, because the screen
   is about the Grafana product. Would you prefer the "Grafana Labs" wordmark for dark backgrounds
   instead, or no logo at all?
4. **The documentary.** The card links to https://grafana.com/story-of-grafana/, not to the homepage.
   Is that fine? Its title is quoted as *The Story of Grafana*, without ®; should it read *The Story
   of Grafana®*? Any clips would only be added after your written permission.
5. **Terminal output.** The simulated tools print what the real ones print. That includes the log
   API path `/loki/api/v1` in the logs quest's data, Prometheus's own messages, and the command names
   and identifiers of your CLIs: `gcx`, `grafanactl` (answering as the predecessor of `gcx`), `logcli`,
   the data source type `loki` and the API group `dashboard.grafana.app`. Is that fine?
6. **Anything else** you want changed before release: wording, placement, the info screen.

We change what you ask, send you a new preview, and switch the flag on only after your written OK.
