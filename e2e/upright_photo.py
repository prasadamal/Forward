"""Makes a photo the way a phone camera stores one taken upright: 400 by 300, with a note to turn it.

Usage: python3 upright_photo.py photo.jpg   (needs Pillow)
"""
import sys
from PIL import Image

photo = Image.new('RGB', (400, 300), (30, 110, 90))
photo.paste((240, 200, 60), (40, 40, 200, 160))
turned = Image.Exif()
turned[0x0112] = 6  # Orientation: turn a quarter to the right
photo.save(sys.argv[1], quality=85, exif=turned)
