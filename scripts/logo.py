"""Bake the Retort logo: the name standing in water, and the icon, an R on the shore.

Letters are cut from Funnel Display at true pixel size. Everything above the
waterline is cloud, everything below is lake and ripples. The app redraws the
same masks live (src/components/brand/logo.tsx); this script also writes the
still versions.

    python scripts/logo.py
"""
import math
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw, ImageFont
from dither import BAYER, PALETTE

ROOT = Path(__file__).resolve().parent.parent
RGB = [tuple(int(h[i:i + 2], 16) for i in (0, 2, 4)) for h in PALETTE]
CLOUD, LAKE = [9, 10, 11, 12], [4, 5, 6, 7]
PAD = 2  # room for ripples on both sides


def mask(text, cap, weight=700):
    font = ImageFont.truetype(str(ROOT / "art/logo/FunnelDisplay.ttf"), 512)
    font.set_variation_by_axes([weight])
    im = Image.new("L", (512 * len(text), 900))
    ImageDraw.Draw(im).text((60, 60), text, font=font, fill=255)
    im = im.crop(im.getbbox())
    im = im.resize((round(im.width * cap / im.height), cap), Image.BOX)
    return np.pad(np.asarray(im) > 118, ((0, 0), (PAD, PAD)))


def pick(ramp, v, x, y):
    v = max(0, min(0.999, v)) * (len(ramp) - 1)
    return RGB[ramp[int(v) + (v % 1 > BAYER[y % 4, x % 4])]]


def paint(m, line=0.62):
    h, w = m.shape
    top = round(h * line)
    out = np.zeros((h, w, 4), np.uint8)
    for y in range(h):
        k = y - top
        shift = round(math.sin(k * 1.75 + 0.6) * 1.4 * min(1, 0.35 + k / (h - top))) if k >= 0 else 0
        for x in range(w):
            if 0 <= x - shift < w and m[y, x - shift]:
                c = pick(LAKE, 1 if k == 0 else 0.9 - k / (h - top) * 0.7, x, y) if k >= 0 else pick(CLOUD, 0.95 - y / top * 0.65, x, y)
                out[y, x] = (*c, 255)
    return out


def icon(n, cap, line, cuts=()):
    """The R on the lake with its reflection. Each size is drawn, not scaled."""
    m = mask("R", cap, 800)[:, PAD:-PAD]
    h, w = m.shape
    left, top = (n - w) // 2, line - h
    out = np.zeros((n, n, 4), np.uint8)
    for y in range(n):
        for x in range(n):
            k = y - line
            if k < 0:
                c = pick([0, 0, 1, 2], y / line * 0.9, x, y)
                if y >= top and 0 <= x - left < w and m[y - top, x - left]:
                    c = pick(CLOUD, 1 - (y - top) / h * 0.7, x - left, y - top)
            elif k == 0:
                c = RGB[7]
            else:
                c = pick(LAKE, 0.75 - k / (n - line) * 0.75, x, y)
                row = h - 1 - int(k * 1.25)
                col = x - left - round(math.sin(k * 1.75 + 0.6) * 1.3)
                if row >= 0 and 0 <= col < w and m[row, col]:
                    c = pick([9, 10, 11], 0.75 - k / (n - line) * 0.6, x, y)
            out[y, x] = (*c, 255)
    for i, cut in enumerate(cuts):  # stepped corners
        for y in (i, n - 1 - i):
            out[y, :cut] = out[y, n - cut:] = 0
    return out


def svg(a, path):
    h, w = a.shape[:2]
    runs = {}
    for y in range(h):
        x = 0
        while x < w:
            n = x
            while n < w and (a[y, n] == a[y, x]).all():
                n += 1
            if a[y, x, 3]:
                runs.setdefault("#%02x%02x%02x" % tuple(a[y, x, :3]), []).append(f"M{x} {y}h{n - x}v1H{x}z")
            x = n
    body = "".join(f'<path fill="{c}" d="{"".join(d)}"/>' for c, d in runs.items())
    path.write_text(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w} {h}" shape-rendering="crispEdges">{body}</svg>')


if __name__ == "__main__":
    word, letter = mask("Retort", 20), mask("R", 19, 800)[:, PAD:-PAD]
    rows = lambda m: "[\n" + "".join(f'    "{"".join(".#"[int(v)] for v in r)}",\n' for r in m) + "  ]"
    (ROOT / "src/components/brand/logo-mask.ts").write_text(
        f"// Written by scripts/logo.py.\nexport const MASKS = {{\n  word: {rows(word)},\n  icon: {rows(letter)},\n}};\n")
    Image.fromarray(paint(word)).save(ROOT / "public/art/logo-word.png", optimize=True)
    svg(paint(word), ROOT / "public/logo-word.svg")

    big, small = icon(32, 19, 24, (3, 1, 1)), icon(16, 10, 12, (1,))
    up = lambda a, k: Image.fromarray(a).resize((a.shape[1] * k, a.shape[0] * k), Image.NEAREST)
    svg(big, ROOT / "public/logo-icon.svg")
    up(big, 1).save(ROOT / "public/art/logo-icon.png", optimize=True)
    up(big, 16).save(ROOT / "public/icon-512.png", optimize=True)
    up(big, 6).save(ROOT / "public/icon-192.png", optimize=True)
    up(small, 1).save(ROOT / "public/icon-small.png", optimize=True)
    # Phones cut their own corners, so this one is square.
    up(icon(36, 20, 27), 5).convert("RGB").save(ROOT / "src/app/apple-icon.png", optimize=True)
    up(small, 3).save(ROOT / "src/app/favicon.ico", sizes=[(16, 16), (32, 32), (48, 48)],
                      append_images=[up(small, 1), up(big, 1)])
    print("word", word.shape, "icon letter", letter.shape)
