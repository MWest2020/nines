"""Browser check of the world map's first road (release flag worldMap; docs/explanation/world-map.md).

Builds the game with the flag on into test-results/preview-worldmap (never dist/) and checks it with
tools/check-dist.mjs, unless WORLDMAP_BUILD names a build already made (CI's). Then:

  1. from the east end of Junior Village's library lane, one step east walks onto Uplink Road;
  2. Tijs on his bench: a three-round street battle with one typed command (df -h), won;
  3. Hanneke, the Ops Leader (turn-based since M2, on the battle scene since 15 Dec 2026: her figure and the
     player's back, a box each, the message box with Next, the menu Answer / Backpack / Walk away): wrong answers
     until Confidence is out; the end screen has no Try again, only Head back, which says so and brings the
     player to Café Localhost, where Dewi says it happens to the best of us;
  4. Hanneke again: a coffee from the backpack (it takes the turn), a haiku hint (a token, a card struck out),
     then every answer right; her Resolve falls, she is knocked out in turn 7 or sooner; the quest pays, the
     Village Operator badge is in the save, and the road east runs on into Medior City;
  5. Medior City: Ingrid's interview on the plaza is an ordinary, turn-based battle; Marloes, the Delivery
     Leader, is won and gives the Release Captain badge; every battle the scene plays shows its opponent in a front
     figure of its own (tools/art/battle.mjs), never the walking figure scaled up;
  6. a phone in portrait: a typed round fits, and the line is typed and sent from the soft keyboard's Enter;
     Hanneke's fight on the battle scene in portrait: the lines, the menu, the cards and Send on screen;
  7. a fight from the address (a preview build only; docs/how-to/preview.md): ?battle=marloes opens her fight on a
     test save in memory, in front of the release hall, and the device's own save is not touched; ?backdrop= tries
     another backdrop; a name no fight has plays the ordinary game;
  8. production (dist/, the flag off): the same step east stays in the village, and dist/ names none of it.

No request leaves the page's origin. By hand, under the memory cap from AGENTS.md (after npm run build):

  timeout -s KILL 900 systemd-run --user --scope -q -p MemoryMax=1500M -p MemorySwapMax=0 \\
    uv run -q --with-requirements tests/e2e/requirements.txt python -u tests/e2e/worldmap_smoke.py [screenshot-dir]
"""

from __future__ import annotations

import json
import os
import re
import subprocess
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from playwright.sync_api import Page, sync_playwright  # noqa: E402

from smoke import BASE, DIST, ROOT, Grid, PAST_INTRO  # noqa: E402
from observatory_smoke import serve_preview  # noqa: E402

SHOTS = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "test-results" / "worldmap-shots"
OUT = Path(os.environ["WORLDMAP_BUILD"]) if os.environ.get("WORLDMAP_BUILD") else ROOT / "test-results" / "preview-worldmap"
OUTSIDE: list[str] = []
ERRORS: list[str] = []

# the best cards (their ids), the right order and a right line per typed round (by a word of its question)
BEST = {"df", "exec", "link", "dns", "status", "chown", "rotate", "talk", "quarantine", "lockfile", "multistage", "split", "readiness"}
ORDERS = [["ack", "change", "rollback", "confirm", "writeup"], ["lint", "build", "staging", "smoke", "prod"]]
LINES = {"filesystem": "df -h", "IP address": "ip a", "journal": "journalctl -n 50 -u nginx", "dropping": "sudo systemctl reload nginx", "8080": "ss -pltn", "a1b2c3d": "git revert a1b2c3d", "100 log lines": "docker logs --tail 100 shop-api", "previous version": "kubectl rollout undo deployment/shop-api"}
VILLAGE = {"disk-full": "done", "service-down": "done", "broken-pipeline": "done"}


def check(cond: bool, what: str) -> None:
    if not cond:
        raise AssertionError(what)
    print(f"  ok  {what}")


def build() -> None:
    env = {k: v for k, v in os.environ.items() if not k.startswith("NINES_")}
    # a preview build (NINES_PREVIEW), as CI's: it opens a fight from the address
    subprocess.run(["npx", "vite", "build", "--outDir", str(OUT), "--emptyOutDir", "--logLevel", "warn"], cwd=ROOT, env={**env, "NINES_RELEASE": "worldMap", "NINES_PREVIEW": "worldMap"}, check=True)


def save_json(map_id: str, x: int, y: int, facing: str, quests: dict | None = None, **extra) -> str:
    if extra:
        # a format-14 save: the backpack, tokens, the towns walked into
        game = {
            "locale": "en", "money": 0, "xp": {}, "quests": quests or {"disk-full": "done"}, "items": [], "flags": {}, "tech_debt": 0,
            "seed": 4242, "ticks": 3, "claimed": [], "tokens": 3, "hints": {}, "path": None, "intro": "done",
            "lastTown": "junior", "visited": ["junior"], "bag": {}, "earlyPlayer": True,
            "player": {"map": map_id, "x": x, "y": y, "facing": facing}, **extra,
        }
        return json.dumps({"format": "nines-save", "version": 14, "game": game})
    game = {
        "locale": "en",
        "money": 0,
        "xp": {},
        "quests": quests or {"disk-full": "done"},
        "items": [],
        "flags": {},
        "tech_debt": 0,
        "seed": 4242,
        "ticks": 3,
        "claimed": [],
        "player": {"map": map_id, "x": x, "y": y, "facing": facing},
    }
    return json.dumps({"format": "nines-save", "version": 2, "game": game})


def open_game(browser, origin: str, save: str, phone: bool = False) -> Page:
    opts = {"viewport": {"width": 393, "height": 851}, "is_mobile": True, "has_touch": True, "device_scale_factor": 2} if phone else {"viewport": {"width": 1280, "height": 800}}
    ctx = browser.new_context(locale="en-US", **opts)
    ctx.add_init_script(PAST_INTRO)
    ctx.add_init_script(f"try {{ if (!sessionStorage.getItem('seeded')) {{ localStorage.setItem('nines.save', {json.dumps(save)}); sessionStorage.setItem('seeded', '1'); }} }} catch (e) {{}}")
    ctx.on("request", lambda r: OUTSIDE.append(r.url) if not r.url.startswith("http://127.0.0.1:") and not r.url.startswith(("data:", "blob:")) else None)
    page = ctx.new_page()
    page.on("pageerror", lambda e: ERRORS.append(str(e)))
    page.goto(origin + BASE)
    page.wait_for_timeout(2500)
    return page


def game(page: Page) -> dict:
    return json.loads(page.evaluate("localStorage.getItem('nines.save')"))["game"]


def step(page: Page, key: str) -> None:
    page.keyboard.down(key)
    page.wait_for_timeout(180)
    page.keyboard.up(key)
    page.wait_for_timeout(1500)


def next_to(grid: Grid, slot: str) -> tuple[int, int, str]:
    """The tile in front of an NPC's slot (below it, else left, right or above) and the facing towards it."""
    _, x, y = grid.objects[slot]
    for (dx, dy), facing in (((0, 1), "up"), ((-1, 0), "right"), ((1, 0), "left"), ((0, -1), "down")):
        if grid.free((x + dx, y + dy), (x + dx, y + dy)):
            return x + dx, y + dy, facing
    raise AssertionError(f"no free tile next to {slot}")


def talk_until_battle(page: Page) -> None:
    for _ in range(25):
        if page.locator(".nb-battle").count() > 0:
            return
        page.keyboard.press("Enter")
        page.wait_for_timeout(350)
    raise AssertionError("the battle overlay did not open")


def question(page: Page) -> str:
    # the battle scene shows the question over the cards; the war room's transcript has it as the last bubble
    if page.locator(".nbs-question").count() > 0:
        return page.locator(".nbs-question").inner_text()
    return page.locator(".nb-them .nb-bubble").last.inner_text()


def lines(page: Page) -> int:
    """The battle scene's message box: tap Next until the lines are told (a tap on a typing line shows it whole)."""
    n = 0
    while page.locator("[data-action='next']:visible").count() > 0 and n < 200:
        page.locator("[data-action='next']").click()
        page.wait_for_timeout(40)
        n += 1
    check(n < 200, "the message box runs out of lines")
    return n


def answered(page: Page) -> None:
    """After Send: the war room's Continue, or the battle scene's first line."""
    page.wait_for_selector("[data-action='continue'], [data-action='next']:visible")


def act(page: Page) -> None:
    """A turn-based fight's act phase (the turn layer): pick Answer, so the cards (or the prompt) show."""
    lines(page)
    if page.locator("[data-action='answer']").count() > 0:
        page.locator("[data-action='answer']").click()
        page.wait_for_timeout(120)


def answer(page: Page, right: bool) -> str:
    """Answer the round on screen, right or wrong; returns what kind of round it was."""
    act(page)
    if page.locator("input.nb-cmd").count() > 0:
        q = question(page)
        line = next((v for k, v in LINES.items() if k in q), None) if right else "cat /var/log/syslog"
        if right:
            check(line is not None, f"a right line for: {' '.join(q.split())[:60]}")
        page.locator("input.nb-cmd").fill(line)
        page.keyboard.press("Enter")
        answered(page)
        return "command"
    ids = page.locator(".nb-answer [data-id]").evaluate_all("els => els.map(e => e.dataset.id)")
    order = next((o for o in ORDERS if o[0] in ids), None)
    if order:
        if right:
            for i, want in enumerate(order):
                cur = page.locator(".nb-answer [data-id]").evaluate_all("els => els.map(e => e.dataset.id)")
                j = cur.index(want)
                if j == i:
                    continue
                page.locator(f"li[data-id='{want}']").focus()
                page.keyboard.press("Space")
                for _ in range(j - i):
                    page.keyboard.press("ArrowUp")
                page.keyboard.press("Space")
    else:
        pick = next(i for i in ids if (i in BEST) == right)
        page.locator(f".nb-answer [data-id='{pick}']").click()
    page.locator("[data-action='send']").click()
    answered(page)
    return "order" if order else "cards"


def fight(page: Page, right: bool, shots: dict[str, str] | None = None) -> int:
    rounds = 0
    while page.locator(".nb-end:not([hidden])").count() == 0:
        # a quicker opponent's move that ended the fight: Continue to the end
        if page.locator("[data-action='continue']").count() > 0:
            page.locator("[data-action='continue']").click()
            page.wait_for_timeout(150)
            continue
        # the battle scene: the lines after an answer, a quicker opponent's move, the fight's end
        if lines(page) > 0:
            continue
        rounds += 1
        if shots and rounds in shots and shots[rounds].startswith("before"):
            page.screenshot(path=str(SHOTS / shots[rounds].split(":", 1)[1]))
        answer(page, right)
        if shots and rounds in shots and shots[rounds].startswith("after"):
            page.wait_for_timeout(250)  # the damage pops over the plate
            page.screenshot(path=str(SHOTS / shots[rounds].split(":", 1)[1]))
        if page.locator("[data-action='continue']").count() > 0:
            page.locator("[data-action='continue']").click()
            page.wait_for_timeout(150)
    return rounds


def onto_the_road(browser, origin: str) -> None:
    village = Grid("junior-village")
    _, x, y = village.objects["uplink-road"]
    page = open_game(browser, origin, save_json("junior-village", x, y, "right"))
    step(page, "ArrowRight")
    step(page, "ArrowRight")
    check(game(page)["player"]["map"] == "uplink-road", "one step east from the library lane is Uplink Road")
    page.screenshot(path=str(SHOTS / "01-uplink-road.png"))
    page.context.close()


def tijs(browser, origin: str) -> None:
    road = Grid("uplink-road")
    x, y, facing = next_to(road, "npc-1")
    page = open_game(browser, origin, save_json("uplink-road", x, y, facing))
    talk_until_battle(page)
    check(page.locator(".nb-title").inner_text().startswith("Meeting · Tijs"), "Tijs's battle opens")
    check(page.locator(".nbs-arena").count() == 0 and page.locator(".nb-scene").count() == 1, "a street battle keeps the war room")
    rounds = fight(page, True, {2: "before:02-tijs-command.png"})
    check(rounds == 3, "three rounds")
    check("You held your ground" in page.locator(".nb-end").inner_text(), "Tijs's battle is won")
    check(game(page)["quests"].get("uplink-tijs") == "done", "the save has it")
    page.context.close()


def hanneke_lost(browser, origin: str) -> None:
    road = Grid("uplink-road")
    x, y, facing = next_to(road, "npc-3")
    page = open_game(browser, origin, save_json("uplink-road", x, y, facing, VILLAGE))
    talk_until_battle(page)
    title = page.locator(".nb-title").inner_text()
    check(title.startswith("Tech Leader · Hanneke"), f"the header says Tech Leader: {title}")
    # the battle scene (DESIGN.md, The battle scene): her own figure, the player's back, a box each
    check(page.locator(".nbs-arena .nbs-front").count() == 1 and page.locator(".nbs-arena canvas.nbs-back").count() == 1, "the battle scene: her figure and the player's back")
    check(page.locator(".nbs-box-foe .nbs-name").inner_text() == "Hanneke" and "Lvl 12" in page.locator(".nbs-box-foe").inner_text(), "her box: name and level")
    check(page.locator(".nbs-box-foe .nbs-label").inner_text() == "Resolve", "her meter is Resolve")
    check("160 / 160" in page.locator(".nbs-box-me").inner_text(), "the player's box writes Confidence as numbers")
    check(page.locator(".nbs-box-me .nbs-passmark").is_hidden(), "no pass mark on the player's box")
    page.screenshot(path=str(SHOTS / "03a-hanneke-scene.png"))
    first = page.locator(".nbs-live").inner_text()
    check(first != "", f"the line is in the live region for screen readers: {first[:60]}")
    # Enter shows the rest of a typing line, then the next line; the live region follows
    for _ in range(3):
        page.keyboard.press("Enter")
        page.wait_for_timeout(80)
    check(page.locator(".nbs-live").inner_text() != first, "Enter goes on to the next line, and the live region says it")
    lines(page)
    # her fight is the save's first Tech Leader fight: the knock-out rule is said, once, and nothing about misses
    said = page.locator(".nb-log").text_content() or ""
    check("down to 0 before your Confidence runs out" in said and "forgiven" not in said, "the knock-out rule is said at the start of a first leader fight")
    check(page.locator(".nb-actions-row [data-action]").evaluate_all("els => els.map(e => e.dataset.action)") == ["answer", "backpack", "walk-away"], "a turn: Answer, Backpack, Walk away")
    check(page.evaluate("document.activeElement.dataset.action") == "answer", "the menu has the keyboard: Answer first")
    page.screenshot(path=str(SHOTS / "03-hanneke-opens.png"))
    rounds = fight(page, False, {2: "after:03b-hanneke-move.png"})
    check(rounds <= 5, f"out of confidence after {rounds} wrong answers")
    end = page.locator(".nb-end").inner_text()
    check("Out of confidence." in end, "the end screen says out of confidence")
    check(page.locator("[data-action='retry']").count() == 0, "no Try again on the spot")
    check(page.locator("[data-action='retreat']").is_visible(), "Head back")
    page.screenshot(path=str(SHOTS / "04-hanneke-lost.png"))
    page.locator("[data-action='retreat']").click()
    page.wait_for_timeout(800)
    page.screenshot(path=str(SHOTS / "05-head-back.png"))
    page.keyboard.press("Enter")
    page.wait_for_timeout(600)
    page.screenshot(path=str(SHOTS / "06-to-the-cafe.png"))
    # the line has pages; then the trip, and in the café Dewi's word
    for _ in range(6):
        if game(page)["player"]["map"] == "cafe-localhost":
            break
        page.keyboard.press("Enter")
        page.wait_for_timeout(900)
    page.wait_for_timeout(1500)
    page.screenshot(path=str(SHOTS / "06b-dewi-in-the-cafe.png"))
    for _ in range(3):
        page.keyboard.press("Enter")
        page.wait_for_timeout(600)
    g = game(page)
    cafe = Grid("cafe-localhost")
    _, cx, cy = cafe.objects["entrance"]
    check(g["player"]["map"] == "cafe-localhost" and (g["player"]["x"], g["player"]["y"]) == (cx, cy), f"in Café Localhost: {g['player']}")
    check(g["quests"].get("uplink-leader") == "active" and g["money"] == 0, "nothing lost, nothing paid")
    page.context.close()


def hanneke_won(browser, origin: str) -> None:
    road = Grid("uplink-road")
    x, y, facing = next_to(road, "npc-3")
    page = open_game(browser, origin, save_json("uplink-road", x, y, facing, {**VILLAGE, "uplink-leader": "active"}, bag={"coffee": 2}, tokens=3))
    talk_until_battle(page)
    lines(page)
    # the backpack: a haiku hint first (a token, no turn spent), then a coffee (the turn)
    page.locator("[data-action='backpack']").click()
    page.wait_for_timeout(150)
    page.screenshot(path=str(SHOTS / "07a-backpack.png"))
    page.locator("[data-action='haiku']").click()
    page.wait_for_timeout(200)
    check(page.locator(".nb-haiku").count() == 1, "a haiku hint in the transcript")
    check(page.locator(".nb-card.nb-struck").count() == 1, "it struck out one card")
    page.screenshot(path=str(SHOTS / "07b-haiku.png"))
    check(game(page)["tokens"] == 2, "it cost one token")
    lines(page)
    page.locator("[data-action='back']").click()
    page.locator("[data-action='backpack']").click()
    page.locator("[data-action='coffee']").click()
    answered(page)
    check(game(page)["bag"].get("coffee") == 1, "a coffee left the backpack")
    page.screenshot(path=str(SHOTS / "07c-coffee.png"))
    if page.locator("[data-action='continue']").count() > 0:
        page.locator("[data-action='continue']").click()
    rounds = fight(page, True, {2: "before:07-hanneke-command.png", 3: "after:08-hanneke-phase.png", 4: "after:09-hanneke-damage.png"})
    check(rounds == 6, f"knocked out after {rounds} answers (a perfect play: 6)")
    log = page.evaluate("() => document.querySelector('.nb-end').innerText")
    check("out of Resolve" in log, "the end screen says the leader is out of Resolve")
    page.screenshot(path=str(SHOTS / "10-hanneke-won.png"))
    g = game(page)
    check(g["quests"].get("uplink-leader") == "done", "the quest is done")
    check("village-operator" in g.get("badges", []), f"the badge is in the save: {g.get('badges')}")
    check(g["money"] == 240, f"it paid €300 less a hint's 20%: {g['money']}")
    page.locator("[data-action='close']").click()
    page.wait_for_timeout(600)
    for _ in range(4):
        page.keyboard.press("Enter")
        page.wait_for_timeout(500)
    # on east, past the lifted barrier, into Medior City
    road = Grid("uplink-road")
    _, ex, ey = road.objects["to-medior-1"]
    after = json.dumps({"format": "nines-save", "version": 14, "game": {**game(page), "player": {"map": "uplink-road", "x": ex - 1, "y": ey, "facing": "right"}}})
    page.context.close()
    page = open_game(browser, origin, after)
    step(page, "ArrowRight")
    step(page, "ArrowRight")
    g = game(page)
    check(g["player"]["map"] == "medior-city", f"Uplink Road runs on into Medior City: {g['player']}")
    check(g["lastTown"] == "medior" and "medior" in g["visited"], "Medior City is the last town and visited")
    page.screenshot(path=str(SHOTS / "10b-medior-city.png"))
    page.context.close()


def medior(browser, origin: str) -> None:
    city = Grid("medior-city")
    done = {**VILLAGE, "uplink-leader": "done"}
    x, y, facing = next_to(city, "npc-10")
    page = open_game(browser, origin, save_json("medior-city", x, y, facing, done, lastTown="medior", visited=["junior", "medior"], badges=["village-operator"]))
    talk_until_battle(page)
    check(page.locator(".nb-title").inner_text().startswith("Whiteboard interview · Ingrid"), "Ingrid's interview opens on the plaza")
    check(page.locator("[data-action='answer']").count() == 1, "an interview is turn-based too")
    check(page.locator(".nbs-arena .nbs-front").count() == 1 and "Doubt" in page.locator(".nbs-box-foe").inner_text(), "an interview plays on the battle scene, Ingrid's own figure")
    page.screenshot(path=str(SHOTS / "13-ingrid-plaza.png"))
    page.keyboard.press("Escape")
    page.wait_for_timeout(600)
    page.context.close()
    x, y, facing = next_to(city, "npc-11")
    page = open_game(browser, origin, save_json("medior-city", x, y, facing, {**done, "rate-limiter-interview": "done"}, lastTown="medior", visited=["junior", "medior"]))
    talk_until_battle(page)
    check(page.locator(".nb-title").inner_text().startswith("Tech Leader · Marloes"), "Marloes's fight opens")
    # Hanneke is beaten in this save: a second leader fight does not say the knock-out rule again (Mark, 17 Dec 2026)
    lines(page)
    check("down to 0" not in (page.locator(".nb-log").text_content() or ""), "Marloes, the second leader: no rule line")
    page.screenshot(path=str(SHOTS / "14-marloes-opens.png"))
    rounds = fight(page, True, {3: "before:15-marloes-order.png", 5: "after:16-marloes-command.png"})
    check(rounds <= 8, f"Marloes is knocked out after {rounds} answers")
    page.screenshot(path=str(SHOTS / "17-marloes-won.png"))
    g = game(page)
    check(g["quests"].get("medior-leader") == "done" and "release-captain" in g["badges"], "the Release Captain badge")
    page.context.close()


def scene_battles() -> list[tuple[str, str]]:
    """Every battle the scene plays in this build (a Tech Leader's fight, an interview, or one with its own turns
    block) and its giver: quests behind another release flag than worldMap are not in the build."""
    import re

    out = []
    for q in sorted((ROOT / "content" / "quests").iterdir()):
        spec = q / "battle.yaml"
        if not spec.exists():
            continue
        text = spec.read_text()
        if not re.search(r"^(kind:\s*[\"']?(design|leader)[\"']?\s*(#.*)?$|turns:\s*(#.*)?$)", text, re.M):
            continue
        quest = (q / "quest.yaml").read_text()
        def field(name: str) -> str:
            m = re.search(rf"^{name}:\s*[\"']?([^\s\"'#]+)", quest, re.M)
            return m.group(1) if m else ""

        if field("release") not in ("", "worldMap"):
            continue
        qid, giver = field("id"), field("giver")
        check(qid != "" and giver != "", f"{q.name}: an id and a giver")
        out.append((qid, giver))
    return out


def figures(browser, origin: str) -> None:
    """Every opponent on the battle scene stands there in its own front figure, never its walking one scaled up."""
    battles = scene_battles()
    check(len(battles) >= 12, f"{len(battles)} battles play on the scene")
    for n, (quest, npc) in enumerate(battles):
        page = open_game(browser, origin, save_json("junior-village", 19, 15, "down", VILLAGE))
        try:
            page.evaluate(f"void ninesOpen('battle', {json.dumps(quest)})")
            page.wait_for_selector(".nbs-arena .nbs-fig-foe", timeout=8000)
            page.wait_for_timeout(300)
            front = page.locator(".nbs-arena .nbs-fig-foe img.nbs-front")
            check(front.count() == 1 and page.locator(".nbs-arena .nbs-walker").count() == 0, f"{quest}: {npc} in a front figure of their own")
            front.evaluate("img => img.decode()")
            size = front.evaluate("img => [img.naturalWidth, img.naturalHeight, img.getBoundingClientRect().height]")
            check(size[:2] == [40, 48] and size[2] >= 96, f"{quest}: the figure is 40 x 48, shown at least twice its size ({size[2]:.0f} px tall)")
            page.wait_for_timeout(900)
            page.screenshot(path=str(SHOTS / f"20-figure-{n:02d}-{npc}.png"))
        finally:
            page.context.close()


def phone(browser, origin: str) -> None:
    road = Grid("uplink-road")
    x, y, facing = next_to(road, "npc-1")
    page = open_game(browser, origin, save_json("uplink-road", x, y, facing), phone=True)
    talk_until_battle(page)
    answer(page, True)
    page.locator("[data-action='continue']").click()
    page.wait_for_selector("input.nb-cmd")
    box = page.locator("input.nb-cmd").bounding_box()
    send = page.locator("[data-action='send']").bounding_box()
    check(box is not None and box["width"] > 200 and box["height"] >= 40, f"the command line fits a phone: {box}")
    check(send is not None and send["y"] + send["height"] <= 851, "Send is on screen")
    page.locator("input.nb-cmd").tap()
    page.keyboard.type("df -h")
    page.screenshot(path=str(SHOTS / "11-phone-command.png"))
    page.keyboard.press("Enter")
    page.wait_for_selector("[data-action='continue']")
    check("Spot on" in page.locator(".nb-note").last.inner_text() or "✓" in page.locator(".nb-note").last.inner_text(), "the typed line is right")
    page.context.close()


def phone_scene(browser, origin: str) -> None:
    """Hanneke's fight on the battle scene on a phone, upright and turned: lines, menu, cards and Send on screen."""
    road = Grid("uplink-road")
    x, y, facing = next_to(road, "npc-3")
    page = open_game(browser, origin, save_json("uplink-road", x, y, facing, VILLAGE), phone=True)
    # reduced motion: every line is there at once, nothing types
    page.emulate_media(reduced_motion="reduce")
    talk_until_battle(page)
    page.wait_for_timeout(100)
    check(page.locator(".nbs-msg.nbs-typing").count() == 0 and page.locator(".nbs-msg-text").inner_text() != "", "reduced motion: the line is whole at once")
    def on_screen(sel: str, name: str, size: dict) -> None:
        b = page.locator(sel).bounding_box()
        check(b is not None and b["x"] >= 0 and b["y"] >= 0 and b["x"] + b["width"] <= size["width"] + 1 and b["y"] + b["height"] <= size["height"] + 1, f"{name}: {sel} on screen: {b}")

    for name, size in (("portrait", {"width": 393, "height": 851}), ("landscape", {"width": 851, "height": 393})):
        page.set_viewport_size(size)
        page.wait_for_timeout(400)
        if page.locator("[data-action='next']:visible").count() == 0:
            # a line on screen in this size too: a coffee-less backpack and back is no line; answer wrong once
            page.locator("[data-action='answer']").click()
            page.wait_for_timeout(150)
            answer(page, False)
        for sel in (".nbs-msg", "[data-action='next']", ".nbs-box-foe", ".nbs-box-me", ".nbs-back"):
            on_screen(sel, name, size)
        lines(page)
        menu = page.locator(".nbs-menu").bounding_box()
        check(menu is not None and menu["y"] + menu["height"] <= size["height"] and menu["x"] + menu["width"] <= size["width"], f"{name}: the menu is on screen: {menu}")
        fig = page.locator(".nbs-front").bounding_box()
        check(fig is not None and fig["height"] >= 96, f"{name}: her figure at a readable size: {fig}")
        page.screenshot(path=str(SHOTS / f"18-phone-scene-{name}.png"))
        page.locator("[data-action='answer']").click()
        page.wait_for_timeout(200)
        send = page.locator("[data-action='send']").bounding_box()
        check(send is not None and send["y"] + send["height"] <= size["height"], f"{name}: Send is on screen: {send}")
        page.screenshot(path=str(SHOTS / f"19-phone-cards-{name}.png"))
        page.locator("[data-action='back']").click()
        page.wait_for_timeout(150)
    page.context.close()


def battle_link(browser, origin: str) -> None:
    """A fight straight from the address: a test save in memory, the device's own save untouched."""
    own = save_json("junior-village", 19, 15, "down", VILLAGE)
    for query, backdrop in (("?battle=marloes", "delivery"), ("?battle=selin&backdrop=deploy", "deploy"), ("?battle=hanneke", "ops")):
        ctx = browser.new_context(locale="en-US", viewport={"width": 1280, "height": 800})
        ctx.add_init_script(f"try {{ if (!sessionStorage.getItem('seeded')) {{ localStorage.setItem('nines.save', {json.dumps(own)}); sessionStorage.setItem('seeded', '1'); }} }} catch (e) {{}}")
        ctx.on("request", lambda r: OUTSIDE.append(r.url) if not r.url.startswith("http://127.0.0.1:") and not r.url.startswith(("data:", "blob:")) else None)
        page = ctx.new_page()
        page.on("pageerror", lambda e: ERRORS.append(str(e)))
        try:
            page.goto(origin + BASE + query)
            # 20 s: a loaded CI runner once took longer than 10 s to open the fight
            page.wait_for_selector(".nbs-arena .nbs-fig-foe", timeout=20000)
            page.wait_for_timeout(1200)
            check(page.locator(f".nbs-arena[data-backdrop='{backdrop}']").count() == 1, f"{query}: the fight opens at once, in front of the {backdrop} backdrop")
            check(page.locator(".nbs-bd-blink, .nbs-bd-drift").count() >= 1, f"{query}: the backdrop has a layer that moves")
            page.screenshot(path=str(SHOTS / f"30-link-{backdrop}.png"))
            check(page.evaluate("localStorage.getItem('nines.save')") == own, f"{query}: the device's own save is not touched")
        finally:
            ctx.close()
    # a new test save each visit, with a seed of its own: the 3 AM page (a 1-in-5 roll on the first map) never takes
    # the fight's place (it did, and the fight never opened: CI's one time-out here)
    for n in range(8):
        ctx = browser.new_context(locale="en-US", viewport={"width": 360, "height": 640}, is_mobile=True, has_touch=True)
        page = ctx.new_page()
        page.on("pageerror", lambda e: ERRORS.append(str(e)))
        try:
            page.goto(origin + BASE + "?battle=hanneke")
            page.wait_for_selector(".nb-battle .nb-title", timeout=20000)
            title = page.locator(".nb-battle .nb-title").inner_text()
            check(title.startswith("Tech Leader · Hanneke"), f"visit {n + 1}: the link's own fight opens, not another: {title}")
        finally:
            ctx.close()
    page = open_game(browser, origin, own)
    try:
        page.goto(origin + BASE + "?battle=nobody")
        page.wait_for_timeout(2500)
        check(page.locator(".nb-battle").count() == 0 and game(page)["player"]["map"] == "junior-village", "?battle= with a name no fight has: the ordinary game")
    finally:
        page.context.close()


# the most a panel may leave empty under its last row (Send and Back, a margin and the plate's own padding)
DEAD_SPACE = 32
PANEL_GAP = """() => {
  const b = document.querySelector('.nbs-bottom');
  if (!b) return null;
  const box = b.getBoundingClientRect();
  let last = box.top;
  for (const e of b.querySelectorAll('button, .nb-card, .nbs-question, p, li, input')) {
    const r = e.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) continue;
    last = Math.max(last, Math.min(r.bottom, box.bottom));
  }
  return { gap: Math.round(box.bottom - last), panel: Math.round(box.height), scene: Math.round(document.querySelector('.nbs-arena').getBoundingClientRect().height) };
}"""


def moves_grid(browser, origin: str) -> None:
    """Mark's mail of 16 Dec 2026 on the scene: no generic prompt after the question, the moves two by two, the
    figures' outline a pixel thicker; on a small phone and on a laptop alike."""
    sizes = (("phone", {"width": 360, "height": 640}, True), ("desktop", {"width": 1280, "height": 800}, False))
    # Hanneke's first question, and Marloes's, whose moves are the longest (five lines in half a phone)
    for (fight, asked), (size, vp, mobile) in [(f, z) for f in (("hanneke", "look first?"), ("marloes", "merge conflict")) for z in sizes]:
        name = f"{fight} {size}"
        extra = {"is_mobile": True, "has_touch": True, "device_scale_factor": 2} if mobile else {}
        ctx = browser.new_context(locale="en-US", viewport=vp, **extra)
        ctx.on("request", lambda r: OUTSIDE.append(r.url) if not r.url.startswith("http://127.0.0.1:") and not r.url.startswith(("data:", "blob:")) else None)
        page = ctx.new_page()
        page.on("pageerror", lambda e: ERRORS.append(str(e)))
        page.emulate_media(reduced_motion="reduce")
        try:
            page.goto(origin + BASE + f"?battle={fight}")
            page.wait_for_selector(".nbs-arena .nbs-fig-foe", timeout=20000)
            told = lines(page)
            page.wait_for_selector(".nbs-menu")
            # 2-3 lines, then the fight (Mark, 17 Dec 2026): a link's test save has fought before, so no rule, no misses
            said = page.locator(".nb-log").text_content() or ""
            check(re.search(r"down to 0|forgiven|To pass", said) is None, f"{name}: the rule is not said again: {' '.join(said.split())[:160]}")
            check(told <= 4, f"{name}: a short opening ({told} taps on Next)")
            box = page.locator(".nbs-msg-text").inner_text()
            check(asked in box, f"{name}: the scenario's question waits in the message box")
            check(re.search(r"your move|what do you do", box, re.I) is None, f"{name}: no generic prompt after it: {' '.join(box.split())[:90]}")
            live = page.locator(".nbs-live").inner_text()
            check(asked in live and re.search(r"your move|what do you do", live, re.I) is None, f"{name}: the live region reads the question, and nothing after it")
            for who, var in (("foe", "--kf"), ("me", "--km")):
                k = page.locator(".nbs-arena").evaluate(f"e => getComputedStyle(e).getPropertyValue('{var}')")
                f = page.locator(f".nbs-fig-{who}").evaluate("e => getComputedStyle(e).filter")
                check(f.count("drop-shadow") == 4 and f"{int(k)}px 0px 0px" in f, f"{name}: the {who} figure's outline a pixel thicker, at its own scale ({k} px)")
            page.screenshot(path=str(SHOTS / f"40-moves-{fight}-{size}-menu.png"))
            page.locator("[data-action='answer']").click()
            page.wait_for_selector(".nb-answer .nb-card")
            page.evaluate("document.fonts.ready.then(() => 0)")
            page.wait_for_timeout(300)
            cards = page.locator(".nb-answer div.nb-cards .nb-card")
            n = cards.count()
            if n != 4:
                raise AssertionError(f"{name}: four moves, not {n}")
            b = [cards.nth(i).bounding_box() for i in range(n)]
            if None in b:
                raise AssertionError(f"{name}: every move has a box: {b}")
            check(abs(b[0]["y"] - b[1]["y"]) < 1 and abs(b[2]["y"] - b[3]["y"]) < 1 and b[2]["y"] >= b[0]["y"] + b[0]["height"] - 1, f"{name}: two by two, two rows that do not overlap")
            check(abs(b[0]["x"] - b[2]["x"]) < 1 and abs(b[1]["x"] - b[3]["x"]) < 1 and b[1]["x"] >= b[0]["x"] + b[0]["width"] - 1 and b[3]["x"] >= b[2]["x"] + b[2]["width"] - 1, f"{name}: two columns that do not overlap")
            check(abs(b[0]["width"] - b[1]["width"]) < 1, f"{name}: the columns are as wide as each other")
            for i, c in enumerate(b):
                check(c["x"] >= 0 and c["x"] + c["width"] <= vp["width"], f"{name}: move {i + 1} within the screen's width")
            # measured once the layout has settled (the font and the panel's last reflow)
            over = (
                "() => [...document.querySelectorAll('.nb-answer div.nb-cards .nb-card')].every(e => {"
                " const c = e.getBoundingClientRect(), r = document.createRange(); r.selectNodeContents(e.querySelector('.nb-card-text'));"
                " const t = [...r.getClientRects()];"
                " return e.scrollWidth <= e.clientWidth + 1 && t.every(x => x.left >= c.left && x.right <= c.right + 0.5 && x.bottom <= c.bottom + 0.5); })"
            )
            page.evaluate("document.fonts.ready.then(() => 0)")
            try:
                page.wait_for_function(over, timeout=3000)
            except Exception:
                pass
            sizes = cards.evaluate_all("els => els.map(e => { const r = document.createRange(); r.selectNodeContents(e.querySelector('.nb-card-text')); return [e.scrollWidth, e.clientWidth, Math.round(e.getBoundingClientRect().bottom - Math.max(...[...r.getClientRects()].map(x => x.bottom)))]; })")
            check(page.evaluate(over), f"{name}: no card's text runs out of it: {sizes}")
            check(page.evaluate("document.documentElement.scrollWidth <= window.innerWidth"), f"{name}: no sideways scroll")
            send = page.locator("[data-action='send']").bounding_box()
            if send is None:
                raise AssertionError(f"{name}: Send is there")
            check(send["y"] + send["height"] <= vp["height"] and send["x"] + send["width"] <= vp["width"], f"{name}: Send is on screen: {send}")
            check(b[0]["y"] + b[0]["height"] <= send["y"], f"{name}: the first row of moves is on screen above Send")
            # the second row may need the panel's scroll on a small phone, never more than that
            cards.nth(3).scroll_into_view_if_needed()
            last = cards.nth(3).bounding_box()
            port = page.locator(".nb-answer").bounding_box()
            check(last is not None and port is not None and last["y"] >= port["y"] - 1 and last["y"] + last["height"] <= send["y"] + 1, f"{name}: the second row scrolls into view, whole, above Send: {last}")
            cards.nth(0).scroll_into_view_if_needed()
            # Mark, 17 Dec 2026: "the answer has a large black useless space": the panel is as tall as the question,
            # the moves and Send, and the scene keeps the rest; no empty band under Send, or the window is full
            gap = page.evaluate(PANEL_GAP)
            check(gap is not None and gap["gap"] <= DEAD_SPACE, f"{name}: no empty area under the moves (at most {DEAD_SPACE} px): {gap}")
            page.screenshot(path=str(SHOTS / f"41-moves-{fight}-{size}-cards.png"))
            ids = cards.evaluate_all("els => els.map(e => e.dataset.id)")
            cards.nth(0).focus()
            page.keyboard.press("ArrowRight")
            check(page.evaluate("document.activeElement.dataset.id") == ids[1], f"{name}: Right moves to the next move")
            page.keyboard.press("ArrowDown")
            check(page.evaluate("document.activeElement.dataset.id") == ids[3], f"{name}: Down moves a row")
            page.keyboard.press("ArrowLeft")
            check(page.evaluate("document.activeElement.dataset.id") == ids[2], f"{name}: Left moves back a move")
            page.keyboard.press("ArrowUp")
            check(page.evaluate("document.activeElement.dataset.id") == ids[0], f"{name}: Up moves a row back")
        finally:
            ctx.close()


def production(browser, origin: str) -> None:
    village = Grid("junior-village")
    # the arrival spawn is flagged; its tile is the same in every build
    _, x, y = village.objects["uplink-road"]
    page = open_game(browser, origin, save_json("junior-village", x, y, "right"))
    step(page, "ArrowRight")
    step(page, "ArrowRight")
    g = game(page)
    check(g["player"]["map"] == "junior-village", "production: the lane ends at the village's edge")
    page.screenshot(path=str(SHOTS / "12-production-lane.png"))
    page.context.close()


def main() -> int:
    if not (DIST / "index.html").exists():
        print("dist/ is missing: run npm run build first", file=sys.stderr)
        return 2
    SHOTS.mkdir(parents=True, exist_ok=True)
    if not os.environ.get("WORLDMAP_BUILD"):
        build()
    subprocess.run(["node", "tools/check-dist.mjs", str(OUT), "--release=worldMap", "--battle-links"], cwd=ROOT, check=True)
    assert json.loads((ROOT / "src" / "core" / "flags.json").read_text())["worldMap"] is False
    subprocess.run(["node", "tools/check-dist.mjs", str(DIST)], cwd=ROOT, check=True)
    with sync_playwright() as pw:
        exe = os.environ.get("CHROME")
        browser = pw.chromium.launch(**({"executable_path": exe} if exe else {}), args=["--disable-gpu"])
        httpd, origin = serve_preview(OUT)
        onto_the_road(browser, origin)
        tijs(browser, origin)
        hanneke_lost(browser, origin)
        hanneke_won(browser, origin)
        medior(browser, origin)
        figures(browser, origin)
        phone(browser, origin)
        phone_scene(browser, origin)
        battle_link(browser, origin)
        moves_grid(browser, origin)
        httpd.shutdown()
        httpd, origin = serve_preview(DIST)
        production(browser, origin)
        httpd.shutdown()
        browser.close()
    assert not OUTSIDE, OUTSIDE
    assert not ERRORS, ERRORS
    print("worldmap smoke: ok")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
