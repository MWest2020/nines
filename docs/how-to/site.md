# The website: worldofnines.com

The website around the game: a home page, `/contribute/`, `/for-organisations/` (the old `/for-schools/` redirects there) and `/privacy/` in
English, the same pages in Dutch under `/nl/` (`/nl/bijdragen/`, `/nl/voor-organisaties/`,
`/nl/privacy/`), and the game itself under `/play/`. Hosted on Cloudflare Pages (Mark, 28 Nov 2026:
"ja doe maar cloudflare pages"), project `worldofnines`. The GitHub Pages copy of the game at
https://mwest2020.github.io/nines/ stays as a fallback; it has no custom domain, and nothing points
worldofnines.com at GitHub.

## What is where

| Path | What |
| ---- | ---- |
| `web/build.mjs` | the build: pages as template strings, images, sitemap, headers; no dependencies |
| `web/copy.mjs` | every word, English and Dutch, written per language |
| `web/hero.json` | the hero terminal: three real quests; `tests/site.test.ts` replays them in the simulator |
| `web/assets/site.css`, `site.js` | the style (the game's palette) and the little script (menu, chooser, typing terminal) |
| `web/img/*.webp` | screenshots of the game per feature and language, made by `tools/site/shots.py` |
| `tools/site/pixel-font.mjs` | the game's pixel font (`src/game/ui/font.ts`) as a WOFF file, built at build time |
| `tools/site/look.py` | full-page screenshots of every page at 390 and 1280 px, and the game under `/play/` |
| `site/privacy.html` | the privacy text: the game ships this file, and the site's privacy pages are built from it |

Drawn at build time from the game's own art, so they follow the game: the pixel font, the Junior
Village strip under the hero (`content/maps/junior-village.json`), the Open Graph card per language
(`card-en.png`, `card-nl.png`, 1200 x 630) and the icons (`favicon.ico`, `apple-touch-icon.png`).

## Build

```sh
npm ci
npm run build        # the game into dist/
npm run build:site   # the site into dist-site/, with dist/ copied to dist-site/play/
```

`build:site` fails on a broken internal link, an image without alt text, a page without a title or
language, or anything loaded from another origin (fonts, scripts, images: all self-hosted, and
every page has a CSP of `default-src 'none'` plus `'self'` for scripts, styles, images and fonts).
The game needs no change to live under `/play/`: its build uses relative URLs only (`base: './'`),
and its service worker's scope is `/play/`.

To look at it (one browser at a time, under the memory cap from AGENTS.md):

```sh
timeout -s KILL 900 systemd-run --user --scope -q -p MemoryMax=1500M -p MemorySwapMax=0 \
  uv run -q --with-requirements tests/e2e/requirements.txt python -u tools/site/look.py /tmp/site-shots
```

New feature screenshots after a change to the game: `npm run build`, then `tools/site/shots.py`
(its docstring has the command). The copy in `web/copy.mjs` describes only what the game has; a
feature block without a screenshot is left out of the page.

## Deploy

worldofnines.com deploys from CI on every merge to main (since 13 Dec 2026, Mark: "Ja secrets").
CI (`.github/workflows/ci.yml`) builds the site in the `build` job on every pull request and push.
On a push to main the `cloudflare` job deploys `dist-site/` with `cloudflare/wrangler-action`
(pinned to a commit) and Wrangler 4.162.0 to the Pages project `worldofnines` as production
(`--branch=main`, the project's production branch, with the commit as `--commit-hash`); it creates
the project only if it does not exist. It touches no other project: the previews
(docs/how-to/preview.md) are deployed by hand only. Cloudflare Pages reads `_headers`
(security headers, long caching for `/assets/`, no caching for the game's service worker) and
`_redirects` (`/privacy.html` to `/privacy/`, so the Play listing's old path keeps working), and
serves `404.html` for a page that does not exist.

Check a deploy: the `cloudflare` job's log ends with the deployment's URL, and
`curl -s https://worldofnines.com/play/version.json` shows the merge commit's first 12 characters
as `sha`.

The job needs two repository secrets (set 13 Dec 2026). Without them it skips with a notice and CI
stays green, so a missing secret shows up only as that notice.

| Secret | Value |
| ------ | ----- |
| `CLOUDFLARE_API_TOKEN` | the account-owned API token `nines-ci-pages`: **Pages Write** (dashboard: Account > Cloudflare Pages > Edit) on Mark's account, nothing else; no zone, DNS or Workers rights; no expiry; the value lives only in the repository secret and on the agents' host in `~/.config/cloudflare/nines-ci-pages.env` (mode 0600, holds `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`) |
| `CLOUDFLARE_ACCOUNT_ID` | the account ID (dashboard, Workers & Pages, right-hand column) |

A new token, if it is ever needed: Cloudflare dashboard, Manage Account, Account API Tokens, Create
Token, Custom token; Permissions: Account, Cloudflare Pages, Edit; nothing else. Then:

```sh
gh secret set CLOUDFLARE_API_TOKEN -R MWest2020/nines     # paste the token
gh secret set CLOUDFLARE_ACCOUNT_ID -R MWest2020/nines    # paste the account ID
gh run rerun --failed -R MWest2020/nines                  # or push to main: the next run deploys
```

### Roll back

Cloudflare dashboard, Workers & Pages, `worldofnines`, Deployments: pick an older production
deployment, the three dots, Rollback to this deployment. Live in seconds, no CI. The next merge to main deploys over
it again, so revert the bad change on main as well.

### By hand (fallback only)

Only when CI cannot deploy (the `cloudflare` job failed, or a Cloudflare outage): download the
`site` artifact of the merge's CI run (kept 7 days) into an empty folder and deploy it with the same
project and branch.

```sh
d=$(mktemp -d)
gh run download <run-id> -R MWest2020/nines -n site -D "$d"
set -a; . ~/.config/cloudflare/nines-ci-pages.env; set +a
npx --yes wrangler@3.114.17 pages deploy "$d" --project-name=worldofnines --branch=main --commit-hash=<sha> --commit-dirty=true
```

Without the artifact (GitHub down, or older than 7 days): build it from a clean checkout of that
commit with `npm ci && npm run build && npm run build:site` and deploy `dist-site/` the same way.

(Wrangler 3.114.17 because the agents' host runs Node 20; on Node 22.12+ take 4.162.0 like CI.)

## The domains (Mark, once)

worldofnines.com and worldofnines.nl are registered at Yourhosting. Cloudflare serves the site, so
Cloudflare becomes their DNS.

1. **Add worldofnines.com to Cloudflare.** Dashboard, Add a domain, `worldofnines.com`, Free plan.
   Cloudflare copies the DNS records it finds at Yourhosting: keep any MX and TXT records (mail);
   delete the old A/CNAME records for `@` and `www` (Pages adds its own in step 4).
2. **Switch the nameservers at Yourhosting.** If DNSSEC is on for the domain at Yourhosting, turn it
   off first. Then Mijn Yourhosting, the domain, DNS / Nameservers, "eigen nameservers": enter the
   two Cloudflare nameservers that step 1 shows (`<name>.ns.cloudflare.com`). Cloudflare mails when
   the zone is active (minutes to a day). Afterwards turn DNSSEC on in Cloudflare (DNS, Settings)
   and give Yourhosting the DS record it shows.
3. **SSL.** SSL/TLS: Full (strict); Edge Certificates: Always Use HTTPS on.
4. **Custom domains on the Pages project.** Workers & Pages, `worldofnines`, Custom domains, Set
   up a custom domain: `worldofnines.com` (the apex: Cloudflare adds the record itself because the
   zone is in the same account), then again for `www.worldofnines.com`.
5. **www to the apex** (one address for everything): Rules, Redirect Rules, Create rule, "www to
   apex": when Hostname equals `www.worldofnines.com`, Dynamic redirect to
   `concat("https://worldofnines.com", http.request.uri.path)`, 301, preserve the query string.
6. **worldofnines.nl as a redirect.** Add `worldofnines.nl` as a second zone (Free plan) and switch
   its nameservers at Yourhosting the same way. DNS: an `A` record `@` to `192.0.2.1` and a `CNAME`
   `www` to `worldofnines.nl`, both **proxied** (orange cloud; the address is a placeholder, the
   redirect answers before it). Rules, Redirect Rules: when Hostname is in
   `worldofnines.nl www.worldofnines.nl`, Static redirect to `https://worldofnines.com/nl/`, 301.
7. **Leave the extras off.** No Web Analytics, no Zaraz, no Bot Fight Mode, no Rocket Loader, and
   Scrape Shield's Email Address Obfuscation off (it rewrites the `mailto:` links and injects
   Cloudflare's own script): they add scripts or cookies the site and the privacy page do not have.
8. **Afterwards:** set Play Console's website to `https://worldofnines.com/` and the privacy policy
   URL to `https://worldofnines.com/privacy/` (PLAY_STORE.md, Store settings).

Checks once it is live: `curl -sI https://worldofnines.com/` (200, `server: cloudflare`),
`curl -sI https://www.worldofnines.com/` and `curl -sI https://worldofnines.nl/` (301 to the
apex and to `/nl/`), `curl -sI https://worldofnines.com/privacy.html` (301 to `/privacy/`), and the
game at https://worldofnines.com/play/. And `curl -s https://worldofnines.com/ | grep -c cdn-cgi` prints
0 (nothing injected by Cloudflare).
