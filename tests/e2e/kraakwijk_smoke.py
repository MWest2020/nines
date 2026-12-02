"""Browser smoke test for Kraakwijk and the Lighthouse (DESIGN.md, Kraakwijk), run locally only (CI's
build job is near its time limit): on a new game in the built dist/, the hidden test route jumps to
Kraakwijk (Go to: Kraakwijk), and opens the Lighthouse as a practice run (Practice run: The
Lighthouse), where the first floor is climbed with ssh and the prompt changes to the next machine.

By hand, under the memory cap from AGENTS.md (after npm run build):

  timeout -s KILL 900 systemd-run --user --scope -q -p MemoryMax=1500M -p MemorySwapMax=0 \\
    uv run -q --with-requirements tests/e2e/requirements.txt python -u tests/e2e/kraakwijk_smoke.py [screenshot-dir]
"""

from __future__ import annotations

import json
import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from playwright.sync_api import sync_playwright  # noqa: E402

from smoke import BASE, ROOT, run, serve, wait_term  # noqa: E402
from tester_smoke import hold, open_menu, route_row  # noqa: E402

SHOTS = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "test-results"


def entries() -> list[str]:
    """The route's rows in file order: every place, then every feature (content/tester.yaml)."""
    text = (ROOT / "content" / "tester.yaml").read_text(encoding="utf-8")
    return [line.split("id: ", 1)[1].split(",", 1)[0] for line in text.splitlines() if line.strip().startswith("- {id:")]


def pick(page, entry: str) -> None:
    """Open the route and pick a row by its id, turning pages of six as the menu does."""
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
        page = browser.new_context(viewport={"width": 1280, "height": 800}, locale="en-US").new_page()
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.goto(origin + BASE)
        page.wait_for_timeout(2500)
        open_menu(page)
        hold(page, 176, 6, 1300)
        page.keyboard.press("Escape")
        page.wait_for_timeout(300)

        pick(page, "kraakwijk")
        page.wait_for_function("() => JSON.parse(localStorage.getItem('nines.save')).game.player.map === 'kraakwijk'", timeout=8000)
        page.wait_for_timeout(900)
        page.screenshot(path=str(SHOTS / "kraakwijk.png"))
        print("  Go to: Kraakwijk")

        pick(page, "lighthouse")
        page.wait_for_timeout(1500)
        page.screenshot(path=str(SHOTS / "lighthouse-open.png"))
        page.wait_for_selector(".nt-overlay", timeout=8000)
        wait_term(page, "Lighthouse.")
        run(page, "cat .bash_history", "chpasswd")
        run(page, "ssh stoker@floor1")
        # the question is the input line's prompt, and the password is never echoed
        page.wait_for_function("() => document.querySelector('.nt-prompt').innerText.includes('password')", timeout=5000)
        run(page, "kelp-anchor-31", "boiler")
        assert "stoker@floor1" in page.locator(".nt-prompt").inner_text(), page.locator(".nt-prompt").inner_text()
        page.screenshot(path=str(SHOTS / "lighthouse.png"))
        print("  Practice run: The Lighthouse, floor 1 reached with ssh")
        g = json.loads(page.evaluate("() => localStorage.getItem('nines.save')"))["game"]
        assert g.get("quests", {}) == {}, g.get("quests")
        assert not errors, errors
        browser.close()
    httpd.shutdown()
    print("kraakwijk smoke: ok")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
