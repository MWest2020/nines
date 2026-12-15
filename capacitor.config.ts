// Capacitor reads this for `npx cap sync android` and `npx cap sync ios` (ARCHITECTURE.md, Android;
// docs/how-to/ios.md). The app id is configurable; work.westerweel.nines is the default (Mark, 26 Nov
// 2026), the same on Google Play and the App Store. Signing is never configured here: Android's release
// signing comes from environment variables, iOS's from the GitHub environment `ios`.

const config = {
  appId: process.env['NINES_APP_ID'] ?? 'work.westerweel.nines',
  appName: 'Nines',
  webDir: 'dist',
  // the game's background behind the WebView while it loads, instead of a white flash
  backgroundColor: '#101820',
  android: {
    // No remote content, no mixed content, no WebView debugging in release builds.
    allowMixedContent: false,
    webContentsDebuggingEnabled: false,
    // The Android app keeps exactly the plugins it had before iOS came (#98): @capacitor/keyboard is
    // for iOS only (Chrome's resizes-content already moves the terminal above the keyboard there).
    includePlugins: ['cordova-plugin-purchase'],
  },
  ios: {
    // the page runs under the notch and the home indicator; every overlay keeps its keys inside
    // env(safe-area-inset-*) (index.html, viewport-fit=cover)
    contentInset: 'never',
    // no pinch zoom of the page, and so no zoom into the terminal's input when it takes the focus
    // (WebKit zooms into a field under 16 px); the terminal's own pinch sets its font (phone.ts)
    zoomEnabled: false,
    webContentsDebuggingEnabled: false,
  },
  plugins: {
    // light status and navigation bar icons over the game's dark background
    SystemBars: { style: 'DARK' },
    // iOS (src/game/native-ios.ts): the WebView itself shrinks above the soft keyboard, the way
    // Chrome's resizes-content does on Android, so the terminal's input line and its key strip sit
    // right above the keys with the layout the game already has (src/game/touch/viewport.ts stays
    // as the fallback). Dark keys over the dark game.
    Keyboard: { resize: 'native', resizeOnFullScreen: true, style: 'DARK' },
  },
};

export default config;
