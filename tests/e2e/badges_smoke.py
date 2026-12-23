"""Browser smoke test for badges and the library (DESIGN.md, Badges, certificates and the library), on
the built site (dist/, served under /nines/ like GitHub Pages), by real key presses and clicks. CI
runs it after the drip smoke test (same requirements.txt). By hand, after `npm run build`, under
the memory cap from AGENTS.md:

  timeout -s KILL 900 systemd-run --user --scope -q -p MemoryMax=1500M -p MemorySwapMax=0 \\
    uv run -q --with-requirements tests/e2e/requirements.txt python -u tests/e2e/badges_smoke.py [screenshot-dir]

Twice, on a desktop window in English and on an emulated Pixel 7 in Dutch, from a save in front of
the library in Junior Village:

  1. into the library; the Shell Scout study desk: its four pages, and the last one opens the exam
     (the save's `studied`);
  2. Willemijn offers the exam; the battle overlay plays it to a win with the best answers; the
     save has the badge, its money and its XP (a format-8 save: its certs became badges);
  3. the menu's Badges screen: one badge in colour, the rest as silhouettes;
  4. the Linux bookcase: a book card (The Linux Command Line), and the magazine table.

Screenshots of each step. It fails on any request that leaves the origin and on any page error.
"""

from __future__ import annotations

import json
import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from playwright.sync_api import Page, sync_playwright  # noqa: E402

from battle_smoke import card_ids, cont, order_by_keys, pick_by_click, press_until_overlay, send_by_keys  # noqa: E402
from smoke import BASE, DIST, Grid, Player, menu_keys, serve, through_door, PAST_INTRO  # noqa: E402
from drip_smoke import check, game_save, panel_open, read_dialogue  # noqa: E402

SHOTS = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).resolve().parents[2] / "test-results"
CHROME = os.environ.get("CHROME")
JUNIOR = ["disk-full", "service-down", "broken-pipeline"]

# Shell Scout's best answers, by a card each round shows (content/quests/exam-shell-scout/battle.yaml)
SHELL_SCOUT = {
    "others": ["others"],
    "status": ["status"],
    "open": ["open"],
    "backup": ["backup", "edit", "check", "restart", "verify"],
    "right": ["right"],
}


def save_json(locale: str) -> str:
    game = {
        "locale": locale,
        "money": 100,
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
        "unlock": None,
        "certs": [],
        "studied": [],
        "titles": [],
        "player": {"map": "junior-village", "x": 17, "y": 33, "facing": "up"},
    }
    return json.dumps({"format": "nines-save", "version": 8, "game": game})


def shot(page: Page, prefix: str, name: str, shots: list[str]) -> None:
    SHOTS.mkdir(parents=True, exist_ok=True)
    path = SHOTS / f"{prefix}-{name}"
    page.screenshot(path=str(path))
    print(f"  shot {path}")
    shots.append(str(path))


def use(page: Page, p: Player, grid: Grid, name: str) -> None:
    spot, facing = grid.stand_by(name, p.pos)
    p.go_to(grid, spot)
    p.face(facing)
    page.keyboard.press("Enter")
    page.wait_for_timeout(800)


def open_menu_entry(page: Page, entry: str) -> None:
    """The HUD's menu icon (top right of the band), then an entry by name (smoke.py MENU, menu_keys)."""
    box = page.locator("canvas").bounding_box()
    scale = box["width"] / 240
    page.mouse.click(box["x"] + (240 - 2 * 14 - 2 + 7) * scale, box["y"] + 6 * scale)
    page.wait_for_timeout(400)
    for key in menu_keys(entry):
        page.keyboard.press(key)
        page.wait_for_timeout(120)
    page.keyboard.press("Enter")
    page.wait_for_timeout(700)


def play(page: Page, prefix: str, dutch: bool, shots: list[str]) -> None:
    village = Grid("junior-village")
    p = Player(page, "junior-village", (17, 33), "up")
    page.wait_for_timeout(500)
    shot(page, prefix, "library-outside.png", shots)

    print(f"{prefix}: into the library, the Shell Scout study")
    through_door(page, p, village, "library-door", "library", (7, 8), "up")
    lib = Grid("library")
    page.wait_for_timeout(600)
    shot(page, prefix, "library-inside.png", shots)
    use(page, p, lib, "study-shell-scout")
    check(panel_open(page), "the study desk opens the study")
    check(game_save(page)["studied"] == [], "not studied before the last page")
    for _ in range(3):  # the › button has the focus: pages 2, 3 and 4
        page.keyboard.press("Enter")
        page.wait_for_timeout(350)
    page.wait_for_function("() => JSON.parse(localStorage.getItem('nines.save')).game.studied.includes('shell-scout')", timeout=5000)
    check(True, "the last page of the study opens the exam (saved)")
    shot(page, prefix, "study-last-page.png", shots)
    page.keyboard.press("Escape")
    page.wait_for_timeout(500)

    print(f"{prefix}: Willemijn's exam")
    spot, facing = lib.stand_by("npc-1", p.pos)
    p.go_to(lib, spot)
    p.face(facing)
    money = game_save(page)["money"]
    press_until_overlay(page)
    title = page.locator(".nb-title").inner_text()
    check(("Examen" if dutch else "Exam") in title and "Willemijn" in title, f"the exam's header: {title}")
    rounds = 0
    while page.locator(".nb-answer [data-id]").count() > 0:
        rounds += 1
        ids = card_ids(page)
        ans = next(v for k, v in SHELL_SCOUT.items() if k in ids)
        if len(ans) > 1:
            order_by_keys(page, ans)
        else:
            pick_by_click(page, ans[0])
        if rounds == 1:
            shot(page, prefix, "exam-round.png", shots)
        send_by_keys(page)
        cont(page)
    check(rounds == 5, "five rounds played")
    page.wait_for_selector(".nb-end:not([hidden])")
    shot(page, prefix, "exam-won.png", shots)
    page.keyboard.press("Enter")
    page.wait_for_timeout(500)
    read_dialogue(page)  # Willemijn's done lines
    g = game_save(page)
    check(g["badges"] == ["shell-scout"], f"the badge is in the save {g['badges']}")
    check(g["quests"].get("exam-shell-scout") == "done", "the exam is done")
    check(g["money"] == money + 150 and g["xp"].get("linux") == 30, f"€150 and 30 XP: {g['money']} {g['xp']}")

    print(f"{prefix}: the Badges screen")
    open_menu_entry(page, "badges")
    check(panel_open(page), "the menu's Badges entry opens the screen")
    shot(page, prefix, "badges.png", shots)
    page.keyboard.press("ArrowRight")  # the next badge: a silhouette with where to get it
    page.wait_for_timeout(300)
    shot(page, prefix, "badges-silhouette.png", shots)
    page.keyboard.press("Escape")
    page.wait_for_timeout(500)

    print(f"{prefix}: the Linux bookcase and the magazine table")
    use(page, p, lib, "bookcase-linux")
    check(panel_open(page), "the bookcase opens its further reading")
    shot(page, prefix, "bookcase-linux.png", shots)
    page.keyboard.press("Escape")
    page.wait_for_timeout(500)
    use(page, p, lib, "magazines")
    check(panel_open(page), "the magazine table opens")
    shot(page, prefix, "magazines.png", shots)
    page.keyboard.press("Escape")
    page.wait_for_timeout(400)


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
                for prefix, locale, device in [("desktop", "en", None), ("phone", "nl", pw.devices["Pixel 7"])]:
                    ctx = browser.new_context(**device) if device else browser.new_context(viewport={"width": 1280, "height": 800})
                    ctx.add_init_script(PAST_INTRO)
                    ctx.add_init_script(
                        f"if (!sessionStorage.getItem('seeded')) {{ localStorage.setItem('nines.save', {json.dumps(save_json(locale))}); sessionStorage.setItem('seeded', '1'); }}"
                    )
                    page = ctx.new_page()
                    page.on("request", lambda r: None if r.url.startswith(origin) or r.url.startswith(("data:", "blob:")) else outside.append(r.url))
                    errors: list[str] = []
                    page.on("pageerror", lambda e: errors.append(str(e)))
                    page.goto(origin + BASE + "index.html")
                    page.wait_for_selector("canvas")
                    page.wait_for_timeout(1500)
                    play(page, prefix, locale == "nl", shots)
                    check(not errors, f"no page errors {errors}")
                    ctx.close()
            finally:
                browser.close()
    finally:
        httpd.shutdown()
    check(outside == [], f"no request left the origin {outside}")
    print("badges smoke passed; screenshots:")
    for s in shots:
        print("  " + s)


if __name__ == "__main__":
    main()
