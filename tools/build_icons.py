#!/usr/bin/env python3
"""Build the site's icons (browser tab, iPhone/iPad home screen, Android home screen)
from tools/icon/source.png.

    pip install Pillow
    python3 tools/build_icons.py [source.png]

The source shows the logo (mint ✝ tile, white B, mint Q) on a rounded dark-green tile
with a soft edge, which can't be used as is: iOS and Android cut their own shapes out of
the icon. So the logo is lifted off its background (alpha-matted against the tile's
vertical gradient) and laid out again on clean square canvases:

  public/favicon.ico              32/48: rounded tile, logo enlarged; 16: the ✝ tile alone
  public/icons/favicon-32.png     same, as PNG
  public/icons/apple-touch-icon.png  180, full bleed (iOS rounds the corners itself)
  public/icons/icon-192.png, icon-512.png   rounded tile ("any")
  public/icons/icon-maskable-512.png        full bleed, logo inside Android's safe zone
"""
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
SRC = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / 'tools/icon/source.png'
OUT = ROOT / 'public'
MASTER = 1024

src = Image.open(SRC).convert('RGB')
W, H = src.size
px = src.load()


def lum(c):
    return sum(c)


# --- the tile and its background gradient -------------------------------------------
outer = lum(px[4, 4])
mid_row, mid_col = H // 2, W // 2
xs = [x for x in range(W) if lum(px[x, mid_row]) > outer + 12]
ys = [y for y in range(H) if lum(px[mid_col, y]) > outer + 12]
tile = (xs[0], ys[0], xs[-1], ys[-1])


# Columns between the ✝ tile and the B in the source (background from top to bottom).
GAP = (586, 615)


def median(vals):
    vals = sorted(vals)
    return vals[len(vals) // 2]


# The background only changes top to bottom. Measure it in the gap between the ✝ tile and
# the B, which is plain background on every row (the logo fills most of its own rows).
inset = 70
bg_rows = {}
for y in range(tile[1] + inset, tile[3] - inset + 1):
    strip = [px[x, y] for x in range(GAP[0], GAP[1])]
    bg_rows[y] = tuple(median([c[i] for c in strip]) for i in range(3))
first, last = min(bg_rows), max(bg_rows)


def bg_at(y):
    return bg_rows[min(max(y, first), last)]


# --- lift the logo off the background ------------------------------------------------
# Every logo pixel is a blend of the background and one of two inks.
CREAM = px[int(W * 0.55), int(H * 0.5)]
MINT = max((px[x, y] for x in range(int(W * 0.17), int(W * 0.24)) for y in range(int(H * 0.55), int(H * 0.62))), key=lum)


def matte(p, b):
    best = (0.0, MINT)
    best_err = None
    for ink in (MINT, CREAM):
        d = [ink[i] - b[i] for i in range(3)]
        dd = sum(v * v for v in d) or 1
        a = sum((p[i] - b[i]) * d[i] for i in range(3)) / dd
        a = min(max(a, 0.0), 1.0)
        err = sum((p[i] - (b[i] + a * d[i])) ** 2 for i in range(3))
        if best_err is None or err < best_err:
            best, best_err = (a, ink), err
    return best


content = None
logo = Image.new('RGBA', (W, H), (0, 0, 0, 0))
lp = logo.load()
for y in range(tile[1] + inset, tile[3] - inset + 1):
    b = bg_at(y)
    for x in range(tile[0] + inset, tile[2] - inset + 1):
        a, ink = matte(px[x, y], b)
        if a < 0.06:
            continue
        lp[x, y] = (*ink, round(a * 255))
        if a > 0.5:
            content = (x, y, x, y) if content is None else (
                min(content[0], x), min(content[1], y), max(content[2], x), max(content[3], y))
logo = logo.crop((content[0] - 2, content[1] - 2, content[2] + 3, content[3] + 3))


# --- canvases --------------------------------------------------------------------------
def background(size):
    """The tile's gradient, top to bottom, at `size`."""
    col = Image.new('RGB', (1, last - first + 1))
    for y in range(first, last + 1):
        col.putpixel((0, y - first), bg_rows[y])
    col = col.filter(ImageFilter.GaussianBlur(6))
    return col.resize((size, size), Image.LANCZOS).convert('RGBA')


def compose(size, width_frac, rounded):
    s = MASTER
    canvas = background(s)
    w = round(s * width_frac)
    h = round(logo.height * w / logo.width)
    mark = logo.resize((w, h), Image.LANCZOS)
    canvas.alpha_composite(mark, ((s - w) // 2, (s - h) // 2))
    if rounded:
        big = Image.new('L', (s * 4, s * 4), 0)
        ImageDraw.Draw(big).rounded_rectangle((0, 0, s * 4 - 1, s * 4 - 1), radius=round(s * 4 * 0.225), fill=255)
        canvas.putalpha(big.resize((s, s), Image.LANCZOS))
    return canvas.resize((size, size), Image.LANCZOS)


(OUT / 'icons').mkdir(exist_ok=True)
# iOS masks to its own rounded square: full bleed, no transparency, logo at the source's scale.
compose(180, 0.80, False).convert('RGB').save(OUT / 'icons/apple-touch-icon.png', optimize=True)
compose(192, 0.80, True).save(OUT / 'icons/icon-192.png', optimize=True)
compose(512, 0.80, True).save(OUT / 'icons/icon-512.png', optimize=True)
# Android crops maskable icons to shapes as small as the central 80% circle.
compose(512, 0.68, False).convert('RGB').save(OUT / 'icons/icon-maskable-512.png', optimize=True)
# Browser tabs are tiny: let the logo fill more of the tile. At 16px "✝BQ" is unreadable,
# so that size shows only the mint ✝ tile (the logo's first column of ink).
tab = compose(256, 0.90, True)
tab32 = tab.resize((32, 32), Image.LANCZOS)
tab32.save(OUT / 'icons/favicon-32.png', optimize=True)
alpha = logo.getchannel('A').load()
empty = lambda x: all(alpha[x, y] < 16 for y in range(logo.height))  # noqa: E731
start = next(x for x in range(logo.width) if not empty(x))
end = next(x for x in range(start, logo.width) if empty(x))
symbol = logo.crop((start, 0, end, logo.height)).crop(logo.crop((start, 0, end, logo.height)).getbbox())
# The ✝ is a cutout in the mint tile: back it with the dark background, inside the tile's
# outline only, so it stays dark on a light tab bar.
solid = symbol.getchannel('A').point(lambda v: 255 if v >= 128 else 0)
outside = solid.copy()
ImageDraw.floodfill(outside, (0, 0), 128)
inside = outside.point(lambda v: 0 if v == 128 else 255).filter(ImageFilter.MinFilter(5))
backing = Image.new('RGBA', symbol.size, (*bg_at((first + last) // 2), 255))
backing.putalpha(inside)
backing.alpha_composite(symbol)
symbol = backing
side = max(symbol.size)
square = Image.new('RGBA', (side, side), (0, 0, 0, 0))
square.alpha_composite(symbol, ((side - symbol.width) // 2, (side - symbol.height) // 2))
tab16 = square.resize((16, 16), Image.LANCZOS)
tab.resize((48, 48), Image.LANCZOS).save(OUT / 'favicon.ico', sizes=[(16, 16), (32, 32), (48, 48)], append_images=[tab32, tab16])
print('tile', tile, 'logo', content, 'mint', MINT, 'cream', CREAM)
