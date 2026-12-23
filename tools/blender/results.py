"""What a match ends with: the cup, the medal for a single round, the tile that
broke, and two tiles holding each other up when nobody won.

    blender -b --factory-startup -P tools/blender/results.py -- <out> [names]

The broken tile is two pictures taken by one camera, so laid over each other
they are a whole tile: the page lets it land, and only then lets it part.
"""
import sys, os, types
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import common
common.SY = 1.
_argv, sys.argv = sys.argv, sys.argv[:sys.argv.index("--") + 2] + ["cards.png", "none"]
import heroes                                  # its models; "none" renders nothing
from heroes import *
sys.argv = _argv
ONLY = sys.argv[sys.argv.index("--") + 2:]


def gold(name="gold", rough=.17):
    return material(name, srgb("#f3bd4c"), rough, 1., bump=.05, bscale=30)


def tube(points, r, mat):
    c = bpy.data.curves.new("t", "CURVE")
    c.dimensions = "3D"
    c.bevel_depth = r
    c.bevel_resolution = 10
    c.resolution_u = 24
    s = c.splines.new("BEZIER")
    s.bezier_points.add(len(points) - 1)
    for p, q in zip(s.bezier_points, points):
        p.co = q
        p.handle_left_type = p.handle_right_type = "AUTO"
    o = bpy.data.objects.new("t", c)
    c.materials.append(mat)
    c.use_fill_caps = True
    bpy.context.scene.collection.objects.link(o)
    return o


def standing(objs, m):
    group(objs, m)


def lit(r):
    light((-1.1 * r, -1.6 * r, 2.0 * r), .9 * r, 62 * r * r)
    light((1.7 * r, -1.2 * r, .8 * r), 1.3 * r, 20 * r * r, (.80, .90, 1))
    light((.9 * r, 1.7 * r, 1.7 * r), .8 * r, 60 * r * r, (1, .82, .55))
    light((-1.8 * r, .4 * r, .3 * r), .7 * r, 22 * r * r, (1, .75, .45))


def cup():
    reset(256)
    g = gold()
    # foot, stem with its knot, bowl outside, lip, bowl inside
    prof = [(0, 0), (1.02, 0), (1.06, .05), (1.02, .13), (.82, .19), (.52, .30), (.30, .50), (.20, .74), (.18, .92),
            (.31, .99), (.36, 1.08), (.31, 1.17), (.20, 1.24), (.30, 1.34), (.70, 1.52), (1.05, 1.82), (1.27, 2.22),
            (1.38, 2.70), (1.43, 3.20), (1.47, 3.42), (1.55, 3.48), (1.55, 3.55), (1.47, 3.58), (1.40, 3.52),
            (1.35, 3.20), (1.28, 2.70), (1.15, 2.25), (.90, 1.85), (.50, 1.62), (0, 1.55)]
    b = lathe(prof, g, 160)
    ss = b.modifiers.new("s", "SUBSURF")
    ss.levels = ss.render_levels = 2
    for z, r in ((3.16, 1.45), (1.75, 1.0)):
        lathe([(r - .03, z - .05), (r + .035, z - .03), (r + .05, z), (r + .035, z + .03), (r - .03, z + .05)], g, 160)
    for s in (-1, 1):
        tube([(s * 1.36, 0, 3.05), (s * 1.82, 0, 3.26), (s * 2.12, 0, 2.86), (s * 1.92, 0, 2.28), (s * 1.42, 0, 1.94), (s * 1.02, 0, 1.86)], .085, g)
        sphere(.15, (s * 2.10, 0, 2.95), g)
    # the sun on its breast
    rim = material("deep", srgb("#8a5414"), .34, 1.)
    kids = [lathe([(0, 0), (.62, 0), (.62, .10), (0, .10)], rim, 96),
            lathe([(.58, .0), (.60, .14), (.64, .17), (.69, .14), (.71, 0)], g, 96)]
    kids += borjgali(.50, .07, g, (0, 0, .10), bevel=.015)
    group(kids, place(0, -1.38, 2.52, 80))
    # plinth
    w = walnut(scale=.8, tone=("#241007", "#4a2612", "#74451f"))
    lathe([(0, -.95), (1.42, -.95), (1.46, -.90), (1.46, -.78), (1.30, -.70), (1.24, -.16), (1.30, -.06), (1.26, 0), (0, 0)], w, 160)
    lathe([(1.20, -.80), (1.475, -.80), (1.49, -.77), (1.475, -.74), (1.20, -.74)], g, 160)
    plate = [roundbox(1.1, .34, .06, .07, .015, g)]
    group(plate, place(0, -1.27, -.42, 86))
    lit(4)
    lens((0, 0, 1.30), (0, -15.5, 4.2), 88, (800, 900))
    render("res-win.png")


def medal():
    reset(256)
    g, deep = gold(), material("deep", srgb("#9a6420"), .36, 1.)
    kids = [lathe([(0, 0), (1.52, 0), (1.52, .20), (0, .20)], deep, 160),
            lathe([(1.40, .0), (1.42, .27), (1.50, .32), (1.68, .32), (1.76, .26), (1.78, .14), (1.76, .02), (1.70, -.04), (1.40, -.04)], g, 160)]
    kids += borjgali(.98, .12, g, (0, 0, .20), bevel=.02)
    for k in range(28):
        a = k * math.tau / 28
        kids.append(sphere(.055, (1.24 * math.cos(a), 1.24 * math.sin(a), .21), g))
    group(kids, place(0, 0, 0, 78, 0, -16))
    lit(4)
    lens((0, 0, 0), (0, -15.5, 1.6), 120, (800, 800))
    render("res-hand.png")


# where it gives way, left to right: under the pin, clear of both the six and the one
CRACK = [(-1.6, -.30), (-1.18, -.36), (-1.02, -.29), (-.86, -.47), (-.52, -.41), (-.40, -.55), (-.21, -.50), (-.10, -.71),
         (.17, -.62), (.26, -.70), (.60, -.58), (.72, -.79), (.91, -.76), (1.05, -.92), (1.6, -.88)]


def broken(half):
    reset(256)
    e = tile("bone", 6, 1, place(0, 0, 0, 84, 0, 0))
    o = next(k for k in e.children if any(m.type == "BOOLEAN" for m in k.modifiers))
    raw = material("raw", srgb("#d9c49a"), .85, bump=.9, bscale=14)
    o.data.materials.append(raw)
    far = 4. if half == "t" else -4.
    k = poly(CRACK + [(1.6, far), (-1.6, far)], 3., raw, (0, 0, -1.5))
    k.parent = e
    k.hide_render = True
    m = o.modifiers.new("half", "BOOLEAN")
    m.operation, m.solver, m.object, m.material_mode = "INTERSECT", "EXACT", k, "TRANSFER"
    o.modifiers.new("wn2", "WEIGHTED_NORMAL")
    for c in e.children:                       # the pin stays with the upper half
        if half == "b" and c.name.startswith("lathe"):
            c.hide_render = True
    lit(4.4)
    lens((0, 0, 0), (0, -17, 1.2), 92, (560, 900))
    render(f"res-lose-{half}.png")


def level():
    reset(256)
    a = 15
    x = 1.28 * math.cos(math.radians(a)) + 2.58 * math.sin(math.radians(a))
    tile("bone", 5, 5, place(-x - .02, 0, 0, 86) @ Matrix.Rotation(math.radians(-a), 4, "Z"))
    tile("obsidian", 5, 5, place(x + .02, 0, 0, 86) @ Matrix.Rotation(math.radians(a), 4, "Z"))
    lit(5)
    lens((0, 0, 0), (0, -17, 1.6), 80, (900, 800))
    render("res-draw.png")


for n, f in dict(win=cup, hand=medal, lose=lambda: (broken("t"), broken("b")), draw=level).items():
    if not ONLY or n in ONLY:
        f()
