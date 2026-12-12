"""Browser smoke test for Boundary (src/core/boundary.ts, src/game/ui/BoundaryOverlay.ts), on a new
game in the built dist/, reached by the test route (Play: Boundary):

  1. desktop: level 1 with x and y and no neurons, one press of Train: cleared, the score saved;
  2. phone (393 x 851, Dutch): level 2 (a ring) with only r: cleared; the board and every button fit
     the width, and buttons are at least 48 px high.

Run locally only (CI's build job is near its limit), under the memory cap from AGENTS.md:

  timeout -s KILL 900 systemd-run --user --scope -q -p MemoryMax=1500M -p MemorySwapMax=0 \\
    uv run -q --with-requirements tests/e2e/requirements.txt python -u tests/e2e/boundary_smoke.py [screenshot-dir]
"""

from __future__ import annotations

import json
import os
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from playwright.sync_api import Page, sync_playwright  # noqa: E402

from smoke import BASE, ROOT, serve, tester_yaml, PAST_INTRO  # noqa: E402
from tester_smoke import VERSION_AT, build_test_copy, hold, open_menu, route_row, serve_test_copy  # noqa: E402

SHOTS = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "test-results"


def open_entry(page: Page, entry: str) -> None:
    open_menu(page)
    if page.evaluate("() => localStorage.getItem('nines.tester')") != "1":
        hold(page, *VERSION_AT, 1300)
    route_row(page)
    at = re.findall(r"\{id: ([a-z0-9-]+),", tester_yaml()).index(entry)
    for _ in range(at // 6):
        for _ in range(6):
            page.keyboard.press("ArrowDown")
            page.wait_for_timeout(80)
        page.keyboard.press("Enter")
        page.wait_for_timeout(400)
    for _ in range(at % 6):
        page.keyboard.press("ArrowDown")
        page.wait_for_timeout(80)
    page.keyboard.press("Enter")
    page.wait_for_selector(".nbd-overlay", timeout=8000)
    # the intro first, then Start
    page.locator(".nbd-primary").click()
    page.wait_for_selector(".nbd-board:not([hidden])", timeout=3000)


def chip(page: Page, label: str) -> None:
    page.locator(".nbd-chips button", has_text=re.compile(f"^{re.escape(label)}$")).first.click()
    page.wait_for_timeout(80)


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
        open_entry(page, "boundary")
        chip(page, "1")  # learning rate 1; x and y are on by default, no neurons
        page.locator(".nbd-primary").click()
        page.wait_for_selector(".nbd-cleared", timeout=5000)
        page.screenshot(path=str(SHOTS / "boundary-desktop.png"))
        best = page.evaluate("() => JSON.parse(localStorage.getItem('nines.save')).game.arcade['boundary']")
        assert best == 100, best
        print(f"  level 1 cleared with x, y and no neurons; best {best} saved")
        ctx.close()

        ctx = browser.new_context(viewport={"width": 393, "height": 851}, is_mobile=True, has_touch=True, device_scale_factor=2, locale="nl-NL")
        ctx.add_init_script(PAST_INTRO)
        page = ctx.new_page()
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.goto(origin + BASE)
        page.wait_for_timeout(2500)
        open_entry(page, "boundary")
        page.locator(".nbd-actions button", has_text="Volgende").click()
        chip(page, "x")
        chip(page, "y")
        chip(page, "r")
        chip(page, "1")
        page.locator(".nbd-primary").click()
        page.wait_for_selector(".nbd-cleared", timeout=5000)
        board = page.locator(".nbd-board").bounding_box()
        assert board and board["x"] >= 0 and board["x"] + board["width"] <= 393.5, board
        for b in page.locator(".nbd-overlay button").all():
            box = b.bounding_box()
            if box:
                assert box["height"] >= 47.5 and box["x"] + box["width"] <= 393.5, box
        page.screenshot(path=str(SHOTS / "boundary-phone.png"), full_page=False)
        page.locator(".nbd-body").evaluate("e => e.scrollTo(0, e.scrollHeight)")
        page.screenshot(path=str(SHOTS / "boundary-phone-bottom.png"))
        print("  phone, Dutch: the ring cleared with r alone; board and buttons fit, 48 px")
        assert not errors, errors
        browser.close()
    httpd.shutdown()
    print("boundary smoke: ok")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
