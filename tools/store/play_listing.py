"""Nines' Google Play store listing texts: read them back, or push PLAY_STORE.md's texts.

The listing is the live store page for every track, production included (PLAY_STORE.md, Release,
step 6), so pushing it is Mark's call. This tool touches the listing TEXTS only: title, short and
full description for en-US and nl-NL, from PLAY_STORE.md's "English (en-US)" and "Nederlands
(nl-NL)" sections. It never uploads a bundle, never changes a track or a release, and leaves the
icon, the feature graphics, the screenshots and the contact details as they are.

  cd <repo> && uv run -q --with google-api-python-client --with google-auth python tools/store/play_listing.py [--read | --dry-run | --push]

--read (the default) reads the live listing and writes nothing. --dry-run prints what --push would
send. --push sends the texts in one edit (validate, commit) and then reads the listing back.
Every mode fails when a text names a price (the listing must not: PLAY_STORE.md, Introductory
price), and --push also fails when the read-back differs from PLAY_STORE.md.

The service account is ~/.config/bubbels/play-service-account.json (PLAY_STORE.md, Release).
"""

from __future__ import annotations

import os
import re
import sys

PKG = "work.westerweel.nines"
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
LIMITS = {"title": 30, "shortDescription": 80, "fullDescription": 4000}
# a price in any form: a currency sign or code next to a number, or the old 4.99 / 4,99
PRICE = re.compile(r"(€|EUR|US\$|\$|£)\s?\d|\d\s?(€|EUR)\b|\b4[.,]99\b", re.I)


def section(md: str, head: str) -> str:
    i = md.index(head)
    j = md.find("\n### ", i + len(head))
    return md[i: j if j > 0 else len(md)]


def wanted() -> dict[str, dict[str, str]]:
    md = open(os.path.join(ROOT, "PLAY_STORE.md"), encoding="utf-8").read()
    en = section(md, "### English (en-US)")
    nl = section(md, "### Nederlands (nl-NL)")

    def full(text: str) -> str:
        return re.search(r"```text\n(.*?)\n```", text, re.S).group(1).strip()

    def line(text: str, label: str) -> str:
        return re.search(rf"\*\*{label}\*\* \([^)]*\): (.+)", text).group(1).strip()

    out = {
        "en-US": {"title": line(en, "Title"), "shortDescription": line(en, "Short description"), "fullDescription": full(en)},
        # the Dutch title line carries a note after the title: the title is the brand line itself
        "nl-NL": {"title": line(nl, "Titel").split(" (")[0], "shortDescription": line(nl, "Korte beschrijving"), "fullDescription": full(nl)},
    }
    if out["nl-NL"]["title"] != out["en-US"]["title"]:
        sys.exit(f"the titles differ: {out['en-US']['title']!r} / {out['nl-NL']['title']!r}: stop")
    return out


def check(listings: dict[str, dict[str, str]], what: str) -> list[str]:
    problems = []
    for lang, body in listings.items():
        for key, limit in LIMITS.items():
            text = body.get(key) or ""
            if not text or len(text) > limit:
                problems.append(f"{what} {lang} {key}: {len(text)} characters (1 to {limit})")
            m = PRICE.search(text)
            if m:
                problems.append(f"{what} {lang} {key} names a price: ...{text[max(0, m.start() - 40): m.end() + 20]}...")
    return problems


def service():
    from google.oauth2 import service_account
    from googleapiclient.discovery import build

    creds = service_account.Credentials.from_service_account_file(
        os.path.expanduser("~/.config/bubbels/play-service-account.json"),
        scopes=["https://www.googleapis.com/auth/androidpublisher"])
    return build("androidpublisher", "v3", credentials=creds, cache_discovery=False).edits()


def read_live(edits) -> dict[str, dict[str, str]]:
    edit = edits.insert(packageName=PKG, body={}).execute()["id"]
    try:
        rows = edits.listings().list(packageName=PKG, editId=edit).execute().get("listings", [])
    finally:
        edits.delete(packageName=PKG, editId=edit).execute()  # a read-only edit: never committed
    return {r["language"]: {k: r.get(k, "") for k in LIMITS} for r in rows}


def show(listings: dict[str, dict[str, str]]) -> None:
    for lang, body in sorted(listings.items()):
        print(f"== {lang}")
        print("title:", body.get("title"))
        print("short:", body.get("shortDescription"))
        last = (body.get("fullDescription") or "").strip().split("\n")[-1]
        print("full:", len(body.get("fullDescription") or ""), "characters; last paragraph:", last)


def main() -> int:
    mode = next((a for a in sys.argv[1:] if a in ("--read", "--dry-run", "--push")), "--read")
    if mode == "--read":
        live = read_live(service())
        show(live)
        problems = check(live, "live")
        for p in problems:
            print("PROBLEM:", p)
        return 1 if problems else 0

    texts = wanted()
    problems = check(texts, "PLAY_STORE.md")
    if problems:
        for p in problems:
            print("PROBLEM:", p)
        return 1
    show(texts)
    if mode == "--dry-run":
        print("dry run: nothing sent")
        return 0

    from googleapiclient.errors import HttpError

    edits = service()
    edit = edits.insert(packageName=PKG, body={}).execute()["id"]
    print("edit", edit, "(listing texts only: no bundle, no track, no images)")
    try:
        for lang, body in texts.items():
            # patch: only these three fields; anything else on the listing (the video) stays
            edits.listings().patch(packageName=PKG, editId=edit, language=lang, body={"language": lang, **body}).execute()
            print("listing", lang, "set")
        edits.validate(packageName=PKG, editId=edit).execute()
        print("validated")
        print("COMMITTED edit", edits.commit(packageName=PKG, editId=edit).execute().get("id"))
    except HttpError as e:
        print("PLAY REFUSED:", e.resp.status, e.content.decode("utf-8", "replace"))
        try:
            edits.delete(packageName=PKG, editId=edit).execute()
            print("edit discarded")
        except HttpError:
            pass
        return 1

    live = read_live(edits)
    print("read back:")
    show(live)
    problems = check(live, "live")
    for lang, body in texts.items():
        for key, text in body.items():
            if live.get(lang, {}).get(key, "").strip() != text:
                problems.append(f"live {lang} {key} differs from PLAY_STORE.md")
    for p in problems:
        print("PROBLEM:", p)
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main())
