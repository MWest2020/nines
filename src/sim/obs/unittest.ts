// promtool test rules: unit tests for alerting and recording rules (the test file format of the
// Prometheus docs, "Unit testing for rules"). A test group loads input series written in the series
// notation ('0+10x30', '1x5', '_', 'stale'), evaluates the rule files on its own clock, and compares
// the alerts firing at each eval_time (labels and annotations, exactly) and the values of PromQL
// expressions with what the test expects. Output in promtool's shape. Simulated with this game's
// PromQL subset (src/sim/obs/promql.ts); the series are held step by step, as a scrape would leave them.

import { parse as parseYaml } from 'yaml';
import { resolve } from '../path';
import { checkRules, type Rule } from './rules';
import { evaluate, fmtLabels, fmtValue, type Labels, parse, parseDuration, PromQLError, type Series, type SeriesSource } from './promql';

/** How far back an instant selector looks for a sample (Prometheus's lookback delta). */
const LOOKBACK = 300;
/** The most samples one test group may load, and the most evaluation steps it may run. */
const MAX_SAMPLES = 50_000;
const MAX_STEPS = 5_000;

export interface UnitFiles {
  /** a file's text by its absolute path, or null when there is none */
  read(path: string): string | null;
  /** the absolute paths matching a glob (only * and ? in the last part) */
  glob(pattern: string): string[];
}

/** A number as the series notation and the test file write it: Inf, -Inf, +Inf and NaN too. */
const num = (raw: string): number => Number(String(raw).trim().replace(/^([-+]?)Inf$/, '$1Infinity'));

/** Expand a series' values ('0+10x3 _ 5 stale') into samples: a number, null for a missing one, 'stale'. */
export function expandValues(text: string): (number | null | 'stale')[] | string {
  const out: (number | null | 'stale')[] = [];
  const NUM = '[-+]?(?:\\d+(?:\\.\\d*)?|\\.\\d+)(?:[eE][-+]?\\d+)?|[-+]?Inf|NaN';
  const tooMany = `too many samples (at most ${MAX_SAMPLES} per series here)`;
  // a repeat is counted before it is expanded: '0+1x999999999' is refused, not allocated
  const room = (n: number): boolean => out.length + n <= MAX_SAMPLES;
  for (const tok of text.trim().split(/\s+/)) {
    if (tok === '') continue;
    let m: RegExpExecArray | null;
    if (tok === '_') out.push(null);
    else if (tok === 'stale') out.push('stale');
    else if ((m = /^_x(\d+)$/.exec(tok))) {
      if (!room(Number(m[1]))) return tooMany;
      for (let i = 0; i < Number(m[1]); i++) out.push(null);
    } else if ((m = new RegExp(`^(${NUM})([-+](?:\\d+(?:\\.\\d*)?|\\.\\d+)(?:[eE][-+]?\\d+)?)x(\\d+)$`).exec(tok))) {
      if (!room(Number(m[3]) + 1)) return tooMany;
      const a = num(m[1]!);
      const b = Number(m[2]);
      for (let i = 0; i <= Number(m[3]); i++) out.push(a + i * b);
    } else if ((m = new RegExp(`^(${NUM})x(\\d+)$`).exec(tok))) {
      if (!room(Number(m[2]) + 1)) return tooMany;
      for (let i = 0; i <= Number(m[2]); i++) out.push(num(m[1]!));
    } else if (new RegExp(`^(${NUM})$`).test(tok)) out.push(num(tok));
    else return `invalid value "${tok}"`;
    if (out.length > MAX_SAMPLES) return tooMany;
  }
  return out;
}

/** A series held step by step: the last sample at or before t, within the lookback, unless stale or missing. */
function heldSeries(labels: Labels, samples: (number | null | 'stale')[], interval: number): Series {
  return {
    labels,
    from: 0,
    at: (t) => {
      if (t < 0) return NaN;
      let k = Math.min(samples.length - 1, Math.floor(t / interval + 1e-9));
      while (k >= 0 && samples[k] === null && t - k * interval <= LOOKBACK) k--;
      if (k < 0 || t - k * interval > LOOKBACK) return NaN;
      const v = samples[k];
      return typeof v === 'number' ? v : NaN;
    },
  };
}

/** Labels of a series written as a selector: metric{a="b"}, equality matchers only. */
function seriesLabels(text: string): Labels | string {
  // an aggregation's result has no labels at all: written '{}' (or left empty) in a test
  if (text.trim() === '' || text.trim() === '{}') return {};
  let n;
  try {
    n = parse(text);
  } catch (e) {
    if (e instanceof PromQLError) return e.message;
    throw e;
  }
  if (n.kind !== 'sel' || n.range !== undefined || n.offset !== 0 || n.matchers.some((m) => m.op !== '=')) return `"${text}" is not a series: write metric{label="value"}`;
  const l: Labels = {};
  if (n.name !== '') l['__name__'] = n.name;
  for (const m of n.matchers) l[m.name] = m.value;
  return l;
}

const fmtDur = (sec: number): string => {
  if (sec === 0) return '0s';
  let out = '';
  let s = sec;
  for (const [u, d] of [['h', 3600], ['m', 60], ['s', 1]] as const) {
    if (s >= d) {
      out += `${Math.floor(s / d)}${u}`;
      s %= d;
    }
  }
  return out;
};

/** {{ $labels.x }}, {{ $value }} and {{ $labels.x }} with spaces: the parts of alert templates this game fills in. */
function template(text: string, labels: Labels, value: number): string {
  return text.replace(/\{\{\s*\$labels\.([a-zA-Z_][a-zA-Z0-9_]*)\s*\}\}/g, (_m, k: string) => labels[k] ?? '<no value>').replace(/\{\{\s*\$value\s*(\|\s*humanize(Percentage)?\s*)?\}\}/g, (_m, h?: string, pct?: string) => (pct ? `${(value * 100).toFixed(4).replace(/\.?0+$/, '')}%` : h ? fmtValue(Number(value.toPrecision(4))) : fmtValue(value)));
}

const labelsString = (l: Labels): string => `{${Object.keys(l).sort().map((k) => `${k}=${JSON.stringify(l[k])}`).join(', ')}}`;

interface Alert {
  labels: Labels;
  annotations: Labels;
}

function alertsString(list: Alert[]): string {
  if (list.length === 0) return '[]';
  const one = (a: Alert) => `Labels:${labelsString(a.labels)}\nAnnotations:${labelsString(a.annotations)}`;
  const indent = (s: string, pad: string) => s.split('\n').map((l, i) => (i === 0 ? l : pad + l)).join('\n');
  return `[\n${list.map((a, i) => `${i}:${indent(`\n${one(a)}`, '  ')}`).join(',\n')}\n]`;
}

const sameAlerts = (a: Alert[], b: Alert[]): boolean => {
  const key = (x: Alert) => `${labelsString(x.labels)}${labelsString(x.annotations)}`;
  const ka = a.map(key).sort();
  const kb = b.map(key).sort();
  return ka.length === kb.length && ka.every((k, i) => k === kb[i]);
};

const isMap = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Run one test file. Lines in promtool's words, and whether it failed. */
export function testRulesFile(name: string, absPath: string, files: UnitFiles, run: RegExp | null = null): { lines: string[]; failed: boolean } {
  const lines = [`Processing test file: ${name}`];
  const fail = (errs: string[]) => ({ lines: [...lines, '  FAILED:', ...errs.flatMap((e) => [e, '']), ''], failed: true });
  const text = files.read(absPath);
  if (text === null) return fail([`  open ${name}: no such file or directory`]);
  let doc: unknown;
  try {
    doc = parseYaml(text);
  } catch (e) {
    return fail([`  yaml: ${(e as Error).message.split('\n')[0]}`]);
  }
  if (!isMap(doc)) return fail(['  yaml: unmarshal errors: the test file is not a map']);
  for (const k of Object.keys(doc)) if (!['rule_files', 'evaluation_interval', 'group_eval_order', 'tests', 'fuzzy_compare'].includes(k)) return fail([`  yaml: unmarshal errors:\n    field ${k} not found in type main.unitTestFile`]);
  const fuzzy = doc['fuzzy_compare'] === true;
  const evalInterval = doc['evaluation_interval'] === undefined ? 60 : parseDuration(String(doc['evaluation_interval']));
  if (evalInterval === null || evalInterval <= 0) return fail([`  not a valid duration string: ${JSON.stringify(String(doc['evaluation_interval']))}`]);
  // the rule files, relative to the test file's folder
  const dir = absPath.slice(0, absPath.lastIndexOf('/')) || '/';
  const ruleFiles = Array.isArray(doc['rule_files']) ? doc['rule_files'].map(String) : [];
  const rules: Rule[] = [];
  const warnings: string[] = [];
  for (const rf of ruleFiles) {
    const p = resolve(dir, '/', rf);
    const hits = /[*?]/.test(p) ? files.glob(p) : files.read(p) !== null ? [p] : [];
    if (hits.length === 0) {
      if (/[*?]/.test(p)) warnings.push(`  WARNING: no file match pattern ${rf}`);
      else return fail([`  open ${rf}: no such file or directory`]);
    }
    for (const h of hits) {
      const c = checkRules(h, files.read(h) ?? '');
      if (c.errors.length > 0) return fail(c.errors.map((e) => `  ${e}`));
      rules.push(...c.rules);
    }
  }
  const tests = Array.isArray(doc['tests']) ? doc['tests'] : [];
  const errs: string[] = [];
  tests.forEach((tg: unknown) => {
    if (!isMap(tg)) {
      errs.push('    a test group is not a map');
      return;
    }
    const tname = typeof tg['name'] === 'string' ? tg['name'] : '';
    if (run && !run.test(tname)) return;
    const nameLine = tname !== '' ? `    name: ${tname},\n` : '';
    const interval = tg['interval'] === undefined ? evalInterval : parseDuration(String(tg['interval']));
    if (interval === null || interval <= 0) {
      errs.push(`    ${nameLine}not a valid duration string: ${JSON.stringify(String(tg['interval']))}`);
      return;
    }
    // the input series
    const input: Series[] = [];
    for (const s of Array.isArray(tg['input_series']) ? tg['input_series'] : []) {
      if (!isMap(s) || typeof s['series'] !== 'string') {
        errs.push(`    ${nameLine}an input series needs series: and values:`);
        return;
      }
      const l = seriesLabels(s['series']);
      if (typeof l === 'string') {
        errs.push(`    ${nameLine}    could not parse series ${s['series']}: ${l}`);
        return;
      }
      const v = expandValues(String(s['values'] ?? ''));
      if (typeof v === 'string') {
        errs.push(`    ${nameLine}    series ${s['series']}: ${v}`);
        return;
      }
      input.push(heldSeries(l, v, interval));
    }
    const alertTests = (Array.isArray(tg['alert_rule_test']) ? tg['alert_rule_test'] : []).filter(isMap);
    const exprTests = (Array.isArray(tg['promql_expr_test']) ? tg['promql_expr_test'] : []).filter(isMap);
    const evalTimes: number[] = [];
    for (const a of alertTests) {
      if (typeof a['alertname'] !== 'string') {
        errs.push(`an item under alert_rule_test misses required attribute alertname at eval_time ${String(a['eval_time'] ?? '0s')}`);
        return;
      }
      const t = parseDuration(String(a['eval_time'] ?? '0s')) ?? (String(a['eval_time']) === '0' ? 0 : null);
      if (t === null) {
        errs.push(`    ${nameLine}not a valid duration string: ${JSON.stringify(String(a['eval_time']))}`);
        return;
      }
      evalTimes.push(t);
    }
    const maxT = Math.max(0, ...evalTimes, ...exprTests.map((e) => parseDuration(String(e['eval_time'] ?? '0s')) ?? 0));
    if (maxT / evalInterval > MAX_STEPS) {
      errs.push(`    ${nameLine}eval_time ${fmtDur(maxT)} is too far for this simulator (at most ${MAX_STEPS} evaluations per group)`);
      return;
    }
    // recording rules' output, step by step; alerts' state per label set
    const recorded = new Map<string, { labels: Labels; values: Map<number, number> }>();
    const src: SeriesSource = {
      list: () => [
        ...input,
        ...[...recorded.values()].map((r) => ({
          labels: r.labels,
          from: 0,
          at: (t: number) => {
            for (let k = Math.floor(t / evalInterval + 1e-9); k >= 0 && t - k * evalInterval <= LOOKBACK; k--) {
              const v = r.values.get(k * evalInterval);
              if (v !== undefined) return v;
            }
            return NaN;
          },
        })),
      ],
    };
    const active = new Map<string, { rule: Rule; labels: Labels; since: number; value: number }>();
    const firingAt = new Map<number, Alert[]>();
    const evalErrors: string[] = [];
    for (let t = 0; t <= maxT + 1e-9; t += evalInterval) {
      for (const r of rules) {
        let v;
        try {
          v = evaluate(r.ast, src, t);
        } catch (e) {
          if (!(e instanceof PromQLError)) throw e;
          evalErrors.push(`    rule: ${r.alert ?? r.record}, time: ${fmtDur(t)}, err: ${e.message}`);
          continue;
        }
        const samples = v.type === 'vector' ? v.samples : v.type === 'scalar' && !Number.isNaN(v.value) ? [{ labels: {}, value: v.value }] : [];
        if (r.record !== undefined) {
          for (const x of samples) {
            const l = { ...x.labels, ...r.labels, __name__: r.record };
            const k = labelsString(l);
            const e = recorded.get(k) ?? { labels: l, values: new Map() };
            e.values.set(t, x.value);
            recorded.set(k, e);
          }
          continue;
        }
        const seen = new Set<string>();
        for (const x of samples) {
          const { __name__: _n, ...rest } = x.labels;
          const l: Labels = { ...rest };
          for (const [k, val] of Object.entries(r.labels)) l[k] = template(val, rest, x.value);
          l['alertname'] = r.alert!;
          const k = `${r.alert}${labelsString(l)}`;
          seen.add(k);
          const a = active.get(k);
          if (a) a.value = x.value;
          else active.set(k, { rule: r, labels: l, since: t, value: x.value });
        }
        for (const k of [...active.keys()]) if (active.get(k)!.rule === r && !seen.has(k)) active.delete(k);
      }
      firingAt.set(
        Math.round(t),
        [...active.values()].filter((a) => t - a.since >= a.rule.for).map((a) => ({ labels: a.labels, annotations: Object.fromEntries(Object.entries(a.rule.annotations).map(([k, val]) => [k, template(val, a.labels, a.value)])) })),
      );
    }
    if (evalErrors.length > 0) {
      errs.push(...evalErrors);
      return;
    }
    alertTests.forEach((a, i) => {
      const t = evalTimes[i]!;
      // the alerts at the last evaluation at or before eval_time
      const at = Math.floor(t / evalInterval + 1e-9) * evalInterval;
      const name = String(a['alertname']);
      const got = (firingAt.get(Math.round(at)) ?? []).filter((x) => x.labels['alertname'] === name);
      const exp: Alert[] = (Array.isArray(a['exp_alerts']) ? a['exp_alerts'] : []).filter(isMap).map((e) => ({
        labels: { ...Object.fromEntries(Object.entries(isMap(e['exp_labels']) ? e['exp_labels'] : {}).map(([k, v]) => [k, String(v)])), alertname: name },
        annotations: Object.fromEntries(Object.entries(isMap(e['exp_annotations']) ? e['exp_annotations'] : {}).map(([k, v]) => [k, String(v)])),
      }));
      if (!sameAlerts(exp, got)) {
        const pad = (s: string) => s.split('\n').map((l, j) => (j === 0 ? l : `            ${l}`)).join('\n');
        errs.push(`${nameLine}    alertname: ${name}, time: ${fmtDur(t)}, \n        exp:${pad(alertsString(exp))}, \n        got:${pad(alertsString(got))}`);
      }
    });
    for (const e of exprTests) {
      const expr = String(e['expr'] ?? '');
      const t = String(e['eval_time'] ?? '0s') === '0' ? 0 : parseDuration(String(e['eval_time'] ?? '0s'));
      if (t === null) {
        errs.push(`    ${nameLine}not a valid duration string: ${JSON.stringify(String(e['eval_time']))}`);
        continue;
      }
      let v;
      try {
        v = evaluate(parse(expr), src, t);
      } catch (x) {
        if (!(x instanceof PromQLError)) throw x;
        errs.push(`    expr: ${JSON.stringify(expr)}, time: ${fmtDur(t)}, err: ${x.message}`);
        continue;
      }
      const gotS = (v.type === 'vector' ? v.samples : v.type === 'scalar' ? [{ labels: {}, value: v.value }] : []).map((x) => ({ k: fmtLabels(x.labels), v: x.value })).sort((a, b) => (a.k < b.k ? -1 : 1));
      const expS: { k: string; v: number }[] = [];
      let bad = '';
      for (const s of (Array.isArray(e['exp_samples']) ? e['exp_samples'] : []).filter(isMap)) {
        const l = s['labels'] === undefined ? {} : seriesLabels(String(s['labels']));
        if (typeof l === 'string') bad = `could not parse labels ${String(s['labels'])}: ${l}`;
        else expS.push({ k: fmtLabels(l), v: num(String(s['value'])) });
      }
      expS.sort((a, b) => (a.k < b.k ? -1 : 1));
      // fuzzy_compare: values equal to a few units in the last place, as promtool's option allows
      const close = (a: number, b: number): boolean => a === b || (Number.isNaN(a) && Number.isNaN(b)) || (fuzzy && Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b)));
      // the same number as printed (this engine's float steps differ from Prometheus's in the last bits)
      const same = expS.length === gotS.length && expS.every((x, i) => x.k === gotS[i]!.k && (fmtValue(x.v) === fmtValue(gotS[i]!.v) || close(x.v, gotS[i]!.v)));
      const exp = expS.map((x) => `${x.k} ${fmtValue(x.v)}`);
      const got = gotS.map((x) => `${x.k} ${fmtValue(x.v)}`);
      if (bad) errs.push(`    expr: ${JSON.stringify(expr)}, time: ${fmtDur(t)}, err: ${bad}`);
      else if (!same) errs.push(`    expr: ${JSON.stringify(expr)}, time: ${fmtDur(t)},\n        exp: ${JSON.stringify(exp)}\n        got: ${JSON.stringify(got)}`);
    }
  });
  if (errs.length > 0) return fail(errs);
  return { lines: [...lines, ...warnings, '  SUCCESS', ''], failed: false };
}
