// The game's version, as the menu shows it (Mark, 2 Dec 2026: so he can see he is on the latest
// build). It comes from the build (vite.config.ts): package.json's version, which is also the
// Android versionName; the Play version code when the build was made for the app
// (NINES_VERSION_CODE, the same N as Gradle's -PninesVersionCode); else the git commit, as on the
// website. A signed Android build refuses web files whose version code is not its own
// (android/app/build.gradle reads dist's version.json).

export interface BuildInfo {
  /** package.json's version, e.g. 0.1.0 */
  version: string;
  /** the Android version code, digits, or '' for a web build */
  code: string;
  /** the commit the build was made from, or '' when git was not there */
  sha: string;
  /** a build with the hidden test route (NINES_TEST_ROUTE=on, src/core/tester.ts): never production */
  testRoute?: boolean;
}

declare const __NINES_BUILD__: BuildInfo | undefined;

/** "Nines 0.1.0 (7)" for an app build, "Nines 0.1.0 (f03b605)" for the website, "Nines 0.1.0" without
 *  either; a build with the test route adds "test": "Nines 0.1.0 (9 test)". */
export function versionLabel(b: BuildInfo): string {
  const tag = /^[1-9]\d{0,9}$/.test(b.code) ? b.code : /^[0-9a-f]{7,40}$/.test(b.sha) ? b.sha.slice(0, 7) : '';
  const full = [tag, b.testRoute === true ? 'test' : ''].filter((x) => x !== '').join(' ');
  return full ? `Nines ${b.version} (${full})` : `Nines ${b.version}`;
}

export const BUILD: BuildInfo = typeof __NINES_BUILD__ === 'object' && __NINES_BUILD__ !== null ? __NINES_BUILD__ : { version: 'dev', code: '', sha: '' };

export const VERSION_LABEL = versionLabel(BUILD);
