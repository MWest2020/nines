// The CTF board in Kabelgoot (DESIGN.md, Kraakwijk, The CTF board): the board's view (core/ctf.ts),
// and every square played to its flag in the simulator, on the real content.

import { describe, expect, it } from 'vitest';
import { questKey } from '../../src/content/types';
import { completeQuest, currentQuest, nodeState, type Rules, startQuest, trail } from '../../src/core/game';
import { CTF_CATEGORIES, ctfBoard } from '../../src/core/ctf';
import { newGame } from '../../src/core/save';
import { conversation } from '../../src/core/talk';
import { run, type Session } from '../../src/sim/session';
import { content, session, sh } from '../helpers';

const rules = (): Rules => content();
const squares = () => content().quests.filter((q) => q.quest.ctf !== undefined);
const open = (id: string): Session => session(content().quests.find((q) => q.id === id)!.scenario!);
const kraak = () => ({ ...newGame('en', 5), money: 50, path: 'ethical', quests: { 'rate-limiter-interview': 'done' as const } });

/** A working solution per square: what a player types to find the flag, then the flag. */
const SOLUTIONS: Record<string, { find: string[]; shows: string; flag: string }> = {
  'ctf-attic': { find: ["find attic -name '*.flag'", 'cat attic/trunks/trunk-3/lining/.oilskin/logbook.flag'], shows: 'NINES{d33p_in_th3_att1c}', flag: 'NINES{d33p_in_th3_att1c}' },
  'ctf-tape': { find: ['head -n 42 tape.txt | tail -n 1'], shows: 'NINES{l1n3_f0rty_tw0}', flag: 'NINES{l1n3_f0rty_tw0}' },
  'ctf-radio': { find: ['base64 -d radio.b64'], shows: 'Flag for tonight: NINES{b4se_s1xty_f0ur}', flag: 'NINES{b4se_s1xty_f0ur}' },
  'ctf-signal': { find: ['xxd -r -p signal.hex'], shows: 'NINES{h3x_m4rks_th3_sp0t}', flag: 'NINES{h3x_m4rks_th3_sp0t}' },
  'ctf-halfway': { find: ["cat postcard.txt | tr 'A-Za-z' 'N-ZA-Mn-za-m'"], shows: 'NINES{h4lfw4y_r0und}', flag: 'NINES{h4lfw4y_r0und}' },
  'ctf-door': { find: ['grep Accepted /var/log/auth.log'], shows: 'Accepted password for intern from 198.51.100.23 port 51515', flag: 'NINES{intern_51515}' },
  'ctf-export': { find: ["cut -d ' ' -f 10 /var/log/nginx/access.log | sort -n | tail -n 1", 'grep 9182733 /var/log/nginx/access.log'], shows: 'NINES{b1gg3st_d0wnl04d}', flag: 'NINES{b1gg3st_d0wnl04d}' },
  'ctf-robots': { find: ['curl localhost/robots.txt', 'curl localhost/back-office/'], shows: 'NINES{r0b0ts_k33p_n0_s3cr3ts}', flag: 'NINES{r0b0ts_k33p_n0_s3cr3ts}' },
  'ctf-debug': { find: ['curl -s localhost', 'curl -s localhost/status/debug.txt'], shows: 'flag = NINES{f0rg0tt3n_d3bug}', flag: 'NINES{f0rg0tt3n_d3bug}' },
};

describe('the CTF board', () => {
  it('has squares in every category, in both languages, all starting at the board in Kabelgoot', () => {
    const qs = squares();
    expect(qs.map((q) => q.id).sort()).toEqual(Object.keys(SOLUTIONS).sort());
    for (const c of CTF_CATEGORIES) expect(qs.some((q) => q.quest.ctf!.category === c), c).toBe(true);
    for (const q of qs) {
      expect(q.quest.start).toEqual({ map: 'hackerspace', object: 'ctf-board' });
      expect(q.scenario?.ctf?.flag).toMatch(/^NINES\{[A-Za-z0-9_!?.-]+\}$/);
      for (const l of ['en', 'nl'] as const) expect(content().locales[l][questKey(q.id, 'motd')], `${q.id} ${l}`).toBeTruthy();
    }
  });

  it('shows the columns by points, taken squares and the score', () => {
    const empty = ctfBoard(kraak(), content().quests);
    expect(empty.columns.map((c) => c.id)).toEqual(['shell', 'encodings', 'logs', 'web']);
    expect(empty.columns[1]!.squares.map((s) => s.points)).toEqual([100, 200, 300]);
    expect(empty).toMatchObject({ score: 0, total: 1500, taken: 0, squares: 9 });
    const some = { ...kraak(), quests: { ...kraak().quests, 'ctf-radio': 'done' as const, 'ctf-debug': 'done' as const, 'ctf-tape': 'active' as const } };
    const b = ctfBoard(some, content().quests);
    expect(b).toMatchObject({ score: 300, taken: 2 });
    expect(b.columns[1]!.squares[0]).toEqual({ quest: 'ctf-radio', points: 100, taken: true });
    expect(b.columns[0]!.squares[1]).toEqual({ quest: 'ctf-tape', points: 200, taken: false });
  });

  it('the categories are the schema\'s, and a square lights no career stone and is not the HUD\'s job', async () => {
    const { readFileSync } = await import('node:fs');
    const schema = JSON.parse(readFileSync(new URL('../../schemas/quest.schema.json', import.meta.url), 'utf8')) as { properties: { ctf: { properties: { category: { enum: string[] } } } } };
    expect(schema.properties.ctf.properties.category.enum).toEqual([...CTF_CATEGORIES]);
    const g = { ...kraak(), quests: { ...kraak().quests, 'ctf-attic': 'done' as const, 'ctf-tape': 'active' as const } };
    expect(nodeState(g, rules(), 'security-web-scope')).not.toBe('done');
    expect(trail(g, rules()).nodes.find((n) => n.id === 'security-web-scope')!.litBy.some((l) => l.quest.startsWith('ctf-'))).toBe(false);
    expect(currentQuest(g, rules())).toBeNull();
  });

  it('a grep for the flag format turns up decoys too: the puzzle still matters', () => {
    const s = open('ctf-tape');
    expect(sh(s, 'grep -c NINES tape.txt')).not.toBe('1');
    const e = open('ctf-export');
    expect(Number(sh(e, 'grep -c NINES /var/log/nginx/access.log'))).toBeGreaterThan(3);
    expect(sh(open('ctf-attic'), 'grep -r NINES / | wc -l')).toBe('2');
  });

  it('Fleur never offers a square in conversation: they are picked on the board', () => {
    const c = conversation(kraak(), content(), 'fleur');
    expect(c?.offer).toBeUndefined();
    expect(c?.lines.every((k) => !k.startsWith('quest.ctf-'))).toBe(true);
  });

  for (const [id, sol] of Object.entries(SOLUTIONS)) {
    it(`${id}: found and handed in`, () => {
      const s = open(id);
      let seen = '';
      for (const line of sol.find) seen += `${sh(s, line)}\n`;
      expect(seen).toContain(sol.shows);
      expect(run(s, 'flag submit NINES{wr0ng}').won).toBe(false);
      const r = run(s, `flag submit ${sol.flag}`);
      expect(r.won).toBe(true);
      expect(r.justWon).toBe(true);
    });
  }

  it('a square pays a small reward once, no karma', () => {
    const g = startQuest(kraak(), rules(), 'ctf-halfway');
    expect(g.ok).toBe(true);
    const done = completeQuest(g.game, rules(), 'ctf-halfway');
    expect(done.ok && done.game.money - g.game.money).toBe(150);
    expect(done.ok && done.game.karma).toBe(0);
  });
});
