"""Browser smoke test for the release flags codeActivation (#50) and webShop (#82), in a test build with both
on, the gate forced on and a throwaway key (tools/unlock/test-codes.mjs), built into test-results/dist-webshop
(never dist/). The issuer is stubbed: Playwright answers https://api.westerweel.work/nines/activate itself, so
no request leaves the machine. By real key presses and clicks:

  1. the website's gate screen: the "Support Nines, €1" link to the Stripe test-mode Payment Link (a new tab,
     not followed here), the notice that the code is checked once with our server, the Android app's own way
     to buy, and no "the website does not sell" text;
  2. a valid code unlocks at once, then one POST of {code, device} (32 hex) with no cookies; the server's ok
     is remembered and nothing more is asked after a reload;
  3. the server's "limit": the unlock is taken out again, with the reason on the screen;
  4. no answer (the request fails): the unlock stays, "pending"; the next start asks once more ("retried"),
     the start after that asks nothing;
  5. a code that came in a save (Transfer progress) is counted once at start;
  6. the apps (a stubbed Capacitor shell, iOS and Android): no link, no web price and no request, even with a
     code in the save; no code field on the iOS gate screen, and on Android's only while the release flag
     baziboCode is on (src/core/flags.json; a code the player already has, checked offline, never counted).

It fails on any other request that leaves the origin and on any page error. By hand, under the memory cap from
AGENTS.md:

  timeout -s KILL 900 systemd-run --user --scope -q -p MemoryMax=1500M -p MemorySwapMax=0 \\
    uv run -q --with-requirements tests/e2e/requirements.txt python -u tests/e2e/webshop_smoke.py [screenshot-dir]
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

from battle_smoke import check  # noqa: E402
import paygate_smoke as pg  # noqa: E402
from smoke import BASE, ROOT, Player, PAST_INTRO  # noqa: E402

SHOTS = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "test-results"
CHROME = os.environ.get("CHROME")
OUT = ROOT / "test-results" / "dist-webshop"
ENDPOINT = "https://api.westerweel.work/nines/activate"
RELEASE = "codeActivation,webShop"
TEST_LINK = json.loads((ROOT / "tools" / "webshop" / "links.json").read_text())["test"]
pg.OUT = OUT


def build(public_key: str) -> None:
    env = {**os.environ, "NINES_PAYGATE": "on", "NINES_UNLOCK_TEST_KEY": public_key, "NINES_RELEASE": RELEASE}
    for k in ("NINES_PAYGATE_ANNOUNCE", "NINES_PREVIEW", "NINES_PREVIEW_PASSWORD"):
        env.pop(k, None)
    subprocess.run(["npx", "vite", "build", "--outDir", str(OUT), "--emptyOutDir", "--logLevel", "warn"], cwd=ROOT, env=env, check=True)
    subprocess.run(["node", "tools/check-dist.mjs", str(OUT), f"--release={RELEASE}", f"--unlock-key={public_key}"], cwd=ROOT, check=True)


class Issuer:
    """The stubbed /nines/activate: answers with `reply` ('ok', 'limit', 'revoked' or 'fail'), records bodies."""

    def __init__(self, reply: str = "ok") -> None:
        self.reply = reply
        self.bodies: list[dict] = []
        self.cookies: list[str] = []

    def __call__(self, route) -> None:
        req = route.request
        if req.method == "OPTIONS":
            return route.fulfill(status=204, headers={"Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "POST, OPTIONS", "Access-Control-Allow-Headers": "content-type"})
        self.bodies.append(json.loads(req.post_data or "{}"))
        self.cookies.append(req.headers.get("cookie", ""))
        if self.reply == "fail":
            return route.abort()
        status, body = {"ok": (200, {"status": "ok"}), "limit": (409, {"error": "limit"}), "revoked": (410, {"error": "revoked"})}[self.reply]
        route.fulfill(status=status, content_type="application/json", body=json.dumps(body), headers={"Access-Control-Allow-Origin": "*"})


def open_page(browser, origin: str, save: str, outside: list[str], errors: list[str], issuer: Issuer, shell: str | None = None, keep: dict | None = None):
    ctx = browser.new_context(viewport={"width": 1280, "height": 800})
    ctx.add_init_script(PAST_INTRO)
    if shell:
        ctx.add_init_script(f"window.Capacitor = {{ getPlatform: () => {json.dumps(shell)} }};")
    seed = {"nines.save": save, **(keep or {})}
    ctx.add_init_script(f"if (!sessionStorage.getItem('seeded')) {{ for (const [k, v] of Object.entries({json.dumps(seed)})) localStorage.setItem(k, v); sessionStorage.setItem('seeded', '1'); }}")
    ctx.route(ENDPOINT, issuer)
    page = ctx.new_page()
    page.on("request", lambda r: None if r.url.startswith(origin) or r.url.startswith(("data:", "blob:")) or r.url == ENDPOINT else outside.append(r.url))
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto(origin + BASE + "index.html")
    page.wait_for_selector("canvas")
    page.wait_for_timeout(1500)
    return ctx, page


def open_gate(page: Page) -> None:
    p = Player(page, "junior-village", (38, 15), "right")
    p.tap("right", 150)
    page.wait_for_timeout(800)
    check(pg.gate_open(page), "walking into the gate opens the gate screen")


def storage(page: Page, key: str):
    return page.evaluate("(k) => localStorage.getItem(k)", key)


def reload(page: Page) -> None:
    page.reload()
    page.wait_for_selector("canvas")
    page.wait_for_timeout(2000)


def main() -> None:
    keys = json.loads(pg.node("keypair"))
    build(keys["publicKey"])
    bundle = "".join(f.read_text() for f in (OUT / "assets").glob("*.js"))
    check(TEST_LINK in bundle and ENDPOINT in bundle, "the build carries the test-mode Payment Link and the endpoint")
    csp = re.search(r'connect-src [^;"]*', (OUT / "index.html").read_text()).group(0)
    check(csp == f"connect-src 'self' {ENDPOINT}", f"the CSP allows exactly the endpoint: {csp}")
    httpd, origin = pg.serve()
    outside: list[str] = []
    errors: list[str] = []
    shots: list[str] = []
    at_gate = pg.save_json(False, (38, 15), "right")
    try:
        with sync_playwright() as pw:
            browser = pw.chromium.launch(executable_path=CHROME) if CHROME else pw.chromium.launch()
            try:
                print("the website's gate screen: the shop, the notice, the app's own way to buy")
                issuer = Issuer("ok")
                ctx, page = open_page(browser, origin, at_gate, outside, errors, issuer)
                open_gate(page)
                shop = page.locator("a.pg-shop")
                check(shop.count() == 1, "one Support Nines link")
                check(shop.get_attribute("href") == TEST_LINK and shop.get_attribute("target") == "_blank", "it opens the test-mode Payment Link in a new tab")
                check("noopener" in (shop.get_attribute("rel") or ""), "without an opener")
                check(shop.inner_text() == "Support Nines, €1", f"its text: {shop.inner_text()!r}")
                text = page.locator(".pg-root").inner_text()
                check("checks the code once with our server" in text and "No account, no IP address kept" in text, "the notice says what is sent, before Unlock")
                check("Have the Android app? There you buy through Google Play" in text, "the Android app's own way to buy")
                # the Bazibo line (release flag baziboCode) rightly says a BZB1 code is sent nowhere: it is never counted
                bazibo = page.locator(".pg-bazibo")
                if pg.PROD_BAZIBO:
                    check(bazibo.count() == 1 and "sent nowhere" in bazibo.inner_text(), "the Bazibo line says a Bazibo code is sent nowhere")
                rest = text.replace(bazibo.inner_text(), "") if bazibo.count() else text
                check("does not sell the unlock" not in rest and "sent nowhere" not in rest, "no other text that says the website sells nothing or sends nothing")
                check(storage(page, "nines.device") is None, "no device number before a code is entered")
                shots.append(pg.shot(page, "webshop-gate.png"))

                print("a valid code: unlocked at once, one POST, ok remembered")
                good = pg.node("sign", keys["seed"])
                msg = pg.enter_code(page, good)
                check("Unlocked" in msg, f"the code unlocks: {msg!r}")
                page.wait_for_timeout(800)
                check(len(issuer.bodies) == 1, f"one request: {issuer.bodies}")
                body = issuer.bodies[0]
                check(set(body) == {"code", "device"} and body["code"] == good and re.fullmatch(r"[0-9a-f]{32}", body["device"]), f"it sends the code and a 32-hex device number: {body}")
                check(issuer.cookies == [""], "no cookies")
                check(storage(page, "nines.device") == body["device"], "the device number is kept next to the save")
                code_id = json.loads(storage(page, "nines.activation"))
                check(list(code_id.values()) == ["activated"], f"ok is remembered: {code_id}")
                check(pg.game_save(page)["unlock"] == good, "the save holds the code")
                check("nines.device" not in storage(page, "nines.save"), "the device number is not in the save")
                reload(page)
                check(len(issuer.bodies) == 1, "nothing is asked after a reload")
                ctx.close()

                print("the server says limit: the unlock goes again, with the reason")
                issuer = Issuer("limit")
                ctx, page = open_page(browser, origin, at_gate, outside, errors, issuer)
                open_gate(page)
                pg.enter_code(page, pg.node("sign", keys["seed"]))
                page.wait_for_function("() => (document.querySelector('.pg-msg')?.textContent || '').includes('5 devices')", timeout=8000)
                check(pg.game_save(page)["unlock"] is None, "the code left the save")
                check(page.locator(".pg-code").count() == 1, "the code field is back")
                shots.append(pg.shot(page, "webshop-limit.png"))
                ctx.close()

                print("no answer: the unlock stays; one more try at the next start, then none")
                issuer = Issuer("fail")
                ctx, page = open_page(browser, origin, at_gate, outside, errors, issuer)
                open_gate(page)
                kept = pg.node("sign", keys["seed"])
                pg.enter_code(page, kept)
                page.wait_for_function("() => (localStorage.getItem('nines.activation') || '').includes('pending')", timeout=8000)
                check(pg.game_save(page)["unlock"] == kept, "the unlock stays without an answer")
                reload(page)
                page.wait_for_function("() => (localStorage.getItem('nines.activation') || '').includes('retried')", timeout=8000)
                check(len(issuer.bodies) == 2 and pg.game_save(page)["unlock"] == kept, "one more try at the next start, the unlock still there")
                reload(page)
                check(len(issuer.bodies) == 2, "and none after that")
                ctx.close()

                print("a code that came with a save is counted once at start")
                issuer = Issuer("ok")
                moved = json.loads(at_gate)
                moved["game"]["unlock"] = pg.node("sign", keys["seed"])
                ctx, page = open_page(browser, origin, json.dumps(moved), outside, errors, issuer)
                page.wait_for_timeout(1500)
                check(len(issuer.bodies) == 1 and issuer.bodies[0]["code"] == moved["game"]["unlock"], "counted once at start")
                ctx.close()

                for shell in ("ios", "android"):
                    print(f"the {shell} app: no link, no web price, no code field, no request")
                    issuer = Issuer("limit")
                    ctx, page = open_page(browser, origin, at_gate, outside, errors, issuer, shell=shell)
                    open_gate(page)
                    text = page.locator(".pg-root").inner_text()
                    # the Android app takes a code the player already has on its gate screen while baziboCode is on
                    # (paygate_smoke.py checks that field); iOS never under Apple's buy button
                    fields = 1 if shell == "android" and pg.PROD_BAZIBO else 0
                    check(page.locator("a.pg-shop").count() == 0 and page.locator(".pg-code").count() == fields, f"{shell}: no shop link, {fields} code field(s)")
                    check("€" not in text and "Stripe" not in text and "worldofnines" not in text and "website" not in text.lower(), f"{shell}: no web price and no website: {text!r}")
                    check(TEST_LINK not in page.content(), f"{shell}: the link is nowhere on the page")
                    shots.append(pg.shot(page, f"webshop-{shell}.png"))
                    page.keyboard.press("Escape")
                    ctx.close()
                    # with a code in the save (brought by Transfer progress): kept, and never sent
                    moved = json.loads(at_gate)
                    moved["game"]["unlock"] = pg.node("sign", keys["seed"])
                    ctx, page = open_page(browser, origin, json.dumps(moved), outside, errors, issuer, shell=shell)
                    page.wait_for_timeout(1500)
                    check(issuer.bodies == [] and storage(page, "nines.device") is None, f"{shell}: no request and no device number")
                    check(pg.game_save(page)["unlock"] == moved["game"]["unlock"], f"{shell}: the code stays in the save")
                    ctx.close()
                check(not errors, f"no page errors {errors}")
            finally:
                browser.close()
    finally:
        httpd.shutdown()
    check(outside == [], f"no other request left the origin {outside}")
    print("webshop smoke passed; screenshots:")
    for s in shots:
        print("  " + s)


if __name__ == "__main__":
    main()
