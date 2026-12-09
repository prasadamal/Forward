# forward-secure-clipboard

Tiny local Expo module used by `src/security/clipboard.ts` when copying secrets.

- **Android:** marks the clip as sensitive (`android.content.extra.IS_SENSITIVE`), so Android 13+
  shows dots instead of the password in the "copied" preview and keyboards don't suggest it.
- **iOS:** writes with `.localOnly` (no Universal Clipboard to the user's Mac/iPad) and an
  `.expirationDate`, so iOS removes the copy itself even if Forward is closed.

If the module is missing (Expo Go, web, tests) Forward falls back to `expo-clipboard` and its own
timer, as before.
