"""Phone screenshots for the Google Play listing, taken from the real game (dist/) the way the
browser smoke tests play it, in English and Dutch.

A phone in portrait: 360 x 640 CSS px at a device pixel ratio of 3, so a screenshot is 1080 x 1920 px
(9:16); the terminal is shot as a player sees it on a phone, held sideways (640 x 360, so 1920 x 1080:
release flag mobileTerminal, on since 11 Dec 2026). Both are inside Play's rules for phone screenshots
(PNG or JPEG, each side 320 to 3840 px, the long side at most twice the short one; 1080 px or more on the
short side for Play's larger placements). The touch controls show, as on a phone. Saves are seeded, so
each run shows the same scenes.

After `npm run build`, one browser at a time and under the memory cap from AGENTS.md:

  timeout -s KILL 900 systemd-run --user --scope -q -p MemoryMax=1500M -p MemorySwapMax=0 \\
    uv run -q --with-requirements tests/e2e/requirements.txt python -u tools/store/screenshots.py [en|nl]

It writes store/screenshots/<locale>/01-village.png ... 08-metropolis.png:

  1. Junior Village with the D-pad and the round A and B buttons;
  2. the terminal in the disk-full quest on a phone held sideways, after df and du (landscape);
  3. the same terminal further on: a long ls -lh in about 80 columns, the next command typed (landscape);
  4. a battle: the rate-limiter interview in the war room, one round in;
  5. the Career Trail with the Junior quests lit;
  6. Medior City: Petra, the career coach, and the career screen;
  7. Medior City's boulevard;
  8. Senior Metropolis: the financial quarter, with Stuiverstroom and the Conflict Marker bar.

With --app-store it makes the App Store's sets instead (store/app-store.md; tools/store/app_store.py
uploads them): the same eight scenes at Apple's required sizes, an iPhone 6.9" (430 x 932 CSS px at 3x:
1290 x 2796, the terminal 2796 x 1290) and an iPad 13" (1032 x 1376 at 2x: 2064 x 2752, the terminal
2752 x 2064), into store/app-store/<locale>/{iphone,ipad}/, and the in-app purchase's review screenshot,
store/app-store/iap-review.png: the gate screen as the iPhone app shows it (the page gets a stand-in for
the iOS shell and the App Store's plugin, with the App Store's price), from the menu's Supporter unlock.

  ... python -u tools/store/screenshots.py --app-store [en|nl]

It fails on any request that leaves the origin and on any page error.
"""

from __future__ import annotations

import json
import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "tests" / "e2e"))

from playwright.sync_api import Page, sync_playwright  # noqa: E402

from battle_smoke import INTERVIEW, answer_for, card_ids, pick_by_click, press_until_overlay  # noqa: E402
from medior_smoke import career_open  # noqa: E402
from smoke import BASE, DIST, run, serve  # noqa: E402

OUT = ROOT / "store" / "screenshots"
SIZE = (1080, 1920)
LANDSCAPE = (SIZE[1], SIZE[0])
APP_STORE = ROOT / "store" / "app-store"
# Apple's required sizes (App Store Connect, screenshot specifications): the pixels, and the pixel ratio
APPLE = {"iphone": ((1290, 2796), 3), "ipad": ((2064, 2752), 2)}
# The iOS shell and cordova-plugin-purchase, stood in for on the page (only for iap-review.png): what
# src/game/native.ts and src/game/billing-native.ts read, with the App Store's Dutch price
IOS_SHELL = """
window.Capacitor = { getPlatform: () => 'ios', Plugins: { Keyboard: { setAccessoryBarVisible: () => Promise.resolve() } } };
(() => {
  const when = { approved: () => when, finished: () => when, receiptUpdated: () => when };
  const product = { pricing: { price: '€0,99' }, getOffer: () => ({ id: 'supporter_unlock' }) };
  window.CdvPurchase = {
    Platform: { GOOGLE_PLAY: 'android-playstore', APPLE_APPSTORE: 'ios-appstore' },
    ProductType: { NON_CONSUMABLE: 'non consumable' },
    ErrorCode: { PAYMENT_CANCELLED: 6777006 },
    LogLevel: { WARNING: 1 },
    store: {
      verbosity: 0, minTimeBetweenUpdates: 0,
      register() {}, when: () => when, initialize: () => Promise.resolve([]), update: () => Promise.resolve(),
      get: () => product, owned: () => false, order: () => Promise.resolve(undefined), restorePurchases: () => Promise.resolve(undefined),
    },
  };
})();
"""

JUNIOR_DONE = {
    "disk-full": "done", "service-down": "done", "broken-pipeline": "done", "its-always-dns": "done",
    "crashloop-config": "done", "night-pager": "done", "friday-scope": "done",
}


def save(locale: str, player: dict, quests: dict, **extra) -> str:
    game = {
        "locale": locale, "money": 430, "xp": {"linux": 60, "cicd": 25, "networking": 20, "incident": 30, "kubernetes": 15},
        "quests": quests, "items": ["raspberry-pi"], "flags": {}, "tech_debt": 0, "seed": 4242, "ticks": 3,
        "claimed": [], "tokens": 2, "hints": {}, "path": None, "karma": 10, "strikes": 0, "caught": 0,
        "probation": False, "contractor": False, "earlyPlayer": True, "player": player, **extra,
    }
    return json.dumps({"format": "nines-save", "version": 5, "game": game})


class Shooter:
    def __init__(self, browser, origin: str, device: dict, locale: str, out: Path | None = None, size: tuple[int, int] = SIZE, ratio: int = 3):
        self.browser, self.origin, self.device, self.locale = browser, origin, device, locale
        self.size, self.ratio = size, ratio
        self.outside: list[str] = []
        self.errors: list[str] = []
        self.out = out or OUT / locale
        self.out.mkdir(parents=True, exist_ok=True)
        self.files: list[Path] = []

    def open(self, save_json: str, landscape: bool = False, init: str = "") -> Page:
        device = self.device
        if landscape:
            w, h = self.size[1] // self.ratio, self.size[0] // self.ratio
            device = {**device, "viewport": {"width": w, "height": h}, "screen": {"width": w, "height": h}}
        ctx = self.browser.new_context(**device)
        ctx.add_init_script(f"localStorage.setItem('nines.save', {json.dumps(save_json)});")
        if init:
            ctx.add_init_script(init)
        page = ctx.new_page()
        page.on("request", lambda r: None if r.url.startswith((self.origin, "data:", "blob:")) else self.outside.append(r.url))
        page.on("pageerror", lambda e: self.errors.append(str(e)))
        page.goto(self.origin + BASE)
        page.wait_for_selector("canvas")
        page.wait_for_timeout(1500)  # boot, map fade-in
        return page

    def shot(self, page: Page, name: str) -> None:
        page.wait_for_timeout(400)
        path = self.out / name
        page.screenshot(path=str(path))
        self.files.append(path)
        print(f"  shot {path.relative_to(ROOT)}")
        page.context.close()


def village(s: Shooter) -> None:
    page = s.open(save(s.locale, {"map": "junior-village", "x": 19, "y": 16, "facing": "down"}, {"disk-full": "done"}))
    s.shot(page, "01-village.png")


def open_rack(s: Shooter) -> Page:
    """The disk-full terminal on a phone held sideways (the phone's terminal: about 80 columns)."""
    page = s.open(save(s.locale, {"map": "server-room", "x": 4, "y": 4, "facing": "up"}, {"service-down": "done"}), landscape=True)
    page.keyboard.press("Enter")  # the rack in front: rack-web-01, the disk-full quest
    # a phone's terminal (src/game/terminal/phone.ts isPhone: the short side under 500 CSS px); an iPad's is the full one
    phone = min(s.size) // s.ratio < 500
    page.locator(".nt-overlay.nt-phone" if phone else ".nt-overlay").wait_for(state="visible", timeout=5000)
    page.wait_for_timeout(300)
    return page


def terminal(s: Shooter) -> None:
    page = open_rack(s)
    run(page, "df -h", "/dev/sdb1")
    run(page, "du -sh /var/*", "/var/log")
    page.locator(".nt-input").click()
    page.keyboard.type("cd /var/log")
    s.shot(page, "02-terminal.png")


def terminal_wide(s: Shooter) -> None:
    page = open_rack(s)
    run(page, "cd /var/log/nginx")
    run(page, "ls -lh", "access.log")
    page.locator(".nt-input").click()
    page.keyboard.type("du -ch *.gz | tail -1")
    s.shot(page, "03-terminal-wide.png")


def battle(s: Shooter) -> None:
    page = s.open(save(s.locale, {"map": "junior-village", "x": 37, "y": 15, "facing": "up"}, JUNIOR_DONE))
    press_until_overlay(page)
    page.wait_for_timeout(500)
    for card in answer_for(card_ids(page), INTERVIEW)[:1]:
        pick_by_click(page, card)
    s.shot(page, "04-battle.png")


def trail(s: Shooter) -> None:
    page = s.open(save(s.locale, {"map": "junior-village", "x": 19, "y": 16, "facing": "down"}, JUNIOR_DONE))
    page.locator(".tc-menu").click()
    page.wait_for_timeout(400)
    page.keyboard.press("Enter")  # the first item: Career Trail
    page.wait_for_timeout(800)
    s.shot(page, "05-career-trail.png")


def coach(s: Shooter) -> None:
    quests = {**JUNIOR_DONE, "rate-limiter-interview": "done"}
    page = s.open(save(s.locale, {"map": "medior-city", "x": 8, "y": 13, "facing": "up"}, quests))
    page.keyboard.press("Enter")  # Petra, the career coach
    page.wait_for_timeout(700)
    for _ in range(20):
        if career_open(page):
            break
        page.keyboard.press("Enter")
        page.wait_for_timeout(800)
    if not career_open(page):
        raise AssertionError("the career screen did not open after Petra's lines")
    page.keyboard.press("ArrowRight")  # SRE
    page.wait_for_timeout(300)
    s.shot(page, "06-career-coach.png")


def city(s: Shooter) -> None:
    quests = {**JUNIOR_DONE, "rate-limiter-interview": "done"}
    page = s.open(save(s.locale, {"map": "medior-city", "x": 13, "y": 13, "facing": "down"}, quests, path="sre"))
    s.shot(page, "07-medior-city.png")


def metropolis(s: Shooter) -> None:
    quests = {**JUNIOR_DONE, "rate-limiter-interview": "done", "url-shortener": "done", "ticket-booking-interview": "done"}
    page = s.open(save(s.locale, {"map": "senior-metropolis", "x": 12, "y": 13, "facing": "down"}, quests, path="sre"))
    s.shot(page, "08-metropolis.png")


def iap_review(s: Shooter) -> None:
    """The gate screen in the iPhone app, as a player meets it walking into the gate to Medior City
    (the menu's Supporter unlock opens the same screen): Buy with the App Store's price, and Restore purchase."""
    quests = {**JUNIOR_DONE, "rate-limiter-interview": "done"}
    page = s.open(save(s.locale, {"map": "junior-village", "x": 38, "y": 15, "facing": "right"}, quests, earlyPlayer=False), init=IOS_SHELL)
    page.keyboard.down("ArrowRight")
    page.wait_for_timeout(150)
    page.keyboard.up("ArrowRight")
    page.locator(".pg-root").wait_for(state="visible", timeout=5000)
    page.locator(".pg-buy").wait_for(state="visible", timeout=10000)
    page.wait_for_timeout(600)
    s.shot(page, "iap-review.png")


def png_size(path: Path) -> tuple[int, int]:
    data = path.read_bytes()
    return int.from_bytes(data[16:20], "big"), int.from_bytes(data[20:24], "big")


def main() -> None:
    if not (DIST / "index.html").exists():
        sys.exit("dist/ is missing: run npm run build first")
    args = sys.argv[1:]
    apple = "--app-store" in args
    locales = [a for a in args if not a.startswith("--")] or ["en", "nl"]
    httpd, origin = serve()
    try:
        with sync_playwright() as p:
            exe = os.environ.get("CHROME")  # as in the smoke tests: a browser other than Playwright's own
            browser = p.chromium.launch(**({"executable_path": exe} if exe else {}), args=["--disable-gpu"])
            sets = [(kind, APP_STORE / "{locale}" / kind, size, ratio) for kind, (size, ratio) in APPLE.items()] if apple else [("play", OUT / "{locale}", SIZE, 3)]
            for locale in locales:
                for kind, out, size, ratio in sets:
                    print(f"screenshots: {locale} {kind}")
                    device = {
                        **p.devices["Pixel 7"],
                        "viewport": {"width": size[0] // ratio, "height": size[1] // ratio},
                        "screen": {"width": size[0] // ratio, "height": size[1] // ratio},
                        "device_scale_factor": ratio,
                        "locale": "nl-NL" if locale == "nl" else "en-US",
                    }
                    s = Shooter(browser, origin, device, locale, Path(str(out).format(locale=locale)), size, ratio)
                    s.out.mkdir(parents=True, exist_ok=True)
                    for scene in (village, terminal, terminal_wide, battle, trail, coach, city, metropolis):
                        scene(s)
                    # the purchase's review screenshot: one, from the English iPhone
                    if kind == "iphone" and locale == "en":
                        s.out = APP_STORE
                        iap_review(s)
                    for f in s.files:
                        want = (size[1], size[0]) if "terminal" in f.name else size
                        if png_size(f) != want:
                            raise AssertionError(f"{f} is {png_size(f)}, not {want}")
                    if s.outside or s.errors:
                        raise AssertionError(f"requests outside the origin: {s.outside}; page errors: {s.errors}")
            browser.close()
    finally:
        httpd.shutdown()
    print("done")


if __name__ == "__main__":
    main()
