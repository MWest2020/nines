// Opens a quest's terminal over the world and connects it to the game state through the
// GameApi: the homelab's hint boost, money and flags from consequences, the reward on a win,
// and the giver's "done" lines once the overlay has closed.

import type { QuestEntry } from '../../content/types';
import { contracted, type Reward } from '../../core/game';
import { RISK_CAP } from '../../core/karma';
import { findNpc } from '../../core/talk';
import { duckLine } from '../ui/duck';
import type { GameApi } from '../api';
import { saveNow } from '../autosave';
import { openTerminal, type TerminalOverlay } from './TerminalOverlay';
import { BATTLE_LINKS, MENTOR_HINTS } from '../../core/flags';
import { inApp } from '../paygate';
import { MENTOR_ATTRIBUTION } from '../hints/attribution';
import { barrierShut } from '../previewgate';
import { inLinkVisit } from '../linkvisit';

type MentorHostAsk = { quest: string; hint: string; level: number; screen: readonly string[]; alive: () => boolean };

/** The mentor's text for a paid hint, with the attribution line (empty while it is off), or null.
 *  Defined only in a build with the flag: without it the minifier drops the whole function. */
const mentorHint = MENTOR_HINTS ? (api: GameApi, ask: MentorHostAsk): Promise<{ text: string; note: string } | null> => {
  // a preview with a password (docs/how-to/preview.md): no mentor until the barrier has been opened
  if (barrierShut()) return Promise.resolve(null);
  // a fight from the address (a preview only): its test save's AI tokens never pay for a model call
  if (BATTLE_LINKS && inLinkVisit()) return Promise.resolve(null);
  const lang = api.store.game.locale === 'nl' ? 'nl' : 'en';
  // the import sits behind the build-time constant itself, so a build without the flag has no chunk
  return (MENTOR_HINTS ? import('../hints/mentor') : Promise.reject(new Error('no mentor hints in this build')))
    .then((m) => m.askMentor({ ...ask, lang }))
    .then((text) => (text === null ? null : { text, note: MENTOR_ATTRIBUTION[lang] }))
    .catch(() => null);
} : null;

/** The terminal that is open now, if any: only one at a time. */
let current: TerminalOverlay | null = null;

/**
 * Open the terminal of a terminal quest. Resolves once the overlay and any closing dialogue are
 * gone, so the world can take control back. A locked quest only says so; an available one is
 * accepted first, so the machine can be fixed before talking to its giver.
 *
 * `tester` (the test route, src/core/tester.ts): a practice run whatever the quest's state, also a
 * locked one; the quest is not started, its events move no money, karma or flags, a win pays
 * nothing, hints are free and the machine is not kept, so the save's progress stays as it was.
 * With `challenge` the run starts in challenge mode (core/challenge.ts); no star is kept.
 */
export function openQuestTerminal(api: GameApi, quest: QuestEntry, rack?: string, opts: { tester?: boolean; challenge?: boolean } = {}): Promise<void> {
  if (!quest.scenario || current) return Promise.resolve();
  const state = api.store.questState(quest.id);
  if (state === 'locked' && !opts.tester) return api.showDialogue([{ text: 'ui.terminal.locked' }]);
  return new Promise((done, fail) => {
    try {
      if (opts.tester) openTester(api, quest, done, opts.challenge === true);
      else open(api, quest, done, rack);
    } catch (err) {
      fail(err);
    }
  });
}

/** The test route's run: the quest's machine on its own, nothing read from or written to progress. */
function openTester(api: GameApi, quest: QuestEntry, done: () => void, challenge: boolean): void {
  const release = api.hold();
  try {
    current = openTerminal(quest, {
      t: api.t,
      hintBoost: 0,
      skipProcedures: false,
      flags: {},
      practice: true,
      ...(challenge ? { challenge: true } : {}),
      storage: null,
      saveId: api.store.game.seed,
      hints: { offer: () => ({ kind: 'free' }), ask: () => true, flavour: () => duckLine(api) },
      packages: api.store.content.packages,
      dotfiles: api.store.game.dotfiles,
      shell: api.store.game.shell,
      achieved: () => true,
      achieve: () => false,
      applyEvents: () => ({ money: 0, karma: 0, agency: null }),
      complete: () => null,
      closed: () => {
        current = null;
        release();
        done();
      },
    });
  } catch (err) {
    document.querySelector('.nt-overlay')?.remove();
    current = null;
    release();
    throw err;
  }
}

function open(api: GameApi, quest: QuestEntry, done: () => void, rack?: string): void {
  const state = api.store.questState(quest.id);
  if (state === 'available') api.startQuest(quest.id);
  const giver = findNpc(api.store.content, quest.quest.giver);
  const release = api.hold();
  let reward: Reward | null = null;
  // progress flags the machine carries in from the save (a borrowed card), as they stand at opening
  const flags = Object.fromEntries((quest.scenario?.carry ?? []).filter((c) => api.store.game.flags[c.flag] === true).map((c) => [c.flag, true]));
  const carried = (quest.scenario?.carry ?? []).filter((c) => flags[c.flag] === true);
  try {
    current = openTerminal(quest, {
      t: api.t,
      hintBoost: api.hintBoost(),
      // the header names the machine as its label does: web-01 · rack JV-A3
      ...(rack ? { rack } : {}),
      // the mode at opening holds for the whole session (the menu is shut while it is open)
      skipProcedures: contracted(api.store.game, quest),
      flags,
      // a done quest's machine is a practice run: it says so, and pays nothing
      practice: state === 'done',
      // a kept machine belongs to this save (src/sim/keep.ts)
      saveId: api.store.game.seed,
      hints: { offer: (key) => api.hintOffer(quest.id, key), ask: (key) => api.askHint(quest.id, key), flavour: () => duckLine(api) },
      // the mentor hint (release flag mentorHints): loaded only in a build with the flag, which the
      // bundler decides; web only (the Android app has no internet permission)
      ...(mentorHint && !inApp() ? { mentor: (ask: MentorHostAsk) => mentorHint(api, ask) } : {}),
      packages: api.store.content.packages,
      // the player's own shell follows them into every terminal (DESIGN.md, Your own shell)
      dotfiles: api.store.game.dotfiles,
      shell: api.store.game.shell,
      keepShell: (change) => api.store.keepShell(change),
      // achievements live in the save's flags ("achievement.escaped_vim"), so they need no new save version
      achieved: (id) => api.store.game.flags[`achievement.${id}`] === true,
      achieve: (id) => {
        if (api.store.game.flags[`achievement.${id}`] === true) return false;
        api.store.setFlag(`achievement.${id}`);
        api.store.save();
        return true;
      },
      ...(giver ? { speaker: giver.key(giver.spec.name) } : {}),
      applyEvents: (events) => api.applyTerminalEvents(quest.id, events),
      // par (core/par.ts): every won run counts, practice runs too
      recordPar: (commands) => api.store.recordPar(quest.id, commands),
      // challenge mode (core/challenge.ts): a won challenge keeps its star
      recordStar: () => api.store.recordStar(quest.id),
      complete: (risk) => {
        let lesson = false;
        if (quest.quest.kind === 'hustle') {
          // no risk reported (never, for a valid hustle) fails closed: the cap
          const r = api.finishHustle(quest.id, risk ?? RISK_CAP, {
            caughtFine: carried.reduce((sum, c) => sum + (c.caught_fine ?? 0), 0),
            confiscate: carried.filter((c) => c.caught_fine !== undefined || c.taken_flag !== undefined).map((c) => c.flag),
            taken: carried.flatMap((c) => (c.taken_flag ? [c.taken_flag] : [])),
          });
          if (!r.ok) return null;
          if (r.outcome === 'caught') return { kind: 'caught', fine: r.fine, karma: r.karma, strikes: r.strikes, arrested: r.arrested, agency: r.agency, lesson: r.lesson };
          reward = r.reward;
          lesson = r.lesson;
        } else {
          // a practice run's win pays nothing: keep the first win's reward for the done lines
          const r = api.completeQuest(quest.id);
          if (!r) return null;
          reward = r;
        }
        if (!reward) return null;
        const { money, income, xp, percent, hints, karma, contract, agency } = reward;
        return { kind: 'paid', money, income, xp, percent, hints, karma, contract, agency, lesson };
      },
      closed: () => {
        current = null;
        // however the terminal closed (✕, B, back, exit, a win, "Leave?"): the save is written now;
        // the overlay kept its machine just before (src/game/autosave.ts)
        saveNow(api.store);
        release();
        const finish = reward ? api.showQuestDone(reward) : Promise.resolve();
        void finish.then(done);
      },
    });
  } catch (err) {
    // Never leave the game busy or a half-built overlay on screen. The error rejects the
    // promise, and the bridge gives the world its control back.
    document.querySelector('.nt-overlay')?.remove();
    current = null;
    release();
    throw err;
  }
}

/** True while a terminal is open. */
export const terminalOpen = (): boolean => current !== null;
