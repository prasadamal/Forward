# Parked: shares after Android closed the app (23 December 2026)

Adukku is on hold. This repair is half done and not in the app.

**What is wrong:** after Android closed Adukku to free memory, opening it again hands over the last share once more, and
a new share that arrives at that moment can be pushed aside by it. Seen on the Android 14 and 16 emulators
(run 51142024707, commit 8257d2b).

**Why the library's own repair isn't enough:** Expo's `MainActivity` calls `super.onCreate(null)`, so the share library
can't tell a reopened screen from a new one.

**What is here:**

- `share-after-reopen.patch`: a config plugin that notes when Android reopens the screen (`plugins/withReopened.js`), and
  the app side of "this share is done" (`src/share/shareDone.ts`).
- `patches/expo-share-intent+6.1.1.patch`: replaces the file with the same name in `patches/`.

**To go on:** `git apply docs/parked/share-after-reopen.patch`, copy the library patch over the one in `patches/`, run
`npm install`, then import `shareDone` in `src/screens/ForwardedScreen.tsx` and `src/store/vault.ts` (still missing, so the
type check fails). Then run the type check, the unit tests and the phone checks. Remove this folder when it is done.
