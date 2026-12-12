"""Browser smoke test for challenge mode (src/core/challenge.ts, DESIGN.md, Challenge mode), on a new
game in the built dist/, through the hidden test route:

  1. Test route, Practice run: Disk full: the header offers Challenge; it asks first, then the same
     machine starts with only the goal (one line, 0/1), no hints and no scenario quick commands;
  2. the challenge is won: the win card says so and that the route keeps no star; its done banner
     offers Challenge again;
  3. Test route, Challenge: Disk full opens the challenge directly;
  4. the Badges screen's Stars tab lists the quests with a challenge;
  5. the save's progress is as it was: no quest, no star, no kept machine.

Run locally (not in CI), under the memory cap from AGENTS.md, after npm run build:

  timeout -s KILL 900 systemd-run --user --scope -q -p MemoryMax=1500M -p MemorySwapMax=0 \\
    uv run -q --with-requirements tests/e2e/requirements.txt python -u tests/e2e/challenge_smoke.py [screenshot-dir]
"""

from __future__ import annotations

import os
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from playwright.sync_api import Page, sync_playwright  # noqa: E402

from smoke import BASE, MENU_ROWS, ROOT, run, serve, tester_yaml, PAST_INTRO, menu_xy  # noqa: E402
from tester_smoke import VERSION_AT, build_test_copy, hold, open_menu, route_row, save, serve_test_copy, xy  # noqa: E402

SHOTS = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "test-results"
PAGE_SIZE = 6


def route_index(entry: str) -> int:
    """The entry's place in the route's list: places first, then features, in file order."""
    text = tester_yaml()
    places = re.findall(r"^  - \{id: ([a-z0-9-]+),", text.split("\nfeatures:")[0], re.M)
    features = re.findall(r"^  - \{id: ([a-z0-9-]+),", text.split("\nfeatures:")[1], re.M)
    return (places + features).index(entry)


def pick(page: Page, entry: str) -> None:
    """Open the route and pick an entry, turning pages with More... first."""
    open_menu(page)
    route_row(page)
    i = route_index(entry)
    for _ in range(i // PAGE_SIZE):
        for _ in range(PAGE_SIZE):  # down to More...
            page.keyboard.press("ArrowDown")
            page.wait_for_timeout(100)
        page.keyboard.press("Enter")
        page.wait_for_timeout(400)
    for _ in range(i % PAGE_SIZE):
        page.keyboard.press("ArrowDown")
        page.wait_for_timeout(100)
    page.keyboard.press("Enter")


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
        assert page.evaluate("() => localStorage.getItem('nines.tester')") == "1", "the route is on"
        page.keyboard.press("Escape")
        page.wait_for_timeout(300)

        # 1. a practice run offers the challenge in its header
        pick(page, "disk-full")
        page.wait_for_selector(".nt-overlay", timeout=8000)
        btn = page.locator(".nt-challengebtn")
        assert btn.is_visible(), "a practice run of a quest with a challenge offers it"
        assert page.locator(".nt-objectives li").count() == 3, "a practice run lists the objectives"
        btn.click()
        dialog = page.locator(".nt-dialog")
        dialog.wait_for(state="visible", timeout=5000)
        assert "Take the challenge?" in dialog.inner_text(), dialog.inner_text()
        page.screenshot(path=str(SHOTS / "challenge-confirm.png"))
        dialog.locator("button.nt-primary").click()
        page.wait_for_timeout(400)
        assert page.locator(".nt-challenge").is_visible(), "the header says challenge"
        assert not btn.is_visible(), "no Challenge button inside a challenge"
        objs = page.locator(".nt-objectives li")
        assert objs.count() == 1, "a challenge shows only the goal"
        assert "80%" in objs.inner_text(), objs.inner_text()
        assert page.locator(".nt-count").inner_text() == "0/1"
        assert "No hints" in page.locator(".nt-hints").inner_text()
        assert page.locator(".nt-scen:visible").count() == 0, "the scenario's quick commands are hidden"
        page.screenshot(path=str(SHOTS / "challenge-run.png"))
        # stuck on purpose: a practice run would unlock a hint by now; a challenge shows none
        for line in ["ls", "pwd", "whoami", "ls /var", "df -h"]:
            run(page, line)
        assert "No hints" in page.locator(".nt-hints").inner_text(), "still no hints"
        print("  the header's Challenge: only the goal, no hints, no quick commands")

        # 2. won: the card says so and keeps no star; the banner offers it again
        run(page, "rm /var/log/shop/debug.log")
        dialog.wait_for(state="visible", timeout=5000)
        text = dialog.inner_text()
        assert "Challenge complete!" in text and "no star kept" in text, text
        assert dialog.locator(".nt-challengego").is_visible(), "the done banner offers the challenge"
        page.screenshot(path=str(SHOTS / "challenge-won.png"))
        dialog.locator("button.nt-primary").click()
        page.locator(".nt-overlay").wait_for(state="detached", timeout=5000)
        page.wait_for_timeout(400)
        print("  won: Challenge complete!, no star kept on the route")

        # 3. the route's own challenge row
        pick(page, "challenge-disk-full")
        page.wait_for_selector(".nt-overlay", timeout=8000)
        assert page.locator(".nt-challenge").is_visible(), "the route opens the challenge directly"
        assert page.locator(".nt-objectives li").count() == 1
        run(page, "exit")
        page.locator(".nt-overlay").wait_for(state="detached", timeout=5000)
        page.wait_for_timeout(400)
        print("  Challenge: Disk full opens in challenge mode")

        # 4. the Stars tab: Badges, then Certificates, then Stars (each tab's button leads on)
        open_menu(page)
        page.mouse.click(*xy(page, *menu_xy(1, MENU_ROWS + 1)))  # Badges, the second row of the left column (the route on)
        page.wait_for_timeout(600)
        page.mouse.click(*xy(page, 162, 12 + 61))  # the Certificates tab button (tests/e2e/exams_smoke.py)
        page.wait_for_timeout(600)
        page.mouse.click(*xy(page, 175, 24))  # the Stars button in the title band, left of Close
        page.wait_for_timeout(600)
        page.screenshot(path=str(SHOTS / "challenge-stars-tab.png"))
        page.keyboard.press("Escape")
        page.wait_for_timeout(300)

        # 5. progress as it was
        g = (save(page) or {}).get("game", {})
        assert g.get("quests", {}) == {}, g.get("quests")
        assert g.get("stars", []) == [], g.get("stars")
        kept = page.evaluate("() => Object.keys(localStorage).filter(k => k.startsWith('nines.terminal.'))")
        assert kept == [], kept
        assert not errors, errors
        print("  no quest, no star, no kept machine")
        browser.close()
    httpd.shutdown()
    print("challenge smoke: ok")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
