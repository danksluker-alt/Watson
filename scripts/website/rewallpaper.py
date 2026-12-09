"""Puts the website's screen pictures on a real wallpaper, keeping every pixel Watson drew.

python3 scripts/website/rewallpaper.py <wallpaper.jpg> <in-dir> <out-dir>

The wallpaper used on the site is scripts/website/wallpapers/night-peaks.jpg (an Unsplash photo, free to use). Output is
WebP (each screen ~300 KB).

The screens in website/img were photographed on the Mac over the generated desktop of desktop.py (a smooth gradient that
this script rebuilds exactly). Each pixel is read as the old desktop under a black layer (shadows, the menu bar's tint, the
island itself), a white layer (the menu bar's words, edges of text), or something opaque Watson drew; that layer is then
laid over the new wallpaper. So the island, panels, shadows and menu bar stay exactly as the Mac drew them.
"""
import glob
import os
import sys

import numpy as np
from PIL import Image, ImageFilter

W, H = 2880, 1800


def old_desktop():
    """desktop.py's wallpaper before its menu bar (same maths, same grain seed)."""
    y, x = np.mgrid[0:H, 0:W].astype(np.float32)
    x /= W
    y /= H

    def blob(cx, cy, rx, ry, color, strength=1.0):
        d = ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2
        a = np.exp(-d) * strength
        return a[..., None] * np.array(color, np.float32)[None, None, :] / 255.0, a[..., None]

    img = np.zeros((H, W, 3), np.float32)
    top = np.array([14, 18, 52], np.float32) / 255
    bot = np.array([34, 16, 48], np.float32) / 255
    img[:] = top * (1 - y[..., None]) + bot * y[..., None]
    for cx, cy, rx, ry, col, s in [
        (0.18, 0.12, 0.42, 0.38, (96, 92, 230), 0.95),
        (0.80, 0.22, 0.38, 0.40, (214, 84, 150), 0.80),
        (0.55, 0.95, 0.55, 0.30, (255, 140, 90), 0.70),
        (0.10, 0.85, 0.35, 0.35, (60, 130, 220), 0.55),
        (0.95, 0.80, 0.30, 0.35, (140, 60, 200), 0.60),
    ]:
        c, a = blob(cx, cy, rx, ry, col, s)
        img = img * (1 - a * 0.85) + c * 0.85
    img = np.clip(img, 0, 1)
    rng = np.random.default_rng(7)
    img = np.clip(img + rng.normal(0, 0.006, img.shape).astype(np.float32), 0, 1)
    pic = Image.fromarray((img * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(1.2))
    # The grain is noise under JPEG anyway: compare against a smooth copy.
    return np.asarray(pic.filter(ImageFilter.GaussianBlur(3)), np.float32)


def layer_of(shot, bg):
    """(alpha, colour) of what was drawn over bg, per pixel."""
    eps = 1.0
    # Black over the desktop: shot = (1 - a) * bg.
    a_k = np.clip(1 - shot.sum(-1) / np.maximum(bg.sum(-1), eps), 0, 1)
    res_k = np.abs(shot - (1 - a_k)[..., None] * bg).max(-1)
    # White over the desktop: shot = a * 255 + (1 - a) * bg.
    a_w = np.clip(((shot - bg).sum(-1)) / np.maximum((255 - bg).sum(-1), eps), 0, 1)
    res_w = np.abs(shot - (a_w[..., None] * 255 + (1 - a_w)[..., None] * bg)).max(-1)
    tol = 12.0  # JPEG noise
    alpha = np.ones(shot.shape[:2], np.float32)
    colour = shot.copy()
    black = (res_k <= tol) & (res_k <= res_w)
    white = (res_w <= tol) & ~black
    alpha[black] = a_k[black]
    colour[black] = 0
    alpha[white] = a_w[white]
    colour[white] = 255
    # Where nothing was drawn at all, nothing is kept (the JPEG's own noise).
    alpha[(np.abs(shot - bg).max(-1) <= 10)] = 0
    return alpha, colour


def main():
    wall_path, src, dst = sys.argv[1:4]
    os.makedirs(dst, exist_ok=True)
    wall = Image.open(wall_path).convert('RGB')
    r = max(W / wall.width, H / wall.height)
    wall = wall.resize((round(wall.width * r), round(wall.height * r)), Image.LANCZOS)
    wx, wy = (wall.width - W) // 2, (wall.height - H) // 2
    # A touch of softening keeps a photo's fine grain (stars, leaves) from tripling the file size; Watson's own pixels
    # are laid over it untouched.
    new = np.asarray(wall.crop((wx, wy, wx + W, wy + H)).filter(ImageFilter.GaussianBlur(0.6)), np.float32)
    bg = old_desktop()
    for f in sorted(glob.glob(os.path.join(src, '*.jpg'))):
        shot = np.asarray(Image.open(f).convert('RGB'), np.float32)
        a, c = layer_of(shot, bg)
        out = a[..., None] * c + (1 - a)[..., None] * new
        name = os.path.splitext(os.path.basename(f))[0] + '.webp'
        Image.fromarray(np.clip(out, 0, 255).astype(np.uint8)).save(os.path.join(dst, name), quality=78, method=6)
        print('made', name)


if __name__ == '__main__':
    main()
