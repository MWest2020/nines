# Assets

**The rule.** Every image, sound, font and map tile in this repository is either our own work
or CC0. Nothing that could be recognised as Nintendo or Pokémon: no sprites, names, sounds, UI
or creatures. Each file gets a row here before it is committed: its path, where it came from,
and its licence. `npm test` fails when a binary file outside `content/` is missing from this
table. A sprite inside a `content/` quest folder records its source and licence in that
folder's `npc.yaml` instead, so a guest cameo stays one folder: the validator refuses any PNG
in `content/` that no `npc.yaml` declares with a source and the licence `CC0-1.0`, and the
credits screen lists every sprite with its source. (Waiting on Mark:
https://github.com/MWest2020/nines/issues/2; default as described.)

Kenney packs: record the pack name, its URL and the version you downloaded, and keep Kenney's
`License.txt` next to the files.

| File | Source | Author | Licence | Notes |
| ---- | ------ | ------ | ------- | ----- |
| `assets/kenney/rpg-urban-pack/tilemap_packed.png` | RPG Urban Pack 1.0, https://kenney.nl/assets/rpg-urban-pack (`Tilemap/tilemap_packed.png` from the zip downloaded 26 Nov 2026, sha256 of the zip `4541d89d639fc7d1e905dd925e55b1c4977a41d983516228db1d57173bb9afaf`) | Kenney (kenney.nl) | CC0 1.0 | unmodified; Kenney's `License.txt` is next to it. Streets, buildings, doors, windows, lamps, benches, water. |
| `assets/kenney/tiny-town/tilemap_packed.png` | Tiny Town 1.1, https://kenney.nl/assets/tiny-town (`Tilemap/tilemap_packed.png` from the zip downloaded 26 Nov 2026, sha256 of the zip `9768692dccff1d706408a5aedd6ca4f6cd1409506cbc84cb2f862919764be977`) | Kenney (kenney.nl) | CC0 1.0 | unmodified; `License.txt` next to it. Grass, trees, paths, a signpost. |
| `assets/kenney/roguelike-indoors/roguelikeIndoor_transparent.png` | Roguelike Indoors (version not stated in the pack or its License.txt), https://kenney.nl/assets/roguelike-indoors (`Tilesheets/roguelikeIndoor_transparent.png` from the zip downloaded 26 Nov 2026, sha256 of the zip `578cfdb066c4a9de78a52535adaf953728889b2cf268441bd4d338844f7aa586`) | Kenney (kenney.nl) | CC0 1.0 | unmodified; `License.txt` next to it. Tables, chairs, cabinets, plants. 16 px tiles with 1 px spacing. |
| `assets/tiles/nines-tiles.png` | own work, drawn by `tools/art/draw-art.mjs` | Nines team | CC0 1.0 | server racks (two LED states), laptop, raised floor, server-room wall, whiteboard, Raspberry Pi, exit mat, monitor, the collision marker of the hidden collision layer (8 x 4 tiles); since drip (28 Nov 2026) also the Ctrl+Cab taxi (two tiles), a taxi sign, a mirror, the jukebox, the meme board, the espresso counter and a plain counter, a clothes rail, the swag stall, the café sign and the café's Wi-Fi router; since the library (29 Nov 2026) two bookcases, the magazine table and a study desk; since Senior Metropolis (30 Nov 2026, 8 x 5 tiles) a badge reader, man-trap glass, cage mesh, the SOC's video wall (two tiles), an arcade cabinet, beer taps on the bar and the visitor log on its lectern |
| `assets/tiles/nines-signs.png` | own work, drawn by `tools/art/draw-art.mjs` (layout in `tools/art/signs.mjs`) with the game's own pixel font | Nines team | CC0 1.0 | building name plates in English and Dutch (labels from `content/locales`, `sign.<id>.label`), rack labels A1-B8, a notice board and a poster; the library's plate since 29 Nov 2026; Senior Metropolis's seven plates (Stuiverstroom, Conflict Marker, Rackwerf, Data centre MX, Uilenwacht SOC, Kernel Koffie, Exit 0 Arcade) since 30 Nov 2026; Kraakwijk's two (The Lighthouse / De Vuurtoren, Kabelgoot) since 2 Dec 2026; the prompt tower's plate since 2 Dec 2026; six street posters (a café flyer, a job ad, a meetup, a CTF night, a building site, a tear-off flyer) since 3 Dec 2026 |
| `assets/tiles/observatory.png` | own work, drawn by `tools/art/draw-art.mjs` (`drawObservatory`; layout in `tools/art/observatory.mjs`) with the game's own pixel font | Nines team | CC0 1.0 | the observatory on its hill (docs/plans/grafana-observatory.md, 9 Dec 2026): a white dome with a slit and the telescope looking out (8 x 4 tiles), its stone drum (8 x 2), four wall screens with dashboard-like panels, the telescope inside (two tiles), the lobby's cinema screen (3 x 2) and the name plate (`sign.observatory.label` from `content/locales/release/observatory`). Only in the two observatory maps, so only in a build with the release flag observatory on. Our own drawing: no logo, nothing that recreates a mark. CC0 covers our pixels only: the plate's words name Grafana Labs' mark, which no licence of ours can give away |
| `assets/tiles/statustower.png` | own work, drawn by `tools/art/draw-art.mjs` (`drawStatusTower`; layout in `tools/art/statustower.mjs`) with the game's own pixel font | Nines team | CC0 1.0 | the status tower on Tower Ridge (REVIEW-betterstack.md, 9 Dec 2026): a slim tower with a green status beacon and a band of lit screens (4 x 5 tiles), its concrete base (10 x 2), four small screens (uptime dots, a status page, a pager, a heartbeat line), the uptime board (4 x 2) and the name plate (`sign.statustower.label` from `content/locales/release/statustower`). Only in the tower's two maps, so only in a build with the release flag statustower on. Our own drawing: no logo, nothing that recreates a mark. CC0 covers our pixels only: the plate's words name Better Stack, which no licence of ours can give away |
| `assets/brand/grafana/grafana-spiral-orange.svg` | Grafana Labs' brand page, https://explore.grafana.com/brand (Product logos, Grafana, SVG), downloaded 9 Dec 2026, sha256 `f817b0baa0a04fca72ca12b9b18f1e74e417bcab109dd98416350d086050d63c`; `SOURCE.txt` next to it | Grafana Labs | Not CC0: a trademark of Grafana Labs, used with Grafana Labs' permission under their trademark policy (https://grafana.com/trademark-policy/) | the one scoped exception to AGENTS.md rule 2 (Mark, 8 Dec 2026, issue #104): unaltered, scaled only, shown only on the observatory keeper's info screen, only with the release flag observatory on (`tools/check-dist.mjs` fails a flag-off `dist/` that holds it) |
| `docs/review/observatory/en-01-hill.png` | own work: a screenshot of Nines taken by `tests/e2e/observatory_smoke.py` | Nines team | CC0 1.0 | a screenshot of the observatory preview for REVIEW.md (tests/e2e/observatory_smoke.py, 9 Dec 2026); not shipped in the game; CC0 covers our pixels only, never the words of Grafana Labs' marks in it |
| `docs/review/observatory/en-02-sign.png` | own work: a screenshot of Nines taken by `tests/e2e/observatory_smoke.py` | Nines team | CC0 1.0 | a screenshot of the observatory preview for REVIEW.md (tests/e2e/observatory_smoke.py, 9 Dec 2026); not shipped in the game; CC0 covers our pixels only, never the words of Grafana Labs' marks in it |
| `docs/review/observatory/en-03-inside.png` | own work: a screenshot of Nines taken by `tests/e2e/observatory_smoke.py` | Nines team | CC0 1.0 | a screenshot of the observatory preview for REVIEW.md (tests/e2e/observatory_smoke.py, 9 Dec 2026); not shipped in the game; CC0 covers our pixels only, never the words of Grafana Labs' marks in it |
| `docs/review/observatory/en-04-keeper.png` | own work: a screenshot of Nines taken by `tests/e2e/observatory_smoke.py` | Nines team | CC0 1.0 | a screenshot of the observatory preview for REVIEW.md (tests/e2e/observatory_smoke.py, 9 Dec 2026); not shipped in the game; CC0 covers our pixels only, never the words of Grafana Labs' marks in it |
| `docs/review/observatory/en-05-info.png` | own work: a screenshot of Nines taken by `tests/e2e/observatory_smoke.py` | Nines team | CC0 1.0 | a screenshot of the observatory preview for REVIEW.md (tests/e2e/observatory_smoke.py, 9 Dec 2026); not shipped in the game; it shows the Grafana logo, a trademark of Grafana Labs, on the info screen as the game draws it (CC0 covers our pixels only, never the mark) |
| `docs/review/observatory/en-06-info-end.png` | own work: a screenshot of Nines taken by `tests/e2e/observatory_smoke.py` | Nines team | CC0 1.0 | a screenshot of the observatory preview for REVIEW.md (tests/e2e/observatory_smoke.py, 9 Dec 2026); not shipped in the game; CC0 covers our pixels only, never the words of Grafana Labs' marks in it |
| `docs/review/observatory/en-07-credits.png` | own work: a screenshot of Nines taken by `tests/e2e/observatory_smoke.py` | Nines team | CC0 1.0 | a screenshot of the observatory preview for REVIEW.md (tests/e2e/observatory_smoke.py, 9 Dec 2026); not shipped in the game; CC0 covers our pixels only, never the words of Grafana Labs' marks in it |
| `docs/review/observatory/en-08-first-light.png` | own work: a screenshot of Nines taken by `tests/e2e/observatory_smoke.py` | Nines team | CC0 1.0 | a screenshot of the observatory preview for REVIEW.md (tests/e2e/observatory_smoke.py, 9 Dec 2026); not shipped in the game |
| `docs/review/observatory/en-09-reading-stars.png` | own work: a screenshot of Nines taken by `tests/e2e/observatory_smoke.py` | Nines team | CC0 1.0 | a screenshot of the observatory preview for REVIEW.md (tests/e2e/observatory_smoke.py, 9 Dec 2026); not shipped in the game |
| `docs/review/observatory/en-10-logs-dark.png` | own work: a screenshot of Nines taken by `tests/e2e/observatory_smoke.py` | Nines team | CC0 1.0 | a screenshot of the observatory preview for REVIEW.md (tests/e2e/observatory_smoke.py, 9 Dec 2026); not shipped in the game |
| `docs/review/observatory/en-11-night-watch.png` | own work: a screenshot of Nines taken by `tests/e2e/observatory_smoke.py` | Nines team | CC0 1.0 | a screenshot of the observatory preview for REVIEW.md (tests/e2e/observatory_smoke.py, 9 Dec 2026); not shipped in the game |
| `docs/review/observatory/en-12-night-call.png` | own work: a screenshot of Nines taken by `tests/e2e/observatory_smoke.py` | Nines team | CC0 1.0 | a screenshot of the observatory preview for REVIEW.md (tests/e2e/observatory_smoke.py, 9 Dec 2026); not shipped in the game |
| `docs/review/observatory/nl-05-info.png` | own work: a screenshot of Nines taken by `tests/e2e/observatory_smoke.py` | Nines team | CC0 1.0 | a screenshot of the observatory preview for REVIEW.md (tests/e2e/observatory_smoke.py, 9 Dec 2026); not shipped in the game; it shows the Grafana logo, a trademark of Grafana Labs, on the info screen as the game draws it (CC0 covers our pixels only, never the mark) |
| `docs/review/observatory/off-00-barrier.png` | own work: a screenshot of Nines taken by `tests/e2e/observatory_smoke.py` | Nines team | CC0 1.0 | a screenshot of the observatory preview for REVIEW.md (tests/e2e/observatory_smoke.py, 9 Dec 2026); not shipped in the game; CC0 covers our pixels only, never the words of Grafana Labs' marks in it |
| `assets/sprites/cars.png` | own work, drawn by `tools/art/draw-art.mjs` (`drawCars`) | Nines team | CC0 1.0 | ambient traffic (DESIGN.md, A livelier world, 3 Dec 2026): six small cars seen from the side, 32 x 16 each, nose to the right (mirrored in the game): five colours and a Ctrl+Cab on a fare |
| `assets/sprites/badges.png` | own work, drawn by `tools/art/draw-art.mjs` (`drawSeals`) | Nines team | CC0 1.0 | the badges (DESIGN.md, Badges, certificates and the library; until 30 Nov 2026 called the certificates' seals): seven 24 x 24 rosettes with ribbon tails and our own topic icons (a prompt, a branch, pods, a cloud, a page, a compass, a shield); a silhouette is the same image tinted in code. No vendor's or exam's logo |
| `assets/sprites/player.png` | own work, drawn by `tools/art/draw-art.mjs` | Nines team | CC0 1.0 | the player's default look: 3 x 4 frames of 16 x 16; the same pixels as the default outfit composed from the drip layers below (a test checks), and the launcher icon's figure. In the game the player's sheet is composed from the layers |
| `assets/sprites/drip/body.png` | own work, drawn by `tools/art/drip.mjs` | Nines team | CC0 1.0 | drip layer: the bare figure, 3 x 4 frames of 16 x 16, in key colours the game swaps for a skin tone (DESIGN.md, Drip) |
| `assets/sprites/drip/bottom.png` | own work, drawn by `tools/art/drip.mjs` | Nines team | CC0 1.0 | drip layer: trousers, shorts, skirt, cargo trousers; one 48 x 64 sheet per shape, stacked, in key colours |
| `assets/sprites/drip/shoes.png` | own work, drawn by `tools/art/drip.mjs` | Nines team | CC0 1.0 | drip layer: sneakers, boots, socks in sandals; stacked sheets in key colours |
| `assets/sprites/drip/top.png` | own work, drawn by `tools/art/drip.mjs` | Nines team | CC0 1.0 | drip layer: longsleeve, tee, tee with a heart, hoodie, hoodie with a logo, sweater, blazer, dress; stacked sheets in key colours |
| `assets/sprites/drip/hair.png` | own work, drawn by `tools/art/drip.mjs` | Nines team | CC0 1.0 | drip layer: bald, buzz cut, short, curls, long, bun, ponytail, locs, headscarf; stacked sheets in key colours |
| `assets/sprites/drip/face.png` | own work, drawn by `tools/art/drip.mjs` | Nines team | CC0 1.0 | drip layer: clean-shaven (empty), stubble, beard, moustache; stacked sheets in key colours |
| `assets/sprites/drip/accessory.png` | own work, drawn by `tools/art/drip.mjs` | Nines team | CC0 1.0 | drip layer: none (empty), glasses, cap, beanie, headphones, lanyard, rubber duck, mug, sticker laptop; stacked sheets in key colours and a few fixed palette colours |
| `assets/sprites/npc-placeholder.png` | own work, drawn by `tools/art/draw-art.mjs` | Nines team | CC0 1.0 | the placeholder NPC; its mist and grey clothes are recoloured with the `tint` of an `npc.yaml` that has no sheet |
| `store/icon-512.png` | own work, drawn by `tools/art/draw-art.mjs` (`drawIcons`) | Nines team | CC0 1.0 | the Google Play listing icon, 512 x 512, 32-bit PNG (PLAY_STORE.md); not shipped in the app or the site |
| `store/feature-graphic-en.png` | own work, drawn by `tools/store/draw-store.mjs` | Nines team | CC0 1.0 | the Google Play feature graphic (English), 1024 x 500, 24-bit PNG: Junior Village rendered from its map with the Kenney CC0 tiles above, our characters and pixel font; not shipped in the app or the site |
| `store/feature-graphic-nl.png` | own work, drawn by `tools/store/draw-store.mjs` | Nines team | CC0 1.0 | the Google Play feature graphic (Dutch), 1024 x 500, 24-bit PNG: Junior Village rendered from its map with the Kenney CC0 tiles above, our characters and pixel font; not shipped in the app or the site |
| `store/screenshots/en/01-village.png` | own work: a screenshot of the game taken by `tools/store/screenshots.py` | Nines team | CC0 1.0 | Google Play phone screenshot (English), 1080 x 1920: Junior Village with the touch controls; shows the Kenney CC0 tiles above and our own art; not shipped |
| `store/screenshots/en/02-terminal.png` | own work: a screenshot of the game taken by `tools/store/screenshots.py` | Nines team | CC0 1.0 | Google Play phone screenshot (English), 1080 x 1920: the terminal in the disk-full quest; shows the Kenney CC0 tiles above and our own art; not shipped |
| `store/screenshots/en/03-battle.png` | own work: a screenshot of the game taken by `tools/store/screenshots.py` | Nines team | CC0 1.0 | Google Play phone screenshot (English), 1080 x 1920: the rate-limiter interview in the war room; shows the Kenney CC0 tiles above and our own art; not shipped |
| `store/screenshots/en/04-career-trail.png` | own work: a screenshot of the game taken by `tools/store/screenshots.py` | Nines team | CC0 1.0 | Google Play phone screenshot (English), 1080 x 1920: the Career Trail; shows the Kenney CC0 tiles above and our own art; not shipped |
| `store/screenshots/en/05-career-coach.png` | own work: a screenshot of the game taken by `tools/store/screenshots.py` | Nines team | CC0 1.0 | Google Play phone screenshot (English), 1080 x 1920: Medior City: the career coach screen; shows the Kenney CC0 tiles above and our own art; not shipped |
| `store/screenshots/en/06-medior-city.png` | own work: a screenshot of the game taken by `tools/store/screenshots.py` | Nines team | CC0 1.0 | Google Play phone screenshot (English), 1080 x 1920: Medior City's boulevard; shows the Kenney CC0 tiles above and our own art; not shipped |
| `store/screenshots/en/07-metropolis.png` | own work: a screenshot of the game taken by `tools/store/screenshots.py` | Nines team | CC0 1.0 | Google Play phone screenshot (English), 1080 x 1920: Senior Metropolis's financial quarter (Stuiverstroom, Conflict Marker); shows the Kenney CC0 tiles above and our own plates |
| `store/screenshots/nl/01-village.png` | own work: a screenshot of the game taken by `tools/store/screenshots.py` | Nines team | CC0 1.0 | Google Play phone screenshot (Dutch), 1080 x 1920: Junior Village with the touch controls; shows the Kenney CC0 tiles above and our own art; not shipped |
| `store/screenshots/nl/02-terminal.png` | own work: a screenshot of the game taken by `tools/store/screenshots.py` | Nines team | CC0 1.0 | Google Play phone screenshot (Dutch), 1080 x 1920: the terminal in the disk-full quest; shows the Kenney CC0 tiles above and our own art; not shipped |
| `store/screenshots/nl/03-battle.png` | own work: a screenshot of the game taken by `tools/store/screenshots.py` | Nines team | CC0 1.0 | Google Play phone screenshot (Dutch), 1080 x 1920: the rate-limiter interview in the war room; shows the Kenney CC0 tiles above and our own art; not shipped |
| `store/screenshots/nl/04-career-trail.png` | own work: a screenshot of the game taken by `tools/store/screenshots.py` | Nines team | CC0 1.0 | Google Play phone screenshot (Dutch), 1080 x 1920: the Career Trail; shows the Kenney CC0 tiles above and our own art; not shipped |
| `store/screenshots/nl/05-career-coach.png` | own work: a screenshot of the game taken by `tools/store/screenshots.py` | Nines team | CC0 1.0 | Google Play phone screenshot (Dutch), 1080 x 1920: Medior City: the career coach screen; shows the Kenney CC0 tiles above and our own art; not shipped |
| `store/screenshots/nl/06-medior-city.png` | own work: a screenshot of the game taken by `tools/store/screenshots.py` | Nines team | CC0 1.0 | Google Play phone screenshot (Dutch), 1080 x 1920: Medior City's boulevard; shows the Kenney CC0 tiles above and our own art; not shipped |
| `store/screenshots/nl/07-metropolis.png` | own work: a screenshot of the game taken by `tools/store/screenshots.py` | Nines team | CC0 1.0 | Google Play phone screenshot (Dutch), 1080 x 1920: Seniormetropool's financial quarter (Stuiverstroom, Conflict Marker); shows the Kenney CC0 tiles above and our own plates |
| `web/img/battle-en.webp` | own work: a screenshot of the game taken by `tools/site/shots.py` | Nines team | CC0 1.0 | worldofnines.com feature image (English), 1536 x 1024 WebP: the rate-limiter interview as a fight in the war room (Ingrid by her whiteboard, her opening move, the two plates), one card picked; our own art; on the website, not in the game |
| `web/img/battle-nl.webp` | own work: a screenshot of the game taken by `tools/site/shots.py` | Nines team | CC0 1.0 | worldofnines.com feature image (Dutch), 1536 x 1024 WebP: the rate-limiter interview as a fight in the war room (Ingrid by her whiteboard, her opening move, the two plates), one card picked; our own art; on the website, not in the game |
| `web/img/drip-en.webp` | own work: a screenshot of the game taken by `tools/site/shots.py` | Nines team | CC0 1.0 | worldofnines.com feature image (English), 1536 x 1024 WebP: the wardrobe with its live preview over Junior Village; shows the Kenney CC0 tiles above and our own art; on the website, not in the game |
| `web/img/drip-nl.webp` | own work: a screenshot of the game taken by `tools/site/shots.py` | Nines team | CC0 1.0 | worldofnines.com feature image (Dutch), 1536 x 1024 WebP: the wardrobe with its live preview over Junior Village; shows the Kenney CC0 tiles above and our own art; on the website, not in the game |
| `web/img/karma-en.webp` | own work: a screenshot of the game taken by `tools/site/shots.py` | Nines team | CC0 1.0 | worldofnines.com feature image (English), 1536 x 1024 WebP: the vending machine job in the terminal, with its heat; shows the Kenney CC0 tiles above and our own art; on the website, not in the game |
| `web/img/karma-nl.webp` | own work: a screenshot of the game taken by `tools/site/shots.py` | Nines team | CC0 1.0 | worldofnines.com feature image (Dutch), 1536 x 1024 WebP: the vending machine job in the terminal, with its heat; shows the Kenney CC0 tiles above and our own art; on the website, not in the game |
| `web/img/metropolis-en.webp` | own work: a screenshot of the game taken by `tools/site/shots.py` | Nines team | CC0 1.0 | worldofnines.com feature image (English): Senior Metropolis's financial quarter; shows the Kenney CC0 tiles above and our own plates |
| `web/img/metropolis-nl.webp` | own work: a screenshot of the game taken by `tools/site/shots.py` | Nines team | CC0 1.0 | worldofnines.com feature image (Dutch): Seniormetropool's financial quarter; shows the Kenney CC0 tiles above and our own plates |
| `web/img/paths-en.webp` | own work: a screenshot of the game taken by `tools/site/shots.py` | Nines team | CC0 1.0 | worldofnines.com feature image (English), 1536 x 1024 WebP: the Career Trail in Junior Village; shows the Kenney CC0 tiles above and our own art; on the website, not in the game |
| `web/img/paths-nl.webp` | own work: a screenshot of the game taken by `tools/site/shots.py` | Nines team | CC0 1.0 | worldofnines.com feature image (Dutch), 1536 x 1024 WebP: the Career Trail in Junior Village; shows the Kenney CC0 tiles above and our own art; on the website, not in the game |
| `web/img/terminal-en.webp` | own work: a screenshot of the game taken by `tools/site/shots.py` | Nines team | CC0 1.0 | worldofnines.com feature image (English), 1536 x 1024 WebP: the terminal in the disk-full quest after df and du; shows the Kenney CC0 tiles above and our own art; on the website, not in the game |
| `web/img/terminal-nl.webp` | own work: a screenshot of the game taken by `tools/site/shots.py` | Nines team | CC0 1.0 | worldofnines.com feature image (Dutch), 1536 x 1024 WebP: the terminal in the disk-full quest after df and du; shows the Kenney CC0 tiles above and our own art; on the website, not in the game |
| `web/img/tokens-en.webp` | own work: a screenshot of the game taken by `tools/site/shots.py` | Nines team | CC0 1.0 | worldofnines.com feature image (English), 1536 x 1024 WebP: the AI hint card in the Kubernetes quest; shows the Kenney CC0 tiles above and our own art; on the website, not in the game |
| `web/img/tokens-nl.webp` | own work: a screenshot of the game taken by `tools/site/shots.py` | Nines team | CC0 1.0 | worldofnines.com feature image (Dutch), 1536 x 1024 WebP: the AI hint card in the Kubernetes quest; shows the Kenney CC0 tiles above and our own art; on the website, not in the game |
| `android/app/src/main/res/mipmap-mdpi/ic_launcher.png` | own work, drawn by `tools/art/draw-art.mjs` (`drawIcons`) | Nines team | CC0 1.0 | Android launcher icon, 48 x 48: the player on night blue |
| `android/app/src/main/res/mipmap-mdpi/ic_launcher_round.png` | own work, drawn by `tools/art/draw-art.mjs` (`drawIcons`) | Nines team | CC0 1.0 | round launcher icon, 48 x 48 |
| `android/app/src/main/res/mipmap-mdpi/ic_launcher_foreground.png` | own work, drawn by `tools/art/draw-art.mjs` (`drawIcons`) | Nines team | CC0 1.0 | adaptive icon foreground, 108 x 108, the player inside the safe zone; the ground is a colour resource |
| `android/app/src/main/res/mipmap-hdpi/ic_launcher.png` | own work, drawn by `tools/art/draw-art.mjs` (`drawIcons`) | Nines team | CC0 1.0 | Android launcher icon, 72 x 72: the player on night blue |
| `android/app/src/main/res/mipmap-hdpi/ic_launcher_round.png` | own work, drawn by `tools/art/draw-art.mjs` (`drawIcons`) | Nines team | CC0 1.0 | round launcher icon, 72 x 72 |
| `android/app/src/main/res/mipmap-hdpi/ic_launcher_foreground.png` | own work, drawn by `tools/art/draw-art.mjs` (`drawIcons`) | Nines team | CC0 1.0 | adaptive icon foreground, 162 x 162, the player inside the safe zone; the ground is a colour resource |
| `android/app/src/main/res/mipmap-xhdpi/ic_launcher.png` | own work, drawn by `tools/art/draw-art.mjs` (`drawIcons`) | Nines team | CC0 1.0 | Android launcher icon, 96 x 96: the player on night blue |
| `android/app/src/main/res/mipmap-xhdpi/ic_launcher_round.png` | own work, drawn by `tools/art/draw-art.mjs` (`drawIcons`) | Nines team | CC0 1.0 | round launcher icon, 96 x 96 |
| `android/app/src/main/res/mipmap-xhdpi/ic_launcher_foreground.png` | own work, drawn by `tools/art/draw-art.mjs` (`drawIcons`) | Nines team | CC0 1.0 | adaptive icon foreground, 216 x 216, the player inside the safe zone; the ground is a colour resource |
| `android/app/src/main/res/mipmap-xxhdpi/ic_launcher.png` | own work, drawn by `tools/art/draw-art.mjs` (`drawIcons`) | Nines team | CC0 1.0 | Android launcher icon, 144 x 144: the player on night blue |
| `android/app/src/main/res/mipmap-xxhdpi/ic_launcher_round.png` | own work, drawn by `tools/art/draw-art.mjs` (`drawIcons`) | Nines team | CC0 1.0 | round launcher icon, 144 x 144 |
| `android/app/src/main/res/mipmap-xxhdpi/ic_launcher_foreground.png` | own work, drawn by `tools/art/draw-art.mjs` (`drawIcons`) | Nines team | CC0 1.0 | adaptive icon foreground, 324 x 324, the player inside the safe zone; the ground is a colour resource |
| `android/app/src/main/res/mipmap-xxxhdpi/ic_launcher.png` | own work, drawn by `tools/art/draw-art.mjs` (`drawIcons`) | Nines team | CC0 1.0 | Android launcher icon, 192 x 192: the player on night blue |
| `android/app/src/main/res/mipmap-xxxhdpi/ic_launcher_round.png` | own work, drawn by `tools/art/draw-art.mjs` (`drawIcons`) | Nines team | CC0 1.0 | round launcher icon, 192 x 192 |
| `android/app/src/main/res/mipmap-xxxhdpi/ic_launcher_foreground.png` | own work, drawn by `tools/art/draw-art.mjs` (`drawIcons`) | Nines team | CC0 1.0 | adaptive icon foreground, 432 x 432, the player inside the safe zone; the ground is a colour resource |

The Android launcher icons replace Capacitor's template icons and splash images, which are not
ours and are not shipped: the launch screen is the game's background colour
(`android/app/src/main/res/drawable/splash.xml`), with the launcher icon on Android 12+.

Only the one sheet the maps use is kept from each pack, not the whole download. Medior City and The Stack (27 Nov 2026) use the same sheets: no new files. So do Kraakwijk, the Lighthouse and the Kabelgoot hackerspace (2 Dec 2026): the night bus is the RPG Urban Pack's green van (tiles 453, 454), and the quarter's people are tinted placeholders. The Pixel UI
Pack and Kenney Fonts are not used: the dialogue box is drawn in code in our own shape.

The sheets of Femke, Ravi and Bas (`content/quests/*/<name>.png`) are own work by the same
script and are recorded in their `npc.yaml` (source and `CC0-1.0`), as for any content sprite. So are
the café's people and Dewi and Tabitha (`content/npcs/{cora,joep,max,bert,ari,ilse}/`,
`content/quests/captive-portal/dewi.png`, `content/quests/tabs-vs-spaces/tabitha.png`), and the two
examiners, Willemijn and Gerrit (`content/npcs/{willemijn,gerrit}/`), and Senior Metropolis's people
(30 Nov 2026): the barista, bartender and regulars of Kernel Koffie and Conflict Marker and the two
people you mentor (`content/npcs/{floor,teun,noa,pim,sjoerd,evi,gijs,lieke}/`), all dressed by the
script from the drip layers. The Metropolis's other people (Anouk, Kees, Hanna, Joost, Roos) are the
tinted placeholder figure, like Noor, Joris and Margriet.
Run `node tools/art/draw-art.mjs --check` to confirm the committed PNGs match the script
(`npm test` does).

Drawn in code rather than shipped as files, all own work for Nines: the pixel font
(`src/game/ui/font.ts`, glyphs as text rows), the UI panels, Career Trail stones and HUD icons
(`src/game/ui/`), the shop's Raspberry Pi icon (`src/game/ui/ShopScene.ts`), the meme board's
pixel icons (`src/game/ui/BoardScene.ts`) and the jukebox's bleeps, square waves generated at runtime
from note text in `content/cafe.yaml` (`src/game/ui/chiptune.ts`): no sound file ships. The pixel and
glyph data itself is released CC0 1.0; the code around it falls under `LICENSE` like all code. The real
dialogue box (`src/game/ui/DialogueBox.ts`) replaces the world's placeholder once the game API
answers the world's events.

The website (worldofnines.com, `web/build.mjs`) draws its own images at build time, so they are not
in the repository: the pixel font as a WOFF file (`tools/site/pixel-font.mjs`, from the glyphs
above, CC0 1.0), the Junior Village strip under the hero and the Open Graph cards (`card-en.png`,
`card-nl.png`; the map rendered with the Kenney CC0 tiles and our characters), and the favicon and
touch icon (`tools/art/draw-art.mjs`, `iconImage`). No font, image or script on the site comes from
anywhere else.

## Quoted text

The library (`content/library.yaml`; DESIGN.md, Certificates and the library) names real books and
documentation as further reading: titles, authors and publishers as published, which are facts, not
copied works. Everything else on its cards (why a book is worth it, the notes, the magazines) is our
own writing, released CC0 1.0 with the rest of `content/`. Two short quotes are not ours and keep their
licence; they are the only text in `content/` that is not CC0:

| Quote | Source | Author | Licence | Where |
| ----- | ------ | ------ | ------- | ----- |
| "Pods are the smallest deployable units of computing that you can create and manage in Kubernetes." | Kubernetes Documentation, Concepts, Workloads, Pods | The Kubernetes Authors | CC BY 4.0 (creativecommons.org/licenses/by/4.0) | kubernetes.io/docs/concepts/workloads/pods (checked 29 Nov 2026), unmodified |
| "In Kubernetes, a Service is a method for exposing a network application that is running as one or more Pods in your cluster." | Kubernetes Documentation, Concepts, Services, Load Balancing, and Networking, Service | The Kubernetes Authors | CC BY 4.0 (creativecommons.org/licenses/by/4.0) | kubernetes.io/docs/concepts/services-networking/service (checked 29 Nov 2026), unmodified |

The game shows each quote with its source, licence and where on the card itself. Other documentation
(the Git manual, GPL-2.0; the SRE books, CC BY-NC-ND 4.0) is paraphrased, never quoted: quoting it
would bring terms we do not take on in CC0 content (copyleft; NonCommercial-NoDerivatives).

## Code that ships

Third-party code bundled into `dist/` (and so into the Android app), with its licence. Versions
are pinned exactly in `package.json`; ARCHITECTURE.md (Dependencies) says why each one is there.

| Package | Version | Licence | What ships |
| ------- | ------- | ------- | ---------- |
| phaser | 3.90.0 | MIT | the game engine (`dist/assets/phaser-*.js`) |
| yaml | 2.9.1 | ISC | parses the player's pipeline file in the broken-pipeline quest |
| @xterm/xterm | 6.0.0 | MIT | the terminal's output renderer and its stylesheet `css/xterm.css`, bundled into `dist/assets/index-*.js` and `index-*.css` |
| @capacitor/android | 8.6.0 | MIT | Android app only: the native shell that serves `dist/` inside the app (its Java code and `native-bridge.js`); none of its code is in the web build, only its licence text in `THIRD-PARTY-LICENSES.txt`. AndroidX libraries (Apache 2.0) come with it |

The minified bundles drop licence comments, so the build writes every runtime dependency's
licence text to `dist/THIRD-PARTY-LICENSES.txt` (`tools/vite-plugin-licenses.ts`), which ships
with the site and the app. The terminal uses the device's own monospace font: no font file
ships.
