// Mechanical checks for the hard constraints. A reviewer still reads the diff; these make the
// easy mistakes impossible to merge.

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { HELP_ORDER } from '../src/sim/shell/commands';
import { content, ROOT } from './helpers';
import { BRAND_LOGOS, OUTBOUND_LINKS } from '../tools/content/load';
import { createHash } from 'node:crypto';

// Skipped: the Android project's generated output, never committed (Gradle's build dirs, the copy
// of dist/ that `npx cap sync` puts in, the generated Cordova plugin module). Listed by path, so
// nothing else in the tree escapes the guards.
const SKIP_PATHS = [
  ['android', 'app', 'src', 'main', 'assets', 'public'],
  ['android', 'build'],
  ['android', 'app', 'build'],
  ['android', '.gradle'],
  ['android', 'capacitor-cordova-android-plugins'],
  // the same for the iOS project (docs/how-to/ios.md)
  ['ios', 'App', 'App', 'public'],
  ['ios', 'capacitor-cordova-ios-plugins'],
  ['ios', 'App', 'build'],
  ['ios', 'DerivedData'],
].map((p) => join(ROOT, ...p));

const walk = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    if (['node_modules', 'dist', 'dist-site', 'test-results', '.git', 'coverage'].includes(name)) return [];
    const p = join(dir, name);
    if (SKIP_PATHS.includes(p)) return [];
    return statSync(p).isDirectory() ? walk(p) : [p];
  });

const srcFiles = walk(join(ROOT, 'src')).filter((f) => /\.(ts|js)$/.test(f));
/** The service worker's one same-origin fetch, checked on its own below; every other guard applies. */
const SW_FILE = join(ROOT, 'src', 'offline', 'sw.js');
const SW_CALL = 'return await fetch(request);';
/** The mentor hint's one request (AGENTS.md rule 3's scoped exception), checked on its own below. */
const MENTOR_FILE = join(ROOT, 'src', 'game', 'hints', 'mentor.ts');
const MENTOR_ENDPOINT = "const ENDPOINT = 'https://api.worldofnines.com/v1/hint';";
const MENTOR_CALL = 'const res = await fetch(ENDPOINT, {';
/** Counting a web code once per browser (AGENTS.md rule 3's scoped exception for issue #50), checked on its own below. */
const ACTIVATE_FILE = join(ROOT, 'src', 'game', 'unlock-activate.ts');
const ACTIVATE_ENDPOINT = "const ENDPOINT = 'https://api.westerweel.work/nines/activate';";
const ACTIVATE_CALL = 'const res = await fetch(ENDPOINT, {';
const source = (f: string): string => {
  const text = readFileSync(f, 'utf8');
  if (f === SW_FILE) return text.split(SW_CALL).join('');
  if (f === MENTOR_FILE) return text.split(MENTOR_ENDPOINT).join('').split(MENTOR_CALL).join('');
  if (f === ACTIVATE_FILE) return text.split(ACTIVATE_ENDPOINT).join('').split(ACTIVATE_CALL).join('');
  return text;
};

describe('no network at runtime', () => {
  it('src/ uses no network API and no remote URL', () => {
    const banned = /\bfetch\s*\(|XMLHttpRequest|WebSocket|EventSource|sendBeacon|RTCPeerConnection|navigator\.connection|importScripts|https?:\/\/|['"`]\/\/[a-z0-9]|openWindow|\.navigate\s*\(/i;
    const hits = srcFiles.filter((f) => banned.test(source(f))).map((f) => relative(ROOT, f));
    expect(hits).toEqual([]);
  });
  it('the mentor hint makes one request, to its one endpoint, from one file, loaded only behind the flag', () => {
    const text = readFileSync(MENTOR_FILE, 'utf8');
    expect(text.split(MENTOR_ENDPOINT).length - 1).toBe(1);
    expect(text.split(MENTOR_CALL).length - 1).toBe(1);
    expect(text.match(/\bfetch\s*\(/g)).toHaveLength(1);
    expect(text.match(/https?:\/\//g)).toHaveLength(1);
    // no file imports it statically: the terminal's wiring loads it with import() behind MENTOR_HINTS
    const importers = srcFiles.filter((f) => f !== MENTOR_FILE && /hints\/mentor['"]/.test(readFileSync(f, 'utf8')));
    expect(importers.map((f) => relative(ROOT, f))).toEqual([join('src', 'game', 'terminal', 'wire.ts')]);
    const wire = readFileSync(join(ROOT, 'src', 'game', 'terminal', 'wire.ts'), 'utf8');
    expect(wire).toMatch(/import\('\.\.\/hints\/mentor'\)/);
    expect(wire).not.toMatch(/^import .*hints\/mentor'/m);
    expect(wire).toMatch(/const mentorHint = MENTOR_HINTS \?/);
    expect(wire).toMatch(/mentorHint && !inApp\(\) \?/);
  });
  it('counting a web code makes one request, to its one endpoint, from one file, loaded only behind the flag and never in the app', () => {
    const text = readFileSync(ACTIVATE_FILE, 'utf8');
    expect(text.split(ACTIVATE_ENDPOINT).length - 1).toBe(1);
    expect(text.split(ACTIVATE_CALL).length - 1).toBe(1);
    expect(text.match(/\bfetch\s*\(/g)).toHaveLength(1);
    expect(text.match(/https?:\/\//g)).toHaveLength(1);
    // only src/game/activation.ts loads it, with import(), and that module's export is a no-op without the flag
    const importers = srcFiles.filter((f) => f !== ACTIVATE_FILE && /unlock-activate['"]/.test(readFileSync(f, 'utf8')));
    expect(importers.map((f) => relative(ROOT, f))).toEqual([join('src', 'game', 'activation.ts')]);
    const glue = readFileSync(join(ROOT, 'src', 'game', 'activation.ts'), 'utf8');
    expect(glue).toMatch(/await import\('\.\/unlock-activate'\)/);
    expect(glue).not.toMatch(/^import .*unlock-activate'/m);
    expect(glue).toMatch(/= CODE_ACTIVATION \? check : async \(\) => undefined;/);
    expect(glue).toMatch(/if \(inApp\(\) \|\| running\) return;/);
    // the device's random number is made there and nowhere else
    expect(srcFiles.filter((f) => /getRandomValues/.test(readFileSync(f, 'utf8'))).map((f) => relative(ROOT, f))).toContain(join('src', 'game', 'activation.ts'));
  });
  it('content links out only to the two allowed pages, from content behind the observatory flag (AGENTS.md rule 3)', () => {
    // every http(s) URL in content: display-only .invalid and .test hosts (package mirrors, a quest's site), or one of the
    // observatory's two outbound links, in a folder whose YAML says release: observatory
    const files = walk(join(ROOT, 'content')).filter((f) => /\.(ya?ml|json)$/.test(f));
    const bad: string[] = [];
    for (const f of files) {
      const text = readFileSync(f, 'utf8');
      for (const m of text.matchAll(/https?:\/\/[^\s"'<>);]*/g)) {
        const url = m[0];
        if (/^https?:\/\/[a-z0-9.-]+\.invalid(\/|:|$)/.test(url)) continue;
        // the reserved .test names (the certificate quest's village website) and nginx's redirect with
        // variables in place of a host: text that never resolves, as tools/check-dist.mjs allows it
        if (/^https?:\/\/[a-z0-9.-]+\.test(\/|:|$)/.test(url) || url === 'https://$host$request_uri') continue;
        const flagged = /^release: observatory$/m.test(text) && /content[/\\](npcs|quests)[/\\]/.test(f);
        if (!flagged || !OUTBOUND_LINKS['observatory']!.includes(url)) bad.push(`${relative(ROOT, f)}: ${url}`);
      }
    }
    expect(bad).toEqual([]);
  });
  it('src/ never evaluates strings as code', () => {
    const banned = /\beval\s*\(|\bFunction\s*\(|setTimeout\s*\(\s*['"`]|setInterval\s*\(\s*['"`]/;
    const hits = srcFiles.filter((f) => banned.test(source(f))).map((f) => relative(ROOT, f));
    expect(hits).toEqual([]);
  });
  it('src/ never opens a page or navigates away (author URLs are shown as text only)', () => {
    const banned = /window\.open\s*\(|\blocation\s*\.\s*(href|assign|replace)\b|\blocation\s*=[^=]/;
    const hits = srcFiles.filter((f) => banned.test(source(f))).map((f) => relative(ROOT, f));
    expect(hits).toEqual([]);
  });
  it('the pure core has no clock and no unseeded randomness', () => {
    const banned = /Math\.random|Date\.now|new Date\b|performance\.now|crypto\.getRandomValues/;
    const pure = srcFiles.filter((f) => /[/\\]src[/\\](rules|sim|core|battle|world|terminal)[/\\]/.test(f));
    expect(pure.length).toBeGreaterThan(10);
    expect(pure.filter((f) => banned.test(readFileSync(f, 'utf8'))).map((f) => relative(ROOT, f))).toEqual([]);
  });
  it('the pure modules import no Phaser and touch no DOM or storage', () => {
    const banned = /from ['"]phaser['"]|\b(window|document|localStorage|navigator)\s*\./;
    const pure = srcFiles.filter((f) => /[/\\]src[/\\](rules|sim|core|battle|world|terminal)[/\\]/.test(f));
    expect(pure.filter((f) => banned.test(readFileSync(f, 'utf8'))).map((f) => relative(ROOT, f))).toEqual([]);
  });
  it('the service worker only asks its own origin: one fetch after the origin check, one precache of the build', () => {
    const sw = readFileSync(SW_FILE, 'utf8');
    expect(sw.match(/\bfetch\s*\(/g)).toHaveLength(1);
    expect(sw).toContain(SW_CALL);
    const guard = sw.indexOf("if (request.method !== 'GET' || new URL(request.url).origin !== self.location.origin) return;");
    expect(guard).toBeGreaterThan(0);
    expect(guard).toBeLessThan(sw.indexOf(SW_CALL));
    // the only other way it reaches the network: storing the build's own (relative) files
    expect(sw.match(/\.add(All)?\s*\(/g)).toEqual(['.addAll(']);
    expect(sw).toContain('cache.addAll(FILES.map((file) => new Request(file, { cache: \'reload\' })))');
    expect(sw.match(/new Request\(/g)).toHaveLength(1);
  });
  it('index.html has a CSP that keeps requests on the origin', () => {
    const html = readFileSync(join(ROOT, 'index.html'), 'utf8');
    expect(html).toMatch(/default-src 'self'/);
    expect(html).toMatch(/connect-src 'self'/);
    expect(html).not.toMatch(/<script[^>]+src=["']https?:/);
    expect(html).not.toMatch(/<link[^>]+href=["']https?:/);
  });
});

describe('strings live in locale files', () => {
  it('every t() key used in src/ exists in English and Dutch', () => {
    const { locales } = content();
    const keys = new Set<string>();
    // Every quoted key-shaped literal counts, also those picked by a ternary.
    for (const f of srcFiles) {
      for (const m of readFileSync(f, 'utf8').matchAll(/'((?:sh|help|ui)\.[a-z0-9_.]+)'/g)) keys.add(m[1]!);
    }
    for (const c of HELP_ORDER) keys.add(`help.${c}`);
    // help.nano: nano is out of the help list (tests/content/no-nano.test.ts) but `help nano` still answers
    for (const k of ['help.intro', 'help.nano', 'sh.unterminated_quote', 'sh.empty_pipe', 'sh.outage']) keys.add(k);
    // a key of a release flag's own locale (content/locales/release/<flag>, codeActivation, webShop, worldMap) counts
    // as there when every file that uses it names that flag's build-time constant
    // (worldMap: the battle scene's keys, used only by its chunk, src/game/battle/stage/ and src/battle/stage.ts, and the
    // fight from the address's line, used only by src/game/battlelink.ts, which a preview build loads behind BATTLE_LINKS)
    const releaseKeys: Record<string, string | RegExp> = { codeActivation: 'CODE_ACTIVATION', webShop: 'WEB_SHOP', worldMap: /\bBATTLE_(STAGE|LINKS)\b/ };
    const flagged = new Set<string>();
    for (const [flag, constant] of Object.entries(releaseKeys)) {
      const read = (l: string) => readFileSync(join(ROOT, 'content', 'locales', 'release', flag, `${l}.yaml`), 'utf8');
      const ks = (l: string) => new Set([...read(l).matchAll(/^([a-z0-9_.]+):/gm)].map((m) => m[1]!));
      const en = ks('en');
      const nl = ks('nl');
      for (const k of en) {
        if (!nl.has(k)) continue;
        const users = srcFiles.filter((f) => readFileSync(f, 'utf8').includes(`'${k}'`));
        const names = (text: string) => (typeof constant === 'string' ? text.includes(constant) : constant.test(text));
        const ok = users.every((f) => names(readFileSync(f, 'utf8')) || /src[/\\]core[/\\]activation\.ts$/.test(f));
        if (ok) flagged.add(k);
      }
    }
    const missing = [...keys].filter((k) => !flagged.has(k) && (!(k in locales.en) || !(k in locales.nl)));
    expect(missing).toEqual([]);
    expect(keys.size).toBeGreaterThan(50);
  });
});

describe('the one asset that is not ours (AGENTS.md rule 2, the observatory logo)', () => {
  const rows = (): Map<string, string[]> => {
    const out = new Map<string, string[]>();
    for (const line of readFileSync(join(ROOT, 'ASSETS.md'), 'utf8').split('\n')) {
      const cells = line.split('|').slice(1, -1).map((c) => c.trim());
      const m = /^`([^`]+)`$/.exec(cells[0] ?? '');
      if (m) out.set(m[1]!, cells);
    }
    return out;
  };
  it('stays byte for byte as downloaded: its sha256 is the one in SOURCE.txt and ASSETS.md', () => {
    for (const file of Object.values(BRAND_LOGOS).flat()) {
      const sha = createHash('sha256').update(readFileSync(join(ROOT, file))).digest('hex');
      expect(readFileSync(join(ROOT, dirname(file), 'SOURCE.txt'), 'utf8')).toContain(`sha256 ${sha}`);
      expect(rows().get(file)?.[1]).toContain(sha);
    }
  });
  it('is the only row of ASSETS.md whose licence is not CC0', () => {
    const notCc0 = [...rows()].filter(([, cells]) => !/^CC0\b/.test(cells[3] ?? '')).map(([f]) => f);
    expect(notCc0).toEqual(Object.values(BRAND_LOGOS).flat());
  });
  it('the validator and check-dist allow the same outbound links', () => {
    const dist = readFileSync(join(ROOT, 'tools', 'check-dist.mjs'), 'utf8');
    const links = /observatory:[^\n]*links: (\[[^\]]*\])/.exec(dist)?.[1] ?? '[]';
    expect(JSON.parse(links.replace(/'/g, '"'))).toEqual([...OUTBOUND_LINKS['observatory']!]);
  });
});

describe('assets', () => {
  it('every binary asset outside content/ has a row in ASSETS.md with a source and a licence', () => {
    // Rows look like: | `path` | source | author | licence | notes |
    const rows = new Map<string, string[]>();
    for (const line of readFileSync(join(ROOT, 'ASSETS.md'), 'utf8').split('\n')) {
      const cells = line.split('|').slice(1, -1).map((c) => c.trim());
      const m = /^`([^`]+)`$/.exec(cells[0] ?? '');
      if (m) rows.set(m[1]!, cells);
    }
    const binary = /\.(png|jpe?g|gif|webp|svg|ogg|mp3|wav|ttf|otf|woff2?|aseprite|tsx|tmx)$/i;
    const files = walk(ROOT)
      .map((f) => relative(ROOT, f).split('\\').join('/'))
      .filter((f) => binary.test(f) && !f.startsWith('content/'));
    const unlisted = files.filter((f) => {
      const cells = rows.get(f);
      return !cells || !cells[1] || !cells[3];
    });
    expect(unlisted).toEqual([]);
  });
});
