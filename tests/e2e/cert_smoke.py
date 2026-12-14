"""Browser check of the expired certificate (release flag certQuest; DESIGN.md, The expired certificate).

Builds the game with the flag on into test-results/preview-cert (never dist/) and checks it with
tools/check-dist.mjs, unless CERT_BUILD names a build already made (CI's). Then, from a save past Bas's
first outage, standing in the server room:

  1. rack JV-A2 opens web-02; curl and openssl s_client show the expired certificate;
  2. certbot renews it, and the site still fails until nginx reloads (the objective stays open);
  3. certbot certonly --expand puts www in, a reload serves it, and the timer goes on: the quest is won
     and pays;
  4. production (dist/, the flag off): the same save in front of the same rack opens no terminal, and
     dist/ names none of it (check-dist).

No request leaves the page's origin. By hand, under the memory cap from AGENTS.md (after npm run build):

  timeout -s KILL 900 systemd-run --user --scope -q -p MemoryMax=1500M -p MemorySwapMax=0 \\
    uv run -q --with-requirements tests/e2e/requirements.txt python -u tests/e2e/cert_smoke.py [screenshot-dir]
"""

from __future__ import annotations

import json
import os
import subprocess
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from playwright.sync_api import Page, sync_playwright  # noqa: E402

from smoke import BASE, DIST, ROOT, Grid, Player, finish, objectives, open_terminal, run, term_text, PAST_INTRO  # noqa: E402
from observatory_smoke import serve_preview  # noqa: E402

SHOTS = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "test-results" / "cert-shots"
OUT = Path(os.environ["CERT_BUILD"]) if os.environ.get("CERT_BUILD") else ROOT / "test-results" / "preview-cert"
SITE = "juniorvillage.example.test"
OUTSIDE: list[str] = []
ERRORS: list[str] = []


def build() -> None:
    env = {k: v for k, v in os.environ.items() if not k.startswith("NINES_")}
    on = {**env, "NINES_RELEASE": "certQuest"}
    subprocess.run(["npx", "vite", "build", "--outDir", str(OUT), "--emptyOutDir", "--logLevel", "warn"], cwd=ROOT, env=on, check=True)


def save_json() -> str:
    """A game past Bas's first outage (service-down done), in the server room by the door, facing up."""
    room = Grid("server-room")
    _, x, y = room.objects["entrance"]
    done = ["disk-full", "service-down", "broken-pipeline"]
    game = {
        "locale": "en",
        "money": 0,
        "xp": {},
        "quests": {q: "done" for q in done},
        "items": [],
        "flags": {},
        "tech_debt": 0,
        "seed": 4242,
        "ticks": 3,
        "claimed": [],
        "player": {"map": "server-room", "x": x, "y": y, "facing": "up"},
    }
    return json.dumps({"format": "nines-save", "version": 2, "game": game})


def context(browser):
    ctx = browser.new_context(viewport={"width": 1280, "height": 800}, locale="en-US")
    ctx.add_init_script(PAST_INTRO)
    # in a try, as PAST_INTRO: the script runs in every document, and one without storage throws
    ctx.add_init_script(f"try {{ if (!sessionStorage.getItem('seeded')) {{ localStorage.setItem('nines.save', {json.dumps(save_json())}); sessionStorage.setItem('seeded', '1'); }} }} catch (e) {{}}")
    ctx.on("request", lambda r: OUTSIDE.append(r.url) if not r.url.startswith("http://127.0.0.1:") and not r.url.startswith(("data:", "blob:")) else None)
    ctx.on("page", lambda pg: pg.on("pageerror", lambda e: ERRORS.append(str(e))))
    return ctx


def player(page: Page) -> tuple[Player, Grid]:
    room = Grid("server-room")
    _, x, y = room.objects["entrance"]
    return Player(page, "server-room", (x, y), "up"), room


def play(page: Page) -> None:
    p, room = player(page)
    open_terminal(page, p, room, "rack-web-02")
    assert "web-02" in term_text(page), term_text(page)
    page.screenshot(path=str(SHOTS / "01-web-02.png"))
    run(page, "cat ~/ticket.txt", "Your connection is not")
    run(page, f"curl -I https://{SITE}", "certificate has expired")
    run(page, f"openssl s_client -connect {SITE}:443", "Verify return code: 10 (certificate has expired)")
    page.screenshot(path=str(SHOTS / "02-s-client.png"))
    run(page, f"openssl x509 -in /etc/letsencrypt/live/{SITE}/cert.pem -noout -enddate -ext subjectAltName", f"DNS:{SITE}")
    run(page, "sudo certbot certificates", "INVALID: EXPIRED")
    run(page, "sudo certbot renew", "Congratulations, all renewals succeeded")
    # renewed on disk, not yet served: the first objective stays open until nginx reloads
    run(page, f"curl -I https://{SITE}", "certificate has expired")
    assert objectives(page) == (0, 3), objectives(page)
    page.screenshot(path=str(SHOTS / "03-renewed-not-served.png"))
    run(page, "sudo systemctl reload nginx")
    page.wait_for_function("() => document.querySelectorAll('.nt-objectives li.nt-done').length === 1", timeout=5000)
    run(page, f"curl -I https://www.{SITE}", "no alternative certificate subject name")
    run(page, f"sudo certbot certonly --webroot -w /var/www/village -d {SITE} -d www.{SITE} --expand", "Successfully received certificate.")
    run(page, "sudo systemctl reload nginx")
    page.wait_for_function("() => document.querySelectorAll('.nt-objectives li.nt-done').length === 2", timeout=5000)
    run(page, "systemctl list-timers --all", "certbot.timer")
    page.screenshot(path=str(SHOTS / "04-timers.png"))
    run(page, "sudo systemctl enable --now certbot.timer")
    finish(page, "Not private", "€200")
    quests = json.loads(page.evaluate("localStorage.getItem('nines.save')"))["game"]["quests"]
    assert quests.get("expired-cert") == "done", quests
    page.screenshot(path=str(SHOTS / "05-done.png"))


def production(page: Page) -> None:
    """dist/ without the flag: the rack is a rack, Enter in front of it opens no terminal."""
    p, room = player(page)
    _, rx, ry = room.objects["rack-web-01"]  # the rack's neighbour, a terminal in every build
    spot = (rx - 1, ry + 1)  # below JV-A2's lower tile
    p.go_to(room, spot)
    p.face("up")
    page.keyboard.press("Enter")
    page.wait_for_timeout(1500)
    assert page.locator(".nt-overlay").count() == 0, "production opened a terminal on JV-A2"
    page.screenshot(path=str(SHOTS / "06-production-rack.png"))


def main() -> int:
    if not (DIST / "index.html").exists():
        print("dist/ is missing: run npm run build first", file=sys.stderr)
        return 2
    SHOTS.mkdir(parents=True, exist_ok=True)
    if not os.environ.get("CERT_BUILD"):
        build()
    subprocess.run(["node", "tools/check-dist.mjs", str(OUT), "--release=certQuest"], cwd=ROOT, check=True)
    # production has the flag off (src/core/flags.json) and none of the quest (check-dist's certQuest names)
    assert json.loads((ROOT / "src" / "core" / "flags.json").read_text())["certQuest"] is False
    subprocess.run(["node", "tools/check-dist.mjs", str(DIST)], cwd=ROOT, check=True)
    with sync_playwright() as pw:
        exe = os.environ.get("CHROME")
        browser = pw.chromium.launch(**({"executable_path": exe} if exe else {}), args=["--disable-gpu"])
        httpd, origin = serve_preview(OUT)
        ctx = context(browser)
        page = ctx.new_page()
        page.goto(origin + BASE)
        page.wait_for_timeout(2500)
        play(page)
        ctx.close()
        httpd.shutdown()
        print("  the expired certificate: played to a win on the flag-on build")
        httpd, origin = serve_preview(DIST)
        ctx = context(browser)
        page = ctx.new_page()
        page.goto(origin + BASE)
        page.wait_for_timeout(2500)
        production(page)
        ctx.close()
        httpd.shutdown()
        print("  production: no terminal on rack JV-A2")
        browser.close()
    assert not OUTSIDE, OUTSIDE
    assert not ERRORS, ERRORS
    print("cert smoke: ok")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
