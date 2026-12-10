#!/usr/bin/env bash
# Deploy the mentor-hint Worker (docs/how-to/mentor-hints-worker.md) to api.worldofnines.com, put its
# secrets, and check it answers as it should. Secrets never touch git or the terminal:
#   ~/.config/cloudflare/worldofnines.env   CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID
#   ~/.config/nines/hints-worker.env        HASH_SALT, STATS_TOKEN
#   ~/.config/anthropic/nines-hints.env     ANTHROPIC_API_KEY, the dedicated key (Mark makes it);
#                                           until it exists, ~/.config/anthropic/api.env
#
#   worker/hints/deploy.sh            deploy and put the secrets
#   worker/hints/deploy.sh --off      the kill switch only: CLAUDE_HINTS=off, live in seconds, no code uploaded
#   worker/hints/deploy.sh --on       and back on
# CLAUDE_HINTS is a Worker secret, so a full deploy keeps whatever it was set to.
set -euo pipefail
cd "$(dirname "$0")"

set -a
# shellcheck disable=SC1090
. "$HOME/.config/cloudflare/worldofnines.env"
# shellcheck disable=SC1090
. "$HOME/.config/nines/hints-worker.env"
set +a
export WRANGLER_SEND_METRICS=false

# Wrangler 4 needs Node 22.12 or newer; on an older Node (the agents' host has 20) the last Wrangler 3
wrangler_version=4.162.0
node -e 'const [a,b]=process.versions.node.split(".").map(Number); process.exit(a>22||(a===22&&b>=12)?0:1)' || wrangler_version=3.114.17
wrangler() { npx --yes "wrangler@$wrangler_version" "$@"; }

case "${1:-}" in
  --off|--on)
    state="${1#--}"
    # a secret: a new version with the deployed code and only this changed; nothing is rebuilt or uploaded
    printf %s "$state" | wrangler secret put CLAUDE_HINTS >/dev/null
    echo "CLAUDE_HINTS=$state"
    exit 0
    ;;
  "") ;;
  *) echo "usage: $0 [--off|--on]" >&2; exit 2 ;;
esac

key_file="$HOME/.config/anthropic/nines-hints.env"
if [ ! -f "$key_file" ]; then
  key_file="$HOME/.config/anthropic/api.env"
  echo "note: no dedicated nines-hints key yet; using $key_file behind the \$1-a-day cap" >&2
fi
ANTHROPIC_API_KEY="$(set -a; . "$key_file"; printf %s "${ANTHROPIC_API_KEY:-}")"
[ -n "$ANTHROPIC_API_KEY" ] || { echo "ANTHROPIC_API_KEY is not set in $key_file" >&2; exit 1; }

wrangler deploy
printf %s "$ANTHROPIC_API_KEY" | wrangler secret put ANTHROPIC_API_KEY >/dev/null
printf %s "$HASH_SALT" | wrangler secret put HASH_SALT >/dev/null
printf %s "$STATS_TOKEN" | wrangler secret put STATS_TOKEN >/dev/null
unset ANTHROPIC_API_KEY
# the kill switch: put once (on); later deploys leave it as it is (--off / --on)
secrets="$(wrangler secret list 2>/dev/null)" || { echo "wrangler secret list failed: CLAUDE_HINTS left as it is" >&2; exit 1; }
if ! grep -q '"CLAUDE_HINTS"' <<<"$secrets"; then printf on | wrangler secret put CLAUDE_HINTS >/dev/null; fi

# the checks: another origin is refused, the preview's preflight is answered, a malformed request is
# a 204 (the static hint), and the totals need the token
url=https://api.worldofnines.com/v1/hint
# every origin of ALLOWED_ORIGINS (wrangler.toml) gets its preflight answered
origins="$(sed -n 's/^ALLOWED_ORIGINS = "\(.*\)"$/\1/p' wrangler.toml | tr ',' ' ')"
[ -n "$origins" ] || { echo "no ALLOWED_ORIGINS in wrangler.toml" >&2; exit 1; }
for origin in $origins; do
  for i in 1 2 3 4 5 6 7 8 9 10 11 12; do
    code="$(curl -s -o /dev/null -w '%{http_code}' -X OPTIONS -H "Origin: $origin" "$url" || true)"
    [ "$code" = 204 ] && break
    sleep 10
  done
  [ "$code" = 204 ] || { echo "preflight from $origin: $code, not 204" >&2; exit 1; }
done
origin=https://nines-hints-preview.pages.dev
code="$(curl -s -o /dev/null -w '%{http_code}' -X POST -H 'Origin: https://example.com' -H 'Content-Type: application/json' -d '{}' "$url")"
[ "$code" = 403 ] || { echo "another origin: $code, not 403" >&2; exit 1; }
fallback="$(curl -s -D - -o /dev/null -X POST -H "Origin: $origin" -H 'Content-Type: application/json' -d '{}' "$url" | tr -d '\r' | awk -F': ' 'tolower($1)=="x-hint-fallback"{print $2}')"
[ "$fallback" = invalid ] || [ "$fallback" = off ] || { echo "a malformed request: fallback '$fallback', not invalid" >&2; exit 1; }
code="$(curl -s -o /dev/null -w '%{http_code}' "$url/stats")"
[ "$code" = 404 ] || { echo "stats without the token: $code, not 404" >&2; exit 1; }
echo "online: $url (totals: curl -H \"Authorization: Bearer \$STATS_TOKEN\" $url/stats)"
