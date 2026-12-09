// A keeper's info screen (src/game/ui/InfoOverlay.ts): the sizes that keep the game's own name the
// most prominent thing on it (Grafana Labs' policy, the observatory plan's rule 3), and the logo at
// the brand page's minimum on-screen size with its clear space.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ROOT } from '../helpers';

const css = readFileSync(join(ROOT, 'src', 'game', 'ui', 'info.css'), 'utf8');
const ts = readFileSync(join(ROOT, 'src', 'game', 'ui', 'InfoOverlay.ts'), 'utf8');
const rule = (sel: string): string => new RegExp(`\\${sel}\\s*\\{([^}]*)\\}`).exec(css)?.[1] ?? '';
const px = (block: string, prop: string): number => Number(new RegExp(`(?:^|;|\\s)${prop}:\\s*(\\d+)px`).exec(block)?.[1] ?? NaN);
const sizes = JSON.parse(`{${/INFO_SIZES = \{([^}]*)\}/.exec(ts)![1]!.replace(/(\w+):/g, '"$1":')}}`) as { title: number; logo: number; clear: number };

describe('the info screen', () => {
  it("keeps the game's name above and larger than the logo, the logo at 24 px with half its height clear", () => {
    expect(px(rule('.ni-game'), 'font-size')).toBe(sizes.title);
    expect(px(rule('.ni-logo'), 'height')).toBe(sizes.logo);
    expect(px(rule('.ni-mark'), 'padding')).toBe(sizes.clear);
    expect(sizes.logo).toBeLessThanOrEqual(sizes.title);
    expect(sizes.logo).toBeGreaterThanOrEqual(24);
    expect(sizes.clear).toBeGreaterThanOrEqual(sizes.logo / 2);
    // the name comes first: in the header, before the body that holds the logo
    expect(ts.indexOf("el('p', 'ni-game'")).toBeLessThan(ts.indexOf("el('img', 'ni-logo')"));
    // a product mark stands with the paragraph about the product, never with the screen's title
    // (the brand page: never use a product mark as your own product's logo)
    expect(ts.indexOf("el('h2', 'ni-title'")).toBeLessThan(ts.indexOf("el('img', 'ni-logo')"));
    expect(ts).toMatch(/i === 0 && info\.logo && info\.logoUrl/);
  });
  it('draws the logo as an image of the file, scaled only (no filter, no recolouring, no cropping)', () => {
    expect(rule('.ni-logo')).toMatch(/width:\s*auto/);
    expect(css).not.toMatch(/filter\s*:|mix-blend|object-fit:\s*cover|clip-path|mask/);
    expect(ts).toMatch(/img\.src = info\.logoUrl/);
  });
  it('opens links as plain links the player taps, with no referrer and no opener', () => {
    expect(ts).toMatch(/a\.rel = 'noopener noreferrer'/);
    expect(ts).not.toMatch(/window\.open|location\s*=|fetch\(/);
  });
});
