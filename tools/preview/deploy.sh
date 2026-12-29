#!/usr/bin/env bash
# A preview put online for a few people (docs/how-to/preview.md): build it with its release flags and
# the barrier's password, add noindex headers and a robots.txt that refuses every crawler, check it,
# and deploy it to its own Cloudflare Pages project on *.pages.dev (no custom domain).
#
#   tools/preview/deploy.sh observatory
#   tools/preview/deploy.sh statustower
#   tools/preview/deploy.sh hints          (the mentor hint, docs/how-to/mentor-hints-worker.md)
#
# PREVIEW_BRANCH=<name> deploys a branch build of the same project instead of its production deployment:
# https://<name>.<project>.pages.dev/, same password, same noindex; the project's own URL keeps what it had
# (the status tower's betterstack command went up as PREVIEW_BRANCH=cli for the demo of 11 Dec 2026).
#
# The password is never in git: it comes from ~/.config/nines/preview.env
# (PREVIEW_PASSWORD_<NAME>=<word>), the Cloudflare token from ~/.config/cloudflare/worldofnines.env.
set -euo pipefail

name="${1:-}"
case "$name" in
  # with the mentor hint too (Mark, 10 Dec 2026: "Can we enable it in the preview for grafana, better stack?");
  # production keeps mentorHints off (src/core/flags.json)
  observatory) project=nines-observatory-preview; release=observatory,mentorHints; start=observatory ;;
  # the status tower is reached through Observatory Hill, so its preview has both (REVIEW-betterstack.md)
  statustower) project=nines-statustower-preview; release=observatory,statustower,mentorHints; start=statustower ;;
  # the mentor hint: the Worker answers this origin only (worker/hints/wrangler.toml, ALLOWED_ORIGINS).
  # With observatory too: the barrier the password opens is the door to Observatory Hill, and without
  # its flag that door is a wall (tools/preview/barrier.ts; the hints preview of 10 Dec 2026)
  # mobileTerminal: the terminal on a phone (Mark's mail of 11 Dec 2026), for him to try on his own phone
  # newGameIntro: the new-game intro (Mark's mail of 12 Dec 2026), for him to try: a new game wakes up at home
  # (on in production too since his "go live" of 12 Dec 2026, #144)
  # certQuest: the expired certificate in Junior Village (Mark's mail of 14 Dec 2026), for him to play;
  # production keeps it off (src/core/flags.json)
  # worldMap: the world map's first road and Junior Village's Tech Leader (Mark's mail of 14 Dec 2026), for him
  # to play; production keeps it off (src/core/flags.json; docs/explanation/world-map.md)
  # codeActivation and webShop: counting a web code once per browser and buying the unlock on the website (Mark's
  # "1. ok. 2. ok." of 15 Dec 2026, #50 and #82), with Stripe's test mode: the shop opens the test-mode Payment
  # Link, and codes are checked against the issuer's test key (PREVIEW_UNLOCK_TEST_KEY_HINTS), never the real one;
  # production keeps both off (src/core/flags.json)
  # saveSlots: three named slots and the Saved games screen (Mark, 22 Dec 2026: "Nines savegames"), for him to try
  # (on in production too since his "Nines saves aan." of 23 Dec 2026)
  # menuGroups: the grouped menu (Mark's mail of 23 Dec 2026: "nu gewoon teveel opties"), for him to decide on;
  # production keeps it off (src/core/flags.json)
  # baziboCode: a Bazibo code (BZB1.) opens the supporter unlock too (Mark's mail of 29 Dec 2026), checked against
  # Bazibo's real public key (a code from bazibo-mint or bazibo.nl works); production keeps it off (src/core/flags.json)
  hints) project=nines-hints-preview; release=observatory,mentorHints,mobileTerminal,newGameIntro,certQuest,worldMap,codeActivation,webShop,saveSlots,menuGroups,baziboCode; start=mentorHints ;;
  *) echo "usage: $0 observatory|statustower|hints" >&2; exit 2 ;;
esac

branch="${PREVIEW_BRANCH:-main}"
[[ "$branch" =~ ^[a-z0-9][a-z0-9-]{0,27}$ ]] || { echo "PREVIEW_BRANCH: lower-case letters, digits and -" >&2; exit 2; }

root="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$root"
set -a
# shellcheck disable=SC1090
. "$HOME/.config/nines/preview.env"
# shellcheck disable=SC1090
. "$HOME/.config/cloudflare/worldofnines.env"
set +a
var="PREVIEW_PASSWORD_$(echo "$name" | tr '[:lower:]' '[:upper:]')"
password="${!var:-}"
[ -n "$password" ] || { echo "$var is not set in ~/.config/nines/preview.env" >&2; exit 1; }
# a preview with the web shop checks codes against the issuer's test-mode key (a public key, in preview.env as
# PREVIEW_UNLOCK_TEST_KEY_<NAME>): a test payment must never make a code that opens worldofnines.com
keyvar="PREVIEW_UNLOCK_TEST_KEY_$(echo "$name" | tr '[:lower:]' '[:upper:]')"
testkey=""
paygate=()
keycheck=()
if [[ ",$release," == *,webShop,* ]]; then
  testkey="${!keyvar:-}"
  [[ "$testkey" =~ ^[A-Za-z0-9_-]{43}$ ]] || { echo "$keyvar (the issuer's Nines test public key) is not set in ~/.config/nines/preview.env" >&2; exit 1; }
  paygate=(NINES_PAYGATE=on NINES_UNLOCK_TEST_KEY="$testkey")
  keycheck=(--unlock-key="$testkey")
fi

out="test-results/preview-online-$name"
[ "$branch" = main ] || out="$out-$branch"
rm -rf "$out"
# a clean environment: no other NINES_* setting of this shell (the test route, a paygate test key)
# may reach a build that goes online
clean=()
while IFS='=' read -r k _; do clean+=(-u "$k"); done < <(env | grep '^NINES_')
env "${clean[@]}" NINES_RELEASE="$release" NINES_PREVIEW="$start" NINES_PREVIEW_PASSWORD="$password" "${paygate[@]}" npx vite build --outDir "$out" --logLevel warn
grep -q '"testRoute"' "$out/version.json" && { echo "the build has the test route" >&2; exit 1; }

# not for search engines: a header on every response, and a robots.txt that refuses every crawler
cat > "$out/_headers" <<'HEADERS'
/*
  X-Robots-Tag: noindex, nofollow, noarchive
  Referrer-Policy: no-referrer
  X-Content-Type-Options: nosniff
/sw.js
  Cache-Control: no-cache
HEADERS
printf 'User-agent: *\nDisallow: /\n' > "$out/robots.txt"

# a preview with the world map opens a fight from the address (?battle=hanneke; docs/how-to/preview.md)
links=()
[[ ",$release," == *,worldMap,* ]] && links=(--battle-links)
node tools/check-dist.mjs "$out" --release="$release" --preview-gate "${keycheck[@]}" "${links[@]}"

# Wrangler 4 needs Node 22.12 or newer; on an older Node (the agents' host has 20) the last Wrangler 3
wrangler_version=4.162.0
node -e 'const [a,b]=process.versions.node.split(".").map(Number); process.exit(a>22||(a===22&&b>=12)?0:1)' || wrangler_version=3.114.17
wrangler() { npx --yes "wrangler@$wrangler_version" "$@"; }
if ! wrangler pages project list 2>/dev/null | grep -qw "$project"; then
  wrangler pages project create "$project" --production-branch=main
fi
wrangler pages deploy "$out" --project-name="$project" --branch="$branch" --commit-hash="$(git rev-parse HEAD)" --commit-dirty=true

url="https://$project.pages.dev/"
[ "$branch" = main ] || url="https://$branch.$project.pages.dev/"
# from here (in the EU); the check from outside the EU is the workflow preview-check
for i in 1 2 3 4 5 6; do
  if curl -fsS -o /dev/null "$url"; then break; fi
  sleep 10
done
tmp="$(mktemp -d)"
curl -fsS -D "$tmp/headers" -o "$tmp/index.html" "$url"
curl -fsS -o "$tmp/robots.txt" "${url}robots.txt"
grep -qi '^x-robots-tag: noindex' "$tmp/headers" || { echo "no X-Robots-Tag: noindex on $url" >&2; exit 1; }
grep -qx 'Disallow: /' "$tmp/robots.txt" || { echo "robots.txt does not refuse crawlers" >&2; exit 1; }
if grep -qi 'cloudflareinsights\|beacon.min.js' "$tmp/index.html"; then echo "the Web Analytics beacon is injected on $url" >&2; exit 1; fi
rm -rf "$tmp"
echo "online: $url"
