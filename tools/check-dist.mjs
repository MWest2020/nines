// After `npm run build`: scan what actually ships (dist/) for ways to reach the network or run
// strings as code. Our own src/ is guarded by tests/guards.test.ts; this covers third-party code
// (Phaser) and the bundler's output. Run: node tools/check-dist.mjs  (CI does, after the build).
//
// A preview build (NINES_RELEASE, vite.config.ts) is checked the same way, with the flags it turned on:
//   node tools/check-dist.mjs test-results/preview-observatory --release=observatory
// and a preview with a password on the barrier (NINES_PREVIEW_PASSWORD, docs/how-to/preview.md) with
// --preview-gate as well. Without it, a build that carries the password screen fails. A preview build with the world
// map opens a fight from the address (?battle=, src/game/battlelink.ts): --battle-links; without it, a build that
// carries that fails.

import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

const ROOT = join(import.meta.dirname, '..');
const args = process.argv.slice(2);
// --unlock-key=<public key>: a preview that checks web codes against a test key (NINES_UNLOCK_TEST_KEY, the
// issuer's test-mode key; docs/how-to/preview.md) instead of UNLOCK_PUBLIC_KEY
const unlockKey = args.find((a) => a.startsWith('--unlock-key='))?.slice('--unlock-key='.length) ?? '';
const DIST = resolve(ROOT, args.find((a) => !a.startsWith('--')) ?? 'dist');
const turnedOn = (args.find((a) => a.startsWith('--release='))?.slice('--release='.length) ?? '').split(',').filter((x) => x !== '');

// ---- release flags (src/core/flags.ts): a build with a flag off ships no trace of what the flag
// guards. Per flag: names that may not appear in any file or file name, files (by content) that may
// not ship, and the outbound links that may ship while it is on (each opened only by the player's tap,
// AGENTS.md rule 3's scoped exception).
const FLAGS = JSON.parse(readFileSync(join(ROOT, 'src', 'core', 'flags.json'), 'utf8'));
for (const f of turnedOn) if (!Object.hasOwn(FLAGS, f)) throw new Error(`--release: "${f}" is not a release flag of src/core/flags.json`);
// Bazibo's public key as src/core/unlock.ts has it (release flag baziboCode, below)
const BAZIBO_KEY = /export const BAZIBO_PUBLIC_KEY = '([A-Za-z0-9_-]{43})'/.exec(readFileSync(join(ROOT, 'src', 'core', 'unlock.ts'), 'utf8'))?.[1];
if (!BAZIBO_KEY) throw new Error('src/core/unlock.ts: BAZIBO_PUBLIC_KEY not found');
const RELEASE_ONLY = {
  // the observatory (docs/plans/grafana-observatory.md): Grafana Labs' marks, and the logo file
  // loki also inside an identifier (LOKI_ADDR, loki_url): a letter on neither side, an underscore allowed
  observatory: { names: /grafana|(?<![a-z])loki(?![a-z])/i, files: 'assets/brand/grafana', links: ['https://grafana.com/', 'https://grafana.com/story-of-grafana/'] },
  // the status tower (REVIEW-betterstack.md): Better Stack's name, and the tower's sheet with the plate
  statustower: { names: /better[\s_-]*stack/i, files: 'assets/tiles/statustower.png', links: [] },
  // the mentor hint (docs/plans/claude-hints.md): the API provider's and the model's names (the notice and
  // the privacy section name Anthropic), the device setting's key, the Worker's address; no files
  mentorHints: { names: /anthropic|claude|nines\.hints\.|nines-mh\b/i, files: 'src/game/hints/mentor.css', links: [] }, // the styles ship minified: the names are the check
  // the new-game intro (src/core/flags.ts newGameIntro): Tilde's board (its module and styles), the home's
  // maps and their sheet, Loopback Lane (the street, the neighbours' houses, the neighbours and the village's
  // way onto it); the save's own fields (intro, profile) ship in every build, they are the format
  newGameIntro: { names: /nines-intro|Tilde BBS|home-upstairs|home-downstairs|home-(mom|wife|husband)\b|loopback[ -]lane|Loopbacklaan|lane-(harm|rik|hennie|kai)\b|Hennie/i, files: 'assets/tiles/home.png', links: [] },
  // the certificate quest (src/core/flags.ts certQuest): the quest folder, its rack's terminal, the village
  // website's name, and the two commands (src/sim/shell/tls.ts: certbot and its files; the simulated CA);
  // openssl alone is no mark, the arcade and nginx -V name it in every build
  certQuest: { names: /expired-cert|rack-web-02|juniorvillage|certbot|letsencrypt|Example ACME CA/i, files: 'src/sim/shell/tls.ts', links: [] },
  // the world map (docs/explanation/world-map.md): Uplink Road, its people and the village's Ops Leader; the
  // engine's command round, kind leader and the turn layer are generic and ship in every build
  // M2: Medior City's Delivery Leader and her badge, the road worker at the village's east road, the branch towns
  // Petra suggests, the cafés' coffee counters
  // The battle scene (DESIGN.md, The battle scene): its module and styles (their nbs- class names and the
  // StageBattle chunk), its figures (assets/sprites/battle) and the jingles' setting
  worldMap: { names: /uplink[ -]road|Uplinkweg|Hanneke|\b(Tijs|Saar|Marloes|Dirk|Wout|Nienke|Mirthe|Stijn|Bregje)\b|uplink-(wout|nienke)\b|village-mirthe|medior-(stijn|bregje)\b|Dorpsoperator|Village Operator|village-operator|Releasekapitein|Release Captain|release-captain|medior-leader|uplink-(leader|tijs|saar)\b|Pixelplein|Wolkenrand|Deployhaven|Knooppunt|coffee-counter|\bStageBattle|\bnbs-|nines\.battle\.sound|ui\.battle\.stage\./i, files: ['content/maps/uplink-road.json', 'assets/sprites/battle'], links: [] },
  // counting a web code once per browser (issue #50): the issuer's host, the device's storage keys
  codeActivation: { names: /api\.westerweel\.work|westerweel\.work\/nines|nines\.device|nines\.activation|activation_note|code_limit|web_buy_counted/i, files: 'src/game/unlock-activate.ts', links: [] },
  // the website's buy button (issue #82): Stripe's Payment Link host and the button's class; the link itself
  // (tools/webshop/links.json) is the one outbound link it may ship, opened by the player's tap
  webShop: { names: /buy\.stripe\.com|pg-shop|web_shop_|web_buy_shop|\bStripe\b/, files: 'tools/webshop/links.json', links: Object.values(JSON.parse(readFileSync(join(ROOT, 'tools', 'webshop', 'links.json'), 'utf8'))).filter((l) => l !== '') },
  // a Bazibo code as the supporter unlock (src/core/flags.ts baziboCode): Bazibo's public key (the capability
  // itself: without it no BZB1 code can verify), the gate screen's line and its texts (content/locales/release/
  // baziboCode) and the privacy page's section; the BZB1 prefix, Bazibo's domain string and the "not a code" key's
  // name are parsing in every build, harmless without the key and the texts
  baziboCode: { names: new RegExp(`${BAZIBO_KEY.replace(/-/g, '\\-')}|bazibo_note|\\bpg-bazibo\\b|NINES1\\. o[rf] BZB1\\.|starts with BZB1|begint met BZB1|Already have a code for the supporter|Heb je al een code voor de supporter|Update Android System WebView|Werk Android System WebView|iPad to iOS 17|iPad bij naar iOS 17|A code you already have opens|Een code die je al hebt opent`), files: [], links: [] },
  // the saved games (src/core/flags.ts saveSlots): the slots' storage keys, the screen's module and styles (their
  // nsv- class names) and its texts; nines.save, its backups and Transfer progress ship in every build
  // the grouped menu (src/core/flags.ts menuGroups): its texts' keys; the menu's code ships in every build
  menuGroups: { names: /ui\.menu_groups\./, files: [], links: [] },
  saveSlots: { names: /nines\.saves\.|SavesOverlay|\bnsv-|ui\.saves\.|Opgeslagen spellen|Saved games/, files: 'src/game/ui/saves.css', links: [] },
};
// The network features' requests (AGENTS.md rule 3's scoped exceptions): per flag that is on, exactly one
// fetch call in all of dist/, in the chunk that carries its endpoint, which appears there once; the CSP in
// index.html allows exactly those URLs, in this order (vite.config.ts). With a flag off its URL is refused
// like any other.
const NETWORK = [
  { flag: 'mentorHints', endpoint: 'https://api.worldofnines.com/v1/hint' },
  { flag: 'codeActivation', endpoint: 'https://api.westerweel.work/nines/activate' },
];
const isOn = (flag) => FLAGS[flag] === true || turnedOn.includes(flag);
const NETWORK_ON = NETWORK.filter((n) => isOn(n.flag));
const CSP_CONNECT = `connect-src 'self'${NETWORK_ON.map((n) => ` ${n.endpoint}`).join('')};`;

// the password screen of a preview put online (src/game/previewgate.ts): only in a build made with
// NINES_PREVIEW_PASSWORD, which the bundler gives the screen's own chunk; every other build has none of it
const previewGate = args.includes('--preview-gate');
const GATE_MARKS = /PreviewGateOverlay|nines-pvg|Nog even geduld/;
// a fight straight from the address (?battle=hanneke; src/game/battlelink.ts): only in a preview build with the
// world map (NINES_PREVIEW and worldMap, vite.config.ts), which the deploy script checks with --battle-links; the
// website and the apps never carry it
const battleLinks = args.includes('--battle-links');
const LINK_MARKS = /ninesBattleLink/;
const LINK_FILE = /battlelink/i;

// Strings Phaser carries that are not requests: its console banner (we turn it off) and two
// XML namespace identifiers.
const ALLOWED_URLS = new Set(['https://phaser.io', 'https://phaser.io/', 'http://www.w3.org/2000/svg', 'http://www.w3.org/1999/xhtml']);
// The simulated package mirrors apt and apk print (content/packages.yaml): the .invalid top-level
// domain can never resolve (RFC 2606), so these are text, never a request. The same for .test, the
// other reserved name (the certificate quest's village website, juniorvillage.example.test), and for
// nginx's redirect to https with variables in place of a host (https://$host$request_uri).
const DISPLAY_ONLY = /^(https?:\/\/[a-z0-9.-]+\.(invalid|test)(\/[A-Za-z0-9./-]*)?|https:\/\/\$host\$request_uri)$/;

// Phaser's global-object fallback, inside try/catch; the CSP (no 'unsafe-eval') blocks it.
const ALLOWED_SNIPPETS = ['new Function("return this")'];

// xterm.js's default handler for OSC 8 hyperlinks: it asks confirm() and then opens a window.
// It cannot run here: the overlay passes its own linkHandler (activation does nothing), and no
// escape sequence can reach xterm (content has no control characters, player text is stripped).
// Matched by shape, because the minifier renames the variables.
const ALLOWED_PATTERNS = [/confirm\(`Do you want to navigate to \$\{\w+\}\?[^`]*`\)\)\{let \w+=window\.open\(\);/g];

// The service worker (src/offline/sw.js) answers from its cache and asks its own origin for a
// file it does not have, after returning early for every request to another origin. That one
// call is allowed in sw.js only, exactly once, and only with the origin check in place;
// tests/guards.test.ts checks the source the same way.
const SW = { file: 'sw.js', call: 'return await fetch(request);', guard: "new URL(request.url).origin !== self.location.origin) return;" };

// Static documents beside the game: the privacy page (site/privacy.html) and the licences page
// (tools/vite-plugin-licenses.ts). They quote URLs as text and links (licence texts, a contact
// address), which are not requests: such a page loads nothing, because it has no scripts, no
// subresources and a CSP of default-src 'none'. That is what is checked for them instead.
const STATIC_DOCS = new Set(['privacy.html', 'licenses.html']);
const DOC_REFUSES = [/<script/i, /\bsrc(set)?\s*=/i, /<link/i, /@import/i, /url\(/i, /<iframe/i, /<form/i, /<object/i, /<embed/i, /<meta[^>]+refresh/i];

// tools/content/load.ts (DIST_REFUSES) checks locale strings against the same patterns.
const BANNED = [/\bfetch\s*\(/, /\bWebSocket\b/, /\bEventSource\b/, /\bsendBeacon\b/, /\bRTCPeerConnection\b/, /window\.open\s*\(/, /\beval\s*\(/, /\bFunction\s*\(/];

const walk = (dir) => readdirSync(dir).flatMap((n) => (statSync(join(dir, n)).isDirectory() ? walk(join(dir, n)) : [join(dir, n)]));

const RELEASE_LINKS = new Set(Object.entries(RELEASE_ONLY).flatMap(([flag, r]) => (isOn(flag) ? r.links : [])));

const problems = [];
if (!existsSync(DIST)) {
  console.error(`dist/ check failed: ${relative(ROOT, DIST) || DIST} does not exist: run npm run build first`);
  process.exit(1);
}
// every file, of any kind, for the names and files of release flags that are off
const sha = (b) => createHash('sha256').update(b).digest('hex');
for (const [flag, r] of Object.entries(RELEASE_ONLY)) {
  if (isOn(flag)) continue;
  // one path or several, each a file or a directory
  const files = [r.files].flat().flatMap((p) => {
    const dir = join(ROOT, p);
    return existsSync(dir) ? (statSync(dir).isDirectory() ? walk(dir) : [dir]).map((f) => readFileSync(f)) : [];
  });
  const banned = new Set(files.map(sha));
  // the same files inlined as base64 (a data: URL) would slip past the hash
  const inlined = files.map((b) => b.toString('base64').slice(0, 64));
  for (const file of walk(DIST)) {
    const name = relative(DIST, file);
    const bytes = readFileSync(file);
    if (r.names.test(name)) problems.push(`${name}: the file name has a name only the release flag ${flag} may ship (it is off)`);
    if (banned.has(sha(bytes))) problems.push(`${name}: a file of ${[r.files].flat().join(', ')} ships, but the release flag ${flag} is off`);
    // every text file, also one without an extension (_headers, _redirects); images are compared by hash
    if (/\.(png|webp|jpe?g|gif|ico|woff2?|ttf|otf|ogg|mp3|wav)$/i.test(name)) continue;
    const text = bytes.toString('latin1');
    const said = r.names.exec(text);
    if (said) problems.push(`${name}: says ${said[0]}, which only the release flag ${flag} may ship (it is off)`);
    if (inlined.some((b) => text.includes(b))) problems.push(`${name}: inlines a file of ${[r.files].flat().join(', ')}, but the release flag ${flag} is off`);
  }
}
// the preview's password screen: present with --preview-gate, absent without it
{
  let found = false;
  for (const file of walk(DIST)) {
    const name = relative(DIST, file);
    const hit = GATE_MARKS.test(name) || (!/\.(png|webp|jpe?g|gif|ico|woff2?|ttf|otf|ogg|mp3|wav)$/i.test(name) && GATE_MARKS.test(readFileSync(file, 'latin1')));
    if (!hit) continue;
    found = true;
    if (!previewGate) problems.push(`${name}: carries the preview's password screen (NINES_PREVIEW_PASSWORD), which only a preview put online may ship (--preview-gate)`);
  }
  if (previewGate && !found) problems.push("--preview-gate: the build has no password screen; was it built with NINES_PREVIEW_PASSWORD?");
}
// the fight from the address: present with --battle-links, absent without it
{
  let found = false;
  for (const file of walk(DIST)) {
    const name = relative(DIST, file);
    const hit = LINK_FILE.test(name) || (!/\.(png|webp|jpe?g|gif|ico|woff2?|ttf|otf|ogg|mp3|wav)$/i.test(name) && LINK_MARKS.test(readFileSync(file, 'latin1')));
    if (!hit) continue;
    found = true;
    if (!battleLinks) problems.push(`${name}: carries the fight from the address (?battle=), which only a preview build with the world map may ship (--battle-links)`);
  }
  if (battleLinks && !found) problems.push('--battle-links: the build has no fight from the address; was it a preview build (NINES_PREVIEW) with worldMap?');
}
// the marks are never in the game's name, page title, metadata or manifest, flag on or off (Grafana
// Labs' trademark policy; the observatory plan, section 5, rule 4)
// (codeActivation, webShop and baziboCode name no brand: the CSP in the head names the issuer's endpoint by design)
const ALL_NAMES = new RegExp(Object.entries(RELEASE_ONLY).filter(([f]) => !['codeActivation', 'webShop', 'baziboCode'].includes(f)).map(([, r]) => r.names.source).join('|'), 'i');
for (const file of walk(DIST)) {
  const name = relative(DIST, file);
  const text = readFileSync(file, 'utf8');
  const parts = name.endsWith('.html') ? [/<head>[\s\S]*?<\/head>/i.exec(text)?.[0] ?? ''] : /\.webmanifest$|^manifest\.json$|^version\.json$/.test(name) ? [text] : [];
  for (const part of parts) if (ALL_NAMES.test(part)) problems.push(`${name}: ${ALL_NAMES.exec(part)[0]} in the game's name, title, metadata or manifest`);
}
let allowedHits = 0;
const fetches = Object.fromEntries(NETWORK_ON.map((n) => [n.flag, 0]));
const files = walk(DIST).filter((f) => /\.(js|html|css|json)$/.test(f));
if (files.length === 0) problems.push('dist/ is empty: run npm run build first');
for (const file of files) {
  let text = readFileSync(file, 'utf8');
  for (const s of ALLOWED_SNIPPETS) text = text.split(s).join('');
  for (const re of ALLOWED_PATTERNS) {
    allowedHits += (text.match(re) ?? []).length;
    text = text.replace(re, '');
  }
  const name = relative(DIST, file);
  if (name === SW.file) {
    const calls = text.split(SW.call).length - 1;
    const guardAt = text.indexOf(SW.guard);
    if (calls !== 1 || guardAt < 0 || guardAt > text.indexOf(SW.call)) problems.push(`${name}: expected one same-origin fetch after the origin check, found ${calls}`);
    text = text.split(SW.call).join('');
  }
  if (STATIC_DOCS.has(name)) {
    if (!text.includes(`content="default-src 'none';`)) problems.push(`${name}: no CSP of default-src 'none'`);
    for (const re of DOC_REFUSES) if (re.test(text)) problems.push(`${name}: ${re} (a static document loads nothing)`);
    for (const re of BANNED) if (re.test(text)) problems.push(`${name}: ${re}`);
    continue;
  }
  if (NETWORK_ON.length > 0 && name === 'index.html') {
    if (!text.includes(CSP_CONNECT)) problems.push(`${name}: the CSP does not allow exactly ${CSP_CONNECT}`);
    for (const n of NETWORK_ON) text = text.split(n.endpoint).join('');
  } else {
    for (const n of NETWORK_ON) {
      const urls = text.split(n.endpoint).length - 1;
      if (urls === 0) continue;
      const calls = (text.match(/\bfetch\s*\(/g) ?? []).length;
      if (calls !== 1 || urls !== 1) problems.push(`${name}: expected ${n.flag}'s one fetch and its one endpoint together, found ${calls} fetch and ${urls} endpoint`);
      fetches[n.flag] += calls;
      text = text.replace(/\bfetch\s*\(/, '').split(n.endpoint).join('');
    }
  }
  for (const m of text.matchAll(/https?:\/\/[A-Za-z0-9.\-_~:/?#@!$&'()*+,;=%]*/g)) {
    const url = m[0].replace(/[)'",;]+$/, '');
    if (!ALLOWED_URLS.has(url) && !DISPLAY_ONLY.test(url) && !RELEASE_LINKS.has(url)) problems.push(`${name}: URL ${url}`);
  }
  for (const re of BANNED) if (re.test(text)) problems.push(`${name}: ${re}`);
}

// each network feature: exactly one request in the whole build, with its flag on
for (const n of NETWORK_ON) if (files.length > 0 && fetches[n.flag] !== 1) problems.push(`${n.flag}: expected exactly one fetch to ${n.endpoint}, found ${fetches[n.flag]}`);
// exactly one copy of the allowed xterm handler: a second one (a new addon, say) is reviewed
if (files.length > 0 && allowedHits !== 1) problems.push(`expected xterm's OSC 8 handler exactly once, found ${allowedHits}`);
// the documents the menu opens must ship
for (const doc of STATIC_DOCS) if (files.length > 0 && !files.some((f) => relative(DIST, f) === doc)) problems.push(`${doc} is missing from dist/`);
// the offline promise needs the service worker
if (files.length > 0 && !files.some((f) => relative(DIST, f) === SW.file)) problems.push(`${SW.file} is missing: the game would not run offline`);

// the supporter gate (src/core/unlock.ts): a production dist/ checks codes against the issuer's
// public key; a test build with its own key (NINES_UNLOCK_TEST_KEY) does not ship it and fails here
const KEY = /export const UNLOCK_PUBLIC_KEY = '([A-Za-z0-9_-]{43})'/.exec(readFileSync(join(import.meta.dirname, '..', 'src', 'core', 'unlock.ts'), 'utf8'))?.[1];
if (!KEY) problems.push('src/core/unlock.ts: UNLOCK_PUBLIC_KEY not found');
else if (unlockKey !== '') {
  // a preview with the issuer's test key: it checks codes against that key, and never against the real one
  if (!/^[A-Za-z0-9_-]{43}$/.test(unlockKey) || unlockKey === KEY) problems.push('--unlock-key: a raw Ed25519 public key in base64url, not UNLOCK_PUBLIC_KEY');
  else if (!DIST.startsWith(join(ROOT, 'test-results'))) problems.push('--unlock-key: only for a build under test-results/, never dist/');
  else if (files.length > 0 && !files.some((f) => f.endsWith('.js') && readFileSync(f, 'utf8').includes(unlockKey))) problems.push('--unlock-key: the build does not check codes against that key');
} else if (files.length > 0 && !files.some((f) => f.endsWith('.js') && readFileSync(f, 'utf8').includes(KEY))) problems.push("dist/ does not check unlock codes against UNLOCK_PUBLIC_KEY: is this a test build (NINES_UNLOCK_TEST_KEY)?");

// a Bazibo code (release flag baziboCode, src/core/unlock.ts): a build with the flag checks BZB1 codes against
// Bazibo's public key, or a test build's own key (--bazibo-key=, NINES_BAZIBO_TEST_KEY, under test-results/ only);
// a build without it carries neither (RELEASE_ONLY above refuses the real key's name)
const baziboKey = args.find((a) => a.startsWith('--bazibo-key='))?.slice('--bazibo-key='.length) ?? '';
const shipsText = (needle) => files.some((f) => f.endsWith('.js') && readFileSync(f, 'utf8').includes(needle));
if (baziboKey !== '') {
  if (!isOn('baziboCode')) problems.push('--bazibo-key: the build has no baziboCode');
  else if (!/^[A-Za-z0-9_-]{43}$/.test(baziboKey) || baziboKey === BAZIBO_KEY) problems.push('--bazibo-key: a raw Ed25519 public key in base64url, not BAZIBO_PUBLIC_KEY');
  else if (!DIST.startsWith(join(ROOT, 'test-results'))) problems.push('--bazibo-key: only for a build under test-results/, never dist/');
  else if (files.length > 0 && !shipsText(baziboKey)) problems.push('--bazibo-key: the build does not check Bazibo codes against that key');
} else if (isOn('baziboCode') && files.length > 0 && !shipsText(BAZIBO_KEY)) problems.push('baziboCode: the build does not check Bazibo codes against BAZIBO_PUBLIC_KEY: is this a test build (NINES_BAZIBO_TEST_KEY)?');

if (problems.length > 0) {
  console.error(`dist/ check failed:\n  ${problems.join('\n  ')}`);
  process.exit(1);
}
console.log(`dist/ check passed: ${files.length} files, no network APIs, no remote URLs outside the allowlist.`);
