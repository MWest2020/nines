// How `tofu` prints plans, drift, state and outputs: OpenTofu's human renderer
// (internal/command/jsonformat), line for line, without colour. Paragraphs are not wrapped: the
// game's terminal wraps them to the screen, as a real terminal does at its own width.

import { isUnknown, type Val } from './config';
import type { Change, Drift, DVal, Obj, OutputChange, Plan } from './engine';
import { attrType } from './schema';

type Action = 'create' | 'update' | 'delete' | 'noop';

const SYMBOL: Record<Action | 'replace' | 'replaceFirst', string> = { create: '  +', update: '  ~', delete: '  -', noop: '   ', replace: '-/+', replaceFirst: '+/-' };
const indent = (n: number): string => '    '.repeat(n);
const sym = (a: Action): string => `${SYMBOL[a]} `;
/** a horizontal rule, as OpenTofu draws one at the terminal's width */
export const RULE = '─'.repeat(50);

/** A string as OpenTofu quotes it (Go's %q). */
export const quote = (s: string): string => JSON.stringify(s);

function scalar(type: string, key: string, v: DVal): string {
  if (isUnknown(v)) return '(known after apply)';
  if (Array.isArray(v)) return `[${v.map(quote).join(', ')}]`;
  const t = attrType(type, key);
  if (t === 'number' && /^-?\d+(\.\d+)?$/.test(v)) return v;
  if (t === 'bool' && (v === 'true' || v === 'false')) return v;
  return quote(v);
}

function setLines(type: string, key: string, before: DVal | undefined, after: DVal | undefined, action: Action, lvl: number, forces: boolean): string {
  const f = forces ? ' # forces replacement' : '';
  if (isUnknown(after)) return `${before === undefined ? '' : `${setLines(type, key, before, before, 'noop', lvl, false)} -> `}(known after apply)${f}`;
  const b = Array.isArray(before) ? before : [];
  const a = Array.isArray(after) ? after : [];
  const items: { v: string; act: Action }[] = [];
  if (action === 'create') for (const x of a) items.push({ v: x, act: 'create' });
  else if (action === 'delete') for (const x of b) items.push({ v: x, act: 'delete' });
  else {
    for (const x of [...new Set([...b, ...a])].sort()) items.push({ v: x, act: b.includes(x) && a.includes(x) ? 'noop' : b.includes(x) ? 'delete' : 'create' });
  }
  const tail = action === 'delete' ? ' -> null' : '';
  if (items.length === 0) return `[]${tail}${f}`;
  const out = [`[${f}`];
  let hidden = 0;
  for (const it of items) {
    if (it.act === 'noop' && action !== 'noop') {
      hidden++;
      continue;
    }
    out.push(`${indent(lvl + 1)}${sym(it.act)}${quote(it.v)},`);
  }
  if (hidden > 0) out.push(`${indent(lvl + 1)}${sym('noop')}# (${hidden} unchanged element${hidden === 1 ? '' : 's'} hidden)`);
  out.push(`${indent(lvl)}${sym('noop')}]${tail}`);
  return out.join('\n');
}

function valueText(type: string, key: string, before: DVal | undefined, after: DVal | undefined, action: Action, lvl: number, forces: boolean): string {
  if (attrType(type, key) === 'set' && (Array.isArray(before) || Array.isArray(after))) return setLines(type, key, before, after, action, lvl, forces);
  const f = forces ? ' # forces replacement' : '';
  if (action === 'create') return `${scalar(type, key, after!)}${f}`;
  if (action === 'delete') return `${scalar(type, key, before!)} -> null${f}`;
  if (action === 'noop') return `${scalar(type, key, before!)}${f}`;
  return `${scalar(type, key, before!)} -> ${scalar(type, key, after!)}${f}`;
}

const equal = (a: DVal | undefined, b: DVal | undefined): boolean => {
  if (isUnknown(a) || isUnknown(b)) return false;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && [...a].sort().join('\n') === [...b].sort().join('\n');
  return a === b;
};

/** The body of a resource block diff: `{`, an attribute per line, `}`. */
export function blockBody(type: string, before: Obj | null, after: Obj | null, opts: { forces?: string[]; only?: string[] | 'all'; showAll?: boolean } = {}): string[] {
  const keys = [...new Set([...Object.keys(before ?? {}), ...Object.keys(after ?? {})])].sort();
  const width = Math.max(0, ...keys.map((k) => k.length));
  const lines = ['{'];
  let hidden = 0;
  for (const k of keys) {
    const b = before && Object.hasOwn(before, k) ? before[k] : undefined;
    const a = after && Object.hasOwn(after, k) ? after[k] : undefined;
    let act: Action = !before ? 'create' : !after ? 'delete' : b === undefined ? 'create' : a === undefined ? 'delete' : equal(b, a) ? 'noop' : 'update';
    if (opts.only && opts.only !== 'all' && !opts.only.includes(k) && act !== 'create' && act !== 'delete') act = 'noop';
    const important = k === 'id' || k === 'name';
    if (act === 'noop' && !important && !opts.showAll) {
      hidden++;
      continue;
    }
    const forces = (opts.forces ?? []).includes(k);
    const shownAfter = act === 'noop' ? b : a;
    lines.push(`${indent(1)}${sym(act)}${k.padEnd(width)} = ${valueText(type, k, b, act === 'noop' ? b : shownAfter, act, 1, forces)}`);
  }
  if (hidden > 0) lines.push(`${indent(1)}${sym('noop')}# (${hidden} unchanged attribute${hidden === 1 ? '' : 's'} hidden)`);
  lines.push(`${indent(0)}${sym('noop')}}`);
  return lines.join('\n').split('\n');
}

const header = (addr: string): string => {
  const dot = addr.indexOf('.');
  return `resource "${addr.slice(0, dot)}" "${addr.slice(dot + 1)}"`;
};

function changeLines(ch: Change): string[] {
  const out: string[] = [];
  let symbol: string;
  switch (ch.action) {
    case 'create':
      out.push(`  # ${ch.addr} will be created`);
      symbol = SYMBOL.create;
      break;
    case 'update':
      out.push(`  # ${ch.addr} will be updated in-place`);
      symbol = SYMBOL.update;
      break;
    case 'replace':
      out.push(`  # ${ch.addr} must be replaced`);
      symbol = ch.createFirst ? SYMBOL.replaceFirst : SYMBOL.replace;
      break;
    case 'delete':
      out.push(`  # ${ch.addr} will be destroyed`);
      if (ch.gone) out.push(`  # (because ${ch.addr} is not in configuration)`);
      symbol = SYMBOL.delete;
      break;
    case 'move':
      out.push(`  # ${ch.movedFrom} has moved to ${ch.addr}`);
      symbol = SYMBOL.noop;
      break;
  }
  if (ch.movedFrom && ch.action !== 'move') out.push(`  # (moved from ${ch.movedFrom})`);
  const body = blockBody(ch.type, ch.before, ch.after, { forces: ch.forces });
  out.push(`${symbol} ${header(ch.addr)} ${body[0]}`, ...body.slice(1));
  return out;
}

function driftLines(d: Drift): string[] {
  const out = [d.after ? `  # ${d.addr} has changed` : `  # ${d.addr} has been deleted`];
  const body = blockBody(d.type, d.before, d.after, { only: d.shown });
  out.push(`${d.after ? SYMBOL.update : SYMBOL.delete} ${header(d.addr)} ${body[0]}`, ...body.slice(1));
  return out;
}

/** What kind of collection an output holds: a set (a resource's set attribute) or a tuple (a list literal). */
export type OutKind = 'set' | 'tuple';

/** A value as `tofu output` and the outputs section print it (OpenTofu's repl formatting): a set as
 *  toset([...]), a tuple as [...]. */
export function valueLines(v: Val, lvl = 0, kind?: OutKind): string {
  if (isUnknown(v)) return '(known after apply)';
  if (v === null) return 'null';
  if (typeof v === 'string') return quote(v);
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  const pad = '  '.repeat(lvl + 1);
  if (Array.isArray(v)) {
    const [open, close] = kind === 'set' ? ['toset([', '])'] : ['[', ']'];
    if (v.length === 0) return `${open}${close}`;
    return `${open}\n${v.map((x) => `${pad}${valueLines(x, lvl + 1)},`).join('\n')}\n${'  '.repeat(lvl)}${close}`;
  }
  const keys = Object.keys(v).sort();
  if (keys.length === 0) return '{}';
  const w = Math.max(...keys.map((k) => k.length));
  return `{\n${keys.map((k) => `${pad}"${k}"${' '.repeat(w - k.length)} = ${valueLines(v[k]!, lvl + 1)}`).join('\n')}\n${'  '.repeat(lvl)}}`;
}

/** A value as `tofu show` prints a state's output: the diff renderer's layout. */
export function stateValue(v: Val, lvl = 0): string {
  if (Array.isArray(v)) {
    if (v.length === 0) return '[]';
    return `[\n${v.map((x) => `${indent(lvl + 1)}${stateValue(x, lvl + 1)},`).join('\n')}\n${indent(lvl)}]`;
  }
  return valueLines(v, lvl);
}

/** The cty type's friendly name, for `tofu output -raw`'s refusal. */
export function friendlyType(v: Val, kind?: OutKind): string {
  if (Array.isArray(v)) return kind === 'set' ? 'set of string' : 'tuple';
  return 'object';
}

/** The cty type as `tofu output -json` writes it. */
export function jsonType(v: Val, kind?: OutKind): unknown {
  if (typeof v === 'string') return 'string';
  if (typeof v === 'number') return 'number';
  if (typeof v === 'boolean') return 'bool';
  if (Array.isArray(v)) return kind === 'set' ? ['set', 'string'] : ['tuple', v.map((x) => jsonType(x))];
  if (v === null || isUnknown(v)) return 'dynamic';
  return ['object', Object.fromEntries(Object.entries(v).map(([k, x]) => [k, jsonType(x)]))];
}

function outputLines(outs: OutputChange[]): string[] {
  const w = Math.max(...outs.map((o) => o.name.length));
  return outs.flatMap((o) => {
    const act: Action = o.before === undefined ? 'create' : o.after === undefined ? 'delete' : 'update';
    const head = `${SYMBOL[act]} ${o.name.padEnd(w)} = `;
    if (o.sensitive) return [`${head}(sensitive value)`];
    const b = o.before;
    const a = o.after;
    // lists render as the list renderer does: an element per line, each with its own symbol
    if (Array.isArray(a) || Array.isArray(b)) {
      const bs = Array.isArray(b) ? (b as Val[]).map((x) => valueLines(x)) : [];
      const as = Array.isArray(a) ? (a as Val[]).map((x) => valueLines(x)) : [];
      const rows: string[] = [];
      if (act === 'create') for (const x of as) rows.push(`${indent(1)}${sym('create')}${x},`);
      else if (act === 'delete') for (const x of bs) rows.push(`${indent(1)}${sym('delete')}${x},`);
      else {
        for (const x of bs) if (!as.includes(x)) rows.push(`${indent(1)}${sym('delete')}${x},`);
        for (const x of as) if (!bs.includes(x)) rows.push(`${indent(1)}${sym('create')}${x},`);
        const same = as.filter((x) => bs.includes(x)).length;
        if (same > 0) rows.push(`${indent(1)}${sym('noop')}# (${same} unchanged element${same === 1 ? '' : 's'} hidden)`);
      }
      return `${head}[\n${rows.join('\n')}\n${indent(0)}${sym('noop')}]${act === 'delete' ? ' -> null' : ''}`.split('\n');
    }
    const s = (v: Val | undefined) => (v === undefined ? 'null' : valueLines(v));
    if (act === 'create') return [`${head}${s(a)}`];
    if (act === 'delete') return [`${head}${s(b)} -> null`];
    return [`${head}${s(b)} -> ${s(a)}`];
  });
}

/** Can this plan be applied (OpenTofu's CanApply)? */
export function applyable(p: Plan): boolean {
  if (p.changes.length > 0 || p.outputs.length > 0) return true;
  return p.mode === 'refresh-only' && p.drift.length > 0;
}

/** The plan, as `tofu plan` and `tofu apply` print it after the refresh lines. */
export function planLines(p: Plan): string[] {
  const out: string[] = [];
  const drs = p.mode === 'refresh-only' ? p.drift : p.drift.filter((d) => d.shown === 'all' || d.shown.length > 0);
  const empty = p.changes.length === 0 && p.outputs.length === 0;
  let refreshShown = false;
  if (drs.length > 0 && !(empty && p.mode !== 'refresh-only')) {
    refreshShown = true;
    out.push('', 'Note: Objects have changed outside of OpenTofu', '', 'OpenTofu detected the following changes made outside of OpenTofu since the last "tofu apply" which may have affected this plan:');
    for (const d of drs) out.push('', ...driftLines(d));
    out.push(
      '',
      '',
      p.mode === 'refresh-only'
        ? 'This is a refresh-only plan, so OpenTofu will not take any actions to undo these. If you were expecting these changes then you can apply this plan to record the updated values in the OpenTofu state without changing any remote objects.'
        : 'Unless you have made equivalent changes to your configuration, or ignored the relevant attributes using ignore_changes, the following plan may include actions to undo or respond to these changes.',
    );
  }
  if (empty) {
    if (p.mode === 'refresh-only') {
      if (refreshShown) return out;
      out.push('', 'No changes. Your infrastructure still matches the configuration.', '', 'OpenTofu has checked that the real remote objects still match the result of your most recent changes, and found no differences.');
    } else if (p.mode === 'destroy') {
      if (refreshShown) out.push('', RULE);
      out.push('', 'No changes. No objects need to be destroyed.', '', 'Either you have not created any objects yet or the existing objects were already deleted outside of OpenTofu.');
    } else {
      if (refreshShown) out.push('', RULE);
      out.push('', 'No changes. Your infrastructure matches the configuration.');
      if (p.targets.length > 0) out.push('', 'Note: You used the -target option, so OpenTofu only checked resources matching those targets and may have skipped others. If you expected changes to appear, verify that the addresses passed to -target are correct.');
    }
    return out;
  }
  if (refreshShown) out.push('', RULE);
  const acts = new Set(p.changes.map((c) => (c.action === 'replace' && c.createFirst ? 'replaceFirst' : c.action)));
  if (p.changes.some((c) => c.action !== 'move')) {
    out.push('', 'OpenTofu used the selected providers to generate the following execution plan. Resource actions are indicated with the following symbols:');
    if (acts.has('create')) out.push('  + create');
    if (acts.has('update')) out.push('  ~ update in-place (current -> planned)');
    if (acts.has('delete')) out.push('  - destroy');
    if (acts.has('replace')) out.push('-/+ destroy and then create replacement');
    if (acts.has('replaceFirst')) out.push('+/- create replacement and then destroy');
  }
  if (p.changes.length > 0) {
    out.push('', 'OpenTofu will perform the following actions:');
    for (const ch of p.changes) out.push('', ...changeLines(ch));
    const n = (a: string[]) => p.changes.filter((c) => a.includes(c.action)).length;
    out.push('', `Plan: ${n(['create', 'replace'])} to add, ${n(['update'])} to change, ${n(['delete', 'replace'])} to destroy.`);
  }
  if (p.outputs.length > 0) {
    out.push('', 'Changes to Outputs:', ...outputLines(p.outputs));
    if (p.changes.length === 0) out.push('', 'You can apply this plan to save these new output values to the OpenTofu state, without changing any real infrastructure.');
  }
  return out;
}

/** `tofu state show` and `tofu show`: an object as the state holds it. */
export function stateLines(addr: string, o: Obj): string[] {
  const body = blockBody(addr.slice(0, addr.indexOf('.')), o, o, { showAll: true }).map((l) => l.replace(/^ {4}/, ''));
  return [`# ${addr}:`, `${header(addr)} ${body[0]}`, ...body.slice(1)];
}
