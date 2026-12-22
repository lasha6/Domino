"""The nardi case (with its opening), the draughts board and the card table rim.

The proportions are the ones fit() uses in nardi.html, in units where the
playing field is 10 high: change one and change the other.
"""
import sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import *

FH = 10.
INNER = 12.9115
TRAY, BAR, DV = .961, 1.1625, .465
FW = INNER + BAR + 2 * (TRAY + DV)               # a tray at each end: shut, the
                                                 # two leaves cover one another
SIDE, PAD = 1.10, .66
W, HH = FW + 2 * SIDE, FH + 2 * PAD
UPV, DNV = .16, .09                               # art overhang; board.css knows these
WALL = .62                                       # the rail stands this proud
L0 = -FW / 2                                     # left edge of the field
HALF = INNER / 2
SEAM = 0.                       # the hinge line
LEFT, RIGHT = -BAR / 2 - HALF, BAR / 2


def mats():
    return dict(
        rail_x=walnut("rx", "X", .55, 1.),
        rail_y=walnut("ry", "Y", .55, 2.),
        field=walnut("field", "Y", .42, 3., ("#3d2413", "#6b4225", "#8c5a34"), rough=.42, coat=.3),
        dark=walnut("dk", "Y", .7, 4., ("#160b05", "#2c180c", "#432613")),
        lid=walnut("lid", "Y", .33, 5., ("#2b160a", "#5b341b", "#88552f"), rough=.28, coat=.7),
        ivory=bone(srgb("#fff3d9"), srgb("#f0dfba"), srgb("#dcc698"), .34),
        ebony=material("eb", srgb("#19171a"), .3, coat=.5, bump=.12),
        brass=brass(),
    )


def tri(x, base, tip, w, mat, z, d, name):
    return poly([(x - w / 2, base), (x + w / 2, base), (x, tip)], d, mat, (0, 0, z), name=name)


def half(x0, M, ornament, objs):
    """One leaf: its floor, its twelve points, and the thing cut into its middle."""
    cx = x0 + HALF / 2
    objs.append(box(HALF, FH, .1, M["field"], (cx, 0, -.1)))
    col = HALF / 6
    for i in range(6):
        x = x0 + col * (i + .5)
        for up in (1, -1):
            base = up * FH / 2 * .985
            tip = up * FH / 2 * .12
            # going round the board the colours alternate, so top and bottom oppose
            pale = (i % 2 == 0) if up > 0 else (i % 2 == 1)
            objs.append(tri(x, base, tip, col * .94, M["brass"], -.02, .03, "edge"))
            objs.append(tri(x, base - up * .055, tip + up * .16, col * .94 - .13,
                            M["ivory"] if pale else M["ebony"], -.02, .036, "point"))
    return ornament(cx, objs, M)


def curve(pts, r, mat, z, close=False):
    c = bpy.data.curves.new("c", "CURVE")
    c.dimensions = "3D"
    c.bevel_depth = r
    c.bevel_resolution = 3
    s = c.splines.new("BEZIER")
    s.bezier_points.add(len(pts) - 1)
    for b, (x, y) in zip(s.bezier_points, pts):
        b.co = (x, y * SY, z)
        b.handle_left_type = b.handle_right_type = "AUTO"
    s.use_cyclic_u = close
    c.materials.append(mat)
    o = bpy.data.objects.new("c", c)
    bpy.context.scene.collection.objects.link(o)
    return o


def straight(pts, r, mat, z, close=False):
    c = bpy.data.curves.new("c", "CURVE")
    c.dimensions = "3D"
    c.bevel_depth = r
    c.bevel_resolution = 2
    s = c.splines.new("POLY")
    s.points.add(len(pts) - 1)
    for b, (x, y) in zip(s.points, pts):
        b.co = (x, y * SY, z, 1)
    s.use_cyclic_u = close
    c.materials.append(mat)
    o = bpy.data.objects.new("c", c)
    bpy.context.scene.collection.objects.link(o)
    return o


def vine(cx, objs, M):
    k = .0105 * HALF / 6 * 1.2
    at = lambda x, y: (cx + (x - 95) * k, -(y - 50) * k)
    out = svg_path("M50 97V78C43 85 29 86 19 79C9 72 8 62 15 57C4 55 0 44 7 36C14 27 26 26 32 33C25 20 31 8 41 5"
                   "C47 3 50 9 50 16C50 9 53 3 59 5C69 8 75 20 68 33C74 26 86 27 93 36C100 44 96 55 85 57"
                   "C92 62 91 72 81 79C71 86 57 85 50 78")
    objs.append(straight([at(*p) for p in out], .018, M["brass"], .0))
    for f, a in ((62, (22, 48)), (48, (28, 26)), (62, (78, 48)), (48, (72, 26)), (76, (50, 26))):
        objs.append(straight([at(50, f), at(*a)], .010, M["brass"], .0))
    for x, y in ((24, 30), (40, 30), (56, 30), (32, 43), (48, 43), (24, 56), (40, 56), (56, 56), (32, 69), (48, 69), (40, 82)):
        objs.append(sphere(6.6 * k, (*at(112 + x * .86, 4 + y * .86), 0), M["brass"], squash=.5))
    objs.append(curve([at(92, 44), at(110, 33), at(126, 18), at(146, 14), at(147, 26)], .014, M["brass"], .0))


def georgia(cx, objs, M):
    raw = "0 8 7.4 12 23.7 22 38.5 40 49.5 58 47.4 72 45.9 83.2 62.2 86 77 96 91.9 100 102.2 94 118.5 96 133.3 90 148.1 96 165.9 92 189.6 100 199.1 96 189.6 80 177.8 64 165.9 48 148.1 40 133.3 36 118.5 40 103.7 34 88.9 24 74.1 16 59.3 12 29.6 8"
    n = [float(x) for x in raw.split()]
    k = .0126 * HALF / 6 * 1.15
    at = lambda x, y: (cx + (x - 100) * k, -(y - 54) * k)
    objs.append(straight([at(n[i], n[i + 1]) for i in range(0, len(n), 2)], .017, M["brass"], .0, True))
    inner = ["38 39 46 25 59.3 12", "48.6 61 60 54 72 46 83 39 92 27", "83 39 93 47 104 49 104.5 34.5",
             "48.6 61 58 66 69 71", "46.6 79 57 75 69 71", "69 71 73 82 77 96", "69 71 80 70 90 73",
             "104 49 100 58 95 66 90 73", "90 73 100 84 102.2 94", "104 49 117 47 129 53",
             "90 73 106 75 121 73", "129 53 140 58 147 71 148.1 96", "121 73 134 79 145 90"]
    for t in inner:
        n = [float(x) for x in t.split()]
        objs.append(straight([at(n[i], n[i + 1]) for i in range(0, len(n), 2)], .009, M["brass"], .0))


def inlay_rail(M, objs):
    """A brass line and a row of lozenges let into the top of the rail."""
    z = WALL - .012
    for y in (1, -1):
        yy = y * (FH / 2 + PAD / 2)
        for j in range(2):
            a, b = ((L0 - SIDE * .45, SEAM - .5), (SEAM + .5, -L0 + SIDE * .45))[j]
            objs.append(box(b - a, .035, .02, M["brass"], ((a + b) / 2, yy + .15, z)))
            objs.append(box(b - a, .035, .02, M["brass"], ((a + b) / 2, yy - .15, z)))
            n = 14
            for i in range(n):
                x = a + (b - a) * (i + .5) / n
                objs.append(poly([(x - .11, yy), (x, yy + .075), (x + .11, yy), (x, yy - .075)], .02,
                                 M["ivory"] if i % 2 else M["brass"], (0, 0, z)))
    for x in (1, -1):
        xx = x * (FW / 2 + SIDE * .48)
        for dx in (.24, -.24):
            objs.append(box(.035, FH + PAD * .6, .034, M["brass"], (xx + dx, 0, z)))
        n = 11
        for i in range(n):
            y = (FH + PAD * .4) * ((i + .5) / n - .5)
            if i == n // 2:
                objs.extend(borjgali(.23, .034, M["brass"], (xx, y, z)))
            else:
                objs.append(poly([(xx, y + .20), (xx + .11, y), (xx, y - .20), (xx - .11, y)], .034,
                                 M["ivory"] if i % 2 else M["brass"], (0, 0, z)))


def lid_side(cx, M, objs, z):
    """The outside of a leaf, seen only while the case is shut."""
    w, h = HALF + SIDE + BAR / 2, HH
    d = -.05
    o = []
    for t, i in ((.05, .45), (.03, .62)):
        ww, hh = w - 2 * i, h - 2 * i
        for a, b, x, y in ((ww, t, 0, hh / 2), (ww, t, 0, -hh / 2), (t, hh, ww / 2, 0), (t, hh, -ww / 2, 0)):
            o.append(box(a, b, .06, M["brass"], (cx + x, y, z - .03)))
    o += borjgali(1.75, .05, M["brass"], (cx, .9, z - .02))
    o.append(lathe([(1.98, 0), (1.98, .03), (2.05, .03), (2.05, 0)], M["brass"], 96, (cx, .9, z)))
    f = bpy.data.curves.new("t", "FONT")
    f.body = "საქართველო"
    f.font = bpy.data.fonts.load("C:/Windows/Fonts/sylfaen.ttf")
    f.size = .95
    f.space_character = 1.12
    f.align_x = f.align_y = "CENTER"
    f.extrude = .03
    f.materials.append(M["brass"])
    t = bpy.data.objects.new("t", f)
    bpy.context.scene.collection.objects.link(t)
    t.location = (cx, -2.55 * SY, z)
    t.scale.y = SY
    o.append(t)
    objs.extend(o)


def nardi(lid=False):
    """Returns (left objects, right objects); the case is hinged at SEAM."""
    M = mats()
    A, B = [], []
    half(LEFT, M, vine, A)
    half(RIGHT, M, georgia, B)
    b = .09
    lw = SEAM - (L0 - SIDE)
    rw = -(L0 - SIDE) - SEAM
    base = -.35
    dep = WALL - base
    # rails: top and bottom of each leaf, the outer sides, and the two seam walls
    for y in (1, -1):
        yy = y * (FH / 2 + PAD / 2)
        A.append(box(lw - .02, PAD, dep, M["rail_x"], (SEAM - lw / 2 - .01, yy, base), b))
        B.append(box(rw - .02, PAD, dep, M["rail_x"], (SEAM + rw / 2 + .01, yy, base), b))
    A.append(box(SIDE, HH + .02, dep + .012, M["rail_y"], (L0 - SIDE / 2, 0, base), b))
    B.append(box(SIDE, HH + .02, dep + .012, M["rail_y"], (-L0 + SIDE / 2, 0, base), b))
    A.append(box(BAR / 2 - .012, HH - .06, dep, M["rail_y"], (SEAM - BAR / 4, 0, base), b))
    B.append(box(BAR / 2 - .012, HH - .06, dep, M["rail_y"], (SEAM + BAR / 4, 0, base), b))
    # floors under everything (their undersides are the outside of the case)
    A.append(box(lw - .05, HH - .05, .22, M["lid"], (SEAM - lw / 2 - .012, 0, base - .02), .04))
    B.append(box(rw - .05, HH - .05, .22, M["lid"], (SEAM + rw / 2 + .012, 0, base - .02), .04))
    # hinges
    for y in (.36, -.36):
        for sgn, side in ((-1, A), (1, B)):
            side.append(box(BAR * .30, .52, .035, M["brass"], (SEAM + sgn * BAR * .155, y * HH, WALL - .008), .012))
            for dy in (-.15, .15):
                side.append(sphere(.045, (SEAM + sgn * .24, y * HH + dy, WALL + .025), M["brass"], squash=.5))
        cyl = box(.13, .54, .1, M["brass"], (SEAM, y * HH, WALL - .01), .045)
        B.append(cyl)
    # the wall, and the tray behind it
    for sgn, side in ((-1, A), (1, B)):
        edge = sgn * FW / 2
        side.append(box(DV, FH + .04, WALL + .1, M["rail_y"], (edge - sgn * (TRAY + DV / 2), 0, -.1), .05))
        side.append(box(TRAY + .02, FH, .1, M["dark"], (edge - sgn * TRAY / 2, 0, -.30)))
        side.append(box(TRAY + .02, DV, WALL + .1, M["rail_x"], (edge - sgn * TRAY / 2, 0, -.1), .05))
    inl = []
    inlay_rail(M, inl)
    for o in inl:
        x = min((o.matrix_basis @ Vector(c)).x for c in o.bound_box)
        (A if x < SEAM else B).append(o)
    if lid:
        lo = []
        lid_side(SEAM - lw / 2, M, lo, 0)
        # laid on the underside: mirrored in z, so it reads right once turned over
        e = bpy.data.objects.new("under", None)
        bpy.context.scene.collection.objects.link(e)
        for o in lo:
            o.parent = e
        cx = SEAM - lw / 2
        e.matrix_world = Matrix.Translation((cx, 0, base - .02)) @ Matrix.Rotation(math.pi, 4, "Y") @ Matrix.Translation((-cx, 0, 0))
        A.append(e)
    return [o for o in A if o], [o for o in B if o]


from mathutils import Matrix


def nardi_still():
    reset(200)
    nardi()
    lamps(11.5, 1.2, False)
    # what stands above the field leans up the screen, what is below hangs under
    camera(W, HH + UPV + DNV, 2200, (0, (UPV - DNV) / 2))
    render("nardi.png")


def nardi_open(first, last, total=40):
    """The case being opened, on an empty stage: it starts shut, over the right."""
    reset(40)
    A, _ = nardi(True)
    hinge = bpy.data.objects.new("h", None)
    bpy.context.scene.collection.objects.link(hinge)
    hinge.location = (SEAM, 0, WALL + .02)
    bpy.context.view_layer.update()
    for o in A:
        if o.parent is None:
            o.parent = hinge
            o.matrix_parent_inverse = Matrix.Translation((-SEAM, 0, -WALL - .02))
    whole = bpy.data.objects.new("w", None)
    lamps(11.5, 1.2, False)
    cam = camera(W * 1.12, HH * 1.42, 1000)
    rest = cam.location.x
    s = bpy.context.scene
    s.render.use_motion_blur = False
    for i in range(first, last):
        t = i / (total - 1)
        # it is lifted slowly, falls the last of the way, and knocks once
        hold = .10
        u = max(0, (t - hold) / (.86 - hold))
        if u < 1:
            a = 180 * (1 - (u * u * (3 - 2 * u)) ** 1.05)
        else:
            v = (t - .86) / .14
            a = 3.2 * math.sin(math.pi * v) * (1 - v)
        hinge.rotation_euler = (0, math.radians(a), 0)
        # shut, the case sits in the middle of the table; opening, it slides over
        k = min(1, max(0, (t - .06) / .72))
        k = k * k * (3 - 2 * k)
        cam.location.x = rest + (1 - k) * W / 4
        render(f"open/{i:02d}.png")


def damka():
    reset(200)
    q = 1.
    side = .62
    M = mats()
    pale = wood("maple", srgb("#cfa873"), srgb("#e6c796"), srgb("#f4dfb8"), .5, "Y", .32, .5, 6., vary=True)
    dark = walnut("sq", "Y", .6, 7., ("#2c170b", "#4f2d18", "#6f4527"), rough=.32, vary=True)
    import random
    random.seed(4)
    for r in range(8):
        for c in range(8):
            o = box(q - .012, q - .012, .2, pale if (r + c) % 2 == 0 else dark, (c - 3.5, r - 3.5, -.2), .008, 2)
            # every square is its own piece of veneer
            o.location.z += random.uniform(-.0015, .0015)
    n = 8.0
    for sx in (1, -1):
        box(side, n + 2 * side, .55, M["rail_y"], (sx * (n / 2 + side / 2), 0, -.35), .06)
        box(n + .02, side, .548, M["rail_x"], (0, sx * (n / 2 + side / 2), -.35), .06)
    rail(n + .09, n + .09, .05, .03, M["brass"], (0, 0, .0))
    z = .19
    rail(n + side * 1.55, n + side * 1.55, .028, .018, M["brass"], (0, 0, z))
    rail(n + side * .78, n + side * .78, .028, .018, M["brass"], (0, 0, z))
    off = n / 2 + side * .58
    for k in range(17):
        t = (k - 8) * .485
        for (x, y, turn) in ((t, off, 0), (t, -off, 0), (off, t, 1), (-off, t, 1)):
            a, b = (.12, .062) if not turn else (.062, .12)
            poly([(x - a, y), (x, y + b), (x + a, y), (x, y - b)], .018, M["ivory"] if k % 2 else M["brass"], (0, 0, z))
    for x in (off, -off):
        for y in (off, -off):
            borjgali(.19, .02, M["brass"], (x, y, z))
    lamps(7, 1.2, False)
    w = n + 2 * side
    camera(w, w + .05 + .09, 1500, (0, -.02))
    render("damka.png")


def sweep(w, h, r, prof, mx, my, seg=14):
    """Run a (inset, height) profile round a rounded rectangle; the grain
    follows each side and changes at the mitre."""
    bm = bmesh.new()
    rings = []
    for inset, z in prof:
        ring = []
        rr = max(.02, r - inset)
        for qx, qy, a0 in ((1, 1, 0), (-1, 1, 90), (-1, -1, 180), (1, -1, 270)):
            for i in range(seg + 1):
                a = math.radians(a0 + 90 * i / seg)
                ring.append(bm.verts.new((qx * (w / 2 - r) + rr * math.cos(a),
                                          (qy * (h / 2 - r) + rr * math.sin(a)) * SY, z)))
        rings.append(ring)
    n = len(rings[0])
    for A, B in zip(rings, rings[1:]):
        for i in range(n):
            f = bm.faces.new((A[i], A[(i + 1) % n], B[(i + 1) % n], B[i]))
            c = f.calc_center_median()
            f.material_index = 1 if abs(c.x) - w / 2 > abs(c.y) / SY - h / 2 else 0
            f.smooth = True
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new("rim")
    bm.to_mesh(me)
    bm.free()
    o = add(me, "rim", mx)
    me.materials.append(my)
    return o


def rims():
    """The rim of the card table, one per table in the shop. Cut in nine."""
    looks = {
        "classic": ("#2a1809", "#5a371a", "#8a5c30"), "royal": ("#0d2038", "#1d3f6b", "#3a6ba8"),
        "crimson": ("#3a1014", "#6b222a", "#a8434b"), "emerald": ("#0a2a1e", "#17513c", "#2f7d5e"),
        "sand": ("#5a421e", "#8f6d38", "#bd9857"), "night": ("#141a22", "#28323f", "#4d5a6b"),
        "plum": ("#26132c", "#4a2a56", "#7a4a86"),
    }
    for name, tone in looks.items():
        reset(120)
        w, h = 12., 6.
        mx, my = walnut("x", "X", .8, 1., tone, rough=.26, coat=.8), walnut("y", "Y", .8, 2., tone, rough=.26, coat=.8)
        # swept round the table: outside, over the top, down to the brass bead
        sweep(w, h, .62, [(0, 0), (0, .38), (.03, .47), (.10, .53), (.20, .55), (.36, .54), (.46, .50), (.50, .42), (.50, 0)], mx, my)
        br = brass()
        sweep(w, h, .62, [(.49, 0), (.49, .26), (.51, .31), (.54, .32), (.57, .30), (.585, .25), (.585, 0)], br, br)
        lamps(6.5, 1.1)
        camera(w, h + .55 * LIFT, 1200, (0, .55 * LIFT / 2))
        render(f"rim-{name}.png")


what = sys.argv[sys.argv.index("--") + 2:]
if "nardi" in what:
    nardi_still()
if "damka" in what:
    damka()
if "rims" in what:
    rims()
for w_ in what:
    if w_.startswith("open:"):
        a, b = w_[5:].split("-")
        nardi_open(int(a), int(b))
