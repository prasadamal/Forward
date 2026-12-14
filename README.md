# Adukku

**Save anything. Find it sorted. Keep it safe.**

Adukku is an iOS and Android app you share things *into* — from YouTube, Instagram, X,
WhatsApp, Photos, Files, any browser — and it files them for you, on your phone, inside an
encrypted vault. The same vault holds the important stuff too: debit and credit cards,
passwords and secret notes. Plus the silly memes.

> You find a Bangalore food vlog on YouTube, a spot to visit on Instagram and an app for
> Bangalore on X. Share each one to Adukku. All three land in **Bangalore** — as
> `Bangalore › Food`, `Bangalore › Places to Visit` and `Bangalore › Apps & Tech` — no matter
> which app they came from.
>
> Instagram often hides captions from other apps. When Adukku can't read a post, it says so
> and asks for a word or two ("Bangalore café") to file it.

## What it does

- **Share from any app.** Links, text, images (GIFs included), videos and files arrive through
  the system share sheet (an iOS Share Extension, Android share intents). Up to 10 images at
  once.
- **Sorted for you, offline.** An on-device classifier recognises places and 13 topics (Food,
  Places to Visit, Apps & Tech, Events, Shopping, Movies & Music, Memes…). It knows about 280
  cities, states and countries, plus 300 neighbourhoods, landmarks and treks that point to
  their place: Koramangala → Bangalore, Hampta Pass → Manali. It reads titles, captions,
  hashtags (`#bangalorefoodie`), URL slugs (`zomato.com/bangalore/…`) and known sites, and
  matches whole words only. "Real Madrid", "Mysore Pak" and "Mumbai-style" don't count as
  places, and "Kolkata biryani in Bangalore" goes to Bangalore. No AI service and no API
  keys.
- **Folders as deep as you like.** Folders nest without limit, items can live in several
  folders, and any folder can **auto-collect** items that mention its keywords. Smart folders
  keep working after you rename or move them.
- **A wallet.** Cards (Visa, Mastercard, RuPay, Amex…, with Luhn and expiry checks), logins
  with a password generator, and secure notes. Secrets are only loaded when you open them and
  confirm it's you, and copying one clears the clipboard after 45 seconds.
- **Locked by default.** 6-digit PIN or password, Face ID or fingerprint, auto-lock,
  screenshot blocking and a blurred app-switcher preview.
- **Bills and subscriptions.** Netflix, rent, electricity, credit-card due dates and free
  trials in a Bills tab: add one from a tile in a few taps, get a reminder before it's due,
  and tick it off with one tap (the next due date moves on by itself, and Undo is right
  there). Auto-pay bills mark themselves paid, free trials warn you before they start
  charging, and you see what you spend a month. Each streaming subscription has a
  **Want to watch** list; Netflix, Prime Video or JioHotstar links you save land in it.
- **Your AI's memory, on your terms.** "Ask an AI" turns a folder, a search or a few items
  into text you see first and then share with ChatGPT, Claude, Gemini or anything else;
  "Export as AI memory file" makes a `.md` file for a Claude or ChatGPT Project. Search
  understands sentences ("cafés in Bangalore I saved last month", "that trek video from
  Instagram") offline, and Siri, Shortcuts and Android shortcuts can open Adukku's search.
  Adukku itself never calls an AI service, and cards, passwords and hidden items never go
  out. See [docs/AI_MEMORY.md](docs/AI_MEMORY.md).
- **Yours, and only yours.** No account, no server, no analytics. Encrypted backups are a
  single file you keep wherever you like.

## Privacy, security and "permission from anyone"

Everything is stored **encrypted on the device** (SQLCipher, AES-256). The vault key is
protected by your passcode plus a device-bound secret held in the iOS Keychain or Android
Keystore. See [SECURITY.md](SECURITY.md) for the full design and its limits.

Because Adukku has no servers, nothing you save is collected, uploaded or seen by anyone
else. Some practical consequences, which are not legal advice:

- **No licences to store data.** Adukku isn't a payment wallet. It never processes payments
  or sees card data, so there is nothing to register with banks, card networks or the RBI. It
  is a private vault on your own phone.
- **No permission prompts for your data.** No contacts, location, camera, microphone or
  storage access. Photos and files are chosen in the system pickers, which hand over only what
  you pick. (iOS asks once before Face ID is first used, if you turn it on.)
- **Barely any network.** Internet access is used only for optional link previews: Adukku
  asks the shared site itself, its image server, or that platform's public oEmbed endpoint
  (YouTube, X) for a title and thumbnail. Turn previews off in Settings to stay fully offline.
- **Store listings.** Nothing is sent to the developer or to any analytics or ad SDK, which
  is what the App Store privacy label and Google Play's Data safety form ask about. Both
  stores require a privacy policy: [PRIVACY.md](PRIVACY.md) is ready to host.
- **Encryption export compliance.** Adukku contains encryption (SQLCipher), so App Store
  Connect asks export-compliance questions when you upload a build. For consumer software
  using standard encryption this is a self-classification, not a licence or an approval.
  Apple's guide "Complying with encryption export regulations" walks through it; confirm the
  answers for your situation before you ship.

## Running it

Adukku uses native modules (SQLCipher, a share extension, Keychain/Keystore, biometrics), so
it runs in a **development build, not Expo Go**. Native projects are generated from
`app.json` by `expo prebuild` (Continuous Native Generation), so `ios/` and `android/` are not
committed.

**Requirements:** Node ≥ 20.19.4 (`nvm install` reads `.nvmrc`). Android Studio for Android;
Xcode on macOS for iOS.

```bash
npm install            # also applies patches/ via patch-package
npx expo run:android   # build, install and start on an emulator/device
npx expo run:ios       # macOS only
```

Or build in the cloud with [EAS](https://docs.expo.dev/build/introduction/):

```bash
npx eas build --profile development --platform android   # or ios
npx eas build --profile production --platform all
```

### Test APK without Expo build minutes

Every push to the `claude/forward-ai-memory` branch (and **Actions › Android APK › Run
workflow**, once the workflow is on `main`) builds an installable test APK on GitHub's own
servers for free: `.github/workflows/android-apk.yml`. Download it from the run's
**Artifacts**. It is signed with the standard debug key, so it is for test phones only; the
Play Store needs your own upload key and an `.aab`.

### Releasing

Start with [`store/RELEASE_CHECKLIST.md`](store/RELEASE_CHECKLIST.md): the owner steps in order and a
device test table. Listing copy is in [`store/LISTING.md`](store/LISTING.md) and the privacy-form answers in
[`store/DATA_SAFETY.md`](store/DATA_SAFETY.md).

Checked against the store rules in force in October 2026:

- **Platform requirements are already met.** Expo SDK 55 targets Android 16 (API 36), which
  Google Play has required since 31 August 2026. EAS builds SDK 55 apps with Xcode 26.2, which
  meets Apple's iOS 26 SDK rule.
- **App ID.** `app.json` uses `com.prasadamal.forward` for both stores (v1's `com.forward.app`
  was too generic to be sure of on Google Play). If you choose a studio name, change it before
  the first upload, because it can never change afterwards.
- **iOS share extension.** It needs the App Group `group.<bundle id>` on the app and on the
  `ForwardShare` target. EAS sets this up for you. When building locally, enable App Groups for
  both targets in Xcode and pick your team. In the share sheet, Adukku appears as
  **Adukku**; the first time, users may need to tap **More** to add it to their favourites.
- **Privacy policy.** [PRIVACY.md](PRIVACY.md) is filled in. A free Render static site
  (`forward-privacy`) rebuilds it from `main` on every push and serves it at
  `https://forward-privacy.onrender.com/privacy/` (already set in `app.json`, so
  Settings › Privacy & security links to it). Put the URL in both store listings. Both stores
  also need a support URL or email.
- **Store forms.**
  - Google Play Data safety: no data collected or shared.
  - App Store privacy label: Data Not Collected.
  - Answer the content rating questionnaire and Apple's encryption export questions (see above).
- **Testing.** A personal Google Play account created after 13 November 2023 must run a closed
  test with at least 12 testers opted in for 14 days in a row before production unlocks. Use
  TestFlight on iOS.
- **Listing.** "Adukku" is a common word, hard to rank or trademark. Consider a store title
  such as "Adukku: Save Reels & Links", and use screenshots from a real build.

## Web version (iPhone and Android browsers)

The same code also runs in a browser at **https://ariyoo.app/adukku/** (once it is put live).
On an iPhone, open it in Safari and tap Share › **Add to Home Screen**; on Android, Chrome's
menu › **Install app**. It then opens full screen like an app and works offline.

- **Same privacy.** No account, no server. The vault is SQLite compiled to WebAssembly
  (`sql.js`), kept in memory while unlocked and stored in the browser's IndexedDB as one
  AES-256-GCM blob under the vault key. The vault key is locked by the passcode (PBKDF2-SHA256,
  600,000 rounds, mixed with a non-extractable device key). See [SECURITY.md](SECURITY.md).
- **What's different on the web.** No share sheet on iPhone (copy a link and tap **Paste** in the
  + sheet; on Android the installed web app does appear in the share sheet), no scheduled
  notifications (reminders and bills show under Due in the app), no Face ID / fingerprint
  (passcode only), no screenshot blocking, files up to 25 MB, and most link previews are blocked
  by the sites themselves. Clearing the site's data deletes the vault, so the web version
  makes backup files (`.adukku`) that restore in the web version.
- **Code.** Platform files ending in `.web.ts` replace the phone modules in the web build
  (`src/db/vaultDatabase.web.ts`, `src/security/keyringNative.web.ts`, `src/ingest/media.web.ts`,
  `src/db/backupFile.web.ts`, notifications, share intake…); browser helpers are in `src/web/`.
  `public/` holds the page template, manifest (with an Android share target), offline service
  worker and icons.
- **Build.** `npm run build:web` writes `dist-web/` for the `/adukku` path. The **Web version**
  workflow builds it on every push, tests it in WebKit (iPhone) and Chromium (Android) with
  `scripts/web-smoke.mjs`, and keeps `dist-web` as an artifact. To publish, copy `dist-web/`
  into `apps/corporate-web/adukku/` in the ariyoo-clone repo (Render serves ariyoo.app from
  its `main`).

## Development

```bash
npm test           # 309 unit tests (classifier, URL tools, folder tree, repository on sql.js,
                   # keyring, backups, share parsing, ingestion pipeline, wallet utils,
                   # Context Packs, the search-sentence understander, assistant links,
                   # bills: due dates, totals, reminders, watch lists)
npm run typecheck  # TypeScript, strict
```

```
App.tsx                 Lock-gated shell: onboarding → lock screen → app; share intake; auto-lock
plugins/                Local config plugins (share extension name, Siri/Shortcuts App Intents,
                        Android app shortcuts)
modules/                forward-ondevice-ai: on-device model bridge (not linked yet, see its README)
docs/                   AI_MEMORY.md: the AI memory feature and the remote-assistant decision
patches/                expo-share-intent: keep the sending app's title & captions on Android
src/
  types/                Data model: items, folders, settings, incoming shares
  organizer/            On-device classifier (places, topics) and auto-filing planner
  ingest/               Share parsing, drafts, link previews (oEmbed/OpenGraph), media import
  folders/              Unlimited-depth folder tree helpers
  db/                   SQLite schema & migrations, repository, encrypted backups, v1 import
  security/             Keyring, SQLCipher/Keychain bindings, biometrics, auto-lock, clipboard
  store/                Zustand stores (vault, prefs), selectors, in-memory image cache
  share/                Share-sheet intake hook
  wallet/               Card and password utilities
  memory/               Context Packs, AI memory files, search-sentence understander, smart answers
  assistant/            forward:// links used by Siri, Shortcuts and Android shortcuts
  bills/                Bills & subscriptions: due dates, totals, reminders, Want to watch
  screens/, ui/, theme/ Screens, components and design tokens
```

Upgrading from Forward 1.x? On first launch the old notes (stored as plain JSON) move into the
encrypted vault, and the plaintext copy is deleted. This only works for an install that has the
same app ID. 1.x used `com.forward.app`, so a test phone with 1.x data needs a 2.x build with
that ID, or the notes re-saved by hand.

## Ideas for next steps

- City lists and a map of saved places
- Shareable collections ("Bangalore cafés") as a link or image
- Resurfacing ("6 saved places in Goa") from the folders you open, without asking for location
- Read the text inside memes and screenshots with on-device OCR (Apple Vision, bundled ML Kit)
  so images sort themselves too
- One-time codes (TOTP) for logins
- A quick-save share sheet that files items without opening the app
- Optional end-to-end-encrypted sync between your own devices
- Import from Google Keep, Pocket export files and browser bookmarks; home-screen widgets
