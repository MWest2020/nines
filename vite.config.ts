import { defineConfig } from 'vitest/config';
import { ninesContent } from './tools/vite-plugin-content';
import { thirdPartyLicenses } from './tools/vite-plugin-licenses';
import { sitePages } from './tools/vite-plugin-site';
import { serviceWorker } from './tools/vite-plugin-sw';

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

// base './' keeps every URL relative, so the same dist/ works from a sub-path (GitHub Pages)
// and from the Capacitor WebView. Content is bundled at build time by the plugin; nothing
// is fetched from outside the origin at runtime.
export default defineConfig({
  base: './',
  define: {
    __NINES_PAYGATE__: JSON.stringify(paygate),
    __NINES_PAYGATE_ANNOUNCE__: JSON.stringify(announce),
    __NINES_UNLOCK_KEY__: JSON.stringify(testKey),
  },
  plugins: [ninesContent(), thirdPartyLicenses(import.meta.dirname), sitePages(import.meta.dirname), serviceWorker(import.meta.dirname)],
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
    // machine that passes 5 seconds
    testTimeout: 20000,
  },
});
