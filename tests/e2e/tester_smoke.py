"""Browser smoke test for the hidden test route (src/core/tester.ts, docs/how-to/test-route.md). The
route is in test builds only (issue #68, the supporter gate is on): first the built dist/ (what
deploys and what the app carries) is checked to have none of it, then a test copy is built with
NINES_TEST_ROUTE=on into test-results/dist-tester (never dist/) and played on a new game:

  0. dist/: holding the version number does nothing, also with nines.tester already set to 1;
  1. a tap on the menu's version number does nothing; holding it for a second turns the route on
     (localStorage nines.tester = 1) and the menu gains a Test route row;
  2. Test route, Go to: Medior City jumps there although the gate into Medior City is still shut;
  3. Test route, Practice run: Disk full opens that terminal as a practice run; finishing it pays
     nothing and starts no quest;
  4. the save's progress is as it was: no quest, no money.

By hand, under the memory cap from AGENTS.md (after npm run build; it builds the test copy itself):

  timeout -s KILL 900 systemd-run --user --scope -q -p MemoryMax=1500M -p MemorySwapMax=0 \\
    uv run -q --with-requirements tests/e2e/requirements.txt python -u tests/e2e/tester_smoke.py [screenshot-dir]
"""

from __future__ import annotations

import functools
import http.server
import json
import os
import re
import subprocess
import sys
import threading
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from playwright.sync_api import Page, sync_playwright  # noqa: E402

from smoke import BASE, MENU_ROWS, ROOT, run, serve, tester_yaml, Handler, PAST_INTRO, menu_panel_box, menu_row_xy, version_xy  # noqa: E402

SHOTS = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "test-results"
OUT = ROOT / "test-results" / "dist-tester"
# the version number on the menu's title row, in canvas pixels (240 wide), with the route off (smoke.py menu_box
# has the layout: the grouped menu's first page, or the flat list in two columns)
VERSION_AT = version_xy()
# with the route on, the menu has one row more (Test route: the first page's last, or before Close)
VERSION_AT_ROUTE = version_xy(MENU_ROWS + 1)


def build_test_copy() -> None:
    env = {k: v for k, v in os.environ.items() if not k.startswith("NINES_")}
    env["NINES_TEST_ROUTE"] = "on"
    subprocess.run(["npx", "vite", "build", "--outDir", str(OUT), "--emptyOutDir", "--logLevel", "warn"], cwd=ROOT, env=env, check=True)


def serve_test_copy() -> tuple[http.server.ThreadingHTTPServer, str]:
    httpd = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Handler, directory=str(OUT)))
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    return httpd, f"http://127.0.0.1:{httpd.server_address[1]}"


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


def menu_panel(page: Page) -> bytes:
    """The open menu's panel (opaque, so the world behind it never shows), as PNG bytes."""
    bx0, by0, bx1, by1 = menu_panel_box()  # inside the panel only: the world beside a narrow menu moves
    x0, y0 = xy(page, bx0, by0)
    x1, y1 = xy(page, bx1, by1)
    return page.screenshot(clip={"x": x0, "y": y0, "width": x1 - x0, "height": y1 - y0})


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
    """The menu with the route on: one row more than MENU_ROWS; Test route is the first page's last row, or the
    flat list's row before Close (smoke.py menu_row_xy)."""
    page.mouse.click(*xy(page, *menu_row_xy("tester", tester=True)))
    page.wait_for_timeout(400)


def main() -> int:
    if not (ROOT / "dist" / "index.html").exists():
        print("dist/ is missing: run npm run build first", file=sys.stderr)
        return 2
    SHOTS.mkdir(parents=True, exist_ok=True)
    assert "testRoute" not in json.loads((ROOT / "dist" / "version.json").read_text()), "dist/ was built with the test route"
    build_test_copy()
    assert json.loads((OUT / "version.json").read_text()).get("testRoute") is True, "the test copy has the route"
    errors: list[str] = []
    with sync_playwright() as pw:
        exe = os.environ.get("CHROME")
        browser = pw.chromium.launch(**({"executable_path": exe} if exe else {}), args=["--disable-gpu"])

        # 0. the built dist/ has no route: the hold does nothing, and a stored switch is ignored
        httpd, origin = serve()
        ctx = browser.new_context(viewport={"width": 1280, "height": 800}, locale="en-US")
        ctx.add_init_script(PAST_INTRO)
        page = ctx.new_page()
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.goto(origin + BASE)
        page.wait_for_timeout(2500)
        open_menu(page)
        plain = menu_panel(page)
        hold(page, *VERSION_AT, 1300)
        assert page.evaluate("() => localStorage.getItem('nines.tester')") is None, "dist/ has no test route: the hold must do nothing"
        page.screenshot(path=str(SHOTS / "tester-dist-menu.png"))
        page.keyboard.press("Escape")
        page.evaluate("() => localStorage.setItem('nines.tester', '1')")
        page.reload()
        page.wait_for_timeout(2500)
        open_menu(page)
        # the stored switch is ignored: the menu is the same, pixel for pixel (no Test route row, the
        # version number not lilac)
        assert menu_panel(page) == plain, "dist/ with nines.tester = 1 must show the same menu, without a Test route row"
        hold(page, *VERSION_AT, 1300)
        assert page.evaluate("() => localStorage.getItem('nines.tester')") == "1", "the hold must not touch a stored switch in dist/"
        page.screenshot(path=str(SHOTS / "tester-dist-menu-stored.png"))
        ctx.close()
        httpd.shutdown()
        print("  dist/: no test route, also with nines.tester = 1")

        httpd, origin = serve_test_copy()
        ctx = browser.new_context(viewport={"width": 1280, "height": 800}, locale="en-US")
        ctx.add_init_script(PAST_INTRO)
        page = ctx.new_page()
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.goto(origin + BASE)
        page.wait_for_timeout(2500)

        # 1. the version number: a tap does nothing, a hold turns the route on
        open_menu(page)
        hold(page, *VERSION_AT, 150)
        assert page.evaluate("() => localStorage.getItem('nines.tester')") is None, "a tap must not turn the route on"
        hold(page, *VERSION_AT, 1300)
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
        ids = re.findall(r"\{id: ([a-z0-9-]+),", tester_yaml())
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
