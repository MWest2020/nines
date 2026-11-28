import { defineConfig } from 'vitest/config';
import { ninesContent } from './tools/vite-plugin-content';
import { thirdPartyLicenses } from './tools/vite-plugin-licenses';
import { sitePages } from './tools/vite-plugin-site';
import { serviceWorker } from './tools/vite-plugin-sw';

// base './' keeps every URL relative, so the same dist/ works from a sub-path (GitHub Pages)
// and from the Capacitor WebView. Content is bundled at build time by the plugin; nothing
// is fetched from outside the origin at runtime.
export default defineConfig({
  base: './',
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
