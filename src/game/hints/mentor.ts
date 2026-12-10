// The mentor hint (docs/plans/claude-hints.md; release flag mentorHints, src/core/flags.ts): the one
// place where the game talks to a server (AGENTS.md rule 3's scoped exception). Only a build with the
// flag carries this file: the terminal loads it with import() behind the build-time constant.
//
// askMentor() is called after the player has paid for a hint. The first time it shows the notice and
// sends nothing unless the player says yes. Then it posts {quest, lang, level, hint, lines, id} to the
// Worker and returns its hint, or null on anything else: "no", a cap, an error, a timeout, an answer
// that is not one plain hint. Null means the static hint, which the player has paid for anyway.

import { pushBack } from '../back';
import { mentorAnswer, mentorRequest, playerId } from '../../core/mentor';
import { mentorId, mentorSetting, setMentor } from './setting';
import './mentor.css';

/** The one address this build may reach (the CSP and tools/check-dist.mjs allow exactly it). */
const ENDPOINT = 'https://api.worldofnines.com/v1/hint';
/** The Worker gives up on the model after 5 s; this is the whole round trip. */
const TIMEOUT_MS = 8000;

/** The notice's texts (EN and NL), in the code on purpose: they ship only with the flag. Anthropic is
 *  named as the API provider, which the player must know before anything is sent (disclosure, not
 *  branding; Mark, 10 Dec 2026). */
export const TEXT = {
  en: {
    title: 'Mentor hints',
    body: 'Smarter hints? With your OK, the last 40 lines of this terminal (your commands and what they printed) go to Anthropic (the API provider) to write a hint for this quest.',
    removed: 'Anything that looks like a password, key, token or e-mail address is removed first. A random id from this device counts your hints for the hourly limit. We keep none of the lines; Anthropic does not train on them.',
    age: '16 or older, or with a parent’s OK.',
    menu: 'You can change this in the menu at any time. Without it you get the game’s own hint.',
    yes: 'Yes, mentor hints',
    no: 'No thanks',
  },
  nl: {
    title: 'Mentor-hints',
    body: 'Slimmere hints? Met jouw OK gaan de laatste 40 regels van deze terminal (je commando’s en wat ze lieten zien) naar Anthropic (de API-aanbieder) om een hint voor deze quest te schrijven.',
    removed: 'Alles wat op een wachtwoord, sleutel, token of e-mailadres lijkt, halen we er eerst uit. Een willekeurige id van dit toestel telt je hints voor de limiet per uur. Wij bewaren niets van de regels; Anthropic traint er niet op.',
    age: '16 jaar of ouder, of met OK van een ouder.',
    menu: 'Je kunt dit altijd in het menu veranderen. Zonder krijg je de eigen hint van het spel.',
    yes: 'Ja, mentor-hints',
    no: 'Nee, dank je',
  },
} as const;

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, text?: string): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};

/** The one-time notice; resolves true on "yes". */
function askConsent(lang: 'en' | 'nl'): Promise<boolean> {
  const t = TEXT[lang];
  return new Promise((resolve) => {
    const before = document.activeElement;
    const root = el('div', 'nines-mh');
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-modal', 'true');
    root.setAttribute('aria-labelledby', 'mh-title');
    const win = el('div', 'mh-window');
    const title = el('h2', 'mh-title', t.title);
    title.id = 'mh-title';
    const yes = el('button', 'mh-btn mh-primary', t.yes);
    yes.type = 'button';
    const no = el('button', 'mh-btn', t.no);
    no.type = 'button';
    const row = el('div', 'mh-row');
    row.append(yes, no);
    win.append(title, el('p', 'mh-text', t.body), el('p', 'mh-text', t.removed), el('p', 'mh-text mh-age', t.age), el('p', 'mh-text mh-note', t.menu), row);
    root.append(win);

    const onKey = (e: KeyboardEvent): void => {
      // the terminal and the world never hear a key while the notice is open
      e.stopPropagation();
      if (e.key === 'Escape') {
        e.preventDefault();
        done(false);
      } else if (e.key === 'Tab') {
        e.preventDefault();
        (document.activeElement === yes ? no : yes).focus();
      }
    };
    let closed = false;
    function done(answer: boolean): void {
      if (closed) return;
      closed = true;
      unback();
      window.removeEventListener('keydown', onKey, true);
      root.remove();
      if (before instanceof HTMLElement && before.isConnected) before.focus({ preventScroll: true });
      resolve(answer);
    }
    yes.addEventListener('click', () => done(true));
    no.addEventListener('click', () => done(false));
    window.addEventListener('keydown', onKey, true);
    const unback = pushBack(() => done(false));
    document.body.append(root);
    yes.focus();
  });
}

const randomId = (): string => playerId(crypto.getRandomValues(new Uint8Array(16)));

export interface MentorAsk {
  quest: string;
  lang: string;
  level: number;
  hint: string;
  screen: readonly string[];
  /** false once the terminal has closed: then nothing is asked or sent */
  alive?: () => boolean;
}

/** The notice that is open now: a second paid hint while it is open waits for the same answer. */
let pendingConsent: Promise<boolean> | null = null;

/** The mentor's hint for a paid hint, or null for the static one. Never throws. `consent` is the
 *  notice (the tests pass their own answer). */
export async function askMentor(ask: MentorAsk, consent: (lang: 'en' | 'nl') => Promise<boolean> = askConsent): Promise<string | null> {
  const alive = ask.alive ?? (() => true);
  try {
    const lang = ask.lang === 'nl' ? 'nl' : 'en';
    if (!alive()) return null;
    if (mentorSetting() === 'ask') {
      pendingConsent ??= consent(lang)
        .then((yes) => {
          setMentor(yes ? 'on' : 'off');
          return yes;
        })
        .finally(() => {
          pendingConsent = null;
        });
      await pendingConsent;
    }
    // the setting as it is now (the notice, the menu), and the terminal still open
    if (mentorSetting() !== 'on' || !alive()) return null;
    const body = mentorRequest({ ...ask, lang, id: mentorId(randomId) });
    if (!body) return null;
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), TIMEOUT_MS);
    try {
      const res = await fetch(ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: abort.signal,
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
      });
      return mentorAnswer(res.status, res.status === 200 ? await res.json() : null);
    } finally {
      clearTimeout(timer);
    }
  } catch {
    return null;
  }
}
