// One terminal session on one scenario: run a command line, save a file from the editor, and
// after each step evaluate the scenario's events, hints and objectives. Pure: no DOM, no
// Phaser, no clock, no randomness. The UI layer renders RunResult and applies money changes.

import { shiftView, tick, type ShiftView } from './chaos';
import { obsTick, type ObsRules } from './obs/clock';
import { uptimeTick, type UptimeRules } from './uptime';
import type { Translate } from '../core/i18n';
import { PASS_MARK, passes, percentOf } from '../core/pass';
import type { CheckSpec, PackageCatalog, ScenarioSpec } from '../content/types';
import { type Compiled, compile, test } from '../rules/expr';
import { has, own, setOwn } from '../rules/own';
import { SCENARIO_FACTS } from '../rules/registries';
import { type CheckNote, grade } from './check';
import { scenarioEnv } from './facts';
import { applyManifest, rollout } from './shell/kubectl';
import { normalize, resolve } from './path';
import { nginxConfigText } from './shell/nginx';
import { type CmdResult, COMMANDS, commandAvailable, type Ctx, SUBCOMMANDS, type Ui } from './shell/commands';
import { legacyCli } from './shell/gcx';
import { environment } from './shell/basic';
import { asText, setVar, writable, writeText } from './shell/files';
import { expandWord, literal, parseLine, type Pipeline, type Step, type Word } from './shell/parse';
import { alpineHint, commandInstalled, EMPTY_CATALOG, notFoundLines } from './pkg';
import { defineFunction, expandAliases, functionDef, PLAYER_DOTFILES, RC_FILE, rcLines, renderPrompt, SHELL_PATH } from './shell/rc';
import { expandTimes, FIXED_CLOCK, machineNow, type SimClock, storyDay } from './time';
import { utf8Length } from './size';
import { createState, type ShellName, type SimState, writeFile } from './state';
import { factView, parseSsh, sshLogin, sshLogout, sshPassword } from './ssh';
import { expandGlob } from './vfs';

export interface FiredEvent {
  id: string;
  /** locale key; "quest" = from the quest folder, "global" = from content/locales */
  say: string;
  scope: 'quest' | 'global';
  money: number;
  /** karma change (a loss costs every time, a gain counts once) */
  karma: number;
  reset: boolean;
  /** a progress flag the game stores in its save (progress flag() reads it) */
  setFlag?: string;
}

export interface RunResult {
  out: string[];
  exit: number;
  ui?: Ui;
  events: FiredEvent[];
  /** locale keys of hints unlocked by this step (at most one per step) */
  hints: string[];
  /** `procedure`: a contractor may skip it; `skipped`: this session does (it does not count);
   *  `note`: what a free-text check still finds wrong, once the player has changed that file */
  objectives: { id: string; text: string; done: boolean; procedure?: true; skipped?: true; note?: CheckNote }[];
  /** a hustle's chance of getting caught right now (scenario `risk`); absent without one */
  risk?: Risk;
  /** a chaos shift's clock and score (scenario `shift`, src/sim/chaos.ts); absent without one */
  shift?: ShiftView;
  /** a certificate's hands-on exam (scenario `exam`): the share of its tasks done, rounded down,
   *  and the pass mark (src/core/pass.ts); absent outside an exam */
  score?: { percent: number; need: number };
  /** every counted objective is done, or in an exam the score meets the pass mark */
  won: boolean;
  /** true only on the step that won (completed the last objective, or reached an exam's mark) */
  justWon: boolean;
  /** the terminal now waits on a question: the next line goes to answer() */
  question?: Question;
  /** an ssh login just landed on a node with a `motd`: the quest's locale key the terminal prints */
  motd?: string;
}

/** A hustle's risk now: percent (0 to 100) and the factors that hold, as locale keys. */
export interface Risk {
  percent: number;
  factors: { id: string; text: string; add: number }[];
}

interface CompiledScenario {
  objectives: { id: string; text: string; when: Compiled | null; procedure: boolean; check?: CheckSpec }[];
  risk: { base: number; factors: { id: string; text: string; add: number; when: Compiled }[] } | null;
  hints: { id: string; text: string; when: Compiled }[];
  events: { id: string; when: Compiled; say: string; money: number; karma: number; reset: boolean; setFlag?: string }[];
  serviceRules: Record<string, Compiled | undefined>;
  deploymentRules: Record<string, Compiled | undefined>;
  /** a chaos shift's incidents: id -> the condition that heals what it broke */
  shiftRules: Record<string, Compiled | undefined>;
  /** the observability incidents' conditions (src/sim/obs/clock.ts) */
  obsRules: ObsRules;
  /** the uptime monitors' up_when (src/sim/uptime.ts) */
  uptimeRules: UptimeRules;
  /** the whodunit's proven_when (null: naming the culprit is enough, or no case) */
  caseRule: Compiled | null;
}

export interface Session {
  spec: ScenarioSpec;
  t: Translate;
  hintBoost: number;
  /** an independent contractor: procedure objectives do not count towards the win */
  skipProcedures: boolean;
  initial: SimState;
  state: SimState;
  compiled: CompiledScenario;
  won: boolean;
  /** the package catalogue (content/packages.yaml) */
  catalog: PackageCatalog;
  /** a question the terminal waits on (sudo's password, apt's [Y/n]); the next line answers it */
  pending: Pending | null;
  /** what reading the rc file printed when the terminal opened (errors, a skipped block, echo) */
  startup: string[];
  /** the player's dotfiles that the scenario does not define: changes to these go back to the save */
  ownDotfiles: string[];
  /** how deep sourcing and function calls are nested right now (a file that sources itself ends) */
  depth: number;
  /** commands run inside files and functions in this step: bounded, so f() { f; f; f; } ends */
  steps: number;
  /** the rc file is being read as the terminal opens: only lines without side effects run */
  starting: boolean;
}

export const DEFAULT_OUTAGE = { say: 'sh.outage', money: -100 };

/** Compile every condition of a scenario. Throws ExprError on bad content (the validator runs this too). */
export function compileScenario(spec: ScenarioSpec): CompiledScenario {
  const c = (src: string) => compile(src, SCENARIO_FACTS);
  const serviceRules: Record<string, Compiled | undefined> = {};
  for (const [name, s] of Object.entries(spec.services ?? {})) {
    serviceRules[name] = s.restart?.succeeds_if !== undefined ? c(s.restart.succeeds_if) : undefined;
  }
  const deploymentRules: Record<string, Compiled | undefined> = {};
  for (const [name, d] of Object.entries(spec.deployments ?? {})) {
    deploymentRules[name] = d.restart?.succeeds_if !== undefined ? c(d.restart.succeeds_if) : undefined;
  }
  const shiftRules: Record<string, Compiled | undefined> = {};
  for (const i of spec.shift?.incidents ?? []) shiftRules[i.id] = i.until !== undefined ? c(i.until) : undefined;
  const obsRules: ObsRules = {};
  for (const i of spec.observability?.incidents ?? []) obsRules[i.id] = { ...(i.when !== undefined ? { when: c(i.when) } : {}), ...(i.until !== undefined ? { until: c(i.until) } : {}) };
  const uptimeRules: UptimeRules = {};
  for (const m of spec.uptime?.monitors ?? []) if (m.up_when !== undefined) uptimeRules[m.id] = c(m.up_when);
  return {
    shiftRules,
    obsRules,
    uptimeRules,
    objectives: spec.objectives.map((o) => ({
      id: o.id,
      text: o.text,
      when: o.done_when !== undefined ? c(o.done_when) : null,
      procedure: o.procedure === true,
      ...(o.check ? { check: o.check } : {}),
    })),
    risk: spec.risk ? { base: spec.risk.base, factors: spec.risk.factors.map((f) => ({ id: f.id, text: f.text, add: f.add, when: c(f.when) })) } : null,
    hints: (spec.hints ?? []).map((h) => ({ id: h.id, text: h.text, when: c(h.when) })),
    events: (spec.events ?? []).map((e) => ({
      id: e.id,
      when: c(e.when),
      say: e.say,
      money: e.money ?? 0,
      karma: e.karma ?? 0,
      reset: e.reset ?? false,
      ...(e.set_flag !== undefined ? { setFlag: e.set_flag } : {}),
    })),
    serviceRules,
    deploymentRules,
    caseRule: spec.case?.proven_when !== undefined ? c(spec.case.proven_when) : null,
  };
}

/** `flags`: the save's progress flags; the machine starts with those its scenario `carry`s. */
/** `packages`: the catalogue (content/packages.yaml); without it there is no package manager and
 *  every command is there. */
/** `dotfiles`: the player's own shell configuration from the save (file name in the home -> text),
 *  written into the home unless the scenario has its own; `shell`: the login shell they chose with
 *  chsh (zsh only where this machine has zsh). */
export function createSession(raw: ScenarioSpec, opts: { t: Translate; hintBoost?: number; skipProcedures?: boolean; flags?: Record<string, boolean>; packages?: PackageCatalog; clock?: SimClock; dotfiles?: Record<string, string>; shell?: ShellName }): Session {
  const catalog = opts.packages ?? EMPTY_CATALOG;
  // times in content are relative to the player's now (src/sim/time.ts): resolved once, here
  const clock = storyDay(opts.clock ?? FIXED_CLOCK, scenarioStrings(raw));
  const spec = expandScenario(raw, clock);
  const initial = createState(spec, opts.flags ?? {}, catalog, clock);
  // the nginx that is running at the start runs the shipped config
  if (initial.services['nginx']?.state === 'active') initial.nginxLoaded = nginxConfigText(initial);
  // the player's dotfiles follow them into every machine (DESIGN.md, Your own shell); a scenario
  // that brings its own (a broken .bashrc to fix) keeps it, and that file stays the scenario's
  const ownDotfiles: string[] = [];
  for (const name of PLAYER_DOTFILES) {
    const path = `${initial.home}/${name}`;
    if (spec.files?.[path] !== undefined) continue;
    ownDotfiles.push(name);
    const text = opts.dotfiles?.[name];
    if (typeof text === 'string') writeFile(initial.fs, path, stripControl(text), undefined, clock.now - 86_400_000);
  }
  const session: Session = {
    spec,
    t: opts.t,
    hintBoost: opts.hintBoost ?? 0,
    skipProcedures: opts.skipProcedures ?? false,
    initial,
    state: initial,
    compiled: compileScenario(spec),
    won: false,
    catalog,
    pending: null,
    startup: [],
    ownDotfiles,
    depth: 0,
    steps: 0,
    starting: false,
  };
  // the login shell: zsh where the player chose it and this machine has it, else bash
  if (opts.shell === 'zsh') {
    if (commandInstalled(catalog, initial, 'zsh')) {
      initial.shell = 'zsh';
      initial.loginShell = 'zsh';
      const n = initial.fs['/etc/passwd'];
      if (n?.type === 'file' && n.content !== undefined) {
        const content = n.content.split('\n').map((l) => (l.startsWith(`${initial.user}:`) ? l.split(':').slice(0, 6).concat(SHELL_PATH.zsh).join(':') : l)).join('\n');
        initial.fs['/etc/passwd'] = { ...n, content, size: utf8Length(content) };
      }
    } else session.startup.push(opts.t('sh.no_zsh'));
  }
  // the shell reads its rc file before the first prompt; what it learns (aliases, the prompt) is part
  // of the machine as it starts, so a reset after an outage keeps it
  let start = initial;
  const rc = `${initial.home}/${RC_FILE[initial.shell]}`;
  if (initial.fs[rc]?.type === 'file') {
    // on a copy: an rc file that takes the machine down (rm -rf / in .bashrc) is not run at all
    const trial = structuredClone(initial);
    session.starting = true;
    const r = sourceInto(session, trial, { path: rc });
    session.starting = false;
    session.steps = 0;
    session.startup.push(...r.out);
    if (r.outage) session.startup.push(opts.t('sh.rc_outage', { file: `~/${RC_FILE[initial.shell]}` }));
    else {
      // what the rc file ran is not something the player did
      start = { ...trial, counters: { commands: 0, fails: 0 }, lastExit: 0, ran: [], touched: [], swept: [], opened: [], read: [], unknown: [], restarted: [], history: [] };
    }
  }
  session.initial = start;
  session.state = structuredClone(start);
  return session;
}

/**
 * The player's shell configuration as this machine has it now, for the save: each own dotfile (one
 * the scenario does not define) with its text, or null when it is not there, and the login shell.
 * The save compares (core/save.ts withShell), so a file put back the way it was is saved as such.
 * The login shell comes along once chsh ran on this machine.
 */
export function shellChanges(session: Session): { dotfiles: Record<string, string | null>; shell?: ShellName } {
  const dotfiles: Record<string, string | null> = {};
  const home = session.initial.home;
  for (const name of session.ownDotfiles) {
    const now = session.state.fs[`${home}/${name}`];
    setOwn(dotfiles, name, now?.type === 'file' ? (now.content ?? '') : null);
  }
  // the login shell only once chsh ran here: a machine without zsh starts bash, and that is no choice
  const chose = session.state.ran.includes('chsh') || session.state.loginShell !== session.initial.loginShell;
  return { dotfiles, ...(chose ? { shell: session.state.loginShell } : {}) };
}

/** Every string of a scenario (and its keys), for finding the story's day. */
export function* scenarioStrings(v: unknown): Generator<string> {
  if (typeof v === 'string') yield v;
  else if (Array.isArray(v)) for (const x of v) yield* scenarioStrings(x);
  else if (v !== null && typeof v === 'object') {
    for (const [k, x] of Object.entries(v)) {
      yield k;
      yield* scenarioStrings(x);
    }
  }
}

/**
 * The scenario with its time tokens resolved against the clock: file names and contents, logs,
 * conditions, checks. Lines written later (a restart's logs_on_success and logs_on_failure) keep
 * their tokens and are stamped when they are written (shell/util.ts stamp()).
 */
export function expandScenario(spec: ScenarioSpec, clock: SimClock): ScenarioSpec {
  const walk = (v: unknown, key: string): unknown => {
    if (typeof v === 'string') return expandTimes(v, clock);
    if (Array.isArray(v)) return key === 'logs_on_success' || key === 'logs_on_failure' ? v : v.map((x) => walk(x, ''));
    if (v !== null && typeof v === 'object') {
      const out: Record<string, unknown> = {};
      for (const [k, x] of Object.entries(v)) setOwn(out, expandTimes(k, clock), walk(x, k));
      return out;
    }
    return v;
  };
  return walk(spec, '') as ScenarioSpec;
}

/** The prompt, e.g. "dev@web-01:~/shop$ "; root's ends in "#". The player's PS1 (bash) or PROMPT
 *  (zsh) when they set one (src/sim/shell/rc.ts), zsh's "dev@web-01 ~ % " in zsh. */
export function prompt(s: SimState): string {
  return renderPrompt(s, (name) => varValue(s, name));
}

/** Back to the initial machine, keeping what the player has learned (counters, hints, events). */
function resetMachine(session: Session, work: SimState): SimState {
  const fresh = structuredClone(session.initial);
  fresh.counters = work.counters;
  fresh.ran = work.ran;
  fresh.touched = work.touched;
  fresh.swept = work.swept;
  fresh.opened = work.opened;
  fresh.read = work.read;
  fresh.firedEvents = work.firedEvents;
  fresh.shownHints = work.shownHints;
  fresh.case = work.case;
  // localStorage comes back as the machine had it; what the player already read stays read
  if (fresh.browser && work.browser) fresh.browser.got = work.browser.got;
  fresh.flags = work.flags;
  // the logins of the machine the terminal opened on (an outage on an ssh node lands back there),
  // and the ssh logins that already succeeded: a climb is not undone by one outage (src/sim/ssh.ts)
  fresh.logins = factView(work).logins;
  fresh.history = work.history;
  fresh.unknown = work.unknown;
  fresh.sshLogins = work.sshLogins;
  // a chaos shift's clock and score run on through a reset, and so does the cluster: the machine
  // that broke is the NOC desk, not the cluster it talks to
  fresh.shift = work.shift;
  // the metrics and logs run on through a reset too: the clock, the incidents, what was queried
  fresh.obs = work.obs;
  // and so do the monitors, the incidents and the status page: they are not on this machine
  fresh.uptime = work.uptime;
  if (work.shift) {
    fresh.pods = work.pods;
    fresh.rollouts = work.rollouts;
    fresh.cluster = work.cluster;
    fresh.generation = work.generation;
    fresh.cordoned = work.cordoned;
    fresh.drained = work.drained;
  }
  return fresh;
}

/** Flags that take a value before the subcommand, e.g. kubectl -n default get pods. */
const LEADING_VALUE_FLAGS: Record<string, string[]> = { kubectl: ['-n', '--namespace', '-o', '--output', '-f', '--filename'], cloud: ['--project'], nginx: ['-c', '-p', '-g', '-e'], git: ['-C'] };

function subcommandOf(name: string, args: string[]): string | undefined {
  if (!SUBCOMMANDS.has(name)) return undefined;
  const valueFlags = own(LEADING_VALUE_FLAGS, name) ?? [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i]!;
    if (valueFlags.includes(a)) i++;
    else if (!a.startsWith('-')) return a;
  }
  return undefined;
}

function expandGlobWord(work: SimState, text: string, glob: boolean): string[] {
  if (!glob) return [text];
  const absPattern = resolve(work.cwd, work.home, text);
  const hits = expandGlob(work, absPattern);
  if (hits.length === 0) return [text];
  if (text.startsWith('/') || text.startsWith('~')) return hits;
  const prefix = work.cwd === '/' ? '/' : work.cwd + '/';
  return hits.map((h) => (h.startsWith(prefix) ? h.slice(prefix.length) : h));
}

function settle(session: Session, work: SimState, out: string[], exit: number, ui: Ui | undefined, pre: FiredEvent[]): RunResult {
  // The homelab's hint boost counts as extra failed attempts for hints only, never for
  // events or objectives.
  // the machine the terminal opened on, wherever the player is logged in now (src/sim/ssh.ts)
  const source = { state: () => factView(work), initial: session.initial, spec: session.spec };
  const env = scenarioEnv({ ...source, hintBoost: 0 });
  const hintEnv = scenarioEnv({ ...source, hintBoost: session.hintBoost });
  const events = [...pre];
  // a chaos shift's clock (src/sim/chaos.ts): the minutes catch up with the commands, and the
  // incidents of those minutes fire, said in the terminal like an event (they cost nothing)
  if (work.shift) for (const inc of tick(makeCtx(session, work))) events.push({ id: `shift.${inc.id}`, say: inc.say, scope: 'quest', money: 0, karma: 0, reset: false });
  // the observability clock (src/sim/obs/clock.ts): incidents start and end, alerts move on
  if (work.obs) for (const inc of obsTick(makeCtx(session, work), session.compiled.obsRules)) events.push({ id: `obs.${inc.id}`, say: inc.say, scope: 'quest', money: 0, karma: 0, reset: false });
  // the uptime clock (src/sim/uptime.ts): monitors flip with the machine, an unanswered page escalates
  if (work.uptime) for (const inc of uptimeTick(makeCtx(session, work), session.compiled.uptimeRules)) events.push({ id: `uptime.${inc.id}`, say: inc.say, scope: 'quest', money: 0, karma: 0, reset: false });
  for (const e of session.compiled.events) {
    if (work.firedEvents.includes(e.id) || !test(e.when, env)) continue;
    // An event that resets the machine stays armed: the reset makes its condition false
    // again, and doing the same damage twice should cost twice.
    if (!e.reset) work.firedEvents.push(e.id);
    if (e.setFlag) work.flags[e.setFlag] = true;
    events.push({ id: e.id, say: e.say, scope: 'quest', money: e.money, karma: e.karma, reset: e.reset, ...(e.setFlag ? { setFlag: e.setFlag } : {}) });
    if (e.reset) {
      work = resetMachine(session, work);
      // If the condition reads something the reset keeps (fails, ran(), flags), it would fire
      // on every command from now on. Then it has fired for good.
      if (test(e.when, env)) work.firedEvents.push(e.id);
    }
  }
  const hints: string[] = [];
  for (const h of session.compiled.hints) {
    if (work.shownHints.includes(h.id) || !test(h.when, hintEnv)) continue;
    work.shownHints.push(h.id);
    hints.push(h.text);
    break;
  }
  const objectives = session.compiled.objectives.map((o) => {
    const graded = o.check ? gradeIn(session, factView(work), o.check) : null;
    const done = (o.when === null || test(o.when, env)) && (graded === null || graded.ok);
    return {
      id: o.id,
      text: o.text,
      done,
      ...(o.procedure ? { procedure: true as const } : {}),
      ...(o.procedure && session.skipProcedures ? { skipped: true as const } : {}),
      ...(!done && graded?.note && graded.changed ? { note: graded.note } : {}),
    };
  });
  // a certificate's exam passes at its pass mark of the tasks, like a real one (Mark, 3 Dec 2026);
  // every other quest wants each counted objective done
  const counted = objectives.filter((o) => !o.skipped);
  const score = session.spec.exam ? { percent: percentOf(counted.filter((o) => o.done).length, counted.length), need: PASS_MARK.exam } : undefined;
  const won = score ? passes(score.percent, score.need) : objectives.every((o) => o.done || o.skipped);
  const justWon = won && !session.won;
  session.won ||= won;
  session.state = work;
  const risk = riskIn(session, work);
  const shift = shiftView({ s: work, spec: session.spec });
  return { out, exit, ...(ui ? { ui } : {}), events, hints, objectives, ...(score ? { score } : {}), won, justWon, ...(risk ? { risk } : {}), ...(shift ? { shift } : {}) };
}

/** Grade a check's file; `changed`: the player has written it (a note before that would nag). */
function gradeIn(session: Session, work: SimState, check: CheckSpec) {
  const n = work.fs[check.file];
  const text = n?.type === 'file' ? (n.content ?? '') : undefined;
  const before = session.initial.fs[check.file];
  const changed = text !== (before?.type === 'file' ? (before.content ?? '') : undefined);
  return { ...grade(check, text), changed };
}

function riskIn(session: Session, work: SimState): Risk | null {
  const r = session.compiled.risk;
  if (!r) return null;
  const env = scenarioEnv({ state: () => factView(work), initial: session.initial, spec: session.spec, hintBoost: 0 });
  const factors = r.factors.filter((f) => test(f.when, env)).map((f) => ({ id: f.id, text: f.text, add: f.add }));
  // a percentage here; the game caps it (core/karma.ts RISK_CAP) before it rolls
  return { percent: Math.max(0, Math.min(100, r.base + factors.reduce((sum, f) => sum + f.add, 0))), factors };
}

/** A hustle's risk of getting caught as the machine stands now; null for a scenario without one. */
export const riskOf = (session: Session): Risk | null => riskIn(session, session.state);

/** Commands that read what is inside a file (the opened() fact); listing and sizing (ls, du, wc) do not. */
const READERS = new Set(['cat', 'less', 'tail', 'head', 'grep', 'sort', 'uniq', 'cut', 'awk', 'edit', 'nano', 'vi', 'vim', 'mv']);
/** Flags whose next word is a value, never a path. */
const VALUE_FLAGS: Record<string, string[]> = {
  tail: ['-n'],
  head: ['-n'],
  find: ['-name', '-iname', '-type', '-maxdepth', '-size'],
  grep: ['-e', '-m', '-A', '-B', '-C'],
  awk: ['-F', '-v'],
  cut: ['-d', '-f', '-c'],
  journalctl: ['-u', '-n'],
  kubectl: ['-n', '--namespace', '-o', '--output', '--tail'],
};

/** Does a command line's words name a recursive walk (grep -r, du, rm -r)? */
function recursive(name: string, args: readonly string[]): boolean {
  // du and find always walk the folders they are given (the working directory without one)
  if (name === 'du' || name === 'find') return true;
  if (name !== 'grep' && name !== 'rm') return false;
  return args.some((a) => a === '--recursive' || (/^-[A-Za-z]+$/.test(a) && /[rR]/.test(a)));
}

/**
 * Record what a command reached, for the touched() and opened() facts: every operand that is an
 * existing path (relative ones resolved against the working directory; flag values and grep's
 * pattern are not operands), and for a recursive command the folders it walked (the working
 * directory when it names none). Reading commands also open the files they name, and grep -r
 * opens everything it walks. Before the command runs, so rm still sees what it removes.
 */
function touch(work: SimState, name: string, args: readonly string[]): void {
  const deep = recursive(name, args);
  const valueFlags = own(VALUE_FLAGS, name) ?? [];
  const operands: string[] = [];
  // grep's pattern and awk's program come first and are not paths
  let pattern = (name === 'grep' && !args.includes('-e')) || name === 'awk';
  for (let i = 0; i < args.length; i++) {
    const a = args[i]!;
    if (a === '--') continue;
    if (valueFlags.includes(a)) {
      i++;
      continue;
    }
    if (a.startsWith('-') && a !== '-') continue;
    if (pattern) {
      pattern = false;
      continue;
    }
    operands.push(a);
  }
  // `cd` with no operand goes home; `cd -` goes back; du and grep -r with no operand walk the cwd
  if (name === 'cd' && operands.length === 0) operands.push(work.home);
  if (deep && name !== 'rm' && operands.length === 0) operands.push('.');
  const reads = READERS.has(name);
  for (const a of operands) {
    const p = a === '-' && name === 'cd' ? work.oldpwd : resolve(work.cwd, work.home, a);
    const n = work.fs[p];
    if (!n) continue;
    if (!work.touched.includes(p)) work.touched.push(p);
    if (deep && n.type === 'dir' && !work.swept.includes(p)) work.swept.push(p);
    if (reads && n.type === 'file' && !work.opened.includes(p)) work.opened.push(p);
    if (reads && deep && n.type === 'dir' && !work.read.includes(p)) work.read.push(p);
  }
}

/** Control characters other than tab and newline: player input never carries escape sequences into xterm. */
const CONTROL = /[\u0000-\u0008\u000B-\u001F\u007F-\u009F]/g;
export const stripControl = (text: string): string => text.replace(CONTROL, '');

/** A question the terminal is waiting on: sudo's password, apt's [Y/n], su's password. */
export interface Pending {
  kind: 'sudo' | 'confirm' | 'su' | 'ssh';
  /** ssh: whom the password is for (src/sim/ssh.ts) */
  ssh?: { user: string; host: string };
  /** a confirm whose default is no (dnf's [y/N]), and what the tool says on no */
  no?: true;
  abort?: string;
  /** a confirm that only this exact answer approves (OpenTofu's "yes") */
  exact?: string;
  steps: Step[];
  /** the pipeline to run again once answered (sudo, confirm) or to skip (su, a refusal) */
  step: number;
  /** wrong passwords so far (sudo gives up after three) */
  tries: number;
  prompt: string;
}

/** What the input line shows while a question is open; `secret`: do not echo what is typed. */
export interface Question {
  text: string;
  secret: boolean;
}

/** Bounded output: a runaway pipeline prints, and passes down a pipe, at most this many lines. */
export const MAX_OUT = 5000;

/** Append lines without spreading them as arguments (a huge array would overflow the stack), up to MAX_OUT. */
function append(to: string[], lines: readonly string[]): void {
  for (const l of lines) {
    if (to.length >= MAX_OUT) return;
    to.push(l);
  }
}

/** At most MAX_OUT lines, for what goes down a pipe. */
const capped = (lines: readonly string[]): string[] => (lines.length > MAX_OUT ? lines.slice(0, MAX_OUT) : [...lines]);

function makeCtx(session: Session, work: SimState): Ctx {
  const env = scenarioEnv({ state: () => work, initial: session.initial, spec: session.spec, hintBoost: 0 });
  return {
    s: work,
    spec: session.spec,
    env,
    t: session.t,
    serviceRules: session.compiled.serviceRules,
    deploymentRules: session.compiled.deploymentRules,
    shiftRules: session.compiled.shiftRules,
    caseRule: session.compiled.caseRule,
    catalog: session.catalog,
    root: work.user === 'root',
    interactive: false,
    confirmed: false,
  };
}

/** Expand `!!` (the last line) outside single quotes, as bash's history expansion does. */
function bangBang(line: string, last: string | undefined): string | null {
  if (!line.includes('!!')) return line;
  let out = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i]!;
    if (c === "'") quoted = !quoted;
    if (!quoted && c === '!' && line[i + 1] === '!') {
      if (last === undefined) return null;
      out += last;
      i++;
    } else out += c;
  }
  return out;
}

export function run(session: Session, rawLine: string): RunResult {
  if (session.pending) return answer(session, rawLine);
  session.steps = 0;
  let line = stripControl(rawLine);
  const work = structuredClone(session.state);
  if (line.trim() === '') return settle(session, work, [], 0, undefined, []);
  const t = session.t;
  const out: string[] = [];
  const expanded = bangBang(line, work.history[work.history.length - 1]);
  if (expanded === null) {
    if (work.history.length < 500) work.history.push(line);
    work.counters.commands++;
    work.counters.fails++;
    return settle(session, work, ['bash: !!: event not found'], 1, undefined, []);
  }
  if (expanded !== line) {
    // bash shows the line it is about to run
    out.push(expanded);
    line = expanded;
  }
  if (work.history.length < 500) work.history.push(line);
  // greet() { echo hi; }: a shell function (src/sim/shell/rc.ts)
  const def = functionDef(line);
  if (def) {
    work.counters.commands++;
    const e = defineFunction(work, def.name, def.body);
    if (e) work.counters.fails++;
    work.lastExit = e ? 1 : 0;
    return settle(session, work, e ? [...out, e] : out, work.lastExit, undefined, []);
  }
  const parsed = parseLine(expandAliases(line, work.aliases));
  if (!parsed.ok) {
    if (parsed.error === 'syntax') out.push(`bash: syntax error near unexpected token \`${parsed.near}'`);
    else out.push(parsed.error === 'unsupported' ? t('sh.unsupported', { op: parsed.op }) : t(`sh.${parsed.error}`));
    work.counters.commands++;
    work.counters.fails++;
    work.lastExit = 2;
    return settle(session, work, out, 2, undefined, []);
  }
  return finish(session, work, out, execute(session, work, parsed.steps, 0, {}), true);
}

/** Ctrl-C at a question: sudo and apt give up, and the shell comes back. */
export function interrupt(session: Session): void {
  if (!session.pending) return;
  session.pending = null;
  session.state = { ...session.state, lastExit: 130 };
}

/** The player answered the open question (a password, y or n). */
export function answer(session: Session, rawText: string): RunResult {
  const p = session.pending;
  if (!p) return run(session, rawText);
  session.pending = null;
  session.steps = 0;
  const text = stripControl(rawText);
  const work = structuredClone(session.state);
  const out: string[] = [];
  if (p.kind === 'confirm') {
    const yes = p.exact !== undefined ? text.replace(/\s+$/, '') === p.exact : (text.trim() === '' && !p.no) || /^y(es)?$/i.test(text.trim());
    if (yes) return finish(session, work, out, execute(session, work, p.steps, p.step, { confirmed: true, again: true }), false);
    out.push(p.abort ?? 'Abort.');
    work.lastExit = 1;
    return finish(session, work, out, execute(session, work, p.steps, p.step + 1, {}), false);
  }
  if (p.kind === 'sudo') {
    if (text === (session.spec.sudo?.password ?? '')) {
      work.sudoOk = true;
      return finish(session, work, out, execute(session, work, p.steps, p.step, { again: true, authed: true }), false);
    }
    if (p.tries + 1 < 3) {
      session.pending = { ...p, tries: p.tries + 1 };
      session.state = work;
      return { ...settle(session, work, ['Sorry, try again.'], 1, undefined, []), question: { text: p.prompt, secret: true } };
    }
    out.push('sudo: 3 incorrect password attempts');
    work.lastExit = 1;
    work.counters.fails++;
    return finish(session, work, out, execute(session, work, p.steps, p.step + 1, {}), false);
  }
  if (p.kind === 'ssh' && p.ssh) {
    const { user, host } = p.ssh;
    const password = sshPassword(session.spec, host, user);
    if (password !== undefined && text === password) {
      append(out, sshLogin(work, session.spec, user, host));
      work.lastExit = 0;
      // what came after ssh on the line runs when you log out again, in a real shell: here, not at all
      const r = finish(session, work, out, { out: [], exit: 0, failed: false, outage: false }, false);
      const motd = session.spec.nodes?.[host]?.motd;
      return motd !== undefined ? { ...r, motd } : r;
    }
    if (p.tries + 1 < 3) {
      session.pending = { ...p, tries: p.tries + 1 };
      session.state = work;
      return { ...settle(session, work, ['Permission denied, please try again.'], 1, undefined, []), question: { text: p.prompt, secret: true } };
    }
    out.push(`${user}@${host}: Permission denied (publickey,password).`);
    work.lastExit = 255;
    work.counters.fails++;
    return finish(session, work, out, execute(session, work, p.steps, p.step + 1, {}), false);
  }
  // su: the root password is nobody's business in this game
  out.push('su: Authentication failure');
  work.lastExit = 1;
  work.counters.fails++;
  return finish(session, work, out, execute(session, work, p.steps, p.step + 1, {}), false);
}

interface Exec {
  out: string[];
  exit: number;
  failed: boolean;
  ui?: Ui;
  outage: boolean;
  /** the run stopped at a question */
  pending?: Pending;
}

function finish(session: Session, work: SimState, before: string[], r: Exec, counts: boolean): RunResult {
  if (counts) work.counters.commands++;
  if (r.failed) work.counters.fails++;
  let out = [...before, ...r.out];
  if (out.length > MAX_OUT) out = [...out.slice(0, MAX_OUT), `... (${out.length - MAX_OUT} more lines)`];
  const pre: FiredEvent[] = [];
  let state = work;
  if (r.outage) {
    const o = session.spec.outage;
    pre.push({
      id: 'outage',
      say: o?.say ?? DEFAULT_OUTAGE.say,
      scope: o?.say !== undefined ? 'quest' : 'global',
      money: o?.money ?? DEFAULT_OUTAGE.money,
      karma: 0,
      reset: true,
    });
    state = resetMachine(session, work);
    session.pending = null;
  } else if (r.pending) session.pending = r.pending;
  const res = settle(session, state, out, r.exit, r.ui, pre);
  return session.pending ? { ...res, question: { text: session.pending.prompt, secret: session.pending.kind !== 'confirm' } } : res;
}

/** Run a command list from step `from`; `resume` applies to that first step only. */
function execute(session: Session, work: SimState, steps: Step[], from: number, resume: Resume): Exec {
  try {
    return executeSteps(session, work, steps, from, resume);
  } catch (e) {
    // a bug must never take the terminal down: say so, like a shell that hit a limit
    return { out: [`bash: ${e instanceof RangeError ? 'out of memory' : 'internal error'}: ${(e as Error).message.slice(0, 120)}`], exit: 1, failed: true, outage: false };
  }
}

/** How a step runs again after its question: confirmed (apt's [Y/n]), and already past sudo's password. */
interface Resume {
  confirmed?: boolean;
  again?: true;
  authed?: true;
}

function executeSteps(session: Session, work: SimState, steps: Step[], from: number, resume: Resume): Exec {
  const res: Exec = { out: [], exit: work.lastExit, failed: false, outage: false };
  for (let k = from; k < steps.length; k++) {
    const st = steps[k]!;
    // a step run again after its question was answered was already chosen to run
    if (!(k === from && resume.again)) {
      if (st.join === '&&' && work.lastExit !== 0) continue;
      if (st.join === '||' && work.lastExit === 0) continue;
    }
    const r = runPipeline(session, work, st.pipeline, k === from ? resume : {});
    append(res.out, r.out);
    res.failed ||= r.failed;
    if (r.ui) res.ui = { ...res.ui, ...r.ui };
    if (r.outage) {
      res.outage = true;
      return res;
    }
    if (r.ask) {
      res.pending = { kind: r.ask.kind, steps, step: k, tries: 0, prompt: r.ask.prompt, ...(r.ask.no ? { no: true as const } : {}), ...(r.ask.abort ? { abort: r.ask.abort } : {}), ...(r.ask.exact !== undefined ? { exact: r.ask.exact } : {}), ...(r.ask.ssh ? { ssh: r.ask.ssh } : {}) };
      return res;
    }
    work.lastExit = r.exit;
    res.exit = r.exit;
    if (res.out.length > MAX_OUT) break;
  }
  return res;
}

interface PipeResult {
  out: string[];
  exit: number;
  failed: boolean;
  ui?: Ui;
  outage: boolean;
  ask?: { kind: Pending['kind']; prompt: string; no?: true; abort?: string; exact?: string; ssh?: { user: string; host: string } };
}

const ASSIGN = /^([A-Za-z_][A-Za-z0-9_]*)=([\s\S]*)$/;

/** The value of $name: $?, $$, $0, the player's variables, then the login environment. */
function varValue(work: SimState, name: string): string {
  if (name === '?') return String(work.lastExit);
  if (name === '$') return String(work.logins.find((l) => l.self)?.pid ?? 2101);
  if (name === '0') return work.shell === 'zsh' ? 'zsh' : '-bash';
  if (/^[0-9]$/.test(name)) return work.argv[Number(name) - 1] ?? '';
  if (name === '@' || name === '*') return work.argv.join(' ');
  if (name === '#') return String(work.argv.length);
  const v = own(work.vars, name);
  if (v !== undefined) return v;
  return environment({ s: work }).find(([k]) => k === name)?.[1] ?? '';
}

function expandArgs(work: SimState, words: Word[]): { args: string[]; assignable: boolean[] } {
  const args: string[] = [];
  const assignable: boolean[] = [];
  for (const w of words) {
    // NAME=value only when NAME is unquoted text, as in bash
    const first = w.parts[0];
    const canAssign = first?.kind === 'lit' && !first.q && /^[A-Za-z_][A-Za-z0-9_]*=/.test(first.text);
    // ~ and ~/ at the start of an unquoted word are the home directory
    const parts = first?.kind === 'lit' && !first.q && (first.text === '~' || first.text.startsWith('~/')) ? [{ ...first, text: work.home + first.text.slice(1) }, ...w.parts.slice(1)] : w.parts;
    for (const e of expandWord({ parts }, (n) => varValue(work, n))) {
      for (const x of expandGlobWord(work, e.text, e.glob)) {
        args.push(x);
        assignable.push(canAssign && args.length - 1 === assignable.length);
      }
    }
  }
  return { args, assignable };
}

/** sudo's own options: what follows them is the command. */
function sudoSplit(args: string[]): { opts: string[]; rest: string[]; bad?: string } {
  const opts: string[] = [];
  let i = 1;
  for (; i < args.length; i++) {
    const a = args[i]!;
    if (a === '--') {
      i++;
      break;
    }
    if (!a.startsWith('-')) break;
    if (a === '-u') {
      opts.push(a, args[i + 1] ?? '');
      i++;
      continue;
    }
    if (!['-i', '-s', '-k', '-K', '-l', '-v', '-E', '-H', '-n', '-S'].includes(a)) return { opts, rest: [], bad: a };
    opts.push(a);
  }
  return { opts, rest: args.slice(i) };
}

const ROOT_SHELLS = new Set(['bash', 'sh', '-bash']);

function enterRootShell(work: SimState, login: boolean): void {
  if (work.user === 'root') return;
  work.rootShell = { user: work.user, home: work.home, cwd: work.cwd };
  work.user = 'root';
  work.home = '/root';
  if (login) {
    work.oldpwd = work.cwd;
    work.cwd = '/root';
  }
}

function runPipeline(session: Session, work: SimState, pipeline: Pipeline, resume: Resume): PipeResult {
  const t = session.t;
  const out: string[] = [];
  let ui: Ui | undefined;
  let stdin: string[] | null = null;
  let exit = 0;
  let failed = false;
  const interactive = pipeline.length === 1 && pipeline[0]!.redirects.length === 0;
  // sudo asks for its password before anything in the pipeline runs, so nothing runs twice
  const password = session.spec.sudo?.password;
  if (password !== undefined && !resume.authed && work.user !== 'root') {
    for (const sc of pipeline) {
      const w = sc.words.map((x) => literal(x));
      if (w[0] !== 'sudo') continue;
      const opts = w.slice(1).filter((x) => x !== null && x.startsWith('-'));
      const onlyForget = (opts.includes('-k') || opts.includes('-K')) && w.length === 1 + opts.length;
      if (opts.includes('-n') || onlyForget || opts.includes('-h') || opts.includes('-V')) continue;
      if (work.sudoOk && !opts.includes('-k')) continue;
      if (opts.includes('-k')) work.sudoOk = false;
      return { out, exit, failed, outage: false, ask: { kind: 'sudo', prompt: `[sudo] password for ${work.user}: ` } };
    }
  }
  for (let idx = 0; idx < pipeline.length; idx++) {
    const sc = pipeline[idx]!;
    const last = idx === pipeline.length - 1;
    // a stage after a pipe reads what came through it: nothing, when the stage before failed
    const fromPipe = idx === 0 ? null : (stdin ?? []);
    stdin = null;
    const { args: expanded, assignable } = expandArgs(work, sc.words);
    let n = 0;
    while (n < expanded.length && assignable[n]) n++;
    const assigns = expanded.slice(0, n).map((a) => ASSIGN.exec(a)!);
    let args = expanded.slice(n);

    // redirections: open them first, as bash does; a bad target means the command never runs
    const targets: { op: string; path: string; shown: string }[] = [];
    let input: string[] | null = null;
    let redirectError: string | null = null;
    for (const r of sc.redirects) {
      if (!r.target) {
        targets.push({ op: r.op, path: '', shown: '' });
        continue;
      }
      const words = expandWord(r.target, (nm) => varValue(work, nm));
      if (words.length !== 1) {
        redirectError = `bash: ${r.target.parts.map((p) => (p.kind === 'lit' ? p.text : `$${p.name}`)).join('')}: ambiguous redirect`;
        break;
      }
      const shown = words[0]!.text;
      const path = resolve(work.cwd, work.home, shown);
      if (r.op === '<') {
        const node = work.fs[path];
        if (!node) redirectError = `bash: ${shown}: No such file or directory`;
        else if (node.type === 'dir') redirectError = `bash: ${shown}: Is a directory`;
        else {
          input = node.content === undefined ? [] : node.content.replace(/\n$/, '').split('\n');
          if (node.content === '') input = [];
          if (!work.opened.includes(path)) work.opened.push(path);
          if (!work.touched.includes(path)) work.touched.push(path);
        }
      } else {
        const bad = writable(work, path, shown);
        if (bad) redirectError = bad;
        else {
          targets.push({ op: r.op, path, shown });
          // ">" truncates at once, even when the command then fails
          if ((r.op === '>' || r.op === '&>' || r.op === '2>') && path !== '/dev/null') writeText(work, path, shown, '', false);
          if (path !== '/dev/null' && !work.touched.includes(path)) work.touched.push(path);
        }
      }
      if (redirectError) break;
    }
    if (redirectError) {
      out.push(redirectError);
      exit = 1;
      failed = true;
      continue;
    }

    if (args.length === 0) {
      // NAME=value on its own sets a shell variable
      for (const m of assigns) setVar(work, m[1]!, m[2]!);
      exit = 0;
      continue;
    }

    let root = work.user === 'root';
    if (args[0] === 'sudo') {
      const sp = sudoSplit(args);
      if (sp.bad) {
        out.push(`sudo: invalid option -- '${sp.bad.replace(/^-+/, '')}'`, 'usage: sudo [-u user] command');
        exit = 1;
        failed = true;
        continue;
      }
      if (sp.opts.includes('-k') || sp.opts.includes('-K')) {
        // forget the password; with a command, sudo asked for it again above (resume.authed)
        if (!resume.authed) work.sudoOk = false;
        if (sp.rest.length === 0) {
          exit = 0;
          continue;
        }
      }
      const user = sp.opts.includes('-u') ? sp.opts[sp.opts.indexOf('-u') + 1]!.replace(/^#0$/, 'root') : 'root';
      if (user !== 'root' && user !== work.user) {
        out.push(`sudo: unknown user ${user}`, 'sudo: error initializing audit plugin sudoers_audit');
        exit = 1;
        failed = true;
        continue;
      }
      const shell = sp.opts.includes('-i') || sp.opts.includes('-s');
      if (sp.rest.length === 0 && !shell && !sp.opts.includes('-l') && !sp.opts.includes('-v')) {
        out.push('usage: sudo -h | -K | -k | -V', 'usage: sudo -v [-ABkNnS] [-g group] [-h host] [-p prompt] [-u user]', 'usage: sudo -l [-ABkNnS] [-g group] [-h host] [-p prompt] [-U user] [-u user] [command [arg ...]]', 'usage: sudo [-ABbEHkNnPS] [-r role] [-t type] [-C num] [-D directory] [-g group] [-h host] [-p prompt] [-R directory] [-T timeout] [-u user] [VAR=value] [-i | -s] [command [arg ...]]');
        exit = 1;
        failed = true;
        continue;
      }
      if (password !== undefined && !work.sudoOk && !resume.authed && work.user !== 'root' && sp.opts.includes('-n')) {
        out.push('sudo: a password is required');
        exit = 1;
        failed = true;
        continue;
      }
      if (resume.authed) work.sudoOk = true;
      if (sp.opts.includes('-l')) {
        out.push(`Matching Defaults entries for ${work.user} on ${work.host}:`, '    env_reset, mail_badpass, secure_path=/usr/local/sbin\\:/usr/local/bin\\:/usr/sbin\\:/usr/bin\\:/sbin\\:/bin', '', `User ${work.user} may run the following commands on ${work.host}:`, '    (ALL : ALL) ALL');
        exit = 0;
        continue;
      }
      if (sp.opts.includes('-v') && sp.rest.length === 0) {
        exit = 0;
        continue;
      }
      // sudo -u <yourself> runs as you
      root = user === 'root';
      args = sp.rest;
      if (args.length === 0 || (args.length === 1 && ROOT_SHELLS.has(args[0]!))) {
        enterRootShell(work, sp.opts.includes('-i'));
        exit = 0;
        continue;
      }
    }
    if (args[0] === 'su') {
      const login = args.includes('-') || args.includes('-l') || args.includes('--login');
      const target = args.slice(1).find((a) => !a.startsWith('-')) ?? 'root';
      if (target === 'root' && root) {
        enterRootShell(work, login);
        exit = 0;
        continue;
      }
      if (target === work.user) {
        exit = 0;
        continue;
      }
      return { out, exit, failed, ...(ui ? { ui } : {}), outage: false, ask: { kind: 'su', prompt: 'Password: ' } };
    }
    if (args[0] === 'ssh') {
      // ssh to another of the scenario's machines (src/sim/ssh.ts): its password first
      const p = parseSsh(work, args.slice(1), session.spec);
      if (!p.ok) {
        append(out, p.key ? [t(p.key, p.params)] : p.out);
        exit = p.exit;
        failed = true;
        continue;
      }
      if (!work.ran.includes('ssh')) work.ran.push('ssh');
      return { out, exit, failed, ...(ui ? { ui } : {}), outage: false, ask: { kind: 'ssh', prompt: `${p.user}@${p.host}'s password: `, ssh: { user: p.user, host: p.host } } };
    }
    const name = args[0]!;
    if ((name === 'exit' || name === 'logout') && work.ssh.length > 0 && work.shells.length === 0 && !work.rootShell) {
      // back to the machine the player came from (src/sim/ssh.ts)
      const host = sshLogout(work);
      out.push('logout', `Connection to ${host} closed.`);
      exit = 0;
      continue;
    }
    if ((name === 'exit' || name === 'logout') && work.shells.length > 0 && !work.rootShell) {
      // back to the shell this one was started from, with its aliases, functions and variables
      const back = work.shells.pop()!;
      if (work.shell === 'bash') out.push('exit');
      work.shell = back.shell;
      work.aliases = back.aliases;
      work.functions = back.functions;
      work.vars = back.vars;
      work.exported = back.exported;
      exit = 0;
      continue;
    }
    if ((name === 'exit' || name === 'logout') && work.rootShell) {
      const back = work.rootShell;
      work.user = back.user;
      work.home = back.home;
      work.oldpwd = work.cwd;
      work.cwd = back.cwd;
      work.rootShell = null;
      out.push('logout');
      exit = 0;
      continue;
    }

    const ctx = { ...makeCtx(session, work), root, interactive, confirmed: resume.confirmed === true };
    const fn = own(work.functions, name);
    let r: CmdResult;
    if (fn !== undefined) {
      // a shell function: its body runs here, with $1, $2 ... set (src/sim/shell/rc.ts)
      const e = callFunction(session, work, name, args.slice(1));
      r = { out: e.out, exit: e.exit, ...(e.failed && e.exit !== 0 ? { fail: true } : { fail: false }), ...(e.ui ? { ui: e.ui } : {}), ...(e.outage ? { outage: true as const } : {}) };
    } else {
      // the tool gcx replaced answers under the name the scenario gives it (observability.cli.legacy)
      const legacy = session.spec.observability?.cli?.legacy;
      const isLegacy = legacy !== undefined && name === legacy && work.obs?.has.cli === true && !own(COMMANDS, name);
      const cmd = isLegacy ? legacyCli(name) : own(COMMANDS, name);
      if (cmd) touch(work, name, args.slice(1));
      if (!cmd || (!isLegacy && !commandAvailable(session.catalog, work, name))) {
        const lines = cmd || session.catalog.packages[name] === undefined ? notFoundLines(session.catalog, work, name, root) : null;
        if (lines) {
          append(out, lines);
          const hint = alpineHint(session.catalog, work, name);
          if (hint) out.push(t(work.pkg.distro === 'rhel' ? 'sh.rhel_hint' : 'sh.alpine_hint', { cmd: hint }));
        } else out.push(t('sh.not_found', { cmd: name }));
        // the gaps players hit (src/sim/unknown.ts collects them in the page); a command this
        // machine lacks but others have (nginx, vim before apt install) is not a gap
        if (!cmd && !work.unknown.includes(name) && work.unknown.length < 100) work.unknown.push(name);
        exit = 127;
        failed = true;
        continue;
      }
      const record = (x: string) => {
        if (!work.ran.includes(x)) work.ran.push(x);
      };
      // `terraform` is `tofu` here, so ran("tofu plan") counts either (src/sim/shell/tofu.ts)
      const as = name === 'terraform' ? 'tofu' : isLegacy ? 'gcx' : name;
      record(name);
      if (as !== name) record(as);
      const sub = subcommandOf(as, args.slice(1));
      if (sub) {
        record(`${as} ${sub}`);
        // the refresh-only mode is the point of a drift check: ran("tofu plan -refresh-only")
        if (as === 'tofu' && args.slice(1).some((a) => a === '-refresh-only' || a === '--refresh-only' || a === '-refresh-only=true')) record(`${as} ${sub} -refresh-only`);
      }

      // NAME=value before a command: for that command only
      const saved = assigns.map((m) => [m[1]!, own(work.vars, m[1]!), work.exported.includes(m[1]!)] as const);
      for (const m of assigns) {
        setVar(work, m[1]!, m[2]!);
        if (!work.exported.includes(m[1]!)) work.exported.push(m[1]!);
      }
      r = cmd(ctx, args.slice(1), input ?? fromPipe);
      for (const [k, v, wasExported] of saved) {
        if (v === undefined) delete work.vars[k];
        else setVar(work, k, v);
        if (!wasExported) work.exported = work.exported.filter((x) => x !== k);
      }
      // source, ., zsh, bash: the session reads the file into this shell
      if (r.source && !r.outage) {
        const sr = sourceInto(session, work, r.source);
        r = { ...r, out: [...r.out, ...sr.out], exit: sr.exit, fail: false, ...(sr.outage ? { outage: true as const } : {}) };
      }
    }
    if (r.outage) {
      append(out, r.out);
      return { out, exit: r.exit, failed: true, outage: true };
    }
    if (r.ui) ui = { ...ui, ...r.ui };
    if (r.ask) {
      append(out, r.out);
      return { out, exit: 0, failed, ...(ui ? { ui } : {}), outage: false, ask: { kind: 'confirm', prompt: r.ask, ...(r.askNo ? { no: true as const } : {}), ...(r.abort ? { abort: r.abort } : {}), ...(r.askExact !== undefined ? { exact: r.askExact } : {}) } };
    }
    exit = r.exit;
    const isErr = r.fail ?? r.exit !== 0;
    failed ||= isErr;

    // A failed command's lines are its stderr. Each stream goes where its redirections, read left
    // to right as bash does, point it: the screen, the pipe, or a file ("2>&1 > f" leaves the
    // errors on the screen; "> f 2>&1" puts both in f).
    type Dest = 'screen' | 'pipe' | number;
    let fd1: Dest = last ? 'screen' : 'pipe';
    let fd2: Dest = 'screen';
    targets.forEach((x, i) => {
      if (x.op === '2>&1') fd2 = fd1;
      else if (x.op === '>&2') fd1 = fd2;
      else if (x.op === '>' || x.op === '>>') fd1 = i;
      else if (x.op === '2>' || x.op === '2>>') fd2 = i;
      else if (x.op === '&>') fd1 = fd2 = i;
    });
    const stdout = isErr ? [] : r.out;
    const stderr = isErr ? r.out : [];
    const piped: string[] = [];
    const files = new Map<number, string[]>();
    const route = (lines: readonly string[], d: Dest) => {
      if (d === 'screen') append(out, lines);
      else if (d === 'pipe') append(piped, lines);
      else {
        const f = files.get(d) ?? [];
        append(f, lines);
        files.set(d, f);
      }
    };
    route(stdout, fd1);
    route(stderr, fd2);
    for (const [i, lines] of files) {
      const x = targets[i]!;
      // every target was opened (and truncated for > and 2>) before the command ran: append now
      const e = writeText(work, x.path, x.shown, asText(lines), true);
      if (e) {
        out.push(e);
        exit = 1;
        failed = true;
      }
    }
    if (!last) stdin = capped(piped);
  }
  return { out, exit, failed, ...(ui ? { ui } : {}), outage: false };
}

/** One line of shell text (an rc file's, a function's body), aliases expanded, run in this shell. */
function runText(session: Session, work: SimState, text: string): Exec {
  if (++session.steps > MAX_STEPS) {
    return { out: session.steps === MAX_STEPS + 1 ? [session.t('sh.too_many_steps', { n: MAX_STEPS })] : [], exit: 1, failed: true, outage: false };
  }
  const parsed = parseLine(expandAliases(stripControl(text), work.aliases));
  if (!parsed.ok) {
    const msg = parsed.error === 'syntax' ? `bash: syntax error near unexpected token \`${parsed.near}'` : parsed.error === 'unsupported' ? session.t('sh.unsupported', { op: parsed.op }) : session.t(`sh.${parsed.error}`);
    return { out: [msg], exit: 2, failed: true, outage: false };
  }
  const r = execute(session, work, parsed.steps, 0, {});
  // a question inside a file or a function (sudo's password, dnf's [y/N]) is not asked: no
  return r.pending ? { ...r, pending: undefined, exit: 1, failed: true } : r;
}

/**
 * Read a file into this shell (source, ., and the rc file a shell reads when it starts): its
 * functions are defined, its other lines run as typed ones would, and blocks this terminal does not
 * run (if, for, while, case) are skipped with a line that says so. `shell`: a new shell starts over
 * this one first (zsh typed in bash), and exit goes back. Nesting is bounded, so a file that sources
 * itself ends.
 */
export function sourceInto(session: Session, work: SimState, src: { path: string; shell?: ShellName }): { out: string[]; exit: number; outage: boolean } {
  const out: string[] = [];
  if (src.shell) {
    if (work.shells.length >= 8) return { out: [`${src.shell}: too many shells inside each other (8)`], exit: 1, outage: false };
    work.shells.push({ shell: work.shell, aliases: { ...work.aliases }, functions: { ...work.functions }, vars: { ...work.vars }, exported: [...work.exported] });
    work.shell = src.shell;
  }
  const n = work.fs[src.path];
  if (n?.type !== 'file' || n.content === undefined) return { out, exit: 0, outage: false };
  if (session.depth >= 8) return { out: [`bash: ${src.path}: sourced too deeply (does it source itself?)`], exit: 1, outage: false };
  const shown = src.path.startsWith(work.home + '/') ? '~' + src.path.slice(work.home.length) : src.path;
  let exit = 0;
  session.depth++;
  try {
    for (const l of rcLines(n.content)) {
      if (out.length >= 200) break;
      if (l.kind === 'skip') {
        out.push(session.t('sh.rc_skipped', { file: shown, line: l.n, what: l.what }));
        continue;
      }
      if (l.kind === 'function') {
        const e = defineFunction(work, l.name, l.body);
        if (e) out.push(e);
        continue;
      }
      // as the terminal opens, the rc file only configures the shell: a line that would change the
      // machine (a file written, a package installed, a function run) waits for the player
      if (session.starting && !quietLine(l.text, work)) {
        out.push(session.t('sh.rc_not_at_start', { file: shown, line: l.n }));
        continue;
      }
      const r = runText(session, work, l.text);
      append(out, r.out);
      exit = r.exit;
      work.lastExit = r.exit;
      if (r.outage) return { out, exit, outage: true };
    }
  } finally {
    session.depth--;
  }
  return { out, exit, outage: false };
}

/** At most this many commands run inside files and functions per line the player types. */
export const MAX_STEPS = 2000;

/** What an rc file may run as the terminal opens: commands that only configure the shell. */
const QUIET_AT_START = new Set(['alias', 'unalias', 'export', 'unset', 'source', '.', 'set', 'shopt', 'setopt', 'unsetopt', 'autoload', 'bindkey', 'zstyle', 'compinit', 'test', '[', 'echo', 'true', 'false', 'umask']);

/** A line of only those commands (or NAME=value), without redirections. */
function quietLine(text: string, work: SimState): boolean {
  const parsed = parseLine(expandAliases(stripControl(text), work.aliases));
  if (!parsed.ok) return true;
  return parsed.steps.every((st) =>
    st.pipeline.every((sc) => {
      if (sc.redirects.length > 0) return false;
      const words = sc.words.map((w) => literal(w));
      const first = words.find((w) => w === null || !/^[A-Za-z_][A-Za-z0-9_]*=/.test(w));
      return first === undefined || (first !== null && QUIET_AT_START.has(first) && !has(work.functions, first));
    }),
  );
}

/** Call a shell function: its body runs with $1, $2 ... set to the arguments, at most 16 deep. */
function callFunction(session: Session, work: SimState, name: string, args: string[]): Exec {
  if (session.depth >= 16) return { out: [`bash: ${name}: maximum function nesting level exceeded (16)`], exit: 1, failed: true, outage: false };
  const saved = work.argv;
  work.argv = args.slice(0, 20);
  session.depth++;
  try {
    return runText(session, work, own(work.functions, name) ?? '');
  } finally {
    session.depth--;
    work.argv = saved;
  }
}

/** The editor's Save. The path comes from the editor ui returned by `edit` (or kubectl edit). */
export function saveFile(session: Session, path: string, content: string): RunResult {
  const work = structuredClone(session.state);
  const p = normalize(path);
  writeFile(work.fs, p, stripControl(content.replace(/\r\n?/g, '\n')), undefined, machineNow(work.clock, work.counters.commands));
  const out: string[] = [];
  let exit = 0;
  let ui: Ui | undefined;
  const edit = work.kubeEdit;
  if (edit && edit.path === p) {
    // kubectl edit: saving the temporary file applies it to the object it came from
    const ctx = makeCtx(session, work);
    const r = applyManifest(ctx, p, p, edit.key.split('/')[1] ?? 'default', edit.key);
    if (r.bad) {
      // like kubectl, the editor opens again on the same text, so nothing typed is lost
      out.push(r.line, session.t('sh.kubectl_edit_again'));
      exit = 1;
      const n = work.fs[p];
      ui = { editor: { path: p, content: n?.type === 'file' ? (n.content ?? '') : '' } };
    } else {
      out.push(r.line.replace(/ (configured|unchanged|created)$/, (_m, how: string) => (how === 'unchanged' ? ' skipped: no changes' : ' edited')));
      // an edited Deployment rolls out new pods, as apply does
      if (r.rollout) rollout(ctx, r.rollout);
      work.kubeEdit = null;
      delete work.fs[p];
    }
  } else {
    if (!work.ran.includes('edit')) work.ran.push('edit');
    if (!work.touched.includes(p)) work.touched.push(p);
    if (!work.opened.includes(p)) work.opened.push(p);
  }
  return settle(session, work, out, exit, ui, []);
}

/** The editor closed without saving: a kubectl edit is cancelled ("Edit cancelled, no changes made."). */
export function cancelEdit(session: Session, path: string): string[] {
  const edit = session.state.kubeEdit;
  if (!edit || edit.path !== normalize(path)) return [];
  const work = structuredClone(session.state);
  delete work.fs[edit.path];
  work.kubeEdit = null;
  session.state = work;
  return ['Edit cancelled, no changes made.'];
}
