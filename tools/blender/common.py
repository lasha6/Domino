"""Shared stage for every rendered piece in Pips.

One camera, one lamp set, one tilt - so a die, a checker and a domino look as
if they lie on the same table under the same lamp. The camera is orthographic
and leans TILT degrees towards the player, which is what shows the near edge of
a piece; every y is stretched by 1/cos(TILT) so that a layout measured in
pixels on screen still matches the render exactly.

    blender -b -P tools/blender/<script>.py -- <out dir>
"""
import bpy, bmesh, math, sys, os
from mathutils import Vector

TILT = math.radians(14)
SY = 1 / math.cos(TILT)          # stretch y so the ground plane stays square
LIFT = math.sin(TILT)            # how far up the screen one unit of height goes
OUT = sys.argv[sys.argv.index("--") + 1] if "--" in sys.argv else "."
os.makedirs(OUT, exist_ok=True)


def srgb(h, a=1.0):
    h = h.lstrip("#")
    c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple(x / 12.92 if x <= .04045 else ((x + .055) / 1.055) ** 2.4 for x in c) + (a,)


def reset(samples=96):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    s = bpy.context.scene
    s.render.engine = "CYCLES"
    p = bpy.context.preferences.addons["cycles"].preferences
    for kind in ("OPTIX", "CUDA"):
        try:
            p.compute_device_type = kind
            p.get_devices()
            for d in p.devices:
                d.use = d.type == kind
            if any(d.use for d in p.devices):
                s.cycles.device = "GPU"
                break
        except Exception:
            pass
    s.cycles.samples = samples
    s.cycles.use_denoising = True
    s.cycles.use_adaptive_sampling = True
    s.render.use_persistent_data = True
    s.render.film_transparent = True
    s.view_settings.view_transform = "Khronos PBR Neutral"
    w = bpy.data.worlds.new("w")
    s.world = w
    w.use_nodes = True
    nt = w.node_tree
    nt.nodes.clear()
    # a room: dim warm walls, brighter overhead, so polish has something to reflect
    o = nt.nodes.new("ShaderNodeOutputWorld")
    b = nt.nodes.new("ShaderNodeBackground")
    g = nt.nodes.new("ShaderNodeValToRGB")
    m = nt.nodes.new("ShaderNodeSeparateXYZ")
    t = nt.nodes.new("ShaderNodeTexCoord")
    nt.links.new(t.outputs["Generated"], m.inputs[0])
    nt.links.new(m.outputs["Z"], g.inputs[0])
    nt.links.new(g.outputs[0], b.inputs[0])
    nt.links.new(b.outputs[0], o.inputs[0])
    e = g.color_ramp.elements
    e[0].position, e[0].color = .0, (.10, .08, .06, 1)
    e[1].position, e[1].color = 1., (.62, .60, .56, 1)
    b.inputs[1].default_value = .75
    return s


def light(loc, size, power, color=(1, .95, .87), target=(0, 0, 0)):
    d = bpy.data.lights.new("a", "AREA")
    d.size = size
    d.energy = power
    d.color = color
    o = bpy.data.objects.new("a", d)
    o.location = loc
    o.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
    bpy.context.scene.collection.objects.link(o)
    return o


def lamps(r, k=1.0, glare=True):
    """Key from the top left, a cool fill from the right; r = scene radius.
    glare=False keeps the lamps themselves out of the polish: on a whole board
    their reflection is a bright square lying on the wood."""
    a = light((-1.5 * r, 1.7 * r, 2.6 * r), 1.1 * r, 70 * r * r * k)
    b = light((2.4 * r, .3 * r, 2.2 * r), 1.8 * r, 14 * r * r * k, (.85, .92, 1))
    if not glare:
        a.visible_glossy = b.visible_glossy = False


def camera(w, h, px, center=(0, 0)):
    """Frame a w x h window of the ground plane, px wide."""
    s = bpy.context.scene
    c = bpy.data.cameras.new("c")
    c.type = "ORTHO"
    c.ortho_scale = max(w, h)
    c.clip_end = 1000
    o = bpy.data.objects.new("c", c)
    s.collection.objects.link(o)
    d = 60
    o.location = (center[0], center[1] * SY - d * math.sin(TILT), d * math.cos(TILT))
    o.rotation_euler = (TILT, 0, 0)
    s.camera = o
    s.render.resolution_x = round(px)
    s.render.resolution_y = round(px * h / w)
    s.render.resolution_percentage = 100
    return o


def render(name, ext="PNG"):
    s = bpy.context.scene
    f = s.render.image_settings
    f.file_format = ext
    f.color_mode = "RGBA"
    s.render.filepath = os.path.join(OUT, name)
    bpy.ops.render.render(write_still=True)


def node(nt, kind, **kw):
    n = nt.nodes.new(kind)
    for k, v in kw.items():
        if k in n.inputs:
            n.inputs[k].default_value = v
        else:
            setattr(n, k, v)
    return n


def material(name, color, rough=.3, metal=0., coat=0., sss=0., bump=0., bscale=40.):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    p = nt.nodes["Principled BSDF"]
    p.inputs["Base Color"].default_value = color
    p.inputs["Roughness"].default_value = rough
    p.inputs["Metallic"].default_value = metal
    p.inputs["Coat Weight"].default_value = coat
    p.inputs["Coat Roughness"].default_value = .12
    if sss:
        p.inputs["Subsurface Weight"].default_value = sss
        p.inputs["Subsurface Scale"].default_value = .06
    if bump:
        n = node(nt, "ShaderNodeTexNoise", Scale=bscale, Detail=6.)
        b = node(nt, "ShaderNodeBump", Strength=bump, Distance=.01)
        nt.links.new(n.outputs[0], b.inputs["Height"])
        nt.links.new(b.outputs[0], p.inputs["Normal"])
    return m


def brass(rough=.24):
    return material("brass", srgb("#eec06a"), rough, 1., bump=.12, bscale=60)


def bone(hi, mid, lo, rough=.27, veins=False):
    """Bone / resin: faint striations, a little light carried inside it.
    With veins=True it is marble instead: thin wandering lines in a pale body."""
    m = material("bone", mid, rough, coat=.35, sss=.12)
    nt = m.node_tree
    L = nt.links.new
    p = nt.nodes["Principled BSDF"]
    tc = node(nt, "ShaderNodeTexCoord")
    mp = node(nt, "ShaderNodeMapping")
    r = node(nt, "ShaderNodeValToRGB")
    e = r.color_ramp.elements
    L(tc.outputs["Object"], mp.inputs[0])
    if veins:
        n = node(nt, "ShaderNodeTexNoise", Scale=.75, Detail=7., Roughness=.6, Distortion=1.1)
        k = node(nt, "ShaderNodeMath", operation="SUBTRACT")
        k.inputs[1].default_value = .5
        q = node(nt, "ShaderNodeMath", operation="ABSOLUTE")
        L(mp.outputs[0], n.inputs["Vector"])
        L(n.outputs[0], k.inputs[0])
        L(k.outputs[0], q.inputs[0])
        L(q.outputs[0], r.inputs[0])
        e[0].position, e[0].color = 0., lo
        e[1].position, e[1].color = .10, hi
        e.new(.022).color = mid
    else:
        mp.inputs["Scale"].default_value = (11, .55, 11)
        n = node(nt, "ShaderNodeTexNoise", Scale=2.2, Detail=5., Roughness=.5)
        L(mp.outputs[0], n.inputs["Vector"])
        L(n.outputs[0], r.inputs[0])
        e[0].position, e[0].color = .22, lo
        e[1].position, e[1].color = .74, hi
        e.new(.48).color = mid
    L(r.outputs[0], p.inputs["Base Color"])
    return m


def wood(name, dark, mid, light_, scale=1., axis="Y", rough=.36, coat=.45, seed=0., vary=False):
    """Real figure: growth rings cut along the grain, warped, plus fine pores."""
    m = material(name, mid, rough, coat=coat)
    nt = m.node_tree
    p = nt.nodes["Principled BSDF"]
    L = nt.links.new
    tc = node(nt, "ShaderNodeTexCoord")
    mp = node(nt, "ShaderNodeMapping")
    lng, crs = .16 * scale, 1.25 * scale
    mp.inputs["Scale"].default_value = (crs, lng, crs) if axis == "Y" else (lng, crs, crs)
    mp.inputs["Location"].default_value = (seed * 3.1, seed * 5.7, seed * 1.3)
    # pieces that share a wood are still cut from different planks
    oi = node(nt, "ShaderNodeObjectInfo")
    jog = node(nt, "ShaderNodeVectorMath", operation="ADD")
    far = node(nt, "ShaderNodeMath", operation="MULTIPLY")
    far.inputs[1].default_value = 53. if vary else 0.
    L(oi.outputs["Random"], far.inputs[0])
    L(tc.outputs["Object"], jog.inputs[0])
    L(far.outputs[0], jog.inputs[1])
    L(jog.outputs[0], mp.inputs[0])
    n1 = node(nt, "ShaderNodeTexNoise", Scale=1.6, Detail=3., Roughness=.5, Distortion=.7)
    L(mp.outputs[0], n1.inputs["Vector"])
    rings = node(nt, "ShaderNodeMath", operation="MULTIPLY")
    rings.inputs[1].default_value = 9.
    L(n1.outputs[0], rings.inputs[0])
    fr = node(nt, "ShaderNodeMath", operation="PINGPONG")
    fr.inputs[1].default_value = 1.
    L(rings.outputs[0], fr.inputs[0])
    fine = node(nt, "ShaderNodeTexNoise", Scale=26., Detail=5., Roughness=.7)
    L(mp.outputs[0], fine.inputs["Vector"])
    mix = node(nt, "ShaderNodeMix", data_type="FLOAT")
    mix.inputs[0].default_value = .48
    L(fr.outputs[0], mix.inputs[2])
    L(fine.outputs[0], mix.inputs[3])
    r = node(nt, "ShaderNodeValToRGB")
    e = r.color_ramp.elements
    e[0].position, e[0].color = .18, dark
    e[1].position, e[1].color = .80, light_
    x = e.new(.5)
    x.color = mid
    L(mix.outputs[0], r.inputs[0])
    L(r.outputs[0], p.inputs["Base Color"])
    b = node(nt, "ShaderNodeBump", Strength=.22, Distance=.012)
    L(fine.outputs[0], b.inputs["Height"])
    L(b.outputs[0], p.inputs["Normal"])
    return m


WALNUT = ("#2a160b", "#54301a", "#7d4e2b")


def walnut(name="walnut", axis="Y", scale=1., seed=0., tone=WALNUT, **kw):
    return wood(name, *[srgb(c) for c in tone], scale=scale, axis=axis, seed=seed, **kw)


def add(mesh, name, mat, loc=(0, 0, 0), smooth=True):
    o = bpy.data.objects.new(name, mesh)
    o.location = loc
    bpy.context.scene.collection.objects.link(o)
    if mat:
        mesh.materials.append(mat)
    if smooth:
        for f in mesh.polygons:
            f.use_smooth = True
    return o


def box(w, h, d, mat, loc=(0, 0, 0), bevel=0., seg=5, name="box"):
    """Centred on x/y, standing on z=loc.z. y is given in SCREEN units."""
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1)
    bmesh.ops.scale(bm, vec=(w, h * SY, d), verts=bm.verts)
    bmesh.ops.translate(bm, vec=(0, 0, d / 2), verts=bm.verts)
    if bevel:
        bmesh.ops.bevel(bm, geom=bm.edges[:], offset=bevel, segments=seg, profile=.5, affect="EDGES")
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    o = add(me, name, mat, (loc[0], loc[1] * SY, loc[2]))
    if bevel:
        o.modifiers.new("wn", "WEIGHTED_NORMAL").keep_sharp = False
    return o


def lathe(profile, mat, seg=128, loc=(0, 0, 0), name="lathe", oval=True):
    """Turn a list of (r, z) round the z axis."""
    bm = bmesh.new()
    vs = [bm.verts.new((r, 0, z)) for r, z in profile]
    es = [bm.edges.new((vs[i], vs[i + 1])) for i in range(len(vs) - 1)]
    bmesh.ops.spin(bm, geom=vs + es, axis=(0, 0, 1), cent=(0, 0, 0),
                   steps=seg, angle=math.tau, use_duplicate=False)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    o = add(me, name, mat, (loc[0], loc[1] * SY, loc[2]))
    if oval:
        o.scale.y = SY
    return o


def cut(target, cutters):
    """Carve every cutter out of target."""
    for c in cutters:
        m = target.modifiers.new("b", "BOOLEAN")
        m.operation = "DIFFERENCE"
        m.solver = "EXACT"
        m.object = c
        c.hide_render = True
        c.hide_viewport = False
        c.display_type = "WIRE"
    # normals are weighed AFTER the carving, or every cut drags a false shadow
    old = target.modifiers.get("wn")
    if old:
        target.modifiers.remove(old)
        target.modifiers.new("wn", "WEIGHTED_NORMAL")


def sphere(r, loc, mat, name="s", squash=1.):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=48, ring_count=24, radius=r,
                                         location=(loc[0], loc[1] * SY, loc[2]))
    o = bpy.context.object
    o.name = name
    o.scale = (1, SY, squash)
    if mat:
        o.data.materials.append(mat)
    for f in o.data.polygons:
        f.use_smooth = True
    return o


def roundbox(w, h, d, r, b, mat, loc=(0, 0, 0), seg=10, name="rbox"):
    """A slab with corners rounded by r in plan, and every other edge by b."""
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1)
    bmesh.ops.scale(bm, vec=(w, h, d), verts=bm.verts)
    bmesh.ops.translate(bm, vec=(0, 0, d / 2), verts=bm.verts)
    up = [e for e in bm.edges if abs(e.verts[0].co.z - e.verts[1].co.z) > d / 2]
    bmesh.ops.bevel(bm, geom=up, offset=r, segments=seg, profile=.5, affect="EDGES")
    if b:
        rim = [e for e in bm.edges if abs(e.verts[0].co.z - e.verts[1].co.z) < 1e-6
               and len(e.link_faces) == 2
               and abs(e.link_faces[0].normal.z - e.link_faces[1].normal.z) > .5]
        bmesh.ops.bevel(bm, geom=rim, offset=b, segments=6, profile=.5, affect="EDGES")
    bmesh.ops.scale(bm, vec=(1, SY, 1), verts=bm.verts)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    o = add(me, name, mat, (loc[0], loc[1] * SY, loc[2]))
    o.modifiers.new("wn", "WEIGHTED_NORMAL")
    return o


def poly(points, d, mat, loc=(0, 0, 0), bevel=0., name="poly"):
    """Extrude a flat outline (screen units) upwards by d."""
    bm = bmesh.new()
    vs = [bm.verts.new((x, y * SY, 0)) for x, y in points]
    f = bm.faces.new(vs)
    if f.normal.z < 0:
        f.normal_flip()
    r = bmesh.ops.extrude_face_region(bm, geom=[f])
    bmesh.ops.translate(bm, vec=(0, 0, d), verts=[v for v in r["geom"] if isinstance(v, bmesh.types.BMVert)])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    if bevel:
        top = [e for e in bm.edges if all(v.co.z > d * .9 for v in e.verts)]
        bmesh.ops.bevel(bm, geom=top, offset=bevel, segments=3, profile=.5, affect="EDGES")
    bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 4])
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    return add(me, name, mat, (loc[0], loc[1] * SY, loc[2]), smooth=False)


def borjgali(R, d, mat, loc=(0, 0, 0), arms=7, bevel=.0):
    """The Georgian sun: seven wings turning round a hub."""
    out = []
    for k in range(arms):
        a0 = k * math.tau / arms
        lead, trail = [], []
        for i in range(17):
            t = i / 16
            r = R * (.16 + .84 * t)
            sweep = 1.05 * t ** 1.25
            wide = .40 * (1 - t) ** .55 * (.35 + .65 * min(1, t * 4))
            lead.append((r * math.cos(a0 + sweep), r * math.sin(a0 + sweep)))
            trail.append((r * math.cos(a0 + sweep - wide), r * math.sin(a0 + sweep - wide)))
        pts = lead + trail[::-1][1:]
        out.append(poly(pts, d, mat, loc, bevel))
    out.append(lathe([(0, d), (R * .10, d), (R * .12, d * .6), (R * .12, 0)], mat, 48, loc))
    return out


def rail(w, h, t, d, mat, loc=(0, 0, 0), b=0.):
    """A thin rectangular frame laid flat: four strips."""
    x, y, z = loc
    box(w, t, d, mat, (x, y + h / 2 - t / 2, z), b)
    box(w, t, d, mat, (x, y - h / 2 + t / 2, z), b)
    box(t, h - 2 * t, d, mat, (x - w / 2 + t / 2, y, z), b)
    box(t, h - 2 * t, d, mat, (x + w / 2 - t / 2, y, z), b)


def svg_path(d, steps=10):
    """Just enough of an SVG path (M V L C, absolute) to reuse a drawing."""
    import re
    tok = re.findall(r"[MVLCZ]|-?[\d.]+", d)
    pts, i, cmd = [], 0, None
    num = lambda: float(tok[i])
    while i < len(tok):
        if tok[i].isalpha():
            cmd = tok[i]
            i += 1
            continue
        if cmd in "ML":
            pts.append((float(tok[i]), float(tok[i + 1])))
            i += 2
        elif cmd == "V":
            pts.append((pts[-1][0], float(tok[i])))
            i += 1
        elif cmd == "C":
            a = pts[-1]
            b, c, e = [(float(tok[i + 2 * k]), float(tok[i + 2 * k + 1])) for k in range(3)]
            i += 6
            for s_ in range(1, steps + 1):
                t = s_ / steps
                u = 1 - t
                pts.append(tuple(u ** 3 * a[k] + 3 * u * u * t * b[k] + 3 * u * t * t * c[k] + t ** 3 * e[k] for k in (0, 1)))
    return pts
