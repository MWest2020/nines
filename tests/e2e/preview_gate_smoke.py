"""Browser check of a preview put online with a password on the barrier (docs/how-to/preview.md):
builds the observatory preview with NINES_PREVIEW_PASSWORD into test-results/preview-gate (never
dist/), then on a new game:

  1. the game starts in Junior Village, just below the barrier on the trail north, facing it;
  2. walking into the barrier opens its password screen; a wrong word says "not yet", again and again,
     and the barrier stays shut;
  3. the right word in lower case lifts it; the trail leads up to Observatory Hill;
  4. after a reload on this device the barrier is still up; in Dutch a wrong word says "Nog even geduld";
  5. no request leaves the page's origin.

Screenshots go to the directory given. By hand, under the memory cap from AGENTS.md:

  timeout -s KILL 900 systemd-run --user --scope -q -p MemoryMax=1500M -p MemorySwapMax=0 \\
    uv run -q --with-requirements tests/e2e/requirements.txt python -u tests/e2e/preview_gate_smoke.py [screenshot-dir]
"""

from __future__ import annotations

import os
import subprocess
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from playwright.sync_api import Page, sync_playwright  # noqa: E402

from smoke import BASE, ROOT, Grid, Player  # noqa: E402
from observatory_smoke import serve_preview  # noqa: E402

SHOTS = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "test-results" / "preview-gate-shots"
OUT = ROOT / "test-results" / "preview-gate"
WORD = "Sesame42"  # a throwaway word: the real one is never in git
OUTSIDE: list[str] = []


def build() -> None:
    env = {k: v for k, v in os.environ.items() if not k.startswith("NINES_")}
    env.update({"NINES_RELEASE": "observatory", "NINES_PREVIEW": "observatory", "NINES_PREVIEW_PASSWORD": WORD})
    subprocess.run(["npx", "vite", "build", "--outDir", str(OUT), "--emptyOutDir", "--logLevel", "warn"], cwd=ROOT, env=env, check=True)
    subprocess.run(["node", "tools/check-dist.mjs", str(OUT), "--release=observatory", "--preview-gate"], cwd=ROOT, check=True)


def type_word(page: Page, word: str) -> str:
    box = page.locator(".nines-pvg .pvg-word")
    box.fill(word)
    box.press("Enter")
    page.wait_for_timeout(300)
    return page.locator(".nines-pvg .pvg-msg").inner_text()


def save_map(page: Page) -> str:
    return page.evaluate("() => (JSON.parse(localStorage.getItem('nines.save') || '{}').game || {}).player?.map ?? ''")


def main() -> None:
    SHOTS.mkdir(parents=True, exist_ok=True)
    build()
    httpd, origin = serve_preview(OUT)
    village = Grid("junior-village")
    _, gx, gy = village.objects["preview-gate"]
    try:
        with sync_playwright() as pw:
            browser = pw.chromium.launch()
            ctx = browser.new_context(viewport={"width": 960, "height": 640}, locale="en-US")
            ctx.on("request", lambda r: OUTSIDE.append(r.url) if not r.url.startswith(origin) and not r.url.startswith(("data:", "blob:")) else None)
            page = ctx.new_page()
            errors: list[str] = []
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.goto(origin + BASE)
            page.wait_for_timeout(2500)
            page.screenshot(path=str(SHOTS / "gate-01-start.png"))
            p = Player(page, "junior-village", (gx, gy), "up")
            # into the barrier: one step to the trail's end, then the barrier itself
            p.walk(village, ["up"])
            p.tap("up", 150)
            page.locator(".nines-pvg").wait_for(state="visible", timeout=5000)
            page.screenshot(path=str(SHOTS / "gate-02-asks.png"))
            for wrong in ["grafana", "fai th", "faithful"]:
                said = type_word(page, wrong)
                assert "Not yet" in said and "Nog even geduld" in said, said
            page.screenshot(path=str(SHOTS / "gate-03-wrong.png"))
            # the screen closes; the barrier is still there
            page.keyboard.press("Escape")
            page.locator(".nines-pvg").wait_for(state="detached", timeout=3000)
            page.wait_for_timeout(400)
            p.tap("up", 150)
            page.wait_for_timeout(500)
            assert page.locator(".nines-pvg").count() == 1, "the barrier did not ask again"
            said = type_word(page, WORD.lower())
            assert "barrier lifts" in said, said
            page.screenshot(path=str(SHOTS / "gate-04-right.png"))
            page.locator(".nines-pvg").wait_for(state="detached", timeout=4000)
            p.walk(village, ["up"])
            page.wait_for_function("() => JSON.parse(localStorage.getItem('nines.save')).game.player.map === 'observatory-hill'", timeout=8000)
            page.wait_for_timeout(600)
            page.screenshot(path=str(SHOTS / "gate-05-hill.png"))
            print("  the right word lifted the barrier: on Observatory Hill")
            # back down, reload: the barrier stays up on this device
            hill = Grid("observatory-hill")
            _, hx, hy = hill.objects["village-trail"]
            p = Player(page, "observatory-hill", (hx, hy), "up")
            p.go_to(hill, (9, 9))
            page.wait_for_function("() => JSON.parse(localStorage.getItem('nines.save')).game.player.map === 'junior-village'", timeout=8000)
            page.reload()
            page.wait_for_timeout(2500)
            pos = page.evaluate("() => JSON.parse(localStorage.getItem('nines.save')).game.player")
            p = Player(page, "junior-village", (pos["x"], pos["y"]), pos.get("facing", "down"))
            p.go_to(village, (11, 2))
            p.walk(village, ["up"])
            page.wait_for_function("() => JSON.parse(localStorage.getItem('nines.save')).game.player.map === 'observatory-hill'", timeout=8000)
            assert page.locator(".nines-pvg").count() == 0
            print("  after a reload the barrier stays up")
            ctx.close()
            # Dutch, a fresh device
            ctx = browser.new_context(viewport={"width": 960, "height": 640}, locale="nl-NL")
            page = ctx.new_page()
            page.goto(origin + BASE)
            page.wait_for_timeout(2500)
            p = Player(page, "junior-village", (gx, gy), "up")
            p.walk(village, ["up"])
            p.tap("up", 150)
            page.locator(".nines-pvg").wait_for(state="visible", timeout=5000)
            said = type_word(page, "klara")
            assert said == "Nog even geduld.", said
            page.screenshot(path=str(SHOTS / "gate-06-nl-wrong.png"))
            assert save_map(page) in ("", "junior-village")
            ctx.close()
            browser.close()
            assert not errors, errors
    finally:
        httpd.shutdown()
    assert not OUTSIDE, f"requests outside the origin: {OUTSIDE}"
    print("preview gate smoke passed")


if __name__ == "__main__":
    main()
