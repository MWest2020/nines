"""Browser check of a preview put online with a password on the barrier (docs/how-to/preview.md):
builds a preview with the release flags tools/preview/deploy.sh gives it (observatory, statustower or
hints; observatory without --preview) and a throwaway NINES_PREVIEW_PASSWORD into
test-results/preview-gate (never dist/), then on a new game:

  1. the game starts in Junior Village, just below the barrier on the trail north, facing it;
  2. walking into the barrier opens its password screen; a wrong word says "not yet", again and again,
     and the barrier stays shut;
  3. the right word in lower case lifts it; the trail leads up to Observatory Hill;
  4. after a reload on this device the barrier is still up; in Dutch a wrong word says "Nog even geduld";
  5. on a phone (touch, no keyboard; Mark, 10 Dec 2026: "No way to enter the password"): a tap on the
     barrier walks up to it and asks; a tap on the field focuses it (the phone's keyboard comes up),
     the word typed there and the Open button lift the barrier; the field shows dots;
  6. no request leaves the page's origin.

Screenshots go to the directory given. By hand, under the memory cap from AGENTS.md:

  timeout -s KILL 900 systemd-run --user --scope -q -p MemoryMax=1500M -p MemorySwapMax=0 \\
    uv run -q --with-requirements tests/e2e/requirements.txt python -u tests/e2e/preview_gate_smoke.py [--preview NAME] [screenshot-dir]
"""

from __future__ import annotations

import os
import re
import subprocess
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from playwright.sync_api import Page, sync_playwright  # noqa: E402

from smoke import BASE, ROOT, Grid, Player, Touch, PAST_INTRO  # noqa: E402
from observatory_smoke import serve_preview  # noqa: E402

ARGS = sys.argv[1:]
PREVIEW = ARGS[ARGS.index("--preview") + 1] if "--preview" in ARGS else "observatory"
ARGS = [a for i, a in enumerate(ARGS) if a != "--preview" and (i == 0 or ARGS[i - 1] != "--preview")]
SHOTS = Path(ARGS[0]) if ARGS else ROOT / "test-results" / "preview-gate-shots"
OUT = ROOT / "test-results" / "preview-gate"
WORD = "Sesame42"  # a throwaway word: the real one is never in git
OUTSIDE: list[str] = []


def flags(name: str) -> tuple[str, str]:
    """The release flags and the starting point tools/preview/deploy.sh builds a preview with."""
    script = (ROOT / "tools" / "preview" / "deploy.sh").read_text()
    m = re.search(rf"^\s*{name}\) project=[a-z-]+; release=([A-Za-z,]+); start=([A-Za-z]+) ;;$", script, re.M)
    assert m, f"no preview {name} in tools/preview/deploy.sh"
    return m.group(1), m.group(2)


def build() -> None:
    release, start = flags(PREVIEW)
    env = {k: v for k, v in os.environ.items() if not k.startswith("NINES_")}
    env.update({"NINES_RELEASE": release, "NINES_PREVIEW": start, "NINES_PREVIEW_PASSWORD": WORD})
    subprocess.run(["npx", "vite", "build", "--outDir", str(OUT), "--emptyOutDir", "--logLevel", "warn"], cwd=ROOT, env=env, check=True)
    subprocess.run(["node", "tools/check-dist.mjs", str(OUT), f"--release={release}", "--preview-gate"], cwd=ROOT, check=True)
    print(f"  built the {PREVIEW} preview: {release}")


def phone(browser, origin: str, village: Grid, gate: tuple[int, int], device: dict) -> None:
    """A touch screen without a keyboard: tap the barrier, tap the field, type, tap Open."""
    ctx = browser.new_context(**device)
    ctx.add_init_script(PAST_INTRO)
    page = ctx.new_page()
    errors: list[str] = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto(origin + BASE)
    page.wait_for_timeout(2500)
    t = Touch(page, village, gate, "up")
    barrier = (gate[0], gate[1] - 2)
    t.tap_tile(barrier, 1)
    page.locator(".nines-pvg").wait_for(state="visible", timeout=5000)
    box = page.locator(".nines-pvg .pvg-word")
    hidden = page.evaluate("() => getComputedStyle(document.querySelector('.nines-pvg .pvg-word')).webkitTextSecurity")
    assert hidden == "disc", f"the field does not hide the word: {hidden}"
    page.screenshot(path=str(SHOTS / "gate-07-phone-asks.png"))

    def tap(selector: str) -> None:
        b = page.locator(selector).bounding_box()
        assert b, selector
        page.touchscreen.tap(b["x"] + b["width"] / 2, b["y"] + b["height"] / 2)
        page.wait_for_timeout(250)

    # blur first, so the tap itself has to focus the field
    page.evaluate("() => document.activeElement && document.activeElement.blur()")
    tap(".nines-pvg .pvg-word")
    assert page.evaluate("() => document.activeElement?.classList.contains('pvg-word')"), "a tap on the field does not focus it"
    page.keyboard.insert_text("wrong1")  # what a phone's keyboard sends: text, no key events
    tap(".nines-pvg .pvg-primary")
    said = page.locator(".nines-pvg .pvg-msg").inner_text()
    assert "Not yet" in said, said
    box.fill("")
    tap(".nines-pvg .pvg-word")
    page.keyboard.insert_text(WORD.lower())
    tap(".nines-pvg .pvg-primary")
    said = page.locator(".nines-pvg .pvg-msg").inner_text()
    assert "barrier lifts" in said, said
    page.screenshot(path=str(SHOTS / "gate-08-phone-right.png"))
    page.locator(".nines-pvg").wait_for(state="detached", timeout=4000)
    assert page.evaluate("() => localStorage.getItem('nines.preview.gate')") == "1"
    # up the trail with the D-pad: the barrier is gone
    t.pos, t.facing = (barrier[0], barrier[1] + 1), "up"
    t.dpad(["up"])
    page.wait_for_function("() => JSON.parse(localStorage.getItem('nines.save')).game.player.map === 'observatory-hill'", timeout=8000)
    ctx.close()
    assert not errors, errors
    print(f"  on a phone ({device.get('user_agent', '')[:40]}...): tap the barrier, tap the field, the word lifts it")


def type_word(page: Page, word: str) -> str:
    box = page.locator(".nines-pvg .pvg-word")
    box.fill(word)
    box.press("Enter")
    page.wait_for_timeout(300)
    return page.locator(".nines-pvg .pvg-msg").inner_text()


def save_map(page: Page) -> str:
    return page.evaluate("() => (JSON.parse(localStorage.getItem('nines.save') || '{}').game || {}).player?.map ?? ''")


def main() -> None:
    SHOTS.mkdir(parents=True, exist_ok=True)
    build()
    httpd, origin = serve_preview(OUT)
    village = Grid("junior-village")
    _, gx, gy = village.objects["preview-gate"]
    try:
        with sync_playwright() as pw:
            exe = os.environ.get("CHROME")
            browser = pw.chromium.launch(**({"executable_path": exe} if exe else {}))
            ctx = browser.new_context(viewport={"width": 960, "height": 640}, locale="en-US")
            ctx.add_init_script(PAST_INTRO)
            ctx.on("request", lambda r: OUTSIDE.append(r.url) if not r.url.startswith(origin) and not r.url.startswith(("data:", "blob:")) else None)
            page = ctx.new_page()
            errors: list[str] = []
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.goto(origin + BASE)
            page.wait_for_timeout(2500)
            page.screenshot(path=str(SHOTS / "gate-01-start.png"))
            p = Player(page, "junior-village", (gx, gy), "up")
            # into the barrier: one step to the trail's end, then the barrier itself
            p.walk(village, ["up"])
            p.tap("up", 150)
            page.locator(".nines-pvg").wait_for(state="visible", timeout=5000)
            page.screenshot(path=str(SHOTS / "gate-02-asks.png"))
            for wrong in ["grafana", "fai th", "faithful"]:
                said = type_word(page, wrong)
                assert "Not yet" in said and "Nog even geduld" in said, said
            page.screenshot(path=str(SHOTS / "gate-03-wrong.png"))
            # the screen closes; the barrier is still there
            page.keyboard.press("Escape")
            page.locator(".nines-pvg").wait_for(state="detached", timeout=3000)
            page.wait_for_timeout(400)
            p.tap("up", 150)
            page.wait_for_timeout(500)
            assert page.locator(".nines-pvg").count() == 1, "the barrier did not ask again"
            said = type_word(page, WORD.lower())
            assert "barrier lifts" in said, said
            page.screenshot(path=str(SHOTS / "gate-04-right.png"))
            page.locator(".nines-pvg").wait_for(state="detached", timeout=4000)
            p.walk(village, ["up"])
            page.wait_for_function("() => JSON.parse(localStorage.getItem('nines.save')).game.player.map === 'observatory-hill'", timeout=8000)
            page.wait_for_timeout(600)
            page.screenshot(path=str(SHOTS / "gate-05-hill.png"))
            print("  the right word lifted the barrier: on Observatory Hill")
            # back down, reload: the barrier stays up on this device
            hill = Grid("observatory-hill")
            _, hx, hy = hill.objects["village-trail"]
            p = Player(page, "observatory-hill", (hx, hy), "up")
            p.go_to(hill, (9, 9))
            page.wait_for_function("() => JSON.parse(localStorage.getItem('nines.save')).game.player.map === 'junior-village'", timeout=8000)
            page.reload()
            page.wait_for_timeout(2500)
            pos = page.evaluate("() => JSON.parse(localStorage.getItem('nines.save')).game.player")
            p = Player(page, "junior-village", (pos["x"], pos["y"]), pos.get("facing", "down"))
            p.go_to(village, (11, 2))
            p.walk(village, ["up"])
            page.wait_for_function("() => JSON.parse(localStorage.getItem('nines.save')).game.player.map === 'observatory-hill'", timeout=8000)
            assert page.locator(".nines-pvg").count() == 0
            print("  after a reload the barrier stays up")
            ctx.close()
            # Dutch, a fresh device
            ctx = browser.new_context(viewport={"width": 960, "height": 640}, locale="nl-NL")
            ctx.add_init_script(PAST_INTRO)
            page = ctx.new_page()
            page.goto(origin + BASE)
            page.wait_for_timeout(2500)
            p = Player(page, "junior-village", (gx, gy), "up")
            p.walk(village, ["up"])
            p.tap("up", 150)
            page.locator(".nines-pvg").wait_for(state="visible", timeout=5000)
            said = type_word(page, "klara")
            assert said == "Nog even geduld.", said
            page.screenshot(path=str(SHOTS / "gate-06-nl-wrong.png"))
            assert save_map(page) in ("", "junior-village")
            ctx.close()
            assert not errors, errors
            # phones and a tablet: touch, no keyboard
            for dev in ["Pixel 7", "iPhone 13", "iPad (gen 7)"]:
                device = {k: v for k, v in pw.devices[dev].items() if k != "default_browser_type"}
                phone(browser, origin, village, (gx, gy), {**device, "locale": "en-US"})
            browser.close()
    finally:
        httpd.shutdown()
    assert not OUTSIDE, f"requests outside the origin: {OUTSIDE}"
    print("preview gate smoke passed")


if __name__ == "__main__":
    main()
