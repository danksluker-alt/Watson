"""A MacBook desktop for website pictures: a soft wallpaper with the menu bar, 2x (2880x1800 for a 1440x900 screen).

python3 scripts/website/desktop.py <out.png> [menu-bar-height-pt]
The menu bar's items sit left and right of the camera notch, like a MacBook Pro with one.
"""
import sys
from datetime import datetime

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

W, H = 2880, 1800
out = sys.argv[1]
bar = int(sys.argv[2]) if len(sys.argv) > 2 else 32

y, x = np.mgrid[0:H, 0:W].astype(np.float32)
x /= W
y /= H


def blob(cx, cy, rx, ry, color, strength=1.0):
    d = ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2
    a = np.exp(-d) * strength
    return a[..., None] * np.array(color, np.float32)[None, None, :] / 255.0, a[..., None]


# A deep blue night with violet, magenta and a warm low glow: calm behind black UI, bright enough to read as a desktop.
img = np.zeros((H, W, 3), np.float32)
base_top = np.array([14, 18, 52], np.float32) / 255
base_bot = np.array([34, 16, 48], np.float32) / 255
img[:] = base_top * (1 - y[..., None]) + base_bot * y[..., None]
for cx, cy, rx, ry, col, s in [
    (0.18, 0.12, 0.42, 0.38, (96, 92, 230), 0.95),
    (0.80, 0.22, 0.38, 0.40, (214, 84, 150), 0.80),
    (0.55, 0.95, 0.55, 0.30, (255, 140, 90), 0.70),
    (0.10, 0.85, 0.35, 0.35, (60, 130, 220), 0.55),
    (0.95, 0.80, 0.30, 0.35, (140, 60, 200), 0.60),
]:
    c, a = blob(cx, cy, rx, ry, col, s)
    img = img * (1 - a * 0.85) + c * 0.85 + img * 0  # soft screen blend
img = np.clip(img, 0, 1)
# A faint grain so it doesn't band on big screens.
rng = np.random.default_rng(7)
img = np.clip(img + rng.normal(0, 0.006, img.shape).astype(np.float32), 0, 1)
pic = Image.fromarray((img * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(1.2))

# The menu bar: see-through, white words, Finder in front.
d = ImageDraw.Draw(pic, 'RGBA')
bh = bar * 2
d.rectangle([0, 0, W, bh], fill=(0, 0, 0, 38))
font = ImageFont.truetype('/System/Library/Fonts/SFNS.ttf', 27)
bold = ImageFont.truetype('/System/Library/Fonts/SFNS.ttf', 27)
try:
    bold.set_variation_by_name('Bold')
except Exception:
    pass
mid = bh // 2
xpos = 40
apple = ''
d.text((xpos, mid), apple, font=ImageFont.truetype('/System/Library/Fonts/SFNS.ttf', 32), fill=(255, 255, 255, 240), anchor='lm')
xpos += 70
for i, word in enumerate(['Finder', 'File', 'Edit', 'View', 'Go', 'Window', 'Help']):
    f = bold if i == 0 else font
    d.text((xpos, mid), word, font=f, fill=(255, 255, 255, 235), anchor='lm')
    xpos += int(d.textlength(word, font=f)) + 44
# Right side: battery, Wi-Fi, Control Centre (simple shapes), then the date and time.
right = W - 40
# The Mac's own date and time, so the menu bar agrees with the dashboard photographed right after.
now = datetime.now()
clock = f"{now:%a %b} {now.day}  {now.hour % 12 or 12}:{now:%M %p}"
d.text((right, mid), clock, font=font, fill=(255, 255, 255, 235), anchor='rm')
right -= int(d.textlength(clock, font=font)) + 44
# Control Centre: two little toggles.
for dy in (-7, 7):
    d.rounded_rectangle([right - 30, mid + dy - 5, right, mid + dy + 5], radius=5, outline=(255, 255, 255, 230), width=3)
right -= 70
# Wi-Fi: three arcs and a dot.
for r in (8, 16, 24):
    d.arc([right - 16 - r, mid + 10 - r, right - 16 + r, mid + 10 + r], 225, 315, fill=(255, 255, 255, 235), width=4)
d.ellipse([right - 19, mid + 7, right - 13, mid + 13], fill=(255, 255, 255, 235))
right -= 70
# Battery.
d.rounded_rectangle([right - 50, mid - 11, right - 4, mid + 11], radius=6, outline=(255, 255, 255, 220), width=3)
d.rounded_rectangle([right - 46, mid - 7, right - 16, mid + 7], radius=3, fill=(255, 255, 255, 235))
d.rounded_rectangle([right - 2, mid - 4, right + 2, mid + 4], radius=2, fill=(255, 255, 255, 200))
pic.save(out)
print(out, pic.size)
