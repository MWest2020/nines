// An Android keyboard's changes to vim's and nano's catcher, as keys (src/game/terminal/ime.ts;
// Mark's S23, 2 Dec 2026: vim did nothing while the keyboard composed a word).

import { describe, expect, it } from 'vitest';
import { textDelta } from '../../src/game/terminal/ime';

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
