# The mentor-hint Worker

Mark's go of 10 Dec 2026 (issue #114, docs/plans/claude-hints.md): a paid hint's text may come from a
small Claude model, through a Cloudflare Worker that holds the quest text itself. This page is how to
run that Worker. Until Anthropic agrees to be named, the game calls it a **mentor hint** and shows no
Claude or Anthropic name, logo or badge; the opt-in notice and the privacy page say factually that the
terminal lines go to Anthropic, the API provider.

| What | Where |
| ---- | ----- |
| Endpoint | `POST https://api.worldofnines.com/v1/hint` (a custom domain on the `worldofnines.com` zone; no `*.workers.dev` address) |
| Code | `worker/hints/` (its own `package.json`: `@anthropic-ai/sdk` 1.14.0), the stripper `src/core/redact.ts` |
| Tests | `tests/hints/` (Vitest, the API mocked), run with `npm test` |
| Eval | `tools/hints/eval.mjs`, by hand only (it calls the real API) |
| Who may ask | `ALLOWED_ORIGINS` in `wrangler.toml`: the previews `https://nines-hints-preview.pages.dev`, `https://nines-observatory-preview.pages.dev`, `https://nines-statustower-preview.pages.dev` and its branch build `https://cli.nines-statustower-preview.pages.dev` only (the last three since 10 Dec 2026, Mark: "Can we enable it in the preview for grafana, better stack?"), until Mark says production |

## What it does

1. Only the allowed origins get an answer (403 for any other, no CORS headers).
2. `CLAUDE_HINTS` (a Worker secret) is the kill switch: anything but `on`, or no value, answers 204 at once.
3. The body is checked: `{quest, lang, level, hint, lines, id}` and nothing else; at most 8 KB, 40 lines
   of 200 characters; the quest and its hint key must be in the hint pack. The lines go through the
   secret stripper again, and angle brackets become look-alikes, so no line can close the terminal block.
4. The caps, in one Durable Object (SQLite): a player 10 an hour and 30 a day, a network 60 an hour and
   300 a day (an IPv4 address, or an IPv6 /64), and **$1 a day** for everything together. Each call
   reserves $0.002 (above the worst case) before it runs; it is settled at its real cost when the API
   reports one, and keeps the reservation when it does not (a timeout may still be billed), so the
   ceiling holds. A call across midnight settles on the day it was reserved on.
5. Claude Haiku 5.5, `max_tokens` 200, thinking off, a 5 s timeout, no retries. The mentor's rules and
   the quest are two cached system blocks; the terminal is the user turn, marked as untrusted data.
6. The answer check: at most 3 sentences and 400 characters; no command line, config line, code, URL,
   domain or e-mail address; no line of the quest's reference solution (`forbid` in the hint pack); no
   Claude or Anthropic, however spelled (look-alike letters, invisible characters); at level 1 a question.

Every failure (kill switch, malformed request, a cap, an API error or timeout, a failed check) is a
**204** with `X-Hint-Fallback: off`, `invalid`, `cap` or `unavailable` (the exact reason goes only into
the day's totals); the game then shows its static hint. Only a checked hint is a
200 `{"hint": "..."}`.

**Stored:** counters only. A player's random id and the IP address are kept only as SHA-256 hashes
(the IP with a secret salt and the UTC day, so it changes daily). A row expires when its hour or its
UTC day ends, and an hourly alarm deletes expired rows (so a row lives at most about 25 hours), also while nobody asks; the
day's totals (hints, fallbacks by reason, tokens, cost) go after 14 days. SQLite-backed Durable Objects
keep Cloudflare's point-in-time recovery for up to 30 days, so a deleted counter can exist that long in
Cloudflare's backups; it is a hash and a number. Workers logs and
traces are off (`[observability] enabled = false`); no request body or answer is logged anywhere.

## Deploy or update

```sh
worker/hints/deploy.sh
```

It reads the Cloudflare token from `~/.config/cloudflare/worldofnines.env`, `HASH_SALT` and
`STATS_TOKEN` from `~/.config/nines/hints-worker.env`, and the API key from
`~/.config/anthropic/nines-hints.env` (the dedicated `nines-hints` key, once Mark has made it) or, until
then, `~/.config/anthropic/api.env`. It deploys, puts the three secrets with `wrangler secret put` (from
stdin, never printed) and checks the live endpoint: another origin is refused, the preview's preflight
is answered, a malformed request is a 204, the totals need the token.

After a quest's text changes, write the hint pack and commit it with the change (a test fails until
you do), then deploy:

```sh
node tools/hints/write-pack.mjs
```

## Turn it off (no CI, live in seconds)

```sh
worker/hints/deploy.sh --off     # every hint is the static one
worker/hints/deploy.sh --on      # back on
```

`CLAUDE_HINTS` is a secret, so `--off` uploads no code and a later full deploy leaves it as it is.
Disabling the API key in the Claude Console does the same as `--off` from the other side.

**What the caps do not stop:** a player id is made by the client, and the endpoint is public, so a
script with many ids and many networks can use up the day's $1. The money is safe (the cap holds), but
for the rest of that UTC day every player gets the static hints. If that happens: `--off`, and a
Cloudflare rate-limiting rule or Turnstile at opt-in before turning it on again.

## The day's totals

```sh
set -a; . ~/.config/nines/hints-worker.env; set +a
curl -s -H "Authorization: Bearer $STATS_TOKEN" https://api.worldofnines.com/v1/hint/stats
```

Per UTC day: `hints`, `fallback:<reason>`, `tok:input`, `tok:cache_write`, `tok:cache_read`,
`tok:output` and `usd` in millionths of a dollar.

## The eval

```sh
set -a; . ~/.config/anthropic/api.env; set +a
node tools/hints/eval.mjs
```

Five quests (service-down, disk-full, its-always-dns, oom-killed, crashloop-config) played into a stuck
state in the simulator, asked at levels 1, 2 and 3, once in Dutch and three times with an injection
line typed into the terminal: 35 calls, under a cent. It runs the Worker's own prompt, model call and
answer check (not the deployed Worker, whose caps would stop it), and fails when a hint gives away a
line of the quest's reference solution (`tests/quests/solutions.ts`).

## Take it offline

```sh
set -a; . ~/.config/cloudflare/worldofnines.env; set +a
cd worker/hints && npx --yes wrangler@3.114.17 delete
```
