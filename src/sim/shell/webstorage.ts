// storage: a stand-in for a browser's devtools (its Storage or Application tab) on a machine whose
// scenario has a `browser` (DESIGN.md, Where did my save go?). It shows and changes localStorage the way a
// web page sees it: per browser, then per origin (scheme, host and port), keys and values that are
// strings. Nothing here is a real browser and nothing leaves the machine.
//
//   storage                                  every browser, its origins, their keys and sizes
//   storage keys [--origin O] [--browser B]  the keys of one origin, with their sizes
//   storage get <key> [...]                  the value, exactly as stored (JSON stays text)
//   storage set <key> <value> [...]          as setItem does: the value is kept as a string
//   storage remove <key> [...]               as removeItem does
//   storage clear [...]                      what "clear site data" does to localStorage: asks first
//
// The first browser of the scenario is the one looked in unless --browser (-b) names another. An
// origin may be named in full or by its host alone (numbers.invalid) when only one origin of that
// browser has that host; a browser with one origin needs none. Sizes count characters of keys and
// values, as browsers do for their quota of about 5 MB per origin.

import type { BrowserSpec } from '../../content/types';
import { has, own, setOwn } from '../../rules/own';
import { type Command, type Ctx, type CmdResult, fail, flags, isResult, ok, USAGE } from './util';

/** localStorage's quota per origin in most browsers: 5 MiB, counted in characters of keys and values. */
export const QUOTA = 5 * 1024 * 1024;

type Origins = BrowserSpec[string];

/** Characters an origin's localStorage uses: every key and every value. */
export const usedBy = (store: Readonly<Record<string, string>>): number => Object.entries(store).reduce((n, [k, v]) => n + k.length + v.length, 0);

/** The "browser origin key" a read is remembered under (storage_read). */
export const readKey = (browser: string, origin: string, key: string): string => `${browser} ${origin} ${key}`;

const hostOf = (origin: string): string => origin.replace(/^[a-z]+:\/\//, '').replace(/:\d+$/, '');
const count = (n: number): string => n.toLocaleString('en-US');

function pickBrowser(ctx: Ctx, stores: BrowserSpec, name: string | undefined): { name: string; origins: Origins } | CmdResult {
  const names = Object.keys(stores);
  const want = name === undefined ? names[0] : name.toLowerCase();
  const origins = want === undefined ? undefined : own(stores, want);
  if (want === undefined || origins === undefined) return fail([ctx.t('sh.storage_no_browser', { name: name ?? '', list: names.join(', ') })]);
  return { name: want, origins };
}

function pickOrigin(ctx: Ctx, browser: string, origins: Origins, typed: string | undefined): string | CmdResult {
  const list = Object.keys(origins);
  if (list.length === 0) return fail([ctx.t('sh.storage_no_origin', { browser, origin: typed ?? '-', list: '-' })], 2);
  if (typed === undefined) {
    if (list.length === 1) return list[0]!;
    return fail([ctx.t('sh.storage_which_origin', { browser, list: list.join(', ') })], 2);
  }
  const t = typed.trim().replace(/\/+$/, '').toLowerCase();
  if (has(origins, t)) return t;
  const byHost = list.filter((o) => hostOf(o) === t);
  if (byHost.length === 1) return byHost[0]!;
  return fail([ctx.t(byHost.length > 1 ? 'sh.storage_which_origin' : 'sh.storage_no_origin', { browser, origin: typed, list: (byHost.length > 1 ? byHost : list).join(', ') || '-' })], 2);
}

const storage: Command = (ctx, args) => {
  const b = ctx.s.browser;
  if (!b) return fail([ctx.t('sh.usage', { usage: USAGE['storage']! })]);
  const r = flags(ctx, 'storage', args, { value: 'bo', long: { browser: 'value', origin: 'value' } });
  if (isResult(r)) return r;
  const [sub, ...rest] = r.rest;
  const browserArg = (r.f['browser'] ?? r.f['b']) as string | undefined;
  const originArg = (r.f['origin'] ?? r.f['o']) as string | undefined;

  if (sub === undefined) {
    const out = [ctx.t('sh.storage_overview', { host: ctx.s.host })];
    for (const [name, origins] of Object.entries(b.stores)) {
      out.push(name);
      const list = Object.entries(origins);
      if (list.length === 0) out.push(`  ${ctx.t('sh.storage_empty')}`);
      for (const [origin, store] of list) {
        const n = Object.keys(store).length;
        out.push(`  ${origin.padEnd(32)} ${String(n).padStart(3)} ${n === 1 ? 'key ' : 'keys'} ${count(usedBy(store)).padStart(9)} chars`);
      }
    }
    out.push('', ctx.t('sh.storage_rules'), ctx.t('sh.storage_next'));
    return ok(out);
  }

  const br = pickBrowser(ctx, b.stores, browserArg);
  if (isResult(br)) return br;
  const origin = pickOrigin(ctx, br.name, br.origins, originArg);
  if (isResult(origin)) return origin;
  const store = own(br.origins, origin)!;
  const where = `${br.name} · ${origin}`;

  switch (sub) {
    case 'ls':
    case 'keys': {
      if (rest.length > 0) return fail([ctx.t('sh.too_many_args', { cmd: 'storage keys' })], 2);
      const keys = Object.keys(store);
      const width = Math.max(8, ...keys.map((k) => k.length));
      return ok([where, ...(keys.length === 0 ? [`  ${ctx.t('sh.storage_no_keys')}`] : keys.map((k) => `  ${k.padEnd(width)} ${count(store[k]!.length).padStart(9)} chars`)), ctx.t('sh.storage_used', { used: count(usedBy(store)), quota: count(QUOTA) })]);
    }
    case 'get': {
      const key = rest[0];
      if (key === undefined || rest.length > 1) return fail([ctx.t('sh.usage', { usage: USAGE['storage']! })], 2);
      const v = own(store, key);
      if (v === undefined) return fail([ctx.t('sh.storage_no_key', { key, where })]);
      const seen = readKey(br.name, origin, key);
      if (!b.got.includes(seen) && b.got.length < 500) b.got.push(seen);
      return ok([v]);
    }
    case 'set': {
      const key = rest[0];
      if (key === undefined || rest.length < 2) return fail([ctx.t('sh.usage', { usage: USAGE['storage']! })], 2);
      const value = rest.slice(1).join(' ');
      if (usedBy(store) - (own(store, key) !== undefined ? key.length + own(store, key)!.length : 0) + key.length + value.length > QUOTA) {
        return fail([ctx.t('sh.storage_quota', { where })]);
      }
      setOwn(store, key, value);
      return ok([ctx.t('sh.storage_set', { key, n: count(value.length), where })]);
    }
    case 'remove':
    case 'rm': {
      const key = rest[0];
      if (key === undefined || rest.length > 1) return fail([ctx.t('sh.usage', { usage: USAGE['storage']! })], 2);
      if (!has(store, key)) return fail([ctx.t('sh.storage_no_key', { key, where })]);
      delete store[key];
      return ok([ctx.t('sh.storage_removed', { key, where })]);
    }
    case 'clear': {
      if (rest.length > 0) return fail([ctx.t('sh.too_many_args', { cmd: 'storage clear' })], 2);
      const n = Object.keys(store).length;
      if (n === 0) return ok([ctx.t('sh.storage_no_keys')]);
      if (!ctx.confirmed) {
        const q = ctx.t('sh.storage_clear_ask', { where, n: String(n) });
        if (!ctx.interactive) return fail([`${q}${ctx.t('sh.storage_clear_no')}`]);
        return { out: [], exit: 0, ask: q, askNo: true, abort: ctx.t('sh.storage_clear_no') };
      }
      for (const k of Object.keys(store)) delete store[k];
      return ok([ctx.t('sh.storage_cleared', { where, n: String(n) })]);
    }
    default:
      return fail([ctx.t('sh.usage', { usage: USAGE['storage']! })], 2);
  }
};

export const WEBSTORAGE_COMMANDS: Record<string, Command> = { storage };
