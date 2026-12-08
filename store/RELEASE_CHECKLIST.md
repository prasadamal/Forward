# Release checklist

What is already done in the repository, and what only the owner can do. Work top to bottom.

## Done in the repository

- [x] App ID `com.prasadamal.forward` on both platforms; Expo SDK 55 (Android API 36, Xcode 26).
- [x] CI on every push and pull request: typecheck, 265 unit tests, Android and iOS bundles,
      native project generation including the iOS share extension.
- [x] Privacy policy text (`PRIVACY.md`) and a workflow that publishes it as a web page.
- [x] In-app link to the policy (Settings › Privacy & security).
- [x] Store listing copy (`LISTING.md`) and privacy-form answers (`DATA_SAFETY.md`).
- [x] Android backups off, media permissions blocked, screenshots blocked while locked.

## Owner steps

1. **Accounts.** Google Play Console ($25 once), Apple Developer ($99 a year), expo.dev (free).
2. **Decide the app ID now.** It can never change after the first upload. To use a studio
   name instead, change `bundleIdentifier` and `package` in `app.json`.
3. **Privacy policy.** Done: `PRIVACY.md` is filled in, and the free Render static site
   `forward-privacy` rebuilds it from `main` (`node scripts/build-privacy-page.mjs --out _site`)
   and serves it at `https://forward-privacy.onrender.com/privacy/`. Edit `PRIVACY.md` and push
   to `main` to update it.
4. **Link the project to EAS.** `npx eas login`, then `npx eas init`.
5. **First builds.** `npx eas build --profile preview --platform android` for an APK to
   install directly; `npx eas build --profile production --platform ios` for TestFlight.
6. **Device test** (below). Fix anything that fails before going further.
7. **Google Play closed test.** Personal accounts created after 13 November 2023 need 12
   testers opted in for 14 days in a row before production access. Start this early.
8. **Listings.** Paste `LISTING.md`, upload real screenshots, complete the forms from
   `DATA_SAFETY.md`.
9. **Production builds and submit.** `npx eas build --profile production --platform all`,
   then `npx eas submit --profile production --platform android` (and `ios`).

## Device test (run on one Android phone and one iPhone)

These need real hardware; none of them can be checked in CI.

| # | Do | Expect |
| --- | --- | --- |
| 1 | Fresh install, set a 6-digit PIN, turn on biometrics | Lands on Home; next launch offers Face ID / fingerprint |
| 2 | Share a YouTube link from the YouTube app | Receipt shows the real title and a folder; Android returns to YouTube on Done |
| 3 | Share an Instagram reel | Receipt explains captions are hidden; adding "Bangalore café" files it |
| 4 | Share 10 photos at once from Photos / Gallery | 10 items saved, each with a thumbnail |
| 5 | Share a PDF from Files | Saved as a file; opens in another app from the item screen |
| 6 | Share while the app is locked | Unlock prompt first, then the receipt |
| 7 | iPhone: first share from Safari | "Forward" is in the share sheet (possibly under More) |
| 8 | Add a card and a login; reveal and copy a password | Asks for PIN / biometrics; clipboard is empty after 45 seconds |
| 9 | Background the app longer than the auto-lock time | Returns to the lock screen |
| 10 | Take a screenshot on a secret screen; open the app switcher | Screenshot blocked (Android) and preview blurred |
| 11 | Enter a wrong PIN 5 times | 30-second lockout, growing with more failures |
| 12 | Export a backup, erase the vault, set up again, import the backup | All items and folders return |
| 13 | Force-quit while a file is open in another app, relaunch | No decrypted copies left behind (cache is cleared at start) |
| 14 | Airplane mode: share a link | Saved with a placeholder title; details fill in when back online |
| 15 | Change the passcode; relaunch | Old passcode refused, new one works |

## Device test: AI memory (added 8 December 2026)

Needs a fresh native build (new Siri actions and Android shortcut). Use a vault with at least
a dozen saved items in two or three cities, plus one card, one login and one hidden note.

| # | Do | Expect |
| --- | --- | --- |
| A1 | Open a city folder › ⋯ › **Ask an AI about this folder** | Preview lists the folder's items with counts; card, login and hidden note are not listed ("N private items stay on your phone") |
| A2 | Type a question, open **Exact text** | Question at the top, then each item with link, app, folder path, tags, date; no card number, password or hidden text anywhere |
| A3 | Remove two items with ×, tap **Share**, pick ChatGPT / Claude / Gemini | Counts drop; the AI app opens with the text; Forward does not lock while the share sheet is open |
| A4 | Tap **Copy**, paste into any notes app | Same text; it is still on the clipboard after a minute (not auto-cleared) |
| A5 | Long-press 3 items in a folder › **Ask AI** | Preview shows exactly those 3 (minus any private ones) |
| A6 | Settings › AI memory › **Export as AI memory file**, save to Files / Drive | A file named `forward-memory-all-<date>.md` opens as readable text; upload it to a Claude or ChatGPT Project |
| A7 | After A6, lock Forward, reopen; check the app's cache with a file manager if you can | No `memory` folder left behind |
| A8 | Search "cafés in Bangalore I saved last month" (use your own city) | Chips 📍 city · 🍽️ Food · 🗓️ Last month; matching items, café titles first |
| A9 | Tap the 🗓️ chip | Chip disappears; older items appear too; **Reset** brings it back |
| A10 | Search "trek video from instagram", "pdf from whatsapp", "pottery wheel" | Chips for what was understood; the last one behaves like the old search |
| A11 | Search results › **Ask an AI** | Preview opens with the search as the question |
| A12 | Settings › **Smart answers on this phone** | Says "Not available on this phone yet" and can't be switched on (the module is not linked in this build) |
| A13 | iPhone: Shortcuts app › add "Search Forward"; also say "Hey Siri, search Forward" | Forward opens, asks for PIN / Face ID if locked, then Search |
| A14 | iPhone: run "Save to Forward" with text "Truffles Koramangala burgers" | After unlock, Forward asks "Save to Forward?"; Save files it under Bangalore › Food |
| A15 | iPhone: run "Open folder in Forward" with "Bangalore" | That folder opens (a name with no folder opens Search instead) |
| A16 | Android: long-press the Forward icon › **Search** | Forward opens (lock first), then Search |
| A17 | iPhone: type `forward://search?q=goa` in Safari's address bar. Android (with a computer): `adb shell am start -a android.intent.action.VIEW -d "forward://search?q=goa"` | Forward opens (lock first), then Search with "goa" filled in |
| A18 | Same way, open `forward://save?text=test` while Forward is locked | Unlock first, then the confirm dialog; Cancel saves nothing |
| A19 | iPhone: search Spotlight for a saved item's title | Nothing from Forward appears (no system index) |
