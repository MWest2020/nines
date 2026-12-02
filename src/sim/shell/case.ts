// accuse <name>: the end of a whodunit (DESIGN.md, The tape case). Only on a machine whose
// scenario has a `case`. The name is matched against the case's suspects (the full name, or a
// first or last name that only one suspect has). It holds when it is the culprit and the
// scenario's proven_when is true (the files that prove it have been read); anything else is "not
// proven", which costs nothing and never says whether the name was right.

import { test } from '../../rules/expr';
import { type Command, fail, ok, USAGE } from './util';

/** At most this many accusations are remembered (the accusations() fact counts them all the same). */
const MAX_KEPT = 100;

const norm = (s: string): string => s.trim().replace(/\s+/g, ' ').toLowerCase();

/** The suspect a typed name means: the full name, or a word of exactly one suspect's name. */
export function matchSuspect(suspects: readonly string[], typed: string): { one: string } | { several: string[] } | null {
  const want = norm(typed);
  if (want === '') return null;
  const full = suspects.find((s) => norm(s) === want);
  if (full) return { one: full };
  const byWord = suspects.filter((s) => norm(s).split(' ').includes(want));
  if (byWord.length === 1) return { one: byWord[0]! };
  return byWord.length > 1 ? { several: byWord } : null;
}

const accuse: Command = (ctx, args) => {
  const c = ctx.s.case;
  if (!c) return fail([ctx.t('sh.usage', { usage: USAGE['accuse']! })]);
  const typed = args.join(' ');
  const list = c.suspects.join(', ');
  if (norm(typed) === '') return fail([ctx.t('sh.usage', { usage: USAGE['accuse']! }), ctx.t('sh.accuse_list', { list })], 2);
  if (c.solved) return ok([ctx.t('sh.accuse_closed')]);
  const m = matchSuspect(c.suspects, typed);
  if (!m) return fail([ctx.t('sh.accuse_unknown', { name: typed.trim(), list })]);
  if ('several' in m) return fail([ctx.t('sh.accuse_ambiguous', { name: typed.trim(), list: m.several.join(', ') })]);
  const name = m.one;
  if (c.accused.length < MAX_KEPT) c.accused.push(name);
  else c.accused[MAX_KEPT - 1] = name;
  c.count++;
  const right = norm(name) === norm(ctx.spec.case?.culprit ?? '');
  const proven = right && (ctx.caseRule === null || test(ctx.caseRule, ctx.env));
  if (!proven) return fail([ctx.t('sh.accuse_not_proven', { name })]);
  c.solved = true;
  return ok([ctx.t('sh.accuse_proven', { name })]);
};

export const CASE_COMMANDS: Record<string, Command> = { accuse };
