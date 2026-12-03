// The first commit (DESIGN.md, Badges, certificates and the library): Hidde's archive terminal in
// Junior Village's library. The exhibit is the log of git's own first ten commits; the player reads
// it from the start and writes the very first commit's hash on the archive card. Played in the
// simulator on the real content, every way a player is likely to try.

import { describe, expect, it } from 'vitest';
import type { QuestEntry } from '../../src/content/types';
import { questKey } from '../../src/content/types';
import { run, saveFile, type Session } from '../../src/sim/session';
import { content, session, sh } from '../helpers';

const FIRST = 'e83c5163316f89bfbde7d9ab23ca2e25604af290';
const CARD = '/home/reader/card.txt';

const quest = (): QuestEntry => {
  const q = content().quests.find((x) => x.id === 'first-commit');
  if (!q?.scenario) throw new Error('no terminal quest first-commit');
  return q;
};
const open = (): Session => session(quest().scenario!);
const card = (s: Session): string => {
  const n = s.state.fs[CARD];
  return n?.type === 'file' ? (n.content ?? '') : '';
};

describe('first-commit: where git came from, at the library archive', () => {
  it('is a Junior quest in the library, open from the start, given by Hidde, in both languages', () => {
    const q = quest();
    expect(q.quest).toMatchObject({ stage: 'junior', branch: 'git', requires: [], giver: 'hidde', start: { map: 'library', object: 'archive-terminal' } });
    expect(q.quest.available_when).toBeUndefined();
    expect(q.npc?.spawn).toMatchObject({ map: 'library', slot: 'npc-3' });
    expect(q.scenario?.host).toBe('archive-01');
    const keys = ['title', 'summary', 'offer.1', 'offer.2', 'offer.3', 'offer.4', 'active.1', 'done.1', 'done.2', 'done.3', 'npc.idle', 'npc.after', 'challenge.goal', 'hint.first'];
    for (const l of ['en', 'nl'] as const) for (const k of keys) expect(content().locales[l][questKey('first-commit', k)], `${l} ${k}`).toBeTruthy();
    // the plaque above the terminal, and the test route's way in
    for (const l of ['en', 'nl'] as const) {
      expect(content().locales[l]['sign.library.archive-plaque']).toContain('just a hobby, won\'t be big and professional like gnu');
      expect(content().locales[l]['tester.feature.first-commit']).toBeTruthy();
    }
    expect(content().tester.features.some((f) => f.quest === 'first-commit')).toBe(true);
  });

  it('the history is the git project\'s own, word for word where it quotes', () => {
    const h = quest().scenario!.git!.history!;
    expect(h).toHaveLength(10);
    // dates are marked absolute in content (@{abs:...}, the fixed-date check) and shown as written
    expect({ ...h[0], date: h[0]!.date.replace(/^@\{abs:(.*)\}$/, '$1') }).toEqual({ hash: FIRST, author: 'Linus Torvalds <torvalds@ppc970.osdl.org>', date: 'Thu Apr 7 15:13:13 2005 -0700', msg: 'Initial revision of "git", the information manager from hell' });
    expect(h.at(-1)!.hash).toBe('94261677654d493f6a6219c78aae986a146f92d4');
    // the story's sourced lines: the 1991 announcement, the first commit's message, the naming joke
    const en = (k: string) => content().locales.en[questKey('first-commit', k)]!;
    expect(en('offer.2')).toContain('"just a hobby, won\'t be big and professional"');
    expect(en('done.1')).toContain('Initial revision of "git", the information manager from hell');
    expect(en('done.3')).toMatch(/names all his projects after himself: first Linux, now git/);
  });

  it('git log shows the newest first; --reverse starts at the beginning, and -n picks before it turns', () => {
    const s = open();
    sh(s, 'cd git');
    const oneline = sh(s, 'git log --oneline').split('\n');
    expect(oneline).toHaveLength(10);
    expect(oneline[0]).toBe('9426167 (HEAD -> main) Add "-lz" to link line to get in zlib.');
    expect(oneline[9]).toBe('e83c516 Initial revision of "git", the information manager from hell');
    const reversed = sh(s, 'git log --reverse').split('\n');
    expect(reversed.slice(0, 5)).toEqual([
      `commit ${FIRST}`,
      'Author: Linus Torvalds <torvalds@ppc970.osdl.org>',
      'Date:   Thu Apr 7 15:13:13 2005 -0700',
      '',
      '    Initial revision of "git", the information manager from hell',
    ]);
    // as in git: the newest one, not the oldest
    expect(sh(s, 'git log --reverse -n 1 --oneline')).toBe('9426167 (HEAD -> main) Add "-lz" to link line to get in zlib.');
    expect(sh(s, 'git log --oneline | tail -1')).toBe('e83c516 Initial revision of "git", the information manager from hell');
    expect(sh(s, 'git log --reverse --oneline | head -1')).toMatch(/^e83c516 /);
    expect(sh(s, 'git log -2 --oneline').split('\n')).toEqual(oneline.slice(0, 2));
  });

  it('git show takes a short hash, a full one or nothing; an unknown one is refused', () => {
    const s = open();
    sh(s, 'cd git');
    expect(sh(s, 'git show e83c516').split('\n')[0]).toBe(`commit ${FIRST}`);
    expect(sh(s, `git show ${FIRST}`)).toMatch(/information manager from hell$/);
    expect(sh(s, 'git show').split('\n')[0]).toBe('commit 94261677654d493f6a6219c78aae986a146f92d4 (HEAD -> main)');
    const r = run(s, 'git show deadbee');
    expect(r.exit).toBe(128);
    expect(r.out[0]).toMatch(/unknown revision/);
  });

  it('the short way: the log turned round, the hash on the card', () => {
    const s = open();
    expect(run(s, 'cd git').won).toBe(false);
    expect(run(s, 'git log --reverse').won).toBe(false);
    const r = run(s, 'echo e83c516 >> ~/card.txt');
    expect(r.won).toBe(true);
    expect(card(s)).toMatch(/First commit \(short hash\):\ne83c516\n$/);
  });

  it('the editor way, from the home folder with git -C', () => {
    const s = open();
    expect(sh(s, 'git -C git log --oneline | tail -1')).toMatch(/^e83c516 /);
    const text = card(s).replace('First commit (short hash):', 'First commit (short hash): e83c516');
    expect(saveFile(s, CARD, text).won).toBe(true);
  });

  it('the newest hash on the card does not count, and its hint says why; the hints point the way', () => {
    const s = open();
    run(s, 'cat README.txt');
    expect(run(s, 'ls').hints).toContain('hint.start');
    sh(s, 'cd git');
    sh(s, 'git log --oneline');
    const r = run(s, 'echo 9426167 >> ~/card.txt');
    expect(r.won).toBe(false);
    expect(r.hints).toContain('hint.newest');
    expect(s.state.shownHints).toEqual(expect.arrayContaining(['start', 'first', 'newest']));
    // a hint points the way and never prints the answer
    for (const l of ['en', 'nl'] as const) {
      for (const k of ['hint.start', 'hint.newest', 'hint.first', 'hint.write', 'active.1']) {
        expect(content().locales[l][questKey('first-commit', k)], `${l} ${k}`).not.toMatch(/e83c516/);
      }
    }
    expect(run(s, 'echo e83c516 >> ~/card.txt').won).toBe(true);
  });

  it('outside the exhibit, git says where the repository is', () => {
    const s = open();
    const r = run(s, 'git log');
    expect(r.exit).toBe(128);
    expect(r.out.join('\n')).toMatch(/\/home\/reader\/git/);
  });
});
