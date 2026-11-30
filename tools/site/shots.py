"""Screenshots of the game for the website's feature blocks (web/img/<feature>-<locale>.webp),
taken from the real game (dist/) the way tools/store/screenshots.py takes the store's, but on a
small landscape desktop window instead of a phone, in English and Dutch. Saves are seeded, so
each run shows the same scenes.

After `npm run build`, one browser at a time and under the memory cap from AGENTS.md (Pillow
encodes the WebP files):

  timeout -s KILL 900 systemd-run --user --scope -q -p MemoryMax=1500M -p MemorySwapMax=0 \\
    uv run -q --with-requirements tests/e2e/requirements.txt --with pillow==11.0.0 \\
    python -u tools/site/shots.py [en|nl] [scene ...]

Scenes: terminal (disk full, after df and du), battle (the rate-limiter interview, one round in),
paths (the Career Trail), karma (the vending machine job in the terminal, with its heat),
tokens (the AI hint card in the Kubernetes quest), drip (the wardrobe, when the game has one),
metropolis (Senior Metropolis's financial quarter).
It fails on any request that leaves the origin and on any page error.
"""

from __future__ import annotations

import io
import json
import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "tests" / "e2e"))
sys.path.insert(0, str(ROOT / "tools" / "store"))

from PIL import Image  # noqa: E402
from playwright.sync_api import Page, sync_playwright  # noqa: E402

from battle_smoke import INTERVIEW, answer_for, card_ids, pick_by_click, press_until_overlay  # noqa: E402
from screenshots import JUNIOR_DONE, save  # noqa: E402
from smoke import BASE, DIST, Grid, run, serve  # noqa: E402

OUT = ROOT / "web" / "img"
VIEW = {"width": 768, "height": 512}  # above the terminal's 720 px phone layout; the game at 3x
SCALE = 2
WARDROBE_ITEM = 1  # the wardrobe's place in the menu, counted from 0 (src/game/ui/HudScene.ts)


class Shooter:
    def __init__(self, browser, origin: str, locale: str):
        self.browser, self.origin, self.locale = browser, origin, locale
        self.outside: list[str] = []
        self.errors: list[str] = []

    def open(self, save_json: str, view: dict | None = None, scale: float = SCALE) -> Page:
        ctx = self.browser.new_context(
            viewport=view or VIEW, device_scale_factor=scale, locale="nl-NL" if self.locale == "nl" else "en-US",
        )
        ctx.add_init_script(f"localStorage.setItem('nines.save', {json.dumps(save_json)});")
        page = ctx.new_page()
        page.on("request", lambda r: None if r.url.startswith((self.origin, "data:", "blob:")) else self.outside.append(r.url))
        page.on("pageerror", lambda e: self.errors.append(str(e)))
        page.goto(self.origin + BASE)
        page.wait_for_selector("canvas")
        page.wait_for_timeout(1500)
        return page

    def shot(self, page: Page, name: str) -> None:
        page.wait_for_timeout(400)
        png = page.screenshot()
        page.context.close()
        img = Image.open(io.BytesIO(png)).convert("RGB")
        # the smaller of lossless and good lossy: pixel scenes compress best lossless, text lossy
        lossless, lossy = io.BytesIO(), io.BytesIO()
        img.save(lossless, "WEBP", lossless=True, method=6)
        img.save(lossy, "WEBP", quality=86, method=6)
        data = min(lossless.getvalue(), lossy.getvalue(), key=len)
        OUT.mkdir(parents=True, exist_ok=True)
        path = OUT / f"{name}-{self.locale}.webp"
        path.write_bytes(data)
        print(f"  shot {path.relative_to(ROOT)} ({len(data) // 1024} KB)")


def at(map_id: str, obj: str, start: tuple[int, int]) -> dict:
    spot, facing = Grid(map_id).stand_by(obj, start)
    return {"map": map_id, "x": spot[0], "y": spot[1], "facing": facing}


def terminal(s: Shooter) -> None:
    page = s.open(save(s.locale, {"map": "server-room", "x": 4, "y": 4, "facing": "up"}, {"service-down": "done"}))
    page.keyboard.press("Enter")  # rack-web-01: the disk-full quest
    page.locator(".nt-overlay").wait_for(state="visible", timeout=5000)
    page.wait_for_timeout(300)
    run(page, "df -h", "/dev/sdb1")
    run(page, "du -sh /var/* | sort -h", "/var/log")
    page.locator(".nt-input").click()
    page.keyboard.type("du -sh /var/log/*")
    s.shot(page, "terminal")


def battle(s: Shooter) -> None:
    # the war room needs more height than the terminal: the game at 4x, the same 1536 x 1024 pixels
    page = s.open(save(s.locale, {"map": "junior-village", "x": 37, "y": 15, "facing": "up"}, JUNIOR_DONE), {"width": 960, "height": 640}, 1.6)
    press_until_overlay(page)
    page.wait_for_timeout(500)
    for card in answer_for(card_ids(page), INTERVIEW)[:1]:
        pick_by_click(page, card)
    s.shot(page, "battle")


def hud_click(page: Page, gx: float, gy: float) -> None:
    """Click a point of the game's 240 x 160 view (the HUD icons have no keyboard shortcut)."""
    box = page.locator("canvas").bounding_box()
    page.mouse.click(box["x"] + box["width"] * gx / 240, box["y"] + box["height"] * gy / 160)


def paths(s: Shooter) -> None:
    quests = {**JUNIOR_DONE, "public-bucket": "done", "gpu-cost-leak": "done"}
    page = s.open(save(s.locale, {"map": "junior-village", "x": 19, "y": 16, "facing": "down"}, quests))
    hud_click(page, 232, 6)  # the Career Trail icon, top right
    page.wait_for_timeout(900)
    s.shot(page, "paths")


def karma(s: Shooter) -> None:
    quests = {**JUNIOR_DONE}
    page = s.open(save(s.locale, at("junior-village", "back-alley-laptop", (19, 16)), quests))
    page.keyboard.press("Enter")
    page.locator(".nt-overlay").wait_for(state="visible", timeout=5000)
    page.wait_for_timeout(300)
    run(page, "cat ~/job.txt", None)
    run(page, "who", None)
    s.shot(page, "karma")


def tokens(s: Shooter) -> None:
    quests = {"disk-full": "done", "service-down": "done", "broken-pipeline": "done"}
    page = s.open(save(s.locale, at("server-room", "rack-k8s-01", (7, 8)), quests))
    page.keyboard.press("Enter")
    page.locator(".nt-overlay").wait_for(state="visible", timeout=5000)
    page.wait_for_timeout(300)
    run(page, "ls", None)
    run(page, "pwd", None)
    run(page, "cat ~/handover.txt", None)
    page.locator(".nt-hints .nh-card").wait_for(state="visible", timeout=5000)
    s.shot(page, "tokens")


def drip(s: Shooter) -> None:
    page = s.open(save(s.locale, {"map": "junior-village", "x": 19, "y": 16, "facing": "down"}, JUNIOR_DONE))
    hud_click(page, 217, 6)  # the menu icon
    page.wait_for_timeout(400)
    for _ in range(WARDROBE_ITEM):
        page.keyboard.press("ArrowDown")
        page.wait_for_timeout(120)
    page.keyboard.press("Enter")
    page.wait_for_timeout(900)
    s.shot(page, "drip")


def metropolis(s: Shooter) -> None:
    quests = {**JUNIOR_DONE, "rate-limiter-interview": "done", "url-shortener": "done", "ticket-booking-interview": "done"}
    page = s.open(save(s.locale, {"map": "senior-metropolis", "x": 12, "y": 13, "facing": "down"}, quests, path="sre"))
    s.shot(page, "metropolis")


SCENES = {"terminal": terminal, "battle": battle, "paths": paths, "karma": karma, "tokens": tokens, "drip": drip, "metropolis": metropolis}


def main() -> None:
    if not (DIST / "index.html").exists():
        sys.exit("dist/ is missing: run npm run build first")
    args = sys.argv[1:]
    locales = [a for a in args if a in ("en", "nl")] or ["en", "nl"]
    scenes = [a for a in args if a in SCENES] or list(SCENES)
    httpd, origin = serve()
    try:
        with sync_playwright() as p:
            exe = os.environ.get("CHROME")
            browser = p.chromium.launch(**({"executable_path": exe} if exe else {}), args=["--disable-gpu"])
            for locale in locales:
                print(f"site shots: {locale}")
                s = Shooter(browser, origin, locale)
                for name in scenes:
                    SCENES[name](s)
                if s.outside or s.errors:
                    raise AssertionError(f"requests outside the origin: {s.outside}; page errors: {s.errors}")
            browser.close()
    finally:
        httpd.shutdown()
    print("done")


if __name__ == "__main__":
    main()
