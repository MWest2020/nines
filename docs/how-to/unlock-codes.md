# Mint, check and revoke a NINES1 code by hand

A NINES1 code opens everything after Junior Village (format: `src/core/unlock.ts`). The game
checks it offline against `UNLOCK_PUBLIC_KEY`, the public half of Nines' production key. A code
signed with any other key is refused as "not one of ours".

The operator makes a code by hand with `nines-mint` on agent-lxc (`~/.local/bin/nines-mint`, not
in a repository). It asks the issuer's tailnet-only admin pod (`netnl-admin`, MWest2020/homelab
`cluster-config/infra/netnl/admin.yaml`) to sign one. The script holds no key itself.

## Which key signs

- **nines-mint (the admin pod): the production key**, the one worldofnines.com and the apps check.
  The pod gets it from its own Secret `netnl-nines-live` (homelab netnl README, "nines-mint signs
  with the production key").
- **The issuer's facade (the Stripe webhook, `/nines/activate`): still the issuer's test key**
  until go-live (the preview phase, [preview](preview.md)). A Stripe test payment therefore never
  yields a code that opens the live game.

Until 30 Dec 2026 the admin pod also signed with the test key, so production refused every
code nines-mint made. Since then nines-mint checks every code it gets against the production
public key (`~/.config/nines-unlock/ed25519.pub`, the same value as `UNLOCK_PUBLIC_KEY`). It
refuses, and prints nothing, when a code does not verify:

```text
error: code <code_id> does not verify with the production key (...); not printed.
```

That message means the admin pod signs with another key again. The homelab README says how to
put the right one back.

## Mint

```sh
nines-mint <ref>        # prints: code_id <20 hex>, then the NINES1. code
```

`<ref>` (`[a-z0-9][a-z0-9._-]{0,63}`, never a name or an address) makes the mint idempotent: the
same ref gives the same code. Never paste a code into a log, an issue or a chat; it is a €1
unlock for anyone who has it. The link for a player is
`https://worldofnines.com/play/#unlock=<code>`.

## Check it the way production does

Offline, with the game's own `verifyCode` and `UNLOCK_PUBLIC_KEY`, without storing or printing
the code (run it in a checkout after `npm ci`; the scratch files go outside the checkout):

```sh
mkdir -p /tmp/nines-verify && cat > /tmp/nines-verify/entry.ts <<EOF
import { verifyCode, UNLOCK_PUBLIC_KEY } from '$PWD/src/core/unlock';
import { readFileSync } from 'node:fs';
const code = readFileSync(0, 'utf8').split('\n').find((l) => l.startsWith('NINES1.')) ?? '';
const r = await verifyCode(code, { publicKey: UNLOCK_PUBLIC_KEY, subtle: globalThis.crypto.subtle, revoked: [] });
console.log(r.ok ? 'VERIFIED id ' + r.id + ' day ' + r.day : 'REFUSED ' + r.reason);
EOF
node_modules/.bin/esbuild /tmp/nines-verify/entry.ts --bundle --platform=node --format=esm \
  --define:__NINES_UNLOCK_KEY__='""' --define:__NINES_BAZIBO_KEY__='""' \
  --outfile=/tmp/nines-verify/verify.mjs --log-level=warning
nines-mint <ref> | node /tmp/nines-verify/verify.mjs   # VERIFIED id <code_id> day <issued day>
```

To check in the browser instead, open `https://worldofnines.com/play/#unlock=<code>` in a
throwaway profile. On agent-lxc, cap the browser's memory:
`systemd-run --user --scope -p MemoryMax=1500M -p MemorySwapMax=0 ...`.

Checked like this on 30 Dec 2026: ref `nines-mint-fix-20261230` gave a code that verifies with
the production key and is refused with the issuer's test key. It was then revoked (below).

## Revoke

```sh
nines-mint --revoke <code_id>
```

This marks the code revoked in the issuer's database. The issuer refuses it from then on, and so
does the game once `codeActivation` is on (`src/core/flags.json`; it is off in production now).
To close a code in the game itself right away, for a refund or a leaked code, also add its id to
`REVOKED` in `src/core/unlock.ts` and release. `nines-mint --forget <code_id>` clears a code's
counted devices.
