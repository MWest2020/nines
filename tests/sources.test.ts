// Mark, 2 Dec 2026: "nee, geen bron zonder toestemming, dus ook niet noemen. Mogelijk als het
// opensource was en de licentie het toestaat, dan wel." The learning games Nines took concepts from
// are named in one internal document only (docs/explanation/learning-games-analysis.md); nothing
// else in the repository names them: no game text, credits, store listing, site, code comment or
// design note (AGENTS.md, rule 7). This list is the floor of that check, like the IP denylist.

import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ROOT } from './helpers';

const SOURCES = [
  'over\\s?the\\s?wire', 'bandit[0-9]', 'cmdchallenge', 'vim\\s?adventures', 'oh\\s?my\\s?git', 'learn\\s?git\\s?branching', 'git\\s?golf',
  'k8s\\s?games', 'sad\\s?servers', 'devops\\s?dream', 'devops\\.games', 'cloud\\s?quest', 'skills\\s?boost', 'skills\\s?arcade', 'pico\\s?ctf',
  'cylab', 'try\\s?hack\\s?me', 'gandalf', 'lakera', 'agent\\s?breaker', 'codingame', 'clash\\s?of\\s?code', 'code\\s?combat', 'ozaria',
  'murder\\s?mystery', 'sql\\s?island', 'knight\\s?lab', 'clmystery', 'command\\s?line\\s?murders', 'while\\s?true:\\s?learn', 'luden',
  'tensorflow', 'meownings',
];
const ALLOWED = new Set(['docs/explanation/learning-games-analysis.md', 'tests/sources.test.ts']);
const TEXT = /\.(md|ya?ml|json|ts|mjs|js|html|css|txt|py|xml|gradle|java)$/;

describe('the learning games are named nowhere but the analysis (Mark, 2 Dec 2026)', () => {
  it('no tracked text file names one', () => {
    const files = execFileSync('git', ['ls-files'], { cwd: ROOT, encoding: 'utf8' })
      .split('\n')
      .filter((f) => f && TEXT.test(f) && !ALLOWED.has(f) && !f.startsWith('android/licenses/') && f !== 'package-lock.json');
    const re = new RegExp(SOURCES.join('|'), 'i');
    const hits: string[] = [];
    for (const f of files) {
      let text: string;
      try {
        text = readFileSync(join(ROOT, f), 'utf8');
      } catch {
        continue;
      }
      text.split('\n').forEach((line, i) => {
        if (re.test(line)) hits.push(`${f}:${i + 1}: ${line.trim().slice(0, 120)}`);
      });
    }
    expect(hits, hits.join('\n')).toEqual([]);
  });
});
