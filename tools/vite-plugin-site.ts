// Copies the static pages in site/ (the privacy page) next to the game in dist/, inside the
// bundle, so the service worker keeps them for offline use and tools/check-dist.mjs scans them.
// GitHub Pages then serves dist/privacy.html at the site root, and the Android app carries it.

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Plugin } from 'vite';

export function sitePages(root: string): Plugin {
  return {
    name: 'nines-site',
    apply: 'build',
    generateBundle() {
      const dir = join(root, 'site');
      for (const f of readdirSync(dir).filter((n) => n.endsWith('.html')).sort()) {
        this.emitFile({ type: 'asset', fileName: f, source: readFileSync(join(dir, f), 'utf8') });
      }
    },
  };
}
