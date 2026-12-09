// The observatory on its hill (the observatory plan, docs/plans/grafana-observatory.md, section 1):
// a trail north out of Junior Village, shut with no name while the release flag observatory is off,
// open into Observatory Hill and the dome while it is on. Free to walk to: no town, no gate, no unlock.

import { describe, expect, it } from 'vitest';
import type { ContentBundle, TiledTileLayer } from '../../src/content/types';
import { releaseFlags } from '../../src/core/flags';
import { canEnter, closedGates, objectNamed, openMaps, previewPoint, readMap, spawnPoint } from '../../src/world/grid';
import { loadContent } from '../../tools/content/load';
import { CONTENT_DIR, SCHEMA_DIR } from '../helpers';

const bundles = new Map<boolean, ContentBundle>();
const load = (flag: boolean): ContentBundle => {
  if (!bundles.has(flag)) {
    const r = loadContent(CONTENT_DIR, SCHEMA_DIR, { release: releaseFlags(flag ? ['observatory'] : []) });
    if (!r.bundle) throw new Error(r.errors.join('\n'));
    bundles.set(flag, r.bundle);
  }
  return bundles.get(flag)!;
};
const village = (b: ContentBundle) => readMap('junior-village', b.maps.find((m) => m.id === 'junior-village')!.map);

describe('the trail to the observatory', () => {
  it('is a shut barrier with no name while the flag is off, and no observatory, keeper or plate ships', () => {
    const b = load(false);
    const w = village(b);
    expect(b.maps.map((m) => m.id)).not.toContain('observatory-hill');
    expect(b.maps.map((m) => m.id)).not.toContain('observatory');
    expect(b.npcs.map((n) => n.id)).not.toContain('stella');
    expect(w.objects.filter((o) => o.type === 'door' && o.props.to_map === 'observatory-hill')).toEqual([]);
    // the trail leads up to it, the barrier itself cannot be entered
    expect(canEnter(w, 11, 2)).toBe(true);
    expect(canEnter(w, 11, 1)).toBe(false);
    expect(canEnter(w, 12, 1)).toBe(false);
    expect(JSON.stringify(b.maps)).not.toMatch(/observatory\.png/);
  });
  it('opens into the hill, the dome and the keeper while it is on, with every town shut', () => {
    const b = load(true);
    const w = village(b);
    expect(w.objects.filter((o) => o.type === 'door' && o.props.to_map === 'observatory-hill').map((o) => o.name)).toEqual(['observatory-trail-1', 'observatory-trail-2']);
    expect(canEnter(w, 11, 1)).toBe(true);
    // the barrier stays drawn on the props layer for the world to lift: an open door, unless a
    // preview's password keeps it shut (src/core/previewgate.ts)
    const props = b.maps.find((m) => m.id === 'junior-village')!.map.layers.find((l) => l.name === 'props') as TiledTileLayer;
    expect(props.data[1 * w.width + 11]).not.toBe(0);
    expect(closedGates(w, () => false).size).toBe(2); // the road to Medior City, shut
    expect([...closedGates(w, () => true, true)].sort()).toEqual(['11,1', '12,1']);
    expect(closedGates(w, () => true).size).toBe(0);
    const free = openMaps(b.maps.map((m) => readMap(m.id, m.map)), () => false);
    expect(free.has('observatory-hill')).toBe(true);
    expect(free.has('observatory')).toBe(true);
    const hall = readMap('observatory', b.maps.find((m) => m.id === 'observatory')!.map);
    expect(b.npcs.find((n) => n.id === 'stella')?.spawn).toMatchObject({ map: 'observatory', slot: 'npc-1' });
    expect(objectNamed(hall, 'npc-1')).toBeTruthy();
    // the plate, the screens, the telescope and the cinema screen are there to read
    const hill = readMap('observatory-hill', b.maps.find((m) => m.id === 'observatory-hill')!.map);
    expect(hill.objects.find((o) => o.name === 'sign-observatory')?.props.title).toBe('sign.observatory.label');
    expect(hall.objects.filter((o) => o.type === 'sign').map((o) => o.name).sort()).toEqual(['cinema', 'screen-latency', 'screen-logs', 'screen-traffic', 'screen-uptime', 'telescope']);
  });
  it("a preview build's new game starts on the hill, in front of the dome; without the flag there is no such point", () => {
    expect(previewPoint(load(true).maps, 'observatory')).toEqual({ map: 'observatory-hill', point: 'preview-observatory' });
    expect(previewPoint(load(false).maps, 'observatory')).toBeNull();
  });
  it('a preview with a password starts below the barrier, facing it', () => {
    const b = load(true);
    expect(spawnPoint(b.maps, 'preview-gate')).toEqual({ map: 'junior-village', point: 'preview-gate' });
    const gate = objectNamed(village(b), 'preview-gate')!;
    expect({ x: gate.x, y: gate.y, facing: gate.props.facing }).toEqual({ x: 11, y: 3, facing: 'up' });
  });
});
