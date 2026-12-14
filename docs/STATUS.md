# Forward: status and what's left

*Updated 14 December 2026.*

## Where it stands

- **On main (PR #21, merged 9 Dec):** warm redesign; import from other apps (Instagram, YouTube,
  Maps, Keep, bookmarks, WhatsApp, TikTok, Reddit, Facebook, LinkedIn, Pinterest, notes,
  password CSVs); password manager (generator, 2FA codes, health check, history); bills and
  watch list; Ask an AI / AI memory; secure clipboard; encrypted vault, no server.
- **Tests:** 342 passing. Android APK builds on GitHub Actions (debug-signed, for testing).
- **Not yet tried on a real phone:** most of it. See the device tables in
  `store/RELEASE_CHECKLIST.md`.
- **Open PR #25** (`claude/adukku-rename-web`, Adukku rename and web version) is not merged.

## Before releasing

1. **Phone test** on one Android and one iPhone: checklist rows A–E. Fix what fails.
2. **iPhone build once:** the new clipboard module's iOS code has never been compiled.
3. **Release signing:** set up EAS (`eas init`) and build a production AAB from main. The
   GitHub APK is debug-signed and can't go to Play.
4. **Closed testing:** 12 testers opted in for 14 days in a row (uploads already go to
   Closed testing as drafts; roll each out in Play Console).
5. **Store listing:** real screenshots, `store/LISTING.md` text, Data safety from
   `store/DATA_SAFETY.md`, privacy URL `https://forward-privacy.onrender.com/privacy/`
   (check it shows the 9 Dec wording).
6. **Decide the app ID** (`com.prasadamal.forward`) for good: it can't change after the first upload.

## Upcoming features

- **Autofill:** fill passwords into other apps (Android Autofill, iOS Password AutoFill).
- **QR scanning for 2FA**, instead of pasting the setup key.
- **Passkeys** in the password manager.
- **Smart answers on this phone:** the on-device AI code is written, but it's off until tested.
- **Import from a share:** accept a Takeout or Instagram ZIP shared to Forward. (A WhatsApp
  chat export already works this way.)
- More password-file formats: 1Password `.1pux`, Bitwarden JSON, cards from CSV.
