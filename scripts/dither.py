"""Turn the source paintings into Retort artwork.

Each painting is shrunk to its real pixel size, pushed toward the brand palette,
then ordered-dithered to 14 colors. The browser scales the result up with
image-rendering: pixelated, so files stay small and edges stay crisp.

    python scripts/dither.py
"""
from pathlib import Path
import numpy as np
from PIL import Image, ImageEnhance

ROOT = Path(__file__).resolve().parent.parent
PALETTE = ["071a1f", "0c2b31", "12424a", "1f6468", "0a5546", "0e8f73", "3ccb9f", "a6efd0",
           "6e210f", "bf3a12", "ff5c1c", "ff8a4c", "ffbe85", "ffebcf"]
WIDTHS = {"hero": 512, "rain": 420, "still": 320, "lake": 512, "clouds": 420}  # art pixels
LIVE = ("hero", "clouds", "rain", "lake")  # animated in the browser
BAYER = np.array([[0, 8, 2, 10], [12, 4, 14, 6], [3, 11, 1, 9], [15, 7, 13, 5]]) / 16 + 1 / 32


def oklab(rgb):
    c = np.where(rgb <= 0.04045, rgb / 12.92, ((rgb + 0.055) / 1.055) ** 2.4)
    m1 = np.array([[.4122214708, .5363325363, .0514459929], [.2119034982, .6806995451, .1073969566],
                   [.0883024619, .2817188376, .6299787005]])
    m2 = np.array([[.2104542553, .7936177850, -.0040720468], [1.9779984951, -2.4285922050, .4505937099],
                   [.0259040371, .7827717662, -.8086757660]])
    return np.cbrt(c @ m1.T) @ m2.T


pal = np.array([[int(h[i:i + 2], 16) for i in (0, 2, 4)] for h in PALETTE]) / 255
pal_lab = oklab(pal)


def dither(im, spread=0.13):
    lab = oklab(np.asarray(im, float) / 255)
    lab[..., 1:] *= 1.25
    h, w = lab.shape[:2]
    t = np.tile(BAYER, (h // 4 + 1, w // 4 + 1))[:h, :w]
    # Pick the two best palette colors, then let the threshold choose between them.
    d = ((lab[:, :, None] - pal_lab) ** 2 * [1.4, 1, 1]).sum(-1)
    a = d.argmin(-1)
    seg = pal_lab[None, None] - pal_lab[a][:, :, None]
    ln = (seg ** 2).sum(-1) + 1e-9
    f = np.clip(((lab - pal_lab[a])[:, :, None] * seg).sum(-1) / ln, 0, 0.5)
    resid = ((lab[:, :, None] - (pal_lab[a][:, :, None] + f[..., None] * seg)) ** 2).sum(-1) + ln * 0.02
    b = resid.argmin(-1)
    fb = np.take_along_axis(f, b[..., None], -1)[..., 0]
    return np.where(fb > t, b, a).astype(np.uint8)


def dusk(im):
    """Darken the hero's upper left so the headline has a quiet place to sit."""
    a = np.asarray(im, float)
    h, w = a.shape[:2]
    y, x = np.mgrid[0:h, 0:w] / np.array([h, w])[:, None, None]
    edge = np.clip((x - 0.33 + np.clip(y - 0.66, 0, 1) * 4) / 0.3, 0, 1)
    shade = (0.16 + 0.84 * edge * edge * (3 - 2 * edge))[..., None]
    # Green and blue fall faster than red, so shaded cloud turns to ember, not mud.
    warm = np.clip((a[..., :1] - a[..., 2:]) / 90, 0, 1)
    return Image.fromarray((a * shade ** (1 + warm * [-0.35, 0.35, 0.5])).astype(np.uint8))


def save(index, path):
    out = Image.fromarray(index, "P")
    out.putpalette([int(round(v * 255)) for c in pal for v in c])
    out.save(path, optimize=True)


def texture(ramp, w, h, name):
    """A vertical gradient in brand pixels, for chart bars and solid tiles."""
    y, x = np.mgrid[0:h, 0:w]
    v = y / h * (len(ramp) - 1)
    i = v.astype(int)
    index = np.array(ramp)[np.minimum(i + (v - i > BAYER[y % 4, x % 4]), len(ramp) - 1)]
    save(index.astype(np.uint8), ROOT / f"public/art/tex-{name}.png")


if __name__ == "__main__":
    texture([12, 11, 10, 10, 9], 16, 80, "ember")
    texture([7, 6, 5, 5, 4], 16, 60, "jade")
    texture([0, 0, 1, 2, 4], 16, 96, "deep")
    # Alpha steps that let artwork break up into the page instead of ending.
    fade = np.arange(32)[:, None] / 32 < np.tile(BAYER, (8, 1))[::-1]
    for name, a in (("b", fade), ("t", fade[::-1])):
        px = np.zeros((32, 4, 4), np.uint8)
        px[..., 3] = a * 255
        Image.fromarray(px).resize((12, 96), Image.NEAREST).save(ROOT / f"public/art/fade-{name}.png")
    for name, w in WIDTHS.items():
        src = Image.open(ROOT / f"art/source/{name}.png").convert("RGB")
        small = src.resize((w, round(src.height * w / src.width)), Image.LANCZOS)
        small = ImageEnhance.Contrast(small).enhance(1.12)
        if name == "hero":
            small = dusk(small)
        save(dither(small), ROOT / f"public/art/{name}.png")
        # Undithered pixels for the live shader, which dithers every frame itself.
        if name in LIVE:
            small.save(ROOT / f"public/art/{name}-live.webp", quality=88)
        print(name, small.size, (ROOT / f"public/art/{name}.png").stat().st_size // 1024, "KB")
