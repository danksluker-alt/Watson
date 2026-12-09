"""Turns the notch panels cut out by website-cuts.py into the same panels as Watson draws them in pill style (a floating
island, rounded on every side): the notch's shoulders and its empty band under the camera go, the padding above the
content matches the padding below it, and the corners are the panel's own lower corners.

python3 scripts/website/islands.py   (reads website/img/cut/<name>.webp, writes website/img/cut/island-<name>.webp)
"""
import sys
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

NAMES = sys.argv[1:] or ['answer', 'asks', 'call', 'pick']


def island(name):
    im = Image.open(f'website/img/cut/{name}.webp').convert('RGBA')
    px = np.asarray(im).astype(np.int32)
    a = px[..., 3]
    rgb = px[..., :3].max(axis=2) * a // 255  # transparent pixels still carry the wallpaper's colour
    h = a.shape[0]
    row = np.where(a[h * 2 // 3] > 128)[0]  # a row well below the shoulders: the panel's own sides
    x0, x1 = row[0], row[-1] + 1
    solid = np.where(a[:, x0 + (x1 - x0) // 2] > 128)[0]
    y1 = solid[-1] + 1  # the panel's lower edge
    e = 5  # the panel's faint rim is not content
    body = rgb[:y1 - e, x0 + e:x1 - e]
    lit = np.where((body > 20).any(axis=1))[0]  # rows with something drawn in them
    top, bottom = lit[0], lit[-1] + 1
    last = a[y1 - 1, x0:x1]
    r = max(int(np.argmax(last > 128)), 10)  # how far in the lower edge starts = the corner's radius
    cols = np.where((body[top:bottom] > 20).any(axis=0))[0]
    side = cols[0] + e  # the panel's own margin at its left
    pad = max(y1 - bottom, side * 3 // 4)
    # A black panel of the same width: the content rows, with even room above and below.
    c = Image.new('RGBA', (x1 - x0, bottom - top + 2 * pad), (0, 0, 0, 255))
    c.alpha_composite(im.crop((x0, top, x1, bottom)), (0, pad))
    if c.height < 3.2 * r:  # a single bar: Watson's pill-style bars are capsules
        r = c.height // 2
    k = 4  # draw the mask big, then shrink it, for smooth edges
    m = Image.new('L', (c.width * k, c.height * k), 0)
    ImageDraw.Draw(m).rounded_rectangle((0, 0, c.width * k - 1, c.height * k - 1), r * k, fill=255)
    m = m.resize(c.size, Image.LANCZOS)
    alpha = np.minimum(np.asarray(c)[..., 3], np.asarray(m))
    out = np.asarray(c).copy()
    out[..., 3] = alpha
    out[..., :3][np.asarray(m) > 0] = np.maximum(out[..., :3][np.asarray(m) > 0], 0)
    Image.fromarray(out).save(f'website/img/cut/island-{name}.webp', quality=88)
    print(name, c.size, 'radius', r, 'padding', pad)


for n in NAMES:
    island(n)
