// Grafana Labs' trademark policy, as Mark's prompt of 8 Dec 2026 lists it and the observatory plan
// maps it (docs/plans/grafana-observatory.md, section 5): every rule that a test can hold, held here
// on the content as it ships with the release flag observatory on. The rest (how the screens look)
// is in REVIEW.md, with screenshots.

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { ContentBundle, LocaleId } from '../../src/content/types';
import { releaseFlags } from '../../src/core/flags';
import { townOpen } from '../../src/core/game';
import { newGame } from '../../src/core/save';
import { openMaps, readMap } from '../../src/world/grid';
import { loadContent, OUTBOUND_LINKS } from '../../tools/content/load';
import { CONTENT_DIR, ROOT, SCHEMA_DIR } from '../helpers';

/** The attribution, word for word (Mark's prompt: "Add this attribution statement verbatim"). */
export const ATTRIBUTION =
  "The Grafana Labs Marks are trademarks of Grafana Labs, and are used with Grafana Labs' permission. We are not affiliated with, endorsed or sponsored by Grafana Labs or its affiliates.";
/** The documentary's own title, which names the mark as a noun: quoted as a title, never our words. */
const DOCUMENTARY = 'The Story of Grafana';

let cached: ContentBundle | null = null;
const on = (): ContentBundle => {
  if (!cached) {
    const r = loadContent(CONTENT_DIR, SCHEMA_DIR, { release: releaseFlags(['observatory']) });
    if (!r.bundle) throw new Error(r.errors.join('\n'));
    cached = r.bundle;
  }
  return cached;
};

/** Locale keys that come from content behind the flag: flagged NPCs and quests, and the flag's global strings. */
function flaggedKeys(b: ContentBundle): string[] {
  const npcs = b.npcs.filter((n) => n.release === 'observatory').map((n) => `npc.${n.id}.`);
  const quests = b.quests.filter((q) => q.quest.release === 'observatory').map((q) => `quest.${q.id}.`);
  const global = Object.keys(readYamlKeys(join(CONTENT_DIR, 'locales', 'release', 'observatory', 'en.yaml')));
  return Object.keys(b.locales.en).filter((k) => global.includes(k) || [...npcs, ...quests].some((p) => k.startsWith(p)));
}

function readYamlKeys(file: string): Record<string, true> {
  const out: Record<string, true> = {};
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    const m = /^([a-z0-9_.-]+):/.exec(line);
    if (m) out[m[1]!] = true;
  }
  return out;
}

/** Nouns the marks may stand before (adjective use only): English and Dutch, as written in content. */
const GRAFANA_NOUNS = ['Loki', 'Observatory', 'project', 'dashboard', 'dashboards', 'software', 'building', 'gebouw', 'alert', 'alerts', 'panel', 'panels', 'panelen', 'logo', 'Labs', 'documentary', 'documentaire', 'Cloud'];
const LOKI_NOUNS = ['log', 'logs', 'logaggregatie', 'query', 'queries', 'stream', 'streams', 'labels'];

/**
 * What one string does wrong under the policy, or [] when nothing: each use of a mark is the mark as
 * written (capital, never translated, compounded, plural or possessive), followed by a noun; the first
 * use in the string carries ® (each string is a screen of its own: a dialogue page, a sign, a
 * paragraph); "Grafana Labs" is the company's name and needs none. The attribution and the
 * documentary's title are quoted as they are; a domain name (grafana.com) is an address, not a use.
 */
export function policyProblems(text: string): string[] {
  const problems: string[] = [];
  // a command name (the CLI grafanactl, typed as a command) and an API group (dashboard.grafana.app) are
  // nominative names of things, like the domain: not a use of the mark (REVIEW.md, Trademark checklist)
  const t = text.split(ATTRIBUTION).join(' ').split(DOCUMENTARY).join(' ').replace(/\bgrafana\.com(\/[a-z0-9/-]*)?/g, ' ').replace(/(?<![\w-])grafanactl(?![\w-])/g, ' ').replace(/\b(?:[a-z]+\.)?grafana\.app\b/g, ' ').replace(/\bdatasources loki\b/g, ' ');
  for (const [mark, nouns] of [['Grafana', GRAFANA_NOUNS], ['Loki', LOKI_NOUNS]] as const) {
    let first = true;
    // no letter, digit or hyphen before it either: MijnGrafana, open-source-Grafana are compounds
    // (a capital mark inside a word or after a hyphen; a word that merely holds the letters, such as
    // "blokindeling", is no use of the mark)
    for (const m of [...t.matchAll(new RegExp(`(?<![\\p{L}\\p{N}_-])${mark}\\S*`, 'giu')), ...t.matchAll(new RegExp(`[\\p{L}\\p{N}_]+-?${mark}\\S*|(?<=\\s)-${mark}\\S*`, 'gu'))].sort((a, b) => a.index! - b.index!)) {
      const word = m[0];
      const after = t.slice(m.index! + word.length).match(/^\s+([A-Za-zÀ-ÿ-]+)/)?.[1] ?? '';
      const bare = word.replace(/[.,:;!?)"]+$/, '');
      if (!word.toLowerCase().startsWith(mark.toLowerCase())) {
        problems.push(`"${word}": the mark is never part of a compound`);
        continue;
      }
      if (!new RegExp(`^${mark}®?$`).test(bare)) {
        problems.push(`"${word}": the mark exactly as written (${mark} or ${mark}®), never lower case, plural, possessive, hyphenated or compounded`);
        continue;
      }
      if (bare !== word || !nouns.includes(after)) problems.push(`"${word} ${after}": ${mark} is an adjective before a noun (${nouns.join(', ')})`);
      const company = mark === 'Grafana' && after === 'Labs';
      if (first && !company && !bare.endsWith('®')) problems.push(`"${word} ${after}": the first use in a screen is ${mark}®`);
      if (!company) first = false;
    }
  }
  // no sponsorship (Mark's prompt, 6): never sponsored, partner or official, in English or Dutch
  const sponsor = /\b(sponsor\w*|partner\w*|official\w*|endorse\w*|affiliat\w*|certif\w*|powered\s+by|approved|authori[sz]ed|gesponsord\w*|officie\w*|onderschre\w*|aanbevolen\s+door|samenwerking|erkend\w*|goedgekeurd|gecertific\w*|mogelijk\s+gemaakt\s+door)\b/i.exec(t);
  if (sponsor) problems.push(`"${sponsor[0]}": nothing may say or suggest sponsorship, partnership, certification or an official tie`);
  // Grafana Labs' other marks (Tempo®, Mimir, Pyroscope, Faro, k6, OnCall) are not used here: a new
  // one needs its own rule (a ™ mark carries its symbol on every use) before it appears
  const other = /\b(Tempo|Mimir|Pyroscope|Faro|OnCall)\b|\bk6\b/.exec(t);
  if (other) problems.push(`"${other[0]}": another Grafana Labs mark, not covered by this check yet`);
  return problems;
}

describe('the policy check itself', () => {
  it('accepts adjective use with ® first, and the quoted exceptions', () => {
    expect(policyProblems('The Grafana® Observatory has Grafana dashboards.')).toEqual([]);
    expect(policyProblems('Loki® logs, then more Loki logs.')).toEqual([]);
    expect(policyProblems(`Credits: ${ATTRIBUTION}`)).toEqual([]);
    expect(policyProblems(`A documentary: ${DOCUMENTARY}. More at grafana.com.`)).toEqual([]);
    expect(policyProblems('Made by Grafana Labs. Grafana® software is open source.')).toEqual([]);
    // command names and API groups, as typed in the terminal, name the tool, not the product
    expect(policyProblems('grafanactl resources pull, or gcx; the apiVersion is dashboard.grafana.app/v1.')).toEqual([]);
    expect(policyProblems("gcx datasources loki query '{app=\"x\"}' asks the log store")).toEqual([]);
    expect(policyProblems('the loki store')).not.toEqual([]);
    expect(policyProblems('grafanactls are old')).not.toEqual([]);
    expect(policyProblems('the Grafanactl tool')).not.toEqual([]);
  });
  it('refuses a noun, a verb, a plural, a possessive, lower case, compounds and a missing ®', () => {
    expect(policyProblems('Open Grafana® now.')).not.toEqual([]);
    expect(policyProblems("Grafana®'s dashboards")).not.toEqual([]);
    expect(policyProblems('two Grafanas')).not.toEqual([]);
    expect(policyProblems('grafana® dashboards')).not.toEqual([]);
    expect(policyProblems('het Grafana®-dashboard')).not.toEqual([]);
    expect(policyProblems('Grafana dashboards')).not.toEqual([]);
    expect(policyProblems('Grafana® dashboards and Loki logs')).not.toEqual([]);
    expect(policyProblems('Grafana® dashboards, Loki® logs')).toEqual([]);
    expect(policyProblems('MijnGrafana® dashboards')).not.toEqual([]);
    expect(policyProblems('open-source-Grafana® software')).not.toEqual([]);
    expect(policyProblems('my_Grafana® dashboards')).not.toEqual([]);
    expect(policyProblems('De blokindeling van Grafana® dashboards.')).toEqual([]);
    expect(policyProblems('Grafana® Loki® log aggregation, then Loki logs.')).toEqual([]);
    expect(policyProblems('Grafana® dashboards and Tempo traces')).not.toEqual([]);
  });
  it('refuses sponsorship words, but not inside the attribution', () => {
    expect(policyProblems('An official Grafana® dashboard.')).not.toEqual([]);
    expect(policyProblems('Our partner made the Grafana® building.')).not.toEqual([]);
    expect(policyProblems('Gesponsord door iemand.')).not.toEqual([]);
    for (const s of ['We are affiliated with Grafana Labs.', 'Powered by Grafana® dashboards.', 'Certified Grafana® dashboards.', 'In samenwerking met Grafana Labs.']) expect(policyProblems(s), s).not.toEqual([]);
    expect(policyProblems(ATTRIBUTION)).toEqual([]);
  });
});

describe("Grafana Labs' trademark policy, on the flagged content", () => {
  it('there is flagged content to check, in both languages', () => {
    expect(flaggedKeys(on()).length).toBeGreaterThan(10);
  });
  it('rules 1, 2 and 8: every flagged string uses the marks as adjectives, ® first, no sponsorship', () => {
    const bad: string[] = [];
    for (const l of ['en', 'nl'] as LocaleId[]) {
      for (const k of flaggedKeys(on())) for (const p of policyProblems(on().locales[l][k]!)) bad.push(`${l} ${k}: ${p}`);
    }
    expect(bad).toEqual([]);
  });
  it('rule 1: the building keeps its English name in Dutch (the mark is never translated or compounded)', () => {
    expect(on().locales.nl['sign.observatory.label']).toBe('Grafana® Observatory');
    expect(on().locales.en['sign.observatory.label']).toBe('Grafana® Observatory');
  });
  it('rule 6: the info screen and the credits carry the attribution word for word, in both languages', () => {
    const keepers = on().npcs.filter((n) => n.info);
    expect(keepers.map((n) => n.id)).toEqual(['stella']);
    for (const n of keepers) for (const l of ['en', 'nl'] as LocaleId[]) expect(on().locales[l][`npc.${n.id}.${n.info!.attribution}`]).toBe(ATTRIBUTION);
    // the credits screen lists every keeper's attribution (src/game/ui/CreditsScene.ts)
    expect(readFileSync(join(ROOT, 'src', 'game', 'ui', 'CreditsScene.ts'), 'utf8')).toMatch(/npc\.info\.attribution/);
  });
  it('rule 7: links go to grafana.com only, from the flagged keeper only, and every mark link to the homepage', () => {
    expect(OUTBOUND_LINKS['observatory']).toEqual(['https://grafana.com/', 'https://grafana.com/story-of-grafana/']);
    const links = on().npcs.flatMap((n) => (n.info?.links ?? []).map((l) => ({ npc: n, ...l })));
    expect(links.length).toBeGreaterThan(0);
    for (const l of links) {
      expect(l.npc.release).toBe('observatory');
      expect(OUTBOUND_LINKS['observatory']).toContain(l.url);
    }
    // a link whose text names the mark goes to the homepage (the documentary has its own page)
    for (const l of links) if (/grafana/i.test(on().locales.en[`npc.${l.npc.id}.${l.text}`]!)) expect(l.url).toBe('https://grafana.com/');
  });
  it('the documentary: a text card and a link to its own page, no footage, no embed, no download', () => {
    const stella = on().npcs.find((n) => n.id === 'stella')!;
    expect(stella.info!.card!.link.url).toBe('https://grafana.com/story-of-grafana/');
    expect(on().locales.en[`npc.stella.${stella.info!.card!.title}`]).toBe('The Story of Grafana');
    // the card's link names no mark (a link in the mark's name goes to the homepage)
    for (const l of ['en', 'nl'] as LocaleId[]) expect(on().locales[l][`npc.stella.${stella.info!.card!.link.text}`]).not.toMatch(/Grafana/);
    // nothing of the film is in the repository or the bundle: no media file in the flagged folders,
    // no video or audio anywhere in content, no frame or embed in the info screen's code
    const media = /\.(mp4|webm|mov|m4v|mkv|avi|ogv|mp3|ogg|wav|m4a|aac|flac|gif|apng)$/i;
    // the flagged folders hold exactly what they should: YAML, Stella's sprite, the logo and its note
    const flagged = [...on().quests.filter((q) => q.quest.release === 'observatory').map((q) => join(CONTENT_DIR, 'quests', q.id)), join(CONTENT_DIR, 'npcs', 'stella'), join(ROOT, 'assets', 'brand')];
    const expected = /(\.ya?ml|npcs\/stella\/stella\.png|assets\/brand\/grafana\/(grafana-spiral-orange\.svg|SOURCE\.txt))$/;
    expect(flagged.flatMap(walk).map((f) => relative(ROOT, f).split('\\').join('/')).filter((f) => !expected.test(f))).toEqual([]);
    // no video or audio anywhere in the repository (node_modules and build output aside)
    const repo = (dir: string): string[] => readdirSync(dir).flatMap((n) => (['node_modules', '.git', 'test-results', 'dist', 'dist-site', 'android'].includes(n) ? [] : statSync(join(dir, n)).isDirectory() ? repo(join(dir, n)) : [join(dir, n)]));
    expect(repo(ROOT).filter((f) => media.test(f)).map((f) => relative(ROOT, f))).toEqual([]);
    expect(JSON.stringify(on())).not.toMatch(/\.(mp4|webm|m3u8|mov)\b|youtube|vimeo/i);
    expect(readFileSync(join(ROOT, 'src', 'game', 'ui', 'InfoOverlay.ts'), 'utf8')).not.toMatch(/iframe|<video|createElement\('video'\)|createElement\('audio'\)/);
  });
  it('rule 5: the logo is only on a keeper in a place that needs no town, no gate and no unlock', () => {
    const b = on();
    const worlds = b.maps.map((m) => readMap(m.id, m.map));
    // every town shut, every gate closed: what is still reachable needs no supporter unlock either
    const free = openMaps(worlds, () => false);
    const logos = b.npcs.filter((n) => n.info?.logo);
    expect(logos.length).toBe(1);
    for (const n of logos) {
      expect(free.has(n.spawn.map)).toBe(true);
      expect(n.spawn.map).toBe('observatory');
    }
    // the observatory belongs to Junior Village, the free town: reachable on a new game, no gate won
    const g = newGame('en', 1);
    expect(townOpen(g, b, 'junior', true)).toBe(true);
    // and the logo is on nothing else: no map, no quest, no other npc names it
    expect(JSON.stringify({ ...b, npcs: b.npcs.filter((n) => !n.info) })).not.toMatch(/brand\/grafana/);
  });
  it("rule 4: the marks are not in the game's name, URL, metadata, store listing, website or app manifest", () => {
    const files = [join(ROOT, 'index.html'), join(ROOT, 'package.json'), join(ROOT, 'capacitor.config.ts'), join(ROOT, 'PLAY_STORE.md'), ...walk(join(ROOT, 'web')), ...walk(join(ROOT, 'site')), ...walk(join(ROOT, 'android', 'app', 'src', 'main', 'res', 'values')), join(ROOT, 'android', 'app', 'src', 'main', 'AndroidManifest.xml')];
    const text = files.filter((f) => /\.(html|json|ts|mjs|js|css|md|xml)$/.test(f));
    expect(text.length).toBeGreaterThan(5);
    const hits = text.filter((f) => /grafana|\bloki\b/i.test(readFileSync(f, 'utf8'))).map((f) => relative(ROOT, f));
    expect(hits).toEqual([]);
    // the flag and the folders that hold the content have neutral names
    expect(Object.keys(releaseFlags([])).join(' ')).not.toMatch(/grafana|loki/i);
  });
});

const walk = (dir: string): string[] => readdirSync(dir).flatMap((n) => (statSync(join(dir, n)).isDirectory() ? walk(join(dir, n)) : [join(dir, n)]));
