// The CTF board's encodings tools (src/sim/shell/codec.ts) and its flag (src/sim/shell/ctf.ts).

import { describe, expect, it } from 'vitest';
import { run } from '../../src/sim/session';
import { trSet } from '../../src/sim/shell/codec';
import { FIXTURE, session, sh } from '../helpers';

describe('xxd', () => {
  it('dumps hex with offsets and text, -p plain, -r -p back to text', () => {
    const s = session(FIXTURE);
    expect(sh(s, 'echo hi | xxd')).toBe('00000000: 6869 0a                                  hi.');
    expect(sh(s, 'echo hi | xxd -p')).toBe('68690a');
    expect(sh(s, 'echo 68690a | xxd -r -p')).toBe('hi');
    expect(sh(s, 'echo 68690a | xxd -r -ps')).toBe('hi');
    expect(sh(s, 'echo hi | xxd -ps')).toBe('68690a');
    expect(sh(s, "echo '4e 49 4e 45 53' | xxd -r -p")).toBe('NINES');
    expect(run(s, 'echo 6869 | xxd -r').exit).toBe(1);
    expect(sh(s, 'xxd notes.txt').split('\n')[0]).toMatch(/^00000000: 616c 7068 610a 6265 7461 0a47 616d 6d61  alpha\.beta\.Gamma$/);
  });
});

describe('tr', () => {
  it('translates, deletes and does rot13', () => {
    const s = session(FIXTURE);
    expect(sh(s, "echo hello | tr 'a-z' 'A-Z'")).toBe('HELLO');
    expect(sh(s, "echo hello | tr -d 'l'")).toBe('heo');
    expect(sh(s, "echo Uryyb | tr 'A-Za-z' 'N-ZA-Mn-za-m'")).toBe('Hello');
    expect(sh(s, "echo 'a  b' | tr -s ' ' ' '")).toBe('a b');
    expect(sh(s, "echo abc | tr '[:lower:]' '[:upper:]'")).toBe('ABC');
    expect(run(s, 'echo x | tr a').exit).toBe(1);
    expect(sh(s, "echo 'a  b' | tr -s ' '")).toBe('a b');
    expect(sh(s, "echo 'Ab1!' | tr -d '[:alpha:]'")).toBe('1!');
    expect(sh(s, "echo abc | tr '[:alfa:]' x")).toBe("tr: invalid character class 'alfa'");
    expect(trSet('z-a')).toMatch(/reverse collating/);
  });
});

describe('flag submit', () => {
  const spec = { ...FIXTURE, ctf: { flag: 'NINES{t3st}' } };
  it('takes the right flag once, says so for a wrong one or one in the wrong shape', () => {
    const s = session(spec);
    expect(run(s, 'flag submit NINES{n0pe}')).toMatchObject({ out: ["Not this square's flag. Keep looking."], exit: 1 });
    expect(sh(s, 'flag submit nines-t3st')).toMatch(/A flag looks like NINES/);
    expect(s.state.flagFound).toBe(false);
    expect(run(s, 'flag submit NINES{t3st}')).toMatchObject({ out: ["Correct: that's the flag. The square is yours."], exit: 0 });
    expect(s.state.flagFound).toBe(true);
    expect(sh(s, 'flag submit NINES{t3st}')).toMatch(/in already/);
    expect(run(s, 'flag').exit).toBe(2);
  });
  it('on a machine without a board it says there is none', () => {
    expect(sh(session(FIXTURE), 'flag submit NINES{t3st}')).toBe('flag: no CTF board is listening on this machine.');
  });
});
