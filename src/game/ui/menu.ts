// The game's menu, as rows (HudScene.openMenu draws them; DESIGN.md, The menu). Pure: what the build and the
// device have comes in as MenuContext, so tests/game/menu.test.ts checks every combination.
//
// Without the release flag menuGroups the menu is one list of everything, in two columns once it is long
// (fifteen rows on a desktop since saveSlots went live). With it (Mark's mail of 23 Dec 2026: "Hamburger menu
// wordt onoverzichtelijk [...] nu gewoon teveel opties") the first page holds what a player reaches for while
// playing, and the rest sits one step down under Settings and Help & info: a page with its own title and a Back
// row, where Escape, B and Android's back go one page up.

/** One row's action; HudScene gives each a label and what it does. */
export type MenuRow =
  | 'continue'
  | 'trail'
  | 'badges'
  | 'wardrobe'
  | 'intro'
  | 'language'
  | 'controls'
  | 'rotate'
  | 'mentor'
  | 'keys'
  | 'work'
  | 'credits'
  | 'licenses'
  | 'privacy'
  | 'saves'
  | 'transfer'
  | 'supporter'
  | 'code'
  | 'tester'
  | 'settings'
  | 'help'
  | 'back'
  | 'close';

/** A page of the grouped menu: the first one, or one of its two groups. */
export type MenuPage = 'main' | 'settings' | 'help';

/** What decides which rows a build and a device show. */
export interface MenuContext {
  /** the new-game intro is in this build (Replay the intro) */
  intro: boolean;
  /** a phone, with the terminal's rotate tip (src/game/terminal/device.ts) */
  phone: boolean;
  /** the mentor hint's setting: the flag on, and not in an app */
  mentor: boolean;
  /** the saved games are in this build (release flag saveSlots) */
  saveSlots: boolean;
  /** the supporter gate is on (src/core/paywall.ts) */
  paywall: boolean;
  /** this game passes the gate already (an early player, or an unlock) */
  supporter: boolean;
  /** an app that takes a code the player already has (release flag baziboCode; game/paygate.ts appCodeEntry) */
  code: boolean;
  /** the hidden test route is on (src/core/tester.ts) */
  tester: boolean;
}

/** The menu of before, one list (the flag off): the order HudScene has had since #186. */
export function flatRows(c: MenuContext): MenuRow[] {
  return [
    'trail',
    'badges',
    'wardrobe',
    ...(c.intro ? (['intro'] as const) : []),
    'language',
    'controls',
    ...(c.phone ? (['rotate'] as const) : []),
    ...(c.mentor ? (['mentor'] as const) : []),
    'keys',
    'work',
    'credits',
    'licenses',
    'privacy',
    ...(c.saveSlots ? (['saves'] as const) : []),
    'transfer',
    ...(c.paywall ? (['supporter'] as const) : []),
    ...(c.paywall && c.code && !c.supporter ? (['code'] as const) : []),
    ...(c.tester ? (['tester'] as const) : []),
    'close',
  ];
}

/**
 * A page of the grouped menu (the flag on).
 *
 * - main: Resume (closes the menu), Career Trail, Badges, Wardrobe (a screen about the player, not a switch), Saved games (or, in a build without them, Transfer
 *   progress: the saved games carry a Transfer per slot), Settings, Help & info; the supporter unlock while this
 *   game has not passed the gate (once it has, the row moves to Help & info); the test route while it is on.
 * - settings: the switches (Language, Controls, the rotate tip on a phone, the mentor hint, Work as), then, in an app
 *   that takes a code (release flag baziboCode) while the gate is not passed, "Have a code?" (where Cortibo's apps
 *   have it: in Settings, never under the iOS buy button), then Back.
 * - help: Keys, Replay the intro, Credits, Open source licences, Privacy, the supporter unlock once passed, Back.
 */
export function groupedRows(page: MenuPage, c: MenuContext): MenuRow[] {
  if (page === 'settings') {
    return ['language', 'controls', ...(c.phone ? (['rotate'] as const) : []), ...(c.mentor ? (['mentor'] as const) : []), 'work', ...(c.paywall && c.code && !c.supporter ? (['code'] as const) : []), 'back'];
  }
  if (page === 'help') {
    return ['keys', ...(c.intro ? (['intro'] as const) : []), 'credits', 'licenses', 'privacy', ...(c.paywall && c.supporter ? (['supporter'] as const) : []), 'back'];
  }
  return [
    'continue',
    'trail',
    'badges',
    'wardrobe',
    c.saveSlots ? 'saves' : 'transfer',
    'settings',
    'help',
    ...(c.paywall && !c.supporter ? (['supporter'] as const) : []),
    ...(c.tester ? (['tester'] as const) : []),
  ];
}

/** Every row the grouped menu has on all its pages: nothing of the flat menu may be lost (tests check it). */
export function allGroupedRows(c: MenuContext): Set<MenuRow> {
  return new Set((['main', 'settings', 'help'] as const).flatMap((p) => groupedRows(p, c)));
}

/** Where Back (Escape, B, Android's back) goes from a page: the first page, with the group's row in focus;
 *  from the first page the menu closes (null). */
export function backFrom(page: MenuPage, c: MenuContext): { page: MenuPage; focus: number } | null {
  if (page === 'main') return null;
  return { page: 'main', focus: groupedRows('main', c).indexOf(page) };
}
