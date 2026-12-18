// CI only (.github/workflows/ios-sim.yml): a save that puts the player in the server room in front of the
// disk-full rack, the way tools/store/screenshots.py seeds its saves, so one tap on "Use or talk" opens the
// terminal. Written into dist/ after the build and before `cap sync`; never in a build that ships.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

if (process.env.NINES_CI_SEED !== '1') throw new Error('seed.mjs is for the ios-sim workflow only (NINES_CI_SEED=1): a seeded dist/ must never ship');
const dist = process.argv[2] ?? 'dist';
const game = {
  locale: 'en', money: 430, xp: { linux: 60 }, quests: { 'service-down': 'done' }, items: [], flags: {},
  tech_debt: 0, seed: 4242, ticks: 3, claimed: [], tokens: 2, hints: {}, path: null, karma: 10, strikes: 0,
  caught: 0, probation: false, contractor: false, earlyPlayer: true,
  player: { map: 'server-room', x: 4, y: 4, facing: 'up' },
};
const save = JSON.stringify({ format: 'nines-save', version: 5, game });
writeFileSync(join(dist, 'ci-seed.js'), `localStorage.setItem('nines.save', ${JSON.stringify(save)});\n`);
const index = join(dist, 'index.html');
const html = readFileSync(index, 'utf8');
const at = html.indexOf('<script type="module"');
if (at < 0) throw new Error('dist/index.html has no module script');
writeFileSync(index, `${html.slice(0, at)}<script src="./ci-seed.js"></script>\n    ${html.slice(at)}`);
console.log('seeded dist/ with the server-room save');
