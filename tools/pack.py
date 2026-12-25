"""Turn the renders into what the app ships.

    py -3.13 tools/pack.py <folder with domino/ pieces/ boards/ cards/>

The renders are large and lossless and stay out of the repository; what goes
into public/art/ is webp at the size a sharp phone can actually show.
tools/blender/*.py make the renders, tools/cards.html makes the deck.
"""
import os, sys, glob, subprocess, tempfile
import numpy as np
from PIL import Image

SRC, OUT = sys.argv[1], sys.argv[2] if len(sys.argv) > 2 else "public/art"
os.makedirs(OUT, exist_ok=True)
SKINS = "bone copper marble obsidian gold".split()
TABLES = "classic royal crimson emerald sand night plum".split()


def load(p):
    return Image.open(os.path.join(SRC, p)).convert("RGBA")


def scale(im, w):
    # premultiplied, or the transparent black round a piece bleeds into its edge
    a = np.asarray(im, np.float32) / 255
    a[..., :3] *= a[..., 3:]
    h = round(im.height * w / im.width)
    ch = [np.asarray(Image.fromarray(a[..., i], "F").resize((w, h), Image.LANCZOS)) for i in range(4)]
    b = np.clip(np.stack(ch, -1), 0, 1)
    b[..., :3] = np.clip(b[..., :3] / np.maximum(b[..., 3:], 1e-4), 0, 1)
    return Image.fromarray((b * 255 + .5).astype("uint8"), "RGBA")


def save(im, name, q=86):
    im.save(os.path.join(OUT, name + ".webp"), quality=q, method=6, alpha_quality=92)


# what a match ends with. A broken thing and its two halves keep one frame, so
# that laid over each other they are the thing it was.
def endings():
    for names, w in ((("res-win",), 420), (("res-hand",), 340), *(((f"res-draw-{g}",), 420) for g in ("domino", "damka", "bura")),
                     *((tuple(f"res-lose-{g}-{h}" for h in "wtb"), w) for g, w in
                       dict(domino=220, nardi=330, damka=330, bura=270, joker=270).items())):
        ims = [load(f"results/{n}.png") for n in names]
        bb = [im.getchannel("A").point(lambda v: 255 * (v > 6)).getbbox() for im in ims]
        box = [min(b[0] for b in bb) - 4, min(b[1] for b in bb) - 4, max(b[2] for b in bb) + 4, max(b[3] for b in bb) + 4]
        for n, im in zip(names, ims):
            save(scale(im.crop(box), w), n, 88)


endings()
if "results" in sys.argv[3:]:
    sys.exit()
for k in SKINS:
    for o, w in (("h", 360), ("v", 180), ("sh", 360), ("sv", 180)):
        save(scale(load(f"domino/tile-{k}-{o}.png"), w), f"tile-{k}-{o}")
    save(scale(load(f"domino/pip-{k}.png"), 40), f"pip-{k}", 92)
    sheet = Image.new("RGBA", (18 * 112, 6 * 112))
    for f in range(6):
        for i in range(18):
            sheet.paste(scale(load(f"pieces/dice/{k}-{f+1}-{i:02d}.png"), 112), (i * 112, f * 112))
    save(sheet, f"dice-{k}")
save(scale(load("domino/tile-back.png"), 180), "tile-back")
for n in ("chk-w", "chk-b", "chk-wk", "chk-bk"):
    save(scale(load(f"pieces/{n}.png"), 200), n, 88)
for n in ("off-w", "off-b"):
    save(scale(load(f"pieces/{n}.png"), 160), n)
save(scale(load("boards/nardi.png"), 1900), "nardi", 80)
save(scale(load("boards/damka.png"), 1300), "damka", 82)
for t in TABLES:
    save(load(f"boards/rim-{t}.png"), f"rim-{t}", 84)
save(load("cards/cards.png"), "cards", 84)
# The lobby's pictures. The THINGS in them are what has to sit in the middle and
# clear of the edges, not their shadows: cropped to the shadow, which falls to one
# side, the cards stood off centre and lost a corner to the edge of their panel.
ROOM = .88                                    # how much of the width they take up
def framed(im):
    l, t, r, b = im.getchannel("A").point(lambda v: 255 * (v > 200)).getbbox()
    w = round((r - l) / ROOM)
    m = (w - (r - l)) // 2
    h = b - t + 2 * round(m * 1.5)
    # the shadow may reach the edge of the render itself; let it go before that
    src = np.asarray(im, np.float32).copy()
    src[..., 3] = np.maximum(src[..., 3] - 10, 0) * 255 / 245      # the last of a shadow is a haze with an outline
    W, H = im.size
    e = np.minimum(np.minimum(np.arange(H), np.arange(H)[::-1])[:, None], np.minimum(np.arange(W), np.arange(W)[::-1])[None, :])
    e = np.clip(e / 70, 0, 1)
    src[..., 3] *= np.maximum(np.clip((src[..., 3] - 170) / 60, 0, 1), e * e * (3 - 2 * e))
    im = Image.fromarray(src.astype("uint8"), "RGBA")
    out = Image.new("RGBA", (w, h))
    out.paste(im, ((w - (r - l)) // 2 - l, (h - (b - t)) // 2 - t))
    # and the shadow is gone before the picture is: no edge to it anywhere
    a = np.asarray(out, np.float32).copy()
    x = np.minimum(np.arange(w), np.arange(w)[::-1]) / m
    y = np.minimum(np.arange(h), np.arange(h)[::-1]) / (m * 1.5)
    k = np.clip(np.minimum.outer(y, x), 0, 1)
    solid = np.clip((a[..., 3] - 170) / 60, 0, 1)
    a[..., 3] *= np.maximum(solid, k * k * (3 - 2 * k))
    return Image.fromarray(a.astype("uint8"), "RGBA")


for p in sorted(glob.glob(os.path.join(SRC, "heroes/hero-*.png"))):
    im = Image.open(p).convert("RGBA")
    save(scale(framed(im), 720), os.path.basename(p)[:-4], 84)

# the cloth: short fibres lying every way, as light and shade only, so that the
# shop's colour underneath is still the colour of the table
rng = np.random.default_rng(3)
n = 256
f = np.fft.fftfreq(n)
fx, fy = np.meshgrid(f, f)
acc = np.zeros((n, n))
for a in np.linspace(0, np.pi, 7, endpoint=False):
    u, v = fx * np.cos(a) + fy * np.sin(a), -fx * np.sin(a) + fy * np.cos(a)
    acc += np.fft.ifft2(np.fft.fft2(rng.standard_normal((n, n))) * np.exp(-(u / .035) ** 2 - (v / .30) ** 2)).real
acc += 1.2 * np.fft.ifft2(np.fft.fft2(rng.standard_normal((n, n))) * np.exp(-(fx ** 2 + fy ** 2) / .006 ** 2)).real * 4
acc /= acc.std()
al = np.clip(np.abs(acc) * 13, 0, 46)
px = np.zeros((n, n, 4), "uint8")
px[..., :3] = np.where(acc > 0, 255, 0)[..., None]
px[..., 3] = np.where(acc > 0, al * .62, al)
Image.fromarray(px, "RGBA").save(os.path.join(OUT, "felt.webp"), lossless=True)

# the case opening: one film, played once
frames = sorted(glob.glob(os.path.join(SRC, "boards/open/*.png")))
with tempfile.TemporaryDirectory() as t:
    ims = [scale(Image.open(p).convert("RGBA"), 900) for p in frames]
    ims[0].save(os.path.join(OUT, "open.webp"), save_all=True, append_images=ims[1:],
                duration=36, loop=1, quality=70, method=4, minimize_size=False)
tot = sum(os.path.getsize(p) for p in glob.glob(OUT + "/*"))
for p in sorted(glob.glob(OUT + "/*"), key=os.path.getsize)[-12:]:
    print(os.path.getsize(p) // 1024, "KB", os.path.basename(p))
print("total", tot // 1024, "KB")
