// Jobs in Senior Metropolis (core/jobs.ts, DESIGN.md, Senior Metropolis): a won interview hires,
// once; a loaded save is fitted to the content; save format 9 with its migration.

import { describe, expect, it } from 'vitest';
import { companyOfInterview, fitJobs, hire, jobsHeld } from '../../src/core/jobs';
import { deserialize, MIGRATIONS, newGame, SAVE_VERSION, serialize } from '../../src/core/save';
import { content } from '../helpers';

describe('jobs', () => {
  it('a company is found by its interview, and hiring happens once', () => {
    expect(companyOfInterview(content(), 'rackwerf-interview')?.id).toBe('rackwerf');
    expect(companyOfInterview(content(), 'soc-cve')).toBeUndefined();
    const g = newGame('en', 1);
    const once = hire(g, content(), 'rackwerf-interview');
    expect(once.job).toBe('rackwerf');
    expect(hire(once.game, content(), 'rackwerf-interview')).toEqual({ game: once.game, job: null });
    expect(hire(g, content(), 'soc-cve')).toEqual({ game: g, job: null });
  });
  it('a save with a won interview but no job gets it on load; an unknown company stays but shows nothing', () => {
    const g = { ...newGame('en', 1), quests: { 'stuiverstroom-interview': 'done' as const }, jobs: ['gone-bv'] };
    const fitted = fitJobs(g, content());
    expect(fitted.jobs).toEqual(['gone-bv', 'stuiverstroom']);
    expect(fitJobs(fitted, content())).toBe(fitted);
    expect(jobsHeld(fitted, content()).map((j) => j.company)).toEqual(['stuiverstroom']);
  });
});

describe('save format 9: jobs and the arcade', () => {
  it('migrates a version-8 save to no jobs and no scores, and keeps everything else', () => {
    expect(SAVE_VERSION).toBeGreaterThanOrEqual(9);
    expect(MIGRATIONS[8]!({ a: 1 })).toEqual({ a: 1, jobs: [], arcade: {} });
    const { jobs: _j, arcade: _a, badges: _b, dotfiles: _d, shell: _sh, ...v8game } = { ...newGame('nl', 4), money: 900, certs: ['shell-scout'], quests: { 'rate-limiter-interview': 'done' as const } };
    const out = deserialize(JSON.stringify({ format: 'nines-save', version: 8, game: v8game }), 'en');
    // format 10 then calls the certificate a badge (tests/core/badges.test.ts)
    expect(out).toEqual({ kind: 'ok', game: { ...v8game, jobs: [], arcade: {}, badges: ['shell-scout'], certs: [], dotfiles: {}, shell: 'bash', par: {}, stars: [], intro: 'done', profile: null, lastTown: 'junior', visited: ['junior', 'medior'], bag: {} } });
  });
  it('round-trips jobs and scores, and repairs broken ones', () => {
    const g = { ...newGame('en', 2), jobs: ['stuiverstroom'], arcade: { 'shell-sprint': 1_340 } };
    expect(deserialize(serialize(g), 'en')).toEqual({ kind: 'ok', game: g });
    const broken = JSON.stringify({ format: 'nines-save', version: 9, game: { ...g, jobs: ['rackwerf', 7, 'rackwerf'], arcade: { 'shell-sprint': -3, x: 1.5, y: '9', ok: 40 } } });
    const out = deserialize(broken, 'en');
    expect(out.kind === 'ok' && out.game.jobs).toEqual(['rackwerf']);
    expect(out.kind === 'ok' && out.game.arcade).toEqual({ ok: 40 });
  });
});
