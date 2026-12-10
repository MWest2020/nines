# Talk: Learning observability by playing

A Grafana® Observatory in World of Nines. A 15 to 20 minute meetup talk with a 5 minute live demo,
for the Grafana & Friends Amsterdam meetup. **Draft: Mark reviews it, and sends it to Grafana Labs
for their review. Nothing here is submitted by an agent.**

| File | What |
| --- | --- |
| `slides.md` | the deck (Marp), 14 slides; the speaker notes are the HTML comments under each slide |
| `demo-script.md` | the live demo, step by step, with the fallbacks |
| `record_demo.py` | records the same run from the preview as a captioned MP4, with four screenshots |
| `build.sh` | renders the deck to `test-results/talk/slides.pdf` (clean, for the projector), `slides-with-notes.pdf` (the notes as PDF comments) and `speaker-notes.txt` |

The PDF, the recording and its screenshots are not in the repository: the recording shows the
password-protected preview, and the PDF is built from the source. `record_demo.py` refuses an output
directory inside the repository.

## Abstract (for the meetup page)

Observability is hard to learn: you need a broken system, data with a story in it and a whole
stack before you can ask your first question. World of Nines is a pixel-art game for people who
work in terminals, and its Grafana® Observatory teaches dashboards, PromQL, LogQL and alerting
through four quests and an incident call, all simulated inside the game. Mark Westerweel, a solo
SRE from the Netherlands, plays one quest live and shows how a quest is a folder of YAML that anyone
can write, and how the game is built with Claude Code.

## Trademark checklist for the talk

The rules from the Grafana Labs trademark policy as Mark passed them on (mail of 10 Dec 2026), and
how the deck meets each. The game's own checklist is in `REVIEW.md`.

| Rule | In the talk |
| --- | --- |
| "Grafana" as an adjective before a noun | "the Grafana® Observatory", "Grafana® dashboards", "Grafana® Loki® log aggregation", "the Grafana® marks". Never a verb, plural or possessive, in the slides and in the notes. "Grafana Labs" is the company name. |
| ® on first mention | On the title slide, and again on the first mention on every slide that names it (as the game does per screen). Loki® the same. |
| The attribution, word for word | The closing slide, as its own block: "The Grafana Labs Marks are trademarks of Grafana Labs, and are used with Grafana Labs' permission. We are not affiliated with, endorsed or sponsored by Grafana Labs or its affiliates." |
| Logos only from explore.grafana.com/brand, never altered | The deck adds no logo file. The only logo is inside one game screenshot (`docs/review/observatory/en-05-info.png`, Stella's info screen), where the game shows the unaltered file from the brand page (`assets/brand/grafana/SOURCE.txt`), below the game's name. |
| Never more prominent than the World of Nines brand | "WORLD OF NINES" in the game's pixel font opens and closes the deck, and is in the footer of every slide. The one logo is 24 px inside a screenshot, under "Nines". |
| Nothing that suggests sponsorship or endorsement | No "partner", "official", "sponsored" or "powered by". The notes say that Grafana Labs does not sponsor the game. |
| No clips from the documentary | None. The deck mentions the in-game text card only. |
| No Claude or Anthropic logo, no endorsement claims | "Built with Claude Code" as plain text on the how-it-is-built slide; no logo, no claim. |

Prometheus is a Linux Foundation mark: the name only, no logo, no ®.

## Build

```sh
npm ci
docs/talks/grafana-amsterdam/build.sh
```

Marp CLI 4.5.1 (published 6 Sep 2026) through `npx`, not a dependency of the game. It runs the
Playwright Chromium under the memory cap from AGENTS.md. The deck uses the game's palette and its
own pixel font, which `build.sh` generates from `src/game/ui/glyphs.json` (`tools/site/pixel-font.mjs`).
