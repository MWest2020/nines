// The configuration `tofu` reads (DESIGN.md, Cloud branch, The IaC tool): every *.tf file in the
// working directory, parsed (./hcl.ts) and checked the way OpenTofu checks a root module, then
// evaluated on demand: arguments, `variable` defaults and -var values, `locals`, references to
// other resources, `output` values. Errors carry OpenTofu's own summaries and details.
//
// What Nines does not simulate (data sources, modules, count and for_each, functions, operators)
// is real OpenTofu, so it is never reported as an error of the language: such a diagnostic carries
// `sim`, and the command says in the player's language that this terminal does not do it.

import { type Body, type Diag, type Expr, parseHcl, type Pos, suggest } from './hcl';
import { attrType, PROVIDER, TYPES } from './schema';

/** A value known only after apply. A plain object, so it survives the session's structuredClone
 *  (a saved plan keeps its unknowns); the key cannot come from HCL. */
export const UNKNOWN = Object.freeze({ '\u0000unknown': true as const });
export type Unknown = typeof UNKNOWN;
export type Val = string | number | boolean | null | Unknown | Val[] | { [k: string]: Val };
export const isUnknown = (v: unknown): v is Unknown => typeof v === 'object' && v !== null && !Array.isArray(v) && Object.hasOwn(v, '\u0000unknown');

/** A diagnostic for something real OpenTofu does that Nines does not simulate. */
export interface SimDiag extends Diag {
  sim?: 'data' | 'module' | 'count' | 'function' | 'operator' | 'conditional' | 'for' | 'heredoc' | 'splat' | 'provider' | 'block' | 'reference' | 'lifecycle' | 'json';
}

export interface Lifecycle {
  /** a literal, or an expression evaluated per plan (OpenTofu 1.13 allows variables here) */
  preventDestroy: boolean | Expr;
  createBeforeDestroy: boolean;
  /** attribute names, or every attribute */
  ignoreChanges: string[] | 'all';
}

export interface TfResource {
  addr: string;
  type: string;
  name: string;
  args: Record<string, { expr: Expr; pos: Pos }>;
  file: string;
  pos: Pos;
  /** resource "type" "name", for an error's context line */
  context: string;
  lifecycle: Lifecycle;
}

export interface TfConfig {
  files: string[];
  sources: Record<string, string>;
  backend: { type: string; file: string } | null;
  /** required_providers' version constraint for nines, if any (init prints it, the lock file records it) */
  providerConstraint: string | null;
  provider: Record<string, { expr: Expr; pos: Pos; file: string }>;
  resources: Record<string, TfResource>;
  variables: Record<string, { default?: Expr; file: string; pos: Pos }>;
  locals: Record<string, { expr: Expr; file: string; pos: Pos }>;
  outputs: Record<string, { expr: Expr; file: string; pos: Pos; sensitive: boolean }>;
  moved: { from: string; to: string; file: string; pos: Pos }[];
}

const BAD_IDENT = 'A name must start with a letter or underscore and may contain only letters, digits, underscores, and dashes.';
const isIdent = (s: string): boolean => /^[A-Za-z_][A-Za-z0-9_-]*$/.test(s);
const TOP = ['terraform', 'provider', 'resource', 'variable', 'locals', 'output', 'moved', 'data', 'module', 'import', 'check', 'removed', 'ephemeral'];
const STATIC_REF = 'A single static variable reference is required: only attribute access and indexing with constant keys. No calculations, function calls, template expressions, etc are allowed here.';

function set<T>(rec: Record<string, T>, key: string, value: T): void {
  Object.defineProperty(rec, key, { value, writable: true, enumerable: true, configurable: true });
}

/** Read the root module: files maps a file name (main.tf) to its text. */
export function loadConfig(files: Record<string, string>): { config: TfConfig; diags: SimDiag[] } {
  const cfg: TfConfig = { files: Object.keys(files).sort(), sources: files, backend: null, providerConstraint: null, provider: {}, resources: {}, variables: {}, locals: {}, outputs: {}, moved: [] };
  const diags: SimDiag[] = [];
  const bodies: { file: string; body: Body }[] = [];
  for (const file of cfg.files) {
    const r = parseHcl(file, files[file]!);
    if (r.diag) diags.push(r.diag);
    else bodies.push({ file, body: r.body });
  }
  if (diags.length > 0) return { config: cfg, diags };

  for (const { file, body } of bodies) {
    const d = (summary: string, detail: string, pos: Pos, context?: string, sim?: SimDiag['sim']): void => {
      diags.push({ severity: 'error', summary, detail, file, line: pos.line, ...(context ? { context } : {}), ...(sim ? { sim } : {}) });
    };
    for (const a of body.attrs) d('Unsupported argument', `An argument named "${a.name}" is not expected here.`, a.pos);
    for (const b of body.blocks) {
      const ctx = [b.type, ...b.labels.map((l) => `"${l}"`)].join(' ');
      const labels = (names: string[]): boolean => {
        if (b.labels.length > names.length) {
          d(`Extraneous label for ${b.type}`, names.length === 0 ? `No labels are expected for ${b.type} blocks.` : `Only ${names.length} labels (${names.join(', ')}) are expected for ${b.type} blocks.`, b.pos);
          return false;
        }
        if (b.labels.length < names.length) {
          d(`Missing ${names[b.labels.length]} for ${b.type}`, `All ${b.type} blocks must have ${names.length} labels (${names.join(', ')}).`, b.pos);
          return false;
        }
        return true;
      };
      switch (b.type) {
        case 'terraform': {
          if (!labels([])) break;
          for (const a of b.body.attrs) if (a.name !== 'required_version') d('Unsupported argument', `An argument named "${a.name}" is not expected here.`, a.pos, ctx);
          for (const inner of b.body.blocks) {
            if (inner.type === 'backend') {
              if (inner.labels.length !== 1) d('Missing type for backend', 'All backend blocks must have 1 labels (type).', inner.pos, ctx);
              else cfg.backend = { type: inner.labels[0]!, file };
            } else if (inner.type === 'required_providers') {
              for (const a of inner.body.attrs) {
                if (a.name !== 'nines' || a.expr.k !== 'obj') continue;
                const v = a.expr.items.find((x) => x.key === 'version');
                if (v && v.value.k === 'lit' && typeof v.value.v === 'string') cfg.providerConstraint = v.value.v;
              }
            } else if (inner.type === 'encryption' || inner.type === 'cloud') {
              d('Not simulated', inner.type, inner.pos, ctx, 'block');
            } else {
              d('Unsupported block type', `Blocks of type "${inner.type}" are not expected here.`, inner.pos, ctx);
            }
          }
          break;
        }
        case 'provider': {
          if (!labels(['name'])) break;
          if (b.labels[0] !== 'nines') {
            d('Provider not simulated', b.labels[0]!, b.pos, ctx, 'provider');
            break;
          }
          for (const a of b.body.attrs) {
            if (a.name !== 'project' && a.name !== 'region' && a.name !== 'alias') {
              const s = suggest(a.name, ['project', 'region']);
              d('Unsupported argument', `An argument named "${a.name}" is not expected here.${s ? ` Did you mean "${s}"?` : ''}`, a.pos, ctx);
            } else set(cfg.provider, a.name, { expr: a.expr, pos: a.pos, file });
          }
          for (const inner of b.body.blocks) d('Unsupported block type', `Blocks of type "${inner.type}" are not expected here.`, inner.pos, ctx);
          break;
        }
        case 'resource': {
          if (!labels(['type', 'name'])) break;
          const [type, name] = b.labels as [string, string];
          if (!isIdent(type)) {
            d('Invalid resource type name', BAD_IDENT, b.pos, ctx);
            break;
          }
          if (!isIdent(name)) {
            d('Invalid resource name', BAD_IDENT, b.pos, ctx);
            break;
          }
          const addr = `${type}.${name}`;
          const prev = Object.hasOwn(cfg.resources, addr) ? cfg.resources[addr]! : undefined;
          if (prev) {
            d(`Duplicate resource "${type}" configuration`, `A ${type} resource named "${name}" was already declared at ${prev.file}:${prev.pos.line},${prev.pos.col}-${prev.pos.col + prev.context.length}. Resource names must be unique per type in each module.`, b.pos, ctx);
            break;
          }
          if (!Object.hasOwn(TYPES, type)) {
            if (!type.startsWith('nines_')) d('Provider not simulated', type, b.pos, ctx, 'provider');
            else {
              const s = suggest(type, Object.keys(TYPES));
              d('Invalid resource type', `The provider ${PROVIDER} does not support resource type "${type}".${s ? ` Did you mean "${s}"?` : ''}`, b.pos, ctx);
            }
            break;
          }
          const schema = TYPES[type]!;
          const r: TfResource = { addr, type, name, args: {}, file, pos: b.pos, context: ctx, lifecycle: { preventDestroy: false, createBeforeDestroy: false, ignoreChanges: [] } };
          for (const a of b.body.attrs) {
            if (a.name === 'count' || a.name === 'for_each') d('Not simulated', a.name, a.pos, ctx, 'count');
            else if (a.name === 'provider' || a.name === 'depends_on') continue;
            else if (!Object.hasOwn(schema.args, a.name)) {
              const s = suggest(a.name, Object.keys(schema.args));
              d('Unsupported argument', `An argument named "${a.name}" is not expected here.${s ? ` Did you mean "${s}"?` : ''}`, a.pos, ctx);
            } else set(r.args, a.name, { expr: a.expr, pos: a.pos });
          }
          for (const inner of b.body.blocks) {
            if (inner.type === 'provisioner' || inner.type === 'connection') {
              d('Not simulated', inner.type, inner.pos, ctx, 'block');
              continue;
            }
            if (inner.type !== 'lifecycle') {
              const s = suggest(inner.type, ['lifecycle']);
              d('Unsupported block type', `Blocks of type "${inner.type}" are not expected here.${s ? ` Did you mean "${s}"?` : ''}`, inner.pos, ctx);
              continue;
            }
            for (const a of inner.body.attrs) {
              const e = a.expr;
              if (a.name === 'prevent_destroy') {
                r.lifecycle.preventDestroy = e.k === 'lit' && typeof e.v === 'boolean' ? e.v : e;
              } else if (a.name === 'create_before_destroy') {
                if (e.k === 'lit' && typeof e.v === 'boolean') r.lifecycle.createBeforeDestroy = e.v;
                else d('Variables not allowed', 'Variables may not be used here.', a.pos, ctx);
              } else if (a.name === 'ignore_changes') {
                if (e.k === 'ref' && e.parts.length === 1 && e.parts[0] === 'all') r.lifecycle.ignoreChanges = 'all';
                else if (e.k === 'list' && e.items.every((x) => x.k === 'ref')) r.lifecycle.ignoreChanges = e.items.map((x) => (x as { parts: string[] }).parts[0]!);
                else d('Invalid expression', STATIC_REF, a.pos, ctx);
              } else if (a.name === 'enabled' || a.name === 'destroy') {
                d('Not simulated', `lifecycle ${a.name}`, a.pos, ctx, 'lifecycle');
              } else if (a.name !== 'replace_triggered_by') {
                d('Unsupported argument', `An argument named "${a.name}" is not expected here.`, a.pos, ctx);
              }
            }
          }
          if (!Object.hasOwn(r.args, 'name')) d('Missing required argument', 'The argument "name" is required, but no definition was found.', b.pos, ctx);
          set(cfg.resources, addr, r);
          break;
        }
        case 'variable': {
          if (!labels(['name'])) break;
          const name = b.labels[0]!;
          if (!isIdent(name)) {
            d('Invalid variable name', BAD_IDENT, b.pos, ctx);
            break;
          }
          if (Object.hasOwn(cfg.variables, name)) {
            const p = cfg.variables[name]!;
            d('Duplicate variable declaration', `A variable named "${name}" was already declared at ${p.file}:${p.pos.line},${p.pos.col}-${p.pos.col + ctx.length}. Variable names must be unique within a module.`, b.pos, ctx);
            break;
          }
          const v: TfConfig['variables'][string] = { file, pos: b.pos };
          for (const a of b.body.attrs) {
            if (a.name === 'default') v.default = a.expr;
            else if (!['type', 'description', 'sensitive', 'nullable', 'ephemeral', 'deprecated'].includes(a.name)) d('Unsupported argument', `An argument named "${a.name}" is not expected here.`, a.pos, ctx);
          }
          set(cfg.variables, name, v);
          break;
        }
        case 'locals': {
          if (!labels([])) break;
          for (const a of b.body.attrs) {
            if (Object.hasOwn(cfg.locals, a.name)) {
              const p = cfg.locals[a.name]!;
              d('Duplicate local value definition', `A local value named "${a.name}" was already defined at ${p.file}:${p.pos.line},${p.pos.col}-${p.pos.col + a.name.length}. Local value names must be unique within a module.`, a.pos, ctx);
            } else set(cfg.locals, a.name, { expr: a.expr, file, pos: a.pos });
          }
          break;
        }
        case 'output': {
          if (!labels(['name'])) break;
          const name = b.labels[0]!;
          if (Object.hasOwn(cfg.outputs, name)) {
            const p = cfg.outputs[name]!;
            d('Duplicate output definition', `An output named "${name}" was already defined at ${p.file}:${p.pos.line},${p.pos.col}-${p.pos.col + ctx.length}. Output names must be unique within a module.`, b.pos, ctx);
            break;
          }
          const value = b.body.attrs.find((a) => a.name === 'value');
          for (const a of b.body.attrs) if (!['value', 'description', 'sensitive', 'depends_on', 'ephemeral', 'deprecated'].includes(a.name)) d('Unsupported argument', `An argument named "${a.name}" is not expected here.`, a.pos, ctx);
          if (!value) {
            d('Missing required argument', 'The argument "value" is required, but no definition was found.', b.pos, ctx);
            break;
          }
          const sens = b.body.attrs.find((a) => a.name === 'sensitive');
          set(cfg.outputs, name, { expr: value.expr, file, pos: b.pos, sensitive: sens?.expr.k === 'lit' && sens.expr.v === true });
          break;
        }
        case 'moved': {
          if (!labels([])) break;
          const from = b.body.attrs.find((a) => a.name === 'from');
          const to = b.body.attrs.find((a) => a.name === 'to');
          if (!from || !to) {
            d('Missing required argument', `The argument "${from ? 'to' : 'from'}" is required, but no definition was found.`, b.pos, ctx);
            break;
          }
          const addr = (e: Expr): string | null => (e.k === 'ref' && e.parts.length === 2 && e.parts[0] !== 'module' ? e.parts.join('.') : null);
          const f = addr(from.expr);
          const t = addr(to.expr);
          if (!f || !t) {
            d('Invalid expression', STATIC_REF, (f ? to : from).pos, ctx);
            break;
          }
          cfg.moved.push({ from: f, to: t, file, pos: b.pos });
          break;
        }
        case 'data':
        case 'module':
        case 'import':
        case 'check':
        case 'removed':
        case 'ephemeral':
          d('Not simulated', b.type, b.pos, ctx, b.type === 'data' || b.type === 'module' ? b.type : 'block');
          break;
        default: {
          const s = suggest(b.type, TOP);
          d('Unsupported block type', `Blocks of type "${b.type}" are not expected here.${s ? ` Did you mean "${s}"?` : ''}`, b.pos);
        }
      }
    }
  }
  return { config: cfg, diags };
}

// ------------------------------------------------------------------ evaluation

export class EvalError extends Error {
  constructor(public diag: SimDiag) {
    super(diag.summary);
  }
}

/** Where an expression sits, for the error it may raise. */
export interface At {
  file: string;
  context?: string;
  address?: string;
}

/** What a reference to a resource's attribute is now (the plan decides: config, state, or unknown). */
export type ResourceAttr = (addr: string, attr: string) => Val;

export class Evaluator {
  private busy = new Set<string>();

  constructor(
    private cfg: TfConfig,
    private vars: Record<string, string>,
    private resource: ResourceAttr,
  ) {}

  private fail(summary: string, detail: string, pos: Pos, at: At, sim?: SimDiag['sim']): never {
    throw new EvalError({ severity: 'error', summary, detail, file: at.file, line: pos.line, ...(at.context ? { context: at.context } : {}), ...(at.address ? { address: at.address } : {}), ...(sim ? { sim } : {}) });
  }

  value(e: Expr, at: At): Val {
    switch (e.k) {
      case 'lit':
        return e.v;
      case 'list':
        return e.items.map((x) => this.value(x, at));
      case 'obj': {
        const o: Record<string, Val> = {};
        for (const it of e.items) set(o, it.key, this.value(it.value, at));
        return o;
      }
      case 'tmpl': {
        let s = '';
        for (const p of e.parts) {
          if (typeof p === 'string') {
            s += p;
            continue;
          }
          const v = this.value(p, at);
          if (isUnknown(v)) return UNKNOWN;
          if (v === null) this.fail('Invalid template interpolation value', 'The expression result is null. Cannot include a null value in a string template.', p.pos, at);
          if (typeof v === 'object') this.fail('Invalid template interpolation value', 'Cannot include the given value in a string template: string required.', p.pos, at);
          s += String(v);
        }
        return s;
      }
      case 'unsupported':
        return this.fail('Not simulated', e.what, e.pos, at, e.what);
      case 'ref':
        return this.ref(e.parts, e.pos, at);
    }
  }

  private ref(parts: string[], pos: Pos, at: At): Val {
    const [root, name] = parts as [string, string | undefined];
    let v: Val;
    let rest: string[];
    if (root === 'var') {
      if (name === undefined) this.fail('Invalid reference', 'The "var" object cannot be accessed directly. Instead, access one of its attributes.', pos, at);
      const decl = Object.hasOwn(this.cfg.variables, name) ? this.cfg.variables[name]! : undefined;
      if (!decl) {
        const s = suggest(name, Object.keys(this.cfg.variables));
        this.fail('Reference to undeclared input variable', `An input variable with the name "${name}" has not been declared.${s ? ` Did you mean "${s}"?` : ` This variable can be declared with a variable "${name}" {} block.`}`, pos, at);
      }
      if (Object.hasOwn(this.vars, name)) v = this.vars[name]!;
      else if (decl.default) v = this.guarded(`var.${name}`, () => this.value(decl.default!, { file: decl.file, context: `variable "${name}"` }), pos, at);
      else this.fail('No value for required variable', `The root module input variable "${name}" is not set, and has no default value. Use a -var or -var-file command line argument to provide a value for this variable.`, decl.pos, { file: decl.file });
      rest = parts.slice(2);
    } else if (root === 'local') {
      if (name === undefined) this.fail('Invalid reference', 'The "local" object cannot be accessed directly. Instead, access one of its attributes.', pos, at);
      const decl = Object.hasOwn(this.cfg.locals, name) ? this.cfg.locals[name]! : undefined;
      if (!decl) {
        const s = suggest(name, Object.keys(this.cfg.locals));
        this.fail('Reference to undeclared local value', `A local value with the name "${name}" has not been declared.${s ? ` Did you mean "${s}"?` : ''}`, pos, at);
      }
      v = this.guarded(`local.${name}`, () => this.value(decl.expr, { file: decl.file, context: 'locals' }), pos, at);
      rest = parts.slice(2);
    } else if (['data', 'module', 'self', 'count', 'each', 'path', 'terraform', 'tofu'].includes(root)) {
      return this.fail('Not simulated', root, pos, at, 'reference');
    } else {
      if (name === undefined) this.fail('Invalid reference', 'A reference to a resource type must be followed by at least one attribute access, specifying the resource name.', pos, at);
      const addr = `${root}.${name}`;
      if (!Object.hasOwn(this.cfg.resources, addr)) this.fail('Reference to undeclared resource', `A resource "${root}" "${name}" has not been declared in the root module.`, pos, at);
      const attr = parts[2];
      if (attr === undefined) this.fail('Not simulated', 'object', pos, at, 'reference');
      const schema = TYPES[this.cfg.resources[addr]!.type]!;
      if (attr !== 'id' && !Object.hasOwn(schema.args, attr)) {
        const s = suggest(attr, ['id', ...Object.keys(schema.args)]);
        this.fail('Unsupported attribute', `This object has no argument, nested block, or exported attribute named "${attr}".${s ? ` Did you mean "${s}"?` : ''}`, pos, at);
      }
      v = this.guarded(`ref:${addr}.${attr}`, () => this.resource(addr, attr), pos, at);
      rest = parts.slice(3);
    }
    for (const p of rest) {
      if (isUnknown(v)) return UNKNOWN;
      if (Array.isArray(v) && /^\d+$/.test(p) && Number(p) < v.length) v = v[Number(p)]!;
      else if (v !== null && typeof v === 'object' && !Array.isArray(v) && Object.hasOwn(v, p)) v = (v as Record<string, Val>)[p]!;
      else this.fail('Unsupported attribute', `This object does not have an attribute named "${p}".`, pos, at);
    }
    return v;
  }

  private guarded(key: string, f: () => Val, pos: Pos, at: At): Val {
    if (this.busy.has(key)) {
      const names = [...new Set([...this.busy, key].filter((k) => k.startsWith('arg:')).map((k) => k.slice(4, k.lastIndexOf('.'))))];
      this.fail('Cycle', `Cycle: ${names.join(', ')}`, pos, at);
    }
    this.busy.add(key);
    try {
      return f();
    } finally {
      this.busy.delete(key);
    }
  }

  /** A resource argument, converted to its schema type, or null when the code does not set it. */
  arg(r: TfResource, key: string): string | string[] | Unknown | null {
    const a = Object.hasOwn(r.args, key) ? r.args[key]! : undefined;
    if (!a) return null;
    const at: At = { file: r.file, context: r.context };
    const v = this.guarded(`arg:${r.addr}.${key}`, () => this.value(a.expr, at), a.pos, at);
    if (v === null) return null;
    if (isUnknown(v)) return UNKNOWN;
    const ty = attrType(r.type, key);
    const bad = (want: string): never => this.fail('Incorrect attribute value type', `Inappropriate value for attribute "${key}": ${want} required.`, a.pos, at);
    if (ty === 'set') {
      if (!Array.isArray(v)) return bad('set of string');
      if (v.some((x) => isUnknown(x))) return UNKNOWN;
      if (v.some((x) => x === null || typeof x === 'object')) return bad('set of string');
      return [...new Set(v.map(String))];
    }
    if (typeof v === 'object') return bad(ty);
    if (ty === 'bool') {
      if (v === true || v === 'true') return 'true';
      if (v === false || v === 'false') return 'false';
      return bad('bool');
    }
    if (ty === 'number') {
      if (typeof v === 'number' || /^-?\d+(\.\d+)?$/.test(String(v))) return String(Number(v));
      return bad('number');
    }
    return String(v);
  }

  output(name: string): Val {
    const o = this.cfg.outputs[name]!;
    return this.value(o.expr, { file: o.file, context: `output "${name}"` });
  }

  provider(key: 'project' | 'region'): string | null {
    const p = Object.hasOwn(this.cfg.provider, key) ? this.cfg.provider[key]! : undefined;
    if (!p) return null;
    const v = this.value(p.expr, { file: p.file, context: 'provider "nines"' });
    return typeof v === 'string' ? v : null;
  }
}

/** A list output's kind: a reference to a resource's set attribute gives a set, a list literal a tuple. */
export function outputKind(cfg: TfConfig, name: string): 'set' | 'tuple' | undefined {
  const e = cfg.outputs[name]?.expr;
  if (!e) return undefined;
  if (e.k === 'list') return 'tuple';
  if (e.k === 'ref' && e.parts.length === 3) {
    const r = Object.hasOwn(cfg.resources, `${e.parts[0]}.${e.parts[1]}`) ? cfg.resources[`${e.parts[0]}.${e.parts[1]}`]! : undefined;
    if (r && attrType(r.type, e.parts[2]!) === 'set') return 'set';
  }
  return undefined;
}

/** The references an expression makes to other resources (type.name.attr), for the drift OpenTofu
 *  calls relevant: what a changing resource reads from another. */
export function resourceRefs(e: Expr, cfg: TfConfig, seen = new Set<string>()): { addr: string; attr: string }[] {
  switch (e.k) {
    case 'list':
      return e.items.flatMap((x) => resourceRefs(x, cfg, seen));
    case 'obj':
      return e.items.flatMap((x) => resourceRefs(x.value, cfg, seen));
    case 'tmpl':
      return e.parts.flatMap((p) => (typeof p === 'string' ? [] : resourceRefs(p, cfg, seen)));
    case 'ref': {
      const [root, name, attr] = e.parts;
      if (root === 'local' && name && Object.hasOwn(cfg.locals, name) && !seen.has(name)) {
        seen.add(name);
        return resourceRefs(cfg.locals[name]!.expr, cfg, seen);
      }
      if (root && name && attr && Object.hasOwn(cfg.resources, `${root}.${name}`)) return [{ addr: `${root}.${name}`, attr }];
      return [];
    }
    default:
      return [];
  }
}

