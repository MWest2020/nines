// The hint pack (docs/plans/claude-hints.md, section 2): what the mentor-hint Worker knows about each
// terminal quest, per language: its title, goal, objectives and static hints. The Worker holds this
// text itself, so a player sends only {quest, lang, level, hint, lines} and nobody can use the
// endpoint as a free general model: the prompt's prefix is ours, and byte-stable for the cache.
//
// Written to worker/hints/src/hint-pack.json by `node tools/hints/write-pack.mjs`; tests/hints/pack.test.ts
// fails when the committed file is not what the content gives. Content behind a release flag is left
// out (the pack is built from the committed flags), and so is everything a hint has no use for:
// dialogue, files, passwords, the reference solutions.

import { questKey, type ContentBundle, type LocaleId } from '../../src/content/types';
import { createTranslator } from '../../src/core/i18n';

export interface PackQuest {
  title: string;
  summary: string;
  motd: string;
  objectives: string[];
  /** the static hints by their locale key (what the client sends as `hint`) */
  hints: Record<string, string>;
}

export interface HintPack {
  schema: 1;
  quests: Record<string, Record<LocaleId, PackQuest>>;
}

export const LANGS: readonly LocaleId[] = ['en', 'nl'];

/** A template's times (@{03:12:01|%H:%M}) become an ellipsis: the mentor needs no clock. */
const plain = (s: string): string => s.replace(/@\{[^}]*\}/g, '…').replace(/\s+/g, ' ').trim();

export function buildPack(bundle: ContentBundle): HintPack {
  const quests: HintPack['quests'] = {};
  const ids = bundle.quests.filter((q) => q.scenario && (q.scenario.hints?.length ?? 0) > 0).map((q) => q.id).sort();
  for (const id of ids) {
    const q = bundle.quests.find((x) => x.id === id)!;
    const s = q.scenario!;
    const per = {} as Record<LocaleId, PackQuest>;
    for (const lang of LANGS) {
      const t = createTranslator(bundle.locales, lang);
      const k = (key: string): string => plain(t(questKey(id, key)));
      per[lang] = {
        title: k(q.quest.title),
        summary: k(q.quest.summary),
        motd: k(s.motd),
        objectives: s.objectives.map((o) => k(o.text)),
        hints: Object.fromEntries((s.hints ?? []).map((h) => [h.text, k(h.text)])),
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
