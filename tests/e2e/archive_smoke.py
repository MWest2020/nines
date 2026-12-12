"""Browser smoke test for the library's archive (DESIGN.md, Badges, certificates and the library: the
archive and the first commit), through the test route on a new game in a test copy built with
NINES_TEST_ROUTE=on (test-results/dist-tester, never dist/). Local only (the CI build job is near its
time limit):

  1. Test route, Go to: The library: Hidde stands by the Git shelf, next to the archive terminal
     under the framed 1991 post (a screenshot; the plaque's words are checked in the unit tests).
  2. Test route, Practice run: The first commit opens archive-01; git log --reverse starts at git's
     first commit, the newest hash on the card is not it, the first commit's hash wins, and a
     practice run pays nothing.

By hand, under the memory cap from AGENTS.md (it builds the test copy itself):

  timeout -s KILL 900 systemd-run --user --scope -q -p MemoryMax=1500M -p MemorySwapMax=0 \\
    uv run -q --with-requirements tests/e2e/requirements.txt python -u tests/e2e/archive_smoke.py [screenshot-dir]
"""

from __future__ import annotations

import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from playwright.sync_api import sync_playwright  # noqa: E402

from smoke import BASE, run, PAST_INTRO  # noqa: E402
from tester_smoke import VERSION_AT, build_test_copy, hold, open_menu, pick, serve_test_copy  # noqa: E402

SHOTS = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).resolve().parents[2] / "test-results"


def main() -> int:
    SHOTS.mkdir(parents=True, exist_ok=True)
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
        page.keyboard.press("Escape")
        page.wait_for_timeout(300)

        # 1. Go to: The library
        pick(page, "library")
        page.wait_for_timeout(1500)
        page.screenshot(path=str(SHOTS / "archive-library.png"))

        # 2. Practice run: The first commit
        pick(page, "first-commit")
        page.wait_for_selector(".nt-overlay", timeout=8000)
        assert "archive-01" in page.locator(".nt-overlay").inner_text(), "the archive terminal opened"
        run(page, "cat README.txt", "Exhibit 7")
        run(page, "cd git")
        run(page, "git log --reverse --oneline", "information manager from hell")
        page.screenshot(path=str(SHOTS / "archive-log-reverse.png"))
        run(page, "git show e83c516", "Date:   Thu Apr 7 15:13:13 2005 -0700")
        page.screenshot(path=str(SHOTS / "archive-show.png"))
        run(page, "echo 9426167 >> ~/card.txt")
        assert page.locator(".nt-dialog").count() == 0 or not page.locator(".nt-dialog").is_visible(), "the newest hash does not win"
        run(page, "echo e83c516 >> ~/card.txt")
        dialog = page.locator(".nt-dialog")
        dialog.wait_for(state="visible", timeout=5000)
        text = dialog.inner_text()
        assert "Reward" not in text, f"a practice run pays nothing: {text}"
        page.screenshot(path=str(SHOTS / "archive-won.png"))
        print("  Practice run: The first commit won:", text.replace("\n", " | "))
        page.keyboard.press("Enter")
        page.locator(".nt-overlay").wait_for(state="detached", timeout=5000)

        assert not errors, errors
        browser.close()
    httpd.shutdown()
    print("archive smoke: ok")
    return 0


if __name__ == "__main__":
    sys.exit(main())
