// The hint pack the Worker holds (tools/hints/pack.ts): the committed worker/hints/src/hint-pack.json
// is what the content gives, and it carries nothing a hint has no use for.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildPack, packJson, PREVIEW_RELEASE } from '../../tools/hints/pack';
import { content, contentWith, ROOT } from '../helpers';

const FILE = join(ROOT, 'worker', 'hints', 'src', 'hint-pack.json');

describe('the hint pack', () => {
  const pack = buildPack(contentWith(PREVIEW_RELEASE));

  it('is up to date (run node tools/hints/write-pack.mjs after changing a quest)', () => {
    expect(readFileSync(FILE, 'utf8')).toBe(packJson(pack));
  });

  it('has the five eval quests, in both languages, with their static hints', () => {
    for (const id of ['service-down', 'disk-full', 'its-always-dns', 'oom-killed', 'crashloop-config']) {
      for (const lang of ['en', 'nl'] as const) {
        const q = pack.quests[id]![lang];
        expect(q.summary.length, `${id} ${lang}`).toBeGreaterThan(10);
        expect(Object.keys(q.hints).length).toBeGreaterThan(0);
      }
    }
  });

  it("has the observatory's terminal quests (its preview has the mentor hint), pointing at the real CLIs", () => {
    for (const id of ['obs-first-light', 'obs-reading-stars', 'obs-logs-dark', 'obs-night-watch']) expect(Object.keys(pack.quests)).toContain(id);
    const hints = (id: string) => Object.values(pack.quests[id]!.en.hints).join(' ');
    expect(hints('obs-first-light')).toMatch(/gcx dashboards get/);
    expect(hints('obs-logs-dark')).toMatch(/logcli query/);
    expect(hints('obs-night-watch')).toMatch(/promtool test rules/);
    expect(pack.quests['obs-reading-stars']!.en.forbid.length).toBeGreaterThan(0);
  });

  it('leaves out the other release-flagged quests, brand names, sudo passwords and dialogue', () => {
    const text = packJson(pack);
    expect(text).not.toMatch(/grafana|better\s*stack/i);
    expect(Object.keys(pack.quests).filter((id) => id.startsWith('st-'))).toEqual([]);
    const withSudo = content().quests.filter((q) => q.scenario?.sudo?.password).map((q) => q.scenario!.sudo!.password!);
    for (const pw of withSudo) expect(text).not.toContain(`"${pw}"`);
    expect(text).not.toMatch(/"offer\.|"done\.|"npc\./);
  });
});
