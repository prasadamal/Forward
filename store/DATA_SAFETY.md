# Privacy forms: the answers

These match what the code does. Re-check them if a network call, SDK or permission is ever added.

## Google Play: Data safety

| Question | Answer |
| --- | --- |
| Does your app collect or share any of the required user data types? | **No** |
| Is all of the user data collected by your app encrypted in transit? | Not applicable (nothing is collected) |
| Do you provide a way for users to request that their data is deleted? | Not applicable (no account, no server). Data is deleted in the app: Settings › Erase vault |

Link previews fetch a public page's title and thumbnail straight from that site. Nothing is
sent to the developer, so this is not "collection" under Play's definition.

Importing from other apps reads a file the user picked (an Instagram, Google Takeout, WhatsApp,
bookmarks or password-manager export) on the phone and saves its contents into the encrypted
vault. Nothing is sent to the developer or to the app the file came from. Imported links get
link previews like any saved link. Passwords, two-factor keys and login notes stay in the
vault's secret column; the password health check runs on the phone. Still **no data collected**.

Bills and subscriptions the user types in (names, amounts, due dates) are "financial info"
only in the sense that they stay in the encrypted vault on the phone. Nothing is sent to the
developer or anyone else, so the answer is still **no data collected**.

Money (added December 2026): spending, income, part payments towards bills, money lent or
borrowed, a monthly budget, tickets, important documents and birthdays the user adds all stay
in the same encrypted vault. Bank and UPI messages are read only when the user pastes or shares
them into Forward, with plain rules on the phone. Forward does **not** request `READ_SMS`,
`RECEIVE_SMS` or notification access, and no new Android permission was added. Contacts are never
read: birthdays come in from a .vcf file the user picks. Still **no data collected**.

"Ask an AI" and "Export as AI memory file" only hand text or a file to the system share sheet
when the user taps Share; the user picks the receiving app. That is user-initiated sharing,
not collection, and Forward contains no AI SDK and calls no AI service. "Smart answers on this
phone" (not yet enabled in builds) uses only the model built into the phone, on the device.
Siri/Shortcuts actions and Android app shortcuts only open the app; nothing is indexed by the
system.

Other Play declarations:

- **Ads:** No ads.
- **App access:** All functionality is available without special access (no login). In the
  review notes, say: "Create any 6-digit PIN on first launch."
- **Target audience:** 18 and over is the simplest choice (the app stores cards and
  passwords); 13+ is also accurate.
- **Financial features:** None. Forward stores card details the user types in. It does not
  process payments, lend, or move money.
- **Permissions:** Internet, biometrics, vibrate, notifications (`POST_NOTIFICATIONS`, asked
  for only when the user sets a reminder or adds a bill) and `RECEIVE_BOOT_COMPLETED` (so scheduled reminders
  survive a restart; both come from `expo-notifications`). No photo, media, camera, microphone,
  location or contacts permission (they are blocked in `app.json`). Reminders are local
  notifications: nothing is sent to a server and no push token is created.

## App Store: App Privacy

- **Data collection:** "Data Not Collected".
- **Tracking:** No.
- **Privacy policy URL:** `https://forward-privacy.onrender.com/privacy/` (after the
  "Publish privacy policy" workflow has run).

## App Store: export compliance

Forward includes SQLCipher (AES-256). When App Store Connect asks:

- "Does your app use encryption?" **Yes.**
- It uses standard, published algorithms (AES, PBKDF2, HMAC-SHA512) and no proprietary ones.

Follow Apple's "Complying with encryption export regulations" for the remaining questions and
confirm the answers for your own situation. This is a self-classification, not legal advice.

## Review notes (both stores)

```
Forward has no account and no server. On first launch, choose any 6-digit PIN
(for example 271828). To test saving: open Safari or Chrome, tap Share, choose
Forward (on iPhone it may be under "More" the first time). The item appears
in the app, sorted into a folder.
```
