// OpenTofu in the terminal (src/sim/shell/tofu.ts, src/sim/tofu/): the HCL parser and its errors,
// the configuration checks and evaluation, then the command on a small account: init, plan (and
// -refresh-only for drift), apply with its "yes", import, state, moved blocks, destroy, saved plans,
// fmt, validate, output, and `terraform` as the same tool. Every message checked here is OpenTofu's
// own wording (DESIGN.md, Cloud branch, The IaC tool); the provider is our fictional nines/nines.

import { describe, expect, it } from 'vitest';
import type { ScenarioSpec } from '../../src/content/types';
import { gitChanges } from '../../src/sim/facts';
import { run, saveFile, type Session } from '../../src/sim/session';
import { EvalError, Evaluator, loadConfig, UNKNOWN } from '../../src/sim/tofu/config';
import { formatHcl } from '../../src/sim/tofu/fmt';
import { diagLines, parseHcl } from '../../src/sim/tofu/hcl';
import { complete } from '../../src/terminal/complete';
import { FIXTURE, session, sh } from '../helpers';

const ACCOUNT: ScenarioSpec['cloud'] = {
  project: 'prod',
  projects: { prod: { region: 'nl-ams' }, lab: { region: 'de-fra' } },
  resources: {
    'bucket/assets': { acl: 'public-read', size: '10G', objects: 5 },
    'vm/web-1': { size: 's-2', state: 'running', disk: '40G', subnet: 'web-a', security_groups: ['web-sg'] },
    'vm/stray': { size: 's-1', state: 'running' },
    'db/main': { size: 'db-s', state: 'running', storage: '50G' },
    'sg/web-sg': { vpc: 'net', ingress: ['tcp 443 from 0.0.0.0/0', 'tcp 22 from 0.0.0.0/0'] },
  },
};

const MAIN = '/home/dev/infra/main.tf';
const TF = `provider "nines" {
  project = "prod"
}

resource "nines_vm" "web_1" {
  name            = "web-1"
  size            = "s-2"
  security_groups = [nines_security_group.web.name]
}

resource "nines_security_group" "web" {
  name    = "web-sg"
  ingress = ["tcp 443 from 0.0.0.0/0"]
}

resource "nines_bucket" "new" {
  name = "new"
  acl  = "private"
}
`;

const SPEC: ScenarioSpec = {
  ...FIXTURE,
  cloud: ACCOUNT,
  files: { ...FIXTURE.files, [MAIN]: TF, '/home/dev/infra/.gitignore': '.terraform/\n*.tfstate\ntfplan\n' },
  git: { root: '/home/dev/infra' },
  tofu: { dir: '/home/dev/infra', state: { 'nines_vm.web_1': { id: 'vm/web-1', was: { size: 's-1' } }, 'nines_security_group.web': { id: 'sg/web-sg', was: { ingress: ['tcp 443 from 0.0.0.0/0'] } }, 'nines_database.main': 'db/main' } },
};

/** A session in ~/infra, initialised. */
function ready(spec: ScenarioSpec = SPEC): Session {
  const s = session(spec);
  run(s, 'cd ~/infra');
  run(s, 'tofu init');
  return s;
}
const file = (s: Session, p: string) => (s.state.fs[p] as { content: string }).content;
const edit = (s: Session, from: string, to: string) => {
  const text = file(s, MAIN);
  if (!text.includes(from)) throw new Error(`no "${from}"`);
  saveFile(s, MAIN, text.replace(from, to));
};

describe('the HCL parser', () => {
  it('reads arguments, labelled and nested blocks, lists, objects, references, templates and comments', () => {
    const r = parseHcl(
      'main.tf',
      `# a comment
// another
/* and a
   block comment */
terraform {
  required_providers {
    nines = { source = "nines/nines", version = "~> 1.4" }
  }
}
resource "nines_vm" "web_1" {
  name  = "web-\${var.n}"
  count_me = -2
  tags = [ "a",
    "b", ]
  ok = true
  none = null
  ref  = nines_subnet.a.name
  lifecycle { prevent_destroy = true }
}
`,
    );
    expect(r.diag).toBeNull();
    const [tf, res] = r.body.blocks;
    expect(tf!.body.blocks[0]!.body.attrs[0]!.expr).toMatchObject({ k: 'obj', items: [{ key: 'source', value: { v: 'nines/nines' } }, { key: 'version' }] });
    expect(res).toMatchObject({ type: 'resource', labels: ['nines_vm', 'web_1'], pos: { line: 10 } });
    const a = Object.fromEntries(res!.body.attrs.map((x) => [x.name, x.expr]));
    expect(a['name']).toMatchObject({ k: 'tmpl', parts: ['web-', { k: 'ref', parts: ['var', 'n'] }] });
    expect(a['count_me']).toMatchObject({ k: 'lit', v: -2 });
    expect(a['tags']).toMatchObject({ k: 'list', items: [{ v: 'a' }, { v: 'b' }] });
    expect(a['ok']).toMatchObject({ v: true });
    expect(a['none']).toMatchObject({ v: null });
    expect(a['ref']).toMatchObject({ k: 'ref', parts: ['nines_subnet', 'a', 'name'] });
    expect(res!.body.blocks[0]).toMatchObject({ type: 'lifecycle', body: { attrs: [{ name: 'prevent_destroy', expr: { v: true } }] } });
  });
  it('parses what Nines does not simulate into a node that says so, not into an error', () => {
    const r = parseHcl('main.tf', 'a = upper("x")\nb = 1 + 2\nc = x ? 1 : 2\nd = [for s in x : s]\ne = <<EOT\nhi\nEOT\nf = x[*].id\n');
    expect(r.diag).toBeNull();
    expect(r.body.attrs.map((x) => (x.expr.k === 'unsupported' ? x.expr.what : x.expr.k))).toEqual(['function', 'operator', 'conditional', 'for', 'heredoc', 'splat']);
  });
  it('reports syntax errors with HCL\'s own summaries, on the right line', () => {
    const err = (src: string) => parseHcl('main.tf', src).diag;
    expect(err('resource "nines_vm" "a" {\n  name =\n}\n')).toMatchObject({ summary: 'Invalid expression', detail: 'Expected the start of an expression, but found an invalid expression token.', line: 2, context: 'resource "nines_vm" "a"' });
    expect(err('resource "nines_vm" "a" {\n  name = "a"\n')).toMatchObject({ summary: 'Unclosed configuration block', line: 1 });
    expect(err('a = "x" b = 1\n')).toMatchObject({ summary: 'Missing newline after argument', detail: 'An argument definition must end with a newline.' });
    expect(err('a = "x", \n')).toMatchObject({ summary: 'Unexpected comma after argument' });
    expect(err('a = ["x" "y"]\n')).toMatchObject({ summary: 'Missing item separator', detail: 'Expected a comma to mark the beginning of the next item.' });
    expect(err('a = "abc\nb = 1\n')).toMatchObject({ summary: 'Invalid multi-line string' });
    expect(err("a = 'x'\n")).toMatchObject({ summary: 'Invalid character', detail: 'Single quotes are not valid. Use double quotes (") to enclose strings.' });
    expect(err('"a" = 1\n')).toMatchObject({ summary: 'Invalid argument name', detail: 'Argument names must not be quoted.' });
    expect(err('a = 1\na = 2\n')).toMatchObject({ summary: 'Attribute redefined', detail: 'The argument "a" was already set at main.tf:1,1-2. Each argument may be set only once.', line: 2 });
    expect(err('resource "a" = {\n}\n')).toMatchObject({ summary: 'Invalid block definition' });
    expect(err('a = [\n  "x",\n')).toMatchObject({ summary: 'Unterminated tuple constructor expression' });
    expect(err('a = { b = 1 c = 2 }\n')).toMatchObject({ summary: 'Missing attribute separator' });
    expect(err('a = "${var.x"\n')).toMatchObject({ summary: 'Unclosed template interpolation sequence' });
  });
  it('prints a diagnostic the way OpenTofu frames one', () => {
    const src = 'resource "nines_vm" "a" {\n  sise = "m-4"\n}\n';
    const lines = diagLines({ severity: 'error', summary: 'Unsupported argument', detail: 'An argument named "sise" is not expected here. Did you mean "size"?', file: 'main.tf', line: 2, context: 'resource "nines_vm" "a"' }, { 'main.tf': src });
    expect(lines).toEqual([
      '╷',
      '│ Error: Unsupported argument',
      '│',
      '│   on main.tf line 2, in resource "nines_vm" "a":',
      '│    2:   sise = "m-4"',
      '│',
      '│ An argument named "sise" is not expected here. Did you mean "size"?',
      '╵',
    ]);
  });
});

describe('the configuration', () => {
  const diags = (src: string) => loadConfig({ 'main.tf': src }).diags;
  it('checks blocks and arguments against OpenTofu and the provider\'s schema', () => {
    expect(diags('resorce "nines_vm" "a" {\n}\n')[0]).toMatchObject({ summary: 'Unsupported block type', detail: 'Blocks of type "resorce" are not expected here. Did you mean "resource"?' });
    expect(diags('resource "nines_vm" "a" {\n  name = "a"\n  sise = "m-4"\n}\n')[0]).toMatchObject({ summary: 'Unsupported argument', detail: 'An argument named "sise" is not expected here. Did you mean "size"?', line: 3 });
    expect(diags('resource "nines_vm" "a" {\n  size = "m-4"\n}\n')[0]).toMatchObject({ summary: 'Missing required argument', detail: 'The argument "name" is required, but no definition was found.' });
    expect(diags('resource "nines_vmm" "a" {\n  name = "a"\n}\n')[0]).toMatchObject({ summary: 'Invalid resource type', detail: 'The provider nines/nines does not support resource type "nines_vmm". Did you mean "nines_vm"?' });
    expect(diags('resource "nines_vm" {\n}\n')[0]).toMatchObject({ summary: 'Missing name for resource', detail: 'All resource blocks must have 2 labels (type, name).' });
    expect(diags('resource "nines_vm" "a" {\n  name = "a"\n}\nresource "nines_vm" "a" {\n  name = "b"\n}\n')[0]).toMatchObject({ summary: 'Duplicate resource "nines_vm" configuration', detail: 'A nines_vm resource named "a" was already declared at main.tf:1,1-24. Resource names must be unique per type in each module.', line: 4 });
    expect(diags('output "x" {\n}\n')[0]).toMatchObject({ summary: 'Missing required argument', detail: 'The argument "value" is required, but no definition was found.' });
  });
  it('says what it does not simulate instead of calling real OpenTofu invalid', () => {
    expect(diags('data "nines_vm" "a" {\n}\n')[0]).toMatchObject({ sim: 'data' });
    expect(diags('module "m" {\n  source = "./m"\n}\n')[0]).toMatchObject({ sim: 'module' });
    expect(diags('resource "nines_vm" "a" {\n  name = "a"\n  count = 2\n}\n')[0]).toMatchObject({ sim: 'count' });
    expect(diags('resource "aws_instance" "a" {\n}\n')[0]).toMatchObject({ sim: 'provider' });
  });
  it('evaluates variables, locals and references, with OpenTofu\'s errors', () => {
    const { config } = loadConfig({
      'main.tf': `variable "size" {
  default = "s-2"
}
variable "env" {}
locals {
  prefix = "shop"
}
resource "nines_subnet" "a" {
  name = "\${local.prefix}-a"
}
resource "nines_vm" "a" {
  name   = "\${local.prefix}-\${var.env}"
  size   = var.size
  subnet = nines_subnet.a.name
}
resource "nines_vm" "b" {
  name   = "b"
  subnet = nines_subnet.nope.name
  size   = var.sise
  owner  = nines_subnet.a.colour
  disk   = ["40G"]
}
`,
    });
    const ev: Evaluator = new Evaluator(config, { env: 'prod' }, (addr, attr) => (attr === 'id' ? UNKNOWN : ev.arg(config.resources[addr]!, attr)));
    const a = config.resources['nines_vm.a']!;
    expect([ev.arg(a, 'name'), ev.arg(a, 'size'), ev.arg(a, 'subnet')]).toEqual(['shop-prod', 's-2', 'shop-a']);
    const b = config.resources['nines_vm.b']!;
    const fail = (key: string) => {
      try {
        ev.arg(b, key);
      } catch (e) {
        return (e as EvalError).diag;
      }
      return null;
    };
    expect(fail('subnet')).toMatchObject({ summary: 'Reference to undeclared resource', detail: 'A resource "nines_subnet" "nope" has not been declared in the root module.', line: 18 });
    expect(fail('size')).toMatchObject({ summary: 'Reference to undeclared input variable', detail: 'An input variable with the name "sise" has not been declared. Did you mean "size"?' });
    expect(fail('owner')).toMatchObject({ summary: 'Unsupported attribute', detail: 'This object has no argument, nested block, or exported attribute named "colour".' });
    expect(fail('disk')).toMatchObject({ summary: 'Incorrect attribute value type', detail: 'Inappropriate value for attribute "disk": string required.' });
    const noEnv = new Evaluator(config, {}, () => null);
    expect(() => noEnv.arg(a, 'name')).toThrow(EvalError);
  });
  it('finds a reference cycle', () => {
    const { config } = loadConfig({ 'main.tf': 'resource "nines_vm" "a" {\n  name = nines_vm.b.name\n}\nresource "nines_vm" "b" {\n  name = nines_vm.a.name\n}\n' });
    const ev: Evaluator = new Evaluator(config, {}, (addr, attr) => ev.arg(config.resources[addr]!, attr));
    expect(() => ev.arg(config.resources['nines_vm.a']!, 'name')).toThrow(/Cycle/);
  });
});

describe('tofu init', () => {
  it('is needed first: without it OpenTofu asks for it, with the backend\'s reason when there is one', () => {
    const s = session(SPEC);
    run(s, 'cd ~/infra');
    // no lock file yet: the provider was never selected
    expect(sh(s, 'tofu plan')).toContain('│ Error: Inconsistent dependency lock file');
    expect(sh(s, 'tofu plan')).toContain('│   - provider registry.opentofu.org/nines/nines: required by this configuration but no version is selected');
    expect(sh(s, 'tofu plan')).toContain('│   tofu init');
    // a lock file but no provider installed
    saveFile(s, '/home/dev/infra/.terraform.lock.hcl', 'provider "registry.opentofu.org/nines/nines" {\n  version = "1.4.0"\n}\n');
    expect(sh(s, 'tofu plan')).toContain('│ Error: Required plugins are not installed');
    // state and output need no provider without a backend; validate needs no backend
    expect(run(s, 'tofu state list').exit).toBe(0);
    saveFile(s, MAIN, `terraform {\n  backend "http" {\n    address = "https://state.example/x"\n  }\n}\n${TF}`);
    expect(sh(s, 'tofu plan')).toContain('│ Error: Backend initialization required, please run "tofu init"');
    expect(sh(s, 'tofu plan')).toContain('│ Reason: Initial configuration of the requested backend "http"');
    expect(sh(s, 'tofu state list')).toContain('Backend initialization required');
    expect(sh(s, 'tofu validate')).toContain('│ Error: Required plugins are not installed');
  });
  it('installs the provider, writes the lock file, and is quiet about it the second time', () => {
    const s = session(SPEC);
    run(s, 'cd ~/infra');
    const first = sh(s, 'tofu init');
    expect(first).toContain('Initializing provider plugins...\n- Finding latest version of nines/nines...\n- Installing nines/nines v1.4.0...\n- Installed nines/nines v1.4.0. Signature validation was skipped due to the registry not containing GPG keys for this provider\n\nOpenTofu has created a lock file');
    expect(first).toContain('OpenTofu has created a lock file .terraform.lock.hcl to record the provider');
    expect(first).toContain('OpenTofu has been successfully initialized!');
    expect(file(s, '/home/dev/infra/.terraform.lock.hcl')).toContain('provider "registry.opentofu.org/nines/nines" {');
    // no version constraint in the code, so none in the lock file
    expect(file(s, '/home/dev/infra/.terraform.lock.hcl')).not.toContain('constraints');
    const again = sh(s, 'tofu init');
    expect(again).toContain('- Reusing previous version of nines/nines from the dependency lock file\n- Using previously-installed nines/nines v1.4.0');
    expect(again).not.toContain('created a lock file');
    // .terraform/ is ignored by git; the lock file is to be committed
    expect(gitChanges(s.state).untracked).toEqual(['.terraform.lock.hcl']);
  });
  it('outside the configuration\'s folder: no configuration files, and where to find them', () => {
    const s = session(SPEC);
    expect(sh(s, 'tofu init')).toMatch(/^OpenTofu initialized in an empty directory![\s\S]*\/home\/dev\/infra/);
    expect(sh(s, 'tofu plan')).toMatch(/│ Error: No configuration files[\s\S]*Plan requires configuration to be present\.[\s\S]*\/home\/dev\/infra/);
  });
});

describe('tofu plan', () => {
  it('shows the plan as OpenTofu renders it: symbols, attributes, sets, the count line', () => {
    const s = ready();
    const out = sh(s, 'tofu plan');
    expect(out).toContain('nines_vm.web_1: Refreshing state... [id=web-1]');
    expect(out).toContain(`OpenTofu used the selected providers to generate the following execution plan. Resource actions are indicated with the following symbols:
  + create
  ~ update in-place (current -> planned)
  - destroy

OpenTofu will perform the following actions:

  # nines_bucket.new will be created
  + resource "nines_bucket" "new" {
      + acl     = "private"
      + id      = (known after apply)
      + name    = "new"
      + project = "prod"
      + region  = "nl-ams"
    }

  # nines_database.main will be destroyed
  # (because nines_database.main is not in configuration)
  - resource "nines_database" "main" {
      - id              = "main" -> null
      - name            = "main" -> null
      - project         = "prod" -> null
      - region          = "nl-ams" -> null
      - security_groups = [] -> null
      - size            = "db-s" -> null
      - state           = "running" -> null
      - storage         = "50G" -> null
    }

  # nines_security_group.web will be updated in-place
  ~ resource "nines_security_group" "web" {
        id      = "web-sg"
      ~ ingress = [
          - "tcp 22 from 0.0.0.0/0",
            # (1 unchanged element hidden)
        ]
        name    = "web-sg"
        # (3 unchanged attributes hidden)
    }

Plan: 1 to add, 1 to change, 1 to destroy.`);
    expect(out).toMatch(/\n─+\n\nNote: You didn't use the -out option to save this plan, so OpenTofu can't guarantee to take exactly these actions if you run "tofu apply" now\.$/);
    // web-1 drifted (s-1 in the state, s-2 in the cloud) but the code says s-2: a normal plan is silent about it
    expect(out).not.toContain('nines_vm.web_1 has changed');
    expect(out).not.toContain('Objects have changed outside of OpenTofu');
    expect(s.state.cloud!.resources['db/main']).toBeDefined();
  });
  it('-refresh-only shows the drift, and only the drift', () => {
    const s = ready();
    const out = sh(s, 'tofu plan -refresh-only');
    expect(out).toContain(`Note: Objects have changed outside of OpenTofu

OpenTofu detected the following changes made outside of OpenTofu since the last "tofu apply" which may have affected this plan:

  # nines_security_group.web has changed
  ~ resource "nines_security_group" "web" {
        id      = "web-sg"
      ~ ingress = [
          + "tcp 22 from 0.0.0.0/0",
            # (1 unchanged element hidden)
        ]
        name    = "web-sg"
        # (3 unchanged attributes hidden)
    }

  # nines_vm.web_1 has changed
  ~ resource "nines_vm" "web_1" {
        id              = "web-1"
        name            = "web-1"
      ~ size            = "s-1" -> "s-2"
        # (6 unchanged attributes hidden)
    }


This is a refresh-only plan, so OpenTofu will not take any actions to undo these. If you were expecting these changes then you can apply this plan to record the updated values in the OpenTofu state without changing any remote objects.`);
    expect(out).not.toContain('will be created');
    expect(out).not.toContain('Plan:');
  });
  it('a normal plan mentions drift a changing resource reads', () => {
    const s = ready();
    // web-1 changes and reads the group's name; the group was deleted in the console
    edit(s, 'size            = "s-2"', 'size            = "m-4"');
    const g = s.state.cloud!.resources['sg/web-sg']!;
    delete s.state.cloud!.resources['sg/web-sg'];
    s.state.cloud!.resources['sg/web-sg-old'] = { ...g, name: 'web-sg-old' };
    const out = sh(s, 'tofu plan');
    expect(out).toContain('Note: Objects have changed outside of OpenTofu');
    expect(out).toContain('  # nines_security_group.web has been deleted\n  - resource "nines_security_group" "web" {');
    expect(out).toContain('Unless you have made equivalent changes to your configuration, or ignored the relevant attributes using ignore_changes, the following plan may include actions to undo or respond to these changes.');
    expect(out).toContain('  # nines_security_group.web will be created');
  });
  it('a name change replaces: -/+ with the attribute that forces it', () => {
    const s = ready();
    edit(s, 'name    = "web-sg"', 'name    = "web-sg-2"');
    const out = sh(s, 'tofu plan');
    expect(out).toContain('-/+ destroy and then create replacement');
    expect(out).toContain('  # nines_security_group.web must be replaced\n-/+ resource "nines_security_group" "web" {\n      ~ id      = "web-sg" -> (known after apply)');
    expect(out).toContain('      ~ name    = "web-sg" -> "web-sg-2" # forces replacement');
    // web-1 reads the group's name, which the code sets: known before the apply
    expect(out).toContain('      ~ security_groups = [\n          - "web-sg",\n          + "web-sg-2",\n        ]');
  });
  it('checks values the way the provider does', () => {
    const s = ready();
    edit(s, 'size            = "s-2"', 'size            = "m-5"');
    const out = sh(s, 'tofu plan');
    expect(out).toContain('│ Error: expected size to be one of ["s-1" "s-2" "m-4" "m-8" "gpu-1"], got m-5');
    expect(out).toContain('│   with nines_vm.web_1,\n│   on main.tf line 7, in resource "nines_vm" "web_1":\n│    7:   size            = "m-5"');
  });
  it('-target narrows the plan and warns, as OpenTofu does', () => {
    const s = ready();
    const out = sh(s, 'tofu plan -target=nines_bucket.new');
    expect(out).toContain('Plan: 1 to add, 0 to change, 0 to destroy.');
    expect(out).toContain('│ Warning: Resource targeting is in effect');
  });
  it('refuses flags it does not know, and mutually exclusive modes', () => {
    const s = ready();
    expect(sh(s, 'tofu plan -yes')).toContain('│ Error: Failed to parse command-line options\n│\n│ flag provided but not defined: -yes\n╵\n\nUsage: tofu [global options] plan [options]');
    expect(sh(s, 'tofu plan extra')).toContain('│ Error: Unexpected argument\n│\n│ Too many command line arguments. Did you mean to use -chdir?');
    expect(sh(s, 'tofu plan -var nope=1')).toContain('│ Error: Value for undeclared variable');
    expect(sh(s, 'tofu plan -destroy -refresh-only')).toContain('The -destroy and -refresh-only options are mutually-exclusive.');
    expect(sh(s, 'tofu plan --refresh-only')).toContain('This is a refresh-only plan');
  });
});

describe('tofu apply', () => {
  it('asks, and only "yes" approves', () => {
    const s = ready();
    const q = run(s, 'tofu apply');
    expect(q.out.join('\n')).toMatch(/Plan: 1 to add, 1 to change, 1 to destroy\.\n\nDo you want to perform these actions\?\n  OpenTofu will perform the actions described above\.\n  Only 'yes' will be accepted to approve\.\n$/);
    expect(q.question).toEqual({ text: '  Enter a value: ', secret: false });
    expect(run(s, 'y').out).toEqual(['Apply cancelled.']);
    expect(s.state.lastExit).toBe(1);
    expect(s.state.cloud!.resources['db/main']).toBeDefined();
    run(s, 'tofu apply');
    const yes = run(s, 'yes').out.join('\n');
    expect(yes).toBe(`
nines_database.main: Destroying... [id=main]
nines_database.main: Destruction complete after 1s
nines_security_group.web: Modifying... [id=web-sg]
nines_security_group.web: Modifications complete after 1s [id=web-sg]
nines_bucket.new: Creating...
nines_bucket.new: Creation complete after 2s [id=new]

Apply complete! Resources: 1 added, 1 changed, 1 destroyed.`);
    expect(s.state.cloud!.resources['db/main']).toBeUndefined();
    expect(s.state.cloud!.resources['bucket/new']!.attrs['acl']).toBe('private');
    expect(sh(s, 'cloud audit')).toMatch(/tofu +delete db\/main/);
    // the refreshed state was written too: no drift left, nothing to do
    expect(sh(s, 'tofu plan')).toContain('No changes. Your infrastructure matches the configuration.');
    expect(sh(s, 'tofu plan -refresh-only')).toContain('No changes. Your infrastructure still matches the configuration.');
    expect(sh(s, 'tofu state list')).toBe('nines_bucket.new\nnines_security_group.web\nnines_vm.web_1');
  });
  it('-auto-approve skips the question; a pipe can answer it', () => {
    const s = ready();
    expect(sh(s, 'tofu apply -auto-approve')).toMatch(/Plan: 1 to add, 1 to change, 1 to destroy\.\nnines_database\.main: Destroying[\s\S]*Apply complete!/);
    const p = ready();
    expect(sh(p, 'echo yes | tofu apply')).toContain('Apply complete! Resources: 1 added, 1 changed, 1 destroyed.');
    const n = ready();
    expect(sh(n, 'echo no | tofu apply')).toMatch(/Apply cancelled\.$/);
  });
  it('-refresh-only writes the drift to the state and changes nothing in the cloud', () => {
    const s = ready();
    run(s, 'tofu apply -refresh-only');
    expect(sh(s, 'yes')).toBe('\n\nApply complete! Resources: 0 added, 0 changed, 0 destroyed.');
    expect(s.state.tofu!.resources['nines_vm.web_1']!.attrs['size']).toBe('s-2');
    expect(s.state.cloud!.resources['sg/web-sg']!.lists['ingress']).toContain('tcp 22 from 0.0.0.0/0');
    expect(sh(s, 'tofu plan -refresh-only')).toContain('No changes.');
  });
  it('with nothing to change still writes the refreshed state, as OpenTofu does', () => {
    const s = ready();
    saveFile(s, MAIN, 'provider "nines" {\n  project = "prod"\n}\nresource "nines_vm" "web_1" {\n  name = "web-1"\n}\nresource "nines_security_group" "web" {\n  name = "web-sg"\n}\nresource "nines_database" "main" {\n  name = "main"\n}\n');
    expect(sh(s, 'tofu apply')).toMatch(/No changes\. Your infrastructure matches the configuration\.\n\nApply complete! Resources: 0 added, 0 changed, 0 destroyed\.$/);
    expect(s.state.tofu!.resources['nines_vm.web_1']!.attrs['size']).toBe('s-2');
  });
  it('refuses to create what exists unmanaged; import brings it under OpenTofu', () => {
    const s = ready();
    saveFile(s, MAIN, `${file(s, MAIN)}\nresource "nines_vm" "stray" {\n  name = "stray"\n  size = "s-2"\n}\n`);
    const out = sh(s, 'tofu apply -auto-approve');
    expect(out).toContain('│ Error: creating VM "stray": a VM with this name already exists in project prod');
    expect(out).toContain('tofu import nines_vm.stray stray');
    expect(out).not.toContain('Apply complete!');
    expect(sh(s, 'tofu import nines_vm.nope nope')).toMatch(/^Error: resource address "nines_vm\.nope" does not exist in the configuration\.\n\nBefore importing this resource, please create its configuration in the root module\. For example:\n\nresource "nines_vm" "nope" \{\n  # \(resource arguments\)\n\}$/);
    saveFile(s, MAIN, `${file(s, MAIN)}\nresource "nines_vm" "ghost" {\n  name = "ghost"\n}\n`);
    expect(sh(s, 'tofu import nines_vm.ghost ghost')).toContain('│ Error: Cannot import non-existent remote object');
    expect(sh(s, 'tofu import nines_vm.stray stray')).toBe(`nines_vm.stray: Importing from ID "stray"...
nines_vm.stray: Import prepared!
  Prepared nines_vm for import
nines_vm.stray: Refreshing state... [id=stray]

Import successful!

The resources that were imported are shown above. These resources are now in
your OpenTofu state and will henceforth be managed by OpenTofu.`);
    expect(sh(s, 'tofu import nines_vm.stray stray')).toContain('│ Error: Resource already managed by OpenTofu');
    expect(sh(s, 'tofu plan')).toContain('  # nines_vm.stray will be updated in-place\n  ~ resource "nines_vm" "stray" {\n        id              = "stray"\n        name            = "stray"\n      ~ size            = "s-1" -> "s-2"\n        # (4 unchanged attributes hidden)');
  });
  it('prevent_destroy stops a plan that would destroy the object', () => {
    const s = ready();
    edit(s, 'resource "nines_security_group" "web" {\n  name    = "web-sg"', 'resource "nines_security_group" "web" {\n  lifecycle {\n    prevent_destroy = true\n  }\n  name    = "web-sg-2"');
    expect(sh(s, 'tofu plan')).toContain('│ Error: Resource instance cannot be destroyed\n│\n│   on main.tf line 11:\n│   11: resource "nines_security_group" "web" {');
    // OpenTofu 1.13 evaluates prevent_destroy: a variable may set it
    edit(s, '    prevent_destroy = true', '    prevent_destroy = var.protect');
    saveFile(s, MAIN, `variable "protect" {\n  default = false\n}\n${file(s, MAIN)}`);
    expect(sh(s, 'tofu plan')).toContain('must be replaced');
    expect(sh(s, 'tofu plan -var protect=true')).toContain('Resource instance cannot be destroyed');
  });
  it('destroy asks with its own question and counts what it destroyed', () => {
    const s = ready();
    expect(sh(s, 'tofu destroy')).toMatch(/Plan: 0 to add, 0 to change, 3 to destroy\.\n\nDo you really want to destroy all resources\?\n  OpenTofu will destroy all your managed infrastructure, as shown above\.\n  There is no undo\. Only 'yes' will be accepted to confirm\.\n$/);
    expect(sh(s, 'no')).toBe('Destroy cancelled.');
    expect(sh(s, 'tofu destroy -refresh-only')).toContain('The -refresh-only option is not valid for "tofu destroy".');
    // `tofu apply -destroy` reports like any apply; only `tofu destroy` says "Destroy complete!"
    const d = ready();
    expect(sh(d, 'tofu apply -destroy -auto-approve')).toMatch(/Apply complete! Resources: 0 added, 0 changed, 3 destroyed\.$/);
    expect(sh(s, 'tofu destroy -auto-approve')).toMatch(/Destroy complete! Resources: 3 destroyed\.$/);
    expect(sh(s, 'tofu state list')).toBe('');
  });
  it('a saved plan applies exactly, without a question, until the state moves on', () => {
    const s = ready();
    expect(sh(s, 'tofu plan -out=tfplan')).toMatch(/Saved the plan to: tfplan\n\nTo perform exactly these actions, run the following command to apply:\n    tofu apply "tfplan"$/);
    expect(gitChanges(s.state).untracked).toEqual(['.terraform.lock.hcl']);
    run(s, 'tofu plan -out=old');
    // the saved plan is applied as it was made, even if the cloud changed since
    s.state.cloud!.resources['vm/web-1']!.attrs['size'] = 'm-8';
    expect(sh(s, 'tofu apply tfplan')).toMatch(/Apply complete! Resources: 1 added, 1 changed, 1 destroyed\.$/);
    expect(sh(s, 'tofu show old')).toContain('Plan: 1 to add, 1 to change, 1 to destroy.');
    expect(sh(s, 'tofu apply old')).toContain('│ Error: Saved plan is stale');
    expect(sh(s, 'tofu apply nothing')).toContain('│ Error: Failed to load "nothing" as a plan file');
  });
});

describe('moved blocks, state and outputs', () => {
  it('a moved block renames the address without touching the object', () => {
    const s = ready();
    edit(s, 'resource "nines_bucket" "new"', 'moved {\n  from = nines_database.main\n  to   = nines_database.primary\n}\n\nresource "nines_database" "primary" {\n  name = "main"\n}\n\nresource "nines_bucket" "new"');
    const out = sh(s, 'tofu plan');
    expect(out).toContain('  # nines_database.main has moved to nines_database.primary\n    resource "nines_database" "primary" {\n        id              = "main"\n        name            = "main"\n        # (6 unchanged attributes hidden)\n    }');
    expect(out).toContain('Plan: 1 to add, 1 to change, 0 to destroy.');
    run(s, 'tofu apply -auto-approve');
    expect(sh(s, 'tofu state list')).toContain('nines_database.primary');
    expect(s.state.cloud!.destroyed).toEqual([]);
  });
  it('state show, rm and mv, with OpenTofu\'s messages', () => {
    const s = ready();
    expect(sh(s, 'tofu state show nines_vm.web_1')).toBe(`# nines_vm.web_1:
resource "nines_vm" "web_1" {
    disk            = "40G"
    id              = "web-1"
    name            = "web-1"
    project         = "prod"
    region          = "nl-ams"
    security_groups = [
        "web-sg",
    ]
    size            = "s-1"
    state           = "running"
    subnet          = "web-a"
}`);
    expect(sh(s, 'tofu state show nines_vm.nope')).toContain('│ Error: No instance found for the given address');
    expect(sh(s, 'tofu state mv nines_database.main nines_database.primary')).toBe('Move "nines_database.main" to "nines_database.primary"\nSuccessfully moved 1 object(s).');
    expect(sh(s, 'tofu state mv nines_database.main nines_database.x')).toContain('Cannot move nines_database.main: does not match anything in the current state.');
    expect(sh(s, 'tofu state rm nines_database.primary')).toBe('Removed nines_database.primary\nSuccessfully removed 1 resource instance(s).');
    expect(sh(s, 'tofu state rm nines_database.primary')).toContain('│ Error: Invalid target address');
    // forgotten, not destroyed
    expect(s.state.cloud!.resources['db/main']).toBeDefined();
    expect(sh(s, 'tofu plan')).not.toContain('nines_database');
  });
  it('output values are stored by apply and read back', () => {
    const s = ready();
    expect(sh(s, 'tofu output')).toContain('│ Warning: No outputs found');
    saveFile(s, MAIN, `${file(s, MAIN)}\noutput "bucket" {\n  value = nines_bucket.new.name\n}\n\noutput "groups" {\n  value = nines_vm.web_1.security_groups\n}\n`);
    expect(sh(s, 'tofu plan')).toContain('Changes to Outputs:\n  + bucket = "new"\n  + groups = [\n      + "web-sg",\n    ]');
    // a set attribute's value prints as a set, as OpenTofu's console format does
    expect(sh(s, 'tofu apply -auto-approve')).toMatch(/Apply complete! Resources: 1 added, 1 changed, 1 destroyed\.\n\nOutputs:\n\nbucket = "new"\ngroups = toset\(\[\n  "web-sg",\n\]\)$/);
    expect(sh(s, 'tofu output -raw groups')).toContain('but output value "groups" is set of string.');
    expect(sh(s, 'tofu output -raw')).toContain('│ Error: Raw output format is only supported for single outputs');
    expect(sh(s, 'tofu output bucket')).toBe('"new"');
    expect(sh(s, 'tofu output -raw bucket')).toBe('new');
    expect(sh(s, 'tofu output nope')).toContain('│ Error: Output "nope" not found');
  });
});

describe('fmt, validate, version, help', () => {
  it('fmt aligns arguments and indents by two spaces; -check only reports', () => {
    const messy = 'resource "nines_vm" "a" {\n    name = "a"\n  size=   "s-2"   \n  security_groups = ["x"]\n  tags = [\n"a",\n  ]\n}\n';
    expect(formatHcl(messy)).toBe('resource "nines_vm" "a" {\n  name            = "a"\n  size            = "s-2"\n  security_groups = ["x"]\n  tags = [\n    "a",\n  ]\n}\n');
    // spacing inside a list, as hclwrite writes it; strings and comments stay as they are
    expect(formatHcl('a = [ "x","y" ,"a, b" ]  # keep [ this ]\n')).toBe('a = ["x", "y", "a, b"] # keep [ this ]\n');
    const s = ready();
    saveFile(s, MAIN, file(s, MAIN).replace('  acl  = "private"', '  acl="private"'));
    expect(run(s, 'tofu fmt -check').exit).toBe(3);
    expect(sh(s, 'tofu fmt')).toBe('main.tf');
    expect(file(s, MAIN)).toBe(TF);
    expect(sh(s, 'tofu fmt')).toBe('');
  });
  it('validate says so when the configuration is valid, and shows the first error when not', () => {
    const s = ready();
    expect(sh(s, 'tofu validate')).toBe('Success! The configuration is valid.');
    edit(s, 'acl  = "private"', 'acl  = "secret"');
    expect(sh(s, 'tofu validate')).toContain('│ Error: expected acl to be one of ["private" "public-read"], got secret');
  });
  it('version, help, unknown commands', () => {
    const s = ready();
    expect(sh(s, 'tofu version')).toBe('OpenTofu v1.13.11\non linux_amd64\n+ provider registry.opentofu.org/nines/nines v1.4.0');
    expect(sh(s, 'tofu -version')).toMatch(/^OpenTofu v/);
    expect(sh(s, 'tofu -help')).toMatch(/^Usage: tofu \[global options\] <subcommand> \[args\]\n\n  The available commands for execution are listed below\. The primary workflow\n  commands are given first, followed by less common or more advanced commands\.\n\nMain commands:\n  init      Prepare your working directory for other commands\n/);
    expect(sh(s, 'tofu -help')).toContain('Global options (use these before the subcommand, if any)\n  -chdir=DIR  Switch to a different working directory before executing the given\n              subcommand.');
    expect(run(s, 'tofu state pul').exit).toBe(127);
    expect(sh(s, 'tofu plna')).toBe('OpenTofu has no command named "plna". Did you mean "plan"?\n\nTo see all of OpenTofu\'s top-level commands, run:\n  tofu -help');
    expect(sh(s, 'tofu -chdir=/home/dev/infra version')).toMatch(/nines\/nines/);
  });
});

describe('terraform is the same tool here', () => {
  it('prints what tofu prints, after a one-time note', () => {
    const s = ready();
    const tf = sh(s, 'terraform plan');
    expect(tf.split('\n')[0]).toBe('(tofu and terraform work the same here; OpenTofu is the open-source fork of Terraform.)');
    expect(tf.split('\n').slice(1).join('\n')).toBe(sh(s, 'tofu plan'));
    expect(sh(s, 'terraform plan')).toBe(sh(s, 'tofu plan'));
    expect(s.state.ran).toEqual(expect.arrayContaining(['terraform', 'tofu', 'tofu plan']));
    run(s, 'terraform plan -refresh-only');
    expect(s.state.ran).toContain('tofu plan -refresh-only');
  });
  it('help and completion know both names', () => {
    const s = ready();
    expect(sh(s, 'help terraform')).toMatch(/^tofu init/);
    expect(complete(s.state, 'terraform pl', 12).line).toBe('terraform plan ');
    expect(complete(s.state, 'tofu state s', 12).line).toBe('tofu state show ');
  });
});
