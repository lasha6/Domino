"""Checkers (ivory and ebony, crowned and not, face up and edge on) and dice."""
import sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import *
from mathutils import Euler, Quaternion, Matrix
from domino import SKINS

H = .30                                    # a checker is 1 across, H thick
WOODS = {
    "w": ("#fff6e0", "#f0e2c2", "#dcc9a0"),
    "b": ("#34302f", "#1d1a1a", "#100e0e"),
}


def grapes(z, mat, k=1.):
    """The bunch struck into the face, standing a hair proud of it."""
    r = .040 * k
    rows = [(0, 3), (1, 2), (2, 1)]
    for row, n in rows:
        for i in range(n):
            sphere(r, ((i - (n - 1) / 2) * r * 2.02, .045 * k - row * r * 1.75, z), mat, squash=.7)
    leaf = [(0, .085), (.05, .125), (.12, .12), (.10, .175), (.03, .165), (0, .19),
            (-.03, .165), (-.10, .175), (-.12, .12), (-.05, .125)]
    poly([(x * k, y * k) for x, y in leaf], .02, mat, (0, 0, z - .005), .006)


def crown(z, mat):
    pts = [(-.21, -.12), (-.25, .10), (-.12, .01), (0, .19), (.12, .01), (.25, .10), (.21, -.12)]
    poly(pts, .035, mat, (0, .0, z - .008), .012)
    box(.42, .045, .035, mat, (0, -.17, z - .008), .01)
    for x, y in ((-.25, .12), (0, .215), (.25, .12)):
        sphere(.032, (x, y, z + .008), mat)


def turned(c):
    """The profile that comes off the lathe: foot, belly, bead, dish."""
    m = bone(*[srgb(x) for x in WOODS[c]], rough=.26)
    R = .485
    prof = [(0, 0), (R - .05, 0), (R - .015, .02), (R, .06), (R, H - .08), (R - .012, H - .035),
            (R - .04, H - .008), (R - .075, H), (R - .095, H - .004), (R - .11, H - .028),
            (R - .135, H - .034), (.30, H - .030), (.285, H - .018), (.27, H - .030), (0, H - .034)]
    # a curve through the points rather than facets
    o = lathe(prof, m, 160)
    b = brass()
    lathe([(R - .118, H - .036), (R - .114, H - .020), (R - .104, H - .012), (R - .094, H - .020), (R - .09, H - .036)], b, 160)
    return o, b


def checker(c, king):
    reset(160)
    _, b = turned(c)
    if king:
        crown(H - .03, b)
    else:
        grapes(H - .03, b, 1.12)
    lamps(.62)
    lip = H * LIFT
    camera(1, 1 + lip, 200, (0, lip / 2))
    render(f"chk-{c}{'k' if king else ''}.png")


def edge(c):
    """Seen from the side, the way borne-off checkers stand in the tray."""
    reset(96)
    o, b = turned(c)
    s = bpy.context.scene
    lamps(.7)
    cam = camera(1, .32, 160)
    cam.location = (0, -20, 20 * math.tan(math.radians(6)) + H / 2)
    cam.rotation_euler = (math.radians(84), 0, 0)
    light((0, -2.4, 1.2), 1.4, 30)
    render(f"off-{c}.png")


# ---------------------------------------------------------------- dice
S = 1.
UP = {1: (0, 0, 1), 6: (0, 0, -1), 2: (0, -1, 0), 5: (0, 1, 0), 3: (1, 0, 0), 4: (-1, 0, 0)}
CELLS = {1: [(0, 0)], 2: [(-1, 1), (1, -1)], 3: [(-1, 1), (0, 0), (1, -1)],
         4: [(-1, 1), (1, 1), (-1, -1), (1, -1)],
         5: [(-1, 1), (1, 1), (0, 0), (-1, -1), (1, -1)],
         6: [(-1, 1), (-1, 0), (-1, -1), (1, 1), (1, 0), (1, -1)]}
FRAMES = 18                                  # the last one is at rest
PX = 128
WIN = 1.62                                   # window: a cube turned cornerwise fits


def build_die(skin):
    hi, mid, lo, ink = SKINS[skin]
    body = bone(srgb(hi), srgb(mid), srgb(lo), .2, skin == "marble")
    metal = skin in ("copper", "obsidian")
    dot = material("ink", srgb(ink), .25, 1. if metal else 0., coat=.6)
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=S)
    bmesh.ops.bevel(bm, geom=bm.edges[:], offset=.115, segments=8, profile=.5, affect="EDGES")
    me = bpy.data.meshes.new("die")
    bm.to_mesh(me)
    bm.free()
    die = add(me, "die", body)
    me.materials.append(dot)
    # every pip is a real drilled well: one joined set of balls taken out of the cube
    cb = bmesh.new()
    for f, n in UP.items():
        n = Vector(n)
        a = Vector((1, 0, 0)) if abs(n.x) < .5 else Vector((0, 1, 0))
        u = n.cross(a).normalized()
        v = n.cross(u)
        r = .15 if f == 1 else .118
        for cx, cy in CELLS[f]:
            at = n * (S / 2 + r * .52) + u * cx * .235 + v * cy * .235
            bmesh.ops.create_uvsphere(cb, u_segments=32, v_segments=16, radius=r, matrix=Matrix.Translation(at))
    cm = bpy.data.meshes.new("dots")
    cb.to_mesh(cm)
    cb.free()
    c = add(cm, "dots", dot)
    c.hide_render = True
    m = die.modifiers.new("b", "BOOLEAN")
    m.operation, m.solver, m.object = "DIFFERENCE", "EXACT", c
    try:
        m.material_mode = "TRANSFER"
    except Exception:
        pass
    die.modifiers.new("wn", "WEIGHTED_NORMAL")
    bpy.context.view_layer.update()
    dg = bpy.context.evaluated_depsgraph_get()
    done = bpy.data.meshes.new_from_object(die.evaluated_get(dg))
    die.modifiers.clear()
    die.data = done
    bpy.data.objects.remove(c)
    return die


def dice(skin):
    reset(48)
    die = build_die(skin)
    pivot = bpy.data.objects.new("p", None)      # the y stretch lives above the spin
    bpy.context.scene.collection.objects.link(pivot)
    pivot.scale = (1, SY, 1)
    die.parent = pivot
    die.rotation_mode = "QUATERNION"
    lamps(1.35, 1.3)
    camera(WIN, WIN, PX)
    for f, n in UP.items():
        rest = Vector(n).rotation_difference(Vector((0, 0, 1)))
        rest = Quaternion((0, 0, 1), math.radians((f * 37) % 50 - 25)) @ rest
        axis = Vector((.25, 1, .18)).normalized()
        for i in range(FRAMES):
            left = 1 - i / (FRAMES - 1)
            spin = Quaternion(axis, -math.tau * 2.0 * left ** 1.35)
            die.rotation_quaternion = spin @ rest
            render(f"dice/{skin}-{f}-{i:02d}.png")


if __name__ == "__main__":
    what = sys.argv[sys.argv.index("--") + 2:]
    if "checkers" in what:
        for c in WOODS:
            checker(c, False)
            checker(c, True)
            edge(c)
    for k in SKINS:
        if k in what:
            dice(k)
