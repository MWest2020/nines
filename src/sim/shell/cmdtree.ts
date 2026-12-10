// A command tree for the simulated tools that are built the way Go CLIs with subcommands usually are
// (gcx and its predecessor): `tool group sub [args] [flags]`, flags anywhere on the line, `-h`/`--help`
// on every level, and the errors such tools print ("Error: unknown flag: --x", "Error: unknown command
// "y" for "tool group""). The help text is ours: the shape of the real tool's help, in our own words.

import { type CmdResult, fail, ok } from './util';

export interface FlagDef {
  long: string;
  short?: string;
  /** bool takes no value; value one; array may repeat */
  kind: 'bool' | 'value' | 'array';
  /** the value's type word in help (string, int, duration) */
  type?: string;
  help: string;
  /** shown as (default "x") */
  def?: string;
  /** the values it takes (an output format): anything else is refused */
  choices?: string[];
}

export type TreeFlags = Record<string, string | boolean | string[]>;

export interface TreeNode {
  name: string;
  aliases?: string[];
  /** one line for the parent's list of commands */
  short: string;
  /** the help's first paragraph; `short` when absent */
  long?: string;
  /** the usage line's arguments, e.g. "[EXPR]" */
  args?: string;
  flags?: FlagDef[];
  children?: TreeNode[];
  run?: (f: TreeFlags, args: string[], path: string) => CmdResult;
  /** the root's --version (cobra prints it instead of running anything) */
  version?: () => string[];
}

export const HELP_FLAG: FlagDef = { long: 'help', short: 'h', kind: 'bool', help: 'help for this command' };

function flagLine(f: FlagDef, width: number): string {
  const left = `${f.short ? `-${f.short}, ` : '    '}--${f.long}${f.kind === 'bool' ? '' : ` ${f.type ?? (f.kind === 'array' ? 'stringArray' : 'string')}`}`;
  return `  ${left.padEnd(width)}   ${f.help}${f.def !== undefined ? ` (default ${JSON.stringify(f.def)})` : ''}`;
}

function flagBlock(list: FlagDef[]): string[] {
  const width = Math.max(...list.map((f) => `    --${f.long}${f.kind === 'bool' ? '' : ` ${f.type ?? 'string'}`}`.length));
  return [...list].sort((a, b) => (a.long < b.long ? -1 : 1)).map((f) => flagLine(f, width));
}

/** The help of one node, as such tools print it. */
export function helpOf(node: TreeNode, path: string, globals: FlagDef[]): string[] {
  const out = [node.long ?? node.short, '', 'Usage:'];
  if (node.run) out.push(`  ${path}${node.args ? ` ${node.args}` : ''} [flags]`);
  if (node.children?.length) out.push(`  ${path} [command]`);
  if (node.aliases?.length) out.push('', 'Aliases:', `  ${[node.name, ...node.aliases].join(', ')}`);
  if (node.children?.length) {
    const w = Math.max(...node.children.map((c) => c.name.length));
    out.push('', 'Available Commands:', ...node.children.map((c) => `  ${c.name.padEnd(w)}   ${c.short}`));
  }
  out.push('', 'Flags:', ...flagBlock([...(node.flags ?? []), { ...HELP_FLAG, help: `help for ${node.name}` }]));
  const g = globals.filter((x) => !(node.flags ?? []).some((f) => f.long === x.long));
  if (g.length > 0 && path.includes(' ')) out.push('', 'Global Flags:', ...flagBlock(g));
  if (node.children?.length) out.push('', `Use "${path} [command] --help" for more information about a command.`);
  return out;
}

const usageErr = (msg: string, path: string): CmdResult => fail([`Error: ${msg}`, `Run '${path} --help' for usage.`], 1);

/** Walk the words to a node, parse its flags, and run it (or print its help). */
export function runTree(root: TreeNode, args: string[], globals: FlagDef[]): CmdResult {
  // `tool help [command...]`: the help of that command, as cobra adds it to every tool
  if (args[0] === 'help' && !root.children?.some((c) => c.name === 'help')) {
    let n = root;
    let p = root.name;
    for (const w of args.slice(1)) {
      const c = n.children?.find((x) => x.name === w || (x.aliases ?? []).includes(w));
      if (!c) return fail([`Unknown help topic [\`${args.slice(1).join(' ')}\`]`, ...helpOf(root, root.name, globals)], 1);
      n = c;
      p = `${p} ${c.name}`;
    }
    return ok(helpOf(n, p, globals));
  }
  let node = root;
  let path = root.name;
  const words: string[] = [];
  const versionFlag: FlagDef[] = root.version ? [{ long: 'version', kind: 'bool', help: `version for ${root.name}` }] : [];
  const allFlags = (): FlagDef[] => [...(node.flags ?? []), ...globals, HELP_FLAG, ...(node === root ? versionFlag : [])];
  // first pass: find the node (the words that name subcommands), keeping flags and arguments
  const rest: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i]!;
    if (a === '--') {
      words.push(...args.slice(i + 1));
      break;
    }
    if (a.startsWith('-') && a.length > 1) {
      rest.push(a);
      // a value flag of what we know so far takes the next word with it
      const name = a.startsWith('--') ? a.slice(2) : a.slice(1);
      const def = a.startsWith('--') ? allFlags().find((f) => f.long === name) : a.length === 2 ? allFlags().find((f) => f.short === name) : undefined;
      if (def && def.kind !== 'bool' && !a.includes('=') && i + 1 < args.length) rest.push(args[++i]!);
      continue;
    }
    const child = words.length === 0 ? node.children?.find((c) => c.name === a || (c.aliases ?? []).includes(a)) : undefined;
    if (child) {
      node = child;
      path = `${path} ${child.name}`;
      continue;
    }
    words.push(a);
  }
  // second pass: the flags, against this node's and the global ones
  const f: TreeFlags = {};
  const defs = allFlags();
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i]!;
    let def: FlagDef | undefined;
    let value: string | undefined;
    if (a.startsWith('--')) {
      const eq = a.indexOf('=');
      const name = eq < 0 ? a.slice(2) : a.slice(2, eq);
      def = defs.find((x) => x.long === name);
      if (!def) return usageErr(`unknown flag: --${name}`, path);
      if (eq >= 0) value = a.slice(eq + 1);
    } else {
      const ch = a.slice(1, 2);
      def = defs.find((x) => x.short === ch);
      if (!def) return usageErr(`unknown shorthand flag: '${ch}' in ${a}`, path);
      // stacked booleans (-vv, -vh): each letter a flag of its own, as pflag reads them
      if (def.kind === 'bool' && a.length > 2 && a[2] !== '=') {
        for (const c of a.slice(1)) {
          const d = defs.find((x) => x.short === c);
          if (!d) return usageErr(`unknown shorthand flag: '${c}' in ${a}`, path);
          if (d.kind !== 'bool') return usageErr(`flag needs an argument: '${c}' in ${a}`, path);
          f[d.long] = true;
        }
        continue;
      }
      if (a.length > 2) value = a.slice(a[2] === '=' ? 3 : 2);
    }
    if (def.kind === 'bool') {
      if (value !== undefined && value !== 'true' && value !== 'false') return usageErr(`invalid argument "${value}" for "--${def.long}" flag: strconv.ParseBool: parsing "${value}": invalid syntax`, path);
      f[def.long] = value !== 'false';
      continue;
    }
    if (value === undefined) {
      value = rest[++i];
      if (value === undefined) return usageErr(`flag needs an argument: --${def.long}`, path);
    }
    if (def.choices && !def.choices.includes(value)) return usageErr(`unknown ${def.long === 'output' ? 'output format' : `value for --${def.long}`} "${value}". Valid ${def.long === 'output' ? 'formats' : 'values'} are: ${def.choices.join(', ')}`, path);
    if (def.kind === 'array') f[def.long] = [...((f[def.long] as string[] | undefined) ?? []), value];
    else f[def.long] = value;
  }
  if (f['help'] === true) return ok(helpOf(node, path, globals));
  if (f['version'] === true && node === root && root.version) return ok(root.version());
  if (!node.run) {
    if (words.length > 0) return usageErr(`unknown command "${words[0]}" for "${path}"`, path);
    return ok(helpOf(node, path, globals));
  }
  return node.run(f, words, path);
}

/** A table as such tools print it: upper-case headers, columns three spaces apart. */
export function table(head: string[], rows: string[][]): string[] {
  const w = head.map((h, i) => Math.max(h.length, ...rows.map((r) => (r[i] ?? '').length)));
  const line = (r: string[]) => r.map((c, i) => (i === r.length - 1 ? c : c.padEnd(w[i]!))).join('   ').trimEnd();
  return [line(head), ...rows.map(line)];
}

/** The error for an output format this command does not have; null when it has it. */
export function badOutput(path: string, format: string, allowed: string[]): CmdResult | null {
  return allowed.includes(format) ? null : usageErr(`unknown output format "${format}". Valid formats are: ${allowed.join(', ')}`, path);
}

/** The smallest and largest of many numbers, NaN left out (no spread: a range may hold 500 000 points). */
export function extent(values: Iterable<number>): { lo: number; hi: number } | null {
  let lo = Infinity;
  let hi = -Infinity;
  for (const v of values) {
    if (Number.isNaN(v)) continue;
    if (v < lo) lo = v;
    if (v > hi) hi = v;
  }
  return lo === Infinity ? null : { lo, hi };
}

export { usageErr };
