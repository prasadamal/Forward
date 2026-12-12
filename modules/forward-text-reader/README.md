# forward-text-reader

Tiny local Expo module used by `src/recognize/reader.ts` to read the words and QR codes in a
shared screenshot, so Forward can offer "Looks like a card bill" or "Save this login to Wallet".

- **Android only.** Uses Google ML Kit's *bundled* text recognition (Latin script) and barcode
  scanning. The models ship inside the APK (about 6 MB together for arm64), so it works offline and
  nothing leaves the phone. Nothing is downloaded through Google Play services.
- The picture is passed as base64 bytes that the vault has already decrypted in memory, so no plain
  copy is written to disk.
- If the module is missing (iOS, Expo Go, web, tests) recognition is simply skipped.
