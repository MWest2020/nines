// The pass marks (Mark, 3 Dec 2026: "in nines mogen quests gehaald worden met 80 confidence score
// of hoger ... certifications 70% goed is gehaald. maybe 75%"). One place for both numbers, and one
// way to turn a meter or a task count into the percentage the player sees and the pass check reads:
//
//   quest  a battle (an interview, an incident, a meeting, the prompt tower, Cora's certificate-off)
//          is won when the player's Confidence ends at PASS_MARK.quest percent of full or more
//   exam   a badge exam (a battle of kind exam) and a certificate's hands-on terminal exam pass at
//          PASS_MARK.exam percent: Confidence for the badge exam, tasks done for the terminal exam
//
// The percentage is rounded down, so the number on screen is never above what was checked: 79.9%
// shows as 79% and fails an 80% mark. Pure; src/battle/engine.ts and src/sim/session.ts use it.

export const PASS_MARK = { quest: 80, exam: 75 } as const;

/** `have` of `max` as a whole percentage, rounded down and kept between 0 and 100. */
export function percentOf(have: number, max: number): number {
  if (!(max > 0)) return 0;
  return Math.floor((100 * Math.min(max, Math.max(0, have))) / max);
}

/** Does a score (a whole percentage, from percentOf) meet a pass mark? */
export const passes = (percent: number, need: number): boolean => percent >= need;
