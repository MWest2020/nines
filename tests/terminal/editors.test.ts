// The vim and nano emulations (src/terminal/vim.ts, nano.ts), driven by simulated key sequences:
// modes, motions, edits, undo, search, the command line, saving and quitting, and the
// first-timer who cannot get out of vim.

import { describe, expect, it } from 'vitest';
import { nanoKey, nanoPromptLine, nanoShortcuts, nanoText, nanoTypeText, newNano, type NanoState } from '../../src/terminal/nano';
import { FLAILS_FOR_HINT, newVim, vimKey, vimRuler, vimStatus, vimText, vimType, type VimEffect, type VimState } from '../../src/terminal/vim';

const keys = (st: VimState, ...ks: string[]): VimEffect => {
  let last: VimEffect = {};
  for (const k of ks) {
    const e = vimKey(st, k);
    if (e.save || e.quit) last = { ...last, ...e };
  }
  return last;
};
const vim = (text = 'alpha beta\ngamma delta\nepsilon\n') => newVim('/home/dev/f.txt', text);

describe('vim: modes and the status line', () => {
  it('opens in normal mode with vim\'s file message; i, Esc, : and / switch modes', () => {
    const st = vim();
    expect(st.mode).toBe('normal');
    expect(vimStatus(st)).toBe('"/home/dev/f.txt" 3L, 31B');
    expect(newVim('/tmp/new.txt', '', true).message).toBe('"/tmp/new.txt" [New]');
    vimKey(st, 'i');
    expect(vimStatus(st)).toBe('-- INSERT --');
    vimKey(st, 'Escape');
    expect(st.mode).toBe('normal');
    vimType(st, ':set nu');
    expect(vimStatus(st)).toBe(':set nu');
    vimKey(st, 'Enter');
    expect(st.number).toBe(true);
    vimType(st, ':set nonumber\n');
    expect(st.number).toBe(false);
    vimKey(st, '/');
    expect(vimStatus(st)).toBe('/');
    vimKey(st, 'Escape');
    expect(st.mode).toBe('normal');
  });
  it('typing in normal mode does not insert text', () => {
    const st = vim();
    vimType(st, 'hjkl');
    expect(vimText(st)).toBe('alpha beta\ngamma delta\nepsilon\n');
  });
  it('the ruler shows line, column and where in the file', () => {
    const st = vim();
    vimType(st, 'jw');
    expect(vimRuler(st, 20)).toBe('2,7           All');
  });
});

describe('vim: inserting', () => {
  it('i inserts before, a after, I and A at the ends, o and O open lines', () => {
    const st = vim('abc\n');
    vimType(st, 'iX\x1b');
    expect(st.lines).toEqual(['Xabc']);
    vimType(st, 'aY\x1b');
    expect(st.lines).toEqual(['XYabc']);
    vimType(st, 'A!\x1b');
    expect(st.lines).toEqual(['XYabc!']);
    vimType(st, 'I>\x1b');
    expect(st.lines).toEqual(['>XYabc!']);
    vimType(st, 'onext\x1b');
    expect(st.lines).toEqual(['>XYabc!', 'next']);
    vimType(st, 'Oabove\x1b');
    expect(st.lines).toEqual(['>XYabc!', 'above', 'next']);
  });
  it('Enter splits a line, Backspace joins it back, Esc steps the cursor left', () => {
    const st = vim('onetwo\n');
    vimType(st, '3li');
    vimKey(st, 'Enter');
    expect(st.lines).toEqual(['one', 'two']);
    vimKey(st, 'Backspace');
    expect(st.lines).toEqual(['onetwo']);
    expect(st.col).toBe(3);
    vimKey(st, 'Escape');
    expect(st.col).toBe(2);
  });
  it('Tab inserts a tab, or spaces after :set expandtab', () => {
    const st = vim('x\n');
    vimType(st, 'i');
    vimKey(st, 'Tab');
    vimKey(st, 'Escape');
    expect(st.lines[0]).toBe('\tx');
    vimType(st, ':set et\n0i');
    vimKey(st, 'Tab');
    expect(st.lines[0]).toBe('    \tx');
  });
});

describe('vim: motions', () => {
  it('h j k l, w b e, 0 ^ $, gg G and counts', () => {
    const st = vim('  alpha beta\ngamma delta\nepsilon\n');
    vimType(st, 'w');
    expect([st.row, st.col]).toEqual([0, 2]);
    vimType(st, 'w');
    expect(st.col).toBe(8);
    vimType(st, 'e');
    expect(st.col).toBe(11);
    vimType(st, 'b');
    expect(st.col).toBe(8);
    vimType(st, '0');
    expect(st.col).toBe(0);
    vimType(st, '^');
    expect(st.col).toBe(2);
    vimType(st, '$');
    expect(st.col).toBe(11); // on the last character in normal mode
    vimType(st, 'j');
    expect([st.row, st.col]).toEqual([1, 10]);
    vimType(st, 'G');
    expect(st.row).toBe(2);
    vimType(st, 'gg');
    expect(st.row).toBe(0);
    vimType(st, '2G');
    expect(st.row).toBe(1);
    vimType(st, '3l');
    expect(st.col).toBe(3);
    vimType(st, 'k10j');
    expect(st.row).toBe(2);
    vimKey(st, 'ArrowUp');
    expect(st.row).toBe(1);
  });
  it('w crosses lines', () => {
    const st = vim('one\ntwo\n');
    vimType(st, 'w');
    expect([st.row, st.col]).toEqual([1, 0]);
  });
});

describe('vim: editing, registers and undo', () => {
  it('x, dd, yy, p, P and u', () => {
    const st = vim('abc\ndef\nghi\n');
    vimType(st, 'x');
    expect(st.lines[0]).toBe('bc');
    vimType(st, 'u');
    expect(st.lines[0]).toBe('abc');
    vimType(st, 'dd');
    expect(st.lines).toEqual(['def', 'ghi']);
    vimType(st, 'p');
    expect(st.lines).toEqual(['def', 'abc', 'ghi']);
    vimType(st, 'yyP');
    expect(st.lines).toEqual(['def', 'abc', 'abc', 'ghi']);
    vimType(st, '2dd');
    expect(st.lines).toEqual(['def', 'ghi']);
    vimType(st, 'uu');
    expect(st.lines).toEqual(['def', 'abc', 'ghi']);
    vimKey(st, 'C-r');
    expect(st.lines).toEqual(['def', 'abc', 'abc', 'ghi']);
    expect(st.modified).toBe(true);
  });
  it('dw, cw, D, C, r and J', () => {
    const st = vim('one two three\nfour\n');
    vimType(st, 'dw');
    expect(st.lines[0]).toBe('two three');
    vimType(st, 'cwTWO\x1b');
    expect(st.lines[0]).toBe('TWO three');
    vimType(st, 'wD');
    expect(st.lines[0]).toBe('TWO ');
    vimType(st, '0rt');
    expect(st.lines[0]).toBe('tWO ');
    vimType(st, 'J');
    expect(st.lines).toEqual(['tWO four']);
    vimType(st, '0Cnew\x1b');
    expect(st.lines).toEqual(['new']);
  });
  it('one insert is one undo step', () => {
    const st = vim('a\n');
    vimType(st, 'ihello world\x1b');
    vimType(st, 'u');
    expect(st.lines).toEqual(['a']);
  });
});

describe('vim: search', () => {
  it('/pattern, n and N, wrapping, and a miss', () => {
    const st = vim('foo\nbar foo\nbaz\nfoo end\n');
    vimType(st, '/foo\n');
    expect([st.row, st.col]).toEqual([1, 4]);
    vimType(st, 'n');
    expect([st.row, st.col]).toEqual([3, 0]);
    vimType(st, 'n');
    expect([st.row, st.col]).toEqual([0, 0]);
    expect(st.message).toBe('search hit BOTTOM, continuing at TOP');
    vimType(st, 'N');
    expect([st.row, st.col]).toEqual([3, 0]);
    vimType(st, '/nothere\n');
    expect(st.message).toBe('E486: Pattern not found: nothere');
    expect(st.error).toBe(true);
  });
});

describe('vim: the command line', () => {
  it(':w saves and keeps editing; :q quits a clean buffer', () => {
    const st = vim('a\n');
    vimType(st, 'ib\x1b');
    const w = vimType(st, ':w\n');
    expect(w).toEqual({ save: { text: 'ba\n' } });
    expect(st.message).toBe('"/home/dev/f.txt" 1L, 3B written');
    expect(st.modified).toBe(false);
    expect(vimType(st, ':q\n')).toEqual({ quit: true });
  });
  it(':wq and :x save and quit; ZZ too', () => {
    const st = vim('a\n');
    vimType(st, 'ddiport 8080\x1b');
    expect(vimType(st, ':wq\n')).toEqual({ save: { text: 'port 8080\n' }, quit: true });
    const x = vim('a\n');
    vimType(x, 'x');
    expect(vimType(x, ':x\n')).toEqual({ save: { text: '' }, quit: true });
    // :x on an unchanged buffer quits without writing
    expect(vimType(vim(), ':x\n')).toEqual({ quit: true });
    const z = vim('a\n');
    vimType(z, 'x');
    expect(vimType(z, 'ZZ')).toEqual({ save: { text: '' }, quit: true });
  });
  it(':q on a changed buffer refuses with E37; :q! discards', () => {
    const st = vim('a\n');
    vimType(st, 'x');
    expect(vimType(st, ':q\n')).toEqual({});
    expect(st.message).toBe('E37: No write since last change (add ! to override)');
    expect(vimType(st, ':q!\n')).toEqual({ quit: true });
  });
  it(':N goes to a line, :s and :%s substitute, unknown commands get E492', () => {
    const st = vim('listn 80;\nlistn 443;\n');
    vimType(st, ':2\n');
    expect(st.row).toBe(1);
    vimType(st, ':s/listn/listen/\n');
    expect(st.lines).toEqual(['listn 80;', 'listen 443;']);
    vimType(st, ':%s/listn/listen/g\n');
    expect(st.lines).toEqual(['listen 80;', 'listen 443;']);
    vimType(st, ':frobnicate\n');
    expect(st.message).toBe('E492: Not an editor command: frobnicate');
    vimType(st, ':w backup.conf\n');
    expect(st.modified).toBe(true); // writing elsewhere leaves this buffer modified
  });
  it(':w name saves under another name', () => {
    const st = vim('a\n');
    expect(vimType(st, ':w other.txt\n')).toEqual({ save: { text: 'a\n', as: 'other.txt' } });
  });
  it('Backspace on an empty command line goes back to normal mode', () => {
    const st = vim();
    vimType(st, ':');
    vimKey(st, 'Backspace');
    expect(st.mode).toBe('normal');
  });
});

describe('vim: the first-timer who cannot get out', () => {
  it('Esc again and again, Ctrl-C and :q on a changed file bring the hint', () => {
    const st = vim();
    vimType(st, 'ihello');
    // still in insert mode, they type the command as text
    vimType(st, ':q\n');
    expect(st.lines.slice(0, 2)).toEqual(['hello:q', 'alpha beta']);
    expect(st.flails).toBe(1);
    vimKey(st, 'Escape');
    vimType(st, '\x1b\x1b\x1b');
    expect(st.flails).toBe(2);
    expect(st.hint).toBe(false);
    vimKey(st, 'C-c');
    expect(st.message).toBe('Type  :qa!  and press <Enter> to abandon all changes and exit Vim');
    expect(st.flails).toBe(FLAILS_FOR_HINT);
    expect(st.hint).toBe(true);
    expect(vimType(st, ':q!\n')).toEqual({ quit: true });
  });
  it('a vim user\'s habits do not trigger it: one or two Esc, a clean :wq', () => {
    const st = vim();
    vimType(st, 'ix\x1b\x1b');
    vimType(st, 'jix\x1b\x1b');
    vimType(st, ':wq\n');
    expect(st.flails).toBe(0);
    expect(st.hint).toBe(false);
  });
});

describe('vim: bounds', () => {
  it('a held p cannot grow the buffer without bound', () => {
    const st = vim('x\n');
    vimType(st, 'yy');
    for (let i = 0; i < 30; i++) vimType(st, '999p');
    expect(st.lines.length).toBeLessThanOrEqual(20_000);
  });
});

const nano = (text = 'one\ntwo\nthree\n'): NanoState => newNano('/etc/app.conf', text);

describe('nano', () => {
  it('opens with nano\'s read message; typing edits at the cursor; arrows move', () => {
    const st = nano();
    expect(st.message).toBe('[ Read 3 lines ]');
    expect(newNano('/tmp/x', '', true).message).toBe('[ New File ]');
    nanoKey(st, 'ArrowDown');
    nanoKey(st, 'End');
    nanoTypeText(st, '!');
    expect(st.lines).toEqual(['one', 'two!', 'three']);
    nanoKey(st, 'Enter');
    nanoTypeText(st, 'new');
    expect(st.lines).toEqual(['one', 'two!', 'new', 'three']);
    nanoKey(st, 'Backspace');
    nanoKey(st, 'Backspace');
    nanoKey(st, 'Backspace');
    nanoKey(st, 'Backspace');
    expect(st.lines).toEqual(['one', 'two!', 'three']);
    nanoKey(st, 'ArrowLeft');
    expect(st.col).toBe(3);
    expect(st.modified).toBe(true);
  });
  it('^O asks for the file name and writes; ^S writes at once', () => {
    const st = nano();
    nanoTypeText(st, 'X');
    expect(nanoKey(st, 'C-o')).toEqual({});
    expect(nanoPromptLine(st)).toBe('File Name to Write: /etc/app.conf');
    expect(nanoShortcuts(st)[1]).toEqual([['^C', 'Cancel']]);
    expect(nanoKey(st, 'Enter')).toEqual({ save: { text: 'Xone\ntwo\nthree\n' } });
    expect(st.message).toBe('[ Wrote 3 lines ]');
    expect(st.modified).toBe(false);
    nanoTypeText(st, 'Y');
    expect(nanoKey(st, 'C-s')).toEqual({ save: { text: 'XYone\ntwo\nthree\n' } });
  });
  it('^X on a changed buffer asks Save modified buffer? Y writes and exits, N discards, ^C stays', () => {
    const st = nano();
    nanoTypeText(st, 'X');
    expect(nanoKey(st, 'C-x')).toEqual({});
    expect(nanoPromptLine(st)).toBe('Save modified buffer?  ');
    nanoKey(st, 'C-c');
    expect(st.prompt).toBeNull();
    expect(st.message).toBe('[ Cancelled ]');
    nanoKey(st, 'C-x');
    nanoKey(st, 'y');
    expect(nanoPromptLine(st)).toBe('File Name to Write: /etc/app.conf');
    expect(nanoKey(st, 'Enter')).toEqual({ save: { text: 'Xone\ntwo\nthree\n' }, quit: true });
    const n = nano();
    nanoTypeText(n, 'X');
    nanoKey(n, 'C-x');
    expect(nanoKey(n, 'n')).toEqual({ quit: true });
    expect(nanoKey(nano(), 'C-x')).toEqual({ quit: true });
  });
  it('^W searches (case-insensitive, wrapping, repeating); a miss says so', () => {
    const st = nano('alpha\nbeta\nAlpha two\n');
    nanoKey(st, 'C-w');
    nanoTypeText(st, 'alpha');
    nanoKey(st, 'Enter');
    expect([st.row, st.col]).toEqual([2, 0]);
    nanoKey(st, 'C-w');
    expect(nanoPromptLine(st)).toBe('Search [alpha]: ');
    nanoKey(st, 'Enter');
    expect([st.row, st.col]).toEqual([0, 0]);
    expect(st.message).toBe('[ Search Wrapped ]');
    nanoKey(st, 'C-w');
    nanoTypeText(st, 'zzz');
    nanoKey(st, 'Enter');
    expect(st.message).toBe('[ "zzz" not found ]');
  });
  it('^K cuts lines (consecutive cuts collect) and ^U pastes them', () => {
    const st = nano('a\nb\nc\nd\n');
    nanoKey(st, 'C-k');
    nanoKey(st, 'C-k');
    expect(st.lines).toEqual(['c', 'd']);
    nanoKey(st, 'ArrowDown');
    nanoKey(st, 'C-u');
    expect(st.lines).toEqual(['c', 'a', 'b', 'd']);
    expect(nanoText(st)).toBe('c\na\nb\nd\n');
  });
  it('^C tells where the cursor is; the shortcut bar is nano\'s', () => {
    const st = nano();
    nanoKey(st, 'C-c');
    expect(st.message).toMatch(/^\[ line 1\/3 \(33%\), col 1\/4 \(25%\), char 1\/14 \(7%\) \]$/);
    expect(nanoShortcuts(st)[0]!.map(([k]) => k)).toEqual(['^G', '^O', '^W', '^K', '^C']);
    expect(nanoShortcuts(st)[1]!.map(([k, l]) => `${k} ${l}`)).toContain('^X Exit');
  });
});

describe('vim after review', () => {
  it('dw on the last word deletes all of it; cw on blanks changes only the blanks', () => {
    const st = vim('foo bar\n');
    vimType(st, 'wdw');
    expect(st.lines[0]).toBe('foo ');
    const c = vim('hello   world\n');
    vimType(c, '5lcw-\x1b');
    expect(c.lines[0]).toBe('hello-world');
  });
  it('patterns are vim\'s: ( + ? are literal, \\/ in :s is a slash, ^ anchors to the line start', () => {
    const st = vim('call foo(1)\na+b\nroot /var/www;\nxfoo\nfoo\n');
    vimType(st, '/foo(\n');
    expect([st.row, st.col]).toEqual([0, 5]);
    vimType(st, '/a+b\n');
    expect(st.row).toBe(1);
    vimType(st, ':%s/\\/var/\\/srv/\n');
    expect(st.lines[2]).toBe('root /srv/www;');
    vimType(st, 'gg/^foo\n');
    expect([st.row, st.col]).toEqual([4, 0]);
    vimType(st, '/\\(a\\|b\\)+\n');
    expect(st.message).not.toMatch(/E486/);
    expect(st.row).toBe(1);
  });
  it('undo back to the written text is not a change: :q quits', () => {
    const st = vim('a\n');
    vimType(st, 'ihello\x1bu');
    expect(st.modified).toBe(false);
    expect(vimType(st, ':q\n')).toEqual({ quit: true });
    const w = vim('a\nb\n');
    vimType(w, 'dd:w\nddu');
    expect(w.modified).toBe(false);
    expect(st.flails).toBe(0);
  });
  it(':e! goes back to the last write; :set number? answers', () => {
    const st = vim('a\n');
    vimType(st, 'ib\x1b:w\nic\x1b:e!\n');
    expect(st.lines).toEqual(['ba']);
    vimType(st, ':set number?\n');
    expect(st.message).toBe('  nonumber');
  });
});
