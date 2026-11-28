// Writing into the simulated filesystem from the shell: redirection (`>`, `>>`), tee, touch,
// mkdir, cp, rmdir; plus cut, and the variable built-ins export, unset, true and false. Every
// write checks what a real one would: the folder exists, the target is not a folder, and the
// mount has room ("No space left on device" on the disk-full machine). A file written here is
// capped at MAX_FILE bytes, so a runaway loop of appends cannot grow the state without bound.

import { has, own, setOwn } from '../../rules/own';
import { basename, dirname, isUnder, join } from '../path';
import { utf8Length } from '../size';
import { ensureDir, type SimState, writeFile } from '../state';
import { isDir, listDir, mountFor, mountUsed, subtree } from '../vfs';
import { environment } from './basic';
import { abs, type Command, fail, nowOf, fileLines, flags, isResult, ok } from './util';

/** The largest file the shell writes (redirection, tee, cp): 1 MiB. */
export const MAX_FILE = 1024 * 1024;

/** Can a file be written here? An error in bash's words, or null. */
export function writable(s: SimState, p: string, shown: string, who = 'bash'): string | null {
  if (p === '/dev/null') return null;
  if (s.fs[p]?.type === 'dir') return `${who}: ${shown}: Is a directory`;
  if (!isDir(s, dirname(p))) return `${who}: ${shown}: No such file or directory`;
  return null;
}

/** Write text to a file (append or replace), checking room on its mount. An error, or null. */
export function writeText(s: SimState, p: string, shown: string, text: string, append: boolean, who = 'bash'): string | null {
  if (p === '/dev/null') return null;
  const bad = writable(s, p, shown, who);
  if (bad) return bad;
  const n = s.fs[p];
  const before = n?.type === 'file' ? n : undefined;
  // a size-only file (a 2.4 GB log) appended to keeps its size and gains the text as its tail
  const content = append && before ? (before.content ?? '') + text : text;
  const size = append && before ? before.size + utf8Length(text) : utf8Length(content);
  if (utf8Length(content) > MAX_FILE) return `${who}: ${shown}: File too large`;
  const m = mountFor(s, p);
  const grow = size - (before?.size ?? 0);
  if (grow > 0 && mountUsed(s, m) + grow > m.size) return `${who}: ${shown}: No space left on device`;
  writeFile(s.fs, p, content, size, nowOf(s));
  return null;
}

export const asText = (lines: readonly string[]): string => (lines.length === 0 ? '' : lines.join('\n') + '\n');

const touch: Command = (ctx, args) => {
  const r = flags(ctx, 'touch', args, { bool: 'acm' });
  if (isResult(r)) return r;
  if (r.rest.length === 0) return fail(['touch: missing file operand', "Try 'touch --help' for more information."]);
  const out: string[] = [];
  for (const a of r.rest) {
    const p = abs(ctx, a);
    const node = ctx.s.fs[p];
    if (node) {
      // touch an existing file: only its time changes
      if (node.type === 'file') node.mtime = nowOf(ctx.s);
      continue;
    }
    if (!isDir(ctx.s, dirname(p))) {
      out.push(`touch: cannot touch '${a}': No such file or directory`);
      continue;
    }
    writeFile(ctx.s.fs, p, '', 0, nowOf(ctx.s));
  }
  return out.length > 0 ? fail(out) : ok();
};

const mkdir: Command = (ctx, args) => {
  const r = flags(ctx, 'mkdir', args, { bool: 'pv' });
  if (isResult(r)) return r;
  if (r.rest.length === 0) return fail(['mkdir: missing operand', "Try 'mkdir --help' for more information."]);
  const out: string[] = [];
  let bad = false;
  for (const a of r.rest) {
    const p = abs(ctx, a);
    if (ctx.s.fs[p]) {
      if (r.f['p'] && isDir(ctx.s, p)) continue;
      out.push(`mkdir: cannot create directory '${a}': File exists`);
      bad = true;
      continue;
    }
    if (!r.f['p'] && !isDir(ctx.s, dirname(p))) {
      out.push(`mkdir: cannot create directory '${a}': No such file or directory`);
      bad = true;
      continue;
    }
    ensureDir(ctx.s.fs, p);
    if (r.f['v']) out.push(`mkdir: created directory '${a}'`);
  }
  return bad ? fail(out) : ok(out);
};

const rmdir: Command = (ctx, args) => {
  if (args.length === 0) return fail(['rmdir: missing operand']);
  const out: string[] = [];
  for (const a of args) {
    const p = abs(ctx, a);
    if (!ctx.s.fs[p]) out.push(`rmdir: failed to remove '${a}': No such file or directory`);
    else if (!isDir(ctx.s, p)) out.push(`rmdir: failed to remove '${a}': Not a directory`);
    else if (listDir(ctx.s, p).length > 0) out.push(`rmdir: failed to remove '${a}': Directory not empty`);
    else if (p === ctx.s.cwd || p === '/') out.push(`rmdir: failed to remove '${a}': Device or resource busy`);
    else delete ctx.s.fs[p];
  }
  return out.length > 0 ? fail(out) : ok();
};

const cp: Command = (ctx, args) => {
  const r = flags(ctx, 'cp', args, { bool: 'rRaivfpn' });
  if (isResult(r)) return r;
  const rec = r.f['r'] || r.f['R'] || r.f['a'];
  if (r.rest.length < 2) return fail([r.rest.length === 0 ? 'cp: missing file operand' : `cp: missing destination file operand after '${r.rest[0]}'`, "Try 'cp --help' for more information."]);
  const dest = r.rest[r.rest.length - 1]!;
  const sources = r.rest.slice(0, -1);
  const destAbs = abs(ctx, dest);
  if (sources.length > 1 && !isDir(ctx.s, destAbs)) return fail([`cp: target '${dest}' is not a directory`]);
  const out: string[] = [];
  for (const a of sources) {
    const src = abs(ctx, a);
    const n = ctx.s.fs[src];
    if (!n) {
      out.push(`cp: cannot stat '${a}': No such file or directory`);
      continue;
    }
    const target = isDir(ctx.s, destAbs) ? join(destAbs, basename(src)) : destAbs;
    if (target === src) {
      out.push(`cp: '${a}' and '${dest}' are the same file`);
      continue;
    }
    if (n.type === 'dir') {
      if (!rec) {
        out.push(`cp: -r not specified; omitting directory '${a}'`);
        continue;
      }
      if (isUnder(target, src)) {
        out.push(`cp: cannot copy a directory, '${a}', into itself, '${dest}'`);
        continue;
      }
      const m = mountFor(ctx.s, target);
      const bytes = subtree(ctx.s, src).reduce((sum, k) => sum + (ctx.s.fs[k]!.type === 'file' ? (ctx.s.fs[k] as { size: number }).size : 0), 0);
      if (mountUsed(ctx.s, m) + bytes > m.size) {
        out.push(`cp: error writing '${dest}': No space left on device`);
        continue;
      }
      ensureDir(ctx.s.fs, target);
      for (const k of subtree(ctx.s, src)) {
        const to = target + k.slice(src.length);
        const c = ctx.s.fs[k]!;
        if (c.type === 'dir') ensureDir(ctx.s.fs, to);
        else ctx.s.fs[to] = { ...c };
      }
      if (r.f['v']) out.push(`'${a}' -> '${dest}'`);
      continue;
    }
    const bad = writable(ctx.s, target, dest, 'cp');
    if (bad) {
      out.push(`cp: cannot create regular file '${dest}': ${bad.split(': ').pop()}`);
      continue;
    }
    const m = mountFor(ctx.s, target);
    const old = ctx.s.fs[target];
    const grow = n.size - (old?.type === 'file' ? old.size : 0);
    if (grow > 0 && mountUsed(ctx.s, m) + grow > m.size) {
      out.push(`cp: error writing '${dest}': No space left on device`);
      continue;
    }
    // a copy is a new file (cp -p and -a keep the time)
    ctx.s.fs[target] = r.f['p'] || r.f['a'] ? { ...n } : { ...n, mtime: nowOf(ctx.s) };
    if (r.f['v']) out.push(`'${a}' -> '${dest}'`);
  }
  return out.some((l) => l.startsWith('cp:')) ? fail(out) : ok(out);
};

const tee: Command = (ctx, args, stdin) => {
  const r = flags(ctx, 'tee', args, { bool: 'ai', long: { append: 'bool' } });
  if (isResult(r)) return r;
  const lines = stdin ?? [];
  const errors: string[] = [];
  for (const a of r.rest) {
    const e = writeText(ctx.s, abs(ctx, a), a, asText(lines), Boolean(r.f['a'] || r.f['append']), 'tee');
    if (e) errors.push(e);
  }
  return errors.length > 0 ? { out: [...lines, ...errors], exit: 1, fail: true } : ok(lines);
};

/** cut -d X -f N[,M|-] or -c N-M, on files or stdin. */
const cut: Command = (ctx, args, stdin) => {
  const r = flags(ctx, 'cut', args, { value: 'dfc', bool: 's', long: { delimiter: 'value', fields: 'value', characters: 'value' } });
  if (isResult(r)) return r;
  const fieldSpec = (r.f['f'] ?? r.f['fields']) as string | undefined;
  const charSpec = (r.f['c'] ?? r.f['characters']) as string | undefined;
  const delim = (r.f['d'] ?? r.f['delimiter'] ?? '\t') as string;
  if (!fieldSpec && !charSpec) return fail(['cut: you must specify a list of bytes, characters, or fields', "Try 'cut --help' for more information."]);
  if (delim.length !== 1) return fail(['cut: the delimiter must be a single character', "Try 'cut --help' for more information."]);
  const ranges: [number, number][] = [];
  for (const part of (fieldSpec ?? charSpec)!.split(',')) {
    const m = /^(\d*)(-?)(\d*)$/.exec(part);
    if (!m || (m[1] === '' && m[3] === '') || m[1] === '0' || m[3] === '0') return fail([`cut: invalid field value '${part}'`, "Try 'cut --help' for more information."]);
    const a = m[1] === '' ? 1 : Number(m[1]);
    const b = m[2] === '' ? a : m[3] === '' ? Number.MAX_SAFE_INTEGER : Number(m[3]);
    ranges.push([a, b]);
  }
  const pick = (n: number) => ranges.some(([a, b]) => n >= a && n <= b);
  let src: string[] = [];
  if (r.rest.length === 0) {
    if (!stdin) return fail(['cut: missing operand']);
    src = stdin;
  } else {
    for (const a of r.rest) {
      const got = fileLines(ctx, 'cut', a);
      if ('error' in got) return fail([got.error]);
      src.push(...got.lines);
    }
  }
  const out: string[] = [];
  for (const line of src) {
    if (charSpec) {
      out.push([...line].filter((_, i) => pick(i + 1)).join(''));
      continue;
    }
    if (!line.includes(delim)) {
      if (!r.f['s']) out.push(line);
      continue;
    }
    out.push(line.split(delim).filter((_, i) => pick(i + 1)).join(delim));
  }
  return ok(out);
};

const VAR_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;

/** Set a shell variable (NAME=value). */
export function setVar(s: SimState, name: string, value: string): void {
  setOwn(s.vars, name, value.slice(0, 4096));
  if (Object.keys(s.vars).length > 200) delete s.vars[Object.keys(s.vars)[0]!];
}

const exportCmd: Command = (ctx, args) => {
  const words = args.filter((a) => a !== '-p' && a !== '--');
  if (words.length === 0) {
    return ok(ctx.s.exported.filter((k) => has(ctx.s.vars, k)).sort().map((k) => `declare -x ${k}="${own(ctx.s.vars, k)!.replace(/(["\\$`])/g, '\\$1')}"`));
  }
  const out: string[] = [];
  for (const w of words) {
    const eq = w.indexOf('=');
    const name = eq < 0 ? w : w.slice(0, eq);
    if (!VAR_NAME.test(name)) {
      out.push(`bash: export: \`${w}': not a valid identifier`);
      continue;
    }
    if (eq >= 0) setVar(ctx.s, name, w.slice(eq + 1));
    else if (!has(ctx.s.vars, name)) {
      // exporting a variable of the login environment keeps its value
      const env = environment(ctx).find(([k]) => k === name);
      if (env) setVar(ctx.s, name, env[1]);
    }
    if (!ctx.s.exported.includes(name)) ctx.s.exported.push(name);
  }
  return out.length > 0 ? fail(out) : ok();
};

const unset: Command = (ctx, args) => {
  for (const a of args) {
    if (a.startsWith('-')) continue;
    delete ctx.s.vars[a];
    ctx.s.exported = ctx.s.exported.filter((k) => k !== a);
  }
  return ok();
};

export const FILE_COMMANDS: Record<string, Command> = {
  touch,
  mkdir,
  rmdir,
  cp,
  tee,
  cut,
  export: exportCmd,
  unset,
  true: () => ok(),
  false: () => ({ out: [], exit: 1, fail: false }),
};
