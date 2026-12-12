"""Browser smoke test for the tape case (DESIGN.md, The tape case), through the test route on a new
game in the built dist/. Local only (the CI build job is near its time limit):

  1. Test route, Go to: Grachtgarant (Hester) lands in Grachtgarant's lobby, with Hester and her laptop;
  2. Test route, Practice run: The tape case opens case-01; grep, awk and accuse solve it, a wrong
     name is not proven, the win pays nothing and shows the commands against par, and the save
     keeps no par from a route run.

By hand, under the memory cap from AGENTS.md (after npm run build):

  timeout -s KILL 900 systemd-run --user --scope -q -p MemoryMax=1500M -p MemorySwapMax=0 \\
    uv run -q --with-requirements tests/e2e/requirements.txt python -u tests/e2e/tapes_smoke.py [screenshot-dir]
"""

from __future__ import annotations

import json
import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from playwright.sync_api import Page, sync_playwright  # noqa: E402

from smoke import BASE, MENU_ROWS, ROOT, run, serve, PAST_INTRO, menu_xy  # noqa: E402
from tester_smoke import VERSION_AT, build_test_copy, serve_test_copy  # noqa: E402

SHOTS = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "test-results"


def xy(page: Page, x: float, y: float) -> tuple[float, float]:
    """Canvas pixels (240 wide) to page pixels."""
    box = page.locator("canvas").bounding_box()
    s = box["width"] / 240
    return box["x"] + x * s, box["y"] + y * s


def open_menu(page: Page) -> None:
    page.mouse.click(*xy(page, 240 - 2 * 14 - 2 + 7, 6))
    page.wait_for_timeout(400)


def hold(page: Page, x: float, y: float, ms: int) -> None:
    page.mouse.move(*xy(page, x, y))
    page.mouse.down()
    page.wait_for_timeout(ms)
    page.mouse.up()
    page.wait_for_timeout(300)


def save(page: Page) -> dict:
    return json.loads(page.evaluate("() => localStorage.getItem('nines.save') || 'null'") or "null")


def route_row(page: Page) -> None:
    """The menu with the route on has 14 rows in two columns (the supporter gate's row is on since
    2 Dec 2026); Test route is the sixth of the right one."""
    page.mouse.click(*xy(page, *menu_xy(MENU_ROWS - 1, MENU_ROWS + 1)))  # Test route, before Close
    page.wait_for_timeout(400)


def main() -> int:
    if not (ROOT / "dist" / "index.html").exists():
        print("dist/ is missing: run npm run build first", file=sys.stderr)
        return 2
    SHOTS.mkdir(parents=True, exist_ok=True)
    # the route is in test builds only (#68): a test copy built with NINES_TEST_ROUTE=on
    build_test_copy()
    httpd, origin = serve_test_copy()
    errors: list[str] = []
    with sync_playwright() as pw:
        exe = os.environ.get("CHROME")
        browser = pw.chromium.launch(**({"executable_path": exe} if exe else {}), args=["--disable-gpu"])
        ctx = browser.new_context(viewport={"width": 1280, "height": 800}, locale="en-US")
        ctx.add_init_script(PAST_INTRO)
        page = ctx.new_page()
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.goto(origin + BASE)
        page.wait_for_timeout(2500)
        open_menu(page)
        hold(page, *VERSION_AT, 1300)
        assert page.evaluate("() => localStorage.getItem('nines.tester')") == "1", "holding the version turns the route on"

        # 1. Go to: Grachtgarant (Hester), the fifth place
        route_row(page)
        for _ in range(4):
            page.keyboard.press("ArrowDown")
            page.wait_for_timeout(120)
        page.keyboard.press("Enter")
        page.wait_for_function("() => JSON.parse(localStorage.getItem('nines.save')).game.player.map === 'grachtgarant-lobby'", timeout=8000)
        page.wait_for_timeout(800)
        page.screenshot(path=str(SHOTS / "tapes-lobby.png"))
        print("  Go to: Grachtgarant (Hester) landed in the lobby")

        # 2. Practice run: The tape case: six rows a page (five places and Disk full), then More...;
        # on the second page Shell Sprint, One-liner, Reverse and the tape case
        open_menu(page)
        route_row(page)
        for _ in range(6):
            page.keyboard.press("ArrowDown")
            page.wait_for_timeout(120)
        page.keyboard.press("Enter")
        page.wait_for_timeout(400)
        for _ in range(3):
            page.keyboard.press("ArrowDown")
            page.wait_for_timeout(120)
        page.screenshot(path=str(SHOTS / "tapes-route.png"))
        page.keyboard.press("Enter")
        page.wait_for_selector(".nt-overlay", timeout=8000)
        assert "case-01" in page.locator(".nt-overlay").inner_text(), "the tape case's laptop opened"
        run(page, "grep mailslot tapes.log")
        run(page, "awk '$2 >= \"22:50\" && $2 <= \"23:20\"' doors.log")
        run(page, "accuse Freek Brouwer")
        assert "not proven" in page.locator(".nt-overlay").inner_text(), "a wrong name is not proven"
        run(page, "awk -F, '$1 == 3307 {print $2}' staff.csv")
        page.screenshot(path=str(SHOTS / "tapes-terminal.png"))
        run(page, "accuse Lennart Bos")
        dialog = page.locator(".nt-dialog")
        dialog.wait_for(state="visible", timeout=5000)
        text = dialog.inner_text()
        assert "Reward" not in text, f"a practice run pays nothing: {text}"
        # par (DESIGN.md, Par): five commands typed, par 5; the route's run keeps no best
        assert "5 commands, par 5. On par." in text, f"the par line: {text}"
        assert "best" not in text.lower(), f"the test route keeps no best: {text}"
        page.screenshot(path=str(SHOTS / "tapes-won.png"))
        print("  Practice run: The tape case solved:", text.replace("\n", " | "))
        page.keyboard.press("Enter")
        page.locator(".nt-overlay").wait_for(state="detached", timeout=5000)
        g = (save(page) or {}).get("game", {})
        assert g.get("par", {}) == {}, f"a route run records no par: {g.get('par')}"
        assert not errors, errors
        browser.close()
    httpd.shutdown()
    print("tapes smoke: ok")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
