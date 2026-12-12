"""Browser check of the observatory with the vendors' CLIs (Mark, 10 Dec 2026): every quest played to
"Quest complete" in the terminal with gcx, promtool, logcli and amtool, on a desktop (keyboard) and on a
phone (touch: the D-pad, the use button, the terminal's input field).

Two ways to run it:

  local:   builds the observatory preview into test-results/preview-observatory (never dist/), with no
           barrier, and starts on Observatory Hill;
  --url:   a preview put online (docs/how-to/preview.md): a new game starts below the barrier in Junior
           Village; the password comes from PREVIEW_PASSWORD in the environment (never an argument, never
           printed), the barrier asks for it, the trail leads up to the hill.

Per mode, desktop and phone: into the dome, and at each desk the quest's CLI solution (First light: gcx
dashboards get and a panel query drawn with -o graph; Reading the stars: gcx datasources prometheus query,
then the upstream; Logs in the dark: logcli series and gcx datasources loki query, then the setting; Night
watch: the rule in the editor, promtool test rules, the reload, amtool alert query until it pages, the
rollback), each ending in "Quest complete". No request may leave the page's origin. By hand, under the
memory cap from AGENTS.md:

  timeout -s KILL 1500 systemd-run --user --scope -q -p MemoryMax=1500M -p MemorySwapMax=0 \\
    uv run -q --with-requirements tests/e2e/requirements.txt python -u tests/e2e/observatory_cli_smoke.py \\
    [--url https://nines-observatory-preview.pages.dev/] [--only desktop|phone] [screenshot-dir]
"""

from __future__ import annotations

import os
import subprocess
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from playwright.sync_api import Page, sync_playwright  # noqa: E402

from smoke import BASE, ROOT, Grid, Player, Touch, term_text, PAST_INTRO  # noqa: E402
from observatory_smoke import serve_preview  # noqa: E402

ARGS = sys.argv[1:]


def arg(name: str) -> str | None:
    return ARGS[ARGS.index(name) + 1] if name in ARGS else None


URL = arg("--url")
ONLY = arg("--only")
REST = [a for i, a in enumerate(ARGS) if not a.startswith("--") and (i == 0 or ARGS[i - 1] not in ("--url", "--only"))]
SHOTS = Path(REST[0]) if REST else ROOT / "test-results" / "observatory-cli-shots"
OUT = ROOT / "test-results" / "preview-observatory"
WORD = os.environ.get("PREVIEW_PASSWORD", "")

P99 = "histogram_quantile(0.99, sum by (le, service) (rate(http_request_duration_seconds_bucket[5m])))"
RULE = (
    "groups:\n  - name: checkout\n    rules:\n      - alert: CheckoutHighErrorRate\n"
    '        expr: sum(rate(http_requests_total{service="checkout",code=~"5.."}[5m])) / sum(rate(http_requests_total{service="checkout"}[5m])) > 0.05\n'
    "        for: 5m\n        labels:\n          severity: page\n        annotations:\n          summary: Checkout is failing requests\n"
)
# per desk: the lines to type, each with a text the screen must show after it
QUESTS: list[tuple[str, str, list[tuple[str, str]]]] = [
    ("desk-dashboard", "First light", [
        ("gcx dashboards get checkout-overview -o wide", "p99 latency by service"),
        (f"gcx datasources prometheus query '{P99}' --since 30m -o graph", '{service="payments-db"}'),
        ("sed -i 's/^Culprit:/Culprit: payments-db/' ~/incident.md", ""),
    ]),
    ("desk-queries", "Reading the stars", [
        ("gcx datasources prometheus query 'sum by (instance) (rate(http_requests_total{code=~\"5..\"}[5m]))'", '{instance="api-3:8080"}'),
        ("sudo sed -i '/api-3/d' /etc/nginx/conf.d/api.conf", ""),
        ("sudo systemctl reload nginx", ""),
    ]),
    ("desk-logs", "Logs in the dark", [
        ("logcli series '{env=\"prod\"}'", '{app="checkout", env="prod"}'),
        ("gcx datasources loki query '{app=\"checkout\"} |= \"error\"'", "no such host"),
        ("sudo sed -i 's/payments.internl/payments.internal/' /etc/checkout/checkout.env", ""),
        ("sudo systemctl restart checkout", ""),
    ]),
]
OUTSIDE: list[str] = []
ERRORS: list[str] = []


def build() -> None:
    env = {k: v for k, v in os.environ.items() if not k.startswith("NINES_")}
    env.update({"NINES_RELEASE": "observatory", "NINES_PREVIEW": "observatory"})
    subprocess.run(["npx", "vite", "build", "--outDir", str(OUT), "--emptyOutDir", "--logLevel", "warn"], cwd=ROOT, env=env, check=True)


class Driver:
    """Keyboard or touch: walking, using what the player faces, typing in the terminal."""

    def __init__(self, page: Page, phone: bool, grid: Grid, pos: tuple[int, int], facing: str):
        self.page, self.phone = page, phone
        self.k = Player(page, "", pos, facing)
        self.t = Touch(page, grid, pos, facing) if phone else None

    @property
    def pos(self) -> tuple[int, int]:
        return self.t.pos if self.t else self.k.pos

    def at(self, grid: Grid, pos: tuple[int, int], facing: str) -> None:
        if self.t:
            self.t.grid, self.t.pos, self.t.facing = grid, pos, facing
        else:
            self.k.pos, self.k.facing = pos, facing

    def walk(self, grid: Grid, steps: list[str]) -> None:
        if self.t:
            self.t.grid = grid
            self.t.dpad(steps)
        else:
            self.k.walk(grid, steps)

    def go_to(self, grid: Grid, spot: tuple[int, int]) -> None:
        self.walk(grid, grid.path(self.pos, spot))

    def face(self, d: str) -> None:
        if self.t:
            if self.t.facing != d:
                x, y = self.t.centre(f".tc-{d}")
                self.t.hold(x, y, 30)
                self.page.wait_for_timeout(200)
                self.t.facing = d
        else:
            self.k.face(d)

    def use(self) -> None:
        if self.t:
            self.t.button(".tc-use")
        else:
            self.page.keyboard.press("Enter")

    def events(self) -> None:
        """An event's line (the canary, the pager) holds the input until Next: read it and go on."""
        for _ in range(6):
            box = self.page.locator(".nt-dialog:not(.nt-donebox)")
            if box.count() == 0 or not box.is_visible():
                return
            self.tap_or_click(".nt-dialog:not(.nt-donebox) .nt-primary")

    def type_line(self, line: str) -> None:
        self.events()
        box = self.page.locator(".nt-input")
        if self.t:
            b = box.bounding_box()
            assert b, "no terminal input"
            self.page.touchscreen.tap(b["x"] + b["width"] / 2, b["y"] + b["height"] / 2)
            self.page.keyboard.insert_text(line)  # a phone's keyboard sends text, then its Enter key
        else:
            box.click()
            self.page.keyboard.type(line, delay=4)
        self.page.keyboard.press("Enter")
        self.page.wait_for_timeout(200)

    def tap_or_click(self, selector: str) -> None:
        el = self.page.locator(selector).first
        if self.t:
            b = el.bounding_box()
            assert b, selector
            self.page.touchscreen.tap(b["x"] + b["width"] / 2, b["y"] + b["height"] / 2)
        else:
            el.click()
        self.page.wait_for_timeout(300)


def wait_screen(page: Page, text: str, timeout: int = 8000) -> None:
    page.wait_for_function("s => document.querySelector('.nt-screen .xterm-rows').innerText.includes(s)", arg=text, timeout=timeout)


def complete(page: Page, d: Driver, title: str, tag: str) -> None:
    d.events()
    dialog = page.locator(".nt-dialog.nt-donebox")
    dialog.wait_for(state="visible", timeout=8000)
    text = dialog.inner_text()
    assert "Quest complete" in text, text
    page.screenshot(path=str(SHOTS / f"{tag}-{title.lower().replace(' ', '-')}.png"))
    # Continue closes it; then the giver's done lines in the HUD's dialogue box
    d.tap_or_click(".nt-dialog.nt-donebox .nt-primary")
    page.locator(".nt-overlay").wait_for(state="detached", timeout=5000)
    for _ in range(12):
        page.wait_for_timeout(450)
        d.use()
        page.wait_for_timeout(250)
        if page.locator(".nt-overlay").count() > 0:
            break
    else:
        raise AssertionError("the world did not take control back after the quest")
    d.type_line("exit")
    page.locator(".nt-overlay").wait_for(state="detached", timeout=5000)
    page.wait_for_timeout(300)
    print(f"  {tag}: {title}: Quest complete")


def open_desk(page: Page, d: Driver, hall: Grid, desk: str) -> None:
    spot, facing = hall.stand_by(desk, d.pos)
    d.go_to(hall, spot)
    d.face(facing)
    d.use()
    page.locator(".nt-overlay").wait_for(state="visible", timeout=6000)
    page.wait_for_timeout(300)


def night_watch(page: Page, d: Driver, hall: Grid, tag: str) -> None:
    open_desk(page, d, hall, "desk-alerts")
    d.type_line("edit /etc/prometheus/rules/checkout.yml")
    area = page.locator(".nt-area")
    area.wait_for(state="visible", timeout=5000)
    if d.t:
        b = area.bounding_box()
        page.touchscreen.tap(b["x"] + 20, b["y"] + 20)
        page.keyboard.insert_text(RULE)
        d.tap_or_click(".nt-editor .nt-primary")
    else:
        area.click()
        page.keyboard.press("Control+A")
        page.keyboard.press("Delete")
        page.keyboard.insert_text(RULE)
        page.keyboard.press("Control+S")
    page.locator(".nt-editor").wait_for(state="hidden", timeout=5000)
    d.type_line("promtool test rules ~/checkout_test.yml")
    wait_screen(page, "SUCCESS")
    d.type_line("curl -X POST localhost:9090/-/reload")
    for _ in range(16):
        d.type_line("amtool alert query")
        if "Checkout is failing requests" in term_text(page):
            break
    wait_screen(page, "Checkout is failing requests")
    page.screenshot(path=str(SHOTS / f"{tag}-night-watch-paged.png"))
    d.type_line("sed -i 's/1.42.0-canary/1.41.0/' /srv/checkout/VERSION")
    d.type_line("sudo systemctl restart checkout")
    for _ in range(16):
        d.events()
        if page.locator(".nt-dialog.nt-donebox").count() > 0 and page.locator(".nt-dialog.nt-donebox").is_visible():
            break
        d.type_line("amtool alert query")
    complete(page, d, "Night watch", tag)


def barrier_and_trail(page: Page, d: Driver, village: Grid) -> None:
    """A preview online: the barrier asks for the word; then up the trail to the hill."""
    _, gx, gy = village.objects["preview-gate"]
    d.at(village, (gx, gy), "up")
    if d.t:
        d.t.tap_tile((gx, gy - 2), 1)
    else:
        # one step up to the barrier, then walk into it: the bump opens its password screen
        d.walk(village, ["up"])
        d.k.tap("up", 150)
    page.locator(".nines-pvg").wait_for(state="visible", timeout=6000)
    page.screenshot(path=str(SHOTS / f"{'phone' if d.t else 'desktop'}-00-barrier.png"))
    field = page.locator(".nines-pvg .pvg-word")
    if d.t:
        d.tap_or_click(".nines-pvg .pvg-word")
        page.keyboard.insert_text(WORD)
        d.tap_or_click(".nines-pvg .pvg-primary")
    else:
        field.fill(WORD)
        field.press("Enter")
    page.locator(".nines-pvg").wait_for(state="detached", timeout=6000)
    assert page.evaluate("() => localStorage.getItem('nines.preview.gate')") == "1", "the barrier did not take the word"
    # up the trail: through the gap, north to the hill
    d.at(village, (gx, gy - 1) if not d.t else (gx, gy), "up")
    for _ in range(6):
        if page.evaluate("() => JSON.parse(localStorage.getItem('nines.save')).game.player.map") == "observatory-hill":
            break
        d.walk(village, ["up"])
    page.wait_for_function("() => JSON.parse(localStorage.getItem('nines.save')).game.player.map === 'observatory-hill'", timeout=8000)
    print(f"  {'phone' if d.t else 'desktop'}: the barrier took the word; up the trail")


def play(browser, origin: str, phone: bool) -> None:
    tag = "phone" if phone else "desktop"
    if phone:
        opts = {"viewport": {"width": 412, "height": 839}, "device_scale_factor": 2.6, "is_mobile": True, "has_touch": True, "locale": "en-US",
                "user_agent": "Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/129.0.0.0 Mobile Safari/537.36"}
    else:
        opts = {"viewport": {"width": 960, "height": 640}, "locale": "en-US"}
    ctx = browser.new_context(**opts)
    ctx.add_init_script(PAST_INTRO)
    # a phone that has seen "Rotate your phone" once (it asks once per device; mobile_terminal_smoke.py tests the card)
    ctx.add_init_script("try { localStorage.setItem('nines.termRotate', 'asked'); } catch (e) {}")
    ctx.on("request", lambda r: OUTSIDE.append(r.url) if not r.url.startswith(origin) and not r.url.startswith(("data:", "blob:")) else None)
    page = ctx.new_page()
    page.on("pageerror", lambda e: ERRORS.append(str(e)))
    base = "/" if URL else BASE
    page.goto(origin + base)
    page.wait_for_timeout(3000)
    hill = Grid("observatory-hill")
    if URL:
        village = Grid("junior-village")
        d = Driver(page, phone, village, village.objects["preview-gate"][1:], "up")
        barrier_and_trail(page, d, village)
        pos = page.evaluate("() => JSON.parse(localStorage.getItem('nines.save')).game.player")
        d.at(hill, (pos["x"], pos["y"]), pos.get("facing", "up"))
    else:
        _, x, y = hill.objects["preview-observatory"]
        d = Driver(page, phone, hill, (x, y), "up")
    # into the dome
    d.go_to(hill, (10, 7))
    d.walk(hill, ["up"])
    page.wait_for_function("() => JSON.parse(localStorage.getItem('nines.save')).game.player.map === 'observatory'", timeout=8000)
    page.wait_for_timeout(600)
    hall = Grid("observatory")
    _, ex, ey = hall.objects["entrance"]
    d.at(hall, (ex, ey), "up")
    for desk, title, lines in QUESTS:
        open_desk(page, d, hall, desk)
        for line, expect in lines:
            d.type_line(line)
            if expect:
                wait_screen(page, expect)
        page.wait_for_timeout(300)
        page.screenshot(path=str(SHOTS / f"{tag}-{desk}.png"))
        complete(page, d, title, tag)
    try:
        night_watch(page, d, hall, tag)
    except Exception:
        page.screenshot(path=str(SHOTS / f"{tag}-debug-night-watch.png"))
        raise
    ctx.close()


def main() -> None:
    SHOTS.mkdir(parents=True, exist_ok=True)
    httpd = None
    if URL:
        assert WORD, "PREVIEW_PASSWORD is not set"
        origin = URL.rstrip("/")
    else:
        build()
        httpd, origin = serve_preview(OUT)
    try:
        with sync_playwright() as pw:
            exe = os.environ.get("CHROME")
            browser = pw.chromium.launch(**({"executable_path": exe} if exe else {}))
            for phone in [False, True]:
                if ONLY and ONLY != ("phone" if phone else "desktop"):
                    continue
                play(browser, origin, phone)
            browser.close()
    finally:
        if httpd:
            httpd.shutdown()
    assert not ERRORS, ERRORS
    assert not OUTSIDE, f"requests outside the origin: {OUTSIDE}"
    print(f"observatory CLIs: every quest complete, screenshots in {SHOTS}")


if __name__ == "__main__":
    main()
