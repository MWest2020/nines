"""A short screen recording of a mentor hint (docs/plans/claude-hints.md, section 8), for a possible demo
to Anthropic. Never published, never committed: the video goes where you say, outside the repository.

It plays the online preview (https://nines-hints-preview.pages.dev/, the only origin the Worker answers):
a new game on a device that has opened the barrier already, into the server room, rack app-01
(service-down), a few wrong moves, the hint card, "Ask the AI", the one-time notice, "Yes", and the
mentor's hint in the side panel. A 1280 x 720 video of about 40 seconds and two screenshots.

By hand, under the memory cap from AGENTS.md (one browser at a time):

  timeout -s KILL 600 systemd-run --user --scope -q -p MemoryMax=1500M -p MemorySwapMax=0 \\
    uv run -q --with-requirements tests/e2e/requirements.txt python -u tools/hints/record.py OUT_DIR

It spends one mentor hint (about $0.0002) and counts against the Worker's per-player cap.
"""

from __future__ import annotations

import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "tests" / "e2e"))

from playwright.sync_api import sync_playwright  # noqa: E402

from smoke import Grid, Player, open_terminal, through_door  # noqa: E402

URL = "https://nines-hints-preview.pages.dev/"
OUT = Path(sys.argv[1]) if len(sys.argv) > 1 else None


def slow_type(page, line: str) -> None:
    box = page.locator(".nt-input")
    box.click()
    page.keyboard.type(line, delay=70)
    page.wait_for_timeout(250)
    page.keyboard.press("Enter")
    page.wait_for_timeout(900)


def main() -> None:
    if OUT is None:
        raise SystemExit("usage: record.py OUT_DIR (outside the repository)")
    OUT.mkdir(parents=True, exist_ok=True)
    village = Grid("junior-village")
    room = Grid("server-room")
    with sync_playwright() as pw:
        exe = os.environ.get("CHROME")
        browser = pw.chromium.launch(**({"executable_path": exe} if exe else {}), args=["--disable-gpu"])
        ctx = browser.new_context(viewport={"width": 1280, "height": 720}, locale="en-US", record_video_dir=str(OUT), record_video_size={"width": 1280, "height": 720})
        # the barrier opened on this device before (src/game/previewgate.ts), so the word is not needed
        ctx.add_init_script("try { localStorage.setItem('nines.preview.gate', '1') } catch (e) {}")
        page = ctx.new_page()
        page.goto(URL)
        page.locator("canvas").wait_for(state="visible", timeout=20000)
        page.wait_for_timeout(2500)

        _, sx, sy = village.objects["player-start"]
        p = Player(page, "junior-village", (sx, sy), "down")
        _, ex, ey = room.objects["entrance"]
        through_door(page, p, village, "server-room-door", "server-room", (ex, ey), "up")
        page.wait_for_timeout(800)
        open_terminal(page, p, room, "rack-app-01")
        page.wait_for_timeout(1000)

        # a stuck player: restarts, a look around, no logs read yet (hint.status unlocks)
        for line in ["systemctl restart nginx", "cat ~/handover.txt", "systemctl restart nginx"]:
            slow_type(page, line)
        card = page.locator(".nt-hints .nh-card").first
        card.wait_for(state="visible", timeout=8000)
        page.wait_for_timeout(1200)
        page.screenshot(path=str(OUT / "1-hint-card.png"))
        card.locator(".nh-ask").click()

        notice = page.locator(".nines-mh")
        notice.wait_for(state="visible", timeout=5000)
        page.wait_for_timeout(3500)
        page.locator(".nines-mh .mh-primary").click()

        page.wait_for_function("() => { const h = [...document.querySelectorAll('.nt-hints .nt-hint')].pop(); return h && h.textContent !== '…' && !h.classList.contains('nh-pending'); }", timeout=15000)
        hint = page.locator(".nt-hints .nt-hint").last.inner_text()
        page.wait_for_timeout(4000)
        page.screenshot(path=str(OUT / "2-mentor-hint.png"))
        page.wait_for_timeout(2000)
        video = page.video
        ctx.close()
        browser.close()
        path = Path(video.path()) if video else None
        if path and path.exists():
            path.rename(OUT / "mentor-hint.webm")
        print(f"hint: {hint}")
        print(f"video: {OUT / 'mentor-hint.webm'}")


if __name__ == "__main__":
    main()
