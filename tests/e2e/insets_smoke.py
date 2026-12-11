"""Browser check that no button sits under the A and B touch buttons or under Android's system
bars (Mark's Samsung S23, 30 Nov 2026: in a battle "the Send button sits underneath the back
button"). On the built site (dist/); CI runs it after the cards smoke test. By hand, after
`npm run build`, under the memory cap from AGENTS.md:

  CHROME=~/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell \
  timeout -s KILL 900 systemd-run --user --scope -q -p MemoryMax=1500M -p MemorySwapMax=0 \
    uv run -q --with playwright==1.65.2 python -u tests/e2e/insets_smoke.py [screenshot-dir]

An S23-sized touch phone (360 x 780 CSS px, DPR 3) in portrait and landscape, each with no system
bar, a gesture bar and Android's 3-button navigation. The insets are given the way Capacitor's
SystemBars gives them to a WebView without env() support: --safe-area-inset-* on the root.
With localStorage nines.debug = 1 the page opens each screen with buttons of its own (src/main.ts:
ninesPreviewRound, ninesOpen): a battle round, a terminal, the shop, the wardrobe, Transfer
progress and the licences page, plus the plain world. On every screen:

  - no actionable element (a button, a link, an input) that is on screen intersects the A or B
    button while those are visible; under a DOM overlay A and B are hidden altogether;
  - every such element lies inside the screen minus the system bars' insets, and a tap on its
    centre reaches it (nothing is drawn over it);
  - the game's canvas (where the shop and the wardrobe draw their own buttons) does not reach
    under A, B or the D-pad, and the controls themselves stay out of the insets.

It fails on any request that leaves the origin and on any page error.
"""

import functools
import http.server
import json
import os
import pathlib
import sys
import threading
import time

from playwright.sync_api import Page, sync_playwright

ROOT = pathlib.Path(__file__).resolve().parents[2]
DIST = ROOT / "dist"
SHOTS = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else ROOT / "test-results")
CHROME = os.environ.get("CHROME")
UA = "Mozilla/5.0 (Linux; Android 14; SM-S911B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36"
S23 = {"user_agent": UA, "device_scale_factor": 3, "is_mobile": True, "has_touch": True, "locale": "en-US"}
SIZES = {"portrait": (360, 780), "landscape": (780, 360)}
# the system bars: none, the gesture bar, and the 3-button navigation (at the side in landscape)
BARS = {
    "portrait": {"none": {}, "gesture": {"top": 24, "bottom": 16}, "buttons": {"top": 24, "bottom": 48}},
    "landscape": {"none": {}, "gesture": {"left": 24, "bottom": 16}, "buttons": {"left": 24, "right": 48}},
}


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def serve() -> tuple[http.server.ThreadingHTTPServer, str]:
    handler = functools.partial(Quiet, directory=str(DIST))
    httpd = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    return httpd, f"http://127.0.0.1:{httpd.server_address[1]}"


def save() -> str:
    game = {"locale": "en", "money": 500, "xp": {}, "quests": {}, "items": [], "flags": {}, "tech_debt": 0, "seed": 4242, "ticks": 0, "claimed": [],
            "player": {"map": "junior-village", "x": 7, "y": 6, "facing": "down"}}
    return json.dumps({"format": "nines-save", "version": 2, "game": game})


MEASURE = r"""
(insets) => {
  const problems = [];
  const vw = window.innerWidth, vh = window.innerHeight;
  const safe = { left: insets.left || 0, top: insets.top || 0, right: vw - (insets.right || 0), bottom: vh - (insets.bottom || 0) };
  const visible = (el) => {
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) return false;
    for (let e = el; e; e = e.parentElement) {
      const cs = getComputedStyle(e);
      if (cs.display === 'none' || cs.visibility === 'hidden' || cs.opacity === '0') return false;
    }
    return true;
  };
  const meet = (a, b) => a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5;
  const name = (el) => (el.getAttribute('aria-label') || el.textContent || el.className || el.tagName).trim().replace(/\s+/g, ' ').slice(0, 40);
  const pads = [...document.querySelectorAll('.tc-use, .tc-back')].filter(visible);
  const controls = [...document.querySelectorAll('.tc-dpad, .tc-use, .tc-back, .tc-menu, .tc-trail')].filter(visible);
  const modal = document.querySelector('body > [aria-modal="true"]');
  if (modal && pads.length) problems.push('A and B still show over an overlay with its own buttons');
  for (const c of controls) {
    const r = c.getBoundingClientRect();
    if (r.left < safe.left - 0.5 || r.top < safe.top - 0.5 || r.right > safe.right + 0.5 || r.bottom > safe.bottom + 0.5) problems.push(`the control ${c.className} reaches into the system bars`);
  }
  const canvas = document.querySelector('#game canvas');
  if (canvas && visible(canvas)) {
    const cr = canvas.getBoundingClientRect();
    for (const c of controls.filter((c) => !c.classList.contains('tc-menu') && !c.classList.contains('tc-trail'))) if (meet(cr, c.getBoundingClientRect())) problems.push(`the canvas reaches under ${c.className}`);
  }
  const scroller = (el) => {
    for (let e = el.parentElement; e && e !== document.body; e = e.parentElement) {
      const cs = getComputedStyle(e);
      if (/(auto|scroll)/.test(cs.overflowY + cs.overflowX)) return e;
    }
    return null;
  };
  const root = modal || document.body;
  const actionable = [...root.querySelectorAll('button, a[href], input, textarea, select, [role="button"], [role="radio"], [role="checkbox"]')]
    // a disabled control takes no tap, so something may lie over it: the terminal's input line and keys
    // while its dialogue box asks something (on a phone the box covers them; mobile_terminal_smoke.py)
    .filter((el) => !el.closest('.tc') && visible(el) && !el.disabled);
  let checked = 0;
  for (const el of actionable) {
    const r = el.getBoundingClientRect();
    for (const p of pads) if (meet(r, p.getBoundingClientRect())) problems.push(`"${name(el)}" lies under ${p.className}`);
    // what a scrolling list holds only counts where the list shows it
    const box = scroller(el);
    let v = r;
    if (box) {
      // the part a list shows is its padding box (a strip inset by a border shows nothing there)
      const o = box.getBoundingClientRect();
      const b = { left: o.left + box.clientLeft, top: o.top + box.clientTop, right: o.left + box.clientLeft + box.clientWidth, bottom: o.top + box.clientTop + box.clientHeight };
      const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      if (cx < b.left || cx > b.right || cy < b.top || cy > b.bottom) continue;
      // the part the list shows
      v = { left: Math.max(r.left, b.left), top: Math.max(r.top, b.top), right: Math.min(r.right, b.right), bottom: Math.min(r.bottom, b.bottom), width: 0, height: 0 };
    }
    checked++;
    if (v.left < safe.left - 0.5 || v.top < safe.top - 0.5 || v.right > safe.right + 0.5 || v.bottom > safe.bottom + 0.5) problems.push(`"${name(el)}" reaches into the system bars (${Math.round(v.left)},${Math.round(v.top)} ${Math.round(v.right)},${Math.round(v.bottom)} of ${vw}x${vh})`);
    const hit = document.elementFromPoint(Math.min(vw - 1, Math.max(0, (v.left + v.right) / 2)), Math.min(vh - 1, Math.max(0, (v.top + v.bottom) / 2)));
    if (hit && hit !== el && !el.contains(hit) && !(el.tagName === 'LABEL' || hit.closest('label') === el)) problems.push(`"${name(el)}" is covered by ${hit.className || hit.tagName}`);
  }
  return { problems, checked, modal: !!modal };
}
"""


def check(cond: bool, what: str) -> None:
    if not cond:
        raise AssertionError(what)
    print(f"  ok  {what}")


def open_page(browser, origin: str, outside: list, size: tuple[int, int], insets: dict) -> Page:
    ctx = browser.new_context(**S23, viewport={"width": size[0], "height": size[1]}, reduced_motion="reduce")
    # a phone that has seen "Rotate your phone" once (it asks once per device; mobile_terminal_smoke.py tests the card)
    ctx.add_init_script("try { localStorage.setItem('nines.termRotate', 'asked'); } catch (e) {}")
    css = ";".join(f"--safe-area-inset-{k}: {v}px" for k, v in insets.items())
    ctx.add_init_script(
        f"if (!sessionStorage.getItem('seeded')) {{ localStorage.setItem('nines.save', {json.dumps(save())}); localStorage.setItem('nines.debug', '1'); sessionStorage.setItem('seeded', '1'); }}"
        f"document.addEventListener('DOMContentLoaded', () => document.documentElement.setAttribute('style', {json.dumps(css)}));"
    )
    page = ctx.new_page()
    page.on("request", lambda req: outside.append(req.url) if not (req.url.startswith(origin) or req.url.startswith("data:") or req.url.startswith("blob:")) else None)
    errors: list[str] = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.errors = errors  # type: ignore[attr-defined]
    page.goto(origin + "/index.html")
    page.wait_for_selector("canvas")
    page.wait_for_function("() => typeof window.ninesOpen === 'function'")
    page.wait_for_timeout(900)
    return page


def screen(page: Page, label: str, insets: dict, shots: list[str], shot: str | None = None) -> list[str]:
    page.wait_for_timeout(400)
    r = page.evaluate(MEASURE, insets)
    if shot:
        SHOTS.mkdir(parents=True, exist_ok=True)
        path = SHOTS / shot
        page.screenshot(path=str(path))
        shots.append(str(path))
    return [f"{label}: {p}" for p in r["problems"]] + ([] if r["checked"] > 0 or label in ("world", "shop", "wardrobe") else [f"{label}: no button measured"])


def close(page: Page, selector: str | None = None) -> None:
    if selector:
        page.locator(selector).first.click()
    else:
        page.keyboard.press("Escape")
    page.wait_for_timeout(500)
    # a terminal with work on it asks first; nothing was typed here, so none is expected
    if page.locator("body > [aria-modal='true']").count() > 0:
        page.keyboard.press("Escape")
        page.wait_for_timeout(400)


def check_bars(browser, origin: str, outside: list, orient: str, bars: str, shots: list[str]) -> None:
    insets = BARS[orient][bars]
    page = open_page(browser, origin, outside, SIZES[orient], insets)
    tag = f"{orient}-{bars}"
    problems: list[str] = []
    problems += screen(page, "world", insets, shots, f"insets-{tag}-world.png" if bars == "buttons" else None)
    # a battle round: the cards, Send and the close button
    page.evaluate("() => { window.ninesPreviewRound('rate-limiter-interview', 0); }")
    page.wait_for_selector(".nb-answer .nb-card")
    page.locator(".nb-card").first.click()
    problems += screen(page, "battle", insets, shots, f"insets-{tag}-battle.png")
    close(page)
    page.wait_for_selector(".nb-battle", state="detached")
    # a terminal: the input line, the quick strip, the close button
    page.evaluate("() => { window.ninesOpen('terminal', 'disk-full'); }")
    page.wait_for_selector(".nt-overlay")
    problems += screen(page, "terminal", insets, shots, f"insets-{tag}-terminal.png" if bars == "buttons" else None)
    page.locator(".nt-close").click()
    page.wait_for_selector(".nt-overlay", state="detached")
    page.wait_for_timeout(600)  # the giver's lines may follow; let them go
    for _ in range(6):
        if page.evaluate("() => !document.querySelector('body > [aria-modal]')"):
            break
        page.keyboard.press("Escape")
        page.wait_for_timeout(300)
    # Transfer progress and the licences page: DOM overlays with their own buttons
    for what, sel in [("transfer", None), ("doc", None)]:
        page.evaluate(f"() => {{ window.ninesOpen('{what}'); }}")
        page.wait_for_selector("body > [aria-modal='true']")
        problems += screen(page, what, insets, shots)
        close(page, sel)
        page.wait_for_function("() => !document.querySelector('body > [aria-modal]')", timeout=5000)
    # the shop and the wardrobe draw their buttons on the canvas: A and B stay, beside it
    for what in ["shop", "wardrobe"]:
        page.evaluate(f"() => {{ window.ninesOpen('{what}'); }}")
        page.wait_for_timeout(700)
        problems += screen(page, what, insets, shots, f"insets-{tag}-{what}.png" if bars == "buttons" and what == "shop" else None)
        page.keyboard.press("Escape")
        page.wait_for_timeout(500)
    check(problems == [], f"{tag}: no button under A, B or the system bars" + ("" if not problems else ":\n    " + "\n    ".join(problems[:30])))
    check(not page.errors, f"no page errors {page.errors}")  # type: ignore[attr-defined]
    page.context.close()


def main() -> None:
    if not (DIST / "index.html").exists():
        sys.exit("dist/ is missing: run npm run build first")
    httpd, origin = serve()
    outside: list[str] = []
    shots: list[str] = []
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(executable_path=CHROME) if CHROME else p.chromium.launch()
            try:
                for orient in SIZES:
                    for bars in BARS[orient]:
                        check_bars(browser, origin, outside, orient, bars, shots)
            finally:
                browser.close()
    finally:
        httpd.shutdown()
    check(outside == [], f"no request left the origin {outside}")
    print("insets smoke passed; screenshots:")
    for s in shots:
        print("  " + s)


if __name__ == "__main__":
    t0 = time.time()
    main()
    print(f"({time.time() - t0:.1f} s)")
