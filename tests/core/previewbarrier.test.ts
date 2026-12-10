// The barrier of a preview with a password (tools/preview/barrier.ts, docs/how-to/preview.md): a build
// with a password needs the barrier's door, so its release flag on. The hints preview of 10 Dec 2026 was
// built without it: the barrier was a wall and the password could never be typed.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { barrierFlags, checkBarrier, readMaps } from '../../tools/preview/barrier';
import { releaseFlags } from '../../src/core/flags';

const ROOT = join(import.meta.dirname, '..', '..');
const maps = readMaps(join(ROOT, 'content', 'maps'));
const on = (release: string[]) => (f: string) => releaseFlags(release)[f] === true;

describe('the barrier of a preview with a password', () => {
  it('is the door to Observatory Hill, behind the flag observatory', () => {
    expect(barrierFlags(maps)).toEqual(['observatory']);
  });
  it('refuses a build whose barrier door is left out', () => {
    expect(() => checkBarrier(maps, on(['mentorHints']))).toThrow(/release flag on/);
    expect(() => checkBarrier(maps, on([]))).toThrow(/observatory/);
    expect(() => checkBarrier(maps, on(['observatory']))).not.toThrow();
    expect(() => checkBarrier(maps, on(['observatory', 'statustower', 'mentorHints']))).not.toThrow();
  });
  it('refuses maps without the spawn point preview-gate', () => {
    expect(() => checkBarrier([], on(['observatory']))).toThrow(/preview-gate/);
  });
  it('can be opened in every preview tools/preview/deploy.sh puts online', () => {
    const script = readFileSync(join(ROOT, 'tools', 'preview', 'deploy.sh'), 'utf8');
    const previews = [...script.matchAll(/^\s*([a-z]+)\) project=([a-z-]+); release=([A-Za-z,]+); start=([A-Za-z]+) ;;$/gm)];
    expect(previews.map((m) => m[1])).toEqual(['observatory', 'statustower', 'hints']);
    for (const [, name, , release, start] of previews) {
      const flags = release!.split(',');
      expect(flags, name).toContain(start);
      expect(() => checkBarrier(maps, on(flags)), name).not.toThrow();
    }
  });
});

describe('the mentor hint in the previews (worker/hints/wrangler.toml)', () => {
  it('answers exactly the previews built with mentorHints, and no production origin', () => {
    const script = readFileSync(join(ROOT, 'tools', 'preview', 'deploy.sh'), 'utf8');
    const withHints = [...script.matchAll(/^\s*[a-z]+\) project=([a-z-]+); release=([A-Za-z,]+); start=[A-Za-z]+ ;;$/gm)]
      .filter((m) => m[2]!.split(',').includes('mentorHints'))
      .map((m) => `https://${m[1]}.pages.dev`);
    expect(withHints).toEqual(['https://nines-observatory-preview.pages.dev', 'https://nines-statustower-preview.pages.dev', 'https://nines-hints-preview.pages.dev']);
    const toml = readFileSync(join(ROOT, 'worker', 'hints', 'wrangler.toml'), 'utf8');
    const origins = /^ALLOWED_ORIGINS = "(.*)"$/m.exec(toml)![1]!.split(',');
    // and the status tower's branch build with the betterstack command (PREVIEW_BRANCH=cli, the demo of 11 Dec 2026)
    expect([...origins].sort()).toEqual([...withHints, 'https://cli.nines-statustower-preview.pages.dev'].sort());
    expect(origins.some((o) => /worldofnines\.com|github\.io/.test(o))).toBe(false);
  });
  it('stays off in production', () => {
    expect(releaseFlags([])['mentorHints']).toBe(false);
  });
});
