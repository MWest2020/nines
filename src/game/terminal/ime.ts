// What an Android soft keyboard did to vim's and nano's hidden catcher (ModalEditor.ts), as keys.
//
// A keyboard with predictions (Samsung Keyboard, Gboard) composes a word: every letter replaces the
// composing text in the field, and the word is only committed at a space, Enter or a tap elsewhere.
// Waiting for that commit meant vim did nothing at all while the player typed `i`, `dd` or `:wq`
// (Mark's S23, 2 Dec 2026: "vim openen brak ook alles"). So each change is turned into keys at once:
// the characters taken off the end and the characters added after what stayed the same. The editors'
// cursor sits where the last typed key left it, so a change inside the word ("helo" corrected to
// "hello") is replayed from the first difference: Backspace once, then "lo".

/** The keys that turn `before` into `after`: `back` Backspaces, then `text` typed. */
export function textDelta(before: string, after: string): { back: number; text: string } {
  let same = 0;
  const max = Math.min(before.length, after.length);
  while (same < max && before[same] === after[same]) same++;
  return { back: before.length - same, text: after.slice(same) };
}
