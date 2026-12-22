// Bundles /content into the build as `virtual:nines-content`. The YAML is parsed and validated
// here, at build time; an invalid content folder fails the build. The game receives plain JSON
// (plus same-origin URLs for sprite sheets) and never fetches content at runtime.

import { readdirSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import type { Plugin } from 'vite';
import { releaseFlags } from '../src/core/flags';
import { loadContent } from './content/load';

const VIRTUAL_ID = 'virtual:nines-content';
const RESOLVED_ID = '\0' + VIRTUAL_ID;

/** `release`: release flags this build turns on (NINES_RELEASE, vite.config.ts) on top of src/core/flags.json;
 *  `serve`: flags a dev server (`npx vite`) turns on as well (saveSlots: on in dev, src/core/flags.ts). */
export function ninesContent(release: readonly string[] = [], serve: readonly string[] = []): Plugin {
  const root = join(dirname(fileURLToPath(import.meta.url)), '..');
  const contentDir = join(root, 'content');
  const schemaDir = join(root, 'schemas');
  let on: readonly string[] = release;
  return {
    name: 'nines-content',
    config(_config, env) {
      if (env.command === 'serve') on = [...new Set([...release, ...serve])];
    },
    resolveId(id) {
      return id === VIRTUAL_ID ? RESOLVED_ID : null;
    },
    load(id) {
      if (id !== RESOLVED_ID) return null;
      // Watch every file, not the folder: `vite dev` turns watched paths into imports, and a
      // folder cannot be imported.
      for (const f of readdirSync(contentDir, { recursive: true, encoding: 'utf8' })) {
        const p = join(contentDir, f);
        if (statSync(p).isFile()) this.addWatchFile(p);
      }
      const { bundle, errors, sprites, tilesets, brand } = loadContent(contentDir, schemaDir, { root, release: releaseFlags(on) });
      if (!bundle) {
        this.error(`content is invalid:\n  ${errors.join('\n  ')}`);
      }
      const imports = sprites.map((s, i) => `import sprite${i} from ${JSON.stringify(`${s.file}?url`)};`);
      // A quest's giver sheet goes on the quest entry, a world npc's on the npc.
      const assigns = sprites.map((s, i) =>
        s.owner === 'quest'
          ? `bundle.quests.find((q) => q.id === ${JSON.stringify(s.id)}).spriteUrl = sprite${i};`
          : `bundle.npcs.find((n) => n.id === ${JSON.stringify(s.id)}).spriteUrl = sprite${i};`,
      );
      // Tileset images: one import per file, then each map gets tileset name -> URL.
      const files = [...new Set(tilesets.map((t) => t.file))];
      const tileImports = files.map((f, i) => `import tiles${i} from ${JSON.stringify(`${f}?url`)};`);
      const tileAssigns = tilesets.map(
        (t) =>
          `(bundle.maps.find((m) => m.id === ${JSON.stringify(t.map)}).images ??= {})[${JSON.stringify(t.name)}] = tiles${files.indexOf(t.file)};`,
      );
      for (const f of files) this.addWatchFile(f);
      // a keeper's logo (only in a build with its release flag on): emitted as a file, never inlined
      const brandImports = brand.map((b, i) => `import brand${i} from ${JSON.stringify(`${b.file}?url`)};`);
      const brandAssigns = brand.map((b, i) => `bundle.npcs.find((n) => n.id === ${JSON.stringify(b.npc)}).info.logoUrl = brand${i};`);
      return [...imports, ...tileImports, ...brandImports, `const bundle = ${JSON.stringify(bundle)};`, ...assigns, ...tileAssigns, ...brandAssigns, 'export default bundle;'].join('\n');
    },
  };
}
