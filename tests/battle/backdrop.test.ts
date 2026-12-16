// The battle scene's backdrops (tools/art/backdrop.mjs; DESIGN.md, The battle scene, Backdrops) and the fight from
// the address (src/core/battlelink.ts; docs/how-to/preview.md, A fight from the address).

import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { BATTLE_BACKDROPS } from '../../src/content/types';
import { BACKDROP_PARAM, battleLinks, battleQuest, GATE_POINT, isBarrierDoor, parseBattleLink, TEST_COFFEE, testSave } from '../../src/core/battlelink';
import { townOpen } from '../../src/core/game';
import { barrierFlags, readMaps } from '../../tools/preview/barrier';
import { battleLinksOn } from '../../src/core/flags';
import { newGame } from '../../src/core/save';
import { PALETTE } from '../../src/core/palette';
import { canEnter, objectNamed, openMaps, readMap } from '../../src/world/grid';
import * as art from '../../tools/art/backdrop.mjs';
import { loadContent } from '../../tools/content/load';
import FLAGS from '../../src/core/flags.json';
import { CONTENT_DIR, contentWith, ROOT, SCHEMA_DIR } from '../helpers';

const hex = (d: Uint8Array, i: number): string => `#${[d[i]!, d[i + 1]!, d[i + 2]!].map((v) => v.toString(16).padStart(2, '0')).join('')}`;

describe('the backdrops', () => {
  const schema = JSON.parse(readFileSync(join(ROOT, 'schemas/battle.schema.json'), 'utf8')) as { properties: { backdrop: { enum: string[] } } };
  const stage = readFileSync(join(ROOT, 'src/game/battle/stage/StageBattle.ts'), 'utf8');

  it('the schema, the type, the art script and the scene name the same themes', () => {
    expect(schema.properties.backdrop.enum).toEqual([...BATTLE_BACKDROPS]);
    expect(Object.keys(art.BACKDROPS)).toEqual([...BATTLE_BACKDROPS]);
  });

  it.each([...BATTLE_BACKDROPS])('%s: drawn, committed and shown by the scene with each of its layers', (id) => {
    const files = art.backdropArt().filter(([f]) => f.startsWith(`${art.BACKDROP_DIR}/${id}`));
    expect(files.length).toBeGreaterThan(1);
    for (const [file] of files) {
      expect(existsSync(join(ROOT, file))).toBe(true);
      const layer = file.slice(file.lastIndexOf('/') + 1, -'.png'.length);
      // the scene imports the file and puts it in its BACKDROPS
      expect(stage).toContain(`'../../../../assets/sprites/battle/backdrop/${layer}.png?inline'`);
    }
    expect(stage).toMatch(new RegExp(`\\n  ${id}: \\{ base: `));
  });

  it('every picture is 192 x 96 in palette colours only; a base covers every pixel, a layer leaves most see-through', () => {
    const palette = new Set<string>(Object.values(PALETTE));
    for (const [file, img] of art.backdropArt()) {
      expect([img.width, img.height]).toEqual([art.BD_W, art.BD_H]);
      let opaque = 0;
      for (let i = 0; i < img.data.length; i += 4) {
        if (img.data[i + 3] === 0) continue;
        opaque++;
        expect(palette.has(hex(img.data, i)), `${file}: ${hex(img.data, i)}`).toBe(true);
      }
      const base = !/-(blink|drift)\.png$/.test(file);
      if (base) expect(opaque, file).toBe(art.BD_W * art.BD_H);
      else expect(opaque, file).toBeLessThan((art.BD_W * art.BD_H) / 4);
    }
  });

  it('the Tech Leaders stand in front of their town: the relay hut, the release hall', () => {
    const bundle = contentWith(Object.keys(FLAGS));
    const of = (id: string) => bundle.quests.find((q) => q.id === id)?.battle?.backdrop;
    expect(of('uplink-leader')).toBe('ops');
    expect(of('medior-leader')).toBe('delivery');
  });

  it('the validator refuses a backdrop on a fight that is not on the battle scene', () => {
    const dir = mkdtempSync(join(tmpdir(), 'nines-content-'));
    try {
      cpSync(CONTENT_DIR, dir, { recursive: true });
      // a street battle without moves plays in the war room
      const file = join(dir, 'quests/tabs-vs-spaces/battle.yaml');
      writeFileSync(file, readFileSync(file, 'utf8').replace(/^trigger:/m, 'backdrop: cloud\ntrigger:'));
      expect(loadContent(dir, SCHEMA_DIR, { root: ROOT }).errors.join('\n')).toMatch(/backdrop: only a turn-based fight plays on the battle scene/);
      writeFileSync(file, readFileSync(file, 'utf8').replace('backdrop: cloud', 'backdrop: lava'));
      expect(loadContent(dir, SCHEMA_DIR, { root: ROOT }).errors.join('\n')).toMatch(/backdrop must be equal to one of the allowed values/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('a fight from the address', () => {
  const bundle = contentWith(Object.keys(FLAGS));

  it('is in a preview build with the world map only, never in the website or the apps', () => {
    expect(battleLinksOn(['worldMap'], 'mentorHints')).toBe(true);
    expect(battleLinksOn(['worldMap'], '')).toBe(false);
    expect(battleLinksOn(['mentorHints'], 'mentorHints')).toBe(FLAGS.worldMap === true);
    expect(battleLinksOn([], '')).toBe(false);
  });

  it('reads ?battle= and ?backdrop= and nothing that is not an id', () => {
    expect(parseBattleLink('?battle=hanneke')).toEqual({ battle: 'hanneke' });
    expect(parseBattleLink(`?battle=Selin&${BACKDROP_PARAM}=deploy`)).toEqual({ battle: 'selin', backdrop: 'deploy' });
    expect(parseBattleLink('?battle=selin&backdrop=<b>')).toEqual({ battle: 'selin' });
    expect(parseBattleLink('')).toBeNull();
    expect(parseBattleLink('?battle=../../etc')).toBeNull();
    expect(parseBattleLink('?battle=')).toBeNull();
  });

  it('finds a fight by its opponent or by its quest', () => {
    expect(battleQuest(bundle, 'hanneke')?.id).toBe('uplink-leader');
    expect(battleQuest(bundle, 'uplink-leader')?.id).toBe('uplink-leader');
    expect(battleQuest(bundle, 'marloes')?.id).toBe('medior-leader');
    expect(battleQuest(bundle, 'ingrid')?.id).toBe('rate-limiter-interview');
    expect(battleQuest(bundle, 'nobody')).toBeNull();
    // a build without the world map has no Hanneke to fight
    expect(battleQuest(contentWith([]), 'hanneke')).toBeNull();
  });

  it('lists one fight per opponent, the Tech Leaders and interviewers among them', () => {
    const links = new Map(battleLinks(bundle));
    for (const id of ['hanneke', 'marloes', 'ingrid', 'noor', 'selin', 'kim']) expect(links.has(id), id).toBe(true);
    expect(links.size).toBe(new Set(battleLinks(bundle).map(([npc]) => npc)).size);
  });

  it.each(battleLinks(bundle).map(([npc]) => npc))('%s: the test save stands the player next to the opponent, with the fight taken on', (npc) => {
    const quest = battleQuest(bundle, npc)!;
    const base = newGame('en', 7);
    const g = testSave(bundle, base, quest);
    expect(g.player.map).toBe(quest.quest.start.map);
    const entry = bundle.maps.find((m) => m.id === g.player.map)!;
    const w = readMap(entry.id, entry.map);
    expect(canEnter(w, g.player.x, g.player.y)).toBe(true);
    const spot = w.objects.find((o) => o.name === quest.quest.start.object)!;
    expect(Math.abs(spot.x - g.player.x) + Math.abs(spot.y - g.player.y)).toBe(1);
    expect(g.quests[quest.id]).toBe('active');
    for (const r of quest.quest.requires) expect(g.quests[r]).toBe('done');
    expect(g.intro).toBe('done');
    expect(g.ticks).toBeGreaterThan(0);
    expect(g.earlyPlayer).toBe(true);
    expect(g.bag['coffee']).toBe(TEST_COFFEE);
    // the base game is not changed
    expect(base.quests).toEqual({});
  });

  // Mark, 16 Dec 2026: "For now, just leave the passwords. Tech leaders are not a secret." A link opens its fight
  // without the preview's password; what the password keeps stays kept.
  describe('without the preview\'s password', () => {
    const worlds = bundle.maps.map((m) => readMap(m.id, m.map));

    it('knows the barrier by the same doors as tools/preview/barrier.ts', () => {
      const flags = new Set<string>();
      for (const w of worlds) for (const o of w.objects) if (isBarrierDoor(w, o)) flags.add(o.props['release']!);
      expect([...flags]).toEqual(barrierFlags(readMaps(join(ROOT, 'content', 'maps'))));
      expect(flags.size).toBeGreaterThan(0);
      // the hedge onto Uplink Road is a flagged door on the same map, but no barrier
      const village = worlds.find((w) => w.id === 'junior-village')!;
      expect(village.objects.filter((o) => o.type === 'door' && o.props['to_map'] === 'uplink-road').some((o) => isBarrierDoor(village, o))).toBe(false);
    });

    it.each(battleLinks(bundle).map(([npc]) => npc))('%s: the test save never stands the player past the shut barrier', (npc) => {
      const quest = battleQuest(bundle, npc)!;
      const g = testSave(bundle, newGame('en', 7), quest, { barrierShut: true });
      const reach = openMaps(worlds, (town) => townOpen(g, bundle, town), isBarrierDoor);
      expect(reach.has(g.player.map)).toBe(true);
      // and not on the observatory's side, whichever way the maps are walked
      expect(['observatory-hill', 'observatory']).not.toContain(g.player.map);
      // the fight is still the one taken on
      expect(g.quests[quest.id]).toBe('active');
      // with the barrier open, nothing moves
      const open = testSave(bundle, newGame('en', 7), quest);
      if (reach.has(open.player.map)) expect(g.player).toEqual(open.player);
    });

    it('fights an opponent past the barrier from in front of it; one before it from beside them', () => {
      const stella = testSave(bundle, newGame('en', 7), battleQuest(bundle, 'stella')!, { barrierShut: true });
      const village = worlds.find((w) => w.id === 'junior-village')!;
      const gate = objectNamed(village, GATE_POINT)!;
      expect(stella.player).toEqual({ map: 'junior-village', x: gate.x, y: gate.y, facing: 'up' });
      expect(stella.lastTown).toBe(bundle.roadmap.towns.find((t) => t.map === 'junior-village')?.id ?? newGame('en', 7).lastTown);
      const hanneke = testSave(bundle, newGame('en', 7), battleQuest(bundle, 'hanneke')!, { barrierShut: true });
      expect(hanneke.player.map).toBe('uplink-road');
    });

    it('asks no password, and keeps the mentor hint and the transfer out of the visit', () => {
      const link = readFileSync(join(ROOT, 'src/game/battlelink.ts'), 'utf8');
      expect(link).not.toMatch(/askPassword/);
      expect(link).toMatch(/startLinkVisit\(\)/);
      expect(link).toMatch(/barrierShut: PREVIEW_GATE && barrierShut\(\)/);
      expect(readFileSync(join(ROOT, 'src/game/terminal/wire.ts'), 'utf8')).toMatch(/if \(BATTLE_LINKS && inLinkVisit\(\)\) return Promise\.resolve\(null\);/);
      expect(readFileSync(join(ROOT, 'src/game/ui/install.ts'), 'utf8')).toMatch(/async openTransfer\(\): Promise<void> \{\s*\/\/[^\n]*\n\s*\/\/[^\n]*\n\s*if \(BATTLE_LINKS && inLinkVisit\(\)\)/);
    });
  });
});
