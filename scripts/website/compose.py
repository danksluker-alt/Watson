"""Website pictures from the e2e "Website pictures" run (screenshots/website/raw/manifest.json).

python3 scripts/website/compose.py
Writes, for every moment:
  screen/<name>.png   the whole MacBook screen (2880x1800)
  macbook/<name>.png  the screen inside a MacBook Pro (transparent background, for a website)
  closeup/<name>.png  the top of the screen around the notch (where Watson lives), with rounded corners
"""
import json
import os

import numpy as np
from PIL import Image, ImageChops, ImageDraw, ImageFilter

ROOT = os.path.join(os.path.dirname(__file__), '..', '..', 'screenshots', 'website')
RAW = os.path.join(ROOT, 'raw')
desk = Image.open(os.path.join(ROOT, 'desktop.png')).convert('RGB')
W, H = desk.size
for d in ('screen', 'macbook', 'closeup'):
    os.makedirs(os.path.join(ROOT, d), exist_ok=True)

# The camera housing on a 14" MacBook Pro at this scale (185 x 32 pt, rounded lower corners).
HOUSING_W, HOUSING_H = 185 * 2, 32 * 2


def screen_of(entry):
    pic = desk.copy()
    k = W / entry['display']['w']
    for layer in entry['layers']:
        im = Image.open(layer['file']).convert('RGB')
        pic.paste(im, (round(layer['x'] * k), round(layer['y'] * k)))
    # The camera housing itself (black, under Watson's island when it's there).
    d = ImageDraw.Draw(pic)
    cx = W // 2
    d.rounded_rectangle([cx - HOUSING_W // 2, -40, cx + HOUSING_W // 2, HOUSING_H], radius=22, fill=(0, 0, 0))
    return pic


def rounded(im, r):
    mask = Image.new('L', im.size, 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, im.size[0] - 1, im.size[1] - 1], radius=r, fill=255)
    out = im.convert('RGBA')
    out.putalpha(mask)
    return out


def macbook(screen):
    """The screen in a MacBook Pro: black bezel, thin aluminium edge, a low base with its scoop, a soft shadow."""
    bez_side, bez_top, bez_bot = 34, 34, 70
    lid_w, lid_h = W + 2 * bez_side, H + bez_top + bez_bot
    base_h, base_over = 56, 150
    pad = 120
    cw, ch = lid_w + 2 * base_over + 2 * pad, lid_h + base_h + 2 * pad + 60
    canvas = Image.new('RGBA', (cw, ch), (0, 0, 0, 0))
    lx, ly = pad + base_over, pad

    # Shadow under the whole machine.
    sh = Image.new('L', (cw, ch), 0)
    ImageDraw.Draw(sh).rounded_rectangle([lx - base_over + 40, ly + lid_h + base_h - 10, lx + lid_w + base_over - 40, ly + lid_h + base_h + 40], radius=30, fill=150)
    sh = sh.filter(ImageFilter.GaussianBlur(38))
    canvas.paste(Image.new('RGBA', (cw, ch), (0, 0, 0, 255)), (0, 0), sh)

    # The lid: aluminium edge, then the black glass.
    d = ImageDraw.Draw(canvas)
    d.rounded_rectangle([lx - 6, ly - 6, lx + lid_w + 6, ly + lid_h + 6], radius=64, fill=(160, 163, 170, 255))
    d.rounded_rectangle([lx - 3, ly - 3, lx + lid_w + 3, ly + lid_h + 3], radius=61, fill=(58, 59, 63, 255))
    d.rounded_rectangle([lx, ly, lx + lid_w, ly + lid_h], radius=58, fill=(8, 8, 9, 255))
    # The screen, its top corners rounded like the real one.
    scr = screen.convert('RGBA')
    m = Image.new('L', scr.size, 0)
    md = ImageDraw.Draw(m)
    md.rounded_rectangle([0, 0, W - 1, H - 1 + 40], radius=26, fill=255)
    md.rectangle([0, H - 30, W, H], fill=255)
    canvas.paste(scr, (lx + bez_side, ly + bez_top), m)
    # The camera housing continues up into the bezel.
    cx = lx + lid_w // 2
    d.rectangle([cx - HOUSING_W // 2, ly + 4, cx + HOUSING_W // 2, ly + bez_top + 10], fill=(0, 0, 0, 255))
    d.ellipse([cx - 6, ly + bez_top // 2 - 6, cx + 6, ly + bez_top // 2 + 6], fill=(26, 28, 36, 255))
    # "MacBook Pro" on the lower bezel is left out (no marks of Apple's in our pictures).

    # The base: wider than the lid, a light aluminium slab with a darker front edge and the opening scoop.
    by = ly + lid_h
    base = Image.new('RGBA', (lid_w + 2 * base_over, base_h), (0, 0, 0, 0))
    g = np.zeros((base_h, base.size[0], 4), np.uint8)
    col_top, col_bot = np.array([214, 216, 221]), np.array([120, 122, 128])
    for yy in range(base_h):
        t = yy / (base_h - 1)
        g[yy, :, :3] = (col_top * (1 - t) + col_bot * t).astype(np.uint8)
        g[yy, :, 3] = 255
    base = Image.fromarray(g)
    bm = Image.new('L', base.size, 0)
    ImageDraw.Draw(bm).rounded_rectangle([0, -base_h, base.size[0] - 1, base_h - 1], radius=base_h, fill=255)
    canvas.paste(base, (lx - base_over, by), bm)
    # The hinge line and the scoop.
    d.rectangle([lx + 40, by, lx + lid_w - 40, by + 7], fill=(40, 41, 45, 255))
    d.rounded_rectangle([cx - 230, by + 7, cx + 230, by + 26], radius=14, fill=(150, 152, 158, 255))
    return canvas.crop(canvas.getbbox())


def closeup(screen):
    """The top of the screen around Watson: everything that isn't the desktop, plus a margin."""
    diff = ImageChops.difference(screen, desk).convert('L').point(lambda v: 255 if v > 18 else 0)
    # Ignore the housing area alone (it's always there).
    box = diff.getbbox() or (W // 2 - 400, 0, W // 2 + 400, 80)
    x0, y0, x1, y1 = box
    cx = W // 2
    half = max(cx - x0, x1 - cx) + 220
    half = max(half, 760)
    bottom = min(H, y1 + 110)
    crop = screen.crop((max(0, cx - half), 0, min(W, cx + half), max(bottom, 260)))
    return rounded(crop, 36)


manifest = json.load(open(os.path.join(RAW, 'manifest.json')))
for e in manifest:
    s = screen_of(e)
    s.save(os.path.join(ROOT, 'screen', f"{e['name']}.png"))
    macbook(s).save(os.path.join(ROOT, 'macbook', f"{e['name']}.png"))
    closeup(s).save(os.path.join(ROOT, 'closeup', f"{e['name']}.png"))
    print('made', e['name'])
