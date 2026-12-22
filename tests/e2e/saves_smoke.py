"""Browser check of the saved games (release flag saveSlots; DESIGN.md, Saved games; ARCHITECTURE.md, Saves).

Builds the game with the flag on into test-results/preview-saves (never dist/) and checks it with
tools/check-dist.mjs, unless SAVES_BUILD names a build already made. Then, from a played save in nines.save with
two backups beside it (a game an import replaced, an unreadable save), on a desktop (1280 x 800) and a phone
(390 x 844, touch):

  1. the one save moved into slot 1 as it is; the menu has Saved games; the screen lists three slots and both
     backups, the arrows move the focus, Escape closes it;
  2. desktop: Rename names slot 1 by keyboard; New game in slot 2 asks, restarts with a new game there; Continue
     on slot 1 brings the first game back; Restore puts the replaced game into slot 3 (asking which slot, then
     confirming) and plays it; Delete empties slot 2 after a confirmation; Transfer on slot 1 opens Transfer
     progress for it;
  3. phone: the list, a confirmation and the slot picker fit 390 px with no sideways scrolling.

No request leaves the page's origin and no page error. Local only (the CI job is near its time limit). By hand,
under the memory cap from AGENTS.md:

  timeout -s KILL 900 systemd-run --user --scope -q -p MemoryMax=1500M -p MemorySwapMax=0 \\
    uv run -q --with-requirements tests/e2e/requirements.txt python -u tests/e2e/saves_smoke.py [screenshot-dir]
"""

from __future__ import annotations

import json
import os
import subprocess
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from playwright.sync_api import Page, sync_playwright  # noqa: E402

from smoke import BASE, ROOT, PAST_INTRO  # noqa: E402
from observatory_smoke import serve_preview  # noqa: E402
from tester_smoke import open_menu  # noqa: E402

SHOTS = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "test-results" / "saves-shots"
OUT = Path(os.environ["SAVES_BUILD"]) if os.environ.get("SAVES_BUILD") else ROOT / "test-results" / "preview-saves"
OUTSIDE: list[str] = []
ERRORS: list[str] = []


def build() -> None:
    env = {k: v for k, v in os.environ.items() if not k.startswith("NINES_")}
    on = {**env, "NINES_RELEASE": "saveSlots"}
    subprocess.run(["npx", "vite", "build", "--outDir", str(OUT), "--emptyOutDir", "--logLevel", "warn"], cwd=ROOT, env=on, check=True)
    subprocess.run(["node", "tools/check-dist.mjs", str(OUT), "--release=saveSlots"], cwd=ROOT, check=True)


def game(money: int, quests: list[str], locale: str) -> dict:
    return {
        "locale": locale,
        "money": money,
        "xp": {"linux": 20 * len(quests)},
        "quests": {q: "done" for q in quests},
        "items": [],
        "flags": {},
        "tech_debt": 0,
        "seed": 4242 + money,
        "ticks": 3,
        "claimed": [],
        "player": {"map": "junior-village", "x": 7, "y": 6, "facing": "down"},
    }


def doc(g: dict) -> str:
    return json.dumps({"format": "nines-save", "version": 2, "game": g})


def context(browser, phone: bool, locale: str):
    view = {"viewport": {"width": 390, "height": 844}, "is_mobile": True, "has_touch": True, "device_scale_factor": 2} if phone else {"viewport": {"width": 1280, "height": 800}}
    ctx = browser.new_context(**view, locale="nl-NL" if locale == "nl" else "en-US")
    ctx.add_init_script(PAST_INTRO)
    seed = {
        "nines.save": doc(game(350, ["disk-full", "service-down"], locale)),
        "nines.save.before-import.1": doc(game(40, ["disk-full"], locale)),
        "nines.save.unreadable.1": '{"format":"nines-save","vers',
    }
    sets = "".join(f"localStorage.setItem({json.dumps(k)}, {json.dumps(v)});" for k, v in seed.items())
    ctx.add_init_script(f"try {{ if (!sessionStorage.getItem('seeded')) {{ {sets} sessionStorage.setItem('seeded', '1'); }} }} catch (e) {{}}")
    ctx.on("request", lambda r: OUTSIDE.append(r.url) if not r.url.startswith("http://127.0.0.1:") and not r.url.startswith(("data:", "blob:")) else None)
    ctx.on("page", lambda pg: pg.on("pageerror", lambda e: ERRORS.append(str(e))))
    return ctx


def stored(page: Page, key: str):
    raw = page.evaluate("k => localStorage.getItem(k)", key)
    return json.loads(raw) if raw else None


def money(page: Page, slot: str) -> int:
    return stored(page, f"nines.saves.{slot}")["game"]["money"]


def open_saves(page: Page) -> None:
    page.evaluate("() => { window.ninesOpen('saves'); }")
    page.wait_for_selector(".nsv-saves .nsv-slot", timeout=5000)
    page.wait_for_timeout(200)


def card(page: Page, slot: str):
    return page.locator(f".nsv-slot[data-slot='{slot}']")


def restarted(page: Page) -> None:
    page.wait_for_load_state("load")
    page.wait_for_timeout(2500)


def no_sideways(page: Page, what: str) -> None:
    wide = page.evaluate("() => [document.documentElement.scrollWidth, window.innerWidth, Math.round(document.querySelector('.nsv-window').getBoundingClientRect().right)]")
    assert wide[0] <= wide[1] and wide[2] <= wide[1], f"{what}: wider than the screen {wide}"


def desktop(page: Page, origin: str) -> None:
    page.goto(origin + BASE)
    page.wait_for_timeout(2500)
    # 1. moved as it is, nines.save kept
    assert page.evaluate("() => localStorage.getItem('nines.saves.1') === localStorage.getItem('nines.save')"), "slot 1 is the old save's text"
    assert stored(page, "nines.saves.index")["active"] == "1"
    open_menu(page)
    page.screenshot(path=str(SHOTS / "desktop-01-menu.png"))
    page.keyboard.press("Escape")
    page.wait_for_timeout(300)
    open_saves(page)
    page.screenshot(path=str(SHOTS / "desktop-02-list.png"), full_page=True)
    assert page.locator(".nsv-slot").count() == 3
    assert "playing now" in card(page, "1").inner_text().lower()
    assert "Empty" in card(page, "2").inner_text()
    assert page.locator(".nsv-backup").count() == 2
    assert page.locator(".nsv-backup .nsv-restore").count() == 1, "only the readable backup can be restored"
    # the arrows move the focus through the buttons, as in the menu
    first = page.evaluate("() => document.activeElement.textContent")
    page.keyboard.press("ArrowDown")
    second = page.evaluate("() => document.activeElement.textContent")
    assert first != second, (first, second)
    page.keyboard.press("ArrowUp")
    assert page.evaluate("() => document.activeElement.textContent") == first
    page.screenshot(path=str(SHOTS / "desktop-03-focus.png"))

    # 2. rename by keyboard: focus Rename, Enter, type, Enter
    card(page, "1").locator(".nsv-rename").focus()
    page.keyboard.press("Enter")
    page.wait_for_selector(".nsv-input")
    page.keyboard.press("Control+A")
    page.keyboard.type("Robin")
    page.screenshot(path=str(SHOTS / "desktop-04-rename.png"))
    page.keyboard.press("Enter")
    page.wait_for_selector(".nsv-slot")
    assert stored(page, "nines.saves.index")["slots"]["1"]["name"] == "Robin"
    assert "Robin" in card(page, "1").inner_text()

    # a new game in slot 2
    card(page, "2").locator(".nsv-new").click()
    page.wait_for_selector(".nsv-ask")
    assert page.evaluate("() => document.activeElement.classList.contains('nsv-cancel')"), "Cancel has the focus"
    page.screenshot(path=str(SHOTS / "desktop-05-confirm-new.png"))
    page.locator(".nsv-yes").click()
    restarted(page)
    assert stored(page, "nines.saves.index")["active"] == "2"
    open_saves(page)
    assert "playing now" in card(page, "2").inner_text().lower()
    assert card(page, "2").locator(".nsv-delete").count() == 0, "no Delete on the slot being played"
    page.screenshot(path=str(SHOTS / "desktop-06-playing-2.png"), full_page=True)

    # continue slot 1
    card(page, "1").locator(".nsv-continue").click()
    restarted(page)
    assert stored(page, "nines.saves.index")["active"] == "1"
    assert money(page, "1") == 350

    # restore the replaced game into slot 3
    open_saves(page)
    page.locator(".nsv-backup .nsv-restore").click()
    page.wait_for_selector(".nsv-into")
    page.screenshot(path=str(SHOTS / "desktop-07-restore-pick.png"))
    page.locator(".nsv-into[data-slot='3']").click()
    page.wait_for_selector(".nsv-ask")
    page.screenshot(path=str(SHOTS / "desktop-08-restore-confirm.png"))
    page.locator(".nsv-yes").click()
    restarted(page)
    assert stored(page, "nines.saves.index")["active"] == "3"
    assert money(page, "3") == 40
    assert stored(page, "nines.save.before-import.1")["game"]["money"] == 40, "the backup stays"

    # delete slot 2 after a confirmation
    open_saves(page)
    card(page, "2").locator(".nsv-delete").click()
    page.wait_for_selector(".nsv-ask")
    page.screenshot(path=str(SHOTS / "desktop-09-confirm-delete.png"))
    page.locator(".nsv-yes").click()
    page.wait_for_selector(".nsv-slot")
    assert "Empty" in card(page, "2").inner_text()
    assert page.evaluate("() => localStorage.getItem('nines.saves.2')") is None
    page.screenshot(path=str(SHOTS / "desktop-10-after-delete.png"), full_page=True)

    # Transfer on slot 1 (not the one being played): Transfer progress for that slot
    card(page, "1").locator(".nsv-transfer").click()
    page.wait_for_selector(".nx-transfer", timeout=5000)
    assert "Robin" in page.locator(".nx-title").inner_text()
    page.screenshot(path=str(SHOTS / "desktop-11-transfer-slot-1.png"))
    page.keyboard.press("Escape")
    page.wait_for_timeout(300)
    assert page.locator(".nx-transfer").count() == 0
    # Escape closes the saves screen too
    open_saves(page)
    page.keyboard.press("Escape")
    page.wait_for_timeout(300)
    assert page.locator(".nsv-saves").count() == 0


def phone(page: Page, origin: str) -> None:
    page.goto(origin + BASE)
    page.wait_for_timeout(2500)
    open_saves(page)
    no_sideways(page, "list")
    page.screenshot(path=str(SHOTS / "phone-01-list.png"))
    page.screenshot(path=str(SHOTS / "phone-02-list-full.png"), full_page=True)
    page.locator(".nsv-body").evaluate("b => b.scrollTo(0, b.scrollHeight)")
    page.wait_for_timeout(200)
    page.screenshot(path=str(SHOTS / "phone-03-backups.png"))
    page.locator(".nsv-backup .nsv-restore").tap()
    page.wait_for_selector(".nsv-into")
    no_sideways(page, "picker")
    page.screenshot(path=str(SHOTS / "phone-04-restore-pick.png"))
    page.locator(".nsv-into[data-slot='1']").tap()
    page.wait_for_selector(".nsv-ask")
    no_sideways(page, "confirmation")
    assert page.locator(".nsv-warn").count() == 1, "slot 1 is not empty: its game is kept first"
    page.screenshot(path=str(SHOTS / "phone-05-restore-confirm.png"))
    page.locator(".nsv-cancel").tap()
    page.wait_for_selector(".nsv-slot")
    small = page.evaluate("() => [...document.querySelectorAll('.nsv-btn')].filter(b => b.offsetParent && b.getBoundingClientRect().height < 48).length")
    assert small == 0, f"{small} buttons under 48 px"
    page.locator(".nsv-close").tap()
    page.wait_for_timeout(300)
    assert page.locator(".nsv-saves").count() == 0


def main() -> int:
    SHOTS.mkdir(parents=True, exist_ok=True)
    if not os.environ.get("SAVES_BUILD"):
        build()
    httpd, origin = serve_preview(OUT)
    try:
        with sync_playwright() as pw:
            exe = os.environ.get("CHROME")
            browser = pw.chromium.launch(**({"executable_path": exe} if exe else {}), args=["--disable-gpu"])
            ctx = context(browser, phone=False, locale="en")
            desktop(ctx.new_page(), origin)
            ctx.close()
            print("ok: desktop (1280 x 800)")
            ctx = context(browser, phone=True, locale="nl")
            phone(ctx.new_page(), origin)
            ctx.close()
            print("ok: phone (390 x 844, Dutch)")
            browser.close()
    finally:
        httpd.shutdown()
    assert not OUTSIDE, f"requests outside the origin: {OUTSIDE}"
    assert not ERRORS, f"page errors: {ERRORS}"
    print(f"saves smoke: ok, screenshots in {SHOTS}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
