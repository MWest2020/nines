"""Browser smoke test for drip, the swag shop, the taxi and Café Localhost, on the built site (dist/,
served under /nines/ like GitHub Pages), by real key presses and clicks. CI runs it after the Medior
smoke test (same requirements.txt). By hand, after `npm run build`, under the memory cap from
AGENTS.md:

  timeout -s KILL 900 systemd-run --user --scope -q -p MemoryMax=1500M -p MemorySwapMax=0 \\
    uv run -q --with-requirements tests/e2e/requirements.txt python -u tests/e2e/drip_smoke.py [screenshot-dir]

It plays, in one page, from a save in Medior City with the gate won:

  1. the swag shop: pages to the Bitterbal Conf hoodie and buys it (the save has it, €110 less);
  2. the mirror next to the shop opens the wardrobe: the top row steps to the hoodie, the hair row
     to another style (the save's outfit says so), and the player wears it in the world (plum,
     the hoodie's colour, is on the player's tile);
  3. Ctrl+Cab from Medior City to Junior Village: the driver's line, the choice, the fare (€5), and
     the arrival at Junior Village's taxi stand;
  4. into Café Localhost: the meme board opens, and Cora, the cert hunter, talks.

It fails on any request that leaves the origin and on any page error.
"""

from __future__ import annotations

import json
import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from playwright.sync_api import Page, sync_playwright  # noqa: E402

from smoke import BASE, DIST, Grid, Player, png_pixels, serve, through_door, PAST_INTRO  # noqa: E402

SHOTS = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).resolve().parents[2] / "test-results"
CHROME = os.environ.get("CHROME")
BAND = 12  # the HUD band above the 240 x 160 view
INK = (0x10, 0x18, 0x20)
PLUM = (0x68, 0x38, 0x78)
JUNIOR = ["disk-full", "service-down", "broken-pipeline", "night-pager", "friday-scope", "rate-limiter-interview"]


def check(ok: bool, what: str) -> None:
    if not ok:
        raise AssertionError(what)
    print(f"  ok: {what}")


def save_json() -> str:
    game = {
        "locale": "en",
        "money": 300,
        "xp": {},
        "quests": {q: "done" for q in JUNIOR},
        "items": [],
        "flags": {},
        "tech_debt": 0,
        "seed": 4242,
        "ticks": 5,
        "claimed": [],
        "tokens": 3,
        "earlyPlayer": True,
        "player": {"map": "medior-city", "x": 38, "y": 25, "facing": "up"},
    }
    return json.dumps({"format": "nines-save", "version": 6, "game": game})


def game_save(page: Page) -> dict:
    return json.loads(page.evaluate("() => localStorage.getItem('nines.save')"))["game"]


def shot(page: Page, name: str) -> str:
    SHOTS.mkdir(parents=True, exist_ok=True)
    path = SHOTS / name
    page.screenshot(path=str(path))
    print(f"  shot {path}")
    return str(path)


def view_pixels(page: Page):
    box = page.locator("canvas").bounding_box()
    w, h, bpp, rows = png_pixels(page.screenshot(clip=box))
    k = w / 240

    def at(vx: float, vy: float) -> tuple[int, int, int]:
        row = rows[min(h - 1, int((BAND + vy + 0.5) * k))]
        x = min(w - 1, int((vx + 0.5) * k)) * bpp
        return row[x], row[x + 1], row[x + 2]

    return at


def inked(page: Page, points: list[tuple[int, int]]) -> bool:
    at = view_pixels(page)
    return all(all(abs(at(x, y)[i] - INK[i]) <= 6 for i in range(3)) for x, y in points)


def panel_open(page: Page) -> bool:
    """A full screen (shop, wardrobe, board): plain ink in its margins, where the world never is."""
    return inked(page, [(12, 60), (228, 60), (228, 40), (12, 100), (228, 100)])


def dialogue_open(page: Page) -> bool:
    return inked(page, [(8, 152), (232, 152), (232, 118)])


def read_dialogue(page: Page) -> None:
    for _ in range(20):
        page.wait_for_timeout(700)
        if not dialogue_open(page):
            page.wait_for_timeout(300)
            return
        page.keyboard.press("Enter")
    raise AssertionError("the dialogue did not end")


def click_view(page: Page, vx: float, vy: float) -> None:
    """Click a point of the 240 x 160 view (under the HUD band)."""
    box = page.locator("canvas").bounding_box()
    k = box["width"] / 240
    page.mouse.click(box["x"] + vx * k, box["y"] + (BAND + vy) * k)


def player_wears(page: Page, grid: Grid, pos: tuple[int, int], colour: tuple[int, int, int]) -> bool:
    """Is the colour on the player's tile? The camera follows the player's feet and stops at the
    map's edges (Phaser's follow with bounds), so the tile's place in the view is computed."""
    at = view_pixels(page)
    sx = min(max(pos[0] * 16 + 8 - 120, 0), grid.w * 16 - 240)
    sy = min(max(pos[1] * 16 + 16 - 80, 0), grid.h * 16 - 160)
    x0, y0 = pos[0] * 16 - sx, pos[1] * 16 - sy
    for vy in range(y0, y0 + 16):
        for vx in range(x0, x0 + 16):
            p = at(vx, vy)
            if all(abs(p[i] - colour[i]) <= 6 for i in range(3)):
                return True
    return False


def main() -> None:
    if not (DIST / "index.html").exists():
        sys.exit("dist/ is missing: run npm run build first")
    httpd, origin = serve()
    outside: list[str] = []
    shots: list[str] = []
    try:
        with sync_playwright() as pw:
            browser = pw.chromium.launch(executable_path=CHROME) if CHROME else pw.chromium.launch()
            try:
                ctx = browser.new_context(viewport={"width": 1280, "height": 800})
                ctx.add_init_script(PAST_INTRO)
                ctx.add_init_script(
                    f"if (!sessionStorage.getItem('seeded')) {{ localStorage.setItem('nines.save', {json.dumps(save_json())}); sessionStorage.setItem('seeded', '1'); }}"
                )
                page = ctx.new_page()
                page.on("request", lambda r: None if r.url.startswith(origin) or r.url.startswith(("data:", "blob:")) else outside.append(r.url))
                errors: list[str] = []
                page.on("pageerror", lambda e: errors.append(str(e)))
                page.goto(origin + BASE + "index.html")
                page.wait_for_selector("canvas")
                page.wait_for_timeout(1500)

                city = Grid("medior-city")
                p = Player(page, "medior-city", (38, 25), "up")
                check(game_save(page)["outfit"]["top"] == "longsleeve-grey", "a save from before drip wears the default look")
                check(not player_wears(page, city, p.pos, PLUM), "no plum on the player before the hoodie")

                print("the swag shop: buy the Bitterbal Conf hoodie")
                spot, facing = city.stand_by("swag-shop", p.pos)
                p.go_to(city, spot)
                p.face(facing)
                page.keyboard.press("Enter")
                page.wait_for_timeout(800)
                check(panel_open(page), "the swag shop opens at its counter")
                for _ in range(2):  # logo socks, I ♥ YAML tee, the hoodie: the › button on the canvas
                    click_view(page, 8 + 28 + 6, 6 + 148 - 17 + 6)
                    page.wait_for_timeout(400)
                shots.append(shot(page, "drip-swag-shop.png"))
                before = game_save(page)["money"]
                page.keyboard.press("Enter")  # Buy has the focus
                page.wait_for_function("() => JSON.parse(localStorage.getItem('nines.save')).game.items.includes('bitterbal-hoodie')", timeout=5000)
                after = game_save(page)
                check(after["money"] == before - 110, f"the hoodie cost €110 ({before} -> {after['money']})")
                page.keyboard.press("Escape")
                page.wait_for_timeout(500)

                print("the wardrobe, at the mirror")
                spot, facing = city.stand_by("swag-mirror", p.pos)
                p.go_to(city, spot)
                p.face(facing)
                page.keyboard.press("Enter")
                page.wait_for_timeout(800)
                check(panel_open(page), "the mirror opens the wardrobe")
                # the hair row (second): one step on
                page.keyboard.press("ArrowDown")
                page.wait_for_timeout(150)
                page.keyboard.press("Enter")
                page.wait_for_timeout(300)
                check(game_save(page)["outfit"]["hair"] != "short", f"the hair changed: {game_save(page)['outfit']['hair']}")
                for _ in range(3):  # colour, face, top
                    page.keyboard.press("ArrowDown")
                    page.wait_for_timeout(150)
                for _ in range(12):
                    if game_save(page)["outfit"]["top"] == "bitterbal-hoodie":
                        break
                    page.keyboard.press("Enter")
                    page.wait_for_timeout(250)
                check(game_save(page)["outfit"]["top"] == "bitterbal-hoodie", "the top row reaches the hoodie, and it is worn")
                page.wait_for_timeout(300)
                shots.append(shot(page, "drip-wardrobe.png"))
                page.keyboard.press("Escape")
                page.wait_for_timeout(600)
                check(not panel_open(page), "the wardrobe is closed")
                check(player_wears(page, city, p.pos, PLUM), "the player wears the plum hoodie in the world")
                shots.append(shot(page, "drip-world.png"))

                print("Ctrl+Cab to Junior Village")
                spot, facing = city.stand_by("taxi", p.pos)
                p.go_to(city, spot)
                p.face(facing)
                money = game_save(page)["money"]
                page.keyboard.press("Enter")
                for _ in range(12):  # the driver's line (Enter shows it, Enter turns it), then the choice
                    page.wait_for_timeout(700)
                    if game_save(page)["money"] != money:
                        break
                    page.keyboard.press("Enter")
                check(game_save(page)["money"] == money - 5, "the fare is €5")
                read_dialogue(page)  # the driver: "Junior Village it is"
                page.wait_for_function("() => JSON.parse(localStorage.getItem('nines.save')).game.player.map === 'junior-village'", timeout=5000)
                g = game_save(page)
                check((g["player"]["x"], g["player"]["y"]) == (35, 15), f"arrived at Junior Village's taxi stand {g['player']}")
                village = Grid("junior-village")
                p.map, p.pos, p.facing = "junior-village", (35, 15), "down"
                page.wait_for_timeout(500)
                shots.append(shot(page, "drip-taxi-junior.png"))

                print("Café Localhost")
                through_door(page, p, village, "cafe-door", "cafe-localhost", (7, 8), "up")
                page.wait_for_timeout(600)
                cafe = Grid("cafe-localhost")
                shots.append(shot(page, "drip-cafe.png"))
                spot, facing = cafe.stand_by("meme-board", p.pos)
                p.go_to(cafe, spot)
                p.face(facing)
                page.keyboard.press("Enter")
                page.wait_for_timeout(800)
                check(panel_open(page), "the meme board opens")
                page.keyboard.press("Enter")  # › : the next meme
                page.wait_for_timeout(400)
                shots.append(shot(page, "drip-meme-board.png"))
                page.keyboard.press("Escape")
                page.wait_for_timeout(500)
                spot, facing = cafe.stand_by("npc-2", p.pos)
                p.go_to(cafe, spot)
                p.face(facing)
                page.keyboard.press("Enter")
                page.wait_for_timeout(900)
                check(dialogue_open(page), "Cora, the cert hunter, talks")
                page.keyboard.press("Enter")  # the whole line
                page.wait_for_timeout(300)
                shots.append(shot(page, "drip-cert-hunter.png"))
                read_dialogue(page)
                check(not errors, f"no page errors {errors}")
                ctx.close()
            finally:
                browser.close()
    finally:
        httpd.shutdown()
    check(outside == [], f"no request left the origin {outside}")
    print("drip smoke passed; screenshots:")
    for s in shots:
        print("  " + s)


if __name__ == "__main__":
    main()
