"""Nines' Google Play phone screenshots: compare them with store/screenshots/, or replace them.

The screenshots are part of the store listing, the live store page for every track, production
included (PLAY_STORE.md, Release, step 6), so replacing them is Mark's call. This tool touches the
phone screenshots of en-US and nl-NL only, from store/screenshots/en/ and store/screenshots/nl/
(every *.png, in name order). It never uploads a bundle, never changes a track, a release or a
price, and leaves the icon, the feature graphics and the contact details as they are. With
--with-texts the same edit also carries the listing texts of PLAY_STORE.md (tools/store/play_listing.py).

  cd <repo> && uv run -q --with google-api-python-client --with google-auth python tools/store/play_images.py [--commit] [--with-texts]

Without --commit (the default) it is a dry run: it checks the files, reads the live screenshots in
an edit that is discarded, and prints what would change. --commit replaces them in one edit: per
language edits.images.deleteall, then edits.images.upload of each file in order, each upload
checked against the file's sha256 (Play's sha256 is that of the bytes sent). Before the commit it
checks that the edit's tracks are what they were when the edit opened, and it commits with
changesInReviewBehavior=ERROR_IF_IN_REVIEW, so it never cancels a submission in Google's review; after the commit it reads
back the screenshots (count, order, sha256) and the tracks, and fails when either differs.

The service account is ~/.config/bubbels/play-service-account.json (PLAY_STORE.md, Release).
"""

from __future__ import annotations

import argparse
import hashlib
import os
import struct
import sys
from pathlib import Path

PKG = "work.westerweel.nines"
ROOT = Path(__file__).resolve().parents[2]
DIRS = {"en-US": ROOT / "store" / "screenshots" / "en", "nl-NL": ROOT / "store" / "screenshots" / "nl"}
KIND = "phoneScreenshots"
MAX_SHOTS = 8  # Play's limit for phone screenshots per language


def sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def png_size(path: Path) -> tuple[int, int]:
    head = path.read_bytes()[:24]
    if head[:8] != b"\x89PNG\r\n\x1a\n" or head[12:16] != b"IHDR":
        sys.exit(f"{path}: not a PNG: stop")
    return struct.unpack(">II", head[16:24])


def local() -> dict[str, list[tuple[Path, str]]]:
    """The files per language, in name order, with their sha256; exits on anything Play would refuse."""
    out: dict[str, list[tuple[Path, str]]] = {}
    problems = []
    for lang, d in DIRS.items():
        files = sorted(d.glob("*.png"))
        if not 2 <= len(files) <= MAX_SHOTS:
            problems.append(f"{d}: {len(files)} PNG files (2 to {MAX_SHOTS})")
        for f in files:
            w, h = png_size(f)
            # Play: each side 320 to 3840 px, the long side at most twice the short one
            if not (320 <= min(w, h) and max(w, h) <= 3840 and max(w, h) <= 2 * min(w, h)):
                problems.append(f"{f}: {w} x {h} is outside Play's phone screenshot rules")
            if f.stat().st_size > 8 * 1024 * 1024:
                problems.append(f"{f}: larger than 8 MB")
        out[lang] = [(f, sha256(f)) for f in files]
    if [p.name for p, _ in out["en-US"]] != [p.name for p, _ in out["nl-NL"]]:
        problems.append("store/screenshots/en and nl do not hold the same file names")
    for p in problems:
        print("PROBLEM:", p)
    if problems:
        sys.exit(1)
    return out


def service():
    from google.oauth2 import service_account
    from googleapiclient.discovery import build

    creds = service_account.Credentials.from_service_account_file(
        os.path.expanduser("~/.config/bubbels/play-service-account.json"),
        scopes=["https://www.googleapis.com/auth/androidpublisher"])
    return build("androidpublisher", "v3", credentials=creds, cache_discovery=False).edits()


def live_shots(edits, edit: str) -> dict[str, list[str]]:
    return {lang: [i["sha256"] for i in edits.images().list(packageName=PKG, editId=edit, language=lang, imageType=KIND).execute().get("images", [])]
            for lang in DIRS}


def tracks(edits, edit: str) -> dict[str, list[tuple]]:
    rows = edits.tracks().list(packageName=PKG, editId=edit).execute().get("tracks", [])
    return {t["track"]: [(r.get("name"), tuple(r.get("versionCodes", [])), r.get("status"), r.get("userFraction"))
                         for r in t.get("releases", [])] for t in rows}


def read(edits) -> tuple[dict[str, list[str]], dict[str, list[tuple]]]:
    """Live screenshots and tracks, in an edit that is never committed."""
    edit = edits.insert(packageName=PKG, body={}).execute()["id"]
    try:
        return live_shots(edits, edit), tracks(edits, edit)
    finally:
        try:
            edits.delete(packageName=PKG, editId=edit).execute()
        except Exception as e:  # noqa: BLE001 - an unused edit expires by itself
            print(f"warning: could not discard read edit {edit}: {e}")


def show_tracks(t: dict[str, list[tuple]]) -> None:
    for name, releases in sorted(t.items()):
        print(f"  track {name}: {releases or 'no release'}")


def main() -> int:
    ap = argparse.ArgumentParser(description="Nines' Play phone screenshots: dry run (default) or replace them from store/screenshots/.")
    ap.add_argument("--commit", action="store_true", help="replace the live screenshots in one edit and commit it")
    ap.add_argument("--with-texts", action="store_true", help="also set PLAY_STORE.md's listing texts in the same edit")
    args = ap.parse_args()

    want = local()
    texts = None
    if args.with_texts:
        sys.path.insert(0, str(Path(__file__).resolve().parent))
        import play_listing  # the listing texts and their price checks live there

        texts = play_listing.wanted()
        problems = play_listing.check(texts, "PLAY_STORE.md")
        for p in problems:
            print("PROBLEM:", p)
        if problems:
            return 1

    edits = service()
    live, before = read(edits)
    for lang, files in want.items():
        print(f"== {lang}: {len(live[lang])} live, {len(files)} in {DIRS[lang].relative_to(ROOT)}")
        for i, (f, h) in enumerate(files):
            print(f"  {i + 1}. {f.name} {png_size(f)[0]}x{png_size(f)[1]} sha256 {h[:16]} {'(live at the same place)' if i < len(live[lang]) and live[lang][i] == h else '(new)'}")
    print("tracks now:")
    show_tracks(before)
    same = all(live[lang] == [h for _, h in files] for lang, files in want.items())
    if texts:
        print("listing texts: title, short and full description of", ", ".join(texts), "from PLAY_STORE.md")
    if not args.commit:
        print("dry run: nothing sent" + (" (the live screenshots already match)" if same else ""))
        return 0

    from googleapiclient.errors import HttpError
    from googleapiclient.http import MediaFileUpload

    edit = edits.insert(packageName=PKG, body={}).execute()["id"]
    committed = False
    try:
        print("edit", edit, "(phone screenshots" + (" and listing texts" if texts else "") + " only: no bundle, no track, no price)")
        opened = tracks(edits, edit)
        for lang, files in want.items():
            edits.images().deleteall(packageName=PKG, editId=edit, language=lang, imageType=KIND).execute()
            for f, h in files:
                res = edits.images().upload(packageName=PKG, editId=edit, language=lang, imageType=KIND,
                                            media_body=MediaFileUpload(str(f), mimetype="image/png")).execute()
                got = res.get("image", {}).get("sha256")
                if got != h:
                    raise RuntimeError(f"{lang} {f.name}: Play has sha256 {got}, the file {h}")
            if live_shots(edits, edit)[lang] != [h for _, h in files]:
                raise RuntimeError(f"{lang}: the edit's screenshots differ from {DIRS[lang]}")
            print(lang, len(files), "screenshots set, sha256 checked")
        for lang, body in (texts or {}).items():
            # patch: only title, short and full description; the rest of the listing stays
            edits.listings().patch(packageName=PKG, editId=edit, language=lang, body={"language": lang, **body}).execute()
            print("listing texts", lang, "set")
        if tracks(edits, edit) != opened:
            raise RuntimeError("the edit's tracks changed: stop")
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
    except RuntimeError as e:
        print("STOP:", e)
        return 1
    finally:
        if not committed:  # any failure, also a timeout or Ctrl-C: nothing of this edit goes live
            try:
                edits.delete(packageName=PKG, editId=edit).execute()
                print("edit discarded")
            except Exception as e:  # noqa: BLE001
                print(f"warning: could not discard edit {edit} (it expires unused): {e}")

    live, after = read(edits)
    print("read back:")
    problems = []
    for lang, files in want.items():
        print(f"  {lang}: {len(live[lang])} phone screenshots")
        if live[lang] != [h for _, h in files]:
            problems.append(f"live {lang} screenshots differ from {DIRS[lang]}")
    show_tracks(after)
    if after != before:
        problems.append("the tracks differ from before the edit")
    if texts:
        import play_listing

        now = play_listing.read_live(edits)
        for lang, body in texts.items():
            for key, text in body.items():
                if (now.get(lang, {}).get(key) or "").strip() != text:
                    problems.append(f"live {lang} {key} differs from PLAY_STORE.md")
        print("  listing texts:", "as PLAY_STORE.md" if not any("differs from PLAY_STORE" in p for p in problems) else "DIFFER")
    for p in problems:
        print("PROBLEM:", p)
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main())
