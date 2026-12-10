// Copies the static pages in site/ (the privacy page) next to the game in dist/, inside the
// bundle, so the service worker keeps them for offline use and tools/check-dist.mjs scans them.
// GitHub Pages then serves dist/privacy.html at the site root, and the Android app carries it.
//
// A part between <!-- release:<flag> --> and <!-- /release:<flag> --> is a section about a feature behind
// a release flag (src/core/flags.ts): kept, without the markers, while the flag is on, and left out
// otherwise (the mentor hint's section of the privacy page: mentorHints).

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Plugin } from 'vite';

/** The page with each release section kept (flag on) or removed (flag off); throws on an unknown flag. */
export function releaseSections(html: string, on: Readonly<Record<string, boolean>>): string {
  return html.replace(/<!-- release:([A-Za-z]+) -->([\s\S]*?)<!-- \/release:\1 -->\n?/g, (_, flag: string, body: string) => {
    if (!Object.hasOwn(on, flag)) throw new Error(`site/: a section for an unknown release flag ${flag}`);
    return on[flag] ? body : '';
  });
}

export function sitePages(root: string, on: Readonly<Record<string, boolean>> = {}): Plugin {
  return {
    name: 'nines-site',
    apply: 'build',
    generateBundle() {
      const dir = join(root, 'site');
      for (const f of readdirSync(dir).filter((n) => n.endsWith('.html')).sort()) {
        this.emitFile({ type: 'asset', fileName: f, source: releaseSections(readFileSync(join(dir, f), 'utf8'), on) });
      }
    },
  };
}
