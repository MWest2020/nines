"""Browser smoke test: play the three MVP quests and the sample guest cameo on the built game,
typing real commands.

It serves dist/ under a sub-path (like GitHub Pages) from a server inside this process, walks
the player to each machine with the keyboard (paths come from the Tiled maps), plays the quest
in the terminal overlay, and fails on any request that leaves the page's origin or any page
error. Run it after `npm run build`, one browser at a time, under the memory cap (AGENTS.md):

    timeout -s KILL 900 systemd-run --user --scope -q -p MemoryMax=1500M -p MemorySwapMax=0 \\
      uv run -q --with-requirements tests/e2e/requirements.txt python -u tests/e2e/smoke.py [--shots DIR]

CHROME (an executable path) picks the browser; otherwise Playwright's own headless shell runs.
"""

from __future__ import annotations

import argparse
import re
import functools
import http.server
import json
import os
import re
import sys
import threading
import struct
import time
import zlib
from collections import deque
from pathlib import Path

from playwright.sync_api import Page, sync_playwright

ROOT = Path(__file__).resolve().parents[2]
DIST = ROOT / "dist"
MAPS = ROOT / "content" / "maps"
BASE = "/nines/"
TILE = 16
DIRS = {"up": (0, -1), "down": (0, 1), "left": (-1, 0), "right": (1, 0)}
KEYS = {"up": "ArrowUp", "down": "ArrowDown", "left": "ArrowLeft", "right": "ArrowRight"}
# NPC slots, as the game reads them (isNpcSlot in src/world/grid.ts): an NPC may stand there, so
# the walk never plans through one, whichever quests the content folder holds.
NPC_SLOT = re.compile(r"^(npc|cameo)-[0-9]+$|^gate-[a-z0-9-]+$")
# A new game in these checks starts in Junior Village, past the new-game intro (release flag newGameIntro,
# on in production since 12 Dec 2026): every context of a suite that starts one adds this init script, the
# switch src/main.ts reads (nines.debug = 1 and nines.debug.intro = skip; no player sets them).
# tests/e2e/intro_smoke.py plays the intro itself and checks that the switch skips it.
PAST_INTRO = "try { localStorage.setItem('nines.debug', '1'); localStorage.setItem('nines.debug.intro', 'skip'); } catch (e) {}"
# The menu (src/game/ui/HudScene.ts openMenu, src/game/ui/menu.ts). With the release flag menuGroups (on in
# production since Mark's "ja! veel beter. thx. live" of 23 Dec 2026) it is three short pages in one 160 px column:
# the first page (MENU) is Resume (in focus when it opens), Career Trail, Badges, Wardrobe, Saved games (Transfer
# progress in a build without them), 4 px of air, Settings ›, Help & info ›, Supporter unlock (a fresh game has not
# bought it), and Test route while the route is on; PAGES has Settings (Language, Controls, Rotate tip on a phone,
# Work as, Back) and Help & info (Keys, Replay the intro, Credits, Open source licences, Privacy, Back). Without the
# flag MENU is the flat list of before, in two columns: Career Trail, Badges, Wardrobe, (Replay the intro),
# Language, Controls, Keys, Work as, Credits, Open source licences, Privacy, (Saved games), Transfer progress,
# Supporter unlock, Close (a phone adds Rotate tip after Controls; the test route, Test route before Close).
# menu_keys(row) are the arrow keys from the first page's first row to `row` (into a group with ArrowRight);
# menu_xy / menu_row_xy a point on a row of the first page; menu_escapes(row) how many Escapes close the menu again.
FLAGS = json.loads((ROOT / "src" / "core" / "flags.json").read_text())
INTRO_ROW = 1 if FLAGS.get("newGameIntro") is True else 0
SAVES_ROW = 1 if FLAGS.get("saveSlots") is True else 0
GROUPS = FLAGS.get("menuGroups") is True
if GROUPS:
    MENU = ["continue", "trail", "badges", "wardrobe", "saves" if SAVES_ROW else "transfer", "settings", "help", "supporter"]
    PAGES = {
        "settings": ["language", "controls", "work", "back"],
        "help": ["keys", *(["intro"] if INTRO_ROW else []), "credits", "licenses", "privacy", "back"],
    }
else:
    MENU = ["trail", "badges", "wardrobe", *(["intro"] if INTRO_ROW else []), "language", "controls", "keys", "work",
            "credits", "licenses", "privacy", *(["saves"] if SAVES_ROW else []), "transfer", "supporter", "close"]
    PAGES = {}
MENU_ROWS = len(MENU)
# the test route's row: the last of the first page (grouped), or before Close (flat); the menu then has a row more
TESTER_INDEX = MENU_ROWS if GROUPS else MENU_ROWS - 1


def menu_box(rows: int) -> tuple[int, int, int, int, int, int]:
    """HudScene.openMenu's layout on the 240 x 172 canvas, without the save note: x, y, column width,
    rows per column, row height and the first row's offset (the grouped menu's first page: with its 4 px gap)."""
    gap = 4 if GROUPS else 0
    w = 160 if GROUPS else 140
    fits = 172 - 2 - rows * 13 - gap >= 14
    cols = 1 if fits else 2
    per_col = -(-rows // cols)
    col_w = w - 16 if cols == 1 else 104
    width = w if cols == 1 else 2 * col_w + 24
    x = (240 - width) // 2
    row = max(13, min(15, (172 - 22 - gap) // per_col))
    top = min(18, 172 - 2 - per_col * row - gap)
    h = top + 2 + per_col * row + gap
    y = int((172 - h) / 2 + 0.5)
    return x, y, col_w, per_col, row, top


def menu_xy(index: int, rows: int = MENU_ROWS) -> tuple[int, int]:
    """A point inside the first page's row `index` (0 = Career Trail flat, Resume grouped), in canvas pixels."""
    x, y, col_w, per_col, row, top = menu_box(rows)
    gap = 4 if GROUPS and index >= MENU.index("settings") else 0
    return x + 8 + (index // per_col) * (col_w + 8) + 30, y + top + (index % per_col) * row + 6 + gap


def menu_row_xy(row: str, tester: bool = False) -> tuple[int, int]:
    """A point on a row of the first page by name ("tester" for the test route's row, which needs tester=True)."""
    rows = MENU_ROWS + (1 if tester else 0)
    return menu_xy(TESTER_INDEX if row == "tester" else MENU.index(row), rows)


def menu_keys(row: str | int, rows: int = MENU_ROWS) -> list[str]:
    """The arrow keys that move the menu's focus from its first row to `row` (a name of MENU or PAGES, or an index
    of MENU). Flat: ArrowRight into the right column when the menu has two, then ArrowDown (src/game/ui/nav.ts).
    Grouped: ArrowDown to the group's row, ArrowRight opens its page (focus on its first row), ArrowDown on it."""
    if GROUPS:
        if isinstance(row, str) and row not in MENU:
            group = next(g for g, rs in PAGES.items() if row in rs)
            return ["ArrowDown"] * MENU.index(group) + ["ArrowRight"] + ["ArrowDown"] * PAGES[group].index(row)
        return ["ArrowDown"] * (MENU.index(row) if isinstance(row, str) else row)
    index = MENU.index(row) if isinstance(row, str) else row
    _, _, _, per_col, _, _ = menu_box(rows)
    col, down = divmod(index, per_col)
    return ["ArrowRight"] * col + ["ArrowDown"] * down


def menu_escapes(row: str) -> int:
    """Escapes that close the menu with `row` in focus: a grouped page goes up to the first page first."""
    return 2 if GROUPS and row not in MENU else 1


def menu_panel_box(rows: int = MENU_ROWS) -> tuple[int, int, int, int]:
    """The inside of the menu's panel (canvas pixels: x0, y0, x1, y1), from its title row to its last row.
    The flat list keeps the clip it always had."""
    if not GROUPS:
        return 6, 25, 234, 146
    x, y, col_w, per_col, row, top = menu_box(rows)
    return x + 2, y + 2, x + col_w + 14, y + top + per_col * row + 4


def version_xy(rows: int = MENU_ROWS) -> tuple[int, int]:
    """A point on the build's version, right-aligned on the menu's title row."""
    x, y, col_w, per_col, _, _ = menu_box(rows)
    width = 2 * col_w + 24 if per_col < rows else col_w + 16
    # the grouped menu: its title row's upper pixels (measured: a hold 3 px below the panel's top edge lands on
    # the version, 6 px below does not in the 160 px column)
    return min(200, x + width - 12), y + (3 if GROUPS else 6)


def tester_yaml() -> str:
    """content/tester.yaml as a build with every release flag off lists it: an entry marked
    `release: <flag>` (src/core/flags.ts) is left out of the test route while its flag is off."""
    text = (ROOT / "content" / "tester.yaml").read_text()
    return "\n".join(line for line in text.splitlines() if "release:" not in line)


# ---------------------------------------------------------------- serving dist/ at /nines/

class Handler(http.server.SimpleHTTPRequestHandler):
    served: list[str] = []  # every request that reached the server (the offline check reads it)

    def translate_path(self, path: str) -> str:
        Handler.served.append(path)
        path = path.split("?", 1)[0]
        if path.startswith(BASE):
            path = "/" + path[len(BASE):]
        return super().translate_path(path)

    def log_message(self, *args) -> None:  # quiet
        pass


def serve() -> tuple[http.server.ThreadingHTTPServer, str]:
    httpd = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Handler, directory=str(DIST)))
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    return httpd, f"http://127.0.0.1:{httpd.server_address[1]}"


# ---------------------------------------------------------------- the maps, as a grid

class Grid:
    def __init__(self, map_id: str):
        m = json.loads((MAPS / f"{map_id}.json").read_text())
        self.w, self.h = m["width"], m["height"]
        collides = set()
        for ts in m["tilesets"]:
            for t in ts.get("tiles", []):
                if any(p["name"] == "collides" and p["value"] is True for p in t.get("properties", [])):
                    collides.add(ts["firstgid"] + t["id"])
        layer = next(l for l in m["layers"] if l["name"] == "collision")
        self.solid = {(i % self.w, i // self.w) for i, g in enumerate(layer["data"]) if (g & 0x0FFFFFFF) in collides}
        self.objects = {}
        for l in m["layers"]:
            if l["type"] != "objectgroup":
                continue
            for o in l["objects"]:
                x = int((o["x"] + o.get("width", 0) / 2) // TILE)
                y = int((o["y"] + o.get("height", 0) / 2) // TILE)
                self.objects[o["name"]] = (o["type"], x, y)
        self.doors = {(x, y) for (t, x, y) in self.objects.values() if t == "door"}
        self.npcs = {(x, y) for n, (t, x, y) in self.objects.items() if NPC_SLOT.match(n)}

    def free(self, p: tuple[int, int], goal: tuple[int, int]) -> bool:
        x, y = p
        if not (0 <= x < self.w and 0 <= y < self.h) or p in self.solid or p in self.npcs:
            return False
        return p not in self.doors or p == goal

    def path(self, start: tuple[int, int], goal: tuple[int, int], order: list[str] | None = None) -> list[str]:
        prev: dict[tuple[int, int], tuple[tuple[int, int], str] | None] = {start: None}
        q = deque([start])
        while q:
            cur = q.popleft()
            if cur == goal:
                break
            for d in order or list(DIRS):
                dx, dy = DIRS[d]
                nxt = (cur[0] + dx, cur[1] + dy)
                if nxt not in prev and self.free(nxt, goal):
                    prev[nxt] = (cur, d)
                    q.append(nxt)
        if goal not in prev:
            raise RuntimeError(f"no path from {start} to {goal}")
        steps, cur = [], goal
        while prev[cur] is not None:
            cur, d = prev[cur]
            steps.append(d)
        return steps[::-1]

    def stand_by(self, name: str, start: tuple[int, int]) -> tuple[tuple[int, int], str]:
        """A free tile next to an object, and the facing that looks at it: the nearest one."""
        _, ox, oy = self.objects[name]
        best = None
        for d, (dx, dy) in DIRS.items():
            spot = (ox - dx, oy - dy)
            if not self.free(spot, spot):
                continue
            try:
                n = len(self.path(start, spot))
            except RuntimeError:
                continue
            if best is None or n < best[0]:
                best = (n, spot, d)
        if best is None:
            raise RuntimeError(f"cannot stand next to {name}")
        return best[1], best[2]


# ---------------------------------------------------------------- the player

class Player:
    def __init__(self, page: Page, map_id: str, pos: tuple[int, int], facing: str):
        self.page, self.map, self.pos, self.facing = page, map_id, pos, facing

    def tap(self, d: str, hold_ms: int) -> None:
        self.page.keyboard.down(KEYS[d])
        self.page.wait_for_timeout(hold_ms)
        self.page.keyboard.up(KEYS[d])

    def walk(self, grid: Grid, steps: list[str]) -> None:
        for d in steps:
            if d != self.facing:
                self.tap(d, 30)  # a short tap only turns
                self.page.wait_for_timeout(160)
                self.facing = d
            self.tap(d, 150)  # held past the turn delay: one step, released before the next
            self.page.wait_for_timeout(330)
            dx, dy = DIRS[d]
            self.pos = (self.pos[0] + dx, self.pos[1] + dy)

    def face(self, d: str) -> None:
        if d != self.facing:
            self.tap(d, 30)
            self.page.wait_for_timeout(160)
            self.facing = d

    def go_to(self, grid: Grid, spot: tuple[int, int]) -> None:
        self.walk(grid, grid.path(self.pos, spot))


# ---------------------------------------------------------------- the terminal

def term_text(page: Page) -> str:
    return page.locator(".nt-screen .xterm-rows").inner_text()


def run(page: Page, line: str, expect: str | None = None) -> None:
    page.locator(".nt-input").click()
    page.keyboard.type(line, delay=8)
    page.keyboard.press("Enter")
    if expect is not None:
        page.wait_for_function(
            "s => document.querySelector('.nt-screen .xterm-rows').innerText.includes(s)", arg=expect, timeout=5000
        )
    else:
        page.wait_for_timeout(150)


def wait_term(page: Page, text: str, timeout: int = 8000) -> None:
    page.wait_for_function("s => document.querySelector('.nt-screen .xterm-rows').innerText.includes(s)", arg=text, timeout=timeout)


def input_ready(page: Page) -> None:
    """Paced output (apt install) keeps the input line disabled until the last line is printed."""
    page.wait_for_function("() => !document.querySelector('.nt-input').disabled", timeout=15000)


def apt_install_vim(page: Page) -> None:
    """sudo apt install vim: the package list, the [Y/n] question on the input line, then the
    install, printed a line at a time."""
    run(page, "sudo apt install vim", "The following NEW packages will be installed:")
    page.locator(".nt-prompt.nt-asking").wait_for(state="visible", timeout=10000)
    assert page.locator(".nt-prompt").inner_text().startswith("Do you want to continue? [Y/n]"), page.locator(".nt-prompt").inner_text()
    input_ready(page)
    run(page, "y", "Setting up vim")
    input_ready(page)
    assert "$" in page.locator(".nt-prompt").inner_text(), "the shell's prompt is back"


def vim_status(page: Page) -> str:
    return page.locator(".nt-mstatus").inner_text()


def objectives(page: Page) -> tuple[int, int]:
    done = page.locator(".nt-objectives li.nt-done").count()
    return done, page.locator(".nt-objectives li").count()


def underscore_visible(page: Page, where: str) -> None:
    """Mark's screenshots (27 Nov 2026): "[U_]" showed as "[U ]". Print a_b and look at the pixels
    under the underscore's cell: some must be lit (the glyph is inside the row, not clipped)."""
    run(page, "echo a_b", "a_b")
    rect = page.evaluate(
        """() => {
        const rows = [...document.querySelectorAll('.nt-screen .xterm-rows > div')];
        const row = rows.reverse().find((r) => r.textContent.trimEnd() === 'a_b');
        if (!row) return null;
        const walker = document.createTreeWalker(row, NodeFilter.SHOW_TEXT);
        for (let n = walker.nextNode(); n; n = walker.nextNode()) {
          const i = n.textContent.indexOf('_');
          if (i < 0) continue;
          const r = document.createRange();
          r.setStart(n, i);
          r.setEnd(n, i + 1);
          const b = r.getBoundingClientRect();
          const rb = row.getBoundingClientRect();
          // the character's cell: its width, the row's full height
          return { x: b.left, y: rb.top, w: b.width, h: rb.height };
        }
        return null;
      }"""
    )
    assert rect and rect["w"] > 0 and rect["h"] > 0, rect
    shot = page.screenshot(clip={"x": rect["x"], "y": rect["y"], "width": rect["w"], "height": rect["h"]})
    w, h, bpp, rows = png_pixels(shot)
    lit = 0
    for y in range(h):
        for x in range(w):
            r, g, b = rows[y][x * bpp : x * bpp + 3]
            if g > 90 and r + g + b > 200:  # the phosphor green text on #081008
                lit += 1
    assert lit >= 2, f"{where}: the underscore in a_b is not drawn ({w}x{h} cell, {lit} lit pixels)"
    print(f"  {where}: the underscore in a_b is drawn ({lit} lit pixels in its {w}x{h} cell)")


def edit_file(page: Page, text: str) -> None:
    """Replace the editor's text by typing it (Tab would indent; this text has none), then Ctrl+S."""
    area = page.locator(".nt-area")
    area.click()
    page.keyboard.press("Control+A")
    page.keyboard.press("Delete")
    page.keyboard.type(text, delay=2)
    page.keyboard.press("Control+S")
    page.locator(".nt-editor").wait_for(state="hidden")


def finish(page: Page, title_part: str, reward: str | list[str] | None = None) -> None:
    """The win: the overlay celebrates, Continue closes it, the giver's done lines follow."""
    dialog = page.locator(".nt-dialog")
    dialog.wait_for(state="visible", timeout=5000)
    text = dialog.inner_text()
    assert "Quest complete" in text, text
    assert "Reward" in text, text
    # the done banner: complete, with Close (focused) and Practice again
    assert "ASSIGNMENT COMPLETE" in text.upper(), text
    assert dialog.locator(".nt-again").inner_text() == "Practice again", text
    for part in [reward] if isinstance(reward, str) else reward or []:
        assert part in text, (part, text)
    page.keyboard.press("Enter")  # the Continue button has focus
    page.locator(".nt-overlay").wait_for(state="detached", timeout=5000)
    # The giver's "done" lines follow in the HUD dialogue box. Press Enter until the world is
    # free again: the player still faces the machine, so that Enter opens its terminal again
    # (a done quest replays without a reward). Leave it with exit.
    for _ in range(12):
        page.wait_for_timeout(450)
        page.keyboard.press("Enter")
        page.wait_for_timeout(250)
        if page.locator(".nt-overlay").count() > 0:
            break
    else:
        raise AssertionError("the world did not take control back after the quest")
    run(page, "exit")
    page.locator(".nt-overlay").wait_for(state="detached", timeout=5000)
    page.wait_for_timeout(300)
    print(f"  done: {title_part}")


def open_terminal(page: Page, p: Player, grid: Grid, obj: str) -> None:
    spot, facing = grid.stand_by(obj, p.pos)
    p.go_to(grid, spot)
    p.face(facing)
    page.keyboard.press("Enter")
    page.locator(".nt-overlay").wait_for(state="visible", timeout=5000)
    page.wait_for_timeout(300)
    # the Enter that opened the terminal did not also run an empty line
    assert "$" not in term_text(page), term_text(page)


# ---------------------------------------------------------------- the quests

def disk_full(page: Page, shots: Path | None) -> None:
    underscore_visible(page, "desktop")
    run(page, "df -h", "/dev/sdb1")
    assert "95% /var" in term_text(page), term_text(page)
    run(page, "du -sh /var/*", "/var/log")
    # Tab completion of a path, typed for real
    page.locator(".nt-input").click()
    page.keyboard.type("cd /var/lo")
    page.keyboard.press("Tab")
    assert page.locator(".nt-input").input_value() == "cd /var/log/", page.locator(".nt-input").input_value()
    page.keyboard.press("Enter")
    run(page, "ls -lh nginx", "access.log.9.gz")
    if shots:
        page.screenshot(path=str(shots / "terminal-disk-full.png"))
    # an accidental ✕ (Mark, 30 Nov 2026, #58): it asks, and the work is kept for the next visit
    page.locator(".nt-close").click()
    dialog = page.locator(".nt-dialog")
    dialog.wait_for(state="visible", timeout=5000)
    assert "Leave? Your work is kept." in dialog.inner_text(), dialog.inner_text()
    if shots:
        page.screenshot(path=str(shots / "terminal-leave.png"))
    dialog.locator(".nt-again").click()  # Stay
    dialog.wait_for(state="hidden")
    run(page, "pwd", "/var/log")
    page.locator(".nt-close").click()
    dialog.wait_for(state="visible", timeout=5000)
    dialog.locator(".nt-primary").click()  # Leave
    page.locator(".nt-overlay").wait_for(state="detached", timeout=5000)
    kept = page.evaluate("() => localStorage.getItem('nines.terminal.disk-full')")
    assert kept and '"cwd":"/var/log"' in kept, (kept or "")[:200]
    page.wait_for_timeout(400)
    page.keyboard.press("Enter")  # still facing the machine: open it again
    page.locator(".nt-overlay").wait_for(state="visible", timeout=5000)
    dialog.wait_for(state="visible", timeout=5000)
    assert "Welcome back" in dialog.inner_text(), dialog.inner_text()
    wait_term(page, "ls -lh nginx")  # the screen as it was, redrawn
    if shots:
        page.screenshot(path=str(shots / "terminal-welcome-back.png"))
    page.keyboard.press("Enter")  # Carry on has the focus
    dialog.wait_for(state="hidden")
    run(page, "pwd", "/var/log")
    print("  an accidental close asks first, and the machine comes back as it was left")
    # a dangerous command: the consequence is told in dialogue and the machine is restored
    run(page, "rm -r /var/lib/postgresql")
    dialog = page.locator(".nt-dialog")
    dialog.wait_for(state="visible", timeout=5000)
    assert "Femke" in dialog.inner_text() and "deleted the database" in dialog.inner_text(), dialog.inner_text()
    if shots:
        page.screenshot(path=str(shots / "terminal-consequence.png"))
    page.keyboard.press("Enter")
    dialog.wait_for(state="hidden")
    # history: up brings the last line back
    page.locator(".nt-input").click()
    page.keyboard.press("ArrowUp")
    assert page.locator(".nt-input").input_value() == "rm -r /var/lib/postgresql"
    # Ctrl-C drops it
    page.keyboard.press("Control+C")
    assert page.locator(".nt-input").input_value() == ""
    # the machine was restored from its snapshot, so the shell is back in the home directory
    run(page, "pwd", "/home/dev")
    assert objectives(page) == (2, 3), objectives(page)
    run(page, "rm /var/log/nginx/*.gz")
    finish(page, "Disk full")


PIPELINE_FIXED = """stages:
  - build
  - test

build:
  stage: build
  script:
    - npm ci
    - npm run build

test:
  stage: test
  needs: [build]
  script:
    - npm test
"""

SHOP_CONF_FIXED = """server {
  listen 80;
  server_name shop.example.test;
  root /var/www/shop;
}
"""


def broken_pipeline(page: Page, shots: Path | None) -> None:
    run(page, "cat ci-last-run.log", "Tabs are not allowed")
    page.locator(".nt-input").click()
    page.keyboard.type("edit .ni")
    page.keyboard.press("Tab")
    assert page.locator(".nt-input").input_value() == "edit .nines-ci.yml ", page.locator(".nt-input").input_value()
    page.keyboard.press("Enter")
    page.locator(".nt-editor").wait_for(state="visible")
    gutter = page.locator(".nt-gutter").inner_text()
    assert "15⇥" in gutter, gutter
    assert "Tab on line 15" in page.locator(".nt-status").inner_text()
    if shots:
        page.screenshot(path=str(shots / "editor-pipeline.png"))
    edit_file(page, PIPELINE_FIXED)
    assert objectives(page) == (1, 2), objectives(page)
    run(page, "git status", "modified:")
    run(page, "git add .nines-ci.yml")
    run(page, 'git commit -m "fix pipeline"')
    finish(page, "Broken pipeline")


def service_down(page: Page, shots: Path | None, reward: str | list[str] | None = None) -> None:
    # the machine's clock is the device's (Mark, 28 Nov 2026): today's date, and the crash in the
    # journal lies before it
    today = page.evaluate("() => new Date().toLocaleDateString('sv-SE')")  # the browser's own date, YYYY-MM-DD
    run(page, "date +%F", today)
    run(page, "systemctl status nginx", "failed")
    run(page, "journalctl -u nginx", 'unknown directive "listn"')
    # the web server's own test names the file and the line, before any restart
    run(page, "nginx -t", "/etc/nginx/conf.d/shop.conf:2")
    assert "test failed" in term_text(page), term_text(page)
    # Esc on a changed buffer asks for a second Esc before it throws the change away
    run(page, "edit /etc/nginx/conf.d/shop.conf")
    page.locator(".nt-editor").wait_for(state="visible")
    page.locator(".nt-area").click()
    page.keyboard.type("x")
    page.keyboard.press("Escape")
    assert page.locator(".nt-editor").is_visible()
    assert "Esc again" in page.locator(".nt-status").inner_text()
    page.keyboard.press("Escape")
    page.locator(".nt-editor").wait_for(state="hidden")
    wait_term(page, "Closed /etc/nginx/conf.d/shop.conf without saving.")
    # a vim user (Mark, 28 Nov 2026): vim is not on this box, so install it first
    run(page, "vim /etc/nginx/conf.d/shop.conf", "Command 'vim' not found, but can be installed with:")
    apt_install_vim(page)
    run(page, "vim /etc/nginx/conf.d/shop.conf")
    page.locator(".nt-modal").wait_for(state="visible")
    assert '"/etc/nginx/conf.d/shop.conf" 5L' in vim_status(page), vim_status(page)
    page.keyboard.type("/listn", delay=10)
    page.keyboard.press("Enter")
    page.keyboard.type("cwlisten", delay=10)
    assert "-- INSERT --" in vim_status(page), vim_status(page)
    page.keyboard.press("Escape")
    assert "listen 80;" in page.locator(".nt-mscreen").inner_text(), page.locator(".nt-mscreen").inner_text()
    if shots:
        page.screenshot(path=str(shots / "vim-shop-conf.png"))
    page.keyboard.type(":wq", delay=10)
    assert vim_status(page).startswith(":wq"), vim_status(page)
    page.keyboard.press("Enter")
    page.locator(".nt-modal").wait_for(state="hidden")
    wait_term(page, "Achievement: Escaped vim")
    # a pipe and a command list, which #31 still refused
    run(page, "grep -n listen /etc/nginx/conf.d/shop.conf | cut -d: -f1", None)
    wait_term(page, "\n2\n")
    run(page, "nginx -t && systemctl restart nginx", "test is successful")
    finish(page, "Service down", reward)


def save_game(page: Page) -> dict:
    return json.loads(page.evaluate("localStorage.getItem('nines.save')"))["game"]


def through_door(page: Page, p: Player, grid: Grid, door: str, to_map: str, to: tuple[int, int], facing: str) -> None:
    _, dx, dy = grid.objects[door]
    p.go_to(grid, (dx, dy))
    page.wait_for_timeout(900)  # the fade into the next map
    p.map, p.pos, p.facing = to_map, to, facing
    page.wait_for_function("m => JSON.parse(localStorage.getItem('nines.save')).game.player.map === m", arg=to_map, timeout=5000)


def to_counter(page: Page, p: Player, village: Grid) -> Grid:
    """Into the Homelab Store by its door, and up to the counter inside."""
    store = Grid("homelab-store")
    _, ex, ey = store.objects["entrance"]
    through_door(page, p, village, "store-door", "homelab-store", (ex, ey), "up")
    leave_pager(page)
    spot, facing = store.stand_by("counter", p.pos)
    p.go_to(store, spot)
    p.face(facing)
    return store


def out_of_store(page: Page, p: Player, store: Grid, village: Grid) -> None:
    _, vx, vy = village.objects["store-exit"]
    through_door(page, p, store, "exit", "junior-village", (vx, vy), "down")
    leave_pager(page)


def shop(page: Page, p: Player, village: Grid, shots: Path | None) -> None:
    """Money from quests buys the Raspberry Pi at the shop counter in the village's Homelab Store."""
    before = save_game(page)
    assert before["money"] >= 200 and "raspberry-pi" not in before["items"], before
    store = to_counter(page, p, village)
    page.keyboard.press("Enter")  # use the counter: the Homelab Store opens
    page.wait_for_timeout(700)
    if shots:
        page.screenshot(path=str(shots / "shop-before.png"))
    page.keyboard.press("Enter")  # Buy has the focus
    page.wait_for_function("() => JSON.parse(localStorage.getItem('nines.save')).game.items.includes('raspberry-pi')", timeout=5000)
    page.wait_for_timeout(300)
    if shots:
        page.screenshot(path=str(shots / "shop-pi.png"))
    after = save_game(page)
    assert after["money"] == before["money"] - 200, (before["money"], after["money"])
    page.keyboard.press("Escape")
    page.wait_for_timeout(500)
    out_of_store(page, p, store, village)
    print(f"  bought the Raspberry Pi: money {before['money']} -> {after['money']}, items {after['items']}")


# The Career Trail (src/game/ui/TrailScene.ts), on the canvas: the screen sits under the 12 px HUD
# band; the chosen town's branch rows start at view y 52, 13 apart (11 when a town has six rows);
# a done stone is a filled gold diamond 9 px wide on its row, an open one an outline, a locked one
# a grey square.
BAND = 12
GOLD = (0xF8, 0xD0, 0x70)


def trail_rows() -> list[int]:
    n = len(junior_trail()[0])
    return [52 + (13 if n <= 5 else 11) * r for r in range(n)]


def png_pixels(data: bytes) -> tuple[int, int, int, list[bytes]]:
    """A small PNG decoder (8-bit RGB or RGBA, not interlaced): Playwright's screenshots."""
    assert data[:8] == b"\x89PNG\r\n\x1a\n"
    pos, idat, w, h, bpp = 8, b"", 0, 0, 0
    while pos < len(data):
        n, typ = struct.unpack(">I4s", data[pos : pos + 8])
        body = data[pos + 8 : pos + 8 + n]
        pos += 12 + n
        if typ == b"IHDR":
            w, h, depth, ctype = struct.unpack(">IIBB", body[:10])
            assert depth == 8 and ctype in (2, 6), (depth, ctype)
            bpp = 3 if ctype == 2 else 4
        elif typ == b"IDAT":
            idat += body
    raw, stride, rows, prev, i = zlib.decompress(idat), w * bpp, [], bytearray(w * bpp), 0
    for _ in range(h):
        f, line = raw[i], bytearray(raw[i + 1 : i + 1 + stride])
        i += 1 + stride
        for x in range(stride):
            a = line[x - bpp] if x >= bpp else 0
            b = prev[x]
            c = prev[x - bpp] if x >= bpp else 0
            if f == 1:
                line[x] = (line[x] + a) & 255
            elif f == 2:
                line[x] = (line[x] + b) & 255
            elif f == 3:
                line[x] = (line[x] + ((a + b) >> 1)) & 255
            elif f == 4:
                pa, pb, pc = abs(b - c), abs(a - c), abs(a + b - 2 * c)
                line[x] = (line[x] + (a if pa <= pb and pa <= pc else b if pb <= pc else c)) & 255
        rows.append(bytes(line))
        prev = line
    return w, h, bpp, rows


def done_stones(page: Page) -> list[list[float]]:
    """The filled gold diamonds on each branch row of the Career Trail, from the pixels: their
    centres (view x) per row."""
    box = page.locator("canvas").bounding_box()
    w, h, bpp, rows = png_pixels(page.screenshot(clip=box))
    k = w / 240  # screen pixels per canvas pixel

    def gold(cx: int, cy: int) -> bool:
        row = rows[min(h - 1, int((cy + 0.5) * k))]
        x = min(w - 1, int((cx + 0.5) * k)) * bpp
        return all(abs(row[x + i] - GOLD[i]) <= 16 for i in range(3))

    rows_found = []
    for ry in trail_rows():
        centres, run = [], 0
        for cx in range(100, 241):
            if cx < 240 and gold(cx, BAND + ry):
                run += 1
                continue
            if 5 <= run <= 11:
                centres.append(cx - run / 2 - 0.5)
            run = 0
        rows_found.append(centres)
    return rows_found


def junior_trail() -> tuple[list[str], dict[str, list[str]]]:
    """From content/roadmap.yaml: the Junior rows in order, and each row's stones. A branch with
    `row: <other>` shares that branch's row, its stones after the host's own (core/game.ts trailRows)."""
    text = (ROOT / "content" / "roadmap.yaml").read_text()
    branches = re.findall(r"^\s*- \{id: ([\w-]+), title: branch\.[\w.]+(?:, row: ([\w-]+))?\}", text, re.M)
    stones: dict[str, list[str]] = {}
    for node, branch in re.findall(r"^\s*- \{id: ([\w-]+), branch: ([\w-]+), stage: junior\b", text, re.M):
        stones.setdefault(branch, []).append(node)
    order: list[str] = []
    members: dict[str, list[str]] = {}
    for branch, host in branches:
        if branch not in stones:
            continue
        h = host or branch
        if h not in members:
            order.append(h)
            members[h] = []
        members[h].append(branch)
    rows = {h: [n for b in sorted(m, key=lambda b: b != h) for n in stones[b]] for h, m in members.items()}
    return order, rows


def quest_node(quest: str) -> str:
    return re.search(r"^roadmap_node: ([\w-]+)", (ROOT / "content" / "quests" / quest / "quest.yaml").read_text(), re.M).group(1)


def trail(page: Page, shots: Path | None) -> None:
    """The HUD's Career Trail button opens the trail; Junior Village shows three done stones."""
    box = page.locator("canvas").bounding_box()
    k = box["width"] / 240
    page.mouse.click(box["x"] + 232 * k, box["y"] + 6 * k)  # the milestone icon, right of the bar
    page.wait_for_timeout(700)
    if shots:
        page.screenshot(path=str(shots / "career-trail.png"))
    found = done_stones(page)
    counts = [len(c) for c in found]
    assert sum(counts) == 3, f"done stones per branch row: {counts}"
    # and they are the three quests' own stones: the right row, the right place in it (the
    # first stone of a row sits at x 120, later ones further right)
    order, rows = junior_trail()
    for q in ("broken-pipeline", "disk-full", "service-down"):
        node = quest_node(q)
        branch = next(b for b in order if node in rows[b])
        r, j = order.index(branch), rows[branch].index(node)
        assert len(found[r]) == 1, (q, node, found)
        x = found[r][0]
        assert (abs(x - 120) <= 1) if j == 0 else (x > 128), f"{q}: {node} is stone {j} of {branch}, gold at x {x}"
        print(f"  Career Trail: {q} lit {node} (row {branch}, stone {j + 1})")
    page.keyboard.press("Escape")
    page.wait_for_timeout(500)


HOSTS_FIXED = """127.0.0.1   localhost
127.0.1.1   api-02
"""


def its_always_dns(page: Page, shots: Path | None) -> None:
    """The sample cameo (content/quests/its-always-dns): one folder, played like any quest."""
    run(page, "systemctl status invoice-api", "failed")
    run(page, "journalctl -u invoice-api", "db.internal resolved to 10.0.4.12")
    run(page, "cat /etc/nsswitch.conf", "files dns")
    run(page, "grep db.internal /etc/hosts", "10.0.4.12")
    run(page, "edit /etc/hosts")
    page.locator(".nt-editor").wait_for(state="visible")
    if shots:
        page.screenshot(path=str(shots / "editor-hosts.png"))
    edit_file(page, HOSTS_FIXED)
    run(page, "systemctl restart invoice-api")
    finish(page, "It's always DNS")


CONFIGMAP_FIXED = """apiVersion: v1
kind: ConfigMap
metadata:
  name: shop-api-config
  namespace: shop
data:
  DB_HOST: postgres.shop.svc.cluster.local
  DB_PORT: "5432"
  LOG_LEVEL: info
"""


def ask_the_ai(page: Page, shots: Path | None) -> None:
    """A hint that has unlocked shows its price first (DESIGN.md, AI tokens); asking pays a token,
    shows the hint, and is saved at once."""
    card = page.locator(".nt-hints .nh-card")
    card.wait_for(state="visible", timeout=5000)
    text = card.inner_text()
    assert "Ask the AI?" in text and "-1 token" in text and "-20% XP" in text, text
    if shots:
        page.screenshot(path=str(shots / "terminal-ask-ai.png"))
    before = save_game(page)["tokens"]
    card.locator(".nh-ask").click()
    page.wait_for_function("t => JSON.parse(localStorage.getItem('nines.save')).game.tokens === t", arg=before - 1, timeout=5000)
    assert page.locator(".nt-hints .nh-card").count() == 0
    hint = page.locator(".nt-hints .nt-hint").last.inner_text()
    assert "kubectl get pods" in hint, hint
    print(f"  asked the AI: tokens {before} -> {before - 1}, hint: {hint[:60]}...")


def crashloop_config(page: Page, shots: Path | None) -> None:
    """The first Kubernetes quest (content/quests/crashloop-config), with one paid hint."""
    run(page, "ls")
    run(page, "pwd")
    run(page, "cat ~/handover.txt", "namespace")
    ask_the_ai(page, shots)
    run(page, "kubectl get pods -n shop", "CrashLoopBackOff")
    run(page, "kubectl get deploy -n shop", "UP-TO-DATE")
    assert "0/2" in term_text(page), term_text(page)
    run(page, "kubectl describe pods -n shop", "Back-off restarting failed container")
    run(page, "kubectl logs deployment/shop-api -n shop", "invalid LOG_LEVEL")
    run(page, "edit ~/shop-k8s/configmap.yaml")
    page.locator(".nt-editor").wait_for(state="visible")
    edit_file(page, CONFIGMAP_FIXED)
    run(page, "kubectl apply -f ~/shop-k8s/configmap.yaml", "configmap/shop-api-config configured")
    run(page, "kubectl rollout restart deployment/shop-api -n shop")
    # 80% of 175 after one hint; the Pi's 10 on its own line (never scaled)
    finish(page, "CrashLoopBackOff", reward=["€140 and 20 XP", "1 AI hint: 80% of the full reward", "+€10 from your homelab"])


def leave_pager(page: Page) -> None:
    """The 3 AM pager (night-pager) may go off on a map change once its quests are done; the
    roll depends on the new game's random seed. Leave the call: leaving costs nothing."""
    page.wait_for_timeout(800)
    if page.locator(".nb-battle").count() > 0:
        page.keyboard.press("Escape")
        page.locator(".nb-battle").wait_for(state="detached", timeout=5000)
        page.wait_for_timeout(400)
        print("  the pager went off on the way; left the call")


def buy_ai_credits(page: Page, p: Player, village: Grid, shots: Path | None) -> None:
    """AI credits: the shop's second page, bought with the keyboard; three tokens for €40."""
    leave_pager(page)
    before = save_game(page)
    store = to_counter(page, p, village)
    page.keyboard.press("Enter")  # the Homelab Store opens on the Pi, owned: ‹ has the focus
    page.wait_for_timeout(700)
    page.keyboard.press("Enter")  # ‹ turns to the AI credits; Buy takes the focus
    page.wait_for_timeout(400)
    if shots:
        page.screenshot(path=str(shots / "shop-ai-credits.png"))
    page.keyboard.press("Enter")
    page.wait_for_function("t => JSON.parse(localStorage.getItem('nines.save')).game.tokens === t", arg=before["tokens"] + 3, timeout=5000)
    after = save_game(page)
    assert after["money"] == before["money"] - 40, (before["money"], after["money"])
    assert "ai-credits" not in after["items"], after["items"]
    page.keyboard.press("Escape")
    page.wait_for_timeout(500)
    out_of_store(page, p, store, village)
    print(f"  bought AI credits: tokens {before['tokens']} -> {after['tokens']}, money {before['money']} -> {after['money']}")



# ---------------------------------------------------------------- karma (DESIGN.md, Karma)

def bank_pentest(page: Page, shots: Path | None) -> None:
    """The ethical hacker's first quest: scope, config, evidence, the finding written up."""
    run(page, "cat ~/engagement/scope.txt", "OUT OF SCOPE")
    run(page, "cat /etc/nginx/sites-enabled/staging", "autoindex on")
    run(page, "ls -l /srv/www/staging/exports", "db-backup-")  # its date is six days before today
    # Mark's write-up rated it "critical and high": now the panel says what is wrong
    run(page, "edit ~/engagement/finding-01.txt")
    page.locator(".nt-editor").wait_for(state="visible")
    edit_file(page, PENTEST_FINDING.replace("Severity: high", "Severity: Critical / High"))
    note = page.locator(".nt-objectives .nt-note")
    note.wait_for(state="visible", timeout=5000)
    assert note.inner_text() == "Severity line has two values: high, critical. Pick one.", note.inner_text()
    if shots:
        page.screenshot(path=str(shots / "terminal-severity-note.png"))
    run(page, "edit ~/engagement/finding-01.txt")
    page.locator(".nt-editor").wait_for(state="visible")
    edit_file(page, PENTEST_FINDING)
    if shots:
        page.screenshot(path=str(shots / "terminal-pentest.png"))
    finish(page, "Pentest: Polderbank staging", reward=["€300 and 30 XP", "Karma +10."])


PENTEST_FINDING = """FINDING 01
Title: directory listing exposes a database backup
Severity: high
Where: /exports/ (autoindex on in /etc/nginx/sites-enabled/staging)
What anyone on the internet could do: list the folder and download the backup
Recommendation: autoindex off, and the backup out of the web root
"""


def toggle_contractor(page: Page) -> None:
    """The HUD's menu icon (top right of the band), then Work as with the keyboard."""
    box = page.locator("canvas").bounding_box()
    scale = box["width"] / 240
    page.mouse.click(box["x"] + (240 - 2 * 14 - 2 + 7) * scale, box["y"] + 6 * scale)
    page.wait_for_timeout(400)
    for key in menu_keys("work"):
        page.keyboard.press(key)
        page.wait_for_timeout(120)
    page.keyboard.press("Enter")
    page.wait_for_function("() => JSON.parse(localStorage.getItem('nines.save')).game.contractor === true", timeout=5000)
    for _ in range(menu_escapes("work")):
        page.keyboard.press("Escape")
        page.wait_for_timeout(400)
    print("  menu: working as a contractor now")


def menu_documents(page: Page, shots: Path | None) -> None:
    """The menu's Open source licences and Privacy entries open the bundled pages in a frame (offline)."""
    box = page.locator("canvas").bounding_box()
    scale = box["width"] / 240
    for doc, expect in [("licenses", ["androidx.appcompat:appcompat:", "Apache License", "phaser"]), ("privacy", ["mark@westerweel.work", "Nothing."])]:
        page.mouse.click(box["x"] + (240 - 2 * 14 - 2 + 7) * scale, box["y"] + 6 * scale)
        page.wait_for_timeout(400)
        for key in menu_keys(doc):  # two columns since the supporter gate's row (2 Dec 2026)
            page.keyboard.press(key)
            page.wait_for_timeout(120)
        page.keyboard.press("Enter")
        page.wait_for_selector(f".nd-doc[data-doc={doc}] iframe", timeout=5000)
        body = page.frame_locator(".nd-frame").locator("body")
        for text in expect:
            body.get_by_text(text, exact=False).first.wait_for(timeout=5000)
        assert page.evaluate("() => document.querySelector('.nd-frame').getAttribute('sandbox')") == "allow-same-origin", "the frame must be sandboxed, scripts off"
        if shots:
            page.screenshot(path=str(shots / f"menu-{doc}.png"))
        if doc == "licenses":
            page.keyboard.press("Escape")
        else:
            page.locator(".nd-close").click()
        page.wait_for_selector(".nd-doc", state="detached", timeout=5000)
        page.wait_for_timeout(300)
        print(f"  menu: {doc} page shown from the app's own files")


def bakery_hotfix_contractor(page: Page, shots: Path | None) -> None:
    """The contractor's quest variant: the procedures are skipped, the job pays 150%."""
    assert page.locator(".nt-head .nt-tag:not(.nt-practice)").inner_text() == "contractor"
    assert page.locator(".nt-objectives li.nt-skipped").count() == 2, page.locator(".nt-objectives").inner_text()
    run(page, "systemctl status bakery-shop", "is not a number")
    run(page, "edit /srv/bakery/prices.yaml")
    page.locator(".nt-editor").wait_for(state="visible")
    edit_file(page, "# prices in euros, with a dot\nbread: 3.20\ncroissant: 1.80\napple_pie: 14.50\n")
    run(page, "systemctl restart bakery-shop")
    # the done banner, then Practice again: a fresh machine, and this time the commit as well
    dialog = page.locator(".nt-dialog")
    dialog.wait_for(state="visible", timeout=5000)
    text = dialog.inner_text()
    assert "Quest complete" in text and "€300 and 25 XP" in text and "Contractor rate: +50%." in text, text
    assert "ASSIGNMENT COMPLETE" in text.upper(), text
    if shots:
        page.screenshot(path=str(shots / "terminal-done-banner.png"))
    dialog.locator(".nt-again").click()
    dialog.wait_for(state="hidden", timeout=5000)
    assert page.locator(".nt-head .nt-practice").is_visible(), "the practice tag in the header"
    # xterm draws on its next frame: wait for the practice line, not just the dialog
    page.wait_for_function("s => document.querySelector('.nt-screen .xterm-rows').innerText.includes(s)", arg="Practice run", timeout=5000)
    assert objectives(page)[0] == 0, objectives(page)
    # Femke's rules say commit: from home git names the repository, then it just works
    run(page, "git status", "The repository on this machine is /srv/bakery")
    run(page, "edit /srv/bakery/prices.yaml")
    page.locator(".nt-editor").wait_for(state="visible")
    edit_file(page, "# prices in euros, with a dot\nbread: 3.20\ncroissant: 1.80\napple_pie: 14.50\n")
    run(page, "cd /srv/bakery")
    run(page, "git diff", "+croissant: 1.80")
    run(page, "git add prices.yaml")
    run(page, 'git commit -m "prices: a dot, not a comma"', "] prices: a dot, not a comma")
    run(page, "git log --oneline", "Initial import")
    run(page, "systemctl restart bakery-shop")
    # the practice win pays nothing: it says so, and the banner offers another round
    dialog.wait_for(state="visible", timeout=5000)
    text = dialog.inner_text()
    assert "already had the reward" in text and "Practice again" in text, text
    page.keyboard.press("Enter")  # Close
    page.locator(".nt-overlay").wait_for(state="detached", timeout=5000)
    for _ in range(12):
        page.wait_for_timeout(450)
        page.keyboard.press("Enter")
        page.wait_for_timeout(250)
        if page.locator(".nt-overlay").count() > 0:
            break
    else:
        raise AssertionError("the world did not take control back after the bakery")
    run(page, "exit")
    page.locator(".nt-overlay").wait_for(state="detached", timeout=5000)
    page.wait_for_timeout(300)
    print("  done: bakery hotfix (contractor), then a practice run with the commit")


def vending_hustle(page: Page, shots: Path | None) -> str:
    """The side hustle: careful play (20% heat), then the seeded roll decides. Both endings are
    fine here: the new game's seed is random. Returns 'clean' or 'caught'."""
    heat = page.locator(".nt-heatline")
    assert "40%" in heat.inner_text(), heat.inner_text()  # still signed in with your own card
    run(page, "cat ~/job.txt", "who shows it")
    run(page, "cat /mnt/munchr-public/internal/prices-2027.csv", "choco_bar,1.10,1.25")
    # log the guest out: who shows the card, logout signs it out (the kiosk logs back in anonymously)
    run(page, "who", "(library card 4417)")
    run(page, "logout", "Signed out: library card 4417")
    run(page, "who", "kiosk (anonymous)")
    assert "20%" in heat.inner_text(), heat.inner_text()
    if shots:
        page.screenshot(path=str(shots / "terminal-hustle.png"))
    run(page, "edit ~/drop/for-vince.txt")
    page.locator(".nt-editor").wait_for(state="visible")
    edit_file(page, "choco_bar: 1.25\ncola: 1.45\n")
    dialog = page.locator(".nt-dialog")
    dialog.wait_for(state="visible", timeout=5000)
    text = dialog.inner_text()
    outcome = "clean" if "Job done" in text else "caught"
    assert outcome == "clean" or "Busted" in text, text
    assert ("Karma -20." if outcome == "clean" else "Karma -10.") in text, text
    page.keyboard.press("Enter")
    lesson = dialog.inner_text()
    assert "security.txt" in lesson and "bug bounty" in lesson, lesson
    page.keyboard.press("Enter")
    page.locator(".nt-overlay").wait_for(state="detached", timeout=5000)
    # clean: Vince's done lines, then the terminal opens again (a replay); caught: it opens at once
    for _ in range(8):
        page.wait_for_timeout(450)
        page.keyboard.press("Enter")
        page.wait_for_timeout(250)
        if page.locator(".nt-overlay").count() > 0:
            break
    run(page, "exit")
    page.locator(".nt-overlay").wait_for(state="detached", timeout=5000)
    page.wait_for_timeout(300)
    print(f"  the vending machine job: {outcome}")
    return outcome


def play(page: Page, village: Grid, room: Grid, shots: Path | None) -> None:
    _, sx, sy = village.objects["player-start"]
    p = Player(page, "junior-village", (sx, sy), "down")
    assert page.evaluate("document.querySelector('canvas').height") == 160 + BAND, "the canvas has the HUD band above the view"

    # 1. broken pipeline: Ravi's laptop in the village
    print("quest: broken-pipeline")
    open_terminal(page, p, village, "ravi-laptop")
    broken_pipeline(page, shots)

    # 2. into the server room
    _, ex, ey = room.objects["entrance"]
    through_door(page, p, village, "server-room-door", "server-room", (ex, ey), "up")
    if shots:
        page.screenshot(path=str(shots / "server-room.png"))  # the top wall and its whiteboard, under the HUD

    print("quest: disk-full")
    open_terminal(page, p, room, "rack-web-01")
    disk_full(page, shots)

    # 3. out to the shop: 200 for the pipeline, 150 lost on the database, 150 for the disk
    print("shop: the Raspberry Pi")
    _, vx, vy = village.objects["server-room-exit"]
    through_door(page, p, room, "exit", "junior-village", (vx, vy), "down")
    shop(page, p, village, shots)
    through_door(page, p, village, "server-room-door", "server-room", (ex, ey), "up")

    # 4. the Pi pays 10 more after the next quest: 175 + 10
    print("quest: service-down")
    open_terminal(page, p, room, "rack-app-01")
    service_down(page, shots, reward=["€175", "+€10 from your homelab"])

    # the three MVP quests are done and paid, and the Pi is owned
    save = save_game(page)
    quests = save["quests"]
    for q in ("disk-full", "broken-pipeline", "service-down"):
        assert quests.get(q) == "done", quests
    # 200 + 150 + 175 in rewards, minus the 150 database mistake, minus 200 for the Pi, plus 10
    assert save["money"] == 185, save["money"]
    assert save["items"] == ["raspberry-pi"], save["items"]
    assert save["xp"] == {"cicd": 25, "linux": 20, "incident": 25}, save["xp"]
    print(f"  save: quests {quests}, money {save['money']}, items {save['items']}, xp {save['xp']}")

    # 5. the Career Trail lights the three MVP quests' own stones
    trail(page, shots)

    # 6. the sample cameo: Yara's machine is the spare rack cameo-rack-1
    print("quest: its-always-dns (sample cameo)")
    open_terminal(page, p, room, "cameo-rack-1")
    its_always_dns(page, shots)

    # the save says all four are done and paid
    save = save_game(page)
    quests = save["quests"]
    for q in ("disk-full", "broken-pipeline", "service-down", "its-always-dns"):
        assert quests.get(q) == "done", quests
    # 125 for the cameo plus the Pi's 10
    assert save["money"] == 320, save["money"]
    assert save["xp"] == {"cicd": 25, "linux": 40, "incident": 25}, save["xp"]
    print(f"  save: quests {quests}, money {save['money']}, xp {save['xp']}")
    assert save["tokens"] == 3, save["tokens"]  # no hint asked for yet

    # 7. the Kubernetes quest on the jump host rack-k8s-01, with one hint from the AI
    print("quest: crashloop-config (Kubernetes, one AI hint)")
    open_terminal(page, p, room, "rack-k8s-01")
    crashloop_config(page, shots)
    save = save_game(page)
    assert save["quests"].get("crashloop-config") == "done", save["quests"]
    assert save["hints"] == {"crashloop-config": ["hint.start"]}, save["hints"]
    assert save["tokens"] == 2 and save["money"] == 470, (save["tokens"], save["money"])
    assert save["xp"].get("kubernetes") == 20, save["xp"]  # 80% of 25

    # 8. more tokens from the shop
    print("shop: AI credits")
    through_door(page, p, room, "exit", "junior-village", (vx, vy), "down")
    buy_ai_credits(page, p, village, shots)
    save = save_game(page)
    assert save["tokens"] == 5 and save["money"] == 430, (save["tokens"], save["money"])

    # 9. karma (DESIGN.md, Karma): the authorised pentest raises it
    print("quest: bank-pentest (ethical hacker)")
    through_door(page, p, village, "server-room-door", "server-room", (ex, ey), "up")
    leave_pager(page)
    open_terminal(page, p, room, "rack-bank-01")
    bank_pentest(page, shots)
    save = save_game(page)
    assert save["karma"] == 10 and save["money"] == 430 + 300 + 10, (save["karma"], save["money"])  # and the Pi's 10

    # 10. the independent contractor: the bakery hotfix without the paperwork, at 150%
    print("quest: bakery-hotfix (as a contractor)")
    toggle_contractor(page)
    open_terminal(page, p, room, "rack-bakery-01")
    bakery_hotfix_contractor(page, shots)
    save = save_game(page)
    assert save["contractor"] is True and save["quests"].get("bakery-hotfix") == "done", save
    assert save["money"] == 740 + 300 + 10, save["money"]  # 150% of 200, and the Pi's 10 (never scaled)

    # 11. the side hustle behind the office: karma down, money up, or a fine
    print("quest: vending-prices (a hustle)")
    through_door(page, p, room, "exit", "junior-village", (vx, vy), "down")
    leave_pager(page)
    before = save_game(page)
    open_terminal(page, p, village, "back-alley-laptop")
    outcome = vending_hustle(page, shots)
    after = save_game(page)
    if outcome == "clean":
        assert after["karma"] == 10 - 20 and after["money"] == before["money"] + 350 + 10, (before, after)
        assert after["quests"].get("vending-prices") == "done", after["quests"]
    else:
        assert after["karma"] == 10 - 10 and after["strikes"] == 1 and after["money"] == before["money"] - 150, (before, after)
        assert after["quests"].get("vending-prices") == "active", after["quests"]
    if shots:
        page.screenshot(path=str(shots / "world-after.png"))

    # 12. the menu's documents: the open-source licences and the privacy page, offline
    menu_documents(page, shots)


# ---------------------------------------------------------------- touch: phones and a tablet

# A stand-in for a soft keyboard that only shrinks the visual viewport (as browsers do without
# interactive-widget=resizes-content): window.visualViewport is wrapped, and window.__keyboard(h)
# makes it h px tall (null: closed). The page sees the same events a real keyboard sends.
FAKE_KEYBOARD = """
(() => {
  const real = window.visualViewport;
  if (!real) return;
  const fake = new EventTarget();
  let over = null;
  for (const k of ['width', 'height', 'offsetTop', 'offsetLeft', 'pageTop', 'pageLeft', 'scale'])
    Object.defineProperty(fake, k, { get: () => (over && k in over ? over[k] : real[k]) });
  for (const t of ['resize', 'scroll']) real.addEventListener(t, () => fake.dispatchEvent(new Event(t)));
  Object.defineProperty(window, 'visualViewport', { configurable: true, get: () => fake });
  window.__keyboard = (h) => { over = h == null ? null : { height: h }; fake.dispatchEvent(new Event('resize')); };
})();
"""

FACINGS = ["down", "left", "right", "up"]  # the game's order (src/world/grid.ts), for ties


def approach(grid: Grid, start: tuple[int, int], name: str) -> tuple[tuple[int, int], str]:
    """Where the game's tap walk stops next to an object, and the facing (src/world/grid.ts approach)."""
    _, ox, oy = grid.objects[name]
    best = None
    for d in FACINGS:
        dx, dy = DIRS[d]
        spot = (ox - dx, oy - dy)
        if spot != start and not grid.free(spot, spot):
            continue
        try:
            n = len(grid.path(start, spot, FACINGS)) if spot != start else 0
        except RuntimeError:
            continue
        if best is None or n < best[0]:
            best = (n, spot, d)
    assert best is not None, name
    return best[1], best[2]


class Touch:
    """A finger on the page: taps on the map, the D-pad held for steps, the buttons."""

    def __init__(self, page: Page, grid: Grid, pos: tuple[int, int], facing: str):
        self.page, self.grid, self.pos, self.facing = page, grid, pos, facing
        self.cdp = page.context.new_cdp_session(page)

    def hold(self, x: float, y: float, ms: int) -> None:
        self.cdp.send("Input.dispatchTouchEvent", {"type": "touchStart", "touchPoints": [{"x": x, "y": y}]})
        self.page.wait_for_timeout(ms)
        self.cdp.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []})

    def centre(self, selector: str) -> tuple[float, float]:
        b = self.page.locator(selector).bounding_box()
        assert b, selector
        return b["x"] + b["width"] / 2, b["y"] + b["height"] / 2

    def button(self, selector: str) -> None:
        x, y = self.centre(selector)
        self.hold(x, y, 60)
        self.page.wait_for_timeout(200)

    def dpad(self, steps: list[str]) -> None:
        for d in steps:
            x, y = self.centre(f".tc-{d}")
            if d != self.facing:
                self.hold(x, y, 30)  # a short press only turns
                self.page.wait_for_timeout(160)
                self.facing = d
            self.hold(x, y, 150)
            self.page.wait_for_timeout(330)
            dx, dy = DIRS[d]
            self.pos = (self.pos[0] + dx, self.pos[1] + dy)

    def screen_xy(self, tile: tuple[int, int]) -> tuple[float, float] | None:
        """Where a tile is on screen: the camera follows the player, clamped to the map."""
        box = self.page.locator("canvas").bounding_box()
        k = box["width"] / 240
        sx = min(max(self.pos[0] * TILE + 8 - 120, 0), self.grid.w * TILE - 240)
        sy = min(max(self.pos[1] * TILE + 16 - 80, 0), self.grid.h * TILE - 160)
        vx, vy = tile[0] * TILE + 8 - sx, tile[1] * TILE + 8 - sy
        if not (4 <= vx <= 236 and 4 <= vy <= 156):
            return None
        return box["x"] + vx * k, box["y"] + (BAND + vy) * k

    def tap_tile(self, tile: tuple[int, int], steps: int) -> None:
        xy = self.screen_xy(tile)
        assert xy, f"tile {tile} is not on screen"
        self.page.touchscreen.tap(*xy)
        self.page.wait_for_timeout(300 + 260 * steps)

    def tap_walk(self, goal: tuple[int, int]) -> None:
        """Tap open ground, nearer the goal each time, until the goal itself is on screen."""
        while self.pos != goal:
            if self.screen_xy(goal):
                target = goal
            else:
                at, target = self.pos, self.pos
                for d in self.grid.path(self.pos, goal, FACINGS):
                    at = (at[0] + DIRS[d][0], at[1] + DIRS[d][1])
                    if self.screen_xy(at):
                        target = at
                assert target != self.pos, f"no step towards {goal} on screen"
            # the game walks the same breadth-first path (same direction order), so it ends
            # facing the way of its last step
            route = self.grid.path(self.pos, target, FACINGS)
            self.tap_tile(target, len(route))
            self.pos, self.facing = target, route[-1]


def layout_info(page: Page) -> dict:
    return page.evaluate(
        """() => {
      const r = (el) => { const b = el.getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height }; };
      const tc = document.querySelector('.tc');
      return {
        mode: document.documentElement.dataset.layout,
        canvas: r(document.querySelector('canvas')),
        controls: !!tc && !tc.hidden,
        targets: [...document.querySelectorAll('.tc button')].map((b) => ({ name: b.className, ...r(b) })),
        scrollW: document.scrollingElement.scrollWidth, scrollH: document.scrollingElement.scrollHeight,
        vw: innerWidth, vh: innerHeight,
        touchAction: getComputedStyle(document.getElementById('game')).touchAction,
        padTouchAction: tc ? getComputedStyle(tc.querySelector('.tc-dpad')).touchAction : null,
        viewport: document.querySelector('meta[name=viewport]').content,
      };
    }"""
    )


def check_layout(page: Page, name: str, mode: str) -> dict:
    info = layout_info(page)
    c = info["canvas"]
    assert info["mode"] == mode, (name, info["mode"])
    assert info["controls"], f"{name}: the touch controls show"
    assert info["scrollW"] <= info["vw"] and info["scrollH"] <= info["vh"], f"{name}: the page does not scroll {info}"
    assert c["x"] >= 0 and c["y"] >= 0 and c["x"] + c["w"] <= info["vw"] + 0.5 and c["y"] + c["h"] <= info["vh"] + 0.5, f"{name}: canvas {c}"
    assert abs(c["w"] / c["h"] - 240 / 172) < 0.02, f"{name}: the canvas keeps its shape {c}"
    for t in info["targets"]:
        assert t["w"] >= 48 and t["h"] >= 48, f"{name}: {t['name']} is {t['w']}x{t['h']} CSS px"
        overlap = t["x"] < c["x"] + c["w"] and c["x"] < t["x"] + t["w"] and t["y"] < c["y"] + c["h"] and c["y"] < t["y"] + t["h"]
        assert not overlap, f"{name}: {t['name']} covers the view"
    assert info["touchAction"] == "none" and info["padTouchAction"] == "none", info
    assert "interactive-widget=resizes-content" in info["viewport"], info["viewport"]
    scale = c["w"] / 240
    print(f"  {name}: {mode}, canvas {c['w']:.0f}x{c['h']:.0f} (x{scale:.2f}), {len(info['targets'])} touch targets >= 48 px, no scroll")
    return info


def in_view(page: Page, selector: str, bottom: float) -> bool:
    b = page.locator(selector).bounding_box()
    return b is not None and b["y"] >= 0 and b["y"] + b["height"] <= bottom + 0.5


def touch_portrait(browser, origin: str, device: dict, village: Grid, room: Grid, shots: Path | None, watch) -> None:
    """A Pixel-class phone in portrait: tap to walk and use, the terminal with a soft keyboard,
    the D-pad, the use, back and menu buttons, and the controls setting."""
    ctx = browser.new_context(**device, locale="en-US")
    ctx.add_init_script(PAST_INTRO)
    # a phone that has seen "Rotate your phone" once (it asks once per device; mobile_terminal_smoke.py tests the card)
    ctx.add_init_script("try { localStorage.setItem('nines.termRotate', 'asked'); } catch (e) {}")
    ctx.add_init_script(FAKE_KEYBOARD)
    watch(ctx)
    page = ctx.new_page()
    page.goto(origin + BASE)
    page.wait_for_timeout(2500)
    check_layout(page, "Pixel 7 portrait", "portrait")
    if shots:
        page.screenshot(path=str(shots / "touch-portrait-village.png"))
    _, sx, sy = village.objects["player-start"]
    f = Touch(page, village, (sx, sy), "down")

    # tap to walk, then tap Ravi's laptop: the player walks up to it and the terminal opens
    _, lx, ly = village.objects["ravi-laptop"]
    spot, facing = approach(village, f.pos, "ravi-laptop")
    if not f.screen_xy((lx, ly)):
        f.tap_walk(spot)
    spot, facing = approach(village, f.pos, "ravi-laptop")
    f.tap_tile((lx, ly), len(village.path(f.pos, spot, FACINGS)) if f.pos != spot else 0)
    page.locator(".nt-overlay").wait_for(state="visible", timeout=5000)
    f.pos, f.facing = spot, facing
    print("  tap on Ravi's laptop: walked up to it, the terminal opened")
    vh = page.evaluate("innerHeight")

    # the terminal on a phone: input line and quick strip on screen, typing works
    assert in_view(page, ".nt-inputline", vh) and in_view(page, ".nt-quick", vh)
    run(page, "cat ci-last-run.log", "Tabs are not allowed")
    underscore_visible(page, "Pixel 7 portrait")

    # a keyboard that only shrinks the visual viewport (the overlay follows it)
    kb = round(vh * 0.55)
    page.evaluate(f"window.__keyboard({kb})")
    page.wait_for_timeout(300)
    assert in_view(page, ".nt-inputline", kb), page.locator(".nt-inputline").bounding_box()
    assert in_view(page, ".nt-quick", kb), page.locator(".nt-quick").bounding_box()
    if shots:
        # draw where the keyboard would be, for the picture only
        page.evaluate(
            f"""() => {{ const k = document.createElement('div'); k.id = 'fake-kb';
            k.textContent = 'soft keyboard ({vh - kb} px)';
            Object.assign(k.style, {{ position: 'fixed', left: 0, right: 0, top: '{kb}px', bottom: 0, zIndex: 99, background: '#b0b8b8', color: '#101820', font: '16px monospace', display: 'flex', alignItems: 'center', justifyContent: 'center' }});
            document.body.append(k); }}"""
        )
        page.screenshot(path=str(shots / "touch-terminal-keyboard.png"))
        page.evaluate("document.getElementById('fake-kb').remove()")
    # the quick strip scrolls sideways to its last key; a tap fills the input, focus stays put
    strip = page.locator(".nt-quick")
    assert strip.evaluate("el => el.scrollWidth > el.clientWidth"), "the strip is wider than a phone"
    page.locator(".nt-quick button", has_text="exit").scroll_into_view_if_needed()
    assert strip.evaluate("el => el.scrollLeft > 0") and in_view(page, ".nt-quick", kb)
    page.locator(".nt-quick button", has_text="git status").scroll_into_view_if_needed()
    f.button(".nt-quick button:has-text('git status')")
    assert page.locator(".nt-input").input_value() == "git status", page.locator(".nt-input").input_value()
    page.evaluate("window.__keyboard(null)")

    # a keyboard that shrinks the page itself (Chrome with interactive-widget=resizes-content)
    size = page.viewport_size
    page.set_viewport_size({"width": size["width"], "height": kb})
    page.wait_for_timeout(400)
    assert in_view(page, ".nt-inputline", kb) and in_view(page, ".nt-quick", kb)
    page.keyboard.press("Enter")
    page.wait_for_function("() => document.querySelector('.nt-screen .xterm-rows').innerText.includes('$ git status')", timeout=5000)
    page.set_viewport_size(size)
    page.wait_for_timeout(400)
    print(f"  soft keyboard ({vh - kb} px, both kinds): input line and quick strip stay above it")
    phone_editors(page, f, vh, shots)
    f.button(".nt-close")
    # there is work on this machine: "Leave? Your work is kept." asks first
    page.locator(".nt-dialog .nt-primary").wait_for(state="visible", timeout=5000)
    f.button(".nt-dialog .nt-primary")
    page.locator(".nt-overlay").wait_for(state="detached", timeout=5000)
    page.wait_for_timeout(500)

    # the D-pad walks to the data centre door; the room has its top wall in view under the HUD
    _, dx, dy = village.objects["server-room-door"]
    f.dpad(village.path(f.pos, (dx, dy)))
    page.wait_for_function("() => JSON.parse(localStorage.getItem('nines.save')).game.player.map === 'server-room'", timeout=5000)
    page.wait_for_timeout(500)
    print("  the D-pad walked to the door: in the server room")
    if shots:
        page.screenshot(path=str(shots / "touch-portrait-server-room.png"))
    f.grid, f.pos, f.facing = room, room.objects["entrance"][1:], "up"
    spot, facing = room.stand_by("rack-web-01", f.pos)
    f.dpad(room.path(f.pos, spot))
    if f.facing != facing:
        x, y = f.centre(f".tc-{facing}")
        f.hold(x, y, 30)
        page.wait_for_timeout(200)
    f.button(".tc-use")
    page.locator(".nt-overlay").wait_for(state="visible", timeout=5000)
    print("  the use button opened the rack's terminal")
    f.button(".nt-close")
    page.locator(".nt-overlay").wait_for(state="detached", timeout=5000)
    page.wait_for_timeout(500)

    # the menu button, the D-pad and the use button change the controls setting; back closes
    f.button(".tc-menu")
    for key in menu_keys("controls"):  # grouped: down to Settings, A opens it, down to Controls
        f.button({"ArrowDown": ".tc-down", "ArrowRight": ".tc-use"}[key])
    f.button(".tc-use")
    assert page.evaluate("localStorage.getItem('nines.controls')") == "on"
    f.button(".tc-use")
    assert page.evaluate("localStorage.getItem('nines.controls')") == "off"
    assert not layout_info(page)["controls"], "the setting 'off' hides the controls"
    page.keyboard.press("Enter")  # the keyboard still works the menu: back to auto
    page.wait_for_timeout(300)
    assert page.evaluate("localStorage.getItem('nines.controls')") == "auto"
    assert layout_info(page)["controls"], "auto shows them again on a touch screen"
    for _ in range(menu_escapes("controls")):  # grouped: back to the first page, then closed
        f.button(".tc-back")
        page.wait_for_timeout(300)
    # the menu is closed: the use button reaches the world again and opens the rack
    f.button(".tc-use")
    page.locator(".nt-overlay").wait_for(state="visible", timeout=5000)
    f.button(".nt-close")
    page.locator(".nt-overlay").wait_for(state="detached", timeout=5000)
    print("  menu, D-pad, use and back: the controls setting cycles auto, on, off, auto")
    ctx.close()


def soft_type(page: Page, text: str) -> None:
    """An Android soft keyboard: no key names, only input events, one character at a time."""
    for ch in text:
        page.keyboard.insert_text(ch)
        page.wait_for_timeout(15)


def phone_editors(page: Page, f: "Touch", vh: int, shots: Path | None = None) -> None:
    """vim and nano with a soft keyboard: text arrives as input events, Esc and Ctrl come from
    the editor's key strip."""
    run(page, "sudo apt install -y vim", "Setting up vim")
    input_ready(page)
    run(page, "vim phone.txt")
    page.locator(".nt-modal").wait_for(state="visible")
    assert in_view(page, ".nt-mstrip", vh), page.locator(".nt-mstrip").bounding_box()
    soft_type(page, "i")
    assert "-- INSERT --" in vim_status(page), vim_status(page)
    soft_type(page, "typed on a phone")
    if shots:
        page.screenshot(path=str(shots / "touch-vim.png"))
    f.button(".nt-esc")
    assert "INSERT" not in vim_status(page), vim_status(page)
    soft_type(page, ":wq")
    assert vim_status(page).startswith(":wq"), vim_status(page)
    soft_type(page, "\n")
    page.locator(".nt-modal").wait_for(state="hidden")
    run(page, "cat phone.txt", "typed on a phone")
    print("  vim with a soft keyboard: i, text, the on-screen Esc, :wq")
    run(page, "nano phone2.txt")
    page.locator(".nt-modal").wait_for(state="visible")
    assert "^X Exit" in page.locator(".nt-mbar").inner_text(), page.locator(".nt-mbar").inner_text()
    soft_type(page, "hello nano")
    if shots:
        page.screenshot(path=str(shots / "touch-nano.png"))
    f.button(".nt-ctrl")
    soft_type(page, "o")
    assert "File Name to Write" in vim_status(page), vim_status(page)
    soft_type(page, "\n")
    assert "Wrote 1 line" in vim_status(page), vim_status(page)
    f.button(".nt-mshort:has-text('Exit')")
    page.locator(".nt-modal").wait_for(state="hidden")
    run(page, "cat phone2.txt", "hello nano")
    print("  nano with a soft keyboard: the Ctrl key, ^O, and the shortcut bar's Exit")


def touch_landscape(browser, origin: str, device: dict, village: Grid, room: Grid, shots: Path | None, watch) -> None:
    ctx = browser.new_context(**device, locale="en-US")
    ctx.add_init_script(PAST_INTRO)
    # a phone that has seen "Rotate your phone" once (it asks once per device; mobile_terminal_smoke.py tests the card)
    ctx.add_init_script("try { localStorage.setItem('nines.termRotate', 'asked'); } catch (e) {}")
    watch(ctx)
    page = ctx.new_page()
    page.goto(origin + BASE)
    page.wait_for_timeout(2500)
    info = check_layout(page, "Pixel 7 landscape", "landscape")
    assert info["canvas"]["w"] == 480, "a whole-number scale (x2) between the controls"
    _, sx, sy = village.objects["player-start"]
    f = Touch(page, village, (sx, sy), "down")
    # tap to walk all the way to the data centre door
    _, dx, dy = village.objects["server-room-door"]
    f.tap_walk((dx, dy))
    page.wait_for_function("() => JSON.parse(localStorage.getItem('nines.save')).game.player.map === 'server-room'", timeout=5000)
    page.wait_for_timeout(600)
    print("  tap to walk: in the server room")
    if shots:
        page.screenshot(path=str(shots / "touch-landscape.png"))
    ctx.close()


def touch_layout_only(browser, origin: str, name: str, device: dict, mode: str, shot: str, shots: Path | None, watch) -> None:
    ctx = browser.new_context(**device, locale="en-US")
    ctx.add_init_script(PAST_INTRO)
    # a phone that has seen "Rotate your phone" once (it asks once per device; mobile_terminal_smoke.py tests the card)
    ctx.add_init_script("try { localStorage.setItem('nines.termRotate', 'asked'); } catch (e) {}")
    watch(ctx)
    page = ctx.new_page()
    page.goto(origin + BASE)
    page.wait_for_timeout(2500)
    check_layout(page, name, mode)
    # a D-pad press in the world does not scroll or zoom the page
    Touch(page, Grid("junior-village"), (0, 0), "down").button(".tc-up")
    assert page.evaluate("[scrollX, scrollY, visualViewport.scale]") == [0, 0, 1]
    if shots:
        page.screenshot(path=str(shots / shot))
    ctx.close()


# ---------------------------------------------------------------- main

def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--shots", type=Path, default=None, help="write screenshots here")
    ap.add_argument("--only", choices=["desktop", "touch"], default=None, help="run one part")
    args = ap.parse_args()
    if args.shots:
        args.shots.mkdir(parents=True, exist_ok=True)
    if not (DIST / "index.html").exists():
        print("dist/ is missing: run npm run build first", file=sys.stderr)
        return 2

    httpd, origin = serve()
    outside: list[str] = []
    failed: list[str] = []
    errors: list[str] = []
    village = Grid("junior-village")
    room = Grid("server-room")
    t0 = time.time()

    def watch(ctx) -> None:
        """Every request of the context (pages and the service worker) stays on the origin."""

        def on_request(req) -> None:
            u = req.url
            if not (u.startswith(origin + "/") or u.startswith("data:") or u.startswith("blob:")):
                outside.append(u)

        ctx.on("request", on_request)
        def on_failed(req) -> None:
            # Offline, the service worker first asks the network for the page itself (network
            # first for navigations) and answers from its cache when that fails: that one failure
            # is the design, not a broken file. The menu's two documents load in a frame, which is a
            # navigation as well. Any other failure counts.
            pages = {origin + BASE, origin + BASE + "licenses.html", origin + BASE + "privacy.html"}
            if req.service_worker is not None and req.url in pages and "INTERNET_DISCONNECTED" in (req.failure or ""):
                return
            failed.append(f"{req.url} ({req.failure})")

        ctx.on("requestfailed", on_failed)
        ctx.on("page", lambda pg: pg.on("pageerror", lambda e: errors.append(str(e))))

    with sync_playwright() as pw:
        exe = os.environ.get("CHROME")
        browser = pw.chromium.launch(**({"executable_path": exe} if exe else {}), args=["--disable-gpu"])

        if args.only in (None, "desktop"):
            # Desktop: load once, let the service worker keep the files, go offline, reload, and
            # play everything with the network off.
            print("desktop, offline after the first load")
            ctx = browser.new_context(viewport={"width": 1280, "height": 800}, locale="en-US")
            ctx.add_init_script(PAST_INTRO)
            # the dev-only list of commands no machine has (src/sim/unknown.ts), printed at the end
            ctx.add_init_script("try { localStorage.setItem('nines.debug', '1') } catch (e) {}")
            watch(ctx)
            page = ctx.new_page()
            page.goto(origin + BASE)
            page.wait_for_function("() => navigator.serviceWorker && navigator.serviceWorker.controller !== null", timeout=15000)
            cached = page.evaluate("async () => (await (await caches.open((await caches.keys()).find(k => k.startsWith('nines:')))).keys()).length")
            files = (DIST / "sw.js").read_text().split("const FILES = ", 1)[1].split(";", 1)[0]
            assert cached == len(json.loads(files)), f"the service worker keeps every built file: {cached} cached"
            ctx.set_offline(True)
            served = len(Handler.served)
            page.reload()
            page.wait_for_timeout(2500)  # boot: textures, maps, the world
            assert page.evaluate("navigator.onLine") is False
            info = layout_info(page)
            assert info["mode"] == "plain" and not info["controls"], info
            assert (info["canvas"]["w"], info["canvas"]["h"]) == (960, 688), f"a sharp x4 canvas on 1280x800: {info['canvas']}"
            print(f"  offline: reloaded from the service worker's cache ({cached} files), canvas x4, no touch controls")
            try:
                play(page, village, room, args.shots)
                # with the network off nothing reached the server: every file came from the cache
                # The browser itself checks for a new sw.js on navigation (the service worker
                # update check, same origin, outside the page). Playwright's offline switch does
                # not reach that check; on a real offline device it simply fails. Nothing else
                # may reach the server.
                unknown = page.evaluate("() => (globalThis.ninesUnknownCommands ? globalThis.ninesUnknownCommands() : null)")
                assert unknown is not None, "the debug list of unknown commands is reachable"
                print(f"  unknown commands typed in this run: {unknown or 'none'}")
                late = [u for u in Handler.served[served:] if u != BASE + "sw.js"]
                assert not late, f"requests reached the server while offline: {late}"
                print("  offline: no request reached the server during the whole play")
            except Exception:
                if args.shots:
                    page.screenshot(path=str(args.shots / "failure.png"))
                    print("terminal text at failure:\n" + (term_text(page) if page.locator(".nt-screen").count() else "(no terminal)"))
                raise
            ctx.close()

        if args.only in (None, "touch"):
            phone = pw.devices["Pixel 7"]
            print("touch: Pixel 7 portrait")
            touch_portrait(browser, origin, phone, village, room, args.shots, watch)
            print("touch: Pixel 7 landscape")
            touch_landscape(browser, origin, pw.devices["Pixel 7 landscape"], village, room, args.shots, watch)
            print("touch: a small phone and a tablet")
            small = {"viewport": {"width": 360, "height": 640}, "device_scale_factor": 2, "is_mobile": True, "has_touch": True, "user_agent": phone["user_agent"]}
            touch_layout_only(browser, origin, "360x640 phone", small, "portrait", "touch-small-phone.png", args.shots, watch)
            touch_layout_only(browser, origin, "tablet portrait", pw.devices["Galaxy Tab S4"], "portrait", "touch-tablet.png", args.shots, watch)
            touch_layout_only(browser, origin, "tablet landscape", pw.devices["Galaxy Tab S4 landscape"], "landscape", "touch-tablet-landscape.png", args.shots, watch)
        browser.close()
    httpd.shutdown()

    print(f"requests outside {origin}: {len(outside)}")
    for u in outside:
        print("  " + u)
    print(f"failed requests: {len(failed)}")
    for u in failed:
        print("  " + u)
    for e in errors:
        print("page error: " + e)
    print(f"took {time.time() - t0:.0f}s")
    return 1 if outside or failed or errors else 0


if __name__ == "__main__":
    sys.exit(main())
