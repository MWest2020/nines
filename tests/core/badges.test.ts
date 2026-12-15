// Certificates, the local boss and the library (DESIGN.md, Certificates and the library): the
// study opens the exam, a won exam grants its certificate once with money and XP in the stage's
// band, the boss opens with the four Junior certificates and grants a title, the Certificates
// screen's view, the save's format 8, and the library's content.

import { describe, expect, it } from 'vitest';
import { answerRound, compileBattle, startBattle } from '../../src/battle/engine';
import { perfectAnswer, worstAnswer } from '../../src/battle/score';
import { badgeCase, badgeOfExam, fitBadges, grant, study, titleOfQuest } from '../../src/core/badges';
import { recordBattle, stateOf } from '../../src/core/game';
import { memoryStorage, openSave } from '../../src/core/persist';
import { conversation } from '../../src/core/talk';
import { deserialize, type GameState, MIGRATIONS, newGame, SAVE_KEY, SAVE_VERSION, serialize } from '../../src/core/save';
import { GameStore } from '../../src/game/store';
import { readMap } from '../../src/world/grid';
import { content } from '../helpers';

const JUNIOR = ['shell-scout', 'commit-keeper', 'cluster-cadet', 'cloud-pathfinder'];
const MEDIOR = ['manifest-mechanic', 'cloud-cartographer', 'threat-spotter'];
const g = (over: Partial<GameState> = {}): GameState => ({ ...newGame('en', 7), ...over });

/** Win a battle quest the way the game does: start it, play the perfect answers, record the win. */
function win(game: GameState, id: string): ReturnType<typeof recordBattle> {
  const q = content().quests.find((x) => x.id === id)!;
  const b = compileBattle(id, q.battle!);
  let s = startBattle(b);
  while (s.status === 'active') s = answerRound(b, s, perfectAnswer(q.battle!.rounds[s.round]!)).state;
  expect(s.status).toBe('won');
  return recordBattle(game, content(), id, 'won');
}

describe('the certificates in content', () => {
  it('four in Junior Village and three in Medior City, each with its own seal, a study and a battle exam of its stage', () => {
    const { badges, quests } = content();
    expect(badges.badges.filter((c) => c.stage === 'junior').map((c) => c.id)).toEqual(JUNIOR);
    expect(badges.badges.filter((c) => c.stage === 'medior').map((c) => c.id)).toEqual(MEDIOR);
    const seals = badges.badges.map((c) => c.seal);
    expect(new Set(seals).size).toBe(seals.length);
    for (const c of badges.badges) {
      const exam = quests.find((q) => q.id === c.exam)!;
      expect(exam.battle?.kind, c.id).toBe('exam');
      expect(exam.quest.stage).toBe(c.stage);
      expect(exam.quest.available_when).toBe(`studied("${c.id}")`);
      expect(c.study.length).toBeGreaterThanOrEqual(3);
    }
  });
  it('never carry a real certification\'s or vendor\'s name', () => {
    const { badges, locales } = content();
    const names = badges.badges.flatMap((c) => [locales.en[c.title]!, locales.nl[c.title]!]);
    const real = /\b(KCNA|CKAD|CKA|CKS|LPIC|RHCSA|RHCE|CompTIA|Security\+|Network\+|CISSP|CEH|OSCP|AWS|Azure|Google|GCP|Microsoft|HashiCorp|Terraform|Linux Foundation|CNCF|Practitioner|Solutions Architect|Associate|Essentials)\b/i;
    for (const n of names) expect(n, n).not.toMatch(real);
  });
});

describe('a certificate: study, exam, grant', () => {
  it('the exam stays shut until the study is read to its end, then the examiner offers it', () => {
    const before = g();
    expect(stateOf(before, content(), 'exam-shell-scout')).toBe('locked');
    expect(conversation(before, content(), 'willemijn')?.offer).toBeUndefined();
    const read = study(before, content(), 'shell-scout');
    expect(read).toMatchObject({ ok: true, first: true });
    if (!read.ok) return;
    expect(read.game.studied).toEqual(['shell-scout']);
    expect(stateOf(read.game, content(), 'exam-shell-scout')).toBe('available');
    expect(conversation(read.game, content(), 'willemijn')).toMatchObject({ offer: 'exam-shell-scout', battle: 'exam-shell-scout' });
    // reading it again changes nothing; an unknown certificate is refused
    expect(study(read.game, content(), 'shell-scout')).toMatchObject({ ok: true, first: false, game: read.game });
    expect(study(before, content(), 'kcna')).toMatchObject({ ok: false, reason: 'unknown' });
  });
  it('winning the exam grants the certificate once, with money and XP in the stage\'s band', () => {
    const studied = g({ studied: ['shell-scout'], money: 10 });
    const r = win(studied, 'exam-shell-scout');
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.game.badges).toEqual(['shell-scout']);
    expect(r.reward).toMatchObject({ badge: 'shell-scout', title: null, branch: 'linux' });
    // Junior quests pay €125 to €300 and 20 to 40 XP (DESIGN.md, AI tokens); Medior €350 to €500
    expect(r.reward.money).toBeGreaterThanOrEqual(125);
    expect(r.reward.money).toBeLessThanOrEqual(300);
    expect(r.reward.xp).toBeGreaterThanOrEqual(20);
    expect(r.reward.xp).toBeLessThanOrEqual(40);
    expect(r.game.money).toBe(10 + r.reward.money);
    // done is done: no second certificate, no second pay
    expect(recordBattle(r.game, content(), 'exam-shell-scout', 'won')).toMatchObject({ ok: false, reason: 'done' });
    expect(grant(r.game, content(), 'exam-shell-scout')).toEqual({ game: r.game, badge: null, title: null });
  });
  it('a lost exam grants nothing and stays open for another try', () => {
    const studied = g({ studied: ['commit-keeper'] });
    const q = content().quests.find((x) => x.id === 'exam-commit-keeper')!;
    const b = compileBattle(q.id, q.battle!);
    let s = startBattle(b);
    while (s.status === 'active') s = answerRound(b, s, worstAnswer(q.battle!.rounds[s.round]!)).state;
    expect(s.status).toBe('lost');
    const r = recordBattle(studied, content(), q.id, 'lost');
    expect(r.game.badges).toEqual([]);
    expect(stateOf(r.game, content(), q.id)).toBe('active');
  });
  it('the Medior exams pay in the Medior band and are asked by Gerrit in the Career Office', () => {
    for (const c of MEDIOR) {
      const exam = content().quests.find((q) => q.id === badgeOfExam(content(), `exam-${c}`)?.exam)!;
      expect(exam.quest).toMatchObject({ giver: 'gerrit', start: { map: 'career-office', object: 'npc-2' } });
      expect(exam.quest.reward.money).toBeGreaterThanOrEqual(350);
      expect(exam.quest.reward.money).toBeLessThanOrEqual(500);
    }
  });
  it('a quest that is no exam grants nothing, with or without certificates in the rules', () => {
    expect(grant(g(), content(), 'disk-full')).toEqual({ game: g(), badge: null, title: null });
    expect(grant(g(), {}, 'exam-shell-scout').badge).toBeNull();
  });
});

describe('the local boss: Cora\'s cert-off', () => {
  const allJunior = (over: Partial<GameState> = {}) => g({ badges: [...JUNIOR], ...over });
  it('opens only with all four Junior certificates', () => {
    for (let n = 0; n < JUNIOR.length; n++) {
      expect(stateOf(g({ badges: JUNIOR.slice(0, n) }), content(), 'cert-off'), `${n} certificates`).toBe('locked');
    }
    // three Junior and a Medior one is still not four Junior ones
    expect(stateOf(g({ badges: [...JUNIOR.slice(1), 'threat-spotter'] }), content(), 'cert-off')).toBe('locked');
    expect(stateOf(allJunior(), content(), 'cert-off')).toBe('available');
    expect(conversation(allJunior(), content(), 'cora')).toMatchObject({ offer: 'cert-off', battle: 'cert-off' });
    // before that, Cora points at the study hall
    expect(conversation(g(), content(), 'cora')!.lines).toContain('npc.cora.dare.1');
  });
  it('is harder than an exam: less confidence, dearer mistakes, more rounds', () => {
    const boss = content().quests.find((q) => q.id === 'cert-off')!.battle!;
    const exam = content().quests.find((q) => q.id === 'exam-shell-scout')!.battle!;
    expect(boss.meters?.confidence ?? 100).toBeLessThan(exam.meters?.confidence ?? 100);
    expect(boss.rounds.length).toBeGreaterThan(exam.rounds.length);
    expect(Math.min(...boss.rounds.map((r) => r.cost ?? r.stakes))).toBeGreaterThan(Math.max(...boss.rounds.map((r) => r.stakes)) - 1);
  });
  it('winning pays, grants the title Localhost Legend and the hoodie, once', () => {
    expect(titleOfQuest(content(), 'cert-off')?.id).toBe('localhost-legend');
    const r = win(allJunior(), 'cert-off');
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.game.titles).toEqual(['localhost-legend']);
    expect(r.reward).toMatchObject({ title: 'localhost-legend', badge: null, drip: 'legend-hoodie' });
    expect(r.game.items).toContain('legend-hoodie');
    expect(conversation(r.game, content(), 'cora')!.lines).toEqual(['npc.cora.legend.1']);
  });
});

describe('the Badges screen', () => {
  it('shows every badge per town, earned in colour and the rest with where to get them, and the titles', () => {
    const view = badgeCase(g({ badges: ['shell-scout', 'manifest-mechanic'], studied: ['commit-keeper'] }), content());
    expect(view.stages.map((s) => [s.stage, s.badges.map((c) => c.id)])).toEqual([
      ['junior', JUNIOR],
      ['medior', MEDIOR],
    ]);
    expect([view.earned, view.total]).toEqual([2, 7]);
    const junior = view.stages[0]!.badges;
    expect(junior.map((c) => [c.id, c.earned, c.studied])).toEqual([
      ['shell-scout', true, false],
      ['commit-keeper', false, true],
      ['cluster-cadet', false, false],
      ['cloud-pathfinder', false, false],
    ]);
    // a silhouette says where to get it, in both languages
    for (const c of [...junior, ...view.stages[1]!.badges]) {
      expect(content().locales.en[c.where]).toMatch(/Willemijn|Gerrit/);
      expect(content().locales.nl[c.where]).toMatch(/Willemijn|Gerrit/);
    }
    expect(view.titles).toEqual([
      { id: 'localhost-legend', title: 'title.localhost-legend.title', description: 'title.localhost-legend.description', where: 'title.localhost-legend.where', earned: false },
      { id: 'prompt-warden', title: 'title.prompt-warden.title', description: 'title.prompt-warden.description', where: 'title.prompt-warden.where', earned: false },
    ]);
    // a title is words, never a seal (AGENTS.md rule 1: no badge for beating a town's boss)
    expect(content().badges.titles.every((x) => !('seal' in x))).toBe(true);
    expect(badgeCase(g({ titles: ['localhost-legend'] }), content()).titles[0]!.earned).toBe(true);
  });
});

describe('save format 8: certificates, and format 10: they are badges now', () => {
  it('migrates a version-7 save to no badges, studies or titles and keeps everything else', () => {
    expect(SAVE_VERSION).toBeGreaterThanOrEqual(10);
    expect(MIGRATIONS[7]!({ a: 1 })).toEqual({ a: 1, certs: [], studied: [], titles: [] });
    const { badges: _b, certs: _c, studied: _s, titles: _t, dotfiles: _d, shell: _sh, jobs: _j, arcade: _a, ...v7game } = { ...newGame('nl', 9), money: 420, quests: { 'disk-full': 'done' as const } };
    const out = deserialize(JSON.stringify({ format: 'nines-save', version: 7, game: v7game }), 'en');
    expect(out).toEqual({ kind: 'ok', game: { ...v7game, badges: [], certs: [], studied: [], titles: [], dotfiles: {}, shell: 'bash', jobs: [], arcade: {}, par: {}, stars: [], intro: 'done', profile: null, lastTown: 'junior', visited: ['junior'], bag: {} } });
  });
  it('format 10 (Mark, 30 Nov 2026): what format 9 called certificates become badges, as they were; the new certificates start empty', () => {
    expect(MIGRATIONS[9]!({ a: 1, certs: ['shell-scout', 'threat-spotter'] })).toEqual({ a: 1, badges: ['shell-scout', 'threat-spotter'], certs: [], dotfiles: {}, shell: 'bash' });
    expect(MIGRATIONS[9]!({ a: 1 })).toEqual({ a: 1, badges: [], certs: [], dotfiles: {}, shell: 'bash' });
    const { badges: _b, certs: _c, dotfiles: _d, shell: _sh, ...rest } = g({ money: 99, studied: ['shell-scout', 'commit-keeper'], titles: ['localhost-legend'], quests: { 'exam-shell-scout': 'done' } });
    const v9 = { ...rest, certs: ['shell-scout'] };
    const out = deserialize(JSON.stringify({ format: 'nines-save', version: 9, game: v9 }), 'en');
    expect(out).toEqual({ kind: 'ok', game: { ...rest, badges: ['shell-scout'], certs: [], dotfiles: {}, shell: 'bash', intro: 'done', profile: null, lastTown: 'junior', visited: ['junior'], bag: {} } });
    // and a store that loads it shows the badge on the Badges screen, not a certificate
    const { slot, game } = openSave(memoryStorage({ [SAVE_KEY]: JSON.stringify({ format: 'nines-save', version: 9, game: v9 }) }), 'en', 1);
    const store = new GameStore(content(), game, slot);
    expect(store.game.badges).toEqual(['shell-scout']);
    expect(store.game.certs).toEqual([]);
    expect(store.badgeCase().earned).toBe(1);
  });
  it('round-trips the lists and repairs broken ones (strings only, each once)', () => {
    const game = g({ badges: ['shell-scout'], studied: ['shell-scout', 'commit-keeper'], titles: ['localhost-legend'] });
    expect(deserialize(serialize(game), 'en')).toEqual({ kind: 'ok', game });
    const broken = JSON.stringify({ format: 'nines-save', version: 10, game: { ...game, badges: ['shell-scout', 3, 'shell-scout', null], studied: 'all', titles: {} } });
    const r = deserialize(broken, 'en');
    expect(r.kind === 'ok' && [r.game.badges, r.game.studied, r.game.titles]).toEqual([['shell-scout'], [], []]);
  });
  it('a loaded save whose exams are done shows their certificates and titles (fitBadges), in the store too', () => {
    const done = g({ quests: { 'exam-cluster-cadet': 'done', 'cert-off': 'done' } });
    const fitted = fitBadges(done, content());
    expect([fitted.badges, fitted.titles]).toEqual([['cluster-cadet'], ['localhost-legend']]);
    expect(fitBadges(fitted, content())).toBe(fitted);
    const { slot, game } = openSave(memoryStorage({ [SAVE_KEY]: serialize(done) }), 'en', 1);
    const store = new GameStore(content(), game, slot);
    expect(store.game.badges).toEqual(['cluster-cadet']);
  });
  it('the store saves a study at once and tells the screens', () => {
    const storage = memoryStorage();
    const { slot, game } = openSave(storage, 'en', 1);
    const store = new GameStore(content(), game, slot);
    const changes: string[] = [];
    store.subscribe((_g, c) => changes.push(c.kind === 'study' ? `study:${c.badge}` : c.kind));
    expect(store.study('cloud-pathfinder')).toBe(true);
    expect(store.study('cloud-pathfinder')).toBe(true);
    expect(store.study('nope')).toBe(false);
    expect(changes).toEqual(['study:cloud-pathfinder']);
    expect(JSON.parse(storage.data.get(SAVE_KEY)!).game.studied).toEqual(['cloud-pathfinder']);
  });
});

describe('the library and its study desks', () => {
  const maps = () => content().maps.map((m) => readMap(m.id, m.map));
  it('stands in Junior Village with a bookcase per topic, the magazine table and the four Junior study desks; the Medior desks are in the Career Office', () => {
    const lib = maps().find((m) => m.id === 'library')!;
    expect(lib.objects.filter((o) => o.type === 'bookcase').map((o) => o.props['shelf']).sort()).toEqual(['cicd', 'cloud', 'git', 'kubernetes', 'linux', 'networking', 'security']);
    expect(lib.objects.filter((o) => o.type === 'magazines')).toHaveLength(1);
    expect(lib.objects.filter((o) => o.type === 'study').map((o) => o.props['badge'])).toEqual(JUNIOR);
    const office = maps().find((m) => m.id === 'career-office')!;
    expect(office.objects.filter((o) => o.type === 'study').map((o) => o.props['badge'])).toEqual(MEDIOR);
    // Ans keeps the library desk, inside it now; Junior Village's cameo-2 is free for a guest again
    expect(content().npcs.find((n) => n.id === 'ans')!.spawn).toMatchObject({ map: 'library', slot: 'npc-2' });
    expect([...content().npcs, ...content().quests.flatMap((q) => (q.npc ? [q.npc] : []))].some((n) => n.spawn.map === 'junior-village' && n.spawn.slot === 'cameo-2')).toBe(false);
  });
  it('every book says truthfully how to get it, and names no link', () => {
    const { library, locales } = content();
    const books = library.shelves.flatMap((s) => s.books);
    expect(books.length).toBeGreaterThanOrEqual(14);
    for (const b of books) {
      if (b.access === 'open') expect([b.licence, b.where], b.id).toEqual([expect.any(String), expect.any(String)]);
      else if (b.access === 'free') expect([b.licence, typeof b.where], b.id).toEqual([undefined, 'string']);
      else expect([b.licence, b.where], b.id).toEqual([undefined, undefined]);
      for (const v of [b.title, b.author, b.source, b.where ?? '']) expect(v).not.toMatch(/https?:|:\/\//);
      expect(locales.en[b.why]).toBeTruthy();
      expect(locales.nl[b.why]).toBeTruthy();
    }
    // the openly licensed ones Mark named, with the licences their own notices state
    const by = (id: string) => books.find((b) => b.id === id)!;
    expect([by('tlcl').author, by('tlcl').licence]).toEqual(['William Shotts', 'CC BY-NC-ND 3.0 US']);
    expect([by('pro-git').author, by('pro-git').licence]).toEqual(['Scott Chacon and Ben Straub', 'CC BY-NC-SA 3.0']);
    expect([by('sre-book').access, by('sre-book').licence]).toEqual(['open', 'CC BY-NC-ND 4.0']);
    // quotes come only from documentation that allows it, with attribution
    for (const n of library.shelves.flatMap((s) => s.nuggets ?? [])) expect(n.licence).toBe('CC BY 4.0 (creativecommons.org/licenses/by/4.0)');
    // a source is the publisher and year (or the site): proper names, never an English sentence
    for (const b of library.shelves.flatMap((s) => s.books)) expect(b.source, b.id).toMatch(/^[A-Z0-9a-z][^;]*?(, (19|20)\d\d)?$|^[a-z0-9.-]+\.[a-z]+$/);
  });
  it('the magazines are our own: no dates, no real company', () => {
    const { library, locales } = content();
    for (const m of library.magazines) {
      for (const l of ['en', 'nl'] as const) {
        const text = `${locales[l][m.headline]} ${locales[l][m.text]}`;
        expect(text, m.id).not.toMatch(/\b(19|20)\d\d\b|\b(Google|Amazon|AWS|Microsoft|Azure|Apple|Meta|Netflix|OpenAI|Anthropic|GitHub|GitLab)\b/);
      }
    }
  });
});
