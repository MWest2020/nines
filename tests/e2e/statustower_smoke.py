"""Browser check of the status tower preview (REVIEW-betterstack.md): builds the preview with the release
flags observatory and statustower on into test-results/preview-statustower (never dist/), and the
observatory preview without statustower into test-results/preview-observatory-only. Then, in English
and in Dutch:

  1. a new game starts on Tower Ridge, in front of the tower (NINES_PREVIEW=statustower);
  2. the tower's name plate is read like any other plate;
  3. inside, Uma the keeper talks, and her info screen opens: text only, no logo, no link, and the
     attribution word for word;
  4. the stairs up and their sign; the credits, scrolled to the attribution;
  5. each quest's machine opens at its desk and answers (monitors show, a log search, the status page);
  6. no request leaves the page's origin.
The observatory-only build shows the trail east of Observatory Hill ending at a shut barrier.

Screenshots go to the directory given (REVIEW-betterstack.md uses them). By hand, under the memory cap
from AGENTS.md:

  timeout -s KILL 900 systemd-run --user --scope -q -p MemoryMax=1500M -p MemorySwapMax=0 \\
    uv run -q --with-requirements tests/e2e/requirements.txt python -u tests/e2e/statustower_smoke.py [screenshot-dir]
"""

from __future__ import annotations

import json
import os
import subprocess
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from playwright.sync_api import Page, sync_playwright  # noqa: E402

from smoke import BASE, INTRO_ROW, ROOT, Grid, Player, open_terminal, run, PAST_INTRO  # noqa: E402
from medior_smoke import read_dialogue  # noqa: E402
from observatory_smoke import dialogue_or_box_open, dialogue_through, serve_preview  # noqa: E402

SHOTS = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "test-results" / "statustower-shots"
OUT = ROOT / "test-results" / "preview-statustower"
OBS_ONLY = ROOT / "test-results" / "preview-observatory-only"
ATTRIBUTION = (
    "Better Stack is a trademark of its owner. It is used here only to describe the kind of tools this building is about. "
    "World of Nines is not affiliated with, endorsed or sponsored by Better Stack."
)
OUTSIDE: list[str] = []
ERRORS: list[str] = []


def build() -> None:
    env = {k: v for k, v in os.environ.items() if not k.startswith("NINES_")}
    obs = {**env, "NINES_RELEASE": "observatory", "NINES_PREVIEW": "observatory"}
    subprocess.run(["npx", "vite", "build", "--outDir", str(OBS_ONLY), "--emptyOutDir", "--logLevel", "warn"], cwd=ROOT, env=obs, check=True)
    subprocess.run(["node", "tools/check-dist.mjs", str(OBS_ONLY), "--release=observatory"], cwd=ROOT, check=True)
    # with mentorHints, as the deployed preview (tools/preview/deploy.sh): Uma's info screen names Claude Code
    both = {**env, "NINES_RELEASE": "observatory,statustower,mentorHints", "NINES_PREVIEW": "statustower"}
    subprocess.run(["npx", "vite", "build", "--outDir", str(OUT), "--emptyOutDir", "--logLevel", "warn"], cwd=ROOT, env=both, check=True)
    subprocess.run(["node", "tools/check-dist.mjs", str(OUT), "--release=observatory,statustower,mentorHints"], cwd=ROOT, check=True)


def watch(ctx) -> None:
    ctx.on("request", lambda r: OUTSIDE.append(r.url) if not r.url.startswith("http://127.0.0.1:") and not r.url.startswith(("data:", "blob:")) else None)
    ctx.on("page", lambda pg: pg.on("pageerror", lambda e: ERRORS.append(str(e))))


def save_map(page: Page) -> str:
    return page.evaluate("() => JSON.parse(localStorage.getItem('nines.save')).game.player.map")


def play(page: Page, origin: str, locale: str) -> None:
    page.goto(origin + BASE)
    page.wait_for_timeout(2500)
    ridge = Grid("tower-ridge")
    _, x, y = ridge.objects["preview-statustower"]
    p = Player(page, "tower-ridge", (x, y), "up")
    page.screenshot(path=str(SHOTS / f"{locale}-01-ridge.png"))
    # the plate: stand on the path below the door, one to the left, face the base
    p.go_to(ridge, (x - 1, y - 1))
    p.face("up")
    page.keyboard.press("Enter")
    page.wait_for_timeout(3500)
    assert dialogue_or_box_open(page), "the plate's sign did not open"
    page.screenshot(path=str(SHOTS / f"{locale}-02-sign.png"))
    read_dialogue(page)
    p.go_to(ridge, (x, y - 1))
    p.walk(ridge, ["up"])
    page.wait_for_function("() => JSON.parse(localStorage.getItem('nines.save')).game.player.map === 'status-tower'", timeout=8000)
    page.wait_for_timeout(600)
    page.screenshot(path=str(SHOTS / f"{locale}-03-inside.png"))
    hall = Grid("status-tower")
    _, ex, ey = hall.objects["entrance"]
    p = Player(page, "status-tower", (ex, ey), "up")
    _, ux, uy = hall.objects["npc-1"]
    p.go_to(hall, (ux - 1, uy))
    p.face("right")
    page.keyboard.press("Enter")
    page.wait_for_timeout(1800)
    page.screenshot(path=str(SHOTS / f"{locale}-04-keeper.png"))
    dialogue_through(page, 8)
    info = page.locator(".ni-info")
    info.wait_for(state="visible", timeout=5000)
    page.wait_for_timeout(400)
    page.screenshot(path=str(SHOTS / f"{locale}-05-info.png"))
    facts = page.evaluate(
        """() => ({
          title: document.querySelector('.ni-title').textContent,
          logos: document.querySelectorAll('.ni-info img').length,
          links: document.querySelectorAll('.ni-info a').length,
          attribution: document.querySelector('.ni-attribution').textContent,
        })"""
    )
    print(f"  {locale}: {facts['title']!r}, {facts['logos']} images, {facts['links']} links")
    assert facts["title"] == "Better Stack Status Tower", facts
    assert facts["logos"] == 0 and facts["links"] == 0, facts
    assert facts["attribution"] == ATTRIBUTION, facts
    page.evaluate("() => { const b = document.querySelector('.ni-body'); b.scrollTop = b.scrollHeight; }")
    page.wait_for_timeout(300)
    page.screenshot(path=str(SHOTS / f"{locale}-06-info-end.png"))
    page.keyboard.press("Escape")
    info.wait_for(state="detached", timeout=3000)
    # Uma's offer (Red light) may follow the info screen: page through it
    dialogue_through(page, 8)
    # the stairs up and the sign in front of them (Klara's copy of 16 Dec 2026), read from beside the sign
    _, sx, sy = hall.objects["stairs-up"]
    p.go_to(hall, (sx - 1, sy + 1))
    p.face("right")
    assert not dialogue_or_box_open(page), "a dialogue box is still open before the stairs' sign"
    page.keyboard.press("Enter")
    page.wait_for_timeout(3500)
    assert dialogue_or_box_open(page), "the stairs' sign did not open"
    page.screenshot(path=str(SHOTS / f"{locale}-12-stairs.png"))
    read_dialogue(page)
    page.wait_for_timeout(400)
    if locale != "en":
        return
    credits(page)
    p = Player(page, "status-tower", (sx - 1, sy + 1), "right")
    open_terminal(page, p, hall, "desk-monitors")
    run(page, "monitors", "checkout")
    page.wait_for_timeout(300)
    page.screenshot(path=str(SHOTS / "en-08-monitors.png"))
    run(page, "monitors show checkout", "502 Bad Gateway")
    page.wait_for_timeout(300)
    page.screenshot(path=str(SHOTS / "en-09-red-light.png"))
    run(page, "exit")
    page.locator(".nt-overlay").wait_for(state="detached", timeout=5000)
    page.wait_for_timeout(400)


def credits(page: Page) -> None:
    box = page.locator("canvas").bounding_box()
    scale = box["width"] / 240
    page.mouse.click(box["x"] + (240 - 2 * 14 - 2 + 7) * scale, box["y"] + 6 * scale)
    page.wait_for_timeout(400)
    page.keyboard.press("ArrowRight")
    page.wait_for_timeout(120)
    for _ in range(INTRO_ROW):  # Work as heads the right column with the intro's row; Credits is next
        page.keyboard.press("ArrowDown")
        page.wait_for_timeout(120)
    page.keyboard.press("Enter")
    page.wait_for_timeout(600)
    for _ in range(400):
        page.keyboard.press("ArrowDown")
    page.wait_for_timeout(400)
    page.screenshot(path=str(SHOTS / "en-07-credits.png"))
    page.keyboard.press("Escape")
    page.wait_for_timeout(800)


def later_quests(browser, page: Page, origin: str) -> None:
    """Needle in the logs and The honest page open after Red light: the save carries it done."""
    save = json.loads(page.evaluate("() => localStorage.getItem('nines.save')"))
    save["game"]["quests"]["st-red-light"] = "done"
    ctx = browser.new_context(viewport={"width": 960, "height": 640}, locale="en-US")
    ctx.add_init_script(PAST_INTRO)
    watch(ctx)
    ctx.add_init_script(f"try {{ if (!sessionStorage.getItem('seeded')) {{ localStorage.setItem('nines.save', {json.dumps(json.dumps(save))}); sessionStorage.setItem('seeded', '1'); }} }} catch (e) {{}}")
    fresh = ctx.new_page()
    fresh.goto(origin + BASE)
    fresh.wait_for_timeout(2500)
    hall = Grid("status-tower")
    pos = fresh.evaluate("() => JSON.parse(localStorage.getItem('nines.save')).game.player")
    assert pos.get("map") == "status-tower", pos
    p = Player(fresh, "status-tower", (pos["x"], pos["y"]), pos.get("facing", "up"))
    plays = [
        ("desk-logs", ["logs search 'level:error'", "logs search 'source:shop level:>=error'"], "5433", "en-10-needle.png"),
        ("desk-oncall", ["incident ack 4211", 'statuspage post investigating "Checkout is failing; we are on it."', "statuspage"], "Investigating", "en-11-honest-page.png"),
    ]
    for desk, lines, expect, shot in plays:
        open_terminal(fresh, p, hall, desk)
        for line in lines[:-1]:
            run(fresh, line)
        run(fresh, lines[-1], expect)
        fresh.wait_for_timeout(400)
        fresh.screenshot(path=str(SHOTS / shot))
        run(fresh, "exit")
        fresh.locator(".nt-overlay").wait_for(state="detached", timeout=5000)
        fresh.wait_for_timeout(400)
        print(f"  {desk}: {expect!r} on screen")
    ctx.close()


def barrier(browser, origin: str) -> None:
    """The observatory-only build: the trail east of Observatory Hill ends at a shut barrier, no name."""
    ctx = browser.new_context(viewport={"width": 960, "height": 640}, locale="en-US")
    ctx.add_init_script(PAST_INTRO)
    watch(ctx)
    page = ctx.new_page()
    page.goto(origin + BASE)
    page.wait_for_timeout(2500)
    hill = Grid("observatory-hill")
    _, x, y = hill.objects["preview-observatory"]
    p = Player(page, "observatory-hill", (x, y), "up")
    p.go_to(hill, (hill.w - 2, 8))
    p.walk(hill, ["right"])
    p.face("right")
    page.wait_for_timeout(400)
    assert save_map(page) in ("", "observatory-hill")
    assert "better stack" not in page.content().lower()
    page.screenshot(path=str(SHOTS / "off-00-barrier.png"))
    ctx.close()
    print("  statustower off: the trail east ends at the barrier")


def main() -> None:
    SHOTS.mkdir(parents=True, exist_ok=True)
    build()
    httpd, origin = serve_preview(OUT)
    try:
        with sync_playwright() as pw:
            browser = pw.chromium.launch()
            for locale in ["en", "nl"]:
                ctx = browser.new_context(viewport={"width": 960, "height": 640}, locale="en-US" if locale == "en" else "nl-NL")
                ctx.add_init_script(PAST_INTRO)
                watch(ctx)
                page = ctx.new_page()
                play(page, origin, locale)
                if locale == "en":
                    later_quests(browser, page, origin)
                ctx.close()
            off, off_origin = serve_preview(OBS_ONLY)
            try:
                barrier(browser, off_origin)
            finally:
                off.shutdown()
            browser.close()
    finally:
        httpd.shutdown()
    assert not ERRORS, ERRORS
    assert not OUTSIDE, f"requests outside the origin: {OUTSIDE}"
    print(f"status tower preview: ok, screenshots in {SHOTS}")


if __name__ == "__main__":
    main()
