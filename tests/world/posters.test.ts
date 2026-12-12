// Posters on the walls (DESIGN.md, A livelier world; Mark, 3 Dec 2026: "the world is still a bit
// empty. poster with descriptions"): 10 to 20 readable posters across the towns, most of them in
// Junior Village, each with a title and a text in English and Dutch, our own jokes, lore and quest
// hints, and never a price.

import { describe, expect, it } from 'vitest';
import { readMap, usableAt } from '../../src/world/grid';
import { HOME_MAPS } from '../../src/core/intro';
import { content } from '../helpers';

// the towns' posters; the two in the player's bedroom (the new-game intro, release flag newGameIntro) are
// furniture with one line each, like the CRT and the bed (tests/world/home.test.ts, the signs in EN and NL)
const posters = () =>
  content().maps.filter((m) => !HOME_MAPS.includes(m.id)).flatMap((m) => {
    const w = readMap(m.id, m.map);
    return w.objects.filter((o) => o.type === 'sign' && o.name.startsWith('poster-')).map((o) => ({ map: m.id, w, o }));
  });

describe('posters', () => {
  it('10 to 20 across the towns, most in Junior Village (free to play)', () => {
    const all = posters();
    expect(all.length).toBeGreaterThanOrEqual(10);
    expect(all.length).toBeLessThanOrEqual(20);
    const per = (map: string) => all.filter((p) => p.map === map).length;
    expect(per('junior-village')).toBeGreaterThan(per('medior-city'));
    expect(per('junior-village')).toBeGreaterThan(per('senior-metropolis'));
    expect(per('medior-city')).toBeGreaterThan(0);
    expect(per('senior-metropolis')).toBeGreaterThan(0);
  });

  it('each one is read by facing it: a sign with a title and a text', () => {
    for (const { map, w, o } of posters()) {
      expect([o.w, o.h], o.name).toEqual([1, 1]);
      expect(usableAt(w, o.x, o.y)?.name, `${map} ${o.name}`).toBe(o.name);
      const id = o.name.replace(/^poster-/, '');
      expect(o.props.title).toBe(`sign.poster.${id}.title`);
      expect(o.props.text).toBe(`sign.poster.${id}.text`);
    }
  });

  it('says something in English and in Dutch, a different text on every poster', () => {
    const { en, nl } = content().locales;
    const seen = new Set<string>();
    for (const { o } of posters()) {
      for (const k of [o.props.title!, o.props.text!]) {
        expect(en[k], k).toBeTruthy();
        expect(nl[k], k).toBeTruthy();
      }
      expect(nl[o.props.text!], o.name).not.toBe(en[o.props.text!]);
      expect(seen.has(en[o.props.text!]!), o.name).toBe(false);
      seen.add(en[o.props.text!]!);
    }
    // nothing in content/locales names a poster that is not on a wall
    const placed = new Set(posters().map((p) => p.o.name.replace(/^poster-/, '')));
    for (const k of Object.keys(en).filter((x) => x.startsWith('sign.poster.'))) expect(placed.has(k.split('.')[2]!), k).toBe(true);
  });

  it('never sells anything: no price, no euro, no supporter unlock', () => {
    const { en, nl } = content().locales;
    for (const { o } of posters()) {
      for (const text of [en[o.props.text!]!, nl[o.props.text!]!, en[o.props.title!]!, nl[o.props.title!]!]) {
        expect(text, o.name).not.toMatch(/€|\beur\b|euro|price|prijs|supporter|unlock|discount|korting|\bsale\b|uitverkoop/i);
      }
    }
  });
});
