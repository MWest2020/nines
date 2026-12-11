"""Browser check of the terminal on a phone (release flag mobileTerminal, src/game/terminal/phone.ts; Mark's
mail of 11 Dec 2026: "scrolling a terminal screen is kinda difficult [...] detect when a screen is telephone
size? Only accept landscape or something?").

Two builds: dist/ (the flag off, as production) and a copy with the flag on: MOBILE_TERMINAL_BUILD names
one (CI's mentor hint preview, built with mentorHints,mobileTerminal), else NINES_RELEASE=mobileTerminal is
built here into test-results/preview-mobile (never dist/). It checks:

  1. a desktop (1280 x 720, a mouse) gets exactly the same terminal with the flag off and on: no phone
     class, no rotate card, no A−/A+, the same keys in the strip, the same font and columns; Tab completes
     from the keyboard;
  2. a phone with the flag off is unchanged too (no rotate card, no phone keys);
  3. with the flag on, a phone held upright gets the "Rotate your phone" card over an inert terminal; turned
     sideways the card goes and the input has the focus; upright again, the card is back, and the back
     button closes the terminal from it, keeping the work; "Stay upright" lets the player carry on in
     portrait, and the card's Close closes at once; a tablet keeps the terminal as it was;
  4. in landscape the first quest (Disk full) is played to its end by touch: quick commands and the touch
     keys tapped (Tab, ↑, ^C, Esc, / and *), at least 60 columns at 14 px or less, A+ and A− change the
     letters and are kept, a finger drags the output back, a flick coasts on, the jump button brings back
     the newest line, the soft keyboard (a smaller visual viewport) folds the header away and puts the input
     line and the strip in one row with the output still showing lines; the done banner's Close is tapped.

It fails on any request that leaves the page's origin and on any page error. After `npm run build`, under
the memory cap from AGENTS.md:

  timeout -s KILL 900 systemd-run --user --scope -q -p MemoryMax=1500M -p MemorySwapMax=0 \\
    uv run -q --with-requirements tests/e2e/requirements.txt python -u tests/e2e/mobile_terminal_smoke.py [screenshot-dir]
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

from playwright.sync_api import Page, sync_playwright

ROOT = Path(__file__).resolve().parents[2]
SHOTS = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "test-results" / "mobile-terminal-shots"
CHROME = os.environ.get("CHROME")
OFF = ROOT / "dist"
ON = ROOT / "test-results" / "preview-mobile"
UA = "Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36"
PHONE = {"user_agent": UA, "device_scale_factor": 2, "is_mobile": True, "has_touch": True, "locale": "en-US"}
DESKTOP = {"viewport": {"width": 1280, "height": 720}, "locale": "en-US"}
OUTSIDE: list[str] = []
ERRORS: list[str] = []


def build_on() -> Path:
    """The flag-on copy: MOBILE_TERMINAL_BUILD (CI points it at its mentor hint preview, built with the
    flag), else a build of our own."""
    given = os.environ.get("MOBILE_TERMINAL_BUILD")
    if given:
        path = (ROOT / given).resolve()
        assert (path / "index.html").exists(), f"MOBILE_TERMINAL_BUILD: no index.html in {path}"
        return path
    env = {k: v for k, v in os.environ.items() if not k.startswith("NINES_")}
    env["NINES_RELEASE"] = "mobileTerminal"
    subprocess.run(["npx", "vite", "build", "--outDir", str(ON), "--logLevel", "warn"], cwd=ROOT, env=env, check=True)
    return ON


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def serve(directory: Path) -> tuple[http.server.ThreadingHTTPServer, str]:
    handler = functools.partial(Quiet, directory=str(directory))
    httpd = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    return httpd, f"http://127.0.0.1:{httpd.server_address[1]}"


def save() -> str:
    game = {"locale": "en", "money": 500, "xp": {}, "quests": {}, "items": [], "flags": {}, "tech_debt": 0, "seed": 4242, "ticks": 0, "claimed": [],
            "player": {"map": "junior-village", "x": 7, "y": 6, "facing": "down"}}
    return json.dumps({"format": "nines-save", "version": 2, "game": game})


# a soft keyboard where only the visual viewport shrinks (as in tests/e2e/smoke.py)
FAKE_KEYBOARD = """
(() => {
  const real = window.visualViewport;
  if (!real) return;
  const fake = new EventTarget();
  let over = null;
  for (const k of ['width', 'height', 'offsetTop', 'offsetLeft', 'pageTop', 'pageLeft', 'scale'])
    Object.defineProperty(fake, k, { get: () => (over && k in over ? over[k] : real[k]) });
  for (const t of ['resize', 'scroll']) real.addEventListener(t, () => fake.dispatchEvent(new Event(t)));
  Object.defineProperty(window, 'visualViewport', { configurable: true, get: () => fake });
  window.__keyboard = (h) => { over = h == null ? null : { height: h }; fake.dispatchEvent(new Event('resize')); };
})();
"""

# what a player sees of the terminal: the parts the flag may add, the strip's keys, the letters and columns
LOOK = r"""
() => {
  const q = (s) => document.querySelector(s);
  const rows = q('.nt-screen .xterm-rows');
  const xs = q('.nt-screen .xterm-screen');
  const font = parseFloat(getComputedStyle(rows).fontSize);
  const sp = document.createElement('span');
  sp.style.cssText = `position:absolute;visibility:hidden;white-space:pre;font:${font}px ${getComputedStyle(rows).fontFamily}`;
  sp.textContent = 'W'.repeat(20);
  document.body.append(sp);
  const cw = sp.getBoundingClientRect().width / 20;
  sp.remove();
  const shown = (el) => !!el && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
  const lines = [...rows.children].map((r) => r.textContent.trimEnd());
  return {
    phone: !!q('.nt-phone'),
    rotate: shown(q('.nt-rotate')),
    inert: !!q('.nt-window') && q('.nt-window').inert === true,
    fontButtons: [...document.querySelectorAll('.nt-fontbtn')].filter(shown).length,
    jump: shown(q('.nt-jump')),
    keys: [...document.querySelectorAll('.nt-quick button')].filter((b) => !b.hidden).map((b) => b.textContent),
    font,
    cols: Math.floor(xs.getBoundingClientRect().width / cw),
    rowsShown: rows.children.length,
    compact: !!q('.nt-compact'),
    split: !!q('.nt-split'),
    head: shown(q('.nt-head')),
    input: q('.nt-inputline').getBoundingClientRect().toJSON(),
    screenH: q('.nt-screen').getBoundingClientRect().height,
    top: lines[0] || '',
    last: lines.filter((l) => l !== '').at(-1) || '',
    text: rows.innerText,
    focused: document.activeElement ? document.activeElement.className : '',
    docW: document.documentElement.scrollWidth,
    vw: innerWidth,
  };
}
"""


def check(cond: bool, what: str) -> None:
    if not cond:
        raise AssertionError(what)
    print(f"  ok  {what}")


def open_page(browser, origin: str, options: dict) -> Page:
    ctx = browser.new_context(**options)
    ctx.add_init_script(
        f"if (!sessionStorage.getItem('seeded')) {{ localStorage.setItem('nines.save', {json.dumps(save())}); localStorage.setItem('nines.debug', '1'); sessionStorage.setItem('seeded', '1'); }}"
    )
    ctx.add_init_script(FAKE_KEYBOARD)
    page = ctx.new_page()
    page.set_default_timeout(10000)
    page.on("request", lambda req: OUTSIDE.append(req.url) if not (req.url.startswith(origin) or req.url.startswith("data:") or req.url.startswith("blob:")) else None)
    page.on("pageerror", lambda e: ERRORS.append(str(e)))
    page.goto(origin + "/index.html")
    page.wait_for_selector("canvas")
    page.wait_for_function("() => typeof window.ninesOpen === 'function'")
    page.wait_for_timeout(900)
    return page


def open_terminal(page: Page, quest: str = "disk-full") -> None:
    # not awaited: the promise ends when the terminal closes
    page.evaluate(f"() => {{ window.ninesOpen('terminal', '{quest}'); }}")
    page.locator(".nt-overlay").wait_for(state="visible")
    page.wait_for_timeout(400)


def look(page: Page) -> dict:
    return page.evaluate(LOOK)


def shot(page: Page, name: str) -> None:
    SHOTS.mkdir(parents=True, exist_ok=True)
    page.screenshot(path=str(SHOTS / f"{name}.png"))


def tap(page: Page, selector: str) -> None:
    box = page.locator(selector).first.bounding_box()
    assert box, selector
    page.touchscreen.tap(box["x"] + box["width"] / 2, box["y"] + box["height"] / 2)
    page.wait_for_timeout(150)


def tap_key(page: Page, label: str) -> None:
    """A key or a quick command in the strip, scrolled into view first (the strip scrolls sideways)."""
    btn = page.locator(".nt-quick button").filter(has_text=label).locator(f"xpath=self::*[normalize-space(.)={json.dumps(label, ensure_ascii=False)}]")
    btn.first.scroll_into_view_if_needed()
    box = btn.first.bounding_box()
    assert box, label
    page.touchscreen.tap(box["x"] + box["width"] / 2, box["y"] + box["height"] / 2)
    page.wait_for_timeout(150)


def type_line(page: Page, text: str) -> None:
    """The soft keyboard: the input has the focus, the letters arrive as key presses."""
    page.keyboard.type(text, delay=5)


def enter(page: Page, expect: str | None = None) -> None:
    page.keyboard.press("Enter")
    if expect:
        page.wait_for_function("s => document.querySelector('.nt-screen .xterm-rows').innerText.includes(s)", arg=expect)
    page.wait_for_timeout(200)


def drag(page: Page, dy: float, steps: int = 10, pause: int = 16, release_wait: int = 50) -> None:
    """A finger on the output, moved by dy px (positive: down, which shows earlier lines)."""
    cdp = page.context.new_cdp_session(page)
    b = page.locator(".nt-screen").bounding_box()
    x = b["x"] + b["width"] / 2
    y0 = b["y"] + b["height"] / 2 - dy / 2
    cdp.send("Input.dispatchTouchEvent", {"type": "touchStart", "touchPoints": [{"x": x, "y": y0}]})
    for i in range(1, steps + 1):
        cdp.send("Input.dispatchTouchEvent", {"type": "touchMove", "touchPoints": [{"x": x, "y": y0 + dy * i / steps}]})
        page.wait_for_timeout(pause)
    cdp.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []})
    page.wait_for_timeout(release_wait)
    cdp.detach()


# A flick played inside the page, a move every 16 ms as a finger sends them (CDP's round trips on a busy
# machine are slower than a real finger, and a finger that rests before lifting rightly does not coast)
FLICK = r"""
async (dy) => {
  const s = document.querySelector('.nt-screen');
  const b = s.getBoundingClientRect();
  const x = b.left + b.width / 2, y0 = b.top + b.height / 2 - dy / 2;
  const fire = (type, y) => {
    const t = y === null ? [] : [new Touch({ identifier: 1, target: s, clientX: x, clientY: y })];
    s.dispatchEvent(new TouchEvent(type, { touches: t, targetTouches: t, changedTouches: t.length ? t : [new Touch({ identifier: 1, target: s, clientX: x, clientY: y0 + dy })], bubbles: true, cancelable: true }));
  };
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  fire('touchstart', y0);
  for (let i = 1; i <= 6; i++) { await wait(16); fire('touchmove', y0 + (dy * i) / 6); }
  fire('touchend', null);
  return document.querySelector('.nt-screen .xterm-rows').children[0].textContent.trimEnd();
}
"""


def close_terminal(page: Page) -> None:
    page.evaluate("() => window.ninesBack && window.ninesBack()")
    page.wait_for_timeout(300)
    if page.locator(".nt-dialog:not([hidden]) .nt-primary").count() > 0:
        page.locator(".nt-dialog .nt-primary").click()
    page.locator(".nt-overlay").wait_for(state="detached")


def desktop_look(browser, origin: str) -> dict:
    page = open_page(browser, origin, DESKTOP)
    open_terminal(page)
    # keyboard use as before: Tab completes, Enter runs
    page.locator(".nt-input").focus()
    type_line(page, "cd /var/lo")
    page.keyboard.press("Tab")
    assert page.locator(".nt-input").input_value() == "cd /var/log/", page.locator(".nt-input").input_value()
    enter(page)
    l = look(page)
    page.context.close()
    return {k: l[k] for k in ("phone", "rotate", "fontButtons", "jump", "keys", "font", "cols", "rowsShown", "head")}


def turn(page: Page, w: int, h: int) -> None:
    page.set_viewport_size({"width": w, "height": h})
    page.evaluate("() => { window.dispatchEvent(new Event('orientationchange')); }")
    page.wait_for_timeout(700)


def main() -> int:
    if not (OFF / "index.html").exists():
        print("dist/ is missing: run npm run build first", file=sys.stderr)
        return 1
    on_dir = build_on()
    off_srv, off = serve(OFF)
    on_srv, on = serve(on_dir)
    with sync_playwright() as p:
        browser = p.chromium.launch(**({"executable_path": CHROME} if CHROME else {}))

        print("1. a desktop: the same terminal with the flag off and on")
        a = desktop_look(browser, off)
        b = desktop_look(browser, on)
        check(a == b, f"desktop, flag off == flag on: {a}" if a == b else f"desktop differs: off {a} / on {b}")
        check(not b["phone"] and not b["rotate"] and b["fontButtons"] == 0 and not b["jump"], "no phone class, rotate card, A−/A+ or jump button on a desktop")
        check("^C" not in b["keys"] and "Esc" not in b["keys"], "the desktop strip has no phone keys")

        print("2. a phone with the flag off: as production today")
        page = open_page(browser, off, {**PHONE, "viewport": {"width": 412, "height": 839}})
        open_terminal(page)
        l = look(page)
        check(not l["phone"] and not l["rotate"] and l["fontButtons"] == 0, "flag off: no rotate card and no phone controls in portrait")
        check(l["keys"][:4] == ["Tab", "↑", "↓", "|"], f"flag off: the strip starts as before ({l['keys'][:5]})")
        page.context.close()

        print("3. a phone with the flag on, upright and turned")
        page = open_page(browser, on, {**PHONE, "viewport": {"width": 412, "height": 839}})
        shot(page, "phone-portrait-world")
        open_terminal(page)
        l = look(page)
        check(l["phone"] and l["rotate"] and l["inert"], "upright: the rotate card shows and the terminal behind it is inert")
        check("Rotate your phone" in page.locator(".nt-rotate").inner_text(), "it says Rotate your phone")
        check("nt-btn" in l["focused"], f"the card's first button has the focus ({l['focused']})")
        shot(page, "phone-portrait-rotate")
        turn(page, 839, 412)
        l = look(page)
        check(not l["rotate"] and not l["inert"], "sideways: the card is gone")
        check("nt-input" in l["focused"], f"the input has the focus ({l['focused']})")
        type_line(page, "cd /var/log")
        enter(page)
        turn(page, 412, 839)
        check(look(page)["rotate"], "upright again: the card is back")
        # the back button from the card: the terminal closes and keeps its work (no hidden "Leave?")
        page.evaluate("() => window.ninesBack()")
        page.locator(".nt-overlay").wait_for(state="detached")
        kept = page.evaluate("() => localStorage.getItem('nines.terminal.disk-full')") or ""
        check('"cwd":"/var/log"' in kept, "Back on the card closes the terminal and keeps the machine")
        open_terminal(page)
        check(look(page)["rotate"], "opened again upright: the card")
        tap(page, ".nt-rotate .nt-again")
        l = look(page)
        check(not l["rotate"] and not l["inert"], "Stay upright: the terminal is usable in portrait")
        check("Welcome back" in page.locator(".nt-dialog").inner_text(), "the kept machine says welcome back")
        close_terminal(page)
        open_terminal(page)
        tap(page, ".nt-rotate .nt-primary")
        page.locator(".nt-overlay").wait_for(state="detached")
        check(True, "Close on the card closes the terminal at once")
        page.context.close()

        print("3b. a tablet with the flag on: no phone rules")
        page = open_page(browser, on, {**PHONE, "viewport": {"width": 820, "height": 1180}})
        open_terminal(page)
        l = look(page)
        check(not l["phone"] and not l["rotate"] and l["fontButtons"] == 0 and "^C" not in l["keys"], "an upright tablet keeps the terminal as it was")
        page.context.close()

        print("4. landscape: Disk full by touch")
        page = open_page(browser, on, {**PHONE, "viewport": {"width": 640, "height": 360}})
        open_terminal(page)
        l = look(page)
        check(l["phone"] and not l["rotate"], "landscape: phone rules, no card")
        check(l["font"] <= 14 and l["cols"] >= 60, f"{l['cols']} columns at {l['font']} px")
        check(l["docW"] <= l["vw"], "the page does not scroll sideways")
        check(all(k in l["keys"] for k in ["Tab", "↑", "↓", "^C", "Esc", "|", "-", "/"]), f"the touch keys: {l['keys'][:10]}")
        shot(page, "phone-landscape-open")
        tap_key(page, "df -h")
        check(page.locator(".nt-input").input_value() == "df -h", "a quick command fills the input")
        enter(page, "/dev/sdb1")
        tap_key(page, "du -sh /var/*")
        enter(page, "/var/log")
        page.locator(".nt-input").focus()
        type_line(page, "cd /var/lo")
        tap_key(page, "Tab")
        check(page.locator(".nt-input").input_value() == "cd /var/log/", "Tab completes the path")
        enter(page)
        for _ in range(3):
            type_line(page, "ls -lh nginx")
            enter(page, "access.log.9.gz")
        type_line(page, "help")
        enter(page)
        tap_key(page, "↑")
        check(page.locator(".nt-input").input_value() == "help", "↑ brings the last line back")
        tap_key(page, "^C")
        check(page.locator(".nt-input").input_value() == "", "^C drops the line")
        check("help^C" in look(page)["text"].replace("\n", ""), "the screen shows ^C")
        type_line(page, "oops")
        tap_key(page, "Esc")
        check(page.locator(".nt-input").input_value() == "", "Esc clears the line")
        shot(page, "phone-landscape-output")

        # the letters: A+ and A− change them and the device keeps the choice
        before = look(page)
        tap(page, ".nt-fontbtn:text-is('A+')")
        bigger = look(page)
        check(bigger["font"] > before["font"] and bigger["cols"] < before["cols"], f"A+: {before['font']} -> {bigger['font']} px, {before['cols']} -> {bigger['cols']} columns")
        tap(page, ".nt-fontbtn:text-is('A−')")
        tap(page, ".nt-fontbtn:text-is('A−')")
        smaller = look(page)
        check(smaller["font"] < bigger["font"], f"A−: {smaller['font']} px")
        check(page.evaluate("() => localStorage.getItem('nines.termFont')") == str(int(smaller["font"])), "the size is kept for the device")

        # scrolling with a finger
        at_bottom = look(page)
        drag(page, 150, release_wait=400)
        up = look(page)
        check(up["top"] != at_bottom["top"], f"a drag scrolls the output back ('{at_bottom['top'][:30]}' -> '{up['top'][:30]}')")
        check(up["jump"], "the jump button shows once the output is scrolled up")
        check(page.evaluate("() => scrollY") == 0, "the page itself did not move")
        tap(page, ".nt-jump")
        down = look(page)
        check(not down["jump"] and down["top"] == at_bottom["top"], "the jump button brings back the newest line")
        # a flick: released while moving fast, it coasts on after the finger lifted
        page.evaluate(FLICK, 150)
        page.wait_for_timeout(120)
        lifted = look(page)["top"]
        page.wait_for_timeout(600)
        coasted = look(page)["top"]
        check(lifted != coasted, f"a flick coasts on after the finger lifts ('{lifted[:24]}' -> '{coasted[:24]}')")
        tap(page, ".nt-jump")

        # the soft keyboard: about 58% of the screen
        page.locator(".nt-input").focus()
        page.evaluate("() => window.__keyboard(151)")
        page.wait_for_timeout(600)
        k = look(page)
        shot(page, "phone-landscape-keyboard")
        check(k["compact"] and k["split"] and not k["head"], "keyboard up: the header folds away, the input line and the strip share a row")
        check(k["input"]["bottom"] <= 151 + 1, f"the input line stays above the keyboard (bottom {k['input']['bottom']:.0f} of 151)")
        lines = k["screenH"] / (k["font"] * 1.2)
        check(lines >= 3, f"the output still shows {lines:.1f} lines")
        check(k["last"].startswith("dev@web-01"), f"the prompt line is in view ('{k['last'][:30]}')")
        page.evaluate("() => window.__keyboard(null)")
        page.wait_for_timeout(500)
        check(look(page)["head"], "keyboard down: the header is back")

        # the win, typed with the phone keys for / and *
        page.locator(".nt-input").focus()
        type_line(page, "rm ")
        tap_key(page, "/")
        type_line(page, "var/log/nginx/")
        tap_key(page, "*")
        type_line(page, ".gz")
        check(page.locator(".nt-input").input_value() == "rm /var/log/nginx/*.gz", "/ and * insert at the cursor")
        enter(page)
        dialog = page.locator(".nt-dialog")
        dialog.wait_for(state="visible")
        check("complete" in dialog.inner_text().lower(), "the done banner")
        shot(page, "phone-landscape-done")
        tap(page, ".nt-dialog .nt-primary")
        page.locator(".nt-overlay").wait_for(state="detached")
        check(True, "Close tapped: the terminal is closed, the quest done")
        page.context.close()
        browser.close()
    off_srv.shutdown()
    on_srv.shutdown()
    check(not ERRORS, f"no page errors ({ERRORS[:2]})")
    check(not OUTSIDE, f"no request left the origin ({OUTSIDE[:3]})")
    print("mobile terminal smoke: all good")
    return 0


if __name__ == "__main__":
    sys.exit(main())
