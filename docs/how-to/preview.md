# A preview online, with a password on the barrier

Mark, 9 Dec 2026, on the observatory preview: "Ja, maar dit enkel beschikbaar voor mij, maar wel
bespeelbaar. Stuur ik het naar Grafana. Misschien een wachtwoord voor nu achter de versperring?" That
mail is his go for this one public surface: a preview build on its own Cloudflare Pages project, on
`*.pages.dev`, with no custom domain, not indexed. Mark sends the link himself.

| Preview | Project | Address | Release flags |
| ------- | ------- | ------- | ------------- |
| observatory | `nines-observatory-preview` | https://nines-observatory-preview.pages.dev/ | `observatory`, `mentorHints` (since 10 Dec 2026) |
| statustower | `nines-statustower-preview` | https://nines-statustower-preview.pages.dev/ | `observatory`, `statustower` (the tower is reached through Observatory Hill), `mentorHints` (since 10 Dec 2026) |
| hints | `nines-hints-preview` | https://nines-hints-preview.pages.dev/ | `observatory`, `mentorHints`, `mobileTerminal` (since 11 Dec 2026: the terminal on a phone, for Mark to try; ARCHITECTURE.md, The terminal on a phone), `newGameIntro` (since 12 Dec 2026: the new-game intro, for Mark to try, and on in production too since his go of the same day, #144; a new game wakes up at home, and its front door opens onto Junior Village's main street, a short walk from the barrier; DESIGN.md, The new-game intro), `certQuest` (since 14 Dec 2026: the expired certificate in Junior Village's server room, rack JV-A2, for Mark to try; off in production; DESIGN.md, The expired certificate), `worldMap` (since 14 Dec 2026: Uplink Road and Hanneke's Tech Leader fight, east of the library lane, for Mark to play; off in production; docs/explanation/world-map.md; the hedge at the lane's end is a flagged door, so it asks for the password too; since 15 Dec 2026 its fights and every interview play on the battle scene, DESIGN.md, The battle scene, since 16 Dec 2026 in front of a backdrop of their own, and a fight opens straight from the link: A fight from the address, below), `codeActivation` and `webShop` (since 15 Dec 2026, Mark's "1. ok. 2. ok." on #50 and #82: the gate screen's "Support Nines, €1" opens Stripe's **test-mode** Payment Link, and a code is counted once per browser at our issuer; off in production. This build checks codes against the issuer's **test** key, `PREVIEW_UNLOCK_TEST_KEY_HINTS` in `~/.config/nines/preview.env`, so no code from a test payment ever opens worldofnines.com, and a real code does not open the preview; see "Trying the web shop" below) `saveSlots` (since 22 Dec 2026, Mark's "Nines savegames": three named slots and the menu's Saved games, with the backups restorable into a slot; on in production too since Mark's "Nines saves aan." of 23 Dec 2026; DESIGN.md, Saved games; see "Trying the saved games" below), `menuGroups` (since 23 Dec 2026, Mark's "Hamburger menu wordt onoverzichtelijk": the menu in three short pages, Resume and the places on the first, Settings and Help & info a step down; on in production too since Mark's "ja! veel beter. thx. live" of 23 Dec 2026; DESIGN.md, The menu, grouped), `baziboCode` (since 29 Dec 2026, Mark's mail "Nines ook op website en tussen bazibo unlock": a Bazibo code, `BZB1.`, opens the supporter unlock too, checked offline against **Bazibo's real** public key, so a code from bazibo.nl or `bazibo-mint` works; off in production; ARCHITECTURE.md, A Bazibo code; see "Trying a Bazibo code" below) (the mentor hint; the Worker answers this origin only, and the game asks it only once the barrier is open: docs/how-to/mentor-hints-worker.md). `observatory` because the barrier is the door to Observatory Hill: without that flag the door is a wall and the password can never be typed (10 Dec 2026; `vite.config.ts` now refuses such a build, `tools/preview/barrier.ts`) |

The two are separate on purpose: the link Mark sends to Grafana Labs has no trace of the status tower
(its build has `statustower` off, so check-dist refuses the name), and the one for Better Stack's demo
(Mark, 9 Dec 2026) has both buildings, next to each other. Each has its own password.

## What a visitor gets

- The game as it is, with the release flags of that preview on (the preview build of
  docs/plans/grafana-observatory.md, section 4). The supporter gate works as in production; there is
  no test route.
- Since the new-game intro is on in production (12 Dec 2026, #144), every preview has it too: a new game
  first opens Tilde's board and wakes up at home on Loopback Lane, as the hints preview did before, instead
  of at the preview's own start; Loopback Lane leads into Junior Village and on to the barrier below. A
  save from before skips the intro (a fresh profile in a browser shows it).
- Without the intro (with `newGameIntro` off again), a new game starts in Junior Village, just below the barrier on the trail north. Walking into the
  barrier (or pressing A in front of it, or on a phone or tablet tapping the barrier itself) opens a small screen: "A sign hangs on the barrier: Closed for
  now. Password, please." The right word, in any case, lifts the barrier; a wrong one says "Nog even
  geduld" (in English: "Not yet. A little patience."), as often as it is typed, with no lockout.
- The screen is a real form with a text field drawn as dots (handy on a shared screen, and no "save password?" prompt):
  a tap on the field brings up a phone's or tablet's keyboard; Enter, the keyboard's Go key or the Open
  button tries the word.
- The device remembers a right answer (`localStorage`, `nines.preview.gate`), so the barrier stays up
  after a reload.

**A speed bump, not security.** The word is in the page's code, and the repository is public. It
keeps the preview from being played by someone who stumbles on the link; it does not keep anything
secret.

## Trying the web shop (hints preview)

1. Open https://nines-hints-preview.pages.dev/ in a fresh browser profile, start a new game and play past the
   intro to Junior Village (or bring a save whose rate-limiter interview is won).
2. Walk into the Medior gate (east end of the village's main street) or ask the taxi for Medior City: the gate
   screen shows "Support Nines, €1".
3. Tap it: Stripe's test checkout opens in a new tab. Pay with the test card `4242 4242 4242 4242`, any future
   date, any CVC, any name and postcode, and an e-mail address you can read.
4. Stripe sends you to the issuer's claim page with the code; the same code comes by mail. "Open Nines" there
   opens the preview with `#unlock=<code>` (the issuer's `NETNL_NINES_LINK_BASE`), or paste the code into the
   gate screen's field.
5. The unlock is in at once, offline; the game then counts the code once at the issuer (a sixth browser with the
   same code is told "already in use on 5 devices").

Steps 4 and 5 need the issuer's Nines settings in the cluster (internetnl-cli#29; the homelab pull request with
the steps). Until then the claim page is not there, and the count gets no answer, so the unlock simply stays.

## Trying a Bazibo code (hints preview)

1. Get a Bazibo code: a parent's code from bazibo.nl, or one minted by hand (`~/.local/bin/bazibo-mint "nines-test-<date>"`;
   it prints the code, so keep it out of logs and issues).
2. Open the preview in a fresh browser profile and play past the intro to Junior Village, then open the menu (☰, top
   right) and choose **Supporter unlock** (or walk into the Medior gate at the east end of the main street).
3. The gate screen says "Bought the full version of Bazibo? That code (it starts with BZB1.) opens Nines too". Paste the
   code (or bazibo.nl's whole mail link) into the field and tap Unlock: "Unlocked", and the barrier is gone. It stays
   unlocked after a reload.
4. Or open the preview with `#unlock=<the BZB1 code>` at the end of the address.

A NINES1 code still works as before (in this preview: one signed with the issuer's test key). Nothing is sent for a
Bazibo code: the browser's network tab shows no request to api.westerweel.work for it.

## Trying the saved games (hints preview)

1. Open the preview and play a little (a save from before, in the same browser, moves into slot 1 as it is).
2. Menu (Esc or the menu button), **Saved games**: slot 1 is the game you play ("playing now"), slots 2 and 3
   are empty. **New game** in slot 2 asks first, then the game restarts with a new game there; Menu, Saved
   games, **Continue** on slot 1 brings the first game back.
3. **Rename** names a slot; **Delete** (not on the slot being played) asks first; **Transfer** opens Transfer
   progress for that slot (an import goes into it).
4. Under **Backups**: every game an import or a restore replaced, and every save that could not be read.
   **Restore** asks which slot, then confirms; what that slot held is kept as a backup in turn.

A branch build of the same project (`PREVIEW_BRANCH=saves tools/preview/deploy.sh hints`) shows it before the
pull request is merged: https://saves.nines-hints-preview.pages.dev/.

## A fight from the address (hints preview)

Mark, 16 Dec 2026: "Ik ga het graag testen/spelen. [...] Kun je mij een directe preview geven naar 1 gevecht?" A
preview build with the world map opens a fight straight from the link, with `?battle=` and the opponent's name (or
the quest's id):

| Fight | Link |
| ----- | ---- |
| Hanneke, Junior Village's Ops Leader (the relay hut) | https://nines-hints-preview.pages.dev/?battle=hanneke |
| Marloes, Medior City's Delivery Leader (the release hall) | https://nines-hints-preview.pages.dev/?battle=marloes |
| Ingrid, the rate-limiter interview | https://nines-hints-preview.pages.dev/?battle=ingrid |
| Noor, the ticket-booking interview | https://nines-hints-preview.pages.dev/?battle=noor |
| Selin, the VPC review (above the clouds) | https://nines-hints-preview.pages.dev/?battle=selin |
| Kim, the golden path (the harbour) | https://nines-hints-preview.pages.dev/?battle=kim |
| Joris, Lieke, Ravi, Kees, Anouk, Hugo | `?battle=joris`, `?battle=lieke`, `?battle=ravi`, `?battle=kees`, `?battle=anouk`, `?battle=hugo` |
| The short road battles on the scene (Uplink Road, the library lane's end, Medior City) | `?battle=wout`, `?battle=nienke`, `?battle=mirthe`, `?battle=stijn`, `?battle=bregje` |
| The road's war-room battles | `?battle=tijs`, `?battle=saar` |

`&backdrop=ops|delivery|cloud|deploy|road|city` shows a fight in front of another backdrop, to try one out
(`?battle=hanneke&backdrop=cloud`). A name no fight has opens the ordinary game.

- **No password** (Mark, 16 Dec 2026: "For now, just leave the passwords. Tech leaders are not a secret."). A link
  opens its fight on any device, also one that never gave the barrier's word. What the word keeps stays kept: on such
  a device the barrier stays shut (walking into it still asks), a fight whose opponent stands past it (Stella in the
  observatory) is fought from in front of it, and for the whole visit the terminal gives the game's own hint, never the
  mentor's (no model call is paid with the test save's tokens), and Transfer progress refuses (the test save's
  early-player pass never goes to another game). Until 16 Dec 2026 the link asked for the word first; that is gone.
- **A test save, in memory only.** The fight is played on a save made for it ("a little way into the game": the
  intro done, the fight's own requirements done, every town's road walked, some XP, € 150, five AI tokens, two
  coffees in the backpack, the quest taken on, standing next to the opponent). It lives in memory: the device's own
  save is neither read nor written, a reload starts the fight fresh, and the game after the fight (the world around
  the opponent) is the test save's too. A line at the start says so.
- **Only the link's fight.** The 3 AM pager (night-pager, a 1-in-5 roll on entering a map once the village's first
  quests are done, which the test save has) stays quiet for the whole visit: it used to go off on the first map and
  take the fight's place, so the link's fight never opened (the world-map smoke's one time-out in CI, 16 Dec 2026).
- **Preview builds only.** `BATTLE_LINKS` is true only in a build with `NINES_PREVIEW` and the world map
  (`vite.config.ts`), which never goes into `dist/`: the website and the apps carry none of it, and
  `tools/check-dist.mjs` refuses its chunk without `--battle-links` (only `deploy.sh` with worldMap and CI's
  world-map copy pass it). The observatory's and the status tower's previews have no world map, so no links.

## What production gets: nothing of this

The password comes from `NINES_PREVIEW_PASSWORD` at build time (`vite.config.ts`), only together with
`NINES_PREVIEW`, and like every preview setting it builds only into `test-results/`, never `dist/`.
Without it the bundler leaves the password screen out (`src/game/previewgate.ts`), and
`tools/check-dist.mjs` fails any build that carries it without `--preview-gate`: CI's `dist/` and
CI's flag-on preview are checked that way on every change. The word itself is never in git.

## Deploy or update

```sh
tools/preview/deploy.sh observatory
```

It reads the word from `~/.config/nines/preview.env` (`PREVIEW_PASSWORD_OBSERVATORY=...`, `PREVIEW_PASSWORD_STATUSTOWER=...`, `PREVIEW_PASSWORD_HINTS=...`, mode 0600)
and the Cloudflare token from `~/.config/cloudflare/worldofnines.env`, builds into
`test-results/preview-online-<name>`, writes `_headers` (`X-Robots-Tag: noindex, nofollow, noarchive`
on every response) and a `robots.txt` with `Disallow: /`, runs `check-dist` with the preview's flags
and `--preview-gate`, creates the Pages project if it does not exist and deploys it as production
(`--branch=main`). It ends by fetching the address and fails on a missing header, a robots.txt that
lets crawlers in, or the Web Analytics beacon.

Previews are deployed by hand only. CI deploys worldofnines.com and nothing else (the `cloudflare`
job names `--project-name=worldofnines` and `--branch=main`; docs/how-to/site.md), so a merge to main
never changes a preview or the status tower's `cli` alias. Main has `newGameIntro` true since 12 Dec
2026: before redeploying the status tower preview or its `cli` alias (Mark's Better Stack QR link, live
until at least 31 Jan 2027), make that build skip the intro and tell Mark first.

Then check it from outside the EU, where Cloudflare may inject the beacon that EU visitors never see:

```sh
gh workflow run preview-check -R MWest2020/nines -f url=https://nines-observatory-preview.pages.dev/
```

## Take it offline

```sh
set -a; . ~/.config/cloudflare/worldofnines.env; set +a
npx --yes wrangler@4.162.0 pages project delete nines-observatory-preview
```
