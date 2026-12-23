"""Domino tiles: a blank face in both directions, the spinner, the back, a pip."""
import sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import *

T = .9                                   # thickness; a tile is 5.2 x 2.6
LIP = T * LIFT
SKINS = {
    "bone":     ("#fffcf2", "#f8f0dc", "#eee2c6", "#101010"),
    "copper":   ("#fffcf4", "#f9f1e0", "#efe4ca", "#a35a1c"),
    "marble":   ("#fbfcfd", "#dfe4ea", "#a3afbd", "#22364c"),
    "obsidian": ("#2b2b32", "#222228", "#191a1e", "#f0c263"),
    "gold":     ("#f6dc98", "#ecca7a", "#dfb65f", "#3d2806"),
}
CAN = 3.                                  # lamp scale


def tile(skin, horiz, spinner):
    reset(128)
    hi, mid, lo, ink = SKINS[skin]
    w, h = (5.2, 2.6) if horiz else (2.6, 5.2)
    m = bone(srgb(hi), srgb(mid), srgb(lo), .22 if skin in ("marble", "obsidian") else .30, skin == "marble")
    o = roundbox(w - .04, h - .04, T, .36, .13, m)
    br = brass()
    # the groove across the middle, and the pin through it
    metal = skin in ("copper", "obsidian")
    seam = material("ink", srgb(ink), .24, 1. if metal else 0., coat=.6)
    o.data.materials.append(seam)
    g = box(.10, 2.1, .1, seam, (0, 0, T - .055)) if horiz else box(2.1, .10, .1, seam, (0, 0, T - .055))
    cuts = [g]
    if spinner:
        x, y = w - .52, h - .52
        for (a, b, c, d) in ((x, .10, 0, y / 2), (x, .10, 0, -y / 2), (.10, y, x / 2, 0), (.10, y, -x / 2, 0)):
            cuts.append(box(a + .10 * (a > b), b + .10 * (b > a), .1, None, (c, d, T - .055)))
        rail(x + .09, y + .09, .085, .05, br, (0, 0, T - .052))
    cut(o, cuts)
    for k in o.modifiers:
        if k.type == "BOOLEAN" and k.object == g:
            k.material_mode = "TRANSFER"
    lathe([(0, .15), (.10, .14), (.17, .09), (.19, 0)], br, 48, (0, 0, T - .04))
    lamps(CAN)
    camera(w, h + LIP, 520 if horiz else 260, (0, LIP / 2))
    render(f"tile-{skin}-{'s' if spinner else ''}{'h' if horiz else 'v'}.png")


def pip(skin):
    """A drilled well, painted and polished - only the well, so it can be laid anywhere."""
    reset(128)
    c = SKINS[skin][3]
    metal = skin in ("copper", "obsidian")
    m = material("ink", srgb(c), .26 if metal else .20, 1. if metal else 0., coat=.6)
    prof = [(.98 * math.sin(a), .62 * (1 - math.cos(a)) / (1 - math.cos(1.25)) - .62)
            for a in [i / 20 * 1.25 for i in range(21)]]
    prof = [(r / prof[-1][0] * .86, z) for r, z in prof]
    lathe(prof, m, 96)
    lip = bone(*[srgb(x) for x in SKINS[skin][:3]], veins=skin == "marble")
    lathe([(.86, 0), (.89, .035), (.93, .045), (.98, .0)], lip, 96)
    lamps(1.6)
    camera(2, 2, 96)
    render(f"pip-{skin}.png")


def back():
    reset(160)
    o = roundbox(2.56, 5.16, T, .36, .13, walnut(scale=.9, tone=("#331a0c", "#643a1e", "#8f5b33")))
    br = brass(.3)
    rail(2.02, 4.62, .05, .02, br, (0, 0, T - .004))
    borjgali(.72, .025, br, (0, 0, T - .004))
    for y in (1.62, -1.62):
        poly([(0, .24), (.15, 0), (0, -.24), (-.15, 0)], .025, br, (0, y, T - .004))
    lamps(CAN)
    camera(2.6, 5.2 + LIP, 260, (0, LIP / 2))
    render("tile-back.png")


ONLY = [] if __name__ != "__main__" else sys.argv[sys.argv.index("--") + 2:] or ["back", *SKINS]
if "back" in ONLY:
    back()
for s in [x for x in SKINS if x in ONLY]:
    pip(s)
    for hz in (True, False):
        for sp in (False, True):
            tile(s, hz, sp)
