# The test route

Mark, 2 Dec 2026, after the learning-games analysis: "laat maar weten per feature wat ik kan
testen. (ik denk ook handig dan de weg ernaartoe vrij te hebben)". The test route takes you straight
to a new town or feature, without playing up to it. It is hidden and changes no progress.

## Turn it on

1. Open the menu (the three bars at the top right, or the menu button on a phone).
2. Hold your finger (or the mouse button) on the version number at the top right of the menu, for
   example `Nines 0.1.0 (8)`, for one second.
3. A line says `Test route on: Menu, Test route`. The version number turns lilac and the menu has a
   new row, `Test route`.

Hold the version number again, or pick `Turn the test route off` in the route, to turn it off.

## Use it

`Menu` → `Test route` lists, six to a page (`More...` turns the page):

- `Go to: <place>`: jumps to that spot, also into a town whose gate you have not won yet.
- `Practice run: <quest>` or `Play: <game>`: opens that terminal quest, battle or arcade game at once.
- `Challenge: <quest>`: opens that terminal quest in challenge mode (only the goal, no hints, no AI;
  DESIGN.md, Challenge mode). A win says so and keeps no star.

## What it does and does not change

- The route itself changes no progress: no quest is started or finished, no gate opens. A quest opened from the route is a **practice run**: it is not
  started, a win pays nothing, its events move no money, karma or flags, hints are free, and the
  machine is not kept for later. A battle from the route records nothing. The arcade is the arcade
  (a best score counts, as always).
- The switch is not in the save (`localStorage` key `nines.tester`), so a new game, an export or an
  import does not carry it. A private window that keeps no settings cannot turn it on.
- What you do yourself after a jump is real play, as anywhere: buying in a shop, a taxi fare, a study
  read and an exam taken in a town whose gate is still shut all count and stay in the save. Test
  features from the route's own rows if you want the save left as it was.
- If you turn it off while standing in a town whose gate is still shut, the next start puts you
  back in Junior Village, as for any save that stands behind a shut gate.

## Before a paywall

The route jumps past every gate, also the supporter gate (`src/core/paywall.ts`, switched off). Before
that gate is ever switched on, the route must be limited to test builds (a build flag like
`NINES_PAYGATE`) or respect the supporter gate; the paywall's own tests will need it then.

## For builders

Every new feature adds a line to `content/tester.yaml` in the pull request that builds it: a place
(`map` and a spawn `point`) or a feature (`quest` or `arcade`; `challenge: true` with a quest
that has a challenge opens it in challenge mode), with an NL and EN title in
`content/locales`. The validator checks that the map, spawn point, quest or game exists
(`tests/core/tester.test.ts`). Code: `src/core/tester.ts` (pure), the menu in
`src/game/ui/HudScene.ts`, the jump in `src/game/WorldScene.ts`, the practice runs in
`src/game/terminal/wire.ts` and `src/game/battle/open.ts`.
