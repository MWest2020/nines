// Ships the licence notices of everything Nines bundles, because MIT, ISC and Apache 2.0 ask for
// them in every copy (the web build and the Android app):
//
// - THIRD-PARTY-LICENSES.txt: the npm runtime dependencies (the minified bundles drop their
//   licence comments, so this file is where the notices live);
// - THIRD-PARTY-LICENSES-ANDROID.txt: the Android app's Gradle dependencies (AndroidX, Kotlin,
//   Cordova), copied from android/licenses/, which android/app/licenses.gradle writes from the
//   dependency graph and CI checks;
// - licenses.html: both, as one static page without scripts, which the game's "Open source
//   licences" screen shows (src/game/ui/DocOverlay.ts).

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Plugin } from 'vite';

export const ANDROID_LICENSES = join('android', 'licenses', 'THIRD-PARTY-LICENSES-ANDROID.txt');

/** Packages whose npm tarball has no licence file (the licence is only named in the source's
 *  header comment, which the minifier drops): the full text, kept in tools/licenses/. */
export const LICENSE_FILES: Record<string, string> = {
  // MIT, Kazuhiko Arase: the header of dist/qrcode.mjs with the MIT text it links to
  'qrcode-generator': join('tools', 'licenses', 'qrcode-generator.txt'),
  // MIT, Jean-Christophe Hoelt: the header of plugin.xml (the Android app's Google Play Billing; its
  // JavaScript is put in by the native shell, not bundled)
  'cordova-plugin-purchase': join('tools', 'licenses', 'cordova-plugin-purchase.txt'),
};

export function npmLicenses(root: string): string {
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { dependencies?: Record<string, string> };
  const parts = Object.keys(pkg.dependencies ?? {})
    .sort()
    .map((name) => {
      const dir = join(root, 'node_modules', name);
      const meta = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as { version: string; license?: string };
      const file = readdirSync(dir).find((f) => /^licen[cs]e(\.md|\.txt)?$/i.test(f));
      const own = LICENSE_FILES[name];
      if (!file && !own) throw new Error(`${name} ships no licence file`);
      const text = readFileSync(file ? join(dir, file) : join(root, own!), 'utf8').trim();
      return `${name} ${meta.version} (${meta.license ?? 'see below'})\n${'-'.repeat(60)}\n${text}\n`;
    });
  return 'Nines bundles the following third-party code. Their licences follow.\n\n' + parts.join('\n');
}

const escapeHtml = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** One static page with both lists: no scripts, no links, nothing loaded. */
export function licensesPage(web: string, android: string): string {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'" />
    <meta name="referrer" content="no-referrer" />
    <title>Nines: open source licences</title>
    <style>
      body { margin: 0; background: #f8f0d8; color: #101820; font: 15px/1.5 system-ui, -apple-system, 'Segoe UI', Roboto, 'DejaVu Sans', sans-serif; }
      main { max-width: 760px; margin: 0 auto; padding: 16px 16px 40px; }
      h1 { font-size: 24px; margin: 8px 0; }
      h2 { font-size: 19px; margin: 28px 0 8px; padding-top: 12px; border-top: 2px solid #b0b8b8; }
      pre { white-space: pre-wrap; overflow-wrap: anywhere; font: 12px/1.45 ui-monospace, 'Cascadia Mono', 'DejaVu Sans Mono', monospace; }
    </style>
  </head>
  <body>
    <main>
      <h1>Open source licences · Opensourcelicenties</h1>
      <p>Nines is built on the open-source code below. The game's own art is CC0 and its code is PolyForm Noncommercial 1.0.0 (ASSETS.md and LICENSE in the source repository).</p>
      <p lang="nl">Nines is gebouwd op de opensourcecode hieronder. De eigen tekeningen van het spel zijn CC0, de code valt onder PolyForm Noncommercial 1.0.0 (ASSETS.md en LICENSE in de broncode).</p>
      <h2>The game · Het spel</h2>
      <pre>${escapeHtml(web)}</pre>
      <h2>The Android app · De Android-app</h2>
      <pre>${escapeHtml(android)}</pre>
    </main>
  </body>
</html>
`;
}

export function thirdPartyLicenses(root: string): Plugin {
  return {
    name: 'nines-licenses',
    apply: 'build',
    generateBundle() {
      const web = npmLicenses(root);
      const android = readFileSync(join(root, ANDROID_LICENSES), 'utf8');
      this.emitFile({ type: 'asset', fileName: 'THIRD-PARTY-LICENSES.txt', source: web });
      this.emitFile({ type: 'asset', fileName: 'THIRD-PARTY-LICENSES-ANDROID.txt', source: android });
      this.emitFile({ type: 'asset', fileName: 'licenses.html', source: licensesPage(web, android) });
    },
  };
}
