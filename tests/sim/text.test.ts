// tr and sed (src/sim/shell/text.ts): the stream editors the arcade's One-liner and Reverse
// cabinets use (DESIGN.md, Senior Metropolis, The arcade), checked against what GNU tr and sed print.

import { describe, expect, it } from 'vitest';
import type { ScenarioSpec } from '../../src/content/types';
import { sedPattern, trSet } from '../../src/sim/shell/text';
import { FIXTURE, session, sh } from '../helpers';

const spec: ScenarioSpec = {
  ...FIXTURE,
  files: {
    ...FIXTURE.files,
    '/home/dev/hosts.txt': 'web-01 up\nweb-02 down\ndb-01 up\n# spare\nweb-03 down\n',
    '/home/dev/words.txt': 'Hello   World\nfoo bar\n',
  },
};
const box = () => session(spec);

describe('tr', () => {
  it('translates sets with ranges and classes, padding SET2 with its last character', () => {
    const s = box();
    expect(sh(s, 'cat words.txt | tr a-z A-Z')).toBe('HELLO   WORLD\nFOO BAR');
    expect(sh(s, "tr '[:lower:]' '[:upper:]' < words.txt")).toBe('HELLO   WORLD\nFOO BAR');
    expect(sh(s, 'echo abcde | tr abc x')).toBe('xxxde');
  });
  it('splits and joins lines through \\n', () => {
    const s = box();
    expect(sh(s, "echo 'a b c' | tr ' ' '\\n'")).toBe('a\nb\nc');
    expect(sh(s, "cat words.txt | tr '\\n' ','")).toBe('Hello   World,foo bar,');
  });
  it('-d deletes, -s squeezes, -c complements', () => {
    const s = box();
    expect(sh(s, 'echo hello | tr -d l')).toBe('heo');
    expect(sh(s, "tr -s ' ' < words.txt")).toBe('Hello World\nfoo bar');
    expect(sh(s, "echo 'a1-b2' | tr -cd '[:digit:]\\n'")).toBe('12');
    expect(sh(s, "echo 'aa  bb' | tr -s 'a ' 'x_'")).toBe('x_bb');
  });
  it('answers like tr for missing and extra operands and reversed ranges', () => {
    const s = box();
    expect(sh(s, 'echo x | tr a')).toMatch(/missing operand after 'a'/);
    expect(sh(s, 'echo x | tr -d a b')).toMatch(/extra operand 'b'/);
    expect(sh(s, 'echo x | tr z-a x')).toMatch(/reverse collating sequence/);
    expect(trSet('a-c\\n[:digit:]')).toEqual(['a', 'b', 'c', '\n', ...'0123456789']);
  });
});

describe('tail -n +N', () => {
  it('prints from line N on, so a header can be skipped', () => {
    const s = box();
    expect(sh(s, 'tail -n +4 hosts.txt')).toBe('# spare\nweb-03 down');
    expect(sh(s, 'cat hosts.txt | tail -n +5')).toBe('web-03 down');
    expect(sh(s, 'tail -n 1 hosts.txt')).toBe('web-03 down');
  });
});

describe('sed', () => {
  it('substitutes the first match, or all with g, with & and groups', () => {
    const s = box();
    expect(sh(s, "sed 's/web/www/' hosts.txt | head -n 1")).toBe('www-01 up');
    expect(sh(s, "echo aaa | sed 's/a/b/g'")).toBe('bbb');
    expect(sh(s, "echo aaa | sed 's/a/b/2'")).toBe('aba');
    expect(sh(s, "echo 'web-01 up' | sed 's/[0-9]*$/[&]/'")).toBe('web-01 up[]');
    expect(sh(s, "echo 'web-01 up' | sed 's/\\(.*\\)-\\(.*\\) .*/\\2:\\1/'")).toBe('01:web');
    expect(sh(s, "echo 'web-01 up' | sed -E 's/(.*)-([0-9]+).*/\\2:\\1/'")).toBe('01:web');
    expect(sh(s, "echo a/b | sed 's|/|::|'")).toBe('a::b');
    expect(sh(s, "echo Abc | sed 's/a/x/i'")).toBe('xbc');
  });
  it('reads + ? ( ) as literal characters without -E, as GNU sed does', () => {
    const s = box();
    expect(sh(s, "echo 'a+b' | sed 's/a+b/ok/'")).toBe('ok');
    expect(sh(s, "echo 'aab' | sed 's/a\\+/x/'")).toBe('xb');
    expect(sh(s, "echo 'aab' | sed -E 's/a+/x/'")).toBe('xb');
    expect(sedPattern('[[:digit:]]\\{2\\}', false)).toBe('[0-9]{2}');
  });
  it('prints, deletes and quits by line number, $, regex and ranges', () => {
    const s = box();
    expect(sh(s, "sed -n '2p' hosts.txt")).toBe('web-02 down');
    expect(sh(s, "sed -n '$p' hosts.txt")).toBe('web-03 down');
    expect(sh(s, "sed -n '2,3p' hosts.txt")).toBe('web-02 down\ndb-01 up');
    expect(sh(s, "sed '/^#/d' hosts.txt | wc -l")).toBe('4');
    expect(sh(s, "sed -n '/down/p' hosts.txt")).toBe('web-02 down\nweb-03 down');
    expect(sh(s, "sed -n '/down/!p' hosts.txt")).toBe('web-01 up\ndb-01 up\n# spare');
    expect(sh(s, "sed 2q hosts.txt")).toBe('web-01 up\nweb-02 down');
    expect(sh(s, "sed -n '/db/,$p' hosts.txt")).toBe('db-01 up\n# spare\nweb-03 down');
    expect(sh(s, "sed -n '/web-02/,/spare/p' hosts.txt")).toBe('web-02 down\ndb-01 up\n# spare');
    expect(sh(s, "sed -n '/down/=' hosts.txt")).toBe('2\n5');
  });
  it('runs several commands from ; and from -e, and s///p with -n', () => {
    const s = box();
    expect(sh(s, "sed -e 's/web/w/' -e '/#/d' hosts.txt | head -n 2")).toBe('w-01 up\nw-02 down');
    expect(sh(s, "sed '/#/d; s/ up$//' hosts.txt")).toBe('web-01\nweb-02 down\ndb-01\nweb-03 down');
    expect(sh(s, "sed -n 's/ down$//p' hosts.txt")).toBe('web-02\nweb-03');
  });
  it('edits a file in place with -i', () => {
    const s = box();
    expect(sh(s, "sed -i 's/down/DOWN/' hosts.txt")).toBe('');
    expect(sh(s, 'grep -c DOWN hosts.txt')).toBe('2');
  });
  it('says what is wrong with a script, and refuses a pattern that could run for ages', () => {
    const s = box();
    expect(sh(s, "echo a | sed 's/a/b'")).toMatch(/unterminated `s' command/);
    expect(sh(s, "echo a | sed 'k'")).toMatch(/unknown command: `k'/);
    expect(sh(s, "echo aaaa | sed -E 's/(a+)+$/x/'")).toMatch(/invalid pattern/);
    expect(sh(s, 'sed p nope.txt')).toMatch(/can't read nope.txt/);
  });
});
