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
  /** the alert's annotations (summary, description), for amtool; absent in states saved before */
  annotations?: Record<string, string>;
}

/** A dashboard as pushed with gcx resources push: it replaces the scenario's (dashboard, gcx). */
export interface PushedDashboard {
  title: string;
  range?: string;
  panels: { id: string; title: string; expr: string; unit?: 's' | 'ms' | 'percent' | 'reqps' | 'short'; legend?: string }[];
  /** the resource's version: 1 as the scenario has it, +1 per push that changed it */
  version: number;
}

/** A silence in the alert manager (amtool silence add): alerts it matches do not notify. */
export interface Silence {
  id: string;
  matchers: [string, string, string][];
  comment: string;
  author: string;
  /** metric time (seconds) it starts and ends */
  start: number;
  end: number;
}

export type AlertState = 'inactive' | 'pending' | 'firing' | 'resolved';

export interface ObsState {
  /** what the scenario sets up: logs make logcli a command, a dashboard dashboard */
  has: { logs: boolean; dashboard: boolean; cli?: boolean; alertmanager?: boolean };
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
  /** dashboard panels shown one by one (dashboard panel <id>), or whose query ran over a range */
  viewed: string[];
  /** the dashboard as last pushed (gcx resources push); absent: the scenario's */
  board?: PushedDashboard;
  /** the alert manager's silences (amtool silence add), newest last */
  silences?: Silence[];
}

/** Seconds of metric time per command. */
export const stepOf = (spec: ObservabilitySpec): number => spec.step ?? 60;

export function createObs(spec: ObservabilitySpec): ObsState {
  const incidents: ObsState['incidents'] = {};
  // an incident without `when` is already going on when the terminal opens
  for (const i of spec.incidents ?? []) incidents[i.id] = i.when === undefined ? { start: relTime(i.since, -3600) } : {};
  return { has: { logs: spec.logs !== undefined, dashboard: spec.dashboard !== undefined, cli: spec.cli !== undefined, alertmanager: spec.alertmanager !== undefined }, tick: 0, incidents, loaded: [], alerts: {}, queries: [], last: null, ok: 0, errors: 0, lines: [], limited: false, viewed: [] };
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

/** The dashboard's resource name as the dashboards server keeps it: its title as a slug. */
export const boardName = (title: string): string => title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'dashboard';

/** The dashboard as it stands: the last one pushed (gcx resources push), else the scenario's; null without one. */
export function dashboardOf(s: Pick<SimState, 'obs'>, o: ObservabilitySpec): PushedDashboard | null {
  if (s.obs?.board) return s.obs.board;
  return o.dashboard ? { title: o.dashboard.title, ...(o.dashboard.range !== undefined ? { range: o.dashboard.range } : {}), panels: o.dashboard.panels, version: 1 } : null;
}
