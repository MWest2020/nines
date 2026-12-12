"""Browser smoke test for Junior Village's building site and its quest (DESIGN.md, Where did my save
go?), through the test route in a test copy of the build (the route is test builds only). Local only
(the CI build job is near its time limit):

  1. Test route, Practice run: Where did my save go? opens site-laptop; storage shows the three saves,
     the real one goes to the USB stick, the win pays nothing and shows the commands against par.
  2. Test route, Go to: The building site lands at Truus's gate in Junior Village; talking to her
     opens her offer (screenshots only: the world's dialogue is drawn on the canvas).

By hand, under the memory cap from AGENTS.md (after npm run build):

  timeout -s KILL 900 systemd-run --user --scope -q -p MemoryMax=1500M -p MemorySwapMax=0 \\
    uv run -q --with-requirements tests/e2e/requirements.txt python -u tests/e2e/browser_save_smoke.py [screenshot-dir]
"""

from __future__ import annotations

import json
import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from playwright.sync_api import sync_playwright  # noqa: E402

from smoke import BASE, ROOT, run, PAST_INTRO  # noqa: E402
from tester_smoke import OUT, VERSION_AT, build_test_copy, hold, open_menu, pick, save, serve_test_copy  # noqa: E402

SHOTS = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "test-results"


def main() -> int:
    SHOTS.mkdir(parents=True, exist_ok=True)
    build_test_copy()
    assert json.loads((OUT / "version.json").read_text()).get("testRoute") is True, "the test copy has the route"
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
        page.keyboard.press("Escape")
        page.wait_for_timeout(300)

        # 1. Practice run: Where did my save go?
        pick(page, "browser-save")
        page.wait_for_selector(".nt-overlay", timeout=8000)
        assert "site-laptop" in page.locator(".nt-overlay").inner_text(), "Truus's laptop opened"
        run(page, "cat numbers/js/save.js", "numbers.save")
        run(page, "storage", "beta.numbers.invalid")
        page.screenshot(path=str(SHOTS / "site-storage.png"))
        run(page, "storage get numbers.save -o numbers.invalid > /media/usb/numbers-save.json")
        dialog = page.locator(".nt-dialog")
        dialog.wait_for(state="visible", timeout=5000)
        text = dialog.inner_text()
        assert "Reward" not in text, f"a practice run pays nothing: {text}"
        assert "3 commands, par 5. Under par!" in text, f"the par line: {text}"
        page.screenshot(path=str(SHOTS / "site-won.png"))
        print("  Practice run: Where did my save go? solved:", text.replace("\n", " | "))
        g = (save(page) or {}).get("game", {})
        assert g.get("quests", {}).get("browser-save") is None, "a route run starts no quest"

        page.keyboard.press("Enter")
        page.locator(".nt-overlay").wait_for(state="detached", timeout=5000)
        page.wait_for_timeout(500)

        # 2. Go to: The building site, and talk to Truus
        pick(page, "building-site")
        page.wait_for_timeout(1500)
        page.screenshot(path=str(SHOTS / "site-arrived.png"))
        page.keyboard.press("Enter")  # Truus stands to the right of the arrival spot
        page.wait_for_timeout(1500)
        page.screenshot(path=str(SHOTS / "site-truus.png"))
        for _ in range(10):
            page.keyboard.press("Enter")
            page.wait_for_timeout(400)
        page.wait_for_timeout(500)

        assert not errors, errors
        browser.close()
    httpd.shutdown()
    print("browser-save smoke: ok")
    return 0


if __name__ == "__main__":
    sys.exit(main())
