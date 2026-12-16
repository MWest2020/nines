// Better Stack's name in the status tower (REVIEW-betterstack.md). Better Stack has not approved any use
// of its name or marks yet (Mark's mail of 9 Dec 2026: they review and approve every use), so until they
// do: the name as plain text, spelt as they spell it, only behind the release flag statustower, only on
// the tower's plate and sign, its keeper's info screen and the credits; never a logo, a link, a ® or ™,
// a possessive, or any word that suggests a partnership, sponsorship or approval. The quests never name
// the company: they name only the command `betterstack`, the simulated command-line tool (Mark, 10 Dec
// 2026: "same for betterstack"; src/sim/shell/towercli.ts), in lower case as the real tool is typed, a
// nominative use of the tool's name (REVIEW-betterstack.md). Their own terms (betterstack.com/terms)
// give no licence to use the marks.

import { readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { ContentBundle, LocaleId } from '../../src/content/types';
import { releaseFlags } from '../../src/core/flags';
import { townOpen } from '../../src/core/game';
import { newGame } from '../../src/core/save';
import { openMaps, readMap } from '../../src/world/grid';
import { BRAND_LOGOS, loadContent, OUTBOUND_LINKS } from '../../tools/content/load';
import { CONTENT_DIR, ROOT, SCHEMA_DIR } from '../helpers';

/** The attribution, word for word, the same in both languages (Better Stack approves it, or changes it). */
export const BS_ATTRIBUTION =
  'Better Stack is a trademark of its owner. It is used here only to describe the kind of tools this building is about. World of Nines is not affiliated with, endorsed or sponsored by Better Stack.';

let cached: ContentBundle | null = null;
const on = (): ContentBundle => {
  if (!cached) {
    const r = loadContent(CONTENT_DIR, SCHEMA_DIR, { release: releaseFlags(['observatory', 'statustower']) });
    if (!r.bundle) throw new Error(r.errors.join('\n'));
    cached = r.bundle;
  }
  return cached;
};

/** What one string does wrong with the name, or [] when nothing. */
export function nameProblems(text: string): string[] {
  const problems: string[] = [];
  const t = text.split(BS_ATTRIBUTION).join(' ');
  for (const m of t.matchAll(/better[\s_-]*stack\S*/gi)) {
    const word = m[0].replace(/[.,:;!?)"]+$/, '');
    // the command, typed as the tool is typed: `betterstack`, `betterstack monitor list`
    if (word === 'betterstack' && m.index !== undefined && /^betterstack(\s|$|[.,:;)])/.test(t.slice(m.index))) continue;
    if (word !== 'Better Stack') problems.push(`"${m[0]}": the name exactly as Better Stack writes it, plain: Better Stack (no ®/™, no possessive, no compound, no other spelling)`);
  }
  const claim = /\b(sponsor\w*|partner\w*|official\w*|endorse\w*|affiliat\w*|certif\w*|powered\s+by|approved|authori[sz]ed|in\s+association|gesponsord\w*|officie\w*|samenwerking|partnerschap|erkend\w*|goedgekeurd|gecertific\w*|mogelijk\s+gemaakt\s+door)\b/i.exec(t);
  if (claim) problems.push(`"${claim[0]}": nothing may say or suggest a partnership, sponsorship, approval or official tie`);
  return problems;
}

/** Locale keys from content behind the flag: the keeper, the quests and the flag's global strings. */
function flaggedKeys(b: ContentBundle): string[] {
  const npcs = b.npcs.filter((n) => n.release === 'statustower').map((n) => `npc.${n.id}.`);
  const quests = b.quests.filter((q) => q.quest.release === 'statustower').map((q) => `quest.${q.id}.`);
  return Object.keys(b.locales.en).filter((k) => k.startsWith('sign.statustower.') || k.startsWith('sign.tower-ridge.') || k.startsWith('tester.place.statustower') || k.startsWith('tester.feature.st-') || [...npcs, ...quests].some((p) => k.startsWith(p)));
}

describe('the name check itself', () => {
  it('accepts the name as written, the command as typed, and the attribution', () => {
    expect(nameProblems('The Better Stack Status Tower.')).toEqual([]);
    expect(nameProblems('Start with betterstack monitor list. Then betterstack --help.')).toEqual([]);
    expect(nameProblems(BS_ATTRIBUTION)).toEqual([]);
  });
  it('refuses other spellings, symbols, possessives and claims', () => {
    for (const s of ['BetterStack tower', 'Betterstack', 'BETTERSTACK monitor list', 'betterstack®', "betterstack's tool", 'betterstack-cli', 'better stack', 'Better Stack®', 'Better Stack™ tower', "Better Stack's tower", 'Better-Stack', 'An official tower', 'In partnership with someone', 'Sponsored by them', 'Approved tools', 'In samenwerking met hen']) {
      expect(nameProblems(s), s).not.toEqual([]);
    }
  });
});

describe("Better Stack's name, on the flagged content", () => {
  it('there is flagged content, and the name appears only where it may: the plate, the sign, the keeper', () => {
    const keys = flaggedKeys(on());
    expect(keys.length).toBeGreaterThan(20);
    // the company's name, as prose
    const naming = Object.keys(on().locales.en).filter((k) => /better\s+stack/i.test(on().locales.en[k]!) || /better\s+stack/i.test(on().locales.nl[k] ?? ''));
    expect(naming.sort()).toEqual(['npc.uma.info.attribution', 'npc.uma.info.cli', 'npc.uma.info.headless', 'npc.uma.info.title', 'npc.uma.info.tower', 'sign.statustower.label', 'sign.statustower.text']);
    // the command's name: only in flagged content (the quests, Uma, the help line of the flag's locale)
    const command = Object.keys(on().locales.en).filter((k) => /betterstack/i.test(on().locales.en[k]!) || /betterstack/i.test(on().locales.nl[k] ?? ''));
    expect(command.length).toBeGreaterThan(10);
    for (const k of command) expect(k.startsWith('quest.st-') || k.startsWith('npc.uma.') || k === 'help.betterstack', k).toBe(true);
  });
  it('every flagged string writes the name plainly and claims nothing, in both languages', () => {
    const bad: string[] = [];
    for (const l of ['en', 'nl'] as LocaleId[]) for (const k of flaggedKeys(on())) for (const p of nameProblems(on().locales[l][k]!)) bad.push(`${l} ${k}: ${p}`);
    expect(bad).toEqual([]);
  });
  it('the quests never name the company, only the command: they are about the practice, not the product', () => {
    const quests = Object.keys(on().locales.en).filter((k) => k.startsWith('quest.st-'));
    expect(quests.length).toBeGreaterThan(20);
    for (const l of ['en', 'nl'] as LocaleId[]) {
      for (const k of quests) {
        expect(on().locales[l][k], `${l} ${k}`).not.toMatch(/better\s+stack/i);
        expect(nameProblems(on().locales[l][k]!), `${l} ${k}`).toEqual([]);
      }
    }
    // nor do their machines, beyond the command: no file, monitor, log line or status page names the company
    const machines = JSON.stringify(on().quests.filter((q) => q.id.startsWith('st-')).map((q) => q.scenario));
    expect(machines).not.toMatch(/better\s+stack/i);
    expect(machines.replace(/betterstack(?=[\s"',)])/g, '')).not.toMatch(/better[\s_-]*stack/i);
  });
  it('the keeper: an info screen with text and the attribution word for word, no logo, no link', () => {
    const uma = on().npcs.find((n) => n.id === 'uma')!;
    expect(uma.release).toBe('statustower');
    expect(uma.info?.logo).toBeUndefined();
    expect(uma.info?.links ?? []).toEqual([]);
    expect(uma.info?.card).toBeUndefined();
    for (const l of ['en', 'nl'] as LocaleId[]) expect(on().locales[l][`npc.uma.${uma.info!.attribution}`]).toBe(BS_ATTRIBUTION);
    expect(OUTBOUND_LINKS['statustower'] ?? []).toEqual([]);
    expect(BRAND_LOGOS['statustower'] ?? []).toEqual([]);
  });
  it('no file of theirs: no brand folder, no logo anywhere in the repository', () => {
    const repo = (dir: string): string[] => readdirSync(dir).flatMap((n) => (['node_modules', '.git', 'test-results', 'dist', 'dist-site', 'android'].includes(n) ? [] : statSync(join(dir, n)).isDirectory() ? repo(join(dir, n)) : [join(dir, n)]));
    expect(repo(ROOT).map((f) => relative(ROOT, f).split('\\').join('/')).filter((f) => /better.?stack/i.test(f) && f !== 'REVIEW-betterstack.md')).toEqual([]);
  });
  it('the plate keeps the name in Dutch too, and the tower is in the free part of the game', () => {
    expect(on().locales.nl['sign.statustower.label']).toBe('Better Stack Status Tower');
    const free = openMaps(on().maps.map((m) => readMap(m.id, m.map)), () => false);
    expect(free.has('tower-ridge')).toBe(true);
    expect(free.has('status-tower')).toBe(true);
    expect(townOpen(newGame('en', 1), on(), 'junior', true)).toBe(true);
  });
});
