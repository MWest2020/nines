"""Nines' App Store page through the App Store Connect API (docs/how-to/ios.md, store/app-store.md).
Adapted from Cortibo's scripts/app-store.py (MWest2020/zirabo), the same API key as Bazibo's.

  uv run -q --with 'pyjwt[crypto]==2.10.1' --with requests==2.34.2 python -I tools/store/app_store.py <step>...

Steps (each one can run again; it changes only what differs):
  check      the app record, the version, the in-app purchase and the builds, as they are now
  app        price (free), availability (every territory), category, content rights, age rating
  texts      name, subtitle, privacy URL (app info); description, keywords, promotional text, URLs and,
             for a version after the first, What's New (the version), en-US and nl-NL; the review contact and notes
  iap        the Non-Consumable supporter_unlock: names, € 0,99, every territory, review note and screenshot
  shots      the screenshots of store/app-store/<lang>/{iphone,ipad}/*.png (tools/store/screenshots.py --app-store)
  build N    attach build N (once VALID) to the version
  submit     send the version to App Review (with the in-app purchase while that is not approved yet; Mark's
             go of 18 Dec 2026, #98, and his "Nines 1.1 ja" of 29 Dec 2026); refuses without an attached build,
             and while another version of the app is waiting for or in review (never replaces one in review)

The version is package.json's "version" (1.1.0 since 30 Dec 2026; 1.0 was the first). When the app has no
version of that name, the open one (PREPARE_FOR_SUBMISSION) is renamed to it, or, once every version is
live or closed, a new one is made.

The key: ~/.config/apple/asc.env (APPLE_KEY_ID, APPLE_ISSUER_ID, APPLE_KEY_FILE), as Bazibo's. Exit 3
while App Store Connect has no app with the bundle ID (Mark creates it once, docs/how-to/ios.md).
"""
import hashlib
import json
import os
import re
import sys
import time
from pathlib import Path

import jwt
import requests

ROOT = Path(__file__).resolve().parents[2]
STORE = ROOT / "store"
BUNDLE = "work.westerweel.nines"
VERSION = json.loads((ROOT / "package.json").read_text())["version"]
FIRST = "1.0"  # the first version: no What's New
PRODUCT = "supporter_unlock"
SITE = "https://worldofnines.com"
LOCALES = ["en-US", "nl-NL"]
URLS = {
    "en-US": {"support": SITE + "/support/", "marketing": SITE + "/", "privacy": SITE + "/privacy/"},
    "nl-NL": {"support": SITE + "/nl/hulp/", "marketing": SITE + "/nl/", "privacy": SITE + "/nl/privacy/"},
}
SHOT_SETS = {"iphone": "APP_IPHONE_67", "ipad": "APP_IPAD_PRO_3GEN_129"}
BASE = "https://api.appstoreconnect.apple.com"
BAZIBO = "6842174422"  # the review contact is copied from Bazibo's (Mark's name, phone and mail), never printed


def env():
    out = {}
    for line in (Path.home() / ".config/apple/asc.env").read_text().splitlines():
        if "=" in line and not line.lstrip().startswith("#"):
            k, v = line.split("=", 1)
            out[k.strip()] = v.strip().strip("'\"")
    return out


E = env()
KEY = Path(os.path.expanduser(E["APPLE_KEY_FILE"])).read_text()


def headers():
    now = int(time.time())
    tok = jwt.encode({"iss": E["APPLE_ISSUER_ID"], "iat": now, "exp": now + 1200, "aud": "appstoreconnect-v1"},
                     KEY, algorithm="ES256", headers={"kid": E["APPLE_KEY_ID"]})
    return {"Authorization": f"Bearer {tok}", "Content-Type": "application/json"}


def call(method, path, body=None, **params):
    r = requests.request(method, BASE + path, headers=headers(), json=body, params=params or None, timeout=60)
    if r.status_code >= 300:
        sys.exit(f"{method} {path}: {r.status_code} {r.text[:900]}")
    return r.json() if r.content else {}


get = lambda p, **q: call("GET", p, **q)
post = lambda p, b: call("POST", p, b)
patch = lambda p, b: call("PATCH", p, b)
rel = lambda t, i: {"data": {"type": t, "id": i}}


def sections(md):
    """`## heading` -> body, and the `- Key: value` lines of each."""
    parts = re.split(r"^## (.+)$", md, flags=re.M)
    sec = {parts[i].strip(): parts[i + 1].strip() for i in range(1, len(parts), 2)}
    fields = {k: dict(re.findall(r"^- ([A-Za-z ]+): (.+)$", v, flags=re.M)) for k, v in sec.items()}
    return sec, fields


SEC, FIELDS = sections((STORE / "app-store.md").read_text())
LIMITS = {"Name": 30, "Subtitle": 30, "Keywords": 100, "Promotional text": 170, "Purchase name": 30, "Purchase description": 45}


def texts(locale):
    f = FIELDS[locale]
    for k, n in LIMITS.items():
        if len(f[k]) > n:
            sys.exit(f"store/app-store.md {locale}: {k} is {len(f[k])} characters, Apple allows {n}")
    # paragraphs as written; the bullet lists keep one line per bullet
    full = SEC[f"{locale} description"].strip()
    if re.search(r"Google|Android|Play Store", full):
        sys.exit(f"store/app-store.md {locale}: the description names another store (guideline 2.3.10)")
    if len(full) > 4000:
        sys.exit(f"store/app-store.md {locale}: description {len(full)} characters, Apple allows 4000")
    return {**f, "description": full}


def whats_new(locale):
    """The section `## <locale> what's new, <VERSION>` of store/app-store.md (Apple allows 4000 characters)."""
    body = SEC.get(f"{locale} what's new, {VERSION}", "").strip()
    if not body or len(body) > 4000:
        sys.exit(f"store/app-store.md: no section '{locale} what's new, {VERSION}' (or over 4000 characters)")
    if re.search(r"Google|Android|Play Store|€|\$|https?://", body):
        sys.exit(f"store/app-store.md {locale}: What's New names another store, a price or a link (guidelines 2.3.10, 3.1.1)")
    return body


def review_notes():
    body = SEC["Review notes"]
    return "\n\n".join(" ".join(p.split("\n")) for p in body.split("\n\n"))


def the_app():
    apps = get("/v1/apps", **{"filter[bundleId]": BUNDLE})["data"]
    if not apps:
        print(f"no app with bundle ID {BUNDLE} in App Store Connect yet: Mark creates it (docs/how-to/ios.md)")
        sys.exit(3)
    return apps[0]


def the_version(aid, create=True):
    vs = get(f"/v1/apps/{aid}/appStoreVersions", **{"filter[platform]": "IOS", "limit": 10})["data"]
    v = next((x for x in vs if x["attributes"]["versionString"] == VERSION), None)
    if not v:
        # a new app record comes with one version ("1.0" by default): use that one, named VERSION
        open_ = [x for x in vs if x["attributes"]["appStoreState"] == "PREPARE_FOR_SUBMISSION"]
        if len(open_) == 1:
            v = patch(f"/v1/appStoreVersions/{open_[0]['id']}", {"data": {"type": "appStoreVersions", "id": open_[0]["id"], "attributes": {"versionString": VERSION}}})["data"]
        elif not open_ and all(x["attributes"]["appStoreState"] in DONE_STATES for x in vs):
            if not create:
                sys.exit(f"no version {VERSION} yet (the step texts makes it): {[(x['attributes']['versionString'], x['attributes']['appStoreState']) for x in vs]}")
            # an update: every version is live or closed, so App Store Connect takes a new one
            v = post("/v1/appStoreVersions", {"data": {"type": "appStoreVersions", "attributes": {"platform": "IOS", "versionString": VERSION, "releaseType": "AFTER_APPROVAL"},
                                                       "relationships": {"app": rel("apps", aid)}}})["data"]
            print("made version", VERSION)
        else:
            sys.exit(f"no version {VERSION} and not exactly one open version: {[(x['attributes']['versionString'], x['attributes']['appStoreState']) for x in vs]}")
    return v


# a version in one of these states is done with: live, taken off, rejected for good or replaced
DONE_STATES = {"READY_FOR_SALE", "REMOVED_FROM_SALE", "DEVELOPER_REMOVED_FROM_SALE", "REPLACED_WITH_NEW_VERSION", "NOT_APPLICABLE"}
# a review submission in one of these states is with Apple: never replace or add to it
IN_REVIEW = {"WAITING_FOR_REVIEW", "IN_REVIEW", "UNRESOLVED_ISSUES"}


def editable_info(aid):
    infos = get(f"/v1/apps/{aid}/appInfos")["data"]
    return next(i for i in infos if i["attributes"].get("state") not in ("READY_FOR_DISTRIBUTION", "REPLACED_WITH_NEW_INFO"))


def step_check(aid, v):
    a = get(f"/v1/apps/{aid}")["data"]["attributes"]
    print("app", aid, a["name"], a["bundleId"], a["primaryLocale"], a.get("contentRightsDeclaration"))
    print("version", v["id"], v["attributes"]["versionString"], v["attributes"]["appStoreState"], v["attributes"].get("releaseType"))
    b = get(f"/v1/appStoreVersions/{v['id']}/build").get("data")
    print("attached build", b and b["attributes"]["version"])
    for x in get(f"/v1/apps/{aid}/inAppPurchasesV2")["data"]:
        print("iap", x["id"], x["attributes"]["productId"], x["attributes"]["state"])
    for x in get("/v1/builds", **{"filter[app]": aid, "sort": "-uploadedDate", "limit": 5})["data"]:
        print("build", x["attributes"]["version"], x["attributes"]["processingState"], x["attributes"]["uploadedDate"])


def step_app(aid, v):
    patch(f"/v1/apps/{aid}", {"data": {"type": "apps", "id": aid, "attributes": {"contentRightsDeclaration": "USES_THIRD_PARTY_CONTENT"}}})
    info = editable_info(aid)
    patch(f"/v1/appInfos/{info['id']}", {"data": {"type": "appInfos", "id": info["id"], "relationships": {
        "primaryCategory": rel("appCategories", "GAMES"),
        "primarySubcategoryOne": rel("appCategories", "GAMES_ROLE_PLAYING"),
        "primarySubcategoryTwo": rel("appCategories", "GAMES_SIMULATION")}}})
    age = get(f"/v1/appInfos/{info['id']}/ageRatingDeclaration")["data"]
    # the questionnaire's current fields: every content level NONE and every yes/no false, except the
    # optional side jobs for a fixer (reading a fictional company's files, fines and probation as the
    # consequence): mature or suggestive themes, infrequent or mild (store/app-store.md, Age rating)
    levels = ["alcoholTobaccoOrDrugUseOrReferences", "contests", "gamblingSimulated", "gunsOrOtherWeapons",
              "medicalOrTreatmentInformation", "profanityOrCrudeHumor", "sexualContentGraphicAndNudity",
              "sexualContentOrNudity", "horrorOrFearThemes", "matureOrSuggestiveThemes", "violenceCartoonOrFantasy",
              "violenceRealisticProlongedGraphicOrSadistic", "violenceRealistic", "ageRatingOverrideV2", "koreaAgeRatingOverride"]
    flags = ["advertising", "datingAndRelationships", "gambling", "healthOrWellnessTopics", "lootBox", "messagingAndChat",
             "parentalControls", "ageAssurance", "sharedLocation", "socialMedia", "socialMediaAgeRestricted",
             "unrestrictedWebAccess", "userGeneratedContent"]
    known = age["attributes"].keys()
    attrs = {**{k: "NONE" for k in levels if k in known}, **{k: False for k in flags if k in known}}
    if "matureOrSuggestiveThemes" in known:
        attrs["matureOrSuggestiveThemes"] = "INFREQUENT_OR_MILD"
    patch(f"/v1/ageRatingDeclarations/{age['id']}", {"data": {"type": "ageRatingDeclarations", "id": age["id"], "attributes": attrs}})
    print("content rights, category Games/Role Playing/Simulation, age rating: mild mature themes, the rest none")
    # free, every territory (new ones too)
    free = next(p for p in get(f"/v1/apps/{aid}/appPricePoints", **{"filter[territory]": "USA", "limit": 200})["data"]
                if float(p["attributes"]["customerPrice"]) == 0)
    post("/v1/appPriceSchedules", {"data": {"type": "appPriceSchedules", "relationships": {
        "app": rel("apps", aid), "baseTerritory": rel("territories", "USA"),
        "manualPrices": {"data": [{"type": "appPrices", "id": "${free}"}]}}},
        "included": [{"type": "appPrices", "id": "${free}", "attributes": {"startDate": None},
                      "relationships": {"appPricePoint": rel("appPricePoints", free["id"])}}]})
    print("price: free (", free["attributes"]["customerPrice"], ")")
    availability(aid)
    patch(f"/v1/appStoreVersions/{v['id']}", {"data": {"type": "appStoreVersions", "id": v["id"], "attributes": {
        "releaseType": "AFTER_APPROVAL", "copyright": FIELDS["Everything else"]["Copyright"]}}})
    print("release: after approval")


def territories():
    out, url = [], "/v1/territories"
    params = {"limit": 200}
    while url:
        r = get(url, **params)
        out += [t["id"] for t in r["data"]]
        nxt = r.get("links", {}).get("next")
        url, params = (nxt.replace(BASE, ""), {}) if nxt else (None, {})
    return out


def availability(aid):
    r = requests.get(f"{BASE}/v1/apps/{aid}/appAvailabilityV2", headers=headers(), timeout=60)
    if r.status_code < 300 and r.json().get("data"):
        print("availability: already set")
        return
    ts = territories()
    post("/v2/appAvailabilities", {"data": {"type": "appAvailabilities", "attributes": {"availableInNewTerritories": True},
        "relationships": {"app": rel("apps", aid), "territoryAvailabilities": {"data": [{"type": "territoryAvailabilities", "id": f"${{{t}}}"} for t in ts]}}},
        "included": [{"type": "territoryAvailabilities", "id": f"${{{t}}}", "attributes": {"available": True},
                      "relationships": {"territory": rel("territories", t)}} for t in ts]})
    print("availability:", len(ts), "territories and new ones")


def step_texts(aid, v):
    info = editable_info(aid)
    have = {L["attributes"]["locale"]: L for L in get(f"/v1/appInfos/{info['id']}/appInfoLocalizations")["data"]}
    vhave = {L["attributes"]["locale"]: L for L in get(f"/v1/appStoreVersions/{v['id']}/appStoreVersionLocalizations")["data"]}
    for loc in LOCALES:
        t = texts(loc)
        ia = {"name": t["Name"], "subtitle": t["Subtitle"], "privacyPolicyUrl": URLS[loc]["privacy"]}
        if loc in have:
            patch(f"/v1/appInfoLocalizations/{have[loc]['id']}", {"data": {"type": "appInfoLocalizations", "id": have[loc]["id"], "attributes": ia}})
        else:
            post("/v1/appInfoLocalizations", {"data": {"type": "appInfoLocalizations", "attributes": {"locale": loc, **ia}, "relationships": {"appInfo": rel("appInfos", info["id"])}}})
        # a new app info localization brings its version localization with it: look again
        vhave = {L["attributes"]["locale"]: L for L in get(f"/v1/appStoreVersions/{v['id']}/appStoreVersionLocalizations")["data"]}
        va = {"description": t["description"], "keywords": t["Keywords"], "promotionalText": t["Promotional text"],
              "marketingUrl": URLS[loc]["marketing"], "supportUrl": URLS[loc]["support"]}
        if VERSION != FIRST:
            va["whatsNew"] = whats_new(loc)
        if loc in vhave:
            patch(f"/v1/appStoreVersionLocalizations/{vhave[loc]['id']}", {"data": {"type": "appStoreVersionLocalizations", "id": vhave[loc]["id"], "attributes": va}})
        else:
            post("/v1/appStoreVersionLocalizations", {"data": {"type": "appStoreVersionLocalizations", "attributes": {"locale": loc, **va}, "relationships": {"appStoreVersion": rel("appStoreVersions", v["id"])}}})
        print(loc, "texts:", ia["name"], "/", ia["subtitle"], f"({len(va['description'])} characters)")
    # the review contact from Bazibo's latest version (never printed), the notes from store/app-store.md
    bv = get(f"/v1/apps/{BAZIBO}/appStoreVersions", limit=1)["data"][0]
    src = get(f"/v1/appStoreVersions/{bv['id']}/appStoreReviewDetail").get("data") or {"attributes": {}}
    contact = {k: src["attributes"].get(k) for k in ("contactFirstName", "contactLastName", "contactPhone", "contactEmail")}
    attrs = {**{k: x for k, x in contact.items() if x}, "demoAccountRequired": False, "notes": review_notes()}
    cur = get(f"/v1/appStoreVersions/{v['id']}/appStoreReviewDetail").get("data")
    if cur:
        patch(f"/v1/appStoreReviewDetails/{cur['id']}", {"data": {"type": "appStoreReviewDetails", "id": cur["id"], "attributes": attrs}})
    else:
        post("/v1/appStoreReviewDetails", {"data": {"type": "appStoreReviewDetails", "attributes": attrs, "relationships": {"appStoreVersion": rel("appStoreVersions", v["id"])}}})
    print("review detail: contact copied from Bazibo, notes", len(attrs["notes"]), "characters")


def upload(path, reserve_path, reserve_body, commit_type):
    data = path.read_bytes()
    reserve_body["data"]["attributes"].update({"fileName": path.name, "fileSize": len(data)})
    r = post(reserve_path, reserve_body)["data"]
    for op in r["attributes"]["uploadOperations"]:
        hdr = {h["name"]: h["value"] for h in op.get("requestHeaders", [])}
        rr = requests.request(op["method"], op["url"], headers=hdr, data=data[op["offset"]: op["offset"] + op["length"]], timeout=120)
        if rr.status_code >= 300:
            sys.exit(f"upload {path.name}: {rr.status_code}")
    patch(f"{reserve_path}/{r['id']}", {"data": {"type": commit_type, "id": r["id"], "attributes": {"uploaded": True, "sourceFileChecksum": hashlib.md5(data).hexdigest()}}})
    return r["id"]


def step_iap(aid, v):
    have = [x for x in get(f"/v1/apps/{aid}/inAppPurchasesV2")["data"] if x["attributes"]["productId"] == PRODUCT]
    note = ("Open the menu (the button with three bars at the top right) and tap 'Supporter unlock' "
            "(Dutch: 'Supporter-unlock'). The screen shows 'Buy for <price>' with the App Store's price and "
            "'Restore purchase'. The same screen opens when the player walks into the gate to Medior City without "
            "the unlock. Junior Village, the Career Trail and the terminal stay free.")
    if have:
        iap = have[0]
        iap = patch(f"/v2/inAppPurchases/{iap['id']}", {"data": {"type": "inAppPurchases", "id": iap["id"], "attributes": {"reviewNote": note, "familySharable": True}}})["data"]
    else:
        iap = post("/v2/inAppPurchases", {"data": {"type": "inAppPurchases", "attributes": {
            "name": "Supporter unlock", "productId": PRODUCT, "inAppPurchaseType": "NON_CONSUMABLE",
            "reviewNote": note, "familySharable": True}, "relationships": {"app": rel("apps", aid)}}})["data"]
    iid = iap["id"]
    print("iap", iid, iap["attributes"]["productId"], iap["attributes"]["state"])
    locs = {L["attributes"]["locale"]: L for L in get(f"/v2/inAppPurchases/{iid}/inAppPurchaseLocalizations")["data"]}
    for loc in LOCALES:
        t = texts(loc)
        a = {"name": t["Purchase name"], "description": t["Purchase description"]}
        if loc in locs:
            patch(f"/v1/inAppPurchaseLocalizations/{locs[loc]['id']}", {"data": {"type": "inAppPurchaseLocalizations", "id": locs[loc]["id"], "attributes": a}})
        else:
            post("/v1/inAppPurchaseLocalizations", {"data": {"type": "inAppPurchaseLocalizations", "attributes": {"locale": loc, **a}, "relationships": {"inAppPurchaseV2": rel("inAppPurchases", iid)}}})
        print(" ", loc, a["name"])
    # € 0,99 in the Netherlands, Apple equalises the rest
    points, url, params = [], f"/v2/inAppPurchases/{iid}/pricePoints", {"filter[territory]": "NLD", "limit": 200}
    while url:
        r = get(url, **params)
        points += r["data"]
        nxt = r.get("links", {}).get("next")
        url, params = (nxt.replace(BASE, ""), {}) if nxt else (None, {})
    p = next(x for x in points if x["attributes"]["customerPrice"] == "0.99")
    post("/v1/inAppPurchasePriceSchedules", {"data": {"type": "inAppPurchasePriceSchedules", "relationships": {
        "inAppPurchase": rel("inAppPurchases", iid), "baseTerritory": rel("territories", "NLD"),
        "manualPrices": {"data": [{"type": "inAppPurchasePrices", "id": "${p}"}]}}},
        "included": [{"type": "inAppPurchasePrices", "id": "${p}", "attributes": {"startDate": None},
                      "relationships": {"inAppPurchasePricePoint": rel("inAppPurchasePricePoints", p["id"])}}]})
    print("  price: EUR", p["attributes"]["customerPrice"], "(NLD base)")
    ts = territories()
    r = requests.post(f"{BASE}/v1/inAppPurchaseAvailabilities", headers=headers(), timeout=60, json={"data": {
        "type": "inAppPurchaseAvailabilities", "attributes": {"availableInNewTerritories": True},
        "relationships": {"inAppPurchase": rel("inAppPurchases", iid), "availableTerritories": {"data": [{"type": "territories", "id": t} for t in ts]}}}})
    if r.status_code >= 300 and r.status_code != 409:
        sys.exit(f"iap availability: {r.status_code} {r.text[:600]}")
    print("  availability:", len(ts), "territories" if r.status_code < 300 else "(was set already)")
    shot = STORE / "app-store" / "iap-review.png"
    cur = requests.get(f"{BASE}/v2/inAppPurchases/{iid}/appStoreReviewScreenshot", headers=headers(), timeout=60)
    if cur.status_code < 300 and cur.json().get("data"):
        call("DELETE", f"/v1/inAppPurchaseAppStoreReviewScreenshots/{cur.json()['data']['id']}")
    upload(shot, "/v1/inAppPurchaseAppStoreReviewScreenshots",
           {"data": {"type": "inAppPurchaseAppStoreReviewScreenshots", "attributes": {}, "relationships": {"inAppPurchaseV2": rel("inAppPurchases", iid)}}},
           "inAppPurchaseAppStoreReviewScreenshots")
    print("  review screenshot:", shot.name)
    print("  state now:", get(f"/v2/inAppPurchases/{iid}")["data"]["attributes"]["state"])


def step_shots(aid, v):
    vhave = {L["attributes"]["locale"]: L for L in get(f"/v1/appStoreVersions/{v['id']}/appStoreVersionLocalizations")["data"]}
    for loc in LOCALES:
        lang = loc[:2]
        L = vhave[loc]
        sets = {s["attributes"]["screenshotDisplayType"]: s for s in get(f"/v1/appStoreVersionLocalizations/{L['id']}/appScreenshotSets")["data"]}
        for device, kind in SHOT_SETS.items():
            files = sorted((STORE / "app-store" / lang / device).glob("*.png"))
            if not 1 <= len(files) <= 10:
                sys.exit(f"store/app-store/{lang}/{device}: {len(files)} screenshots (1 to 10)")
            if kind in sets:
                sid = sets[kind]["id"]
                for s in get(f"/v1/appScreenshotSets/{sid}/appScreenshots")["data"]:
                    call("DELETE", f"/v1/appScreenshots/{s['id']}")
            else:
                sid = post("/v1/appScreenshotSets", {"data": {"type": "appScreenshotSets", "attributes": {"screenshotDisplayType": kind},
                    "relationships": {"appStoreVersionLocalization": rel("appStoreVersionLocalizations", L["id"])}}})["data"]["id"]
            for f in files:
                upload(f, "/v1/appScreenshots", {"data": {"type": "appScreenshots", "attributes": {}, "relationships": {"appScreenshotSet": rel("appScreenshotSets", sid)}}}, "appScreenshots")
            print(loc, kind, len(files), "uploaded")
    time.sleep(15)
    for loc in LOCALES:
        for s in get(f"/v1/appStoreVersionLocalizations/{vhave[loc]['id']}/appScreenshotSets")["data"]:
            st = [x["attributes"]["assetDeliveryState"]["state"] for x in get(f"/v1/appScreenshotSets/{s['id']}/appScreenshots")["data"]]
            print(loc, s["attributes"]["screenshotDisplayType"], st)


def step_build(aid, v, number):
    b = get("/v1/builds", **{"filter[app]": aid, "filter[version]": number, "filter[preReleaseVersion.version]": VERSION})["data"]
    if not b:
        sys.exit(f"no build {number} of {VERSION}")
    b = b[0]
    print("build", number, b["attributes"]["processingState"])
    if b["attributes"]["processingState"] != "VALID":
        sys.exit("not VALID yet")
    patch(f"/v1/appStoreVersions/{v['id']}/relationships/build", rel("builds", b["id"]))
    print("attached build", number, "to", VERSION)


def step_submit(aid, v):
    """The version to App Review; the in-app purchase with it while it is not approved (a first one goes in with a version)."""
    busy = [(s["id"], s["attributes"]["state"]) for s in get("/v1/reviewSubmissions", **{"filter[app]": aid, "filter[platform]": "IOS"})["data"]
            if s["attributes"]["state"] in IN_REVIEW]
    if busy:
        sys.exit(f"a submission is with Apple already {busy}: never replace one in review; submit again once it is done")
    b = get(f"/v1/appStoreVersions/{v['id']}/build").get("data")
    if not b:
        sys.exit("no build attached to the version: run the step build N first")
    iap = next((x for x in get(f"/v1/apps/{aid}/inAppPurchasesV2")["data"] if x["attributes"]["productId"] == PRODUCT), None)
    if not iap:
        sys.exit(f"no in-app purchase {PRODUCT}: run the step iap first")
    if iap["attributes"]["state"] == "READY_TO_SUBMIT":
        post("/v1/inAppPurchaseSubmissions", {"data": {"type": "inAppPurchaseSubmissions", "relationships": {"inAppPurchaseV2": rel("inAppPurchases", iap["id"])}}})
        print("iap", PRODUCT, "added to the next submission")
    else:
        print("iap", PRODUCT, iap["attributes"]["state"])
    open_ = [s for s in get("/v1/reviewSubmissions", **{"filter[app]": aid, "filter[platform]": "IOS"})["data"]
             if s["attributes"]["state"] == "READY_FOR_REVIEW"]
    sub = open_[0] if open_ else post("/v1/reviewSubmissions", {"data": {"type": "reviewSubmissions", "attributes": {"platform": "IOS"},
                                                                        "relationships": {"app": rel("apps", aid)}}})["data"]
    items = get(f"/v1/reviewSubmissions/{sub['id']}/items", **{"include": "appStoreVersion"})["data"]
    if not any((i.get("relationships", {}).get("appStoreVersion", {}).get("data") or {}).get("id") == v["id"] for i in items):
        post("/v1/reviewSubmissionItems", {"data": {"type": "reviewSubmissionItems", "relationships": {
            "reviewSubmission": rel("reviewSubmissions", sub["id"]), "appStoreVersion": rel("appStoreVersions", v["id"])}}})
    r = patch(f"/v1/reviewSubmissions/{sub['id']}", {"data": {"type": "reviewSubmissions", "id": sub["id"], "attributes": {"submitted": True}}})
    print("submitted:", r["data"]["attributes"]["state"])


def main(argv):
    if not argv:
        sys.exit(__doc__)
    app = the_app()
    aid = app["id"]
    v = the_version(aid, create=any(s != "check" for s in argv))
    steps = {"check": step_check, "app": step_app, "texts": step_texts, "iap": step_iap, "shots": step_shots, "submit": step_submit}
    i = 0
    while i < len(argv):
        s = argv[i]
        if s == "build":
            step_build(aid, v, argv[i + 1])
            i += 2
            continue
        if s not in steps:
            sys.exit(f"unknown step {s}\n{__doc__}")
        steps[s](aid, v)
        i += 1


if __name__ == "__main__":
    main(sys.argv[1:])
