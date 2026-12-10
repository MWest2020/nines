# Live demo: from the barrier to a finished quest (5 minutes)

The demo slide of `slides.md` ("Demo"). One run through the Grafana® Observatory in the
password-protected preview: the barrier on the trail, Observatory Hill, Stella and her info screen,
and the quest First light, solved from the terminal with `gcx`: the dashboard's panels as code,
then the p99 panel's query drawn as a graph, then the culprit. The dashboard stand-in (`dashboard`)
is the backup path. `record_demo.py` plays the dashboard run for the recording (see the end).

Keys: arrows (or WASD) walk; **A** is Enter or Space (talk, read, use); **B** is Escape (close).

## Before the talk

1. **A fresh game.** Open the preview in a new private window, so the game starts new and the
   barrier asks for the password (a device that knows the word keeps the barrier up):
   https://nines-observatory-preview.pages.dev/. Do not type the password where the room can read
   it: type it with the projector frozen or mirrored off, or show the barrier and say "a password,
   because this is a preview".
2. **Size.** Full screen (F11). Zoom so the game fills the height of the projector; check from the
   back of the room that the terminal text can be read. Browser zoom 125% is a good start.
3. **The fallback, offline.** Copy `demo.mp4` (the recording) to the laptop's disk and open it once
   in the video player. Optional second fallback: a local preview build, no Wi-Fi needed:

   ```sh
   npm ci
   NINES_RELEASE=observatory NINES_PREVIEW=observatory npm run build -- --outDir test-results/preview-observatory
   npx vite preview --outDir test-results/preview-observatory
   ```

   That build has no barrier and starts on Observatory Hill: skip step 1 below.
4. **The long query in the clipboard.** The graph command is long; paste it rather than type it
   (the terminal's input takes a normal paste, Ctrl+V / Cmd+V):

   ```text
   gcx datasources prometheus query 'histogram_quantile(0.99, sum by (le, service) (rate(http_request_duration_seconds_bucket[5m])))' --since 30m -o graph
   ```

5. Rehearse once with a stopwatch. The times below are a target, not a script to read out.

## The run

| Time | Do | Say |
| --- | --- | --- |
| 0:00 | The game is open in Junior Village, facing the barrier on the trail north. | "This is the free first town. North of it, a trail up a hill." |
| 0:15 | **Up** into the barrier. Type the password, **Enter**. | "In this preview there is a barrier with a password; the released game has none." |
| 0:40 | **Up** the trail to Observatory Hill. Stand below the plate, face it, **A**. Read it, **A** to close. | "The plate is text, in the game's own font, like every other building. No logo out in the world." |
| 1:05 | Walk to the door (right of the plate), **Up** inside. | "Inside: wall screens, a telescope, one desk per quest." |
| 1:20 | Walk to Stella (left of the entrance), face her, **A**. Page through her lines with **A**: she offers First light. | "Stella is the keeper. She gives the quests." |
| 1:50 | Her info screen opens. Scroll slowly to the end. **B** (Escape) to close. | "What Grafana® dashboards, Grafana® Loki® log aggregation and Prometheus are. One link out, the attribution at the end. Nothing in here talks to the internet." |
| 2:30 | Walk to the dashboard desk (top left), face it, **A**: its terminal opens. Read the first line aloud. | "Checkout is slow. Find the culprit and write it down." |
| 2:45 | Type `gcx dashboards get checkout-overview -o wide` **Enter**. | "Not a fake web UI: Grafana Labs' own CLI, gcx, the successor of grafanactl. The dashboard as code: four panels, each one a PromQL query." |
| 3:05 | Paste the graph command (Before the talk, 4) **Enter**. | "The p99 panel's query, drawn over the last 30 minutes. checkout-api is loud, but look where the lines jump: payments-db first, checkout-api six minutes later, because it waits on the database." |
| 3:40 | Type `edit ~/incident.md` **Enter**. Click at the end of `Culprit:` and type ` payments-db`. **Ctrl+S**. | "The answer goes in a file, in my own words." |
| 4:10 | Quest complete: reward and par ("3 commands, par 6"). **Enter** (Close). | "It checks the answer, not the spelling: 'payments db' or 'the payments database' pass too. 'checkout-api' gets a note that tells you why it is wrong." |
| 4:30 | Stella's closing line, **A** through it. Stop on the room. | "Three more desks: PromQL with promtool, LogQL with logcli, an alert rule you test with promtool test rules. Then amtool shows you what paged you, and you get the incident call." |
| 5:00 | Back to the slides. | |

**If there is time** (rehearse it first): before the right answer, write `checkout-api` as the
culprit and save. The objective stays open with a note pointing at the latency panel. Then change it
to `payments-db`.

**Extra, for a CLI crowd** (30 seconds, before the editor): `gcx resources pull dashboards`, then
`ls resources/*`: the dashboard is a JSON file you could commit. `gcx resources push` sends an edited
one back, and `dashboard` shows the change. `grafanactl resources get dashboards` answers too.

## When something goes wrong

- **No Wi-Fi, or the page does not load:** say "the venue's Wi-Fi is the real incident today", and
  play `demo.mp4` from the laptop. It is the same run, with captions, 2.5 minutes; talk over it.
  Or run the local build (Before the talk, 3).
- **The barrier does not ask** (this device already knows the word): fine, walk on.
- **A dialogue does not close or the game seems stuck:** **B** (Escape), then **A**. A reload
  keeps the game (it is saved on the device).
- **A typo in the terminal:** **Up** recalls the last command; the quick buttons under the terminal
  also type `gcx dashboards get checkout-overview -o yaml`, `dashboard` and `dashboard panel latency`.
- **The paste does not work:** use the dashboard stand-in: `dashboard`, then `dashboard panel latency`
  (the numbers behind the panel, minute by minute) tell the same story.
- **Behind on time at 3:45:** skip the editor and say what the answer is; go back to the slides.

## The recording

`record_demo.py` records the dashboard run (`dashboard`, `dashboard panel latency`). It has to be
recorded again to show the gcx run above; until then the fallback video shows the dashboard path,
which tells the same story. Re-record after the preview with the CLIs is online (Fri 11 Dec, after
14:30), from the preview, as the README says.
