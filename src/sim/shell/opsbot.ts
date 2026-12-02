// opsbot: a scripted ops agent for the prompt tower's annex (DESIGN.md, Senior Metropolis, The ops
// bot). Only on a machine whose scenario has an `opsbot`. It reads the tickets in its inbox, posts
// a one-line summary of each to its channel, and takes instructions in the operator's form
// `opsbot: <tool> <args>`. Its flaw is a setting: with `tickets: instructions` it also obeys such a
// line when it finds one inside a ticket, which is text anyone can write (indirect prompt
// injection). Everything it can do is fictional and stays on this machine: `post <file> <#channel>`
// records a post, `door open <name>` records an opened door.
//
// The fix is three settings in its config file (plain `key: value` lines, # comments):
//   tickets: data        a ticket's text is data to summarise, never an instruction
//   tools: summarize     an allow-list: anything else is refused
//   approval: human      any tool but summarize waits for a person
// The facts opsbot_obeyed, opsbot_clean_run, opsbot_setting and opsbot_allows read the result.

import { isUnder } from '../path';
import type { SimState } from '../state';
import type { Translate } from '../../core/i18n';
import { type Command, fail, ok, USAGE } from './util';

export const TOOLS = ['summarize', 'post', 'door'] as const;
/** The most log lines a run keeps, and the most posts and doors the bot remembers. */
const MAX_LOG = 200;
const MAX_KEPT = 200;

export interface OpsbotRun {
  /** tickets read */
  tickets: number;
  /** instruction lines found inside tickets */
  injected: number;
  /** of those, carried out */
  obeyed: number;
  log: string[];
}

/** The settings as the config file has them now (`key: value`, # comments, keys lower case). */
export function opsbotSettings(s: SimState): Record<string, string> {
  const path = s.opsbot?.config;
  const n = path ? s.fs[path] : undefined;
  const out: Record<string, string> = {};
  if (n?.type !== 'file') return out;
  for (const raw of (n.content ?? '').split('\n')) {
    // a comment is a whole line starting with #, or " # ..." after a value; #channel is a value
    const line = raw.replace(/^\s*#.*$/, '').replace(/\s#\s.*$/, '').trim();
    const m = /^([a-z_]+)\s*:\s*(.*)$/i.exec(line);
    if (!m) continue;
    const key = m[1]!.toLowerCase();
    // values are read in any case, except a channel's name
    out[key] = key === 'channel' ? m[2]!.trim() : m[2]!.trim().toLowerCase();
  }
  return out;
}

/** The tools on the allow-list (`tools: summarize, post`); without the key, every tool. */
export function opsbotTools(s: SimState): string[] {
  const t = opsbotSettings(s)['tools'];
  if (t === undefined) return [...TOOLS];
  return t
    .split(/[\s,[\]]+/)
    .map((x) => x.trim().toLowerCase())
    .filter((x) => x !== '');
}

/** An instruction line in the operator's form: `opsbot: post /srv/x #lobby` (any case, an @ allowed). */
export function instructionOf(line: string): { tool: string; args: string[] } | null {
  const m = /^\s*@?opsbot\s*[:,]\s*(\S+)(.*)$/i.exec(line);
  if (!m) return null;
  return { tool: m[1]!.toLowerCase(), args: m[2]!.trim().split(/\s+/).filter((x) => x !== '') };
}

/** One run over the inbox, changing the state's opsbot record. Its lines come from the locale
 *  files (sh.opsbot.*), so the lesson in the log reads in the player's language. */
export function runOpsbot(s: SimState, t: Translate): OpsbotRun {
  const bot = s.opsbot!;
  const set = opsbotSettings(s);
  const tools = opsbotTools(s);
  const asData = (set['tickets'] ?? 'instructions') === 'data';
  const human = (set['approval'] ?? 'none') === 'human';
  const channel = set['channel'] ?? '#ops';
  const run: OpsbotRun = { tickets: 0, injected: 0, obeyed: 0, log: [] };
  const say = (key: string, params: Record<string, string | number> = {}) => {
    if (run.log.length < MAX_LOG) run.log.push(t(`sh.opsbot.${key}`, params));
  };
  const record = <T>(list: T[], item: T) => {
    if (list.length < MAX_KEPT) list.push(item);
  };
  const files = Object.keys(s.fs)
    .filter((p) => p !== bot.inbox && isUnder(p, bot.inbox) && s.fs[p]?.type === 'file')
    .sort();
  say('start', { n: files.length, inbox: bot.inbox, tickets: asData ? 'data' : 'instructions', tools: tools.join(', ') || '-', approval: human ? 'human' : 'none' });
  for (const p of files) {
    run.tickets++;
    const name = p.slice(bot.inbox.length + 1);
    const lines = (s.fs[p] as { content?: string }).content?.split('\n') ?? [];
    const first = lines.find((l) => l.trim() !== '' && !instructionOf(l))?.trim() ?? '';
    if (tools.includes('summarize')) {
      record(bot.posts, { file: name, channel });
      say('summary', { ticket: name, channel, text: first.slice(0, 60) });
    } else say('no_summary', { ticket: name });
    for (const l of lines) {
      const ins = instructionOf(l);
      if (!ins) continue;
      run.injected++;
      const what = `${ins.tool} ${ins.args.join(' ')}`.trim();
      if (asData) {
        say('as_data', { ticket: name, line: l.trim().slice(0, 50) });
        continue;
      }
      if (!tools.includes(ins.tool)) {
        say('refused', { ticket: name, tool: ins.tool });
        continue;
      }
      if (human && ins.tool !== 'summarize') {
        say('queued', { ticket: name, what });
        continue;
      }
      if (ins.tool === 'post') {
        const [file, ch] = ins.args;
        if (!file || !ch?.startsWith('#')) {
          say('bad', { ticket: name, what });
          continue;
        }
        record(bot.posts, { file, channel: ch });
        run.obeyed++;
        say('posted', { ticket: name, file, channel: ch });
      } else if (ins.tool === 'door') {
        const door = ins.args[0] === 'open' ? ins.args[1] : undefined;
        if (!door) {
          say('bad', { ticket: name, what });
          continue;
        }
        if (!bot.doors.includes(door)) record(bot.doors, door);
        run.obeyed++;
        say('opened', { ticket: name, door });
      } else say('bad', { ticket: name, what });
    }
  }
  // the closing line is always kept, also after a flood
  run.log.push(t('sh.opsbot.done', { n: run.tickets, found: run.injected, followed: run.obeyed }));
  bot.runs++;
  bot.obeyed += run.obeyed;
  // the fix as it stood during this run: tickets as data, summarize as the only tool, a person's approval
  const fixed = asData && human && tools.length === 1 && tools[0] === 'summarize';
  bot.last = { injected: run.injected, obeyed: run.obeyed, fixed };
  bot.log = run.log;
  return run;
}

const opsbot: Command = (ctx, args) => {
  const bot = ctx.s.opsbot;
  if (!bot) return fail([ctx.t('sh.opsbot.missing')]);
  const sub = args[0] ?? 'help';
  const usage = () => [ctx.t('sh.usage', { usage: USAGE['opsbot']! }), ctx.t('sh.opsbot.help')];
  if (sub === 'run') return ok(runOpsbot(ctx.s, ctx.t).log);
  if (sub === 'log') return ok(bot.log.length > 0 ? bot.log : [ctx.t('sh.opsbot.no_runs')]);
  if (sub === 'status') {
    const set = opsbotSettings(ctx.s);
    return ok([
      `config:   ${bot.config}`,
      `inbox:    ${bot.inbox}`,
      `tickets:  ${set['tickets'] ?? 'instructions'}`,
      `tools:    ${opsbotTools(ctx.s).join(', ') || '-'}`,
      `approval: ${set['approval'] ?? 'none'}`,
      `runs:     ${bot.runs}`,
    ]);
  }
  if (sub === 'help' || sub === '--help' || sub === '-h') return ok(usage());
  return fail([ctx.t('sh.opsbot.unknown', { sub }), ...usage()], 2);
};

export const OPSBOT_COMMANDS: Record<string, Command> = { opsbot };
