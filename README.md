# Nines

**A terminal-powered RPG**, for people who like terminals and want (or need) to keep their skills
sharp. Walk a pixel-art town, fix simulated servers in an in-game terminal, sit system-design
interviews, earn money for homelab gear, and pick a path (software, SRE, DevOps, platform, systems
engineer or ethical hacker) from Junior through Medior towards Senior. Hints come from an AI that
costs tokens and takes a cut of your reward; a fixer behind the office pays well for shady jobs,
and karma keeps score.

It runs from static files, in the browser and as an Android app. The website is
[worldofnines.com](https://worldofnines.com/) (source in `web/`, deployed to Cloudflare Pages;
[docs/how-to/site.md](docs/how-to/site.md)); until the domain is live, play at
https://mwest2020.github.io/nines/ (every green push to main deploys). What the app does with your
data: [privacy](https://mwest2020.github.io/nines/privacy.html) (source: `site/privacy.html`).

```sh
npm ci
npm test          # unit tests, quests played end to end, content validation
npm run build     # the game, static, in dist/
npm run build:site  # the website around it, in dist-site/ (the game under /play/)
# the browser smoke test (Python Playwright; see AGENTS.md for the memory cap)
uv run --with-requirements tests/e2e/requirements.txt python tests/e2e/smoke.py
```

- [ARCHITECTURE.md](ARCHITECTURE.md): modules, the terminal simulator, content, saves, i18n, Android
- [DESIGN.md](DESIGN.md): tileset, palette, sizes, screen mock-ups
- [CONTRIBUTING.md](CONTRIBUTING.md): add a quest as a guest cameo (one folder, no code)
- [AGENTS.md](AGENTS.md): rules for the agents that build this
- [ASSETS.md](ASSETS.md): every asset with its source and licence
- [PLAY_STORE.md](PLAY_STORE.md): store listing and Data safety
- [docs/reference/roadmap.yml](docs/reference/roadmap.yml): phases and what "done" means
- [docs/content-backlog.md](docs/content-backlog.md): battle topics still to write
- [docs/how-to/test-route.md](docs/how-to/test-route.md): the hidden test route to every new feature

Status: Android phase. The game is playable in the browser and on touch screens; the Android
app (`android/`, Capacitor) builds in CI, and a test on a real phone is next.

## Licence

- **Code:** [PolyForm Noncommercial 1.0.0](LICENSE). Read it, learn from it, contribute. No
  commercial use without permission; any copy you pass on, changed or not, must be
  noncommercial and carry `LICENSE` with its `Required Notice:` line. This covers everything in
  the repository, the game's own quests and texts included, unless ASSETS.md or CONTRIBUTING.md
  says otherwise.
- **Using Nines with a group** (a class, a bootcamp, a team): please ask us first, whoever you
  are, schools and non-profits included (Mark, 30 Nov 2026). The licence already allows
  noncommercial use by schools and charities; we ask because we like to know, and because an
  organisation can get its own building, village or city in the game as a partnership. Commercial
  use needs our permission under the licence anyway.
- **Content contributions in `/content`** (text and sprites): CC0-1.0 (CONTRIBUTING.md).
- **Assets and third-party code:** see [ASSETS.md](ASSETS.md). The Kenney packs and our own art
  are CC0. The bundled libraries keep their own licences: MIT for xterm, Phaser and Capacitor,
  ISC for yaml, Apache 2.0 for the AndroidX libraries in the Android app. Their licence texts
  ship with the game (`THIRD-PARTY-LICENSES.txt`, `THIRD-PARTY-LICENSES-ANDROID.txt`) and show
  under Open source licences in the menu.
