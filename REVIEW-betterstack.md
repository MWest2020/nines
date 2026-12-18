# Review: the Better Stack Status Tower in World of Nines

This page is for Better Stack, to review the status tower before anything ships. Nothing here is
released. The tower sits behind a release flag that is **off** in every build that players get: the
website, the Android app on Google Play and the app's test tracks. It stays off until Better Stack says
in writing that it is fine, and Mark Westerweel, who makes the game, gives the go. The game's source
repository is public, so this page and its screenshots can be seen there. The game itself shows the
tower to nobody outside the password-protected preview that Mark sends you.

World of Nines (Nines) is a small pixel-art game for people who work in terminals. Players walk
around a town and fix simulated servers with real commands. Better Stack pays us nothing, and we do
not ask it to. We named the building after Better Stack because it is the kind of tool on-call teams
really use. **Better Stack has not given written permission for its name or marks yet**, so until it
does, the game uses the name as plain text in a few places only, with no logo, and we would like
you to approve, change or remove every use listed below.

> Better Stack is a trademark of its owner. It is used here only to describe the kind of tools this
> building is about. World of Nines is not affiliated with, endorsed or sponsored by Better Stack.

That attribution is our own proposal. Please change it to the wording you prefer.

## What it is

- **Where.** On Tower Ridge, east of Observatory Hill, north of Junior Village. Junior Village is the
  free first town: in the released game no purchase, login or password would be needed to get there.
  The ridge sits next to the Grafana® Observatory, a building made the same way for Grafana Labs'
  review. With the flag off, the trail east of the hill ends at a shut barrier with no name on it.
- **Your copy.** Since Klara's mail of 16 December 2026 the plate's sign, Uma's info screen and a new sign by
  the stairs use Better Stack's own wording, word for word in English; the Dutch is our translation of it
  (product and command names untranslated). The sign outside reads: "The Better Stack Status Tower.
  Infrastructure for software builders and their agents: practice monitors, logs, on-call and status pages
  here. Uma, the keeper, is inside." The attribution is unchanged until you OK wording about a partnership.
- **The building.** A slim tower with a green status light on top and a band of screens, on a wide
  base. It is our own pixel art in the game's palette and recreates no mark. The plate reads "Better
  Stack Status Tower", in the game's own font, the same height and frame as every other plate. We use
  that name in both English and Dutch.
- **Uma, the keeper.** Talking to her opens her info screen, in six paragraphs of your copy: what Better
  Stack is (infrastructure for software builders and their agents), headless observability (SQL over logs,
  metrics, traces, errors and website events, from Claude Code, Codex or OpenCode; try `betterstack
  console`), uptime monitors (from several places around the world, as often as every 30 seconds), on-call
  and status reports, the `betterstack` command, and that everything in the game is simulated; then the
  attribution. It has text only, with no logo and no link. The screen scrolls, on a phone held upright too.
- **The stairs.** In the hall's back corner, stairs go up to a floor that is not open. The sign in front
  of them reads: "Upstairs: Cloud. Enterprise-grade Dell hardware for your servers, Kubernetes and managed
  databases, all drivable by you or your agent. Coming soon." It does not name Better Stack. The stairs and
  the sign are our own pixel art.
- **The command line.** The tower's terminals have a simulated `betterstack` command, named after and
  inspired by your command-line tool as its public documentation describes it: `betterstack monitor list`,
  `betterstack incident acknowledge <id>`, `betterstack tail <source> -f`, `betterstack console <source>`
  with a small SQL subset, `betterstack status-report create`, `--help` everywhere and `--json` on lists.
  It is our own code and our own words, it talks to no account and no server, and it says so in its
  help. The quests teach it first. The generic commands (`monitors`, `logs`, `incident`, `statuspage`)
  still work and finish every quest too, so the tower can do without the name if you prefer.
- **Three quests.** The tools are simulated inside the game; no real service is contacted and nothing
  leaves the device. The quests name only the command `betterstack`, typed as your tool is typed, never
  the company:
  1. **Red light.** Support says the shop is slow. The uptime monitors show one monitor failing its
     checks from every region (checkout, 502), one that is slow but passing (search, the decoy) and one
     paused for maintenance. Name the failing one.
  2. **Needle in the logs.** Checkout fails since a deploy. A search across every log source finds the
     one fatal line under nginx's flood of 502s and noise from other services: the app dials the
     database on the wrong port. Fix the setting and restart; the monitor turns green.
  3. **The honest page.** The pager rings. Acknowledge the incident before it escalates to the next
     person on call, tell customers on the status page (which still says "All systems operational"),
     fix the cause, then resolve the incident and the page. Resolving the incident while the monitor
     still fails is refused. The page can be marked resolved too early, as a real one can, but that
     does not finish the quest: the page must be resolved once checkout passes again.
- **Credits.** While the flag is on, the game's credits list the tower's name ("Better Stack Status
  Tower") with the attribution under it, word for word.

## How to see it

Mark sends you the preview's link and a password. A new game in the preview starts in Junior Village,
just below the barrier on the trail north. Walk into the barrier, type the password, walk up the trail
to Observatory Hill, then east to Tower Ridge. The password is only there because the preview is
unreleased: it is a speed bump, not a login, and the released game would have none. The preview is not
indexed by search engines and has no domain of its own.

## Screenshots

Taken from the preview build by `tests/e2e/statustower_smoke.py`, in a browser at 960 x 640.

| | |
| --- | --- |
| ![Tower Ridge: the tower, the plate and the trail](docs/review/statustower/en-01-ridge.png) | ![The plate's sign, read in the game](docs/review/statustower/en-02-sign.png) |
| Tower Ridge, where the preview's tower part starts | The plate, read in the game's dialogue box |
| ![Inside: the uptime board, the screens and the desks](docs/review/statustower/en-03-inside.png) | ![Uma, the keeper](docs/review/statustower/en-04-keeper.png) |
| Inside the tower | Uma's first line; her info screen opens after it |
| ![The stairs and their sign](docs/review/statustower/en-12-stairs.png) | |
| The stairs up, and their sign | |
| ![The info screen](docs/review/statustower/en-05-info.png) | ![The info screen's end: the attribution](docs/review/statustower/en-06-info-end.png) |
| The info screen: text only | Its end, with the attribution |
| ![The credits, with the attribution](docs/review/statustower/en-07-credits.png) | ![Het infoscherm in het Nederlands](docs/review/statustower/nl-05-info.png) |
| The credits | The info screen in Dutch |
| ![Red light: the monitors](docs/review/statustower/en-08-monitors.png) | ![Red light: one monitor's checks](docs/review/statustower/en-09-red-light.png) |
| Quest 1, Red light: the list | Quest 1: the failing monitor's checks |
| ![Needle in the logs: a log search](docs/review/statustower/en-10-needle.png) | ![The honest page: the status page](docs/review/statustower/en-11-honest-page.png) |
| Quest 2, Needle in the logs | Quest 3, The honest page |
| ![With the flag off: the shut barrier](docs/review/statustower/off-00-barrier.png) | |
| With the flag off, the trail east ends at a barrier | |

## Brand checklist

We found no brand or press guidelines on betterstack.com. The Terms of Use say that using the
website grants no right to use Better Stack's name or logos. The press page writes the name "Better
Stack", with a space. So the rules below are our own, and they hold until you give us yours.

| Rule | Where it is met | Checked by |
| --- | --- | --- |
| **No logo, nothing that looks like one.** | The plate is text in the game's font. The tower is our own drawing. No file of Better Stack's is in the repository or the game. | `tests/content/brand.test.ts`: no brand folder or file anywhere, and no logo or link on Uma's info screen. |
| **The name as you write it, plain.** | "Better Stack": never "BetterStack", lower case, possessive, hyphenated, compounded, or with ® or ™. | The same test, on every string behind the flag, in English and Dutch. |
| **Only where it is needed.** | Seven strings name the company: the plate (also drawn in the plate's pixels), the plate's sign text, and Uma's info screen (its title, three paragraphs and the attribution). The stairs' sign does not. The credits show that same title and attribution. The quests and the simulated tools name only the command `betterstack`, in lower case as it is typed, never the company. | The same test lists exactly those strings, and allows the command's name only in the tower's own content. |
| **No claim of partnership, sponsorship or approval.** | The texts say the tools are simulated, and the attribution says we are not affiliated. | The test refuses sponsor, partner, official, endorsed, affiliated, certified, approved, authorized, powered by and the Dutch words, except inside the attribution's own denial. |
| **No link.** | The game links to nothing of yours. | The content validator and `tools/check-dist.mjs` allow no outbound link for this flag. |
| **Nothing in a build with the flag off.** | The released game, the website and the app ship no trace of the tower. | `tools/check-dist.mjs` fails a build with the flag off that contains "Better Stack" anywhere, or the tower's image. It fails the Grafana preview the same way. CI runs it on every change. |
| **Not in the game's name, URL, metadata or store listing.** | The game is "Nines", at worldofnines.com and on Google Play as Nines. The flag, folders and preview have neutral names (`statustower`). | `tools/check-dist.mjs` fails a build whose page head, manifest or version file names you, with the flag on or off. |

## Questions for Better Stack

1. **May we use the name at all?** If yes, is "Better Stack Status Tower" fine on the building's plate,
   or would you prefer a description, such as "Status Tower" with "uptime monitoring inside"?
2. **The attribution.** Is the sentence above right, or what should it say?
3. **A logo.** Would you like your logo on Uma's info screen (as Grafana Labs allowed on theirs), or no
   logo at all? The default is no logo.
4. **A link.** Should the info screen link to betterstack.com? The default is no link.
5. **Commercial use.** The game is sold on Google Play (a one-time €1 unlock for the later towns).
   Junior Village, where the tower is, is free. Is that fine, or do you need a written agreement?
6. **The command's name.** Is it fine that the simulated tool is called `betterstack` and follows your
   CLI's commands, or would you prefer the generic commands only? The default is `betterstack`, with the
   generic commands kept as they are.
7. **Anything else** you want changed before release: wording, the quests, placement, the art.

We change what you ask, send you a new preview, and switch the flag on only after your written OK.
