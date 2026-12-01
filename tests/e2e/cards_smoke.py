"""Browser check that every choice in every battle is readable (Mark, 30 Nov 2026, #58: "choices
should always be readable"), on the built site (dist/). CI runs it after the battle smoke tests.
By hand, after `npm run build`, under the memory cap from AGENTS.md:

  CHROME=~/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell \
  timeout -s KILL 900 systemd-run --user --scope -q -p MemoryMax=1500M -p MemorySwapMax=0 \
    uv run -q --with playwright==1.65.2 python -u tests/e2e/cards_smoke.py [screenshot-dir]

With localStorage nines.debug = 1 the page has ninesPreviewRound (src/main.ts), which opens one
battle round on its own and records nothing. For every round of every battle (the extra rounds
of the long version included) it opens the round and measures every answer card and every step
of an order round, in English and Dutch, on a desktop window, an emulated Pixel 7 in portrait and
in landscape, and a small 360 x 640 phone:

  - nothing sticks out sideways: no card, and no text in a card, is wider than its box or than
    the screen, and no card text is cut off (an ellipsis or a clamp would show as clipped text);
  - every card can be seen whole: scrolled into view, it lies inside the list that scrolls it,
    inside the answer panel and inside the window; a list taller than its box scrolls;
  - the text is large enough (12 CSS px at least) and has a contrast of at least 4.5:1 with the
    card behind it.

Screenshots of the longest cards per size go to the screenshot dir. It fails on any request that
leaves the origin and on any page error.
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
ONLY = os.environ.get("ONLY")  # one size: desktop, portrait, landscape or small


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def serve() -> tuple[http.server.ThreadingHTTPServer, str]:
    handler = functools.partial(Quiet, directory=str(DIST))
    httpd = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    return httpd, f"http://127.0.0.1:{httpd.server_address[1]}"


def save(locale: str) -> str:
    game = {"locale": locale, "money": 0, "xp": {}, "quests": {}, "items": [], "flags": {}, "tech_debt": 0, "seed": 4242, "ticks": 0, "claimed": [],
            "player": {"map": "junior-village", "x": 7, "y": 6, "facing": "down"}}
    return json.dumps({"format": "nines-save", "version": 2, "game": game})


# Measures the cards on screen; returns a list of problems (empty when every card is readable).
MEASURE = r"""
() => {
  const problems = [];
  const vw = document.documentElement.clientWidth, vh = document.documentElement.clientHeight;
  const parse = (c) => { const m = c.match(/[\d.]+/g); return m ? m.slice(0, 4).map(Number) : [0, 0, 0, 0]; };
  const lum = ([r, g, b]) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
  const background = (el) => {
    for (let e = el; e; e = e.parentElement) {
      const c = parse(getComputedStyle(e).backgroundColor);
      if (c.length < 4 || c[3] > 0.5) return c;
    }
    return [16, 24, 32];
  };
  const scroller = (el) => {
    for (let e = el.parentElement; e; e = e.parentElement) {
      const o = getComputedStyle(e).overflowY;
      if (o === 'auto' || o === 'scroll') return e;
    }
    return null;
  };
  const answer = document.querySelector('.nb-answer');
  if (!answer) return ['no answer panel'];
  const cards = [...answer.querySelectorAll('.nb-card, li.nb-step')];
  if (cards.length === 0) return ['no cards'];
  // a list taller than its box must scroll, never clip
  for (const list of answer.querySelectorAll('.nb-cards')) {
    const o = getComputedStyle(list).overflowY;
    if (list.scrollHeight > list.clientHeight + 1 && o !== 'auto' && o !== 'scroll') problems.push(`the card list clips (${list.scrollHeight} > ${list.clientHeight}, overflow ${o})`);
  }
  for (const card of cards) {
    const id = card.dataset.id;
    card.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    const r = card.getBoundingClientRect();
    if (card.scrollWidth > card.clientWidth + 1) problems.push(`${id}: wider than its card (${card.scrollWidth} > ${card.clientWidth})`);
    if (r.left < -1 || r.right > vw + 1) problems.push(`${id}: off the screen sideways (${Math.round(r.left)}..${Math.round(r.right)} of ${vw})`);
    if (r.top < -1 || r.bottom > vh + 1) problems.push(`${id}: off the screen (${Math.round(r.top)}..${Math.round(r.bottom)} of ${vh})`);
    const box = scroller(card);
    if (box) {
      const b = box.getBoundingClientRect();
      if (r.height <= b.height + 1 && (r.top < b.top - 1 || r.bottom > b.bottom + 1)) problems.push(`${id}: not inside its scrolling list after scrolling to it`);
    }
    const text = card.querySelector('.nb-card-text, .nb-step-text');
    if (!text) { problems.push(`${id}: no text`); continue; }
    const t = text.getBoundingClientRect();
    if (t.right > r.right + 1 || t.left < r.left - 1 || t.bottom > r.bottom + 1) problems.push(`${id}: text runs out of its card`);
    if (text.scrollWidth > text.clientWidth + 1 || text.scrollHeight > text.clientHeight + 1) problems.push(`${id}: text is clipped (${text.scrollWidth}x${text.scrollHeight} in ${text.clientWidth}x${text.clientHeight})`);
    const cs = getComputedStyle(text);
    if (cs.textOverflow === 'ellipsis' || cs.webkitLineClamp !== 'none' && cs.webkitLineClamp !== '' && cs.webkitLineClamp !== undefined) problems.push(`${id}: text is cut with ${cs.textOverflow === 'ellipsis' ? 'an ellipsis' : 'a line clamp'}`);
    if (parseFloat(cs.fontSize) < 12) problems.push(`${id}: text ${cs.fontSize}, smaller than 12px`);
    if (card.getAttribute('aria-disabled') !== 'true') {
      const fg = lum(parse(cs.color)), bg = lum(background(card));
      const ratio = (Math.max(fg, bg) + 0.05) / (Math.min(fg, bg) + 0.05);
      if (ratio < 4.5) problems.push(`${id}: contrast ${ratio.toFixed(2)}:1, below 4.5:1`);
    }
  }
  return problems;
}
"""

# the card with the most text on screen, for the screenshot of the hardest case
LONGEST = "() => Math.max(0, ...[...document.querySelectorAll('.nb-answer .nb-card-text, .nb-answer .nb-step-text')].map(e => e.textContent.length))"


def check(cond: bool, what: str) -> None:
    if not cond:
        raise AssertionError(what)
    print(f"  ok  {what}")


def open_page(browser, origin: str, outside: list, device: dict, locale: str) -> Page:
    ctx = browser.new_context(**device, reduced_motion="reduce")
    ctx.add_init_script(
        f"if (!sessionStorage.getItem('seeded')) {{ localStorage.setItem('nines.save', {json.dumps(save(locale))}); localStorage.setItem('nines.debug', '1'); sessionStorage.setItem('seeded', '1'); }}"
    )
    page = ctx.new_page()
    page.on("request", lambda req: outside.append(req.url) if not (req.url.startswith(origin) or req.url.startswith("data:") or req.url.startswith("blob:")) else None)
    errors: list[str] = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.errors = errors  # type: ignore[attr-defined]
    page.goto(origin + "/index.html")
    page.wait_for_selector("canvas")
    page.wait_for_function("() => typeof window.ninesPreviewRound === 'function'")
    page.wait_for_timeout(800)
    return page


def check_size(browser, origin: str, outside: list, name: str, device: dict, locale: str) -> list[str]:
    page = open_page(browser, origin, outside, device, locale)
    rounds: dict = page.evaluate("() => window.ninesBattleRounds()")
    problems: list[str] = []
    longest = (0, "", 0)
    seen = 0
    for quest, n in rounds.items():
        for i in range(n):
            page.evaluate("([q, i]) => { window.ninesPreviewRound(q, i); }", [quest, i])
            page.wait_for_selector(".nb-answer .nb-card, .nb-answer li.nb-step")
            found = page.evaluate(MEASURE)
            problems += [f"{quest} round {i + 1}: {p}" for p in found]
            size = page.evaluate(LONGEST)
            if size > longest[0]:
                longest = (size, quest, i)
            seen += 1
            page.keyboard.press("Escape")
            page.wait_for_selector(".nb-battle", state="detached")
    # the hardest case again, for a screenshot to look at
    shots = []
    page.evaluate("([q, i]) => { window.ninesPreviewRound(q, i); }", [longest[1], longest[2]])
    page.wait_for_selector(".nb-answer .nb-card, .nb-answer li.nb-step")
    SHOTS.mkdir(parents=True, exist_ok=True)
    path = SHOTS / f"cards-{name}-{locale}.png"
    page.screenshot(path=str(path))
    shots.append(str(path))
    page.keyboard.press("Escape")
    check(seen > 100, f"{name} {locale}: measured {seen} rounds of {len(rounds)} battles")
    check(problems == [], f"{name} {locale}: every card readable" + ("" if not problems else ":\n    " + "\n    ".join(problems[:40])))
    check(not page.errors, f"no page errors {page.errors}")  # type: ignore[attr-defined]
    page.context.close()
    return shots


def main() -> None:
    if not (DIST / "index.html").exists():
        sys.exit("dist/ is missing: run npm run build first")
    httpd, origin = serve()
    outside: list[str] = []
    shots: list[str] = []
    try:
        with sync_playwright() as p:
            sizes = {
                "desktop": ({"viewport": {"width": 1280, "height": 800}}, ["en", "nl"]),
                "portrait": ({**p.devices["Pixel 7"]}, ["en", "nl"]),
                "landscape": ({**p.devices["Pixel 7 landscape"]}, ["nl"]),
                "small": ({**p.devices["Pixel 7"], "viewport": {"width": 360, "height": 640}}, ["nl"]),
            }
            browser = p.chromium.launch(executable_path=CHROME) if CHROME else p.chromium.launch()
            try:
                for name, (device, locales) in sizes.items():
                    if ONLY and name != ONLY:
                        continue
                    for locale in locales:
                        shots += check_size(browser, origin, outside, name, {**device, "locale": "en-US"}, locale)
            finally:
                browser.close()
    finally:
        httpd.shutdown()
    check(outside == [], f"no request left the origin {outside}")
    print("cards smoke passed; screenshots:")
    for s in shots:
        print("  " + s)


if __name__ == "__main__":
    t0 = time.time()
    main()
    print(f"({time.time() - t0:.1f} s)")
