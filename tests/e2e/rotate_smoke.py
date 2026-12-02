"""Browser check that turning the phone never breaks an open overlay (Mark's Samsung S23, 1 Dec 2026:
"you can put it from portrait to landscape, but back to portrait leaves the terminal open. only
thing then is typing exit"). On the built site (dist/); CI runs it after the insets smoke test. By
hand, after `npm run build`, under the memory cap from AGENTS.md:

  CHROME=~/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell \
  timeout -s KILL 900 systemd-run --user --scope -q -p MemoryMax=1500M -p MemorySwapMax=0 \
    uv run -q --with playwright==1.65.2 python -u tests/e2e/rotate_smoke.py [screenshot-dir]

The cause was the page zooming out: turning back to portrait, the canvas was still placed for
landscape, wider than the screen, so the browser zoomed the page out to fit it, and the layout,
measured from that zoomed-out window, kept it wide. Every overlay was then stretched past the screen.

An S23-sized touch phone (360 x 780 CSS px, DPR 3) with Android's 3-button navigation (below the
screen in portrait, on the right in landscape, given as Capacitor's --safe-area-inset-* the way
insets_smoke.py does). Each overlay is opened in portrait and turned portrait -> landscape ->
portrait -> landscape -> portrait (the viewport resized, the insets moved, orientationchange and
resize sent). After every turn:

  - the page is not zoomed (visualViewport.scale 1), is exactly the screen's size and is not wider;
  - the overlay's close control (the ✕, the editor's own keys, or the B button on the canvas screens)
    shows, lies inside the screen minus the system bars and is not covered at its centre;
  - every button of the overlay passes insets_smoke.py's checks (not under A or B, not in the bars,
    not covered);
  - no key that can be tapped lies within 56 px of a corner of the screen (CORNERS): Android draws
    its own floating buttons there, such as the Game Dashboard's (Mark's S23, 2 Dec 2026: the
    editor's Esc sat under it). The plain world is checked the same way in both orientations, with
    no system bar, the gesture bar and the 3-button navigation on either side.

Then each is closed the normal way: the terminal by ✕ and "Leave? Your work is kept", and by the
Android back button (window.ninesBack, what MainActivity calls); vim with Esc and :q!, nano with
^X, the built-in editor with Cancel; a battle with ✕; the shop, the wardrobe and the badges with
B; Transfer progress and the licences with Close; a certificate exam (its clock in the header)
with ✕. A terminal or a battle closing writes the save at once (it is removed first and must be
back), and a terminal with work on it is kept; the app's pause and its app state turning
inactive keep an open terminal, its half-typed line included, and write the save. It fails on any request that leaves the origin and
on any page error.
"""

import json
import os
import pathlib
import sys
import time

from playwright.sync_api import Page, sync_playwright

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import insets_smoke as I  # noqa: E402  (the same page, save, server and measurements)

SHOTS = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else I.ROOT / "test-results")
CHROME = os.environ.get("CHROME")
TURNS = ["landscape", "portrait", "landscape", "portrait"]
# Android's 3-button navigation, which moves with the phone, and the status bar
INSETS = {"portrait": {"top": 24, "bottom": 48}, "landscape": {"left": 24, "right": 48}}

STATE = r"""
() => ({
  scale: window.visualViewport ? window.visualViewport.scale : 1,
  w: window.innerWidth,
  h: window.innerHeight,
  sw: document.documentElement.scrollWidth,
})
"""

# the close control: shown, inside the screen minus the bars, and the element a tap on its centre reaches
CLOSER = r"""
(el, [sel, insets]) => {
  const vw = window.innerWidth, vh = window.innerHeight;
  if (el.getBoundingClientRect().width < 1) return `${sel} has no size`;
  for (let e = el; e; e = e.parentElement) {
    const cs = getComputedStyle(e);
    if (cs.display === 'none' || cs.visibility === 'hidden' || cs.opacity === '0') return `${sel} is hidden`;
  }
  const r = el.getBoundingClientRect();
  const safe = { left: insets.left || 0, top: insets.top || 0, right: vw - (insets.right || 0), bottom: vh - (insets.bottom || 0) };
  if (r.left < safe.left - 0.5 || r.top < safe.top - 0.5 || r.right > safe.right + 0.5 || r.bottom > safe.bottom + 0.5)
    return `${sel} lies outside the screen or in the bars (${Math.round(r.left)},${Math.round(r.top)} ${Math.round(r.right)},${Math.round(r.bottom)} of ${vw}x${vh})`;
  const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
  if (!hit || (hit !== el && !el.contains(hit))) return `${sel} is covered by ${hit ? hit.className || hit.tagName : 'nothing'}`;
  return null;
}
"""


# The keys a player can tap (on screen, not covered, the part a scrolling strip shows) that reach into
# a square of `margin` px at a corner of the screen (index.html, --corner-clear). Called with
# [margin, false] while a soft keyboard is up: the page then ends at the keyboard, mid-screen, so
# only its top corners are the screen's.
CORNER_CLEAR = 56
CORNERS = r"""
(arg) => {
  const [margin, bottom] = Array.isArray(arg) ? arg : [arg, true];
  const vw = window.innerWidth, vh = window.innerHeight;
  const problems = [];
  const visible = (el) => {
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) return false;
    for (let e = el; e; e = e.parentElement) {
      const cs = getComputedStyle(e);
      if (cs.display === 'none' || cs.visibility === 'hidden' || cs.opacity === '0') return false;
    }
    return true;
  };
  const corners = [[0, 0, 'top-left'], [vw - margin, 0, 'top-right'], ...(bottom ? [[0, vh - margin, 'bottom-left'], [vw - margin, vh - margin, 'bottom-right']] : [])];
  for (const el of document.querySelectorAll('button, a[href], input:not([type=hidden]), select, [role="button"]')) {
    if (!visible(el)) continue;
    const r = el.getBoundingClientRect();
    let v = { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
    // a scrolling strip shows only part of what it holds: that part counts
    for (let e = el.parentElement; e && e !== document.body; e = e.parentElement) {
      const cs = getComputedStyle(e);
      if (!/(auto|scroll|hidden)/.test(cs.overflowX + cs.overflowY)) continue;
      const b = e.getBoundingClientRect();
      const inner = { left: b.left + e.clientLeft, top: b.top + e.clientTop, right: b.left + e.clientLeft + e.clientWidth, bottom: b.top + e.clientTop + e.clientHeight };
      v = { left: Math.max(v.left, inner.left), top: Math.max(v.top, inner.top), right: Math.min(v.right, inner.right), bottom: Math.min(v.bottom, inner.bottom) };
    }
    if (v.right - v.left < 1 || v.bottom - v.top < 1) continue;
    const hit = document.elementFromPoint((v.left + v.right) / 2, (v.top + v.bottom) / 2);
    if (!hit || (hit !== el && !el.contains(hit))) continue;
    const name = (el.getAttribute('aria-label') || el.textContent || el.className).trim().replace(/\s+/g, ' ').slice(0, 30);
    for (const [x, y, where] of corners)
      if (v.left < x + margin - 0.5 && v.right > x + 0.5 && v.top < y + margin - 0.5 && v.bottom > y + 0.5)
        problems.push(`"${name}" lies in the ${where} corner (${Math.round(v.left)},${Math.round(v.top)} ${Math.round(v.right)},${Math.round(v.bottom)} of ${vw}x${vh})`);
  }
  return problems;
}
"""


def check(cond: bool, what: str) -> None:
    if not cond:
        raise AssertionError(what)
    print(f"  ok  {what}")


def turn(page: Page, orient: str) -> None:
    w, h = I.SIZES[orient]
    page.set_viewport_size({"width": w, "height": h})
    css = ";".join(f"--safe-area-inset-{k}: {v}px" for k, v in INSETS[orient].items())
    page.evaluate(
        "(css) => { document.documentElement.setAttribute('style', css); window.dispatchEvent(new Event('orientationchange')); window.dispatchEvent(new Event('resize')); }",
        css,
    )
    page.wait_for_timeout(600)


# an editor covers the terminal on purpose (the terminal's own buttons wait under it): only its own
# keys count, each inside the screen minus the bars and not covered
EDITOR_KEYS = r"""
([scope, insets]) => {
  const vw = window.innerWidth, vh = window.innerHeight;
  const safe = { left: insets.left || 0, top: insets.top || 0, right: vw - (insets.right || 0), bottom: vh - (insets.bottom || 0) };
  const problems = [];
  for (const el of document.querySelectorAll(`${scope} button`)) {
    const r = el.getBoundingClientRect();
    if (r.width < 1 || getComputedStyle(el).visibility === 'hidden') continue;
    // a key a scrolling strip holds out of view is reached by scrolling it (insets_smoke.py's rule)
    // (the part it shows is its padding box: a strip inset by a border never shows a key there)
    let box = null;
    for (let e = el.parentElement; e && !box; e = e.parentElement) {
      if (!/(auto|scroll)/.test(getComputedStyle(e).overflowX)) continue;
      const b = e.getBoundingClientRect();
      box = { left: b.left + e.clientLeft, right: b.left + e.clientLeft + e.clientWidth };
    }
    if (box && (r.left + r.width / 2 < box.left || r.left + r.width / 2 > box.right)) continue;
    const name = (el.getAttribute('aria-label') || el.textContent).trim().slice(0, 30);
    if (r.left < safe.left - 0.5 || r.top < safe.top - 0.5 || r.right > safe.right + 0.5 || r.bottom > safe.bottom + 0.5) problems.push(`"${name}" lies outside the screen or in the bars`);
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    if (!hit || (hit !== el && !el.contains(hit))) problems.push(`"${name}" is covered by ${hit ? hit.className || hit.tagName : 'nothing'}`);
  }
  return problems;
}
"""


def looks(page: Page, orient: str, label: str, closer: str, editor: str | None = None) -> list[str]:
    """What is wrong on screen now, as lines; empty when all is well."""
    w, h = I.SIZES[orient]
    s = page.evaluate(STATE)
    problems = []
    if abs(s["scale"] - 1) > 0.01 or s["w"] != w or s["h"] != h or s["sw"] > w:
        problems.append(f"the page is zoomed or stretched: scale {s['scale']:.3f}, {s['w']}x{s['h']} (page {s['sw']} wide) on a {w}x{h} screen")
    found = page.locator(closer)
    bad = found.first.evaluate(CLOSER, [closer, INSETS[orient]]) if found.count() > 0 else f"no {closer} on screen"
    if bad:
        problems.append(bad)
    if editor:
        problems += page.evaluate(EDITOR_KEYS, [editor, INSETS[orient]])
    else:
        problems += page.evaluate(I.MEASURE, INSETS[orient])["problems"]
    problems += page.evaluate(CORNERS, CORNER_CLEAR)
    return [f"{label} ({orient}): {p}" for p in problems]


def world(page: Page) -> None:
    """The plain world: the touch controls keep out of the screen's corners too, in both
    orientations with no system bar, the gesture bar and the 3-button navigation on either side."""
    problems = []
    sets = [(o, name, bars) for o in ("landscape", "portrait") for name, bars in I.BARS[o].items()]
    sets.insert(1, ("landscape", "buttons on the left", {"left": 48, "right": 24}))
    for orient, name, bars in sets:
        w, h = I.SIZES[orient]
        page.set_viewport_size({"width": w, "height": h})
        css = ";".join(f"--safe-area-inset-{k}: {v}px" for k, v in bars.items())
        page.evaluate(
            "(css) => { document.documentElement.setAttribute('style', css); window.dispatchEvent(new Event('orientationchange')); window.dispatchEvent(new Event('resize')); }",
            css,
        )
        page.wait_for_timeout(600)
        problems += [f"world ({orient}, {name}): {p}" for p in page.evaluate(CORNERS, CORNER_CLEAR)]
    turn(page, "portrait")
    check(problems == [], "world: no control in a corner of the screen" + ("" if not problems else ":\n    " + "\n    ".join(problems)))


def turns(page: Page, label: str, closer: str, shot: str | None = None, editor: str | None = None) -> None:
    """Portrait, then every turn; the close control and the buttons checked each time."""
    problems = looks(page, "portrait", label, closer, editor)
    for i, orient in enumerate(TURNS):
        turn(page, orient)
        problems += looks(page, orient, label, closer, editor)
        if shot and i < 2:
            SHOTS.mkdir(parents=True, exist_ok=True)
            page.screenshot(path=str(SHOTS / f"rotate-{shot}-{i + 1}-{orient}.png"))
    check(problems == [], f"{label}: usable after {len(TURNS)} turns" + ("" if not problems else ":\n    " + "\n    ".join(problems[:20])))


def open_(page: Page, what: str, arg: str | None = None) -> None:
    """Open with ninesOpen (debug only); window.__open turns false once it has closed."""
    page.evaluate("([w, a]) => { window.__open = true; Promise.resolve(window.ninesOpen(w, a)).finally(() => { window.__open = false; }); }", [what, arg])
    page.wait_for_timeout(700)


def closed(page: Page, what: str) -> None:
    page.wait_for_function("() => window.__open === false", timeout=5000)
    check(True, f"{what} closed")


def drop_save(page: Page) -> None:
    page.evaluate("() => localStorage.removeItem('nines.save')")


def saved(page: Page, what: str) -> None:
    raw = page.evaluate("() => localStorage.getItem('nines.save')")
    check(raw is not None and json.loads(raw)["format"] == "nines-save", f"{what} wrote the save at once")


def typed(page: Page, line: str) -> None:
    page.locator(".nt-input").press_sequentially(line)
    page.keyboard.press("Enter")
    page.wait_for_timeout(400)


def terminal(page: Page) -> None:
    open_(page, "terminal", "disk-full")
    page.wait_for_selector(".nt-overlay")
    typed(page, "df -h")
    # the app leaving the screen keeps the machine and writes the save, a half-typed line included
    # (typing alone keeps nothing): Capacitor's pause, then the app state MainActivity sends
    kept_input = "() => JSON.parse(localStorage.getItem('nines.terminal.disk-full') || '{}').input"
    leaving = [
        ("pause", "du -sh /va", "() => { document.dispatchEvent(new Event('pause')); }"),
        ("appStateChange", "du -sh /var/l", "() => { window.dispatchEvent(Object.assign(new Event('appStateChange'), { isActive: false })); }"),
    ]
    for name, line, fire in leaving:
        page.locator(".nt-input").fill(line)
        drop_save(page)
        page.evaluate(fire)
        check(page.evaluate(kept_input) == line, f"{name}: the machine is kept with its half-typed line")
        saved(page, name)
    page.locator(".nt-input").fill("")
    turns(page, "terminal", ".nt-close", "terminal")
    drop_save(page)
    page.locator(".nt-close").tap()
    page.wait_for_selector(".nt-dialog .nt-primary")
    check(page.locator(".nt-dialog .nt-primary").evaluate(CLOSER, [".nt-dialog .nt-primary", INSETS["portrait"]]) is None, '"Leave? Your work is kept" is on screen')
    page.locator(".nt-dialog .nt-primary").tap()
    closed(page, "the terminal, by ✕ and Leave")
    saved(page, "closing the terminal")
    check(page.evaluate("() => localStorage.getItem('nines.terminal.disk-full') !== null"), "the machine is kept")


def kept(page: Page) -> None:
    """The kept machine again: its welcome back survives the turns; then the Android back button."""
    open_(page, "terminal", "disk-full")
    page.wait_for_selector(".nt-dialog .nt-primary")
    turns(page, "kept terminal", ".nt-dialog .nt-primary")
    page.locator(".nt-dialog .nt-primary").tap()  # carry on
    drop_save(page)
    check(page.evaluate("() => window.ninesBack()") is True, "back is taken by the terminal")
    page.wait_for_selector(".nt-dialog .nt-primary")
    page.locator(".nt-dialog .nt-primary").tap()
    closed(page, "the terminal, by the back button and Leave")
    saved(page, "closing the terminal by back")


SCREEN_TEXT = "() => [...document.querySelectorAll('.xterm-rows > div')].map((d) => d.textContent).join('')"


def editors(page: Page) -> None:
    """vim, nano and the built-in editor on app-01 (vim installed first, as a player would)."""
    open_(page, "terminal", "service-down")
    page.wait_for_selector(".nt-overlay")
    typed(page, "sudo apt install -y vim")
    page.wait_for_function(f"() => ({SCREEN_TEXT})().includes('Processing triggers')", timeout=20000)
    page.wait_for_timeout(300)
    # vim: its key strip, Esc then :q!
    typed(page, "vim /tmp/notes.txt")
    page.wait_for_selector(".nt-modal .nt-esc")
    page.keyboard.type("ihello")
    turns(page, "vim", ".nt-modal .nt-esc", "vim", editor=".nt-modal")
    page.locator(".nt-modal .nt-esc").tap()
    page.keyboard.type(":q!")
    page.keyboard.press("Enter")
    page.wait_for_selector(".nt-modal", state="hidden")
    check(True, "vim quit with Esc and :q!")
    # nano: its shortcut bar, ^X
    typed(page, "nano /tmp/notes.txt")
    exit_key = ".nt-modal .nt-mshort:has-text('^X')"
    page.wait_for_selector(exit_key)
    turns(page, "nano", exit_key, editor=".nt-modal")
    page.locator(exit_key).first.tap()
    page.wait_for_selector(".nt-modal", state="hidden")
    check(True, "nano left with ^X")
    # the built-in editor: Cancel
    typed(page, "edit /tmp/notes.txt")
    cancel = ".nt-editor .nt-head .nt-btn:not(.nt-primary)"
    page.wait_for_selector(cancel)
    turns(page, "editor", cancel, editor=".nt-editor")
    page.locator(cancel).tap()
    page.wait_for_selector(".nt-editor", state="hidden")
    check(True, "the editor left with Cancel")
    page.locator(".nt-close").tap()
    page.wait_for_selector(".nt-dialog .nt-primary")
    page.locator(".nt-dialog .nt-primary").tap()
    closed(page, "the terminal, by ✕ and Leave")


def exam_page(browser, origin: str, outside: list) -> Page:
    """A phone whose save has the CK8A exam taken up (it opens with two badges)."""
    game = json.loads(I.save())
    game["game"]["quests"] = {"exam-ck8a": "active"}
    plain = I.save
    I.save = lambda: json.dumps(game)  # type: ignore[assignment]
    try:
        return I.open_page(browser, origin, outside, I.SIZES["portrait"], INSETS["portrait"])
    finally:
        I.save = plain  # type: ignore[assignment]


def exam(page: Page) -> None:
    open_(page, "terminal", "exam-ck8a")
    page.wait_for_selector(".nt-overlay .nt-clock")
    turns(page, "exam", ".nt-close")
    check(page.locator(".nt-clock").is_visible(), "the exam clock still shows")
    drop_save(page)
    page.locator(".nt-close").tap()
    closed(page, "the exam terminal, by ✕")
    saved(page, "closing the exam terminal")


def battle(page: Page) -> None:
    open_(page, "battle", "rate-limiter-interview")
    page.wait_for_selector(".nb-battle .nb-leave")
    turns(page, "battle", ".nb-leave", "battle")
    drop_save(page)
    page.locator(".nb-leave").tap()
    closed(page, "the battle, by ✕")
    saved(page, "leaving the battle")


def canvas_screen(page: Page, what: str) -> None:
    open_(page, what)
    check(page.evaluate("() => window.__open === true"), f"the {what} is open")
    turns(page, what, ".tc-back", what if what == "shop" else None)
    check(page.evaluate("() => window.__open === true"), f"the {what} is still open after the turns")
    page.locator(".tc-back").tap()
    closed(page, f"the {what}, by B")


def dom_screen(page: Page, what: str, close_sel: str) -> None:
    open_(page, what)
    page.wait_for_selector(close_sel)
    turns(page, what, close_sel)
    page.locator(close_sel).tap()
    closed(page, f"{what}, by Close")


def main() -> None:
    if not (I.DIST / "index.html").exists():
        sys.exit("dist/ is missing: run npm run build first")
    httpd, origin = I.serve()
    outside: list[str] = []
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(executable_path=CHROME) if CHROME else p.chromium.launch()
            try:
                page = I.open_page(browser, origin, outside, I.SIZES["portrait"], INSETS["portrait"])
                world(page)
                terminal(page)
                kept(page)
                editors(page)
                battle(page)
                for what in ["shop", "wardrobe", "badges"]:
                    canvas_screen(page, what)
                dom_screen(page, "transfer", ".nx-close")
                dom_screen(page, "doc", ".nd-close")
                check(not page.errors, f"no page errors {page.errors}")  # type: ignore[attr-defined]
                page.context.close()
                page = exam_page(browser, origin, outside)
                exam(page)
                check(not page.errors, f"no page errors {page.errors}")  # type: ignore[attr-defined]
            finally:
                browser.close()
    finally:
        httpd.shutdown()
    check(outside == [], f"no request left the origin {outside}")
    print("rotate smoke passed")


if __name__ == "__main__":
    t0 = time.time()
    main()
    print(f"({time.time() - t0:.1f} s)")
