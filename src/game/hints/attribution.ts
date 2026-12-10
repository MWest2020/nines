// The mentor hint's attribution line: ONE config value (Mark, 10 Dec 2026). Until Anthropic agrees to be
// named in the game (asked on 10 Dec), it stays empty, and a mentor hint shows no Claude or Anthropic
// name, logo or badge anywhere: the side panel, the site, the changelog, social posts. The opt-in notice
// and the privacy page name Anthropic as the API provider; that is disclosure, and stays.
//
// To switch it on once permission is in, set the two strings (and nothing else):
//   en: "hints use Anthropic's Claude"
//   nl: "hints gebruiken Claude van Anthropic"
// Shown as one plain line under a mentor hint; never a logo, a badge or "Powered by".

export const MENTOR_ATTRIBUTION: Readonly<{ en: string; nl: string }> = { en: '', nl: '' };
