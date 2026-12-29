import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve, sep } from 'node:path';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';
import { ninesContent } from './tools/vite-plugin-content';
import { thirdPartyLicenses } from './tools/vite-plugin-licenses';
import { sitePages } from './tools/vite-plugin-site';
import { serviceWorker } from './tools/vite-plugin-sw';
import { baziboCodeOn, battleLinksOn, certQuestOn, codeActivationOn, mentorHintsOn, newGameIntroOn, parsePreviewEnv, parsePreviewPassword, parseReleaseEnv, releaseFlags, saveSlotsOn, menuGroupsOn, statustowerOn, webShopLink, webShopOn, worldMapOn } from './src/core/flags';
import { checkBarrier, readMaps } from './tools/preview/barrier';

// The supporter gate's test-build overrides (src/core/paywall.ts, src/core/unlock.ts). Production
// builds set none of these: the gate and its notice follow src/core/paywall.json, and codes are
// checked against the issuer's public key. A test build (tests/e2e/paygate_smoke.py) may force the
// gate on and bring its own throwaway key; a key without a forced gate is refused, so no ordinary
// build can carry one.
const flag = (name: string): string => {
  const v = process.env[name] ?? '';
  if (!['', 'on', 'off'].includes(v)) throw new Error(`${name} must be on, off or unset, not ${JSON.stringify(v)}`);
  return v;
};
const paygate = flag('NINES_PAYGATE');
const announce = flag('NINES_PAYGATE_ANNOUNCE');
const testKey = process.env['NINES_UNLOCK_TEST_KEY'] ?? '';
if (testKey !== '' && (paygate === '' || !/^[A-Za-z0-9_-]{43}$/.test(testKey))) {
  throw new Error('NINES_UNLOCK_TEST_KEY is for a test build only: set NINES_PAYGATE too, and give a raw Ed25519 public key in base64url');
}
// the same for a Bazibo code (release flag baziboCode): a test build may check BZB1 codes against a throwaway key
const baziboTestKey = process.env['NINES_BAZIBO_TEST_KEY'] ?? '';
if (baziboTestKey !== '' && (paygate === '' || !/^[A-Za-z0-9_-]{43}$/.test(baziboTestKey))) {
  throw new Error('NINES_BAZIBO_TEST_KEY is for a test build only: set NINES_PAYGATE too, and give a raw Ed25519 public key in base64url');
}

// The hidden test route (src/core/tester.ts, docs/how-to/test-route.md; Mark's issue #68): it jumps
// past every gate, the supporter gate too, so it is in test builds only. A dev server (npm run dev,
// and vitest) has it unless NINES_TEST_ROUTE=off; a build has it only with NINES_TEST_ROUTE=on: an
// internal-testing app build or a test copy (tests/e2e/tester_smoke.py). A website build into dist/
// never has it (testBuildGuard, below), and an app build that has it says so in the menu and in
// dist/version.json, which the signed Gradle build checks (android/app/build.gradle).
const testRoute = flag('NINES_TEST_ROUTE');
const testRouteDefine = (): Plugin => ({
  name: 'nines-test-route',
  config(_config, env) {
    const on = testRoute === 'on' || (testRoute === '' && env.command === 'serve');
    return { define: { __NINES_TEST_ROUTE__: JSON.stringify(on) } };
  },
});

// A preview build (docs/plans/grafana-observatory.md, section 4): NINES_RELEASE turns release flags
// on for this build only (src/core/flags.ts), content marked with them included (tools/content/load.ts).
// It is a build for someone to review, never the website or the app: the guard below refuses it in
// dist/, like a paygate test build.
// vitest reads this config too: the tests always see the committed flags, whatever the shell has set
const release = process.env['VITEST'] ? [] : parseReleaseEnv(process.env['NINES_RELEASE'] ?? '');
// The mentor hint (release flag mentorHints, src/core/flags.ts): a build-time constant, so a build
// without it carries none of its code; with it, and only then, the page's CSP lets the game reach the
// one endpoint (AGENTS.md rule 3's scoped exception), and the privacy page has its section.
const mentorHints = mentorHintsOn(release);
// The status tower's vendor-shaped command (src/sim/shell/towercli.ts): a build-time constant, so a build
// without the release flag statustower carries none of it (tools/check-dist.mjs refuses its name there);
// the unit tests always have it, as they have every command
const statustowerCli = process.env['VITEST'] ? true : statustowerOn(release);
// The new-game intro (release flag newGameIntro, src/core/flags.ts): a build-time constant, so a build without
// it carries none of its code (src/game/intro/ is loaded with import() behind it; tools/check-dist.mjs checks)
const newGameIntro = newGameIntroOn(release);
// The battle scene (release flag worldMap; DESIGN.md, The battle scene): a build-time constant, so a build
// without the world map carries none of the scene (src/game/battle/stage/ is loaded with import() behind it)
const worldMap = worldMapOn(release);
// The certificate quest (release flag certQuest, src/core/flags.ts): a build-time constant, so a build without it
// carries none of its openssl and certbot (tools/check-dist.mjs refuses their names there); the unit tests
// always have them, as they have every command
const certQuest = process.env['VITEST'] ? true : certQuestOn(release);
export const MENTOR_ENDPOINT = 'https://api.worldofnines.com/v1/hint';
// Counting a web code once per browser (release flag codeActivation, src/core/flags.ts; AGENTS.md rule 3's
// scoped exception for issue #50): a build-time constant, so a build without it carries no request; with it,
// and only then, the CSP lets the game reach the issuer's one endpoint, and the privacy page has its section.
const codeActivation = codeActivationOn(release);
export const ACTIVATION_ENDPOINT = 'https://api.westerweel.work/nines/activate';
// The website's buy button (release flag webShop, issue #82): the Stripe Payment Link from
// tools/webshop/links.json (the test-mode link in a preview, the live link in production), and nothing in a
// build without the flag.
const webShop = webShopOn(release);
// A Bazibo code as the supporter unlock (release flag baziboCode): a build-time constant, so a build without it
// carries no Bazibo key; checked offline, so it adds no request and no CSP entry.
const baziboCode = baziboCodeOn(release);
if (baziboTestKey !== '' && !baziboCode) throw new Error('NINES_BAZIBO_TEST_KEY: the build has no baziboCode (NINES_RELEASE=baziboCode)');
const shopLink = webShopLink(release, JSON.parse(readFileSync(resolve(import.meta.dirname, 'tools', 'webshop', 'links.json'), 'utf8')) as { live: string; test: string });
// connect-src: 'self', then the endpoints of the network features this build has, in this order
// (tools/check-dist.mjs expects exactly that list)
const connectTo = [...(mentorHints ? [MENTOR_ENDPOINT] : []), ...(codeActivation ? [ACTIVATION_ENDPOINT] : [])];
const networkCsp = (): Plugin => ({
  name: 'nines-network-csp',
  transformIndexHtml(html) {
    if (connectTo.length === 0) return html;
    const csp = "connect-src 'self'";
    if (html.split(csp).length !== 2) throw new Error(`index.html: expected one ${csp} in the CSP`);
    return html.replace(csp, `${csp} ${connectTo.join(' ')}`);
  },
});
// NINES_PREVIEW=<flag>: a new game starts at the spawn point preview-<flag> (src/core/flags.ts PREVIEW)
const preview = process.env['VITEST'] ? '' : parsePreviewEnv(process.env['NINES_PREVIEW'] ?? '', release);
// NINES_PREVIEW_PASSWORD=<word>: a preview put online for a few people (docs/how-to/preview.md) starts
// in front of the barrier on the trail, which asks for this word before it lifts (src/core/previewgate.ts).
// A speed bump, not security: the word is in the page's code. Only with NINES_PREVIEW; never in git.
const previewPassword = process.env['VITEST'] ? '' : parsePreviewPassword(process.env['NINES_PREVIEW_PASSWORD'] ?? '', preview);
// and the barrier that asks for it must exist in this build: its door's release flag on (tools/preview/barrier.ts)
if (previewPassword !== '') checkBarrier(readMaps(resolve(import.meta.dirname, 'content', 'maps')), (f) => releaseFlags(release)[f] === true);
// A fight straight from the address (?battle=hanneke; src/game/battlelink.ts): a preview build with the world map
// only, never dist/ (testBuildGuard refuses NINES_PREVIEW there), so the website and the apps carry none of it
const battleLinks = battleLinksOn(release, preview);

// The saved games (release flag saveSlots, src/core/flags.ts): a build-time constant, so a build without them
// carries none of their code (src/game/saves/ and the screen are loaded with import() behind it; tools/check-dist.mjs
// checks). On while src/core/flags.json has it true (since 23 Dec 2026), with NINES_RELEASE=saveSlots and on a dev
// server (`npx vite`; the serve switch never under vitest, whose tests call src/core/slots.ts directly). Their texts (content/locales/release/saveSlots) follow.
const saveSlotsDefine = (): Plugin => ({
  name: 'nines-save-slots',
  config(_config, env) {
    const serve = env.command === 'serve' && !process.env['VITEST'];
    // the grouped menu (release flag menuGroups, src/core/flags.ts) the same way: on while flags.json has it true (since
    // 23 Dec 2026, Mark: "ja! veel beter. thx. live"), in a preview and on a dev server
    return { define: { __NINES_SAVE_SLOTS__: JSON.stringify(saveSlotsOn(release, serve)), __NINES_MENU_GROUPS__: JSON.stringify(menuGroupsOn(release, serve)) } };
  },
});

// The version the menu shows (src/core/version.ts): package.json's version (the Android
// versionName), the Play version code for an app build (NINES_VERSION_CODE, the N of Gradle's
// -PninesVersionCode) and the commit. dist/version.json carries the same, so a signed Android build
// can refuse web files built for another version code (android/app/build.gradle).
const versionCode = process.env['NINES_VERSION_CODE'] ?? '';
if (!/^([1-9]\d{0,9})?$/.test(versionCode)) throw new Error(`NINES_VERSION_CODE must be a positive whole number or unset, not ${JSON.stringify(versionCode)}`);
const gitSha = (): string => {
  try {
    return execFileSync('git', ['rev-parse', 'HEAD'], { cwd: import.meta.dirname, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return process.env['GITHUB_SHA'] ?? '';
  }
};
const build = {
  version: (JSON.parse(readFileSync(resolve(import.meta.dirname, 'package.json'), 'utf8')) as { version: string }).version,
  code: versionCode,
  sha: /^[0-9a-f]{40}$/.test(gitSha()) ? gitSha().slice(0, 12) : '',
  // only in a build made with NINES_TEST_ROUTE=on (the menu shows "test")
  ...(testRoute === 'on' ? { testRoute: true } : {}),
};
const versionFile = (): Plugin => ({
  name: 'nines-version',
  generateBundle() {
    this.emitFile({ type: 'asset', fileName: 'version.json', source: `${JSON.stringify(build)}\n` });
  },
});

// dist/ is what deploys (Pages, Cloudflare) and what `npx cap sync` copies into the signed app: a
// test build must never land there, whatever the shell still has set (tests/e2e/paygate_smoke.py
// builds into test-results/dist-paygate). The one exception is the test route in an app build.
const testBuildGuard = (): Plugin => ({
  name: 'nines-test-build-guard',
  configResolved(c) {
    const overrides = ['NINES_PAYGATE', 'NINES_PAYGATE_ANNOUNCE', 'NINES_UNLOCK_TEST_KEY', 'NINES_BAZIBO_TEST_KEY', 'NINES_RELEASE', 'NINES_PREVIEW', 'NINES_PREVIEW_PASSWORD'].filter((n) => (process.env[n] ?? '') !== '');
    const outDir = resolve(c.root, c.build.outDir);
    const intoDist = c.command === 'build' && outDir === resolve(import.meta.dirname, 'dist');
    // a test or preview build goes only under test-results/: never into dist/ or anything inside it,
    // dist-site/ (the website) or android/ (the app), whatever --outDir says
    const testResults = resolve(import.meta.dirname, 'test-results');
    if (c.command === 'build' && overrides.length > 0 && !outDir.startsWith(`${testResults}${sep}`)) {
      throw new Error(`${overrides.join(', ')} set: a test build goes only under test-results/ (use --outDir test-results/...), never into ${outDir}; unset them for a real build`);
    }
    // the website deploys dist/: the test route goes into dist/ only for an app build (an
    // internal-testing upload, never promoted; PLAY_STORE.md, Release)
    if (intoDist && testRoute === 'on' && versionCode === '') {
      throw new Error('NINES_TEST_ROUTE=on: the test route is for an internal-testing app build (with NINES_VERSION_CODE) or a test copy (--outDir test-results/...), never for the website');
    }
  },
});

// base './' keeps every URL relative, so the same dist/ works from a sub-path (GitHub Pages)
// and from the Capacitor WebView. Content is bundled at build time by the plugin; nothing
// is fetched from outside the origin at runtime.
export default defineConfig({
  base: './',
  define: {
    __NINES_PAYGATE__: JSON.stringify(paygate),
    __NINES_PAYGATE_ANNOUNCE__: JSON.stringify(announce),
    __NINES_UNLOCK_KEY__: JSON.stringify(testKey),
    __NINES_BAZIBO_KEY__: JSON.stringify(baziboTestKey),
    __NINES_BAZIBO_CODE__: JSON.stringify(baziboCode),
    __NINES_BUILD__: JSON.stringify(build),
    __NINES_RELEASE__: JSON.stringify(release),
    __NINES_PREVIEW__: JSON.stringify(preview),
    __NINES_PREVIEW_PASSWORD__: JSON.stringify(previewPassword),
    __NINES_MENTOR_HINTS__: JSON.stringify(mentorHints),
    __NINES_STATUSTOWER__: JSON.stringify(statustowerCli),
    __NINES_NEW_GAME_INTRO__: JSON.stringify(newGameIntro),
    __NINES_WORLD_MAP__: JSON.stringify(worldMap),
    __NINES_BATTLE_LINKS__: JSON.stringify(battleLinks),
    __NINES_CERT_QUEST__: JSON.stringify(certQuest),
    __NINES_CODE_ACTIVATION__: JSON.stringify(codeActivation),
    __NINES_WEB_SHOP__: JSON.stringify(webShop),
    __NINES_WEBSHOP_LINK__: JSON.stringify(shopLink),
  },
  plugins: [testBuildGuard(), testRouteDefine(), saveSlotsDefine(), networkCsp(), versionFile(), ninesContent(release, process.env['VITEST'] ? [] : ['saveSlots', 'menuGroups']), thirdPartyLicenses(import.meta.dirname), sitePages(import.meta.dirname, { mentorHints, newGameIntro, codeActivation, webShop, baziboCode }), serviceWorker(import.meta.dirname)],
  build: {
    target: 'es2022',
    outDir: 'dist',
    assetsInlineLimit: 0,
    // No preload polyfill: it fetches module URLs at runtime, and modern browsers do not need it.
    modulePreload: { polyfill: false },
    // Phaser alone is about 1.2 MB minified; it is split into its own chunk.
    chunkSizeWarningLimit: 1600,
    rollupOptions: {
      output: { manualChunks: { phaser: ['phaser'] } },
    },
  },
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
    pool: 'threads',
    maxWorkers: 2,
    // the content validator tests load the whole content folder several times each; on a busy
    // machine that passes 5 seconds, and on the macOS runner of ios.yml some take 15 to 24 seconds
    // (run 50908023072, 21 Dec 2026)
    testTimeout: 60000,
  },
});
