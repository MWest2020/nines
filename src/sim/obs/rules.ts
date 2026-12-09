// Prometheus rule files (the format `promtool check rules` reads): groups of alerting and recording
// rules. Checked the way promtool checks them, with its wording: YAML errors, fields that are not
// there or not allowed, a duration that is not one, an expression that does not parse (with
// PromQL's own error, src/sim/obs/promql.ts).

import { parseDocument } from 'yaml';
import { type Node, parse, parseDuration, PromQLError } from './promql';

export interface Rule {
  file: string;
  group: string;
  /** an alerting rule's name; undefined for a recording rule */
  alert?: string;
  /** a recording rule's new metric name */
  record?: string;
  expr: string;
  ast: Node;
  /** seconds the condition must hold before the alert fires */
  for: number;
  labels: Record<string, string>;
  annotations: Record<string, string>;
}

export interface RuleCheck {
  rules: Rule[];
  /** promtool's error lines for this file; empty when it is fine */
  errors: string[];
}

const RULE_KEYS = new Set(['alert', 'record', 'expr', 'for', 'keep_firing_for', 'labels', 'annotations']);
const GROUP_KEYS = new Set(['name', 'interval', 'rules', 'limit', 'query_offset']);
const isMap = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const METRIC_NAME = /^[a-zA-Z_:][a-zA-Z0-9_:]*$/;
const LABEL_NAME = /^[a-zA-Z_][a-zA-Z0-9_]*$/;

/** Check one rule file as promtool does: its rules, or the errors it prints for it. */
export function checkRules(file: string, text: string): RuleCheck {
  const doc = parseDocument(text, { uniqueKeys: true });
  if (doc.errors.length > 0) {
    const e = doc.errors[0]!;
    const line = e.linePos?.[0]?.line ?? 1;
    const msg = (e.message.split('\n')[0] ?? e.message).replace(/ at line \d+, column \d+:?$/, '');
    return { rules: [], errors: [`${file}: yaml: line ${line}: ${msg.charAt(0).toLowerCase()}${msg.slice(1)}`] };
  }
  const data: unknown = doc.toJS();
  if (data === null || data === undefined) return { rules: [], errors: [] };
  if (!isMap(data)) return { rules: [], errors: [`${file}: yaml: unmarshal errors:\n  line 1: cannot unmarshal into rulefmt.RuleGroups`] };
  const errors: string[] = [];
  for (const k of Object.keys(data)) if (k !== 'groups') errors.push(`${file}: yaml: unmarshal errors:\n  field ${k} not found in type rulefmt.RuleGroups`);
  const groups = data['groups'];
  if (groups === undefined || groups === null) return { rules: [], errors };
  if (!Array.isArray(groups)) return { rules: [], errors: [...errors, `${file}: yaml: unmarshal errors:\n  groups: cannot unmarshal !!map into []rulefmt.RuleGroup`] };
  const rules: Rule[] = [];
  const names = new Set<string>();
  groups.forEach((g: unknown) => {
    if (!isMap(g)) {
      errors.push(`${file}: yaml: unmarshal errors:\n  cannot unmarshal into rulefmt.RuleGroup`);
      return;
    }
    for (const k of Object.keys(g)) if (!GROUP_KEYS.has(k)) errors.push(`${file}: yaml: unmarshal errors:\n  field ${k} not found in type rulefmt.RuleGroup`);
    const gname = typeof g['name'] === 'string' ? g['name'] : '';
    if (gname === '') errors.push(`${file}: Groupname must not be empty`);
    else if (names.has(gname)) errors.push(`${file}: ${gname}: repeated in the same file`);
    names.add(gname);
    if (g['interval'] !== undefined && parseDuration(String(g['interval'])) === null) errors.push(`${file}: group "${gname}": not a valid duration string: ${JSON.stringify(String(g['interval']))}`);
    const list = g['rules'];
    if (list === undefined || list === null) return;
    if (!Array.isArray(list)) {
      errors.push(`${file}: yaml: unmarshal errors:\n  rules: cannot unmarshal into []rulefmt.RuleNode`);
      return;
    }
    list.forEach((r: unknown, i: number) => {
      const at = (name: string) => `${file}: group "${gname}", rule ${i + 1}, ${JSON.stringify(name)}`;
      if (!isMap(r)) {
        errors.push(`${file}: group "${gname}", rule ${i + 1}: cannot unmarshal into rulefmt.RuleNode`);
        return;
      }
      for (const k of Object.keys(r)) if (!RULE_KEYS.has(k)) errors.push(`${file}: yaml: unmarshal errors:\n  field ${k} not found in type rulefmt.RuleNode`);
      const alert = typeof r['alert'] === 'string' ? r['alert'] : undefined;
      const record = typeof r['record'] === 'string' ? r['record'] : undefined;
      const label = alert ?? record ?? '';
      const before = errors.length;
      if (alert !== undefined && record !== undefined) errors.push(`${at(label)}: only one of 'record' and 'alert' must be set`);
      if (alert === undefined && record === undefined) errors.push(`${at(label)}: one of 'record' or 'alert' must be set`);
      if (alert === '' || record === '') errors.push(`${at(label)}: ${alert === '' ? 'alert' : 'record'} name must not be empty`);
      if (record !== undefined && record !== '' && !METRIC_NAME.test(record)) errors.push(`${at(label)}: invalid recording rule name: ${record}`);
      const expr = r['expr'] === undefined || r['expr'] === null ? '' : String(r['expr']);
      let ast: Node | null = null;
      if (expr.trim() === '') errors.push(`${at(label)}: field 'expr' must be set in rule`);
      else {
        try {
          ast = parse(expr);
        } catch (e) {
          if (!(e instanceof PromQLError)) throw e;
          errors.push(`${at(label)}: could not parse expression: ${e.message}`);
        }
      }
      let forSec = 0;
      if (r['for'] !== undefined) {
        const d = String(r['for']) === '0' ? 0 : parseDuration(String(r['for']));
        if (d === null) errors.push(`${at(label)}: not a valid duration string: ${JSON.stringify(String(r['for']))}`);
        else forSec = d;
        if (record !== undefined) errors.push(`${at(label)}: invalid field 'for' in recording rule`);
      }
      const strMap = (field: 'labels' | 'annotations'): Record<string, string> => {
        const v = r[field];
        if (v === undefined || v === null) return {};
        if (!isMap(v)) {
          errors.push(`${file}: yaml: unmarshal errors:\n  ${field}: cannot unmarshal into map[string]string`);
          return {};
        }
        const out: Record<string, string> = {};
        for (const [k, x] of Object.entries(v)) {
          if (!LABEL_NAME.test(k)) errors.push(`${at(label)}: invalid label name: ${k}`);
          out[k] = x === null ? '' : String(x);
        }
        return out;
      };
      const labels = strMap('labels');
      const annotations = strMap('annotations');
      if (record !== undefined && r['annotations'] !== undefined) errors.push(`${at(label)}: invalid field 'annotations' in recording rule`);
      if (errors.length === before && ast) rules.push({ file, group: gname, ...(alert !== undefined ? { alert } : {}), ...(record !== undefined ? { record } : {}), expr, ast, for: forSec, labels, annotations });
    });
  });
  return { rules: errors.length > 0 ? [] : rules, errors };
}

/** The rule files in a folder of a machine's files (*.yml, *.yaml directly in it), sorted. */
export function ruleFiles(fs: Readonly<Record<string, { type: string; content?: string }>>, dir: string): string[] {
  const prefix = dir === '/' ? '/' : `${dir}/`;
  return Object.keys(fs)
    .filter((p) => p.startsWith(prefix) && !p.slice(prefix.length).includes('/') && /\.ya?ml$/.test(p) && fs[p]!.type === 'file')
    .sort();
}

/** Every rule file in the folder, checked: the rules of all of them, and the errors per file. */
export function diskRules(fs: Readonly<Record<string, { type: string; content?: string }>>, dir: string | undefined): { rules: Rule[]; errors: Record<string, string[]> } {
  const rules: Rule[] = [];
  const errors: Record<string, string[]> = {};
  if (dir === undefined) return { rules, errors };
  for (const f of ruleFiles(fs, dir)) {
    const c = checkRules(f, fs[f]!.content ?? '');
    if (c.errors.length > 0) errors[f] = c.errors;
    rules.push(...c.rules);
  }
  return { rules, errors };
}
