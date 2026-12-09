// What the observability simulator keeps in a machine's state (SimState.obs): plain data, so a
// save and a reset can copy it. The clock (src/sim/obs/clock.ts) moves it on after every command.

import type { ObservabilitySpec } from '../../content/types';
import { own } from '../../rules/own';
import type { SimState } from '../state';
import { relTime } from './series';

/** A rule the metrics server has loaded, as plain data (the rule files are parsed again to use it). */
export interface LoadedRule {
  file: string;
  group: string;
  alert?: string;
  record?: string;
  expr: string;
  for: number;
  labels: Record<string, string>;
}

export type AlertState = 'inactive' | 'pending' | 'firing' | 'resolved';

export interface ObsState {
  /** what the scenario sets up: logs make logcli a command, a dashboard dashboard */
  has: { logs: boolean; dashboard: boolean };
  /** commands the clock has caught up with; metric time now is tick * step seconds */
  tick: number;
  /** per incident: the tick its `when` first held, and when it started and ended (seconds) */
  incidents: Record<string, { armed?: number; start?: number; end?: number }>;
  /** the rules loaded at the last (re)start or reload */
  loaded: LoadedRule[];
  /** per alerting rule: its state, since when its condition holds (seconds), when it fired */
  alerts: Record<string, { state: AlertState; since: number | null; fired: number | null }>;
  /** the player's successful PromQL queries: the top series' labels and the matchers they used */
  queries: { top: Record<string, string> | null; matchers: [string, string, string][] }[];
  /** the top series of the last successful query, null when it had none */
  last: Record<string, string> | null;
  /** successful PromQL queries, and ones that failed to parse or evaluate */
  ok: number;
  errors: number;
  /** log lines a query showed (capped), and whether the last log query hit its limit */
  lines: string[];
  limited: boolean;
  /** dashboard panels shown one by one (dashboard panel <id>) */
  viewed: string[];
}

/** Seconds of metric time per command. */
export const stepOf = (spec: ObservabilitySpec): number => spec.step ?? 60;

export function createObs(spec: ObservabilitySpec): ObsState {
  const incidents: ObsState['incidents'] = {};
  // an incident without `when` is already going on when the terminal opens
  for (const i of spec.incidents ?? []) incidents[i.id] = i.when === undefined ? { start: relTime(i.since, -3600) } : {};
  return { has: { logs: spec.logs !== undefined, dashboard: spec.dashboard !== undefined }, tick: 0, incidents, loaded: [], alerts: {}, queries: [], last: null, ok: 0, errors: 0, lines: [], limited: false, viewed: [] };
}

/** The systemd unit of the metrics server (default prometheus). */
export const metricsService = (o: ObservabilitySpec): string => o.metrics.service ?? 'prometheus';

/** Is the metrics (or log) server up: its unit active, or the scenario gives it no unit? */
export function serverUp(s: Pick<SimState, 'services'>, o: ObservabilitySpec, which: 'metrics' | 'logs'): boolean {
  if (which === 'logs' && !o.logs) return false;
  const unit = which === 'metrics' ? metricsService(o) : o.logs!.service;
  if (unit === undefined) return true;
  const svc = own(s.services, unit);
  return svc === undefined ? true : svc.state === 'active';
}
