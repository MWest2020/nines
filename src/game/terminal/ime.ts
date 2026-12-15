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

// ---- smart punctuation (#98, the iPhone)
//
// iOS's keyboard turns straight quotes into curly ones, `--` into an em dash and `...` into an
// ellipsis while the player types ("Smart Punctuation", on by default). Every field the game types
// commands into has autocorrect, capitals and spellcheck off, which WebKit does not always take as
// "no smart punctuation" too; a curly quote or a dash breaks `echo "hi"`, `ls --all` and `sed 's/a/b/'`.
// So whatever such a keyboard typed is turned back into what the player pressed. Only these
// characters: a terminal never wants them typed, and the game's own texts never go through this.

const PLAIN: Readonly<Record<string, string>> = {
  '“': '"', // left double quote
  '”': '"', // right double quote
  '„': '"', // low double quote
  '‟': '"', // reversed double quote
  '″': '"', // double prime
  '‘': "'", // left single quote
  '’': "'", // right single quote, the apostrophe
  '‚': "'", // low single quote
  '‛': "'", // reversed single quote
  '′': "'", // prime
  '—': '--', // em dash: iOS makes it from --
  '–': '-', // en dash
  '…': '...', // ellipsis: iOS makes it from ...
  ' ': ' ', // no-break space
};
const SMART_CLASS = '[\\u201C-\\u201F\\u2033\\u2018-\\u201B\\u2032\\u2014\\u2013\\u2026\\u00A0]';
const SMART = new RegExp(SMART_CLASS, 'g');
const HAS_SMART = new RegExp(SMART_CLASS);

/** The text with a smart keyboard's punctuation made plain again (curly quotes straight, an em dash `--`). */
export function plainPunctuation(text: string): string {
  return text.replace(SMART, (c) => PLAIN[c] ?? c);
}

/** A text field or area the player types commands into. */
export interface TypedField {
  value: string;
  selectionStart: number | null;
  selectionEnd: number | null;
  setSelectionRange(start: number, end: number): void;
}

/**
 * After an `input` event: the field's smart punctuation made plain, the caret kept after the same
 * typed character. Returns whether anything changed. Leave a field alone while a word is being
 * composed (an InputEvent with isComposing): changing the value then breaks the composition.
 */
export function plainField(field: TypedField): boolean {
  const v = field.value;
  if (!HAS_SMART.test(v)) return false;
  const at = field.selectionStart ?? v.length;
  const end = field.selectionEnd ?? at;
  field.value = plainPunctuation(v);
  field.setSelectionRange(plainPunctuation(v.slice(0, at)).length, plainPunctuation(v.slice(0, end)).length);
  return true;
}
