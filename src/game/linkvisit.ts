// Is this visit a fight from the address (src/game/battlelink.ts; a preview build only)? It opens without the
// preview's password (Mark, 16 Dec 2026: "Tech leaders are not a secret."), on a test save with AI tokens and the
// early-player pass, so what costs money or carries over stays out of it for the whole visit: the mentor hint (a
// paid model call; src/game/terminal/wire.ts gives the game's own hint) and the save's transfer (a code made from
// the test save would carry its early-player pass to another game; src/game/ui/install.ts). Callers check
// BATTLE_LINKS first, so the website and the apps drop these checks and this file.

let on = false;

/** Mark this visit as a fight from the address; there is no way back but a reload. */
export function startLinkVisit(): void {
  on = true;
}

/** Is this visit a fight from the address? */
export function inLinkVisit(): boolean {
  return on;
}
