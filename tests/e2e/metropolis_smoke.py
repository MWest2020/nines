"""Browser smoke test for Senior Metropolis (DESIGN.md, Senior Metropolis), on the built site (dist/,
served under /nines/ like GitHub Pages), by real key presses and clicks. CI runs it after the
badges smoke test (same requirements.txt). By hand, after `npm run build`, under the memory
cap from AGENTS.md:

  timeout -s KILL 900 systemd-run --user --scope -q -p MemoryMax=1500M -p MemorySwapMax=0 \\
    uv run -q --with-requirements tests/e2e/requirements.txt python -u tests/e2e/metropolis_smoke.py [screenshot-dir]

Twice, on a desktop window in English and on an emulated Pixel 7 in Dutch, from a save at the east
end of Medior City with Noor's gate interview won:

  1. through the gate on the boulevard into Senior Metropolis;
  2. into Stuiverstroom: Anouk's interview, won with the best answers; the save has the job, and
     the Badges screen shows the job title;
  3. into the Uilenwacht SOC: Hanna offers the shift, and its first incident (console one) is won;
  4. into Data centre MX: the visitor log read, through the man-trap into the hall;
  5. into the Exit 0 Arcade: one run of Shell Sprint, its best score saved.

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
from badges_smoke import open_menu_entry, use  # noqa: E402
from drip_smoke import check, dialogue_open, game_save, panel_open, read_dialogue  # noqa: E402
from smoke import BASE, DIST, Grid, Player, serve, through_door, PAST_INTRO  # noqa: E402

SHOTS = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).resolve().parents[2] / "test-results"
CHROME = os.environ.get("CHROME")
DONE = ["disk-full", "service-down", "broken-pipeline", "night-pager", "rate-limiter-interview", "url-shortener", "ticket-booking-interview"]

# The best answers, keyed by a card only that round shows (content/quests/<id>/battle.yaml)
INTERVIEW = {
    "currency": ["retry", "volume"],
    "amount": ["key"],
    "float": ["history"],
    "pending": ["lookup", "pending", "authorise", "book", "reconcile"],
    "poll": ["least"],
}
CVE = {
    "announce": ["exposure"],
    "hunt": ["mitigate", "patch", "hunt", "report"],
    "reboot": ["contain"],
    "everyone": ["yes"],
}


def save_json(locale: str) -> str:
    game = {
        "locale": locale,
        "money": 1000,
        "xp": {},
        "quests": {q: "done" for q in DONE},
        "items": [],
        "flags": {},
        "tech_debt": 0,
        "seed": 5150,
        "ticks": 9,
        "claimed": [],
        "tokens": 3,
        "path": "sre",
        "earlyPlayer": True,
        "unlock": None,
        "certs": [],
        "studied": [],
        "titles": [],
        "jobs": [],
        "arcade": {},
        "player": {"map": "medior-city", "x": 41, "y": 15, "facing": "right"},
    }
    return json.dumps({"format": "nines-save", "version": 9, "game": game})


def shot(page: Page, prefix: str, name: str, shots: list[str]) -> None:
    SHOTS.mkdir(parents=True, exist_ok=True)
    path = SHOTS / f"{prefix}-metropolis-{name}"
    page.screenshot(path=str(path))
    print(f"  shot {path}")
    shots.append(str(path))


def win(page: Page, answers: dict[str, list[str]], rounds: int, prefix: str, name: str, shots: list[str]) -> None:
    """Play the open battle to a win with the best answers; a screenshot of the first round and the end."""
    played = 0
    while page.locator(".nb-answer [data-id]").count() > 0:
        played += 1
        ids = card_ids(page)
        ans = next((v for k, v in answers.items() if k in ids), None)
        check(ans is not None, f"{name}: a round we know the answer to, cards {ids}")
        assert ans is not None
        if page.locator(".nb-handle").count() > 0:
            order_by_keys(page, ans)
        else:
            for a in ans:
                pick_by_click(page, a)
        if played == 1:
            shot(page, prefix, f"{name}-round.png", shots)
        send_by_keys(page)
        cont(page)
    check(played == rounds, f"{name}: {rounds} rounds played ({played})")
    page.wait_for_selector(".nb-end:not([hidden])")
    shot(page, prefix, f"{name}-won.png", shots)
    page.keyboard.press("Enter")
    page.wait_for_timeout(500)
    read_dialogue(page)


def play(page: Page, prefix: str, dutch: bool, shots: list[str]) -> None:
    city = Grid("medior-city")
    metro = Grid("senior-metropolis")
    p = Player(page, "medior-city", (41, 15), "right")
    page.wait_for_timeout(500)
    shot(page, prefix, "gate.png", shots)

    print(f"{prefix}: through the gate into Senior Metropolis")
    through_door(page, p, city, "road-to-metropolis-2", "senior-metropolis", (2, 15), "right")
    page.wait_for_timeout(500)
    shot(page, prefix, "arrival.png", shots)

    print(f"{prefix}: Stuiverstroom, Anouk's interview")
    through_door(page, p, metro, "stuiverstroom-door", "stuiverstroom-office", (7, 8), "up")
    office = Grid("stuiverstroom-office")
    page.wait_for_timeout(500)
    shot(page, prefix, "stuiverstroom.png", shots)
    spot, facing = office.stand_by("npc-1", p.pos)
    p.go_to(office, spot)
    p.face(facing)
    money = game_save(page)["money"]
    press_until_overlay(page)
    win(page, INTERVIEW, 5, prefix, "interview", shots)
    g = game_save(page)
    check(g["jobs"] == ["stuiverstroom"], f"hired: the job is in the save {g['jobs']}")
    check(g["quests"].get("stuiverstroom-interview") == "done" and g["money"] == money + 600, f"the interview is done and paid {g['money']}")
    open_menu_entry(page, 1)  # Career Trail, Badges
    check(panel_open(page), "the Badges screen opens")
    shot(page, prefix, "job-title.png", shots)
    page.keyboard.press("Escape")
    page.wait_for_timeout(500)
    through_door(page, p, office, "exit", "senior-metropolis", (7, 12), "down")

    print(f"{prefix}: the SOC, Hanna's first incident")
    through_door(page, p, metro, "soc-door", "soc-uilenwacht", (7, 8), "up")
    soc = Grid("soc-uilenwacht")
    page.wait_for_timeout(500)
    shot(page, prefix, "soc.png", shots)
    spot, facing = soc.stand_by("npc-1", p.pos)
    p.go_to(soc, spot)
    p.face(facing)
    press_until_overlay(page)  # Hanna offers the shift; accepting it opens console one's incident
    check(game_save(page)["quests"].get("soc-cve") == "active", "Hanna's first incident is accepted")
    encounter = page.locator(".nb-battle").inner_text()
    check(("CVE" in encounter) and ("wild" in encounter.lower() or "misbruikt" in encounter), "the console opens the CVE incident in our own words")
    win(page, CVE, 4, prefix, "soc-incident", shots)
    check(game_save(page)["quests"].get("soc-cve") == "done", "the first incident of the shift is done")
    through_door(page, p, soc, "exit", "senior-metropolis", (7, 28), "down")

    print(f"{prefix}: Data centre MX, the visitor log and the man-trap")
    through_door(page, p, metro, "datacenter-door", "datacenter-mx", (9, 12), "up")
    dc = Grid("datacenter-mx")
    page.wait_for_timeout(500)
    shot(page, prefix, "datacenter-lobby.png", shots)
    use(page, p, dc, "visitor-log")
    check(dialogue_open(page), "the visitor log can be read")
    shot(page, prefix, "visitor-log.png", shots)
    read_dialogue(page)
    p.go_to(dc, (9, 6))  # through the man-trap, one person wide
    page.wait_for_timeout(400)
    shot(page, prefix, "datacenter-hall.png", shots)
    p.go_to(dc, (9, 12))
    through_door(page, p, dc, "exit", "senior-metropolis", (44, 12), "down")

    print(f"{prefix}: the Exit 0 Arcade, one run of Shell Sprint")
    through_door(page, p, metro, "arcade-door", "exit-0-arcade", (7, 8), "up")
    arcade = Grid("exit-0-arcade")
    page.wait_for_timeout(500)
    use(page, p, arcade, "cabinet-shell-sprint")
    check(panel_open(page), "the cabinet opens Shell Sprint")
    shot(page, prefix, "arcade-intro.png", shots)
    page.keyboard.press("Enter")  # Start
    page.wait_for_timeout(400)
    shot(page, prefix, "arcade-card.png", shots)
    for n in range(8):
        page.keyboard.press("Enter")  # the focused (first) command
        page.wait_for_timeout(300)
        if n == 0:
            shot(page, prefix, "arcade-result.png", shots)
        page.keyboard.press("Enter")  # Next, or Score after the last card
        page.wait_for_timeout(300)
    shot(page, prefix, "arcade-score.png", shots)
    best = game_save(page)["arcade"].get("shell-sprint", 0)
    check(best > 0, f"the run's score is saved as the best ({best})")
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
    print("metropolis smoke passed; screenshots:")
    for s in shots:
        print("  " + s)


if __name__ == "__main__":
    main()
