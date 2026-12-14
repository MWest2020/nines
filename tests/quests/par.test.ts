// Par on terminal quests (DESIGN.md, Par): every quest with a par is played here by a short
// reference solution, as a player types it, one command per line (opening the editor counts,
// saving does not). The par may not be below that solution, nor more than PAR_SLACK above it: par
// is a good play, which reads a little before it fixes. Chaining lines with && can still beat it,
// and may: that is what "Under par!" is for.

import { describe, expect, it } from 'vitest';
import { createSession, run, saveFile } from '../../src/sim/session';
import { contentWith, t } from '../helpers';
import { file, SOLUTIONS, type Step } from './solutions';

/** The release flags whose quests have a par and a reference solution here (a preview build's content). */
const PAR_FLAGS = ['observatory', 'certQuest'];

/** How far above the shortest known solution a par may be. */
const PAR_SLACK = 4;

/** Play the steps as typed: a save opens the editor first (one command), then saves. */
function play(id: string, steps: Step[]): { won: boolean; commands: number } {
  const q = contentWith(PAR_FLAGS).quests.find((x) => x.id === id);
  if (!q?.scenario) throw new Error(`no terminal quest ${id}`);
  const s = createSession(q.scenario, { t, packages: contentWith(PAR_FLAGS).packages });
  let won = false;
  for (const st of steps) {
    if (typeof st === 'string') won = run(s, st).won || won;
    else {
      const opened = run(s, `edit ${st.edit}`);
      expect(opened.ui?.editor, `${id}: edit ${st.edit}`).toBeDefined();
      won = saveFile(s, st.edit, st.change(file(s, st.edit))).won || won;
    }
  }
  return { won, commands: s.state.counters.commands };
}

describe('par on terminal quests', () => {
  const withPar = contentWith(PAR_FLAGS).quests.filter((q) => q.scenario?.par !== undefined);

  it('a good set of terminal quests has a par, and each has a reference solution here', () => {
    expect(withPar.length).toBeGreaterThanOrEqual(20);
    expect(withPar.map((q) => q.id).filter((id) => !(id in SOLUTIONS))).toEqual([]);
    // hustles and timed exams have none: a low count is no reason to rush a hustle or an exam
    for (const q of withPar) {
      expect(q.quest.kind, q.id).not.toBe('hustle');
      expect(q.scenario!.exam, q.id).toBeUndefined();
    }
  });

  for (const [id, steps] of Object.entries(SOLUTIONS)) {
    it(`${id}: the reference solution wins, and par is not below it`, () => {
      const par = contentWith(PAR_FLAGS).quests.find((q) => q.id === id)?.scenario?.par;
      expect(par, `${id} has a par`).toBeDefined();
      const r = play(id, steps);
      expect(r.won, `${id} wins`).toBe(true);
      expect(par!, `${id}: par ${par} is below the reference solution (${r.commands})`).toBeGreaterThanOrEqual(r.commands);
      expect(par! - r.commands, `${id}: par ${par} is far above the reference solution (${r.commands})`).toBeLessThanOrEqual(PAR_SLACK);
    });
  }
});
