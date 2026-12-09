# Cuts Watson's panels out of the website's screen pictures (website/img/NN-*.jpg, from the "Website pictures" e2e
# scene, before rewallpaper.py: run it on screenshots/website/screen, whose desktop is the plain gradient) into see-through website/img/cut/*.webp for the floating panels and tiles. Run: python3 scripts/website-cuts.py
import sys
from PIL import Image, ImageFilter
import numpy as np
SRC = sys.argv[1] if len(sys.argv) > 1 else 'screenshots/website/screen'
NAMES = {'01-notch-rest': 'notch', '02-notch-music': 'music', '04-agent-answer': 'answer', '05-agent-asks': 'asks',
         '06-call-pick': 'pick', '07-agent-call': 'call', '08-watson-answer': 'weather', '09-drop': 'drop',
         '10-dashboard-today': 'today', '11-tuneup': 'tuneup', '12-dashboard-automations': 'automations'}
for src, out in NAMES.items():
    im = Image.open(f'{SRC}/{src}.jpg').convert('RGB')
    dark = np.asarray(im).max(axis=2) < 24  # Watson's panels are black; the wallpaper never is
    ys, xs = np.where(dark)
    x0, x1, y0, y1 = xs.min(), xs.max(), ys.min(), ys.max()
    mask = np.zeros(dark.shape, np.uint8)
    for y in range(y0, y1 + 1):  # each row: from the panel's left edge to its right edge
        r = np.where(dark[y, x0:x1 + 1])[0]
        if len(r):
            mask[y, x0 + r[0]:x0 + r[-1] + 1] = 255
    rgba = im.copy()
    rgba.putalpha(Image.fromarray(mask).filter(ImageFilter.GaussianBlur(0.8)))
    c = rgba.crop((x0, y0, x1 + 1, y1 + 1))
    w = int(c.width / 1.5)
    c.resize((w, round(c.height * w / c.width)), Image.LANCZOS).save(f'website/img/cut/{out}.webp', quality=86)
