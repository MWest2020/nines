"""Browser check of the observatory preview (the observatory plan in docs/plans, section 4): builds
the preview with the release flag on into test-results/preview-observatory (never dist/), then on a
new game, in English and in Dutch:

  1. the game starts on Observatory Hill, in front of the dome (NINES_PREVIEW);
  2. the dome's name plate is read like any other plate (screenshot: the dialogue box shows its sign);
  3. inside, Stella the keeper talks, and her info screen opens: the game's name first, the logo
     no taller than it, the title, the paragraphs, one link to https://grafana.com/ and the
     attribution word for word;
  4. the credits, scrolled to the attribution (screenshot);
  5. each quest's machine opens at its desk and answers (the dashboard panel, a PromQL query, a
     LogQL query, promtool check rules), and the night call's battle opens on the page;
  6. no request leaves the page's origin, and the link opens nothing by itself.
A flag-off build (test-results/dist-off) shows the trail ending at the shut barrier.

Screenshots go to the directory given (REVIEW.md uses them). By hand, under the memory cap from
AGENTS.md:

  timeout -s KILL 900 systemd-run --user --scope -q -p MemoryMax=1500M -p MemorySwapMax=0 \\
    uv run -q --with-requirements tests/e2e/requirements.txt python -u tests/e2e/observatory_smoke.py [screenshot-dir]
"""

from __future__ import annotations

import functools
import http.server
import os
import subprocess
import sys
import threading
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from playwright.sync_api import Page, sync_playwright  # noqa: E402

from smoke import BASE, INTRO_ROW, ROOT, Grid, Handler, Player, open_terminal, run, PAST_INTRO  # noqa: E402
from medior_smoke import inked, read_dialogue  # noqa: E402


def dialogue_or_box_open(page: Page) -> bool:
    """The dialogue box: an ink panel along the bottom of the view (as medior_smoke.py reads it)."""
    return inked(page, [(8, 152), (232, 152), (232, 118)])


SHOTS = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "test-results" / "observatory-shots"
OUT = ROOT / "test-results" / "preview-observatory"
OFF = ROOT / "test-results" / "dist-off"
ATTRIBUTION = (
    "The Grafana Labs Marks are trademarks of Grafana Labs, and are used with Grafana Labs' permission. "
    "We are not affiliated with, endorsed or sponsored by Grafana Labs or its affiliates."
)


def build_preview() -> None:
    env = {k: v for k, v in os.environ.items() if not k.startswith("NINES_")}
    # the flag-off build as it would ship (into test-results/, never dist/)
    subprocess.run(["npx", "vite", "build", "--outDir", str(OFF), "--emptyOutDir", "--logLevel", "warn"], cwd=ROOT, env=env, check=True)
    env["NINES_RELEASE"] = "observatory"
    env["NINES_PREVIEW"] = "observatory"
    subprocess.run(["npx", "vite", "build", "--outDir", str(OUT), "--emptyOutDir", "--logLevel", "warn"], cwd=ROOT, env=env, check=True)


def serve_preview(directory: Path = OUT) -> tuple[http.server.ThreadingHTTPServer, str]:
    httpd = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Handler, directory=str(directory)))
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    return httpd, f"http://127.0.0.1:{httpd.server_address[1]}"


def close_dialogue(page: Page) -> None:
    """Close a one-page dialogue box whose text has finished typing: one Enter turns the page away."""
    page.keyboard.press("Enter")
    page.wait_for_timeout(500)


def dialogue_through(page: Page, presses: int = 6) -> None:
    """Page through a dialogue with Enter until it is gone (or an overlay takes over)."""
    for _ in range(presses):
        if page.locator(".ni-info").count() > 0:
            return
        page.keyboard.press("Enter")
        page.wait_for_timeout(450)


def play(page: Page, origin: str, locale: str) -> None:
    # a new game speaks the browser's language (en-US or nl-NL, set on the context)
    page.goto(origin + BASE)
    page.wait_for_timeout(2500)
    hill = Grid("observatory-hill")
    _, x, y = hill.objects["preview-observatory"]
    p = Player(page, "observatory-hill", (x, y), "up")
    page.screenshot(path=str(SHOTS / f"{locale}-01-hill.png"))
    # read the plate: stand below the drum, face it
    p.go_to(hill, (9, 7))
    p.face("up")
    page.keyboard.press("Enter")
    page.wait_for_timeout(3500)  # the first page types itself out
    assert dialogue_or_box_open(page), "the plate's sign did not open"
    page.screenshot(path=str(SHOTS / f"{locale}-02-sign.png"))
    read_dialogue(page)
    # in through the door
    p.go_to(hill, (10, 7))
    p.walk(hill, ["up"])
    page.wait_for_function("() => JSON.parse(localStorage.getItem('nines.save')).game.player.map === 'observatory'", timeout=8000)
    page.wait_for_timeout(600)
    page.screenshot(path=str(SHOTS / f"{locale}-03-inside.png"))
    hall = Grid("observatory")
    _, ex, ey = hall.objects["entrance"]
    p = Player(page, "observatory", (ex, ey), "up")
    # Stella stands at npc-1: talk to her from the tile to her right
    _, sx, sy = hall.objects["npc-1"]
    p.go_to(hall, (sx + 1, sy))
    p.face("left")
    page.keyboard.press("Enter")
    page.wait_for_timeout(1800)
    page.screenshot(path=str(SHOTS / f"{locale}-04-keeper.png"))
    dialogue_through(page, 8)
    info = page.locator(".ni-info")
    info.wait_for(state="visible", timeout=5000)
    page.wait_for_timeout(400)
    page.screenshot(path=str(SHOTS / f"{locale}-05-info.png"))
    # what the screen holds, and the sizes that keep the game's own name the most prominent
    facts = page.evaluate(
        """() => {
          const r = (s) => document.querySelector(s).getBoundingClientRect();
          const links = [...document.querySelectorAll('.ni-links a')].map((a) => ({ href: a.href, target: a.target, rel: a.rel }));
          return {
            game: document.querySelector('.ni-game').textContent, gameH: r('.ni-game').height, gameTop: r('.ni-game').top,
            logoH: r('.ni-logo').height, logoTop: r('.ni-logo').top, logoLoaded: document.querySelector('.ni-logo').complete && document.querySelector('.ni-logo').naturalWidth > 0,
            title: document.querySelector('.ni-title').textContent, links,
            attribution: document.querySelector('.ni-attribution').textContent,
          };
        }"""
    )
    print(f"  {locale}: {facts['title']!r}, logo {facts['logoH']:.0f}px under a {facts['gameH']:.0f}px name, links {facts['links']}")
    assert facts["game"] == "Nines", facts
    assert facts["logoLoaded"], "the logo did not load"
    assert facts["logoTop"] > facts["gameTop"] and facts["logoH"] <= facts["gameH"], facts
    assert facts["title"] == "Grafana® Observatory", facts
    assert [l["href"] for l in facts["links"]] == ["https://grafana.com/"], facts
    assert all(l["target"] == "_blank" and "noopener" in l["rel"] and "noreferrer" in l["rel"] for l in facts["links"]), facts
    assert facts["attribution"] == ATTRIBUTION, facts
    card = page.evaluate("() => [...document.querySelectorAll('.ni-card a')].map((a) => a.href)")
    assert card == ["https://grafana.com/story-of-grafana/"], card
    page.evaluate("() => { const b = document.querySelector('.ni-body'); b.scrollTop = b.scrollHeight; }")
    page.wait_for_timeout(300)
    page.screenshot(path=str(SHOTS / f"{locale}-06-info-end.png"))
    page.keyboard.press("Escape")
    info.wait_for(state="detached", timeout=3000)
    if locale != "en":
        return
    credits(page)
    p = Player(page, "observatory", (sx + 1, sy), "left")
    quests(page, p, hall)


def credits(page: Page) -> None:
    """The menu's Credits (top right of the HUD, then the right column's first row), scrolled to the end."""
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
    # the menu closed when the credits opened (HudScene fromMenu): one Escape is back in the world
    page.keyboard.press("Escape")
    page.wait_for_timeout(800)


def quests(page: Page, p: Player, hall: Grid) -> None:
    """Each quest's machine at its desk: a first command that shows what the quest is about."""
    plays = [
        ("desk-dashboard", "dashboard panel latency", "payments-db", "en-08-first-light.png"),
        ("desk-queries", "promtool query instant localhost:9090 'sum by (instance) (rate(http_requests_total{code=~\"5..\"}[5m]))'", "api-3:8080", "en-09-reading-stars.png"),
        ("desk-logs", "logcli query '{app=\"checkout\"} |= \"error\"'", "no such host", "en-10-logs-dark.png"),
        ("desk-alerts", "cat ~/last-week.txt", "Sleep through the second", "en-11-night-watch.png"),
    ]
    for desk, line, expect, shot in plays:
        try:
            open_terminal(page, p, hall, desk)
        except Exception:
            page.screenshot(path=str(SHOTS / f"debug-{desk}.png"))
            raise
        run(page, line, expect)
        page.wait_for_timeout(400)
        page.screenshot(path=str(SHOTS / shot))
        run(page, "exit")
        page.locator(".nt-overlay").wait_for(state="detached", timeout=5000)
        page.wait_for_timeout(400)
        print(f"  {desk}: {expect!r} on screen")


def night_call(browser, page: Page, origin: str) -> None:
    """The night call: with Night watch done in the save, the next map entered rings the pager. The save
    is carried into a fresh page (the old one saves its own state when it unloads)."""
    import json as _json

    save = _json.loads(page.evaluate("() => localStorage.getItem('nines.save')"))
    save["game"]["quests"]["obs-night-watch"] = "done"
    ctx = browser.new_context(viewport={"width": 960, "height": 640}, locale="en-US")
    ctx.add_init_script(PAST_INTRO)
    watch(ctx)
    ctx.add_init_script(f"try {{ if (!sessionStorage.getItem('seeded')) {{ localStorage.setItem('nines.save', {_json.dumps(_json.dumps(save))}); sessionStorage.setItem('seeded', '1'); }} }} catch (e) {{}}")
    fresh = ctx.new_page()
    fresh.goto(origin + BASE)
    fresh.wait_for_timeout(2500)
    hall = Grid("observatory")
    pos = fresh.evaluate("() => JSON.parse(localStorage.getItem('nines.save')).game.player")
    assert pos.get("map") == "observatory", pos
    p = Player(fresh, "observatory", (pos["x"], pos["y"]), pos.get("facing", "up"))
    _, ex, ey = hall.objects["entrance"]
    p.go_to(hall, (ex, ey))
    p.walk(hall, ["down"])
    fresh.wait_for_selector(".nb-battle", timeout=10000)
    fresh.wait_for_timeout(1200)
    # the arrow key that walked through the door may already have picked a card (arrows pick in a
    # radio group): show the round with the commander's answer picked, the one the call teaches
    for _ in range(5):
        picked = fresh.evaluate("() => document.querySelector('.nb-battle [role=radio][aria-checked=true]')?.textContent ?? ''")
        if "incident commander" in picked:
            break
        fresh.keyboard.press("ArrowDown")
        fresh.wait_for_timeout(200)
    assert "incident commander" in picked, picked
    fresh.screenshot(path=str(SHOTS / "en-12-night-call.png"))
    ctx.close()
    print("  the night call: the page opened the incident call")


def barrier(browser, origin: str) -> None:
    """The flag-off build: the trail north of the village ends at a shut barrier with no name."""
    ctx = browser.new_context(viewport={"width": 960, "height": 640}, locale="en-US")
    ctx.add_init_script(PAST_INTRO)
    watch(ctx)
    page = ctx.new_page()
    page.goto(origin + BASE)
    page.wait_for_timeout(2500)
    village = Grid("junior-village")
    _, x, y = village.objects["player-start"]
    p = Player(page, "junior-village", (x, y), "down")
    p.go_to(village, (11, 3))
    p.walk(village, ["up"])
    p.face("up")
    page.wait_for_timeout(400)
    page.screenshot(path=str(SHOTS / "off-00-barrier.png"))
    ctx.close()
    print("  flag off: the trail ends at the barrier")


OUTSIDE: list[str] = []
ERRORS: list[str] = []


def watch(ctx) -> None:
    """Every request must stay on the page's own origin; every page error fails the run."""
    ctx.on("request", lambda r: OUTSIDE.append(r.url) if not r.url.startswith("http://127.0.0.1:") and not r.url.startswith("data:") and not r.url.startswith("blob:") else None)
    ctx.on("page", lambda pg: pg.on("pageerror", lambda e: ERRORS.append(str(e))))


def main() -> None:
    SHOTS.mkdir(parents=True, exist_ok=True)
    build_preview()
    httpd, origin = serve_preview()
    try:
        with sync_playwright() as pw:
            chrome = os.environ.get("CHROME")
            browser = pw.chromium.launch(**({"executable_path": chrome} if chrome else {}))
            for locale in ["en", "nl"]:
                ctx = browser.new_context(viewport={"width": 960, "height": 640}, locale="en-US" if locale == "en" else "nl-NL")
                ctx.add_init_script(PAST_INTRO)
                watch(ctx)
                page = ctx.new_page()
                play(page, origin, locale)
                if locale == "en":
                    night_call(browser, page, origin)
                ctx.close()
            off, off_origin = serve_preview(OFF)
            try:
                barrier(browser, off_origin)
            finally:
                off.shutdown()
            browser.close()
    finally:
        httpd.shutdown()
    assert not ERRORS, ERRORS
    assert not OUTSIDE, f"requests outside the origin: {OUTSIDE}"
    print(f"observatory preview: ok, screenshots in {SHOTS}")


if __name__ == "__main__":
    main()
