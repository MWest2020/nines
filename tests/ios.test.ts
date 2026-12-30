// The iOS app (#98, docs/how-to/ios.md): the Xcode project's promises (signing, privacy, icon), the
// Capacitor config that keeps the Android app as it was, the workflow that only ever reaches
// TestFlight, and the purchase: the App Store's own, with its own marker, and nothing of the website's
// way of paying in the app.

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { applyStoreAnswer, APPSTORE_UNLOCK, checkStoredCode, PLAY_UNLOCK, repairUnlock } from '../src/core/unlock';
import { storeText } from '../src/core/billing';
import { troubleKey } from '../src/core/camera';
import { IOS_PURCHASE } from '../src/core/paywall';
import { billingFor } from '../src/game/paygate';
import { inIosApp, nativePlatform, setUpIosShell } from '../src/game/native';
import config from '../capacitor.config';
import { iosIcon, IOS_ICON } from '../tools/art/ios-icon.mjs';
import { ROOT } from './helpers';

const read = (...p: string[]) => readFileSync(join(ROOT, ...p), 'utf8');
const locale = (l: string) => new Set(read('content', 'locales', `${l}.yaml`).split('\n').map((x) => x.split(':', 1)[0]));

describe('the Xcode project', () => {
  const pbx = read('ios', 'App', 'App.xcodeproj', 'project.pbxproj');
  const plist = read('ios', 'App', 'App', 'Info.plist');

  it('signs Release by hand with the distribution certificate and the "Nines App Store" profile', () => {
    expect(pbx.match(/PRODUCT_BUNDLE_IDENTIFIER = ([^;]+);/g)).toEqual(['PRODUCT_BUNDLE_IDENTIFIER = work.westerweel.nines;', 'PRODUCT_BUNDLE_IDENTIFIER = work.westerweel.nines;']);
    expect(pbx).toContain('PROVISIONING_PROFILE_SPECIFIER = "Nines App Store";');
    expect(pbx).toContain('CODE_SIGN_IDENTITY = "Apple Distribution";');
    expect(pbx).toContain('DEVELOPMENT_TEAM = 3FWK4VPKK8;');
    expect(pbx).not.toMatch(/bazibo/i);
  });

  it('ships the privacy manifest: no tracking, nothing collected', () => {
    expect(pbx).toMatch(/PrivacyInfo\.xcprivacy in Resources \*\/,/);
    const manifest = read('ios', 'App', 'App', 'PrivacyInfo.xcprivacy');
    expect(manifest).toMatch(/<key>NSPrivacyTracking<\/key>\s*<false\/>/);
    expect(manifest).toMatch(/<key>NSPrivacyTrackingDomains<\/key>\s*<array\/>/);
    expect(manifest).toMatch(/<key>NSPrivacyCollectedDataTypes<\/key>\s*<array\/>/);
  });

  it('declares no encryption of its own, the camera only for Transfer progress, no tracking', () => {
    expect(plist).toMatch(/<key>ITSAppUsesNonExemptEncryption<\/key>\s*<false\/>/);
    expect(plist).toMatch(/<key>NSCameraUsageDescription<\/key>\s*<string>Only to scan the QR codes of Transfer progress/);
    expect(plist).not.toMatch(/NSUserTrackingUsageDescription|SKAdNetwork|NSMicrophoneUsageDescription|NSLocation/);
    expect(plist).toMatch(/<key>CFBundleDisplayName<\/key>\s*<string>Nines<\/string>/);
    expect(plist).toContain('<string>arm64</string>');
  });

  it('turns on an iPhone (upright and sideways) and every way on an iPad', () => {
    const list = (key: string) => [...(new RegExp(`<key>${key}</key>\\s*<array>([\\s\\S]*?)</array>`).exec(plist)?.[1] ?? '').matchAll(/<string>(\w+)<\/string>/g)].map((m) => m[1]);
    expect(list('UISupportedInterfaceOrientations')).toEqual(['UIInterfaceOrientationPortrait', 'UIInterfaceOrientationLandscapeLeft', 'UIInterfaceOrientationLandscapeRight']);
    expect(list('UISupportedInterfaceOrientations~ipad')).toHaveLength(4);
  });

  it('has our own icon, 1024 x 1024 without an alpha channel (App Store Connect refuses one), and no template splash', () => {
    const png = readFileSync(join(ROOT, IOS_ICON));
    expect(png.readUInt32BE(16)).toBe(1024);
    expect(png.readUInt32BE(20)).toBe(1024);
    expect(png[25]).toBe(2); // colour type 2: RGB
    expect(png.equals(iosIcon())).toBe(true);
    const launch = read('ios', 'App', 'App', 'Base.lproj', 'LaunchScreen.storyboard');
    expect(launch).not.toContain('image=');
    expect(launch).toContain('red="0.062745098039215685" green="0.094117647058823528" blue="0.12549019607843137"');
  });
});

describe('the Capacitor config', () => {
  it('keeps the Android app to the plugins it had; the keyboard plugin is for iOS', () => {
    expect(config.android.includePlugins).toEqual(['cordova-plugin-purchase']);
    expect(config.plugins.Keyboard).toMatchObject({ resize: 'native' });
    expect(config.ios).toMatchObject({ contentInset: 'never', zoomEnabled: false, webContentsDebuggingEnabled: false });
  });
});

describe('the ios workflow', () => {
  const wf = read('.github', 'workflows', 'ios.yml');
  const lane = read('fastlane', 'Fastfile');

  it('runs by hand or on an ios/v* tag only, from the environment ios, and checks the commit is on main', () => {
    expect(wf).toMatch(/on:\n {2}workflow_dispatch:/);
    expect(wf).toMatch(/ {2}push:\n {4}tags: \['ios\/v\*'\]/);
    expect(wf).not.toMatch(/pull_request|branches:/);
    expect(wf).toContain('environment: ios');
    expect(wf).toContain('git merge-base --is-ancestor HEAD origin/main');
  });

  it('pins every action to a commit', () => {
    for (const m of wf.matchAll(/uses: (\S+)/g)) expect(m[1]).toMatch(/@[0-9a-f]{40}$/);
  });

  it('uploads to TestFlight only: never App Review, never external testers', () => {
    expect(lane).toContain('skip_submission: true');
    expect(lane).toContain('distribute_external: false');
    expect(`${wf}\n${lane}`).not.toMatch(/submit_for_review:\s*true|deliver\(|upload_to_app_store|distribute_external:\s*true/);
  });
});

describe('the ios-sim workflow (the keyboard on a simulator)', () => {
  const wf = read('.github', 'workflows', 'ios-sim.yml');
  const seed = read('ios', 'KeyboardCheck', 'seed.mjs');

  it('needs no secrets, no environment and no signing, and uploads only its screenshots', () => {
    expect(wf).not.toMatch(/secrets\.|environment:|IOS_DIST|ASC_|fastlane |altool|upload_to/);
    expect(wf).toContain('CODE_SIGNING_ALLOWED=NO');
    expect(wf).toContain('iphonesimulator');
    expect(wf).toMatch(/permissions:\n {2}contents: read/);
    for (const m of wf.matchAll(/uses: (\S+)/g)) expect(m[1]).toMatch(/@[0-9a-f]{40}$/);
  });

  it('seeds only the copy of dist/ it builds for the simulator, never a build that ships', () => {
    expect(wf).toContain('node ios/KeyboardCheck/seed.mjs dist');
    expect(read('.github', 'workflows', 'ios.yml')).not.toContain('seed.mjs');
    expect(read('.github', 'workflows', 'ci.yml')).not.toContain('seed.mjs');
    expect(seed).toContain("map: 'server-room', x: 4, y: 4");
    expect(seed).toContain("process.env.NINES_CI_SEED !== '1'");
    expect(read('.github', 'workflows', 'ios.yml')).toContain('test ! -e "$app/public/ci-seed.js"');
  });
});

describe('the shell', () => {
  it('knows the iOS app, the Android app and the website apart', () => {
    expect(nativePlatform({})).toBeNull();
    expect(nativePlatform({ Capacitor: {} })).toBe('android');
    expect(nativePlatform({ Capacitor: { getPlatform: () => 'android' } })).toBe('android');
    expect(nativePlatform({ Capacitor: { getPlatform: () => 'ios' } })).toBe('ios');
    expect(inIosApp({ Capacitor: { getPlatform: () => 'ios' } })).toBe(true);
  });

  it('hides the form bar above the keyboard in the iOS app only, and survives a shell without the plugin', () => {
    const calls: unknown[] = [];
    const Keyboard = { setAccessoryBarVisible: (o: unknown) => void calls.push(o) };
    setUpIosShell({ Capacitor: { getPlatform: () => 'android', Plugins: { Keyboard } } });
    setUpIosShell({});
    expect(calls).toEqual([]);
    setUpIosShell({ Capacitor: { getPlatform: () => 'ios', Plugins: { Keyboard } } });
    expect(calls).toEqual([{ isVisible: false }]);
    expect(() => setUpIosShell({ Capacitor: { getPlatform: () => 'ios' } })).not.toThrow();
    expect(() =>
      setUpIosShell({
        Capacitor: {
          getPlatform: () => 'ios',
          Plugins: {
            Keyboard: {
              setAccessoryBarVisible: () => {
                throw new Error('old shell');
              },
            },
          },
        },
      }),
    ).not.toThrow();
  });

  it("says where a camera \"no\" is undone: the iPhone's Settings in the iOS app", () => {
    expect(troubleKey('denied', true, true)).toBe('ui.transfer.cam_denied_ios');
    expect(troubleKey('denied', true)).toBe('ui.transfer.cam_denied_app');
    expect(troubleKey('denied', false, true)).toBe('ui.transfer.cam_denied');
    for (const l of ['en', 'nl']) expect(locale(l).has('ui.transfer.cam_denied_ios')).toBe(true);
  });
});

describe('the purchase in the iOS app', () => {
  it('is on (the App Store product exists since 18 Dec 2026); off, the iOS app has no store and never the web code', () => {
    expect(IOS_PURCHASE).toBe(true);
    expect(billingFor(true, true, 'ios').store).toBe('appstore');
    expect(billingFor(true, true, 'ios').kind).not.toBe('code');
    expect(billingFor(true, true, 'ios', false).kind).toBe('none');
    expect(billingFor(true, true, 'ios', false).kind).not.toBe('code');
    // one adapter per store: an Android adapter made first is never handed to the iOS app
    expect(billingFor(true, true, 'android').store).toBe('play');
    expect(billingFor(true, true, 'ios', true).store).toBe('appstore');
    expect(billingFor(true, true, 'ios', true)).toBe(billingFor(true, true, 'ios', true));
    // its gate still names the App Store, never Google Play
    expect(billingFor(true, true, 'ios', false).store).toBe('appstore');
    expect(storeText('ui.paygate.price_unknown', billingFor(true, true, 'ios', false).store)).toBe('ui.paygate.price_unknown_ios');
  });

  it('the save knows the App Store marker; each store takes back only its own', () => {
    expect(repairUnlock('appstore')).toBe(APPSTORE_UNLOCK);
    expect(repairUnlock('play')).toBe(PLAY_UNLOCK);
    expect(repairUnlock('AppStore')).toBeNull();
    expect(applyStoreAnswer({ unlock: null }, true, APPSTORE_UNLOCK)).toEqual({ unlock: 'appstore' });
    expect(applyStoreAnswer({ unlock: 'appstore' }, false, APPSTORE_UNLOCK)).toEqual({ unlock: null });
    // a save brought over from the other app keeps that store's unlock
    expect(applyStoreAnswer({ unlock: 'play' }, false, APPSTORE_UNLOCK)).toEqual({ unlock: 'play' });
    expect(applyStoreAnswer({ unlock: 'appstore' }, false, PLAY_UNLOCK)).toEqual({ unlock: 'appstore' });
    expect(applyStoreAnswer({ unlock: 'appstore' }, false)).toEqual({ unlock: 'appstore' });
    // owned keeps whatever unlock is there already
    expect(applyStoreAnswer({ unlock: 'play' }, true, APPSTORE_UNLOCK)).toEqual({ unlock: 'play' });
  });

  it('a store marker is never checked as a code at start', async () => {
    expect(await checkStoredCode({ unlock: 'appstore' }, { publicKey: 'x', subtle: undefined })).toEqual({ unlock: 'appstore' });
  });

  it('names the App Store, never Google Play, in the iOS app; every text exists in both languages', () => {
    const keys = ['ui.paygate.price_unknown', 'ui.paygate.price_unknown_intro', 'ui.paygate.restore_none', 'ui.paygate.buy_pending', 'ui.paygate.buy_error'];
    for (const k of keys) {
      expect(storeText(k, 'play')).toBe(k);
      expect(storeText(k, undefined)).toBe(k);
      expect(storeText(k, 'appstore')).toBe(`${k}_ios`);
    }
    expect(storeText('ui.paygate.bought', 'appstore')).toBe('ui.paygate.bought');
    for (const l of ['en', 'nl']) {
      const lines = read('content', 'locales', `${l}.yaml`).split('\n');
      for (const k of keys) {
        const line = lines.find((x) => x.startsWith(`${k}_ios:`));
        expect(line, `${l}: ${k}_ios`).toBeDefined();
        expect(line).toContain('App Store');
        expect(line).not.toMatch(/Google|Android|worldofnines|€|code/i);
      }
    }
  });
});

describe("the website's way of paying never reaches an app (#50, #82)", () => {
  const src = (...p: string[]) => read('src', ...p);

  it('only the website gets the code billing; the Android and iOS apps never, whatever the flags', () => {
    expect(billingFor(false, true).kind).toBe('code');
    for (const iosOn of [false, true]) expect(billingFor(true, true, 'ios', iosOn).kind).not.toBe('code');
    expect(billingFor(true, true, 'android').kind).not.toBe('code');
    expect(billingFor(true, true, null).kind).not.toBe('code');
  });

  it("the gate screen asks for the buy button and the code-count notice only in the website's branch", () => {
    const overlay = src('game', 'ui', 'PaygateOverlay.ts');
    const branch = overlay.slice(overlay.indexOf("if (billing.kind === 'code') {"), overlay.indexOf('} else {', overlay.indexOf("if (billing.kind === 'code') {")));
    expect(branch).toContain('webShopButton(t, price)');
    expect(branch).toContain('if (WEB_SHOP) {');
    expect(branch).toContain('CODE_ACTIVATION');
    expect(overlay.split('webShopButton(').length - 1).toBe(1);
    // and the button itself refuses an app, and is a no-op without the flag
    const shop = src('game', 'ui', 'webshop.ts');
    expect(shop).toMatch(/if \(WEBSHOP_LINK === '' \|\| inApp\(\)\) return null;/);
    expect(shop).toMatch(/= WEB_SHOP \? button : \(\) => null;/);
  });

  it('the Payment Link is named in one module only, and comes from the build, never from src/', () => {
    const users = ['game/ui/webshop.ts', 'core/flags.ts'];
    const files = (dir: string): string[] =>
      readdirSync(join(ROOT, 'src', dir), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(join(dir, e.name)) : [join(dir, e.name)]));
    const named = files('').filter((f) => /WEBSHOP_LINK/.test(read('src', f))).map((f) => f.split('\\').join('/'));
    expect(named.sort()).toEqual(users.sort());
    expect(files('').filter((f) => /buy\.stripe\.com/.test(read('src', f)))).toEqual([]);
  });

  it("the shop's and the count's texts never name an app store's way of buying as the website's, and exist in both languages", () => {
    for (const l of ['en', 'nl']) {
      // in the release flags' own locales: a build without the flag ships none of them
      const lines = ['codeActivation', 'webShop'].flatMap((f) => read('content', 'locales', 'release', f, `${l}.yaml`).split('\n'));
      for (const k of ['ui.paygate.web_shop_buy', 'ui.paygate.web_shop_note', 'ui.paygate.web_buy_shop', 'ui.paygate.activation_note', 'ui.paygate.code_limit', 'ui.paygate.web_buy_counted']) {
        const line = lines.find((x) => x.startsWith(`${k}:`));
        expect(line, `${l}: ${k}`).toBeDefined();
        expect(line).not.toMatch(/App Store|iPhone|iPad/);
      }
    }
  });
});


describe('a code the player already has, in the apps (release flag baziboCode; Mark, 29 Dec 2026, #192)', () => {
  const src = (...p: string[]) => read('src', ...p);

  it('only an app with the flag and the gate on takes one; the Android app on the gate screen, the iOS app from Settings only', async () => {
    const { appCodeEntry } = await import('../src/game/paygate');
    expect(appCodeEntry(true, 'android', true, true)).toBe('android');
    expect(appCodeEntry(true, null, true, true)).toBe('android');
    expect(appCodeEntry(true, 'ios', true, true)).toBe('ios');
    // 3.1.3(b): never while the iOS app has no in-app purchase of the same unlock
    expect(appCodeEntry(true, 'ios', true, true, false)).toBeNull();
    expect(appCodeEntry(true, 'android', true, true, false)).toBe('android');
    for (const shell of ['android', 'ios', null] as const) {
      expect(appCodeEntry(false, shell, true, true)).toBeNull();
      expect(appCodeEntry(true, shell, false, true)).toBeNull();
      expect(appCodeEntry(true, shell, true, false)).toBeNull();
    }
    // this build (the committed flags): the flag decides; on since Mark's "Ja live" of 29 Dec 2026 (store 1.1.0)
    const flags = JSON.parse(read('src', 'core', 'flags.json')) as Record<string, boolean>;
    expect(appCodeEntry(true, 'ios')).toBe(flags['baziboCode'] === true ? 'ios' : null);
    expect(appCodeEntry(true, 'android')).toBe(flags['baziboCode'] === true ? 'android' : null);
    // the apps still buy through their store: the website's code billing never reaches them
    expect(billingFor(true, true, 'ios').kind).not.toBe('code');
    expect(billingFor(true, true, 'android').kind).not.toBe('code');
  });

  it("the gate screen's store branch shows the field for the Android app only; the menu's entry has no buy button", () => {
    const overlay = src('game', 'ui', 'PaygateOverlay.ts');
    const at = overlay.indexOf("if (billing.kind === 'code') {");
    const storeBranch = overlay.slice(overlay.indexOf('} else {', at), overlay.indexOf('let busy = false;'));
    expect(storeBranch).toContain("if (appCode === 'android') body.append(el('h3', 'pg-sub', t('ui.paygate.have_code')), codeRow());");
    expect(storeBranch.split('codeRow()').length - 1).toBe(1);
    const codeOnly = overlay.slice(overlay.indexOf('if (codeOnly) {'), overlay.indexOf('return;', overlay.indexOf('if (codeOnly) {')));
    expect(codeOnly).not.toMatch(/buy\(|pg-buy|price|webShop/i);
    // with the flag off the app has no field at all, whatever the caller asks
    expect(overlay).toContain('const appCode = BAZIBO_CODE ? (opts.appCode ?? null) : null;');
    // an app never counts a code at our issuer
    expect(overlay).toContain('if (CODE_ACTIVATION && appCode === null) {');
  });

  it("an old WebView gets the app's own words; the app's texts name no website, price or other app", async () => {
    const { codeMessage } = await import('../src/core/billing');
    const old = { ok: false as const, reason: 'unsupported' as const };
    expect(codeMessage(old, true, 'android')).toBe('ui.paygate.code_unsupported_android');
    expect(codeMessage(old, true, 'ios')).toBe('ui.paygate.code_unsupported_ios');
    expect(codeMessage(old, true, null)).toBe('ui.paygate.code_unsupported');
    expect(codeMessage(old, false, 'ios')).toBe('ui.paygate.code_unsupported');
    for (const l of ['en', 'nl']) {
      const lines = read('content', 'locales', 'release', 'baziboCode', `${l}.yaml`).split('\n');
      for (const k of ['ui.paygate.app_code_hint', 'ui.paygate.code_unsupported_android', 'ui.paygate.code_unsupported_ios', 'ui.paygate.code_format_bazibo']) {
        const line = lines.find((x) => x.startsWith(`${k}:`));
        expect(line, `${l}: ${k}`).toBeDefined();
        expect(line!.slice(line!.indexOf(':') + 1)).not.toMatch(/website|worldofnines|€|Stripe|Bazibo|buy|koop/i);
      }
    }
  });

  it('the review notes for a store build with the flag exist, and must be in Review notes once the flag is on', async () => {
    const md = read('store', 'app-store.md');
    const notes = (name: string) => md.split(/^## /m).find((x) => x.startsWith(`${name}\n`)) ?? '';
    const withFlag = notes('Review notes with baziboCode');
    expect(withFlag).toContain('Settings > "Have a code?"');
    expect(withFlag).toContain('3.1.3(b)');
    expect(withFlag).toContain('never on the purchase screen');
    const flags = JSON.parse(read('src', 'core', 'flags.json')) as Record<string, boolean>;
    if (flags['baziboCode'] === true) {
      expect(notes('Review notes')).toContain('"Have a code?"');
      expect(notes('Review notes')).not.toContain('has no code field');
    }
  });
});

describe('the App Store page (store/app-store.md, tools/store/app_store.py)', () => {
  const md = read('store', 'app-store.md');
  const sections = new Map<string, string>();
  const parts = md.split(/^## (.+)$/m);
  for (let i = 1; i < parts.length; i += 2) sections.set(parts[i]!.trim(), parts[i + 1]!.trim());
  const fields = (loc: string) => Object.fromEntries([...sections.get(loc)!.matchAll(/^- ([A-Za-z ]+): (.+)$/gm)].map((m) => [m[1], m[2]]));
  const limits: Record<string, number> = { Name: 30, Subtitle: 30, Keywords: 100, 'Promotional text': 170, 'Purchase name': 30, 'Purchase description': 45 };

  for (const loc of ['en-US', 'nl-NL']) {
    it(`${loc}: every field within Apple's limits, a description that names no other store`, () => {
      const f = fields(loc);
      for (const [k, n] of Object.entries(limits)) {
        expect(f[k], k).toBeTruthy();
        expect(f[k].length, k).toBeLessThanOrEqual(n);
      }
      expect(f.Keywords).not.toMatch(/, /);
      const d = sections.get(`${loc} description`)!;
      expect(d.length).toBeGreaterThan(500);
      expect(d.length).toBeLessThanOrEqual(4000);
      expect(d).not.toMatch(/Google|Android|Play Store|€|EUR|\bcode\b/);
    });
  }

  it('review notes say how to reach the purchase and Restore, and what the camera is for', () => {
    const notes = sections.get('Review notes')!;
    expect(notes).toContain('No account and no login');
    expect(notes).toContain('Supporter unlock');
    expect(notes).toContain('Restore purchase');
    expect(notes).toContain('Scan QR codes');
  });

  it('the script sells the same product the game asks the store for, and points at pages the site builds', () => {
    const py = read('tools', 'store', 'app_store.py');
    expect(py).toContain('PRODUCT = "supporter_unlock"');
    expect(py).toContain('BUNDLE = "work.westerweel.nines"');
    for (const path of ['/support/', '/nl/hulp/', '/privacy/', '/nl/privacy/']) expect(py).toContain(`"${path}"`);
  });
});
