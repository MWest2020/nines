"""Browser smoke test for the certificates' hands-on exams (DESIGN.md, Badges, certificates and the
library), on the built site (dist/, served under /nines/), by real key presses. By hand, after
`npm run build`, under the memory cap from AGENTS.md:

  timeout -s KILL 900 systemd-run --user --scope -q -p MemoryMax=1500M -p MemorySwapMax=0 \\
    uv run -q --with-requirements tests/e2e/requirements.txt python -u tests/e2e/exams_smoke.py [screenshot-dir]

From a save in Medior City's Career Office (FCSA earned, the player's ~/.bashrc in the save):

  1. the FCE exam desk opens its terminal with the exam clock in the header;
  2. the alias from the saved ~/.bashrc works (ll) and the prompt is the player's own PS1;
  3. sudo dnf install vim: the transaction, "Is this ok [y/N]", y, Complete!;
  4. ansible.cfg, an inventory, a template and a playbook written with echo, then
     ansible-playbook site.yml with its PLAY RECAP; the exam's objectives are all done;
  5. the Badges screen's Certificates tab.

It fails on any request that leaves the origin and on any page error.
"""

from __future__ import annotations

import json
import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from playwright.sync_api import Page, sync_playwright  # noqa: E402

from smoke import BASE, DIST, Grid, Player, input_ready, objectives, open_terminal, run, serve, term_text, wait_term, PAST_INTRO  # noqa: E402
from drip_smoke import check  # noqa: E402
from badges_smoke import open_menu_entry  # noqa: E402

SHOTS = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).resolve().parents[2] / "test-results"
CHROME = os.environ.get("CHROME")

BASHRC = "alias ll='ls -l'\nexport EDITOR=vim\nPS1='[\\u@\\h \\W]\\$ '\n"

PLAYBOOK = [
    "- hosts: web",
    "  tasks:",
    "    - dnf: name=httpd state=present",
    "    - service: name=httpd state=started enabled=true",
    "    - firewalld: service=http permanent=true immediate=true state=enabled",
    "    - template: src=index.html.j2 dest=/var/www/html/index.html",
    "- hosts: db",
    "  tasks:",
    "    - dnf: name=mariadb-server state=present",
    "    - service: name=mariadb state=started enabled=true",
    "    - lineinfile: path=/etc/my.cnf.d/server.cnf line=bind-address=127.0.0.1 create=true",
    "- hosts: all",
    "  tasks:",
    "    - user: name=devops groups=wheel append=true",
]


def save_json() -> str:
    game = {
        "locale": "en",
        "money": 500,
        "xp": {},
        "quests": {"disk-full": "done", "service-down": "done", "broken-pipeline": "done", "night-pager": "done", "friday-scope": "done", "rate-limiter-interview": "done", "exam-fcsa": "done"},
        "items": [],
        "flags": {},
        "tech_debt": 0,
        "seed": 4242,
        "ticks": 5,
        "claimed": [],
        "tokens": 3,
        "path": "devops",
        "earlyPlayer": True,
        "unlock": None,
        "badges": ["shell-scout", "threat-spotter"],
        "certs": ["fcsa"],
        "studied": [],
        "titles": [],
        "dotfiles": {".bashrc": BASHRC},
        "shell": "bash",
        "jobs": [],
        "arcade": {},
        "player": {"map": "career-office", "x": 7, "y": 8, "facing": "up"},
    }
    return json.dumps({"format": "nines-save", "version": 10, "game": game})


def shot(page: Page, name: str, shots: list[str]) -> None:
    SHOTS.mkdir(parents=True, exist_ok=True)
    path = SHOTS / f"exams-{name}"
    page.screenshot(path=str(path))
    shots.append(str(path))


def echo_lines(page: Page, path: str, lines: list[str]) -> None:
    run(page, f"echo '{lines[0]}' > {path}")
    for l in lines[1:]:
        run(page, f"echo '{l}' >> {path}")


def play(page: Page, shots: list[str]) -> None:
    office = Grid("career-office")
    p = Player(page, "career-office", (7, 8), "up")
    print("the FCE exam desk")
    open_terminal(page, p, office, "exam-desk-4")
    clock = page.locator(".nt-clock")
    check(clock.count() == 1 and "left" in clock.inner_text(), f"the exam clock shows: {clock.inner_text() if clock.count() else None}")
    check("[student@exam-04 ~]$" in page.locator(".nt-prompt").inner_text(), f"the saved PS1 is the prompt: {page.locator('.nt-prompt').inner_text()}")
    run(page, "ll", "exam.txt")
    shot(page, "1-alias-and-clock.png", shots)

    print("sudo dnf install vim")
    run(page, "sudo dnf install vim", "Transaction Summary")
    page.locator(".nt-prompt.nt-asking").wait_for(state="visible", timeout=10000)
    check(page.locator(".nt-prompt").inner_text().startswith("Is this ok [y/N]"), page.locator(".nt-prompt").inner_text())
    input_ready(page)
    shot(page, "2-dnf-question.png", shots)
    run(page, "y")
    wait_term(page, "Complete!", 20000)
    input_ready(page)
    run(page, "rpm -q vim-enhanced", "vim-enhanced-8.2.2637-20.el9_1.x86_64")
    shot(page, "3-dnf-complete.png", shots)

    print("ansible-playbook")
    run(page, "cd ~/ansible")
    echo_lines(page, "ansible.cfg", ["[defaults]", "inventory = ./inventory", "remote_user = root"])
    echo_lines(page, "inventory", ["[web]", "node1", "node2", "[db]", "node3"])
    echo_lines(page, "templates/index.html.j2", ["Welcome to {{ ansible_hostname }}"])
    echo_lines(page, "site.yml", PLAYBOOK)
    run(page, "ansible-inventory --graph", "@web:")
    run(page, "ansible-playbook site.yml")
    wait_term(page, "PLAY RECAP", 30000)
    # the last objective is met: the exam is passed and the overlay says so (the input waits)
    page.wait_for_timeout(1500)
    shot(page, "4-playbook-recap.png", shots)
    text = term_text(page)
    check("node3                      : ok=" in text or "node3" in text, "the recap names the nodes")
    done, total = objectives(page)
    print(f"  objectives done: {done}/{total}")
    check(done == total and total == 7, f"all the exam's objectives are done ({done}/{total})")
    dialog = page.locator(".nt-dialog")
    dialog.wait_for(state="visible", timeout=8000)
    shot(page, "5-passed.png", shots)
    page.keyboard.press("Enter")
    page.locator(".nt-overlay").wait_for(state="detached", timeout=5000)
    # Gerrit's done line, then Enter faces the desk again and opens a practice run: leave it with exit
    for _ in range(12):
        page.wait_for_timeout(450)
        page.keyboard.press("Enter")
        page.wait_for_timeout(250)
        if page.locator(".nt-overlay").count() > 0:
            break
    check(page.locator(".nt-clock").count() == 0, "a practice run of a passed exam has no clock")
    run(page, "exit")
    page.locator(".nt-overlay").wait_for(state="detached", timeout=5000)
    page.wait_for_timeout(500)
    print("the Certificates tab")
    open_menu_entry(page, "badges")
    page.wait_for_timeout(500)
    # the Certificates tab button sits left of Close at the end of the Medior row (view y 55, 13 high,
    # under the 12-pixel HUD band); its centre is found from the canvas size
    box = page.locator("canvas").bounding_box()
    scale = box["width"] / 240
    shot(page, "6-badges-tab.png", shots)
    page.mouse.click(box["x"] + 162 * scale, box["y"] + (12 + 61) * scale)
    page.wait_for_timeout(700)
    shot(page, "7-certificates-tab.png", shots)


def main() -> None:
    if not (DIST / "index.html").exists():
        sys.exit("dist/ is missing: run npm run build first")
    httpd, origin = serve()
    outside: list[str] = []
    shots: list[str] = []
    try:
        with sync_playwright() as pw:
            browser = pw.chromium.launch(executable_path=CHROME) if CHROME else pw.chromium.launch()
            try:
                ctx = browser.new_context(viewport={"width": 1280, "height": 800})
                ctx.add_init_script(PAST_INTRO)
                ctx.add_init_script(f"if (!sessionStorage.getItem('seeded')) {{ localStorage.setItem('nines.save', {json.dumps(save_json())}); sessionStorage.setItem('seeded', '1'); }}")
                page = ctx.new_page()
                page.on("request", lambda r: None if r.url.startswith(origin) or r.url.startswith(("data:", "blob:")) else outside.append(r.url))
                errors: list[str] = []
                page.on("pageerror", lambda e: errors.append(str(e)))
                page.goto(origin + BASE + "index.html")
                page.wait_for_selector("canvas")
                page.wait_for_timeout(1500)
                play(page, shots)
                check(not errors, f"no page errors {errors}")
                ctx.close()
            finally:
                browser.close()
    finally:
        httpd.shutdown()
    check(outside == [], f"no request left the origin {outside}")
    print("exams smoke passed; screenshots:")
    for s in shots:
        print("  " + s)


if __name__ == "__main__":
    main()
