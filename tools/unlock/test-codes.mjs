// Throwaway keys and codes for the supporter gate's test build (tests/e2e/paygate_smoke.py). The
// issuer's real key lives outside the repo (~/.config/nines-unlock, FORMAT.md beside it); this
// script never reads it. Each run makes a fresh key that exists only for that test run.
//
//   node tools/unlock/test-codes.mjs keypair                 -> {"publicKey": "<b64url>", "seed": "<b64>"}
//   node tools/unlock/test-codes.mjs sign <seed> [context] [prefix]   -> NINES1.<payload>.<sig>
//
// The code format is src/core/unlock.ts's (context "nines-unlock-v1" unless another is given, to
// make a code for the wrong domain; prefix "NINES1." unless "BZB1." is given, for a Bazibo-shaped code,
// release flag baziboCode).

import { createPrivateKey, generateKeyPairSync, randomBytes, sign } from 'node:crypto';

const PKCS8_ED25519 = Buffer.from('302e020100300506032b657004220420', 'hex');

const [cmd, seedArg, context = 'nines-unlock-v1', prefix = 'NINES1.'] = process.argv.slice(2);
if (!['NINES1.', 'BZB1.'].includes(prefix)) {
  console.error('prefix: NINES1. or BZB1.');
  process.exit(2);
}

if (cmd === 'keypair') {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const seed = privateKey.export({ format: 'der', type: 'pkcs8' }).subarray(-32);
  const pub = Buffer.from(publicKey.export({ format: 'jwk' }).x, 'base64url');
  process.stdout.write(`${JSON.stringify({ publicKey: pub.toString('base64url'), seed: seed.toString('base64') })}\n`);
} else if (cmd === 'sign' && seedArg) {
  const key = createPrivateKey({ key: Buffer.concat([PKCS8_ED25519, Buffer.from(seedArg, 'base64')]), format: 'der', type: 'pkcs8' });
  const payload = Buffer.alloc(16);
  payload[0] = 1;
  payload[1] = 1;
  payload.writeUInt32BE(Math.floor(Date.now() / 86400000), 2);
  randomBytes(10).copy(payload, 6);
  const sig = sign(null, Buffer.concat([Buffer.from(context, 'utf8'), payload]), key);
  process.stdout.write(`${prefix}${payload.toString('base64url')}.${sig.toString('base64url')}\n`);
} else {
  console.error('usage: test-codes.mjs keypair | sign <seed> [context] [prefix]');
  process.exit(2);
}
