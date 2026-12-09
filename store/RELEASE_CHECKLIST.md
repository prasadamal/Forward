# Release checklist

What is already done in the repository, and what only the owner can do. Work top to bottom.

## Done in the repository

- [x] App ID `com.prasadamal.forward` on both platforms; Expo SDK 55 (Android API 36, Xcode 26).
- [x] CI on every push and pull request: typecheck, 309 unit tests, Android and iOS bundles,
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
   then `npx eas submit --profile production --platform android` (and `ios`). Android uploads
   go to **Closed testing** (`alpha`, as a draft): only Closed testing counts toward the
   12-testers-for-14-days rule, Internal testing does not. Roll each draft out to testers in
   Play Console.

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

## Device test: Bills and subscriptions (added 8 December 2026)

Needs a fresh build (database version 2). Test on a phone that already has a Forward vault,
so the upgrade is tested too.

| # | Do | Expect |
| --- | --- | --- |
| B1 | Open the app on a phone with an existing vault | Unlocks normally, all items still there, a new **Bills** tab |
| B2 | Bills › + › Netflix; type 649, tap a date 2 days from now; Save | Asked for notifications (first time only); Netflix shows under "Next 7 days", "Due in 2 days", ₹649; monthly total shows ₹649 |
| B3 | Add Rent (monthly, a date 3 days ago) | Shows under **Overdue** in red; also on Home under "Due soon" |
| B4 | Tap ✓ on Rent | Toast "Rent paid · next …" with **Undo**; it moves to next month. Tap Undo: it comes back as overdue |
| B5 | Add an electricity bill due on the 31st | Calendar note says "the last day in shorter months"; after marking paid in Jan it goes to 28/29 Feb, then 31 Mar |
| B6 | Add a Free trial ending in 3 days | "Free trial ends in 3 days"; ✓ asks "I cancelled it / Keeping it"; Keeping it turns it into a monthly subscription |
| B7 | Add a bill with "Pays automatically" due yesterday; lock and unlock | It is marked paid by itself ("automatically" in its history) and shows the next date |
| B8 | Add a Credit card bill; pick a card from your Wallet | Named after the card (e.g. "HDFC ••4242 bill"); no card number anywhere |
| B9 | Set a bill's reminder to "1 day before" with tomorrow's date; wait until 9 am, phone locked | Notification "A payment you track in Forward is due today/tomorrow" with no name; tapping it asks for unlock, then opens the bill |
| B10 | Settings › Bills › Show names in bill reminders, repeat B9 | Notification shows the name and amount |
| B11 | Netflix bill › "Want to watch on Netflix" › add "Kohrra" | Listed under "To watch"; also in Folders › Watchlist › Netflix; Bills tab "What to watch" shows it |
| B12 | Share a netflix.com link into Forward | It appears on the Netflix watch list by itself; open it › "Watched" moves it to Watched |
| B13 | Any saved item › ⋯ › Want to watch on… › Prime Video | Card "Want to watch on Prime Video" on the item; appears on that list |
| B14 | Watch list › "Ask an AI what to watch" | Ask-an-AI preview with the list and a question |
| B15 | Export a backup, erase, restore it | Bills, payment history and watch lists come back; no duplicate on a second restore |
| B16 | Ask an AI about any folder, Exact text | No bill names or amounts anywhere (bills are never shared) |
| B17 | Erase vault | No bill reminders fire afterwards |

## Device test: fixes from the first phone test (8 December 2026)

| # | Do | Expect |
| --- | --- | --- |
| C1 | Share an Instagram reel | The receipt never spins for more than ~15 s; it then says Instagram doesn't share details and offers the note box. With luck it shows "Reel by @account" and a picture |
| C2 | Android phone with fingerprint (with or without face unlock) | Onboarding, lock screen and Settings say "fingerprint", never "Face ID" |
| C3 | Android phone with no fingerprint or face set up | No biometric option anywhere; Change passcode offers "your phone's screen lock" only if the phone has one |
| C4 | Share a 40–200 MB video or file (e.g. an APK) | Saved; the video plays; Share sends the whole file; the app doesn't freeze or crash |
| C5 | Share a file over 500 MB | "larger than 500 MB", nothing saved |
| C6 | Home with a few days of saves | Grouped under Today / Yesterday / This week; Instagram and YouTube items show their logos; the source tag is readable |

## Device test: import from other apps (added 9 December 2026)

| # | Do | Expect |
| --- | --- | --- |
| D1 | Instagram › Download your information › Saved, JSON. Import the ZIP | "Instagram · Saved posts and reels" with the right count; collections become folders; items show @account and, a few seconds later, pictures |
| D2 | Same Instagram export as HTML | The same posts come in (no collections) |
| D3 | Google Takeout with YouTube (playlists only), Maps (your places) and Saved, and Keep, in one ZIP | Groups for Watch later / each playlist, Saved places, each Maps list, Keep notes; YouTube titles fill in over the next minutes |
| D4 | Import the same file again | "0 saved", everything counted as already in Forward; no duplicate folders |
| D5 | WhatsApp › your own chat › Export chat › Without media › share to Forward | "Import this WhatsApp chat?" → Import → links and notes groups, both ticked |
| D6 | Export a group chat the same way | Only links ticked; "Messages as notes" unticked |
| D7 | Chrome bookmarks HTML (exported on a computer) | Bookmarks come in under their folder names |
| D8 | TikTok, Reddit, Facebook, LinkedIn exports (if available) | Favourites / saved posts appear; TikTok likes unticked by default |
| D9 | Apple Notes › Share › Export as Markdown, pick 3 files | Three notes with the right titles |
| D10 | "Paste links" with a mix of text and links | Only the links are found |
| D11 | A 1 GB+ Takeout ZIP (all products) | Reading takes a while but doesn't crash; only saved-items files are opened |
| D12 | Lock the phone during a big import | Nothing half-saved breaks the app; importing again adds the rest |

## Device test: password manager (added 9 December 2026)

| # | Do | Expect |
| --- | --- | --- |
| E1 | Export from Google Password Manager (CSV) and import it | Logins land in Wallet; Done screen says to delete the CSV; the file in Downloads is untouched (delete it yourself) |
| E2 | Bitwarden / 1Password / Apple Passwords CSV | Same; logins with a TOTP column show a 2FA badge |
| E3 | Add a login, tap the dice | Generator sheet: length chips, numbers/symbols/capitals switches, "Another", "Use this" |
| E4 | Paste a 2FA setup key (e.g. GitHub "Can't scan?" key) | The login shows a 6-digit code that matches Google Authenticator, with a countdown |
| E5 | Change a login's password and save | "Previous passwords (1)" appears under the login |
| E6 | Wallet › Password health | Score, weak / reused / old counts; tapping one opens the login |
| E7 | Copy a password on Android 13+ | The "copied" bubble shows dots, not the password; clipboard empty after 45 s |
| E8 | Copy a password on iPhone with a Mac nearby on the same Apple ID | It can't be pasted on the Mac; it's gone after 45 s even if Forward was closed |
| E9 | Wallet search for a site or username | Only matching cards and logins are shown |

