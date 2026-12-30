# iOS: build, TestFlight and the App Store purchase

Issue [#98](https://github.com/MWest2020/nines/issues/98). There is no Mac: the iOS app is built,
signed and uploaded by the GitHub Actions workflow [`ios`](../../.github/workflows/ios.yml) on a
macOS runner, the way Bazibo does it. Nothing reaches App Review or external testers from that
workflow: a store submission waits for Mark's word, the same rule as for Google Play. Mark gave it for
version 1.0 on 18 Dec 2026 ("kun je zo verder en ook voor nines?"): `tools/store/app_store.py submit`.

## What is set up (15 Dec 2026)

| What | Value |
| --- | --- |
| Team ID | `3FWK4VPKK8` (Mark Westerweel, individual) |
| Bundle ID | `work.westerweel.nines`, registered by Mark as "Nines" (id `78UJC96G9S`, In-App Purchase on) |
| App Store Connect app | "Nines: a terminal-powered RPG", id `6847529410`, SKU `nines-ios`, primary language English (U.S.) |
| Certificate | Apple Distribution: Mark Westerweel (id `KP395V3XTH`, until 2 Dec 2027), the team's one, shared with Bazibo |
| Profile | "Nines App Store", App Store distribution (id `3G4R7T2UTU`, until 2 Dec 2027), made through the API on 15 Dec 2026 |
| In-app purchase | `supporter_unlock`, Non-Consumable, € 0,99, made over the API on 18 Dec 2026 (`tools/store/app_store.py iap`); `iosPurchase` is `true` |
| App Store page | texts, categories, age rating, screenshots: [store/app-store.md](../../store/app-store.md), set by `tools/store/app_store.py` |

The certificate, its key, the API key and the profile live on the agents' host in `~/.config/apple/`
(0600; the profile is `nines_appstore.mobileprovision`). They are never committed and never printed.
The workflow reads them from secrets of the GitHub environment `ios` of this repository:

| Secret | Holds | Source on the host |
| --- | --- | --- |
| `IOS_DIST_P12` | base64 of the certificate and its private key | `~/.config/apple/dist.p12` (Bazibo's secret of the same name) |
| `IOS_DIST_P12_PASSWORD` | the `.p12`'s password | `~/.config/apple/dist.p12.pass` (Bazibo's) |
| `IOS_PROFILE` | base64 of the "Nines App Store" profile | `~/.config/apple/nines_appstore.mobileprovision` (Nines' own, not Bazibo's) |
| `ASC_KEY_ID`, `ASC_ISSUER_ID` | the App Store Connect API key's id and issuer | `APPLE_KEY_ID`, `APPLE_ISSUER_ID` in `~/.config/apple/asc.env` (Bazibo's) |
| `ASC_KEY_P8` | that key's `.p8`, as text | the file `APPLE_KEY_FILE` in `asc.env` names (Bazibo's) |

### Setting the secrets (once)

The environment `ios` exists since 15 Dec 2026, usable from `main` and the tags `ios/v*` only (made
with `gh api -X PUT repos/MWest2020/nines/environments/ios` and two `deployment-branch-policies`).
Copying signing material into another repository is Mark's call, so an agent sets the secrets only on
his word. On the agents' host, as the GitHub user MWest2020:

```sh
R=MWest2020/nines
# the secrets, never echoed
base64 -w0 ~/.config/apple/dist.p12 | gh secret set IOS_DIST_P12 --env ios -R $R
printf '%s' "$(cat ~/.config/apple/dist.p12.pass)" | gh secret set IOS_DIST_P12_PASSWORD --env ios -R $R
base64 -w0 ~/.config/apple/nines_appstore.mobileprovision | gh secret set IOS_PROFILE --env ios -R $R
( . ~/.config/apple/asc.env
  printf '%s' "$APPLE_KEY_ID" | gh secret set ASC_KEY_ID --env ios -R $R
  printf '%s' "$APPLE_ISSUER_ID" | gh secret set ASC_ISSUER_ID --env ios -R $R
  gh secret set ASC_KEY_P8 --env ios -R $R < "$APPLE_KEY_FILE" )
gh secret list --env ios -R $R   # six names, no values
```

## Building and uploading

- **By hand:** Actions › ios › Run workflow (branch `main`). `version` empty takes `package.json`'s;
  `upload` off builds and checks the IPA without uploading it.
- **By a tag:** `git tag ios/v0.1.1 <a commit of main> && git push origin ios/v0.1.1`. The tag names
  the version.

What the run does:

1. Refuses a commit that is not on `main`.
2. `npm ci`, `npm test`, `npm run build`, `npm run check:dist`: the same gates as `ci.yml`.
3. `npx cap sync ios` copies `dist/` and the plugins into the Xcode project (`ios/App/App/public` and
   `ios/capacitor-cordova-ios-plugins` are gitignored).
4. The version comes from the tag, the `version` input or `package.json`; the build number is the run
   number and the attempt (`12.1`, a re-run `12.2`).
5. A keychain of its own gets the `.p12`; the profile must be called "Nines App Store".
6. `xcodebuild archive`: the Release configuration signs by hand with "Apple Distribution" and that
   profile (`project.pbxproj`); Debug keeps automatic signing for a Mac.
7. Exports the IPA (`app-store-connect`) and checks the signature, the embedded profile, the privacy
   manifest and the game in it.
8. `fastlane ios upload` ([`fastlane/Fastfile`](../../fastlane/Fastfile)) uploads it to TestFlight with
   the API key: `skip_submission`, never external testers, never App Review. Without an app record it
   skips with a line in the job summary.
9. Deletes the keychain and the profile again, also when a step failed.

Apple then processes the build for 5 to 30 minutes; it shows in App Store Connect › Nines ›
TestFlight with the build number of the run.

## Mark: TestFlight on your iPhone (once)

1. Open https://appstoreconnect.apple.com and click **Apps**, then **Nines: a terminal-powered RPG**.
2. Click the tab **TestFlight**.
3. In the left column, next to **Internal Testing**, click the blue **+**.
4. Group name: `Mark`. Leave **Enable automatic distribution** on. Click **Create**.
5. In the group, next to **Testers**, click **+**, tick **Mark Westerweel**, click **Add**.
6. On your iPhone, install **TestFlight** from the App Store and sign in with the same Apple Account.
7. Open the invite mail from TestFlight (or open TestFlight: Nines is listed) and tap **Install**.

Each new build that the workflow uploads reaches the group by itself once Apple has processed it.

## The first build: typing

The first TestFlight build is about one thing: typing in the terminal on an iPhone. What it does
for that:

- **Smart Punctuation.** iOS turns `"` and `'` into curly quotes, `--` into an em dash and `...` into an
  ellipsis. Every field commands are typed into (the terminal's input line, its editor, vim and
  nano, the one-liner puzzles) has autocorrect, capitals and spellcheck off, and on every input the
  field is made plain again: curly quotes straight, an em dash `--`, an en dash `-`, an ellipsis
  `...` (`plainField` and `plainPunctuation` in `src/game/terminal/ime.ts`; never while a word is
  being composed).
- **The keyboard.** `@capacitor/keyboard` shrinks the WebView above the keyboard (`resize: 'native'`),
  the way Chrome on Android does, so the input line and the key strip sit right above the keys with
  the layout the game already has; `src/game/touch/viewport.ts` stays as the fallback. The bar iOS
  puts above a web form's keyboard (arrows and Done) is hidden (`src/game/native.ts`). The page
  cannot zoom (`zoomEnabled: false`), so focusing the input never zooms in.
- **Keys.** The terminal's strip keeps Tab and the arrows; on a phone it leaves out Esc and ^C
  (Mark, 11 Dec 2026). vim and nano have their own strip with Esc, a sticky Ctrl, Tab and `:`. On an
  iPad keyboard without Esc, Ctrl+[ is Esc in vim.
- **Safe areas.** `viewport-fit=cover` and `contentInset: 'never'`: the page runs under the notch and
  the home indicator, and every overlay keeps its keys inside `env(safe-area-inset-*)`, as on Android.

To check on the iPhone (Mark, or whoever has one): open the terminal of Femke's first quest, type
`echo "hello world"`, `ls --all` and `cd ...`; open `vim`, type `i`, a line with quotes, Esc, `:wq`;
turn the phone sideways and back with the keyboard up. Anything off goes into #98 with a screenshot.

## The keyboard on a simulator

The workflow [`ios-sim`](../../.github/workflows/ios-sim.yml) checks typing in the terminal on an iPhone
simulator, without a phone and without any secret: on every pull request that touches `ios/`, the
terminal, the touch controls, the shell or `capacitor.config.ts`, and by hand (Actions › ios-sim).

1. It builds the game, then writes a CI-only save into that copy of `dist/` (`ios/KeyboardCheck/seed.mjs`:
   the player in the server room, in front of the disk-full rack). No build that ships has it.
2. It builds the app for the simulator, unsigned, boots an iPhone simulator with its software keyboard
   (no Mac keyboard attached) and installs the app.
3. A UI test (`ios/KeyboardCheck`, an Xcode project made by XcodeGen on the runner) starts Nines, taps
   **Use or talk**, and: (a) upright, the rotate card; then sideways; (b) a second start already sideways.
   Each time it notes whether the keyboard opened by itself, taps the command line if not, types a command
   and Return, and checks that the command line is above the keyboard and can be tapped; then upright again.
4. The findings (lines `KEYBOARD-CHECK: ...`) go into the job summary, the screenshots into the run's
   artifact `ios-keyboard-shots`.

A simulator's keyboard is not a real iPhone's: no thumbs, no autocorrect learnt over time, no third-party
keyboards. The TestFlight check below stays the proof.

## The App Store purchase

- Buying goes through the App Store only (App Review Guideline 3.1.1). The iOS app sells the supporter
  unlock as one **Non-Consumable**, product id `supporter_unlock` (the same id as on Google Play), at
  **€ 0,99** (Apple has no € 1,00 price point in the Netherlands). The gate screen has **Buy** with
  the App Store's own price and **Restore purchase**; restoring is also there after an unlock, as on
  Android.
- No web price and no link to buying elsewhere in the iOS app: the iOS app never gets the website's code
  adapter (`billingFor` in `src/game/paygate.ts`), and its gate texts name the App Store, never Google Play
  (`storeText` in `src/core/billing.ts`, the `*_ios` keys).
- **A code the player already has** (release flag `baziboCode`, on since Mark's "Ja live" of 29 Dec 2026, 23:56, in store builds from 1.1.0; Mark's
  mail of 29 Dec 2026, "ja, ook in de apps. doen", AGENTS.md rule 3): menu › Settings › "Have a code?" opens the
  code field alone (`appCodeEntry` in `src/game/paygate.ts`, `codeOnly` in `PaygateOverlay.ts`). A NINES1 code or a
  Bazibo `BZB1.` code, checked offline in WebKit (Ed25519 needs iOS 17; older iOS says to update), stored like a
  web code; nothing is sent. Never on the gate screen under Apple's buy button, no price, link or website, and no
  other app named before a code is in: App Store Review Guideline 3.1.3(b), multiplatform services, as Cortibo's
  iOS app (zirabo `docs/how-to/ios.md`) and Bazibo's (`'app-code-ios'`) do. The supporter unlock stays for sale as
  the in-app purchase. The review notes for a store build with the flag are in `store/app-store.md`, "Review notes
  with baziboCode": they replace "Review notes" in the same release.
- The purchase is delivered and finished on the device with `cordova-plugin-purchase` (StoreKit), no
  receipt server (`needAppReceipt: false`). The save's unlock is `'appstore'`; the iOS app takes back
  only `'appstore'` (a refund, through Restore), the Android app only `'play'`. An unlock that comes in
  through Transfer progress (`'play'` or a web code) keeps working (Guideline 3.1.3(b): the same item
  is for sale in the app). A game built before #98 does not know `'appstore'` and drops it.
- `"iosPurchase": true` in `src/core/paywall.json` since the product exists (18 Dec 2026). Off, the iOS
  app has no store at all (the gate says buying is not available in this version): never for App Review.
  To try it in TestFlight (a TestFlight build buys in Apple's sandbox, free, with the tester's own Apple
  Account): buy, close the app fully and open it again, then delete and reinstall it and use **Restore
  purchase**.

### The in-app purchase, by hand

`tools/store/app_store.py iap` made the product on 18 Dec 2026 with the API: these are the same steps in
App Store Connect, for when the API cannot be used.

1. Open https://appstoreconnect.apple.com and click **Apps**, then **Nines: a terminal-powered RPG**.
2. In the left column, under **Monetization**, click **In-App Purchases**.
3. Click **Create** (or the blue **+**).
4. Fill in:
   - Type: **Non-Consumable**
   - Reference Name: `Supporter unlock`
   - Product ID: `supporter_unlock`
5. Click **Create**.
6. Under **Availability**, click **Set Up Availability**, tick **All countries or regions**, click **Confirm**.
7. Under **Price Schedule**, click **Add Pricing**. Base country: **Netherlands**. Price: `0,99 EUR`.
   Click **Next**, **Next**, **Confirm** (Apple sets the other countries).
8. Under **App Store Localization**, click **+** and add:
   - English (U.S.): Display Name `Supporter unlock`, Description `Every town after Junior Village, once`
   - Dutch: Display Name `Supporter-unlock`, Description `Alles na Junior Village, eenmalig`
9. Under **Family Sharing**, click **Turn On**, then **Confirm**.
10. Under **Review Information**, upload a screenshot of the gate screen from the TestFlight build
    (on the iPhone: walk to the Medior gate, take a screenshot) and type in Review Notes:
    `One-time supporter unlock: every town after Junior Village. Junior Village, the Career Trail and the terminal stay free.`
11. Click **Save** (top right). The status should read **Ready to Submit**.

Apple reviews a first in-app purchase only together with an app version: it goes in with the first
version Mark sends to review.

## Privacy and export compliance

- `ios/App/App/Info.plist`: `ITSAppUsesNonExemptEncryption = false` (only the encryption built into
  iOS); `NSCameraUsageDescription` for scanning Transfer progress's QR codes, in English (a Dutch
  `InfoPlist.strings` comes with the store texts), nothing else; no tracking keys.
- `ios/App/App/PrivacyInfo.xcprivacy`: no tracking, no tracking domains, no collected data; the app
  itself calls no required-reason API (Capacitor and the purchase plugin carry their own manifests).
- App Privacy in App Store Connect: **Data Not Collected** (to fill in before the first review).
- `tests/ios.test.ts` checks the project, the config, the workflow and the purchase rules.

## The App Store page

Everything in [store/app-store.md](../../store/app-store.md) goes in with the API, the same key as above
(`uv run -q --with 'pyjwt[crypto]==2.10.1' --with requests==2.34.2 python -I tools/store/app_store.py <step>`):

- `check`: the app, the version, the purchase and the builds as they are.
- `app`: free, every territory, Games › Role Playing and Simulation, content rights, the age rating.
- `texts`: name, subtitle, description, keywords, promotional text and the URLs, in en-US and nl-NL; the
  review contact (copied from Bazibo's, never printed) and the review notes.
- `iap`: the purchase's names, price, territories, review note and `store/app-store/iap-review.png`.
- `shots`: `store/app-store/<lang>/{iphone,ipad}/*.png`, made by
  `tools/store/screenshots.py --app-store` from the real game (docstring there).
- `build N`: attach build N (once Apple says VALID) to the version; `submit`: the version (with the purchase
  while it is not approved yet) to App Review, refused while another submission is with Apple. The version is
  `package.json`'s: an update (1.1.0, 30 Dec 2026) gets a new version from `texts` once every earlier one is live,
  with What's New from store/app-store.md's "<locale> what's new, <version>" sections.

The first Non-Consumable cannot go to App Review through the API: Apple answers
`FIRST_NON_CONSUMABLE_MUST_BE_SUBMITTED_ON_VERSION`. So for version 1.0 `submit` is not used: on 22 Dec 2026
everything else was set over the API and build 1.0 (2.1) attached; adding the version to a draft submission
was accepted (no blocking errors) and then taken out again, so the version page keeps its own buttons. Mark
then, in App Store Connect › Apps › Nines › iOS App 1.0: answers App Privacy (below), under **In-App
Purchases and Subscriptions** clicks **Select In-App Purchases or Subscriptions**, ticks `supporter_unlock`,
**Done**, **Save**, then **Add for Review** and **Submit to App Review**. From the second purchase or version
on, `submit` works.

**Version 1.1.0** (30 Dec 2026, Mark's "Ja live" on "Nines 1.1 ja"): `texts` made the version and set What's New and the
review notes with the code paragraph; build 1.1.0 (3.1), from main 298a3a3 (ios run 52666761182), attached with
`build 3.1`. `submit` stopped at the purchase: `supporter_unlock` is still Ready to Submit (it did not go in with 1.0),
and Apple's API answers `FIRST_NON_CONSUMABLE_MUST_BE_SUBMITTED_ON_VERSION` again. So Mark attaches it on the 1.1.0
version page and submits there (#196). `~/.local/bin/nines-asc-watch` (read-only) prints the versions and submissions.

App Privacy has no API: Mark answers it once in App Store Connect › App Privacy: **"No, we do not collect
data from this app"** (store/app-store.md says why that is true).

## Not yet (#98)

- Typing has not been tried on a real iPhone; the first TestFlight build, 1.0 (2.1) of 22 Dec 2026, is for that.
- Export progress saves a file through Android's own screen (`MainActivity`); in the iOS app that
  download is untried. The QR codes and the code as text work without it.

## Renewing

The certificate and the profile run out on 2 Dec 2027. Renew them through the App Store Connect API
(JWT ES256 with the key in `~/.config/apple/asc.env`): a new certificate (`POST /v1/certificates`,
type `DISTRIBUTION`, a CSR from `openssl req`) and a new profile (`POST /v1/profiles`, type
`IOS_APP_STORE`, bundle ID `78UJC96G9S`, the new certificate, name "Nines App Store"); replace the
files in `~/.config/apple/` and set `IOS_DIST_P12`, `IOS_DIST_P12_PASSWORD` and `IOS_PROFILE` again.
Bazibo shares the certificate: renew both apps' profiles together.
