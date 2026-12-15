// An Android keyboard's changes to vim's and nano's catcher, as keys (src/game/terminal/ime.ts;
// Mark's S23, 2 Dec 2026: vim did nothing while the keyboard composed a word).

import { describe, expect, it } from 'vitest';
import { plainField, plainPunctuation, textDelta } from '../../src/game/terminal/ime';

describe('textDelta', () => {
  it('turns each letter of a word being composed into one key, at once', () => {
    const seen = [' ', ' i', ' ih', ' ihe'];
    const keys = seen.slice(1).map((v, i) => textDelta(seen[i]!, v));
    expect(keys).toEqual([
      { back: 0, text: 'i' },
      { back: 0, text: 'h' },
      { back: 0, text: 'e' },
    ]);
  });

  it('is nothing when the keyboard commits the word it showed', () => {
    expect(textDelta(' hello', ' hello')).toEqual({ back: 0, text: '' });
  });

  it('replays a correction from the first difference', () => {
    expect(textDelta(' helo', ' hello')).toEqual({ back: 1, text: 'lo' });
    expect(textDelta(' teh', ' the ')).toEqual({ back: 2, text: 'he ' });
  });

  it('is a Backspace when the sentinel goes (an emptied field)', () => {
    expect(textDelta(' ', '')).toEqual({ back: 1, text: '' });
    expect(textDelta(' ab', '')).toEqual({ back: 3, text: '' });
  });

  it('keeps a line break and a swiped word whole', () => {
    expect(textDelta(' ', ' \n')).toEqual({ back: 0, text: '\n' });
    expect(textDelta(' ', ' hello')).toEqual({ back: 0, text: 'hello' });
  });
});

// An iPhone's Smart Punctuation (#98): what its keyboard makes of quotes, dashes and dots is turned
// back into the keys the player pressed.
describe('plainPunctuation', () => {
  it('straightens curly quotes and primes', () => {
    expect(plainPunctuation('echo “hi”')).toBe('echo "hi"');
    expect(plainPunctuation("sed ‘s/a/b/’ f")).toBe("sed 's/a/b/' f");
    expect(plainPunctuation('„a‟ ‚b‛ ′c″')).toBe('"a" \'b\' \'c"');
  });

  it('turns an em dash back into two hyphens, an en dash into one, an ellipsis into three dots', () => {
    expect(plainPunctuation('ls —all')).toBe('ls --all');
    expect(plainPunctuation('git log —oneline –n 3')).toBe('git log --oneline -n 3');
    expect(plainPunctuation('cd …')).toBe('cd ...');
    expect(plainPunctuation('a b')).toBe('a b');
  });

  it('leaves everything else alone, other non-ASCII text too', () => {
    const plain = 'kubectl get pods -n "kube-system" | grep \'^web\' && echo café → €1 «»';
    expect(plainPunctuation(plain)).toBe(plain);
  });
});

describe('plainField', () => {
  const field = (value: string, at = value.length, end = at) => {
    const f = {
      value,
      selectionStart: at as number | null,
      selectionEnd: end as number | null,
      setSelectionRange(a: number, b: number) {
        f.selectionStart = a;
        f.selectionEnd = b;
      },
    };
    return f;
  };

  it('changes nothing in plain text', () => {
    const f = field('ls -la', 3);
    expect(plainField(f)).toBe(false);
    expect(f).toMatchObject({ value: 'ls -la', selectionStart: 3 });
  });

  it('keeps the caret right after the character that was typed', () => {
    // iOS just turned the second "-" into an em dash, caret after it, text after the caret
    const f = field('ls — /tmp', 4);
    expect(plainField(f)).toBe(true);
    expect(f).toMatchObject({ value: 'ls -- /tmp', selectionStart: 5, selectionEnd: 5 });
    const q = field('echo “hi”', 9);
    expect(plainField(q)).toBe(true);
    expect(q).toMatchObject({ value: 'echo "hi"', selectionStart: 9 });
  });

  it('keeps a selection over the same text', () => {
    const f = field('a…b…c', 2, 4);
    plainField(f);
    expect(f).toMatchObject({ value: 'a...b...c', selectionStart: 4, selectionEnd: 8 });
  });
});

describe('vim and nano with an iPhone keyboard (both sides plain, ModalEditor.onInput)', () => {
  const keys = (before: string, after: string) => textDelta(plainPunctuation(before), plainPunctuation(after));
  it('the second hyphen that iOS turns into an em dash is one more hyphen', () => {
    expect(keys(' ls -', ' ls \u2014')).toEqual({ back: 0, text: '-' });
  });
  it('Backspace over the em dash takes both hyphens; iOS turning it back into -- changes nothing', () => {
    expect(keys(' ls \u2014', ' ls ')).toEqual({ back: 2, text: '' });
    expect(keys(' ls \u2014', ' ls --')).toEqual({ back: 0, text: '' });
  });
  it('the third dot that becomes an ellipsis is one more dot', () => {
    expect(keys(' ..', ' \u2026')).toEqual({ back: 0, text: '.' });
  });
});

