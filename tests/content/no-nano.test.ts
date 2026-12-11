// The editor the game recommends is edit (its own) or vim, never nano (Mark, 10 Dec 2026: "nano is kut.
// edit is ok of vim, nano mag erin verstopt, maar nooit gepromoot"). nano stays a working command, with
// its `help nano` line for whoever types it, but nothing a player reads suggests it: no quest text, hint,
// quick-command chip, help list, mentor rule or answer, site copy or review page.

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { HELP_MORE, HELP_ORDER } from '../../src/sim/shell/commands';
import { RULES } from '../../worker/hints/src/prompt';
import { checkHint } from '../../worker/hints/src/check';

const ROOT = join(import.meta.dirname, '..', '..');
const NANO = /\bnano\b/i;

const walk = (dir: string, keep: (f: string) => boolean): string[] =>
  !existsSync(dir)
    ? []
    : readdirSync(dir).flatMap((n) => {
        const p = join(dir, n);
        return statSync(p).isDirectory() ? walk(p, keep) : keep(p) ? [p] : [];
      });

/** Every string in a parsed file, with where it is; `skip` leaves a key (and what is under it) out. */
function strings(v: unknown, at: string, skip: (key: string) => boolean, out: [string, string][] = []): [string, string][] {
  if (typeof v === 'string') out.push([at, v]);
  else if (Array.isArray(v)) v.forEach((x, i) => strings(x, `${at}[${i}]`, skip, out));
  else if (v !== null && typeof v === 'object') for (const [k, x] of Object.entries(v)) if (!skip(k)) strings(x, `${at}.${k}`, skip, out);
  return out;
}

const hits = (files: string[], read: (f: string) => [string, string][]): string[] =>
  files.flatMap((f) => read(f).filter(([, s]) => NANO.test(s)).map(([at]) => `${relative(ROOT, f)}${at}`));

describe('nano is never suggested to the player', () => {
  it('in the content: quest texts, hints, quick commands, files on the machines, NPCs, signs', () => {
    const files = walk(join(ROOT, 'content'), (f) => /\.(ya?ml|json)$/.test(f) && !f.endsWith(join('content', 'packages.yaml')));
    // the package catalogue and a scenario's `packages:` say which machines have nano, not that you should use it;
    // `help nano` answers whoever asks for it by name
    const skip = (k: string) => k === 'packages' || k === 'help.nano';
    const read = (f: string): [string, string][] => strings(f.endsWith('.json') ? JSON.parse(readFileSync(f, 'utf8')) : parse(readFileSync(f, 'utf8')), '', skip);
    expect(hits(files, read)).toEqual([]);
  });
  it('in help: the list names edit and vim, not nano (help nano still answers)', () => {
    expect(HELP_ORDER).toContain('edit');
    expect(HELP_ORDER).toContain('vim');
    expect(HELP_ORDER).not.toContain('nano');
    expect(HELP_MORE).not.toContain('nano');
  });
  it('by the mentor: its rules say so, its hint pack has no nano, and an answer that names it is refused', () => {
    expect(RULES).toMatch(/editors you may name are edit .* and vim\. Never name or suggest nano/);
    expect(readFileSync(join(ROOT, 'worker', 'hints', 'src', 'hint-pack.json'), 'utf8')).not.toMatch(NANO);
    expect(checkHint('Open that config in nano and look at the second line.', 2)).toEqual({ ok: false, why: 'suggests nano' });
    expect(checkHint('Open that config in vim and look at the second line.', 2).ok).toBe(true);
    expect(checkHint('Those requests take nanoseconds; what about the disk?', 1).ok).toBe(true);
  });
  it('on the site, in the review pages and the talks', () => {
    const files = [
      join(ROOT, 'web', 'copy.mjs'),
      ...readdirSync(ROOT).filter((f) => /^REVIEW.*\.md$/.test(f)).map((f) => join(ROOT, f)),
      ...walk(join(ROOT, 'docs', 'review'), (f) => f.endsWith('.md')),
      ...walk(join(ROOT, 'docs', 'talks'), (f) => /\.(md|txt|html)$/.test(f)),
    ];
    const read = (f: string): [string, string][] => readFileSync(f, 'utf8').split('\n').map((l, i): [string, string] => [`:${i + 1}`, l]);
    expect(hits(files, read)).toEqual([]);
  });
});
