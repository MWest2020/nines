"""Records the Better Stack demo run (demo-script.md) as a captioned video, for the call's fallback and to
send afterwards: the barrier's password, the trail to Observatory Hill and east to Tower Ridge, the tower,
Uma and her info screen, the quest Red light solved with the betterstack command, the log desk's
`betterstack tail -f` and a `betterstack console` SQL query, and The honest page from the page to the
resolved status report. It plays the password-protected CLI preview (docs/how-to/preview.md), or any
build with --url, in a 960 x 640 browser with Playwright. Made from ../grafana-amsterdam/record_demo.py.

It writes, to the directory given (keep it OUT of the repository: the recording is not public):
  demo.webm        Playwright's raw video
  demo.srt         the captions, timed to the run
  demo.mp4         H.264, 960 x 800, played 1.12 times as fast (--speed): the captions burnt into a band
                   under the game (no audio)
  shot-*.png       screenshots: the ridge, Uma's info screen, each command's output, Quest complete

The password comes from ~/.config/nines/preview.env (PREVIEW_PASSWORD_STATUSTOWER) and is never
printed; the recording masks the field while it is typed. ffmpeg comes from imageio-ffmpeg (a
static build with libx264 and libass). Under the memory cap from AGENTS.md:

  timeout -s KILL 900 systemd-run --user --scope -q -p MemoryMax=1500M -p MemorySwapMax=0 \\
    uv run -q --with-requirements tests/e2e/requirements.txt --with imageio-ffmpeg \\
    python -u docs/talks/statustower/record_demo.py <out-dir>
"""

from __future__ import annotations

import argparse
import os
import subprocess
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / "tests" / "e2e"))

from playwright.sync_api import Page, sync_playwright  # noqa: E402

from smoke import Grid, Player, open_terminal  # noqa: E402
from medior_smoke import read_dialogue  # noqa: E402

PREVIEW = "https://cli.nines-statustower-preview.pages.dev/"


def password() -> str:
    env = Path.home() / ".config" / "nines" / "preview.env"
    for line in env.read_text().splitlines():
        if line.startswith("PREVIEW_PASSWORD_STATUSTOWER="):
            return line.split("=", 1)[1].strip().strip("'\"")
    sys.exit(f"no PREVIEW_PASSWORD_STATUSTOWER in {env}")


class Captions:
    """Caption cues on the video's clock: the video starts when the page is created."""

    def __init__(self) -> None:
        self.t0 = time.monotonic()
        self.cues: list[tuple[float, str]] = []

    def say(self, text: str) -> None:
        self.cues.append((time.monotonic() - self.t0, text))
        print(f"  {time.monotonic() - self.t0:6.1f}s  {text}")

    def srt(self, end: float, speed: float = 1.0) -> str:
        def ts(s: float) -> str:
            ms = int(round(s / speed * 1000))
            return f"{ms // 3600000:02}:{ms // 60000 % 60:02}:{ms // 1000 % 60:02},{ms % 1000:03}"

        out = []
        for i, (start, text) in enumerate(self.cues):
            stop = self.cues[i + 1][0] if i + 1 < len(self.cues) else end
            out.append(f"{i + 1}\n{ts(start)} --> {ts(max(start + 0.5, stop - 0.05))}\n{text}\n")
        return "\n".join(out)


def type_line(page: Page, line: str, delay: int = 30) -> None:
    page.locator(".nt-input").click()
    page.keyboard.type(line, delay=delay)
    page.wait_for_timeout(300)
    page.keyboard.press("Enter")


def wait_text(page: Page, text: str, timeout: int = 10000) -> None:
    page.wait_for_function("s => document.querySelector('.nt-screen .xterm-rows').innerText.includes(s)", arg=text, timeout=timeout)


def input_ready(page: Page) -> None:
    page.wait_for_function("() => !document.querySelector('.nt-input').disabled", timeout=15000)


def map_is(page: Page, name: str, timeout: int = 8000) -> None:
    page.wait_for_function(
        "m => JSON.parse(localStorage.getItem('nines.save') || '{}').game?.player?.map === m", arg=name, timeout=timeout
    )


def quest_complete(page: Page, shots: Path, shot: str) -> None:
    dialog = page.locator(".nt-dialog")
    dialog.wait_for(state="visible", timeout=8000)
    assert "Quest complete" in dialog.inner_text(), dialog.inner_text()
    page.wait_for_timeout(1000)
    page.screenshot(path=str(shots / shot))
    page.wait_for_timeout(2000)
    page.keyboard.press("Enter")
    page.locator(".nt-overlay").wait_for(state="detached", timeout=5000)
    # Uma's done lines in the dialogue box; the Enter after them opens the desk again: leave it with exit
    for _ in range(10):
        page.wait_for_timeout(650)
        if page.locator(".nt-overlay").count() > 0:
            break
        page.keyboard.press("Enter")
    if page.locator(".nt-overlay").count() > 0:
        page.locator(".nt-input").click()
        page.keyboard.type("exit")
        page.keyboard.press("Enter")
        page.locator(".nt-overlay").wait_for(state="detached", timeout=5000)
    page.wait_for_timeout(600)


def leave_terminal(page: Page) -> None:
    type_line(page, "exit", delay=20)
    page.locator(".nt-overlay").wait_for(state="detached", timeout=5000)
    page.wait_for_timeout(500)


def run(page: Page, cap: Captions, word: str, shots: Path) -> None:
    page.wait_for_timeout(2000)
    cap.say("World of Nines: a pixel-art RPG for people who work in terminals. A preview, in Junior Village, the free first town.")
    page.wait_for_timeout(3000)

    # 1. the barrier on the trail north (the preview only; the released game has none)
    village = Grid("junior-village")
    _, gx, gy = village.objects["preview-gate"]
    p = Player(page, "junior-village", (gx, gy), "up")
    cap.say("The trail north ends at a barrier. In this preview it asks for a password; the released game has none.")
    p.walk(village, ["up"])
    p.tap("up", 150)
    page.locator(".nines-pvg").wait_for(state="visible", timeout=5000)
    # the word is masked in the recording (the field is plain text in the game)
    page.add_style_tag(content=".pvg-word { -webkit-text-security: disc; }")
    page.wait_for_timeout(1500)
    box = page.locator(".nines-pvg .pvg-word")
    box.click()
    page.keyboard.type(word, delay=150)
    page.wait_for_timeout(400)
    box.press("Enter")
    page.locator(".nines-pvg").wait_for(state="detached", timeout=6000)

    # 2. up the trail to Observatory Hill, then east to Tower Ridge
    cap.say("Up the trail to Observatory Hill, then east to Tower Ridge.")
    p.walk(village, ["up"])
    map_is(page, "observatory-hill")
    page.wait_for_timeout(800)
    hill = Grid("observatory-hill")
    _, hx, hy = hill.objects["village-trail"]
    p = Player(page, "observatory-hill", (hx, hy), "up")
    p.go_to(hill, (hill.w - 2, 8))
    p.walk(hill, ["right"])
    map_is(page, "tower-ridge")
    page.wait_for_timeout(800)
    ridge = Grid("tower-ridge")
    _, rx, ry = ridge.objects["hill-trail"]
    p = Player(page, "tower-ridge", (rx, ry), "right")
    _, dx, dy = ridge.objects["tower-door"]
    p.go_to(ridge, (dx - 1, dy + 1))
    p.face("up")
    cap.say("The Status Tower. Its plate is plain text in the game's own font: no logo, no link.")
    page.wait_for_timeout(1200)
    page.screenshot(path=str(shots / "shot-1-ridge.png"))
    page.wait_for_timeout(1800)
    p.go_to(ridge, (dx, dy + 1))
    p.walk(ridge, ["up"])
    map_is(page, "status-tower")
    page.wait_for_timeout(800)

    # 3. inside: Uma and her info screen
    hall = Grid("status-tower")
    _, ex, ey = hall.objects["entrance"]
    p = Player(page, "status-tower", (ex, ey), "up")
    _, ux, uy = hall.objects["npc-1"]
    cap.say("Inside: the uptime board and three desks. Uma keeps the tower and gives the quests.")
    p.go_to(hall, (ux - 1, uy))
    p.face("right")
    page.keyboard.press("Enter")
    for _ in range(14):
        page.wait_for_timeout(1100)
        if page.locator(".ni-info").count() > 0:
            break
        page.keyboard.press("Enter")
    info = page.locator(".ni-info")
    info.wait_for(state="visible", timeout=8000)
    cap.say("Her info screen: what uptime monitoring, log search, on-call and status pages are. Text only, and the attribution.")
    page.wait_for_timeout(1200)
    page.screenshot(path=str(shots / "shot-2-info.png"))
    page.wait_for_timeout(1200)
    page.evaluate(
        """async () => { const b = document.querySelector('.ni-body');
          for (let i = 0; i < 30; i++) { b.scrollTop += b.scrollHeight / 30; await new Promise(r => setTimeout(r, 60)); } }"""
    )
    page.wait_for_timeout(1200)
    page.keyboard.press("Escape")
    info.wait_for(state="detached", timeout=4000)
    page.wait_for_timeout(600)
    read_dialogue(page)  # Uma's offer: Red light

    # 4. Red light, with the betterstack command
    p = Player(page, "status-tower", (ux - 1, uy), "right")
    cap.say("Quest 1, Red light: support says the shop is slow. Which monitor is failing?")
    open_terminal(page, p, hall, "desk-monitors")
    page.wait_for_timeout(2000)
    type_line(page, "betterstack monitor list")
    wait_text(page, "checkout")
    cap.say("betterstack monitor list: checkout is down. Search is slow but passing: the decoy. The blog is paused.")
    page.wait_for_timeout(1000)
    page.screenshot(path=str(shots / "shot-3-monitor-list.png"))
    page.wait_for_timeout(3000)
    type_line(page, "betterstack monitor get checkout")
    wait_text(page, "502 Bad Gateway")
    cap.say("betterstack monitor get checkout: every region fails with 502 Bad Gateway.")
    page.wait_for_timeout(1000)
    page.screenshot(path=str(shots / "shot-4-monitor-get.png"))
    page.wait_for_timeout(2500)
    cap.say("Name it in incident.md and save. The check reads the answer, not the spelling.")
    type_line(page, "edit ~/incident.md")
    page.locator(".nt-editor").wait_for(state="visible", timeout=5000)
    page.wait_for_timeout(800)
    page.locator(".nt-area").click()
    page.keyboard.press("Control+Home")
    for _ in range(2):
        page.keyboard.press("ArrowDown")
    page.keyboard.press("End")
    page.keyboard.type(" checkout", delay=90)
    page.keyboard.press("ArrowDown")
    page.keyboard.press("End")
    page.keyboard.type(" 502 Bad Gateway", delay=50)
    page.wait_for_timeout(700)
    page.keyboard.press("Control+S")
    cap.say("Quest complete.")
    quest_complete(page, shots, "shot-5-red-light-complete.png")

    # 5. the log desk: tail -f and SQL over the logs
    p = Player(page, "status-tower", p.pos, p.facing)
    cap.say("The log desk: betterstack tail -f follows a source, live.")
    open_terminal(page, p, hall, "desk-logs")
    page.wait_for_timeout(1200)
    type_line(page, "betterstack tail nginx -f")
    wait_text(page, "-- followed nginx", timeout=20000)
    input_ready(page)
    page.wait_for_timeout(800)
    page.screenshot(path=str(shots / "shot-6-tail.png"))
    page.wait_for_timeout(1500)
    cap.say("A flood of 502s from nginx. betterstack console asks the shop's logs in SQL for the one fatal line.")
    type_line(page, "betterstack console shop -q \"SELECT dt, level, message FROM logs WHERE level = 'fatal'\"", delay=22)
    wait_text(page, "127.0.0.1:5433")
    input_ready(page)
    page.wait_for_timeout(800)
    page.screenshot(path=str(shots / "shot-7-console.png"))
    cap.say("The cause: the app dials the database on port 5433. (This quest goes on: fix the setting, restart.)")
    page.wait_for_timeout(4000)
    leave_terminal(page)

    # 6. The honest page: acknowledge, tell customers, fix, resolve
    cap.say("Quest 3, The honest page: the pager rings. Acknowledge before it escalates.")
    open_terminal(page, p, hall, "desk-oncall")
    page.wait_for_timeout(1200)
    type_line(page, "betterstack incident acknowledge 4211")
    wait_text(page, "acknowledged by you")
    page.wait_for_timeout(1500)
    cap.say("Tell customers while it is broken: a status report.")
    type_line(page, 'betterstack status-report create --status investigating --message "Checkout fails; we are on it."', delay=22)
    wait_text(page, "Investigating")
    page.wait_for_timeout(1500)
    cap.say("Fix the cause, then resolve the incident and the page. Resolving while checkout still fails is refused.")
    type_line(page, "systemctl restart shop")
    page.wait_for_timeout(1200)
    type_line(page, "betterstack incident resolve 4211")
    wait_text(page, "resolved by you")
    page.wait_for_timeout(1000)
    page.screenshot(path=str(shots / "shot-8-incident.png"))
    type_line(page, 'betterstack status-report create --status resolved --message "Checkout works again."', delay=22)
    cap.say("Quest complete. All of it simulated: no account, no server, nothing leaves the device.")
    quest_complete(page, shots, "shot-9-honest-page-complete.png")
    cap.say("World of Nines · worldofnines.com")
    page.wait_for_timeout(3000)


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("out", type=Path)
    ap.add_argument("--url", default=PREVIEW)
    ap.add_argument("--speed", type=float, default=1.12, help="play the video this much faster (the walking and typing)")
    args = ap.parse_args()
    out: Path = args.out.resolve()
    if out == ROOT or ROOT in out.parents:
        sys.exit("keep the recording out of the repository")
    out.mkdir(parents=True, exist_ok=True)
    word = password()
    outside: list[str] = []
    with sync_playwright() as pw:
        chrome = os.environ.get("CHROME")  # a browser build other than the pinned Playwright's
        browser = pw.chromium.launch(**({"executable_path": chrome} if chrome else {}))
        ctx = browser.new_context(
            viewport={"width": 960, "height": 640}, locale="en-US",
            record_video_dir=str(out / "raw"), record_video_size={"width": 960, "height": 640},
        )
        origin = args.url.split("/", 3)[:3]
        ctx.on("request", lambda r: outside.append(r.url) if not r.url.startswith("/".join(origin)) and not r.url.startswith(("data:", "blob:")) else None)
        page = ctx.new_page()
        cap = Captions()
        errors: list[str] = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.goto(args.url)
        try:
            run(page, cap, word, out)
        except Exception:
            page.screenshot(path=str(out / "debug-failure.png"))
            raise
        finally:
            end = time.monotonic() - cap.t0
            video = page.video.path() if page.video else None
            ctx.close()
            browser.close()
            (out / "demo.srt").write_text(cap.srt(end, args.speed))
            if video:
                Path(video).replace(out / "demo.webm")
    print(f"  requests outside the origin: {outside or 'none'}; page errors: {errors or 'none'}")
    encode(out, args.speed)


def encode(out: Path, speed: float = 1.0) -> None:
    import imageio_ffmpeg

    ffmpeg = imageio_ffmpeg.get_ffmpeg_exe()
    style = "FontName=DejaVu Sans,FontSize=11,PrimaryColour=&H00D8F0F8,BorderStyle=1,Outline=0,Shadow=0,Alignment=2,MarginV=16,MarginL=16,MarginR=16"
    vf = (
        f"setpts=PTS/{speed},pad=960:800:0:0:color=0x0b0b12,"
        f"subtitles=demo.srt:force_style='{style}':original_size=960x800"
    )
    subprocess.run(
        [ffmpeg, "-hide_banner", "-loglevel", "error", "-y", "-i", "demo.webm", "-vf", vf,
         "-c:v", "libx264", "-preset", "slow", "-crf", "18", "-pix_fmt", "yuv420p", "-r", "25",
         "-movflags", "+faststart", "-an", "demo.mp4"],
        cwd=out, check=True,
    )
    print(f"  wrote {out / 'demo.mp4'}")


if __name__ == "__main__":
    os.environ.setdefault("PYTHONUNBUFFERED", "1")
    main()
