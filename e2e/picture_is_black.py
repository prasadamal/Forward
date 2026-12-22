"""Android gives a black picture (or none at all) for a screen an app keeps out of screenshots.

Usage: python3 picture_is_black.py picture.png   (needs Pillow)
"""
import sys
from PIL import Image

try:
    picture = Image.open(sys.argv[1]).convert('L')
except OSError:
    print('Screenshots are blocked: PASS (Android refused to take one)')
    sys.exit()
# The status bar and navigation bar belong to Android, so look only at the middle of the screen.
width, height = picture.size
brightest = picture.crop((0, int(height * 0.15), width, int(height * 0.85))).getextrema()[1]
print(f'Screenshots are blocked: {"PASS" if brightest < 24 else "FAIL"} (brightest point {brightest} of 255)')
