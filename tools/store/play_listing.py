"""Nines' Google Play store listing texts: read them back, or push PLAY_STORE.md's texts.

The listing is the live store page for every track, production included (PLAY_STORE.md, Release,
step 6), so pushing it is Mark's call. This tool touches the listing TEXTS only: title, short and
full description for en-US and nl-NL, from PLAY_STORE.md's "English (en-US)" and "Nederlands
(nl-NL)" sections. It never uploads a bundle, never changes a track or a release, and leaves the
icon, the feature graphics, the screenshots and the contact details as they are.

  cd <repo> && uv run -q --with google-api-python-client --with google-auth python tools/store/play_listing.py [--read | --dry-run | --push]

--read (the default) reads the live listing and writes nothing. --dry-run prints what --push would
send. --push sends the texts in one edit (validate, commit) and then reads the listing back.
Every mode fails when a text names a price or an introductory-price claim (the listing must not:
PLAY_STORE.md, Introductory price), and --push also fails when the read-back differs from PLAY_STORE.md.

The service account is ~/.config/bubbels/play-service-account.json (PLAY_STORE.md, Release).
"""

from __future__ import annotations

import argparse
import os
import re
import sys
from pathlib import Path

PKG = "work.westerweel.nines"
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
LANGS = ("en-US", "nl-NL")
LIMITS = {"title": 30, "shortDescription": 80, "fullDescription": 4000}
# a price in any form: a currency sign or code before or after a number (with or without a space, any
# case), a number with euro/dollar/pound written out, or the old 4.99 / 4,99. The codes stand on their
# own (no letter next to them), so "deur 2", "kleur 1" or "2 European" is no price.
PRICE = re.compile(
    r"(?:[€$£]|(?<![A-Za-z])(?:EUR|USD|GBP)(?![A-Za-z]))[ \t]*\d"
    r"|\d[ \t]*(?:[€$£]|(?<![A-Za-z])(?:EUR|USD|GBP|euros?|dollars?|pounds?)(?![A-Za-z]))"
    r"|\b4[.,]99\b",
    re.I,
)
# nor a time-limited price claim (PLAY_STORE.md, Introductory price)
CLAIM = re.compile(r"introduct", re.I)


def section(md: str, head: str) -> str:
    """The text under the heading line `head`, up to the next heading of level 1 to 3."""
    m = re.search(rf"^{re.escape(head)}[ \t]*$", md, re.M)
    if not m:
        sys.exit(f"PLAY_STORE.md has no heading {head!r}: stop")
    j = re.compile(r"^#{1,3} ", re.M).search(md, m.end())
    return md[m.start(): j.start() if j else len(md)]


def found(pattern: str, text: str, what: str, flags: int = 0) -> str:
    m = re.search(pattern, text, flags)
    if not m:
        sys.exit(f"PLAY_STORE.md: {what} not found: stop")
    return m.group(1).strip()


def wanted() -> dict[str, dict[str, str]]:
    md = Path(ROOT, "PLAY_STORE.md").read_text(encoding="utf-8").replace("\r\n", "\n")
    en = section(md, "### English (en-US)")
    nl = section(md, "### Nederlands (nl-NL)")

    def full(text: str, lang: str) -> str:
        return found(r"```text\n(.*?)\n```", text, f"the {lang} full description (a ```text block)", re.S)

    def line(text: str, label: str) -> str:
        return found(rf"^\*\*{label}\*\* \([^)]*\): (.+)$", text, f"the line **{label}** (n of m): …", re.M)

    out = {
        "en-US": {"title": line(en, "Title"), "shortDescription": line(en, "Short description"), "fullDescription": full(en, "en-US")},
        # the Dutch title line carries a note in brackets after the title: the title is the brand line itself
        "nl-NL": {"title": re.sub(r"\s+\([^)]*\)$", "", line(nl, "Titel")).strip(), "shortDescription": line(nl, "Korte beschrijving"), "fullDescription": full(nl, "nl-NL")},
    }
    if out["nl-NL"]["title"] != out["en-US"]["title"]:
        sys.exit(f"the titles differ: {out['en-US']['title']!r} / {out['nl-NL']['title']!r}: stop")
    return out


def check(listings: dict[str, dict[str, str]], what: str) -> list[str]:
    problems = [f"{what}: no {lang} listing" for lang in LANGS if lang not in listings]
    for lang, body in listings.items():
        for key, limit in LIMITS.items():
            text = body.get(key) or ""
            if not text.strip() or len(text) > limit:
                problems.append(f"{what} {lang} {key}: {len(text)} characters (1 to {limit})")
            m = PRICE.search(text)
            if m:
                problems.append(f"{what} {lang} {key} names a price: ...{text[max(0, m.start() - 40): m.end() + 20]}...")
            if CLAIM.search(text):
                problems.append(f"{what} {lang} {key} makes an introductory-price claim")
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
        try:
            edits.delete(packageName=PKG, editId=edit).execute()  # a read-only edit: never committed
        except Exception as e:  # noqa: BLE001 - an unused edit expires by itself; keep the first error
            print(f"warning: could not discard read edit {edit}: {e}")
    return {r["language"]: {k: r.get(k, "") for k in LIMITS} for r in rows}


def show(listings: dict[str, dict[str, str]], whole: bool = False) -> None:
    for lang, body in sorted(listings.items()):
        print(f"== {lang}")
        print("title:", body.get("title"))
        print("short:", body.get("shortDescription"))
        full = (body.get("fullDescription") or "").strip()
        if whole:
            print(f"full ({len(full)} characters):\n{full}")
        else:
            print("full:", len(full), "characters; last paragraph:", full.split("\n")[-1])


def main() -> int:
    ap = argparse.ArgumentParser(description="Nines' Play listing texts: read them, or push PLAY_STORE.md's.")
    one = ap.add_mutually_exclusive_group()
    one.add_argument("--read", action="store_const", const="--read", dest="mode", help="read the live texts (the default)")
    one.add_argument("--dry-run", action="store_const", const="--dry-run", dest="mode", help="show what --push would send")
    one.add_argument("--push", action="store_const", const="--push", dest="mode", help="send the texts, then read them back")
    mode = ap.parse_args().mode or "--read"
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
    show(texts, whole=mode == "--dry-run")
    if mode == "--dry-run":
        print("dry run: nothing sent")
        return 0

    from googleapiclient.errors import HttpError

    edits = service()
    edit = edits.insert(packageName=PKG, body={}).execute()["id"]
    committed = False
    try:
        print("edit", edit, "(listing texts only: no bundle, no track, no images)")
        for lang, body in texts.items():
            # patch: only these three fields; anything else on the listing (the video) stays.
            # Both languages exist on Play already (patch does not create a language).
            edits.listings().patch(packageName=PKG, editId=edit, language=lang, body={"language": lang, **body}).execute()
            print("listing", lang, "set")
        edits.validate(packageName=PKG, editId=edit).execute()
        print("validated")
        # never cancel a submission that is in Google's review: the API's default for a commit is
        # CANCEL_IN_REVIEW_AND_SUBMIT, which would pull it out of review and resubmit it with this edit
        res = edits.commit(packageName=PKG, editId=edit, changesInReviewBehavior="ERROR_IF_IN_REVIEW").execute()
        committed = True
        print("COMMITTED edit", res.get("id"))
    except HttpError as e:
        print("PLAY REFUSED:", e.resp.status, e.content.decode("utf-8", "replace"))
        if b"review" in e.content.lower():
            print("changes are in Google's review: nothing committed; run again once the review is done")
        return 1
    finally:
        if not committed:  # any failure, also a timeout or Ctrl-C: nothing of this edit goes live
            try:
                edits.delete(packageName=PKG, editId=edit).execute()
                print("edit discarded")
            except Exception as e:  # noqa: BLE001
                print(f"warning: could not discard edit {edit} (it expires unused): {e}")

    live = read_live(edits)
    print("read back:")
    show(live)
    problems = check(live, "live")
    for lang, body in texts.items():
        for key, text in body.items():
            if (live.get(lang, {}).get(key) or "").strip() != text:
                problems.append(f"live {lang} {key} differs from PLAY_STORE.md")
    for p in problems:
        print("PROBLEM:", p)
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main())
