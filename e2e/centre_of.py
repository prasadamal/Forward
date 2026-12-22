"""Reads what is on an Android screen (uiautomator's list) and prints where to tap for a text.

Usage: adb shell cat /sdcard/now.xml | python3 centre_of.py Adukku   (prints "540 1200", or nothing)
"""
import re
import sys

for node in re.findall(r'<node [^>]*>', sys.stdin.read()):
    if f' text="{sys.argv[1]}"' in node:
        left, top, right, bottom = map(int, re.search(r'bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"', node).groups())
        print((left + right) // 2, (top + bottom) // 2)
        break
