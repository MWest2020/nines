# Live demo: the Status Tower with the betterstack command (2 to 3 minutes)

The demo slide of `slides.md` ("Demo"). One run through the Status Tower in the password-protected
CLI preview: the barrier, Tower Ridge, Uma, then Red light and The honest page, typed with the
simulated `betterstack` command only. `record_demo.py` records the same run (plus the log desk) as
the fallback video.

Keys: arrows (or WASD) walk; **A** is Enter or Space (talk, read, use); **B** is Escape (close).

## Before the call

1. **A fresh game.** Open the CLI preview in a new private window, so the game starts new and the
   barrier asks for the password: https://cli.nines-statustower-preview.pages.dev/. The password is
   in Mark's mail, not here. In a screen share, type it while sharing only the slides, or say "a
   password, because this is a preview".
2. **Size.** Share the browser tab, zoomed so the terminal text can be read in a video call
   (browser zoom 125% is a good start).
3. **The fallback, offline.** `demo.mp4` on the laptop's disk, opened once in the video player.
   Second fallback: the first preview, https://nines-statustower-preview.pages.dev/ (same password),
   where the short commands below finish every quest.
4. Rehearse once with a stopwatch.

## The run

| Time | Do | Say |
| --- | --- | --- |
| 0:00 | Junior Village, facing the barrier on the trail north. **Up** into it, type the password, **Enter**. | "The free first town. The barrier is only in the preview." |
| 0:20 | **Up** the trail to Observatory Hill, then right along the path east to Tower Ridge. | "Next to the Grafana® Observatory: Tower Ridge." |
| 0:40 | Stop below the plate. Through the glass door, **Up**. | "The plate is plain text in the game's font: no logo, no link." |
| 0:50 | Uma stands right of the entrance: face her, **A**. Her info screen opens; scroll, **B**. Page through her offer with **A**. | "What uptime monitoring, log search, on-call and status pages are, and the attribution." |
| 1:10 | Left desk, **A**. Type `betterstack monitor list`. | "Checkout is down. Search is slow but passing: that's the decoy. The blog is paused." |
| 1:25 | `betterstack monitor get checkout` | "Every region: 502 Bad Gateway." |
| 1:35 | `edit ~/incident.md`, type `checkout` after `Monitor:`, **Ctrl+S**. Quest complete, **Enter**, **A** through Uma's lines, `exit`. | "The check reads the answer, not the spelling." |
| 1:55 | Right desk, **A**. `betterstack incident acknowledge 4211` | "Ack first, before it escalates to the next person on call." |
| 2:05 | `betterstack status-report create --status investigating --message "Checkout is down, we are on it"` | "Tell customers while it is broken." |
| 2:20 | `systemctl restart shop`, then `betterstack incident resolve 4211` | "Fix, then resolve. Resolving while checkout still fails is refused." |
| 2:35 | `betterstack status-report create --status resolved --message "Checkout works again"`. Quest complete. | "An honest page from start to end." |
| 2:50 | Back to the slides. | |

**If there is time, the log desk** (middle, opens after Red light):

```text
betterstack tail nginx -f
betterstack console shop -q "SELECT dt, level, message FROM logs WHERE level = 'fatal'"
```

The tail is a flood of 502s from nginx; the SQL query finds the one fatal line: the app dials the
database on port 5433.

## When something goes wrong

- **The page does not load:** play `demo.mp4` and talk over it.
- **The barrier does not ask** (this browser already knows the word): walk on.
- **A dialogue does not close:** **B**, then **A**. A reload keeps the game.
- **A typo:** **Up** recalls the last command; the quick buttons under the terminal type the
  commands too. `betterstack --help` lists them all.
- **The betterstack command misbehaves:** the short commands finish every quest:
  `monitors`, `monitors show checkout`, `logs search 'source:shop level:>=error'`,
  `incident ack 4211`, `statuspage post investigating "..."`, `incident resolve 4211`,
  `statuspage post resolved "..."`.
