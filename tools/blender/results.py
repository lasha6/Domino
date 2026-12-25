"""What a match ends with: the cup, the medal for a single round, and for a loss
the game's OWN thing in two - a tile in domino, a die in nardi, a checker in
damka, a card in the card games. A draw is two of them leaning together.

    blender -b --factory-startup -P tools/blender/results.py -- <out> <cards.png> [names]

A broken thing is three pictures taken by one camera - whole, and its two
halves - so one can stand in for the others: the page lets it land, and only then lets it part.
"""
import sys, os, types
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import common
common.SY = 1.
_argv, sys.argv = sys.argv, sys.argv[:sys.argv.index("--") + 2] + [sys.argv[sys.argv.index("--") + 2], "none"]
import heroes                                  # its models; "none" renders nothing
from heroes import *
sys.argv = _argv
ONLY = sys.argv[sys.argv.index("--") + 3:]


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
    if half != "w":
        m = o.modifiers.new("half", "BOOLEAN")
        m.operation, m.solver, m.object, m.material_mode = "INTERSECT", "EXACT", k, "TRANSFER"
        o.modifiers.new("wn2", "WEIGHTED_NORMAL")
    for c in e.children:                       # the pin stays with the upper half
        if half == "b" and c.name.startswith("lathe"):
            c.hide_render = True
    lit(4.4)
    lens((0, 0, 0), (0, -17, 1.2), 92, (560, 900))
    render(f"res-lose-domino-{half}.png")


def level():
    reset(256)
    a = 15
    x = 1.28 * math.cos(math.radians(a)) + 2.58 * math.sin(math.radians(a))
    tile("bone", 5, 5, place(-x - .02, 0, 0, 86) @ Matrix.Rotation(math.radians(-a), 4, "Z"))
    tile("obsidian", 5, 5, place(x + .02, 0, 0, 86) @ Matrix.Rotation(math.radians(a), 4, "Z"))
    lit(5)
    lens((0, 0, 0), (0, -17, 1.6), 80, (900, 800))
    render("res-draw-domino.png")


def split(objs, half, k, raw):
    """Keep one side of a crack that runs across the picture, whatever the thing is."""
    if half == "w":
        return
    bpy.context.view_layer.update()
    line = [(x * k, (y + .60) * k) for x, y in CRACK]
    line[0], line[-1] = (-9, line[0][1]), (9, line[-1][1])
    far = 9. if half == "t" else -9.
    c = poly(line + [(9, far), (-9, far)], 12., raw, name="knife")
    c.matrix_world = place(0, 6, 0, 90)
    c.hide_render = True
    for o in objs:
        m = o.modifiers.new("half", "BOOLEAN")
        m.operation, m.solver, m.object, m.material_mode = "INTERSECT", "EXACT", c, "TRANSFER"


def disc(c, m):
    """A checker, and the meshes it is made of."""
    before = set(bpy.data.objects)
    _, b = pieces.turned(c)
    pieces.grapes(pieces.H - .03, b, 1.12)
    new = [o for o in bpy.data.objects if o not in before]
    group(new, m @ Matrix.Scale(3.6, 4) @ Matrix.Translation((0, 0, -pieces.H / 2)))
    return new


def broken_checker(half):
    reset(256)
    new = disc("w", place(0, 0, 0, 80, 0, -12))
    split(new, half, 1.35, material("raw", srgb("#d2b98a"), .85, bump=.9, bscale=9))
    lit(4)
    lens((0, 0, 0), (0, -17, 1.4), 120, (800, 800))
    render(f"res-lose-damka-{half}.png")


def broken_die(half):
    reset(256)
    d = pieces.build_die("bone")
    q = Vector(pieces.UP[1]).rotation_difference(Vector((0, -1, 0))).to_matrix().to_4x4()
    d.matrix_world = place(0, 0, 0, 24, 0, 0) @ place(0, 0, 0, 0, 0, 30) @ q @ Matrix.Scale(2.7, 4)
    split([d], half, 1.45, material("raw", srgb("#dcc79c"), .85, bump=.9, bscale=6))
    lit(4.4)
    lens((0, 0, 0), (0, -17, 1.0), 118, (800, 800))
    render(f"res-lose-nardi-{half}.png")


def torn_card(name, col, row, half):
    """Paper does not snap: it tears, and one side keeps a white lip of the other."""
    reset(256)
    m = place(0, 0, 0, 88)
    raw = material("raw", srgb("#fffdf6"), .9)
    o = card(col, row, m, .03)
    split([o], half, 1.0, raw)
    if half == "t":
        lip = card(col, row, m @ Matrix.Translation((0, 0, -.02)), .015)
        lip.data.materials.clear()
        lip.data.materials.append(raw)
        bpy.context.view_layer.update()
        line = [(x, y + .60 - .085 - .035 * math.sin(i * 2.7)) for i, (x, y) in enumerate(CRACK)]
        k = poly(line + [(1.6, 9), (-1.6, 9)], 12., raw, name="knife")
        k.matrix_world = place(0, 6, 0, 90)
        k.hide_render = True
        b = lip.modifiers.new("half", "BOOLEAN")
        b.operation, b.solver, b.object = "INTERSECT", "EXACT", k
    lit(4)
    lens((0, 0, 0), (0, -17, .6), 130, (640, 900))
    render(f"res-lose-{name}-{half}.png")


def level_damka():
    reset(256)
    disc("w", place(-1.72, 0, 0, 80, 0, -14))
    disc("b", place(1.72, 0, 0, 80, 0, 14))
    lit(4.6)
    lens((0, 0, 0), (0, -17, 1.6), 84, (900, 600))
    render("res-draw-damka.png")


def level_bura():
    reset(256)
    a = 13
    for s, r in ((-1, 0), (1, 1)):
        card(8, r, place(s * 1.34, .05 * s, 0, 86) @ Matrix.Rotation(math.radians(a * s), 4, "Z"), .03)
    lit(4)
    lens((0, 0, 0), (0, -17, 1.2), 110, (900, 800))
    render("res-draw-bura.png")


both = lambda f, *a: [f(*a, h) for h in ("w", "t", "b")]      # whole, top, bottom
JOBS = {
    "win": cup, "hand": medal,
    "domino": lambda: (both(broken), level()),
    "damka": lambda: (both(broken_checker), level_damka()),
    "nardi": lambda: both(broken_die),
    "bura": lambda: (both(torn_card, "bura", 8, 1), level_bura()),
    "joker": lambda: both(torn_card, "joker", 10, 0),
}
for n, f in JOBS.items():
    if not ONLY or n in ONLY:
        f()
