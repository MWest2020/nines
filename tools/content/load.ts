// Load, validate and bundle /content. Runs in Node only: at build time (the Vite plugin), in
// `npm test` and in CI. Nothing here ships to the player; the game gets the resulting JSON.
//
// Two layers of checks:
//   1. JSON Schema (ajv) per file type: shape, types, patterns, sizes.
//   2. Semantic checks the schemas cannot express: ids match folders, references resolve,
//      every condition parses and type-checks, every locale key exists in both languages
//      with the same placeholders, sprites are real PNGs of the right size, and the content
//      folder holds data files only.

import { existsSync, lstatSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, posix, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import Ajv2020Import from 'ajv/dist/2020.js';
import { parse as parseYaml } from 'yaml';
import {
  type BattleSpec,
  type ContentBundle,
  type Credit,
  type LocaleId,
  type LocaleMap,
  LOCALES,
  type MapEntry,
  type NpcSpec,
  npcKey,
  type QuestEntry,
  type QuestSpec,
  questKey,
  type RoadmapSpec,
  type ScenarioSpec,
  HOMELAB_SHOP,
  type CafeSpec,
  type BadgesSpec,
  type CertificatesSpec,
  type LibrarySpec,
  type CompaniesSpec,
  type ArcadeSpec,
  type TesterSpec,
  isTypedGame,
  isBoundaryGame,
  type TypedGameSpec,
  type ShopSpec,
  type Distro,
  type PackageCatalog,
  shopsOf,
  type TiledMap,
  type WardrobeSpec,
  type TiledTileLayer,
} from '../../src/content/types';
import { covers, FACINGS, GID_MASK, isFacing, isNpcSlot, isSolid, objectTile, openMaps, reachable, readMap, STEP, talksAcross, tileLayer, usableAt, type WorldMap } from '../../src/world/grid';
import { LANE_BASE, MAX_CARS } from '../../src/world/traffic';
import { doorGids, exitGids, HOST_NAME, hostList, RACK_ID, rackGids, signGids, tileStrings } from '../../src/world/signs';
import { compile, type Node, type Registry } from '../../src/rules/expr';
import { has, own } from '../../src/rules/own';
import { COMMANDS as BASE_COMMANDS } from '../../src/sim/shell/commands';
import { TOWER_CLI_COMMANDS } from '../../src/sim/shell/towercli';
import { TLS_COMMANDS } from '../../src/sim/shell/tls';
import { NODES } from '../../src/sim/shell/kubectl';
import { parseRule, SIZES } from '../../src/sim/cloud';
import { parse as parsePromQL, parseDuration as parsePromDuration, query as queryPromQL, RETENTION } from '../../src/sim/obs/promql';
import { relTime, seriesSource } from '../../src/sim/obs/series';
import { REPLAY_MAX } from '../../src/sim/obs/clock';

/** The most lines one log line of a scenario may make over its span. */
const OBS_MAX_LINES = 5000;
import { loadConfig as loadTofuConfig } from '../../src/sim/tofu/config';
import { TYPE_OF_KIND } from '../../src/sim/tofu/schema';
import { BATTLE_FACTS, PROGRESS_FACTS, SCENARIO_FACTS } from '../../src/rules/registries';
import { normalize } from '../../src/sim/path';
import { manifestId } from '../../src/sim/manifest';
import { grade } from '../../src/sim/check';
import { createSession, expandScenario, scenarioStrings } from '../../src/sim/session';
import { expectedLines, normalize as normalizeOutput, runOn, sameOutput, twinFiles } from '../../src/core/oneliner';
import { createTranslator } from '../../src/core/i18n';
import { attempt as boundaryAttempt } from '../../src/core/boundary';
import { absoluteDate, badTokens, FIXED_CLOCK, storyDay, TIME_TOKEN } from '../../src/sim/time';
import { literal, parseLine, type SimpleCommand } from '../../src/sim/shell/parse';
import { answerRound, compileBattle, DEFAULT_METERS, hasPractice, leaderSlack, MAX_ROUNDS, mainRounds, mayRunLong, startBattle } from '../../src/battle/engine';
import { BAG_ITEMS, PHASE_BOOST, simulate, turnRulesOf } from '../../src/battle/turns';
import { moveOf } from '../../src/battle/fight';
import { commandWords, perfectAnswer, sameCommand, worstAnswer } from '../../src/battle/score';
import { DEFAULT_OUTFIT, PIECE_SLOTS, SHAPES } from '../../src/core/drip';
import { parseNotes } from '../../src/core/chiptune';
import { LINES, lineOf, TAXI_ARRIVAL, TAXI_LINE } from '../../src/core/taxi';
import { RELEASE_FLAGS, releaseFlags } from '../../src/core/flags';

/** The kinds of battle that may have a `turns` block (src/battle/turns.ts): a Tech Leader's fight, an interview and a
 *  short street battle; a street battle without the block stays in the war room. */
const TURN_KINDS: readonly string[] = ['leader', 'design', 'stakeholder'];

// ajv is CommonJS; depending on the loader the class is the default export or its .default.
type AjvClass = typeof Ajv2020Import;
const Ajv2020: AjvClass = ((Ajv2020Import as unknown as { default?: AjvClass }).default ?? Ajv2020Import) as AjvClass;

export interface LoadResult {
  bundle: ContentBundle | null;
  errors: string[];
  /** absolute paths of sprite sheets, for the bundler to emit as assets */
  sprites: SpriteRef[];
  /** tileset images of the maps, for the bundler to emit as assets */
  tilesets: TilesetRef[];
  /** logos on keepers' info screens (absolute paths), for the bundler to emit as assets */
  brand: BrandRef[];
}

export interface BrandRef {
  /** the keeper (a world npc) whose info screen shows it */
  npc: string;
  file: string;
}

/**
 * The outbound links an info screen may carry, per release flag (AGENTS.md rule 3's scoped exception,
 * Mark, 8 Dec 2026): exactly these URLs, and only behind that flag. Keep in step with RELEASE_ONLY in
 * tools/check-dist.mjs, which allows the same links in a build with the flag on.
 */
export const OUTBOUND_LINKS: Readonly<Record<string, readonly string[]>> = {
  observatory: ['https://grafana.com/', 'https://grafana.com/story-of-grafana/'],
};

/**
 * The logos an info screen may show, per release flag (AGENTS.md rule 2's scoped exception: one
 * asset that is not CC0, the unaltered Grafana logo). tests/guards.test.ts checks the file against
 * the sha256 in its SOURCE.txt and ASSETS.md, so it stays byte for byte as downloaded.
 */
export const BRAND_LOGOS: Readonly<Record<string, readonly string[]>> = {
  observatory: ['assets/brand/grafana/grafana-spiral-orange.svg'],
};

export interface TilesetRef {
  map: string;
  /** the tileset's name in the map */
  name: string;
  /** absolute path of the PNG */
  file: string;
}

export interface LoadOptions {
  /** the repository root, where tileset images and ASSETS.md live (default: the content folder's parent) */
  root?: string;
  /** the release flag wildEncounters (default: src/core/flags.json); while it is
   *  off, content/wild-encounters.yaml is refused like any other "A wild" line */
  wildEncounters?: boolean;
  /** the release flags of this build (default: src/core/flags.json, plus NINES_RELEASE in a preview
   *  build); content marked `release: <flag>` is read and bundled only while its flag is on */
  release?: Readonly<Record<string, boolean>>;
}

/** Global strings that ship only while a release flag is on: content/locales/release/<flag>/{en,nl}.yaml. */
export const RELEASE_LOCALES = 'locales/release';

/** The `release` a content file names, without validating it: quest.yaml and npc.yaml carry
 *  `release: <flag>`, a Tiled map a map property `release`. undefined when it names none. */
function releaseOf(file: string): unknown {
  if (!existsSync(file)) return undefined;
  try {
    if (file.endsWith('.json')) {
      const props = (JSON.parse(readFileSync(file, 'utf8')) as { properties?: { name?: unknown; value?: unknown }[] }).properties;
      return Array.isArray(props) ? props.find((p) => p?.name === 'release')?.value : undefined;
    }
    const data = parseYaml(readFileSync(file, 'utf8')) as { release?: unknown } | null;
    return data !== null && typeof data === 'object' ? data.release : undefined;
  } catch {
    return undefined; // the file is read again later, and its error reported there
  }
}

/** The flagged "A wild ... appeared!" lines (release flag wildEncounters, src/core/flags.ts). */
export const WILD_FILE = 'wild-encounters.yaml';

/** The release flag as committed in src/core/flags.json (next to the game code, wherever the content is read from). */
export function wildEncountersFlag(): boolean {
  const file = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'src', 'core', 'flags.json');
  return (JSON.parse(readFileSync(file, 'utf8')) as { wildEncounters?: unknown }).wildEncounters === true;
}

/** Rows of ASSETS.md as path -> cells: | `path` | source | author | licence | notes | */
export function assetRows(markdown: string): Map<string, string[]> {
  const rows = new Map<string, string[]>();
  for (const line of markdown.split('\n')) {
    const cells = line.split('|').slice(1, -1).map((c) => c.trim());
    const m = /^`([^`]+)`$/.exec(cells[0] ?? '');
    if (m) rows.set(m[1]!, cells);
  }
  return rows;
}

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/** Width and height of a PNG, or null when the bytes are not a PNG. */
function pngSize(b: Buffer): { w: number; h: number } | null {
  if (b.length < 24 || !PNG_SIGNATURE.every((x, i) => b[i] === x)) return null;
  return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
}

export interface SpriteRef {
  /** a quest folder's giver, or a world npc */
  owner: 'quest' | 'npc';
  id: string;
  file: string;
}

/**
 * A spare map object for a guest quest: a terminal or battle object named cameo-<something>
 * (cameo-rack-1 in the server room) may start no quest until a cameo claims it, so a terminal
 * cameo is one new folder and no map edit (CONTRIBUTING.md).
 */
const isCameoObject = (name: string): boolean => /^cameo-[a-z0-9]+(-[a-z0-9]+)*$/.test(name) && !isNpcSlot(name);

/** Control characters other than tab, newline and carriage return (ANSI/OSC escapes start here). */
const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/;

/** Functions whose first argument names something; it must be a literal so it can be checked. */
const NAME_ARGS = new Set(['has_badge', 'has_cert', 'studied', 'host_installed', 'host_service', 'host_enabled', 'host_file_contains', 'host_exists', 'host_in_group', 'host_firewall', 'host_mode', 'host_owner', 'ansible_group', 'lv_size', 'lv_fs', 'hired', 'service', 'pods_running', 'restarted', 'flag', 'ran', 'quest', 'has_item', 'xp', 'career_path', 'session_active', 'applied_quantity', 'endpoints', 'cloud_exists', 'cloud_destroyed', 'cloud_value', 'cloud_can', 'cloud_open', 'cloud_attached', 'installed', 'ssh_login', 'release', 'promql_found', 'promql_top', 'logql_found', 'dashboard_viewed', 'alert_rule', 'alert_state', 'alert_replay', 'alert_label', 'monitor_state', 'monitor_viewed', 'logs_found', 'incident_state', 'incident_acked', 'incident_escalated']);

/** The literals a variable is compared with (on_host == "floor2"): each a machine of the scenario. */
function comparedWith(node: Node, name: string, out: string[] = []): string[] {
  if (node.kind === 'cmp') {
    if (node.left.kind === 'var' && node.left.name === name && node.right.kind === 'lit') out.push(String(node.right.value));
    if (node.right.kind === 'var' && node.right.name === name && node.left.kind === 'lit') out.push(String(node.left.value));
  }
  if (node.kind === 'not') comparedWith(node.expr, name, out);
  if (node.kind === 'logic' || node.kind === 'cmp') {
    comparedWith(node.left, name, out);
    comparedWith(node.right, name, out);
  }
  if (node.kind === 'call') node.args.forEach((a) => comparedWith(a, name, out));
  return out;
}

function callsIn(node: Node, out: { name: string; first: Node | undefined }[] = []) {
  switch (node.kind) {
    case 'call':
      out.push({ name: node.name, first: node.args[0] });
      node.args.forEach((a) => callsIn(a, out));
      break;
    case 'not':
      callsIn(node.expr, out);
      break;
    case 'logic':
    case 'cmp':
      callsIn(node.left, out);
      callsIn(node.right, out);
      break;
    default:
      break;
  }
  return out;
}

/** Ids in a cycle of "requires" edges, or [] when there is none. */
function findCycle(edges: Record<string, readonly string[]>): string[] {
  const state = new Map<string, 'open' | 'done'>();
  const stack: string[] = [];
  const visit = (id: string): string[] => {
    if (state.get(id) === 'done') return [];
    if (state.get(id) === 'open') return [...stack.slice(stack.indexOf(id)), id];
    state.set(id, 'open');
    stack.push(id);
    for (const next of has(edges, id) ? edges[id]! : []) {
      const c = visit(next);
      if (c.length > 0) return c;
    }
    stack.pop();
    state.set(id, 'done');
    return [];
  };
  for (const id of Object.keys(edges)) {
    const c = visit(id);
    if (c.length > 0) return c;
  }
  return [];
}

/** Boundary levels already trained by the validator (pure, so safe to keep): level JSON -> result. */
const BOUNDARY_CHECKED = new Map<string, { cleared: boolean; test: number }>();

const SCHEMA_FILES = ['common', 'quest', 'scenario', 'battle', 'npc', 'locale', 'roadmap', 'shop', 'map', 'packages', 'wardrobe', 'cafe', 'badges', 'certificates', 'library', 'companies', 'arcade', 'wild', 'tester', 'overlay'];
const SCHEMA_BASE = 'https://nines.invalid/schemas/';

/**
 * Words that would point at someone else's IP. Content must never need them. The second half
 * is the franchise's battle language, in English and Dutch: its "a wild ... appeared!"
 * catchphrase (also any line that opens with "A wild ...", whatever the verb), its effectiveness and fainting lines, its town leaders and its battle menu.
 * Battles say "PAGER: ..." or "Incoming: ..." instead (DESIGN.md, Battles). One scoped exception
 * (Mark, 30 Nov 2026, issue #46): the flagged lines in content/wild-encounters.yaml, accepted only
 * while the release flag wildEncounters is on (src/core/flags.ts), and still held to the rest.
 */
const WILD_PHRASES = ['\\bwilde?\\b[^!?\\n]{0,40}\\b(appear|versch(ijnt|een|enen))', '^\\s*(an?|een)\\s+wilde?\\b', '\\bversch(ijnt|een|enen)\\b[^!?\\n]{0,20}\\bwilde?\\b'];
const OTHER_DENIED = [
  'pok[eé]\\s?mon', 'pikachu', 'pok[eé]\\s?dex', 'pok[eé]\\s?ball', 'nintendo', 'game\\s?freak', 'game\\s?boy',
  "\\bit'?s\\s+(super[\\s-]?effective|not\\s+very\\s+effective)", '\\bhet\\s+is\\s+(super[\\s-]?effectief|niet\\s+erg\\s+effectief)',
  '\\bfainted\\b', 'flauwgevallen', '\\bgym\\s?leader', '\\belite\\s?four\\b', '\\btrainer\\s+battle',
  '\\bfight\\b[^\\n]{0,40}\\bbag\\b[^\\n]{0,40}\\brun\\b',
  // badges are earned at a study desk's exam (AGENTS.md rule 1, Mark's exception of 30 Nov 2026) or, since
  // 15 Dec 2026 (#160), from a Tech Leader (badges.yaml leaders): never a badge case, never a gym's badge, and
  // never the franchise's words for it (a "town leader" or "gym leader" with a badge)
  // the new-game intro (DESIGN.md, The new-game intro) is our own: never the well-known opening's mentor or lines
  'professor\\s+oak', '\\bare\\s+you\\s+a\\s+boy\\s+or\\s+a\\s+girl\\b', '\\bben\\s+je\\s+een\\s+jongen\\s+of\\s+een\\s+meisje\\b', '\\binhabited\\s+by\\s+creatures\\b',
  '\\bbadge\\s?case\\b', 'badge\\s?koffer', '\\bgym\\s?badges?\\b', '\\bbadges?\\b[^\\n]{0,30}\\b(town|gym)\\s?leaders?\\b', '\\b(town|gym)\\s?leaders?\\b[^\\n]{0,30}\\bbadges?\\b',
];
const DENIED = new RegExp([...OTHER_DENIED, ...WILD_PHRASES].join('|'), 'i');
/** Everything but the "wild ... appeared" phrase: what content/wild-encounters.yaml is still held to. */
const DENIED_BUT_WILD = new RegExp(OTHER_DENIED.join('|'), 'i');

/** Look-alike letters (Cyrillic, Greek) that would slip a name past the denylist, as Latin. */
const LOOKALIKES: Record<string, string> = {
  а: 'a', е: 'e', о: 'o', р: 'p', с: 'c', у: 'y', х: 'x', і: 'i', ј: 'j', ѕ: 's', ԁ: 'd', ӏ: 'l', к: 'k', м: 'm', т: 't', н: 'h', в: 'b',
  А: 'A', Е: 'E', О: 'O', Р: 'P', С: 'C', У: 'Y', Х: 'X', І: 'I', Ј: 'J', Ѕ: 'S', К: 'K', М: 'M', Т: 'T', Н: 'H', В: 'B',
  α: 'a', ε: 'e', ι: 'i', ο: 'o', ρ: 'p', κ: 'k', ν: 'v', τ: 't', Α: 'A', Ε: 'E', Ι: 'I', Ο: 'O', Ρ: 'P', Κ: 'K', Ν: 'N', Τ: 'T',
};

const plainText = (text: string): string =>
  text
    .normalize('NFKC')
    .replace(/[\u00AD\u200B-\u200F\u2060-\u2064\uFEFF]/g, '')
    .replace(/[\u0370-\u03FF\u0400-\u04FF\u0500-\u052F]/g, (c) => LOOKALIKES[c] ?? c);

/** True when text uses a denied name or phrase, also when hidden by invisible or look-alike characters. */
export const DENYLIST = {
  test(text: string): boolean {
    return DENIED.test(plainText(text));
  },
};

/** The denylist without the "A wild ... appeared" phrase: only for the flagged lines in
 *  content/wild-encounters.yaml, and only while the release flag is on (Mark, 30 Nov 2026). */
export const DENYLIST_BUT_WILD = {
  test(text: string): boolean {
    return DENIED_BUT_WILD.test(plainText(text));
  },
};

/**
 * Locale strings ship inside the JavaScript bundle, and tools/check-dist.mjs refuses a bundle that
 * names a network API or a remote URL. The same patterns, checked here so `npm test` catches them
 * in content before the build does. Keep in step with BANNED and the URL scan in check-dist.mjs.
 */
const DIST_REFUSES = [/\bfetch\s*\(/, /\bWebSocket\b/, /\bEventSource\b/, /\bsendBeacon\b/, /\bRTCPeerConnection\b/, /window\.open\s*\(/, /\beval\s*\(/, /\bFunction\s*\(/, /https?:\/\//];

const dirnameOf = (p: string): string => (p.lastIndexOf('/') <= 0 ? '/' : p.slice(0, p.lastIndexOf('/')));

const PLACEHOLDER = /\{([a-z0-9_]+)\}/g;
const placeholders = (s: string): string => [...s.matchAll(PLACEHOLDER)].map((m) => m[1]).sort().join(',');

/** The commands quick lines and ran() may name: the game's, and those of the release flags turned on. */
let COMMANDS: Record<string, unknown> = BASE_COMMANDS;

export function loadContent(contentDir: string, schemaDir: string, options: LoadOptions = {}): LoadResult {
  const errors: string[] = [];
  const sprites: SpriteRef[] = [];
  const tilesets: TilesetRef[] = [];
  const brand: BrandRef[] = [];
  const root = options.root ?? join(contentDir, '..');
  const rel = (p: string) => relative(join(contentDir, '..'), p);
  const err = (file: string, msg: string) => errors.push(`${rel(file)}: ${msg}`);

  const ajv = new Ajv2020({ allErrors: true, strict: true, discriminator: true });
  for (const name of SCHEMA_FILES) {
    ajv.addSchema(JSON.parse(readFileSync(join(schemaDir, `${name}.schema.json`), 'utf8')) as object);
  }

  /** `prepare`: turns the parsed data into what the schema and the checks see (scenarios: their
   *  time tokens resolved against the fixed clock). */
  function read<T>(file: string, schema: string, prepare?: (data: unknown) => unknown): T | null {
    if (!existsSync(file)) {
      err(file, 'missing');
      return null;
    }
    let data: unknown;
    const json = file.endsWith('.json');
    try {
      // maps are Tiled JSON: parsed as JSON, so a YAML file named .json is refused
      data = json ? JSON.parse(readFileSync(file, 'utf8')) : parseYaml(readFileSync(file, 'utf8'), { uniqueKeys: true, prettyErrors: true });
    } catch (e) {
      err(file, `${json ? 'JSON' : 'YAML'}: ${(e as Error).message.split('\n')[0]}`);
      return null;
    }
    const raw = readFileSync(file, 'utf8');
    if (DENYLIST.test(raw)) err(file, 'uses a name or phrase we must not use (IP rule, AGENTS.md)');
    const strings: string[] = [];
    const collect = (v: unknown): void => {
      if (typeof v === 'string') strings.push(v);
      else if (Array.isArray(v)) v.forEach(collect);
      else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) (strings.push(k), collect(x));
    };
    collect(data);
    if (strings.some((x) => CONTROL.test(x))) err(file, 'contains control characters (escape sequences are not allowed in content)');
    if (prepare) data = prepare(data);
    const validate = ajv.getSchema(`${SCHEMA_BASE}${schema}.schema.json`)!;
    if (!validate(data)) {
      for (const e of validate.errors ?? []) err(file, `${e.instancePath || '/'} ${e.message ?? 'is invalid'}`);
      return null;
    }
    return data as T;
  }

  /** Times in a scenario: tokens that resolve, and no fixed date outside a token. */
  function checkTimes(file: string, v: unknown, at: string): void {
    if (typeof v === 'string') {
      for (const b of badTokens(v)) err(file, `${at}: ${b.token}: ${b.why}`);
      // a log is the past: a time after now in one is a line from the future (a restart's
      // logs_on_success are stamped when written, so +1s there is fine)
      if (/\.logs\[\d+\]$/.test(at) || at.startsWith('files./var/log/')) {
        for (const m of v.matchAll(TIME_TOKEN)) if (m[1]!.trim().startsWith('+')) err(file, `${at}: ${m[0]} lies after now; a log only holds the past`);
      }
      const abs = absoluteDate(v);
      if (abs) err(file, `${at}: "${abs}" is a fixed date; write it relative to now (@{-1d 03:12}, @{-2h|%H:%M}, @{+30d|%Y-%m-%d}), or mark a date that really is absolute @{abs:${abs}}`);
    } else if (Array.isArray(v)) v.forEach((x, i) => checkTimes(file, x, `${at}[${i}]`));
    else if (v !== null && typeof v === 'object') {
      for (const [k, x] of Object.entries(v)) {
        checkTimes(file, k, `${at}${at ? '.' : ''}(key)`);
        checkTimes(file, x, `${at}${at ? '.' : ''}${k}`);
      }
    }
  }

  // ---- the content folder holds data only
  const allowed = [
    /^locales\/(en|nl)\.yaml$/,
    /^locales\/release\/[a-z][a-zA-Z0-9]*\/(en|nl)\.yaml$/,
    /^(roadmap|shop|packages|wardrobe|cafe|badges|certificates|library|companies|arcade|tester)\.yaml$/,
    /^wild-encounters\.yaml$/,
    /^(quests|npcs)\/[^/]+\/(quest|scenario|battle|npc)\.yaml$/,
    /^quests\/[^/]+\/release\/[a-z][a-zA-Z0-9]*\.yaml$/,
    /^(quests|npcs)\/[^/]+\/locales\/(en|nl)\.yaml$/,
    /^(quests|npcs)\/[^/]+\/[a-z0-9-]+\.png$/,
    /^maps\/[a-z0-9]+(-[a-z0-9]+)*\.json$/,
  ];
  const walk = (dir: string): string[] =>
    readdirSync(dir).flatMap((name) => {
      const p = join(dir, name);
      const st = lstatSync(p);
      if (st.isSymbolicLink()) {
        err(p, 'symbolic links are not allowed in content');
        return [];
      }
      return st.isDirectory() ? walk(p) : [p];
    });
  const allFiles = walk(contentDir);
  for (const file of allFiles) {
    const r = relative(contentDir, file).split('\\').join('/');
    if (DENYLIST.test(r)) err(file, 'the path uses a name or phrase we must not use (IP rule, AGENTS.md)');
    if (!allowed.some((re) => re.test(r))) err(file, 'unexpected file: content holds YAML, PNG sprites and Tiled JSON maps only');
  }

  // ---- release flags (src/core/flags.ts): a quest folder, an NPC folder, a map or a folder of global
  // strings marked with a release flag is in this build only while the flag is on. While it is off
  // nothing of it is read, checked or bundled, so the build ships no trace of it; the content tests
  // load the tree with every flag on as well, so flagged content is still checked.
  const release = options.release ?? RELEASE_FLAGS;
  // the status tower's betterstack command (src/sim/shell/towercli.ts) is a command of this terminal in a
  // build with the flag; the game's own table has it only there (STATUSTOWER_CLI, a build-time constant
  // that this Node-side loader does not see)
  // (and the unit tests' table always has it: leave it out explicitly when the flag is off)
  // the same for the certificate quest's openssl and certbot (src/sim/shell/tls.ts, CERT_QUEST)
  const flagged: [string, Record<string, unknown>][] = [['statustower', TOWER_CLI_COMMANDS], ['certQuest', TLS_COMMANDS]];
  COMMANDS = Object.fromEntries(Object.entries(BASE_COMMANDS).filter(([k]) => !flagged.some(([, cmds]) => has(cmds, k))));
  for (const [flag, cmds] of flagged) if (release[flag] === true) COMMANDS = { ...COMMANDS, ...cmds };
  const knownFlags = releaseFlags([]);
  /** folders and files of content this build leaves out (absolute paths) */
  const leftOut = new Set<string>();
  const flagOn = (file: string, flag: unknown): boolean => {
    if (flag === undefined) return true;
    if (typeof flag !== 'string' || !Object.hasOwn(knownFlags, flag)) {
      err(file, `release: "${String(flag)}" is not a release flag of src/core/flags.json (${Object.keys(knownFlags).join(', ')})`);
      return false;
    }
    return release[flag] === true;
  };
  for (const [kind, file] of [['quests', 'quest.yaml'], ['npcs', 'npc.yaml']] as const) {
    const dir = join(contentDir, kind);
    if (!existsSync(dir)) continue;
    for (const id of readdirSync(dir)) {
      const yaml = join(dir, id, file);
      if (!flagOn(yaml, releaseOf(yaml))) leftOut.add(join(dir, id));
    }
  }
  const mapsFolder = join(contentDir, 'maps');
  if (existsSync(mapsFolder)) for (const n of readdirSync(mapsFolder)) if (n.endsWith('.json') && !flagOn(join(mapsFolder, n), releaseOf(join(mapsFolder, n)))) leftOut.add(join(mapsFolder, n));
  const releaseLocales = join(contentDir, ...RELEASE_LOCALES.split('/'));
  const onLocales: string[] = [];
  if (existsSync(releaseLocales)) {
    for (const flag of readdirSync(releaseLocales).sort()) {
      if (flagOn(join(releaseLocales, flag), flag)) onLocales.push(join(releaseLocales, flag));
      else leftOut.add(join(releaseLocales, flag));
    }
  }
  const isLeftOut = (p: string) => [...leftOut].some((x) => p === x || p.startsWith(`${x}/`) || p.startsWith(`${x}\\`));
  const contentFiles = allFiles.filter((f) => !isLeftOut(f));

  // ---- locales
  function readLocales(dir: string): Record<LocaleId, LocaleMap> | null {
    const maps = {} as Record<LocaleId, LocaleMap>;
    for (const l of LOCALES) {
      const m = read<LocaleMap>(join(dir, `${l}.yaml`), 'locale');
      if (!m) return null;
      maps[l] = m;
    }
    const enFile = join(dir, 'en.yaml');
    for (const k of Object.keys(maps.en)) if (!has(maps.nl, k)) err(join(dir, 'nl.yaml'), `missing key "${k}"`);
    for (const k of Object.keys(maps.nl)) if (!has(maps.en, k)) err(enFile, `missing key "${k}"`);
    for (const k of Object.keys(maps.en)) {
      const nl = has(maps.nl, k) ? maps.nl[k] : undefined;
      if (nl !== undefined && placeholders(maps.en[k]!) !== placeholders(nl)) {
        err(join(dir, 'nl.yaml'), `"${k}" has placeholders {${placeholders(nl)}}, en has {${placeholders(maps.en[k]!)}}`);
      }
    }
    for (const l of LOCALES) {
      for (const [k, v] of Object.entries(maps[l])) {
        if (DENYLIST.test(v)) err(join(dir, `${l}.yaml`), `"${k}" uses a name or phrase we must not use (IP rule, AGENTS.md)`);
        const shipped = DIST_REFUSES.find((re) => re.test(v));
        if (shipped) err(join(dir, `${l}.yaml`), `"${k}" contains ${shipped}, which the scan of dist/ refuses (tools/check-dist.mjs); reword it`);
      }
    }
    return maps;
  }

  const global = readLocales(join(contentDir, 'locales'));
  // the global strings of release flags that are on (content/locales/release/<flag>), as global keys
  for (const dir of onLocales) {
    const extra = readLocales(dir);
    if (!global || !extra) continue;
    for (const l of LOCALES) {
      for (const [k, v] of Object.entries(extra[l])) {
        if (has(global[l], k)) err(join(dir, `${l}.yaml`), `"${k}" is also a key of content/locales/${l}.yaml`);
        else global[l][k] = v;
      }
    }
  }
  const roadmap = read<RoadmapSpec>(join(contentDir, 'roadmap.yaml'), 'roadmap');
  const shop = read<ShopSpec>(join(contentDir, 'shop.yaml'), 'shop');
  // a counter or an item of flagged content (a café's coffee, release flag worldMap) is in a build only while its flag is on
  if (shop) {
    const f = join(contentDir, 'shop.yaml');
    shop.shops = shop.shops.filter((x) => flagOn(f, x.release));
    shop.items = shop.items.filter((x) => flagOn(f, x.release));
    for (const x of [...shop.shops, ...shop.items]) delete x.release;
  }
  const packages = read<PackageCatalog>(join(contentDir, 'packages.yaml'), 'packages');
  if (packages) {
    const f = join(contentDir, 'packages.yaml');
    for (const [distro, d] of Object.entries(packages.distros) as [Distro, PackageCatalog['distros'][Distro]][]) {
      for (const b of d.base) if (!packages.packages[b]?.[distro]) err(f, `distros.${distro}.base: "${b}" is not a package on ${distro}`);
    }
    const shown: Record<Distro, Set<string>> = { debian: new Set(), alpine: new Set(), rhel: new Set() };
    for (const [name, p] of Object.entries(packages.packages)) {
      if (!p.debian && !p.alpine && !p.rhel) err(f, `package "${name}" is built for no distro (debian, alpine or rhel)`);
      for (const c of p.commands) if (!has(COMMANDS, c)) err(f, `package "${name}": "${c}" is not a command of this terminal (src/sim/shell)`);
      for (const distro of ['debian', 'alpine', 'rhel'] as const) {
        const n = p[distro]?.name ?? name;
        if (!p[distro]) continue;
        if (shown[distro].has(n)) err(f, `package name "${n}" is used twice on ${distro}`);
        shown[distro].add(n);
      }
    }
    // a name a build provides must not be another package's name on that distro (dnf install vim
    // is vim-enhanced; a package really called vim there would make that ambiguous)
    for (const [name, p] of Object.entries(packages.packages)) {
      for (const distro of ['debian', 'alpine', 'rhel'] as const) {
        for (const x of p[distro]?.provides ?? []) if (shown[distro].has(x) && (p[distro]?.name ?? name) !== x) err(f, `package "${name}" provides "${x}" on ${distro}, which is another package's name there`);
      }
    }
  }
  const wardrobe = read<WardrobeSpec>(join(contentDir, 'wardrobe.yaml'), 'wardrobe');
  const cafe = read<CafeSpec>(join(contentDir, 'cafe.yaml'), 'cafe');
  const badges = read<BadgesSpec>(join(contentDir, 'badges.yaml'), 'badges');
  const certificates = read<CertificatesSpec>(join(contentDir, 'certificates.yaml'), 'certificates');
  const certIds = certificates?.certificates.map((c) => c.id) ?? [];

  const library = read<LibrarySpec>(join(contentDir, 'library.yaml'), 'library');
  const companies = read<CompaniesSpec>(join(contentDir, 'companies.yaml'), 'companies');
  const arcade = read<ArcadeSpec>(join(contentDir, 'arcade.yaml'), 'arcade');
  const tester = read<TesterSpec>(join(contentDir, 'tester.yaml'), 'tester');
  // the test route's entries for flagged content are listed only while the flag is on
  if (tester) {
    const f = join(contentDir, 'tester.yaml');
    tester.places = tester.places.filter((x) => flagOn(f, x.release));
    tester.features = tester.features.filter((x) => flagOn(f, x.release));
    for (const x of [...tester.places, ...tester.features]) delete x.release;
  }
  // a title of flagged content (a Tech Leader's, release flag worldMap) is listed only while the flag is on
  if (badges) {
    const f = join(contentDir, 'badges.yaml');
    badges.titles = badges.titles.filter((x) => flagOn(f, x.release));
    for (const x of badges.titles) delete x.release;
    // a Tech Leader's badge likewise (release flag worldMap)
    if (badges.leaders) {
      badges.leaders = badges.leaders.filter((x) => flagOn(f, x.release));
      for (const x of badges.leaders) delete x.release;
    }
  }

  const needGlobal = (file: string, key: string) => {
    if (global && !has(global.en, key)) err(file, `unknown locale key "${key}" (content/locales)`);
  };
  if (roadmap) {
    const f = join(contentDir, 'roadmap.yaml');
    const ids = new Set<string>();
    for (const x of [...roadmap.towns, ...roadmap.branches, ...roadmap.paths, ...roadmap.nodes]) needGlobal(f, x.title);
    for (const b of roadmap.branches) {
      if (b.row === undefined) continue;
      const host = roadmap.branches.find((x) => x.id === b.row);
      if (!host) err(f, `branch ${b.id}: row "${b.row}" is not a branch`);
      else if (host.row !== undefined || b.row === b.id) err(f, `branch ${b.id}: row "${b.row}" must be a branch with its own row`);
    }
    for (const p of roadmap.paths) needGlobal(f, p.pitch);
    if (new Set(roadmap.paths.map((p) => p.id)).size !== roadmap.paths.length) err(f, 'duplicate path ids');
    for (const n of roadmap.nodes) {
      if (ids.has(n.id)) err(f, `duplicate node "${n.id}"`);
      ids.add(n.id);
    }
    for (const n of roadmap.nodes) for (const r of n.requires) if (!ids.has(r)) err(f, `node "${n.id}" requires unknown node "${r}"`);
  }
  if (shop) {
    const f = join(contentDir, 'shop.yaml');
    const ids = new Set(shop.items.map((i) => i.id));
    if (ids.size !== shop.items.length) err(f, 'duplicate item ids');
    for (const i of shop.items) {
      needGlobal(f, i.title);
      needGlobal(f, i.description);
      for (const r of i.requires) if (!ids.has(r)) err(f, `item "${i.id}" requires unknown item "${r}"`);
      // a consumable is bought again and again: it can only add tokens, and nothing can require it
      const kinds = Object.keys(i.effects);
      if (i.consumable && (i.effects.tokens === undefined || kinds.length !== 1)) err(f, `item "${i.id}": a consumable has exactly one effect, tokens`);
      if (!i.consumable && i.effects.tokens !== undefined) err(f, `item "${i.id}": tokens are only for consumable items`);
      // a backpack item (coffee) is bought again and again and carried for a fight; what it does is the turn layer's
      if (i.bag && (i.consumable || i.drip || kinds.length > 0)) err(f, `item "${i.id}": a backpack item has no effects here and is neither consumable nor drip`);
      if (i.bag && !BAG_ITEMS.includes(i.id)) err(f, `item "${i.id}": the turn layer has no backpack item "${i.id}" (src/battle/turns.ts BAG_ITEMS)`);
      for (const other of shop.items) if ((i.consumable || i.bag) && other.requires.includes(i.id)) err(f, `item "${other.id}" requires the consumable "${i.id}", which is never owned`);
      for (const at of shopsOf(i)) if (!shop.shops.some((x) => x.id === at)) err(f, `item "${i.id}": no shop "${at}" in shops`);
      // drip is cosmetic (DESIGN.md, Drip): a wardrobe piece, no effects, never used up
      if (i.drip) {
        const piece = wardrobe?.pieces.find((p) => p.id === i.id);
        if (wardrobe && !piece) err(f, `item "${i.id}": drip items are wardrobe pieces; content/wardrobe.yaml has no piece "${i.id}"`);
        if (piece?.free) err(f, `item "${i.id}": "${i.id}" is a free basic, it is not sold`);
        if (piece && piece.title !== i.title) err(f, `item "${i.id}": its title must be the piece's title (${piece.title})`);
        if (kinds.length > 0) err(f, `item "${i.id}": drip has no effects, it only changes how you look`);
        if (i.consumable) err(f, `item "${i.id}": drip is owned, not consumed`);
      } else if (wardrobe?.pieces.some((p) => p.id === i.id)) err(f, `item "${i.id}" is a wardrobe piece: mark it drip: true`);
    }
    const shopIds = shop.shops.map((x) => x.id);
    if (new Set(shopIds).size !== shopIds.length) err(f, 'duplicate shop ids');
    if (!shopIds.includes(HOMELAB_SHOP)) err(f, `needs the shop "${HOMELAB_SHOP}" (shop objects and items without a shop default to it)`);
    for (const x of shop.shops) {
      needGlobal(f, x.title);
      if (!shop.items.some((i) => shopsOf(i).includes(x.id))) err(f, `shop "${x.id}" sells nothing`);
    }
  }
  if (wardrobe) {
    const f = join(contentDir, 'wardrobe.yaml');
    const ids = wardrobe.pieces.map((p) => p.id);
    for (const id of new Set(ids)) if (ids.filter((x) => x === id).length > 1) err(f, `duplicate piece "${id}"`);
    for (const p of wardrobe.pieces) {
      needGlobal(f, p.title);
      needGlobal(f, p.description);
      if (p.hint_flavour) needGlobal(f, p.hint_flavour);
      if (!SHAPES[p.slot].includes(p.shape) || p.shape === 'none') err(f, `piece "${p.id}": no shape "${p.shape}" for ${p.slot} (src/core/drip.ts SHAPES)`);
    }
    for (const slot of PIECE_SLOTS) if (!wardrobe.pieces.some((p) => p.slot === slot && p.free)) err(f, `needs at least one free basic for ${slot}, so everyone can dress from the start`);
    for (const slot of PIECE_SLOTS) {
      const id = DEFAULT_OUTFIT[slot];
      const p = id === null ? undefined : wardrobe.pieces.find((x) => x.id === id);
      if (id !== null && (!p || !p.free || p.slot !== slot)) err(f, `the default outfit wears "${id}" as its ${slot}: it must be a free ${slot} piece`);
    }
  }
  if (cafe) {
    const f = join(contentDir, 'cafe.yaml');
    for (const [what, list] of [['meme', cafe.memes], ['track', cafe.tracks]] as const) {
      const ids = list.map((x) => x.id);
      for (const id of new Set(ids)) if (ids.filter((x) => x === id).length > 1) err(f, `duplicate ${what} "${id}"`);
    }
    for (const m of cafe.memes) [m.title, ...m.panels.map((p) => p.text)].forEach((k) => needGlobal(f, k));
    for (const t of cafe.tracks) {
      needGlobal(f, t.title);
      needGlobal(f, t.artist);
      try {
        if (parseNotes(t.notes).every((n) => n === null)) err(f, `track "${t.id}" is all rests`);
      } catch (e) {
        err(f, `track "${t.id}": ${(e as Error).message}`);
      }
    }
  }



  // ---- Senior Metropolis's companies and the arcade (DESIGN.md, Senior Metropolis); the
  // interviews and assignments are checked against the quests further down
  const companyIds = companies?.companies.map((c) => c.id) ?? [];
  if (companies) {
    const f = join(contentDir, 'companies.yaml');
    for (const id of new Set(companyIds)) if (companyIds.filter((x) => x === id).length > 1) err(f, `duplicate company "${id}"`);
    for (const c of companies.companies) [c.name, c.pitch, c.title].forEach((k) => needGlobal(f, k));
    const used = companies.companies.flatMap((c) => [c.interview, ...c.assignments]);
    for (const q of new Set(used)) if (used.filter((x) => x === q).length > 1) err(f, `quest "${q}" belongs to more than one company (or twice to one)`);
  }
  if (arcade) {
    const f = join(contentDir, 'arcade.yaml');
    // One-liner and Reverse (core/oneliner.ts): every puzzle's answer is run through the simulator,
    // on the tree and on the twin, and must print what the puzzle expects; every other line it
    // lists must print the same in both places; and the twin must change what the answer prints,
    // so echoing the expected text can never pass.
    const machine = { t: global ? createTranslator({ en: global.en, nl: global.nl }, 'en') : (k: string) => k, ...(packages ? { packages } : {}) };
    const checkTypedGame = (g: TypedGameSpec) => {
      const where = `game "${g.id}"`;
      if (g.puzzles.length < g.rounds) err(f, `${where} deals ${g.rounds} puzzles a run but has ${g.puzzles.length}`);
      const ids = g.puzzles.map((p) => p.id);
      for (const id of new Set(ids)) if (ids.filter((x) => x === id).length > 1) err(f, `${where}: duplicate puzzle "${id}"`);
      for (const [path, text] of Object.entries({ ...g.tree, ...g.twin })) {
        if (/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/.test(text)) err(f, `${where}: file "${path}" holds a control character`);
        const shipped = DIST_REFUSES.find((re) => re.test(text));
        if (shipped) err(f, `${where}: file "${path}" contains ${shipped}, which the scan of dist/ refuses (tools/check-dist.mjs); reword it`);
      }
      // a path that is a file and a folder at once cannot be built
      const paths = Object.keys({ ...g.tree, ...g.twin });
      for (const p of paths) if (paths.some((q) => q.startsWith(`${p}/`))) err(f, `${where}: "${p}" is a file and a folder`);
      for (const p of g.puzzles) {
        const at = `${where}, puzzle "${p.id}"`;
        if (p.task !== undefined) needGlobal(f, p.task);
        else if (g.mode === 'oneliner') err(f, `${at}: a One-liner puzzle needs a task`);
        if (g.mode === 'reverse' && !p.show) err(f, `${at}: a Reverse puzzle needs show: the input file(s)`);
        for (const s of p.show ?? []) if (!has(g.tree, s)) err(f, `${at}: shows "${s}", which is not in the tree`);
        const lines = [p.answer, ...(p.also ?? [])];
        if (new Set(lines.map((l) => l.trim().replace(/\s+/g, ' '))).size !== lines.length) err(f, `${at}: the answer and the other lines must all differ`);
        let bad = false;
        for (const v of [...lines, p.expect]) {
          if (/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/.test(v) || (v !== p.expect && v.includes('\n'))) {
            err(f, `${at}: "${v}" holds a control character`);
            bad = true;
          }
          const shipped = DIST_REFUSES.find((re) => re.test(v));
          if (shipped) {
            err(f, `${at}: "${v}" contains ${shipped}, which the scan of dist/ refuses (tools/check-dist.mjs); reword it`);
            bad = true;
          }
        }
        if (bad) continue;
        const here = runOn(g.tree, p.answer, machine).out;
        if (!sameOutput(here, expectedLines(p.expect))) err(f, `${at}: the answer prints\n${normalizeOutput(here).join('\n')}\nbut expect says\n${expectedLines(p.expect).join('\n')}`);
        if (normalizeOutput(here).length === 0) err(f, `${at}: the answer prints nothing`);
        const twin = twinFiles(g);
        const there = runOn(twin, p.answer, machine).out;
        if (sameOutput(here, there)) err(f, `${at}: the answer prints the same on the twin as on the tree, so echoing the expected text would pass; change the twin's files`);
        for (const a of p.also ?? []) {
          if (!sameOutput(runOn(g.tree, a, machine).out, here)) err(f, `${at}: "${a}" does not print what the answer prints on the tree`);
          else if (!sameOutput(runOn(twin, a, machine).out, there)) err(f, `${at}: "${a}" prints what the answer prints on the tree, but not on the twin`);
        }
      }
    };
    const gameIds = arcade.games.map((g) => g.id);
    for (const id of new Set(gameIds)) if (gameIds.filter((x) => x === id).length > 1) err(f, `duplicate game "${id}"`);
    for (const g of arcade.games) {
      [g.title, g.intro].forEach((k) => needGlobal(f, k));
      if (isTypedGame(g)) {
        checkTypedGame(g);
        continue;
      }
      if (isBoundaryGame(g)) {
        // Boundary (core/boundary.ts): every level's reference settings are trained here and must
        // clear the level within its budget, so no level is impossible
        const ids = g.levels.map((l) => l.id);
        for (const id of new Set(ids)) if (ids.filter((x) => x === id).length > 1) err(f, `game "${g.id}": duplicate level "${id}"`);
        for (const lv of g.levels) {
          needGlobal(f, lv.task);
          const r = lv.reference;
          if (r.neurons > lv.budget) err(f, `game "${g.id}", level "${lv.id}": the reference uses ${r.neurons} neurons, over the budget of ${lv.budget}`);
          // training is pure: the same level and reference give the same result, so it is kept for
          // the next load (the content tests load the tree many times)
          const key = JSON.stringify(lv);
          const got = BOUNDARY_CHECKED.get(key) ?? boundaryAttempt(lv, r, r.presses);
          BOUNDARY_CHECKED.set(key, got);
          if (!got.cleared) err(f, `game "${g.id}", level "${lv.id}": the reference settings reach a test loss of ${got.test.toFixed(3)}, not under the target ${lv.target}`);
        }
        continue;
      }
      if (g.cards.length < g.rounds) err(f, `game "${g.id}" deals ${g.rounds} cards a run but has ${g.cards.length}`);
      const cardIds = g.cards.map((c) => c.id);
      for (const id of new Set(cardIds)) if (cardIds.filter((x) => x === id).length > 1) err(f, `game "${g.id}": duplicate card "${id}"`);
      for (const c of g.cards) {
        needGlobal(f, c.task);
        const all = [c.answer, ...c.decoys];
        // four distinct buttons, one of them right
        if (new Set(all.map((x) => x.trim())).size !== all.length) err(f, `card "${c.id}": the answer and its decoys must all differ`);
        // commands ship as written: the same rules as locale strings
        for (const v of all) {
          if (/[\u0000-\u001f\u007f-\u009f]/.test(v)) err(f, `card "${c.id}": "${v}" holds a control character`);
          const shipped = DIST_REFUSES.find((re) => re.test(v));
          if (shipped) err(f, `card "${c.id}": "${v}" contains ${shipped}, which the scan of dist/ refuses (tools/check-dist.mjs); reword it`);
        }
      }
    }
  }

  // ---- badges and the library (DESIGN.md, Badges, certificates and the library); the exams and
  // the desks are checked against the quests and the maps further down
  const badgeIds = badges?.badges.map((c) => c.id) ?? [];
  /** every badge a save may hold: the desks' and the Tech Leaders' (has_badge) */
  const allBadgeIds = [...badgeIds, ...(badges?.leaders ?? []).map((c) => c.id)];
  if (badges) {
    const f = join(contentDir, 'badges.yaml');
    const ids = [...badgeIds, ...badges.titles.map((x) => x.id), ...(badges.leaders ?? []).map((x) => x.id)];
    for (const id of new Set(ids)) if (ids.filter((x) => x === id).length > 1) err(f, `duplicate badge or title id "${id}"`);
    const seals = [...badges.badges, ...(badges.leaders ?? [])].map((c) => c.seal);
    for (const x of badges.leaders ?? []) [x.title, x.description, x.where].forEach((k) => needGlobal(f, k));
    for (const n of new Set(seals)) if (seals.filter((x) => x === n).length > 1) err(f, `seal ${n} is used twice: every badge has its own picture`);
    for (const c of badges.badges) [c.title, c.description, c.where, ...c.study].forEach((k) => needGlobal(f, k));
    for (const x of badges.titles) [x.title, x.description, x.where].forEach((k) => needGlobal(f, k));
    const exams = badges.badges.map((c) => c.exam);
    for (const e of new Set(exams)) if (exams.filter((x) => x === e).length > 1) err(f, `quest "${e}" is the exam of more than one badge`);
  }
  if (certificates) {
    const f = join(contentDir, 'certificates.yaml');
    for (const key of ['id', 'name', 'exam'] as const) {
      const vals = certificates.certificates.map((c) => c[key]);
      for (const v of new Set(vals)) if (vals.filter((x) => x === v).length > 1) err(f, `${key} "${v}" is used by more than one certificate`);
    }
    for (const c of certificates.certificates) {
      [c.description, c.domains, c.where, c.modelled_on.owner].forEach((k) => needGlobal(f, k));
      if (DENYLIST.test(`${c.name} ${c.full_name}`)) err(f, `certificate "${c.id}": its name uses a name or phrase we must not use (IP rule, AGENTS.md)`);
      if (c.name.toUpperCase() === c.modelled_on.exam.toUpperCase()) err(f, `certificate "${c.id}": its name is the real exam's; ours is our own (Mark, 1 Dec 2026)`);
    }
  }  if (library) {
    const f = join(contentDir, 'library.yaml');
    const shelfIds = library.shelves.map((x) => x.id);
    for (const id of new Set(shelfIds)) if (shelfIds.filter((x) => x === id).length > 1) err(f, `duplicate shelf "${id}"`);
    const cardIds = library.shelves.flatMap((x) => [...x.books.map((b) => b.id), ...(x.nuggets ?? []).map((n) => n.id)]);
    for (const id of new Set(cardIds)) if (cardIds.filter((x) => x === id).length > 1) err(f, `duplicate book or nugget id "${id}"`);
    const magIds = library.magazines.map((x) => x.id);
    for (const id of new Set(magIds)) if (magIds.filter((x) => x === id).length > 1) err(f, `duplicate magazine "${id}"`);
    for (const shelf of library.shelves) {
      needGlobal(f, shelf.title);
      for (const b of shelf.books) {
        needGlobal(f, b.why);
        // how to get it, said truthfully: an open edition names its licence and where it is; a free
        // one says where; a paid book says neither
        if (b.access === 'open' && (b.licence === undefined || b.where === undefined)) err(f, `book "${b.id}": an open edition needs its licence and where it is`);
        if (b.access === 'free' && (b.where === undefined || b.licence !== undefined)) err(f, `book "${b.id}": free to read needs where, and no licence (it has none to name)`);
        if (b.access === 'paid' && (b.where !== undefined || b.licence !== undefined)) err(f, `book "${b.id}": a paid book has no free edition to point at (no where, no licence)`);
      }
      for (const n of shelf.nuggets ?? []) needGlobal(f, n.note);
    }
    for (const m of library.magazines) [m.headline, m.text].forEach((k) => needGlobal(f, k));
    // titles, authors and quotes ship as written: the same rules as locale strings
    const literal = library.shelves.flatMap((x) => [...x.books.flatMap((b) => [b.title, b.author, b.source, b.licence ?? '', b.where ?? '']), ...(x.nuggets ?? []).flatMap((n) => [n.quote, n.source, n.licence, n.where])]);
    for (const v of literal) {
      const shipped = DIST_REFUSES.find((re) => re.test(v));
      if (shipped) err(f, `"${v}" contains ${shipped}, which the scan of dist/ refuses (tools/check-dist.mjs); reword it`);
    }
  }

  // ---- maps: Tiled JSON, tilesets embedded, images in the repository and in ASSETS.md
  const mapsDir = join(contentDir, 'maps');
  const assetsFile = join(root, 'ASSETS.md');
  const assets = existsSync(assetsFile) ? assetRows(readFileSync(assetsFile, 'utf8')) : new Map<string, string[]>();
  const maps: MapEntry[] = [];
  const worlds = new Map<string, WorldMap>();
  const mapIds = existsSync(mapsDir) ? readdirSync(mapsDir).filter((n) => n.endsWith('.json') && !isLeftOut(join(mapsDir, n))).map((n) => n.slice(0, -5)).sort() : [];
  for (const id of mapIds) {
    const file = join(mapsDir, `${id}.json`);
    const map = read<TiledMap>(file, 'map');
    if (!map) continue;
    // a door marked with a release flag (the trail to a flagged map): while the flag is off the door
    // is left out and its tile is solid, a shut barrier with no name; while it is on, the door keeps
    // its release and the barrier drawn on its tile's props layer, which the world lifts as the map
    // opens (src/world/grid.ts closedGates), unless a preview's password keeps it shut for now
    // (src/game/previewgate.ts).
    // A release door with `barrier: none` is a way with no barrier at all (the west end of Junior Village's
    // main street onto Loopback Lane, release flag newGameIntro): while the flag is off it is only left out,
    // its tile as it was, so the map is exactly the map without it; while it is on it is open from the
    // start, also in a preview with a password. A spawn point may carry a release too (the arrival from
    // such a way): it is left out while the flag is off, and so is a terminal with a release.
    delete map.properties;
    for (const l of map.layers) {
      if (l.type !== 'objectgroup') continue;
      l.objects = l.objects.filter((o) => {
        // a door marked `unless: <flag>` is the way of a build without that flag: left out while it is on, so a
        // twin door on the same tile with `release: <flag>` can lead somewhere else (with the world map, the
        // village's main street and Medior City's west end join Uplink Road; tests/world/roads.test.ts)
        const unless = (o.properties ?? []).find((x) => x.name === 'unless')?.value;
        if (unless !== undefined) {
          if (o.type !== 'door') err(file, `object "${o.name}": unless is for a door`);
          else if ((o.properties ?? []).some((x) => x.name === 'release')) err(file, `door "${o.name}": release and unless do not go together`);
          else if (flagOn(file, unless)) return false;
        }
        const flag = (o.properties ?? []).find((x) => x.name === 'release')?.value;
        if (flag === undefined) return true;
        // a spawn point, or a terminal a flagged quest starts at (the expired certificate's rack, release
        // certQuest): left out while the flag is off, the tile as it was
        // and a café's coffee counter (a shop, release worldMap): left out while the flag is off
        if (o.type === 'spawn' || o.type === 'terminal' || o.type === 'shop') return flagOn(file, flag);
        if (o.type !== 'door') {
          err(file, `object "${o.name}": release is for a door (the way to a flagged map), a spawn point, a terminal or a shop, not a ${o.type}`);
          return true;
        }
        const on = flagOn(file, flag);
        const barrier = (o.properties ?? []).find((x) => x.name === 'barrier')?.value;
        if (barrier !== undefined && barrier !== 'none') err(file, `door "${o.name}": barrier is "none" or left out`);
        if (barrier === 'none') return on;
        const tile = objectTile(o);
        const at = tile.y * map.width + tile.x;
        if (on) {
          const props = tileLayer(map, 'props');
          if (!props || at >= props.data.length || props.data[at] === 0) err(file, `door "${o.name}": a release door needs its barrier on the props layer, for the world to lift`);
          return true;
        }
        // a twin of a door marked `unless` with this flag, on the same tile: that door is the way without the flag, so
        // the tile stays as it is
        const twin = l.objects.some((x) => x !== o && x.type === 'door' && (x.properties ?? []).some((p) => p.name === 'unless' && p.value === flag) && objectTile(x).x === tile.x && objectTile(x).y === tile.y);
        if (twin) return false;
        const solid = map.tilesets.flatMap((ts) => (ts.tiles ?? []).filter((t) => t.properties.some((x) => x.name === 'collides' && x.value === true)).map((t) => ts.firstgid + t.id))[0];
        const col = tileLayer(map, 'collision');
        if (solid === undefined || !col) err(file, `door "${o.name}": a shut release door needs a colliding tile and a collision layer`);
        else if (at < col.data.length) col.data[at] = solid;
        return false;
      });
    }
    const before = errors.length;
    const cells = map.width * map.height;

    // tile layers: known names, once each, the map's size
    const names = map.layers.map((l) => l.name);
    for (const n of new Set(names)) if (names.filter((x) => x === n).length > 1) err(file, `layer "${n}" appears twice`);
    for (const need of ['ground', 'collision', 'objects']) if (!names.includes(need as never)) err(file, `needs a layer "${need}"`);
    const tileLayers = map.layers.filter((l): l is TiledTileLayer => l.type === 'tilelayer');
    for (const l of tileLayers) {
      if (l.width !== map.width || l.height !== map.height) err(file, `layer "${l.name}" is ${l.width}x${l.height}, the map ${map.width}x${map.height}`);
      if (l.data.length !== cells) err(file, `layer "${l.name}" has ${l.data.length} tiles, the map needs ${cells}`);
    }
    if (tileLayer(map, 'collision')?.visible !== false) err(file, 'the collision layer must be hidden (visible: false)');

    // tilesets: ranges in order, the image where it says, the size it says, listed in ASSETS.md
    const ranges: { first: number; last: number; name: string }[] = [];
    for (const ts of map.tilesets) {
      const sp = ts.spacing ?? 0;
      const cols = Math.floor((ts.imagewidth + sp) / (16 + sp));
      const rows = Math.floor((ts.imageheight + sp) / (16 + sp));
      if (ts.columns !== cols || ts.tilecount !== cols * rows) err(file, `tileset "${ts.name}": a ${ts.imagewidth}x${ts.imageheight} image with spacing ${sp} has ${cols} columns and ${cols * rows} tiles`);
      for (const t of ts.tiles ?? []) if (t.id >= ts.tilecount) err(file, `tileset "${ts.name}": tile ${t.id} does not exist`);
      const prev = ranges[ranges.length - 1];
      if (prev && ts.firstgid <= prev.last) err(file, `tileset "${ts.name}" overlaps "${prev.name}" (firstgid ${ts.firstgid})`);
      ranges.push({ first: ts.firstgid, last: ts.firstgid + ts.tilecount - 1, name: ts.name });
      if (ranges.filter((r) => r.name === ts.name).length > 1) err(file, `tileset name "${ts.name}" is used twice`);
      const logical = posix.normalize(posix.join('content/maps', ts.image));
      if (logical.startsWith('../') || posix.isAbsolute(ts.image)) {
        err(file, `tileset "${ts.name}": image ${ts.image} lies outside the repository`);
        continue;
      }
      if (logical.startsWith('content/')) {
        err(file, `tileset "${ts.name}": tileset images live outside content/ (in assets/) with a row in ASSETS.md`);
        continue;
      }
      const img = join(root, ...logical.split('/'));
      if (!existsSync(img)) {
        err(file, `tileset "${ts.name}": image ${logical} not found`);
        continue;
      }
      const size = pngSize(readFileSync(img));
      if (!size) err(file, `tileset "${ts.name}": ${logical} is not a PNG`);
      else if (size.w !== ts.imagewidth || size.h !== ts.imageheight) err(file, `tileset "${ts.name}": ${logical} is ${size.w}x${size.h}, the map says ${ts.imagewidth}x${ts.imageheight}`);
      const row = assets.get(logical);
      if (!row || !row[1] || !row[3]) err(file, `tileset "${ts.name}": ${logical} has no row with a source and a licence in ASSETS.md`);
      else if (!/^CC0\b/.test(row[3])) err(file, `tileset "${ts.name}": ${logical} is licensed "${row[3]}" in ASSETS.md; tiles must be CC0`);
      tilesets.push({ map: id, name: ts.name, file: img });
    }

    // every tile id belongs to a tileset; the collision layer only uses colliding tiles
    const known = (gid: number) => ranges.some((r) => gid >= r.first && gid <= r.last);
    for (const l of tileLayers) {
      const bad = l.data.findIndex((g) => g !== 0 && !known(g & GID_MASK));
      if (bad >= 0) err(file, `layer "${l.name}": tile id ${l.data[bad]! & GID_MASK} at (${bad % map.width},${Math.floor(bad / map.width)}) is in no tileset`);
    }
    const collides = new Set<number>();
    for (const ts of map.tilesets) for (const t of ts.tiles ?? []) if (t.properties.some((x) => x.name === 'collides' && x.value === true)) collides.add(ts.firstgid + t.id);
    const col = tileLayer(map, 'collision');
    const loose = col ? col.data.findIndex((g) => g !== 0 && !collides.has(g & GID_MASK)) : -1;
    if (col && loose >= 0) err(file, `collision layer: the tile at (${loose % map.width},${Math.floor(loose / map.width)}) has no property collides: true`);

    // objects: unique names, inside the map, the right properties per type
    const objects = map.layers.flatMap((l) => (l.type === 'objectgroup' ? l.objects : []));
    const objNames = objects.map((o) => o.name);
    for (const n of new Set(objNames)) if (objNames.filter((x) => x === n).length > 1) err(file, `object name "${n}" is used twice`);
    for (const o of objects) {
      const at = objectTile(o);
      if (at.x >= map.width || at.y >= map.height) err(file, `object "${o.name}" lies outside the map`);
      const props = new Map((o.properties ?? []).map((x) => [x.name, x.value]));
      const allowed =
        o.type === 'spawn'
          ? ['facing', 'release']
          : o.type === 'door'
            ? ['to_map', 'to_point', 'facing', 'town', 'release', 'barrier', 'unless']
            : o.type === 'terminal'
              ? ['host', 'release']
              : o.type === 'sign'
                ? ['text', 'title', 'rack', 'hosts']
                : o.type === 'shop'
                  ? ['shop', 'release']
                  : o.type === 'taxi'
                    ? ['town', 'line']
                    : o.type === 'study'
                      ? ['badge']
                      : o.type === 'bookcase'
                        ? ['shelf']
                        : o.type === 'arcade'
                          ? ['game']
                          : o.type === 'lane'
                            ? ['dir', 'cars']
                            : []; // battle, wardrobe (a mirror), board (the meme board), jukebox, magazines, cab (a parked taxi): no properties
      for (const k of props.keys()) if (!allowed.includes(k)) err(file, `object "${o.name}" (${o.type}) may not have the property "${k}"`);
      if (props.has('facing') && !isFacing(props.get('facing'))) err(file, `object "${o.name}": facing must be up, down, left or right`);
      if (o.type === 'door' && (!props.has('to_map') || !props.has('to_point'))) err(file, `door "${o.name}" needs the properties to_map and to_point`);
      if (o.type === 'door' && props.has('barrier') && !props.has('release')) err(file, `door "${o.name}": barrier is for a release door`);
      // a gated door (town: medior) stays shut until the road to that town is open
      if (o.type === 'door' && props.has('town') && !(roadmap?.towns ?? []).some((t) => t.id === props.get('town'))) err(file, `door "${o.name}": town "${String(props.get('town'))}" is not a town in roadmap.yaml`);
      // a terminal names its machine (DESIGN.md, Racks and hosts)
      if (o.type === 'terminal' && typeof props.get('host') !== 'string') err(file, `terminal "${o.name}" needs the property host: the machine's host name, the same as its scenario's host`);
      if (o.type === 'sign') {
        // a sign is a rectangle on whole tiles, with something to say
        const whole = (n: number | undefined) => n !== undefined && n > 0 && n % 16 === 0;
        if (!whole(o.width) || !whole(o.height) || o.x % 16 !== 0 || o.y % 16 !== 0) err(file, `sign "${o.name}" must be a rectangle on whole tiles (x, y, width and height multiples of 16)`);
        else if ((o.x + o.width!) / 16 > map.width || (o.y + o.height!) / 16 > map.height) err(file, `sign "${o.name}" reaches outside the map`);
        const text = props.get('text');
        const title = props.get('title');
        const rack = props.get('rack');
        const hosts = props.get('hosts');
        if (rack !== undefined || hosts !== undefined) {
          if (text !== undefined || title !== undefined) err(file, `sign "${o.name}": a rack sign has rack and hosts, not text or title`);
          if (typeof rack !== 'string' || !RACK_ID.test(rack)) err(file, `sign "${o.name}": rack "${String(rack ?? '')}" must be <site>-<row><n>, e.g. JV-A3 (DESIGN.md, Racks and hosts)`);
          const list = typeof hosts === 'string' ? hostList(hosts) : [];
          if (list.length === 0) err(file, `sign "${o.name}": a rack lists the hosts in it (hosts: "web-01, web-02")`);
          for (const h of list) if (!HOST_NAME.test(h)) err(file, `sign "${o.name}": host "${h}" must be <role>-<nn>, e.g. web-01 (DESIGN.md, Racks and hosts)`);
          if (new Set(list).size !== list.length) err(file, `sign "${o.name}": a host is listed twice`);
        } else if (typeof text !== 'string') {
          err(file, `sign "${o.name}" needs a text (a locale key in content/locales), or rack and hosts for a server rack`);
        }
        for (const k of [text, title]) if (typeof k === 'string') needGlobal(file, k);
      }
      if (o.type === 'study' && (typeof props.get('badge') !== 'string' || (badges && !badgeIds.includes(String(props.get('badge')))))) err(file, `study desk "${o.name}" needs the property badge: a badge of badges.yaml`);
      if (o.type === 'bookcase' && (typeof props.get('shelf') !== 'string' || (library && !library.shelves.some((x) => x.id === props.get('shelf'))))) err(file, `bookcase "${o.name}" needs the property shelf: a shelf of library.yaml`);
      if (o.type === 'arcade' && (typeof props.get('game') !== 'string' || (arcade && !arcade.games.some((x) => x.id === props.get('game'))))) err(file, `arcade cabinet "${o.name}" needs the property game: a game of arcade.yaml`);
      if (o.type === 'shop' && props.has('shop') && shop && !shop.shops.some((x) => x.id === props.get('shop'))) err(file, `shop "${o.name}": no shop "${String(props.get('shop'))}" in shop.yaml`);
      // a parked taxi and a lane are rectangles on whole tiles; a lane is one row, with a direction
      // and a few cars (DESIGN.md, A livelier world; src/world/traffic.ts)
      if (o.type === 'cab' || o.type === 'lane') {
        const whole = (n: number | undefined) => n !== undefined && n > 0 && n % 16 === 0;
        if (!whole(o.width) || !whole(o.height) || o.x % 16 !== 0 || o.y % 16 !== 0) err(file, `${o.type} "${o.name}" must be a rectangle on whole tiles (x, y, width and height multiples of 16)`);
        else if ((o.x + o.width!) / 16 > map.width || (o.y + o.height!) / 16 > map.height) err(file, `${o.type} "${o.name}" reaches outside the map`);
      }
      if (o.type === 'lane') {
        const cars = Number(props.get('cars') ?? '1');
        if (props.get('dir') !== 'left' && props.get('dir') !== 'right') err(file, `lane "${o.name}" needs dir: left or right`);
        if (!Number.isInteger(cars) || cars < 1 || cars > MAX_CARS) err(file, `lane "${o.name}": cars must be 1 to ${MAX_CARS}`);
        else if (o.height !== 16) err(file, `lane "${o.name}" is one row of tiles high`);
        else if ((o.width ?? 0) / 16 < LANE_BASE + 3 * cars) err(file, `lane "${o.name}": ${cars} cars need a lane of at least ${LANE_BASE + 3 * cars} tiles`);
      }
      // a taxi stand belongs to the town whose map this is, so the ride follows that town's gate
      if (o.type === 'taxi') {
        const town = (roadmap?.towns ?? []).find((t) => t.id === props.get('town'));
        if (!town) err(file, `taxi "${o.name}" needs the property town: a town in roadmap.yaml`);
        else if (town.map !== id) err(file, `taxi "${o.name}": town ${town.id}'s map is ${town.map ?? 'not set'}, not ${id}; a stand stands in its own town`);
        if (props.has('line') && !has(LINES, String(props.get('line')))) err(file, `taxi "${o.name}": line "${String(props.get('line'))}" is not a line (src/core/taxi.ts LINES)`);
      }
    }
    // tile properties: collides and counter are flags, nl names a tile of the same tileset, rack_label a rack
    for (const ts of map.tilesets) {
      for (const t of ts.tiles ?? []) {
        for (const x of t.properties) {
          const ok = x.name === 'collides' || x.name === 'counter' ? typeof x.value === 'boolean' : x.name === 'nl' ? Number.isInteger(x.value) && (x.value as number) >= 0 && (x.value as number) < ts.tilecount : /^[A-Z][0-9]{1,2}$/.test(String(x.value));
          if (!ok) err(file, `tileset "${ts.name}": tile ${t.id} has a bad ${x.name} property (${String(x.value)})`);
        }
      }
    }
    // one stand per line (Ctrl+Cab, the night bus) on a map, each with the spawn point a ride arrives at
    const lineOfObject = (o: (typeof objects)[number]) => String((o.properties ?? []).find((x) => x.name === 'line')?.value ?? TAXI_LINE);
    const taxis = objects.filter((o) => o.type === 'taxi');
    for (const line of new Set(taxis.map(lineOfObject))) {
      if (taxis.filter((o) => lineOfObject(o) === line).length > 1) err(file, line === TAXI_LINE ? 'one taxi stand per map' : `one stop of line ${line} per map`);
      const arrival = LINES[line]?.arrival;
      if (arrival !== undefined && !objects.some((o) => o.name === arrival && o.type === 'spawn')) err(file, `a map with a ${line === TAXI_LINE ? 'taxi stand' : `stop of line ${line}`} needs the spawn point "${arrival}", where a ride arrives`);
    }
    // a parked taxi rides like Ctrl+Cab's stand on its map (core/taxi.ts parkedCabs), so it needs one
    if (objects.some((o) => o.type === 'cab') && !taxis.some((o) => lineOfObject(o) === TAXI_LINE && (o.properties ?? []).some((x) => x.name === 'town'))) {
      err(file, "a parked taxi (cab) rides like the map's Ctrl+Cab stand, and this map has none");
    }
    if (errors.length === before) {
      maps.push({ id, map });
      worlds.set(id, readMap(id, map));
    }
  }

  // doors lead to a spawn point in a map that exists; spawn points and doors stand on open ground
  for (const [id, w] of worlds) {
    const file = join(mapsDir, `${id}.json`);
    // a parked taxi stands on its car (solid tiles); a lane runs over open road, never over a door
    // or a person's spot, and lanes don't cross (src/world/traffic.ts: only the player stops a car)
    const laneTiles = new Set<string>();
    for (const o of w.objects) {
      if (o.type !== 'cab' && o.type !== 'lane') continue;
      for (let y = o.y; y < o.y + o.h; y++) {
        for (let x = o.x; x < o.x + o.w; x++) {
          const solid = isSolid(w, x, y);
          if (o.type === 'cab' && !solid) err(file, `cab "${o.name}": the tile (${x},${y}) is no car (a parked taxi covers its car's solid tiles)`);
          if (o.type !== 'lane') continue;
          if (solid) err(file, `lane "${o.name}" runs over the solid tile (${x},${y})`);
          const there = w.objects.find((p) => p !== o && p.x === x && p.y === y && (p.type === 'door' || isNpcSlot(p.name)));
          if (there) err(file, `lane "${o.name}" runs over ${there.type === 'door' ? 'the door' : 'the NPC slot'} "${there.name}" at (${x},${y}): cars stop only for the player`);
          if (laneTiles.has(`${x},${y}`)) err(file, `lane "${o.name}" crosses another lane at (${x},${y})`);
          laneTiles.add(`${x},${y}`);
        }
      }
    }
    for (const o of w.objects) {
      const open = !w.solid[o.y * w.width + o.x];
      if ((o.type === 'spawn' || o.type === 'door') && !open) err(file, `${o.type} "${o.name}" stands on a collision tile`);
      if (o.type !== 'door') continue;
      const target = worlds.get(o.props.to_map ?? '');
      if (!target) {
        if (!mapIds.includes(o.props.to_map ?? '')) err(file, `door "${o.name}" leads to unknown map "${o.props.to_map ?? ''}"`);
        continue;
      }
      const point = target.objects.find((x) => x.name === o.props.to_point);
      if (!point || point.type !== 'spawn') err(file, `door "${o.name}" leads to "${o.props.to_point ?? ''}", which is no spawn point in ${target.id}`);
    }
  }
  // ---- every sign is readable, every door can be entered (DESIGN.md, Signs and doors)
  const rackIds = new Map<string, string>();
  const rackHosts = new Map<string, string>();
  for (const { id, map } of maps) {
    const w = worlds.get(id);
    if (!w) continue;
    const file = join(mapsDir, `${id}.json`);
    const signs = w.objects.filter((o) => o.type === 'sign');
    const signTiles = signGids(map);
    const doorTiles = doorGids(map);
    const exitTiles = exitGids(map);
    const rackTiles = rackGids(map);
    const rackLabels = tileStrings(map, 'rack_label');
    const coveredSigns = new Set<string>();
    for (const l of map.layers) {
      if (l.type !== 'tilelayer' || l.name === 'collision') continue;
      l.data.forEach((raw, i) => {
        const gid = raw & GID_MASK;
        const x = i % map.width;
        const y = Math.floor(i / map.width);
        if (signTiles.has(gid)) {
          const over = signs.filter((s) => covers(s, x, y));
          // the café's meme board is read on its own screen (a board object), not in the dialogue box
          const board = w.objects.some((o) => (o.type === 'board' || o.type === 'ctf') && o.x === x && o.y === y);
          if (over.length === 0 && !board) err(file, `the sign tile at (${x},${y}) on layer "${l.name}" has no sign object: every sign must be readable (a sign object over it with a text in content/locales)`);
          for (const s of over) coveredSigns.add(s.name);
          const label = rackLabels.get(gid);
          if (label !== undefined && !over.some((s) => s.props.rack?.endsWith(`-${label}`))) {
            err(file, `the rack label ${label} at (${x},${y}) is not inside a rack sign for rack <site>-${label}`);
          }
        }
        if (rackTiles.has(gid) && !signs.some((s) => s.props.rack !== undefined && covers(s, x, y))) {
          err(file, `the server rack at (${x},${y}) on layer "${l.name}" has no rack sign: every rack has a label <site>-<row><n> and its hosts (rack() in tools/maps/build-maps.mjs)`);
        }
        if (doorTiles.has(gid)) {
          const door = w.objects.find((o) => o.type === 'door' && o.x === x && o.y === y);
          if (!door) {
            err(file, `the door tile at (${x},${y}) on layer "${l.name}" has no door object: every door leads into a building (or take the door out of the art)`);
            return;
          }
          // and back: the far side has a door to this map whose arrival is in front of this door
          const there = worlds.get(door.props.to_map ?? '');
          if (!there) return;
          const back = there.objects.some((o) => {
            if (o.type !== 'door' || o.props.to_map !== id) return false;
            const spot = w.objects.find((s) => s.name === o.props.to_point && s.type === 'spawn');
            return spot !== undefined && Math.abs(spot.x - x) <= 1 && Math.abs(spot.y - y) <= 1;
          });
          if (!back) err(file, `door "${door.name}" leads into ${there.id}, but no door there leads back out in front of it (a door to ${id} whose to_point is next to (${x},${y}))`);
          if (!exitTiles.has(gid)) {
            // a building's door: something inside to look at or someone to talk to, a name outside
            if (!there.objects.some((o) => o.type === 'sign' || isNpcSlot(o.name))) err(file, `door "${door.name}" leads into ${there.id}, which has nothing to look at and nobody to talk to (a sign or an NPC slot)`);
            const plate = signs.some((s) => /^sign\.[a-z0-9-]+\.label$/.test(s.props.title ?? '') && x >= s.x - 3 && x < s.x + s.w + 3 && y >= s.y - 3 && y < s.y + s.h + 3);
            if (!plate) err(file, `door "${door.name}" at (${x},${y}) has no name plate on its building (a sign titled sign.<id>.label within 3 tiles: facadeSign in tools/maps/build-maps.mjs)`);
          }
        }
      });
    }
    for (const s of signs) {
      if (!coveredSigns.has(s.name)) err(file, `sign "${s.name}" covers no sign tile: put the sign's art under it (src/world/signs.ts lists the sign tiles)`);
      const rack = s.props.rack;
      if (rack !== undefined) {
        const seen = rackIds.get(rack);
        if (seen) err(file, `rack ${rack} is also in ${seen}: every rack id is unique`);
        else rackIds.set(rack, id);
        for (const h of hostList(s.props.hosts ?? '')) {
          const where = rackHosts.get(h);
          if (where && where !== rack) err(file, `host ${h} is in rack ${rack} and in rack ${where}: a host lives in one rack`);
          else rackHosts.set(h, rack);
        }
      }
    }
    // a terminal in a rack is one of that rack's hosts
    for (const o of w.objects) {
      if (o.type !== 'terminal') continue;
      const rack = signs.find((s) => s.props.rack !== undefined && covers(s, o.x, o.y));
      if (rack && o.props.host !== undefined && !hostList(rack.props.hosts ?? '').includes(o.props.host)) {
        err(file, `terminal "${o.name}" is host ${o.props.host}, but rack ${rack.props.rack ?? ''} lists ${rack.props.hosts ?? ''}`);
      }
    }
  }

  const playerStarts = [...worlds.values()].flatMap((w) => w.objects.filter((o) => o.name === 'player-start'));
  if (mapIds.length > 0 && worlds.size === mapIds.length && playerStarts.length !== 1) errors.push(`content/maps: exactly one map needs a spawn point "player-start" (found ${playerStarts.length})`);

  // ---- conditions
  const checkExpr = (file: string, where: string, src: string, reg: Registry): void => {
    try {
      compile(src, reg);
    } catch (e) {
      err(file, `${where}: ${(e as Error).message} in: ${src}`);
    }
  };

  // Name-like arguments must be literals, and the names must exist.
  const checkNames = (file: string, src: string, reg: Registry, known: (name: string, arg: string) => string | null): void => {
    let ast: Node;
    try {
      ast = compile(src, reg).ast;
    } catch {
      return; // already reported
    }
    for (const c of callsIn(ast)) {
      if (!NAME_ARGS.has(c.name)) continue;
      if (c.first?.kind !== 'lit') {
        err(file, `${c.name}() needs a quoted name, not an expression, in: ${src}`);
        continue;
      }
      const problem = known(c.name, String(c.first.value));
      if (problem) err(file, `${c.name}("${String(c.first.value)}"): ${problem}`);
    }
  };

  // ---- sprites
  const checkSprite = (dir: string, npc: NpcSpec): string | null => {
    if (!npc.sprite) return null;
    const file = join(dir, npc.sprite.file);
    if (!existsSync(file)) {
      err(join(dir, 'npc.yaml'), `sprite ${npc.sprite.file} not found`);
      return null;
    }
    const b = readFileSync(file);
    const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
    if (b.length < 24 || !sig.every((x, i) => b[i] === x)) {
      err(file, 'not a PNG');
      return null;
    }
    const w = b.readUInt32BE(16);
    const h = b.readUInt32BE(20);
    const f = npc.sprite.frame;
    if (w !== 3 * f || h !== 4 * f) err(file, `sheet is ${w}x${h}; with ${f}px frames it must be ${3 * f}x${4 * f} (3 columns x 4 rows)`);
    return file;
  };

  // A town's map that content/maps does not have yet is planned: content written ahead of its
  // map (a town's interviews written before its map, say) may name it. Everything else about that content is
  // checked; only the map objects wait until the map lands, and the game cannot reach it before.
  const plannedMaps = new Set((roadmap?.towns ?? []).flatMap((t) => (t.map !== undefined && !mapIds.includes(t.map) ? [t.map] : [])));
  const checkMap = (file: string, map: string) => {
    if (!mapIds.includes(map) && !plannedMaps.has(map)) err(file, `unknown map "${map}" (neither in content/maps nor planned for a town in roadmap.yaml)`);
  };
  /** The object `name` in `map` must exist and have one of the types. Skipped when the map itself is broken. */
  const checkObject = (file: string, what: string, map: string, name: string, types: readonly string[]) => {
    const w = worlds.get(map);
    if (!w) return;
    const o = w.objects.find((x) => x.name === name);
    if (!o) err(file, `${what}: map ${map} has no object "${name}"`);
    else if (!types.includes(o.type)) err(file, `${what}: "${name}" in ${map} is a ${o.type}, expected ${types.join(' or ')}`);
  };

  // ---- npcs and quests
  const npcs: { npc: NpcSpec; dir: string; questId?: string }[] = [];
  const progressExprs: { file: string; src: string }[] = [];
  // a specialty town (DESIGN.md, Kraakwijk): off a career town, opened by a progress condition
  if (roadmap) {
    const f = join(contentDir, 'roadmap.yaml');
    for (const t of roadmap.towns) {
      if (t.from !== undefined) {
        const base = roadmap.towns.find((x) => x.id === t.from);
        if (!base) err(f, `town ${t.id}: from "${t.from}" is not a town`);
        else if (base.from !== undefined || base.id === t.id) err(f, `town ${t.id}: from "${t.from}" must be a town on the career road (one without from)`);
      }
      if (t.open_when === undefined) continue;
      if (t.from === undefined) err(f, `town ${t.id}: open_when is for a specialty town (with from); a career town opens with its gate battle`);
      checkExpr(f, `towns.${t.id}.open_when`, t.open_when, PROGRESS_FACTS);
      try {
        if (callsIn(compile(t.open_when, PROGRESS_FACTS).ast).some((c) => c.name === 'quest')) err(f, `town ${t.id}: open_when may not use quest(): it is read without the quest list`);
      } catch {
        // reported by checkExpr
      }
      progressExprs.push({ file: f, src: t.open_when });
    }
  }
  const progressFlags = new Set<string>();
  /** flags scenarios carry in from the save: something (an event or a dialogue choice) must set each */
  const carriedFlags: { file: string; flag: string }[] = [];
  const checkNpc = (dir: string, npc: NpcSpec, local: LocaleMap | null, questId?: string) => {
    const file = join(dir, 'npc.yaml');
    const info = npc.info;
    const infoKeys = info ? [info.title, ...info.paragraphs, info.attribution, ...(info.links ?? []).map((l) => l.text), ...(info.logo ? [info.logo.alt] : []), ...(info.card ? [info.card.title, info.card.text, info.card.link.text] : [])] : [];
    const keys = [npc.name, ...npc.dialogue.flatMap((d) => [...d.lines, ...(d.choices ?? []).flatMap((c) => [c.text, ...(c.lines ?? [])])]), ...infoKeys];
    // a keeper's info screen (src/game/ui/InfoOverlay.ts; docs/plans/grafana-observatory.md section 6)
    if ((npc.role === 'keeper') !== (info !== undefined)) err(file, 'a keeper (role: keeper) has an info screen (info), and only a keeper has one');
    if (info && questId !== undefined) err(file, 'an info screen belongs to a world npc (content/npcs), not a quest giver folder');
    if (info && npc.release === undefined && (info.logo !== undefined || (info.links ?? []).length > 0 || info.card !== undefined)) err(file, 'an info screen with a logo, links or a card is behind a release flag (release:), so a build without the flag ships none of them');
    for (const l of [...(info?.links ?? []), ...(info?.card ? [info.card.link] : [])]) {
      if (!(OUTBOUND_LINKS[npc.release ?? ''] ?? []).includes(l.url)) err(file, `info.links: ${l.url} is not a link the release flag ${npc.release ?? '(none)'} allows (OUTBOUND_LINKS in tools/content/load.ts; AGENTS.md rule 3)`);
    }
    if (info?.logo) {
      if (!(BRAND_LOGOS[npc.release ?? ''] ?? []).includes(info.logo.file)) err(file, `info.logo: ${info.logo.file} is not a logo the release flag ${npc.release ?? '(none)'} allows (BRAND_LOGOS in tools/content/load.ts; AGENTS.md rule 2)`);
      const logo = join(root, ...info.logo.file.split('/'));
      const row = assets.get(info.logo.file);
      if (!existsSync(logo)) err(file, `info.logo: ${info.logo.file} not found`);
      else {
        const svg = readFileSync(logo, 'utf8');
        // an unaltered vector logo: an SVG and nothing that runs, loads or links
        if (!/^\s*(<\?xml[^>]*>\s*)?<svg[\s>]/.test(svg)) err(file, `info.logo: ${info.logo.file} is not an SVG`);
        if (/<script|<foreignObject|\bon[a-z]+\s*=|(xlink:)?href\s*=|url\(\s*['"]?(https?:|\/\/)/i.test(svg)) err(file, `info.logo: ${info.logo.file} has a script, an event handler or a link`);
        brand.push({ npc: npc.id, file: logo });
      }
      if (!row || !row[1] || !row[3]) err(file, `info.logo: ${info.logo.file} has no row with a source and a licence in ASSETS.md`);
      if (!existsSync(join(dirname(logo), 'SOURCE.txt'))) err(file, `info.logo: no SOURCE.txt next to ${info.logo.file} (where it came from, and the terms it is used under)`);
    }
    // a dialogue choice may set a progress flag: conditions and carried flags may ask about it
    for (const d of npc.dialogue) for (const c of d.choices ?? []) if (c.set_flag) progressFlags.add(c.set_flag);
    for (const k of keys) if (local && !has(local, k)) err(file, `unknown locale key "${k}"`);
    npc.dialogue.forEach((d, i) => {
      if (d.when === undefined) return;
      checkExpr(file, `dialogue[${i}].when`, d.when, PROGRESS_FACTS);
      progressExprs.push({ file, src: d.when });
    });
    // appears: a progress condition; the NPC stands in the world only while it holds (the household
    // downstairs in the new-game intro: one of four, by the player's answers)
    if (npc.appears !== undefined) {
      checkExpr(file, 'appears', npc.appears, PROGRESS_FACTS);
      progressExprs.push({ file, src: npc.appears });
    }
    checkMap(file, npc.spawn.map);
    checkObject(file, 'spawn', npc.spawn.map, npc.spawn.slot, ['spawn']);
    if (!isNpcSlot(npc.spawn.slot)) err(file, `spawn.slot "${npc.spawn.slot}" must be npc-<n>, cameo-<n> or gate-<town>`);
    if (DENYLIST.test(npc.author.name)) err(file, 'author name uses a name we must not use (IP rule, AGENTS.md)');
    const sprite = checkSprite(dir, npc);
    if (sprite) sprites.push(questId ? { owner: 'quest', id: questId, file: sprite } : { owner: 'npc', id: npc.id, file: sprite });
    npcs.push({ npc, dir, ...(questId ? { questId } : {}) });
    return keys;
  };

  const worldNpcs: NpcSpec[] = [];
  const npcLocales: Record<LocaleId, LocaleMap> = { en: {}, nl: {} };
  const npcsDir = join(contentDir, 'npcs');
  if (existsSync(npcsDir)) {
    for (const id of readdirSync(npcsDir).sort()) {
      const dir = join(npcsDir, id);
      if (isLeftOut(dir)) continue;
      const npc = read<NpcSpec>(join(dir, 'npc.yaml'), 'npc');
      const loc = readLocales(join(dir, 'locales'));
      if (!npc) continue;
      if (npc.id !== id) err(join(dir, 'npc.yaml'), `id "${npc.id}" must equal the folder name "${id}"`);
      const used = checkNpc(dir, npc, loc?.en ?? null);
      if (loc) {
        for (const k of Object.keys(loc.en)) if (!used.includes(k)) err(join(dir, 'locales', 'en.yaml'), `unused key "${k}"`);
        for (const l of LOCALES) for (const [k, v] of Object.entries(loc[l])) npcLocales[l][npcKey(id, k)] = v;
      }
      worldNpcs.push(npc);
    }
  }

  // ---- battles: shape, references, and that the battle can be won and lost
  const STAGES = ['junior', 'medior', 'senior'];
  const gates = new Map<string, string>();
  const checkBattle = (file: string, id: string, quest: QuestSpec, b: BattleSpec, need: (file: string, key: string) => void): void => {
    [b.attacker, ...b.intro, ...b.outro.won, ...b.outro.lost, ...(b.outro.concede ?? [])].forEach((k) => need(file, k));
    // the fight's words (DESIGN.md, Battles: the fight): all optional, all locale keys
    for (const k of [b.opponent?.name, b.opponent?.meter, b.opponent?.encounter]) if (k !== undefined) need(file, k);
    // an incident's opponent is the failing system, which the attacker line (a person, a pager) does not name
    if (b.kind === 'incident' && b.opponent?.name === undefined) err(file, 'an incident names its opponent: opponent.name, the failing system (e.g. checkout-api)');
    const roundIds = b.rounds.map((r) => r.id);
    if (new Set(roundIds).size !== roundIds.length) err(file, 'round ids must be unique');
    for (const r of b.rounds) {
      const at = `round "${r.id}"`;
      r.prompt.forEach((k) => need(file, k));
      if (r.attack !== undefined) need(file, r.attack);
      // a typed command (docs/explanation/world-map.md): its reasons, and lines that are answers at all
      if (r.type === 'command') {
        need(file, r.why);
        if (r.fair_why !== undefined) need(file, r.fair_why);
        if ((r.fair ?? []).length > 0 && r.fair_why === undefined) err(file, `${at}: fair lines need fair_why, to say why they are only half right`);
        for (const line of [...r.accept, ...(r.fair ?? [])]) if (commandWords(line).length === 0) err(file, `${at}: "${line}" is no command`);
        for (const f of r.fair ?? []) if (r.accept.some((a) => sameCommand(a, f))) err(file, `${at}: "${f}" is both accepted and fair`);
        const lines = [...r.accept, ...(r.fair ?? [])];
        lines.forEach((a, n) => {
          if (lines.slice(0, n).some((b) => sameCommand(a, b))) err(file, `${at}: "${a}" says the same as a line before it (commandWords); list each way once`);
        });
        continue;
      }
      // A move label tells what a card does, never which card is right: so a round labels every
      // card or none of them (the round's own `move` or the derived one covers the rest).
      const cards: { move?: string }[] = r.type === 'order' ? r.items : r.options;
      const labelled = cards.filter((c) => c.move !== undefined).length;
      if (labelled > 0 && labelled < cards.length) err(file, `${at}: give every card a move or none (${labelled} of ${cards.length} have one), so a label never singles out an answer`);
      if (r.type !== 'order') {
        // mixed labels: a label on a best card must also be on a card that is not best
        const best = perfectAnswer(r);
        const others = new Set(r.options.filter((o) => !best.includes(o.id)).map((o) => moveOf(b.kind, r, o.id)));
        for (const id of best) {
          const m = moveOf(b.kind, r, id);
          if (!others.has(m)) err(file, `${at}: only the best answer is labelled "${m}"; a label says what a move does, never which one is right`);
        }
      }
      if (r.type === 'order') {
        const ids = r.items.map((i) => i.id);
        if (new Set(ids).size !== ids.length) err(file, `${at}: item ids must be unique`);
        r.items.forEach((i) => (need(file, i.text), need(file, i.why)));
        const ranks = r.items.map((i, n) => i.rank ?? n + 1);
        if (ranks.some((x, n) => n > 0 && x < ranks[n - 1]!)) err(file, `${at}: list the items in the right order (ranks must not go down)`);
        if (new Set(ranks).size === 1) err(file, `${at}: all items have the same rank, so there is nothing to order`);
        continue;
      }
      const ids = r.options.map((o) => o.id);
      if (new Set(ids).size !== ids.length) err(file, `${at}: option ids must be unique`);
      r.options.forEach((o) => (need(file, o.text), need(file, o.why)));
      const bests = r.options.filter((o) => o.grade === 'best').length;
      if (bests === 0) err(file, `${at}: needs an option graded best`);
      for (const o of r.options) if (o.crit && o.grade !== 'best') err(file, `${at}: option "${o.id}" is marked crit but graded ${o.grade}; only a best option can be a critical hit`);
      if (r.type === 'flaw') r.proposal.forEach((k) => need(file, k));
      if (r.type === 'clarify' && (r.pick ?? 1) >= r.options.length) err(file, `${at}: pick must be smaller than the number of options`);
      if (r.type === 'estimate') {
        need(file, r.working);
        if (bests !== 1) err(file, `${at}: exactly one range is graded best`);
        r.options.forEach((o, n) => {
          const last = n === r.options.length - 1;
          if (o.max === undefined && !last) err(file, `${at}: only the last range may leave out max`);
          if (o.max !== undefined && o.max <= o.min) err(file, `${at}: range "${o.id}" must have max above min`);
          const next = r.options[n + 1];
          if (next && o.max !== next.min) err(file, `${at}: range "${o.id}" must end where "${next.id}" starts (ranges ascend and touch)`);
        });
        const best = r.options.find((o) => o.grade === 'best');
        if (best && (r.value < best.min || (best.max !== undefined && r.value >= best.max))) err(file, `${at}: value ${r.value} is not in the range graded best`);
      }
    }
    const hintIds = (b.hints ?? []).map((h) => h.id);
    if (new Set(hintIds).size !== hintIds.length) err(file, 'hint ids must be unique');
    (b.hints ?? []).forEach((h, i) => {
      need(file, h.text);
      if (h.round !== undefined && !roundIds.includes(h.round)) err(file, `hints[${i}]: no round "${h.round}"`);
      checkExpr(file, `hints[${i}].when`, h.when, BATTLE_FACTS);
    });
    // a backdrop (DESIGN.md, The battle scene, Backdrops) is drawn only behind a fight on the battle scene
    if (b.backdrop !== undefined && !turnRulesOf(id, b)) err(file, `backdrop: only a turn-based fight plays on the battle scene; a ${b.kind} battle without a turns block has no backdrop`);
    const t = b.trigger;
    if (t.kind === 'pager') {
      checkExpr(file, 'trigger.when', t.when, PROGRESS_FACTS);
      progressExprs.push({ file, src: t.when });
    }
    if (t.kind === 'gate' && roadmap) {
      const town = roadmap.towns.find((x) => x.id === t.town);
      if (!town) err(file, `trigger: unknown town "${t.town}"`);
      else if (STAGES.indexOf(town.stage) !== STAGES.indexOf(quest.stage) + 1) err(file, `trigger: the gate to ${town.id} (${town.stage}) must be a quest of the stage before it, not ${quest.stage}`);
      if (gates.has(t.town)) err(file, `trigger: ${gates.get(t.town)} already guards the road to ${t.town}`);
      gates.set(t.town, id);
    }
    // A Tech Leader's fight (docs/explanation/world-map.md, Fair by construction): kind leader and a
    // leader block go together; the way back is a spawn point; phases fall; two misses are forgiven;
    // no single miss costs more than a third of Confidence; the leader is talked to.
    if ((b.kind === 'leader') !== (b.leader !== undefined)) err(file, 'kind leader and a leader block go together');
    if (b.leader) {
      const { retreat, phases = [] } = b.leader;
      if (!worlds.has(retreat.map)) err(file, `leader.retreat: no map "${retreat.map}"`);
      else checkObject(file, 'leader.retreat', retreat.map, retreat.point, ['spawn']);
      phases.forEach((p, n) => {
        need(file, p.line);
        if (n > 0 && p.at >= phases[n - 1]!.at) err(file, `leader.phases: list them from the highest share down (${p.at} after ${phases[n - 1]!.at})`);
      });
      const pressure = b.meters?.pressure ?? DEFAULT_METERS.pressure;
      const confidence = b.meters?.confidence ?? DEFAULT_METERS.confidence;
      const slack = leaderSlack(mainRounds(b), pressure);
      if (slack < 0) err(file, `a leader forgives two misses: the main rounds' stakes must add up to the leader's ${pressure} plus the two biggest stakes (${-slack} short)`);
      for (const r of b.rounds) if ((r.cost ?? r.stakes) * 3 > confidence) err(file, `round "${r.id}": a miss costs ${r.cost ?? r.stakes}, more than a third of Confidence ${confidence}`);
      // a leader is talked to; since M2 one may guard a town's road (a gate: Hanneke, the road to Medior City)
      if (b.trigger.kind !== 'npc' && b.trigger.kind !== 'gate') err(file, 'a leader is talked to: trigger npc or gate');
    }
    // The turn layer (src/battle/turns.ts; release flag worldMap): the opponent's moves are said and fair.
    if (b.turns) {
      // a leader's fight, an interview, and since Mark's mail of 16 Dec 2026 ("Wel moeten er daarna ook wat meer van
      // deze korte gevechten komen her en der") a short street battle on the road (kind stakeholder) with its own block
      if (!TURN_KINDS.includes(b.kind)) err(file, `turns: a ${b.kind} battle is not turn-based (only a leader's fight, an interview and a street battle are)`);
      const moveIds = b.turns.moves.map((m) => m.id);
      if (new Set(moveIds).size !== moveIds.length) err(file, 'turns.moves: ids must be unique');
      const confidence = b.meters?.confidence ?? DEFAULT_METERS.confidence;
      for (const m of b.turns.moves) {
        need(file, m.name);
        need(file, m.line);
        if (m.phase !== undefined && m.phase > 1 + (b.leader?.phases ?? []).length) err(file, `turns.moves: "${m.id}" waits for phase ${m.phase}, which this fight never reaches`);
        if (Math.round(m.power * PHASE_BOOST) * 3 > confidence) err(file, `turns.moves: "${m.id}" hits for up to ${Math.round(m.power * PHASE_BOOST)}, more than a third of Confidence ${confidence}`);
        if (b.kind !== 'leader' && (m.power > 0 || m.status === 'fatigue')) err(file, `turns.moves: "${m.id}" costs Confidence; only a leader's moves may (a fight with a pass mark must be won by a perfect play)`);
      }
      if (b.turns.moves.every((m) => (m.phase ?? 1) > 1)) err(file, 'turns.moves: the first phase needs a move');
    }
    // A turn-based fight is fair as it is played turn by turn, with the opponent's moves and without items:
    // a perfect play wins, the worst loses, and a leader forgives two complete misses wherever they fall.
    const turnRules = turnRulesOf(id, b);
    if (turnRules) {
      try {
        for (const practice of hasPractice(b) ? [false, true] : [false]) {
          const c = compileBattle(id, b, { practice });
          const version = practice ? ' in the long version' : '';
          const perfect = simulate(turnRules, c, startBattle(c), (r) => perfectAnswer(r));
          if (perfect.status !== 'won') err(file, `turn by turn, a perfect play${version} ends ${perfect.status} (Confidence ${perfect.confidence}): the opponent's moves hit too hard`);
          const worst = simulate(turnRules, c, startBattle(c), (r) => worstAnswer(r));
          if (worst.status !== 'lost') err(file, `turn by turn, the worst play${version} ends ${worst.status}`);
          if (b.leader && !practice) {
            const n = c.spec.rounds.length;
            for (let x = 0; x < n; x++) {
              for (let y = x + 1; y < n; y++) {
                const two = simulate(turnRules, c, startBattle(c), (r, i) => (i === x || i === y ? worstAnswer(r) : perfectAnswer(r)));
                if (two.status !== 'won') err(file, `turn by turn, a leader forgives two misses: misses in rounds ${x + 1} and ${y + 1} end ${two.status} (raise Confidence or soften the moves)`);
              }
            }
          }
        }
      } catch (e) {
        err(file, `cannot play turn by turn: ${(e as Error).message}`);
      }
    }
    // Short fights (Mark, 30 Nov 2026, #58): at most MAX_ROUNDS rounds, unless an exam or a boss;
    // the rest can stay as practice rounds (`extra: true`), for the long version after a win.
    const main = mainRounds(b).length;
    if (main > MAX_ROUNDS && !mayRunLong(b)) err(file, `${main} rounds; a street, NPC or quest battle has at most ${MAX_ROUNDS} (only an exam or a boss may run longer): mark the others extra: true, to keep them as practice`);
    if (main < 3) err(file, `only ${main} rounds are not extra; the first fight needs at least 3`);
    // Play it both ways: a perfect play must win, the worst play must lose; the long version too.
    try {
      for (const practice of hasPractice(b) ? [false, true] : [false]) {
        const c = compileBattle(id, b, { practice });
        const rounds = c.spec.rounds;
        const version = practice ? ' in the long version (with the extra rounds)' : '';
        for (const [how, pick, want] of [['a perfect play', perfectAnswer, 'won'], ['the worst play', worstAnswer, 'lost']] as const) {
          let st = startBattle(c);
          for (let n = 0; n < rounds.length && st.status === 'active'; n++) st = answerRound(c, st, pick(rounds[st.round]!)).state;
          if (st.status !== want) err(file, `${how}${version} ends ${st.status}; raise or lower the rounds' costs (Confidence ${c.max.confidence}, costs add up to ${rounds.reduce((x, r) => x + (r.cost ?? r.stakes), 0)}; it is won at ${c.need}% of Confidence, src/core/pass.ts)`);
        }
      }
    } catch (e) {
      err(file, `cannot start: ${(e as Error).message}`);
    }
  };

  const quests: QuestEntry[] = [];
  const questLocales: Record<LocaleId, LocaleMap> = { en: {}, nl: {} };
  const questsDir = join(contentDir, 'quests');
  const questIds = existsSync(questsDir) ? readdirSync(questsDir).filter((id) => !isLeftOut(join(questsDir, id))).sort() : [];
  for (const id of questIds) {
    const dir = join(questsDir, id);
    const qFile = join(dir, 'quest.yaml');
    const sFile = join(dir, 'scenario.yaml');
    const bFile = join(dir, 'battle.yaml');
    const questRead = read<QuestSpec>(qFile, 'quest');
    const hasScenario = existsSync(sFile);
    const hasBattle = existsSync(bFile);
    if (hasScenario && hasBattle) err(bFile, 'a quest folder has scenario.yaml (a terminal quest) or battle.yaml (a battle), not both');
    // a scenario's times are relative to the player's now (src/sim/time.ts): the checks below see
    // it resolved against the fixed clock; the bundle keeps the tokens for the game to resolve
    let rawScenario: ScenarioSpec | null = null;
    const scenario =
      hasScenario || !hasBattle
        ? read<ScenarioSpec>(sFile, 'scenario', (data) => {
            rawScenario = data as ScenarioSpec;
            checkTimes(sFile, data, '');
            return data !== null && typeof data === 'object' ? expandScenario(data as ScenarioSpec, storyDay(FIXED_CLOCK, scenarioStrings(data))) : data;
          })
        : null;
    let battle = hasBattle && !hasScenario ? read<BattleSpec>(bFile, 'battle') : null;
    let npc = existsSync(join(dir, 'npc.yaml')) ? read<NpcSpec>(join(dir, 'npc.yaml'), 'npc') : null;
    // release overlays (quests/<id>/release/<flag>.yaml, schemas/overlay.schema.json): while the flag is on,
    // their fields replace the quest's, its battle's and its giver's, and the result is checked as those are
    const overlayStrings: string[] = [];
    /** the locale keys an overlay names (texts, lines, dialogue), checked to exist in every build */
    const overlayKeys: { file: string; key: string }[] = [];
    const overlayDir = join(dir, 'release');
    let questDoc = questRead;
    if (existsSync(overlayDir)) {
      // the folder's own keys stay used too, whichever build: the overlay replaces them only while its flag is on
      const keep = (v: unknown): void => {
        if (typeof v === 'string') overlayStrings.push(v);
        else if (Array.isArray(v)) v.forEach(keep);
        else if (v && typeof v === 'object') Object.values(v).forEach(keep);
      };
      keep([questRead, battle, npc]);
      for (const name of readdirSync(overlayDir).sort()) {
        const file = join(overlayDir, name);
        const o = read<{ quest?: object; battle?: object; npc?: object }>(file, 'overlay');
        if (!o) continue;
        const collect = (v: unknown): void => {
          if (typeof v === 'string') overlayStrings.push(v);
          else if (Array.isArray(v)) v.forEach(collect);
          else if (v && typeof v === 'object') Object.values(v).forEach(collect);
        };
        collect(o);
        const keysOf = (v: unknown): string[] => (typeof v === 'string' ? [v] : Array.isArray(v) ? v.flatMap(keysOf) : v && typeof v === 'object' ? Object.values(v).flatMap(keysOf) : []);
        const oq = (o.quest ?? {}) as { title?: unknown; summary?: unknown; dialogue?: unknown };
        const ob = (o.battle ?? {}) as { opponent?: unknown; outro?: unknown; intro?: unknown };
        const on2 = (o.npc ?? {}) as { dialogue?: { lines?: unknown }[] };
        for (const key of [...keysOf(oq.title), ...keysOf(oq.summary), ...keysOf(oq.dialogue), ...keysOf(ob.opponent), ...keysOf(ob.outro), ...keysOf(ob.intro), ...(Array.isArray(on2.dialogue) ? on2.dialogue.flatMap((d) => keysOf(d.lines)) : [])]) overlayKeys.push({ file, key });
        // checked in every build (a broken overlay fails with its flag off too), applied only while its flag is on
        const on = flagOn(file, name.replace(/\.yaml$/, ''));
        const merge = <T extends object>(base: T | null, part: object | undefined, schema: string, what: string): T | null => {
          if (!part) return base;
          if (!base) {
            err(file, `${what}: this quest folder has no ${what}.yaml to change`);
            return base;
          }
          const merged = { ...base, ...part } as T;
          const validate = ajv.getSchema(`${SCHEMA_BASE}${schema}.schema.json`)!;
          if (!validate(merged)) {
            for (const e of validate.errors ?? []) err(file, `${what}${e.instancePath || '/'} ${e.message ?? 'is invalid'}`);
            return base;
          }
          return merged;
        };
        const q2 = merge(questDoc, o.quest, 'quest', 'quest');
        const b2 = merge(battle, o.battle, 'battle', 'battle');
        const n2 = merge(npc, o.npc, 'npc', 'npc');
        if (!on) continue;
        questDoc = q2;
        battle = b2;
        npc = n2;
      }
    }
    // a quest folder is flagged as a whole, by its quest.yaml; its giver cannot carry a flag of its own
    if (npc?.release !== undefined) err(join(dir, 'npc.yaml'), "release: a quest folder's release is in its quest.yaml, for the whole folder");
    const quest = questDoc;
    const loc = readLocales(join(dir, 'locales'));
    if (!quest || !loc || (!scenario && !battle)) continue;

    const used = new Set<string>();
    // an overlay's locale keys are used in every build (the strings ship; only the overlay is flagged), and must exist
    for (const k of overlayStrings) if (has(loc.en, k)) used.add(k);
    for (const { file, key } of overlayKeys) if (!has(loc.en, key)) err(file, `unknown locale key "${key}"`);
    const need = (file: string, key: string) => {
      used.add(key);
      if (!has(loc.en, key)) err(file, `unknown locale key "${key}"`);
    };

    if (quest.id !== id) err(qFile, `id "${quest.id}" must equal the folder name "${id}"`);
    if (DENYLIST.test(quest.author.name)) err(qFile, 'author name uses a name we must not use (IP rule, AGENTS.md)');
    [quest.title, quest.summary, ...quest.dialogue.offer, ...quest.dialogue.active, ...quest.dialogue.done].forEach((k) => need(qFile, k));
    for (const r of quest.requires) {
      if (r === id) err(qFile, 'a quest cannot require itself');
      else if (!questIds.includes(r)) err(qFile, `requires unknown quest "${r}"`);
    }
    const node = roadmap?.nodes.find((n) => n.id === quest.roadmap_node);
    if (roadmap && !node) err(qFile, `unknown roadmap_node "${quest.roadmap_node}"`);
    if (node && node.branch !== quest.branch) err(qFile, `roadmap_node "${node.id}" is on branch ${node.branch}, the quest on ${quest.branch}`);
    if (roadmap) for (const p of quest.paths) if (!roadmap.paths.some((x) => x.id === p)) err(qFile, `unknown path "${p}" (content/roadmap.yaml paths)`);
    // a paid hint is remembered by its locale key (core/tokens.ts), so a quest's hint texts are unique
    const hintTexts = [...(scenario?.hints ?? []), ...(battle?.hints ?? [])].map((h) => h.text);
    if (new Set(hintTexts).size !== hintTexts.length) err(hasScenario ? sFile : bFile, 'hint texts must be unique: a paid hint is remembered by its text key');
    // karma (DESIGN.md, Karma): a gate is a progress condition without quest() (requires does
    // that, and a gate that asked about quests could loop); a hustle is a terminal quest with a
    // risk, and only a hustle has one; procedures are a job's, for contractors to skip
    const kind = quest.kind ?? 'job';
    if (quest.available_when !== undefined) {
      checkExpr(qFile, 'available_when', quest.available_when, PROGRESS_FACTS);
      try {
        if (callsIn(compile(quest.available_when, PROGRESS_FACTS).ast).some((c) => c.name === 'quest')) err(qFile, 'available_when may not use quest(): list the quest under requires');
      } catch {
        // reported by checkExpr
      }
      progressExprs.push({ file: qFile, src: quest.available_when });
    }
    if (kind === 'hustle' && !scenario?.risk) err(hasScenario ? sFile : qFile, 'a hustle is a terminal quest whose scenario has a risk (DESIGN.md, Side hustles)');
    if (kind !== 'hustle' && scenario?.risk) err(sFile, `risk belongs to a hustle; this quest is a ${kind} (quest.yaml kind)`);
    if (kind !== 'job' && scenario?.objectives.some((o) => o.procedure)) err(sFile, `procedure objectives are a job's (a contractor skips them); this quest is a ${kind}`);
    if (scenario && scenario.objectives.every((o) => o.procedure)) err(sFile, 'at least one objective must not be a procedure: a contractor still has to do the work');
    if (kind === 'hustle' && (quest.reward.karma ?? 0) >= 0) err(qFile, 'a hustle costs karma: reward.karma must be negative');
    checkMap(qFile, quest.start.map);
    // a terminal quest starts at a terminal; a battle at a battle object or where its giver stands
    // a CTF square (DESIGN.md, Kraakwijk) is a terminal quest that starts at the board
    checkObject(qFile, 'start', quest.start.map, quest.start.object, quest.ctf ? ['ctf'] : hasScenario ? ['terminal'] : ['battle', 'spawn']);
    if (quest.ctf) {
      needGlobal(qFile, `ctf.category.${quest.ctf.category}`);
      if (!scenario?.ctf) err(qFile, 'a CTF square is a terminal quest whose scenario has ctf.flag');
      else if (!scenario.objectives.some((o) => o.done_when !== undefined && /\bflag_found\b/.test(o.done_when))) err(sFile, 'a CTF square is won by its flag: an objective asks flag_found');
    } else if (scenario?.ctf) err(sFile, 'ctf.flag is for a CTF square: give the quest ctf (category, points)');
    else if (scenario?.objectives.some((o) => o.done_when !== undefined && /\bflag_found\b/.test(o.done_when))) err(sFile, 'flag_found is a CTF square\'s: this machine has no flag (ctf.flag), so the objective could never be met');

    if (scenario) {
      // scenario: paths, references, conditions
      const paths = [scenario.home, scenario.cwd, ...(scenario.dirs ?? []), ...Object.keys(scenario.files ?? {}), ...scenario.mounts.map((m) => m.path)];
      for (const p of paths) if (p !== undefined && normalize(p) !== p) err(sFile, `path "${p}" is not normalised (no trailing /, . or ..)`);
      if (!scenario.mounts.some((m) => m.path === '/')) err(sFile, 'a mount for "/" is required');
      if (new Set(scenario.mounts.map((m) => m.path)).size !== scenario.mounts.length) err(sFile, 'mount paths must be unique');
      need(sFile, scenario.motd);
      // a node that takes ssh logins (src/sim/ssh.ts): its motd is the quest's, in both languages
      for (const [host, n] of Object.entries(scenario.nodes ?? {})) {
        if (n.motd !== undefined) need(sFile, n.motd);
        if (host === scenario.host) err(sFile, `node "${host}" has the name of the machine itself`);
        for (const p of [...Object.keys(n.files ?? {}), ...(n.dirs ?? [])]) if (normalize(p) !== p) err(sFile, `nodes.${host}: path "${p}" is not normalised`);
      }
      // challenge mode (DESIGN.md, Challenge mode): a goal sentence in both languages; never on a
      // certificate's exam (its clock is the test) or a hustle (a star for a side job is no star)
      if (scenario.challenge) {
        need(sFile, scenario.challenge.goal);
        if (scenario.exam) err(sFile, 'challenge: an exam is its own test; a certificate attempt has no challenge mode');
        if (kind === 'hustle') err(sFile, 'challenge: a hustle has no challenge mode (a star for a side job is no star)');
        // every objective counts in a challenge; a procedure is a step the goal sentence cannot carry
        if (scenario.objectives.some((o) => o.procedure)) err(sFile, 'challenge: procedure objectives are steps; a challenge shows only the goal');
      }
      // the motd is shown in the terminal with the machine's times: the same rules as the scenario
      for (const l of LOCALES) {
        const text = own(loc[l], scenario.motd);
        if (text !== undefined) checkTimes(join(dir, 'locales', `${l}.yaml`), text, scenario.motd);
      }
      scenario.objectives.forEach((o, i) => {
        need(sFile, o.text);
        if (o.done_when !== undefined) checkExpr(sFile, `objectives[${i}].done_when`, o.done_when, SCENARIO_FACTS);
        if (o.check) {
          for (const m of o.check.mentions ?? []) need(sFile, m.missing);
          const c = o.check.choice;
          if (c?.wrong) need(sFile, c.wrong);
          if (c && !c.accept.every((a) => c.scale.includes(a))) err(sFile, `objectives[${i}].check.choice: every accepted value must be on the scale`);
          if (normalize(o.check.file) !== o.check.file) err(sFile, `objectives[${i}].check.file is not normalised`);
        }
      });
      // sessions and carried flags: ids unique, one self, covers name carried flags
      const sessionIds = (scenario.sessions ?? []).map((x) => x.id);
      if (new Set(sessionIds).size !== sessionIds.length) err(sFile, 'session ids must be unique');
      if ((scenario.sessions ?? []).filter((x) => x.self).length > 1) err(sFile, 'at most one session is the player\'s own (self)');
      if ((scenario.sessions ?? []).some((x) => x.self && x.logout !== undefined)) err(sFile, 'the player\'s own session cannot have ended (logout)');
      const carried = (scenario.carry ?? []).map((c) => c.flag);
      for (const x of scenario.sessions ?? []) if (x.cover && !carried.includes(x.cover.flag)) err(sFile, `session ${x.id}: cover.flag "${x.cover.flag}" must be listed under carry`);
      for (const c of carried) carriedFlags.push({ file: sFile, flag: c });
      for (const c of scenario.carry ?? []) if (c.taken_flag) progressFlags.add(c.taken_flag);
      // a check must not pass on the file the scenario ships: an untouched template is not work
      scenario.objectives.forEach((o, i) => {
        if (!o.check) return;
        const f = scenario.files?.[o.check.file];
        const text = typeof f === 'string' ? f : f?.content;
        if (text !== undefined && grade(o.check, text).ok) err(sFile, `objectives[${i}].check passes on the file as shipped (${o.check.file}): the template must not count as done`);
      });
      if (scenario.carry?.some((c) => c.caught_fine !== undefined) && (quest.kind ?? 'job') !== 'hustle') err(sFile, 'caught_fine only means something on a hustle');
      (scenario.hints ?? []).forEach((h, i) => {
        need(sFile, h.text);
        checkExpr(sFile, `hints[${i}].when`, h.when, SCENARIO_FACTS);
      });
      (scenario.events ?? []).forEach((e, i) => {
        need(sFile, e.say);
        checkExpr(sFile, `events[${i}].when`, e.when, SCENARIO_FACTS);
      });
      (scenario.risk?.factors ?? []).forEach((f, i) => {
        need(sFile, f.text);
        checkExpr(sFile, `risk.factors[${i}].when`, f.when, SCENARIO_FACTS);
      });
      if (scenario.outage?.say) need(sFile, scenario.outage.say);
      for (const [name, s] of Object.entries(scenario.services ?? {})) {
        if (s.restart?.succeeds_if) checkExpr(sFile, `services.${name}.restart.succeeds_if`, s.restart.succeeds_if, SCENARIO_FACTS);
      }
      for (const [name, d] of Object.entries(scenario.deployments ?? {})) {
        if (d.restart?.succeeds_if) checkExpr(sFile, `deployments.${name}.restart.succeeds_if`, d.restart.succeeds_if, SCENARIO_FACTS);
      }
      const ids = [...scenario.objectives, ...(scenario.hints ?? []), ...(scenario.events ?? []), ...(scenario.risk?.factors ?? [])].map((x) => x.id);
      if (new Set(ids).size !== ids.length) err(sFile, 'objective, hint, event and risk factor ids must be unique');
      // packages: names from content/packages.yaml, built for the machine's distro
      if (packages) {
        const distro = scenario.distro ?? 'debian';
        for (const [what, list] of [['installed', scenario.packages?.installed ?? []], ['missing', scenario.packages?.missing ?? []]] as const) {
          for (const n of list) if (!packages.packages[n]?.[distro]) err(sFile, `packages.${what}: "${n}" is not a package on ${distro} (content/packages.yaml)`);
        }
        for (const n of scenario.packages?.missing ?? []) if (packages.packages[n]?.essential) err(sFile, `packages.missing: "${n}" is essential and always installed`);
        if (scenario.git && scenario.packages?.missing?.includes('git')) err(sFile, 'packages.missing: this machine has a git repository, so it needs git');
        if (scenario.git && distro === 'alpine' && !scenario.packages?.installed?.includes('git')) err(sFile, 'an alpine machine with a git repository lists git under packages.installed');
      }
      // quick commands: lines this terminal can parse, starting with one of its commands
      (scenario.quick ?? []).forEach((line, i) => {
        const parsed = parseLine(line);
        const first = (c: SimpleCommand) => {
          const w = c.words[0] ? literal(c.words[0]) : null;
          return w === 'sudo' ? (c.words[1] ? literal(c.words[1]) : null) : w;
        };
        // one pipeline, no lists or redirection: a tap fills the line, and it should be easy to read
        const ok = parsed.ok && parsed.steps.length === 1 && parsed.steps[0]!.pipeline.every((c) => c.redirects.length === 0) && parsed.steps.every((st) => st.pipeline.every((c) => { const w = first(c); return w !== null && has(COMMANDS, w); }));
        if (!ok) err(sFile, `quick[${i}]: "${line}" must parse as one pipeline (no ; && || or redirection), and every stage must start with a command of this terminal`);
      });
      for (const m of scenario.cluster ?? []) {
        if (normalize(m) !== m) err(sFile, `cluster manifest "${m}" is not normalised`);
        const f = scenario.files?.[m];
        const text = typeof f === 'string' ? f : f?.content;
        if (text === undefined) err(sFile, `cluster manifest ${m} must be listed under files with content`);
        else if (!manifestId(text)) err(sFile, `cluster manifest ${m} needs kind and metadata.name`);
      }
      if (scenario.git?.pipeline) {
        const pf = normalize(`${scenario.git.root}/${scenario.git.pipeline.file}`);
        const f = scenario.files?.[pf];
        if (f === undefined || (typeof f !== 'string' && f.content === undefined)) err(sFile, `pipeline file ${pf} must be listed under files with content`);
      }
      // the cloud: projects, sizes, rules and references resolve (src/sim/cloud.ts)
      const cloudIds = Object.keys(scenario.cloud?.resources ?? {});
      if (scenario.cloud) {
        const c = scenario.cloud;
        if (!Object.hasOwn(c.projects, c.project)) err(sFile, `cloud.project "${c.project}" is not one of cloud.projects`);
        for (const [rid, raw] of Object.entries(c.resources ?? {})) {
          const kind = rid.split('/')[0]!;
          const str = (k: string) => (typeof raw[k] === 'string' ? (raw[k] as string) : undefined);
          if (str('project') !== undefined && !Object.hasOwn(c.projects, str('project')!)) err(sFile, `cloud ${rid}: no project "${str('project')}"`);
          if ((kind === 'vm' || kind === 'db') && !(str('size') && Object.hasOwn(SIZES, str('size')!) && SIZES[str('size')!]!.kind === kind)) err(sFile, `cloud ${rid}: size must be a ${kind} size of the catalogue (${Object.keys(SIZES).filter((x) => SIZES[x]!.kind === kind).join(', ')})`);
          if ((kind === 'vm' || kind === 'db') && raw['state'] !== undefined && !['running', 'stopped'].includes(String(raw['state']))) err(sFile, `cloud ${rid}: state is running or stopped`);
          if (kind === 'bucket' && raw['acl'] !== undefined && !['private', 'public-read'].includes(String(raw['acl']))) err(sFile, `cloud ${rid}: acl is private or public-read`);
          for (const k of ['size', 'disk', 'storage']) if (k !== 'size' || kind === 'bucket') { const v = str(k); if (v !== undefined && !/^\d+(\.\d+)?[KMGT]?$/.test(v)) err(sFile, `cloud ${rid}: ${k} is a size such as 40G`); }
          if (kind === 'sg') for (const r of (raw['ingress'] as string[] | undefined) ?? []) if (!parseRule(r)) err(sFile, `cloud ${rid}: "${r}" is not a rule ("tcp 443 from 0.0.0.0/0")`);
          if (kind === 'role') for (const pol of (raw['policies'] as string[] | undefined) ?? []) if (!cloudIds.includes(`policy/${pol}`)) err(sFile, `cloud ${rid}: no policy/${pol}`);
          for (const g of (raw['security_groups'] as string[] | undefined) ?? []) if (!cloudIds.includes(`sg/${g}`)) err(sFile, `cloud ${rid}: no sg/${g}`);
          if (kind === 'policy' && !Array.isArray(raw['statements'])) err(sFile, `cloud ${rid}: a policy needs statements`);
        }
      }
      if (scenario.tofu) {
        const tofu = scenario.tofu;
        if (!scenario.cloud) err(sFile, 'tofu needs a cloud to work against');
        if (normalize(tofu.dir) !== tofu.dir) err(sFile, `tofu.dir "${tofu.dir}" is not normalised`);
        const tf = Object.fromEntries(Object.entries(scenario.files ?? {}).filter(([f]) => dirnameOf(f) === tofu.dir && f.endsWith('.tf')).map(([f, text]) => [f.slice(tofu.dir.length + 1), typeof text === 'string' ? text : '']));
        if (Object.keys(tf).length === 0) err(sFile, `tofu.dir ${tofu.dir} holds no .tf configuration under files`);
        // the configuration must load as OpenTofu would load it: content never ships a broken module
        for (const d of loadTofuConfig(tf).diags) err(sFile, `tofu: ${d.file ?? ''}${d.line ? ` line ${d.line}` : ''}: ${d.summary}${d.sim ? ` (${d.sim}: not simulated)` : `: ${d.detail}`}`);
        for (const [addr, v] of Object.entries(tofu.state)) {
          const rid = typeof v === 'string' ? v : v.id;
          if (!cloudIds.includes(rid)) err(sFile, `tofu.state ${addr}: ${rid} is not in the cloud`);
          const type = addr.slice(0, addr.indexOf('.'));
          if (TYPE_OF_KIND[rid.split('/')[0] as keyof typeof TYPE_OF_KIND] !== type) err(sFile, `tofu.state ${addr}: ${rid} is not a ${type}`);
        }
      }
      // names used in conditions must exist in this scenario
      const allExprs = [
        ...scenario.objectives.flatMap((o) => (o.done_when !== undefined ? [o.done_when] : [])),
        ...(scenario.hints ?? []).map((h) => h.when),
        ...(scenario.events ?? []).map((e) => e.when),
        ...(scenario.risk?.factors ?? []).map((f) => f.when),
        ...Object.values(scenario.services ?? {}).flatMap((s) => (s.restart?.succeeds_if ? [s.restart.succeeds_if] : [])),
        ...Object.values(scenario.deployments ?? {}).flatMap((d) => (d.restart?.succeeds_if ? [d.restart.succeeds_if] : [])),
        ...(scenario.case?.proven_when !== undefined ? [scenario.case.proven_when] : []),
        ...(scenario.shift?.incidents ?? []).flatMap((i) => (i.until !== undefined ? [i.until] : [])),
        ...(scenario.observability?.incidents ?? []).flatMap((i) => [i.when, i.until].filter((x): x is string => x !== undefined)),
        ...(scenario.uptime?.monitors ?? []).flatMap((m) => (m.up_when !== undefined ? [m.up_when] : [])),
      ];
      // a service a package of this machine's distro brings (httpd) may be named before it is installed
      const services = [...Object.keys(scenario.services ?? {}), ...Object.values(packages?.packages ?? {}).flatMap((p) => (p.service && p[scenario.distro ?? 'debian'] ? [p.service.name] : []))];
      const nodes = Object.keys(scenario.nodes ?? {});
      const deployments = Object.keys(scenario.deployments ?? {});
      const eventFlags = (scenario.events ?? []).flatMap((e) => (e.set_flag ? [e.set_flag] : []));
      eventFlags.forEach((f) => progressFlags.add(f));
      const flags = [...eventFlags, ...carried];
      const logins = sessionIds.length > 0 && (scenario.sessions ?? []).some((x) => x.self) ? sessionIds : [...sessionIds, 'you'];
      for (const src of allExprs) {
        // on_host is compared with a machine of this scenario: its host or one of its nodes
        try {
          for (const h of comparedWith(compile(src, SCENARIO_FACTS).ast, 'on_host')) {
            if (h !== scenario.host && !nodes.includes(h)) err(sFile, `on_host == "${h}": no such machine in this scenario (host or nodes), in: ${src}`);
          }
        } catch {
          // reported by checkExpr
        }
        checkNames(sFile, src, SCENARIO_FACTS, (name, arg) => {
          if (name === 'service' && !services.includes(arg)) return `no such service in this scenario`;
          if (name === 'pods_running' && !deployments.includes(arg)) return `no such deployment in this scenario`;
          if (name.startsWith('host_') && !nodes.includes(arg)) return `no such node in this scenario (nodes)`;
          if (name === 'ssh_login') {
            // user@host: an account the node takes ssh logins for (nodes.<host>.users)
            const at = arg.lastIndexOf('@');
            const node = at > 0 ? scenario.nodes?.[arg.slice(at + 1)] : undefined;
            if (!node) return `name an ssh login as user@host, with a host of this scenario's nodes`;
            if (!own(node.users ?? {}, arg.slice(0, at))) return `no such account on ${arg.slice(at + 1)} (nodes.${arg.slice(at + 1)}.users)`;
          }
          if (name === 'ansible_group' && !scenario.ansible) return `this scenario has no ansible project (ansible.dir)`;
          if ((name === 'lv_size' || name === 'lv_fs') && !/^[A-Za-z0-9_.+-]+\/[A-Za-z0-9_.+-]+$/.test(arg)) return `name a logical volume as vg/lv, e.g. vgdata/data`;
          if (name === 'restarted' && !services.includes(arg) && !deployments.includes(arg)) return `no such service or deployment`;
          if (name === 'flag' && !flags.includes(arg)) return `no event in this scenario sets that flag, and the scenario does not carry it`;
          if (name === 'session_active' && !logins.includes(arg)) return `no such session in this scenario`;
          if (name === 'ran' && !has(COMMANDS, arg.split(' ')[0] ?? '')) return `not a command of this terminal`;
          if (name === 'installed' && !packages?.packages[arg]?.[scenario.distro ?? 'debian']) return `no such package on ${scenario.distro ?? 'debian'} (content/packages.yaml)`;
          if ((name === 'applied_value' || name === 'applied_contains' || name === 'applied_quantity' || name === 'endpoints') && !/^[a-z]+\/[a-z0-9-]+\/[a-z0-9][a-z0-9.-]*$/.test(arg)) return `name an object as kind/namespace/name, e.g. configmap/shop/shop-api-config`;
          if (name.startsWith('cloud_') || name.startsWith('tofu_')) {
            if (!scenario.cloud) return `this scenario has no cloud`;
            if (name.startsWith('tofu_') && !scenario.tofu) return `this scenario has no tofu`;
          }
          // a resource the scenario starts with, or one the player may create (a policy) or OpenTofu may (in the configuration)
          if ((name === 'cloud_value' || name === 'cloud_open') && !cloudIds.includes(arg) && !/^[a-z]+\/[a-z0-9-]+$/.test(arg)) return `name a resource as kind/name`;
          if (name === 'cloud_attached' && !cloudIds.includes(arg.startsWith('role/') ? arg : `role/${arg}`)) return `no such role in this scenario's cloud`;
          if (name === 'cloud_can' && !cloudIds.includes(arg.startsWith('role/') ? arg : `role/${arg}`)) return `no such role in this scenario's cloud`;
          if ((name === 'cloud_exists' || name === 'cloud_destroyed' || name === 'cloud_value' || name === 'cloud_open') && !/^(bucket|vm|db|vpc|subnet|sg|role|policy)\/[a-z0-9][a-z0-9-]*$/.test(arg)) return `name a cloud resource as kind/name, e.g. bucket/customer-exports`;
          // the observability simulator's facts need its section (and logs, a dashboard, a rules folder)
          if (name.startsWith('promql_') || name.startsWith('logql_') || name.startsWith('dashboard_') || name.startsWith('alert_')) {
            const o = scenario.observability;
            if (!o) return `this scenario has no observability section`;
            if (name.startsWith('logql_') && !o.logs) return `this scenario has no logs (observability.logs)`;
            if (name === 'dashboard_viewed' && !(o.dashboard?.panels ?? []).some((p) => p.id === arg)) return `no such panel on this scenario's dashboard`;
            if ((name === 'promql_found' || name === 'promql_top') && arg !== '__name__' && !o.metrics.series.some((x) => Object.hasOwn(x.labels ?? {}, arg))) return `no series of this scenario has the label "${arg}"`;
            if (name.startsWith('alert_') && o.metrics.rules_dir === undefined) return `this scenario's metrics server has no rules folder (observability.metrics.rules_dir)`;
          }
          // the uptime simulator's facts need its section (and logs, incidents)
          if (name.startsWith('monitor_') || name.startsWith('incident_') || name === 'logs_found') {
            const u = scenario.uptime;
            if (!u) return `this scenario has no uptime section`;
            if (name.startsWith('monitor_') && !u.monitors.some((m) => m.id === arg)) return `no such monitor in this scenario (uptime.monitors)`;
            if (name.startsWith('incident_') && !(u.incidents ?? []).some((i) => i.id === arg)) return `no such incident in this scenario (uptime.incidents)`;
            if (name === 'logs_found' && !u.logs) return `this scenario has no logs (uptime.logs)`;
          }
          return null;
        });
      }
      // a whodunit (DESIGN.md, The tape case): the culprit is a suspect; each suspect has a name that
      // accuse can tell apart; its facts need a case
      if (scenario.case) {
        const c = scenario.case;
        const lower = c.suspects.map((s) => s.trim().replace(/\s+/g, ' ').toLowerCase());
        if (!lower.includes(c.culprit.trim().replace(/\s+/g, ' ').toLowerCase())) err(sFile, `case.culprit "${c.culprit}" is not one of case.suspects`);
        if (new Set(lower).size !== lower.length) err(sFile, 'case.suspects: two suspects have the same name');
        const texts = Object.values(scenario.files ?? {}).map((f) => (typeof f === 'string' ? f : (f.content ?? '')));
        for (const s of c.suspects) if (!texts.some((f) => f.includes(s))) err(sFile, `case.suspects: "${s}" is in no file of this machine; the player could never find that name`);
      }
      for (const src of allExprs) {
        if (!scenario.observability && /\b(promql_queries|promql_errors|logql_limited)\b/.test(src)) err(sFile, `${src}: this scenario has no observability section`);
        if (!scenario.uptime?.logs && /\b(log_searches|logs_limited)\b/.test(src)) err(sFile, `${src}: this scenario has no uptime logs`);
        if (!scenario.uptime?.statuspage && /\bstatuspage_[a-z_]+\b/.test(src)) err(sFile, `${src}: this scenario has no status page (uptime.statuspage)`);
        // alert_replay's second argument is a dataset of observability.replay
        for (const m of src.matchAll(/\bpromql_found\s*\(\s*"([^"]*)"\s*,\s*"([^"]*)"\s*\)/g)) if (scenario.observability && !scenario.observability.metrics.series.some((x) => x.labels?.[m[1]!] === m[2])) err(sFile, `promql_found("${m[1]}", "${m[2]}"): no series of this scenario has ${m[1]}="${m[2]}"`);
        for (const m of src.matchAll(/\balert_replay\s*\(\s*"[^"]*"\s*,\s*"([^"]*)"\s*\)/g)) if (!Object.hasOwn(scenario.observability?.replay ?? {}, m[1]!)) err(sFile, `alert_replay(..., "${m[1]}"): no such dataset in observability.replay`);
        if (!scenario.case && /\b(case_solved|accusations)\b/.test(src)) err(sFile, `${src}: this scenario has no case`);
        if (!scenario.shift && /\b(shift_minute|shift_up|shift_full)\b/.test(src)) err(sFile, `${src}: this scenario has no shift`);
      }
      // a chaos shift (DESIGN.md, The chaos shift): a Service the cluster runs, incidents in the
      // shift's minutes, each one kind, each broken Deployment with a way back
      if (scenario.shift) {
        const sh = scenario.shift;
        const [, svcNs, svcName] = sh.service.split('/');
        const runs = (scenario.cluster ?? []).some((raw) => {
          const f = scenario.files?.[normalize(raw)];
          const text = typeof f === 'string' ? f : (f?.content ?? '');
          const id = manifestId(text);
          return id?.kind === 'Service' && id.name === svcName && (id.namespace ?? 'default') === svcNs;
        });
        if (!runs) err(sFile, `shift.service "${sh.service}": the cluster runs no such Service (scenario cluster)`);
        // the Service must select a Deployment of this scenario, or "all replicas" means nothing
        const svcText = (scenario.cluster ?? []).map((raw) => scenario.files?.[normalize(raw)]).map((f) => (typeof f === 'string' ? f : (f?.content ?? ''))).find((t) => manifestId(t)?.kind === 'Service' && manifestId(t)?.name === svcName);
        const app = svcText ? /selector:\s*\n\s+app:\s*([a-z0-9-]+)/.exec(svcText)?.[1] : undefined;
        if (runs && (!app || !deployments.includes(app) || (scenario.deployments?.[app]?.namespace ?? 'default') !== svcNs)) err(sFile, `shift.service "${sh.service}" selects no deployment of this scenario in its namespace`);
        const ids = sh.incidents.map((i) => i.id);
        if (new Set(ids).size !== ids.length) err(sFile, 'shift.incidents: ids must be unique');
        sh.incidents.forEach((inc, i) => {
          const at = `shift.incidents[${i}]`;
          need(sFile, inc.say);
          if (inc.at >= sh.minutes) err(sFile, `${at}: at ${inc.at} leaves no minute of the shift (${sh.minutes}) to score it`);
          if ((inc.node_down !== undefined) === (inc.deployment !== undefined)) err(sFile, `${at}: exactly one of node_down or deployment`);
          const workers = NODES.filter((n) => n.role !== 'control-plane').map((n) => n.name as string);
          if (inc.node_down !== undefined && !workers.includes(inc.node_down)) err(sFile, `${at}: node_down "${inc.node_down}" is no worker of the cluster (${workers.join(', ')})`);
          if (inc.node_down !== undefined && (inc.status || inc.last_state || inc.rollout || inc.logs || inc.until)) err(sFile, `${at}: a node incident takes only node_down`);
          if (inc.deployment !== undefined) {
            if (!deployments.includes(inc.deployment)) err(sFile, `${at}: no deployment "${inc.deployment}" in this scenario`);
            if (!inc.rollout && inc.until === undefined) err(sFile, `${at}: a broken deployment needs until (or a rollout, which an undo reverts): nothing would ever heal it`);
            if (inc.rollout && inc.until !== undefined) err(sFile, `${at}: a bad rollout heals by an undo or an apply; until would be ignored`);
            if (inc.until !== undefined) checkExpr(sFile, `${at}.until`, inc.until, SCENARIO_FACTS);
          }
        });
      }
      // the observability simulator (ARCHITECTURE.md, The observability simulator): every panel and
      // incident is something it can run, every effect touches a series that is there
      if (scenario.observability) {
        const o = scenario.observability;
        const series = new Set(o.metrics.series.map((x) => x.metric));
        o.metrics.series.forEach((x, i) => {
          const at = `observability.metrics.series[${i}]`;
          if (x.type === 'counter' && x.rate === undefined) err(sFile, `${at}: a counter needs a rate`);
          if (x.type === 'gauge' && x.value === undefined) err(sFile, `${at}: a gauge needs a value`);
          if (x.type === 'histogram' && (x.rate === undefined || x.buckets === undefined || x.p50 === undefined || x.p99 === undefined)) err(sFile, `${at}: a histogram needs a rate, buckets, p50 and p99`);
          if (x.buckets && x.buckets.some((b, k) => k > 0 && b <= x.buckets![k - 1]!)) err(sFile, `${at}: buckets must go up`);
          if (x.p50 !== undefined && x.p99 !== undefined && x.p99 < x.p50) err(sFile, `${at}: p99 is below p50`);
        });
        const keys = o.metrics.series.map((x) => `${x.metric}${JSON.stringify(Object.entries(x.labels ?? {}).sort())}`);
        for (const k of new Set(keys)) if (keys.filter((x) => x === k).length > 1) err(sFile, `observability.metrics.series: two series with the same metric and labels (${k})`);
        if (o.metrics.rules_dir !== undefined && normalize(o.metrics.rules_dir) !== o.metrics.rules_dir) err(sFile, `observability.metrics.rules_dir "${o.metrics.rules_dir}" is not normalised`);
        const panelIds = (o.dashboard?.panels ?? []).map((p) => p.id);
        if (new Set(panelIds).size !== panelIds.length) err(sFile, 'observability.dashboard.panels: ids must be unique');
        (o.dashboard?.panels ?? []).forEach((p, i) => {
          try {
            parsePromQL(p.expr);
          } catch (e) {
            err(sFile, `observability.dashboard.panels[${i}] (${p.id}): ${(e as Error).message}`);
          }
        });
        const effects = [...(o.incidents ?? []).flatMap((x) => x.effects ?? []), ...Object.values(o.replay ?? {}).flatMap((x) => x.effects ?? [])];
        for (const e of effects) {
          if (!series.has(e.metric)) err(sFile, `observability: an effect changes "${e.metric}", which is no series of observability.metrics`);
          else if (!o.metrics.series.some((x) => x.metric === e.metric && Object.entries(e.labels ?? {}).every(([k, v]) => x.labels?.[k] === v))) err(sFile, `observability: an effect on "${e.metric}" with labels ${JSON.stringify(e.labels ?? {})} matches no series`);
        }
        // nothing may make the game loop for ever or generate millions of lines: steps of 1s or more,
        // at most OBS_MAX_LINES lines per log line, series and replays within the retention
        for (const l of (o.incidents ?? []).flatMap((x) => x.logs ?? [])) if ((parsePromDuration(l.every) ?? 0) < 1) err(sFile, `observability: an incident's log line every ${l.every}; the shortest is 1s`);
        for (const l of (o.logs?.streams ?? []).flatMap((x) => x.lines)) {
          if (l.every === undefined) continue;
          const every = parsePromDuration(l.every) ?? 0;
          // the span up to when the terminal opens; an ongoing line adds a few per command after that
          const lines = Math.floor(Math.max(0, relTime(l.to, 0) - relTime(l.from, -3600)) / Math.max(every, 1));
          if (every < 1) err(sFile, `observability: a log line every ${l.every}; the shortest is 1s`);
          else if (lines > OBS_MAX_LINES) err(sFile, `observability: a log line every ${l.every} makes ${lines} lines; at most ${OBS_MAX_LINES}`);
        }
        for (const x of o.metrics.series) if (relTime(x.from, 0) < -RETENTION) err(sFile, `observability: series ${x.metric} starts before the retention of ${RETENTION / 86400} days`);
        for (const [id, w] of Object.entries(o.replay ?? {})) if ((parsePromDuration(w.duration) ?? 0) > REPLAY_MAX) err(sFile, `observability.replay.${id}: a replay window is at most ${REPLAY_MAX / 86400} days`);
        // a panel shows something: evaluated at the terminal's opening it has data (catches a misspelt metric or label)
        const src = seriesSource(o);
        (o.dashboard?.panels ?? []).forEach((p, i) => {
          try {
            const v = queryPromQL(p.expr, src, 0);
            if ((v.type === 'vector' && v.samples.length === 0) || (v.type === 'scalar' && Number.isNaN(v.value))) err(sFile, `observability.dashboard.panels[${i}] (${p.id}): shows no data when the terminal opens (a metric or label that is not there?)`);
          } catch {
            // a parse error is reported above
          }
        });
        const incIds = (o.incidents ?? []).map((x) => x.id);
        if (new Set(incIds).size !== incIds.length) err(sFile, 'observability.incidents: ids must be unique');
        (o.incidents ?? []).forEach((inc, i) => {
          const at = `observability.incidents[${i}]`;
          if (inc.say !== undefined) need(sFile, inc.say);
          if (inc.when !== undefined) checkExpr(sFile, `${at}.when`, inc.when, SCENARIO_FACTS);
          if (inc.until !== undefined) checkExpr(sFile, `${at}.until`, inc.until, SCENARIO_FACTS);
          if (inc.when !== undefined && inc.since !== undefined) err(sFile, `${at}: since is for an incident already going on (no when); this one starts when its condition holds`);
          if (inc.when === undefined && inc.after !== undefined) err(sFile, `${at}: after counts from when; this incident has none`);
          if (inc.when === undefined && inc.say !== undefined) err(sFile, `${at}: say is said when an incident starts; this one is already going on when the terminal opens`);
          for (const f of Object.keys(inc.files ?? {})) if (normalize(f) !== f) err(sFile, `${at}.files: path "${f}" is not normalised`);
          if ((inc.logs ?? []).length > 0 && !o.logs) err(sFile, `${at}: logs need observability.logs`);
        });
        for (const [id, w] of Object.entries(o.replay ?? {})) for (const e of w.effects ?? []) if (e.from === undefined) err(sFile, `observability.replay.${id}: an effect in a replay window says when it starts (from, an offset into the window)`);
      }
      // the uptime simulator (ARCHITECTURE.md, The uptime simulator): monitors, logs, incidents and the
      // status page name each other by id
      if (scenario.uptime) {
        const u = scenario.uptime;
        const ids = u.monitors.map((m) => m.id);
        if (new Set(ids).size !== ids.length) err(sFile, 'uptime.monitors: ids must be unique');
        u.monitors.forEach((m, i) => {
          if (m.up_when !== undefined) checkExpr(sFile, `uptime.monitors[${i}].up_when`, m.up_when, SCENARIO_FACTS);
          if (m.down_since !== undefined && !m.down_since.startsWith('-')) err(sFile, `uptime.monitors[${i}] (${m.id}): down_since is a time before the terminal opens, as in -6m`);
          if (m.paused !== undefined && (m.down_since !== undefined || m.up_when !== undefined)) err(sFile, `uptime.monitors[${i}] (${m.id}): a paused monitor checks nothing (no down_since, no up_when)`);
        });
        (u.logs ?? []).forEach((l, i) => {
          for (const k of Object.keys(l.fields ?? {})) if (['source', 'level', 'message'].includes(k)) err(sFile, `uptime.logs[${i}]: the field "${k}" is built in; name yours differently`);
          if (l.while_down !== undefined && !ids.includes(l.while_down)) err(sFile, `uptime.logs[${i}]: while_down "${l.while_down}" is no monitor of uptime.monitors`);
          if ((l.at === undefined) === (l.every === undefined)) err(sFile, `uptime.logs[${i}]: a line has either at (one line) or every (a line every so often)`);
          if (l.at !== undefined && (l.from !== undefined || l.to !== undefined)) err(sFile, `uptime.logs[${i}]: from and to are for a line with every`);
          if (l.every !== undefined && (parsePromDuration(l.every) ?? 0) < 5) err(sFile, `uptime.logs[${i}]: a line every ${l.every}; the shortest is 5s`);
        });
        const incIds = (u.incidents ?? []).map((x) => x.id);
        if (new Set(incIds).size !== incIds.length) err(sFile, 'uptime.incidents: ids must be unique');
        (u.incidents ?? []).forEach((inc, i) => {
          const m = u.monitors.find((x) => x.id === inc.monitor);
          if (!m) err(sFile, `uptime.incidents[${i}]: monitor "${inc.monitor}" is no monitor of uptime.monitors`);
          else if (m.down_since === undefined) err(sFile, `uptime.incidents[${i}]: an incident is open when the terminal opens, so its monitor is down then (down_since)`);
          if (inc.say !== undefined) need(sFile, inc.say);
          if (inc.say !== undefined && inc.escalate_after === undefined) err(sFile, `uptime.incidents[${i}]: say is said when it escalates; give escalate_after`);
          if (inc.resolved_say !== undefined) need(sFile, inc.resolved_say);
          if (inc.resolved_say !== undefined && inc.auto_resolve !== true) err(sFile, `uptime.incidents[${i}]: resolved_say is said when it resolves itself; give auto_resolve: true`);
          if (inc.auto_resolve === true && m && m.up_when === undefined) err(sFile, `uptime.incidents[${i}]: auto_resolve needs its monitor "${m.id}" to come back up (up_when)`);
        });
        for (const [i, c] of (u.statuspage?.components ?? []).entries()) if (c.monitor !== undefined && !ids.includes(c.monitor)) err(sFile, `uptime.statuspage.components[${i}]: monitor "${c.monitor}" is no monitor of uptime.monitors`);
        // a status report names a component by its resource ID (its name in lower case, src/sim/uptime.ts resourceId)
        const resIds = (u.statuspage?.components ?? []).map((c) => c.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'resource');
        if (new Set(resIds).size !== resIds.length) err(sFile, `uptime.statuspage.components: two names give the same resource ID (${resIds.join(', ')}); name them apart`);
      }
      // the ops bot (DESIGN.md, The ops bot): its config is a file and its inbox a folder of this
      // machine; its facts need it
      if (scenario.opsbot) {
        const o = scenario.opsbot;
        if (scenario.files?.[o.config] === undefined) err(sFile, `opsbot.config "${o.config}" is not a file of this machine`);
        const inboxed = Object.keys(scenario.files ?? {}).some((f) => f.startsWith(`${o.inbox}/`)) || (scenario.dirs ?? []).includes(o.inbox);
        if (!inboxed) err(sFile, `opsbot.inbox "${o.inbox}" is not a folder of this machine`);
      }
      for (const src of allExprs) {
        if (!scenario.opsbot && /\bopsbot_[a-z_]+\b/.test(src)) err(sFile, `${src}: this scenario has no opsbot`);
      }
      // a browser's localStorage (DESIGN.md, Where did my save go?): its facts need one, and name a browser and
      // an origin it has (a key may be one the player sets later)
      for (const src of allExprs) {
        if (!scenario.browser && /\bstorage_(read|value)\b/.test(src)) err(sFile, `${src}: this scenario has no browser`);
        else if (scenario.browser) {
          for (const m of src.matchAll(/\bstorage_(?:read|value)\(\s*["']([^"']*)["']\s*,\s*["']([^"']*)["']/g)) {
            const origins = Object.hasOwn(scenario.browser, m[1]!) ? scenario.browser[m[1]!] : undefined;
            if (!origins) err(sFile, `${src}: this machine has no browser "${m[1]}"`);
            else if (!Object.hasOwn(origins, m[2]!)) err(sFile, `${src}: browser "${m[1]}" has no origin "${m[2]}"`);
          }
        }
      }
      // the cloud's variables (no argument to check above) need a cloud too
      for (const src of allExprs) {
        if (!scenario.cloud && /\b(cloud_bill|cloud_budget|tofu_pending|tofu_drift)\b/.test(src)) err(sFile, `${src}: this scenario has no cloud`);
        else if (!scenario.tofu && /\b(tofu_pending|tofu_drift)\b/.test(src)) err(sFile, `${src}: this scenario has no tofu`);
      }
      // the machine must make sense: nothing below a file, home and cwd are directories
      const filePaths = new Set(Object.keys(scenario.files ?? {}));
      for (const p of [...filePaths, ...(scenario.dirs ?? []), ...scenario.mounts.map((m) => m.path), ...(scenario.git ? [scenario.git.root] : []), scenario.home, scenario.cwd ?? scenario.home]) {
        for (let a = dirnameOf(p); a !== '/'; a = dirnameOf(a)) {
          if (filePaths.has(a)) err(sFile, `"${p}" lies below the file "${a}"`);
        }
      }
      for (const p of [scenario.home, scenario.cwd]) if (p !== undefined && filePaths.has(p)) err(sFile, `"${p}" must be a directory, it is a file`);
      // the whole thing must start
      try {
        createSession(scenario, { t: (k) => k, ...(packages ? { packages } : {}) });
      } catch (e) {
        err(sFile, `cannot start: ${(e as Error).message}`);
      }
    }
    if (battle) checkBattle(bFile, id, quest, battle, need);

    if (npc) {
      if (npc.id !== quest.giver) err(join(dir, 'npc.yaml'), `a quest folder's npc must be its giver ("${quest.giver}")`);
      for (const k of checkNpc(dir, npc, loc.en, id)) used.add(k);
    }

    for (const k of Object.keys(loc.en)) if (!used.has(k)) err(join(dir, 'locales', 'en.yaml'), `unused key "${k}"`);
    for (const l of LOCALES) for (const [k, v] of Object.entries(loc[l])) questLocales[l][questKey(id, k)] = v;
    quests.push({ id, quest, ...(scenario && rawScenario ? { scenario: rawScenario } : {}), ...(battle ? { battle } : {}), ...(npc ? { npc } : {}) });
  }

  // ---- the release flag wildEncounters (src/core/flags.ts; AGENTS.md rule 1, Mark's exception of
  // 30 Nov 2026): a few battles' "A wild ... appeared!" lines, here and nowhere else, only while
  // the flag is on. Off, the file is refused: delete it (or switch the flag back on).
  const wildQuests: string[] = [];
  const wildLocales: Record<LocaleId, LocaleMap> = { en: {}, nl: {} };
  const wildFile = join(contentDir, WILD_FILE);
  if (existsSync(wildFile)) {
    const wildOn = options.wildEncounters ?? release['wildEncounters'] === true;
    if (!wildOn) {
      err(wildFile, 'the release flag wildEncounters is off (src/core/flags.json), so these lines are refused like any other "A wild" line (IP rule, AGENTS.md): delete this file, or switch the flag on');
    } else {
      let data: unknown = null;
      try {
        data = parseYaml(readFileSync(wildFile, 'utf8'), { uniqueKeys: true, prettyErrors: true });
      } catch (e) {
        err(wildFile, `YAML: ${(e as Error).message.split('\n')[0]}`);
      }
      const validate = ajv.getSchema(`${SCHEMA_BASE}wild.schema.json`)!;
      if (data !== null && !validate(data)) {
        for (const e of validate.errors ?? []) err(wildFile, `${e.instancePath || '/'} ${e.message ?? 'is invalid'}`);
      } else if (data !== null) {
        for (const [id, lines] of Object.entries(data as Record<string, Record<LocaleId, string>>)) {
          const q = quests.find((x) => x.id === id);
          if (!q?.battle) err(wildFile, `"${id}" is not a quest with a battle`);
          for (const l of LOCALES) {
            const v = lines[l];
            if (DENYLIST_BUT_WILD.test(v)) err(wildFile, `${id}.${l} uses a name or phrase we must not use (IP rule, AGENTS.md)`);
            if (CONTROL.test(v)) err(wildFile, `${id}.${l} contains control characters`);
            const shipped = DIST_REFUSES.find((re) => re.test(v));
            if (shipped) err(wildFile, `${id}.${l} contains ${shipped}, which the scan of dist/ refuses (tools/check-dist.mjs); reword it`);
            wildLocales[l][`wild.${id}`] = v;
          }
          wildQuests.push(id);
        }
      }
    }
  }

  // ---- every PNG is a sprite some npc.yaml declares (with its source and licence)
  const declared = new Set(sprites.map((x) => x.file));
  for (const file of contentFiles) {
    if (file.endsWith('.png') && !declared.has(file)) err(file, 'no npc.yaml declares this image (sprite: file, source, license)');
  }

  // ---- progress conditions name real quests, items, branches and flags
  const shopIds = shop?.items.filter((i) => !i.drip).map((i) => i.id) ?? [];
  const pieceIds = wardrobe?.pieces.map((p) => p.id) ?? [];
  const branchIds = roadmap?.branches.map((b) => b.id as string) ?? [];
  for (const { file, src } of progressExprs) {
    checkNames(file, src, PROGRESS_FACTS, (name, arg) => {
      if (name === 'quest' && !questIds.includes(arg)) return 'no such quest';
      // drip is cosmetic (DESIGN.md, Drip): no quest or dialogue may depend on what you wear
      if (name === 'has_item' && pieceIds.includes(arg)) return 'a wardrobe piece is cosmetic: nothing may test it';
      if (name === 'has_item' && !shopIds.includes(arg)) return 'no such shop item';
      if (name === 'xp' && !branchIds.includes(arg)) return 'no such branch';
      if (name === 'career_path' && !(roadmap?.paths ?? []).some((p) => p.id === arg)) return 'no such career path';
      if (name === 'flag' && !progressFlags.has(arg)) return 'no event sets that flag';
      if (name === 'studied' && !badgeIds.includes(arg)) return 'no such badge (content/badges.yaml)';
      if (name === 'has_badge' && !allBadgeIds.includes(arg)) return 'no such badge (content/badges.yaml)';
      if (name === 'has_cert' && !certIds.includes(arg)) return 'no such certificate (content/certificates.yaml)';
      if (name === 'hired' && !companyIds.includes(arg)) return 'no such company (content/companies.yaml)';
      if (name === 'release' && !Object.hasOwn(RELEASE_FLAGS, arg)) return 'no such release flag (src/core/flags.json)';
      return null;
    });
  }

  for (const { file, flag } of carriedFlags) if (!progressFlags.has(flag)) err(file, `carry: nothing sets the progress flag "${flag}" (an event's set_flag or a dialogue choice's)`);

  // ---- no "requires" cycles: a cycle would lock its members forever
  const cycleCheck = (what: string, edges: Record<string, readonly string[]>) => {
    const c = findCycle(edges);
    if (c.length > 0) errors.push(`content: ${what} requirements form a cycle: ${c.join(' -> ')}`);
  };
  cycleCheck('quest', Object.fromEntries(quests.map((q) => [q.id, q.quest.requires])));
  if (roadmap) cycleCheck('roadmap node', Object.fromEntries(roadmap.nodes.map((n) => [n.id, n.requires])));
  if (shop) cycleCheck('shop item', Object.fromEntries(shop.items.map((i) => [i.id, i.requires])));

  // ---- a stone that a quest lights can open: every stone it requires, all the way down, is lit
  // by a quest too. Otherwise the Career Trail shows it locked forever while its quest is played.
  if (roadmap) {
    const lit = new Set(quests.map((q) => q.quest.roadmap_node));
    const byId = new Map(roadmap.nodes.map((n) => [n.id, n]));
    for (const id of [...lit].sort()) {
      const seen = new Set<string>();
      const stack = [...(byId.get(id)?.requires ?? [])];
      while (stack.length > 0) {
        const r = stack.pop()!;
        if (seen.has(r)) continue;
        seen.add(r);
        if (!lit.has(r)) errors.push(`content/roadmap.yaml: node "${id}" is lit by a quest but needs "${r}", which no quest lights, so it could never open`);
        stack.push(...(byId.get(r)?.requires ?? []));
      }
    }
  }

  // ---- cross-folder checks
  const npcIds = npcs.map((n) => n.npc.id);
  for (const id of new Set(npcIds)) if (npcIds.filter((x) => x === id).length > 1) errors.push(`content: npc id "${id}" is used twice`);
  const coaches = npcs.filter((n) => n.npc.role === 'coach').map((n) => n.npc.id);
  if (coaches.length > 1) errors.push(`content: only one career coach, found ${coaches.join(', ')}`);
  // a slot holds one NPC, or several that each say when they appear (`appears`: one at a time, by the
  // player's answers, as the household downstairs)
  const slots = npcs.map((n) => `${n.npc.spawn.map}/${n.npc.spawn.slot}`);
  for (const s of new Set(slots)) {
    const on = npcs.filter((n) => `${n.npc.spawn.map}/${n.npc.spawn.slot}` === s);
    if (on.length > 1 && on.some((n) => n.npc.appears === undefined)) errors.push(`content: spawn slot ${s} is taken twice (NPCs may share a slot only when each has appears)`);
  }
  for (const q of quests) {
    if (!npcIds.includes(q.quest.giver)) errors.push(`content/quests/${q.id}/quest.yaml: giver "${q.quest.giver}" is not an npc`);
  }
  // a town's café (where a lost Tech Leader fight brings the player): a spawn point, and a host who stands there
  for (const town of roadmap?.towns ?? []) {
    if (!town.cafe) continue;
    const f = join(contentDir, 'roadmap.yaml');
    if (!worlds.has(town.cafe.map)) err(f, `town ${town.id}: cafe: no map "${town.cafe.map}"`);
    else checkObject(f, `town ${town.id}: cafe`, town.cafe.map, town.cafe.point, ['spawn']);
    const host = npcs.find((n) => n.npc.id === town.cafe!.host);
    if (!host) err(f, `town ${town.id}: cafe: host "${town.cafe.host}" is not an npc`);
    else if (host.npc.spawn.map !== town.cafe.map) err(f, `town ${town.id}: cafe: ${town.cafe.host} stands in ${host.npc.spawn.map}, not in the café`);
  }

  // ---- maps against content: every terminal and battle object starts one quest (a spare
  // cameo-* object may wait for its guest), gates exist, and everything can be reached on foot
  // from where the player arrives
  const questStarts = quests.map((q) => `${q.quest.start.map}/${q.quest.start.object}`);
  for (const [id, w] of worlds) {
    const file = join(mapsDir, `${id}.json`);
    for (const o of w.objects) {
      if (o.type !== 'terminal' && o.type !== 'battle') continue;
      // the machine the terminal opens is the host on its label (DESIGN.md, Racks and hosts)
      for (const q of quests) {
        if (q.scenario && questStarts[quests.indexOf(q)] === `${id}/${o.name}` && o.props.host !== undefined && q.scenario.host !== o.props.host) {
          err(file, `terminal "${o.name}" is labelled host ${o.props.host}, but quest ${q.id} opens the machine ${q.scenario.host}: the prompt and the label must agree`);
        }
      }
      const starting = quests.filter((_, i) => questStarts[i] === `${id}/${o.name}`).map((q) => q.id);
      if (starting.length === 0 && !isCameoObject(o.name)) {
        err(file, `${o.type} "${o.name}" starts no quest (no quest.yaml has start: {map: ${id}, object: ${o.name}})`);
      }
      if (starting.length > 1) err(file, `${o.type} "${o.name}" is the start of more than one quest (${starting.join(', ')}); pick a free one`);
    }
    // where the player can appear: player-start and every spawn point a door leads to
    const arrivals = new Set<string>(w.objects.filter((o) => o.name === 'player-start').map((o) => o.name));
    for (const other of worlds.values()) for (const d of other.objects) if (d.type === 'door' && d.props.to_map === id && d.props.to_point) arrivals.add(d.props.to_point);
    for (const o of w.objects) if (o.type === 'taxi') arrivals.add(LINES[lineOf(o.props)]?.arrival ?? TAXI_ARRIVAL);
    const startTiles = w.objects.filter((o) => arrivals.has(o.name));
    if (startTiles.length === 0) {
      err(file, 'the player can never get here: no player-start and no door leads to this map');
      continue;
    }
    const occupied = new Set(w.objects.filter((o) => isNpcSlot(o.name)).map((o) => `${o.x},${o.y}`));
    const seen = reachable(w, startTiles, occupied);
    const at = (x: number, y: number) => x >= 0 && y >= 0 && x < w.width && y < w.height && seen[y * w.width + x] === 1;
    const next = (x: number, y: number) => at(x, y - 1) || at(x, y + 1) || at(x - 1, y) || at(x + 1, y);
    for (const o of w.objects) {
      const standOn = (o.type === 'spawn' && !isNpcSlot(o.name)) || o.type === 'door';
      let ok: boolean;
      if (o.type === 'sign') {
        // read by facing one of its solid tiles from a tile the player can walk to, where using
        // that tile reads this sign (not a terminal in front of it); a rack whose machine has a
        // terminal is named by that terminal's header instead
        ok = false;
        for (let y = o.y; y < o.y + o.h; y++) for (let x = o.x; x < o.x + o.w; x++) if (next(x, y) && usableAt(w, x, y)?.name === o.name) ok = true;
        const named = o.props.rack !== undefined && w.objects.some((t) => t.type === 'terminal' && covers(o, t.x, t.y));
        if (!ok && !named) err(file, `sign "${o.name}" at (${o.x},${o.y}) cannot be read: no solid tile of it that reads it is next to a tile the player can walk to`);
        continue;
      }
      if (o.type === 'lane') continue; // decoration: its tiles are open road (checked above)
      if (o.type === 'cab') {
        // a parked taxi is used by facing one of its tiles from a tile the player can walk to
        let usable = false;
        for (let y = o.y; y < o.y + o.h; y++) for (let x = o.x; x < o.x + o.w; x++) if (next(x, y) && usableAt(w, x, y)?.name === o.name) usable = true;
        if (!usable) err(file, `cab "${o.name}" at (${o.x},${o.y}) cannot be used: no tile of it is next to a tile the player can walk to`);
        continue;
      }
      if (isNpcSlot(o.name)) {
        // a person is talked to from a tile next to them, or across a counter, a desk or a bar
        // (Mark, 30 Nov 2026, #58: "speak to people from before the counter, not have to walk
        // behind them"): whoever stands behind a counter can be talked to from its other side
        let talkable = next(o.x, o.y);
        for (const f of FACINGS) {
          const c = { x: o.x + STEP[f].dx, y: o.y + STEP[f].dy };
          if (!talksAcross(w, c.x, c.y)) continue;
          const front = { x: c.x + STEP[f].dx, y: c.y + STEP[f].dy };
          if (at(front.x, front.y)) talkable = true;
          else if (!isSolid(w, front.x, front.y)) err(file, `${o.name} at (${o.x},${o.y}) stands behind the counter at (${c.x},${c.y}), but nobody can reach its front (${front.x},${front.y}) to talk across it`);
        }
        if (!talkable) err(file, `${o.name} at (${o.x},${o.y}) cannot be talked to: no tile next to it, and none across a counter, can be reached on foot`);
        continue;
      }
      ok = standOn ? at(o.x, o.y) : next(o.x, o.y);
      if (!ok) err(file, `${o.type} "${o.name}" at (${o.x},${o.y}) cannot be reached on foot`);
    }
  }
  // a gated town's map is out of reach while its gate is shut, even with every other town open: no
  // door around the gate, and no taxi to it (a taxi follows the same rule, src/world/grid.ts openMaps)
  if (worlds.size > 0 && roadmap) {
    for (const q of quests) {
      const t = q.battle?.trigger;
      const town = t?.kind === 'gate' ? roadmap.towns.find((x) => x.id === t.town) : undefined;
      if (!town?.map) continue;
      const shut = openMaps([...worlds.values()], (x) => x !== town.id);
      if (shut.has(town.map)) errors.push(`content/maps: ${town.map} can be reached without winning the gate to ${town.id} (a door into it has no town: ${town.id}, or a taxi skips the gate)`);
    }
  }
  // a specialty town's map (DESIGN.md, Kraakwijk) is out of reach while its road is shut: its only
  // way in is a ride or a door that follows the town (a stand with its town, a door with town:)
  if (worlds.size > 0 && roadmap) {
    for (const town of roadmap.towns) {
      if (town.from === undefined || !town.map || !worlds.has(town.map)) continue;
      const shut = openMaps([...worlds.values()], (x) => x !== town.id);
      if (shut.has(town.map)) errors.push(`content/maps: ${town.map} can be reached while the road to ${town.id} is shut (a door into it has no town: ${town.id}, or a ride skips it)`);
    }
  }
  for (const q of quests) {
    const t = q.battle?.trigger;
    if (t?.kind === 'gate' && worlds.size > 0 && ![...worlds.values()].some((w) => w.objects.some((o) => o.name === `gate-${t.town}`))) {
      errors.push(`content/quests/${q.id}/battle.yaml: no map has the object "gate-${t.town}" for this gate`);
    }
  }

  // ---- drip: every piece that is not free can be had, from a swag counter or a quest
  if (wardrobe && shop) {
    const sold = new Set(shop.items.filter((i) => i.drip).map((i) => i.id));
    const given = new Map<string, string>();
    for (const q of quests) if (q.quest.reward.drip) given.set(q.quest.reward.drip, q.id);
    for (const [piece, q] of given) {
      const p = wardrobe.pieces.find((x) => x.id === piece);
      if (!p) errors.push(`content/quests/${q}/quest.yaml: reward.drip "${piece}" is not a piece in content/wardrobe.yaml`);
      else if (p.free) errors.push(`content/quests/${q}/quest.yaml: reward.drip "${piece}" is a free basic; give something new`);
      else if (sold.has(piece)) errors.push(`content/quests/${q}/quest.yaml: reward.drip "${piece}" is also sold; a quest gives a piece of its own`);
    }
    for (const p of wardrobe.pieces) if (!p.free && !sold.has(p.id) && !given.has(p.id)) errors.push(`content/wardrobe.yaml: piece "${p.id}" is neither free, sold (a drip item in shop.yaml) nor a quest's reward.drip, so nobody can wear it`);
  }

  // ---- badges against the quests and the maps: an exam is a battle of the same stage that
  // opens only after its study; every badge has a study desk; every shelf a bookcase
  if (badges) {
    const f = 'content/badges.yaml';
    for (const c of badges.badges) {
      const q = quests.find((x) => x.id === c.exam);
      if (!q) {
        errors.push(`${f}: badge "${c.id}": exam "${c.exam}" is not a quest`);
        continue;
      }
      if (!q.battle) errors.push(`${f}: badge "${c.id}": the exam "${c.exam}" must be a battle (battle.yaml), the game's own way of being questioned`);
      if (q.quest.stage !== c.stage) errors.push(`${f}: badge "${c.id}" is ${c.stage}, its exam "${c.exam}" ${q.quest.stage}`);
      let opens = false;
      try {
        opens = q.quest.available_when !== undefined && callsIn(compile(q.quest.available_when, PROGRESS_FACTS).ast).some((x) => x.name === 'studied' && x.first?.kind === 'lit' && x.first.value === c.id);
      } catch {
        // reported with the quest
      }
      if (!opens) errors.push(`content/quests/${c.exam}/quest.yaml: the exam of "${c.id}" opens after its study: available_when must ask studied("${c.id}")`);
      if (worlds.size > 0 && ![...worlds.values()].some((w) => w.objects.some((o) => o.type === 'study' && o.props.badge === c.id))) errors.push(`${f}: badge "${c.id}" has no study desk (a map object study with badge: ${c.id})`);
    }
    // a Tech Leader's badge comes from beating that leader: a battle of kind leader, of the badge's stage, one each
    const leaderQuests = (badges.leaders ?? []).map((x) => x.quest);
    for (const q of new Set(leaderQuests)) if (leaderQuests.filter((x) => x === q).length > 1) errors.push(`${f}: "${q}" gives more than one leader badge`);
    for (const x of badges.leaders ?? []) {
      const q = quests.find((y) => y.id === x.quest);
      if (!q) errors.push(`${f}: leader badge "${x.id}": quest "${x.quest}" does not exist`);
      else if (q.battle?.kind !== 'leader') errors.push(`${f}: leader badge "${x.id}": "${x.quest}" is not a Tech Leader's fight (kind leader)`);
      else if (q.quest.stage !== x.stage) errors.push(`${f}: leader badge "${x.id}" is ${x.stage}, its leader's quest ${q.quest.stage}`);
      if (badges.titles.some((t) => t.quest === x.quest)) errors.push(`${f}: leader badge "${x.id}": "${x.quest}" grants a title as well; a leader gives a badge`);
    }
    for (const t of badges.titles) {
      if (!quests.some((x) => x.id === t.quest)) errors.push(`${f}: title "${t.id}": quest "${t.quest}" does not exist`);
      if (badges.badges.some((c) => c.exam === t.quest)) errors.push(`${f}: title "${t.id}": "${t.quest}" is an exam; a title comes from a quest of its own`);
    }
  }
  // ---- a boss (boss: true, which may run past 6 rounds; #58) is a local boss that grants a title
  for (const q of quests) {
    if (q.battle?.boss === true && !(badges?.titles ?? []).some((t) => t.quest === q.id)) {
      errors.push(`content/quests/${q.id}/battle.yaml: boss: true is for a local boss, a quest that grants a title in content/badges.yaml; a street or NPC battle has at most 6 rounds`);
    }
  }
  // ---- certificates against the quests: the exam is a terminal quest with a clock (exam.minutes)
  if (certificates) {
    for (const c of certificates.certificates) {
      const q = quests.find((x) => x.id === c.exam);
      if (!q) errors.push(`content/certificates.yaml: certificate "${c.id}": exam "${c.exam}" is not a quest`);
      else if (!q.scenario?.exam) errors.push(`content/certificates.yaml: certificate "${c.id}": the exam "${c.exam}" must be a terminal quest whose scenario has exam: {minutes}`);
    }
  }
  // ---- companies against the quests and the maps: the interview is a Senior battle in the
  // company's building; each assignment needs the job and follows the one before it
  if (companies) {
    const f = 'content/companies.yaml';
    const knownMap = (id: string) => worlds.size === 0 || worlds.has(id);
    for (const c of companies.companies) {
      if (!knownMap(c.map)) errors.push(`${f}: company "${c.id}": map "${c.map}" does not exist`);
      const iv = quests.find((x) => x.id === c.interview);
      if (!iv) errors.push(`${f}: company "${c.id}": interview "${c.interview}" is not a quest`);
      else {
        // the company stands behind its town's gate: the interview requires that gate battle
        const town = roadmap?.towns.find((x) => x.stage === iv.quest.stage);
        const gates = quests.filter((x) => x.battle?.trigger.kind === 'gate' && x.battle.trigger.town === town?.id).map((x) => x.id);
        if (gates.length > 0 && !gates.some((g) => iv.quest.requires.includes(g))) errors.push(`${f}: company "${c.id}": the interview "${c.interview}" must require the gate into its town (${gates.join(' or ')})`);
        if (!iv.battle) errors.push(`${f}: company "${c.id}": the interview "${c.interview}" must be a battle (battle.yaml)`);
        if (iv.quest.stage !== 'senior') errors.push(`${f}: company "${c.id}": the interview "${c.interview}" is ${iv.quest.stage}; Metropolis hires seniors`);
        if (iv.quest.start.map !== c.map) errors.push(`${f}: company "${c.id}": the interview starts on ${iv.quest.start.map}, not in the company's building (${c.map})`);
      }
      c.assignments.forEach((a, i) => {
        const q = quests.find((x) => x.id === a);
        if (!q) {
          errors.push(`${f}: company "${c.id}": assignment "${a}" is not a quest`);
          return;
        }
        let asks = false;
        try {
          asks = q.quest.available_when !== undefined && callsIn(compile(q.quest.available_when, PROGRESS_FACTS).ast).some((x) => x.name === 'hired' && x.first?.kind === 'lit' && x.first.value === c.id);
        } catch {
          // reported with the quest
        }
        if (!asks) errors.push(`content/quests/${a}/quest.yaml: an assignment of "${c.id}" needs the job: available_when must ask hired("${c.id}")`);
        const before = i === 0 ? c.interview : c.assignments[i - 1]!;
        if (!q.quest.requires.includes(before)) errors.push(`content/quests/${a}/quest.yaml: assignment ${i + 1} of "${c.id}" follows "${before}": requires must name it`);
      });
    }
  }
  if (library && worlds.size > 0) {
    for (const shelf of library.shelves) if (![...worlds.values()].some((w) => w.objects.some((o) => o.type === 'bookcase' && o.props.shelf === shelf.id))) errors.push(`content/library.yaml: shelf "${shelf.id}" stands in no bookcase (a map object bookcase with shelf: ${shelf.id})`);
    if (![...worlds.values()].some((w) => w.objects.some((o) => o.type === 'magazines'))) errors.push('content/library.yaml: the magazines lie on no table (a map object magazines)');
  }

  // ---- the test route (docs/how-to/test-route.md): every place is a spawn point on a map, every
  // feature a quest with a terminal or a battle, or a game of arcade.yaml
  if (tester) {
    const f = join(contentDir, 'tester.yaml');
    const ids = [...tester.places, ...tester.features].map((x) => x.id);
    for (const id of new Set(ids)) if (ids.filter((x) => x === id).length > 1) err(f, `duplicate entry "${id}"`);
    for (const x of [...tester.places, ...tester.features]) needGlobal(f, x.title);
    for (const p of tester.places) {
      const w = worlds.get(p.map);
      if (!w) err(f, `place "${p.id}": no map "${p.map}"`);
      else if (!w.objects.some((o) => o.type === 'spawn' && o.name === p.point)) err(f, `place "${p.id}": map "${p.map}" has no spawn point "${p.point}"`);
    }
    for (const x of tester.features) {
      // exactly one of quest or arcade (the schema counts properties; challenge rides with a quest)
      if (x.quest !== undefined && x.arcade !== undefined) err(f, `feature "${x.id}": either a quest or an arcade game, not both`);
      if (x.quest !== undefined) {
        const q = quests.find((e) => e.id === x.quest);
        if (!q) err(f, `feature "${x.id}": no quest "${x.quest}"`);
        else if (!q.scenario && !q.battle) err(f, `feature "${x.id}": quest "${x.quest}" has neither a terminal nor a battle`);
        else if (x.challenge && !q.scenario?.challenge) err(f, `feature "${x.id}": quest "${x.quest}" has no challenge mode (scenario challenge.goal)`);
      } else if (x.arcade !== undefined && arcade && !arcade.games.some((g) => g.id === x.arcade)) err(f, `feature "${x.id}": no arcade game "${x.arcade}"`);
    }
  }

  if (errors.length > 0 || !global || !roadmap || !shop || !packages || !wardrobe || !cafe || !badges || !certificates || !library || !companies || !arcade || !tester) return { bundle: null, errors, sprites, tilesets, brand };

  // ---- credits, from author fields
  const credits = new Map<string, Credit>();
  const credit = (a: { name: string; handle?: string; url?: string }, what: string) => {
    const c = credits.get(a.name) ?? { name: a.name, ...(a.handle ? { handle: a.handle } : {}), ...(a.url ? { url: a.url } : {}), for: [] };
    c.for.push(what);
    credits.set(a.name, c);
  };
  for (const q of quests) credit(q.quest.author, `quest:${q.id}`);
  for (const n of npcs) credit(n.npc.author, `npc:${n.npc.id}`);

  const merged = {} as Record<LocaleId, LocaleMap>;
  for (const l of LOCALES) merged[l] = { ...global[l], ...npcLocales[l], ...questLocales[l], ...wildLocales[l] };

  return {
    bundle: { locales: merged, quests, npcs: worldNpcs, roadmap, shop, packages, wardrobe, cafe, badges, certificates, library, companies, arcade, tester, wild: wildQuests, credits: [...credits.values()], maps },
    errors,
    sprites,
    tilesets,
    brand,
  };
}
