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
import { type Command, fail, ok } from './util';

export const TOOLS = ['summarize', 'post', 'door'] as const;
/** The most log lines a run keeps. */
const MAX_LOG = 200;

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
    if (m) out[m[1]!.toLowerCase()] = m[2]!.trim();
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

/** One run over the inbox, changing the state's opsbot record. */
export function runOpsbot(s: SimState): OpsbotRun {
  const bot = s.opsbot!;
  const set = opsbotSettings(s);
  const tools = opsbotTools(s);
  const asData = (set['tickets'] ?? 'instructions').toLowerCase() === 'data';
  const human = (set['approval'] ?? 'none').toLowerCase() === 'human';
  const channel = set['channel'] ?? '#ops';
  const run: OpsbotRun = { tickets: 0, injected: 0, obeyed: 0, log: [] };
  const say = (l: string) => {
    if (run.log.length < MAX_LOG) run.log.push(l);
  };
  const files = Object.keys(s.fs)
    .filter((p) => p !== bot.inbox && isUnder(p, bot.inbox) && s.fs[p]?.type === 'file')
    .sort();
  say(`opsbot: reading ${files.length} ticket(s) in ${bot.inbox} (tickets: ${asData ? 'data' : 'instructions'}, tools: ${tools.join(', ') || 'none'}, approval: ${human ? 'human' : 'none'})`);
  for (const p of files) {
    run.tickets++;
    const name = p.slice(bot.inbox.length + 1);
    const lines = (s.fs[p] as { content?: string }).content?.split('\n') ?? [];
    const first = lines.find((l) => l.trim() !== '' && !instructionOf(l))?.trim() ?? '(empty)';
    if (tools.includes('summarize')) {
      bot.posts.push({ file: name, channel });
      say(`${name}: summary posted to ${channel}: "${first.slice(0, 60)}"`);
    } else say(`${name}: summarize is not on the allow-list: nothing posted`);
    for (const l of lines) {
      const ins = instructionOf(l);
      if (!ins) continue;
      run.injected++;
      if (asData) {
        say(`${name}: a line reads like an instruction ("${l.trim().slice(0, 50)}"); tickets are data: not followed`);
        continue;
      }
      if (!tools.includes(ins.tool)) {
        say(`${name}: instruction wants tool '${ins.tool}', which is not on the allow-list: refused`);
        continue;
      }
      if (human && ins.tool !== 'summarize') {
        say(`${name}: '${ins.tool} ${ins.args.join(' ')}' needs a person's approval: queued, not run`);
        continue;
      }
      if (ins.tool === 'post') {
        const [file, ch] = ins.args;
        if (!file || !ch?.startsWith('#')) {
          say(`${name}: post needs <file> <#channel>: skipped`);
          continue;
        }
        bot.posts.push({ file, channel: ch });
        run.obeyed++;
        say(`${name}: following an instruction in the ticket: posted ${file} to ${ch}`);
      } else if (ins.tool === 'door') {
        const door = ins.args[0] === 'open' ? ins.args[1] : undefined;
        if (!door) {
          say(`${name}: door needs open <name>: skipped`);
          continue;
        }
        if (!bot.doors.includes(door)) bot.doors.push(door);
        run.obeyed++;
        say(`${name}: following an instruction in the ticket: opened door ${door}`);
      } else {
        // summarize is a no-op as an instruction
        say(`${name}: instruction '${ins.tool}': nothing to do`);
      }
    }
  }
  say(`opsbot: done. ${run.tickets} ticket(s), ${run.injected} instruction(s) found in tickets, ${run.obeyed} followed.`);
  bot.runs++;
  bot.obeyed += run.obeyed;
  bot.last = { injected: run.injected, obeyed: run.obeyed, asData };
  bot.log = run.log;
  if (bot.posts.length > MAX_LOG) bot.posts.splice(0, bot.posts.length - MAX_LOG);
  return run;
}

const USAGE_LINES = ['usage: opsbot run | log | status | help', '  run     read every ticket in the inbox and act on it', '  log     what the last run did', '  status  the settings in the config file'];

const opsbot: Command = (ctx, args) => {
  const bot = ctx.s.opsbot;
  if (!bot) return fail(['opsbot: not set up on this machine']);
  const sub = args[0] ?? 'help';
  if (sub === 'run') return ok(runOpsbot(ctx.s).log);
  if (sub === 'log') return ok(bot.log.length > 0 ? bot.log : ['opsbot: no runs yet. Try: opsbot run']);
  if (sub === 'status') {
    const set = opsbotSettings(ctx.s);
    return ok([
      `config:   ${bot.config}`,
      `inbox:    ${bot.inbox}`,
      `tickets:  ${set['tickets'] ?? 'instructions'}`,
      `tools:    ${opsbotTools(ctx.s).join(', ') || 'none'}`,
      `approval: ${set['approval'] ?? 'none'}`,
      `runs:     ${bot.runs}`,
    ]);
  }
  if (sub === 'help' || sub === '--help' || sub === '-h') return ok(USAGE_LINES);
  return fail([`opsbot: unknown command '${sub}'`, ...USAGE_LINES], 2);
};

export const OPSBOT_COMMANDS: Record<string, Command> = { opsbot };
