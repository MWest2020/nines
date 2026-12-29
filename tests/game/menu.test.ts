// The game's menu as rows (src/game/ui/menu.ts; DESIGN.md, The menu): the flat list of before and the grouped
// pages of the release flag menuGroups (Mark's mail of 23 Dec 2026: "nu gewoon teveel opties").
import { describe, expect, it } from 'vitest';
import { allGroupedRows, backFrom, flatRows, groupedRows, type MenuContext, type MenuRow } from '../../src/game/ui/menu';

const production: MenuContext = { intro: true, phone: false, mentor: false, saveSlots: true, paywall: true, supporter: false, code: false, tester: false };

/** every combination of the context's switches */
function contexts(): MenuContext[] {
  const keys = Object.keys(production) as (keyof MenuContext)[];
  const out: MenuContext[] = [];
  for (let n = 0; n < 1 << keys.length; n++) out.push(Object.fromEntries(keys.map((k, i) => [k, (n & (1 << i)) !== 0])) as unknown as MenuContext);
  return out;
}

describe('the flat menu (menuGroups off)', () => {
  it('is the menu of before: fifteen rows on a desktop in production since the saved games went live', () => {
    expect(flatRows(production)).toEqual(['trail', 'badges', 'wardrobe', 'intro', 'language', 'controls', 'keys', 'work', 'credits', 'licenses', 'privacy', 'saves', 'transfer', 'supporter', 'close']);
  });
  it('adds the rotate tip after Controls on a phone, the mentor hint after it, the test route before Close', () => {
    const rows = flatRows({ ...production, phone: true, mentor: true, tester: true });
    expect(rows.slice(5, 8)).toEqual(['controls', 'rotate', 'mentor']);
    expect(rows.slice(-2)).toEqual(['tester', 'close']);
    expect(rows).toHaveLength(18);
  });
});

describe('the grouped menu (menuGroups on)', () => {
  it('opens on seven rows in production, with the supporter unlock as an eighth until it is bought', () => {
    expect(groupedRows('main', production)).toEqual(['continue', 'trail', 'badges', 'wardrobe', 'saves', 'settings', 'help', 'supporter']);
    expect(groupedRows('main', { ...production, supporter: true })).toEqual(['continue', 'trail', 'badges', 'wardrobe', 'saves', 'settings', 'help']);
  });
  it('keeps the first page short on every build and device: at most nine rows (the test route), one column', () => {
    for (const c of contexts()) expect(groupedRows('main', c).length).toBeLessThanOrEqual(9);
    // HudScene.openMenu: one column while 2 + n x 13 + 14 fits the 172 px canvas (twelve rows, eleven with the save note)
    for (const c of contexts()) for (const p of ['main', 'settings', 'help'] as const) expect(groupedRows(p, c).length).toBeLessThanOrEqual(9);
  });
  it('puts only the switches under Settings, the rest under Help & info, each with Back last', () => {
    expect(groupedRows('settings', { ...production, phone: true, mentor: true })).toEqual(['language', 'controls', 'rotate', 'mentor', 'work', 'back']);
    expect(groupedRows('help', production)).toEqual(['keys', 'intro', 'credits', 'licenses', 'privacy', 'back']);
    expect(groupedRows('help', { ...production, supporter: true })).toEqual(['keys', 'intro', 'credits', 'licenses', 'privacy', 'supporter', 'back']);
  });
  it("an app that takes a code (release flag baziboCode) has Have a code? in Settings before Back, until the gate is passed", () => {
    const app = { ...production, code: true };
    expect(groupedRows('settings', app)).toEqual(['language', 'controls', 'work', 'code', 'back']);
    expect(groupedRows('settings', { ...app, supporter: true })).toEqual(['language', 'controls', 'work', 'back']);
    expect(groupedRows('settings', { ...app, paywall: false })).toEqual(['language', 'controls', 'work', 'back']);
    // never on the first page (not under the purchase), and the website and production builds have none
    expect(groupedRows('main', app)).not.toContain('code');
    expect(allGroupedRows(production).has('code')).toBe(false);
    expect(flatRows(app).slice(-3)).toEqual(['supporter', 'code', 'close']);
    expect(flatRows(production)).not.toContain('code');
  });
  it('offers Transfer progress on the first page in a build without the saved games (they carry a Transfer per slot)', () => {
    expect(groupedRows('main', { ...production, saveSlots: false })).toContain('transfer');
    expect(allGroupedRows(production).has('transfer')).toBe(false);
  });
  it('loses nothing of the flat menu, on any build or device (Close became Resume; Transfer lives in Saved games)', () => {
    for (const c of contexts()) {
      const grouped = allGroupedRows(c);
      const lost = flatRows(c).filter((r) => !grouped.has(r) && r !== 'close' && !(r === 'transfer' && c.saveSlots));
      expect(lost, JSON.stringify(c)).toEqual([]);
      // and shows each row once
      const all = (['main', 'settings', 'help'] as const).flatMap((p) => groupedRows(p, c)).filter((r) => r !== 'back');
      expect(new Set(all).size, JSON.stringify(c)).toBe(all.length);
    }
  });
  it('goes one page up on Back, with the group it came from in focus; on the first page Back closes', () => {
    const main = groupedRows('main', production);
    expect(backFrom('settings', production)).toEqual({ page: 'main', focus: main.indexOf('settings' as MenuRow) });
    expect(backFrom('help', production)).toEqual({ page: 'main', focus: main.indexOf('help' as MenuRow) });
    expect(backFrom('main', production)).toBeNull();
  });
});
