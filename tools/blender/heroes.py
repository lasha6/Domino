"""The picture that stands for each game in the lobby: its own pieces, seen the
way they look from a chair at the table rather than from straight above it.

    blender -b --factory-startup -P tools/blender/heroes.py -- <out> <cards.png> [names]

The same models as everywhere else; only the camera is different, so nothing
is stretched here (SY = 1) and a real lens is used.
"""
import sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import common
common.SY = 1.
from common import *
from mathutils import Matrix, Euler
import pieces, boards
from domino import SKINS

ARGS = sys.argv[sys.argv.index("--") + 1:]
DECK = ARGS[1]
ONLY = ARGS[2:]
T = .9


def lens(at, frm, mm, px=(960, 720)):
    s = bpy.context.scene
    c = bpy.data.cameras.new("c")
    c.lens = mm
    c.clip_end = 500
    o = bpy.data.objects.new("c", c)
    o.location = frm
    o.rotation_euler = (Vector(at) - Vector(frm)).to_track_quat("-Z", "Y").to_euler()
    s.collection.objects.link(o)
    s.camera = o
    s.render.resolution_x, s.render.resolution_y = px


def cloth(z=0.):
    """Nothing but the shadow: the lobby's own cloth is behind it."""
    bpy.ops.mesh.primitive_plane_add(size=80, location=(0, 0, z))
    bpy.context.object.is_shadow_catcher = True


def group(objs, matrix):
    e = bpy.data.objects.new("g", None)
    bpy.context.scene.collection.objects.link(e)
    for o in objs:
        o.parent = e
    e.matrix_world = matrix
    return e


def place(x, y, z, rx=0, ry=0, rz=0):
    r = Euler([math.radians(a) for a in (rx, ry, rz)]).to_matrix().to_4x4()
    return Matrix.Translation((x, y, z)) @ r


def tile(skin, a, b, m):
    """A whole domino, pips and all, lying with its middle on the origin."""
    hi, mid, lo, ink = SKINS[skin]
    body = bone(srgb(hi), srgb(mid), srgb(lo), .22 if skin in ("marble", "obsidian") else .28, skin == "marble")
    metal = skin in ("copper", "obsidian")
    dot = material("ink", srgb(ink), .24, 1. if metal else 0., coat=.6)
    o = roundbox(2.56, 5.16, T, .36, .13, body, (0, 0, -T / 2))
    o.data.materials.append(dot)
    cb = bmesh.new()
    for n, cy in ((a, 1.29), (b, -1.29)):
        for px, py in pieces.CELLS.get(n, []):
            bmesh.ops.create_uvsphere(cb, u_segments=32, v_segments=16, radius=.27,
                                      matrix=Matrix.Translation((px * .70, cy + py * .70, T / 2 + .10)))
    cm = bpy.data.meshes.new("dots")
    cb.to_mesh(cm)
    cb.free()
    c = add(cm, "dots", dot)
    cut(o, [box(2.1, .10, .1, dot, (0, 0, T / 2 - .055)), c])
    for k in o.modifiers:
        # the line is inked as the dots are: bare, it vanished whenever the light ran along it
        if k.type == "BOOLEAN":
            k.material_mode = "TRANSFER"
    pin = lathe([(0, .15), (.10, .14), (.17, .09), (.19, 0)], brass(), 48, (0, 0, T / 2 - .04))
    kids = [o, pin] + [k.object for k in o.modifiers if k.type == "BOOLEAN"]
    return group(kids, m)


def stage(r, k=1.):
    a = light((-1.2 * r, .6 * r, 2.4 * r), 1.0 * r, 80 * r * r * k)
    light((2.2 * r, -.9 * r, 1.5 * r), 1.6 * r, 16 * r * r * k, (.85, .92, 1))
    light((.4 * r, 2.6 * r, 1.1 * r), .8 * r, 34 * r * r * k, (1, .86, .62))    # along the edges


def domino(skin):
    reset(160)
    cloth()
    h = 2.58                                  # half a tile stood on end
    tile(skin, 6, 6, place(-1.55, 1.2, h, 90, 0, 14))
    tile(skin, 5, 3, place(1.65, 1.35, h, 90, 0, -17))
    tile(skin, 6, 4, place(-2.85, -2.0, T / 2, 0, 0, 62))
    tile(skin, 4, 1, place(2.9, -1.75, T / 2, 0, 0, -58))
    stage(7)
    lens((0, -.1, 1.75), (0, -16.5, 9.2), 52)
    render(f"hero-domino-{skin}.png")


def card(col, row, m, thick=.02):
    """2 wide, 3 high, its face the cell of the deck the game itself uses."""
    r, ring = .13, []
    for cx, cy, a0 in ((1 - r, 1.5 - r, 0), (r - 1, 1.5 - r, 90), (r - 1, r - 1.5, 180), (1 - r, r - 1.5, 270)):
        for k in range(9):
            a = math.radians(a0 + k * 11.25)
            ring.append((cx + r * math.cos(a), cy + r * math.sin(a)))
    o = poly(ring, thick, None, name="card")
    me = o.data
    uv = me.uv_layers.new()
    for p in me.polygons:
        p.use_smooth = False
        back = p.normal.z < -.5
        cc, rr = (10, 2) if back else (col, row)
        for li in p.loop_indices:
            v = me.vertices[me.loops[li].vertex_index].co
            u, w = (v.x / 2 + .5), (v.y / 3 + .5)
            if back:
                u = 1 - u
            u, w = min(.985, max(.015, u)), min(.99, max(.01, w))
            uv.data[li].uv = ((cc + u) / 11, 1 - (rr + 1 - w) / 4)
    mt = bpy.data.materials.get("deck")
    if not mt:
        mt = material("deck", (1, 1, 1, 1), .38, coat=.25)
        t = mt.node_tree.nodes.new("ShaderNodeTexImage")
        t.image = bpy.data.images.load(DECK)
        # The deck is drawn with its corners cut away; on a solid card what is
        # behind them is card, not a black notch.
        import numpy as np
        px = np.empty(len(t.image.pixels), "f")
        t.image.pixels.foreach_get(px)
        px = px.reshape(-1, 4)
        px[:, :3] = px[:, :3] * px[:, 3:] + np.array((.93, .91, .86), "f") * (1 - px[:, 3:])
        px[:, 3] = 1
        t.image.pixels.foreach_set(px.ravel())
        mt.node_tree.links.new(t.outputs[0], mt.node_tree.nodes["Principled BSDF"].inputs["Base Color"])
    me.materials.append(mt)
    o.matrix_world = m
    return o


def fan(cards, spread, hub, tilt=66, z0=.0, lean=0, front=None):
    n = len(cards)
    base = place(0, 0, z0, tilt, 0, lean)
    for i, (c, r) in enumerate(cards):
        a = (i - (n - 1) / 2) * -spread
        m = Matrix.Translation((0, -hub, 0)) @ Matrix.Rotation(math.radians(a), 4, "Z") @ Matrix.Translation((0, hub, .035 * i))
        if i == front:                        # held up in front of the others
            m = Matrix.Translation((0, .34, .035 * n + .03))
        card(c, r, base @ m)


def bura():
    reset(160)
    cloth()
    for i in range(16):                       # the stock, not quite squared up
        card(10, 2, place(2.55 + .02 * math.sin(i * 5), 1.6 + .02 * math.cos(i * 3), .028 * i + .02, 0, 0, -24 + math.sin(i * 7) * 1.6))
    # face down on top, its own trump half under it
    card(10, 2, place(2.55, 1.6, .50, 0, 180, 24))
    fan([(4, 1), (7, 1), (8, 1)], 17, 3.0, 62, 1.75)
    stage(5)
    lens((.25, .2, 1.35), (0, -11.5, 6.0), 58)
    render("hero-bura.png")


def joker():
    reset(160)
    cloth()
    fan([(8, 3), (6, 2), (10, 0), (7, 1), (8, 0)], 16, 3.0, 62, 2.0, front=2)
    stage(5)
    lens((0, .1, 1.9), (0, -11.5, 6.0), 56)
    render("hero-joker.png")


def checker(c, m):
    before = set(bpy.data.objects)
    _, b = pieces.turned(c)
    pieces.grapes(pieces.H - .03, b, 1.12)
    new = [o for o in bpy.data.objects if o not in before]
    e = group(new, m @ Matrix.Scale(1.02, 4))
    return e


def nardi(skin):
    reset(200)
    boards.nardi()
    col = boards.HALF / 6
    top = boards.FH / 2
    R = boards.RIGHT
    for i, (c, n, up) in {0: ("w", 4, -1), 1: ("b", 2, -1), 3: ("w", 2, -1), 4: ("b", 3, -1)}.items():
        for k in range(n):
            checker(c, place(R + col * (i + .5), up * (top - .55 - k * 1.03), .02, 0, 0, k * 47 + i * 20))
    for i, (c, n) in {0: ("b", 3), 2: ("w", 2), 5: ("w", 4)}.items():
        for k in range(n):
            checker(c, place(R + col * (i + .5), top - .55 - k * 1.03, .02, 0, 0, k * 31 + i * 20))
    for i, (c, n) in {5: ("b", 3), 4: ("w", 2), 2: ("b", 2)}.items():
        for k in range(n):
            checker(c, place(boards.LEFT + col * (i + .5), -(top - .55 - k * 1.03), .02, 0, 0, k * 31))
    for face, x, y, rz in ((6, 2.6, -.25, 24), (5, 4.15, .45, -13)):
        d = pieces.build_die(skin)
        q = Vector(pieces.UP[face]).rotation_difference(Vector((0, 0, 1))).to_matrix().to_4x4()
        d.matrix_world = Matrix.Translation((x, y, .62)) @ Matrix.Rotation(math.radians(rz), 4, "Z") @ q @ Matrix.Scale(1.15, 4)
    cloth(-.38)
    stage(11, .8)
    lens((.15, -.3, 0), (2.6, -23.5, 17.5), 42)
    render(f"hero-nardi-{skin}.png")


want = lambda n: not ONLY or n in ONLY
for s in SKINS:
    if want("domino") or f"domino:{s}" in ONLY:
        domino(s)
    if want("nardi") or f"nardi:{s}" in ONLY:
        nardi(s)
if want("bura"):
    bura()
if want("joker"):
    joker()
