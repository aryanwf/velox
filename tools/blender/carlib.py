"""Helpers for authoring vehicles in Blender with the game's axes.

Everything is written in game space: x right, y up, z BACK (nose at -z), metres.
G() converts to Blender (z up, nose at +y); the glTF exporter converts back.
"""
import sys
import json
import math
import os

import bmesh
import bpy
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

# The order is the zone index stored in the second UV set and read by heroMaterial.ts.
ZONES = [
    "primary", "secondary", "accent", "trim", "metal", "steel", "rubber", "rust",
    "tail", "amber", "glow", "head", "screen", "interior", "plate", "copper", "glass",
    "caliper", "disc", "reverse", "rim", "leather", "belt", "accent2", "mirror",
]

# Empties to export: name -> (game position, tilt about x).
EMPTIES = {}

LOOK = {  # preview only: base colour, metallic, roughness, emission
    "primary": ((0.72, 0.33, 0.012), 0.0, 0.38, 0),
    "secondary": ((0.36, 0.38, 0.37), 0.1, 0.55, 0),
    "accent": ((0.012, 0.013, 0.015), 0.0, 0.4, 0),
    "trim": ((0.012, 0.014, 0.016), 0.0, 0.42, 0),
    "metal": ((0.09, 0.095, 0.10), 0.9, 0.42, 0),
    "steel": ((0.42, 0.42, 0.41), 1.0, 0.3, 0),
    "rubber": ((0.012, 0.012, 0.012), 0.0, 0.8, 0),
    "rust": ((0.16, 0.05, 0.018), 0.3, 0.85, 0),
    "tail": ((1.0, 0.05, 0.015), 0.0, 0.4, 6),
    "amber": ((1.0, 0.30, 0.02), 0.0, 0.4, 5),
    "glow": ((0.25, 0.8, 1.0), 0.0, 0.4, 7),
    "head": ((0.85, 0.93, 1.0), 0.0, 0.4, 7),
    "screen": ((0.1, 0.55, 0.7), 0.0, 0.4, 1.5),
    "interior": ((0.03, 0.028, 0.026), 0.0, 0.75, 0),
    "plate": ((0.5, 0.55, 0.48), 0.0, 0.5, 0),
    "copper": ((0.30, 0.03, 0.02), 0.0, 0.5, 0),
    "glass": ((0.01, 0.03, 0.035), 0.0, 0.05, 0),
    "caliper": ((0.55, 0.02, 0.01), 0.0, 0.35, 0),
    "disc": ((0.32, 0.31, 0.30), 1.0, 0.32, 0),
    "reverse": ((0.5, 0.5, 0.5), 0.0, 0.3, 0),
    "rim": ((0.10, 0.10, 0.11), 0.9, 0.32, 0),
    "leather": ((0.022, 0.020, 0.019), 0.0, 0.6, 0),
    "belt": ((0.45, 0.02, 0.015), 0.0, 0.7, 0),
    "accent2": ((0.72, 0.33, 0.012), 0.0, 0.5, 0),
    "mirror": ((0.5, 0.52, 0.55), 1.0, 0.04, 0),
}


def G(x, y, z):
    return Vector((x, -z, y))


def full_speed():
    """Windows runs hidden processes on battery in efficiency mode, which made builds about 15 times slower."""
    if sys.platform != 'win32':
        return
    import ctypes
    state = (ctypes.c_ulong * 3)(1, 1, 0)
    kernel = ctypes.WinDLL('kernel32')
    kernel.GetCurrentProcess.restype = ctypes.c_void_p
    kernel.SetProcessInformation(ctypes.c_void_p(kernel.GetCurrentProcess()), 4, ctypes.byref(state), 12)


def reset():
    full_speed()
    bpy.ops.wm.read_factory_settings(use_empty=True)
    for zone in ZONES:
        color, metallic, rough, glow = LOOK[zone]
        mat = bpy.data.materials.new(zone)
        mat.use_nodes = True
        b = mat.node_tree.nodes["Principled BSDF"]
        b.inputs["Base Color"].default_value = (*color, 1)
        b.inputs["Metallic"].default_value = metallic
        b.inputs["Roughness"].default_value = rough
        if zone in ("primary", "accent"):
            b.inputs["Coat Weight"].default_value = 0.5
        if glow:
            b.inputs["Emission Color"].default_value = (*color, 1)
            b.inputs["Emission Strength"].default_value = glow
        if zone == "glass":
            b.inputs["Alpha"].default_value = 0.62


def mat(zone):
    return bpy.data.materials[zone]


HELD = []


def new_object(name, bm, zone, part="body", smooth=35):
    """Turns a bmesh into an object. `part` decides which mesh it is merged into at export.
    Objects stay out of the scene until link_all(), or every modifier pass would re-evaluate them."""
    mesh = bpy.data.meshes.new(name)
    bm.normal_update()
    bm.to_mesh(mesh)
    bm.free()
    ob = bpy.data.objects.new(name, mesh)
    HELD.append(ob)
    if zone:
        mesh.materials.append(mat(zone))
    ob["part"] = part
    finish_smooth(ob, smooth)
    return ob


def link_all():
    for ob in HELD:
        bpy.context.scene.collection.objects.link(ob)
    HELD.clear()


def finish_smooth(ob, angle):
    ob.data.shade_smooth() if angle > 0 else ob.data.shade_flat()
    if angle > 0:
        ob.data.set_sharp_from_angle(angle=math.radians(angle))


def apply_modifiers(ob):
    """For the few objects that need a real modifier: evaluated alone in the scene."""
    scene = bpy.context.scene.collection.objects
    linked = ob.name in scene
    if not linked:
        scene.link(ob)
    dg = bpy.context.evaluated_depsgraph_get()
    mesh = bpy.data.meshes.new_from_object(ob.evaluated_get(dg), depsgraph=dg)
    ob.modifiers.clear()
    ob.data = mesh
    if not linked:
        scene.unlink(ob)
    return ob


def bevel_edges(bm, width, segments=2, angle=35):
    bm.normal_update()
    limit = math.radians(angle)
    edges = [e for e in bm.edges if len(e.link_faces) == 2 and e.calc_face_angle(0) > limit]
    if edges:
        bmesh.ops.bevel(bm, geom=edges, offset=width, offset_type="OFFSET", segments=segments, profile=0.5, affect="EDGES", clamp_overlap=True)


def bevel(ob, width, segments=2, angle=35):
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    bevel_edges(bm, width, segments, angle)
    bm.to_mesh(ob.data)
    bm.free()
    finish_smooth(ob, 50)
    ob["weighted"] = True
    return ob


def thicken(bm, thick):
    """Folds the open border inwards, against the normals."""
    bm.normal_update()
    normals = {v: v.normal.copy() for v in bm.verts if v.is_boundary}
    out = bmesh.ops.extrude_edge_only(bm, edges=[e for e in bm.edges if e.is_boundary])
    new = [g for g in out["geom"] if isinstance(g, bmesh.types.BMVert)]
    source = {tuple(round(q, 6) for q in v.co): n for v, n in normals.items()}
    for v in new:
        n = source.get(tuple(round(q, 6) for q in v.co))
        if n:
            v.co -= n * thick


# ---------- lofted panels ----------

def cage(rows, ids, crease_cols=None, crease_rows=None, level=3, mirror=True, crease_edges=None):
    """Subdivision surface from a grid of game-space points.

    rows[i][j] is a point; ids(i, j) names the panel each cell belongs to, or None for a hole.
    Returns ({panel name: bmesh}, whole surface as bmesh).
    """
    crease_cols, crease_rows = crease_cols or {}, crease_rows or {}
    n, m = len(rows), len(rows[0])
    names = []
    bm = bmesh.new()
    crease = bm.edges.layers.float.new("crease_edge")
    verts = [[bm.verts.new(G(*p)) for p in row] for row in rows]
    for i in range(n - 1):
        for j in range(m - 1):
            f = bm.faces.new((verts[i][j], verts[i][j + 1], verts[i + 1][j + 1], verts[i + 1][j]))
            name = ids(i, j) or "_hole"
            if name not in names:
                names.append(name)
            f.material_index = names.index(name)
    for e in bm.edges:
        e[crease] = 0
    def set_crease(a, b, value):
        e = bm.edges.get((a, b))
        if e:
            e[crease] = max(e[crease], value)
    for j, value in crease_cols.items():
        for i in range(n - 1):
            v = value(i) if callable(value) else value
            set_crease(verts[i][j], verts[i + 1][j], v)
    for i, value in crease_rows.items():
        for j in range(m - 1):
            v = value(j) if callable(value) else value
            set_crease(verts[i][j], verts[i][j + 1], v)
    for (i0, j0, i1, j1), value in (crease_edges or {}).items():
        set_crease(verts[i0][j0], verts[i1][j1], value)
    mesh = bpy.data.meshes.new("cage")
    bm.to_mesh(mesh)
    bm.free()
    for name in names:
        mesh.materials.append(bpy.data.materials.new("id"))
    ob = bpy.data.objects.new("cage", mesh)
    bpy.context.scene.collection.objects.link(ob)
    if mirror:
        mod = ob.modifiers.new("mirror", "MIRROR")
        mod.use_clip = True
        mod.merge_threshold = 0.0005
    s = ob.modifiers.new("subsurf", "SUBSURF")
    s.levels = s.render_levels = level
    s.boundary_smooth = "PRESERVE_CORNERS"
    apply_modifiers(ob)
    whole = bmesh.new()
    whole.from_mesh(ob.data)
    bpy.data.objects.remove(ob)
    bmesh.ops.recalc_face_normals(whole, faces=whole.faces)
    panels = {}
    for k, name in enumerate(names):
        if name == "_hole":
            continue
        part = whole.copy()
        bmesh.ops.delete(part, geom=[f for f in part.faces if f.material_index != k], context="FACES")
        for f in part.faces:
            f.material_index = 0
        panels[name] = part
    for f in whole.faces:
        f.material_index = 0
    return panels, whole


def flip_to(bm, outward):
    """Makes the average normal agree with a game-space direction."""
    bm.normal_update()
    d = G(*outward)
    if sum((f.normal.dot(d) * f.calc_area() for f in bm.faces)) < 0:
        bmesh.ops.reverse_faces(bm, faces=bm.faces)


def split_sides(bm):
    left, right = bm.copy(), bm
    for b, sign in ((left, 1), (right, -1)):
        bmesh.ops.delete(b, geom=[f for f in b.faces if f.calc_center_median().x * sign > 0], context="FACES")
    return left, right


def panel(name, bm, zone, part="body", gap=0.0025, thick=0.014, edge=0.0035, dents=0.0, seed=0, segments=2):
    """Sheet metal: shrinks the border for the gap, folds the edge inwards and rounds it."""
    if gap > 0:
        ring = bmesh.ops.inset_region(bm, faces=bm.faces[:], thickness=gap, use_boundary=True, use_even_offset=True)
        bmesh.ops.delete(bm, geom=ring["faces"], context="FACES")
    if dents:
        from mathutils import noise
        bm.normal_update()
        for v in bm.verts:
            p = v.co * 3.1 + Vector((seed * 7.3, 0, 0))
            v.co -= v.normal * max(0.0, noise.noise(p) - 0.15) * dents
    thicken(bm, thick)
    return bevel(new_object(name, bm, zone, part), edge, segments)


# ---------- primitives, all in game space ----------

def box(name, size, at, zone, part="body", rot=(0, 0, 0), edge=0.004, segments=2, taper=None):
    """size and at are (x, y, z); rot is (about x, about y, about z) in game axes, radians.
    taper=(sx, sz) scales the top face."""
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1)
    sx, sy, sz = size
    for v in bm.verts:
        kx, kz = (taper if taper and v.co.z > 0 else (1, 1))
        v.co = Vector((v.co.x * sx * kx, v.co.y * sz * kz, v.co.z * sy))
    place(bm, at, rot)
    ob = new_object(name, bm, zone, part, 30)
    return bevel(ob, min(edge, min(size) * 0.45), segments) if edge > 0 else ob


def rotation(rot):
    rx, ry, rz = rot
    # Game x, y, z map to Blender x, z, -y.
    return Matrix.Rotation(rx, 4, "X") @ Matrix.Rotation(ry, 4, "Z") @ Matrix.Rotation(-rz, 4, "Y")


def place(bm, at, rot=(0, 0, 0)):
    bm.transform(Matrix.Translation(G(*at)) @ rotation(rot))


def lathe(name, profile, at, zone, part="body", axis="y", segments=48, start=0.0, sweep=math.tau, rot=(0, 0, 0), smooth=35):
    """Revolves (radius, height along the axis) points. axis 'y' stands up, 'z' points back."""
    bm = bmesh.new()
    closed = abs(sweep - math.tau) < 1e-6
    count = segments if closed else segments + 1
    rings = []
    for r, h in profile:
        ring = []
        for k in range(count):
            a = start + sweep * k / segments
            if axis == "y":
                p = G(r * math.sin(a), h, r * math.cos(a))
            else:
                p = G(r * math.sin(a), -r * math.cos(a), h)
            ring.append(bm.verts.new(p))
        rings.append(ring)
    for a, b in zip(rings, rings[1:]):
        for k in range(segments):
            l = (k + 1) % count
            f = (a[k], a[l], b[l], b[k])
            bm.faces.new(f if axis == "y" else f)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    place(bm, at, rot)
    return new_object(name, bm, zone, part, smooth)


def tube(name, points, radius, zone, part="body", sides=10, resolution=6, smooth_curve=True):
    curve = bpy.data.curves.new(name, "CURVE")
    curve.dimensions = "3D"
    curve.bevel_depth = radius
    curve.bevel_resolution = max(0, sides // 4 - 1)
    curve.resolution_u = resolution
    curve.use_fill_caps = True
    if smooth_curve:
        spline = curve.splines.new("NURBS")
        spline.points.add(len(points) - 1)
        for p, q in zip(spline.points, points):
            p.co = (*G(*q), 1)
        spline.use_endpoint_u = True
        spline.order_u = min(4, len(points))
    else:
        spline = curve.splines.new("POLY")
        spline.points.add(len(points) - 1)
        for p, q in zip(spline.points, points):
            p.co = (*G(*q), 1)
    ob = bpy.data.objects.new(name, curve)
    mesh = ob.to_mesh().copy()
    bpy.data.objects.remove(ob)
    out = bpy.data.objects.new(name, mesh)
    HELD.append(out)
    mesh.materials.clear()
    mesh.materials.append(mat(zone))
    out["part"] = part
    finish_smooth(out, 40)
    return out


def strip(name, points, width_dir, width, zone, part="body", depth=0.004, depth_dir=(0, 0, 1)):
    """A flat ribbon along game-space points, given real thickness: light guides, seals, trim."""
    bm = bmesh.new()
    w, d = G(*width_dir) * width * 0.5, G(*depth_dir) * depth
    rows = []
    for p in points:
        c = G(*p)
        rows.append([bm.verts.new(q) for q in (c - w, c + w, c + w + d, c - w + d)])
    for a, b in zip(rows, rows[1:]):
        for k in range(4):
            l = (k + 1) % 4
            bm.faces.new((a[k], a[l], b[l], b[k]))
    bm.faces.new(rows[0][::-1])
    bm.faces.new(rows[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return new_object(name, bm, zone, part, 30)


def prism(name, outline, depth, at, zone, part="body", rot=(0, 0, 0), edge=0.003):
    """Extrudes a 2D outline given as (x, y) by `depth` along +z (back)."""
    bm = bmesh.new()
    front = [bm.verts.new(G(x, y, 0)) for x, y in outline]
    back = [bm.verts.new(G(x, y, depth)) for x, y in outline]
    bm.faces.new(front)
    bm.faces.new(back[::-1])
    for k in range(len(outline)):
        l = (k + 1) % len(outline)
        bm.faces.new((front[k], front[l], back[l], back[k]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    place(bm, at, rot)
    ob = new_object(name, bm, zone, part, 30)
    return bevel(ob, edge) if edge > 0 else ob


def mirrored(ob):
    """A copy on the other side of the car."""
    copy = ob.copy()
    copy.data = ob.data.copy()
    HELD.append(copy)
    copy.data.transform(Matrix.Scale(-1, 4, (1, 0, 0)))
    copy.data.flip_normals()
    copy.name = ob.name + "_m"
    return copy


TREES = {}


def surface_hit(target, x, z, down=(0, -1, 0), start=(0, 2.5, 0)):
    """Point and normal, in Blender space, where a ray meets one object."""
    tree = TREES.get(target.name)
    if tree is None:
        bm = bmesh.new()
        bm.from_mesh(target.data)
        tree = TREES[target.name] = BVHTree.FromBMesh(bm)
        bm.free()
    point, normal, _, _ = tree.ray_cast(G(x, 0, z) + G(*start), G(*down))
    return (point, normal) if point else None


def rivets(name, spots, zone="metal", part="body", radius=0.007):
    """Low domes; spots are (Blender point, normal)."""
    bm = bmesh.new()
    for point, normal in spots:
        frame = normal.to_track_quat("Z", "Y").to_matrix().to_4x4()
        rings = []
        for r, h in ((radius, -0.001), (radius * 0.8, 0.0022)):
            rings.append([bm.verts.new(point + (frame @ Vector((r * math.cos(k * math.tau / 7), r * math.sin(k * math.tau / 7), h)))) for k in range(7)])
        for k in range(7):
            l = (k + 1) % 7
            bm.faces.new((rings[0][k], rings[0][l], rings[1][l], rings[1][k]))
        bm.faces.new(rings[1])
    return new_object(name, bm, zone, part, 60)


# ---------- export ----------

def merge_parts():
    """One mesh per part. The zone of each face goes into a second UV set."""
    groups = {}
    for ob in list(bpy.context.scene.collection.objects):
        if ob.type == "MESH" and "part" in ob:
            groups.setdefault(ob["part"], []).append(ob)
    merged = []
    for part, obs in groups.items():
        bm = bmesh.new()
        zone_uv = None
        for ob in obs:
            start = len(bm.faces)
            bm.from_mesh(ob.data)
            bm.faces.ensure_lookup_table()
            zone_uv = bm.loops.layers.uv.get("Zone") or bm.loops.layers.uv.new("Zone")
            bm.faces.ensure_lookup_table()
            zone = ZONES.index(ob.data.materials[0].name)
            for k in range(start, len(bm.faces)):
                bm.faces[k].material_index = 0
                for loop in bm.faces[k].loops:
                    loop[zone_uv].uv = ((zone + .5) / 32, .5)
        mesh = bpy.data.meshes.new(part)
        bm.to_mesh(mesh)
        bm.free()
        if "UVMap" not in mesh.uv_layers:
            mesh.uv_layers.new(name="UVMap")
        # The atlas must be TEXCOORD_0.
        if mesh.uv_layers[0].name != "UVMap":
            zones = [0.0] * (len(mesh.loops) * 2)
            mesh.uv_layers["Zone"].data.foreach_get("uv", zones)
            atlas = [0.0] * (len(mesh.loops) * 2)
            mesh.uv_layers["UVMap"].data.foreach_get("uv", atlas)
            mesh.uv_layers[0].name = "tmp"
            mesh.uv_layers[1].name = "Zone"
            mesh.uv_layers[0].name = "UVMap"
            mesh.uv_layers["UVMap"].data.foreach_set("uv", atlas)
            mesh.uv_layers["Zone"].data.foreach_set("uv", zones)
        mesh.materials.append(mat("glass" if part == "glass" else "primary"))
        ob = bpy.data.objects.new(part, mesh)
        ob["part"] = part
        merged.append(ob)
    for ob in list(bpy.context.scene.collection.objects):
        bpy.data.objects.remove(ob)
    for ob in merged:
        bpy.context.scene.collection.objects.link(ob)
        ob.name = ob["part"]
        w = ob.modifiers.new("weighted", "WEIGHTED_NORMAL")
        w.keep_sharp = True
        w.weight = 60
        apply_modifiers(ob)
    return merged


def require_gpu(samples):
    """Cycles on the NVIDIA card and nothing else. Every bake and render goes through here.
    Raises when there is no such device: the CPU is never used instead."""
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    prefs = bpy.context.preferences.addons["cycles"].preferences
    backend = os.environ.get("NSR_CYCLES", "OPTIX")  # or CUDA
    prefs.compute_device_type = backend
    prefs.refresh_devices()
    for d in prefs.devices:
        d.use = d.type == backend and "NVIDIA" in d.name
    active = [f"{d.name} ({d.type})" for d in prefs.devices if d.use]
    if not active or any(d.use for d in prefs.devices if d.type == "CPU"):
        raise SystemExit(f"No {backend} GPU for Cycles; found {[(d.name, d.type) for d in prefs.devices]}")
    scene.cycles.device = "GPU"
    scene.cycles.samples = samples
    print("CYCLES GPU ONLY:", active, "cpu in use:", any(d.use for d in prefs.devices if d.type == "CPU"), flush=True)
    return scene


def vertex_masks(obs):
    """Wear masks per vertex: the bevels are real geometry, so no texture is needed.
    Occlusion is baked by Cycles on the GPU straight into a vertex attribute.
    Third UV set: occlusion, edge. Second set, v: dirt that collects in seams and corners.
    The glTF exporter flips v, so the shader reads 1 - v."""
    import time
    import numpy as np
    began = time.time()
    # The built-in AO pass, not the AO shader node: the node needs extra kernels that stalled for minutes.
    scene = require_gpu(64)
    scene.cycles.use_denoising = False
    scene.world = scene.world or bpy.data.worlds.new("bake")
    scene.render.bake.target = "VERTEX_COLORS"
    for ob in obs:
        ob.data.color_attributes.active_color = ob.data.color_attributes.new("bake", "FLOAT_COLOR", "POINT")

    def occlusion(ob, distance):
        scene.world.light_settings.distance = distance
        select([ob])
        bpy.ops.object.bake(type="AO", target="VERTEX_COLORS")
        colors = np.zeros(len(ob.data.vertices) * 4, dtype=np.float32)
        ob.data.color_attributes["bake"].data.foreach_get("color", colors)
        return colors[::4]

    for ob in obs:
        mesh = ob.data
        count = len(mesh.vertices)
        # Shaded by itself, the body and the stock parts of the other slots; never by glass, decals or its alternatives.
        slot = ob["part"].split("_")[0]
        for other in scene.collection.objects:
            part = other.get("part", "")
            fitted = part == "body" or ("_stock" in part and part.split("_")[0] != slot)
            alone = slot in WHEEL_PARTS or slot == "steering"
            loose = part.split("_")[0] in WHEEL_PARTS or part == "steering"
            other.hide_render = other is not ob and not (other in obs and fitted and not alone and not loose)
        far, near = occlusion(ob, .40), occlusion(ob, .035)
        # Convexity of the sharpest edge at each vertex.
        bm = bmesh.new()
        bm.from_mesh(mesh)
        edge = np.zeros(count)
        for e in bm.edges:
            if len(e.link_faces) == 2:
                bend = min(1.0, max(0.0, e.calc_face_angle_signed(0.0) / .6))
                if bend > 0:
                    for v in e.verts:
                        edge[v.index] = max(edge[v.index], bend)
        bm.free()
        loops = np.zeros(len(mesh.loops), dtype=np.int64)
        mesh.loops.foreach_get("vertex_index", loops)
        zone = np.zeros(len(mesh.loops) * 2)
        mesh.uv_layers["Zone"].data.foreach_get("uv", zone)
        zone[1::2] = np.clip(1 - near[loops], 0, 1)
        mesh.uv_layers["Zone"].data.foreach_set("uv", zone)
        layer = mesh.uv_layers.new(name="Masks", do_init=False)
        layer.data.foreach_set("uv", np.stack([np.clip(far[loops], 0, 1), edge[loops]], 1).ravel())
        mesh.color_attributes.remove(mesh.color_attributes["bake"])
        print("masks", ob.name, "occlusion mean", round(float(far.mean()), 2), round(time.time() - began), "s", flush=True)

def select(obs):
    bpy.ops.object.select_all(action="DESELECT")
    for ob in obs:
        ob.select_set(True)
    bpy.context.view_layer.objects.active = obs[0]


def paint_decals(layout_file):
    """Patches that follow the panels, placed by a JSON file. The game draws the atlas."""
    with open(layout_file, encoding="utf8") as f:
        layout = json.load(f)
    size = layout["size"]
    painted = [ob for ob in bpy.data.objects if ob.type == "MESH" and ob.get("part", "glass") != "glass" and ob.data.materials and ob.data.materials[0].name in ("primary", "secondary", "accent", "trim", "plate")]
    groups = {}
    for d in layout["placements"]:
        part = d.get("part", "body")
        for name in ("hood_stock", "hood_vented", "hood_scoop") if part == "hood_stock" else (part,):
            groups.setdefault(name, []).append(d)
    for part, items in groups.items():
        bm = bmesh.new()
        for ob in painted:
            if ob["part"] in ("body", part):
                bm.from_mesh(ob.data)
        tree = BVHTree.FromBMesh(bm)
        bm.free()
        bm = bmesh.new()
        uv = bm.loops.layers.uv.new("UVMap")
        for d in items:
            x0, y0, w, h = layout["cells"][d["cell"]]
            at, right, up = Vector(d["at"]), Vector(d["right"]).normalized(), Vector(d["up"]).normalized()
            into = -right.cross(up)
            sx, sy = d["size"]
            nx, ny = max(2, round(sx / .025)), max(2, round(sy / .025))
            grid = []
            for i in range(nx + 1):
                line = []
                for j in range(ny + 1):
                    p = at + right * (i / nx - .5) * sx + up * (j / ny - .5) * sy
                    point, normal, _, _ = tree.ray_cast(G(*(p - into * .15)), G(*into), .4)
                    line.append((bm.verts.new(point + normal * .0014), i / nx, j / ny) if point else None)
                grid.append(line)
            for i in range(nx):
                for j in range(ny):
                    quad = [grid[i][j], grid[i + 1][j], grid[i + 1][j + 1], grid[i][j + 1]]
                    if None in quad:
                        continue
                    if max((a[0].co - b[0].co).length for a in quad for b in quad) > .07:
                        continue  # spans a gap or a step
                    f = bm.faces.new([q[0] for q in quad])
                    for loop, q in zip(f.loops, quad):
                        loop[uv].uv = ((x0 + q[1] * w) / size, 1 - (y0 + (1 - q[2]) * h) / size)
        ob = new_object("decals", bm, "accent", "decal_" + part, 60)
        bpy.context.scene.collection.objects.link(ob)
        HELD.remove(ob)


def report():
    tris = {}
    for ob in bpy.data.objects:
        if ob.type == "MESH" and "part" in ob:
            tris[ob["part"]] = tris.get(ob["part"], 0) + sum(len(p.vertices) - 2 for p in ob.data.polygons)
    print("TRIS", sum(tris.values()), tris, flush=True)


def lighter_copies(meshes):
    """'mid_' for rivals close by, 'far_' for the mirror and for rivals further off. Same parts, zones and masks."""
    copies = []
    for level, ratio, skip in (("mid", .34, ("steering",)), ("far", .09, ("steering", "decal", "caliper"))):
        total = 0
        for ob in meshes:
            if ob["part"].startswith(skip):
                continue
            copy = bpy.data.objects.new(f"{level}_{ob['part']}", ob.data.copy())
            copy["part"] = copy.name
            bpy.context.scene.collection.objects.link(copy)
            if not ob["part"].startswith("decal"):
                dec = copy.modifiers.new("dec", "DECIMATE")
                # Wheels must stay round.
                dec.ratio = max(ratio, .16) if ob["part"].split("_")[0] in WHEEL_PARTS else ratio
                apply_modifiers(copy)
                copy.data.validate()
                finish_smooth(copy, 40)
            total += sum(len(p.vertices) - 2 for p in copy.data.polygons)
            copies.append(copy)
        print("LOD", level, total, "tris, all options", flush=True)
    return copies


def export_car(name, folder):
    """Merges by part, bakes the wear masks on the GPU and writes <name>.glb."""
    meshes = merge_parts()
    vertex_masks([ob for ob in meshes if ob["part"] != "glass" and not ob["part"].startswith("decal")])
    meshes += lighter_copies(meshes)
    for key, (at, tilt) in EMPTIES.items():
        empty = bpy.data.objects.new(key + "_at", None)
        empty.location = G(*at)
        empty.rotation_euler = (tilt, 0, 0)
        bpy.context.scene.collection.objects.link(empty)
    export_glb(meshes, os.path.join(folder, name + ".glb"))


def main(build, export, name, wheels):
    args = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    build()
    if "--views" in args:
        out = os.path.join(os.environ["TEMP"], "opencode", name)
        os.makedirs(out, exist_ok=True)
        studio(24)
        chosen = args[args.index("--parts") + 1] if "--parts" in args else ""
        shown = show_only(dict(pair.split("=") for pair in chosen.split(",") if pair))
        copies = fit_wheels(wheels)
        shoot(out, args[args.index("--views") + 1].split(","))
        for ob in copies:
            bpy.data.objects.remove(ob)
    if "--export" in args:
        export()


WHEEL_PARTS = ("rims", "tyres", "disc", "caliper", "flap")


def fit_wheels(wheels):
    """For previews: copies the wheels, which are modelled at the origin, to the four corners. Same for the steering wheel."""
    copies = []
    for ob in list(bpy.context.scene.collection.objects):
        slot = ob.get("part", "").split("_")[0]
        places = []
        if slot in WHEEL_PARTS:
            if not ob.hide_render:
                a = wheels[ob["part"].split("_")[-1]]
                places = [Matrix.Translation(G(a["x"], a["r"], a["z"])), Matrix.Translation(G(-a["x"], a["r"], a["z"])) @ Matrix.Scale(-1, 4, (1, 0, 0))]
        elif slot == "steering":
            at, tilt = EMPTIES["steering"]
            places = [Matrix.Translation(G(*at)) @ Matrix.Rotation(tilt, 4, "X")]
        else:
            continue
        ob.hide_render = True
        for m in places:
            copy = bpy.data.objects.new("preview", ob.data)
            copy.matrix_world = m
            bpy.context.scene.collection.objects.link(copy)
            copies.append(copy)
    return copies


def export_glb(obs, path):
    for ob in list(bpy.context.scene.collection.objects):
        if ob not in obs and ob.type != "EMPTY":
            bpy.data.objects.remove(ob)
    bpy.ops.export_scene.gltf(
        filepath=path, export_format="GLB", export_yup=True, export_materials="NONE", export_animations=False,
        export_normals=True, export_texcoords=True, export_extras=False, export_meshopt_compression_enable=True,
    )
    print("exported", path, os.path.getsize(path) // 1024, "KB", flush=True)


# ---------- preview ----------

def show_only(options):
    """Previews one combination, such as {'spoiler': 'gt'}; every other slot is stock."""
    for ob in bpy.context.scene.collection.objects:
        slot, _, rest = ob.get("part", "body").partition("_")
        ob.hide_render = bool(rest) and slot not in ("disc", "caliper", "flap") and rest.split("_")[0] != options.get(slot, "stock")


def studio(samples=32, size=(900, 675), dark=False):
    scene = require_gpu(samples)
    scene.cycles.use_denoising = True
    scene.cycles.denoiser = "OPTIX"
    scene.render.resolution_x, scene.render.resolution_y = size
    scene.view_settings.view_transform = "AgX"
    world = bpy.data.worlds.new("studio")
    scene.world = world
    world.use_nodes = True
    world.node_tree.nodes["Background"].inputs[0].default_value = (0.42, 0.47, 0.52, 1)
    world.node_tree.nodes["Background"].inputs[1].default_value = 0.08 if dark else 0.55
    ground = bpy.data.meshes.new("ground")
    ground.from_pydata([(-40, -40, 0), (40, -40, 0), (40, 40, 0), (-40, 40, 0)], [], [(0, 1, 2, 3)])
    g = bpy.data.objects.new("ground", ground)
    m = bpy.data.materials.new("ground")
    m.use_nodes = True
    m.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (0.07, 0.075, 0.08, 1)
    m.node_tree.nodes["Principled BSDF"].inputs["Roughness"].default_value = 0.35
    ground.materials.append(m)
    scene.collection.objects.link(g)
    for at, energy, scale in (((0, 1, 6), 260, 4), ((-5, -4, 4), 220, 2.5), ((5, 5, 4), 200, 2.5)):
        light = bpy.data.lights.new("area", "AREA")
        light.energy = energy * (0.2 if dark else 1)
        light.size = scale
        ob = bpy.data.objects.new("area", light)
        ob.location = at
        ob.rotation_euler = (-Vector(at)).to_track_quat("-Z", "Y").to_euler()
        scene.collection.objects.link(ob)


VIEWS = {  # game-space camera, target, vertical fov in degrees
    "chase": ((0.0, 2.0, 8.3), (0.0, 0.60, 2.0), 20),
    "low34": ((-2.9, .75, 4.6), (0, .50, .5), 34),
    "wheel": ((2.6, .55, -2.6), (.8, .42, -1.3), 24),
    "cockpit": ((-.30, .985, .13), (-.24, .86, -1.0), 72),
    "rear34": ((-3.4, 1.9, 5.2), (0, 0.6, 0.2), 32),
    "front34": ((3.6, 1.6, -5.0), (0, 0.55, -0.2), 32),
    "side": ((7.5, 0.95, 0.0), (0, 0.7, 0), 30),
    "top": ((0.01, 8.5, 0.0), (0, 0, 0), 36),
    "tail": ((-0.9, 1.1, 4.4), (-0.15, 0.6, 2.1), 30),
    "front": ((0.0, 0.9, -7.0), (0, 0.6, 0), 24),
}


def shoot(folder, names, prefix=""):
    scene = bpy.context.scene
    camera = bpy.data.cameras.new("cam")
    ob = bpy.data.objects.new("cam", camera)
    scene.collection.objects.link(ob)
    scene.camera = ob
    camera.sensor_fit = "VERTICAL"
    for name in names:
        at, to, fov = VIEWS[name]
        ob.location = G(*at)
        ob.rotation_euler = (G(*to) - G(*at)).to_track_quat("-Z", "Y").to_euler()
        camera.angle = math.radians(fov)
        scene.render.filepath = f"{folder}/{prefix}{name}.png"
        bpy.ops.render.render(write_still=True)
        print("rendered", scene.render.filepath, flush=True)
