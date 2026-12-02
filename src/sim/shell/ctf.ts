// The CTF board's flags (DESIGN.md, Kraakwijk, The CTF board): a square's machine has a flag
// (scenario `ctf.flag`, our own NINES{...} format); `flag submit NINES{...}` hands one in. The right one
// solves the square (flag_found()); a wrong one is a failed attempt, nothing worse.

import { type Command, fail, ok } from './util';

export const FLAG_FORMAT = /^NINES\{[A-Za-z0-9_!?.-]{1,60}\}$/;

const flag: Command = (ctx, args) => {
  const [sub, value, ...extra] = args;
  if (sub !== 'submit' || value === undefined || extra.length > 0) return fail([ctx.t('sh.usage', { usage: 'flag submit NINES{...}' })], 2);
  const want = ctx.spec.ctf?.flag;
  if (want === undefined) return fail([ctx.t('sh.flag_none')], 1);
  if (value.trim() === want) {
    const again = ctx.s.flagFound;
    ctx.s.flagFound = true;
    return ok([ctx.t(again ? 'sh.flag_again' : 'sh.flag_right')]);
  }
  return fail([ctx.t(FLAG_FORMAT.test(value.trim()) ? 'sh.flag_wrong' : 'sh.flag_format')], 1);
};

export const CTF_COMMANDS: Record<string, Command> = { flag };
