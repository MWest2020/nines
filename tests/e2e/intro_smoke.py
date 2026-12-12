"""Browser check of the new-game intro (release flag newGameIntro, src/game/intro/; DESIGN.md, The new-game
intro; Mark's mail of 12 Dec 2026).

Two builds: dist/ (production, the flag off as src/core/flags.json has it) and a copy with the flag on:
INTRO_BUILD names one (CI's intro preview), else NINES_RELEASE=newGameIntro is built here into
test-results/preview-intro (never dist/). It checks:

  1. a desktop, flag on, a new game: Tilde's board opens over the bedroom; her pages by Enter; the name
     typed ("Robin"), Girl picked, an age of 34, "My husband"; her goodbye; the answers are in the save
     (name, gender, age, household) and the look has long hair; the two wake-up lines; the walk to the
     stairs, the morning talk downstairs starts by itself and ends the intro; the front door leads to
     Junior Village, and Femke's first quest is offered and accepted as before (Disk full: active);
     "Replay the intro" (the debug hook the menu row uses) opens the board with the name filled in, and
     closing it changes nothing;
  2. a phone in landscape (Pixel 7, touch), flag on, a new game: the board by taps only, the name field
     tapped and typed with the overlay inside the visual viewport while a soft keyboard is up, every
     button at least 48 px and inside the screen, no page scroll sideways; Boy, an age of 15: mom waits
     downstairs (no fourth question), and the morning talk ends the intro;
  3. an existing save (format 12) on the flag-on build skips the intro: no board, the player where the
     save left them, intro "done", the name Nines;
  4. production (dist/, flag off): a new game has no board and starts in Junior Village as before.

It fails on any request that leaves the page's origin and on any page error. After `npm run build`, under
the memory cap from AGENTS.md:

  timeout -s KILL 900 systemd-run --user --scope -q -p MemoryMax=1500M -p MemorySwapMax=0 \\
    uv run -q --with-requirements tests/e2e/requirements.txt python -u tests/e2e/intro_smoke.py [screenshot-dir]
"""

from __future__ import annotations

import functools
import http.server
import json
import os
import subprocess
import sys
import threading
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from playwright.sync_api import Page, sync_playwright  # noqa: E402

from medior_smoke import dialogue_open, read_dialogue  # noqa: E402
from smoke import Grid, Player  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]
SHOTS = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "test-results" / "intro-shots"
CHROME = os.environ.get("CHROME")
PROD = ROOT / "dist"
ON = ROOT / "test-results" / "preview-intro"
UA = "Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36"
PHONE_LANDSCAPE = {"viewport": {"width": 915, "height": 412}, "user_agent": UA, "device_scale_factor": 2, "is_mobile": True, "has_touch": True, "locale": "en-US"}
DESKTOP = {"viewport": {"width": 1280, "height": 720}, "locale": "en-US"}
OUTSIDE: list[str] = []
ERRORS: list[str] = []

# a soft keyboard where only the visual viewport shrinks (as in tests/e2e/mobile_terminal_smoke.py)
FAKE_KEYBOARD = """
(() => {
  const real = window.visualViewport;
  if (!real) return;
  const fake = new EventTarget();
  let over = null;
  for (const k of ['width', 'height', 'offsetTop', 'offsetLeft', 'pageTop', 'pageLeft', 'scale'])
    Object.defineProperty(fake, k, { get: () => (over && k in over ? over[k] : real[k]) });
  for (const t of ['resize', 'scroll']) real.addEventListener(t, () => fake.dispatchEvent(new Event(t)));
  Object.defineProperty(window, 'visualViewport', { configurable: true, get: () => fake });
  window.__keyboard = (h) => { over = h == null ? null : { height: h }; fake.dispatchEvent(new Event('resize')); };
})();
"""

# every button of the board: its size and whether it lies inside the window
BUTTONS = """
() => [...document.querySelectorAll('.nines-intro button')]
  .filter((b) => b.getClientRects().length > 0 && getComputedStyle(b).visibility !== 'hidden')
  .map((b) => { const r = b.getBoundingClientRect(); return { text: b.textContent, w: r.width, h: r.height, inside: r.left >= 0 && r.top >= 0 && r.right <= innerWidth + 0.5 && r.bottom <= innerHeight + 0.5 }; })
"""


def check(cond: bool, what: str) -> None:
    if not cond:
        raise AssertionError(what)
    print(f"  ok  {what}")


def build_on() -> Path:
    given = os.environ.get("INTRO_BUILD")
    if given:
        path = (ROOT / given).resolve()
        assert (path / "index.html").exists(), f"INTRO_BUILD: no index.html in {path}"
        return path
    env = {k: v for k, v in os.environ.items() if not k.startswith("NINES_")}
    env["NINES_RELEASE"] = "newGameIntro"
    subprocess.run(["npx", "vite", "build", "--outDir", str(ON), "--logLevel", "warn"], cwd=ROOT, env=env, check=True)
    return ON


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def serve(directory: Path) -> tuple[http.server.ThreadingHTTPServer, str]:
    handler = functools.partial(Quiet, directory=str(directory))
    httpd = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    return httpd, f"http://127.0.0.1:{httpd.server_address[1]}"


def old_save() -> str:
    game = {"locale": "en", "money": 120, "xp": {}, "quests": {"disk-full": "done"}, "items": [], "flags": {}, "tech_debt": 0, "seed": 4242, "ticks": 4, "claimed": [],
            "player": {"map": "junior-village", "x": 19, "y": 15, "facing": "down"}}
    return json.dumps({"format": "nines-save", "version": 12, "game": game})


def open_page(browser, origin: str, options: dict, save: str | None) -> Page:
    ctx = browser.new_context(**options)
    seed = f"localStorage.setItem('nines.save', {json.dumps(save)});" if save else ""
    ctx.add_init_script(f"if (!sessionStorage.getItem('seeded')) {{ {seed} localStorage.setItem('nines.debug', '1'); sessionStorage.setItem('seeded', '1'); }}")
    ctx.add_init_script(FAKE_KEYBOARD)
    page = ctx.new_page()
    page.set_default_timeout(10000)
    page.on("request", lambda req: OUTSIDE.append(req.url) if not (req.url.startswith(origin) or req.url.startswith("data:") or req.url.startswith("blob:")) else None)
    page.on("pageerror", lambda e: ERRORS.append(str(e)))
    page.goto(origin + "/index.html")
    page.wait_for_selector("canvas")
    page.wait_for_function("() => typeof window.ninesOpen === 'function'")
    return page


def shot(page: Page, name: str) -> None:
    SHOTS.mkdir(parents=True, exist_ok=True)
    page.screenshot(path=str(SHOTS / f"{name}.png"))


def game(page: Page) -> dict:
    raw = page.evaluate("() => localStorage.getItem('nines.save')")
    return json.loads(raw)["game"] if raw else {}


def step_text(page: Page) -> str:
    return page.locator(".nines-intro .ni-text").inner_text()


def tap(page: Page, selector: str) -> None:
    box = page.locator(selector).first.bounding_box()
    assert box, selector
    page.touchscreen.tap(box["x"] + box["width"] / 2, box["y"] + box["height"] / 2)
    page.wait_for_timeout(150)


def walk_down_and_talk(page: Page, start: tuple[int, int]) -> None:
    """From the bedroom down the stairs; the morning talk starts by itself and ends the intro."""
    up = Grid("home-upstairs")
    p = Player(page, "home-upstairs", start, "down")
    _, sx, sy = up.objects["stairs-down"]
    p.go_to(up, (sx, sy))
    page.wait_for_function("() => JSON.parse(localStorage.getItem('nines.save')).game.player.map === 'home-downstairs'", timeout=6000)
    page.wait_for_timeout(1400)
    check(dialogue_open(page), "downstairs, the morning talk starts by itself")
    read_dialogue(page)
    page.wait_for_function("() => JSON.parse(localStorage.getItem('nines.save')).game.intro === 'done'", timeout=5000)
    check(True, "the morning talk ends the intro (intro: done, saved)")


def desktop(browser, origin: str) -> None:
    print("desktop, flag on, a new game")
    page = open_page(browser, origin, DESKTOP, None)
    page.locator(".nines-intro").wait_for(state="visible")
    check(game(page).get("player", {}).get("map") in (None, "home-upstairs"), "the world starts in the bedroom under the board")
    check("CONNECT" in step_text(page), "the board opens with the modem's line")
    shot(page, "desktop-01-connect")
    page.keyboard.press("Enter")
    check("Tilde" in step_text(page), "Tilde introduces herself")
    shot(page, "desktop-02-tilde")
    for _ in range(4):
        page.keyboard.press("Enter")
    check("fields" in step_text(page), "her last page before the questions")
    page.keyboard.press("Enter")
    name = page.locator(".ni-name")
    check(name.is_visible() and name.input_value() == "Nines", "the name question, Nines filled in by default")
    check(page.evaluate("() => document.activeElement?.classList.contains('ni-name')"), "the name field has the focus")
    shot(page, "desktop-03-name")
    page.keyboard.press("Control+A")
    page.keyboard.type("Robin")
    page.keyboard.press("Enter")
    check(page.locator(".ni-choice").count() == 3, "boy, girl or rather not say: three choices")
    shot(page, "desktop-04-gender")
    page.locator(".ni-choice", has_text="Girl").click()
    page.keyboard.type("abc")
    page.keyboard.press("Enter")
    check("1 to 120" in page.locator(".ni-note").inner_text(), "an age that is not one is refused, kindly")
    page.keyboard.press("Control+A")
    page.keyboard.type("34")
    shot(page, "desktop-05-age")
    page.keyboard.press("Enter")
    check([page.locator(".ni-choice").nth(i).inner_text() for i in range(3)] == ["My wife", "My husband", "My partner"], "18 and over: who is at home (wife, husband, partner)")
    shot(page, "desktop-06-home")
    page.keyboard.press("ArrowDown")
    page.keyboard.press("Enter")
    check("Robin" in step_text(page), "her goodbye names the player")
    shot(page, "desktop-07-bye")
    page.keyboard.press("Enter")
    page.keyboard.press("Enter")
    page.locator(".nines-intro").wait_for(state="detached")
    g = game(page)
    check(g["profile"] == {"name": "Robin", "gender": "girl", "age": 34, "household": "husband"}, f"the answers are in the save: {g['profile']}")
    check(g["intro"] == "home" and g["outfit"]["hair"] == "long", "the intro waits for the morning talk; a girl starts with long hair")
    page.wait_for_timeout(600)
    check(dialogue_open(page), "waking up: the narration")
    shot(page, "desktop-08-bedroom")
    read_dialogue(page)
    walk_down_and_talk(page, (g["player"]["x"], g["player"]["y"]) if g["player"]["map"] == "home-upstairs" else (0, 0))
    shot(page, "desktop-09-downstairs")
    # the front door: Junior Village, where Femke's first quest waits as before
    down = Grid("home-downstairs")
    _, lx, ly = down.objects["stairs-landing"]
    p = Player(page, "home-downstairs", (lx, ly), "down")
    _, fx, fy = down.objects["front-door"]
    p.go_to(down, (fx, fy))
    page.wait_for_function("() => JSON.parse(localStorage.getItem('nines.save')).game.player.map === 'junior-village'", timeout=6000)
    page.wait_for_timeout(900)
    village = Grid("junior-village")
    _, px, py = village.objects["player-start"]
    p = Player(page, "junior-village", (px, py), "down")
    spot, facing = village.stand_by("npc-1", p.pos)
    p.go_to(village, spot)
    p.face(facing)
    page.keyboard.press("Enter")
    read_dialogue(page)
    page.wait_for_function("() => JSON.parse(localStorage.getItem('nines.save')).game.quests['disk-full'] === 'active'", timeout=5000)
    check(True, "Femke offers the first quest, and it is accepted as before (Disk full: active)")
    shot(page, "desktop-10-femke")
    # Replay the intro (the menu row's code, through the debug hook): the name is filled in; Close changes nothing
    before = game(page)
    page.evaluate("() => { window.ninesOpen('intro'); }")
    page.locator(".nines-intro").wait_for(state="visible")
    page.locator(".ni-skip").click()
    check(page.locator(".ni-name").input_value() == "Robin", "Replay the intro: Skip goes to the questions, the name given before filled in")
    page.locator(".ni-close").click()
    page.locator(".nines-intro").wait_for(state="detached")
    after = game(page)
    check(after["profile"] == before["profile"] and after["intro"] == "done" and after["player"] == before["player"], "closing a replay changes nothing")
    page.context.close()


def phone(browser, origin: str) -> None:
    print("phone in landscape, touch, flag on, a new game")
    page = open_page(browser, origin, PHONE_LANDSCAPE, None)
    page.locator(".nines-intro").wait_for(state="visible")
    for _ in range(6):
        sizes = page.evaluate(BUTTONS)
        small = [b for b in sizes if b["w"] < 47.5 or b["h"] < 39.5 or not b["inside"]]
        assert not small, f"buttons too small or outside the screen: {small}"
        tap(page, ".ni-next")
    check(True, "the pages by tap, every button at least 48 px wide (the header's 40 px high) and on screen")
    check(page.evaluate("() => document.documentElement.scrollWidth <= innerWidth"), "no sideways scroll")
    shot(page, "phone-01-name")
    tap(page, ".ni-name")
    check(page.evaluate("() => document.activeElement?.classList.contains('ni-name')"), "a tap on the name field focuses it (the phone's keyboard comes up)")
    page.evaluate("() => window.__keyboard(190)")
    page.wait_for_timeout(250)
    fitted = page.evaluate("() => { const r = document.querySelector('.nines-intro').getBoundingClientRect(); const f = document.querySelector('.ni-name').getBoundingClientRect(); const n = document.querySelector('.ni-next').getBoundingClientRect(); return { h: r.height, field: f.bottom, next: n.bottom }; }")
    check(fitted["h"] <= 191 and fitted["field"] <= 191 and fitted["next"] <= 191, f"with the soft keyboard up the board fits above it, field and OK in view: {fitted}")
    shot(page, "phone-02-keyboard")
    page.keyboard.press("Control+A")
    page.keyboard.type("Sam")
    page.evaluate("() => window.__keyboard(null)")
    tap(page, ".ni-next")
    tap(page, ".ni-choice >> text=Boy")
    tap(page, ".ni-age")
    check(page.evaluate("() => document.querySelector('.ni-age').inputMode") == "numeric", "the age field asks for the numeric keyboard")
    page.keyboard.type("15")
    tap(page, ".ni-next")
    check(page.locator(".ni-choice").count() == 0 and "Sam" in step_text(page), "under 18: no question about a spouse, straight to the goodbye")
    shot(page, "phone-03-bye")
    tap(page, ".ni-next")
    tap(page, ".ni-next")
    page.locator(".nines-intro").wait_for(state="detached")
    g = game(page)
    check(g["profile"] == {"name": "Sam", "gender": "boy", "age": 15, "household": "mom"}, f"the answers by touch are saved, mom for 15: {g['profile']}")
    page.wait_for_timeout(600)
    shot(page, "phone-04-bedroom")
    read_dialogue(page)
    walk_down_and_talk(page, (g["player"]["x"], g["player"]["y"]))
    shot(page, "phone-05-downstairs")
    page.context.close()


def existing_save(browser, origin: str) -> None:
    print("an existing save, flag on")
    page = open_page(browser, origin, DESKTOP, old_save())
    page.wait_for_timeout(2500)
    check(page.locator(".nines-intro").count() == 0, "no board for a save from before")
    g = game(page)
    check(g["intro"] == "done" and g["profile"] is None, "migrated to format 13: intro done, no answers")
    check((g["player"]["map"], g["player"]["x"], g["player"]["y"]) == ("junior-village", 19, 15), "the player stands where the save left them")
    page.context.close()


def production(browser, origin: str) -> None:
    print("production (dist/, flag off), a new game")
    page = open_page(browser, origin, DESKTOP, None)
    page.wait_for_timeout(2500)
    check(page.locator(".nines-intro").count() == 0, "no board in production")
    g = game(page)
    check(g["player"]["map"] == "junior-village", "a new game starts in Junior Village as before")
    check(g["intro"] == "new" and g["profile"] is None, "the save carries the new fields, untouched")
    page.context.close()


def main() -> None:
    if not (PROD / "index.html").exists():
        sys.exit("dist/ is missing: run npm run build first")
    on = build_on()
    httpd_on, origin_on = serve(on)
    httpd_prod, origin_prod = serve(PROD)
    try:
        with sync_playwright() as pw:
            browser = pw.chromium.launch(executable_path=CHROME) if CHROME else pw.chromium.launch()
            desktop(browser, origin_on)
            phone(browser, origin_on)
            existing_save(browser, origin_on)
            production(browser, origin_prod)
            browser.close()
    finally:
        httpd_on.shutdown()
        httpd_prod.shutdown()
    check(not OUTSIDE, f"no request left the page's origin: {OUTSIDE}")
    check(not ERRORS, f"no page errors: {ERRORS}")
    print("intro smoke: all good")


if __name__ == "__main__":
    main()
