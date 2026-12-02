"""Browser check that vim, nano and the built-in editor work on a phone with its soft keyboard (Mark's
Samsung S23, 2 Dec 2026: "vim openen brak ook alles"). On the built site (dist/); CI runs it after the
rotate smoke test. By hand, after `npm run build`, under the memory cap from AGENTS.md:

  CHROME=~/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell \\
  timeout -s KILL 900 systemd-run --user --scope -q -p MemoryMax=1500M -p MemorySwapMax=0 \\
    uv run -q --with playwright==1.65.2 python -u tests/e2e/editor_smoke.py [screenshot-dir]

The cause: a phone keyboard with predictions (Samsung Keyboard, Gboard) composes a word, and vim and
nano only read a word once it was committed (a space, Enter), so `i`, `dd` or `:wq` did nothing while
the player typed them. Here the keyboard is emulated the way Chrome gets it from Android: every
letter replaces the composing word (CDP Input.imeSetComposition), a space commits it
(Input.insertText), Enter is a key. The soft keyboard opening is the page shrinking to 400 px (in the
app Capacitor pads the WebView by the keyboard's height; Chrome does the same with
interactive-widget=resizes-content), in portrait and in landscape.

The same S23-sized touch phone as rotate_smoke.py (360 x 780 CSS px, DPR 3, 3-button navigation).
On app-01 (vim and nano installed with apt, as a player would):

  - vim: opened, the keyboard up; `i` switches to insert mode while it is still being composed, a
    word appears letter by letter, Enter and a second line; Esc from the strip, `:w` composed and
    sent; turned to landscape with the keyboard up and back; the keyboard down; `dd` composed deletes
    a line at once; `:wq` saves and closes, and `cat` shows the file;
  - nano: text composed, ^X from the shortcut bar, Y, Enter: saved;
  - the built-in editor: text typed, the keyboard up and down, Save;

and after every step: the page is not zoomed and exactly the screen's size (#63), the editor's own
keys lie inside the screen and are not covered, none lies within 56 px of a corner of the screen
(rotate_smoke.py CORNERS; with the keyboard up only the top two are the screen's), the editor draws
as many rows as fit (none hidden under the strip, the screen filled once the keyboard closes), and
focus stays in the editor. It fails on any request that
leaves the origin, any page error and any console error.
"""

import os
import pathlib
import sys
import time

from playwright.sync_api import Page, sync_playwright

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import insets_smoke as I  # noqa: E402
import rotate_smoke as R  # noqa: E402

SHOTS = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else I.ROOT / "test-results")
CHROME = os.environ.get("CHROME")
KEYBOARD = {"portrait": (360, 400), "landscape": (780, 200)}
# with the keyboard up Capacitor gives no bottom inset (the keyboard covers the navigation bar)
KB_INSETS = {"portrait": {"top": 24}, "landscape": {"left": 24, "right": 48}}

EDITOR = r"""
() => {
  const m = document.querySelector('.nt-modal');
  const open = m && !m.hidden;
  const scr = document.querySelector('.nt-mscreen');
  const lines = open ? [...document.querySelectorAll('.nt-mline')] : [];
  const sr = scr && scr.getBoundingClientRect();
  const last = lines.length ? lines[lines.length - 1].getBoundingClientRect() : null;
  const lh = lines.length ? lines[0].getBoundingClientRect().height : 18;
  return {
    open,
    kind: m && m.dataset.mode,
    mode: m && m.dataset.vimmode,
    // the lines' text without the cursor's trailing blank (no test line ends in a space)
    text: lines.filter((l) => !l.classList.contains('nt-tilde')).map((l) => l.textContent.replace(/\u200b/g, '').replace(/\s+$/, '')),
    rows: lines.length,
    hiddenRows: last && sr ? last.bottom > sr.bottom + 1 : false,
    emptyBelow: last && sr ? Math.round(sr.bottom - last.bottom) : 0,
    lineHeight: lh,
    scrollTop: scr ? scr.scrollTop : 0,
    status: (document.querySelector('.nt-mstatus') || {}).textContent || '',
    active: document.activeElement ? document.activeElement.className : '',
  };
}
"""


def check(cond: bool, what: str) -> None:
    if not cond:
        raise AssertionError(what)
    print(f"  ok  {what}")


def resize(page: Page, size: tuple[int, int], insets: dict) -> None:
    """The page resized (the keyboard or a turn), Capacitor's insets moved, the events a phone sends."""
    page.set_viewport_size({"width": size[0], "height": size[1]})
    css = ";".join(f"--safe-area-inset-{k}: {v}px" for k, v in insets.items())
    page.evaluate(
        "(css) => { document.documentElement.setAttribute('style', css); window.dispatchEvent(new Event('resize')); }",
        css,
    )
    page.wait_for_timeout(400)


def keyboard(page: Page, orient: str, up: bool) -> None:
    resize(page, KEYBOARD[orient] if up else I.SIZES[orient], KB_INSETS[orient] if up else R.INSETS[orient])


def turn(page: Page, orient: str, kb: bool) -> None:
    keyboard(page, orient, kb)
    page.evaluate("() => window.dispatchEvent(new Event('orientationchange'))")
    page.wait_for_timeout(500)


class Phone:
    """An Android keyboard with predictions: letters compose a word, a space commits it."""

    def __init__(self, page: Page):
        self.page = page
        self.cdp = page.context.new_cdp_session(page)
        self.word = ""

    def letter(self, ch: str) -> None:
        self.word += ch
        self.cdp.send("Input.imeSetComposition", {"text": self.word, "selectionStart": len(self.word), "selectionEnd": len(self.word)})
        self.page.wait_for_timeout(40)

    def commit(self, tail: str = "") -> None:
        self.cdp.send("Input.insertText", {"text": self.word + tail})
        self.word = ""
        self.page.wait_for_timeout(60)

    def enter(self) -> None:
        if self.word:
            self.commit()
        self.page.keyboard.press("Enter")
        self.page.wait_for_timeout(100)


def problems_now(page: Page, label: str, size: tuple[int, int], insets: dict, scope: str) -> list[str]:
    """What is wrong now; the keyboard is up when the page is shorter than the screen."""
    up = size in KEYBOARD.values()
    s = page.evaluate(R.STATE)
    out = []
    if abs(s["scale"] - 1) > 0.01 or s["w"] != size[0] or s["h"] != size[1] or s["sw"] > size[0]:
        out.append(f"the page is zoomed or stretched: scale {s['scale']:.3f}, {s['w']}x{s['h']} (page {s['sw']} wide) on {size[0]}x{size[1]}")
    out += page.evaluate(R.EDITOR_KEYS, [scope, insets])
    out += page.evaluate(R.CORNERS, [R.CORNER_CLEAR, not up])
    if scope == ".nt-modal":
        e = page.evaluate(EDITOR)
        if e["hiddenRows"]:
            out.append(f"rows are drawn below the text area ({e['rows']} rows)")
        if e["kind"] == "vim" and e["emptyBelow"] > 2 * e["lineHeight"]:
            out.append(f"{e['emptyBelow']} px of the text area are left empty ({e['rows']} rows): not drawn again after a resize")
        if e["scrollTop"] != 0:
            out.append(f"the text area is scrolled down {e['scrollTop']} px")
        if e["active"] != "nt-catch":
            out.append(f"focus is on {e['active'] or 'nothing'}, not the editor")
    return [f"{label}: {p}" for p in out]


def shot(page: Page, name: str) -> None:
    SHOTS.mkdir(parents=True, exist_ok=True)
    page.screenshot(path=str(SHOTS / f"editor-{name}.png"))


def screen_text(page: Page) -> str:
    return page.evaluate(R.SCREEN_TEXT)


def vim(page: Page, kb: Phone) -> None:
    problems: list[str] = []
    look = lambda label, orient="portrait", up=True, scope=".nt-modal": problems.extend(  # noqa: E731
        problems_now(page, label, KEYBOARD[orient] if up else I.SIZES[orient], KB_INSETS[orient] if up else R.INSETS[orient], scope)
    )
    # typed on the phone: the line, then Enter (focus moves from the terminal's input to vim)
    page.locator(".nt-input").tap()
    page.keyboard.insert_text("vim /tmp/notes.txt")
    page.keyboard.press("Enter")
    page.wait_for_selector(".nt-modal .nt-esc")
    look("vim opened", up=False)
    keyboard(page, "portrait", True)
    look("vim, keyboard up")
    shot(page, "vim-keyboard")
    kb.letter("i")
    check(page.evaluate(EDITOR)["mode"] == "insert", "vim: `i` while the keyboard composes it is insert mode at once")
    for ch in "hello":
        kb.letter(ch)
    check(page.evaluate(EDITOR)["text"][:1] == ["hello"], "vim: the word appears letter by letter while it is composed")
    kb.commit(" ")
    for ch in "world":
        kb.letter(ch)
    kb.enter()
    for ch in "second":
        kb.letter(ch)
    check(page.evaluate(EDITOR)["text"] == ["hello world", "second"], "vim: two lines typed on the phone's keyboard")
    look("vim, typed")
    # Esc while the word is still being composed: it ends the word (the field back to the sentinel),
    # so a later rewrite of that word can never be replayed in normal mode
    page.locator(".nt-modal .nt-esc").tap()
    kb.word = ""
    page.wait_for_timeout(100)
    check(page.evaluate(EDITOR)["mode"] == "normal", "vim: Esc from the strip")
    check(page.evaluate("() => document.querySelector('.nt-catch').value") == " ", "vim: a strip key ends the word being composed")
    for ch in ":w":
        kb.letter(ch)
    kb.enter()
    check("written" in page.evaluate(EDITOR)["status"], "vim: :w composed and sent saves")
    look("vim, saved")
    # turned with the keyboard up, and back
    turn(page, "landscape", True)
    look("vim, landscape with the keyboard", "landscape")
    shot(page, "vim-landscape-keyboard")
    turn(page, "landscape", False)
    look("vim, landscape", "landscape", up=False)
    turn(page, "portrait", False)
    look("vim, portrait, keyboard down", up=False)
    shot(page, "vim-portrait")
    keyboard(page, "portrait", True)
    # dd while composed deletes the line at once, as vim does
    kb.letter("g")
    kb.letter("g")
    kb.letter("d")
    kb.letter("d")
    check(page.evaluate(EDITOR)["text"] == ["second"], "vim: `ggdd` composed acts key by key")
    kb.commit()
    for ch in ":wq":
        kb.letter(ch)
    kb.enter()
    page.wait_for_selector(".nt-modal", state="hidden")
    check(True, "vim: :wq closes")
    check(page.evaluate("() => document.activeElement && document.activeElement.className") == "nt-input", "the terminal's input has the focus back")
    page.keyboard.insert_text("cat /tmp/notes.txt")
    page.keyboard.press("Enter")
    page.wait_for_timeout(400)
    check(screen_text(page).rstrip().endswith("second"), "cat shows what vim saved")
    # vim once more: :q! after a change, then Esc thrice and the strip's keys still answer
    page.keyboard.insert_text("vim /tmp/other.txt")
    page.keyboard.press("Enter")
    page.wait_for_selector(".nt-modal .nt-esc")
    kb.letter("o")
    kb.letter("x")
    kb.commit()
    for _ in range(3):
        page.locator(".nt-modal .nt-esc").tap()
    for ch in ":q!":
        kb.letter(ch)
    kb.enter()
    page.wait_for_selector(".nt-modal", state="hidden")
    check(True, "vim: :q! after a change closes")
    keyboard(page, "portrait", False)
    check(problems == [], "vim: usable through the keyboard and the turns" + ("" if not problems else ":\n    " + "\n    ".join(problems[:20])))


def nano(page: Page, kb: Phone) -> None:
    problems: list[str] = []
    page.locator(".nt-input").tap()
    page.keyboard.insert_text("nano /tmp/nano.txt")
    page.keyboard.press("Enter")
    page.wait_for_selector(".nt-modal:not([hidden]) .nt-mshort")
    keyboard(page, "portrait", True)
    for ch in "nano":
        kb.letter(ch)
    check(page.evaluate(EDITOR)["text"][:1] == ["nano"], "nano: the word appears while it is composed")
    kb.commit(" ")
    for ch in "works":
        kb.letter(ch)
    kb.commit()
    problems += problems_now(page, "nano, keyboard up", KEYBOARD["portrait"], KB_INSETS["portrait"], ".nt-modal")
    turn(page, "landscape", True)
    problems += problems_now(page, "nano, landscape with the keyboard", KEYBOARD["landscape"], KB_INSETS["landscape"], ".nt-modal")
    turn(page, "portrait", True)
    page.locator(".nt-modal .nt-mshort:has-text('^X')").first.tap()
    page.wait_for_timeout(100)
    kb.letter("y")
    kb.commit()
    kb.enter()
    page.wait_for_selector(".nt-modal", state="hidden")
    keyboard(page, "portrait", False)
    page.keyboard.insert_text("cat /tmp/nano.txt")
    page.keyboard.press("Enter")
    page.wait_for_timeout(400)
    check(screen_text(page).rstrip().endswith("nano works"), "nano: ^X, Y, Enter saved what was composed")
    check(problems == [], "nano: usable with the keyboard up and turned" + ("" if not problems else ":\n    " + "\n    ".join(problems[:20])))


def builtin(page: Page) -> None:
    problems: list[str] = []
    page.locator(".nt-input").tap()
    page.keyboard.insert_text("edit /tmp/edit.txt")
    page.keyboard.press("Enter")
    page.wait_for_selector(".nt-editor:not([hidden]) .nt-area")
    keyboard(page, "portrait", True)
    page.keyboard.insert_text("built in")
    problems += problems_now(page, "editor, keyboard up", KEYBOARD["portrait"], KB_INSETS["portrait"], ".nt-editor")
    turn(page, "landscape", True)
    problems += problems_now(page, "editor, landscape with the keyboard", KEYBOARD["landscape"], KB_INSETS["landscape"], ".nt-editor")
    turn(page, "portrait", False)
    problems += problems_now(page, "editor, keyboard down", I.SIZES["portrait"], R.INSETS["portrait"], ".nt-editor")
    page.locator(".nt-editor .nt-primary").tap()
    page.wait_for_selector(".nt-editor", state="hidden")
    page.keyboard.insert_text("cat /tmp/edit.txt")
    page.keyboard.press("Enter")
    page.wait_for_timeout(400)
    check(screen_text(page).rstrip().endswith("built in"), "the built-in editor saved")
    check(problems == [], "the built-in editor: usable with the keyboard up and turned" + ("" if not problems else ":\n    " + "\n    ".join(problems[:20])))


def main() -> None:
    if not (I.DIST / "index.html").exists():
        sys.exit("dist/ is missing: run npm run build first")
    httpd, origin = I.serve()
    outside: list[str] = []
    console: list[str] = []
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(executable_path=CHROME) if CHROME else p.chromium.launch()
            try:
                page = I.open_page(browser, origin, outside, I.SIZES["portrait"], R.INSETS["portrait"])
                page.on("console", lambda m: console.append(m.text) if m.type == "error" else None)
                kb = Phone(page)
                R.open_(page, "terminal", "service-down")
                page.wait_for_selector(".nt-overlay")
                R.typed(page, "sudo apt install -y vim nano")
                page.wait_for_function(f"() => ({R.SCREEN_TEXT})().includes('Processing triggers')", timeout=20000)
                page.wait_for_timeout(300)
                vim(page, kb)
                nano(page, kb)
                builtin(page)
                page.locator(".nt-close").tap()
                page.wait_for_selector(".nt-dialog .nt-primary")
                page.locator(".nt-dialog .nt-primary").tap()
                R.closed(page, "the terminal, by ✕ and Leave")
                check(not page.errors, f"no page errors {page.errors}")  # type: ignore[attr-defined]
                check(not console, f"no console errors {console}")
            finally:
                browser.close()
    finally:
        httpd.shutdown()
    check(outside == [], f"no request left the origin {outside}")
    print("editor smoke passed")


if __name__ == "__main__":
    t0 = time.time()
    main()
    print(f"({time.time() - t0:.1f} s)")
