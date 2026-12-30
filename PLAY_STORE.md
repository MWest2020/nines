# Google Play

App id (package name): `work.westerweel.nines` (Mark, 26 Nov 2026; `NINES_APP_ID` overrides it
for a test build). **Free to download, with one in-app purchase** (Mark, 2 Dec 2026: "junior town
zo leuk mogelijk maken en de full unlock er gewoon opzetten"): Junior Village is free; the rest of
the world opens with a one-time supporter unlock (`supporter_unlock`, €1 for now: an introductory
price, Mark 3 Dec 2026; it was €4.99 at first), no subscription, no ads; everyone who played before the switch-on stays free (In-app product, below). Before that:
free first, no paywall (Mark, 28 Nov 2026: "oftewel kosteloos eerst"). Mark created the app in Play Console (30 Nov
2026) and gave the agents' service account access. Since then **agents upload to internal testing
only**, with the Play Developer API (Mark, 30 Nov 2026: internal testing is what he agreed to).
Closed testing, open testing (beta, alpha), production and every submission for review stay
Mark's: agents ask first and never touch those tracks.

**The contribution** (Mark, 28 Nov 2026: "dat blijft het niet. vragen bijdrage voor
doorontwikkeling"): the supporter unlock is that contribution. The site says "Junior Village is
free" and explains the unlock in its questions.

The paywall is an in-app purchase at the Medior gate, and it lets every early player through for
free (DESIGN.md, Medior City; ARCHITECTURE.md, Saves; the save marks everyone who played before it).
An app published as free can never be switched to paid on Google Play, so the app stays free to
download and the unlock is an in-app product.

**The supporter gate is on** (built switched off on 29 Nov 2026, switched on 2 Dec 2026; In-app
product, below). Version codes 4 to 7 were free with no in-app purchases and no billing permission;
the first build with the gate on and the billing permission went to internal testing (Release,
below). Production follows only after Mark's "ja, productie".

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
| Website | https://worldofnines.com/ once the domain is live (docs/how-to/site.md); until then https://mwest2020.github.io/nines/ |
| Privacy policy URL | https://mwest2020.github.io/nines/privacy.html, later https://worldofnines.com/privacy/ (the same text, `site/privacy.html`; `/privacy.html` redirects there) |
| Default language | English (United States), en-US; translation: Dutch, nl-NL |

## Listing

Lengths are counted in characters, the way Play counts them (title 30, short description 80, full
description 4000). The texts describe the game; privacy facts belong on the privacy page and in Data
safety, not in the pitch (Mark, 28 Nov 2026).

### English (en-US)

**Title** (29 of 30): Nines: a terminal-powered RPG

**Short description** (78 of 80): A pixel RPG for people who like terminals and want to keep their skills sharp.

**Full description** (2598 of 4000):

```text
For people who like terminals, and want (or need) to keep their skills sharp.

Nines is a retro top-down RPG about the actual job. It begins late at night: Tilde, a retired sysop, explains the internet on her old bulletin board, and you wake up in your own house on Loopback Lane, in a bedroom full of consoles and PCs, with the neighbours down the street. Then you start as a Junior in the small pixel-art town next door. Your colleagues have problems, and the server room has a terminal. The machines are simulated; the problems are real-ish:

• A disk that is full, and something that keeps filling it
• An nginx config that fails its own test
• A pipeline that broke for a reason nobody wrote down
• A pod in CrashLoopBackOff, and a Service with no endpoints
• A storage bucket that went public, and a GPU somebody forgot to turn off
• And yes, once, DNS

You type real commands (ls, df, du, grep, systemctl, journalctl, nginx -t, git, kubectl and friends) into an in-game terminal with a built-in editor. It is a simulator, so nothing you break is real, but the game will tell you exactly what you broke. Yes, you can delete the database. Stuck? Ask the AI for a hint. It costs tokens, and it takes a cut of your reward. Reading the logs is free.

Between incidents come the conversations: a system-design interview at the whiteboard, a pager at 3 AM, a Friday afternoon of scope creep. Pick your answers, put the steps in order, keep your nerve.

• Junior Village, then Medior City, then Senior Metropolis: companies that hire you, a SOC shift and a data centre
• Six career paths: software engineer, SRE, DevOps, platform engineer, systems engineer or ethical hacker
• Kubernetes and Cloud learning branches that follow the topics of real certifications
• Money from fixed incidents, spent on homelab gear; the Raspberry Pi is a start
• Karma: a fixer behind the office pays well for shady jobs. The consequences are yours
• Or go independent: skip the procedures, get paid more, get billed for the damage
• Play in English or Dutch
• Three saved games, each with its own name, side by side
• Made for your phone too: turn it sideways and the terminal fills the screen, about 80 columns wide. Scroll with a finger, pinch to resize the text, double-tap a suggested command to run it
• Touch controls for the map, portrait and landscape, and full keyboard support

Free to download. Junior Village is free; the rest of the world opens with a one-time supporter unlock, an in-app purchase. No subscription, no ads. Everyone who played before the unlock existed keeps playing all of it for free.
```

### Nederlands (nl-NL)

**Titel** (29 van 30): Nines: a terminal-powered RPG (the brand line stays English, as in the feature graphic)

**Korte beschrijving** (76 van 80): Pixel-RPG voor wie graag in de terminal zit en z'n skills scherp wil houden.

**Volledige beschrijving** (2761 van 4000):

```text
Voor wie graag in de terminal zit en z'n skills scherp wil (of moet) houden.

Nines is een retro top-down RPG over het echte werk. Het begint 's avonds laat: Tilde, een gepensioneerde sysop, legt op haar oude BBS het internet uit, en je wordt wakker in je eigen huis aan de Loopbacklaan, in een slaapkamer vol consoles en pc's, met de buren verderop in de straat. Daarna begin je als Junior in het kleine pixeldorp ernaast. Je collega's hebben problemen, en in de serverruimte staat een terminal. De machines zijn gesimuleerd, de problemen bijna echt:

• Een volle schijf, en iets wat hem steeds weer vult
• Een nginx-config die zijn eigen test niet haalt
• Een pipeline die stuk is om een reden die niemand opschreef
• Een pod in CrashLoopBackOff, en een Service zonder endpoints
• Een bucket die ineens openbaar staat, en een GPU die iemand vergat uit te zetten
• En ja, één keer: DNS

Je typt echte commando's (ls, df, du, grep, systemctl, journalctl, nginx -t, git, kubectl en meer) in een terminal in het spel, met een ingebouwde editor. Het is een simulator: wat je sloopt is niet echt, maar het spel vertelt je precies wát je sloopte. Ja, je kunt de database weggooien. Vast? Vraag de AI om een hint. Dat kost tokens, en hij strijkt een deel van je beloning op. Logs lezen is gratis.

Tussen de storingen door komen de gesprekken: een system-design-interview aan het whiteboard, een pager om 3 uur 's nachts, een vrijdagmiddag vol scope creep. Kies je antwoorden, zet de stappen op volgorde en houd het hoofd koel.

• Juniordorp, dan Mediorstad, dan Seniormetropool: bedrijven die je aannemen, een SOC-dienst en een datacenter
• Zes loopbanen: software engineer, SRE, DevOps, platform engineer, systems engineer of ethical hacker
• Leerpaden voor Kubernetes en Cloud, langs de onderwerpen van echte certificeringen
• Verdien geld met opgeloste storingen en koop homelab-spullen; een Raspberry Pi is het begin
• Karma: een fixer achter het kantoor betaalt goed voor schimmige klusjes. De gevolgen zijn voor jou
• Of word zzp'er: sla de procedures over, verdien meer, betaal zelf de schade
• Speel in het Nederlands of het Engels
• Drie opgeslagen spellen, elk met een eigen naam, naast elkaar
• Ook gemaakt voor je telefoon: houd hem dwars en de terminal vult het scherm, zo'n 80 kolommen breed. Scroll met je vinger, knijp om de letters groter of kleiner te maken, tik twee keer op een voorgestelde opdracht om hem uit te voeren
• Aanraakbediening voor de kaart, staand en liggend, en volledige toetsenbordbediening

Gratis te downloaden. Juniordorp is gratis; de rest van de wereld gaat open met een eenmalige supporter-unlock, een in-app-aankoop. Geen abonnement, geen advertenties. Wie al speelde voordat de unlock bestond, speelt alles gratis verder.
```

### Graphics

All generated by scripts in `tools/store/` and checked against Play's rules by
`tests/store-docs.test.ts`.

| Play field | File |
| ---------- | ---- |
| App icon (512 x 512, 32-bit PNG) | `store/icon-512.png` |
| Feature graphic (1024 x 500, 24-bit PNG), English | `store/feature-graphic-en.png` |
| Feature graphic, Dutch | `store/feature-graphic-nl.png` |
| Phone screenshots, English (8: 1080 x 1920, the two terminal shots 1920 x 1080, a phone held sideways) | `store/screenshots/en/01-village.png` ... `08-metropolis.png` |
| Phone screenshots, Dutch (8, the same sizes) | `store/screenshots/nl/01-village.png` ... `08-metropolis.png` |
| Tablet screenshots, video | none (optional; leave empty) |

The screenshots come from the web build (the same `dist/` the app carries) in a phone-sized
browser at 360 x 640 CSS px and 3x pixels, with the touch controls on: the app's own layout, but not
a photo of a real phone (that check is issue #20). Upload them in their number order: village with the D-pad, the terminal held sideways (twice), a battle,
the Career Trail, the career coach, Medior City, Senior Metropolis. To make them again after a change to the game:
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

### Release notes, 0.1.1 (12)

The production release of 13 Dec 2026 (Mark's mail of 12 Dec 2026: "Submit to store"), sent by
`tools/store/play_production.py`, which reads them from here (Play allows 500 characters per language).

```text
<en-US>
A new start: Tilde, a retired sysop on her old bulletin board, explains the internet and asks your name, look and age. You wake up in your own house on Loopback Lane, in a bedroom full of consoles and PCs, meet the neighbours and walk into Junior Village for your first job. Saved games carry on as before; Replay the intro is in the menu.
</en-US>
<nl-NL>
Een nieuw begin: Tilde, een gepensioneerde sysop op haar oude BBS, legt het internet uit en vraagt je naam, uiterlijk en leeftijd. Je wordt wakker in je eigen huis aan de Loopbacklaan, in een slaapkamer vol consoles en pc's, ontmoet de buren en loopt Junior Village in voor je eerste klus. Opgeslagen spellen gaan gewoon verder; Intro opnieuw spelen staat in het menu.
</nl-NL>
```

### Release notes, 1.1.0 (13)

Store version 1.1.0 (Mark's mail of 29 Dec 2026, 23:56: "Ja live", on "Nines 1.1 ja"), on Google Play and the App Store
together, built from main with the release flags saveSlots, menuGroups and baziboCode on; sent by
`tools/store/play_production.py --with-texts --commit` (Play allows 500 characters per language).

```text
<en-US>
Three saved games: start a new game next to the one you play, give each its own name, and carry one to another device with Transfer progress (menu > Saved games). A tidier menu: what you need while playing is on the first page, the rest under Settings and Help & info. Have a code for the supporter unlock? Menu > Settings > Have a code?
</en-US>
<nl-NL>
Drie opgeslagen spellen: begin een nieuw spel naast het spel dat je speelt, geef elk een eigen naam en neem er een mee naar een ander apparaat met Voortgang overzetten (menu > Opgeslagen spellen). Een overzichtelijker menu: wat je tijdens het spelen nodig hebt op de eerste pagina, de rest onder Instellingen en Help & info. Heb je een code voor de supporter-unlock? Menu > Instellingen > Heb je een code?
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
| Advertising ID | No, the app does not use an advertising ID (the manifest's user permissions are `CAMERA`, `com.android.vending.BILLING` and `ACCESS_NETWORK_STATE`; no `AD_ID`) |
| Contains in-app purchases | **Yes** (since the switch-on, 2 Dec 2026: the supporter unlock; In-app product, below) |
| Contains ads | No |

### Data safety

- Does your app collect or share any of the required user data types? **No.** Play's form then
  asks nothing about data types, encryption in transit or deletion.
- Why that is true: the save (progress, settings) is written to the WebView's `localStorage` inside
  the app's private storage and never leaves the device; Play counts data that is only processed on
  the device as not collected.
- The app asks for **two Android permissions, `android.permission.CAMERA` and
  `com.android.vending.BILLING`** (Google Play Billing, for the supporter unlock), plus the billing
  library's network-state permission (below), and nothing else;
  the manifest removes `android.permission.INTERNET`, so the OS itself stops any network connection
  of the app (billing talks to the Play Store app on the device, which does the networking).
  The Billing Library's own dependency (Google's datatransport) also brings
  `android.permission.ACCESS_NETWORK_STATE` ("view network connections", a normal permission
  granted at install: it can see whether the phone is online, it cannot connect); it is kept
  because that library calls the connectivity service unguarded, and with INTERNET removed it
  sends nothing. `aapt2 dump badging` lists CAMERA, BILLING, ACCESS_NETWORK_STATE and AndroidX's app-internal
  `DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION`, which is not a user permission; CI fails on anything
  else, and on a camera that is a required feature: `android.hardware.camera` is
  `android:required="false"`, so phones without a camera can still install.
- No account, no login, no analytics, no advertising ID, no crash reporting SDK. The bundled
  libraries (Capacitor's WebView shell, AndroidX, Kotlin, Cordova's framework, Google Play Billing
  through cordova-plugin-purchase) send nothing of their own; their
  licences are in the app under Open source licences.
- Transfer progress (menu; ARCHITECTURE.md, Saves, Moving progress) does not change these answers:
  the player exports the save to a file they save themselves (Android's save-as screen), shows QR
  codes, or copies a code; the app sends nothing, and no developer or third party receives it.
  Play counts data as collected only when it leaves the device to the developer or a third party,
  and a transfer the user starts to a place they choose is neither.
- **The camera** (Mark, 30 Nov 2026, https://github.com/MWest2020/nines/issues/43: "JA") does not
  change these answers either. It scans the other device's progress QR codes live in Transfer
  progress, and nothing else: the app asks for it at runtime, only when the player opens "Scan QR
  codes" (Android's own permission dialog, through Capacitor's WebView; no camera plugin), reads
  the frames in memory on the device (BarcodeDetector or `jsqr`), keeps only the progress code it
  finds, and stops the camera when the scan view closes or the app goes to the background. No frame
  is stored, and the app cannot send one: it has no INTERNET permission. Google's Data safety
  guidance: data that is only processed on the device and never sent off it is not "collected", so
  the form stays **No** for "Photos and videos" and every other type. A "no" to the permission is
  fine: the scan view says so and offers a picture of the codes, a `.nines` file or a pasted code.
- **Permissions on the listing.** Play shows "Camera" under the app's permissions. `CAMERA` is a
  dangerous (runtime) permission, asked in context as Play's permissions policy wants, but not one
  of those that need a **Play Console declaration form** (SMS, call log, all-files access, photo and
  video access, background location, package visibility and the like), so there is no form;
  the only place the camera is explained is the privacy page and, if Play ever asks, this section.
- Backups: `android:allowBackup="false"`, and on Android 12+ the data extraction rules exclude
  everything from cloud backup and device-to-device transfer. Uninstalling removes the save.
- The supporter unlock (In-app product, below) keeps these answers at **No data collected**: see
  "Data safety at the switch-on" below.
- Privacy policy: `site/privacy.html` (NL/EN), served at the Pages root and shown in the game's
  menu; it says what the camera does in both languages. `tests/store-docs.test.ts` checks its
  claims against the manifest (CAMERA and nothing else, the camera feature optional). Any network feature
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
| Digital purchases | **Yes** | The supporter unlock, a one-time in-app purchase (since 2 Dec 2026; In-app product, below) |
| Unrestricted internet access (browser) | No | The app has no network access at all |
| User-generated content shared with others | No | |

Expected outcome: a low rating (PEGI 3 or 7, ESRB Everyone, USK 0; the crime theme might lift it to
PEGI 12, which is fine for a 13+ audience). Whatever IARC computes is the rating; do not tune
answers to get a lower one.

## Steps for Mark: create the app and the first internal test

Everything below happens in Play Console in a browser, signed in with the developer account.

**Done by an agent on 30 Nov 2026, through the API** (edit `11808024145493118642`): the English
and Dutch title, short and full description (step 7, 9), the icon, both feature graphics and seven
phone screenshots per language (8, 9), and the first internal release: version code 4
(`nines-0.1.0-4-release-signed.aab`, version 0.1.0, built from main after #55) with the release
notes, status completed (19 to 22, 24). The contact details are the ones Mark set
(`hallo@bazibo.nl`, `http://worldofnines.com`); the agent left them alone. Steps A and 19 to 24
below are kept for reference; what is left for Mark is B, D, 18, 25 and 26. Never upload
`nines-0.1.0-1-release-signed.aab`.

**A. Create the app**

1. Open Play Console and choose **Create app**.
2. App name: `Nines: a terminal-powered RPG`. Default language: **English (United States) - en-US**.
3. App or game: **Game**. Free or paid: **Free**.
4. Tick both declarations (Developer Program Policies, US export laws) and choose **Create app**.

**B. Store settings** (left menu: Grow users > Store presence > Store settings)

5. App category: **Game**, category **Role Playing**. Add up to five tags if Play asks.
6. Store listing contact details: email `mark@westerweel.work`, website
   `https://mwest2020.github.io/nines/`. Save.

**C. Main store listing** (Grow users > Store presence > Main store listing)

7. Copy the English title, short description and full description from "English (en-US)" above.
8. Graphics: app icon `store/icon-512.png`; feature graphic `store/feature-graphic-en.png`; phone
   screenshots `store/screenshots/en/01-village.png` to `08-metropolis.png`, in that order. Leave
   tablet screenshots and video empty. Save.
9. Choose **Manage translations > Add your own translation text**, add **Dutch - nl-NL**, and fill
   in the Dutch title, short and full description from "Nederlands (nl-NL)" above. For Dutch, upload
   `store/feature-graphic-nl.png` and `store/screenshots/nl/01-village.png` to `08-metropolis.png`.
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

## In-app product: the supporter unlock (switched on 2 Dec 2026)

**Mark's decision** (29 Nov 2026, "klinkt goed" on this proposal):

- Everything stays free until Senior Metropolis is ready.
- Build the paygate now but leave it switched off, so that switching it on later is a single flag.
- The gate sits at the Medior City border. Behind it is everything after Junior Village; the Career
  Trail, the terminal and Junior Village stay free.
- A one-time "supporter unlock" of about €4.99. No subscription, no ads. (Since 3 Dec 2026 €1, an
  introductory price: see **Introductory price** below.)
- In the app it goes through Google Play Billing; in the browser through Stripe plus an unlock code,
  like Bazibo.
- Every early player (the `earlyPlayer` save marker) passes for free.
- A week before it goes on there is a short in-game and site announcement. Build that as a second
  flag, also off.

**Switched on** (Mark, 2 Dec 2026: "nah, ik denk junior town zo leuk mogelijk maken en de full
unlock er gewoon opzetten"): `enabled: true` in `src/core/paywall.json`, with no countdown notice
first ("gewoon opzetten"). Nobody who played before meets the gate: every save made while it was off
holds `earlyPlayer: true` (ARCHITECTURE.md, Saves; `tests/core/paygate.test.ts`). The billing plugin
(`cordova-plugin-purchase` 13.20.0) and its adapter (`src/game/billing-native.ts`) came with it.

How it is built: ARCHITECTURE.md, Saves, The supporter gate. For this page:

| What | Value |
| ---- | ----- |
| Product type | One-time product, non-consumable (bought once, never consumed; the app acknowledges it) |
| Product ID | `supporter_unlock` (permanent in Play Console: an id can never be reused) |
| Name | Supporter unlock / Supporter-unlock |
| Description | Opens everything after Junior Village: Medior City, the career paths, the Kubernetes path and the Cloud branch, and every later town. Once, no subscription. / Opent alles na Junior Village: Medior City, de loopbaanpaden, het Kubernetes-pad en de cloudtak, en elke latere stad. Eenmalig, geen abonnement. |
| Default price | EUR 1.00 for now, an introductory price (other countries: Play's converted prices); EUR 4.99 until 3 Dec 2026 |
| Who gets it free | every early player: the game never shows them the gate (no Play entitlement needed) |
| Purchase option | `supporter-unlock`, a "buy" option, legacy-compatible, active |
| Made by | `tools/store/play_product.py` (the monetization `onetimeproducts` API; EUR 1.00 in every euro country, the other countries Play's conversion of the same amount before tax, read back on 3 Dec 2026 as USD 0.89, GBP 0.79, CHF 0.80; the price is `EUR_AMOUNT` at its top, `--read` reads the product back). Play refuses it until a bundle with the billing permission is on a track |

**Introductory price** (Mark, 3 Dec 2026: "ik denk 1 euro is een betere prijs voorlopig. Bij unlocking
vermelden dat het tijdelijk is"). The unlock costs EUR 1.00 for now, in every euro country (Play's
conversion elsewhere), and the gate screen says so in one calm line next to the price: "Introductory
price: €1 for now" / "Introductieprijs: tijdelijk €1". No countdown, no end date, no "last chance":
"for now" is all it promises. In the app the price in that line is Google Play's own (the product
details, `billing.price()`), so it stays right when the price changes; only the label is fixed, the
`introPrice` flag in `src/core/paywall.json`. When the price changes for good: change `EUR_AMOUNT` in
`tools/store/play_product.py` and run it, set `price` (the website's) and turn `introPrice` off in
`paywall.json`, and change the site's FAQ (`web/copy.mjs`). An unlock bought at the introductory
price stays bought. The store listing names no price and no "introductory" claim, on purpose: Play's
metadata policy (https://support.google.com/googleplay/android-developer/answer/9898842) treats
time-limited price claims as promotional and misleading metadata once they go stale, and Play
already shows "In-app purchases" and the local price itself. The same goes for the product's own
title and description in `play_product.py`: no price in them.

**Payments policy** (https://support.google.com/googleplay/android-developer/answer/9858738). The
app sells the unlock only through Google Play Billing and never leads a player to another way to
pay: in the app the gate screen has no website and no web price, the `#unlock=` link
is ignored, and the notice a week before names no price (Play shows its own). An unlock bought on
the website and carried in with Transfer progress is honoured (content bought elsewhere may be used
in the app), but the app never says that a web code exists. The store listing (step 8 below) must
not mention web codes, Stripe or the web price either. `tests/core/paygate.test.ts` checks the
notice; the screen's web texts appear only for `billing.kind === 'code'`, which the
app never gets (`src/game/paygate.ts billingFor`).

**A code the player already has** (release flag `baziboCode`, on since Mark's "Ja live" of 29 Dec 2026, 23:56, in store builds from 1.1.0; his mail of
29 Dec 2026, "ja, ook in de apps. doen", AGENTS.md rule 3). As Cortibo's and Bazibo's Android apps: the gate screen
gets "Have a code?" and a field under Buy and Restore, and the menu's Settings the same row. It takes a NINES1 or a
Bazibo `BZB1.` code, checked offline (Android System WebView 137+; an older one says to update it), stored like a
web code. Section 2 requires Play Billing for payments accepted in the app; redeeming a code bought elsewhere is not
one, and Play's "Understanding the Payments policy" allows content paid for elsewhere to be used in the app. Section 4
forbids leading users to another payment method, so the field names no price, link, website or other app before a
code is in. The app has no INTERNET permission and sends nothing: Data safety stays **No data collected**.

**The billing plugin** (chosen on 29 Nov 2026, added at the switch-on on 2 Dec 2026). Adding any
Google Play Billing plugin merges `com.android.vending.BILLING` into the manifest (the Billing
Library 9.0.0 manifest declares it, and nothing else: no `INTERNET`, because billing talks to the
Play Store app, which does the networking; read from `billing-9.0.0.aar` on Google's Maven on 29 Nov
2026, and to be checked again on the merged release manifest of the chosen plugin version, which
CI's manifest check does) and makes Play show "Contains in-app purchases" on the
listing. CI's manifest check refuses every permission today; the switch-on pull request allows
exactly `com.android.vending.BILLING` next to AndroidX's internal one. Candidates checked on 29 Nov
2026, for Capacitor 8 and a one-time non-consumable without a server:

| Plugin | Version | Licence | Billing Library | Notes |
| ------ | ------- | ------- | --------------- | ----- |
| `cordova-plugin-purchase` | 13.20.0 (27 Oct 2026) | MIT | 9.0.0 | Runs in Capacitor 8 through its Cordova layer; Bazibo ships it with the same toolchain (its `web/js/billing-native.js` adapter fits `src/core/billing.ts`); receipt validation is optional (none: no server, no request of ours); also covers the App Store if iOS ever comes. **Recommended.** |
| `@capgo/native-purchases` | 8.11.0 (26 Nov 2026) | MPL-2.0 | 9.1.0 | A native Capacitor 8 plugin; releases several times a week (pick one at least two weeks old, AGENTS.md rule 6); MPL-2.0 adds a file-level copyleft notice to the licence check |
| `@revenuecat/purchases-capacitor` | 15.0.0 | MIT | (RevenueCat SDK) | Needs RevenueCat's servers: a third party seeing every purchase; ruled out (AGENTS.md, rule 3) |

**Data safety at the switch-on.** Still "No data collected": there is no receipt server, the
purchase is made in Google Play's own purchase screen with Google as the seller of record, and the
app only reads Play's answer on the device and writes `unlock: "play"` into the local save. Nothing
leaves the device to Mark or a third party. Re-read Google's Data safety guidance for "Purchase
history" at the switch-on and answer what is true then; if a receipt server is ever added, the
answer becomes Yes.

**The order of steps at the switch-on, as it went (2 Dec 2026).** Step 1, the notice a week before,
was skipped on Mark's word ("gewoon opzetten"). Agents did 2, 4 and 5 (the product through the
API), and 7 and 8 as far as this page and the listing go; what stays Mark's: 3 if Play asks, 6, the
App content answers in Play Console (7), and production (9). The plan as it was written:

1. A week before: an app version with `announce` on and `announceDate` set (paywall.json) goes
   through the normal release ("Release", below), together with the site; the notice tells players
   the date and that early players stay free.
2. Agents open the switch-on pull request: the billing plugin, its adapter behind
   `src/core/billing.ts`, CI allowing `com.android.vending.BILLING`, the licence notices, a durable
   early-player proof (ARCHITECTURE.md, Saves), `enabled: true`, and this page's answers. Not merged
   yet.
3. Payments profile: Setup > **Payments profile** must exist (a merchant account; Bazibo's may
   already be one).
4. Upload a build from that pull request to **Internal testing**: Play Console only lets you create
   in-app products once an uploaded bundle contains the billing permission.
5. Monetize with Play > Products > **One-time products** > Create: Product ID `supporter_unlock`,
   name, description and price from the table above; add a "Buy" purchase option; **Activate**.
6. Setup > **License testing**: add the testers' Google accounts; buy, refund and restore once on a
   device (a test purchase costs nothing).
7. Policy > App content: **Contains in-app purchases: Yes**; the IARC questionnaire again with
   **Digital purchases: Yes** (the rating gains "In-app purchases"); Data safety as above.
8. Store listing: say it plainly in both languages: Junior Village free, a one-time supporter unlock
   for everything after it, early players free.
9. Merge the switch-on pull request, release to production (Mark sends it for review; never replace
   a version in review without asking him).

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
2. Build the web game for that version code and copy it in:
   `npm ci && NINES_VERSION_CODE=<N> npm run build && npm run check:dist && npx cap sync android`
   (with no `NINES_*` test variable set: the build refuses a test build into `dist/`; the one
   exception is `NINES_TEST_ROUTE=on` for an internal-testing build with the hidden test route,
   built with Gradle's `-PninesTestRoute` and **never promoted to production**:
   docs/how-to/test-route.md). The menu
   shows "Nines <versionName> (<N>)" from it, and the signed build stops when the web files were
   built for another version code (`dist/version.json`).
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
6. Upload to **internal testing only** with the Play Developer API (the service account in
   `~/.config/bubbels/play-service-account.json`; one edit: the bundle, the internal track with
   the release notes, commit). Any other track, and any submission for review, is Mark's call: ask
   first. The first upload (version code 4, 30 Nov 2026) enrolled the app in Play App Signing with
   this upload key.
   **The store listing is not part of an internal upload.** The listing (texts, icon, feature
   graphics, screenshots) is the live store page for every track, production included: an edit
   that carries it changes what everyone sees, whatever track its bundle goes to (3 Dec 2026: the
   internal uploads of 8 and 9 put the gate's copy and new graphics on the live page while
   production was still 7 without the gate). The upload script (the agents' own,
   `~/.local/state/experiments/nines_play_internal.py` on the agent host, not in this repository)
   pushes it only with an explicit `--listing` (off by default), and that goes with a production release, on Mark's word. Listing
   changes wait in this file and in `store/` until then.
   **Listing texts alone** go with `tools/store/play_listing.py`: `--read` (the default) reads the
   live texts back and fails when one names a price, `--dry-run` shows what would go, and `--push`
   sends the title, short and full description of both languages in one edit, with no bundle, no
   track and no images, then reads them back. Pushing is Mark's word too: on 4 Dec 2026 ("moet
   overal prijs 1 euro zijn", #88) it replaced the live page's "€4.99" with this file's price-free
   paragraph (edit 13213634556924008871, read back the same day; production 7 and internal 9 untouched).
   **Phone screenshots** go with `tools/store/play_images.py`: a dry run by default (it checks the
   files in `store/screenshots/en` and `nl` against Play's size rules and compares their sha256 with
   the live ones), `--commit` replaces them in one edit (per language `deleteall`, then each file in
   name order, each upload checked against the file's sha256), with no bundle, no track and no
   price; `--with-texts` puts the listing texts of this file in the same edit. It checks the tracks
   before the commit and reads screenshots and tracks back after it. Committing is Mark's word too.
   Both scripts commit with `changesInReviewBehavior=ERROR_IF_IN_REVIEW`: the API's default cancels a
   submission that is in Google's review and resubmits it with the edit, so while a release is in
   review they refuse and discard the edit; run them again once the review is done.
   **A production release** goes with `tools/store/play_production.py <aab> --name "<versionName> (<N>)"`,
   on Mark's word only: a dry run by default (the AAB's version code above every track's, no
   production release in review or waiting, the notes of the section "Release notes, <name>" above
   within Play's 500 characters, nothing uploaded); `--commit` uploads the bundle, sets production to
   that one release (status completed) and commits with `ERROR_IF_IN_REVIEW`, then reads the tracks
   back; `--with-texts` puts this file's listing texts in the same edit (the screenshots stay).

Version codes so far: 1 (`nines-0.1.0-1-release-signed.aab`, 27 Nov 2026, never uploaded; do not
upload it), 2 (`nines-0.1.0-2-release-signed.aab`, built from main after #35 merged: the first one
for Play, with the early-player save, the licence notices and the privacy page; never uploaded),
3 (`nines-0.1.0-3-release-signed.aab`, 29 Nov 2026, save format 7; never uploaded), 4
(`nines-0.1.0-4-release-signed.aab`, built from main after #55 with CAMERA and the
wildEncounters flag; uploaded to internal testing on 30 Nov 2026, release "0.1.0 (4)", status
completed), 5 to 7 (fixes; 7 went to production review on Mark's word). 11 (`nines-0.1.0-11-release-signed.aab`, 12 Dec 2026, built from main afcfdfd with the
release flag mobileTerminal on: the terminal on a phone; for production on Mark's "Needs to go live on the
playstore as well" of 11 Dec 2026; release notes in `~/.local/state/experiments/nines_play_production_v11.py`; sent by Mark himself, edit 08341357020228302596). 12 (`nines-0.1.1-12-release-signed.aab`, versionName 0.1.1, 13 Dec 2026, built from main 3c61c71 plus the version bump, with the release flag newGameIntro on: the new-game intro; for production on Mark's "Submit to store" of 12 Dec 2026; sent with `tools/store/play_production.py --with-texts --commit`, edit 18172955318964048607, the release notes and listing texts of this file, the screenshots unchanged; read back: production 0.1.1 (12) completed, in Google's review; published the same night, 13 Dec 2026). 13 (`nines-1.1.0-13-release-signed.aab`, versionName 1.1.0, 30 Dec 2026, built from main 298a3a3 (#195) with the release flags saveSlots, menuGroups and baziboCode on, sha256 `a7683f3fcbce1279dc5e5f9674f89617510ab97dee77854cd30b7bedd3f92fe6`, `~/.local/state/experiments/nines-aab13.sh`; for production on Mark's "Ja live" of 29 Dec 2026, 23:56, on "Nines 1.1 ja"; sent with `tools/store/play_production.py --with-texts --commit`, edit 13762934083423785377, the release notes "1.1.0 (13)" and the listing texts of this file, the screenshots unchanged; read back: production 1.1.0 (13) completed, in Google's review). The first bundle with
the supporter gate on and the billing permission is the next free code after the highest on any
track (check the tracks first: another agent may have uploaded meanwhile), internal testing only,
built without the test route so that the same bundle can go to production after Mark's "ja,
productie".

CI (`.github/workflows/ci.yml`, job `android`) builds a debug APK and an unsigned release AAB on
every pull request and push to `main` and keeps both as workflow artifacts for 30 days. The CI
debug APK is signed with a throwaway key per run, so installing a newer one over an older one
needs an uninstall first (which removes the save).
