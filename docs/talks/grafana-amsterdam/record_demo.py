"""Records the talk's demo run (demo-script.md) as a video, for the venue fallback and the async demo:
the barrier's password, the trail, Observatory Hill and its plate, Stella and her info screen, and
the quest First light solved with gcx (the dashboard as code, the p99 panel's query drawn as a graph)
to Quest complete. It plays the password-protected preview
online (docs/how-to/preview.md), or any build with --url, in a 960 x 640 browser with Playwright.

It writes, to the directory given (keep it OUT of the repository: the recording is not public):
  demo.webm        Playwright's raw video
  demo.srt         the captions, timed to the run
  demo.mp4         H.264, 960 x 800: the captions burnt into a band under the game (no audio)
  shot-*.png       four screenshots: the barrier, the info screen, the p99 graph, Quest complete

The password comes from ~/.config/nines/preview.env (PREVIEW_PASSWORD_OBSERVATORY) and is never
printed; the recording masks the field while it is typed. ffmpeg comes from imageio-ffmpeg (a
static build with libx264 and libass). Under the memory cap from AGENTS.md:

  timeout -s KILL 900 systemd-run --user --scope -q -p MemoryMax=1500M -p MemorySwapMax=0 \\
    uv run -q --with-requirements tests/e2e/requirements.txt --with imageio-ffmpeg \\
    python -u docs/talks/grafana-amsterdam/record_demo.py <out-dir>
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

PREVIEW = "https://nines-observatory-preview.pages.dev/"
# the p99 latency panel's query (demo-script.md, Before the talk, 4)
P99 = "histogram_quantile(0.99, sum by (le, service) (rate(http_request_duration_seconds_bucket[5m])))"


def password() -> str:
    env = Path.home() / ".config" / "nines" / "preview.env"
    for line in env.read_text().splitlines():
        if line.startswith("PREVIEW_PASSWORD_OBSERVATORY="):
            return line.split("=", 1)[1].strip().strip("'\"")
    sys.exit(f"no PREVIEW_PASSWORD_OBSERVATORY in {env}")


class Captions:
    """Caption cues on the video's clock: the video starts when the page is created."""

    def __init__(self) -> None:
        self.t0 = time.monotonic()
        self.cues: list[tuple[float, str]] = []

    def say(self, text: str) -> None:
        self.cues.append((time.monotonic() - self.t0, text))
        print(f"  {time.monotonic() - self.t0:6.1f}s  {text}")

    def srt(self, end: float) -> str:
        def ts(s: float) -> str:
            ms = int(round(s * 1000))
            return f"{ms // 3600000:02}:{ms // 60000 % 60:02}:{ms // 1000 % 60:02},{ms % 1000:03}"

        out = []
        for i, (start, text) in enumerate(self.cues):
            stop = self.cues[i + 1][0] if i + 1 < len(self.cues) else end
            out.append(f"{i + 1}\n{ts(start)} --> {ts(max(start + 0.5, stop - 0.05))}\n{text}\n")
        return "\n".join(out)


def type_slowly(page: Page, line: str, delay: int = 65) -> None:
    page.locator(".nt-input").click()
    page.keyboard.type(line, delay=delay)
    page.wait_for_timeout(400)
    page.keyboard.press("Enter")


def wait_text(page: Page, text: str, timeout: int = 8000) -> None:
    page.wait_for_function("s => document.querySelector('.nt-screen .xterm-rows').innerText.includes(s)", arg=text, timeout=timeout)


def map_is(page: Page, name: str, timeout: int = 8000) -> None:
    page.wait_for_function(
        "m => JSON.parse(localStorage.getItem('nines.save') || '{}').game?.player?.map === m", arg=name, timeout=timeout
    )


def run(page: Page, cap: Captions, word: str, shots: Path) -> None:
    page.wait_for_timeout(2500)
    cap.say("World of Nines: a new game in the Observatory preview. Junior Village, the free first town.")
    page.wait_for_timeout(5500)

    # 1. the barrier on the trail north (the preview only; the released game has none)
    village = Grid("junior-village")
    _, gx, gy = village.objects["preview-gate"]
    p = Player(page, "junior-village", (gx, gy), "up")
    cap.say("The trail north ends at a barrier. In this preview it asks for a password; the released game has none.")
    page.wait_for_timeout(3000)
    p.walk(village, ["up"])
    p.tap("up", 150)
    page.locator(".nines-pvg").wait_for(state="visible", timeout=5000)
    # the word is masked in the recording (the field is plain text in the game)
    page.add_style_tag(content=".pvg-word { -webkit-text-security: disc; }")
    page.wait_for_timeout(2500)
    page.screenshot(path=str(shots / "shot-1-barrier.png"))
    box = page.locator(".nines-pvg .pvg-word")
    box.click()
    page.keyboard.type(word, delay=180)
    page.wait_for_timeout(600)
    cap.say("The password (masked in this recording) lifts the barrier.")
    box.press("Enter")
    page.wait_for_timeout(2500)
    page.locator(".nines-pvg").wait_for(state="detached", timeout=6000)

    # 2. up the trail to Observatory Hill
    cap.say("Up the trail to Observatory Hill.")
    p.walk(village, ["up"])
    map_is(page, "observatory-hill")
    page.wait_for_timeout(1200)
    hill = Grid("observatory-hill")
    _, hx, hy = hill.objects["village-trail"]
    p = Player(page, "observatory-hill", (hx, hy), "up")
    p.go_to(hill, (9, 7))
    p.face("up")
    cap.say("The plate is text in the game's own font, the same size as every other plate. No logo in the pixel world.")
    page.keyboard.press("Enter")
    page.wait_for_timeout(7000)
    read_dialogue(page)

    # 3. inside, and Stella's info screen
    p.go_to(hill, (10, 7))
    p.walk(hill, ["up"])
    map_is(page, "observatory")
    page.wait_for_timeout(800)
    cap.say("Inside: wall screens, the telescope, a desk for each quest.")
    page.wait_for_timeout(3500)
    hall = Grid("observatory")
    _, ex, ey = hall.objects["entrance"]
    p = Player(page, "observatory", (ex, ey), "up")
    _, sx, sy = hall.objects["npc-1"]
    p.go_to(hall, (sx + 1, sy))
    p.face("left")
    cap.say("Stella keeps the observatory. She gives the quests.")
    page.keyboard.press("Enter")
    for _ in range(14):
        page.wait_for_timeout(2200)
        if page.locator(".ni-info").count() > 0:
            break
        page.keyboard.press("Enter")
    info = page.locator(".ni-info")
    info.wait_for(state="visible", timeout=8000)
    cap.say("Her info screen: the game's name first, the unaltered Grafana® logo, what Grafana®, Loki® and Prometheus are.")
    page.wait_for_timeout(1500)
    page.screenshot(path=str(shots / "shot-2-info.png"))
    page.wait_for_timeout(6500)
    cap.say("A text card for the documentary (no footage), and the attribution, word for word.")
    page.evaluate(
        """async () => { const b = document.querySelector('.ni-body');
          for (let i = 0; i < 40; i++) { b.scrollTop += b.scrollHeight / 40; await new Promise(r => setTimeout(r, 60)); } }"""
    )
    page.wait_for_timeout(5500)
    page.keyboard.press("Escape")
    info.wait_for(state="detached", timeout=4000)
    page.wait_for_timeout(1000)
    # anything Stella still has to say after her screen
    read_dialogue(page)

    # 4. the quest First light at the dashboard desk
    p = Player(page, "observatory", (sx + 1, sy), "left")
    cap.say("Quest 1, First light: checkout is slow. Find the panel that shows it and name the service that started it.")
    open_terminal(page, p, hall, "desk-dashboard")
    page.wait_for_timeout(3500)
    cap.say("Not a fake web UI: gcx, Grafana Labs' own CLI (the successor of grafanactl). The output is simulated.")
    type_slowly(page, "gcx dashboards get checkout-overview -o wide")
    wait_text(page, "p99 latency by service")
    page.wait_for_timeout(1000)
    cap.say("The dashboard as code: four panels, each one a PromQL query.")
    page.wait_for_timeout(6500)
    cap.say("The p99 panel's query, drawn over the last 30 minutes.")
    type_slowly(page, f"gcx datasources prometheus query '{P99}' --since 30m -o graph", delay=28)
    wait_text(page, '{service="payments-db"}')
    page.wait_for_timeout(1500)
    page.screenshot(path=str(shots / "shot-3-latency-panel.png"))
    cap.say("checkout-api is loud, but look where the lines jump: payments-db first, checkout-api after it. It waits on the database.")
    page.wait_for_timeout(9000)
    cap.say("Write the culprit in incident.md.")
    type_slowly(page, "edit ~/incident.md")
    page.locator(".nt-editor").wait_for(state="visible", timeout=5000)
    page.wait_for_timeout(1500)
    area = page.locator(".nt-area")
    area.click()
    page.keyboard.press("Control+Home")
    page.keyboard.press("ArrowDown")
    page.keyboard.press("ArrowDown")
    page.keyboard.press("End")
    page.keyboard.type(" payments-db", delay=110)
    page.keyboard.press("ArrowDown")
    page.keyboard.press("End")
    page.keyboard.type(" p99 panel, payments-db rose first, checkout-api after it", delay=55)
    page.wait_for_timeout(1500)
    cap.say("Save. The check reads the answer, not the exact words: \"payments db\" or \"the payments database\" pass too.")
    page.keyboard.press("Control+S")
    dialog = page.locator(".nt-dialog")
    dialog.wait_for(state="visible", timeout=8000)
    assert "Quest complete" in dialog.inner_text(), dialog.inner_text()
    page.wait_for_timeout(1500)
    page.screenshot(path=str(shots / "shot-4-quest-complete.png"))
    page.wait_for_timeout(6000)
    page.keyboard.press("Enter")
    page.locator(".nt-overlay").wait_for(state="detached", timeout=5000)
    cap.say("Stella's closing line. Three more quests and the incident call wait at the other desks.")
    for _ in range(6):
        page.wait_for_timeout(2600)
        if page.locator(".nt-overlay").count() > 0:
            break
        page.keyboard.press("Enter")
    if page.locator(".nt-overlay").count() > 0:  # Enter on the desk again opened its terminal: leave it
        page.locator(".nt-input").click()
        page.keyboard.type("exit")
        page.keyboard.press("Enter")
    page.wait_for_timeout(2500)
    cap.say("World of Nines · worldofnines.com · a quest is a folder of YAML: write one.")
    page.wait_for_timeout(5000)


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("out", type=Path)
    ap.add_argument("--url", default=PREVIEW)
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
            (out / "demo.srt").write_text(cap.srt(end))
            if video:
                Path(video).replace(out / "demo.webm")
    print(f"  requests outside the origin: {outside or 'none'}; page errors: {errors or 'none'}")
    encode(out)


def encode(out: Path) -> None:
    import imageio_ffmpeg

    ffmpeg = imageio_ffmpeg.get_ffmpeg_exe()
    style = "FontName=DejaVu Sans,FontSize=11,PrimaryColour=&H00D8F0F8,BorderStyle=1,Outline=0,Shadow=0,Alignment=2,MarginV=16,MarginL=16,MarginR=16"
    vf = (
        "pad=960:800:0:0:color=0x0b0b12,"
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
