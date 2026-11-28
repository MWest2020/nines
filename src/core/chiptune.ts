// The jukebox's tunes as data (DESIGN.md, The meme café): notes written as text in
// content/cafe.yaml ("C4 E4 G4 - C5", a dash is a rest), parsed here into pitches and timings. Pure:
// the game layer (src/game/ui/chiptune.ts) turns the schedule into square-wave bleeps. Nothing in
// the text is ever run; an unknown token is an error the validator reports.

const STEPS: Record<string, number> = { C: 0, 'C#': 1, D: 2, 'D#': 3, E: 4, F: 5, 'F#': 6, G: 7, 'G#': 8, A: 9, 'A#': 10, B: 11 };
const NOTE = /^([A-G]#?)([2-6])$/;

/** One step of a tune: a MIDI note number, or null for a rest. */
export type Step = number | null;

/** Parse a tune; throws on a token that is neither a note (C4, F#5) nor a rest (-). */
export function parseNotes(text: string): Step[] {
  const tokens = text.trim().split(/\s+/);
  return tokens.map((tok) => {
    if (tok === '-') return null;
    const m = NOTE.exec(tok);
    const step = m ? STEPS[m[1]!] : undefined;
    if (!m || step === undefined) throw new Error(`"${tok}" is not a note (C4, F#5) or a rest (-)`);
    return 12 * (Number(m[2]) + 1) + step;
  });
}

/** The frequency of a MIDI note (A4 = 69 = 440 Hz). */
export const frequency = (midi: number): number => 440 * 2 ** ((midi - 69) / 12);

export interface ScheduledNote {
  /** seconds from the start */
  at: number;
  /** seconds */
  length: number;
  hz: number;
}

/** When each note sounds: one step is an eighth note at the tempo; a note is held slightly short. */
export function schedule(steps: readonly Step[], tempo: number): { notes: ScheduledNote[]; duration: number } {
  const step = 60 / tempo / 2;
  const notes: ScheduledNote[] = [];
  steps.forEach((s, i) => {
    if (s !== null) notes.push({ at: i * step, length: step * 0.85, hz: frequency(s) });
  });
  return { notes, duration: steps.length * step };
}
