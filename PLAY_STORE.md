# Google Play

App id (package name): `work.westerweel.nines` (Mark, 26 Nov 2026; `NINES_APP_ID` overrides it
for a test build). **Free first, no paywall yet** (Mark, 28 Nov 2026: "oftewel kosteloos eerst",
then "ja"): no price, no in-app purchases, no ads. Mark creates the app in Play Console and
approves every upload and submission; agents prepare everything and never upload.

If a paywall comes later it will be an in-app purchase at the Medior gate, and it lets every
early player through for free (DESIGN.md, Medior City; ARCHITECTURE.md, Saves; the save marks
everyone who played before it). Two consequences for this page: an app published as free can never
be switched to paid on Google Play, so a paywall must be an in-app purchase, not a price; and the
pull request that adds it updates "Contains in-app purchases" and Data safety below.

## Target API level

**API 36 (Android 16).** Google's page says: "Starting August 31 2026: New apps and app updates
must target Android 16 (API level 36) or higher to be submitted to Google Play"
(https://developer.android.com/google/play/requirements/target-sdk, read 27 Nov 2026).
`android/variables.gradle` sets `compileSdkVersion` and `targetSdkVersion` to 36 (Capacitor 8.6.0's
template, the same as Bazibo); `minSdkVersion` is 24 (Android 7.0). CI fails when the built APK's
target is not 36.

## Store settings

| Field | Answer |
| ----- | ------ |
| App or game | Game |
| Free or paid | Free |
| Category | Role Playing |
| Tags (optional, up to 5) | Role playing, Pixel art, Simulation, Educational (pick what Play offers) |
| Contact email | mark@westerweel.work |
| Website | https://mwest2020.github.io/nines/ (https://worldofnines.com/ once that domain serves the game) |
| Privacy policy URL | https://mwest2020.github.io/nines/privacy.html (https://worldofnines.com/privacy.html once the domain is live; the same file, `site/privacy.html`) |
| Default language | English (United States), en-US; translation: Dutch, nl-NL |

## Listing

Lengths are counted in characters, the way Play counts them (title 30, short description 80, full
description 4000). The texts describe the game; privacy facts belong on the privacy page and in Data
safety, not in the pitch (Mark, 28 Nov 2026).

### English (en-US)

**Title** (23 of 30): Nines: Junior to Senior

**Short description** (79 of 80): A retro pixel RPG: fix broken servers in a terminal and grow to Senior engineer

**Full description** (1662 of 4000):

```text
Start as a Junior engineer in a small pixel-art town and work your way up to Senior.

Nines is a retro top-down RPG about the real work of keeping systems running. Talk to your colleagues, walk into the server room and sit down at a terminal. The machines are simulated, the problems are real-ish:

• A disk that is full, and something that keeps filling it
• A CI pipeline that broke for a reason nobody wrote down
• A service that will not start after last night's change
• A pod stuck in CrashLoopBackOff
• And of course: it's always DNS

You type real commands (ls, df, du, grep, systemctl, journalctl, git, kubectl and friends) into an in-game terminal with a built-in editor. Get it wrong and the game tells you what happened, sometimes painfully: yes, you can delete the database. Stuck? Ask the AI for a hint. It costs tokens, and it takes a cut of your reward.

Between incidents you face engineering conversations: a system-design interview on a whiteboard, a pager that goes off at 3 AM, a Friday afternoon full of scope creep. Pick your answers, order the steps, and keep your nerve.

• A career trail from Junior Village through Medior City towards Senior Summit
• Six career paths: software engineer, SRE, DevOps, platform engineer, systems engineer or ethical hacker
• The first steps of a Kubernetes learning path, along the real certification topics
• Earn money from fixed incidents and spend it on homelab gear, starting with a Raspberry Pi
• Karma: a fixer behind the office pays well for shady jobs, and the consequences are yours
• Play in English or Dutch
• Touch controls made for phones, portrait and landscape, and full keyboard support
```

### Nederlands (nl-NL)

**Titel** (29 van 30): Nines: van Junior naar Senior

**Korte beschrijving** (73 van 80): Retro pixel-RPG: repareer servers in een terminal en word Senior engineer

**Volledige beschrijving** (1745 van 4000):

```text
Begin als Junior engineer in een klein pixeldorp en werk je op naar Senior.

Nines is een retro RPG van bovenaf over het echte werk: systemen draaiend houden. Praat met je collega's, loop de serverruimte in en ga achter een terminal zitten. De machines zijn gesimuleerd, de problemen zijn bijna echt:

• Een schijf die vol is, en iets dat hem steeds weer vult
• Een CI-pipeline die stuk is om een reden die niemand opschreef
• Een service die niet meer start na de wijziging van gisteravond
• Een pod die vastzit in CrashLoopBackOff
• En natuurlijk: het is altijd DNS

Je typt echte commando's (ls, df, du, grep, systemctl, journalctl, git, kubectl en meer) in een terminal in het spel, met een ingebouwde editor. Doe je iets fout, dan laat het spel zien wat er gebeurde, soms pijnlijk: ja, je kunt de database weggooien. Vast? Vraag de AI om een hint. Dat kost tokens, en hij houdt een deel van je beloning.

Tussen de storingen door voer je engineeringgesprekken: een system-design-interview aan het whiteboard, een pager die om 3 uur 's nachts afgaat, een vrijdagmiddag vol scope creep. Kies je antwoorden, zet de stappen op volgorde en houd het hoofd koel.

• Een carrièrepad van Juniordorp via Mediorstad naar Seniortop
• Zes loopbanen: software engineer, SRE, DevOps, platform engineer, systems engineer of ethical hacker
• De eerste stappen van een Kubernetes-leerpad, langs de echte certificeringsonderwerpen
• Verdien geld met opgeloste storingen en koop homelab-spullen, te beginnen met een Raspberry Pi
• Karma: een fixer achter het kantoor betaalt goed voor schimmige klusjes, en de gevolgen zijn voor jou
• Speel in het Nederlands of het Engels
• Aanraakbediening voor telefoons, staand en liggend, en volledige toetsenbordbediening
```

### Graphics

All generated by scripts in `tools/store/` and checked against Play's rules by
`tests/store-docs.test.ts`.

| Play field | File |
| ---------- | ---- |
| App icon (512 x 512, 32-bit PNG) | `store/icon-512.png` |
| Feature graphic (1024 x 500, 24-bit PNG), English | `store/feature-graphic-en.png` |
| Feature graphic, Dutch | `store/feature-graphic-nl.png` |
| Phone screenshots, English (6, 1080 x 1920) | `store/screenshots/en/01-village.png` ... `06-medior-city.png` |
| Phone screenshots, Dutch (6, 1080 x 1920) | `store/screenshots/nl/01-village.png` ... `06-medior-city.png` |
| Tablet screenshots, video | none (optional; leave empty) |

The screenshots come from the web build (the same `dist/` the app carries) in a phone-sized
browser at 360 x 640 CSS px and 3x pixels, with the touch controls on: the app's own layout, but not
a photo of a real phone (that check is issue #20). Upload them in their number order: village with the D-pad, the terminal, a battle, the
Career Trail, the career coach, Medior City. To make them again after a change to the game:
`npm run build`, then `tools/store/screenshots.py` (its docstring has the command with the memory
cap); `node tools/store/draw-store.mjs` redraws the icon and the feature graphics.

### Release notes for the first release

```text
<en-US>
First test release of Nines: Junior Village, Medior City, terminal quests, battles and the Career Trail.
</en-US>
<nl-NL>
Eerste testversie van Nines: Juniordorp, Mediorstad, terminalquests, gesprekken en het loopbaanpad.
</nl-NL>
```

## App content (Policy > App content)

| Declaration | Answer |
| ----------- | ------ |
| Privacy policy | the URL above |
| App access | All functionality is available without special access (no account, no login) |
| Ads | No, the app does not contain ads |
| Content rating | the IARC questionnaire, answers below |
| Target audience and content | Ages 13-15, 16-17 and 18 and over; not 12 and under. "Could the app unintentionally appeal to children?": No (an engineering career game with terminal work and crime-themed side jobs). Not in the Families programme |
| News app | No |
| COVID-19 contact tracing and status | Not that kind of app |
| Data safety | answers below |
| Government app | No |
| Financial features | My app does not provide any financial features |
| Health | My app does not have any health features |
| Advertising ID | No, the app does not use an advertising ID (the manifest has no permissions at all, `AD_ID` included) |
| Contains in-app purchases | No (for now; see the top of this page) |
| Contains ads | No |

### Data safety

- Does your app collect or share any of the required user data types? **No.** Play's form then
  asks nothing about data types, encryption in transit or deletion.
- Why that is true: the save (progress, settings) is written to the WebView's `localStorage` inside
  the app's private storage and never leaves the device; Play counts data that is only processed on
  the device as not collected.
- The app asks for **no Android permissions**: the manifest removes `android.permission.INTERNET`, so
  the OS itself stops any network connection (`aapt2 dump badging` lists only AndroidX's app-internal
  `DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION`, which is not a user permission; CI checks this).
- No account, no login, no analytics, no advertising ID, no crash reporting SDK. The bundled
  libraries (Capacitor's WebView shell, AndroidX, Kotlin, Cordova's framework) send nothing; their
  licences are in the app under Open source licences.
- Backups: `android:allowBackup="false"`, and on Android 12+ the data extraction rules exclude
  everything from cloud backup and device-to-device transfer. Uninstalling removes the save.
- Privacy policy: `site/privacy.html` (NL/EN), served at the Pages root and shown in the game's
  menu. `tests/store-docs.test.ts` checks its claims against the manifest. Any network feature
  updates the page, this section and the form in the same pull request (AGENTS.md, rule 3).

### Content rating (IARC questionnaire)

Category: **Game** (not "Reference, News or Educational", although it teaches; the game parts lead).
Email for the certificate: mark@westerweel.work. Answer every question truthfully; these are the
answers for what the game contains today:

| Topic | Answer | Why |
| ----- | ------ | --- |
| Violence (any kind, including cartoon or fantasy) | No | No fighting, no weapons; "battles" are job interviews and incident calls in a chat window |
| Blood, gore | No | |
| Fear, horror | No | A pager at 3 AM is the scariest thing |
| Sexuality, nudity | No | |
| Bad language, crude humour | No | Mild workplace humour only ("yes, you can delete the database") |
| Drugs, alcohol, tobacco | No | |
| Gambling, simulated gambling | No | The side jobs' chance of getting caught depends on how carefully the player worked plus a seeded roll; nothing is bought or wagered, no casino mechanics |
| Crime, illegal acts (if asked) | Yes, mild and optional | A fixer offers side jobs: reading a fictional company's misplaced files for money. No violence, no real technique; the consequences are fines, probation and community service, and the game says plainly that it is illegal and points to responsible disclosure |
| Users interact or communicate | No | |
| Shares the user's location | No | |
| Digital purchases | No | |
| Unrestricted internet access (browser) | No | The app has no network access at all |
| User-generated content shared with others | No | |

Expected outcome: a low rating (PEGI 3 or 7, ESRB Everyone, USK 0; the crime theme might lift it to
PEGI 12, which is fine for a 13+ audience). Whatever IARC computes is the rating; do not tune
answers to get a lower one.

## Steps for Mark: create the app and the first internal test

Everything below happens in Play Console in a browser, signed in with the developer account. An
agent never does these steps. The AAB is built by an agent on the agents' host:
`~/.local/share/nines/android/nines-0.1.0-2-release-signed.aab` (version 0.1.0, version code 2).
Copy it to the computer you use for Play Console first (for example with scp). Never upload
`nines-0.1.0-1-release-signed.aab`: it predates the licence notices and the privacy page.

**A. Create the app**

1. Open Play Console and choose **Create app**.
2. App name: `Nines: Junior to Senior`. Default language: **English (United States) - en-US**.
3. App or game: **Game**. Free or paid: **Free**.
4. Tick both declarations (Developer Program Policies, US export laws) and choose **Create app**.

**B. Store settings** (left menu: Grow users > Store presence > Store settings)

5. App category: **Game**, category **Role Playing**. Add up to five tags if Play asks.
6. Store listing contact details: email `mark@westerweel.work`, website
   `https://mwest2020.github.io/nines/`. Save.

**C. Main store listing** (Grow users > Store presence > Main store listing)

7. Copy the English title, short description and full description from "English (en-US)" above.
8. Graphics: app icon `store/icon-512.png`; feature graphic `store/feature-graphic-en.png`; phone
   screenshots `store/screenshots/en/01-village.png` to `06-medior-city.png`, in that order. Leave
   tablet screenshots and video empty. Save.
9. Choose **Manage translations > Add your own translation text**, add **Dutch - nl-NL**, and fill
   in the Dutch title, short and full description from "Nederlands (nl-NL)" above. For Dutch, upload
   `store/feature-graphic-nl.png` and `store/screenshots/nl/01-village.png` to `06-medior-city.png`.
   Save.

**D. App content** (Monitor and improve > Policy and programs > App content; or the "Set up your
app" list on the Dashboard)

10. Privacy policy: `https://mwest2020.github.io/nines/privacy.html`. Save.
11. App access: **All functionality in my app is available without any access restrictions**. Save.
12. Ads: **No, my app does not contain ads**. Save.
13. Content rating: start the questionnaire, email `mark@westerweel.work`, category **Game**, and
    answer as in the table "Content rating (IARC questionnaire)" above. Save, then **Submit** the
    rating.
14. Target audience and content: select **13-15, 16-17 and 18 and over** (nothing under 13). Answer
    **No** to "could unintentionally appeal to children". Save.
15. News apps: **No**. COVID-19: **My app is not a publicly available COVID-19 contact tracing or
    status app**. Government apps: **No**. Financial features: **My app doesn't provide any
    financial features**. Health: **My app does not have any health features**.
16. Advertising ID: **No**.
17. Data safety: answer **No** to "Does your app collect or share any of the required user data
    types?", then **Next** and **Submit**. The summary should read "No data collected" and "No data
    shared".

**E. The first internal test release** (Test and release > Testing > Internal testing)

18. Tab **Testers**: choose **Create email list**, name it `Nines internal`, add your own Google
    account's address (and anyone else's who should test, up to 100), save, and tick the list.
19. Tab **Releases**: choose **Create new release**.
20. App integrity / Play App Signing: accept the default, **Use Google-generated key**, the first
    time you are asked. Google keeps the app signing key; our key is only the upload key.
21. App bundles: **Upload** `nines-0.1.0-2-release-signed.aab` (named at the start of this
    section). Play shows version code 2 and version name 0.1.0.
22. Release name: leave Play's default (the version). Release notes: paste "Release notes for the
    first release" above. Choose **Next**.
23. Read the errors and warnings page. Warnings about a missing deobfuscation file or native debug
    symbols are expected (the app has no minified Java and no native code). Errors must be fixed
    first: ask the coding session.
24. Choose **Save and publish** (or **Start rollout to Internal testing**). Internal testing skips
    the full review; it is usually ready within minutes, but a new app's first release can take
    longer (up to a few days) while Google checks it.
25. Back on the Testers tab, copy the **Join on the web** link, open it on your phone with the
    tester's Google account, accept, and install Nines from the Play Store page it links to.
26. Check the upload key once: Test and release > App integrity (older menus: Setup) > App signing
    > **Upload key certificate**
    must show SHA-256 `AA:7C:07:9D:3C:9D:AE:65:D6:95:17:08:2D:12:C0:FC:7D:91:20:94:A7:28:1C:A5:C1:34:9D:7E:FA:35:70:D0`.

**F. Later: production**

27. If the developer account is a personal account created after 13 November 2023, Google first
    requires a **closed test** with at least 12 testers who stay opted in for 14 days in a row.
    Test and release > Testing > Closed testing: create the track, choose its countries or regions,
    add testers (an email list or a Google Group), and roll out a release; unlike internal testing
    it goes through Google's review. Testers must join through the closed track's own opt-in link;
    internal testers do not count. After 14 days, **Apply for production** on the Dashboard: a
    short questionnaire about the test, which Google reviews (allow a few days). An organisation
    account skips this step.
28. Production: Test and release > Production > **Countries / regions**: add the countries (all, or
    a list).
29. **Create new release**: choose **Add from library** and pick the bundle already tested (or
    upload a newer one with a higher version code), paste release notes, **Next**.
30. **Send for review** (on the Publishing overview page if managed publishing is on). Google's
    review of a first production release usually takes a few days; the app goes live when it
    passes, or when you press Publish if managed publishing is on.

## Release

The upload key is `~/.config/nines/upload-keystore.jks` on the agents' host (alias
`nines-upload`, created 27 Nov 2026, certificate SHA-256
`AA:7C:07:9D:3C:9D:AE:65:D6:95:17:08:2D:12:C0:FC:7D:91:20:94:A7:28:1C:A5:C1:34:9D:7E:FA:35:70:D0`).
Its passwords are in `~/.config/nines/keystore.env` (mode 600). Neither file is ever committed or
printed. With Play App Signing, Google holds the app signing key; this is only the upload key, so
a lost upload key can be reset through Play Console support.

Gradle reads the signing config only from the environment: `NINES_KEYSTORE`,
`NINES_KEYSTORE_PASSWORD`, `NINES_KEY_ALIAS`, `NINES_KEY_PASSWORD`. With none set, the release
build is unsigned and says so; with only some set, it stops. A signed build also stops without
`-PninesVersionCode`, or with `NINES_APP_ID` set to anything but `work.westerweel.nines`.

1. Set the version: `version` in `package.json` is the `versionName`; pick a `versionCode`
   higher than the last upload.
2. Build the web game and copy it in: `npm ci && npm run build && npx cap sync android`.
3. Build the signed AAB, one Gradle build at a time and memory-capped on the shared host:

   ```sh
   . ~/.local/opt/android-env.sh
   set -a; . ~/.config/nines/keystore.env; set +a
   cd android
   systemd-run --user --scope -q -p MemoryMax=3G -p MemorySwapMax=0 \
     ./gradlew --no-daemon -PninesVersionCode=<N> bundleRelease
   ./gradlew --stop
   ```

4. Copy it out for Mark, named by version, next to the earlier ones:
   `cp app/build/outputs/bundle/release/app-release.aab ~/.local/share/nines/android/nines-<versionName>-<N>-release-signed.aab`.
5. Check it: `jarsigner -verify app/build/outputs/bundle/release/app-release.aab` says "jar
   verified", and `keytool -printcert -jarfile app/build/outputs/bundle/release/app-release.aab`
   shows the upload key's SHA-256 above (the name in the certificate proves nothing; the
   fingerprint does).
6. **Only Mark** uploads the AAB in Play Console, first to Internal testing ("Steps for Mark"
   above). The first upload enrols the app in Play App Signing and registers this upload key.

Version codes so far: 1 (`nines-0.1.0-1-release-signed.aab`, 27 Nov 2026, never uploaded; do not
upload it), 2 (`nines-0.1.0-2-release-signed.aab`, built from main after #35 merged: the first one
for Play, with the early-player save, the licence notices and the privacy page).

CI (`.github/workflows/ci.yml`, job `android`) builds a debug APK and an unsigned release AAB on
every pull request and push to `main` and keeps both as workflow artifacts for 30 days. The CI
debug APK is signed with a throwaway key per run, so installing a newer one over an older one
needs an uninstall first (which removes the save).
