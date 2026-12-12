// A preview with a password (docs/how-to/preview.md) asks for the word at the barrier: a door with
// `release: <flag>` on the map with the spawn point preview-gate, where its new game starts. While that
// flag is off, tools/content/load.ts leaves the door out and draws a wall: nothing could ever ask for
// the word, and the barrier stays shut for good. That is what broke the mentor hint's preview on
// 10 Dec 2026 (built with mentorHints but not observatory). vite.config.ts refuses such a build.

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

type TiledProp = { name?: unknown; value?: unknown };
type TiledObject = { name?: unknown; type?: unknown; properties?: TiledProp[] };
type TiledMap = { layers?: { type?: unknown; objects?: TiledObject[] }[] };

const prop = (o: TiledObject, name: string): unknown => (o.properties ?? []).find((p) => p.name === name)?.value;

/** The release flags of the barrier's doors: on the map that has the spawn point preview-gate. */
export function barrierFlags(maps: readonly TiledMap[]): string[] {
  for (const m of maps) {
    const objects = (m.layers ?? []).flatMap((l) => (l.type === 'objectgroup' ? (l.objects ?? []) : []));
    if (!objects.some((o) => o.name === 'preview-gate')) continue;
    // a release door with barrier: none (Loopback Lane's way) has no barrier for the password to lift
    return [...new Set(objects.filter((o) => o.type === 'door' && typeof prop(o, 'release') === 'string' && prop(o, 'barrier') !== 'none').map((o) => prop(o, 'release') as string))];
  }
  return [];
}

/** Throws when a build with a password could not open its barrier: no barrier door whose flag is on. */
export function checkBarrier(maps: readonly TiledMap[], on: (flag: string) => boolean): void {
  const flags = barrierFlags(maps);
  if (flags.length === 0) throw new Error('NINES_PREVIEW_PASSWORD: no map has the spawn point preview-gate next to a door with a release flag');
  if (!flags.some(on)) {
    throw new Error(`NINES_PREVIEW_PASSWORD: the barrier's door needs its release flag on (${flags.join(' or ')} in NINES_RELEASE); without it the barrier is a wall and the password can never be typed`);
  }
}

/** The Tiled maps of content/maps. */
export function readMaps(dir: string): TiledMap[] {
  return readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .map((f) => JSON.parse(readFileSync(join(dir, f), 'utf8')) as TiledMap);
}
