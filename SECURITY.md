# Security design

Adukku keeps everything on the device, encrypted. There is no server, no account and no
telemetry, so the main questions are how data is protected at rest, while the app is in use,
and when it leaves the device because you exported or shared it.

## Key hierarchy

```
passcode (6-digit PIN or password)  ─┐
                                      ├─► SQLCipher PBKDF2-HMAC-SHA512 (256,000 rounds)
pepper: 32 random bytes             ─┘        │
  in Keychain / Android Keystore              ▼
  (this device only, never backed up)     keyring.db  ──contains──►  vault key (32 random bytes)
                                                                          │
Face ID / fingerprint (optional) ──► Keychain/Keystore item               │
  bound to current biometrics ──────────────── copy of vault key ─────────┤
                                                                          ▼
                                             vault.db: SQLCipher, raw 256-bit key
                                             (AES-256-CBC + HMAC-SHA512 per page)
```

- **Vault database** (`vault.db`): all items, folders, file contents (memes, PDFs, videos as
  encrypted BLOBs; files over 8 MB are stored as 4 MB pieces in the same encrypted database,
  up to 500 MB, so they never have to sit in memory whole), secrets and settings. It uses SQLCipher with a random 256-bit key, plus
  `secure_delete` and WAL.
- **Keyring** (`keyring.db`): a tiny SQLCipher database holding the vault key. Its passphrase
  is `hex(NFKC(passcode)) : hex(pepper)`, run through SQLCipher's PBKDF2. Every page is
  authenticated, so a wrong passcode fails cleanly. Changing the passcode writes a new keyring
  atomically; the vault itself is never re-encrypted.
- **Pepper**: 32 random bytes in secure storage (`WHEN_UNLOCKED_THIS_DEVICE_ONLY`). Without
  it, a copied keyring cannot be brute-forced offline, even when the passcode is a short PIN.
- **Biometric unlock**: an extra copy of the vault key in the Keychain (`.biometryCurrentSet`)
  or in an Android Keystore key that requires user authentication. If the enrolled biometrics
  change, the OS invalidates that copy and the passcode is required again.
- **SQLCipher check**: the app refuses to create or open a vault unless `PRAGMA
  cipher_version` reports SQLCipher. Data is never written to a plain SQLite database, for
  example in Expo Go.

## In use

- **Locking.** The vault auto-locks after 0 s to 15 min in the background (default 1 min).
  Locking closes the database, zeroes the in-memory key, clears decrypted image caches and
  temporary files, and wipes any secret still on the clipboard (unless you set clearing to
  "Never"). While a sheet Adukku opened itself is in front (photo or file picker, share sheet,
  fingerprint question), it waits up to 2 minutes, or longer if you chose a longer time. Times
  are measured with the phone's clock.
- **Locking during a save.** The lock screen appears at once and the key is zeroed, but a save
  that is already running (a shared video, an import, a login and its password) is finished
  first, so nothing is left half written. The database stays open for that save only, for at
  most 5 minutes while the app is in front (Android stops the app's clock in the background),
  and closes right after it.
- **Half-written items.** If you leave the app with an unsaved item open, what you typed is
  put into the vault (encrypted, card numbers and passwords included) so that locking, or
  Android closing the app, doesn't lose it. It opens again after the next unlock and is taken
  out of the vault once you save or discard it.
- **Sharing in while locked.** Something shared from another app while the vault is locked waits
  in memory until you unlock ("1 item is waiting" on the lock screen). If Android closes Adukku
  before that, Android itself holds the share in memory with the app's window, never on disk, and
  hands it back when Adukku is opened again. Closing Adukku yourself or restarting the phone ends
  that, and so does a very long text (about 200 KB): share it again.
- **Wrong passcodes.** Five tries, then waits of 30 s, 1 min, 5 min, 15 min and 1 h. The
  counter lives in secure storage, so restarting the app doesn't reset it.
- **Secrets.** Card numbers, CVVs, PINs, passwords and secure notes live in a separate
  column. They are loaded only when you open the item and confirm with Face ID, fingerprint or
  the device passcode, or with the Adukku passcode on phones without a screen lock. Search
  never touches them.
- **Screens.** Screenshots and screen recording are blocked by default, and always on wallet
  and secret screens. iOS blurs the app-switcher snapshot; Android's `FLAG_SECURE` blanks
  Recents.
- **Clipboard.** Copied secrets are cleared after 45 s by default (configurable). A small
  local module (`modules/forward-secure-clipboard`) marks the copy as sensitive on Android
  (`android.content.extra.IS_SENSITIVE`: hidden in the Android 13+ "copied" preview and not
  offered by keyboards) and on iOS writes it `localOnly` (no Universal Clipboard to a Mac or
  iPad) with an expiry date, so iOS removes it even if Adukku is closed.
- **Two-factor codes.** A login's two-factor key (TOTP setup key or `otpauth://` link) is kept
  in the secret column with the password and turned into codes on the phone
  (`src/wallet/totp.ts`, RFC 6238, tested against the RFC vectors). Earlier passwords (up to
  10) are kept in the same secret, never in searchable fields.
- **Password health.** Passwords are decrypted only after you confirm it's you, checked on the
  phone (`src/wallet/health.ts`), and dropped again; the screen keeps only item ids and findings.
- **Importing from other apps.** Adukku never signs in to Instagram, Google or any other
  service. You choose a file you downloaded from them; it is read on the phone (ZIPs are
  unpacked as they stream, and only files that can hold saved items are opened), and the
  picker's temporary copy is deleted straight after, and again at the next launch if the app
  was closed mid-import. A password-manager CSV is plain text: the app tells you to delete it.
- **Imported files.** Shared or picked files are read into the encrypted database. The
  temporary plaintext copies made by the share extension or pickers are deleted once the bytes
  are in the vault or the save has failed, and any left over (the app was closed first) at the
  next launch. Only copies inside the app's cache or App Group container are deleted, never
  your original files.

## Leaving the device

- **Backups** are a full SQLCipher copy (`sqlcipher_export`) encrypted with a separate backup
  password (PBKDF2-HMAC-SHA512, 256k rounds). Making one asks for Face ID, fingerprint or the
  passcode first, unless you turned off "Ask before showing secrets" (turning that off asks for
  it too). Restoring merges into the current vault without duplicates.
- **OS backups.** Android `allowBackup` is off. iOS device backups may contain `vault.db` and
  `keyring.db`, but they can't be opened without the device-bound pepper. A vault restored
  this way onto a new phone is detected as "belongs to another phone"; move vaults with a
  Adukku backup instead.
- **Link previews** (on by default, can be turned off): when you forward a link, Adukku
  fetches the title and thumbnail from that site or its public oEmbed endpoint (YouTube, X).
  That site learns that someone fetched the link, just as when you open it.
- **Sharing out / opening files** decrypts the file (piece by piece for big files) to a
  temporary file in the app cache for the share sheet or video player. It is deleted when
  you're done and again on lock.
- **Bills and subscriptions** (names, amounts, due dates, which card pays them, payment
  history) live in the same encrypted vault and go into encrypted backups. Only a card's
  vault id is linked, never its number. Bills are never put into Context Packs or AI memory
  files. Their reminders are local notifications scheduled on the phone; by default the text
  is generic ("A payment you track in Adukku is due tomorrow") because the lock screen is not
  private. Showing the name and amount is a setting, off by default.
- **Ask an AI and AI memory files.** Adukku never sends anything to an AI service. "Ask an
  AI" builds a Markdown text (a Context Pack) that you see in full before you share or copy
  it; "Export as AI memory file" writes the same kind of text to a `.md` file in the app cache,
  opens the share sheet, and deletes the file afterwards, again on lock and again at the next
  launch. Both always leave out cards, logins, secure notes, hidden items, items in the Trash,
  every secret value and the contents of photos, videos and files (one filter in
  `src/memory/contextPack.ts`, covered by tests). What you hand to an AI app is then that
  app's responsibility, like anything else you share.
- **Smart answers on this phone** (off by default, not yet switched on in builds) would send
  the top six search results, after the same filter, to the phone's own built-in model (Apple
  Foundation Models, Gemini Nano). That runs on the phone; there is no cloud fallback.
- **Assistant links** (`forward://search`, `forward://save`, `forward://folder`, used by Siri,
  Shortcuts and Android shortcuts) are acted on only after the vault is unlocked, can't read
  anything back out of Adukku, and "save" always asks for confirmation because any app or web
  page can open a link. Nothing from the vault is put into Spotlight or any other system
  index.

## Limitations (what this doesn't protect against)

- A device that is **compromised while the vault is unlocked** (malware with root or
  jailbreak, a debugger) can read memory, including decrypted data held by JavaScript, which
  cannot be reliably wiped.
- With root access and the pepper extracted from secure hardware, a **6-digit PIN** can be
  brute-forced. Choose a password if that's in your threat model.
- **Forgetting the passcode** without biometrics or a backup means the data is gone. That is
  the cost of no recovery back door.
- Data handed to the system share sheet, or opened in another app, is then that app's
  responsibility.
- **No autofill yet.** Adukku doesn't plug into Android Autofill or iOS Password AutoFill, so
  passwords are copied and pasted. That needs a native autofill service with its own unlock,
  and is planned separately.
- Keyboards may still learn what you type in visible note fields; secret fields use
  password-style inputs or have suggestions turned off.

## The web version

The browser build (ariyoo.app/adukku) keeps the same model with browser parts:

- **Vault:** SQLite (sql.js, WebAssembly) held in memory while unlocked. Every change is written
  to IndexedDB as one blob, AES-256-GCM under the 256-bit vault key (imported as a
  non-extractable WebCrypto key), a moment after the last change and whenever the page is hidden.
- **Keyring:** the vault key encrypted with AES-256-GCM under a key derived from
  HMAC(device key, passcode + pepper) with PBKDF2-SHA256 (600,000 rounds). The device key is a
  non-extractable WebCrypto HMAC key stored in IndexedDB: page scripts can use it but can't read
  it, so a copied keyring can't be attacked offline on its own. Someone with full access to the
  browser profile on disk could still extract it, so a long password is stronger than a 6-digit
  PIN on the web.
- **No biometrics** (passcode only), **no screenshot blocking**, and decrypted files for viewing
  or sharing are Blob URLs revoked after use and on lock.
- **Content-Security-Policy** in the page: scripts and WebAssembly only from ariyoo.app, no
  frames, no form posts. The service worker caches only the app's own files, never the vault.
- **Backups** are `.adukku` files: the SQLite file encrypted with AES-256-GCM under
  PBKDF2-SHA256 (600,000 rounds) of the backup password.
- **Back button.** All pages share one address, so the browser's history only holds "Adukku";
  names of folders or items never appear in it.
- **Limits:** browser storage can be cleared by the user or, for sites not added to the Home
  Screen, by Safari after weeks without use. A browser extension with access to the page can
  read the open vault.

## Reporting a vulnerability

Please open a private security advisory on this GitHub repository rather than a public issue.
