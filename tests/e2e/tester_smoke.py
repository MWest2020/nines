"""Browser smoke test for the hidden test route (src/core/tester.ts, docs/how-to/test-route.md), on
a new game in the built dist/:

  1. a tap on the menu's version number does nothing; holding it for a second turns the route on
     (localStorage nines.tester = 1) and the menu gains a Test route row;
  2. Test route, Go to: Medior City jumps there although the gate into Medior City is still shut;
  3. Test route, Practice run: Disk full opens that terminal as a practice run; finishing it pays
     nothing and starts no quest;
  4. the save's progress is as it was: no quest, no money.

By hand, under the memory cap from AGENTS.md (after npm run build):

  timeout -s KILL 900 systemd-run --user --scope -q -p MemoryMax=1500M -p MemorySwapMax=0 \\
    uv run -q --with-requirements tests/e2e/requirements.txt python -u tests/e2e/tester_smoke.py [screenshot-dir]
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


def entries() -> list[str]:
    """The route's rows in file order: every place, then every feature (content/tester.yaml)."""
    text = (ROOT / "content" / "tester.yaml").read_text(encoding="utf-8")
    return [line.split("id: ", 1)[1].split(",", 1)[0] for line in text.splitlines() if line.strip().startswith("- {id:")]


def pick(page: Page, entry: str) -> None:
    """Open the route and pick a row by its id, turning its pages of six (More...) as a player would."""
    open_menu(page)
    route_row(page)
    i = entries().index(entry)
    for _ in range(i // 6):
        for _ in range(6):
            page.keyboard.press("ArrowDown")
            page.wait_for_timeout(80)
        page.keyboard.press("Enter")  # More...
        page.wait_for_timeout(300)
    for _ in range(i % 6):
        page.keyboard.press("ArrowDown")
        page.wait_for_timeout(80)
    page.keyboard.press("Enter")


def save(page: Page) -> dict:
    return json.loads(page.evaluate("() => localStorage.getItem('nines.save') || 'null'") or "null")


def route_row(page: Page) -> None:
    """The menu with the route on has 13 rows in two columns; Test route is the fifth of the right one."""
    page.mouse.click(*xy(page, 4 + 8 + 112 + 30, 24 + 18 + 4 * 15 + 6))
    page.wait_for_timeout(400)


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

        # 1. the version number: a tap does nothing, a hold turns the route on
        open_menu(page)
        hold(page, 176, 6, 150)
        assert page.evaluate("() => localStorage.getItem('nines.tester')") is None, "a tap must not turn the route on"
        hold(page, 176, 6, 1300)
        assert page.evaluate("() => localStorage.getItem('nines.tester')") == "1", "holding the version turns the route on"
        page.screenshot(path=str(SHOTS / "tester-menu.png"))
        print("  version held: test route on, the menu has its row")

        # 2. jump to Medior City, behind the shut gate
        route_row(page)
        page.screenshot(path=str(SHOTS / "tester-route.png"))
        page.keyboard.press("ArrowDown")
        page.wait_for_timeout(150)
        page.keyboard.press("Enter")
        page.wait_for_function("() => JSON.parse(localStorage.getItem('nines.save')).game.player.map === 'medior-city'", timeout=8000)
        page.wait_for_timeout(800)
        page.screenshot(path=str(SHOTS / "tester-medior.png"))
        print("  Go to: Medior City jumped behind the shut gate")

        # 3. a practice run of Disk full from the route
        open_menu(page)
        route_row(page)
        # Disk full's row: its place in content/tester.yaml (places first), six rows a page
        # (src/core/tester.ts PAGE_SIZE), so a new place never breaks this test
        ids = re.findall(r"\{id: ([a-z0-9-]+),", (ROOT / "content" / "tester.yaml").read_text())
        at = ids.index("disk-full")
        for _ in range(at // 6):
            for _ in range(6):  # down to More...
                page.keyboard.press("ArrowDown")
                page.wait_for_timeout(120)
            page.keyboard.press("Enter")
            page.wait_for_timeout(400)
        for _ in range(at % 6):
            page.keyboard.press("ArrowDown")
            page.wait_for_timeout(120)
        page.keyboard.press("Enter")
        page.wait_for_selector(".nt-overlay", timeout=8000)
        assert page.locator(".nt-practice").is_visible(), "the route's run says practice"
        run(page, "rm /var/log/shop/debug.log")
        dialog = page.locator(".nt-dialog")
        dialog.wait_for(state="visible", timeout=5000)
        text = dialog.inner_text()
        assert "Reward" not in text, f"a practice run pays nothing: {text}"
        page.screenshot(path=str(SHOTS / "tester-practice.png"))
        page.keyboard.press("Enter")
        page.locator(".nt-overlay").wait_for(state="detached", timeout=5000)
        page.wait_for_timeout(400)
        print("  Practice run: Disk full won as a practice run, nothing paid")

        # 4. progress as it was
        g = (save(page) or {}).get("game", {})
        assert g.get("quests", {}) == {}, f"no quest started or finished: {g.get('quests')}"
        assert g.get("money", 0) == 0, f"no money moved: {g.get('money')}"
        assert g.get("karma", 0) == 0 and g.get("flags", {}) == {} and g.get("dotfiles", {}) == {}, g
        kept = page.evaluate("() => Object.keys(localStorage).filter(k => k.startsWith('nines.terminal.'))")
        assert kept == [], f"a route run keeps no machine: {kept}"
        assert not errors, errors
        print("  the save's progress is untouched")
        browser.close()
    httpd.shutdown()
    print("tester smoke: ok")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
