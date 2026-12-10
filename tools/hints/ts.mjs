// Load the game's TypeScript modules from a plain Node script (tools/hints/write-pack.mjs, eval.mjs) through
// Vite's SSR loader: no extra dependency, and the same resolution the tests use.

import { createServer } from 'vite';

/** Run `fn` with a loader for TypeScript modules (paths relative to the repository root). */
export async function withTs(root, fn) {
  const server = await createServer({ root, configFile: false, logLevel: 'error', appType: 'custom', server: { middlewareMode: true, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true, include: [] } });
  try {
    return await fn((path) => server.ssrLoadModule(`/${path}`));
  } finally {
    await server.close();
  }
}
