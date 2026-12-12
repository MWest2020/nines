"""Browser smoke test for the CTF board in Kabelgoot (DESIGN.md, Kraakwijk, The CTF board), run locally
only (CI's build job is near its time limit): on a new game in the built dist/, the hidden test route
goes to the board (Go to: The CTF board), using it opens the board screen with its four columns, the
first square's machine opens, its flag is handed in, and the board then shows the square taken and
the score.

By hand, under the memory cap from AGENTS.md (after npm run build):

  timeout -s KILL 900 systemd-run --user --scope -q -p MemoryMax=1500M -p MemorySwapMax=0 \\
    uv run -q --with-requirements tests/e2e/requirements.txt python -u tests/e2e/ctf_smoke.py [screenshot-dir]
"""

from __future__ import annotations

import json
import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from playwright.sync_api import sync_playwright  # noqa: E402

from smoke import BASE, ROOT, run, serve, wait_term, PAST_INTRO  # noqa: E402
from tester_smoke import VERSION_AT, build_test_copy, hold, open_menu, pick, serve_test_copy  # noqa: E402

SHOTS = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "test-results"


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
        page.keyboard.press("Escape")
        page.wait_for_timeout(300)

        pick(page, "ctf-board")
        page.wait_for_function("() => JSON.parse(localStorage.getItem('nines.save')).game.player.map === 'hackerspace'", timeout=8000)
        page.wait_for_timeout(900)
        page.keyboard.press("Enter")  # use the board in front of you
        page.wait_for_timeout(900)
        page.screenshot(path=str(SHOTS / "ctf-board.png"))
        print("  the board is open")

        page.keyboard.press("Enter")  # the first square: Shell, 100
        page.wait_for_selector(".nt-overlay", timeout=8000)
        wait_term(page, "100")
        run(page, "find attic -name '*.flag'", "logbook.flag")
        run(page, "flag submit NINES{d33p_in_th3_att1c}")
        dialog = page.locator(".nt-dialog")
        dialog.wait_for(state="visible", timeout=5000)
        page.screenshot(path=str(SHOTS / "ctf-flag.png"))
        page.keyboard.press("Enter")
        page.locator(".nt-overlay").wait_for(state="detached", timeout=8000)
        page.wait_for_timeout(1200)
        g = json.loads(page.evaluate("() => localStorage.getItem('nines.save')"))["game"]
        assert g.get("quests", {}).get("ctf-attic") == "done", g.get("quests")
        page.keyboard.press("Enter")  # Fleur's line: the square is taken; then the board is back by itself
        page.wait_for_timeout(1200)
        page.screenshot(path=str(SHOTS / "ctf-taken.png"))
        page.keyboard.press("Escape")  # close the board
        page.wait_for_timeout(600)
        print("  square taken: Shell 100")
        assert not errors, errors
        browser.close()
    httpd.shutdown()
    print("ctf smoke: ok")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
