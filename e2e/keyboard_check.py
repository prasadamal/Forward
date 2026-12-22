"""Is something above the on-screen keyboard? Reads a uiautomator dump and `dumpsys window` output.

Usage: python3 keyboard_check.py ui.xml window.txt "text regex" "label"
Prints one line with PASS, FAIL or UNKNOWN and the numbers (device-checks.sh collects them).
The same check as TwoTickets and Wayfare use.
"""
import re, sys, xml.etree.ElementTree as ET

ui, win, pattern, label = sys.argv[1:5]
wanted = re.compile(pattern, re.I)
found = []
for node in ET.parse(ui).iter('node'):
    for text in (node.get('text') or '', node.get('content-desc') or '', node.get('hint') or ''):
        bounds = re.findall(r'\d+', node.get('bounds', ''))
        if wanted.search(text.strip()) and len(bounds) == 4:
            found.append(tuple(map(int, bounds)))
            break
dump = open(win, errors='ignore').read()
# Android 11+ lists the keyboard as an "ime" insets source; older dumps as the InputMethod window.
frames = []
for match in re.finditer(r'(?:type=ime|ITYPE_IME|InputMethod)', dump):
    segment = dump[match.start(): match.start() + 600]
    for shape in (r'\[(\d+),(\d+)\]\[(\d+),(\d+)\]', r'Rect\((\d+), (\d+) - (\d+), (\d+)\)'):
        frame = re.search(shape, segment)
        if frame:
            frames.append(tuple(map(int, frame.groups())))
            break
frames = [f for f in frames if f[3] > f[1] and f[1] > 300 and (f[3] - f[1]) < 2000]
shown = 'mInputShown=true' in dump or 'isInputMethodShown=true' in dump
if not found:
    print(f'Keyboard, {label}: FAIL (/{pattern}/ is not on screen)')
elif not shown:
    print(f'Keyboard, {label}: UNKNOWN (the keyboard is not open)')
elif not frames:
    print(f'Keyboard, {label}: UNKNOWN (keyboard position not found)')
else:
    top = min(f[1] for f in frames)
    bottom = max(f[3] for f in found)
    print(f'Keyboard, {label}: {"PASS" if bottom <= top else "FAIL"} (bottom at {bottom}, keyboard starts at {top})')
