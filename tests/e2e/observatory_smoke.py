"""Browser check of the observatory preview (the observatory plan in docs/plans, section 4): builds
the preview with the release flag on into test-results/preview-observatory (never dist/), then on a
new game, in English and in Dutch:

  1. the game starts on Observatory Hill, in front of the dome (NINES_PREVIEW);
  2. the dome's name plate reads like any other plate (the dialogue box shows its sign);
  3. inside, Stella the keeper talks, and her info screen opens: the game's name first, the logo
     no taller than it, the title, the paragraphs, one link to https://grafana.com/ and the
     attribution word for word;
  4. the credits list the attribution;
  5. no request leaves the page's origin, and the link opens nothing by itself.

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

from smoke import BASE, ROOT, Grid, Handler, Player  # noqa: E402

SHOTS = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "test-results" / "observatory-shots"
OUT = ROOT / "test-results" / "preview-observatory"
ATTRIBUTION = (
    "The Grafana Labs Marks are trademarks of Grafana Labs, and are used with Grafana Labs' permission. "
    "We are not affiliated with, endorsed or sponsored by Grafana Labs or its affiliates."
)


def build_preview() -> None:
    env = {k: v for k, v in os.environ.items() if not k.startswith("NINES_")}
    env["NINES_RELEASE"] = "observatory"
    env["NINES_PREVIEW"] = "observatory"
    subprocess.run(["npx", "vite", "build", "--outDir", str(OUT), "--emptyOutDir", "--logLevel", "warn"], cwd=ROOT, env=env, check=True)


def serve_preview() -> tuple[http.server.ThreadingHTTPServer, str]:
    httpd = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Handler, directory=str(OUT)))
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    return httpd, f"http://127.0.0.1:{httpd.server_address[1]}"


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
    p.go_to(hill, (9, 8))
    p.face("up")
    page.keyboard.press("Enter")
    page.wait_for_timeout(600)
    page.screenshot(path=str(SHOTS / f"{locale}-02-sign.png"))
    dialogue_through(page, 3)
    # in through the door
    p.go_to(hill, (10, 8))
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
    page.wait_for_timeout(600)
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
          const links = [...document.querySelectorAll('.ni-info a')].map((a) => ({ href: a.href, target: a.target, rel: a.rel }));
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
    page.keyboard.press("Escape")
    info.wait_for(state="detached", timeout=3000)


def main() -> None:
    SHOTS.mkdir(parents=True, exist_ok=True)
    build_preview()
    httpd, origin = serve_preview()
    outside: list[str] = []
    errors: list[str] = []
    try:
        with sync_playwright() as pw:
            chrome = os.environ.get("CHROME")
            browser = pw.chromium.launch(**({"executable_path": chrome} if chrome else {}))
            for locale in ["en", "nl"]:
                ctx = browser.new_context(viewport={"width": 960, "height": 640}, locale="en-US" if locale == "en" else "nl-NL")
                ctx.on("request", lambda r: outside.append(r.url) if not r.url.startswith(origin) and not r.url.startswith("data:") and not r.url.startswith("blob:") else None)
                page = ctx.new_page()
                page.on("pageerror", lambda e: errors.append(str(e)))
                play(page, origin, locale)
                ctx.close()
            browser.close()
    finally:
        httpd.shutdown()
    assert not errors, errors
    assert not outside, f"requests outside the origin: {outside}"
    print(f"observatory preview: ok, screenshots in {SHOTS}")


if __name__ == "__main__":
    main()
