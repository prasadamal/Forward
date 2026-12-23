#!/usr/bin/env bash
# Runs on an Android emulator in CI (.github/workflows/device-check.yml): installs the real app and goes through
# the parts of store/RELEASE_CHECKLIST.md a machine can check. Setting up an encrypted vault, locking and opening
# it, a wrong password, sharing in from another app, Android closing the app, the largest text, random taps, and
# that the keyboard never covers what is needed next. Nothing leaves the phone, so there is no server to stand in
# for. Writes summary.md; a line with FAIL fails the run.
#
#   bash e2e/device-checks.sh app.apk results-folder
set -u
APK="$1"; OUT="$2"; PKG=app.ariyoo.adukku
E2E="$(cd "$(dirname "$0")" && pwd)"
mkdir -p "$OUT/screens"
SUM="$OUT/summary.md"; : > "$SUM"
say() { echo "$*" | tee -a "$SUM"; }
export PATH="$PATH:$HOME/.maestro/bin"
export MAESTRO_CLI_NO_ANALYTICS=1

say "## Adukku on Android $(adb shell getprop ro.build.version.release | tr -d '\r') ($(adb shell wm size | tr -d '\r' | sed 's/.*: //'))"
# The emulator's own home app sometimes freezes on a slow machine; hide its pop-up (crashes still show in logcat).
adb shell settings put global hide_error_dialogs 1
adb shell settings put secure show_ime_with_hard_keyboard 1
sleep 15
adb logcat -c
if adb install -r "$APK" > "$OUT/install.txt" 2>&1; then say "- Installs: PASS"; else say "- Installs: FAIL ($(tail -1 "$OUT/install.txt"))"; exit 0; fi

texts() {  # what is on screen now
  adb shell uiautomator dump /sdcard/now.xml > /dev/null 2>&1
  adb shell cat /sdcard/now.xml 2>/dev/null | grep -oE '(text|content-desc)="[^"]+"' | sed -E 's/^[a-z-]+="(.*)"$/\1/' | head -60 | paste -sd'|' -
}
crashlog() {  # name: a crash (Java, native or JavaScript) or a freeze since the last look
  adb logcat -d > "$OUT/logcat-$1.txt" 2>/dev/null
  grep -A12 -E "FATAL EXCEPTION|Fatal signal|ANR in $PKG|ReactNativeJS.*(Error|Exception)" "$OUT/logcat-$1.txt" | head -30 | cut -c1-240 | sed 's/^/    | /' | tee -a "$SUM"
  adb logcat -c
}
attempt() {  # file
  local name="${1%.yaml}"
  maestro test ${SHARED:+-e "SHARED=$SHARED"} --format junit --output "$OUT/$name.xml" --test-output-dir "$OUT/screens" "$E2E/maestro/$1" > "$OUT/$name.log" 2>&1
}
why() {  # file: what went wrong, in the test tool's own words
  local name="${1%.yaml}"
  { grep -E '\[Failed\]|Assertion|not found|Unable|Exception' "$OUT/$name.log"
    tr '\n' ' ' < "$OUT/$name.xml" | grep -oE '<failure>[^<]+'
    grep -hE 'Exception|Unable|ERROR' "$(ls -t "$HOME"/.maestro/tests/*/maestro.log 2>/dev/null | head -1)"
  } 2>/dev/null | head -10 | cut -c1-300 | sed 's/^/    /' | tee -a "$SUM"
}
flow() {  # what it shows, file, "once-more" for the flow that opens the app
  if attempt "$2"; then say "- $1: PASS"; return 0; fi
  # The app isn't running and never crashed or froze: the test tool couldn't open it. That says nothing about the
  # app, so it gets one more try, and the reason is written down.
  if [ "${3:-}" = once-more ] && [ -z "$(adb shell pidof $PKG 2>/dev/null)" ] &&
     ! adb logcat -d 2>/dev/null | grep -qE "Process: $PKG|Fatal signal.*adukku|ANR in $PKG"; then
    say "- Note: the test tool could not open the app; trying once more"
    why "$2"; sleep 15
    if attempt "$2"; then say "- $1: PASS"; return 0; fi
  fi
  say "- $1: FAIL"
  why "$2"
  say "    on screen: $(texts)"
  crashlog "${2%.yaml}"
  return 1
}
keyboard() {  # what must be above the keyboard, text pattern, short name
  adb shell uiautomator dump /sdcard/ui.xml > /dev/null 2>&1; adb pull /sdcard/ui.xml "$OUT/$3-ui.xml" > /dev/null 2>&1
  { adb shell dumpsys window windows; adb shell dumpsys window; adb shell dumpsys input_method; } > "$OUT/$3-window.txt" 2>&1
  say "- $(python3 "$E2E/keyboard_check.py" "$OUT/$3-ui.xml" "$OUT/$3-window.txt" "$2" "$1")"
}
shows() {  # what it shows, pattern: is it on screen within 20 seconds?
  local now=""
  for _ in 1 2 3 4 5; do
    now=$(texts); if echo "$now" | grep -qE "$2"; then say "- $1: PASS"; return 0; fi; sleep 4
  done
  say "- $1: FAIL (on screen: $now)"; crashlog "shows"; return 1
}
start() { adb shell am start -W -n $PKG/.MainActivity 2>/dev/null | tr -d '\r'; }

times=""
for i in 1 2 3; do
  adb shell am force-stop $PKG; sleep 2
  t=$(start | awk -F': ' '/TotalTime/ {print $2}')
  times="$times ${t:-?}"; sleep 5
done
say "- Opens in (ms, three times):$times"

if ! flow "First run opens the password step" 01-setup.yaml once-more; then exit 0; fi
keyboard "the new password's Continue button" '^Continue$' new-password
flow "Continue works with the keyboard open" 02-confirm.yaml
keyboard "the Create vault button" '^Create vault$' confirm-password
if ! flow "The encrypted vault is created" 03-create.yaml; then exit 0; fi

if flow "Writing a note" 04-note.yaml; then
  keyboard "the note being written" '^Filter coffee in Bangalore' note-box
  keyboard "the note's Save button" '^Save$' note-save
fi
if flow "The folder panel" 05-folder.yaml; then
  keyboard "the new folder's name" '^Tea shops$' folder-box
  keyboard "the new folder's Add button" '^Add$' folder-add
fi
flow "The folder and the note are saved" 06-save.yaml
# Screenshots are blocked by the app on purpose, so a picture must come out black.
adb exec-out screencap -p > "$OUT/screens/blocked.png"
say "- $(python3 "$E2E/picture_is_black.py" "$OUT/screens/blocked.png")"

if flow "Lock now" 07-lock.yaml; then
  keyboard "the lock screen's Unlock button" '^Unlock$' unlock
  flow "Unlocks with the keyboard open; the note is there" 08-unlock.yaml
fi
if flow "The monthly budget panel" 09-budget.yaml; then
  keyboard "the budget box" '^40000$' budget-box
  keyboard "the budget's Save button" '^Save budget$' budget-save
fi

# Android closes apps in the background to free memory: the vault must come back locked, with everything in it.
adb logcat -c
adb shell input keyevent KEYCODE_HOME; sleep 2; adb shell am kill $PKG; sleep 2; adb shell am force-stop $PKG
start > /dev/null; sleep 8
flow "Closed and reopened: locked, a wrong password is refused, the right one opens it" 10-wrong-password.yaml

# Sharing in, the way any other app does it.
share() { adb shell "am start -W -a android.intent.action.SEND -t text/plain --es android.intent.extra.TEXT '$1' $PKG" > /dev/null 2>&1; sleep 6; }
share "Homestay in Kumbalangi, device test"
if shows "Sharing text in from another app" "^Saved$|\|Saved\|"; then
  if flow "A note on what was shared" 11-shared-note.yaml; then
    keyboard "the note on a shared item" '^Ask Meera about the boat$' shared-note
    flow "Done keeps it" 12-shared-done.yaml
  fi
fi
# Shared while the vault is locked: nothing is shown before unlocking, and nothing is lost.
start > /dev/null; sleep 2
adb shell am force-stop $PKG
share "Shared while locked, device test"
if shows "Shared while locked: asks to unlock first" "waiting . unlock to save"; then
  flow "Unlocking saves it" 13-shared-locked.yaml
fi
# A search link (the shortcut on the app's icon, Siri), twice: the same link must work every time.
link() { adb shell am start -W -a android.intent.action.VIEW -d "forward://search?q=kumbalangi" $PKG > /dev/null 2>&1; sleep 4; }
link
if flow "A search link opens the search, after unlocking" 16-search-link.yaml && flow "Back from the search" 17-search-link-again.yaml; then
  link
  flow "The same link opens the search again" 16-search-link.yaml
fi

# Android closes apps when it needs their memory, but keeps them in the list of recent apps. What was shared before that
# must not be offered again, and something shared into the closed app must not be lost.
closed() {
  local pid
  adb shell input keyevent KEYCODE_HOME; sleep 3
  for _ in 1 2 3 4 5 6; do
    adb shell am kill $PKG; sleep 2
    pid=$(adb shell pidof $PKG 2>/dev/null | tr -d '\r'); [ -z "$pid" ] && return 0
    adb shell "su 0 kill -9 $pid" > /dev/null 2>&1; sleep 2 # what Android itself does when memory runs out
    [ -z "$(adb shell pidof $PKG 2>/dev/null)" ] && return 0
  done
  say "- Note: Android would not close the app in the background, so this part was skipped"; return 1
}
adb shell am force-stop $PKG
share "Kept only once, device test"
SHARED="Kept only once" flow "Sharing opens the app: saved after unlocking" 18-shared-saved.yaml
if closed; then
  start > /dev/null; sleep 8; now=$(texts)
  if echo "$now" | grep -q "Welcome back" && ! echo "$now" | grep -q "waiting"; then
    say "- Closed by Android and opened again: what was shared before is not offered again: PASS"
  else
    say "- Closed by Android and opened again: what was shared before is not offered again: FAIL (on screen: $now)"; crashlog reopened
  fi
  if closed; then
    share "Shared after Android closed the app, device test"
    if shows "Shared after Android closed the app: it is waiting to be saved" "waiting . unlock to save"; then
      SHARED="Shared after Android closed" flow "Unlocking saves it" 18-shared-saved.yaml
    fi
  fi
fi

# The same while a note is half-written: it must be there again after unlocking.
adb shell am force-stop $PKG; start > /dev/null
if flow "A note, half-written" 21-half-written.yaml && closed; then
  start > /dev/null
  flow "Closed by Android in the middle of a note: after unlocking it is open again, and saves" 22-half-written-again.yaml
fi

# Opened the way people open it, from its icon. Android then keeps the app's window when it is left with Back. Opened by
# another app, or by "am start", it closes the window, and the vault is locked. After a share into an app opened from its
# icon, "Done" keeps the window on Android 14 and closes it on Android 16. Everything must work either way.
icon() {
  local at="" try
  for try in 1 2 3; do
    adb shell input keyevent KEYCODE_HOME; sleep 3
    adb shell input swipe 540 1900 540 500 300; sleep 4
    adb shell uiautomator dump /sdcard/home.xml > /dev/null 2>&1
    at=$(adb shell cat /sdcard/home.xml 2>/dev/null | python3 "$E2E/centre_of.py" Adukku)
    if [ -n "$at" ]; then adb shell input tap $at; sleep 6; return 0; fi
  done
  say "- Note: the app's icon could not be found on this phone's home screen, so the checks from there were skipped"; return 1
}
share_file() {  # file, its name on the phone, its type: shared the way a gallery or files app does
  local id="" i uri
  adb push "$1" "/sdcard/Download/$2" > /dev/null 2>&1
  adb shell am broadcast -a android.intent.action.MEDIA_SCANNER_SCAN_FILE -d "file:///sdcard/Download/$(python3 -c 'import sys, urllib.parse; print(urllib.parse.quote(sys.argv[1]))' "$2")" > /dev/null 2>&1
  for i in $(seq 1 15); do
    id=$(adb shell content query --uri content://media/external/file --projection _id:_display_name 2>/dev/null | tr -d '\r' | grep -F "_display_name=$2" | grep -oE '_id=[0-9]+' | head -1 | cut -d= -f2)
    [ -n "$id" ] && break; sleep 1
  done
  if [ -z "$id" ]; then say "- Note: $2 never reached the phone's files"; return 1; fi
  uri="content://media/external/file/$id"
  # A gallery puts the file in the intent's clip data with read access; "am start" can't, so it is also the intent's
  # data, which the read access then covers.
  adb shell am start -W -a android.intent.action.SEND -d "$uri" -t "$3" --eu android.intent.extra.STREAM "$uri" \
    --grant-read-uri-permission -n $PKG/.MainActivity > "$OUT/share-file.txt" 2>&1
  sleep 6
}
adb shell am force-stop $PKG
if icon && flow "Opened from its icon" 15-unlock-only.yaml; then
  share "First of two, device test"
  SHARED="First of two" flow "Two things shared in a row: the first is saved" 18-shared-saved.yaml
  flow "Done goes back to the other app" 19-shared-done.yaml
  share "Second of two, device test"
  SHARED="Second of two" flow "Two things shared in a row: the second is saved too" 18-shared-saved.yaml
  flow "Done goes back to the other app again" 19-shared-done.yaml
  if icon; then
    flow "Opened again: the first page, not the last thing shared" 23-opened-again.yaml
    # Android 16: Back must still go back one page after the app was left with it.
    adb shell input keyevent KEYCODE_BACK; sleep 3
    if icon; then
      link
      flow "Left with the Back button and opened again: a search link opens the search" 16-search-link.yaml &&
        flow "Left with the Back button and opened again: Back still goes back one page" 17-search-link-again.yaml
    fi
  fi
  printf 'Tea, jaggery and rice, device test\n' > "$OUT/list.txt"
  if share_file "$OUT/list.txt" "Tea shop list #1.txt" text/plain; then
    SHARED="Tea shop list" flow "A text file shared in is saved as a file" 18-shared-saved.yaml
    flow "Done after the text file" 19-shared-done.yaml
  fi
  python3 "$E2E/upright_photo.py" "$OUT/photo.jpg"
  if share_file "$OUT/photo.jpg" "Lakeside device test.jpg" image/jpeg; then
    SHARED="Lakeside device test" flow "A photo shared in is saved" 18-shared-saved.yaml &&
      flow "The photo stands upright" 20-photo-size.yaml
  fi
fi

# The largest text size Android offers.
adb shell settings put system font_scale 2.0; adb shell am force-stop $PKG; start > /dev/null; sleep 8
flow "The largest text size: the vault still opens" 14-large-text.yaml
adb shell settings put system font_scale 1.0

# 1,500 random taps and swipes inside the app.
adb shell am force-stop $PKG; start > /dev/null; sleep 6
maestro test "$E2E/maestro/15-unlock-only.yaml" > "$OUT/unlock-monkey.log" 2>&1
adb logcat -c
adb shell monkey -p $PKG -c android.intent.category.LAUNCHER --throttle 60 --pct-syskeys 0 --ignore-security-exceptions -s 7 1500 > "$OUT/monkey.txt" 2>&1
if grep -qE "CRASH|NOT RESPONDING" "$OUT/monkey.txt"; then say "- 1,500 random taps: FAIL ($(grep -m1 -E 'CRASH|NOT RESPONDING' "$OUT/monkey.txt" | cut -c1-160))"; crashlog monkey; else say "- 1,500 random taps: PASS"; fi
adb shell dumpsys meminfo $PKG 2>/dev/null | grep -m1 "TOTAL PSS" | sed 's/^ */- Memory: /' | cut -c1-80 | tee -a "$SUM"
exit 0
