// Mark, 2 Dec 2026: "nee, geen bron zonder toestemming, dus ook niet noemen. Mogelijk als het
// opensource was en de licentie het toestaat, dan wel." The learning games Nines took concepts from
// are named in one internal document only (docs/explanation/learning-games-analysis.md); nothing
// else in the repository names them: no game text, credits, store listing, site, code comment or
// design note (AGENTS.md, rule 7). This list is the floor of that check, like the IP denylist: names
// are matched across line breaks and with any of space, dash, dot or underscore between the words.

import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ROOT } from './helpers';

/** words of a name; `S` joins them with any separator */
const S = '[\\s._-]*';
const NAMES = [
  ['over', 'the', 'wire'], ['bandit\\d'], ['cmd', 'challenge'], ['vim', 'adventures?'], ['oh', 'my', 'git'], ['learn', 'git', 'branching'], ['git', 'golf'],
  ['k8s', 'games'], ['learn', 'docker', '(and', ')?k8s'], ['no', 'cappuccino'], ['sad', 'servers'], ['devops', 'dream'], ['devops\\.games'],
  ['cloud', 'quest'], ['skills', 'boost'], ['skills', 'arcade'], ['google', 'skills'], ['skills\\.google'], ['pico', 'ctf'], ['cylab'],
  ['try', 'hack', 'me'], ['gandalf'], ['lakera'], ['agent', 'breaker'], ['codin', 'game'], ['clash', 'of', 'code'], ['code', 'combat'], ['ozaria'],
  ['murder', 'myster(y|ies)'], ['sql', 'island'], ['sql', 'city'], ['knight', 'lab'], ['cl', 'mystery'], ['command', 'line', 'murders?'],
  ['while', 'true:?', 'learn'], ['luden\\.io'], ['tensor', 'flow', 'playground'], ['playground\\.tensorflow'], ['meownings'],
  ['veltman'], ['schildgen'], ['smilkov'], ['pcottle'], ['ericboy'],
];
const RE = new RegExp(NAMES.map((w) => w.join(S)).join('|'), 'i');
const ALLOWED = new Set(['docs/explanation/learning-games-analysis.md', 'tests/sources.test.ts']);

describe('the learning games are named nowhere but the analysis (Mark, 2 Dec 2026)', () => {
  it('no tracked text file names one', () => {
    const files = execFileSync('git', ['ls-files'], { cwd: ROOT, encoding: 'utf8' })
      .split('\n')
      .filter((f) => f && !ALLOWED.has(f) && f !== 'package-lock.json');
    const hits: string[] = [];
    for (const f of files) {
      let buf: Buffer;
      try {
        buf = readFileSync(join(ROOT, f));
      } catch {
        continue;
      }
      // text only: a NUL byte in the first 8 KiB means binary (images, the gradle wrapper jar)
      if (buf.subarray(0, 8192).includes(0)) continue;
      const m = RE.exec(buf.toString('utf8'));
      if (m) hits.push(`${f}: "${m[0].replace(/\s+/g, ' ')}"`);
    }
    expect(hits, hits.join('\n')).toEqual([]);
  });
  it('catches a name split over lines or written with dashes, and leaves ordinary words alone', () => {
    for (const s of ['the SQL and command-line murder\nmysteries', 'over-the-wire', 'Try Hack Me', 'while_True_learn()', 'TensorFlow Playground', 'skills.google']) expect(s).toMatch(RE);
    for (const s of ['a crime solved with text tools', 'tensorflow is a library', 'a sad server room', 'the wire under the floor', 'git log']) expect(s).not.toMatch(RE);
  });
});
