// worldofnines.com (web/, docs/how-to/site.md): the hero terminal shows what the game really
// prints, the pixel font is a valid font file, both languages have the same pages and words, and
// the built site links only to itself and loads nothing from elsewhere.

import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { run, saveFile } from '../src/sim/session';
// @ts-expect-error plain ES modules without types
import { build } from '../web/build.mjs';
// @ts-expect-error plain ES modules without types
import { COPY, LOCALES, PLAY_STORE, ROUTES } from '../web/copy.mjs';
// @ts-expect-error plain ES modules without types
import { ttf, woff } from '../tools/site/pixel-font.mjs';
// @ts-expect-error plain ES modules without types
import { GLYPHS } from '../tools/store/draw-store.mjs';
import { content, ROOT, session } from './helpers';
import { SUPPORTER_PRICE } from '../src/core/paywall';

type Step = { cmd: string; out: string[]; save?: { path: string; content: string } };
type Scene = { quest: string; host: string; steps: Step[] };
const hero = JSON.parse(readFileSync(join(ROOT, 'web', 'hero.json'), 'utf8')) as { scenes: Scene[] };

describe('the hero terminal', () => {
  for (const scene of hero.scenes) {
    it(`${scene.quest}: every output is what the simulator prints`, () => {
      const q = content().quests.find((x) => x.id === scene.quest);
      expect(q?.scenario?.host).toBe(scene.host);
      const s = session(q!.scenario!);
      let won = false;
      for (const st of scene.steps) {
        const r = run(s, st.cmd);
        expect(r.out, st.cmd).toEqual(st.out);
        if (st.save) saveFile(s, st.save.path, st.save.content);
        won = r.won;
      }
      // the first two quests are played to the end; the third stops at the cause
      if (scene.quest !== 'crashloop-config') expect(won).toBe(true);
    });
  }
});

describe('the pixel font', () => {
  it('is a TrueType font with every glyph of the game font, wrapped as WOFF', () => {
    const font: Buffer = ttf();
    expect(font.readUInt32BE(0)).toBe(0x00010000);
    const tables = new Map<string, number>();
    for (let i = 0; i < font.readUInt16BE(4); i++) tables.set(font.subarray(12 + i * 16, 16 + i * 16).toString('latin1'), font.readUInt32BE(12 + i * 16 + 8));
    expect([...tables.keys()].sort()).toEqual(['OS/2', 'cmap', 'glyf', 'head', 'hhea', 'hmtx', 'loca', 'maxp', 'name', 'post']);
    const maxp = tables.get('maxp')!;
    const singles = [...(GLYPHS as Map<string, string[]>).keys()].filter((k) => [...k].length === 1);
    expect(font.readUInt16BE(maxp + 4)).toBe(singles.length + 1); // plus .notdef
    // the whole-font checksum, as head.checkSumAdjustment makes it
    let sum = 0;
    const padded = Buffer.concat([font, Buffer.alloc((4 - (font.length % 4)) % 4)]);
    for (let i = 0; i < padded.length; i += 4) sum = (sum + padded.readUInt32BE(i)) >>> 0;
    expect(sum).toBe(0xb1b0afba);
    const w: Buffer = woff(font);
    expect(w.subarray(0, 4).toString('latin1')).toBe('wOFF');
    expect(w.readUInt32BE(8)).toBe(w.length);
  });
});

describe('the words', () => {
  const shape = (v: unknown): unknown =>
    Array.isArray(v) ? v.map(shape) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, shape(x)])) : typeof v;

  it('English and Dutch have the same keys, lists and lengths', () => {
    expect(shape(COPY.nl)).toEqual(shape(COPY.en));
  });

  it('use the brand line and keep the old slogan and privacy selling points out (Mark, 28 Nov 2026)', () => {
    const all = JSON.stringify(COPY);
    expect(COPY.en.home.tagline).toBe('A terminal-powered RPG');
    expect(/junior (to|naar|tot) senior/i.test(all)).toBe(false);
    expect(/tracking|trackers?\b|volgen van|privacyvriendelijk|internet ?permission|internetpermissie/i.test(all)).toBe(false);
  });
});

describe('the built site', () => {
  const out = mkdtempSync(join(tmpdir(), 'nines-site-'));
  afterAll(() => rmSync(out, { recursive: true, force: true }));
  // build() throws on a broken internal link, an image without alt text or a remote resource
  const r = build({ out, game: false });
  const page = (p: string) => readFileSync(join(out, p.endsWith('/') ? `${p}index.html` : p), 'utf8');

  it('has every page in both languages, each pointing at the other', () => {
    for (const route of Object.values(ROUTES) as Record<string, string>[]) {
      for (const l of LOCALES as string[]) {
        const html = page(route[l]!);
        expect(html).toContain(`<html lang="${l}">`);
        for (const other of LOCALES as string[]) expect(html).toContain(`hreflang="${other}" href="https://worldofnines.com${route[other]}"`);
        expect(html).toContain(`<link rel="canonical" href="https://worldofnines.com${route[l]}">`);
      }
    }
  });

  it('carries the crawler files, the card images, the icons and Cloudflare Pages settings', () => {
    expect(page('/sitemap.xml')).toContain('<loc>https://worldofnines.com/nl/voor-organisaties/</loc>');
    expect(page('/robots.txt')).toContain('Sitemap: https://worldofnines.com/sitemap.xml');
    expect(page('/_redirects')).toContain('/privacy.html /privacy/ 301');
    expect(page('/_headers')).toContain('/assets/*');
    // file names in the contribute tree are text, not markup
    expect(page('/contribute/')).toContain('<dt>&lt;name&gt;.png</dt>');
    for (const f of ['/card-en.png', '/card-nl.png', '/favicon.ico', '/apple-touch-icon.png', '/404.html']) expect(r.files.has(f), f).toBe(true);
    const card = r.files.get('/card-en.png') as Buffer;
    expect([card.readUInt32BE(16), card.readUInt32BE(20)]).toEqual([1200, 630]);
  });

  it('puts the player first and has a page for organisations, schools and companies (Mark, 30 Nov 2026, #58)', () => {
    expect(page('/')).toContain('Join the world of Nines');
    expect(page('/nl/')).toContain('Stap in de wereld van Nines');
    expect(page('/for-organisations/')).toMatch(/in-house academy/);
    expect(page('/nl/voor-organisaties/')).toMatch(/bedrijfsacademie/);
    for (const p of ['/for-organisations/', '/nl/voor-organisaties/']) expect(page(p)).toMatch(/Please ask us first|Vraag het ons eerst/);
    // old links keep working
    expect(page('/_redirects')).toContain('/for-schools/ /for-organisations/ 301');
    expect(page('/_redirects')).toContain('/nl/voor-scholen/ /nl/voor-organisaties/ 301');
    expect(page('/')).not.toContain('For schools<');
  });

  it('links Android players to the Play listing with just "Android app", nothing more (Mark, 6 and 7 Dec 2026)', () => {
    const play = 'https://play.google.com/store/apps/details?id=work.westerweel.nines';
    expect(PLAY_STORE).toBe(play);
    // the whole box is one link with one label: no price note, no extra line, no app FAQ ("clutter, noise")
    expect(page('/')).toContain(`<a class="gplay" href="${play}" rel="noopener"><span class="gplay-label">Android app</span></a>`);
    expect(page('/nl/')).toContain(`<a class="gplay" href="${play}" rel="noopener"><span class="gplay-label">Android-app</span></a>`);
    for (const [path, buf] of r.files as Map<string, Buffer>) {
      if (!path.endsWith('.html') || path.startsWith('/play/')) continue;
      const html = buf.toString('utf8');
      expect(html, path).not.toMatch(/coming to google play|binnenkort op google play|in testing|testfase|early access/i);
      expect(html, path).not.toContain('gplay-note');
      expect(html, path).not.toMatch(/Is there an app\?|Is er een app\?/);
    }
  });

  it('every page ends on © 2026 westerweel.work, linked (Mark, 4 Dec 2026)', () => {
    for (const [path, buf] of r.files as Map<string, Buffer>) {
      if (!path.endsWith('.html') || path.startsWith('/play/')) continue;
      expect(buf.toString('utf8'), path).toContain('<p class="foot-copy">© 2026 <a href="https://westerweel.work">westerweel.work</a></p>');
    }
  });

  it('loads its own files only: a strict CSP on every page and no third-party hosts', () => {
    for (const [path, buf] of r.files as Map<string, Buffer>) {
      if (!path.endsWith('.html')) continue;
      const html = buf.toString('utf8');
      expect(html, path).toContain(`content="default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; font-src 'self';`);
      expect(html, path).not.toMatch(/googletagmanager|google-analytics|plausible|cloudflareinsights|fonts\.googleapis|fonts\.gstatic|cdn\./i);
    }
  });

  it('the privacy pages carry the text of site/privacy.html, the file the game ships', () => {
    const src = readFileSync(join(ROOT, 'site', 'privacy.html'), 'utf8');
    expect(page('/privacy/')).toContain('loads its own files from the site it is served from and nothing else');
    expect(page('/nl/privacy/')).toContain('laadt alleen zijn eigen bestanden');
    expect(src).toContain('Cloudflare Pages');
  });
  it('the privacy pages keep the sections of release flags on in production and leave out the rest, as the game does', () => {
    const src = readFileSync(join(ROOT, 'site', 'privacy.html'), 'utf8');
    const flags = JSON.parse(readFileSync(join(ROOT, 'src', 'core', 'flags.json'), 'utf8')) as Record<string, boolean>;
    expect(src).toContain('<!-- release:mentorHints -->');
    expect(src).toContain('<!-- release:newGameIntro -->');
    for (const p of ['/privacy/', '/nl/privacy/']) {
      expect(page(p)).not.toMatch(/release:/i);
      // the mentor hint (off): not a word of it
      expect(flags.mentorHints).toBe(false);
      expect(page(p)).not.toMatch(/anthropic|claude/i);
    }
    // the new-game intro (on since 12 Dec 2026): its answers and where they stay, as the game's own copy says
    const intro = flags.newGameIntro === true;
    expect(page('/privacy/').includes('The new-game intro asks your name')).toBe(intro);
    expect(page('/nl/privacy/').includes('De intro van een nieuw spel vraagt je naam')).toBe(intro);
  });
});

describe('the supporter gate notice (src/core/paywall.json, announce)', () => {
  const html = (paywall?: unknown) => {
    const out = mkdtempSync(join(tmpdir(), 'nines-site-notice-'));
    try {
      const r = build({ out, game: false, ...(paywall ? { paywall } : {}) });
      return { en: (r.files.get('/index.html') as Buffer).toString('utf8'), nl: (r.files.get('/nl/index.html') as Buffer).toString('utf8') };
    } finally {
      rmSync(out, { recursive: true, force: true });
    }
  };
  const flags = { enabled: false, announce: true, announceDate: { en: '6 December 2026', nl: '6 december 2026' }, price: '€1', introPrice: true, productId: 'supporter_unlock' };

  it('is off today: no notice on the site', () => {
    expect(html().en).not.toContain('class="notice"');
  });
  it('a week before: a line on every page in both languages, with the date and the price', () => {
    const on = html(flags);
    expect(on.en).toContain('From 6 December 2026, everything after Junior Village asks a one-time supporter unlock of €1');
    expect(on.nl).toContain('Vanaf 6 december 2026 vraagt alles na Junior Village een eenmalige supporter-unlock van €1');
    // gone again once the gate itself is on, and refused without a date
    expect(html({ ...flags, enabled: true }).en).not.toContain('class="notice"');
    expect(() => html({ ...flags, announceDate: { en: '', nl: '' } })).toThrow(/announceDate/);
  });
});

describe('the FAQ names the supporter price as the game has it (Mark, 3 Dec 2026: €1 for now)', () => {
  it('both languages: the introductory price, €1, no other price', () => {
    const free = (l: 'en' | 'nl') => (COPY[l].home.faq as [string, string][])[0]![1];
    expect(SUPPORTER_PRICE).toBe('€1');
    expect(free('en')).toContain('an introductory price of €1 for now');
    expect(free('nl')).toContain('een tijdelijke introductieprijs van € 1');
    for (const l of ['en', 'nl'] as const) expect(free(l)).not.toMatch(/4[.,]99/);
  });
});
