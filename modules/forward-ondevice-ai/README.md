# forward-ondevice-ai (not switched on yet)

A small local Expo module that lets Forward ask **the phone's own built-in AI model** for a
short answer above search results ("Smart answers on this phone" in Settings).

- **iPhone:** Apple's Foundation Models framework (iOS 26 or later, Apple Intelligence on).
- **Android:** Gemini Nano through ML Kit's GenAI Prompt API (`com.google.mlkit:genai-prompt`,
  beta), on phones whose AICore supports it (recent Pixel, Galaxy and other flagships).
- **Never a cloud model.** If the phone has no on-device model, the module says
  "unsupported" and search shows its normal results. There is no fallback to any server.

## Why it is switched off

It has never been compiled or run on a real phone, and nothing in CI compiles native code
(CI only bundles JavaScript and generates the native projects). A compile error here would
break the next app build, so the module is excluded from autolinking in `package.json`:

```json
"expo": { "autolinking": { "exclude": ["forward-ondevice-ai"] } }
```

While it is excluded, `src/memory/onDeviceAI.ts` finds no native module, reports
"unsupported", and the Settings switch can't be turned on.

## How to switch it on (needs a Mac for iOS, or Android Studio)

1. Remove `"forward-ondevice-ai"` from `expo.autolinking.exclude` in `package.json`.
2. Android only: ML Kit GenAI needs Android 8.0 (API 26). Expo SDK 55 apps start at API 24,
   so either raise the app's `minSdkVersion` to 26 (with `expo-build-properties`) or the
   build fails at the manifest merge step. Raising it drops Android 7 phones.
3. `npx expo prebuild --clean`, then `npx expo run:android` / `npx expo run:ios`
   (or an EAS development build).
4. Fix anything the compiler reports. The API calls follow Apple's and Google's current docs
   (`SystemLanguageModel.default.availability`, `LanguageModelSession(instructions:)
   .respond(to:)`; `Generation.getClient()`, `checkStatus()`, `generateContent()`), but
   the exact package paths of ML Kit's beta can change between versions.
5. Run the device tests in `store/RELEASE_CHECKLIST.md` (section "AI memory"), then turn on
   Settings › Smart answers on this phone.

## What it sees

Only the top six search results, after the same filter as every Context Pack: no cards,
logins, secure notes or hidden items, no secrets, no photo or file contents. A fresh
session is used for every question, so nothing is remembered between searches.
