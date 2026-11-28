// The privacy page and the licence notices that ship with the game (PLAY_STORE.md, Data safety):
// the page's claims are checked against the Android project, so a change that makes it untrue
// (a permission, backup turned on) fails here until the page is updated in the same pull request.

import { readFileSync } from 'node:fs';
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

  it('matches the Android app: no permissions (INTERNET removed) and no backup', () => {
    const manifest = read('android', 'app', 'src', 'main', 'AndroidManifest.xml');
    const perms = [...manifest.matchAll(/<uses-permission[^>]*>/g)].map((m) => m[0]);
    expect(perms).toEqual(['<uses-permission android:name="android.permission.INTERNET" tools:node="remove" />']);
    expect(manifest).toContain('android:allowBackup="false"');
    expect(read('android', 'app', 'src', 'main', 'res', 'xml', 'data_extraction_rules.xml')).toMatch(/<exclude/);
    expect(html).toContain('no permissions at all');
    expect(html).toContain('turns backup off');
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
