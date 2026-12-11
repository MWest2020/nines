"""Browser check of the terminal on a phone (release flag mobileTerminal, src/game/terminal/phone.ts; Mark's
mail of 11 Dec 2026: "scrolling a terminal screen is kinda difficult [...] detect when a screen is telephone
size? Only accept landscape or something?", and his tweaks after trying it: "Keuze voor roteren 1 x vragen.
[...] ^C esc knoppen kunnen weg [...] dashes ook. tilde is wel handig. * ook weg. Double tap op de
voorgeschreven commando's gelijk versturen? [...] Klikken op de screen van terminal altijd de modal of
keyboard weghalen").

Two builds: dist/ (production: the flag as src/core/flags.json has it, on since 11 Dec 2026) and a copy with
the flag on: MOBILE_TERMINAL_BUILD names one (CI's mentor hint preview, built with mentorHints,mobileTerminal),
else NINES_RELEASE=mobileTerminal is built here into test-results/preview-mobile (never dist/). It checks:

  1. a desktop (1280 x 720, a mouse) gets exactly the terminal of before in both builds: no phone class, no
     rotate card, no A−/A+, the strip Tab ↑ ↓ | / - ~ * and the quick commands, 14 px letters; Tab completes
     from the keyboard; a double click on a quick command only fills it, as before;
  2. a phone on dist/ follows flags.json: the phone rules when it is on, the terminal of before when off;
  3. "Rotate your phone" asks once per device: upright the card shows over an inert terminal and is stored as
     asked; turned sideways it goes and the input has the focus; upright again it does not come back, nor in
     the next terminal; the back button closes the terminal from it, keeping the work; "Stay upright" and
     the card's Close answer it too; the menu's Ask (nines.termRotate not "asked") shows it once more; a
     tablet keeps the terminal as it was, its strip with - and *;
  4. in landscape the first quest (Disk full) is played to its end by touch: the strip is Tab ↑ ↓ | / ~ and
     the quick commands (no ^C, Esc, - or *); a tap on a quick command fills the input and leaves the
     keyboard down, a double tap sends it once; Tab, ↑, / and ~ work; at least 60 columns at 14 px or less;
     A+ and A− change the letters and are kept; a pinch sizes them; a finger drags the output back without
     closing the objectives panel, a flick coasts on, the jump button brings back the newest line; a tap on
     the output closes the objectives panel, answers "Leave?" with Stay and puts the keyboard down; the soft
     keyboard (a smaller visual viewport) folds the header away and puts the input line and the strip in one
     row with the prompt in view, and down again the header is back with the prompt still in view; the done
     banner's Close is tapped.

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
PROD = ROOT / "dist"
ON = ROOT / "test-results" / "preview-mobile"
# production's setting (src/core/flags.json): on since Mark's "Mag door. met die aanpassingen" (11 Dec 2026)
PROD_ON = json.loads((ROOT / "src" / "core" / "flags.json").read_text())["mobileTerminal"] is True
# the strips of before: a desktop and a tablet keep them exactly; a phone drops ^C, Esc, - and *
DESKTOP_KEYS = ["Tab", "↑", "↓", "|", "/", "-", "~", "*", "df -h", "du -sh /var/*", "ls -lh", "cd /var/log", "cat ~/NOTES.txt", "help", "exit"]
PHONE_KEYS = ["Tab", "↑", "↓", "|", "/", "~", "df -h", "du -sh /var/*", "ls -lh", "cd /var/log", "cat ~/NOTES.txt", "help", "exit"]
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


def tap_at(page: Page, selector: str, fx: float, fy: float) -> None:
    """A tap at a fraction of an element's box (the output's left half: clear of the objectives panel)."""
    box = page.locator(selector).first.bounding_box()
    assert box, selector
    page.touchscreen.tap(box["x"] + box["width"] * fx, box["y"] + box["height"] * fy)
    page.wait_for_timeout(200)


def double_tap_key(page: Page, label: str, gap: int = 120) -> None:
    """Two taps on one quick command, `gap` ms apart, as a thumb does."""
    btn = page.locator(".nt-quick button").filter(has_text=label).locator(f"xpath=self::*[normalize-space(.)={json.dumps(label, ensure_ascii=False)}]")
    btn.first.scroll_into_view_if_needed()
    box = btn.first.bounding_box()
    assert box, label
    x, y = box["x"] + box["width"] / 2, box["y"] + box["height"] / 2
    page.touchscreen.tap(x, y)
    page.wait_for_timeout(gap)
    page.touchscreen.tap(x, y)
    page.wait_for_timeout(250)


# Two fingers on the output moving apart by `grow` px each, played inside the page (CDP's touch events go
# one at a time); returns nothing, the letters are read after
PINCH = r"""
async (grow) => {
  const s = document.querySelector('.nt-screen');
  const b = s.getBoundingClientRect();
  const cx = b.left + b.width / 2, cy = b.top + b.height / 2;
  const fire = (type, d) => {
    const t = d === null ? [] : [new Touch({ identifier: 1, target: s, clientX: cx - d, clientY: cy }), new Touch({ identifier: 2, target: s, clientX: cx + d, clientY: cy })];
    s.dispatchEvent(new TouchEvent(type, { touches: t, targetTouches: t, changedTouches: t, bubbles: true, cancelable: true }));
  };
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  fire('touchstart', 40);
  for (let i = 1; i <= 6; i++) { await wait(16); fire('touchmove', 40 + (grow * i) / 6); }
  fire('touchend', null);
}
"""


def prompts(page: Page, command: str) -> int:
    """How often the output shows the prompt with this command: how often it ran."""
    return page.evaluate("c => document.querySelector('.nt-screen .xterm-rows').innerText.split('\\n').filter((l) => l.includes('$ ' + c)).length", command)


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
    # a double click on a quick command only fills it on a desktop, as before (a double tap sends on a phone)
    page.locator(".nt-quick .nt-cmd").filter(has_text="df -h").first.dblclick()
    page.wait_for_timeout(300)
    filled = page.locator(".nt-input").input_value()
    l = look(page)
    page.context.close()
    return {**{k: l[k] for k in ("phone", "rotate", "fontButtons", "jump", "keys", "font", "cols", "rowsShown", "head")}, "dblclick": filled, "ran": "/dev/sdb1" in l["text"]}


def turn(page: Page, w: int, h: int) -> None:
    page.set_viewport_size({"width": w, "height": h})
    page.evaluate("() => { window.dispatchEvent(new Event('orientationchange')); }")
    page.wait_for_timeout(700)


def main() -> int:
    if not (PROD / "index.html").exists():
        print("dist/ is missing: run npm run build first", file=sys.stderr)
        return 1
    on_dir = build_on()
    prod_srv, prod = serve(PROD)
    on_srv, on = serve(on_dir)
    with sync_playwright() as p:
        browser = p.chromium.launch(**({"executable_path": CHROME} if CHROME else {}))

        print(f"1. a desktop: the terminal of before, in production (mobileTerminal {'on' if PROD_ON else 'off'}) and with the flag on")
        a = desktop_look(browser, prod)
        b = desktop_look(browser, on)
        check(a == b, f"desktop, production == flag on: {a}" if a == b else f"desktop differs: production {a} / flag on {b}")
        check(not b["phone"] and not b["rotate"] and b["fontButtons"] == 0 and not b["jump"], "no phone class, rotate card, A−/A+ or jump button on a desktop")
        check(b["keys"] == DESKTOP_KEYS, f"the desktop strip as before: {b['keys']}")
        check(b["font"] == 14, f"14 px letters on a desktop ({b['font']})")
        check(b["dblclick"] == "df -h" and not b["ran"], "a double click on a quick command only fills it on a desktop")

        print(f"2. a phone on production (mobileTerminal {'on' if PROD_ON else 'off'} in flags.json)")
        page = open_page(browser, prod, {**PHONE, "viewport": {"width": 412, "height": 839}})
        open_terminal(page)
        l = look(page)
        if PROD_ON:
            check(l["phone"] and l["rotate"], "production: the phone rules, the rotate card upright")
        else:
            check(not l["phone"] and not l["rotate"] and l["fontButtons"] == 0, "production with the flag off: no rotate card and no phone controls")
            check(l["keys"] == DESKTOP_KEYS, f"production with the flag off: the strip of before ({l['keys'][:8]})")
        page.context.close()

        print("3. the rotate card, once per device")
        page = open_page(browser, on, {**PHONE, "viewport": {"width": 412, "height": 839}})
        shot(page, "phone-portrait-world")
        check(page.evaluate("() => localStorage.getItem('nines.termRotate')") is None, "a new device: nothing stored")
        open_terminal(page)
        l = look(page)
        check(l["phone"] and l["rotate"] and l["inert"], "upright: the rotate card shows and the terminal behind it is inert")
        check("Rotate your phone" in page.locator(".nt-rotate").inner_text(), "it says Rotate your phone")
        check("nt-btn" in l["focused"], f"the card's first button has the focus ({l['focused']})")
        check(page.evaluate("() => localStorage.getItem('nines.termRotate')") == "asked", "shown: stored as asked for the device")
        shot(page, "phone-portrait-rotate")
        turn(page, 839, 412)
        l = look(page)
        check(not l["rotate"] and not l["inert"], "sideways: the card is gone")
        check("nt-input" in l["focused"], f"the input has the focus ({l['focused']})")
        type_line(page, "cd /var/log")
        enter(page)
        turn(page, 412, 839)
        l = look(page)
        check(not l["rotate"] and not l["inert"], "upright again: no card, never asked twice")
        close_terminal(page)
        open_terminal(page)
        check(not look(page)["rotate"], "the next terminal upright: no card")
        close_terminal(page)
        # the menu's "Rotate tip: Ask" (src/game/terminal/device.ts) stores anything but "asked": once more
        page.evaluate("() => localStorage.setItem('nines.termRotate', 'ask')")
        open_terminal(page)
        check(look(page)["rotate"], "after the menu's Ask: the card once more")
        # the back button from the card: the terminal closes and keeps its work (no hidden "Leave?")
        page.evaluate("() => window.ninesBack()")
        page.locator(".nt-overlay").wait_for(state="detached")
        kept = page.evaluate("() => localStorage.getItem('nines.terminal.disk-full')") or ""
        check('"cwd":"/var/log"' in kept, "Back on the card closes the terminal and keeps the machine")
        open_terminal(page)
        check(not look(page)["rotate"], "and does not ask again after that")
        close_terminal(page)
        page.context.close()

        # "Stay upright" on a new device: answered, never again
        page = open_page(browser, on, {**PHONE, "viewport": {"width": 412, "height": 839}})
        open_terminal(page)
        check(look(page)["rotate"], "another device upright: the card")
        tap(page, ".nt-rotate .nt-again")
        l = look(page)
        check(not l["rotate"] and not l["inert"], "Stay upright: the terminal is usable in portrait")
        check(l["keys"] == PHONE_KEYS, f"upright, the phone's strip: {l['keys']}")
        close_terminal(page)
        open_terminal(page)
        check(not look(page)["rotate"], "after Stay upright: the next terminal does not ask")
        close_terminal(page)
        page.context.close()

        # the card's Close on a new device: closes at once, and that answered it too
        page = open_page(browser, on, {**PHONE, "viewport": {"width": 412, "height": 839}})
        open_terminal(page)
        tap(page, ".nt-rotate .nt-primary")
        page.locator(".nt-overlay").wait_for(state="detached")
        check(True, "Close on the card closes the terminal at once")
        open_terminal(page)
        check(not look(page)["rotate"], "after Close: the next terminal does not ask")
        page.context.close()

        print("3b. a tablet with the flag on: no phone rules")
        page = open_page(browser, on, {**PHONE, "viewport": {"width": 820, "height": 1180}})
        open_terminal(page)
        l = look(page)
        check(not l["phone"] and not l["rotate"] and l["fontButtons"] == 0, "an upright tablet keeps the terminal as it was")
        check(l["keys"] == DESKTOP_KEYS, f"the tablet's strip as before: {l['keys']}")
        tap_key(page, "df -h")
        tap_key(page, "df -h")
        check(prompts(page, "df -h") == 0, "two taps on a tablet only fill, as before")
        page.context.close()

        print("4. landscape: Disk full by touch")
        page = open_page(browser, on, {**PHONE, "viewport": {"width": 640, "height": 360}})
        open_terminal(page)
        l = look(page)
        check(l["phone"] and not l["rotate"], "landscape: phone rules, no card")
        check(page.evaluate("() => localStorage.getItem('nines.termRotate')") is None, "never shown, so not stored: an upright terminal would still ask once")
        check(l["font"] <= 14 and l["cols"] >= 60, f"{l['cols']} columns at {l['font']} px")
        check(l["docW"] <= l["vw"], "the page does not scroll sideways")
        check(l["keys"] == PHONE_KEYS, f"the phone's strip: Tab ↑ ↓ | / ~ and the quick commands ({l['keys']})")
        for k in ["^C", "Esc", "-", "*"]:
            check(k not in l["keys"], f"no {k} on a phone")
        shot(page, "phone-landscape-open")
        page.evaluate("() => document.activeElement && document.activeElement.blur()")
        tap_key(page, "df -h")
        check(page.locator(".nt-input").input_value() == "df -h", "a tap on a quick command fills the input")
        check("nt-input" not in look(page)["focused"], "and leaves the keyboard down")
        check(prompts(page, "df -h") == 0, "one tap sends nothing")
        page.wait_for_timeout(500)
        double_tap_key(page, "df -h")
        page.wait_for_function("() => document.querySelector('.nt-screen .xterm-rows').innerText.includes('/dev/sdb1')")
        page.wait_for_timeout(300)
        check(prompts(page, "df -h") == 1, "a double tap sends it, once")
        check(page.locator(".nt-input").input_value() == "", "the input is empty after it")
        check("nt-input" not in look(page)["focused"], "no keyboard needed")
        page.wait_for_timeout(500)
        # four quick taps, 100 ms apart: two pairs, two sends, never more (the third starts a new pair)
        btn_label = "du -sh /var/*"
        quad = page.locator(".nt-quick button").filter(has_text=btn_label).first
        quad.scroll_into_view_if_needed()
        qb = quad.bounding_box()
        for _ in range(4):
            page.touchscreen.tap(qb["x"] + qb["width"] / 2, qb["y"] + qb["height"] / 2)
            page.wait_for_timeout(100)
        page.wait_for_function("() => document.querySelector('.nt-screen .xterm-rows').innerText.includes('/var/log')")
        page.wait_for_timeout(300)
        check(prompts(page, btn_label) == 2, f"two double taps send twice, never more ({prompts(page, btn_label)})")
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
        page.locator(".nt-input").fill("")
        type_line(page, "ls ")
        tap_key(page, "~")
        check(page.locator(".nt-input").input_value() == "ls ~", "~ inserts at the cursor")
        page.locator(".nt-input").fill("")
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
        # a pinch: fingers apart, bigger letters, kept for the device
        page.evaluate(PINCH, 40)
        page.wait_for_timeout(400)
        pinched = look(page)
        check(pinched["font"] > smaller["font"], f"a pinch outwards: {smaller['font']} -> {pinched['font']} px")
        check(page.evaluate("() => localStorage.getItem('nines.termFont')") == str(int(pinched["font"])), "the pinched size is kept")
        tap(page, ".nt-fontbtn:text-is('A−')")

        # scrolling with a finger; with the objectives panel open, a drag scrolls and leaves the panel be
        at_bottom = look(page)
        tap(page, ".nt-objtoggle")
        check(page.locator(".nt-window.nt-show-side").count() == 1, "the objectives panel opens")
        drag(page, 150, release_wait=400)
        up = look(page)
        check(up["top"] != at_bottom["top"], f"a drag scrolls the output back ('{at_bottom['top'][:30]}' -> '{up['top'][:30]}')")
        check(page.locator(".nt-window.nt-show-side").count() == 1, "a drag is no tap: the panel stays open")
        check(page.evaluate("() => scrollY") == 0, "the page itself did not move")
        tap_at(page, ".nt-screen", 0.2, 0.3)
        check(page.locator(".nt-window.nt-show-side").count() == 0, "a tap on the output closes the objectives panel")
        check(look(page)["jump"], "the jump button shows once the output is scrolled up")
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

        # "Leave?" (the back button with work on the machine): a tap on the output answers Stay
        page.evaluate("() => window.ninesBack()")
        page.wait_for_timeout(300)
        check(page.locator(".nt-dialog:not([hidden])").count() == 1 and "Leave" in page.locator(".nt-dialog").inner_text(), "Back asks Leave?")
        tap_at(page, ".nt-screen", 0.2, 0.15)
        check(page.locator(".nt-dialog:not([hidden])").count() == 0 and page.locator(".nt-overlay").count() == 1, "a tap on the output: Stay, the terminal stays open")

        # the soft keyboard: about 58% of the screen; a command without output first, so the newest line
        # is a prompt
        page.locator(".nt-input").focus()
        type_line(page, "cd /var/log")
        enter(page)
        page.evaluate("() => window.__keyboard(151)")
        page.wait_for_timeout(600)
        k = look(page)
        shot(page, "phone-landscape-keyboard")
        check(k["compact"] and k["split"] and not k["head"], "keyboard up: the header folds away, the input line and the strip share a row")
        check(k["input"]["bottom"] <= 151 + 1, f"the input line stays above the keyboard (bottom {k['input']['bottom']:.0f} of 151)")
        lines = k["screenH"] / (k["font"] * 1.2)
        check(lines >= 3, f"the output still shows {lines:.1f} lines")
        check(k["last"].startswith("dev@web-01"), f"keyboard up: the prompt line is in view ('{k['last'][:30]}')")
        # a tap on the output puts the keyboard down (the input loses its focus; the browser then drops it)
        tap_at(page, ".nt-screen", 0.2, 0.3)
        check(look(page)["focused"] == "", f"a tap on the output: nothing keeps the focus, the keyboard goes down ({look(page)['focused']!r})")
        page.evaluate("() => window.__keyboard(null)")
        page.wait_for_timeout(500)
        k = look(page)
        check(k["head"] and not k["compact"], "keyboard down: the header is back")
        check(k["last"].startswith("dev@web-01") and not k["jump"], f"keyboard down: the prompt line is in view ('{k['last'][:30]}')")
        # and up again: the prompt still in view
        page.locator(".nt-input").focus()
        page.evaluate("() => window.__keyboard(151)")
        page.wait_for_timeout(600)
        check(look(page)["last"].startswith("dev@web-01"), "keyboard up again: the prompt line is in view")
        page.evaluate("() => window.__keyboard(null)")
        page.wait_for_timeout(500)

        # the win, typed (the phone's keyboard has * itself) with the strip's /
        page.locator(".nt-input").focus()
        type_line(page, "rm ")
        tap_key(page, "/")
        type_line(page, "var/log/nginx/*.gz")
        check(page.locator(".nt-input").input_value() == "rm /var/log/nginx/*.gz", "/ inserts at the cursor")
        enter(page)
        dialog = page.locator(".nt-dialog")
        dialog.wait_for(state="visible")
        check("complete" in dialog.inner_text().lower(), "the done banner")
        # the done banner carries the reward: a tap on the output leaves it be
        tap_at(page, ".nt-screen", 0.2, 0.1)
        check(page.locator(".nt-dialog:not([hidden])").count() == 1, "a tap on the output leaves the done banner up")
        shot(page, "phone-landscape-done")
        tap(page, ".nt-dialog .nt-primary")
        page.locator(".nt-overlay").wait_for(state="detached")
        check(True, "Close tapped: the terminal is closed, the quest done")
        page.context.close()
        browser.close()
    prod_srv.shutdown()
    on_srv.shutdown()
    check(not ERRORS, f"no page errors ({ERRORS[:2]})")
    check(not OUTSIDE, f"no request left the origin ({OUTSIDE[:3]})")
    print("mobile terminal smoke: all good")
    return 0


if __name__ == "__main__":
    sys.exit(main())
