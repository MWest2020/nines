"""Look at the built website (dist-site/) in a browser: every page, English and Dutch, at a phone
width (390 CSS px) and a laptop width (1280), as full-page screenshots, plus the game under /play/.
Fails on a request that leaves the origin, a failed request, a page error, or the pixel font not
loading. For a person to look at; CI runs the cheaper checks in web/build.mjs and tests/site.test.ts.

After `npm run build && npm run build:site`, one browser at a time, under the memory cap:

  timeout -s KILL 900 systemd-run --user --scope -q -p MemoryMax=1500M -p MemorySwapMax=0 \\
    uv run -q --with-requirements tests/e2e/requirements.txt python -u tools/site/look.py <out-dir> [path ...]
"""

from __future__ import annotations

import functools
import http.server
import os
import sys
import threading
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
SITE = ROOT / "dist-site"
PAGES = ["/", "/contribute/", "/for-organisations/", "/privacy/", "/nl/", "/nl/bijdragen/", "/nl/voor-organisaties/", "/nl/privacy/", "/404.html"]
WIDTHS = {"phone": (390, 844), "laptop": (1280, 800)}


class Handler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args) -> None:
        pass


def main() -> None:
    if not (SITE / "index.html").exists():
        sys.exit("dist-site/ is missing: run npm run build:site first")
    out = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "test-results" / "site"
    pages = sys.argv[2:] or PAGES
    out.mkdir(parents=True, exist_ok=True)
    httpd = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Handler, directory=str(SITE)))
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    origin = f"http://127.0.0.1:{httpd.server_address[1]}"
    problems: list[str] = []
    try:
        with sync_playwright() as p:
            exe = os.environ.get("CHROME")
            browser = p.chromium.launch(**({"executable_path": exe} if exe else {}), args=["--disable-gpu"])
            for label, (w, h) in WIDTHS.items():
                ctx = browser.new_context(viewport={"width": w, "height": h}, device_scale_factor=1, reduced_motion="reduce")  # the hero terminal shows its first quest in full
                page = ctx.new_page()
                page.on("request", lambda r: None if r.url.startswith((origin, "data:", "blob:")) else problems.append(f"outside: {r.url}"))
                page.on("requestfailed", lambda r: problems.append(f"failed: {r.url}"))
                page.on("pageerror", lambda e: problems.append(f"error: {e}"))
                page.on("console", lambda m: problems.append(f"console {m.type}: {m.text}") if m.type in ("error", "warning") else None)
                for path in pages:
                    page.goto(origin + path)
                    page.wait_for_load_state("networkidle")
                    # scroll through once, so the lazy screenshots load
                    page.evaluate("async () => { for (let y = 0; y < document.body.scrollHeight; y += 600) { window.scrollTo(0, y); await new Promise(r => setTimeout(r, 60)); } window.scrollTo(0, 0); }")
                    page.wait_for_load_state("networkidle")
                    page.wait_for_timeout(400)
                    font_ok = page.evaluate("document.fonts.check('16px \"Nines Pixel\"') && [...document.fonts].some(f => f.family.includes('Nines Pixel') && f.status === 'loaded')")
                    if not font_ok:
                        problems.append(f"{path} @{label}: the pixel font did not load")
                    overflow = page.evaluate("document.documentElement.scrollWidth - document.documentElement.clientWidth")
                    if overflow > 0:
                        problems.append(f"{path} @{label}: {overflow}px of horizontal scroll")
                    name = (path.strip("/").replace("/", "-").replace(".html", "") or "home") + f"-{label}.png"
                    page.screenshot(path=str(out / name), full_page=True)
                    print(f"  {path} @{label}: {out / name}")
                ctx.close()
            # the game under /play/, as a visitor opens it from the home page
            ctx = browser.new_context(viewport={"width": 1280, "height": 800})
            page = ctx.new_page()
            page.on("request", lambda r: None if r.url.startswith((origin, "data:", "blob:")) else problems.append(f"outside: {r.url}"))
            page.on("requestfailed", lambda r: problems.append(f"failed: {r.url}"))
            page.on("pageerror", lambda e: problems.append(f"play error: {e}"))
            page.goto(origin + "/")
            page.click("a.btn-play >> nth=0")
            page.wait_for_selector("canvas", timeout=15000)
            page.wait_for_timeout(2500)
            if not page.url.endswith("/play/"):
                problems.append(f"the play button went to {page.url}")
            page.screenshot(path=str(out / "play-laptop.png"))
            print(f"  /play/ @laptop: {out / 'play-laptop.png'}")
            ctx.close()
            browser.close()
    finally:
        httpd.shutdown()
    if problems:
        sys.exit("site look failed:\n  " + "\n  ".join(dict.fromkeys(problems)))
    print("done")


if __name__ == "__main__":
    main()
