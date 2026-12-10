# Pitch: learn the betterstack CLI by playing

The Status Tower in World of Nines, for a 30-minute call with Better Stack (devrel and community)
on Fri 11 Dec 2026. **Draft: Mark presents it. Nothing here is sent to Better Stack by an agent.**
Made from the Grafana® talk in `docs/talks/grafana-amsterdam/` (#119): the same build and style.
The folder has the flag's neutral name (`statustower`): `tests/content/brand.test.ts` allows the company's
name in no file name but `REVIEW-betterstack.md`.

| File | What |
| --- | --- |
| `slides.md` | the deck (Marp), 10 slides; the speaker notes are the HTML comments under each slide |
| `demo-script.md` | the live demo, step by step, with the fallbacks |
| `record_demo.py` | records the run from the CLI preview as a captioned MP4, with screenshots |
| `build.sh` | renders the deck to `test-results/talk-statustower/slides.pdf` (clean), `slides-with-notes.pdf` (the notes as PDF comments) and `speaker-notes.txt` |
| `img/*.png` | three screenshots from the CLI preview at 960 x 640 (`record_demo.py`): the ridge, `monitor list`, `tail` and `console`. Simulated output only; no password on them |

The PDF and the recording are not in the repository: the recording shows the password-protected
preview, and the PDF is built from the source. `record_demo.py` refuses an output directory inside
the repository.

## Brand checklist for the deck

The rules from `REVIEW-betterstack.md` (our own, until Better Stack gives us theirs), and how the
deck meets each.

| Rule | In the deck |
| --- | --- |
| No logo, nothing that looks like one | No file of Better Stack's. The only marks are the game's own (the Nines wordmark and brand mark). |
| The name as they write it, plain | "Better Stack": never "BetterStack", possessive, hyphenated, or with ® or ™. |
| No claim of partnership, sponsorship or approval | "Proposal", never "partner", "official", "sponsored" or "powered by". The benefits slide says "(proposals)". |
| The command, not the company | `betterstack` in code font, lower case, as it is typed. The CLI slide says the output is simulated and talks to no account or server. |
| The attribution | The closing slide carries the attribution from the game and `REVIEW-betterstack.md`, marked in the notes as our proposal. |
| No numbers we cannot show | No player numbers: none are published. "More than 80 quests" counts `content/quests/`. |

Grafana® on the demo-script line follows the Grafana Labs policy in `../grafana-amsterdam/README.md`.

## Build

```sh
npm ci
docs/talks/statustower/build.sh
```

The recording, outside the repository, under the memory cap from AGENTS.md:

```sh
timeout -s KILL 900 systemd-run --user --scope -q -p MemoryMax=1500M -p MemorySwapMax=0 \
  uv run -q --with-requirements tests/e2e/requirements.txt --with imageio-ffmpeg \
  python -u docs/talks/statustower/record_demo.py <out-dir>
```
