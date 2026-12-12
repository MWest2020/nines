"""Nines on Google Play: send a signed AAB to the PRODUCTION track (Google's review), or check that it could.

Production is Mark's call (PLAY_STORE.md, Release, step 6): run --commit only on his word. One edit on
work.westerweel.nines: upload the bundle, set the production track to one release (status completed,
the release notes of PLAY_STORE.md's "### Release notes, <name>" section), with --with-texts also the
listing texts of PLAY_STORE.md (tools/store/play_listing.py), validate, commit. It never touches the
screenshots, the graphics, the details, the in-app product or any other track, and never fills a
declaration. It commits with changesInReviewBehavior=ERROR_IF_IN_REVIEW: the API's default would pull a
release that is in Google's review out of it and resubmit it with this edit.

  cd <repo> && uv run -q --with google-api-python-client --with google-auth \\
    python tools/store/play_production.py <aab> --name "0.1.1 (12)" [--with-texts] [--commit]

Without --commit (the default) it is a dry run: it reads the version code the web files inside the AAB
were built for (base/assets/public/version.json; the signed Gradle build refuses any other code), checks
it is above every version code on every track, checks that no production release is in review, prints
the notes (and texts), and discards its edit: nothing is uploaded. --commit does the same checks, then
the edit; afterwards it reads the tracks, the production releases' states and (with --with-texts) the
texts back, and fails when they differ. On a refusal it prints Play's error and discards the edit.

The service account is ~/.config/bubbels/play-service-account.json (PLAY_STORE.md, Release).
"""

from __future__ import annotations

import argparse
import json
import os
import re
import sys
import zipfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import play_listing  # noqa: E402  (the listing texts, their checks and the service account)

PKG = play_listing.PKG
TRACK = "production"
ROOT = Path(__file__).resolve().parents[2]
NOTES_MAX = 500  # Play's limit per language
API = f"https://androidpublisher.googleapis.com/androidpublisher/v3/applications/{PKG}/tracks/{TRACK}/releases"


def notes(name: str) -> list[dict[str, str]]:
    md = (ROOT / "PLAY_STORE.md").read_text(encoding="utf-8").replace("\r\n", "\n")
    sec = play_listing.section(md, f"### Release notes, {name}")
    out = []
    for lang in play_listing.LANGS:
        text = play_listing.found(rf"<{lang}>\n(.*?)\n</{lang}>", sec, f"the {lang} notes of {name}", re.S)
        if not text or len(text) > NOTES_MAX:
            sys.exit(f"the {lang} notes are {len(text)} characters (1 to {NOTES_MAX}): stop")
        if play_listing.PRICE.search(text):
            sys.exit(f"the {lang} notes name a price: stop")
        out.append({"language": lang, "text": text})
    return out


def aab_built(aab: str) -> tuple[str, str]:
    """The versionName and version code the AAB's web files were built for; a test-route build stops."""
    with zipfile.ZipFile(aab) as z:
        built = json.loads(z.read("base/assets/public/version.json"))
    code = str(built.get("code") or "")
    if not code.isdigit():
        sys.exit(f"{aab}: no version code in base/assets/public/version.json: stop")
    if built.get("testRoute"):
        sys.exit(f"{aab}: built with the hidden test route, never for production (PLAY_STORE.md, Release): stop")
    return str(built.get("version") or ""), code


def lifecycle() -> list[tuple[str, list, str]]:
    """Every production release with its state (the releases API; IN_REVIEW, PUBLISHED, ...)."""
    from google.auth.transport.requests import AuthorizedSession
    from google.oauth2 import service_account

    creds = service_account.Credentials.from_service_account_file(
        os.path.expanduser("~/.config/bubbels/play-service-account.json"),
        scopes=["https://www.googleapis.com/auth/androidpublisher"])
    r = AuthorizedSession(creds).get(API, timeout=60)
    r.raise_for_status()
    return [(rel.get("releaseName") or rel.get("name"), [a.get("versionCode") for a in rel.get("activeArtifacts", [])],
             rel.get("releaseLifecycleState")) for rel in r.json().get("releases", [])]


def tracks(edits, edit: str) -> dict[str, list[tuple]]:
    rows = edits.tracks().list(packageName=PKG, editId=edit).execute().get("tracks", [])
    return {t["track"]: [(r.get("name"), r.get("versionCodes"), r.get("status"), r.get("userFraction"))
                         for r in t.get("releases", [])] for t in rows}


def preflight(edits, edit: str, code: str) -> list[str]:
    problems = []
    t = tracks(edits, edit)
    for name, releases in sorted(t.items()):
        print(f"  track {name}: {releases or 'no release'}")
    highest = max((int(c) for rels in t.values() for r in rels for c in (r[1] or [])), default=0)
    if int(code) <= highest:
        problems.append(f"the AAB's version code {code} is not above the highest on any track ({highest})")
    states = lifecycle()
    print("  production releases:", states)
    if any(s != "RELEASE_LIFECYCLE_STATE_PUBLISHED" for _, _, s in states):  # a missing state fails too
        problems.append(f"a production release is not published yet (in review or waiting): {states}")
    return problems


def main() -> int:
    ap = argparse.ArgumentParser(description="Send a signed AAB to Nines' production track (Mark's call), or dry-run it.")
    ap.add_argument("aab")
    ap.add_argument("--name", required=True, help='the release name, e.g. "0.1.1 (12)"; its notes are in PLAY_STORE.md')
    ap.add_argument("--with-texts", action="store_true", help="put PLAY_STORE.md's listing texts in the same edit")
    ap.add_argument("--commit", action="store_true", help="upload and commit (sends it to Google's review)")
    a = ap.parse_args()

    if not os.path.isfile(a.aab):
        sys.exit(f"no such file: {a.aab}")
    version, code = aab_built(a.aab)
    if a.name != f"{version} ({code})":
        sys.exit(f"the AAB was built as {version} ({code}), the release name is {a.name!r}: stop")
    rel_notes = notes(a.name)
    texts = play_listing.wanted() if a.with_texts else None
    if texts:
        problems = play_listing.check(texts, "PLAY_STORE.md")
        if problems:
            print("\n".join("PROBLEM: " + p for p in problems))
            return 1
    print(f"AAB {a.aab}: version code {code}; release {a.name!r}, status completed, on {TRACK}")
    for n in rel_notes:
        print(f"  notes {n['language']} ({len(n['text'])} characters): {n['text']}")
    if texts:
        play_listing.show(texts)

    from googleapiclient.errors import HttpError
    from googleapiclient.http import MediaFileUpload

    edits = play_listing.service()
    edit = edits.insert(packageName=PKG, body={}).execute()["id"]
    committed = False
    try:
        print("edit", edit)
        problems = preflight(edits, edit, code)
        if problems:
            print("\n".join("PROBLEM: " + p for p in problems))
            return 1
        if not a.commit:
            print("dry run: nothing uploaded, the edit is discarded")
            return 0
        up = edits.bundles().upload(packageName=PKG, editId=edit, media_body=MediaFileUpload(
            a.aab, mimetype="application/octet-stream", resumable=True, chunksize=8 * 1024 * 1024)).execute(num_retries=3)
        print("uploaded bundle: version code", up["versionCode"], "sha256", up.get("sha256"))
        if str(up["versionCode"]) != code:
            print(f"PROBLEM: Play read version code {up['versionCode']}, the web files say {code}")
            return 1
        release = {"name": a.name, "versionCodes": [code], "status": "completed", "releaseNotes": rel_notes}
        edits.tracks().update(packageName=PKG, editId=edit, track=TRACK, body={"track": TRACK, "releases": [release]}).execute()
        print(f"track {TRACK}: {a.name} completed")
        for lang, body in (texts or {}).items():
            edits.listings().patch(packageName=PKG, editId=edit, language=lang, body={"language": lang, **body}).execute()
            print("listing texts", lang, "set")
        edits.validate(packageName=PKG, editId=edit).execute()
        print("validated")
        res = edits.commit(packageName=PKG, editId=edit, changesInReviewBehavior="ERROR_IF_IN_REVIEW").execute()
        committed = True
        print("COMMITTED edit", res.get("id"))
    except HttpError as e:
        print("PLAY REFUSED:", e.resp.status, e.content.decode("utf-8", "replace"))
        if b"review" in e.content.lower():
            print("a release is in Google's review: nothing committed; run again once the review is done")
        return 1
    finally:
        if not committed:  # a dry run, a refusal, a timeout or Ctrl-C: nothing of this edit goes live
            try:
                edits.delete(packageName=PKG, editId=edit).execute()
                print("edit discarded")
            except Exception as e:  # noqa: BLE001 - an unused edit expires by itself
                print(f"warning: could not discard edit {edit} (it expires unused): {e}")

    problems = []
    check = edits.insert(packageName=PKG, body={}).execute()["id"]
    try:
        t = tracks(edits, check)
    finally:
        edits.delete(packageName=PKG, editId=check).execute()
    print("read back:")
    for name, releases in sorted(t.items()):
        print(f"  track {name}: {releases or 'no release'}")
    if [r[1] for r in t.get(TRACK, [])] != [[code]]:
        problems.append(f"the {TRACK} track does not show {code} alone")
    print("  production releases:", lifecycle())
    if texts:
        live = play_listing.read_live(edits)
        for lang, body in texts.items():
            for key, text in body.items():
                if (live.get(lang, {}).get(key) or "").strip() != text:
                    problems.append(f"live {lang} {key} differs from PLAY_STORE.md")
    for p in problems:
        print("PROBLEM:", p)
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main())
