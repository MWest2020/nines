"""Browser check of the new-game intro (release flag newGameIntro, src/game/intro/; DESIGN.md, The new-game
intro; Mark's mail of 12 Dec 2026).

Two builds: dist/ (production, the flag as src/core/flags.json has it: on since 12 Dec 2026) and a copy with
the flag on, which keeps the full play-through in CI after a rollback:
INTRO_BUILD names one (CI's intro preview), else NINES_RELEASE=newGameIntro is built here into
test-results/preview-intro (never dist/). It checks:

  1. a desktop, flag on, a new game: Tilde's board opens over the bedroom; four pages by Enter (the first
     under the modem's CONNECT line), then the questions; the name typed ("Robin"), Girl picked, an age of
     34, and no fourth question; her goodbye; the answers are in the save (name, gender, age, household:
     her husband) and the look has long hair; the two wake-up lines; the walk to the stairs, the husband
     downstairs, the morning talk starts by itself and ends the intro; the front door opens onto Loopback
     Lane in front of the house; the neighbours Hennie and Kai stand outside, Kai talks; Harm is inside
     No. 3; the street leads into the west end of Junior Village's main street, and Femke's first quest is
     offered and accepted as before (Disk full: active); "Replay the intro" (the debug hook the menu row
     uses) opens the board with the name filled in, and closing it changes nothing;
  2. a phone in landscape (Pixel 7, touch), flag on, a new game: the board by taps only, the name field
     tapped and typed with the overlay inside the visual viewport while a soft keyboard is up, every
     button at least 48 px and inside the screen, no page scroll sideways; Boy, an age of 15: mom waits
     downstairs, and the morning talk ends the intro;
  3. who waits downstairs for the other answers, from saves between the questions and the morning talk
     (each stored with the removed answer "partner", which the load moves to the rule): a boy of 30 finds
     his wife, an adult who would rather not say finds mom;
  4. an existing save (format 12) on the flag-on build skips the intro: no board, the player where the
     save left them, intro "done", the name Nines;
  5. production (dist/), following src/core/flags.json: with the flag on (live since 12 Dec 2026, #144) a new
     game opens the board and wakes up at home, and the switch the other browser checks use (smoke.py
     PAST_INTRO) starts it in Junior Village past the intro; with the flag off (a rollback) a new game has no
     board and starts in Junior Village as before, and the west end of the main street leads nowhere.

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
from smoke import PAST_INTRO, Grid, Player  # noqa: E402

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


def open_page(browser, origin: str, options: dict, save: str | None, past_intro: bool = False) -> Page:
    ctx = browser.new_context(**options)
    if past_intro:
        ctx.add_init_script(PAST_INTRO)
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
    return page.locator(".nines-intro .nin-text").inner_text()


def tap(page: Page, selector: str) -> None:
    box = page.locator(selector).first.bounding_box()
    assert box, selector
    page.touchscreen.tap(box["x"] + box["width"] / 2, box["y"] + box["height"] / 2)
    page.wait_for_timeout(150)


def npcs(page: Page) -> list[str]:
    """Who stands on the map the player is on (the debug hook ninesNpcs, src/main.ts)."""
    return sorted(page.evaluate("() => window.ninesNpcs()"))


def on_map(page: Page, map_id: str) -> None:
    page.wait_for_function(f"() => JSON.parse(localStorage.getItem('nines.save')).game.player.map === '{map_id}'", timeout=6000)
    page.wait_for_timeout(700)


def walk_down_and_talk(page: Page, start: tuple[int, int], who: str, shot_name: str | None = None) -> None:
    """From the bedroom down the stairs; `who` waits there; the morning talk starts by itself and ends the intro."""
    up = Grid("home-upstairs")
    p = Player(page, "home-upstairs", start, "down")
    _, sx, sy = up.objects["stairs-down"]
    p.go_to(up, (sx, sy))
    on_map(page, "home-downstairs")
    check(npcs(page) == [who], f"downstairs: {who} waits, nobody else ({npcs(page)})")
    page.wait_for_timeout(700)
    check(dialogue_open(page), "downstairs, the morning talk starts by itself")
    if shot_name:
        shot(page, shot_name)
    read_dialogue(page)
    page.wait_for_function("() => JSON.parse(localStorage.getItem('nines.save')).game.intro === 'done'", timeout=5000)
    check(True, "the morning talk ends the intro (intro: done, saved)")


def desktop(browser, origin: str) -> None:
    print("desktop, flag on, a new game")
    page = open_page(browser, origin, DESKTOP, None)
    page.locator(".nines-intro").wait_for(state="visible")
    check(game(page).get("player", {}).get("map") in (None, "home-upstairs"), "the world starts in the bedroom under the board")
    check("CONNECT" in page.locator(".nin-line").inner_text() and "Tilde" in step_text(page), "her first page, under the modem's CONNECT line")
    shot(page, "desktop-01-slide-1")
    for i in (2, 3, 4):
        page.keyboard.press("Enter")
        check(page.locator(".nin-line").inner_text() == "", f"page {i}: no modem line")
        shot(page, f"desktop-0{i}-slide-{i}")
    check("fields" in step_text(page), "her fourth and last page before the questions")
    page.keyboard.press("Enter")
    name = page.locator(".nin-name")
    check(name.is_visible() and name.input_value() == "Nines", "the name question, Nines filled in by default")
    check(page.locator(".nin-count").inner_text() == "5/9", "four pages, then the questions: the name is step 5 of 9")
    check(page.evaluate("() => document.activeElement?.classList.contains('nin-name')"), "the name field has the focus")
    shot(page, "desktop-05-name")
    page.keyboard.press("Control+A")
    page.keyboard.type("Robin")
    page.keyboard.press("Enter")
    check(page.locator(".nin-choice").count() == 3, "boy, girl or rather not say: three choices")
    shot(page, "desktop-06-gender")
    page.locator(".nin-choice", has_text="Girl").click()
    page.keyboard.type("abc")
    page.keyboard.press("Enter")
    check("1 to 120" in page.locator(".nin-note").inner_text(), "an age that is not one is refused, kindly")
    page.keyboard.press("Control+A")
    page.keyboard.type("34")
    shot(page, "desktop-07-age")
    page.keyboard.press("Enter")
    check(page.locator(".nin-choice").count() == 0 and "Robin" in step_text(page), "no question about who is at home: straight to her goodbye, which names the player")
    shot(page, "desktop-08-bye")
    page.keyboard.press("Enter")
    page.keyboard.press("Enter")
    page.locator(".nines-intro").wait_for(state="detached")
    g = game(page)
    check(g["profile"] == {"name": "Robin", "gender": "girl", "age": 34, "household": "husband"}, f"the answers are in the save: {g['profile']}")
    check(g["intro"] == "home" and g["outfit"]["hair"] == "long", "the intro waits for the morning talk; a girl starts with long hair")
    page.wait_for_timeout(600)
    check(dialogue_open(page), "waking up: the narration")
    shot(page, "desktop-09-bedroom")
    read_dialogue(page)
    walk_down_and_talk(page, (g["player"]["x"], g["player"]["y"]) if g["player"]["map"] == "home-upstairs" else (0, 0), "home-husband", "desktop-10-downstairs")
    # the front door: out of the house onto Loopback Lane, in front of the house
    down = Grid("home-downstairs")
    _, lx, ly = down.objects["stairs-landing"]
    p = Player(page, "home-downstairs", (lx, ly), "down")
    _, fx, fy = down.objects["front-door"]
    p.go_to(down, (fx, fy))
    on_map(page, "loopback-lane")
    lane = Grid("loopback-lane")
    _, hx, hy = lane.objects["home-door"]
    _, dx, dy = lane.objects["home-front-door"]
    at = game(page)["player"]
    check((at["x"], at["y"]) == (hx, hy) and (dx, dy) == (hx, hy - 1), "the front door lets out onto Loopback Lane, on the doorstep of the house")
    check(npcs(page) == ["lane-hennie", "lane-kai"], f"the neighbours are out: Hennie in her garden, Kai on the pavement ({npcs(page)})")
    shot(page, "desktop-11-house")
    # Kai talks
    p = Player(page, "loopback-lane", (hx, hy), "down")
    spot, facing = lane.stand_by("npc-2", p.pos)
    p.go_to(lane, spot)
    p.face(facing)
    page.keyboard.press("Enter")
    page.wait_for_timeout(1800)
    check(dialogue_open(page), "Kai, the kid next door, talks")
    shot(page, "desktop-12-kai")
    read_dialogue(page)
    # Hennie talks
    spot, facing = lane.stand_by("npc-1", p.pos)
    p.go_to(lane, spot)
    p.face(facing)
    page.keyboard.press("Enter")
    page.wait_for_timeout(1800)
    check(dialogue_open(page), "Hennie, gardening, talks")
    shot(page, "desktop-13-hennie")
    read_dialogue(page)
    # No. 3: Harm inside, on dial-up; and back out in front of the house
    _, mx, my = lane.objects["harm-front-door"]
    p.go_to(lane, (mx, my))
    on_map(page, "lane-harm")
    check(npcs(page) == ["lane-harm"], "inside No. 3: Harm by his modem")
    shot(page, "desktop-14-harm")
    harm = Grid("lane-harm")
    _, ex, ey = harm.objects["entrance"]
    p = Player(page, "lane-harm", (ex, ey), "up")
    _, xx, xy = harm.objects["exit"]
    p.go_to(harm, (xx, xy))
    on_map(page, "loopback-lane")
    _, bx, by = lane.objects["harm-door"]
    p = Player(page, "loopback-lane", (bx, by), "down")
    # down the street into the village: the west end of the main street, then Femke's first quest as before
    _, vx, vy = lane.objects["village-road-2"]
    p.go_to(lane, (vx, vy))
    on_map(page, "junior-village")
    village = Grid("junior-village")
    _, px, py = village.objects["loopback-lane"]
    at = game(page)["player"]
    check((at["map"], at["x"], at["y"]) == ("junior-village", px, py), "the street leads into the west end of Junior Village's main street")
    p = Player(page, "junior-village", (px, py), "right")
    spot, facing = village.stand_by("npc-1", p.pos)
    p.go_to(village, spot)
    p.face(facing)
    page.keyboard.press("Enter")
    read_dialogue(page)
    page.wait_for_function("() => JSON.parse(localStorage.getItem('nines.save')).game.quests['disk-full'] === 'active'", timeout=5000)
    check(True, "Femke offers the first quest, and it is accepted as before (Disk full: active)")
    shot(page, "desktop-15-femke")
    # Replay the intro (the menu row's code, through the debug hook): the name is filled in; Close changes nothing
    before = game(page)
    page.evaluate("() => { window.ninesOpen('intro'); }")
    page.locator(".nines-intro").wait_for(state="visible")
    page.locator(".nin-skip").click()
    check(page.locator(".nin-name").input_value() == "Robin", "Replay the intro: Skip goes to the questions, the name given before filled in")
    page.locator(".nin-close").click()
    page.locator(".nines-intro").wait_for(state="detached")
    after = game(page)
    check(after["profile"] == before["profile"] and after["intro"] == "done" and after["player"] == before["player"], "closing a replay changes nothing")
    page.context.close()


def phone(browser, origin: str) -> None:
    print("phone in landscape, touch, flag on, a new game")
    page = open_page(browser, origin, PHONE_LANDSCAPE, None)
    page.locator(".nines-intro").wait_for(state="visible")
    for _ in range(4):
        sizes = page.evaluate(BUTTONS)
        small = [b for b in sizes if b["w"] < 47.5 or b["h"] < 47.5 or not b["inside"]]
        assert not small, f"buttons too small or outside the screen: {small}"
        tap(page, ".nin-next")
    check(True, "the pages by tap, every button at least 48 x 48 px and on screen")
    check(page.evaluate("() => document.documentElement.scrollWidth <= innerWidth"), "no sideways scroll")
    shot(page, "phone-01-name")
    tap(page, ".nin-name")
    check(page.evaluate("() => document.activeElement?.classList.contains('nin-name')"), "a tap on the name field focuses it (the phone's keyboard comes up)")
    page.evaluate("() => window.__keyboard(190)")
    page.wait_for_timeout(250)
    fitted = page.evaluate("() => { const r = document.querySelector('.nines-intro').getBoundingClientRect(); const f = document.querySelector('.nin-name').getBoundingClientRect(); const n = document.querySelector('.nin-next').getBoundingClientRect(); return { h: r.height, field: f.bottom, next: n.bottom }; }")
    check(fitted["h"] <= 191 and fitted["field"] <= 191 and fitted["next"] <= 191, f"with the soft keyboard up the board fits above it, field and OK in view: {fitted}")
    shot(page, "phone-02-keyboard")
    page.keyboard.press("Control+A")
    page.keyboard.type("Sam")
    page.evaluate("() => window.__keyboard(null)")
    tap(page, ".nin-next")
    tap(page, ".nin-choice >> text=Boy")
    tap(page, ".nin-age")
    check(page.evaluate("() => document.querySelector('.nin-age').inputMode") == "numeric", "the age field asks for the numeric keyboard")
    page.keyboard.type("15")
    tap(page, ".nin-next")
    check(page.locator(".nin-choice").count() == 0 and "Sam" in step_text(page), "after the age, straight to the goodbye")
    shot(page, "phone-03-bye")
    tap(page, ".nin-next")
    tap(page, ".nin-next")
    page.locator(".nines-intro").wait_for(state="detached")
    g = game(page)
    check(g["profile"] == {"name": "Sam", "gender": "boy", "age": 15, "household": "mom"}, f"the answers by touch are saved, mom for 15: {g['profile']}")
    page.wait_for_timeout(600)
    shot(page, "phone-04-bedroom")
    read_dialogue(page)
    walk_down_and_talk(page, (g["player"]["x"], g["player"]["y"]), "home-mom", "phone-05-downstairs")
    page.context.close()


def between_save(gender: str, age: int) -> str:
    """A save between the questions and the morning talk, in the bedroom, with the removed answer "partner"."""
    game = {"locale": "en", "ticks": 3, "intro": "home", "profile": {"name": "Sam", "gender": gender, "age": age, "household": "partner"},
            "player": {"map": "home-upstairs", "x": 2, "y": 6, "facing": "down"}}
    return json.dumps({"format": "nines-save", "version": 13, "game": game})


def households(browser, origin: str) -> None:
    print("who waits downstairs for the other answers (saves with the removed answer)")
    for gender, age, who in (("boy", 30, "home-wife"), ("unsaid", 40, "home-mom")):
        page = open_page(browser, origin, DESKTOP, between_save(gender, age))
        page.wait_for_timeout(1500)
        check(page.locator(".nines-intro").count() == 0, f"{gender} {age}: no board, the questions were answered")
        walk_down_and_talk(page, (2, 6), who)
        check(game(page)["profile"]["household"] == who.removeprefix("home-"), f"{gender} {age}: the stored 'partner' is saved as the rule's answer ({who})")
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
    on = json.loads((ROOT / "src" / "core" / "flags.json").read_text())["newGameIntro"] is True
    print(f"production (dist/, the flag {'on' if on else 'off'} as src/core/flags.json has it), a new game")
    page = open_page(browser, origin, DESKTOP, None)
    page.wait_for_timeout(2500)
    if on:
        # live since Mark's go of 12 Dec 2026 ("I liv it. go live", #144): production is the flag-on build
        check(page.locator(".nines-intro").count() == 1, "production: Tilde's board opens on a new game")
        g = game(page)
        check(g["player"]["map"] == "home-upstairs" and g["intro"] == "new", "production: a new game wakes up at home")
        page.context.close()
        # the switch the other browser checks use (tests/e2e/smoke.py PAST_INTRO, src/main.ts) starts past it
        page = open_page(browser, origin, DESKTOP, None, past_intro=True)
        page.wait_for_timeout(2500)
        check(page.locator(".nines-intro").count() == 0, "with the checks' switch: no board")
        g = game(page)
        check(g["player"]["map"] == "junior-village" and g["intro"] == "done", "with the checks' switch: a new game starts in Junior Village, past the intro")
        page.context.close()
        return
    check(page.locator(".nines-intro").count() == 0, "no board in production")
    g = game(page)
    check(g["player"]["map"] == "junior-village", "a new game starts in Junior Village as before")
    check(g["intro"] == "new" and g["profile"] is None, "the save carries the new fields, untouched")
    # the west end of the main street, where Loopback Lane starts with the flag on, leads nowhere
    village = Grid("junior-village")
    _, px, py = village.objects["player-start"]
    p = Player(page, "junior-village", (px, py), "down")
    p.go_to(village, (0, 14))
    page.wait_for_timeout(900)
    at = game(page)["player"]
    check(at["map"] == "junior-village", f"the west end of the main street is a dead end, as before ({at['map']})")
    check(not any(n.startswith("lane-") or n.startswith("home-") for n in npcs(page)), "no neighbours and no household in the village")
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
            households(browser, origin_on)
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
