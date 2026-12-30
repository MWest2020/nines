# App Store: Nines for iPhone and iPad

The iOS app's page in App Store Connect (docs/how-to/ios.md, issue #98). `tools/store/app_store.py` sets
everything here through the App Store Connect API; App Privacy is the one part the API cannot set (below).
The descriptions are the Google Play ones (PLAY_STORE.md, Listing) without what belongs to another store:
never anything about Google Play, Android or a price outside the App Store here (guideline 2.3.10).
Limits: name and subtitle 30, keywords 100 (comma-separated), promotional text 170, purchase name 30,
purchase description 45, description 4000. `tests/ios.test.ts` checks them.

App Store Connect app `6847529410`, bundle ID `work.westerweel.nines`, SKU `nines-ios`, primary language
English (U.S.), Dutch as the second language. Version 1.0 (live since 23 Dec 2026), then 1.1.0 (30 Dec 2026): the
version is `package.json`'s, its What's New the sections below.

## en-US

- Name: Nines: a terminal-powered RPG
- Subtitle: Real commands, a pixel world
- Keywords: linux,sysadmin,devops,sre,kubernetes,shell,command line,bash,pixel art,retro,career,simulator
- Promotional text: Type real commands into a simulated terminal, fix incidents for your colleagues, and work your way from Junior Village to Senior Metropolis.
- Purchase name: Supporter unlock
- Purchase description: Every town after Junior Village, once

## nl-NL

- Name: Nines: a terminal-powered RPG
- Subtitle: Echte commando's, pixelwereld
- Keywords: linux,sysadmin,devops,sre,kubernetes,shell,commandline,bash,pixelart,retro,loopbaan,ict,leren
- Promotional text: Typ echte commando's in een gesimuleerde terminal, los storingen op voor je collega's en werk je op van Junior Village naar Senior Metropolis.
- Purchase name: Supporter-unlock
- Purchase description: Alles na Junior Village, eenmalig

## en-US description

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
• Made for the iPhone: turn it sideways and the terminal fills the screen, about 80 columns wide. Scroll with a finger, pinch to resize the text, double-tap a suggested command to run it
• Touch controls for the map, portrait and landscape, and full keyboard support on an iPad with a keyboard

Free to download. Junior Village is free; the rest of the world opens with a one-time supporter unlock, an in-app purchase. No subscription, no ads, no account.

## nl-NL description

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
• Gemaakt voor de iPhone: houd hem dwars en de terminal vult het scherm, zo'n 80 kolommen breed. Scroll met je vinger, knijp om de letters groter of kleiner te maken, tik twee keer op een voorgestelde opdracht om hem uit te voeren
• Aanraakbediening voor de kaart, staand en liggend, en volledige toetsenbordbediening op een iPad met toetsenbord

Gratis te downloaden. Juniordorp is gratis; de rest van de wereld gaat open met een eenmalige supporter-unlock, een in-app-aankoop. Geen abonnement, geen advertenties, geen account.

## en-US what's new, 1.1.0

Three saved games: start a new game next to the one you play, give each its own name, and carry one to another device with Transfer progress (menu > Saved games).

A tidier menu: what you need while playing is on the first page; the rest is under Settings and Help & info.

Have a code for the supporter unlock? Menu > Settings > Have a code?

## nl-NL what's new, 1.1.0

Drie opgeslagen spellen: begin een nieuw spel naast het spel dat je speelt, geef elk een eigen naam en neem er een mee naar een ander apparaat met Voortgang overzetten (menu > Opgeslagen spellen).

Een overzichtelijker menu: wat je tijdens het spelen nodig hebt staat op de eerste pagina, de rest onder Instellingen en Help & info.

Heb je een code voor de supporter-unlock? Menu > Instellingen > Heb je een code?

## Everything else

- URLs: support `https://worldofnines.com/support/` (Dutch: `https://worldofnines.com/nl/hulp/`), marketing
  `https://worldofnines.com/` (Dutch: `https://worldofnines.com/nl/`), privacy policy
  `https://worldofnines.com/privacy/` (Dutch: `https://worldofnines.com/nl/privacy/`).
- Category: Games, subcategories Role Playing and Simulation.
- Copyright: 2026 Westerweel Work
- Price: free. Availability: every territory, new ones too.
- Content rights: uses third-party content, with the rights: CC0 art and sounds (ASSETS.md) and the
  open-source libraries under their licences (in the app: menu › Open source licences), as Bazibo.
- Age rating: no violence, no horror, no sexual content, no profanity, no drugs, no gambling, no contests,
  no loot boxes, no unrestricted web access, no user-generated content, no chat, no advertising, no
  parental controls, no age assurance. Mature or suggestive themes: infrequent/mild (the optional side jobs
  for a fixer: reading a fictional company's misplaced files, with fines and probation as the consequence;
  PLAY_STORE.md, Content rating). Not made for kids (Kids category off).
- Release: automatically after approval.
- In-app purchase: Non-Consumable, product ID `supporter_unlock` (the same as on Google Play), reference
  name "Supporter unlock", € 0,99 (Apple's price point nearest € 1 in the Netherlands; Apple equalises the
  other countries), Family Sharing on, every territory, the review screenshot
  `store/app-store/iap-review.png` (the gate screen in the iPhone app, with Buy and Restore purchase).
- App Privacy (Mark, in App Store Connect; there is no API): "No, we do not collect data from this app".
  True while the release flags `mentorHints`, `codeActivation`, `webShop` and `cloudSave` stay out of the
  app (`src/core/flags.json`; the first two are web only in any case): the save and the purchase stay on the
  device, StoreKit runs the payment with no receipt server of ours, and the app has no analytics, ads,
  tracking or crash reporting (`ios/App/App/PrivacyInfo.xcprivacy`, `tests/ios.test.ts`).

## Review notes

No account and no login: every part of the game works without one.

Nines is a top-down pixel-art RPG about working in IT. The player types commands into a simulated terminal (nothing runs on the device or on a server: every machine is a small model inside the game). A new game opens with a short intro that asks a name, a look and an age for the story (who waits downstairs at home); any answer works, and the answers stay on the device, in the save, then the player wakes up on Loopback Lane and walks into Junior Village. The first quest (Femke, in Junior Village) sends the player to the server room: stand in front of a rack and tap the round "use" button to open its terminal. On an iPhone the terminal asks to turn the phone sideways (about 80 columns); the keyboard then comes up for typing. On an iPad it works either way.

The in-app purchase: one Non-Consumable, "supporter_unlock" (Supporter unlock). Junior Village, the Career Trail and the terminal are free; the unlock opens every town after Junior Village. To reach it at once: open the menu (three bars, top right) and tap "Supporter unlock". The screen shows "Buy for <price>" with the App Store's price and "Restore purchase" under it. The same screen opens when the player walks into the gate to Medior City without the unlock.

The camera is used only in menu > Transfer progress > Scan QR codes, to read the QR codes that another device shows of a saved game. Frames are read on the device and never stored or sent. Saying no is fine: the player can open a .nines save file, pick a picture of the codes, or paste the saved game as text instead. These are saved games, not purchase codes.

A code: menu (three bars, top right) > Settings > "Have a code?" takes a code for the same supporter unlock that a player bought earlier on our website or in our other app Bazibo (guideline 3.1.3(b), multiplatform services). The code is checked on the device, offline; nothing is sent. The app never shows a price, a link or any other way to buy outside the App Store, and the code field is never on the purchase screen; the same supporter unlock is always for sale as this in-app purchase.

The game follows the device language (English or Dutch); menu > Language switches it. Nothing is sent from the app to our servers: progress stays on the device.

## Review notes with baziboCode

For the first store build with the release flag `baziboCode` on (src/core/flags.json): these notes replace "Review notes" above in the same release (tests/ios.test.ts fails while the flag is on and they are not in). Done for version 1.1.0 (Mark's "Ja live" of 29 Dec 2026): "Review notes" above carries them. The paragraphs above stay, except the camera paragraph's last sentence, which becomes: "These are saved games, not purchase codes."

A code: menu (three bars, top right) > Settings > "Have a code?" takes a code for the same supporter unlock that a player bought earlier on our website or in our other app Bazibo (guideline 3.1.3(b), multiplatform services). The code is checked on the device, offline; nothing is sent. The app never shows a price, a link or any other way to buy outside the App Store, and the code field is never on the purchase screen; the same supporter unlock is always for sale as this in-app purchase.
