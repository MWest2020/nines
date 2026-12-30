// Release flags: things Mark wants to see in a release before he decides to keep or drop them.
//
// wildEncounters (Mark, 30 Nov 2026, on issue #46: "Yeah, I think that's what we want in some
// cases. See it like that, a release flag. if we like it, keep, otherwise drop it"). A scoped
// exception to AGENTS.md rule 1: a handful of battles open with an "A wild ... appeared!" line
// instead of their own. The lines live only in content/wild-encounters.yaml, which the content
// validator accepts only while this flag is on (tools/content/load.ts); every other line in content
// is still refused when it says "A wild". With the flag off every battle opens as before.
//
// To drop it: delete content/wild-encounters.yaml, schemas/wild.schema.json, the flag below and the
// code that names it (grep wildEncounters / WILD_), and the exception in AGENTS.md and DESIGN.md.
//
// cloudSave (3 Dec 2026, DESIGN.md, Where did my save go?): off. Nines has no cloud save: progress
// lives on the device (core/save.ts), and Junior Village's building site says the save server is
// still being built. Content asks release("cloudSave"): Truus, the site's foreman, says the server
// is finished while it is on. Turn it on in the pull request that ships an opt-in cloud save
// (AGENTS.md rule 3), together with the site's map and sign; turning it on adds no server.

//
// observatory (Mark, 8 Dec 2026, docs/plans/grafana-observatory.md, issue #104): off. A building on a
// hill north of Junior Village with observability quests, made for Grafana Labs' review before it
// ships. The name is neutral on purpose: a build with the flag off ships no trace of the brand. Content
// marked `release: observatory` (quest folders, NPCs, maps, a map's door, content/locales/release/
// observatory) is left out of such a build by tools/content/load.ts, a door marked with the flag is a
// shut barrier, and tools/check-dist.mjs refuses dist/ when one of the brand's names or files is in it
// anyway. A preview build turns it on without changing this file: NINES_RELEASE=observatory, into
// test-results/ only (vite.config.ts). Turn it on here only after Grafana Labs' written OK and Mark's go.
//
// statustower (Mark, 9 Dec 2026: "We need to set up a Better Stack building or town, similar to grafana";
// REVIEW-betterstack.md): off. A status tower on Tower Ridge, east of Observatory Hill, with uptime,
// log search and on-call quests, for Better Stack's review. Better Stack has not approved any use of its
// name yet, so the name is plain text only (no logo, no claims), and a build with the flag off ships no
// trace of it: content marked `release: statustower` is left out like the observatory's, and
// tools/check-dist.mjs refuses dist/ when the name or the tower's sheet is in it anyway. The tower is
// reached through Observatory Hill, so a build with it needs the observatory on as well.
//
// mentorHints (Mark's go of 10 Dec 2026, issue #114, docs/plans/claude-hints.md): off. A paid hint's text
// may come from a mentor: the Claude API through our Worker at api.worldofnines.com
// (docs/how-to/mentor-hints-worker.md), after a one-time opt-in that says the terminal's lines go to
// Anthropic, the API provider; on any error, cap or "no", the static hint. Until Anthropic agrees to be
// named, the game calls it a mentor hint and shows no Claude or Anthropic name, logo or badge (the
// attribution is one config value, empty: src/game/hints/attribution.ts). Web only: the Android app has
// no internet permission. With the flag off the bundler leaves out the module, its texts, the CSP
// exception and the privacy section (MENTOR_HINTS is a build-time constant), and tools/check-dist.mjs
// refuses dist/ when any of it is there anyway. A preview turns it on: NINES_RELEASE=mentorHints.
//
// mobileTerminal (Mark's mail of 11 Dec 2026: "Playing Nines in the browser is awesome. On mobile, not so
// much. [...] scrolling a terminal screen is kinda difficult [...] detect when a screen is telephone size?
// Only accept landscape or something?"): on since Mark tried it (his mail of 11 Dec 2026: "Mag door. met die
// aanpassingen"). On a phone (a coarse pointer, the screen's short side under
// 500 CSS px; src/game/terminal/phone.ts) a quest's terminal asks to be turned sideways, sizes its font to
// about 80 columns (A−, A+ and a pinch change it), scrolls its output with a finger and momentum, keeps to
// the newest line unless the player scrolled up (a jump-to-bottom button brings it back), keeps Tab, the
// arrows, |, / and ~ in the touch keys (no ^C, Esc, - or *), sends a quick command on a double tap, puts the
// keyboard and the panels away on a tap on the output, and folds its header away while the soft keyboard is
// up; "Rotate your phone" asks once per device. Tablets and desktops keep the terminal exactly as it is,
// with the flag on or off. To roll back: set it false here (the phone gets the terminal of before); to drop
// it for good: delete the flag, phone.ts, device.ts and the code that names MOBILE_TERMINAL.
//
// newGameIntro (Mark's mail of 12 Dec 2026: "Als een nieuwe speler begint hebben we eigenlijk een soort van
// [mentor] nodig [...] Die de wonderlijke wereld van internet en computers uitlegt. Dan moet nines in een
// huis wakker worden"): on since Mark's "I liv it. go live" (mail of 12 Dec 2026, #144). A new game opens with Tilde, a retired sysop of our own, on an old bulletin
// board: four pages about the internet and computers, then three questions (name, boy/girl/rather not
// say, age). The player wakes up in a bedroom full of consoles, PCs and a rack (content/maps/home-
// upstairs.json); downstairs mom (under 18, and for rather not say) or a boy's wife or a girl's husband
// says it is time to start taking jobs (Mark's mail of 12 Dec 2026), and the front door opens onto Loopback
// Lane, the street of the house and its neighbours, which runs into Junior Village, where the first quest
// waits as before (DESIGN.md, The new-game intro). The answers stay in the save, on the
// device; nothing is sent. A build-time constant (NEW_GAME_INTRO, vite.config.ts defines
// __NINES_NEW_GAME_INTRO__): with the flag off the bundler leaves out the intro's code (src/game/intro/),
// and the loader its maps, NPCs, texts and the village's way onto the lane (`release: newGameIntro`; the
// village's tiles stay as they are), and tools/check-dist.mjs refuses dist/
// when any of it is there anyway; a save from before skips it, and so does any game past its first map.
// With it off again (a rollback), a preview turns it on: NINES_RELEASE=newGameIntro (the hints preview,
// tools/preview/deploy.sh hints).
// To roll back: set it false here. To drop it for good: delete src/game/intro/, src/core/intro.ts, the
// home and lane maps and NPCs (home-*, loopback-lane, lane-*), the village's flagged objects,
// content/locales/release/newGameIntro and the code that names NEW_GAME_INTRO.
//
// certQuest (Mark's mail of 14 Dec 2026: "Do we have a cert quest in junior village? I think would be a very
// good one."): off. A Junior Village quest about an expired TLS certificate: Bas's village website says "Your
// connection is not private", and on web-02 (rack JV-A2 in the server room) the player finds out why with the
// simulated openssl (s_client, x509) and certbot (certificates, renew, certonly), renews it, reloads nginx,
// adds the www name the certificate lacks, and turns the renewal timer back on (DESIGN.md, The expired
// certificate). A build-time constant (CERT_QUEST, vite.config.ts defines __NINES_CERT_QUEST__): with the flag
// off the bundler leaves out the two commands (src/sim/tls.ts, src/sim/shell/tls.ts) and the loader the quest
// folder, the rack's terminal and the commands' help lines (`release: certQuest`, content/locales/release/
// certQuest), and tools/check-dist.mjs refuses dist/ when any of it is there anyway. A preview turns it on:
// NINES_RELEASE=certQuest (the hints preview, tools/preview/deploy.sh hints). To turn it on: set it true here
// after Mark's go. To drop it: delete the quest folder, the two modules, the release locales and the code that
// names CERT_QUEST.
//
// worldMap (Mark's mail of 14 Dec 2026: "I think I want a [region]-type of map. Junior village being the
// [starting] town [...] a Tech leader [...] per town [...] a bit of road between them, but real battles [...],
// answer is damage, not enough knowledge is back to last town"; docs/explanation/world-map.md): off. M1, on the
// sidelines: Uplink Road out of Junior Village (the library lane's east end) with two encounters, and Hanneke,
// the village's Ops Leader, in a Tech Leader fight: an answer is damage, a knock-out instead of a pass mark,
// typed commands among the cards, a phase line, and a lost fight sends the player back to the village. The
// engine's parts (the command round, kind leader) are generic and ship in every build; the content is flagged
// (`release: worldMap`: the road's map, its people, the quests, the village's door onto the road, content/
// locales/release/worldMap), and tools/check-dist.mjs refuses dist/ when a trace of it is there anyway. A
// preview turns it on: NINES_RELEASE=worldMap (the hints preview, tools/preview/deploy.sh hints). Since 15 Dec 2026
// (Mark: "I want like in the picture") the flag's fights play on the battle scene (src/game/battle/stage/, DESIGN.md,
// The battle scene): a build-time constant, BATTLE_STAGE (vite.config.ts defines __NINES_WORLD_MAP__), so a build
// without the flag carries none of its code, styles or figures. To drop it: delete the flagged content,
// src/game/battle/stage/, src/battle/stage.ts, assets/sprites/battle, the flag and its check-dist line.
//
// codeActivation (Mark's "1. ok." of 15 Dec 2026 on the design for issue #50, ~/…/designs-2026-12/1-nines-50-webcodes-
// server.md; AGENTS.md rule 3's scoped exception): off. On the website, a web unlock code is counted once per
// browser by our issuer (internetnl-cli, POST to api.westerweel.work/nines/activate): the code and a random
// device number (`nines.device`, made only when a code is entered), at most 5 browsers per code, revoked at 50.
// Offline first: the code unlocks at once, offline, as before; only the server's explicit "limit" or "revoked"
// takes it out again; a network error, a time-out or a server that is off keeps it (one more try at a later start,
// then never again; src/core/activation.ts). Never in the app: the Android app has no internet permission and the
// iOS app never takes a code. A build-time constant (CODE_ACTIVATION, vite.config.ts defines
// __NINES_CODE_ACTIVATION__): with the flag off the bundler leaves out the request (src/game/unlock-activate.ts,
// loaded with import()), the CSP exception, the notice on the gate screen and the privacy section, and
// tools/check-dist.mjs refuses dist/ when any of it is there anyway. A preview turns it on:
// NINES_RELEASE=codeActivation (the hints preview). To roll back: leave it off (codes work offline only, as
// before; nothing is lost: the unlock is in the save). To drop it: delete the flag, src/core/activation.ts,
// src/game/activation.ts, src/game/unlock-activate.ts and the code that names CODE_ACTIVATION.
//
// webShop (Mark's "2. ok." of 15 Dec 2026 on the design for issue #82, …/2-nines-82-webaankoop.md): off. The
// website's gate screen gets a button that buys the supporter unlock through a Stripe Payment Link (€1, the web
// price of paywall.json); after paying, the issuer shows the code and mails it with the worldofnines.com/play/
// #unlock= link. Website only, never in an app: the Android and iOS apps buy through their store and never show
// the link or the web price (Google Play's payments policy, App Review Guideline 3.1.1; the
// gate's billing is chosen at runtime, src/game/paygate.ts billingFor, and tests/ios.test.ts and
// tests/e2e/webshop_smoke.py keep it so). The link comes from tools/webshop/links.json at build time
// (WEBSHOP_LINK): the Stripe test-mode link in a preview, the live one in a production build, which refuses to
// build with the flag on and no live link. With the flag off a build carries neither (tools/check-dist.mjs).
//
// saveSlots (Mark, 22 Dec 2026: "Nines savegames"; ARCHITECTURE.md, Saves, Saved games; DESIGN.md, Saved games):
// on in production since Mark's mail of 23 Dec 2026 ("Nines saves aan."): worldofnines.com/play from that merge,
// the Android and iOS apps with their next store build. Three named slots (nines.saves.1 to .3) and an index beside them instead of the one save,
// and a menu screen "Saved games" (continue, a new game in an empty slot, rename, delete, transfer per slot, and
// the backups the game keeps restored into a slot). The one save moves into slot 1 at the first start, as it
// is, and nines.save stays: slot 1 is written there too, so a build without slots (an older one, or this one
// with the flag off again) plays slot 1 (src/core/slots.ts). A build-time constant (SAVE_SLOTS, vite.config.ts
// defines __NINES_SAVE_SLOTS__): on while flags.json has it true, with NINES_RELEASE=saveSlots (a preview) and on a
// dev server (`npx vite`); a build with it off carries none of its code or texts (tools/check-dist.mjs). No cloud save:
// that waits on Mark's privacy decision (cloudSave). To roll back: set it false here (every slot stays stored;
// the game plays slot 1 through nines.save, and turning it on again finds the slots as they were). To drop it: delete the flag, src/core/slots.ts, src/game/saves/,
// src/game/ui/SavesOverlay.ts, saves.css, content/locales/release/saveSlots and the code that names SAVE_SLOTS.
//
// menuGroups (Mark's mail of 23 Dec 2026: "Hamburger menu wordt onoverzichtelijk. moeten we wat mee doen. kun je er
// naar kijken? nu gewoon teveel opties."; DESIGN.md, The menu): on in production since Mark's mail of 23 Dec 2026
// on the hints preview ("ja! veel beter. thx. live"): worldofnines.com/play from that merge, the Android and iOS apps
// with their next store build. The menu's
// first page keeps what a player reaches for while playing (Resume, Career Trail, Badges, Wardrobe, Saved games,
// Settings, Help & info, and the supporter unlock until it is bought), and the rest moves one step down into Settings and
// Help & info, pages with a Back row; Escape, B and Android's back go one page up (src/game/ui/menu.ts). A
// build-time constant (MENU_GROUPS, vite.config.ts defines __NINES_MENU_GROUPS__): on while flags.json has it
// true, with NINES_RELEASE=menuGroups (the hints preview) and on a dev server (`npx vite`); a build with it off
// carries none of its texts (content/locales/release/menuGroups; tools/check-dist.mjs) and draws the flat list of
// before through the same code. To roll back: set it false here (nothing is stored by the menu). To drop it: delete the flag, groupedRows in menu.ts, the locale folder and
// the code that names MENU_GROUPS.
//
// baziboCode (Mark's mail of 29 Dec 2026: "Nines ook op website en tussen bazibo unlock"): on in production since his mail
// of 29 Dec 2026, 23:56 ("Ja live"): worldofnines.com/play from that merge, the Android and iOS apps from store
// version 1.1.0. The one-time Bazibo
// unlock (a BZB1. code: bought on bazibo.nl, or the code of a Bazibo or Cortibo store purchase) opens Nines' supporter
// unlock too, on the website, as it already opens Bazibo and Cortibo. Checked offline against Bazibo's public key
// over Bazibo's domain string, with a copy of Bazibo's revocation list (src/core/unlock.ts); stored in the save like
// a web code. Nothing is sent: a BZB1 code is never counted at our issuer, also with codeActivation on
// (src/game/activation.ts), so the flag adds no request, no CSP entry and no privacy section beyond one that says
// so. In the apps too (Mark's mail of 29 Dec 2026, "ja, ook in de apps. doen", #192; AGENTS.md rule 3's exception):
// the Android and iOS apps take a code the player already has, NINES1 or BZB1, as Cortibo's and Bazibo's apps do
// (src/game/paygate.ts appCodeEntry): the Android app on the gate screen and in Settings, the iOS app in Settings
// only. A store build carries it only once this file has it true: then the App Store review notes change in the
// same release (store/app-store.md, "Review notes with baziboCode"). A build-time constant (BAZIBO_CODE, vite.config.ts defines __NINES_BAZIBO_CODE__): a build
// without the flag carries neither Bazibo's key nor the flag's texts (tools/check-dist.mjs) and takes a BZB1 code as
// no code at all, as before; a BZB1 code already in a save stays there, dormant (core/unlock.ts activeUnlock: it
// opens nothing, it is not checked, it is not deleted). A preview turns it on: NINES_RELEASE=baziboCode (the hints
// preview). Rollback: set it false (a save opened by a Bazibo code locks again at the gate, and opens again, with
// nothing lost, once the flag is back; a NINES1 code or a store purchase in the meantime takes the dormant code's
// place). To drop it: delete the flag, the BAZIBO_* parts of src/core/unlock.ts, activeUnlock,
// content/locales/release/baziboCode and the code that names BAZIBO_CODE.
//
// NINES_RELEASE (vite.config.ts) names release flags to turn on for one build, comma-separated; the
// build passes them in as __NINES_RELEASE__, and such a build never goes into dist/.

import flags from './flags.json';

declare const __NINES_RELEASE__: readonly string[] | undefined;
declare const __NINES_PREVIEW__: string | undefined;

/**
 * A preview build's starting point (NINES_PREVIEW=<flag>, with that flag in NINES_RELEASE;
 * vite.config.ts): a new game starts at the spawn point preview-<flag> instead of player-start, so a
 * reviewer lands in front of what the flag adds. Progress, gates and the supporter gate work as in
 * production. "" in every other build.
 */
export const PREVIEW: string = typeof __NINES_PREVIEW__ === 'string' ? __NINES_PREVIEW__ : '';

/** Release flags a preview build turns on (NINES_RELEASE); none in an ordinary build. */
export const RELEASE_OVERRIDES: readonly string[] = typeof __NINES_RELEASE__ !== 'undefined' && Array.isArray(__NINES_RELEASE__) ? __NINES_RELEASE__ : [];

/** Is the mentor hint (docs/plans/claude-hints.md) in this build? A build-time constant, so a build
 *  without it carries none of its code (vite.config.ts defines __NINES_MENTOR_HINTS__). */
declare const __NINES_MENTOR_HINTS__: boolean | undefined;
export const MENTOR_HINTS: boolean = typeof __NINES_MENTOR_HINTS__ === 'boolean' ? __NINES_MENTOR_HINTS__ : false;

/** Is the status tower's vendor-shaped command (src/sim/shell/towercli.ts) in this build? A build-time
 *  constant (vite.config.ts defines __NINES_STATUSTOWER__): true with the release flag statustower and in
 *  the unit tests, false in every other build, which then carries none of its code or its name. */
declare const __NINES_STATUSTOWER__: boolean | undefined;
export const STATUSTOWER_CLI: boolean = typeof __NINES_STATUSTOWER__ === 'boolean' ? __NINES_STATUSTOWER__ : false;

/** Is the new-game intro (src/game/intro/) in this build? A build-time constant (vite.config.ts defines
 *  __NINES_NEW_GAME_INTRO__), so a build without the release flag newGameIntro carries none of its code. */
declare const __NINES_NEW_GAME_INTRO__: boolean | undefined;
export const NEW_GAME_INTRO: boolean = typeof __NINES_NEW_GAME_INTRO__ === 'boolean' ? __NINES_NEW_GAME_INTRO__ : false;

/** Are the certificate quest's commands (openssl and certbot, src/sim/shell/tls.ts) in this build? A
 *  build-time constant (vite.config.ts defines __NINES_CERT_QUEST__): true with the release flag certQuest
 *  and in the unit tests, false in every other build, which then carries none of their code or names. */
declare const __NINES_CERT_QUEST__: boolean | undefined;
export const CERT_QUEST: boolean = typeof __NINES_CERT_QUEST__ === 'boolean' ? __NINES_CERT_QUEST__ : false;

/** Is the battle scene (src/game/battle/stage/; DESIGN.md, The battle scene) in this build? A build-time
 *  constant (vite.config.ts defines __NINES_WORLD_MAP__): true with the release flag worldMap, false in every
 *  other build, which then carries none of its code, styles, figures or jingles (tools/check-dist.mjs). */
declare const __NINES_WORLD_MAP__: boolean | undefined;
export const BATTLE_STAGE: boolean = typeof __NINES_WORLD_MAP__ === 'boolean' ? __NINES_WORLD_MAP__ : false;

/** Does this build open a fight straight from the address (?battle=hanneke; src/game/battlelink.ts, docs/how-to/
 *  preview.md, Mark's mail of 16 Dec 2026: "Kun je mij een directe preview geven naar 1 gevecht?")? A build-time
 *  constant (vite.config.ts defines __NINES_BATTLE_LINKS__): true only in a preview build (NINES_PREVIEW) with the
 *  world map, never in dist/ (the website, the apps), so production carries none of it (tools/check-dist.mjs
 *  refuses its marks without --battle-links). */
declare const __NINES_BATTLE_LINKS__: boolean | undefined;
export const BATTLE_LINKS: boolean = typeof __NINES_BATTLE_LINKS__ === 'boolean' ? __NINES_BATTLE_LINKS__ : false;

/** Whether a build opens fights from the address (for vite.config.ts): a preview build (NINES_PREVIEW set) with
 *  the world map on. */
export function battleLinksOn(release: readonly string[], preview: string): boolean {
  return preview !== '' && worldMapOn(release);
}

/** Does this build count a web code once per browser at our issuer (release flag codeActivation)? A
 *  build-time constant (vite.config.ts defines __NINES_CODE_ACTIVATION__), so a build without it carries no
 *  request. */
declare const __NINES_CODE_ACTIVATION__: boolean | undefined;
export const CODE_ACTIVATION: boolean = typeof __NINES_CODE_ACTIVATION__ === 'boolean' ? __NINES_CODE_ACTIVATION__ : false;

/** Does this build take a Bazibo code (BZB1.) as the supporter unlock (release flag baziboCode)? A build-time
 *  constant (vite.config.ts defines __NINES_BAZIBO_CODE__), so a build without it carries no Bazibo key. */
declare const __NINES_BAZIBO_CODE__: boolean | undefined;
export const BAZIBO_CODE: boolean = typeof __NINES_BAZIBO_CODE__ === 'boolean' ? __NINES_BAZIBO_CODE__ : false;

/** Whether a build with these release flags turned on takes a Bazibo code (for vite.config.ts). */
export function baziboCodeOn(release: readonly string[]): boolean {
  return flags.baziboCode === true || release.includes('baziboCode');
}

/** Does the website's gate screen sell the unlock (release flag webShop), and through which Stripe Payment
 *  Link? Build-time constants (vite.config.ts defines __NINES_WEB_SHOP__ and __NINES_WEBSHOP_LINK__): '' and
 *  false in a build without the flag, which then carries no link. */
declare const __NINES_WEB_SHOP__: boolean | undefined;
declare const __NINES_WEBSHOP_LINK__: string | undefined;
export const WEB_SHOP: boolean = typeof __NINES_WEB_SHOP__ === 'boolean' ? __NINES_WEB_SHOP__ : false;
export const WEBSHOP_LINK: string = WEB_SHOP && typeof __NINES_WEBSHOP_LINK__ === 'string' ? __NINES_WEBSHOP_LINK__ : '';

/** Are the saved games (three slots and their screen; release flag saveSlots) in this build? A build-time
 *  constant (vite.config.ts defines __NINES_SAVE_SLOTS__), so a build without them carries none of their code. */
declare const __NINES_SAVE_SLOTS__: boolean | undefined;
export const SAVE_SLOTS: boolean = typeof __NINES_SAVE_SLOTS__ === 'boolean' ? __NINES_SAVE_SLOTS__ : false;

/** Whether a build with these release flags turned on has the saved games (for vite.config.ts); a dev server
 *  has them too (`serve`). */
export function saveSlotsOn(release: readonly string[], serve = false): boolean {
  return flags.saveSlots === true || release.includes('saveSlots') || serve;
}

/** Is the grouped menu (release flag menuGroups; src/game/ui/menu.ts) in this build? A build-time constant
 *  (vite.config.ts defines __NINES_MENU_GROUPS__). */
declare const __NINES_MENU_GROUPS__: boolean | undefined;
export const MENU_GROUPS: boolean = typeof __NINES_MENU_GROUPS__ === 'boolean' ? __NINES_MENU_GROUPS__ : false;

/** Whether a build with these release flags turned on has the grouped menu (for vite.config.ts); a dev server
 *  has it too (`serve`). */
export function menuGroupsOn(release: readonly string[], serve = false): boolean {
  return flags.menuGroups === true || release.includes('menuGroups') || serve;
}

/** Whether a build with these release flags turned on counts web codes (for vite.config.ts). */
export function codeActivationOn(release: readonly string[]): boolean {
  return flags.codeActivation === true || release.includes('codeActivation');
}

/** Whether a build with these release flags turned on sells the unlock on the website (for vite.config.ts). */
export function webShopOn(release: readonly string[]): boolean {
  return flags.webShop === true || release.includes('webShop');
}

/**
 * The Stripe Payment Link a build with the web shop opens (tools/webshop/links.json): the test-mode link when
 * the flag comes from NINES_RELEASE (a preview), the live link when flags.json turns it on (production). A
 * link must be a Stripe Payment Link on Stripe's buy host; throws when the flag is on and there is
 * none, so a build never ships a shop button that goes nowhere.
 */
export function webShopLink(release: readonly string[], links: { live: string; test: string }): string {
  if (!webShopOn(release)) return '';
  const link = release.includes('webShop') ? links.test : links.live;
  if (!/^https:\/\/buy\.stripe\.com\/[A-Za-z0-9_]+$/.test(link)) throw new Error(`webShop: no Stripe Payment Link in tools/webshop/links.json for this build (${release.includes('webShop') ? 'test' : 'live'}): ${JSON.stringify(link)}`);
  return link;
}

/** Whether a build with these release flags turned on has the certificate quest (for vite.config.ts). */
export function certQuestOn(release: readonly string[]): boolean {
  return flags.certQuest === true || release.includes('certQuest');
}

/** Whether a build with these release flags turned on has the new-game intro (for vite.config.ts). */
/** Whether a build with these release flags turned on has the world map, and so the battle scene (for vite.config.ts). */
export function worldMapOn(release: readonly string[]): boolean {
  return flags.worldMap === true || release.includes('worldMap');
}

export function newGameIntroOn(release: readonly string[]): boolean {
  return flags.newGameIntro === true || release.includes('newGameIntro');
}

/** Whether a build with these release flags turned on has the status tower (for vite.config.ts). */
export function statustowerOn(release: readonly string[]): boolean {
  return flags.statustower === true || release.includes('statustower');
}

/** Whether a build with these release flags turned on has the mentor hint (for vite.config.ts). */
export function mentorHintsOn(release: readonly string[]): boolean {
  return flags.mentorHints === true || release.includes('mentorHints');
}

/** Do the flagged battles open with their "A wild ... appeared!" line in this build? */
export const WILD_ENCOUNTERS: boolean = flags.wildEncounters === true || RELEASE_OVERRIDES.includes('wildEncounters');

/** Is the world map in this build (release flag worldMap; docs/explanation/world-map.md)? Its content is
 *  flagged in the loader; the game code asks this for what has no content of its own: the turn layer of
 *  interviews and Tech Leader fights (src/battle/turns.ts), and the café after a lost leader fight. */
export const WORLD_MAP: boolean = flags.worldMap === true || RELEASE_OVERRIDES.includes('worldMap');

/** Does a quest's terminal follow the phone rules (src/game/terminal/phone.ts) in this build? */
export const MOBILE_TERMINAL: boolean = flags.mobileTerminal === true || RELEASE_OVERRIDES.includes('mobileTerminal');

/** The release flags content may ask about with release("<name>"), and whether each is on. */
export const RELEASE_FLAGS: Readonly<Record<string, boolean>> = releaseFlags(RELEASE_OVERRIDES);

/** The release flags of src/core/flags.json, with `on` turned on as well. */
export function releaseFlags(on: readonly string[]): Record<string, boolean> {
  return Object.fromEntries(Object.entries(flags).map(([k, v]) => [k, v === true || on.includes(k)]));
}

/**
 * NINES_PREVIEW_PASSWORD's value, upper case: "" or a word of 3 to 32 letters and digits, only in a
 * preview build (NINES_PREVIEW set). Throws on anything else. The barrier compares without case.
 */
export function parsePreviewPassword(value: string, preview: string): string {
  const v = value.trim();
  if (v === '') return '';
  if (preview === '') throw new Error('NINES_PREVIEW_PASSWORD is for a preview build only: set NINES_PREVIEW (and NINES_RELEASE) too');
  if (!/^[A-Za-z0-9]{3,32}$/.test(v)) throw new Error('NINES_PREVIEW_PASSWORD: 3 to 32 letters and digits');
  return v.toUpperCase();
}

/** NINES_PREVIEW's value: "" or one flag that NINES_RELEASE turns on. Throws on anything else. */
export function parsePreviewEnv(value: string, release: readonly string[]): string {
  const v = value.trim();
  if (v === '') return '';
  if (!release.includes(v)) throw new Error(`NINES_PREVIEW: "${v}" must be a release flag that NINES_RELEASE turns on (${release.join(', ') || 'none'})`);
  return v;
}

/**
 * NINES_RELEASE's value as a list of flag names: empty when unset, every name a release flag of
 * src/core/flags.json, no name twice. Throws on anything else, so a typo never builds a preview
 * that silently lacks what it was made to show.
 */
export function parseReleaseEnv(value: string): string[] {
  if (value.trim() === '') return [];
  const names = value.split(',').map((x) => x.trim());
  for (const n of names) {
    if (!Object.hasOwn(flags, n)) throw new Error(`NINES_RELEASE: "${n}" is not a release flag of src/core/flags.json (${Object.keys(flags).join(', ')})`);
  }
  if (new Set(names).size !== names.length) throw new Error('NINES_RELEASE names a flag twice');
  return names;
}
