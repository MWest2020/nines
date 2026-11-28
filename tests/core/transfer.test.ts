// Moving progress between devices (src/core/transfer.ts): the codec (file code, QR parts), the
// checks on everything that comes in, and the import into the save slot (src/core/persist.ts).

import { describe, expect, it } from 'vitest';
import { memoryStorage, openSave } from '../../src/core/persist';
import { IMPORT_BACKUP_PREFIX, IMPORT_MARK_KEY, MIGRATIONS, newGame, SAVE_KEY, SAVE_VERSION, serialize, type GameState } from '../../src/core/save';
import {
  base45Decode,
  base45Encode,
  checkSave,
  CODE_PREFIX,
  crc32,
  createCollector,
  decodeBody,
  decodeCode,
  encodeCode,
  encodeParts,
  FORMAT,
  hasProgress,
  MAX_JSON,
  MAX_PARTS,
  MIN_SAVE_VERSION,
  parsePart,
  PART_CHARS,
  readText,
  splitParts,
  summarize,
  TransferRefused,
} from '../../src/core/transfer';

const played = (): GameState => ({
  ...newGame('nl', 2840192763),
  money: 350,
  xp: { linux: 20, cicd: 25 },
  quests: { 'disk-full': 'done', 'broken-pipeline': 'active', 'service-down': 'done' },
  items: ['raspberry-pi'],
  ticks: 4,
  claimed: ['disk-full/tidy'],
  tokens: 2,
  hints: { 'service-down': ['hint.status'] },
  karma: -10,
  strikes: 1,
  caught: 1,
  player: { map: 'junior-village', x: 12, y: 9, facing: 'left' },
});

/** A bigger save: many quests and claims, so it needs several QR codes. */
const big = (): GameState => {
  const g = played();
  for (let i = 0; i < 400; i++) {
    g.quests[`quest-${i.toString(36)}-${(i * 7919).toString(36)}`] = i % 3 ? 'done' : 'active';
    g.claimed.push(`quest-${i}/event-${(i * 104729).toString(36)}`);
  }
  return g;
};

const reason = async (p: Promise<unknown> | (() => unknown)): Promise<string> => {
  try {
    await (typeof p === 'function' ? p() : p);
  } catch (e) {
    return e instanceof TransferRefused ? e.reason : `not refused: ${String(e)}`;
  }
  return 'accepted';
};

/** A code built by hand: any JSON, any flags and checksum, compressed or not. */
const handCode = (json: string | Uint8Array, opts: { flags?: number; crc?: number; format?: number; body?: Uint8Array } = {}): string => {
  const bytes = typeof json === 'string' ? new TextEncoder().encode(json) : json;
  const body = opts.body ?? bytes;
  const crc = opts.crc ?? crc32(bytes);
  const blob = new Uint8Array(6 + body.length);
  blob.set([opts.format ?? FORMAT, opts.flags ?? 0, crc >>> 24, (crc >>> 16) & 0xff, (crc >>> 8) & 0xff, crc & 0xff]);
  blob.set(body, 6);
  return base45Encode(blob);
};

const doc = (game: unknown, version = SAVE_VERSION) => JSON.stringify({ format: 'nines-save', version, game });

/** Fisher-Yates with a fixed seed: the same shuffles every run. */
const shuffled = <T>(xs: T[], seed: number): T[] => {
  const out = xs.slice();
  let s = seed;
  for (let i = out.length - 1; i > 0; i--) {
    s = (Math.imul(s, 1103515245) + 12345) >>> 0;
    const j = s % (i + 1);
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
};

describe('base45 and CRC-32', () => {
  it('base45 matches RFC 9285 and round-trips every length', () => {
    expect(base45Encode(new TextEncoder().encode('AB'))).toBe('BB8');
    expect(base45Encode(new TextEncoder().encode('Hello!!'))).toBe('%69 VD92EX0');
    expect(new TextDecoder().decode(base45Decode('QED8WEX0'))).toBe('ietf!');
    for (let n = 0; n < 40; n++) {
      const bytes = Uint8Array.from({ length: n }, (_, i) => (i * 37 + n) & 0xff);
      expect(base45Decode(base45Encode(bytes))).toEqual(bytes);
    }
  });

  it('base45 refuses bad characters, overflowing groups and a dangling character', () => {
    expect(() => base45Decode('abc')).toThrow();
    expect(() => base45Decode(':::')).toThrow(); // 44 + 44*45 + 44*2025 > 0xffff
    expect(() => base45Decode('::')).toThrow(); // > 0xff
    expect(() => base45Decode('A')).toThrow();
  });

  it('CRC-32 is the standard one', () => {
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926);
  });
});

describe('the code: a file or pasted text', () => {
  it('round-trips a played save, compressed, with CompressionStream and with the fallback', async () => {
    for (const native of [true, false]) {
      const code = await encodeCode(played(), { native });
      expect(code.startsWith(CODE_PREFIX)).toBe(true);
      expect(code).toMatch(/^NINES:[0-9A-Z $%*+\-./:]+$/);
      const blob = base45Decode(code.slice(CODE_PREFIX.length));
      expect(blob[0]).toBe(FORMAT);
      expect(blob[1]).toBe(1); // deflated: smaller than the JSON
      expect(blob.length).toBeLessThan(serialize(played()).length);
      // either side decodes what the other made
      for (const back of [true, false]) {
        const out = await decodeCode(code, 'en', { native: back });
        expect(out).toEqual({ game: played(), version: SAVE_VERSION });
      }
    }
  });

  it('a new game round-trips, and so does a big one', async () => {
    expect((await decodeCode(await encodeCode(newGame('en', 9)), 'nl')).game).toEqual(newGame('en', 9));
    expect((await decodeCode(await encodeCode(big()), 'nl')).game).toEqual(big());
  });

  it('accepts surrounding white space and a trailing newline (a file saved by an editor)', async () => {
    const code = await encodeCode(played());
    expect((await decodeCode(`\n  ${code}\r\n`, 'en')).game).toEqual(played());
  });

  it('accepts a code wrapped over several lines by a mail or chat app', async () => {
    const code = await encodeCode(played());
    const wrapped = code.match(/.{1,70}/g)!.join('\r\n');
    expect((await decodeCode(wrapped, 'en')).game).toEqual(played());
  });

  it('refuses text that is not a code', async () => {
    for (const text of ['', 'hello', '{"format":"nines-save"}', 'NINES:', 'NINES:abc', 'NINES:<script>', 'N9ZZZZ0101:AB']) {
      expect(await reason(decodeCode(text, 'en'))).toBe('format');
    }
  });

  it('refuses a code with one character changed: the checksum or the format catches it', async () => {
    const code = await encodeCode(played());
    const body = code.slice(CODE_PREFIX.length);
    const seen = new Set<string>();
    for (let i = 9; i < body.length; i += Math.max(1, Math.floor(body.length / 60))) {
      const ch = body[i] === 'A' ? 'B' : 'A';
      const r = await reason(decodeCode(CODE_PREFIX + body.slice(0, i) + ch + body.slice(i + 1), 'en'));
      expect(['checksum', 'format', 'too_big']).toContain(r);
      seen.add(r);
    }
    expect(seen.has('checksum') || seen.has('format')).toBe(true);
  });

  it('refuses tampered JSON whose checksum was not recomputed', async () => {
    const json = serialize(played()).replace('"money":350', '"money":999999');
    expect(await reason(decodeBody(handCode(json, { crc: crc32(new TextEncoder().encode(serialize(played()))) }), 'en'))).toBe('checksum');
  });

  it('refuses an unknown code format, unknown flags and a truncated blob', async () => {
    const json = serialize(played());
    expect(await reason(decodeBody(handCode(json, { format: 2 }), 'en'))).toBe('version');
    expect(await reason(decodeBody(handCode(json, { flags: 2 }), 'en'))).toBe('format');
    expect(await reason(decodeBody(base45Encode(Uint8Array.from([1, 0, 0, 0])), 'en'))).toBe('format');
    // flagged as deflated but not deflate data: damaged, like a checksum mismatch
    expect(await reason(decodeBody(handCode(json, { flags: 1 }), 'en'))).toBe('checksum');
    expect(await reason(decodeBody(handCode(json, { flags: 1 }), 'en', { native: false }))).toBe('checksum');
  });

  it('refuses invalid UTF-8 and JSON that does not parse', async () => {
    expect(await reason(decodeBody(handCode(Uint8Array.from([0xff, 0xfe, 0x7b, 0x7d])), 'en'))).toBe('format');
    expect(await reason(decodeBody(handCode('{"format":'), 'en'))).toBe('format');
  });

  it('refuses a zip bomb before it fills the memory, with both inflaters', async () => {
    const zeros = new TextEncoder().encode(`{"format":"nines-save","version":${SAVE_VERSION},"game":{"x":"${' '.repeat(MAX_JSON + 10)}"}}`);
    const { zlibSync } = await import('fflate');
    const packed = zlibSync(zeros, { level: 9 });
    expect(packed.length).toBeLessThan(2000);
    const code = handCode(zeros, { flags: 1, body: packed });
    expect(await reason(decodeBody(code, 'en'))).toBe('too_big');
    expect(await reason(decodeBody(code, 'en', { native: false }))).toBe('too_big');
  });

  it('refuses oversized input before decoding it', async () => {
    expect(await reason(() => readText(CODE_PREFIX + 'A'.repeat(MAX_PARTS * 1300)))).toBe('too_big');
    expect(await reason(decodeBody('A'.repeat(MAX_PARTS * 1300), 'en'))).toBe('too_big');
    // stored (not deflated) JSON over the limit
    const json = doc({ ...newGame('en'), flags: {} }).replace('"flags":{}', `"pad":"${'x'.repeat(MAX_JSON)}","flags":{}`);
    expect(await reason(decodeBody(handCode(json), 'en'))).toBe('too_big');
  });
});

describe('QR parts', () => {
  it('a small save fits one QR code; a big one is split into numbered parts of PART_CHARS', async () => {
    expect(await encodeParts(newGame('en', 1))).toHaveLength(1);
    const parts = await encodeParts(big());
    expect(parts.length).toBeGreaterThan(2);
    expect(parts.length).toBeLessThanOrEqual(MAX_PARTS);
    const n = String(parts.length).padStart(2, '0');
    parts.forEach((p, i) => {
      expect(p).toMatch(new RegExp(`^N9[0-9A-F]{4}${String(i + 1).padStart(2, '0')}${n}:[0-9A-Z $%*+\\-./:]+$`));
      if (i < parts.length - 1) expect(p.length).toBe(11 + PART_CHARS);
    });
    // one set id for all, from the content: the same save gives the same parts
    expect(new Set(parts.map((p) => p.slice(2, 6))).size).toBe(1);
    expect(await encodeParts(big())).toEqual(parts);
  });

  it('joins the parts in any order, ignoring repeats, and decodes the save', async () => {
    const parts = await encodeParts(big());
    for (const seed of [1, 2, 3, 42, 1234]) {
      const c = createCollector();
      const order = shuffled(parts, seed);
      const results = [...order, order[0]!].map((p) => c.add(p));
      expect(results.at(-1)).toBe('dup');
      expect(results.filter((r) => r === 'complete')).toHaveLength(1);
      expect(c.have).toBe(parts.length);
      expect(c.missing()).toEqual([]);
      expect((await decodeBody(c.text()!, 'en')).game).toEqual(big());
    }
  });

  it('says which parts are missing, and ignores parts of another set and text that is not ours', async () => {
    const parts = await encodeParts(big());
    const other = await encodeParts({ ...big(), money: 1 });
    expect(other[0]!.slice(2, 6)).not.toBe(parts[0]!.slice(2, 6));
    const c = createCollector();
    expect(c.add(parts[1]!)).toBe('added');
    expect(c.add(other[0]!)).toBe('other-set');
    expect(c.add('https://example.com')).toBe('not-ours');
    expect(c.add('')).toBe('not-ours');
    expect(c.total).toBe(parts.length);
    expect(c.missing()).toEqual(parts.map((_, i) => i + 1).filter((i) => i !== 2));
    expect(c.text()).toBeNull();
    c.reset();
    expect(c.total).toBe(0);
    expect(c.add(other[0]!)).toBe('added');
  });

  it('a part with a damaged chunk joins, and the checksum refuses the result', async () => {
    const parts = await encodeParts(big());
    const bad = parts.slice();
    const p = bad[1]!;
    bad[1] = p.slice(0, 40) + (p[40] === 'A' ? 'B' : 'A') + p.slice(41);
    const c = createCollector();
    for (const x of bad) c.add(x);
    expect(['checksum', 'format']).toContain(await reason(decodeBody(c.text()!, 'en')));
  });

  it('parsePart refuses bad numbering, oversized chunks and foreign characters', () => {
    expect(parsePart('N9ABCD0102:AB')).toEqual({ id: 'ABCD', i: 1, n: 2, chunk: 'AB' });
    expect(parsePart('  N9ABCD0102:AB \n')).not.toBeNull();
    for (const t of ['N9ABCD0002:AB', 'N9ABCD0302:AB', 'N9ABCD0100:AB', 'N9ABCD0131:AB', 'N9abcd0102:AB', 'N9ABCD0102:ab', 'N9ABCD0102:', `N9ABCD0102:${'A'.repeat(1201)}`, 'X9ABCD0102:AB']) {
      expect(parsePart(t)).toBeNull();
    }
  });

  it('pasted parts (one per line or run together) and a whole code both read', async () => {
    const parts = await encodeParts(big());
    for (const text of [parts.join('\n'), shuffled(parts, 7).join('\r\n'), parts.join(''), parts.join('  ')]) {
      const r = readText(text);
      expect('collector' in r && r.collector.text() !== null).toBe(true);
      expect((await decodeCode(text, 'en')).game).toEqual(big());
    }
    const some = readText(parts.slice(1).join('\n'));
    expect('collector' in some && some.collector.missing()).toEqual([1]);
    expect(await reason(decodeCode(parts.slice(1).join('\n'), 'en'))).toBe('format');
    const other = await encodeParts({ ...big(), money: 1 });
    expect(await reason(() => readText(`${parts[0]}\n${other[1]}`))).toBe('format');
  });

  it('splitting refuses a save that would need more than MAX_PARTS codes', () => {
    expect(splitParts('A'.repeat(PART_CHARS * MAX_PARTS))).toHaveLength(MAX_PARTS);
    expect(() => splitParts('A'.repeat(PART_CHARS * MAX_PARTS + 1))).toThrow(TransferRefused);
    expect(() => splitParts('AAA', 10)).toThrow();
  });
});

describe('checking an imported save', () => {
  const ok = (game: unknown, version = SAVE_VERSION) => checkSave(JSON.parse(doc(game, version)), 'en');

  it('accepts the current format and keeps every value', () => {
    expect(ok(played())).toEqual({ game: played(), version: SAVE_VERSION });
  });

  it('refuses another document, a newer format and formats from before transfer codes existed', async () => {
    expect(await reason(() => checkSave({ format: 'other', version: SAVE_VERSION, game: played() }, 'en'))).toBe('content');
    expect(await reason(() => checkSave([], 'en'))).toBe('content');
    expect(await reason(() => checkSave({ format: 'nines-save', version: '5', game: played() }, 'en'))).toBe('content');
    expect(await reason(() => checkSave({ format: 'nines-save', version: 5.5, game: played() }, 'en'))).toBe('content');
    expect(await reason(() => ok(played(), SAVE_VERSION + 1))).toBe('newer');
    for (let v = 1; v < MIN_SAVE_VERSION; v++) expect(await reason(() => ok(played(), v))).toBe('version');
    expect(await reason(() => checkSave({ format: 'nines-save', version: SAVE_VERSION, game: [] }, 'en'))).toBe('content');
  });

  it('runs the migrations from MIN_SAVE_VERSION up (none yet while that is the current format)', () => {
    for (let v = MIN_SAVE_VERSION; v < SAVE_VERSION; v++) expect(MIGRATIONS[v]).toBeTypeOf('function');
    // a format-MIN save walks the chain and lands on a game of the current format
    const g = played() as unknown as Record<string, unknown>;
    expect(ok(g, MIN_SAVE_VERSION).game.money).toBe(350);
  });

  it('refuses a field of the wrong kind or a missing field', async () => {
    for (const [k, v] of [['money', '350'], ['quests', []], ['items', {}], ['earlyPlayer', 'true'], ['player', null], ['seed', null], ['path', 3], ['locale', 7]] as const) {
      expect(await reason(() => ok({ ...played(), [k]: v })), k).toBe('content');
    }
    const { tokens: _t, ...noTokens } = played();
    expect(await reason(() => ok(noTokens))).toBe('content');
    expect(await reason(() => ok({ ...played(), player: { map: 'junior-village', x: 1, y: 2 } }))).toBe('content');
    expect(await reason(() => ok({ ...played(), player: { ...played().player, x: '1' } }))).toBe('content');
  });

  it('refuses dangerous keys, deep nesting, long strings, huge numbers and too many entries', async () => {
    const proto = JSON.parse(doc(played()).replace('"flags":{}', '"flags":{"__proto__":{"polluted":true}}'));
    expect(await reason(() => checkSave(proto, 'en'))).toBe('content');
    expect(({} as Record<string, unknown>)['polluted']).toBeUndefined();
    expect(await reason(() => ok({ ...played(), flags: { constructor: true } }))).toBe('content');
    expect(await reason(() => ok({ ...played(), flags: { 'a b': true } }))).toBe('content');
    expect(await reason(() => ok({ ...played(), hints: { q: [[[['deep']]]] } }))).toBe('content');
    expect(await reason(() => ok({ ...played(), items: ['x'.repeat(201)] }))).toBe('content');
    expect(await reason(() => ok({ ...played(), money: 1e13 }))).toBe('content');
    expect(await reason(() => ok({ ...played(), items: Array.from({ length: 1001 }, (_, i) => `i${i}`) }))).toBe('too_big');
    const many: Record<string, boolean> = {};
    for (let i = 0; i < 1001; i++) many[`f${i}`] = true;
    expect(await reason(() => ok({ ...played(), flags: many }))).toBe('too_big');
  });

  it("repairs values like any stored save: karma clamped, a negative token count to 0, unknown fields dropped", () => {
    const out = ok({ ...played(), karma: -500, tokens: -3, extra: 'dropped' });
    expect(out.game.karma).toBe(-100);
    expect(out.game.tokens).toBe(0);
    expect('extra' in out.game).toBe(false);
  });
});

describe('the early-player marker stays the save’s own', () => {
  it('an imported save keeps its marker, true or false', async () => {
    for (const early of [true, false]) {
      const g = { ...played(), earlyPlayer: early };
      expect((await decodeCode(await encodeCode(g), 'en')).game.earlyPlayer).toBe(early);
    }
  });

  it('an import cannot mint the marker: no pre-5 save is accepted, and only a stored true counts', async () => {
    // MIGRATIONS[4] would make a format-4 save an early player: such codes are refused
    const v4 = { ...played() } as Record<string, unknown>;
    delete v4['earlyPlayer'];
    expect(await reason(decodeBody(handCode(doc(v4, 4)), 'en'))).toBe('version');
    expect(await reason(decodeBody(handCode(doc(v4, 1)), 'en'))).toBe('version');
    // a format-5+ save without the marker or with anything but true is refused or stays false
    expect(await reason(decodeBody(handCode(doc(v4)), 'en'))).toBe('content');
    expect(await reason(decodeBody(handCode(doc({ ...played(), earlyPlayer: 1 })), 'en'))).toBe('content');
  });

  it("the receiving device's marker is not mixed in: replacing an early player's save with a non-early one", async () => {
    const storage = memoryStorage({ [SAVE_KEY]: serialize({ ...played(), earlyPlayer: true }) });
    const { slot } = openSave(storage, 'en', 1);
    const incoming = (await decodeCode(await encodeCode({ ...newGame('en', 5, true), money: 10 }), 'en')).game;
    expect(incoming.earlyPlayer).toBe(false);
    expect(slot.replace(incoming)).toEqual({ ok: true, backup: `${IMPORT_BACKUP_PREFIX}1` });
    expect(JSON.parse(storage.data.get(SAVE_KEY)!).game.earlyPlayer).toBe(false);
    // the old save, marker and all, waits in the backup
    expect(JSON.parse(storage.data.get(`${IMPORT_BACKUP_PREFIX}1`)!).game.earlyPlayer).toBe(true);
  });
});

describe('importing into the save slot', () => {
  it('backs up the stored save first, writes the import, then writes nothing more', () => {
    const before = serialize(played());
    const storage = memoryStorage({ [SAVE_KEY]: before, [`${IMPORT_BACKUP_PREFIX}1`]: 'older backup' });
    const { game, slot } = openSave(storage, 'en', 1);
    const incoming = { ...newGame('en', 3), money: 77 };
    expect(slot.replace(incoming)).toEqual({ ok: true, backup: `${IMPORT_BACKUP_PREFIX}2` });
    expect(storage.data.get(`${IMPORT_BACKUP_PREFIX}1`)).toBe('older backup'); // never overwritten
    expect(storage.data.get(`${IMPORT_BACKUP_PREFIX}2`)).toBe(before);
    expect(storage.data.get(SAVE_KEY)).toBe(serialize(incoming));
    // the running game's old state can no longer overwrite the import before the reload
    expect(slot.writable).toBe(false);
    expect(slot.save(game)).toBe(false);
    expect(storage.data.get(SAVE_KEY)).toBe(serialize(incoming));
  });

  it('another tab opened before the import stops writing instead of saving its old game over it', () => {
    const storage = memoryStorage({ [SAVE_KEY]: serialize(played()) });
    const tabA = openSave(storage, 'en', 1);
    const tabB = openSave(storage, 'en', 1);
    const incoming = { ...newGame('en', 3), money: 77 };
    expect(tabA.slot.replace(incoming).ok).toBe(true);
    expect(storage.data.get(IMPORT_MARK_KEY)).toBe('1');
    expect(tabB.slot.writable).toBe(true);
    expect(tabB.slot.save(tabB.game)).toBe(false);
    expect(tabB.slot.writable).toBe(false);
    expect(tabB.slot.replace(played())).toEqual({ ok: false, reason: 'storage' });
    expect(storage.data.get(SAVE_KEY)).toBe(serialize(incoming));
    // after the reload, a tab opens with the new mark and saves as usual; a second import counts on
    const again = openSave(storage, 'en', 1);
    expect(again.slot.save(again.game)).toBe(true);
    expect(again.slot.replace(played()).ok).toBe(true);
    expect(storage.data.get(IMPORT_MARK_KEY)).toBe('2');
  });

  it('an empty slot needs no backup', () => {
    const storage = memoryStorage();
    const { slot } = openSave(storage, 'en', 1);
    expect(slot.replace(played())).toEqual({ ok: true, backup: null });
    expect(storage.data.get(SAVE_KEY)).toBe(serialize(played()));
  });

  it('refuses over a newer save, found at start or written by another tab meanwhile', () => {
    const newer = JSON.stringify({ format: 'nines-save', version: SAVE_VERSION + 1, game: {} });
    const a = memoryStorage({ [SAVE_KEY]: newer });
    expect(openSave(a, 'en', 1).slot.replace(played())).toEqual({ ok: false, reason: 'newer' });
    expect(a.data.get(SAVE_KEY)).toBe(newer);
    const b = memoryStorage({ [SAVE_KEY]: serialize(played()) });
    const { slot } = openSave(b, 'en', 1);
    b.data.set(SAVE_KEY, newer);
    expect(slot.replace(newGame('en'))).toEqual({ ok: false, reason: 'newer' });
    expect(b.data.get(SAVE_KEY)).toBe(newer);
  });

  it('writes nothing when the backup cannot be stored', () => {
    const before = serialize(played());
    const data = new Map([[SAVE_KEY, before]]);
    const storage = {
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => {
        if (k.startsWith(IMPORT_BACKUP_PREFIX)) throw new Error('QuotaExceededError');
        data.set(k, v);
      },
    };
    const { slot } = openSave(storage, 'en', 1);
    expect(slot.replace(newGame('en'))).toEqual({ ok: false, reason: 'storage' });
    expect(data.get(SAVE_KEY)).toBe(before);
    expect(slot.writable).toBe(true);
  });
});

describe('what the confirmation shows', () => {
  it('summarizes quests done, money and XP; a new game has no progress', () => {
    expect(summarize(played())).toEqual({ questsDone: 2, money: 350, xp: 45 });
    expect(hasProgress(newGame('en'))).toBe(false);
    expect(hasProgress(played())).toBe(true);
    expect(hasProgress({ ...newGame('en'), money: 1 })).toBe(true);
  });
});
