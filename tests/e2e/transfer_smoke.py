"""Browser smoke test for "Transfer progress" (src/game/ui/TransferOverlay.ts), on the built site
(dist/, served under /nines/ like GitHub Pages). CI runs it after the Medior smoke test (same
requirements.txt). By hand, after `npm run build`, under the memory cap from AGENTS.md:

  timeout -s KILL 900 systemd-run --user --scope -q -p MemoryMax=1500M -p MemorySwapMax=0 \\
    uv run -q --with-requirements tests/e2e/requirements.txt python -u tests/e2e/transfer_smoke.py [screenshot-dir]

One browser, started with Chromium's fake camera, and fresh contexts for the devices:

  1. device A has a played save (not an early player, several QR codes' worth of progress);
     Export progress downloads a .nines file;
  2. device B, fresh, imports the file: the confirmation shows the incoming progress and no warning,
     Import and Restart reload the game with A's save, the early-player marker still false;
  3. a .nines file with one character changed is refused, and B's save stays as it was;
  4. A shows its QR codes; their pixels, in reverse order, become the fake camera's frames; device
     C, which has progress of its own, scans them (the parts arrive in any order), is warned,
     imports, and keeps its old save as nines.save.before-import.1; the camera is off afterwards;
  5. the same codes as pictures (screenshots of A's canvas) through "QR from a picture", the route
     the Android app uses instead of the camera;
  6. Copy code on A, Paste code on B: the confirmation, then Cancel changes nothing.

It fails on any request that leaves the origin and on any page error.
"""

from __future__ import annotations

import json
import os
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from playwright.sync_api import Page, sync_playwright  # noqa: E402

from smoke import BASE, GROUPS, SAVES_ROW, serve, PAST_INTRO, menu_keys, menu_row_xy  # noqa: E402

SHOTS = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).resolve().parents[2] / "test-results"
CHROME = os.environ.get("CHROME")
W, H = 640, 480  # the fake camera's frame


def played_save() -> str:
    """A format-5 save (migrated forward on load if the game is newer): not an early player, and
    enough claimed events that its code needs more than one QR code."""
    game = {
        "locale": "en", "money": 420, "xp": {"linux": 30, "cicd": 25},
        "quests": {"disk-full": "done", "service-down": "done", "broken-pipeline": "active"},
        "items": ["raspberry-pi"], "flags": {}, "tech_debt": 0, "seed": 2840192763, "ticks": 6,
        "claimed": [f"disk-full/event-{i:03d}-{(i * 7919) % 104729:05d}" for i in range(120)],
        "tokens": 2, "hints": {"service-down": ["hint.status"]}, "path": None,
        "karma": -10, "strikes": 1, "caught": 1, "probation": False, "contractor": False,
        "earlyPlayer": False,
        "player": {"map": "junior-village", "x": 7, "y": 6, "facing": "down"},
    }
    return json.dumps({"format": "nines-save", "version": 5, "game": game})


def other_save() -> str:
    game = json.loads(played_save())["game"]
    game.update({"money": 5, "quests": {"disk-full": "done"}, "claimed": [], "earlyPlayer": True})
    return json.dumps({"format": "nines-save", "version": 5, "game": game})


def stored(page: Page) -> dict:
    return json.loads(page.evaluate("() => localStorage.getItem('nines.save')"))


def shot(page: Page, name: str) -> None:
    SHOTS.mkdir(parents=True, exist_ok=True)
    page.screenshot(path=str(SHOTS / name))


def open_transfer(page: Page) -> None:
    """The HUD's menu icon, then Transfer progress for the game being played: its row in the flat menu, or, in the
    grouped menu with the saved games (smoke.py MENU), Saved games and the Transfer of the slot playing now
    (src/game/ui/SavesOverlay.ts: that one is the ordinary Transfer progress)."""
    box = page.locator("canvas").bounding_box()
    scale = box["width"] / 240
    page.mouse.click(box["x"] + (240 - 2 * 14 - 2 + 7) * scale, box["y"] + 6 * scale)
    page.wait_for_timeout(400)
    if GROUPS and SAVES_ROW == 1:
        # by the keys: the first page is a row shorter once this game passed the supporter gate, which
        # moves every row (smoke.py menu_box); Saved games is the fifth row either way
        for key in menu_keys("saves"):
            page.keyboard.press(key)
            page.wait_for_timeout(120)
        page.keyboard.press("Enter")
        page.locator(".nsv-slot.nsv-playing .nsv-transfer").click(timeout=5000)
    else:
        tx, ty = menu_row_xy("transfer")
        page.mouse.click(box["x"] + tx * scale, box["y"] + ty * scale)
    page.wait_for_selector(".nx-transfer .nx-view-home:not([hidden])", timeout=5000)


def boot(ctx, origin: str, save: str | None) -> Page:
    """A device: the game, with `save` stored before it starts (once per tab: a reload after an
    import must find the import, and a reload would otherwise let the running game save over it)."""
    if save is not None:
        # init scripts take no argument: the save goes in as a JSON string literal
        ctx.add_init_script(
            f"try {{ if (!sessionStorage.getItem('seeded')) {{ localStorage.setItem('nines.save', {json.dumps(save)}); sessionStorage.setItem('seeded', '1'); }} }} catch (e) {{}}"
        )
    page = ctx.new_page()
    page.goto(origin + BASE + "index.html")
    page.wait_for_selector("canvas")
    page.wait_for_timeout(2500)  # boot: textures, maps, the world
    return page


def confirm_and_restart(page: Page, warn: bool) -> None:
    page.wait_for_selector(".nx-confirm:visible", timeout=15000)
    view = page.locator(".nx-view[data-view=confirm]")
    assert view.locator(".nx-incoming").inner_text().startswith("Quests done: 2, money: €420, XP: 55"), view.inner_text()
    assert (view.locator(".nx-warn").count() > 0) == warn, view.inner_text()
    page.click(".nx-confirm")
    try:
        page.wait_for_selector(".nx-reload:visible", timeout=5000)
    except Exception:
        raise AssertionError(f"no restart after Import: {page.locator('.nx-transfer').inner_text()!r}") from None
    with page.expect_navigation():
        page.click(".nx-reload")
    page.wait_for_selector("canvas")
    page.wait_for_timeout(1500)


def same_progress(a: dict, b: dict) -> None:
    for key in ("money", "xp", "quests", "items", "claimed", "tokens", "hints", "karma", "strikes", "caught", "seed", "earlyPlayer"):
        assert a["game"][key] == b["game"][key], (key, a["game"][key], b["game"][key])


QR_PIXELS_JS = """() => {
  const c = document.querySelector('.nx-qr');
  const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
  let bin = '';
  for (let i = 0; i < c.width * c.height; i++) bin += String.fromCharCode(Math.round(0.299 * d[4 * i] + 0.587 * d[4 * i + 1] + 0.114 * d[4 * i + 2]));
  return { w: c.width, h: c.height, y: btoa(bin), part: Number(c.dataset.part), parts: Number(c.dataset.parts) };
}"""


def y4m_frame(shot_: dict) -> bytes:
    """One QR code's grey pixels in the middle of a white frame (4:2:0, neutral colour)."""
    import base64

    w, h, y = shot_["w"], shot_["h"], base64.b64decode(shot_["y"])
    assert w <= W and h <= H, (w, h)
    frame = bytearray(b"\xff" * (W * H))
    ox, oy = (W - w) // 2, (H - h) // 2
    for r in range(h):
        frame[(oy + r) * W + ox:(oy + r) * W + ox + w] = y[r * w:(r + 1) * w]
    uv = b"\x80" * (W * H // 4)
    return b"FRAME\n" + bytes(frame) + uv + uv


def write_y4m(path: Path, frames: list[bytes], repeat: int = 4) -> None:
    tmp = path.with_suffix(".tmp")
    with open(tmp, "wb") as fh:
        fh.write(f"YUV4MPEG2 W{W} H{H} F5:1 Ip A1:1 C420jpeg\n".encode())
        for f in frames:
            for _ in range(repeat):
                fh.write(f)
    os.replace(tmp, path)


def main() -> None:
    httpd, origin = serve()
    outside: list[str] = []
    errors: list[str] = []
    tmp = Path(tempfile.mkdtemp(prefix="nines-transfer-"))
    cam = tmp / "camera.y4m"
    write_y4m(cam, [y4m_frame({"w": 1, "h": 1, "y": "/w=="})])  # a white frame until the codes exist

    def watch(ctx) -> None:
        def on_request(req) -> None:
            u = req.url
            if not (u.startswith(origin + "/") or u.startswith("data:") or u.startswith("blob:")):
                outside.append(u)

        ctx.on("request", on_request)
        ctx.on("page", lambda pg: pg.on("pageerror", lambda e: errors.append(str(e))))

    args = ["--disable-gpu", "--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", f"--use-file-for-fake-video-capture={cam}"]
    try:
        with sync_playwright() as pw:
            browser = pw.chromium.launch(executable_path=CHROME, args=args) if CHROME else pw.chromium.launch(args=args)
            def new():
                ctx = browser.new_context(viewport={"width": 1000, "height": 800}, locale="en-US", accept_downloads=True)
                ctx.add_init_script(PAST_INTRO)
                return ctx

            # 1. device A exports a file
            ca = new()
            watch(ca)
            a = boot(ca, origin, played_save())
            sent = stored(a)
            assert sent["game"]["earlyPlayer"] is False
            open_transfer(a)
            shot(a, "transfer-1-home.png")
            with a.expect_download() as dl:
                a.click(".nx-export")
            file = tmp / dl.value.suggested_filename
            dl.value.save_as(file)
            assert file.name.startswith("nines-") and file.suffix == ".nines", file.name
            text = file.read_text()
            assert text.startswith("NINES:") and len(text) < 8000, text[:80]
            print(f"  A: exported {file.name} ({len(text)} characters)")

            # 2. device B, fresh, imports it
            cb = new()
            watch(cb)
            b = boot(cb, origin, None)
            open_transfer(b)
            b.set_input_files(".nx-file", str(file))
            shot(b, "transfer-2-confirm.png")
            confirm_and_restart(b, warn=False)
            got = stored(b)
            same_progress(got, sent)
            assert got["game"]["earlyPlayer"] is False, "an import never mints the early-player marker"
            print("  B: imported the file; same progress, still not an early player")

            # 3. a tampered file is refused and changes nothing
            body = text.strip()
            i = len(body) // 2
            bad = tmp / "tampered.nines"
            bad.write_text(body[:i] + ("A" if body[i] != "A" else "B") + body[i + 1:] + "\n")
            before = b.evaluate("() => localStorage.getItem('nines.save')")
            open_transfer(b)
            b.set_input_files(".nx-file", str(bad))
            b.wait_for_selector(".nx-view-home .nx-msg.bad", timeout=5000)
            msg = b.inner_text(".nx-view-home .nx-msg")
            assert "damaged" in msg, msg
            assert b.evaluate("() => localStorage.getItem('nines.save')") == before
            b.keyboard.press("Escape")
            b.wait_for_selector(".nx-transfer", state="detached", timeout=5000)
            print(f"  B: tampered file refused ({msg!r}), save unchanged")

            # 4. QR codes on A, the fake camera on C
            a.click(".nx-show")
            a.wait_for_selector(".nx-qr", timeout=5000)
            a.click(".nx-pause")
            n = a.evaluate(QR_PIXELS_JS)["parts"]
            assert n >= 2, f"the test save should need several QR codes, got {n}"
            shots: dict[int, dict] = {}
            pngs: list[Path] = []
            for _ in range(n):
                s = a.evaluate(QR_PIXELS_JS)
                shots[s["part"]] = s
                png = tmp / f"part-{s['part']}.png"
                a.locator(".nx-qr").screenshot(path=str(png))
                pngs.append(png)
                a.click(".nx-next")
            assert sorted(shots) == list(range(1, n + 1)), sorted(shots)
            shot(a, "transfer-3-qr.png")
            write_y4m(cam, [y4m_frame(shots[k]) for k in sorted(shots, reverse=True)])
            cc = new()
            watch(cc)
            c = boot(cc, origin, other_save())
            open_transfer(c)
            c.click(".nx-scan")
            c.wait_for_selector(".nx-confirm:visible", timeout=30000)
            shot(c, "transfer-4-scanned.png")
            live = c.evaluate("() => { const v = document.querySelector('.nx-video'); return !!(v.srcObject && v.srcObject.getTracks().some(t => t.readyState === 'live')); }")
            assert not live, "the camera stops once the codes are read"
            confirm_and_restart(c, warn=True)
            got = stored(c)
            same_progress(got, sent)
            backup = json.loads(c.evaluate("() => localStorage.getItem('nines.save.before-import.1')"))
            assert backup["game"]["money"] == 5 and backup["game"]["earlyPlayer"] is True, backup
            print(f"  C: scanned {n} QR codes from the fake camera in reverse order; imported, old save kept as a backup")

            # 5. the same codes as pictures (the Android app's route)
            cd = new()
            watch(cd)
            d = boot(cd, origin, None)
            open_transfer(d)
            d.set_input_files(".nx-image", [str(p) for p in reversed(pngs)])
            confirm_and_restart(d, warn=False)
            same_progress(stored(d), sent)
            print(f"  D: read {n} QR pictures; imported")

            # 6. Copy code on A, Paste code on B, then Cancel
            a.click(".nx-qr ~ .nx-back")
            a.click(".nx-copy")
            # the code is made asynchronously (compression): wait until the box holds it
            a.wait_for_function("() => document.querySelector('.nx-code')?.value.length > 0", timeout=5000)
            code = a.input_value(".nx-code")
            # the same format as the file (not byte-equal: A's game may have moved on meanwhile)
            assert code.startswith("NINES:") and "\n" not in code, code[:40]
            before = b.evaluate("() => localStorage.getItem('nines.save')")
            open_transfer(b)
            b.click(".nx-paste")
            b.fill(".nx-input:not(.nx-code)", code)
            b.click(".nx-use")
            b.wait_for_selector(".nx-confirm:visible", timeout=5000)
            assert b.locator(".nx-warn").count() == 1, "B has progress now: the warning shows"
            assert b.locator(".nx-incoming").inner_text().startswith("Quests done: 2, money: €420"), b.locator(".nx-incoming").inner_text()
            b.click(".nx-cancel")
            b.wait_for_selector(".nx-view-home:not([hidden])", timeout=5000)
            assert b.evaluate("() => localStorage.getItem('nines.save')") == before
            print("  B: pasted code, confirmation shown, cancelled: nothing changed")

            for ctx in (ca, cb, cc, cd):
                ctx.close()
            browser.close()
    finally:
        httpd.shutdown()

    problems = [f"request left the origin: {u}" for u in outside] + [f"page error: {e}" for e in errors]
    if problems:
        print("\n".join(problems))
        sys.exit(1)
    print("transfer smoke test passed")


if __name__ == "__main__":
    main()
