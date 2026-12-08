# Forward as your AI's memory

*Design note, 8 December 2026. Plain-language version for the founder; technical details are
at the end of each section.*

## The idea in one paragraph

Every AI company (OpenAI, Google, Apple, Anthropic) keeps "memory" about you inside its own
assistant, and you can't take it with you. Forward already holds the things you care about:
the reels, links, places and notes you saved, sorted by city and topic. So Forward can be the
memory **you** own and hand to whichever AI you like, when you like. It also gives people a
reason to come back to what they saved, which is Forward's biggest risk ("people save a dozen
things and never reopen them").

## The rules this feature never breaks

1. **No account, no server, no analytics.** Nothing here needs a Forward server.
2. **Forward never calls an AI service.** Forward makes text; *you* choose where it goes, with
   the normal share sheet, exactly like sharing a link. The only AI Forward itself can use is
   the model built into your phone, and only if you turn it on.
3. **Wallet secrets never leave.** Cards, logins and secure notes are never included, and
   neither are items you marked hidden, items in the Trash, or the contents of photos, videos
   and files (they appear by name only). These rules live in one place
   (`src/memory/contextPack.ts`) so every button follows them, and tests check them.
4. **Encrypted on the phone.** Files made for sharing live in the app's cache, are deleted
   right after sharing, again when the vault locks, and again at the next launch.
5. **Nothing goes into the phone's own index** (Spotlight, Siri suggestions, Android search)
   unless a future "Visible to assistants" switch is turned on for one folder. That switch is
   **not built**; see "Not built yet" below.

## What was built

### 1. "Ask an AI about this" (ready to try)

- Where: a folder's **⋯** menu ("Ask an AI about this folder"), the **Ask AI** button when you
  select several items (long-press an item), and **Ask an AI** above search results.
- You see a preview first: how many items and characters, each item with a button to remove
  it, a box for your question, and an **Exact text** tab showing word for word what would
  leave the phone.
- Then **Share** (pick ChatGPT, Claude, Gemini, WhatsApp, anything), **Copy**, or **File**.
- The text (a "Context Pack") starts with your question, tells the AI what Forward is and to
  cite item titles, then lists each item: title, link, which app it came from, folder path
  (e.g. `Bangalore › Food`), tags, the date you saved it and the caption or note. About
  12,000 characters at most; if more didn't fit it says how many were left out.
- Copying does not auto-clear the clipboard, because nothing secret is in it.

### 2. "Export as AI memory file" (ready to try)

- Settings › AI memory › Export as AI memory file (everything), or a folder's ⋯ menu (that
  folder and its subfolders).
- Makes `forward-memory-<folder>-<date>.md`, which you can upload to a Claude Project or a
  ChatGPT Project so that assistant "remembers" what you saved. Same privacy rules; files can
  be much bigger (up to 400,000 characters).

### 3. "Ask your vault": search in your own words (ready to try, fully offline)

- Type a sentence in Search: "cafés in Bangalore I saved last month", "that trek video from
  Instagram", "pdf from WhatsApp last week", "Hampta Pass reels".
- Forward shows chips for what it understood (📍 Bangalore · 🍽️ Food · 🗓️ Last month). Tap a
  chip to drop it. Plain words ("pottery wheel") work exactly as before.
- It understands ~280 places and ~300 landmarks (reusing the sorting classifier), 13 topics,
  dates (today, yesterday, this/last week, month, year, "in October", "October 2025", "2025",
  "past 3 days", "2 weeks ago"), apps (YouTube, Instagram, X, WhatsApp, Reddit, Maps…) and
  kinds of item (videos and reels, links, photos, PDFs, notes, files).
- Results are ranked: a word in the title counts most, then being filed in the right folder,
  then a mention anywhere; newer and pinned items get a small boost.
- *Technical:* `src/memory/query.ts`, 44 tests in `src/__tests__/query.test.ts`.

**Full-text index (FTS5): deliberately not added.** The encrypted database on both phones
does include FTS5. But Forward already decrypts and holds every item in memory while the vault
is open, and search runs there in a few milliseconds for thousands of items. An index would
add a database migration to every existing vault and make new backups unreadable by older
builds, for no speed or privacy gain today. Revisit if vaults grow past ~20,000 items or if
search moves into the database.

### 4. "Smart answers on this phone" (built, switched off)

- When turned on, a short answer appears above search results, written by the phone's own
  built-in model (Apple Intelligence on iOS 26+, Gemini Nano on supported Android phones)
  using only the top six results, after the same privacy filter. Never a cloud model; if the
  phone has none, nothing appears.
- The JavaScript side and the Settings switch are done and tested. The native module
  (`modules/forward-ondevice-ai`, Swift and Kotlin) is written but **excluded from the build**
  because it has never been compiled or run on a phone. Until it is switched on, Settings
  shows "Not available on this phone yet". Steps to switch it on are in that folder's README.
  Android also needs the app's minimum Android version raised from 7 to 8.

### 5. Phone assistants (built, needs a phone to test)

- **iPhone (Siri, Shortcuts, Apple Intelligence):** "Search Forward", "Save to Forward" and
  "Open folder in Forward". They only open Forward; the lock screen always comes first, and
  "Save" asks you to confirm inside the app. Nothing about your vault is given to iOS.
- **Android:** long-press the Forward icon › **Search**. The app also declares Google's
  "get thing" App Action (`forward://search?q=…`), which only works if Google's assistant
  still honours App Actions for the app.
- **Android AppFunctions (Gemini) — not built.** Google's AppFunctions library (stable
  1.0, Android 16+) lets apps expose functions to Gemini, but publishing to Gemini is still a
  private developer preview (the "Connected Apps Platform"), and only privileged system
  assistants can call app functions. Re-check when Google opens it to all apps.
- *Technical:* `plugins/withAppIntents.js` (+ `plugins/ios/ForwardAppIntents.swift`),
  `plugins/withAndroidShortcuts.js`, links parsed in `src/assistant/links.ts`.

## Not built yet

- **"Visible to assistants" per folder** (putting a folder's item titles into Spotlight / the
  Android index so Siri and Gemini can find them without opening Forward). It would put titles
  outside the encrypted vault, so it needs its own switch per folder, off by default, never
  for wallet or hidden items, and an update to SECURITY.md, PRIVACY.md and the store forms
  first.

## Phase 4: letting remote assistants read Forward on demand (decision needed)

The dream: in Claude or ChatGPT you say "what cafés did I save in Goa?" and the assistant asks
Forward directly, through a connector (the MCP standard), instead of you sharing a file. The
hard part is that Claude and ChatGPT run in the cloud, and Forward has no server. Options:

### Option A: keep it to files and the share sheet (what exists now)

- How: Ask an AI, or upload a memory file to a Claude/ChatGPT Project and refresh it now and
  then.
- Good: zero new risk, works with every assistant today, no server, nothing to maintain.
- Bad: manual; the AI's copy goes stale; the AI company keeps whatever you upload.

### Option B: desktop companion over local Wi-Fi

- How: a small Forward app on your laptop runs a local MCP server for Claude Desktop, ChatGPT
  desktop or Cursor. Your phone pairs with it once (scan a QR code) and sends an encrypted
  copy of the shareable items over your home Wi-Fi, never through the internet.
- Good: "live" answers in desktop assistants; still no Forward server; the phone stays the
  source of truth; easy to explain ("your laptop asks your phone").
- Bad: a second app to build, sign and support (Mac and Windows); only works in desktop
  assistants that allow local connectors, not in the phone apps or web versions; the laptop
  now holds a copy that needs its own lock.

### Option C: end-to-end-encrypted relay with a key only you hold

- How: a tiny relay server that only passes sealed messages. The assistant's connector asks a
  question, the relay wakes your phone, the phone answers with the shareable items, sealed
  with a key the assistant connector holds and the relay never sees.
- Good: works from anywhere, including claude.ai and chatgpt.com.
- Bad: **it is a server.** Even if it can't read anything, it breaks the "no server" promise,
  costs money every month, must stay up, sees when you use it (metadata), and needs the
  phone online and awake (iOS limits background work). The connector's key has to live in the
  AI company's cloud, so the AI company can still read every answer. Store reviews and the
  privacy label get harder.

### Option D: wait for the phone platforms

- Apple Intelligence (App Intents, and on-screen awareness) and Android AppFunctions are
  heading towards letting the phone's own assistant ask apps directly, on the phone. Forward
  already has the first App Intents. When these open up, Forward's memory reaches the
  assistant without any server.

### Recommendation

**Stay with Option A now, add Option D as the platforms open, and try Option B only if people
ask for it.** A and D keep every promise in the README word for word. B is the only "live"
option that keeps "no server", but it is a separate product; build it only after the phone
app has its first 1,000 users and people say they want desktop access. **Do not build Option
C** unless you are willing to change the "no server" promise, because a relay is a server
however carefully it is sealed.

What to decide: (1) Is a desktop companion worth a second app? (2) Would you ever accept a
relay server? If the answer to (2) is no, write that into PROMPT_ME.txt so no future agent
proposes it again.
