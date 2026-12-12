"""Browser smoke test for the arcade's typed cabinets, One-liner and Reverse (src/core/oneliner.ts,
src/game/ui/PuzzleOverlay.ts), on a new game in the built dist/, reached by the test route:

  1. desktop: Play: One-liner opens the overlay; an echo of nothing fails and says so; every
     puzzle of the run is passed with its answer from content/arcade.yaml (other ways shown); the
     final score is the save's best for one-liner;
  2. phone (393 x 851, touch): Play: Reverse; the input line and the Run button are on screen and
     at least 48 px high; with a soft keyboard that shrinks the visual viewport the input stays in
     view; a typed answer passes.

Run locally only (CI's build job is near its limit), under the memory cap from AGENTS.md:

  timeout -s KILL 900 systemd-run --user --scope -q -p MemoryMax=1500M -p MemorySwapMax=0 \\
    uv run -q --with-requirements tests/e2e/requirements.txt python -u tests/e2e/arcade_typed_smoke.py [screenshot-dir]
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


def answers() -> dict[str, str]:
    """Puzzle id -> answer, read from content/arcade.yaml (one answer line per puzzle)."""
    out: dict[str, str] = {}
    pid = None
    for line in (ROOT / "content" / "arcade.yaml").read_text().splitlines():
        m = re.match(r"\s+- id: ([a-z0-9-]+)$", line)
        if m:
            pid = m.group(1)
        m = re.match(r'\s+answer: "(.*)"$', line)
        if m and pid:
            out[pid] = json.loads(f'"{m.group(1)}"')
            pid = None
    return out


def open_feature(page: Page, entry: str) -> None:
    """Test route, then the entry with this id (content/tester.yaml order, six rows a page)."""
    open_menu(page)
    if page.evaluate("() => localStorage.getItem('nines.tester')") != "1":
        hold(page, *VERSION_AT, 1300)
    route_row(page)
    at = re.findall(r"\{id: ([a-z0-9-]+),", tester_yaml()).index(entry)
    for _ in range(at // 6):
        for _ in range(6):  # down to More...
            page.keyboard.press("ArrowDown")
            page.wait_for_timeout(100)
        page.keyboard.press("Enter")
        page.wait_for_timeout(400)
    for _ in range(at % 6):
        page.keyboard.press("ArrowDown")
        page.wait_for_timeout(100)
    page.keyboard.press("Enter")
    page.wait_for_selector(".np-overlay", timeout=8000)


def type_line(page: Page, line: str) -> None:
    page.locator(".np-input").fill(line)
    page.locator(".np-run").click()
    page.wait_for_timeout(250)


def main() -> int:
    if not (ROOT / "dist" / "index.html").exists():
        print("dist/ is missing: run npm run build first", file=sys.stderr)
        return 2
    SHOTS.mkdir(parents=True, exist_ok=True)
    known = answers()
    # the route is in test builds only (#68): a test copy built with NINES_TEST_ROUTE=on
    build_test_copy()
    httpd, origin = serve_test_copy()
    errors: list[str] = []
    with sync_playwright() as pw:
        exe = os.environ.get("CHROME")
        browser = pw.chromium.launch(**({"executable_path": exe} if exe else {}), args=["--disable-gpu"])

        # 1. desktop: a whole run of One-liner
        ctx = browser.new_context(viewport={"width": 1280, "height": 800}, locale="en-US")
        ctx.add_init_script(PAST_INTRO)
        page = ctx.new_page()
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.goto(origin + BASE)
        page.wait_for_timeout(2500)
        open_feature(page, "one-liner")
        assert page.locator(".np-overlay").get_attribute("data-game") == "one-liner"
        page.locator(".np-primary").click()
        overlay = page.locator(".np-overlay")
        type_line(page, "echo nope")
        assert page.locator(".np-bad").is_visible(), "a wrong line says so"
        page.screenshot(path=str(SHOTS / "oneliner-miss.png"))
        for n in range(6):
            pid = overlay.get_attribute("data-puzzle")
            type_line(page, known[pid])
            assert page.locator(".np-good").is_visible(), f"{pid}: the answer passes"
            assert page.locator(".np-others").count() == 1, f"{pid}: other ways shown"
            if n == 0:
                page.screenshot(path=str(SHOTS / "oneliner-pass.png"))
            page.locator(".np-primary").click()
            page.wait_for_timeout(200)
        final = page.locator(".np-final").inner_text()
        score = int(re.search(r"\d+", final).group(0))
        page.screenshot(path=str(SHOTS / "oneliner-done.png"))
        best = page.evaluate("() => JSON.parse(localStorage.getItem('nines.save')).game.arcade['one-liner']")
        assert best == score and score >= 6 * 100, (best, score)
        page.locator(".np-close").click()
        overlay.wait_for(state="detached", timeout=4000)
        print(f"  One-liner: a miss, six passes, best score {best} saved")
        ctx.close()

        # 2. phone: Reverse, typed with a soft keyboard on screen
        ctx = browser.new_context(viewport={"width": 393, "height": 851}, is_mobile=True, has_touch=True, device_scale_factor=2, locale="nl-NL")
        ctx.add_init_script(PAST_INTRO)
        page = ctx.new_page()
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.goto(origin + BASE)
        page.wait_for_timeout(2500)
        open_feature(page, "reverse")
        assert page.locator(".np-overlay").get_attribute("data-game") == "reverse"
        page.locator(".np-primary").click()
        page.wait_for_timeout(200)
        for sel in (".np-input", ".np-run"):
            box = page.locator(sel).bounding_box()
            assert box and box["height"] >= 47.5 and box["y"] + box["height"] <= 851, (sel, box)
        page.screenshot(path=str(SHOTS / "reverse-phone.png"))
        # a keyboard that only shrinks the visual viewport (the overlay follows it)
        page.locator(".np-input").focus()
        page.set_viewport_size({"width": 393, "height": 480})
        page.wait_for_timeout(300)
        box = page.locator(".np-input").bounding_box()
        assert box and box["y"] + box["height"] <= 480, box
        pid = page.locator(".np-overlay").get_attribute("data-puzzle")
        type_line(page, known[pid])
        assert page.locator(".np-good").is_visible(), f"{pid}: the answer passes on a phone"
        page.screenshot(path=str(SHOTS / "reverse-phone-pass.png"))
        print(f"  Reverse on a phone: input 48 px, in view above the keyboard, {pid} passed")
        assert not errors, errors
        browser.close()
    httpd.shutdown()
    print("arcade typed smoke: ok")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
