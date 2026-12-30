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
  5. the release flag baziboCode (on in production since Mark's "Ja live" of 29 Dec 2026; the build above follows
     src/core/flags.json): off, a Bazibo-shaped code (BZB1.) is no code and the gate has no Bazibo line; on, the gate
     has the line and a BZB1 code signed by anyone but Bazibo is refused; a second test build with NINES_RELEASE=baziboCode,codeActivation and a
     throwaway Bazibo key (NINES_BAZIBO_TEST_KEY) into test-results/dist-paygate-bazibo shows the line, refuses a
     BZB1 code over the wrong domain, a tampered one and one signed by Nines' key, unlocks with a valid BZB1 code,
     with #unlock= and with bazibo.nl's pasted mail link (also its older ?unlock= form), and still unlocks with a
     NINES1 code; the issuer's count (stubbed) gets the NINES1 code once and never a BZB1 code. In a stand-in
     Android app the gate has Buy, Restore and the code field; in a stand-in iOS app the gate has no field and
     menu > Settings > Have a code? has it alone; neither names a website, a web price or Bazibo, and neither sends.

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
from smoke import BASE, ROOT, Grid, Handler, Player, PAST_INTRO, menu_keys  # noqa: E402

SHOTS = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "test-results"
CHROME = os.environ.get("CHROME")
OUT = ROOT / "test-results" / "dist-paygate"
OUT_BAZIBO = ROOT / "test-results" / "dist-paygate-bazibo"
BAZIBO_RELEASE = "baziboCode,codeActivation"
TOOL = ROOT / "tools" / "unlock" / "test-codes.mjs"
# the release flag baziboCode as committed (src/core/flags.json): the plain test build above follows it
PROD_BAZIBO = json.loads((ROOT / "src" / "core" / "flags.json").read_text()).get("baziboCode") is True
DONE = ["disk-full", "service-down", "broken-pipeline", "night-pager", "friday-scope", "rate-limiter-interview"]


def node(*args: str) -> str:
    return subprocess.run(["node", str(TOOL), *args], check=True, capture_output=True, text=True).stdout.strip()


def build(public_key: str, bazibo_key: str = "") -> None:
    env = {**os.environ, "NINES_PAYGATE": "on", "NINES_UNLOCK_TEST_KEY": public_key}
    for k in ("NINES_PAYGATE_ANNOUNCE", "NINES_RELEASE", "NINES_BAZIBO_TEST_KEY"):
        env.pop(k, None)
    out = OUT
    if bazibo_key:
        # with codeActivation too: a NINES1 code is counted at the (stubbed) issuer, a BZB1 code never
        env.update({"NINES_RELEASE": BAZIBO_RELEASE, "NINES_BAZIBO_TEST_KEY": bazibo_key})
        out = OUT_BAZIBO
    subprocess.run(["npx", "vite", "build", "--outDir", str(out), "--emptyOutDir", "--logLevel", "warn"], cwd=ROOT, env=env, check=True)
    if bazibo_key:
        subprocess.run(["node", "tools/check-dist.mjs", str(out), f"--release={BAZIBO_RELEASE}", f"--unlock-key={public_key}", f"--bazibo-key={bazibo_key}"], cwd=ROOT, check=True)


def serve(directory: Path | None = None) -> tuple[http.server.ThreadingHTTPServer, str]:
    # OUT is read at call time: webshop_smoke.py sets pg.OUT to its own build
    httpd = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Handler, directory=str(directory or OUT)))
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


# the issuer's count (release flag codeActivation), stubbed in the baziboCode pass: a BZB1 code must never reach it
ACTIVATE = "https://api.westerweel.work/nines/activate"


def open_page(browser, origin: str, save: str, outside: list[str], errors: list[str], fragment: str = "", counted: list[dict] | None = None, shell: str | None = None):
    ctx = browser.new_context(viewport={"width": 1280, "height": 800})
    ctx.add_init_script(PAST_INTRO)
    if shell:
        # a stand-in Capacitor shell (as webshop_smoke.py): the game takes itself for the Android or iOS app
        ctx.add_init_script(f"window.Capacitor = {{ getPlatform: () => {json.dumps(shell)} }};")
    ctx.add_init_script(f"if (!sessionStorage.getItem('seeded')) {{ localStorage.setItem('nines.save', {json.dumps(save)}); sessionStorage.setItem('seeded', '1'); }}")
    if counted is not None:
        def issuer(route) -> None:
            if route.request.method == "OPTIONS":
                return route.fulfill(status=204, headers={"Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "POST, OPTIONS", "Access-Control-Allow-Headers": "content-type"})
            counted.append(json.loads(route.request.post_data or "{}"))
            route.fulfill(status=200, content_type="application/json", body='{"status":"ok"}', headers={"Access-Control-Allow-Origin": "*"})
        ctx.route(ACTIVATE, issuer)
    page = ctx.new_page()
    page.on("request", lambda r: None if r.url.startswith(origin) or r.url.startswith(("data:", "blob:")) or (counted is not None and r.url == ACTIVATE) else outside.append(r.url))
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
    bazibo_off = node("sign", keys["seed"], "bazibo-unlock-v1", "BZB1.")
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
                if PROD_BAZIBO:
                    check("NINES1. or BZB1." in msg, f"something else is not a code, naming both prefixes: {msg!r}")
                    # the flag is on in this build (as in production): a BZB1 code not signed by Bazibo's own key is refused
                    msg = enter_code(page, bazibo_off)
                    check("not one of ours" in msg, f"a BZB1 code signed by another key is refused: {msg!r}")
                    check(page.locator(".pg-bazibo").count() == 1, "with the flag the gate has the Bazibo line")
                else:
                    check("not an unlock code" in msg and "BZB1" not in msg, f"something else is not a code: {msg!r}")
                    # the release flag baziboCode is off in this build: a well-formed Bazibo code is no code
                    msg = enter_code(page, bazibo_off)
                    check("not an unlock code" in msg, f"without the flag baziboCode a BZB1 code is no code: {msg!r}")
                    check(page.locator(".pg-bazibo").count() == 0, "without the flag the gate has no Bazibo line")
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
    bazibo_flag(keys, shots)
    print("paygate smoke passed; screenshots:")
    for s in shots:
        print("  " + s)


def bazibo_flag(keys: dict, shots: list[str]) -> None:
    """The release flag baziboCode in a test build of its own: a Bazibo code opens the gate, NINES1 still does."""
    bk = json.loads(node("keypair"))
    build(keys["publicKey"], bk["publicKey"])
    bundle = "".join(f.read_text() for f in (OUT_BAZIBO / "assets").glob("*.js"))
    real = next(l for l in (ROOT / "src" / "core" / "unlock.ts").read_text().splitlines() if l.startswith("export const BAZIBO_PUBLIC_KEY")).split("'")[1]
    check(bk["publicKey"] in bundle and real not in bundle, "the flag's test build carries the throwaway Bazibo key, not Bazibo's own")
    plain = "".join(f.read_text() for f in (OUT / "assets").glob("*.js"))
    if PROD_BAZIBO:
        check(real in plain and bk["publicKey"] not in plain, "the plain build (the flag on, as in production) carries Bazibo's own key, not the throwaway one")
    else:
        check(real not in plain and bk["publicKey"] not in plain and "bazibo_note" not in plain, "the build without the flag carries no Bazibo key and none of its texts")
    valid = node("sign", bk["seed"], "bazibo-unlock-v1", "BZB1.")
    linked = node("sign", bk["seed"], "bazibo-unlock-v1", "BZB1.")
    wrong_context = node("sign", bk["seed"], "nines-unlock-v1", "BZB1.")
    nines_key = node("sign", keys["seed"], "bazibo-unlock-v1", "BZB1.")
    tampered = valid[:12] + ("B" if valid[12] != "B" else "C") + valid[13:]
    nines = node("sign", keys["seed"])
    httpd, origin = serve(OUT_BAZIBO)
    outside: list[str] = []
    errors: list[str] = []
    counted: list[dict] = []
    try:
        with sync_playwright() as pw:
            browser = pw.chromium.launch(executable_path=CHROME) if CHROME else pw.chromium.launch()
            try:
                print("baziboCode on: the gate takes a Bazibo code")
                ctx, page = open_page(browser, origin, save_json(False, (38, 15), "right"), outside, errors, counted=counted)
                p = Player(page, "junior-village", (38, 15), "right")
                p.tap("right", 150)
                page.wait_for_timeout(800)
                check(gate_open(page), "walking into the gate opens the gate screen")
                note = page.locator(".pg-bazibo")
                check(note.count() == 1 and "BZB1." in note.inner_text(), "the gate says a Bazibo code opens Nines too")
                msg = enter_code(page, "BZB1.not-a-code")
                check("NINES1. or BZB1." in msg, f"not a code names both prefixes: {msg!r}")
                for code, what in ((wrong_context, "signed over Nines' domain"), (tampered, "tampered"), (nines_key, "signed by Nines' key")):
                    msg = enter_code(page, code)
                    check("not one of ours" in msg, f"a BZB1 code {what} is refused: {msg!r}")
                check(game_save(page)["unlock"] is None, "no refused code reached the save")
                msg = enter_code(page, valid)
                check("Unlocked" in msg, f"a valid Bazibo code unlocks: {msg!r}")
                g = game_save(page)
                check(g["unlock"] == valid and g["earlyPlayer"] is False, "the save holds the Bazibo code like a web code, still not an early player")
                shots.append(shot(page, "paygate-bazibo-unlocked.png"))
                page.keyboard.press("Escape")
                page.wait_for_timeout(600)
                p.tap("right", 150)
                page.wait_for_timeout(330)
                p.tap("right", 150)
                page.wait_for_function("() => JSON.parse(localStorage.getItem('nines.save')).game.player.map === 'medior-city'", timeout=6000)
                check(True, "through the gate into Medior City with a Bazibo code")
                ctx.close()

                print("baziboCode on: a BZB1 code in the address's #unlock=, bazibo.nl's mail link pasted, and a NINES1 code as before")
                ctx, page = open_page(browser, origin, save_json(False, (19, 15), "down"), outside, errors, f"#unlock={linked}", counted=counted)
                page.wait_for_function("(code) => JSON.parse(localStorage.getItem('nines.save')).game.unlock === code", arg=linked, timeout=6000)
                check("unlock" not in page.url, f"the code is gone from the address {page.url}")
                page.wait_for_timeout(1500)  # a count would follow the unlock: give it time to show up
                ctx.close()
                ctx, page = open_page(browser, origin, save_json(False, (38, 15), "right"), outside, errors, counted=counted)
                p = Player(page, "junior-village", (38, 15), "right")
                p.tap("right", 150)
                page.wait_for_timeout(800)
                msg = enter_code(page, f"https://bazibo.nl/#unlock={valid}")
                check("Unlocked" in msg and game_save(page)["unlock"] == valid, f"bazibo.nl's mail link, pasted whole, unlocks: {msg!r}")
                ctx.close()
                ctx, page = open_page(browser, origin, save_json(False, (38, 15), "right"), outside, errors, counted=counted)
                p = Player(page, "junior-village", (38, 15), "right")
                p.tap("right", 150)
                page.wait_for_timeout(800)
                msg = enter_code(page, f"https://bazibo.nl/?unlock={valid}")
                check("Unlocked" in msg and game_save(page)["unlock"] == valid, f"bazibo.nl's older ?unlock= link unlocks: {msg!r}")
                page.wait_for_timeout(1500)
                ctx.close()
                check(counted == [], f"no BZB1 code was ever sent to the issuer's count: {len(counted)} calls")
                ctx, page = open_page(browser, origin, save_json(False, (38, 15), "right"), outside, errors, counted=counted)
                p = Player(page, "junior-village", (38, 15), "right")
                p.tap("right", 150)
                page.wait_for_timeout(800)
                msg = enter_code(page, nines)
                check("Unlocked" in msg and game_save(page)["unlock"] == nines, f"a NINES1 code still unlocks with the flag on: {msg!r}")
                page.wait_for_function("() => (localStorage.getItem('nines.activation') || '').includes('activated')", timeout=8000)
                check([b.get("code") for b in counted] == [nines], f"the NINES1 code, and only it, was counted once at the (stubbed) issuer: {len(counted)} calls")
                ctx.close()
                counted.clear()

                # the apps (Mark's mail of 29 Dec 2026, "ja, ook in de apps. doen"), in a stand-in Capacitor shell
                print("baziboCode on, the Android app: Buy, Restore and the code field on the gate screen; no website, no price of ours")
                ctx, page = open_page(browser, origin, save_json(False, (38, 15), "right"), outside, errors, counted=counted, shell="android")
                p = Player(page, "junior-village", (38, 15), "right")
                p.tap("right", 150)
                page.wait_for_timeout(800)
                check(gate_open(page), "android: walking into the gate opens the gate screen")
                text = page.locator(".pg-root").inner_text()
                check(page.locator(".pg-buy").count() == 1 and page.locator(".pg-code").count() == 1, "android: Buy and the code field")
                check(page.locator(".pg-bazibo").count() == 0 and "website" not in text.lower() and "€" not in text and "Bazibo" not in text, f"android: no website, no web price, no other app before a code is in: {text!r}")
                msg = enter_code(page, nines_key)
                check("not one of ours" in msg, f"android: a BZB1 code signed by Nines' key is refused: {msg!r}")
                msg = enter_code(page, valid)
                check("Unlocked" in msg and game_save(page)["unlock"] == valid, f"android: a valid Bazibo code unlocks: {msg!r}")
                shots.append(shot(page, "paygate-bazibo-android.png"))
                page.wait_for_timeout(1500)
                ctx.close()

                print("baziboCode on, the iOS app: no code field under the buy button; menu > Settings > Have a code? takes one")
                ctx, page = open_page(browser, origin, save_json(False, (38, 15), "right"), outside, errors, counted=counted, shell="ios")
                p = Player(page, "junior-village", (38, 15), "right")
                p.tap("right", 150)
                page.wait_for_timeout(800)
                check(gate_open(page), "ios: walking into the gate opens the gate screen")
                check(page.locator(".pg-code").count() == 0, "ios: no code field on the purchase screen")
                page.keyboard.press("Escape")
                page.wait_for_timeout(600)
                box = page.locator("canvas").bounding_box()
                scale = box["width"] / 240
                page.mouse.click(box["x"] + (240 - 2 * 14 - 2 + 7) * scale, box["y"] + 6 * scale)
                page.wait_for_timeout(400)
                for key in menu_keys("settings") + ["ArrowRight"] + ["ArrowDown"] * 3:  # Settings: Language, Controls, Work as, Have a code?
                    page.keyboard.press(key)
                    page.wait_for_timeout(120)
                page.keyboard.press("Enter")
                page.wait_for_timeout(800)
                check(gate_open(page) and page.locator(".pg-code").count() == 1 and page.locator(".pg-buy").count() == 0, "ios: Settings > Have a code? opens the code field alone, no buy button")
                text = page.locator(".pg-root").inner_text()
                check("Have a code?" in text and "website" not in text.lower() and "€" not in text and "Bazibo" not in text, f"ios: the field names no website, price or other app: {text!r}")
                msg = enter_code(page, nines)
                check("Unlocked" in msg and game_save(page)["unlock"] == nines, f"ios: a NINES1 code unlocks: {msg!r}")
                shots.append(shot(page, "paygate-bazibo-ios.png"))
                page.wait_for_timeout(1500)
                ctx.close()
                check(counted == [], f"the apps never send a code: {len(counted)} calls")
                check(not errors, f"no page errors {errors}")
            finally:
                browser.close()
    finally:
        httpd.shutdown()
    check(outside == [], f"no request left the origin with the flag on {outside}")


if __name__ == "__main__":
    main()
