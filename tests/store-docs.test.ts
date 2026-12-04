// The privacy page and the licence notices that ship with the game (PLAY_STORE.md, Data safety):
// the page's claims are checked against the Android project, so a change that makes it untrue
// (a permission, backup turned on) fails here until the page is updated in the same pull request.

import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ANDROID_LICENSES, licensesPage, npmLicenses } from '../tools/vite-plugin-licenses';
import { ROOT } from './helpers';

const read = (...p: string[]) => readFileSync(join(ROOT, ...p), 'utf8');

describe('the privacy page', () => {
  const html = read('site', 'privacy.html');

  it('is a static page in English and Dutch with the contact routes', () => {
    expect(html).toContain('<section id="en" lang="en">');
    expect(html).toContain('<section id="nl" lang="nl">');
    expect(html).toContain("content=\"default-src 'none';");
    expect(html).not.toMatch(/<script|\bsrc\s*=|<link/i);
    expect(html).toContain('href="https://github.com/MWest2020/nines/issues"');
    expect(html.match(/mailto:mark@westerweel\.work/g)).toHaveLength(2);
  });

  it('matches the Android app: CAMERA, BILLING and network state only (INTERNET removed, the camera optional) and no backup', () => {
    const manifest = read('android', 'app', 'src', 'main', 'AndroidManifest.xml');
    const perms = [...manifest.matchAll(/<uses-permission[^>]*>/g)].map((m) => m[0]);
    expect(perms).toEqual([
      '<uses-permission android:name="android.permission.INTERNET" tools:node="remove" />',
      '<uses-permission android:name="android.permission.CAMERA" />',
      '<uses-permission android:name="com.android.vending.BILLING" />',
      '<uses-permission android:name="android.permission.ACCESS_NETWORK_STATE" />',
    ]);
    const features = [...manifest.matchAll(/<uses-feature[^>]*>/g)].map((m) => m[0]);
    expect(features).toEqual([
      '<uses-feature android:name="android.hardware.camera" android:required="false" />',
      '<uses-feature android:name="android.hardware.camera.autofocus" android:required="false" />',
    ]);
    expect(manifest).toContain('android:allowBackup="false"');
    expect(read('android', 'app', 'src', 'main', 'res', 'xml', 'data_extraction_rules.xml')).toMatch(/<exclude/);
    expect(html).toContain('asks for two Android permissions: the camera');
    expect(html).toContain("and Google Play's billing permission");
    expect(html).toContain('view network connections');
    expect(html).toContain('vraagt twee Android-machtigingen: de camera');
    expect(html).toContain('we never see your payment details');
    expect(html).not.toContain('asks for no Android permissions');
    expect(html).toContain('turns backup off');
  });

  it('describes Transfer progress and the camera: only on the scan screen, read on the device, nothing stored or sent', () => {
    expect(html).toContain('Transfer progress');
    expect(html).toContain('the camera is used only while the scan screen is open');
    expect(html).toContain('are not stored or sent anywhere');
    expect(html).toContain('only when you open "Scan QR codes"');
    expect(html).toContain('de camera wordt alleen gebruikt zolang het scanscherm open is');
    expect(html).toContain('nergens bewaard of heen gestuurd');
    expect(html).not.toContain('the app does not use the camera');
    // the app offers Scan, and asks for video only
    const overlay = read('src', 'game', 'ui', 'TransferOverlay.ts');
    expect(overlay).toContain("btn('nx-scan', t('ui.transfer.scan'), () => startScan())");
    expect(overlay).toMatch(/audio: false/);
  });

  it('matches the web game: the CSP keeps every request on the origin', () => {
    expect(read('index.html')).toMatch(/default-src 'self'/);
    expect(html).toContain('loads its own files from the site it is served from and nothing else');
  });
});

describe('licence notices', () => {
  const android = read(ANDROID_LICENSES);

  it('the Android file lists the AndroidX libraries the app declares, with the Apache 2.0 text', () => {
    const vars = read('android', 'variables.gradle');
    const version = (name: string) => new RegExp(`${name} = '([^']+)'`).exec(vars)![1];
    expect(android).toContain(`androidx.appcompat:appcompat:${version('androidxAppCompatVersion')}\n`);
    expect(android).toContain(`androidx.core:core-splashscreen:${version('coreSplashScreenVersion')}\n`);
    expect(android).toContain(`androidx.webkit:webkit:${version('androidxWebkitVersion')}\n`);
    expect(android).toContain(`org.apache.cordova:framework:${version('cordovaAndroidVersion')}\n`);
    expect(android).toContain('Apache Cordova\nCopyright');
    expect(android).toContain('TERMS AND CONDITIONS FOR USE, REPRODUCTION, AND DISTRIBUTION');
    expect(android).toContain('END OF TERMS AND CONDITIONS');
  });

  it('the licences page shows both lists, escaped, and loads nothing', () => {
    const web = npmLicenses(ROOT);
    expect(web).toMatch(/^phaser \d/m);
    const page = licensesPage(web + '\n<b>&', android);
    expect(page).toContain('&lt;b&gt;&amp;');
    expect(page).toContain('androidx.appcompat:appcompat:');
    expect(page).toContain("content=\"default-src 'none';");
    expect(page).not.toMatch(/<script|\bsrc\s*=|<link/i);
  });
});

describe('store graphics (store/, PLAY_STORE.md, Screenshot checklist)', () => {
  const header = (file: string) => {
    const b = readFileSync(join(ROOT, file));
    expect(b.subarray(1, 4).toString('ascii')).toBe('PNG');
    return { width: b.readUInt32BE(16), height: b.readUInt32BE(20), colourType: b[25]!, bytes: b.length };
  };

  it('are what tools/store/draw-store.mjs draws', () => {
    expect(() => execFileSync(process.execPath, [join(ROOT, 'tools', 'store', 'draw-store.mjs'), '--check'], { stdio: 'pipe' })).not.toThrow();
  });

  it('the icon is a 512 x 512 32-bit PNG under 1 MB; the feature graphics 1024 x 500 without alpha', () => {
    expect(header('store/icon-512.png')).toMatchObject({ width: 512, height: 512, colourType: 6 });
    expect(header('store/icon-512.png').bytes).toBeLessThan(1024 * 1024);
    for (const l of ['en', 'nl']) {
      const h = header(`store/feature-graphic-${l}.png`);
      expect(h).toMatchObject({ width: 1024, height: 500, colourType: 2 });
      expect(h.bytes).toBeLessThan(15 * 1024 * 1024);
    }
  });

  it('2 to 8 phone screenshots per language, without alpha, each side 320 to 3840 px, at most 2:1, 1080 px or more wide', () => {
    for (const l of ['en', 'nl']) {
      const dir = join('store', 'screenshots', l);
      const files = readdirSync(join(ROOT, dir)).filter((f) => f.endsWith('.png'));
      expect(files.length).toBeGreaterThanOrEqual(4);
      expect(files.length).toBeLessThanOrEqual(8);
      for (const f of files) {
        const h = header(join(dir, f));
        expect(h.colourType, f).toBe(2);
        expect(Math.min(h.width, h.height), f).toBeGreaterThanOrEqual(1080);
        expect(Math.max(h.width, h.height), f).toBeLessThanOrEqual(3840);
        expect(Math.max(h.width, h.height) / Math.min(h.width, h.height), f).toBeLessThanOrEqual(2);
        expect(h.bytes, f).toBeLessThan(8 * 1024 * 1024);
      }
    }
  });
});

describe('the store listing texts (PLAY_STORE.md, pushed by tools/store/play_listing.py)', () => {
  const md = read('PLAY_STORE.md').replace(/\r\n/g, '\n');
  // the same slicing as tools/store/play_listing.py: from the heading line to the next heading of level 1 to 3
  const section = (head: string) => {
    const m = new RegExp(`^${head.replace(/[()]/g, '\\$&')}[ \\t]*$`, 'm').exec(md);
    expect(m, head).not.toBeNull();
    const rest = md.slice(m!.index + m![0].length);
    const j = /^#{1,3} /m.exec(rest);
    return md.slice(m!.index, m!.index + m![0].length + (j ? j.index : rest.length));
  };
  const listings = ['### English (en-US)', '### Nederlands (nl-NL)'].map((head) => {
    const s = section(head);
    return {
      head,
      title: /^\*\*(?:Title|Titel)\*\* \([^)]*\): (.+)$/m.exec(s)![1]!.replace(/\s+\([^)]*\)$/, '').trim(),
      short: /^\*\*(?:Short description|Korte beschrijving)\*\* \([^)]*\): (.+)$/m.exec(s)![1]!.trim(),
      full: /```text\n([\s\S]*?)\n```/.exec(s)![1]!.trim(),
    };
  });

  it('name no price and no introductory claim (Play shows the local price; Mark 4 Dec 2026: €1 everywhere, #88)', () => {
    for (const l of listings) {
      for (const text of [l.title, l.short, l.full]) {
        expect(text, l.head).not.toMatch(/(?:[€$£]|(?<![A-Za-z])(?:EUR|USD|GBP)(?![A-Za-z]))[ \t]*\d|\d[ \t]*(?:[€$£]|(?<![A-Za-z])(?:EUR|USD|GBP|euros?|dollars?|pounds?)(?![A-Za-z]))|\b4[.,]99\b/i);
        expect(text, l.head).not.toMatch(/introduct/i);
      }
    }
    expect(listings[0]!.full).toContain('a one-time supporter unlock, an in-app purchase');
    expect(listings[1]!.full).toContain('een eenmalige supporter-unlock, een in-app-aankoop');
  });

  it('fit Play\'s limits', () => {
    for (const l of listings) {
      expect(l.title, l.head).toBe('Nines: a terminal-powered RPG');
      expect(l.short.length, l.head).toBeGreaterThan(0);
      expect(l.short.length, l.head).toBeLessThanOrEqual(80);
      expect(l.full.length, l.head).toBeLessThanOrEqual(4000);
    }
  });
});
