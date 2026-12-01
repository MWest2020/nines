// A terminal kept between visits (src/sim/keep.ts; Mark, 30 Nov 2026, #58: "progress in terminal
// work should not be reset on accidental exit / cancel"): the machine, its clock, the history and
// an open editor come back as they were, and a kept machine that no longer fits is refused.

import { describe, expect, it } from 'vitest';
import type { ScenarioSpec } from '../../src/content/types';
import { fingerprint, keep, KEEP_FORMAT, KEEP_MAX, KEEP_VERSION, keepJson, keepKey, type KeepParts, type KeptTerminal, readKept, resumeSession } from '../../src/sim/keep';
import { createSession, run, saveFile } from '../../src/sim/session';
import { newVim, vimKey } from '../../src/terminal/vim';
import { content, FIXTURE, session, sh, steps, t } from '../helpers';

const PARTS: KeepParts = { practice: false, hints: [], history: [], screen: [], input: '', editor: null, save: 4242, examEnds: null };
const scenario = (id: string): ScenarioSpec => content().quests.find((q) => q.id === id)!.scenario!;
const opts = { t, packages: content().packages };
/** Keep, store as JSON, read back and resume, as the overlay does between two visits. */
function roundTrip(quest: string, raw: ScenarioSpec, s: ReturnType<typeof session>, parts: KeepParts = PARTS) {
  const json = keepJson(keep(quest, raw, s, parts));
  expect(json).not.toBeNull();
  const kept = readKept(json, quest, raw, createSession(raw, opts).initial);
  expect(kept).not.toBeNull();
  return { kept: kept!, s: resumeSession(raw, kept!, opts) };
}

describe('a kept terminal', () => {
  it('comes back with its files, directory, variables, history and installed packages', () => {
    const s = session(FIXTURE);
    run(s, 'mkdir -p /home/dev/work');
    run(s, 'cd /home/dev/work');
    run(s, 'echo draft > plan.txt');
    run(s, 'export STAGE=two');
    run(s, 'sudo apt install vim');
    run(s, ''); // yes to the [Y/n]
    const before = structuredClone(s.state);
    const { kept, s: back } = roundTrip('fixture', FIXTURE, s, { ...PARTS, history: ['cd /home/dev/work', 'export STAGE=two'], hints: ['hint.a'], input: 'cat pl', screen: ['dev@host:~$ ls'] });
    expect(back.state).toEqual(before);
    expect(kept).toMatchObject({ history: ['cd /home/dev/work', 'export STAGE=two'], hints: ['hint.a'], input: 'cat pl', screen: ['dev@host:~$ ls'] });
    expect(sh(back, 'pwd')).toBe('/home/dev/work');
    expect(sh(back, 'cat plan.txt')).toBe('draft');
    expect(sh(back, 'echo $STAGE')).toBe('two');
    expect(sh(back, 'which vim')).toBe('/usr/bin/vim');
    expect(sh(back, 'history')).toMatch(/cd \/home\/dev\/work/);
  });
  it('keeps the clock it started on, so the machine tells the same time and the logs stay put', () => {
    const clock = { now: Date.UTC(2026, 10, 30, 21, 15), offset: 60, zone: 'CET' };
    const raw = scenario('disk-full');
    const s = createSession(raw, { ...opts, clock });
    run(s, 'ls');
    const date = sh(s, 'date');
    const { s: back } = roundTrip('disk-full', raw, s);
    // the next command, one tick on: the same story day and clock as the session that was left
    const again = createSession(raw, { ...opts, clock });
    run(again, 'ls');
    run(again, 'date');
    expect(sh(back, 'date')).toBe(sh(again, 'date'));
    expect(date).toMatch(/2026/);
  });
  it('a resumed quest goes on to its win from where it was left', () => {
    const raw = scenario('disk-full');
    const s = session(raw);
    steps(s, 'du -sh /var/*', 'cd /var/log/nginx');
    const { s: back } = roundTrip('disk-full', raw, s);
    expect(sh(back, 'pwd')).toBe('/var/log/nginx');
    const r = steps(back, 'ls', 'rm *.gz');
    expect(r.won).toBe(true);
    expect(r.justWon).toBe(true);
  });
  it('a saved file and an open editor buffer come back: the built-in editor and vim', () => {
    const raw = scenario('broken-pipeline');
    const s = session(raw);
    const path = '/home/dev/notes.txt';
    saveFile(s, '/home/dev/scratch.txt', 'half done\n');
    // vim half-way: insert mode, one character typed and not written (the engine changes its state in place)
    const vim = newVim(path, 'stages:\n  - build\n');
    vimKey(vim, 'i');
    vimKey(vim, 'x');
    const { kept, s: back } = roundTrip('broken-pipeline', raw, s, { ...PARTS, editor: { kind: 'vim', path, state: vim } });
    expect(sh(back, 'cat /home/dev/scratch.txt')).toBe('half done');
    expect(kept.editor).toMatchObject({ kind: 'vim', path, state: { mode: 'insert', modified: true } });
    expect((kept.editor as { state: { lines: string[] } }).state.lines[0]).toBe('xstages:');
    const edit = roundTrip('broken-pipeline', raw, s, { ...PARTS, editor: { kind: 'edit', path, text: 'changed\n', original: 'orig\n' } }).kept;
    expect(edit.editor).toEqual({ kind: 'edit', path, text: 'changed\n', original: 'orig\n' });
  });
  it("keeps a certificate exam's deadline, so its clock runs on while the player is away", () => {
    const s = session(FIXTURE);
    run(s, 'cd /tmp');
    const ends = Date.UTC(2026, 11, 1, 10, 30);
    const { kept } = roundTrip('fixture', FIXTURE, s, { ...PARTS, examEnds: ends });
    expect(kept.examEnds).toBe(ends);
    expect(roundTrip('fixture', FIXTURE, s).kept.examEnds).toBeNull();
  });
  it('lives under one key per quest, beside the save', () => {
    expect(keepKey('disk-full')).toBe('nines.terminal.disk-full');
    expect(keepKey('disk-full')).not.toBe('nines.save');
  });
});

describe('a kept terminal that no longer fits is refused (the terminal starts fresh)', () => {
  const raw = FIXTURE;
  const s = session(raw);
  run(s, 'cd /tmp');
  const good = keep('fixture', raw, s, PARTS);
  const fresh = createSession(raw, opts).initial;
  const read = (k: unknown, quest = 'fixture', spec: ScenarioSpec = raw) => readKept(typeof k === 'string' ? k : JSON.stringify(k), quest, spec, fresh);

  it('accepts its own', () => {
    expect(read(good)?.state.cwd).toBe('/tmp');
    expect(read(good)?.save).toBe(4242);
    expect(good).toMatchObject({ format: KEEP_FORMAT, version: KEEP_VERSION, fingerprint: fingerprint(raw) });
  });
  it('nothing kept, broken JSON, another format or version, another quest', () => {
    expect(readKept(null, 'fixture', raw, fresh)).toBeNull();
    expect(read('{not json')).toBeNull();
    expect(read({ ...good, format: 'nines-save' })).toBeNull();
    expect(read({ ...good, version: KEEP_VERSION + 1 })).toBeNull();
    expect(read(good, 'disk-full')).toBeNull();
  });
  it('a scenario that changed since (a content update)', () => {
    expect(read(good, 'fixture', { ...raw, motd: 'motd.other' })).toBeNull();
  });
  it('a machine of another shape (a game update that changed the simulator), or broken parts', () => {
    const { history: _h, ...missing } = good.state;
    expect(read({ ...good, state: missing })).toBeNull();
    expect(read({ ...good, state: { ...good.state, extra: 1 } })).toBeNull();
    expect(read({ ...good, state: { ...good.state, fs: [] } })).toBeNull();
    expect(read({ ...good, state: { ...good.state, history: 'ls' } })).toBeNull();
    expect(read({ ...good, hints: [1] })).toBeNull();
    expect(read({ ...good, save: 'other' })).toBeNull();
    expect(read({ ...good, examEnds: 'soon' })).toBeNull();
  });
  it('an editor of an unknown kind is dropped, the machine kept', () => {
    const k = read({ ...good, editor: { kind: 'emacs', path: '/x', text: '' } }) as KeptTerminal;
    expect(k.editor).toBeNull();
    expect(k.state.cwd).toBe('/tmp');
  });
  it('a machine too large to keep is not written', () => {
    const big = keep('fixture', raw, s, { ...PARTS, input: 'x'.repeat(KEEP_MAX) });
    expect(keepJson(big)).toBeNull();
  });
});
