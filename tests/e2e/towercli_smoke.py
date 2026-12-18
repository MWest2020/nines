"""Browser check of the status tower's betterstack command (src/sim/shell/towercli.ts; Mark, 10 Dec 2026:
"same for betterstack"). Builds the password preview the way tools/preview/deploy.sh does (release flags
observatory and statustower, a throwaway word) into test-results/preview-towercli (never dist/), or checks
a preview that is already online with --url (the word then comes from the environment variable
PREVIEW_WORD and is never printed). On a desktop, and with --touch on an emulated phone:

  1. a new game starts below the barrier; the word lifts it;
  2. in the tower, the three quests are played to their end with betterstack only: monitor list and get,
     edit and save incident.md (Red light); tail, a console query, edit the setting, restart (Needle in
     the logs); incident acknowledge, status-page get (red by itself, no words), status-report create
     with a resource at downtime, restart (the incident resolves itself), status-update create resolved
     (The honest page; Mark's feedback of 10 Dec 2026 on quest 3);
  3. in a second, fresh game the same three quests are played with the short commands (monitors, logs,
     incident, statuspage): the fallback;
  4. no quest's quick commands offer nano; no request leaves the page's origin.

By hand, under the memory cap from AGENTS.md:

  timeout -s KILL 900 systemd-run --user --scope -q -p MemoryMax=1500M -p MemorySwapMax=0 \\
    uv run -q --with-requirements tests/e2e/requirements.txt python -u tests/e2e/towercli_smoke.py [--url URL] [--touch] [screenshot-dir]
"""

from __future__ import annotations

import json
import os
import subprocess
import sys
from pathlib import Path
from urllib.parse import urlsplit

sys.path.insert(0, str(Path(__file__).resolve().parent))

from playwright.sync_api import Page, sync_playwright  # noqa: E402

from smoke import BASE, ROOT, Grid, Player, edit_file, finish, open_terminal, run, term_text, PAST_INTRO  # noqa: E402
from observatory_smoke import serve_preview  # noqa: E402

ARGS = sys.argv[1:]
URL = ARGS[ARGS.index("--url") + 1] if "--url" in ARGS else None
TOUCH = "--touch" in ARGS
REST = [a for i, a in enumerate(ARGS) if a not in ("--url", "--touch") and (i == 0 or ARGS[i - 1] != "--url")]
SHOTS = Path(REST[0]) if REST else ROOT / "test-results" / "towercli-shots"
OUT = ROOT / "test-results" / "preview-towercli"
WORD = os.environ.get("PREVIEW_WORD", "") if URL else "Sesame42"
OUTSIDE: list[str] = []
ERRORS: list[str] = []

INCIDENT = "# Shop incident\n\nMonitor: checkout\nError: 502 Bad Gateway\n"
ENV = "# shop settings\nPORT=8080\nDB_HOST=127.0.0.1\nDB_PORT=5432\nDB_NAME=shop\nMAIL_RETRIES=5\n"

CLI = {
    "red": [("betterstack monitor list", "checkout"), ("betterstack monitor get checkout", "failed: 502 Bad Gateway")],
    "needle": [
        ("betterstack source list", "nginx"),
        ("betterstack tail nginx -f", "-- followed nginx"),
        ("betterstack console shop -q \"SELECT dt, level, message FROM logs WHERE level = 'fatal'\"", "127.0.0.1:5433"),
    ],
    "page": [
        ("betterstack incident list", "paging you"),
        ("betterstack incident acknowledge 4211", "acknowledged by you"),
        ("betterstack status-page get", "Downtime"),
        ('betterstack status-report create --title "Checkout errors" --resource checkout --status downtime --message "We\'re investigating failed payments."', "Created status report 9101"),
        ("systemctl restart shop", "dialog:Incident 4211 auto-resolved: checkout is up again."),
        ("betterstack incident get 4211", "Resolved"),
    ],
    "page-end": 'betterstack status-update create 9101 --resource checkout --status resolved --message "Checkout works again."',
}
SHORT = {
    "red": [("monitors", "checkout"), ("monitors show checkout", "502 Bad Gateway")],
    "needle": [("logs search 'source:shop level:>=error'", "5433")],
    "page": [
        ("incident ack 4211", "acknowledged by you"),
        ('statuspage post investigating "Checkout fails; we are on it."', "Investigating"),
        ("systemctl restart shop", "dialog:Incident 4211 auto-resolved: checkout is up again."),
        ("incident resolve 4211", "already resolved"),
    ],
    "page-end": 'statuspage post resolved "Checkout works again."',
}


def build() -> str:
    env = {k: v for k, v in os.environ.items() if not k.startswith("NINES_")}
    # with mentorHints, as the deployed preview (tools/preview/deploy.sh): Uma's info screen names Claude Code
    env.update({"NINES_RELEASE": "observatory,statustower,mentorHints", "NINES_PREVIEW": "statustower", "NINES_PREVIEW_PASSWORD": WORD})
    subprocess.run(["npx", "vite", "build", "--outDir", str(OUT), "--emptyOutDir", "--logLevel", "warn"], cwd=ROOT, env=env, check=True)
    subprocess.run(["node", "tools/check-dist.mjs", str(OUT), "--release=observatory,statustower,mentorHints", "--preview-gate"], cwd=ROOT, check=True)
    return BASE


def context(browser, origin: str):
    opts = dict(browser._towercli_device) if TOUCH else {"viewport": {"width": 960, "height": 640}}
    ctx = browser.new_context(locale="en-US", **opts)
    ctx.add_init_script(PAST_INTRO)
    # a phone that has seen "Rotate your phone" once (it asks once per device; mobile_terminal_smoke.py tests the card)
    ctx.add_init_script("try { localStorage.setItem('nines.termRotate', 'asked'); } catch (e) {}")
    ctx.on("request", lambda r: OUTSIDE.append(r.url) if not r.url.startswith(origin) and not r.url.startswith(("data:", "blob:")) else None)
    ctx.on("page", lambda pg: pg.on("pageerror", lambda e: ERRORS.append(str(e))))
    return ctx


def lift_barrier(browser, origin: str, path: str) -> dict:
    """A new game: walk into the barrier, type the word, see it lift. Returns the save."""
    ctx = context(browser, origin)
    page = ctx.new_page()
    page.goto(origin + path)
    page.wait_for_timeout(3000)
    village = Grid("junior-village")
    _, gx, gy = village.objects["preview-gate"]
    p = Player(page, "junior-village", (gx, gy), "up")
    p.walk(village, ["up"])
    p.tap("up", 150)
    page.locator(".nines-pvg").wait_for(state="visible", timeout=5000)
    box = page.locator(".nines-pvg .pvg-word")
    box.fill(WORD.lower())
    box.press("Enter")
    page.wait_for_timeout(300)
    said = page.locator(".nines-pvg .pvg-msg").inner_text()
    assert "barrier lifts" in said, said
    page.locator(".nines-pvg").wait_for(state="detached", timeout=4000)
    assert page.evaluate("() => localStorage.getItem('nines.preview.gate')") == "1"
    page.screenshot(path=str(SHOTS / "cli-00-barrier-lifted.png"))
    save = json.loads(page.evaluate("() => localStorage.getItem('nines.save')"))
    ctx.close()
    print(f"  {'touch' if TOUCH else 'desktop'}: the word lifts the barrier")
    return save


def in_tower(browser, origin: str, path: str, save: dict):
    """A fresh game standing in the tower's hall, the barrier already lifted on this device."""
    hall = Grid("status-tower")
    _, ex, ey = hall.objects["entrance"]
    s = json.loads(json.dumps(save))
    s["game"]["player"].update({"map": "status-tower", "x": ex, "y": ey, "facing": "up"})
    ctx = context(browser, origin)
    ctx.add_init_script(
        f"try {{ if (!sessionStorage.getItem('seeded')) {{ localStorage.setItem('nines.save', {json.dumps(json.dumps(s))}); "
        "localStorage.setItem('nines.preview.gate', '1'); sessionStorage.setItem('seeded', '1'); } } catch (e) {}"
    )
    page = ctx.new_page()
    page.goto(origin + path)
    page.wait_for_timeout(3000)
    assert page.evaluate("() => JSON.parse(localStorage.getItem('nines.save')).game.player.map") == "status-tower"
    return ctx, page, hall, Player(page, "status-tower", (ex, ey), "up")


def step(page: Page, line: str, expect: str | None) -> None:
    """One line; "dialog:<text>" waits for an event's dialog (an incident that resolved itself) and closes it."""
    if expect is None or not expect.startswith("dialog:"):
        run(page, line, expect)
        return
    run(page, line)
    dialog = page.locator(".nt-dialog")
    dialog.wait_for(state="visible", timeout=5000)
    page.wait_for_function("s => document.querySelector('.nt-dialog').innerText.includes(s)", arg=expect[7:], timeout=5000)
    dialog.locator(".nt-primary").click()
    dialog.wait_for(state="hidden", timeout=5000)


def no_nano_chips(page: Page) -> None:
    chips = page.locator(".nt-cmd").all_inner_texts()
    assert not any("nano" in c for c in chips), chips


def play(page: Page, hall: Grid, p: Player, steps: dict, tag: str) -> None:
    # Red light
    open_terminal(page, p, hall, "desk-monitors")
    no_nano_chips(page)
    for line, expect in steps["red"]:
        run(page, line, expect)
    page.screenshot(path=str(SHOTS / f"{tag}-01-red-light.png"))
    run(page, "edit ~/incident.md")
    page.locator(".nt-editor").wait_for(state="visible", timeout=5000)
    edit_file(page, INCIDENT)
    finish(page, "Red light")
    # Needle in the logs
    open_terminal(page, p, hall, "desk-logs")
    no_nano_chips(page)
    for line, expect in steps["needle"]:
        run(page, line, expect)
        page.wait_for_function("() => !document.querySelector('.nt-input').disabled", timeout=15000)
    page.screenshot(path=str(SHOTS / f"{tag}-02-needle.png"))
    run(page, "edit /etc/shop/shop.env")
    page.locator(".nt-editor").wait_for(state="visible", timeout=5000)
    edit_file(page, ENV)
    run(page, "cat /etc/shop/shop.env", "DB_PORT=5432")
    run(page, "systemctl restart shop")
    finish(page, "Needle in the logs")
    # The honest page
    open_terminal(page, p, hall, "desk-oncall")
    no_nano_chips(page)
    for line, expect in steps["page"]:
        step(page, line, expect)
    run(page, steps["page-end"])
    page.screenshot(path=str(SHOTS / f"{tag}-03-honest-page.png"))
    finish(page, "The honest page")


def main() -> None:
    SHOTS.mkdir(parents=True, exist_ok=True)
    assert WORD, "PREVIEW_WORD is not set"
    httpd = None
    if URL:
        u = urlsplit(URL)
        origin, path = f"{u.scheme}://{u.netloc}", u.path or "/"
    else:
        path = build()
        httpd, origin = serve_preview(OUT)
    try:
        with sync_playwright() as pw:
            exe = os.environ.get("CHROME")
            browser = pw.chromium.launch(**({"executable_path": exe} if exe else {}))
            browser._towercli_device = pw.devices["Pixel 7"]
            save = lift_barrier(browser, origin, path)
            for steps, tag in [(CLI, "cli"), (SHORT, "short")]:
                ctx, page, hall, p = in_tower(browser, origin, path, save)
                play(page, hall, p, steps, f"{'touch' if TOUCH else 'desk'}-{tag}")
                done = json.loads(page.evaluate("() => localStorage.getItem('nines.save')"))["game"]["quests"]
                assert all(done.get(q) == "done" for q in ["st-red-light", "st-needle", "st-honest-page"]), done
                print(f"  {'touch' if TOUCH else 'desktop'}: all three quests done with {'betterstack' if tag == 'cli' else 'the short commands'}")
                ctx.close()
            browser.close()
    finally:
        if httpd:
            httpd.shutdown()
    assert not ERRORS, ERRORS
    assert not OUTSIDE, f"requests outside the origin: {OUTSIDE}"
    print(f"towercli: ok, screenshots in {SHOTS}")


if __name__ == "__main__":
    main()
