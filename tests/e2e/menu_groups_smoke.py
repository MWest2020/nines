"""Browser check of the grouped menu (release flag menuGroups; DESIGN.md, The menu; src/game/ui/menu.ts).

Builds the game with the flag on into test-results/preview-menu (never dist/) and checks it with
tools/check-dist.mjs, unless MENU_BUILD names a build already made. Then, on a desktop (1280 x 800, keyboard) and
a phone (390 x 844, touch, the on-screen controls):

  1. the menu opens on its first page (Resume, Career Trail, Badges, Wardrobe, Saved games, Settings, Help & info,
     Supporter unlock) with Resume in focus: Enter (A) closes it;
  2. Settings opens its page; Controls there changes the setting and the page stays; Escape (B) goes back to the
     first page with Settings in focus (Enter opens Settings again); Escape on the first page closes the menu;
  3. Android's back (window.ninesBack) goes one page up from Help & info, then closes the menu, then says nothing
     was open;
  4. the Back row of a page does what Escape does;
  5. on a keyboard, Right on Settings opens it and Left goes back.

Screenshots of every page at both sizes. No request leaves the page's origin and no page error. Local only, like
saves_smoke.py. By hand, under the memory cap from AGENTS.md:

  timeout -s KILL 900 systemd-run --user --scope -q -p MemoryMax=1500M -p MemorySwapMax=0 \\
    uv run -q --with-requirements tests/e2e/requirements.txt python -u tests/e2e/menu_groups_smoke.py [screenshot-dir]
"""

from __future__ import annotations

import os
import subprocess
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from playwright.sync_api import Page, sync_playwright  # noqa: E402

from smoke import BASE, ROOT, PAST_INTRO  # noqa: E402
from observatory_smoke import serve_preview  # noqa: E402
from tester_smoke import open_menu  # noqa: E402

SHOTS = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "test-results" / "menu-shots"
OUT = Path(os.environ["MENU_BUILD"]) if os.environ.get("MENU_BUILD") else ROOT / "test-results" / "preview-menu"
OUTSIDE: list[str] = []
ERRORS: list[str] = []
# the first page in production on a device whose game has not bought the unlock (src/game/ui/menu.ts groupedRows)
MAIN = ["continue", "trail", "badges", "wardrobe", "saves", "settings", "help", "supporter"]
SETTINGS = ["language", "controls", "work", "back"]  # a desktop; a phone adds the rotate tip after Controls


def build() -> None:
    env = {k: v for k, v in os.environ.items() if not k.startswith("NINES_")}
    on = {**env, "NINES_RELEASE": "menuGroups"}
    subprocess.run(["npx", "vite", "build", "--outDir", str(OUT), "--emptyOutDir", "--logLevel", "warn"], cwd=ROOT, env=on, check=True)
    subprocess.run(["node", "tools/check-dist.mjs", str(OUT), "--release=menuGroups"], cwd=ROOT, check=True)


def controls(page: Page) -> str:
    return page.evaluate("() => localStorage.getItem('nines.controls') || 'auto'")


def check(ok: bool, what: str) -> None:
    if not ok:
        raise AssertionError(what)
    print("  ok:", what)


def run(phone: bool, browser) -> None:
    size = "390" if phone else "1280"
    view = {"viewport": {"width": 390, "height": 844}, "is_mobile": True, "has_touch": True, "device_scale_factor": 2} if phone else {"viewport": {"width": 1280, "height": 800}}
    ctx = browser.new_context(**view, locale="en-US")
    ctx.add_init_script(PAST_INTRO)
    ctx.on("request", lambda r: OUTSIDE.append(r.url) if not r.url.startswith("http://127.0.0.1:") and not r.url.startswith(("data:", "blob:")) else None)
    page = ctx.new_page()
    page.on("pageerror", lambda e: ERRORS.append(str(e)))
    page.goto(ORIGIN + BASE)
    page.wait_for_timeout(3000)
    cdp = ctx.new_cdp_session(page) if phone else None

    def tap(selector: str) -> None:
        """A finger on an on-screen control (touch events, as smoke.py's Touch)."""
        b = page.locator(selector).bounding_box()
        assert b and cdp, selector
        x, y = b["x"] + b["width"] / 2, b["y"] + b["height"] / 2
        cdp.send("Input.dispatchTouchEvent", {"type": "touchStart", "touchPoints": [{"x": x, "y": y}]})
        page.wait_for_timeout(60)
        cdp.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []})

    def press(key: str) -> None:
        """A key on a desktop; on a phone the on-screen control that sends the same (the keyboard while the
        Controls setting has them off)."""
        sel = {"ArrowDown": ".tc-down", "ArrowUp": ".tc-up", "Enter": ".tc-use", "Escape": ".tc-back"}[key]
        if phone and page.locator(sel).is_visible():
            tap(sel)
        else:
            page.keyboard.press(key)
        page.wait_for_timeout(200)

    def down(n: int) -> None:
        for _ in range(n):
            press("ArrowDown")

    def menu() -> None:
        if phone:
            tap(".tc-menu")
            page.wait_for_timeout(400)
        else:
            open_menu(page)

    settings_rows = SETTINGS[:2] + (["rotate"] if phone else []) + SETTINGS[2:]

    # 1. the first page, Continue in focus, Enter closes
    menu()
    page.screenshot(path=str(SHOTS / f"after-main-{size}.png"))
    check(page.evaluate("() => window.ninesBack !== undefined"), f"{size}: window.ninesBack is there")
    press("Enter")
    check(page.evaluate("() => window.ninesBack()") is False, f"{size}: Continue closed the menu (nothing open)")

    # 2. Settings: Controls changes and the page stays; Escape back to the first page on Settings; Escape closes
    menu()
    down(MAIN.index("settings"))
    press("Enter")
    page.screenshot(path=str(SHOTS / f"after-settings-{size}.png"))
    before = controls(page)
    down(settings_rows.index("controls"))
    press("Enter")
    after = controls(page)
    check(before != after, f"{size}: Controls on the Settings page changed the setting ({before} -> {after})")
    page.screenshot(path=str(SHOTS / f"after-settings-changed-{size}.png"))
    press("Enter")  # the page stayed, with Controls in focus: another press cycles once more
    check(controls(page) not in (after,), f"{size}: the Settings page stayed open on Controls")
    press("Escape")
    press("Enter")  # Settings again, if Back left Settings in focus
    third = controls(page)
    down(settings_rows.index("controls"))
    press("Enter")
    check(controls(page) != third, f"{size}: Back went to the first page with Settings in focus")
    # put the touch controls back on Auto for the phone's later taps
    while controls(page) != "auto":
        press("Enter")
    press("Escape")
    press("Escape")
    check(page.evaluate("() => window.ninesBack()") is False, f"{size}: Escape on the first page closed the menu")

    # 3. Android's back: Help & info, then the first page, then closed
    menu()
    down(MAIN.index("help"))
    press("Enter")
    page.screenshot(path=str(SHOTS / f"after-help-{size}.png"))
    check(page.evaluate("() => window.ninesBack()") is True, f"{size}: back on Help & info went one page up")
    page.wait_for_timeout(200)
    page.screenshot(path=str(SHOTS / f"after-back-to-main-{size}.png"))
    check(page.evaluate("() => window.ninesBack()") is True, f"{size}: back on the first page closed the menu")
    page.wait_for_timeout(200)
    check(page.evaluate("() => window.ninesBack()") is False, f"{size}: then nothing was open")

    # 4. the Back row: the last row of Settings
    menu()
    down(MAIN.index("settings"))
    press("Enter")
    down(len(settings_rows) - 1)
    press("Enter")
    press("Enter")  # Settings in focus again on the first page: opens it
    page.screenshot(path=str(SHOTS / f"after-back-row-{size}.png"))
    check(page.evaluate("() => window.ninesBack()") is True and page.evaluate("() => window.ninesBack()") is True, f"{size}: the Back row went one page up")
    check(page.evaluate("() => window.ninesBack()") is False, f"{size}: closed")

    # 5. a keyboard: Right on a group's row opens it, Left on its page goes back
    if not phone:
        menu()
        down(MAIN.index("settings"))
        page.keyboard.press("ArrowRight")
        page.wait_for_timeout(200)
        before = controls(page)
        down(settings_rows.index("controls"))
        press("Enter")
        check(controls(page) != before, f"{size}: Right opened Settings")
        while controls(page) != "auto":
            press("Enter")
        page.keyboard.press("ArrowLeft")
        page.wait_for_timeout(200)
        press("Enter")  # Settings in focus again
        before = controls(page)
        down(settings_rows.index("controls"))
        press("Enter")
        check(controls(page) != before, f"{size}: Left went back to the first page on Settings")
        while controls(page) != "auto":
            press("Enter")
        press("Escape")
        press("Escape")
        check(page.evaluate("() => window.ninesBack()") is False, f"{size}: closed")
    ctx.close()


if __name__ == "__main__":
    SHOTS.mkdir(parents=True, exist_ok=True)
    if not os.environ.get("MENU_BUILD"):
        build()
    httpd, ORIGIN = serve_preview(OUT)
    try:
        with sync_playwright() as p:
            b = p.chromium.launch()
            run(False, b)
            run(True, b)
            b.close()
    finally:
        httpd.shutdown()
    assert not OUTSIDE, f"requests outside the page's origin: {OUTSIDE}"
    assert not ERRORS, f"page errors: {ERRORS}"
    print("menu_groups smoke: ok")
