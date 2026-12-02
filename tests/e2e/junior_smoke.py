"""Browser smoke test for Junior Village's showcase (DESIGN.md, The stroopwafel case), through the
test route on a new game in the built dist/. Local only (the CI build job is near its time limit):

  1. Test route, Practice run: The stroopwafel case opens case-00 on Otto's laptop; three greps and
     accuse solve it, a wrong name is not proven, the win pays nothing and shows the commands
     against par, and the save keeps no par from a route run.

By hand, under the memory cap from AGENTS.md (after npm run build):

  timeout -s KILL 900 systemd-run --user --scope -q -p MemoryMax=1500M -p MemorySwapMax=0 \\
    uv run -q --with-requirements tests/e2e/requirements.txt python -u tests/e2e/junior_smoke.py [screenshot-dir]
"""

from __future__ import annotations

import json
import os
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from playwright.sync_api import Page, sync_playwright  # noqa: E402

from smoke import BASE, ROOT, run, serve  # noqa: E402

SHOTS = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "test-results"
PAGE_SIZE = 6  # src/core/tester.ts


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


def route_index(entry: str) -> int:
    """The entry's place on the route: places first, then features, in content/tester.yaml's order."""
    ids = re.findall(r"^\s+- \{id: ([a-z0-9-]+),", (ROOT / "content" / "tester.yaml").read_text(), re.M)
    return ids.index(entry)


def open_route_entry(page: Page, entry: str, shot: str) -> None:
    """Open the menu's Test route row, page with More... and pick the entry."""
    open_menu(page)
    # the menu with the route on has two columns; Test route is the fifth row of the right one
    page.mouse.click(*xy(page, 4 + 8 + 112 + 30, 24 + 18 + 4 * 15 + 6))
    page.wait_for_timeout(400)
    i = route_index(entry)
    for _ in range(i // PAGE_SIZE):
        for _ in range(PAGE_SIZE):
            page.keyboard.press("ArrowDown")
            page.wait_for_timeout(80)
        page.keyboard.press("Enter")  # More...
        page.wait_for_timeout(300)
    for _ in range(i % PAGE_SIZE):
        page.keyboard.press("ArrowDown")
        page.wait_for_timeout(80)
    page.screenshot(path=str(SHOTS / shot))
    page.keyboard.press("Enter")


def main() -> int:
    if not (ROOT / "dist" / "index.html").exists():
        print("dist/ is missing: run npm run build first", file=sys.stderr)
        return 2
    SHOTS.mkdir(parents=True, exist_ok=True)
    httpd, origin = serve()
    errors: list[str] = []
    with sync_playwright() as pw:
        exe = os.environ.get("CHROME")
        browser = pw.chromium.launch(**({"executable_path": exe} if exe else {}), args=["--disable-gpu"])
        ctx = browser.new_context(viewport={"width": 1280, "height": 800}, locale="en-US")
        page = ctx.new_page()
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.goto(origin + BASE)
        page.wait_for_timeout(2500)
        open_menu(page)
        hold(page, 176, 6, 1300)
        assert page.evaluate("() => localStorage.getItem('nines.tester')") == "1", "holding the version turns the route on"

        # 1. Practice run: The stroopwafel case
        open_route_entry(page, "stroopwafel-case", "junior-route-case.png")
        page.wait_for_selector(".nt-overlay", timeout=8000)
        assert "case-00" in page.locator(".nt-overlay").inner_text(), "Otto's laptop opened"
        run(page, "grep EMPTY scale.log", "tray EMPTY")
        run(page, "grep ap-counter wifi.log", "phone-a6f3")
        run(page, "accuse Max")
        assert "not proven" in page.locator(".nt-overlay").inner_text(), "a wrong name is not proven"
        run(page, "grep phone-a6f3 devices.csv", "Ilse")
        page.screenshot(path=str(SHOTS / "junior-case-terminal.png"))
        run(page, "accuse Ilse")
        dialog = page.locator(".nt-dialog")
        dialog.wait_for(state="visible", timeout=5000)
        text = dialog.inner_text()
        assert "Reward" not in text, f"a practice run pays nothing: {text}"
        assert "5 commands, par 5. On par." in text, f"the par line: {text}"
        page.screenshot(path=str(SHOTS / "junior-case-won.png"))
        print("  Practice run: The stroopwafel case solved:", text.replace("\n", " | "))
        page.keyboard.press("Enter")
        page.locator(".nt-overlay").wait_for(state="detached", timeout=5000)
        g = (save(page) or {}).get("game", {})
        assert g.get("par", {}) == {}, f"a route run records no par: {g.get('par')}"

        assert not errors, errors
        browser.close()
    httpd.shutdown()
    print("junior smoke: ok")
    return 0


if __name__ == "__main__":
    sys.exit(main())
