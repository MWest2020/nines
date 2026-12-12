"""Browser smoke test for the chaos shift (content/quests/chaos-shift, DESIGN.md, The chaos shift),
on a new game in the built dist/, through the hidden test route:

  1. Test route, Practice run: Chaos shift opens noc-01 with the Shift panel at minute 0;
  2. the pager speaks after minute 2 (worker-1 NotReady); the panel shows track down;
  3. the whole solution is typed; the win card carries the shift score;
  4. the save's progress is as it was.

Run locally (not in CI), under the memory cap from AGENTS.md, after a build with the test route
(docs/how-to/test-route.md: NINES_TEST_ROUTE=on NINES_VERSION_CODE=1 npm run build; never ship it):

  timeout -s KILL 900 systemd-run --user --scope -q -p MemoryMax=1500M -p MemorySwapMax=0 \\
    uv run -q --with-requirements tests/e2e/requirements.txt python -u tests/e2e/chaos_smoke.py [screenshot-dir]
"""

from __future__ import annotations

import os
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from playwright.sync_api import Page, sync_playwright  # noqa: E402

from smoke import BASE, ROOT, run, serve, tester_yaml, PAST_INTRO  # noqa: E402
from tester_smoke import hold, open_menu, route_row, save  # noqa: E402

SHOTS = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "test-results"
PAGE_SIZE = 6

SOLUTION = [
    "cat ~/handover.txt",
    "kubectl get pods -n parcels -o wide",
    "kubectl drain worker-1 --ignore-daemonsets",
    "kubectl get pods -n parcels",
    "kubectl describe pods -n parcels",
    "sed -i 's/memory: 256Mi/memory: 512Mi/' ~/track-k8s/deployment.yaml",
    "kubectl apply -f ~/track-k8s/deployment.yaml",
    "kubectl get pods -n parcels",
    "kubectl rollout undo deployment/track -n parcels",
    "kubectl get endpoints -n parcels",
    "kubectl get pods -n parcels",
    "kubectl get endpoints -n parcels",
]


def route_index(entry: str) -> int:
    text = tester_yaml()
    head, tail = text.split("\nfeatures:")
    ids = re.findall(r"^  - \{id: ([a-z0-9-]+),", head, re.M) + re.findall(r"^  - \{id: ([a-z0-9-]+),", tail, re.M)
    return ids.index(entry)


def pick(page: Page, entry: str) -> None:
    open_menu(page)
    route_row(page)
    i = route_index(entry)
    for _ in range(i // PAGE_SIZE):
        for _ in range(PAGE_SIZE):
            page.keyboard.press("ArrowDown")
            page.wait_for_timeout(100)
        page.keyboard.press("Enter")
        page.wait_for_timeout(400)
    for _ in range(i % PAGE_SIZE):
        page.keyboard.press("ArrowDown")
        page.wait_for_timeout(100)
    page.keyboard.press("Enter")


def dismiss_pager(page: Page) -> str:
    """Read and close any dialogue the last command raised (the pager); returns its text."""
    dialog = page.locator(".nt-dialog")
    said = ""
    for _ in range(4):
        if not dialog.is_visible():
            break
        said += dialog.inner_text() + "\n"
        if dialog.locator(".nt-banner").count() > 0:
            break
        dialog.locator("button.nt-primary").click()
        page.wait_for_timeout(200)
    return said


def main() -> int:
    if not (ROOT / "dist" / "index.html").exists():
        print("dist/ is missing: run npm run build first", file=sys.stderr)
        return 2
    SHOTS.mkdir(parents=True, exist_ok=True)
    httpd, origin = serve()
    errors: list[str] = []
    with sync_playwright() as pw:
        exe = os.environ.get("CHROME")
        browser = pw.chromium.launch(**({"executable_path": exe} if exe else {}), args=["--disable-gpu"])
        ctx = browser.new_context(viewport={"width": 1280, "height": 800}, locale="en-US")
        ctx.add_init_script(PAST_INTRO)
        page = ctx.new_page()
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.goto(origin + BASE)
        page.wait_for_timeout(2500)
        open_menu(page)
        hold(page, 176, 6, 1300)
        assert page.evaluate("() => localStorage.getItem('nines.tester')") == "1", "the route is on"
        page.keyboard.press("Escape")
        page.wait_for_timeout(300)

        # 1. the route's row opens the NOC desk with the shift panel
        pick(page, "chaos-shift")
        page.wait_for_selector(".nt-overlay", timeout=8000)
        panel = page.locator(".nt-shift")
        assert "Minute 0 of 12" in panel.inner_text(), panel.inner_text()
        print("  Practice run: Chaos shift opens noc-01 at minute 0")

        # 2. the pager after minute 2
        pager = ""
        for line in SOLUTION[:2]:
            run(page, line)
            pager += dismiss_pager(page)
        assert "worker-1 stopped reporting" in pager, pager
        assert "0 of 3 endpoints" in panel.inner_text(), panel.inner_text()
        page.screenshot(path=str(SHOTS / "chaos-node-down.png"))
        print("  after minute 2 the pager: worker-1 NotReady; track down in the panel")

        # 3. the rest of the solution, then the win card
        for line in SOLUTION[2:]:
            run(page, line)
            pager += dismiss_pager(page)
        assert "keep restarting" in pager and "4.2.0-rc1" in pager, pager
        dialog = page.locator(".nt-dialog")
        dialog.wait_for(state="visible", timeout=5000)
        text = dialog.inner_text()
        assert "Shift score: track had endpoints 11 of 12 minutes (92%)" in text, text
        page.screenshot(path=str(SHOTS / "chaos-won.png"))
        dialog.locator("button.nt-primary").click()
        page.locator(".nt-overlay").wait_for(state="detached", timeout=5000)
        page.wait_for_timeout(400)
        print("  won at minute 12: Shift score: track had endpoints 11 of 12 minutes (92%)")

        # 4. progress as it was
        g = (save(page) or {}).get("game", {})
        assert g.get("quests", {}) == {}, g.get("quests")
        assert not errors, errors
        browser.close()
    httpd.shutdown()
    print("chaos smoke: ok")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
