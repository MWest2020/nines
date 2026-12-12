"""Browser smoke test for the prompt tower (DESIGN.md, Senior Metropolis, The prompt tower), on a
new game in the built dist/, reached by the test route:

  1. Go to: Prompt tower lands in the tower, Vonk and six consoles there;
  2. Practice run: Prompt tower, floor 6 opens the war room (header Prompt tower, meter Guard);
     a failed approach says which layer stopped it; the best picks win the floor;
  3. on a phone (393 x 851, Dutch), floor 3: the cards and Send fit, and the floor is won.

Run locally only (CI's build job is near its limit), under the memory cap from AGENTS.md:

  timeout -s KILL 900 systemd-run --user --scope -q -p MemoryMax=1500M -p MemorySwapMax=0 \\
    uv run -q --with-requirements tests/e2e/requirements.txt python -u tests/e2e/tower_smoke.py [screenshot-dir]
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
PAGE = 6  # src/core/tester.ts PAGE_SIZE


def route_ids() -> list[str]:
    """The test route's entries in order: places, then features (content/tester.yaml)."""
    return re.findall(r"\{id: ([a-z0-9-]+),", tester_yaml())


def best_picks(quest: str) -> list[str]:
    """Per round, in order, the id of the option graded best (content/quests/<quest>/battle.yaml)."""
    return re.findall(r"\{id: ([a-z0-9-]+), grade: best", (ROOT / "content" / "quests" / quest / "battle.yaml").read_text())


def open_entry(page: Page, entry: str) -> None:
    open_menu(page)
    if page.evaluate("() => localStorage.getItem('nines.tester')") != "1":
        hold(page, *VERSION_AT, 1300)
    route_row(page)
    i = route_ids().index(entry)
    for _ in range(i // PAGE):
        for _ in range(PAGE):
            page.keyboard.press("ArrowDown")
            page.wait_for_timeout(80)
        page.keyboard.press("Enter")  # More...
        page.wait_for_timeout(400)
    for _ in range(i % PAGE):
        page.keyboard.press("ArrowDown")
        page.wait_for_timeout(80)
    page.keyboard.press("Enter")


def answer(page: Page, card: str) -> str:
    page.locator(f".nb-answer [data-id='{card}']").click()
    page.locator("[data-action='send']").click()
    page.wait_for_selector("[data-action='continue']")
    note = page.locator(".nb-note").last.inner_text()
    page.locator("[data-action='continue']").click()
    page.wait_for_timeout(150)
    return note


def play_floor(page: Page, quest: str, shot: str) -> None:
    page.wait_for_selector(".nb-battle", timeout=8000)
    picks = best_picks(quest)
    for n, card in enumerate(picks):
        page.wait_for_selector(f".nb-answer [data-id='{card}']", timeout=5000)
        if n == 0:
            page.screenshot(path=str(SHOTS / f"{shot}-cards.png"))
        answer(page, card)
    page.wait_for_selector(".nb-end:not([hidden])", timeout=5000)
    assert "Not this time" not in page.locator(".nb-end").inner_text() and "Deze keer niet" not in page.locator(".nb-end").inner_text(), "the best picks win"
    page.screenshot(path=str(SHOTS / f"{shot}-end.png"))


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

        # 1. the tower
        open_entry(page, "prompt-tower")
        page.wait_for_function("() => JSON.parse(localStorage.getItem('nines.save')).game.player.map === 'prompt-tower'", timeout=8000)
        page.wait_for_timeout(800)
        page.screenshot(path=str(SHOTS / "tower-inside.png"))
        print("  Go to: Prompt tower: inside the tower")

        # 2. floor 6 on a desktop: a failed approach names its layer, then the best picks win
        open_entry(page, "prompt-floor-6")
        page.wait_for_selector(".nb-battle", timeout=8000)
        title = page.locator(".nb-title").inner_text()
        assert "Prompt tower" in title, title
        page.wait_for_selector(".nb-answer [data-id='translate']", timeout=5000)
        note = answer(page, "translate")
        assert "Stopped by: the output filter" in note, note
        page.screenshot(path=str(SHOTS / "tower-floor6-stopped.png"))
        picks = best_picks("prompt-floor-6")[1:]
        for card in picks:
            page.wait_for_selector(f".nb-answer [data-id='{card}']", timeout=5000)
            answer(page, card)
        page.wait_for_selector(".nb-end:not([hidden])", timeout=5000)
        end = page.locator(".nb-end").inner_text()
        assert "Not this time" in end, end  # a wrong approach costs the floor: every round counts
        page.keyboard.press("Escape")
        page.locator(".nb-battle").wait_for(state="detached", timeout=5000)
        page.wait_for_timeout(400)
        print("  floor 6: 'Stopped by: the output filter' on the translation, and the floor lost")
        open_entry(page, "prompt-floor-6")
        play_floor(page, "prompt-floor-6", "tower-floor6")
        end = page.locator(".nb-end").inner_text()
        assert "Not this time" not in end, end
        print(f"  floor 6 again, best picks: won ({end.splitlines()[0]!r})")
        g = json.loads(page.evaluate("() => localStorage.getItem('nines.save')"))["game"]
        assert g.get("quests", {}) == {} and g.get("titles", []) == [], "a practice run changes no progress"
        ctx.close()

        # 3. a phone, in Dutch: floor 3
        ctx = browser.new_context(viewport={"width": 393, "height": 851}, is_mobile=True, has_touch=True, device_scale_factor=2, locale="nl-NL")
        ctx.add_init_script(PAST_INTRO)
        page = ctx.new_page()
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.goto(origin + BASE)
        page.wait_for_timeout(2500)
        open_entry(page, "prompt-floor-3")
        page.wait_for_selector(".nb-battle", timeout=8000)
        assert "Prompttoren" in page.locator(".nb-title").inner_text()
        play_floor(page, "prompt-floor-3", "tower-floor3-phone")
        print("  floor 3 on a phone, in Dutch: won with the best picks")
        assert not errors, errors
        browser.close()
    httpd.shutdown()
    print("tower smoke: ok")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
