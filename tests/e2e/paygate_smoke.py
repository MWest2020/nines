"""Browser smoke test for the supporter gate, forced on in a test build (src/core/paywall.ts; the
gate ships switched off, so dist/ never shows it). It makes a throwaway Ed25519 key
(tools/unlock/test-codes.mjs), builds the game with NINES_PAYGATE=on and that key into
test-results/dist-paygate (never dist/, which CI deploys), serves it under /nines/ and plays, by
real key presses:

  1. a player who started after the gate (earlyPlayer false), gate interview won: Ctrl+Cab in
     Junior Village refuses Medior City and opens the gate screen (price, "early players pass for
     free", the code field; no Buy button on the web);
  2. walking into the gate opens the same screen; a tampered code and a code signed for another
     domain are refused (the save keeps no unlock); a valid code unlocks (the save has it, and is
     still not an early player); the barrier is gone and the walk goes on into Medior City;
  3. an early player walks through the gate without seeing the screen;
  4. the deep link: index.html#unlock=<code> unlocks at start and the code leaves the address bar.

It fails on any request that leaves the origin and on any page error. By hand, under the memory
cap from AGENTS.md (it builds first, then starts one browser):

  timeout -s KILL 900 systemd-run --user --scope -q -p MemoryMax=1500M -p MemorySwapMax=0 \\
    uv run -q --with-requirements tests/e2e/requirements.txt python -u tests/e2e/paygate_smoke.py [screenshot-dir]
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

from battle_smoke import check  # noqa: E402
from smoke import BASE, ROOT, Grid, Handler, Player, PAST_INTRO  # noqa: E402

SHOTS = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "test-results"
CHROME = os.environ.get("CHROME")
OUT = ROOT / "test-results" / "dist-paygate"
TOOL = ROOT / "tools" / "unlock" / "test-codes.mjs"
DONE = ["disk-full", "service-down", "broken-pipeline", "night-pager", "friday-scope", "rate-limiter-interview"]


def node(*args: str) -> str:
    return subprocess.run(["node", str(TOOL), *args], check=True, capture_output=True, text=True).stdout.strip()


def build(public_key: str) -> None:
    env = {**os.environ, "NINES_PAYGATE": "on", "NINES_UNLOCK_TEST_KEY": public_key}
    env.pop("NINES_PAYGATE_ANNOUNCE", None)
    subprocess.run(["npx", "vite", "build", "--outDir", str(OUT), "--emptyOutDir", "--logLevel", "warn"], cwd=ROOT, env=env, check=True)


def serve() -> tuple[http.server.ThreadingHTTPServer, str]:
    httpd = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Handler, directory=str(OUT)))
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    return httpd, f"http://127.0.0.1:{httpd.server_address[1]}"


def save_json(early: bool, at: tuple[int, int], facing: str) -> str:
    game = {
        "locale": "en", "money": 60, "xp": {}, "quests": {q: "done" for q in DONE}, "items": [], "flags": {},
        "tech_debt": 0, "seed": 4242, "ticks": 3, "claimed": [], "tokens": 3, "hints": {}, "path": None,
        "karma": 0, "strikes": 0, "caught": 0, "probation": False, "contractor": False,
        "earlyPlayer": early, "unlock": None,
        "player": {"map": "junior-village", "x": at[0], "y": at[1], "facing": facing},
    }
    return json.dumps({"format": "nines-save", "version": 7, "game": game})


def game_save(page: Page) -> dict:
    return json.loads(page.evaluate("() => localStorage.getItem('nines.save')"))["game"]


def shot(page: Page, name: str) -> str:
    SHOTS.mkdir(parents=True, exist_ok=True)
    path = SHOTS / name
    page.screenshot(path=str(path))
    print(f"  shot {path}")
    return str(path)


def gate_open(page: Page) -> bool:
    return page.locator(".pg-root").count() > 0


def open_page(browser, origin: str, save: str, outside: list[str], errors: list[str], fragment: str = ""):
    ctx = browser.new_context(viewport={"width": 1280, "height": 800})
    ctx.add_init_script(PAST_INTRO)
    ctx.add_init_script(f"if (!sessionStorage.getItem('seeded')) {{ localStorage.setItem('nines.save', {json.dumps(save)}); sessionStorage.setItem('seeded', '1'); }}")
    page = ctx.new_page()
    page.on("request", lambda r: None if r.url.startswith(origin) or r.url.startswith(("data:", "blob:")) else outside.append(r.url))
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto(origin + BASE + "index.html" + fragment)
    page.wait_for_selector("canvas")
    page.wait_for_timeout(1500)
    return ctx, page


def enter_code(page: Page, code: str) -> str:
    page.fill(".pg-code", code)
    page.click(".pg-redeem")
    page.wait_for_function("() => { const m = document.querySelector('.pg-msg'); return m && m.textContent && !m.textContent.startsWith('Checking'); }", timeout=5000)
    return page.locator(".pg-msg").inner_text()


def main() -> None:
    keys = json.loads(node("keypair"))
    build(keys["publicKey"])
    # the test build checks codes against the throwaway key only: the issuer's key is not in it, so
    # tools/check-dist.mjs would refuse it as a release
    issuer = next(l for l in (ROOT / "src" / "core" / "unlock.ts").read_text().splitlines() if l.startswith("export const UNLOCK_PUBLIC_KEY")).split("'")[1]
    bundle = "".join(f.read_text() for f in (OUT / "assets").glob("*.js"))
    check(keys["publicKey"] in bundle and issuer not in bundle, "the test build carries the throwaway key, not the issuer's")
    good = node("sign", keys["seed"])
    other = node("sign", keys["seed"], "bazibo-unlock-v1")
    linked = node("sign", keys["seed"])
    # one character of the payload changed: a valid shape, a broken signature
    tampered = good[:10] + ("B" if good[10] != "B" else "C") + good[11:]

    httpd, origin = serve()
    outside: list[str] = []
    errors: list[str] = []
    shots: list[str] = []
    try:
        with sync_playwright() as pw:
            browser = pw.chromium.launch(executable_path=CHROME) if CHROME else pw.chromium.launch()
            try:
                print("a player after the gate: the taxi refuses Medior City and shows the gate screen")
                ctx, page = open_page(browser, origin, save_json(False, (35, 15), "down"), outside, errors)
                village = Grid("junior-village")
                p = Player(page, "junior-village", (35, 15), "down")
                page.keyboard.press("Enter")
                for _ in range(12):  # the driver's hello, then the gate line, then the screen
                    page.wait_for_timeout(700)
                    if gate_open(page):
                        break
                    page.keyboard.press("Enter")
                check(gate_open(page), "Ctrl+Cab sends a player without the unlock to the gate screen")
                text = page.locator(".pg-root").inner_text()
                check("Introductory price: €1 for now." in text and "no subscription, no ads." in text, "the screen says the price, that it is an introductory price for now, once, no subscription")
                check("Early players pass for free" in text, "the screen says early players pass for free")
                check("Junior Village, the Career Trail and the terminal stay free" in text, "the screen says what stays free")
                check(page.locator(".pg-code").count() == 1 and page.locator(".pg-buy").count() == 0, "the web has the code field and no Buy button")
                shots.append(shot(page, "paygate-taxi.png"))
                page.keyboard.press("Escape")
                page.wait_for_timeout(600)
                check(not gate_open(page), "Escape closes the gate screen")
                check(game_save(page)["player"]["map"] == "junior-village", "the taxi did not drive")

                print("walking into the gate: the screen, two refused codes, then a valid one")
                p.go_to(village, (38, 15))
                p.face("right")
                p.tap("right", 150)
                page.wait_for_timeout(800)
                check(gate_open(page), "walking into the gate opens the gate screen")
                msg = enter_code(page, tampered)
                check("not one of ours" in msg, f"a tampered code is refused: {msg!r}")
                msg = enter_code(page, other)
                check("not one of ours" in msg, f"a code for another domain is refused: {msg!r}")
                msg = enter_code(page, "BZB1.not-a-nines-code")
                check("not an unlock code" in msg, f"something else is not a code: {msg!r}")
                check(game_save(page)["unlock"] is None, "no refused code reached the save")
                msg = enter_code(page, good)
                check("Unlocked" in msg, f"a valid code unlocks: {msg!r}")
                g = game_save(page)
                check(g["unlock"] == good and g["earlyPlayer"] is False, "the save holds the code and is still not an early player")
                shots.append(shot(page, "paygate-unlocked.png"))
                page.keyboard.press("Escape")
                page.wait_for_timeout(600)
                p.tap("right", 150)
                page.wait_for_timeout(330)
                p.tap("right", 150)
                page.wait_for_function("() => JSON.parse(localStorage.getItem('nines.save')).game.player.map === 'medior-city'", timeout=6000)
                check(True, "through the gate into Medior City")
                ctx.close()

                print("an early player walks through without the screen")
                ctx, page = open_page(browser, origin, save_json(True, (38, 15), "right"), outside, errors)
                p = Player(page, "junior-village", (38, 15), "right")
                p.tap("right", 150)
                page.wait_for_timeout(330)
                p.tap("right", 150)
                page.wait_for_function("() => JSON.parse(localStorage.getItem('nines.save')).game.player.map === 'medior-city'", timeout=6000)
                check(not gate_open(page), "no gate screen for an early player")
                check(game_save(page)["unlock"] is None, "and no unlock needed")
                ctx.close()

                print("the deep link unlocks at start and leaves the address bar")
                ctx, page = open_page(browser, origin, save_json(False, (19, 15), "down"), outside, errors, f"#unlock={linked}")
                page.wait_for_function("(code) => JSON.parse(localStorage.getItem('nines.save')).game.unlock === code", arg=linked, timeout=6000)
                check("unlock" not in page.url, f"the code is gone from the address {page.url}")
                check(game_save(page)["earlyPlayer"] is False, "a code never makes an early player")
                ctx.close()
                check(not errors, f"no page errors {errors}")
            finally:
                browser.close()
    finally:
        httpd.shutdown()
    check(outside == [], f"no request left the origin {outside}")
    print("paygate smoke passed; screenshots:")
    for s in shots:
        print("  " + s)


if __name__ == "__main__":
    main()
