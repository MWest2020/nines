// `tofu`: OpenTofu, the open-source fork of Terraform under the Linux Foundation (DESIGN.md, Cloud
// branch, The IaC tool). Mark, 3 Dec 2026: the real tool, not a look-alike. `terraform` is the same
// command here (one tool; the output says OpenTofu either way) and says so once per session.
//
//   tofu init                     install the provider, set up the backend (needed once per checkout)
//   tofu plan [-refresh-only] [-destroy] [-refresh=false] [-target=ADDR] [-var 'k=v'] [-out=FILE]
//   tofu apply [-auto-approve] [-refresh-only] [-target=ADDR] [-var 'k=v'] [PLANFILE]
//   tofu destroy [-auto-approve]  tofu refresh
//   tofu import ADDR ID           tofu state list | show ADDR | rm ADDR... | mv SRC DST
//   tofu validate | fmt [-check] [-list=false] | output [-raw] [NAME] | show | version
//
// The configuration is HCL in *.tf files (src/sim/tofu/hcl.ts, config.ts); the provider is our own
// nines/nines against the simulated cloud (src/sim/tofu/schema.ts); plans and applies follow
// OpenTofu's model (src/sim/tofu/engine.ts) and print what OpenTofu prints (src/sim/tofu/render.ts).
// The tool's output stays English, as every simulated tool's does; the game's own notes (the
// alias, what Nines does not simulate) are translated.

import { own } from '../../rules/own';
import type { CloudState } from '../cloud';
import { dirname, isUnder, join, normalize } from '../path';
import { ensureDir, type SimState, writeFile } from '../state';
import { loadConfig, type SimDiag, type TfConfig } from '../tofu/config';
import { applyPlan, makePlan, objOf, type Plan, type PlanMode, type TofuState } from '../tofu/engine';
import { formatHcl } from '../tofu/fmt';
import { diagLines, parseHcl, suggest } from '../tofu/hcl';
import { applyable, friendlyType, jsonType, planLines, RULE, stateLines, stateValue, valueLines } from '../tofu/render';
import { PROVIDER, PROVIDER_SOURCE, PROVIDER_VERSION, TOFU_VERSION, TYPES } from '../tofu/schema';
import { listDir } from '../vfs';
import { abs, type CmdResult, type Command, type Ctx, timeOf } from './util';

const LOCK_FILE = '.terraform.lock.hcl';
const PROVIDER_BIN = `.terraform/providers/${PROVIDER_SOURCE}/${PROVIDER_VERSION}/linux_amd64/terraform-provider-nines_v${PROVIDER_VERSION}`;

export const lockText = (constraint: string | null): string => `# This file is maintained automatically by "tofu init".
# Manual edits may be lost in future updates.

provider "${PROVIDER_SOURCE}" {
  version     = "${PROVIDER_VERSION}"
${constraint ? `  constraints = "${constraint}"\n` : ''}  hashes = [
    "h1:Tm8gcmVhbCBwcm92aWRlcjogTmluZXMgZml4dHVyZSAyMDI2IQ==",
  ]
}
`;

const COMMANDS: [string, string][] = [
  ['init', 'Prepare your working directory for other commands'],
  ['validate', 'Check whether the configuration is valid'],
  ['plan', 'Show changes required by the current configuration'],
  ['apply', 'Create or update infrastructure'],
  ['destroy', 'Destroy previously-created infrastructure'],
];
const OTHER: [string, string][] = [
  ['fmt', 'Reformat your configuration in the standard style'],
  ['import', 'Associate existing infrastructure with a OpenTofu resource'],
  ['output', 'Show output values from your root module'],
  ['refresh', 'Update the state to match remote systems'],
  ['show', 'Show the current state or a saved plan'],
  ['state', 'Advanced state management'],
  ['version', 'Show the current OpenTofu version'],
];

/** Wrap at a width, as Go's wordwrap does (spaces only). */
function wrap(text: string, width: number): string[] {
  const out: string[] = [];
  let line = '';
  for (const w of text.split(' ')) {
    if (line && line.length + 1 + w.length > width) {
      out.push(line);
      line = w;
    } else line = line ? `${line} ${w}` : w;
  }
  if (line) out.push(line);
  return out;
}

/** A table as OpenTofu 1.13 prints one: names padded to the longest plus four, text wrapped at 80. */
function table(rows: [string, string][]): string[] {
  const space = Math.max(...rows.map(([n]) => n.length)) + 4;
  return rows.flatMap(([n, d]) => wrap(d, 80 - space).map((l, i) => (i === 0 ? `  ${n}`.padEnd(space) : ' '.repeat(space)) + l));
}

/** `tofu -help` (a subset of the real command list: every one listed is real and works here). */
const usageLines = (): string[] => [
  'Usage: tofu [global options] <subcommand> [args]',
  '',
  ...wrap('The available commands for execution are listed below. The primary workflow commands are given first, followed by less common or more advanced commands.', 78).map((l) => `  ${l}`),
  '',
  'Main commands:',
  ...table(COMMANDS),
  '',
  'All other commands:',
  ...table(OTHER),
  '',
  'Global options (use these before the subcommand, if any)',
  ...table([
    ['-chdir=DIR', 'Switch to a different working directory before executing the given subcommand.'],
    ['-help', 'Show this help output, or the help for a specified subcommand.'],
    ['-version', 'An alias for the "version" subcommand.'],
  ]),
];

/** A command's usage, shortened: its usage line and what it does (real OpenTofu lists every option too). */
const cmdUsage = (sub: string): string[] => ['', `Usage: tofu [global options] ${sub} [options]`, '', `  ${[...COMMANDS, ...OTHER, ...STATE_CMDS.map(([c, d]) => [`state ${c}`, d] as [string, string])].find(([c]) => c === sub)?.[1] ?? ''}`];

/** An error in the command line: OpenTofu 1.13 prints the diagnostic, then the command's usage. */
const argErr = (sub: string, summary: string, detail: string): CmdResult => ({ out: [...diagLines({ severity: 'error', summary, detail }, {}), ...cmdUsage(sub)], exit: 1 });

const STATE_CMDS: [string, string][] = [
  ['list', 'List resources in the state'],
  ['mv', 'Move an item in the state'],
  ['rm', 'Remove instances from the state'],
  ['show', 'Show a resource in the state'],
];

const okLines = (out: string[]): CmdResult => ({ out, exit: 0 });
const errLines = (out: string[], exit = 1): CmdResult => ({ out, exit });

// ------------------------------------------------------------------ arguments

interface Args {
  flags: Record<string, string | true>;
  multi: Record<string, string[]>;
  rest: string[];
}

/** Go's flag package, as OpenTofu uses it: -name, --name, -name=value, -name value. */
function parseArgs(sub: string, args: string[], spec: { bool?: string[]; value?: string[]; multi?: string[] }): Args | CmdResult {
  const out: Args = { flags: {}, multi: {}, rest: [] };
  for (let i = 0; i < args.length; i++) {
    const a = args[i]!;
    if (a === '--') {
      out.rest.push(...args.slice(i + 1));
      break;
    }
    if (!a.startsWith('-') || a === '-') {
      out.rest.push(...args.slice(i));
      break;
    }
    const body = a.replace(/^--?/, '');
    const eq = body.indexOf('=');
    const name = eq >= 0 ? body.slice(0, eq) : body;
    const inline = eq >= 0 ? body.slice(eq + 1) : undefined;
    if (spec.bool?.includes(name)) {
      out.flags[name] = inline === undefined ? true : inline;
      continue;
    }
    if (spec.value?.includes(name) || spec.multi?.includes(name)) {
      const v = inline ?? args[++i];
      if (v === undefined) return argErr(sub, 'Failed to parse command-line options', `flag needs an argument: -${name}`);
      if (spec.multi?.includes(name)) (out.multi[name] ??= []).push(v);
      else out.flags[name] = v;
      continue;
    }
    if (name === 'help' || name === 'h') return okLines(cmdUsage(sub).slice(1));
    return argErr(sub, 'Failed to parse command-line options', `flag provided but not defined: -${name}`);
  }
  return out;
}

const isOff = (v: string | true | undefined): boolean => v === 'false' || v === '0';
const isOn = (v: string | true | undefined): boolean => v !== undefined && !isOff(v);

// ------------------------------------------------------------------ the working directory

interface Work {
  dir: string;
  files: Record<string, string>;
}

function tfFiles(s: SimState, dir: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const n of listDir(s, dir).filter((x) => x.endsWith('.tf')).sort()) {
    const node = s.fs[join(dir, n)];
    if (node?.type === 'file') Object.defineProperty(out, n, { value: node.content ?? '', enumerable: true, writable: true, configurable: true });
  }
  return out;
}

/** `tofu init` ran here: the backend's settings and the provider are in .terraform/. */
const backendReady = (s: SimState, dir: string): boolean => s.fs[join(dir, '.terraform/terraform.tfstate')]?.type === 'file';
const providerReady = (s: SimState, dir: string): boolean => s.fs[join(dir, PROVIDER_BIN)]?.type === 'file';
const lockHasProvider = (s: SimState, dir: string): boolean => {
  const n = s.fs[join(dir, LOCK_FILE)];
  return n?.type === 'file' && (n.content ?? '').includes(PROVIDER_SOURCE);
};

/** The game's notes, translated: what Nines does not simulate, or where the configuration is. */
function simNote(ctx: Ctx, d: SimDiag): string {
  const where = d.file ? `${d.file} line ${d.line ?? 1}: ` : '';
  return where + ctx.t('sh.tofu_sim', { what: ctx.t(`sh.tofu_sim.${d.sim}`), name: d.detail });
}

function diagOut(ctx: Ctx, diags: SimDiag[], sources: Record<string, string>): string[] {
  return diags.flatMap((d) => (d.sim ? [simNote(ctx, d)] : diagLines(d, sources)));
}

/**
 * The directory, its files, the state and the cloud, or why tofu cannot work here. What a command
 * needs from `tofu init`: an operation (plan, apply, import) the backend and the provider; validate
 * only the provider; state, output and show only the backend (none without a backend block).
 */
function prepare(ctx: Ctx, sub: string, need: 'all' | 'provider' | 'backend' = 'all'): { w: Work; t: TofuState; c: CloudState; cfg: TfConfig } | CmdResult {
  const t = ctx.s.tofu!;
  const c = ctx.s.cloud!;
  const dir = ctx.s.cwd;
  const files = tfFiles(ctx.s, dir);
  if (Object.keys(files).length === 0) {
    const detail =
      sub === 'apply'
        ? "Apply requires configuration to be present. Applying without a configuration would mark everything for destruction, which is normally not what is desired. If you would like to destroy everything, run 'tofu destroy' instead."
        : sub === 'plan'
          ? 'Plan requires configuration to be present. Planning without a configuration would mark everything for destruction, which is normally not what is desired. If you would like to destroy everything, run plan with the -destroy option. Otherwise, create a OpenTofu configuration file (.tf file) and try again.'
          : 'This directory contains no OpenTofu configuration files.';
    return errLines([...diagLines({ severity: 'error', summary: 'No configuration files', detail }, {}), ctx.t('sh.tofu_where', { dir: t.dir })]);
  }
  if (dir !== t.dir) return errLines([ctx.t('sh.tofu_elsewhere', { dir: t.dir })]);
  const { config, diags } = loadConfig(files);
  if (diags.length > 0) return errLines(diagOut(ctx, diags, files));
  if (config.backend && need !== 'provider' && !backendReady(ctx.s, dir)) {
    {
      return errLines(
        diagLines(
          {
            severity: 'error',
            summary: 'Backend initialization required, please run "tofu init"',
            detail: `Reason: Initial configuration of the requested backend "${config.backend.type}"\n\nThe "backend" is the interface that OpenTofu uses to store state,\nperform operations, etc. If this message is showing up, it means that the\nOpenTofu configuration you're using is using a custom configuration for\nthe OpenTofu backend.\n\nChanges to backend configurations require reinitialization. This allows\nOpenTofu to set up the new configuration, copy existing state, etc. Please run\n"tofu init" with either the "-reconfigure" or "-migrate-state" flags to\nuse the current configuration.\n\nIf the change reason above is incorrect, please verify your configuration\nhasn't changed and try again. At this point, no changes to your existing\nconfiguration or state have been made.`,
          },
          {},
        ),
      );
    }
  }
  if (need !== 'backend' && !providerReady(ctx.s, dir)) {
    if (!lockHasProvider(ctx.s, dir)) {
      return errLines(diagLines({ severity: 'error', summary: 'Inconsistent dependency lock file', detail: `The following dependency selections recorded in the lock file are inconsistent with the current configuration:\n  - provider ${PROVIDER_SOURCE}: required by this configuration but no version is selected\n\nTo make the initial dependency selections that will initialize the dependency lock file, run:\n  tofu init` }, {}));
    }
    return errLines(diagLines({ severity: 'error', summary: 'Required plugins are not installed', detail: `The installed provider plugins are not consistent with the packages selected in the dependency lock file:\n  - ${PROVIDER_SOURCE}: there is no package for ${PROVIDER_SOURCE} ${PROVIDER_VERSION} cached in .terraform/providers\n\nOpenTofu uses external plugins to integrate with a variety of different infrastructure services. To download the plugins required for this configuration, run:\n  tofu init` }, {}));
  }
  return { w: { dir, files }, t, c, cfg: config };
}

const isResult = (x: unknown): x is CmdResult => typeof x === 'object' && x !== null && 'exit' in x && 'out' in x;

function vars(a: Args, cfg: TfConfig): Record<string, string> | CmdResult {
  const out: Record<string, string> = {};
  for (const v of a.multi['var'] ?? []) {
    const eq = v.indexOf('=');
    if (eq <= 0) return errLines(diagLines({ severity: 'error', summary: 'Invalid -var option', detail: `The given -var option "${v}" is not correctly specified. Must be a variable name and value separated by an equals sign, like -var="key=value".` }, {}));
    if (!Object.hasOwn(cfg.variables, v.slice(0, eq))) return errLines(diagLines({ severity: 'error', summary: 'Value for undeclared variable', detail: `A variable named "${v.slice(0, eq)}" was assigned on the command line, but the root module does not declare a variable of that name. To use this value, add a "variable" block to the configuration.` }, {}));
    Object.defineProperty(out, v.slice(0, eq), { value: v.slice(eq + 1), enumerable: true, writable: true, configurable: true });
  }
  return out;
}

const refreshLines = (t: TofuState): string[] => Object.keys(t.resources).sort().map((addr) => `${addr}: Refreshing state... [id=${t.resources[addr]!.name}]`);

// ------------------------------------------------------------------ init

function init(ctx: Ctx, args: string[]): CmdResult {
  const a = parseArgs('init', args, { bool: ['upgrade', 'reconfigure', 'migrate-state', 'no-color', 'input', 'backend', 'get'], value: ['lockfile'] });
  if (isResult(a)) return a;
  const t = ctx.s.tofu!;
  const dir = ctx.s.cwd;
  const files = tfFiles(ctx.s, dir);
  if (Object.keys(files).length === 0) {
    return okLines(['OpenTofu initialized in an empty directory!', '', 'The directory has no OpenTofu configuration files. You may begin working', 'with OpenTofu immediately by creating OpenTofu configuration files.', ctx.t('sh.tofu_where', { dir: t.dir })]);
  }
  if (dir !== t.dir) return errLines([ctx.t('sh.tofu_elsewhere', { dir: t.dir })]);
  const { config, diags } = loadConfig(files);
  if (diags.length > 0) return errLines(diagOut(ctx, diags, files));
  const fs = ctx.s.fs;
  const out: string[] = [];
  const first = fs[join(dir, '.terraform/terraform.tfstate')] === undefined;
  out.push('', 'Initializing the backend...');
  if (config.backend && (first || isOn(a.flags['reconfigure']))) out.push('', `Successfully configured the backend "${config.backend.type}"! OpenTofu will automatically`, 'use this backend unless the backend configuration changes.');
  out.push('', 'Initializing provider plugins...');
  const lock = fs[join(dir, LOCK_FILE)];
  const hasLock = lockHasProvider(ctx.s, dir) && !isOn(a.flags['upgrade']);
  const installed = providerReady(ctx.s, dir);
  if (hasLock) out.push(`- Reusing previous version of ${PROVIDER} from the dependency lock file`);
  else if (config.providerConstraint) out.push(`- Finding ${PROVIDER} versions matching "${config.providerConstraint}"...`);
  else out.push(`- Finding latest version of ${PROVIDER}...`);
  if (installed) out.push(`- Using previously-installed ${PROVIDER} v${PROVIDER_VERSION}`);
  // the registry holds no signing key for our fictional provider, so OpenTofu says it skipped the check
  else out.push(`- Installing ${PROVIDER} v${PROVIDER_VERSION}...`, `- Installed ${PROVIDER} v${PROVIDER_VERSION}. Signature validation was skipped due to the registry not containing GPG keys for this provider`);
  if (!hasLock && !(lock?.type === 'file')) {
    out.push('', 'OpenTofu has created a lock file .terraform.lock.hcl to record the provider', 'selections it made above. Include this file in your version control repository', 'so that OpenTofu can guarantee to make the same selections by default when', 'you run "tofu init" in the future.');
  }
  // the working directory now: the backend's settings, the provider's binary, the lock file
  writeFile(fs, join(dir, '.terraform/terraform.tfstate'), `${JSON.stringify({ version: 3, serial: 1, backend: config.backend ? { type: config.backend.type } : null }, null, 2)}\n`);
  const bin = join(dir, PROVIDER_BIN);
  ensureDir(fs, dirname(bin));
  fs[bin] = { type: 'file', size: 26_841_088, mode: 0o755 };
  if (lock?.type !== 'file') writeFile(fs, join(dir, LOCK_FILE), lockText(config.providerConstraint));
  out.push('', 'OpenTofu has been successfully initialized!', '', 'You may now begin working with OpenTofu. Try running "tofu plan" to see', 'any changes that are required for your infrastructure. All OpenTofu commands', 'should now work.', '', 'If you ever set or change modules or backend configuration for OpenTofu,', 'rerun this command to reinitialize your working directory. If you forget, other', 'commands will detect it and remind you to do so if necessary.');
  return okLines(out);
}

// ------------------------------------------------------------------ plan and apply

const PLAN_FLAGS = { bool: ['refresh-only', 'destroy', 'refresh', 'input', 'lock', 'no-color', 'compact-warnings'], value: ['out', 'lock-timeout', 'parallelism'], multi: ['target', 'var'] };
const APPLY_FLAGS = { bool: ['auto-approve', 'refresh-only', 'destroy', 'refresh', 'input', 'lock', 'no-color', 'compact-warnings'], value: ['lock-timeout', 'parallelism'], multi: ['target', 'var'] };

function modeOf(a: Args, destroy: boolean): PlanMode | CmdResult {
  const ro = isOn(a.flags['refresh-only']);
  const de = destroy || isOn(a.flags['destroy']);
  if (ro && de) return errLines(diagLines({ severity: 'error', summary: 'Incompatible plan mode options', detail: 'The -destroy and -refresh-only options are mutually-exclusive.' }, {}));
  if (ro && isOff(a.flags['refresh'])) return errLines(diagLines({ severity: 'error', summary: 'Incompatible refresh options', detail: "It doesn't make sense to use -refresh-only at the same time as -refresh=false, because OpenTofu would have nothing to do." }, {}));
  return ro ? 'refresh-only' : de ? 'destroy' : 'normal';
}

function planFor(ctx: Ctx, sub: string, a: Args, mode: PlanMode): { p: Plan; pre: string[]; cfg: TfConfig; files: Record<string, string>; t: TofuState; c: CloudState } | CmdResult {
  const prep = prepare(ctx, sub);
  if (isResult(prep)) return prep;
  const v = vars(a, prep.cfg);
  if (isResult(v)) return v;
  const noRefresh = isOff(a.flags['refresh']);
  const pre = noRefresh ? [] : refreshLines(prep.t);
  const r = makePlan(prep.c, prep.t, prep.cfg, { mode, targets: a.multi['target'] ?? [], vars: v, refresh: !noRefresh });
  if ('diags' in r) return errLines([...pre, ...(pre.length ? [''] : []), ...diagOut(ctx, r.diags, prep.w.files)]);
  return { p: r.plan, pre, cfg: prep.cfg, files: prep.w.files, t: prep.t, c: prep.c };
}

function plan(ctx: Ctx, args: string[]): CmdResult {
  const a = parseArgs('plan', args, PLAN_FLAGS);
  if (isResult(a)) return a;
  if (a.rest.length > 0) return argErr('plan', 'Unexpected argument', 'Too many command line arguments. Did you mean to use -chdir?');
  const mode = modeOf(a, false);
  if (isResult(mode)) return mode;
  const r = planFor(ctx, 'plan', a, mode);
  if (isResult(r)) return r;
  const out = [...r.pre, ...planLines(r.p)];
  for (const w of r.p.warnings) out.push(...diagLines(w, {}));
  const outFile = typeof a.flags['out'] === 'string' ? a.flags['out'] : null;
  // a plan file is written even when there is nothing to do; only the note is left out
  if (outFile) {
    const p = abs(ctx, outFile);
    r.t.plans[p] = { plan: r.p, serial: r.t.serial, files: r.files };
    ensureDir(ctx.s.fs, dirname(p));
    ctx.s.fs[p] = { type: 'file', size: 4_096 + 512 * r.p.changes.length };
  }
  if (applyable(r.p)) {
    if (outFile) out.push('', RULE, '', `Saved the plan to: ${outFile}`, '', 'To perform exactly these actions, run the following command to apply:', `    tofu apply ${JSON.stringify(outFile)}`);
    else out.push('', RULE, '', 'Note: You didn\'t use the -out option to save this plan, so OpenTofu can\'t guarantee to take exactly these actions if you run "tofu apply" now.');
  }
  return okLines(out);
}

const QUERY: Record<PlanMode, [string, string, string]> = {
  normal: ['Do you want to perform these actions?', 'OpenTofu will perform the actions described above.', "Only 'yes' will be accepted to approve."],
  'refresh-only': ['Would you like to update the OpenTofu state to reflect these detected changes?', 'OpenTofu will write these changes to the state without modifying any real infrastructure.', "There is no undo. Only 'yes' will be accepted to confirm."],
  destroy: ['Do you really want to destroy all resources?', 'OpenTofu will destroy all your managed infrastructure, as shown above.', "There is no undo. Only 'yes' will be accepted to confirm."],
};

function runApply(ctx: Ctx, p: Plan, cfg: TfConfig, t: TofuState, c: CloudState, files: Record<string, string>, destroyCmd = false): CmdResult {
  const out: string[] = [];
  const r = applyPlan(c, t, cfg, p, (line) => c.audit.push(`${timeOf(ctx.s, '%Y-%m-%d %H:%M:%S')}  tofu       ${line}`));
  for (const st of r.steps) {
    if (st.op === 'create') out.push(`${st.addr}: Creating...`, `${st.addr}: Creation complete after 2s [id=${st.id}]`);
    else if (st.op === 'update') out.push(`${st.addr}: Modifying... [id=${st.id}]`, `${st.addr}: Modifications complete after 1s [id=${st.id}]`);
    else out.push(`${st.addr}: Destroying... [id=${st.id}]`, `${st.addr}: Destruction complete after 1s`);
  }
  if (r.errors.length > 0) {
    out.push(...r.errors.flatMap((d) => diagLines(d, files)));
    return errLines(out);
  }
  if (p.targets.length > 0) {
    out.push(...diagLines({ severity: 'warning', summary: 'Applied changes may be incomplete', detail: 'The plan was created with the -target or the -exclude option in effect, so some changes requested in the configuration may have been ignored and the output values may not be fully updated. Run the following command to verify that no other changes are pending:\n    tofu plan\n\t\nNote that the -target and -exclude options are not suitable for routine use, and are provided only for exceptional situations such as recovering from errors or mistakes, or when OpenTofu specifically suggests to use it as part of an error message.' }, {}));
  }
  // only `tofu destroy` says "Destroy complete!"; `tofu apply -destroy` reports like any apply
  if (destroyCmd) out.push('', `Destroy complete! Resources: ${r.destroyed} destroyed.`);
  else out.push('', `Apply complete! Resources: ${r.added} added, ${r.changed} changed, ${r.destroyed} destroyed.`);
  out.push(...outputsSection(t, cfg));
  return okLines(out);
}

function outputsSection(t: TofuState, cfg: TfConfig): string[] {
  const names = Object.keys(t.outputs).sort();
  if (names.length === 0) return [];
  return ['', 'Outputs:', '', ...names.flatMap((n) => `${n} = ${own(cfg.outputs, n)?.sensitive ? '<sensitive>' : valueLines(t.outputs[n]!, 0, own(t.outputKinds, n))}`.split('\n'))];
}

function apply(ctx: Ctx, args: string[], stdin: string[] | null, destroy: boolean): CmdResult {
  const sub = destroy ? 'destroy' : 'apply';
  const a = parseArgs(sub, args, APPLY_FLAGS);
  if (isResult(a)) return a;
  if (a.rest.length > 1) return argErr(sub, 'Unexpected argument', 'Too many command line arguments. Expected at most one positional argument.');
  if (destroy && isOn(a.flags['destroy'])) return argErr(sub, 'Invalid mode option', 'The -destroy option is not valid for "tofu destroy", because this command always runs in destroy mode.');
  if (destroy && isOn(a.flags['refresh-only'])) return argErr(sub, 'Invalid mode option', 'The -refresh-only option is not valid for "tofu destroy".');
  if (destroy && a.rest.length === 1) {
    const p = abs(ctx, a.rest[0]!);
    if (!ctx.s.fs[p]) return errLines(diagLines({ severity: 'error', summary: `Failed to load "${a.rest[0]}" as a plan file`, detail: `Error: stat ${a.rest[0]}: no such file or directory` }, {}));
    return errLines(diagLines({ severity: 'error', summary: "Destroy can't be called with a plan file", detail: "If this plan was created using plan -destroy, apply it using:\n  tofu apply \"" + a.rest[0] + "\"" }, {}));
  }
  // a saved plan: no questions, exactly what was planned (or nothing, when the state moved on)
  if (a.rest.length === 1 && !destroy) {
    const file = a.rest[0]!;
    const p = abs(ctx, file);
    const saved = own(ctx.s.tofu!.plans, p);
    if (!saved || ctx.s.fs[p]?.type !== 'file') {
      return errLines(diagLines({ severity: 'error', summary: `Failed to load "${file}" as a plan file`, detail: ctx.s.fs[p] ? `Error: the given file is not a valid plan file` : `Error: stat ${file}: no such file or directory` }, {}));
    }
    const prep = prepare(ctx, 'apply');
    if (isResult(prep)) return prep;
    if (saved.serial !== prep.t.serial) return errLines(diagLines({ severity: 'error', summary: 'Saved plan is stale', detail: 'The given plan file can no longer be applied because the state was changed by another operation after the plan was created.' }, {}));
    // exactly what was planned, with the configuration it was planned from
    const { config } = loadConfig(saved.files);
    return runApply(ctx, structuredClone(saved.plan), config, prep.t, prep.c, saved.files);
  }
  const mode = modeOf(a, destroy);
  if (isResult(mode)) return mode;
  const r = planFor(ctx, sub, a, mode);
  if (isResult(r)) return r;
  const shown = [...r.pre, ...planLines(r.p), ...r.p.warnings.flatMap((w) => diagLines(w, {}))];
  if (!applyable(r.p)) {
    // nothing to approve: the refreshed state is still written, as OpenTofu does
    const done = runApply(ctx, r.p, r.cfg, r.t, r.c, r.files, destroy);
    return { ...done, out: [...shown, ...done.out] };
  }
  const auto = isOn(a.flags['auto-approve']);
  if (!auto && !ctx.confirmed) {
    const [q, d1, d2] = QUERY[mode];
    const ask = ['', q, `  ${d1}`, `  ${d2}`, ''];
    const cancelled = mode === 'destroy' ? 'Destroy cancelled.' : 'Apply cancelled.';
    if (ctx.interactive) return { out: [...shown, ...ask], exit: 0, ask: '  Enter a value: ', askExact: 'yes', abort: cancelled };
    // piped: OpenTofu reads the answer from standard input
    const answer = (stdin ?? [])[0]?.replace(/\s+$/, '');
    if (answer !== 'yes') return errLines([...shown, ...ask, `  Enter a value: ${answer ?? ''}`, '', cancelled]);
    shown.push(...ask, '  Enter a value: yes');
  }
  const done = runApply(ctx, r.p, r.cfg, r.t, r.c, r.files, destroy);
  // after a typed "yes" the plan is already on the screen
  const before = ctx.confirmed ? [''] : auto ? shown : [...shown, ''];
  return { ...done, out: [...before, ...done.out] };
}

function refreshCmd(ctx: Ctx, args: string[]): CmdResult {
  const a = parseArgs('refresh', args, { bool: ['input', 'lock', 'no-color', 'compact-warnings'], value: ['lock-timeout', 'parallelism'], multi: ['target', 'var'] });
  if (isResult(a)) return a;
  const r = planFor(ctx, 'refresh', a, 'refresh-only');
  if (isResult(r)) return r;
  const done = runApply(ctx, r.p, r.cfg, r.t, r.c, r.files);
  // refresh prints no plan and no "Apply complete!": only what it read, and the outputs
  return { ...done, out: [...r.pre, ...done.out.filter((l) => !l.startsWith('Apply complete!'))].filter((l, i, all) => !(l === '' && (i === 0 || all[i - 1] === ''))) };
}

// ------------------------------------------------------------------ import, state, show, output

function importCmd(ctx: Ctx, args: string[]): CmdResult {
  const a = parseArgs('import', args, { bool: ['input', 'lock', 'no-color', 'allow-missing-config'], value: ['lock-timeout', 'parallelism'], multi: ['var'] });
  if (isResult(a)) return a;
  if (a.rest.length !== 2) return argErr('import', a.rest.length > 2 ? 'Unexpected argument' : 'Invalid arguments list', 'The import command expects two arguments');
  const [addr, id] = a.rest as [string, string];
  const m = /^([A-Za-z_][A-Za-z0-9_-]*)\.([A-Za-z_][A-Za-z0-9_-]*)$/.exec(addr);
  if (!m) return errLines(diagLines({ severity: 'error', summary: 'Invalid address', detail: addr.includes('.') ? 'Unexpected extra operators after address.' : 'Resource specification must include a resource type and name.' }, {}));
  const prep = prepare(ctx, 'import');
  if (isResult(prep)) return prep;
  const { t, c, cfg } = prep;
  if (!own(cfg.resources, addr)) {
    return errLines([`Error: resource address "${addr}" does not exist in the configuration.`, '', 'Before importing this resource, please create its configuration in the root module. For example:', '', `resource "${m[1]}" "${m[2]}" {`, '  # (resource arguments)', '}']);
  }
  if (own(t.resources, addr)) return errLines(diagLines({ severity: 'error', summary: 'Resource already managed by OpenTofu', detail: `OpenTofu is already managing a remote object for ${addr}. To import to this address you must first remove the existing object from the state.` }, {}));
  const type = cfg.resources[addr]!.type;
  const found = c.resources[`${TYPES[type]!.kind}/${id}`];
  const lines = [`${addr}: Importing from ID ${JSON.stringify(id)}...`, `${addr}: Import prepared!`, `  Prepared ${type} for import`];
  if (!found) return errLines([...lines, `${addr}: Refreshing state... [id=${id}]`, ...diagLines({ severity: 'error', summary: 'Cannot import non-existent remote object', detail: `While attempting to import an existing object to "${addr}", the provider detected that no object exists with the given id or identity. Only pre-existing objects can be imported; check that the id or identity is correct and that it is associated with the provider's configured region or endpoint, or use "tofu apply" to create a new remote object for this resource.` }, {})]);
  Object.defineProperty(t.resources, addr, { value: structuredClone(found), enumerable: true, writable: true, configurable: true });
  t.serial++;
  return okLines([...lines, `${addr}: Refreshing state... [id=${id}]`, '', 'Import successful!', '', 'The resources that were imported are shown above. These resources are now in', 'your OpenTofu state and will henceforth be managed by OpenTofu.']);
}

const NO_INSTANCE = (): string[] => diagLines({ severity: 'error', summary: 'No instance found for the given address', detail: 'This command requires that the address references one specific instance. To view the available instances, use "tofu state list". Please modify the address to reference a specific instance.' }, {});

function stateCmd(ctx: Ctx, args: string[]): CmdResult {
  const [verb, ...rest] = args;
  const usage = ['Usage: tofu [global options] state [options]', '', ...wrap('This command has subcommands for advanced state management. These subcommands can be used to slice and dice the OpenTofu state. This is sometimes necessary in advanced cases. For your safety, all state management commands that modify the state create a timestamped backup of the state prior to making modifications.', 78).map((l) => `  ${l}`), '', 'Subcommands:', ...table(STATE_CMDS)];
  if (verb === undefined || verb === '-help' || verb === '--help' || !STATE_CMDS.some(([c]) => c === verb)) return { out: usage, exit: 127 };
  const prep = prepare(ctx, 'state', 'backend');
  if (isResult(prep)) return prep;
  const t = prep.t;
  const matches = (a: string, pat: string) => a === pat || a.startsWith(`${pat}.`);
  switch (verb) {
    case 'list': {
      const a = parseArgs('state list', rest, { value: ['state', 'id'] });
      if (isResult(a)) return a;
      const all = Object.keys(t.resources).sort();
      const shown = a.rest.length === 0 ? all : all.filter((x) => a.rest.some((p) => matches(x, p)));
      const id = a.flags['id'];
      return okLines(typeof id === 'string' ? shown.filter((x) => t.resources[x]!.name === id) : shown);
    }
    case 'show': {
      const a = parseArgs('state show', rest, { bool: ['show-sensitive'], value: ['state'] });
      if (isResult(a)) return a;
      if (a.rest.length !== 1) return argErr('state show', a.rest.length > 1 ? 'Unexpected argument' : 'Invalid arguments list', `${a.rest.length > 1 ? 'Too many' : 'Not enough'} command line arguments. Expected exactly one positional argument.`);
      const r = own(t.resources, a.rest[0]!);
      if (!r) return errLines(NO_INSTANCE());
      return okLines(stateLines(a.rest[0]!, objOf(r)));
    }
    case 'rm': {
      const a = parseArgs('state rm', rest, { bool: ['dry-run', 'backup'], value: ['state', 'lock-timeout'] });
      if (isResult(a)) return a;
      if (a.rest.length === 0) return argErr('state rm', 'Invalid number of arguments', 'At least one address is required');
      const hit = Object.keys(t.resources).sort().filter((x) => a.rest.some((p) => matches(x, p)));
      if (hit.length === 0) return errLines(diagLines({ severity: 'error', summary: 'Invalid target address', detail: 'No matching objects found. To view the available instances, use "tofu state list". Please modify the address to reference a specific instance.' }, {}));
      const dry = isOn(a.flags['dry-run']);
      if (dry) return okLines(hit.map((x) => `Would remove ${x}`));
      for (const x of hit) delete t.resources[x];
      t.serial++;
      return okLines([...hit.map((x) => `Removed ${x}`), `Successfully removed ${hit.length} resource instance(s).`]);
    }
    case 'mv': {
      const a = parseArgs('state mv', rest, { bool: ['dry-run', 'backup'], value: ['state', 'lock-timeout'] });
      if (isResult(a)) return a;
      if (a.rest.length !== 2) return argErr('state mv', a.rest.length > 2 ? 'Unexpected argument' : 'Invalid arguments list', `${a.rest.length > 2 ? 'Too many' : 'Not enough'} command line arguments. Expected exactly two positional arguments.`);
      const [from, to] = a.rest as [string, string];
      const r = own(t.resources, from);
      if (!r) return errLines(diagLines({ severity: 'error', summary: 'Invalid source address', detail: `Cannot move ${from}: does not match anything in the current state.` }, {}));
      if (own(t.resources, to)) return errLines(diagLines({ severity: 'error', summary: 'Invalid target address', detail: `Cannot move to ${to}: there is already a resource at that address in the current state.` }, {}));
      if (!/^[A-Za-z_][A-Za-z0-9_-]*\.[A-Za-z_][A-Za-z0-9_-]*$/.test(to)) return errLines(diagLines({ severity: 'error', summary: `Error parsing instance address "${to}"`, detail: 'This command requires that the address references one specific instance. To view the available instances, use "tofu state list". Please modify the address to reference a specific instance.' }, {}));
      if (to.slice(0, to.indexOf('.')) !== from.slice(0, from.indexOf('.'))) return errLines(diagLines({ severity: 'error', summary: 'Invalid state move request', detail: `Cannot move ${from} to ${to}: resource types don't match.` }, {}));
      if (isOn(a.flags['dry-run'])) return okLines([`Would move ${JSON.stringify(from)} to ${JSON.stringify(to)}`]);
      Object.defineProperty(t.resources, to, { value: r, enumerable: true, writable: true, configurable: true });
      delete t.resources[from];
      t.serial++;
      return okLines([`Move ${JSON.stringify(from)} to ${JSON.stringify(to)}`, 'Successfully moved 1 object(s).']);
    }
    default:
      return { out: usage, exit: 127 };
  }
}

function show(ctx: Ctx, args: string[]): CmdResult {
  const a = parseArgs('show', args, { bool: ['no-color', 'show-sensitive', 'json'] });
  if (isResult(a)) return a;
  if (isOn(a.flags['json'])) return okLines([simNote(ctx, { severity: 'error', summary: '', detail: '-json', sim: 'json' })]);
  if (a.rest.length > 0) {
    const p = abs(ctx, a.rest[0]!);
    const saved = own(ctx.s.tofu!.plans, p);
    if (!saved || ctx.s.fs[p]?.type !== 'file') return errLines(diagLines({ severity: 'error', summary: 'Failed to read the given file as a state or plan file', detail: `State read error: Error loading statefile: open ${a.rest[0]}: no such file or directory\n\nPlan read error: open ${a.rest[0]}: no such file or directory` }, {}));
    return okLines(planLines(saved.plan));
  }
  const prep = prepare(ctx, 'show', 'backend');
  if (isResult(prep)) return prep;
  const t = prep.t;
  const addrs = Object.keys(t.resources).sort();
  if (addrs.length === 0 && Object.keys(t.outputs).length === 0) return okLines(['No state.']);
  const out = addrs.flatMap((x, i) => [...(i > 0 ? [''] : []), ...stateLines(x, objOf(t.resources[x]!))]);
  if (Object.keys(t.outputs).length > 0) out.push('', '', 'Outputs:', '', ...Object.keys(t.outputs).sort().flatMap((n) => `${n} = ${stateValue(t.outputs[n]!)}`.split('\n')));
  return okLines(out);
}

function output(ctx: Ctx, args: string[]): CmdResult {
  const a = parseArgs('output', args, { bool: ['raw', 'json', 'no-color', 'show-sensitive'], value: ['state'] });
  if (isResult(a)) return a;
  if (a.rest.length > 1) return errLines([...diagLines({ severity: 'error', summary: 'Unexpected argument', detail: 'The output command expects exactly one argument with the name of an output variable or no arguments to show all outputs.' }, {})]);
  const prep = prepare(ctx, 'output', 'backend');
  if (isResult(prep)) return prep;
  const outs = prep.t.outputs;
  const kinds = prep.t.outputKinds;
  if (Object.keys(outs).length === 0) return okLines(diagLines({ severity: 'warning', summary: 'No outputs found', detail: 'The state file either has no outputs defined, or all the defined outputs are empty. Please define an output in your configuration with the `output` keyword and run `tofu refresh` for it to become available. If you are using interpolation, please verify the interpolated value is not empty. You can use the `tofu console` command to assist.' }, {}));
  const name = a.rest[0];
  if (name === undefined && isOn(a.flags['raw'])) return errLines(diagLines({ severity: 'error', summary: 'Raw output format is only supported for single outputs', detail: '' }, {}));
  if (name !== undefined) {
    if (!Object.hasOwn(outs, name)) return errLines(diagLines({ severity: 'error', summary: `Output "${name}" not found`, detail: 'The output variable requested could not be found in the state file. If you recently added this to your configuration, be sure to run `tofu apply`, since the state won\'t be updated with new output variables until that command is run.' }, {}));
    const v = outs[name]!;
    if (isOn(a.flags['raw'])) {
      if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') return okLines([String(v)]);
      return errLines(diagLines({ severity: 'error', summary: 'Unsupported value for raw output', detail: `The -raw option only supports strings, numbers, and boolean values, but output value "${name}" is ${friendlyType(v, own(kinds, name))}.\n\nUse the -json option for machine-readable representations of output values that have complex types.` }, {}));
    }
    if (isOn(a.flags['json'])) return okLines([JSON.stringify(v)]);
    return okLines(valueLines(v, 0, own(kinds, name)).split('\n'));
  }
  if (isOn(a.flags['json'])) return okLines(JSON.stringify(Object.fromEntries(Object.keys(outs).sort().map((n) => [n, { sensitive: own(prep.cfg.outputs, n)?.sensitive ?? false, type: jsonType(outs[n]!, own(kinds, n)), value: outs[n] }])), null, 2).split('\n'));
  return okLines(Object.keys(outs).sort().flatMap((n) => `${n} = ${own(prep.cfg.outputs, n)?.sensitive ? '<sensitive>' : valueLines(outs[n]!, 0, own(kinds, n))}`.split('\n')));
}

// ------------------------------------------------------------------ validate, fmt, version

function validate(ctx: Ctx, args: string[]): CmdResult {
  const a = parseArgs('validate', args, { bool: ['no-color', 'json', 'no-tests'], value: ['test-directory'] });
  if (isResult(a)) return a;
  if (isOn(a.flags['json'])) return okLines([simNote(ctx, { severity: 'error', summary: '', detail: '-json', sim: 'json' })]);
  const prep = prepare(ctx, 'validate', 'provider');
  if (isResult(prep)) return prep;
  // validation evaluates every resource with the provider's checks; values not set yet stay unknown
  const r = makePlan(prep.c, prep.t, prep.cfg, { mode: 'normal', targets: [], vars: {}, refresh: false });
  if ('diags' in r) {
    const real = r.diags.filter((d) => d.summary !== 'No value for required variable');
    if (real.length > 0) return errLines(diagOut(ctx, real, prep.w.files));
  }
  return okLines(['Success! The configuration is valid.']);
}

function fmt(ctx: Ctx, args: string[]): CmdResult {
  const a = parseArgs('fmt', args, { bool: ['check', 'list', 'write', 'recursive', 'no-color'] });
  if (isResult(a)) return a;
  const targets = a.rest.length > 0 ? a.rest.map((x) => abs(ctx, x)) : [ctx.s.cwd];
  const paths: string[] = [];
  for (const p of targets) {
    const n = ctx.s.fs[p];
    if (!n) return errLines(diagLines({ severity: 'error', summary: 'Invalid file or directory path', detail: `No file or directory at ${p}` }, {}), 2);
    if (n.type === 'file') {
      if (!/\.(tf|tfvars|tftest\.hcl)$/.test(p)) return errLines(diagLines({ severity: 'error', summary: 'Invalid file extension', detail: `Only .tf, .tfvars, and .tftest.hcl files can be processed with tofu fmt` }, {}), 2);
      paths.push(p);
    }
    else {
      const walk = (d: string) => {
        for (const x of listDir(ctx.s, d).sort()) {
          const q = join(d, x);
          if (ctx.s.fs[q]?.type === 'file' && (x.endsWith('.tf') || x.endsWith('.tfvars'))) paths.push(q);
          else if (isOn(a.flags['recursive']) && ctx.s.fs[q]?.type === 'dir' && !x.startsWith('.')) walk(q);
        }
      };
      walk(p);
    }
  }
  const out: string[] = [];
  let changed = 0;
  for (const p of paths) {
    const node = ctx.s.fs[p];
    if (node?.type !== 'file') continue;
    const text = node.content ?? '';
    const name = isUnder(p, ctx.s.cwd) ? p.slice(ctx.s.cwd === '/' ? 1 : ctx.s.cwd.length + 1) : p;
    const { diag } = parseHcl(name, text);
    if (diag) return errLines(diagLines(diag, { [name]: text }), 2);
    const pretty = formatHcl(text);
    if (pretty === text) continue;
    changed++;
    if (!isOff(a.flags['list'])) out.push(name);
    if (!isOn(a.flags['check']) && !isOff(a.flags['write'])) writeFile(ctx.s.fs, p, pretty);
    // with neither a list nor a write, fmt prints the formatted source
    if (isOff(a.flags['list']) && isOff(a.flags['write'])) out.push(...pretty.replace(/\n$/, '').split('\n'));
  }
  return { out, exit: isOn(a.flags['check']) && changed > 0 ? 3 : 0 };
}

function version(ctx: Ctx): CmdResult {
  const out = [`OpenTofu v${TOFU_VERSION}`, 'on linux_amd64'];
  if (lockHasProvider(ctx.s, ctx.s.cwd)) out.push(`+ provider ${PROVIDER_SOURCE} v${PROVIDER_VERSION}`);
  return okLines(out);
}

// ------------------------------------------------------------------ the command

function main(ctx: Ctx, args: string[], stdin: string[] | null): CmdResult {
  let rest = args;
  // global options before the subcommand
  const cwd = ctx.s.cwd;
  while (rest[0]?.startsWith('-')) {
    const g = rest[0].replace(/^--?/, '');
    if (g === 'version' || g === 'v') return version(ctx);
    if (g === 'help' || g === 'h') return okLines(usageLines());
    if (g.startsWith('chdir=')) {
      const d = normalize(abs(ctx, g.slice(6)));
      if (ctx.s.fs[d]?.type !== 'dir') return errLines([`Error handling -chdir option: chdir ${g.slice(6)}: no such file or directory`]);
      ctx.s.cwd = d;
      rest = rest.slice(1);
      continue;
    }
    return errLines(diagLines({ severity: 'error', summary: 'Failed to parse command-line options', detail: `flag provided but not defined: -${g}` }, {}).concat(['', usageLines()[0]!]));
  }
  try {
    const [sub, ...more] = rest;
    switch (sub) {
      case undefined:
        return errLines(usageLines());
      case 'init':
        return init(ctx, more);
      case 'plan':
        return plan(ctx, more);
      case 'apply':
        return apply(ctx, more, stdin, false);
      case 'destroy':
        return apply(ctx, more, stdin, true);
      case 'refresh':
        return refreshCmd(ctx, more);
      case 'import':
        return importCmd(ctx, more);
      case 'state':
        return stateCmd(ctx, more);
      case 'show':
        return show(ctx, more);
      case 'output':
        return output(ctx, more);
      case 'validate':
        return validate(ctx, more);
      case 'fmt':
        return fmt(ctx, more);
      case 'version':
        return version(ctx);
      default: {
        const s = suggest(sub, [...COMMANDS, ...OTHER].map(([c]) => c));
        return errLines([`OpenTofu has no command named ${JSON.stringify(sub)}.${s ? ` Did you mean ${JSON.stringify(s)}?` : ''}`, '', "To see all of OpenTofu's top-level commands, run:", '  tofu -help']);
      }
    }
  } finally {
    ctx.s.cwd = cwd;
  }
}

function makeTofu(as: 'tofu' | 'terraform'): Command {
  return (ctx, args, stdin) => {
    const t = ctx.s.tofu;
    if (!t || !ctx.s.cloud) return { out: [ctx.t('sh.not_found', { cmd: as })], exit: 127 };
    const r = main(ctx, args, stdin);
    if (as === 'terraform' && !t.aliasNoted && !ctx.confirmed) {
      t.aliasNoted = true;
      return { ...r, out: [ctx.t('sh.tofu_alias'), ...r.out] };
    }
    return r;
  };
}

export const tofu: Command = makeTofu('tofu');
export const terraform: Command = makeTofu('terraform');

/** The plan for the scenario's configuration, for the facts: null when it does not load. */
export function pendingFor(s: SimState): number {
  const t = s.tofu;
  const c = s.cloud;
  if (!t || !c) return -1;
  const files = tfFiles(s, t.dir);
  if (Object.keys(files).length === 0) return -1;
  const { config, diags } = loadConfig(files);
  if (diags.length > 0) return -1;
  const r = makePlan(c, t, config, { mode: 'normal', targets: [], vars: {}, refresh: true });
  return 'diags' in r ? -1 : r.plan.changes.length;
}

