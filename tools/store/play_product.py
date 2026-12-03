"""Nines' one in-app product on Google Play: `supporter_unlock` (PLAY_STORE.md, In-app product).

Creates it, or brings it back to this definition, through the Play Developer API's monetization
`onetimeproducts` (the old `inappproducts` API answers "Please migrate to the new publishing API"
for this account), then activates its one purchase option:

  - one-time, non-consumable (a "buy" option, legacy-compatible, so Play Billing's one-time product
    flow sells it); the app acknowledges it (src/game/billing-native.ts);
  - EUR 1.00 in every country that pays in euro, for now: an introductory price (Mark, 3 Dec 2026:
    "1 euro is een betere prijs voorlopig"; EUR 4.99 until then). Every other country gets Play's own
    conversion of the same amount before tax (EUR 1.00 including Dutch VAT of 21 % is EUR 0.83 before
    tax), so the price is the same after tax across the board, in the local currency Play rounds to;
  - the English and Dutch title and description of PLAY_STORE.md's table.

Play refuses a new product ("To fix, request billing permission") until a bundle that holds
com.android.vending.BILLING has been uploaded to a track: run it after the first internal-testing
upload with the gate on. It never touches a track, a release or the listing.

  cd <repo> && uv run -q --with google-api-python-client --with google-auth python tools/store/play_product.py [--dry-run | --read]

--read only reads the product back (state, every euro country's price, a few others) and writes
nothing; every run that writes ends with that same read-back, and fails when a euro country does not
answer EUR_PRICE.

The service account is ~/.config/bubbels/play-service-account.json (PLAY_STORE.md, Release).
"""

from __future__ import annotations

import json
import os
import sys
from decimal import ROUND_HALF_UP, Decimal

from google.oauth2 import service_account
from googleapiclient.discovery import build
from googleapiclient.errors import HttpError

PKG = "work.westerweel.nines"
PRODUCT = "supporter_unlock"  # src/core/paywall.json productId
OPTION = "supporter-unlock"
REGIONS_VERSION = "2026/01"
# The price, in euro including VAT (an introductory price for now: PLAY_STORE.md, Introductory price).
EUR_AMOUNT = Decimal("1.00")
VAT_NL = Decimal("0.21")


def eur(amount: Decimal, currency: str = "EUR") -> dict:
    units = int(amount)
    return {"currencyCode": currency, "units": str(units), "nanos": int(((amount - units) * 1_000_000_000).to_integral_value())}


EUR_PRICE = eur(EUR_AMOUNT)
# EUR_AMOUNT less 21 % Dutch VAT: the amount Play converts for the other currencies
BASE_BEFORE_TAX = eur((EUR_AMOUNT / (1 + VAT_NL)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP))
# for countries Play adds later: the same amount in euro and in US dollar
NEW_REGIONS = {"eurPrice": EUR_PRICE, "usdPrice": eur(EUR_AMOUNT, "USD"), "availability": "AVAILABLE"}
LISTINGS = [
    {"languageCode": "en-US", "title": "Supporter unlock",
     "description": "Opens everything after Junior Village: Medior City, the career paths, the Kubernetes path and the Cloud branch, and every later town. Once, no subscription."},
    {"languageCode": "nl-NL", "title": "Supporter-unlock",
     "description": "Opent alles na Junior Village: Medior City, de loopbaanpaden, het Kubernetes-pad en de cloudtak, en elke latere stad. Eenmalig, geen abonnement."},
]


def money(p: dict) -> str:
    return f"{p['currencyCode']} {int(p.get('units', 0))}.{int(p.get('nanos', 0)) // 10_000_000:02d}"


def read_back(m) -> int:
    """Read the product as Play has it now: its state and prices. Fails (1) when a euro country is
    not at EUR_PRICE or the option is not active."""
    got = m.onetimeproducts().get(packageName=PKG, productId=PRODUCT).execute()
    opt = next((o for o in got.get("purchaseOptions", []) if o["purchaseOptionId"] == OPTION), None)
    if opt is None:
        print(f"NOT AS DEFINED: no purchase option {OPTION}", file=sys.stderr)
        return 1
    configs = opt["regionalPricingAndAvailabilityConfigs"]
    euro = {c["regionCode"]: money(c["price"]) for c in configs if c["price"]["currencyCode"] == "EUR"}
    others = {c["regionCode"]: money(c["price"]) for c in configs if c["regionCode"] in ("US", "GB", "CH", "SE", "PL", "IN", "JP")}
    wrong = sorted(r for r, p in euro.items() if p != money(EUR_PRICE))
    print(json.dumps({"product": got["productId"], "option": opt["purchaseOptionId"], "state": opt.get("state"),
                      "regions": len(configs), "euro_regions": len(euro), "euro_prices": sorted(set(euro.values())),
                      "NL": euro.get("NL"), "DE": euro.get("DE"), "BE": euro.get("BE"), "others": others,
                      "new_regions": {k: money(v) for k, v in opt.get("newRegionsConfig", {}).items() if isinstance(v, dict)},
                      "titles": [x["title"] for x in got["listings"]]}, indent=1))
    if wrong or opt.get("state") != "ACTIVE":
        print(f"NOT AS DEFINED: state {opt.get('state')}, euro countries not at {money(EUR_PRICE)}: {wrong}", file=sys.stderr)
        return 1
    return 0


def main() -> int:
    dry = "--dry-run" in sys.argv
    for listing in LISTINGS:
        assert len(listing["title"]) <= 55 and len(listing["description"]) <= 200, listing
    creds = service_account.Credentials.from_service_account_file(
        os.path.expanduser("~/.config/bubbels/play-service-account.json"),
        scopes=["https://www.googleapis.com/auth/androidpublisher"])
    m = build("androidpublisher", "v3", credentials=creds, cache_discovery=False).monetization()
    try:
        if "--read" in sys.argv:
            return read_back(m)
        conv = m.convertRegionPrices(packageName=PKG, body={"price": BASE_BEFORE_TAX}).execute()
        configs = []
        for region, v in sorted(conv["convertedRegionPrices"].items()):
            price = EUR_PRICE if v["price"]["currencyCode"] == "EUR" else v["price"]
            configs.append({"regionCode": region, "price": price, "availability": "AVAILABLE"})
        by = {c["regionCode"]: money(c["price"]) for c in configs}
        print(f"base before tax {money(BASE_BEFORE_TAX)}; {len(configs)} regions; NL {by.get('NL')}, DE {by.get('DE')}, BE {by.get('BE')}, US {by.get('US')}, GB {by.get('GB')}")
        body = {
            "packageName": PKG,
            "productId": PRODUCT,
            "listings": LISTINGS,
            "purchaseOptions": [{
                "purchaseOptionId": OPTION,
                "buyOption": {"legacyCompatible": True},
                "regionalPricingAndAvailabilityConfigs": configs,
                "newRegionsConfig": NEW_REGIONS,
            }],
        }
        if dry:
            print("dry run: nothing written")
            return 0
        m.onetimeproducts().patch(packageName=PKG, productId=PRODUCT, allowMissing=True, regionsVersion_version=REGIONS_VERSION,
                                  updateMask="listings,purchaseOptions", body=body).execute()
        state = m.onetimeproducts().get(packageName=PKG, productId=PRODUCT).execute()["purchaseOptions"][0].get("state")
        if state != "ACTIVE":
            m.onetimeproducts().purchaseOptions().batchUpdateStates(packageName=PKG, productId=PRODUCT, body={"requests": [
                {"activatePurchaseOptionRequest": {"packageName": PKG, "productId": PRODUCT, "purchaseOptionId": OPTION}}]}).execute()
        return read_back(m)
    except HttpError as e:
        print("PLAY REFUSED:", e.resp.status, e.content.decode("utf-8", "replace"), file=sys.stderr)
        return 2


if __name__ == "__main__":
    raise SystemExit(main())
