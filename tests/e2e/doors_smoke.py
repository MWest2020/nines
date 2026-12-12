"""Browser smoke test for signs and doors (DESIGN.md, Signs and doors), on the built site (dist/,
served under /nines/ like GitHub Pages), by real key presses. CI runs it after the Medior smoke
test (same requirements.txt). By hand, after `npm run build`, under the memory cap from AGENTS.md:

  timeout -s KILL 900 systemd-run --user --scope -q -p MemoryMax=1500M -p MemorySwapMax=0 \\
    uv run -q --with-requirements tests/e2e/requirements.txt python -u tests/e2e/doors_smoke.py [screenshot-dir]

From a save with the roads to Medior City and Senior Metropolis open, in one page:

  1. Junior Village: reads the Office's name plate from the street (the dialogue box opens), then
     walks into every door of the village (every door object on a door tile, both halves of a
     double door) and back out: each lands inside at the interior's entrance, and the way out
     lands in front of the door it came in by; in the server room it reads rack JV-A1's label;
  2. the road east into Medior City, the same there: the Byte Bakery's plate, then every door;
  2b. through the gate at the city's east end into Senior Metropolis: Kernel Koffie's plate, then
     every door of the Metropolis (seven buildings);
  3. on an emulated phone (Pixel 7, portrait), in Dutch: a sign read in the dialogue box, for the
     legibility check, and the round A and B buttons.

Screenshots: a street with name plates per town, two interiors, the signs read (desktop and phone).
It fails on any request that leaves the origin and on any page error.
"""

from __future__ import annotations

import json
import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from playwright.sync_api import Page, sync_playwright  # noqa: E402

from battle_smoke import check  # noqa: E402
from medior_smoke import dialogue_open, game_save, read_dialogue  # noqa: E402
from smoke import BASE, DIST, MAPS, TILE, Grid, Player, serve, PAST_INTRO  # noqa: E402

SHOTS = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).resolve().parents[2] / "test-results"
CHROME = os.environ.get("CHROME")
# door tiles, per sheet: a copy of src/world/signs.ts DOOR_TILES (tests/world/grid.test.ts keeps them equal)
DOOR_TILES = {
    "assets/kenney/rpg-urban-pack/tilemap_packed.png": {283, 284, 285, 310, 311, 312, 339, 366, 412, 413, 414, 415, 417, 418, 419},
    "assets/kenney/tiny-town/tilemap_packed.png": {74, 78, 85, 86, 87, 89, 90, 91, 111, 112, 113, 114},
    "assets/tiles/nines-tiles.png": {13},
}


def save_json(locale: str = "en", at: tuple[str, int, int, str] = ("junior-village", 19, 15, "down")) -> str:
    done = ["disk-full", "service-down", "broken-pipeline", "night-pager", "friday-scope", "rate-limiter-interview", "url-shortener", "ticket-booking-interview"]
    game = {
        "locale": locale,
        "money": 0,
        "xp": {},
        "quests": {q: "done" for q in done},
        "items": [],
        "flags": {},
        "tech_debt": 0,
        "seed": 4242,
        "ticks": 3,
        "claimed": [],
        "player": {"map": at[0], "x": at[1], "y": at[2], "facing": at[3]},
    }
    return json.dumps({"format": "nines-save", "version": 2, "game": game})


def shot(page: Page, name: str) -> str:
    SHOTS.mkdir(parents=True, exist_ok=True)
    path = SHOTS / name
    page.screenshot(path=str(path))
    print(f"  shot {path}")
    return str(path)


def map_json(map_id: str) -> dict:
    return json.loads((MAPS / f"{map_id}.json").read_text())


def building_doors(map_id: str) -> list[dict]:
    """Door objects that stand on a door tile, west to east: every way into a building."""
    m = map_json(map_id)
    tiles = set()
    for ts in m["tilesets"]:
        sheet = os.path.normpath(os.path.join("content/maps", ts["image"]))
        for i in DOOR_TILES.get(sheet, ()):
            tiles.add(ts["firstgid"] + i)
    on_door = set()
    for layer in m["layers"]:
        if layer["type"] == "tilelayer" and layer["name"] != "collision":
            for i, g in enumerate(layer["data"]):
                if g & 0x0FFFFFFF in tiles:
                    on_door.add((i % m["width"], i // m["width"]))
    out = []
    for layer in m["layers"]:
        if layer["type"] != "objectgroup":
            continue
        for o in layer["objects"]:
            x, y = int(o["x"] // TILE), int(o["y"] // TILE)
            props = {p["name"]: p["value"] for p in o.get("properties", [])}
            if o["type"] == "door" and (x, y) in on_door:
                out.append({"name": o["name"], "x": x, "y": y, **props})
    check(len(out) > 0, f"{map_id} has doors to walk through")
    return sorted(out, key=lambda d: (d["x"], d["y"]))


def spawn(map_id: str, name: str) -> tuple[int, int, str]:
    for layer in map_json(map_id)["layers"]:
        for o in layer.get("objects", []):
            if o["name"] == name:
                props = {p["name"]: p["value"] for p in o.get("properties", [])}
                return int(o["x"] // TILE), int(o["y"] // TILE), props.get("facing", "down")
    raise AssertionError(f"no spawn {name} in {map_id}")


def wait_map(page: Page, map_id: str) -> dict:
    page.wait_for_function("m => JSON.parse(localStorage.getItem('nines.save')).game.player.map === m", arg=map_id, timeout=6000)
    page.wait_for_timeout(350)
    return game_save(page)["player"]


def read_sign(page: Page, p: Player, grid: Grid, spot: tuple[int, int], facing: str, what: str, shots: list[str], name: str) -> None:
    p.go_to(grid, spot)
    p.face(facing)
    page.keyboard.press("Enter")
    page.wait_for_timeout(500)
    check(dialogue_open(page), f"{what}: the dialogue box shows what it says")
    page.wait_for_timeout(2800)  # let the first page type out (a second Enter would close a short one)
    shots.append(shot(page, name))
    read_dialogue(page)


def through_every_door(page: Page, p: Player, town: str, shots: list[str], inside_shots: dict[str, str]) -> None:
    grid = Grid(town)
    for door in building_doors(town):
        inside = door["to_map"]
        p.go_to(grid, (door["x"], door["y"]))
        here = wait_map(page, inside)
        ex, ey, ef = spawn(inside, door["to_point"])
        check((here["x"], here["y"]) == (ex, ey), f"{town}/{door['name']} leads into {inside} at its {door['to_point']}")
        if inside in inside_shots:
            shots.append(shot(page, inside_shots.pop(inside)))
        room = Grid(inside)
        p.map, p.pos, p.facing = inside, (ex, ey), ef
        if inside == "server-room" and "rack-jv-a1" in room.objects:
            # a rack without a quest reads its label: rack JV-A1 and its hosts
            _, rx, ry = room.objects["rack-jv-a1"]
            read_sign(page, p, room, (rx, 4), "up", "rack JV-A1", shots, "sign-rack-label.png")
        exits = [d for d in building_doors(inside) if d["to_map"] == town]
        check(len(exits) > 0, f"{inside} has a way out to {town}")
        out = exits[0]
        p.go_to(room, (out["x"], out["y"]))
        back = wait_map(page, town)
        check(abs(back["x"] - door["x"]) <= 1 and abs(back["y"] - door["y"]) <= 1, f"the way out of {inside} lands in front of {door['name']} {back}")
        p.map, p.pos, p.facing = town, (back["x"], back["y"]), back["facing"]


def desktop(browser, origin: str, outside: list, shots: list[str]) -> list[str]:
    ctx = browser.new_context(viewport={"width": 1280, "height": 800})
    ctx.add_init_script(PAST_INTRO)
    ctx.add_init_script(f"if (!sessionStorage.getItem('seeded')) {{ localStorage.setItem('nines.save', {json.dumps(save_json())}); sessionStorage.setItem('seeded', '1'); }}")
    page = ctx.new_page()
    page.on("request", lambda r: None if r.url.startswith(origin) or r.url.startswith(("data:", "blob:")) else outside.append(r.url))
    errors: list[str] = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto(origin + BASE + "index.html")
    page.wait_for_selector("canvas")
    page.wait_for_timeout(1500)

    print("Junior Village: a name plate, then every door")
    village = Grid("junior-village")
    p = Player(page, "junior-village", (19, 15), "down")
    p.go_to(village, (24, 14))
    page.wait_for_timeout(400)
    shots.append(shot(page, "village-street-signs.png"))
    read_sign(page, p, village, (16, 13), "up", "the Office's name plate", shots, "sign-village-office.png")
    through_every_door(page, p, "junior-village", shots, {"village-office": "interior-village-office.png"})

    print("the road east into Medior City")
    p.go_to(village, (39, 15))
    wait_map(page, "medior-city")
    x, y, f = spawn("medior-city", "village-road")
    p.map, p.pos, p.facing = "medior-city", (x, y), f
    city = Grid("medior-city")

    print("Medior City: a name plate, then every door")
    p.go_to(city, (26, 13))
    page.wait_for_timeout(400)
    shots.append(shot(page, "city-street-signs.png"))
    read_sign(page, p, city, (36, 11), "up", "the Byte Bakery's name plate", shots, "sign-city-bakery.png")
    through_every_door(page, p, "medior-city", shots, {"byte-bakery": "interior-byte-bakery.png"})

    print("through the gate into Senior Metropolis")
    p.go_to(city, (43, 15))
    wait_map(page, "senior-metropolis")
    x, y, f = spawn("senior-metropolis", "city-road")
    p.map, p.pos, p.facing = "senior-metropolis", (x, y), f
    metro = Grid("senior-metropolis")

    print("Senior Metropolis: a name plate, then every door")
    p.go_to(metro, (18, 28))
    page.wait_for_timeout(400)
    shots.append(shot(page, "metropolis-street-signs.png"))
    read_sign(page, p, metro, (16, 28), "up", "Kernel Koffie's name plate", shots, "sign-metropolis-koffie.png")
    through_every_door(page, p, "senior-metropolis", shots, {"datacenter-mx": "interior-datacenter-mx.png"})
    check(not errors, f"no page errors {errors}")
    ctx.close()
    return shots


def phone(browser, origin: str, outside: list, shots: list[str], device: dict) -> None:
    print("a phone, in Dutch: a sign in the dialogue box, and the A and B buttons")
    ctx = browser.new_context(**device)
    ctx.add_init_script(PAST_INTRO)
    ctx.add_init_script(
        f"if (!sessionStorage.getItem('seeded')) {{ localStorage.setItem('nines.save', {json.dumps(save_json('nl', ('medior-city', 36, 11, 'up')))}); sessionStorage.setItem('seeded', '1'); }}"
    )
    page = ctx.new_page()
    page.on("request", lambda r: None if r.url.startswith(origin) or r.url.startswith(("data:", "blob:")) else outside.append(r.url))
    errors: list[str] = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto(origin + BASE + "index.html")
    page.wait_for_selector("canvas")
    page.wait_for_timeout(1500)
    for sel, letter, label in [(".tc-use", "A", "Gebruiken of praten"), (".tc-back", "B", "Terug")]:
        b = page.locator(sel)
        check(b.is_visible(), f"the {letter} button shows on a phone")
        radius = page.evaluate("s => getComputedStyle(document.querySelector(s)).borderRadius", sel)
        check(radius == "50%", f"the {letter} button is round ({radius})")
        check(b.get_attribute("aria-label") == label, f"the {letter} button keeps its label for screen readers: {label}")
    shots.append(shot(page, "phone-nl-street.png"))
    page.locator(".tc-use").tap()
    page.wait_for_timeout(500)
    check(dialogue_open(page), "the A button reads the bakery's plate")
    page.wait_for_timeout(2800)  # the first page typed out
    shots.append(shot(page, "phone-nl-sign.png"))
    for _ in range(6):
        if not dialogue_open(page):
            break
        page.locator(".tc-use").tap()
        page.wait_for_timeout(500)
    check(not errors, f"no page errors {errors}")
    ctx.close()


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
                desktop(browser, origin, outside, shots)
                phone(browser, origin, outside, shots, pw.devices["Pixel 7"])
            finally:
                browser.close()
    finally:
        httpd.shutdown()
    check(outside == [], f"no request left the origin {outside}")
    print("doors smoke passed; screenshots:")
    for s in shots:
        print("  " + s)


if __name__ == "__main__":
    main()
