// Write the mentor-hint Worker's hint pack (tools/hints/pack.ts) from the content:
//   node tools/hints/write-pack.mjs
// tests/hints/pack.test.ts fails while the committed worker/hints/src/hint-pack.json is out of date.

import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { withTs } from './ts.mjs';

const ROOT = join(import.meta.dirname, '..', '..');
const OUT = join(ROOT, 'worker', 'hints', 'src', 'hint-pack.json');

await withTs(ROOT, async (load) => {
  const { contentWith } = await load('tests/helpers.ts');
  const { buildPack, packJson, PREVIEW_RELEASE } = await load('tools/hints/pack.ts');
  const pack = buildPack(contentWith(PREVIEW_RELEASE));
  writeFileSync(OUT, packJson(pack));
  console.log(`hint pack: ${Object.keys(pack.quests).length} quests -> ${OUT.slice(ROOT.length + 1)}`);
});
