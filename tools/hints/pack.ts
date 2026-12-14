// The hint pack (docs/plans/claude-hints.md, section 2): what the mentor-hint Worker knows about each
// terminal quest, per language: its title, goal, objectives and static hints. The Worker holds this
// text itself, so a player sends only {quest, lang, level, hint, lines} and nobody can use the
// endpoint as a free general model: the prompt's prefix is ours, and byte-stable for the cache.
//
// Written to worker/hints/src/hint-pack.json by `node tools/hints/write-pack.mjs`; tests/hints/pack.test.ts
// fails when the committed file is not what the content gives. Content behind a release flag is left
// out (the pack is built from the committed flags), except the flags of PREVIEW_RELEASE: a preview
// built with the mentor hint (tools/preview/deploy.sh) has those quests, so the Worker must know them.
// Everything a hint has no use for is left out:
// dialogue, files and passwords. The reference solution is in only as `forbid`: the lines a hint may
// never contain (its commands, and the lines its edits add), which the Worker's answer check refuses.

import { questKey, type ContentBundle, type LocaleId } from '../../src/content/types';
import { createTranslator } from '../../src/core/i18n';
import { createSession, run, saveFile } from '../../src/sim/session';
import { file, SOLUTIONS } from '../../tests/quests/solutions';

export interface PackQuest {
  title: string;
  summary: string;
  motd: string;
  objectives: string[];
  /** the static hints by their locale key (what the client sends as `hint`) */
  hints: Record<string, string>;
  /** the reference solution's lines, normalised (forbidNorm): a hint containing one is refused */
  forbid: string[];
}

export interface HintPack {
  schema: 1;
  quests: Record<string, Record<LocaleId, PackQuest>>;
}

export const LANGS: readonly LocaleId[] = ['en', 'nl'];

/** Release flags whose terminal quests are in the pack: the observatory's preview has the mentor hint
 *  (tools/preview/deploy.sh, Mark's go of 10 Dec 2026). Their texts name no brand; a command can name a
 *  data source type (gcx datasources loki query), which only the Worker holds, never the game's build.
 *  certQuest: the hints preview has the expired certificate (Mark's mail of 14 Dec 2026). */
export const PREVIEW_RELEASE: readonly string[] = ['observatory', 'certQuest'];

/** A template's times (@{03:12:01|%H:%M}) become an ellipsis: the mentor needs no clock. */
const plain = (s: string): string => s.replace(/@\{[^}]*\}/g, '…').replace(/\s+/g, ' ').trim();

/** How a hint and a solution line are compared: lower case, no quotes or backticks, one space. */
export const forbidNorm = (s: string): string => s.toLowerCase().replace(/[`'"‘’“”]/g, '').replace(/[‐‑‒–—−]/g, '-').replace(/\s+/g, ' ').trim();

/** The lines of a quest's reference solution (tests/quests/solutions.ts): its commands, and the lines
 *  its edits add to a file, at least 5 characters; none for a quest without one. */
export function solutionLines(bundle: ContentBundle, id: string): string[] {
  const q = bundle.quests.find((x) => x.id === id);
  const steps = SOLUTIONS[id];
  if (!q?.scenario || !steps) return [];
  const t = createTranslator(bundle.locales, 'en');
  const s = createSession(q.scenario, { t, packages: bundle.packages });
  const out: string[] = [];
  for (const st of steps) {
    if (typeof st === 'string') {
      out.push(st);
      run(s, st);
    } else {
      run(s, `edit ${st.edit}`);
      const before = file(s, st.edit).split('\n').map((l) => l.trim());
      const after = st.change(file(s, st.edit));
      for (const l of after.split('\n').map((x) => x.trim())) {
        if (before.includes(l)) continue;
        out.push(l);
        // the new value on its own too (croissant: 1.80 -> 1.80), when it has a digit and is no tiny number
        const value = /[:=]\s*["']?([^\s"',;]+)/.exec(l)?.[1] ?? '';
        if (/\d/.test(value) && value.length >= 3) out.push(value);
      }
      saveFile(s, st.edit, after);
    }
  }
  // a bare key (cache:, severity:) or a lone bracket gives nothing away and would refuse harmless hints
  const telling = (l: string): boolean => !/^[\w.-]*:?$/.test(l) || /\d/.test(l);
  return [...new Set(out.map(forbidNorm).filter((l) => (l.length >= 5 || (/\d/.test(l) && l.length >= 3)) && telling(l)))];
}

export function buildPack(bundle: ContentBundle): HintPack {
  const quests: HintPack['quests'] = {};
  const ids = bundle.quests.filter((q) => q.scenario && (q.scenario.hints?.length ?? 0) > 0).map((q) => q.id).sort();
  for (const id of ids) {
    const q = bundle.quests.find((x) => x.id === id)!;
    const s = q.scenario!;
    const per = {} as Record<LocaleId, PackQuest>;
    const forbid = solutionLines(bundle, id);
    for (const lang of LANGS) {
      const t = createTranslator(bundle.locales, lang);
      const k = (key: string): string => plain(t(questKey(id, key)));
      per[lang] = {
        title: k(q.quest.title),
        summary: k(q.quest.summary),
        motd: k(s.motd),
        objectives: s.objectives.map((o) => k(o.text)),
        hints: Object.fromEntries((s.hints ?? []).map((h) => [h.text, k(h.text)])),
        forbid,
      };
    }
    quests[id] = per;
  }
  return { schema: 1, quests };
}

/** The file as committed: stable key order, two-space indent, a newline at the end. */
export function packJson(pack: HintPack): string {
  return `${JSON.stringify(pack, null, 2)}\n`;
}
