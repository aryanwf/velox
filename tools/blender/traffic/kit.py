"""Modelling kit for the traffic vehicles.

Blender space here: +X right, +Y forward, +Z up, metres, road at z = 0. Export turns it into the
game's vehicle space (+Y up, nose towards -Z).

A body is a control cage lofted from named longitudinal lines, subdivided into one smooth solid.
Every seam, window, lamp and grille is then carved out of that solid with an outline projected from the
side, the back or above. The smooth normals travel through the booleans in a corner attribute, so
carving never dents the reflections.
"""
import math

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

from cycles_gpu import bake_vertices

# kind: what the shader does with the surface. Keep in step with src/vehicles/trafficMaterial.ts.
NONE, TAIL, BRAKE, SIREN_RED, CABIN_LIGHT, AMBER, WHITE, GLASS, SEE_THROUGH, LIT, PLATE = range(11)
# 11 is the blur ring that the game adds to its wheels. 12 is the last number that fits: kind x 20 in a byte.
SIREN_BLUE = 12

# name: (sRGB colour, paint mask, roughness, metalness, kind)
PALETTE = {
    'paint': (0xFFFFFF, 1.0, 0.30, 0.0, NONE),
    'paint2': (0xFFFFFF, 0.55, 0.36, 0.0, NONE),
    # Fixed livery of the police car; the smoothness of `paint` marks it as lacquer.
    'police_white': (0xD8DAD6, 0.0, 0.30, 0.0, NONE),
    'police_stripe': (0xB5652A, 0.0, 0.30, 0.0, NONE),
    'siren_red': (0x8C0F0A, 0.0, 0.15, 0.0, SIREN_RED),
    'siren_blue': (0x0F2A8C, 0.0, 0.15, 0.0, SIREN_BLUE),
    'curtain': (0xFFFFFF, 0.48, 0.62, 0.0, NONE),
    'gloss': (0x07080A, 0.0, 0.10, 0.0, NONE),
    'plastic': (0x15171A, 0.0, 0.62, 0.0, NONE),
    'rubber': (0x08090A, 0.0, 0.85, 0.0, NONE),
    'gap': (0x020202, 0.0, 0.95, 0.0, NONE),
    'under': (0x0B0C0E, 0.0, 0.85, 0.2, NONE),
    'metal': (0x4A4D50, 0.0, 0.42, 0.9, NONE),
    'chrome': (0xA8ADB2, 0.0, 0.16, 1.0, NONE),
    'alu': (0x8B9094, 0.0, 0.45, 0.75, NONE),
    'panel': (0x9A9C98, 0.0, 0.50, 0.1, NONE),
    'panel_dark': (0x3A3D40, 0.0, 0.55, 0.1, NONE),
    'cabin': (0x121316, 0.0, 0.9, 0.0, NONE),
    'seat': (0x25272B, 0.0, 0.8, 0.0, NONE),
    'skin': (0x4A362B, 0.0, 0.8, 0.0, NONE),
    'coat': (0x1D2126, 0.0, 0.9, 0.0, NONE),
    'plate': (0xC9CCC4, 0.0, 0.45, 0.0, PLATE),
    'ink': (0x14181C, 0.0, 0.6, 0.0, NONE),
    'decal': (0xB9BDB8, 0.0, 0.5, 0.0, NONE),
    'warn': (0xB98A1E, 0.0, 0.5, 0.0, NONE),
    'reflector': (0x6A0806, 0.0, 0.2, 0.0, NONE),
    'lamp_red': (0x3A0404, 0.0, 0.18, 0.0, NONE),
    'tail': (0xFF2A12, 0.0, 0.3, 0.0, TAIL),
    'brake': (0xFF2410, 0.0, 0.3, 0.0, BRAKE),
    'cabin_light': (0xFFD9A0, 0.0, 0.6, 0.0, CABIN_LIGHT),
    'amber': (0xFF9020, 0.0, 0.3, 0.0, AMBER),
    'white': (0xDCE8FF, 0.0, 0.2, 0.0, WHITE),
    'tyre': (0x101112, 0.0, 0.86, 0.0, NONE),
    'tyre_dark': (0x060606, 0.0, 0.95, 0.0, NONE),
    'rim': (0x9DA1A5, 0.0, 0.28, 0.9, NONE),
    'rim_dark': (0x2A2C2F, 0.0, 0.30, 0.8, NONE),
    'rim_steel': (0x7C8084, 0.0, 0.50, 0.6, NONE),
    'brake_disc': (0x6E7072, 0.0, 0.34, 0.95, NONE),
    'caliper': (0x5A1712, 0.0, 0.45, 0.1, NONE),
    'glass': (0x0A0E10, 0.0, 0.05, 0.0, GLASS),
    'glass_lit': (0xFFD9A0, 0.0, 0.05, 0.0, SEE_THROUGH),
    # Metalness 1 tells the shader that this is a clear cover, not tinted glass.
    'clear': (0x101010, 0.0, 0.04, 1.0, GLASS),
    # Inside the bus, lit by its own ceiling lights.
    'bus_wall': (0x8A8779, 0.0, 0.8, 0.0, LIT),
    'bus_floor': (0x34363A, 0.0, 0.8, 0.0, LIT),
    'bus_seat': (0x2C5575, 0.0, 0.8, 0.0, LIT),
    'bus_pole': (0xC29022, 0.0, 0.5, 0.0, LIT),
    'bus_skin': (0x7A5A48, 0.0, 0.8, 0.0, LIT),
    'bus_coat': (0x2E333B, 0.0, 0.9, 0.0, LIT),
    'DEL': (0xFF00FF, 0.0, 1.0, 0.0, NONE),
}
MAT = {name: i for i, name in enumerate(PALETTE)}
SMOOTH_ANGLE = math.radians(38)
# Cage edges creased at least this much also break the reflection: a crisp character line.
SHARP_CREASE = 0.5


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    for name in PALETTE:
        bpy.data.materials.new(name)


# ---------- meshes and booleans ----------

def raw_mesh(verts, faces):
    """Much faster than from_pydata."""
    me = bpy.data.meshes.new('m')
    sizes = np.fromiter((len(f) for f in faces), 'i4', len(faces))
    loops = np.fromiter((i for f in faces for i in f), 'i4', int(sizes.sum()))
    me.vertices.add(len(verts))
    me.vertices.foreach_set('co', np.asarray(verts, 'f4').ravel())
    me.loops.add(len(loops))
    me.loops.foreach_set('vertex_index', loops)
    me.polygons.add(len(faces))
    me.polygons.foreach_set('loop_start', np.concatenate([[0], np.cumsum(sizes)[:-1]]).astype('i4'))
    me.update(calc_edges=True)
    return me


def to_object(verts, faces, mat, normals=None):
    """`mat` is a name or one index per face. `normals` are corner normals to keep, or None for flat cutters."""
    me = raw_mesh(verts, faces)
    for name in PALETTE:
        me.materials.append(bpy.data.materials[name])
    index = np.full(len(faces), MAT[mat], 'i4') if isinstance(mat, str) else np.asarray(mat, 'i4')
    me.polygons.foreach_set('material_index', index)
    attr = me.attributes.new('n0', 'FLOAT_VECTOR', 'CORNER')
    if normals is not None:
        attr.data.foreach_set('vector', np.asarray(normals, 'f4').ravel())
    return bpy.data.objects.new('o', me)


def boolean(a, b, operation):
    """Replaces the mesh of `a`; `b` is consumed unless it is a cached layer."""
    scene = bpy.context.scene.collection.objects
    scene.link(a)
    scene.link(b)
    mod = a.modifiers.new('b', 'BOOLEAN')
    mod.object, mod.operation, mod.solver, mod.material_mode = b, operation, 'MANIFOLD', 'INDEX'
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(a.evaluated_get(dg), preserve_all_data_layers=True, depsgraph=dg)
    a.modifiers.clear()
    scene.unlink(a)
    scene.unlink(b)
    if len(me.polygons) == 0:
        print('WARNING: boolean', operation, 'gave an empty mesh')
    a.data = me
    return a


def drop_faces(obj, material='DEL'):
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.material_index == MAT[material]], context='FACES')
    bm.to_mesh(obj.data)
    bm.free()
    return obj


# ---------- outlines ----------

def rounded(points, radius, seg=4):
    """Fillets the corners of a closed polygon. `radius` is one number or one per corner."""
    n = len(points)
    radii = [radius] * n if np.isscalar(radius) else radius
    out = []
    for i, p in enumerate(points):
        p = np.array(p, float)
        a, b = np.array(points[i - 1], float) - p, np.array(points[(i + 1) % n], float) - p
        la, lb = np.linalg.norm(a), np.linalg.norm(b)
        a, b = a / la, b / lb
        half = math.acos(max(-1, min(1, float(a @ b)))) / 2
        if radii[i] <= 0 or half > 1.55:
            out.append(tuple(p))
            continue
        # Small corners do not earn many points.
        steps = min(seg, 1 if radii[i] < 0.015 else 2 if radii[i] < 0.05 else 3 if radii[i] < 0.15 else seg)
        cut = min(radii[i] / math.tan(half), la * 0.49, lb * 0.49)
        p0, p1 = p + a * cut, p + b * cut
        for k in range(steps + 1):
            t = k / steps
            out.append(tuple((1 - t) ** 2 * p0 + 2 * t * (1 - t) * p + t * t * p1))
    return out


def rect(u0, v0, u1, v1, radius=0.0, seg=4):
    pts = [(u0, v0), (u1, v0), (u1, v1), (u0, v1)]
    return rounded(pts, radius, seg) if radius else pts


def mirrored(points):
    return [(-u, v) for u, v in reversed(points)]


def symmetric(points):
    """Closed outline from its right half, listed bottom to top."""
    return list(points) + mirrored(points)


AXES = {'x': (1, 2, 0), 'y': (0, 2, 1), 'z': (0, 1, 2)}


def _place(axis, uv, d):
    iu, iv, iw = AXES[axis]
    p = [0.0, 0.0, 0.0]
    p[iu], p[iv], p[iw] = uv[0], uv[1], d
    return p


def prism(axis, outline, d0, d1):
    """Solid from a closed outline: (y, z) along x, (x, z) along y, (x, y) along z."""
    n = len(outline)
    verts = [_place(axis, p, d0) for p in outline] + [_place(axis, p, d1) for p in outline]
    faces = [list(range(n)), list(range(2 * n - 1, n - 1, -1))]
    faces += [[i, n + i, n + (i + 1) % n, (i + 1) % n] for i in range(n)]
    return _outward(verts, faces)


def ribbon(axis, path, width, d0, d1, closed=False):
    """Solid along a path: what a shut line removes."""
    pts = np.array(path, float)
    n = len(pts)
    left, right = [], []
    for i in range(n):
        prev = pts[i - 1] if closed or i else pts[i]
        nxt = pts[(i + 1) % n] if closed or i < n - 1 else pts[i]
        t1, t2 = pts[i] - prev, nxt - pts[i]
        t1 = t1 / (np.linalg.norm(t1) or 1)
        t2 = t2 / (np.linalg.norm(t2) or 1)
        t = t1 + t2
        t /= np.linalg.norm(t) or 1
        normal = np.array([-t[1], t[0]])
        side = np.array([-t2[1], t2[0]]) if np.any(t2) else np.array([-t1[1], t1[0]])
        k = width / 2 / max(0.35, abs(float(normal @ side)))
        left.append(pts[i] + normal * k)
        right.append(pts[i] - normal * k)
    verts = [_place(axis, p, d) for d in (d0, d1) for ring in (left, right) for p in ring]
    idx = lambda d, s, i: d * 2 * n + s * n + i % n
    faces = []
    for i in range(n if closed else n - 1):
        j = i + 1
        faces += [
            [idx(0, 0, i), idx(0, 0, j), idx(0, 1, j), idx(0, 1, i)],
            [idx(1, 0, i), idx(1, 1, i), idx(1, 1, j), idx(1, 0, j)],
            [idx(0, 0, i), idx(1, 0, i), idx(1, 0, j), idx(0, 0, j)],
            [idx(0, 1, i), idx(0, 1, j), idx(1, 1, j), idx(1, 1, i)],
        ]
    if not closed:
        for i in (0, n - 1):
            faces.append([idx(0, 0, i), idx(0, 1, i), idx(1, 1, i), idx(1, 0, i)])
    return _outward(verts, faces)


def _outward(verts, faces):
    bm = bmesh.new()
    vs = [bm.verts.new(v) for v in verts]
    for f in faces:
        bm.faces.new([vs[i] for i in f])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.verts.index_update()
    out = ([tuple(v.co) for v in bm.verts], [[v.index for v in f.verts] for f in bm.faces])
    bm.free()
    return out


def join(solids):
    verts, faces = [], []
    for v, f in solids:
        base = len(verts)
        verts += v
        faces += [[i + base for i in face] for face in f]
    return verts, faces


# ---------- the body cage ----------

def curve(keys, t):
    """Monotone cubic through (t, value) keys, flat outside them."""
    keys = sorted(keys)
    x = np.array([k[0] for k in keys], float)
    y = np.array([k[1] for k in keys], float)
    if len(x) == 1 or t <= x[0]:
        return float(y[0])
    if t >= x[-1]:
        return float(y[-1])
    h = np.diff(x)
    d = np.diff(y) / h
    m = np.zeros(len(x))
    m[0], m[-1] = d[0], d[-1]
    for i in range(1, len(x) - 1):
        if d[i - 1] * d[i] > 0:
            w1, w2 = 2 * h[i] + h[i - 1], h[i] + 2 * h[i - 1]
            m[i] = (w1 + w2) / (w1 / d[i - 1] + w2 / d[i])
    i = int(np.searchsorted(x, t) - 1)
    s = (t - x[i]) / h[i]
    return float(
        y[i] * (1 + 2 * s) * (1 - s) ** 2 + h[i] * m[i] * s * (1 - s) ** 2
        + y[i + 1] * s * s * (3 - 2 * s) + h[i] * m[i + 1] * s * s * (s - 1))


def loft(stations, lines, rear, front, creases=None, ring_creases=None, level=2, bounds=None, linear=False):
    """
    stations: y positions, rear to front.
    lines: ordered (name, [(y, x, z), ...]) from the floor centre around the right side to the roof centre.
           The first two and last two lines are the inner columns of floor and roof.
    rear, front: functions (x, z) -> outward offset of the end face, blended out over two stations.
    Returns a closed quad cage subdivided to `level`: (verts, faces, sharp edges).
    """
    creases, ring_creases = creases or {}, ring_creases or {}
    names = [n for n, _ in lines]
    count, last = len(stations), len(lines) - 1
    interp = (lambda k, y: float(np.interp(y, [a for a, _ in sorted(k)], [b for _, b in sorted(k)]))) if linear else curve
    verts, ids = [], {}

    def add(key, p):
        ids[key] = len(verts)
        verts.append(p)

    def end_offset(k, x, z):
        dy = 0.0
        for dist, shape, sign in ((k, rear, -1), (count - 1 - k, front, 1)):
            weight = (1.0, 0.55, 0.12)[dist] if dist < 3 else 0.0
            dy += sign * weight * shape(x, z)
        return dy

    for k, y in enumerate(stations):
        for i, (_, keys) in enumerate(lines):
            x = interp([(a, b) for a, b, _ in keys], y)
            z = interp([(a, c) for a, _, c in keys], y)
            yy = y + end_offset(k, x, z)
            if i in (0, last):
                add((k, i, 0), (0.0, yy, z))
            else:
                add((k, i, 1), (x, yy, z))
                add((k, i, -1), (-x, yy, z))
    vid = lambda k, i, s: ids[(k, i, 0 if i in (0, last) else s)]
    faces, crease = [], {}
    for k in range(count - 1):
        for i in range(last):
            for s in (1, -1):
                faces.append([vid(k, i, s), vid(k + 1, i, s), vid(k + 1, i + 1, s), vid(k, i + 1, s)])
    for i, name in enumerate(names):
        value = creases.get(name)
        if value is None:
            continue
        for k in range(count - 1):
            c = value if np.isscalar(value) else curve(value, (stations[k] + stations[k + 1]) / 2)
            for s in (1, -1):
                crease[frozenset((vid(k, i, s), vid(k + 1, i, s)))] = c
    for k, c in ring_creases.items():
        k %= count
        for i in range(last):
            for s in (1, -1):
                crease[frozenset((vid(k, i, s), vid(k, i + 1, s)))] = c

    # End faces: rows follow the side points, columns the floor and roof points.
    for k, shape, sign in ((0, rear, -1), (count - 1, front, 1)):
        for i in range(3, last - 2):
            ex, _, ez = verts[vid(k, i, 1)]
            fm = verts[vid(k, 1, 1)][0] / verts[vid(k, 2, 1)][0]
            rm = verts[vid(k, last - 1, 1)][0] / verts[vid(k, last - 2, 1)][0]
            f = fm + (rm - fm) * (i - 2) / (last - 4)
            for s in (1, -1):
                x = ex * f
                add((k, i, 'm', s), (s * x, stations[k] + sign * shape(x, ez), ez))
            add((k, i, 'c'), (0.0, stations[k] + sign * shape(0.0, ez), ez))

        def cell(i, col, s):
            if i == 2:
                return vid(k, col, s)
            if i == last - 2:
                return vid(k, last - col, s)
            return [ids[(k, i, 'c')], ids[(k, i, 'm', s)], vid(k, i, s)][col]

        for i in range(2, last - 2):
            for col in (0, 1):
                for s in (1, -1):
                    faces.append([cell(i, col, s), cell(i, col + 1, s), cell(i + 1, col + 1, s), cell(i + 1, col, s)])

    verts, faces = _outward(verts, faces)
    verts, faces, sharp = subdivide(verts, faces, crease, level)
    if bounds:
        lo, hi = verts.min(0), verts.max(0)
        want_lo, want_hi = np.array(bounds[0]), np.array(bounds[1])
        verts = want_lo + (verts - lo) / (hi - lo) * (want_hi - want_lo)
    return verts, faces, sharp


def subdivide(verts, faces, crease, level):
    me = bpy.data.meshes.new('cage')
    me.from_pydata(verts, [], faces)
    if crease:
        attr = me.attributes.new('crease_edge', 'FLOAT', 'EDGE')
        attr.data.foreach_set('value', [crease.get(frozenset(e.vertices), 0.0) for e in me.edges])
    ob = bpy.data.objects.new('cage', me)
    bpy.context.scene.collection.objects.link(ob)
    mod = ob.modifiers.new('s', 'SUBSURF')
    mod.levels = mod.render_levels = level
    dg = bpy.context.evaluated_depsgraph_get()
    out = bpy.data.meshes.new_from_object(ob.evaluated_get(dg), depsgraph=dg)
    bpy.data.objects.remove(ob)
    co = np.empty(len(out.vertices) * 3, 'f4')
    out.vertices.foreach_get('co', co)
    sharp = set()
    if 'crease_edge' in out.attributes:
        value = out.attributes['crease_edge'].data
        sharp = {frozenset(e.vertices) for e in out.edges if value[e.index].value >= SHARP_CREASE}
    return co.reshape(-1, 3).astype(float), [list(p.vertices) for p in out.polygons], sharp


def corner_normals(verts, faces, sharp=(), angle=SMOOTH_ANGLE):
    """(per corner with sharp edges kept, per vertex)"""
    me = raw_mesh(verts, faces)
    me.shade_smooth()
    me.set_sharp_from_angle(angle=angle)
    if sharp:
        for e in me.edges:
            if frozenset(e.vertices) in sharp:
                e.use_edge_sharp = True
    corner = np.empty(len(me.loops) * 3, 'f4')
    me.corner_normals.foreach_get('vector', corner)
    vertex = np.empty(len(me.vertices) * 3, 'f4')
    me.vertex_normals.foreach_get('vector', vertex)
    bpy.data.meshes.remove(me)
    return corner.reshape(-1, 3), vertex.reshape(-1, 3).astype(float)


class Shell:
    """A smooth solid that can be carved, plus parts that follow its surface."""

    def __init__(self, verts, faces, sharp=(), mat='paint'):
        self.verts, self.faces = np.asarray(verts, float), faces
        self.corner, self.vertex = corner_normals(self.verts, faces, sharp)
        self.obj = to_object(self.verts, faces, mat, self.corner)
        self.parts = [self.obj]
        self.layers, self.pending = {}, {}
        # Lighter copy of the same surface, for the inside of the cabin.
        self.coarse = None
        self.bvh = BVHTree.FromPolygons([Vector(v) for v in self.verts], faces)

    def layer(self, depth, mat):
        """The body shrunk by `depth` (negative grows it)."""
        if depth not in self.layers:
            self.layers[depth] = to_object(self.verts - self.vertex * depth, self.faces, mat, self.corner).data
        me = self.layers[depth].copy()
        me.polygons.foreach_set('material_index', np.full(len(me.polygons), MAT[mat], 'i4'))
        return bpy.data.objects.new('l', me)

    def carve(self, solids, depth, floor='gap', wall='gap'):
        """Cuts the outlines `depth` into the skin. The new floor keeps the curvature of the body."""
        cutter = to_object(*join(solids), wall)
        boolean(cutter, self.layer(depth, floor), 'DIFFERENCE')
        boolean(self.obj, cutter, 'DIFFERENCE')

    def cut(self, solids, wall='under'):
        """Cuts the solids away completely."""
        boolean(self.obj, to_object(*join(solids), wall), 'DIFFERENCE')

    def hollow(self, thickness, box, mat='cabin'):
        inner = self.coarse.layer(thickness, mat) if self.coarse else self.layer(thickness, mat)
        boolean(inner, to_object(*join([box]), mat), 'INTERSECT')
        boolean(self.obj, inner, 'DIFFERENCE')

    def slab(self, solids, outer, inner, mat):
        """A piece between two depths, following the body: light guides, trims, handles."""
        self.pending.setdefault((outer, inner, mat), []).extend(solids)

    def flush(self):
        """Runs the collected slabs, one boolean pair per depth and material. Slabs that share those must not overlap."""
        for (outer, inner, mat), solids in self.pending.items():
            piece = to_object(*join(solids), mat)
            boolean(piece, self.layer(outer, mat), 'INTERSECT')
            boolean(piece, self.layer(inner, 'DEL'), 'DIFFERENCE')
            self.parts.append(piece)
        self.pending.clear()

    def skin(self, solids, depth, mat):
        """Only the surface at that depth, one-sided: glass and lamp covers."""
        piece = to_object(*join(solids), 'DEL')
        boolean(piece, self.layer(depth, mat), 'INTERSECT')
        self.parts.append(drop_faces(piece))
        return piece

    def hit(self, axis, u, v, side=1):
        """Point and normal where a ray from outside along `axis` meets the body; side 1 comes from +axis."""
        origin = Vector(_place(axis, (u, v), 20.0 * side))
        direction = Vector(_place(axis, (0, 0), -1.0 * side))
        co, normal, _, _ = self.bvh.ray_cast(origin, direction)
        if co is None:
            raise ValueError(f'nothing at {axis} {u} {v}')
        return co, normal


# ---------- small parts ----------

class Parts:
    """
    Collects simple hard-surface pieces into one mesh. The callers say how round a piece may be; the limits here keep
    it from being rounder than anybody can see from the next lane.
    """

    def __init__(self):
        self.verts, self.faces, self.mats = [], [], []

    def add(self, verts, faces, mat, matrix=None, mirror=False):
        for sign in ((1, -1) if mirror else (1,)):
            base = len(self.verts)
            for v in verts:
                p = matrix @ Vector(v) if matrix else Vector(v)
                self.verts.append((p.x * sign, p.y, p.z))
            for f in faces:
                f = [i + base for i in f]
                self.faces.append(f if sign == 1 else f[::-1])
                self.mats.append(MAT[mat])

    def box(self, size, at, mat, bevel=0.0, seg=1, rot=None, mirror=False, taper=None):
        """`taper` = (x, y) scale of the top."""
        if bevel < 0.005 or sorted(size)[1] < 0.05:
            bevel = 0
        seg = 2 if seg >= 3 and min(size) > 0.08 else 1
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1)
        for v in bm.verts:
            top = v.co.z > 0
            v.co = Vector((v.co.x * size[0], v.co.y * size[1], v.co.z * size[2]))
            if taper and top:
                v.co.x *= taper[0]
                v.co.y *= taper[1]
        if bevel:
            bmesh.ops.bevel(bm, geom=bm.edges[:], offset=bevel, segments=seg, profile=0.5, affect='EDGES')
        self._bm(bm, at, mat, rot, mirror)

    def lathe(self, profile, at, mat, seg=24, rot=None, mirror=False, start=0.0, sweep=math.tau):
        """`profile` = [(radius, height)], spun around local z."""
        if abs(sweep - math.tau) < 1e-6:
            seg = max(5, min(seg, int(8 + 55 * max(q for q, _ in profile))))
        full = abs(sweep - math.tau) < 1e-6
        cols = seg if full else seg + 1
        verts, faces = [], []
        for r, z in profile:
            for i in range(cols):
                a = start + sweep * i / seg
                verts.append((max(r, 1e-4) * math.cos(a), max(r, 1e-4) * math.sin(a), z))
        for j in range(len(profile) - 1):
            for i in range(seg):
                k = (i + 1) % cols
                faces.append([j * cols + i, j * cols + k, (j + 1) * cols + k, (j + 1) * cols + i])
        self.add(verts, faces, mat, _matrix(at, rot), mirror)

    def tube(self, path, radius, mat, seg=6, mirror=False, caps=True):
        pts = [Vector(p) for p in path]
        verts, faces = [], []
        seg = min(seg, 4 if radius < 0.012 else 5 if radius < 0.03 else 7)
        up = Vector((0, 0, 1))
        for i, p in enumerate(pts):
            t = (pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)]).normalized()
            ref = up if abs(t.z) < 0.9 else Vector((1, 0, 0))
            a = t.cross(ref).normalized()
            b = t.cross(a).normalized()
            for k in range(seg):
                ang = math.tau * (k + 0.5) / seg
                verts.append(p + (a * math.cos(ang) + b * math.sin(ang)) * radius)
        for i in range(len(pts) - 1):
            for k in range(seg):
                j = (k + 1) % seg
                faces.append([i * seg + k, i * seg + j, (i + 1) * seg + j, (i + 1) * seg + k])
        if caps:
            faces += [list(range(seg))[::-1], [(len(pts) - 1) * seg + k for k in range(seg)]]
        self.add(verts, faces, mat, None, mirror)

    def ball(self, size, at, mat, seg=12, mirror=False, rot=None):
        seg = min(seg, 8)
        bm = bmesh.new()
        bmesh.ops.create_uvsphere(bm, u_segments=seg, v_segments=max(4, seg // 2 + 1), radius=0.5)
        for v in bm.verts:
            v.co = Vector((v.co.x * size[0], v.co.y * size[1], v.co.z * size[2]))
        self._bm(bm, at, mat, rot, mirror)

    def text(self, string, size, at, mat, rot=(math.pi / 2, 0, 0), bold=0.012):
        """Flat lettering centred on `at`; the default faces the back of the vehicle."""
        cu = bpy.data.curves.new('t', 'FONT')
        cu.body, cu.size, cu.align_x, cu.align_y = string, size, 'CENTER', 'CENTER'
        cu.resolution_u, cu.offset = 1, bold * size
        ob = bpy.data.objects.new('t', cu)
        bpy.context.scene.collection.objects.link(ob)
        dg = bpy.context.evaluated_depsgraph_get()
        me = bpy.data.meshes.new_from_object(ob.evaluated_get(dg), depsgraph=dg)
        self.add([v.co for v in me.vertices], [list(p.vertices) for p in me.polygons], mat, _matrix(at, rot))
        bpy.data.objects.remove(ob)

    def _bm(self, bm, at, mat, rot, mirror):
        bm.verts.index_update()
        self.add([v.co.copy() for v in bm.verts], [[v.index for v in f.verts] for f in bm.faces], mat, _matrix(at, rot), mirror)
        bm.free()

    def object(self):
        return to_object(self.verts, self.faces, self.mats)


def _matrix(at, rot):
    m = Matrix.Translation(Vector(at))
    if rot is not None:
        m = m @ (rot if isinstance(rot, Matrix) else Matrix.Rotation(rot[2], 4, 'Z') @ Matrix.Rotation(rot[1], 4, 'Y') @ Matrix.Rotation(rot[0], 4, 'X'))
    return m


# ---------- finishing ----------

def flatten(objects):
    """Triangles with one entry per corner: position, normal, material."""
    pos, nor, mat = [], [], []
    for ob in objects:
        me = ob.data
        if len(me.polygons) == 0:
            continue
        me.shade_smooth()
        me.set_sharp_from_angle(angle=SMOOTH_ANGLE)
        me.calc_loop_triangles()
        tri = np.empty(len(me.loop_triangles) * 3, 'i4')
        me.loop_triangles.foreach_get('loops', tri)
        co = np.empty(len(me.vertices) * 3, 'f4')
        me.vertices.foreach_get('co', co)
        vi = np.empty(len(me.loops), 'i4')
        me.loops.foreach_get('vertex_index', vi)
        cn = np.empty(len(me.loops) * 3, 'f4')
        me.corner_normals.foreach_get('vector', cn)
        cn = cn.reshape(-1, 3)
        if 'n0' in me.attributes:
            keep = np.empty(len(me.loops) * 3, 'f4')
            me.attributes['n0'].data.foreach_get('vector', keep)
            keep = keep.reshape(-1, 3)
            length = np.linalg.norm(keep, axis=1)
            use = length > 0.3
            cn[use] = keep[use] / length[use, None]
        poly = np.empty(len(me.loop_triangles), 'i4')
        me.loop_triangles.foreach_get('polygon_index', poly)
        mi = np.empty(len(me.polygons), 'i4')
        me.polygons.foreach_get('material_index', mi)
        pos.append(co.reshape(-1, 3)[vi[tri]])
        nor.append(cn[tri])
        mat.append(np.repeat(mi[poly], 3))
    pos, nor, mat = np.concatenate(pos), np.concatenate(nor), np.concatenate(mat)
    t = pos.reshape(-1, 3, 3)
    area = np.linalg.norm(np.cross(t[:, 1] - t[:, 0], t[:, 2] - t[:, 0]), axis=1)
    keep = np.repeat(area > 1e-8, 3)
    return pos[keep], nor[keep], mat[keep]


def split_lights(objects):
    """
    (everything else, lamps, headlamps): so that decimation cannot eat the light signature. Headlamps are thin strips of
    few triangles, and all that shows of a car far away at night. Either of the last two may be None.
    """
    lamps = {MAT['tail'], MAT['brake'], MAT['amber'], MAT['siren_red'], MAT['siren_blue']}
    pos, nor, mat = flatten(objects)
    lamp, head = np.isin(mat, list(lamps)), mat == MAT['white']
    out = []
    for keep in (~(lamp | head), lamp, head):
        p = pos[keep]
        out.append(to_object(p, np.arange(len(p)).reshape(-1, 3), mat[keep][::3], nor[keep]) if len(p) else None)
    return out


def weld(objects):
    """All pieces as one triangle mesh, joined only where they share a position."""
    pos, nor, mat = flatten(objects)
    unique, inverse = np.unique(np.round(pos, 4), axis=0, return_inverse=True)
    faces = inverse.reshape(-1, 3)
    good = (faces[:, 0] != faces[:, 1]) & (faces[:, 1] != faces[:, 2]) & (faces[:, 0] != faces[:, 2])
    return unique, faces[good], mat[::3][good], nor.reshape(-1, 3, 3)[good]


def collapse(verts, faces, mat, normals, ratio, weights=None):
    ob = to_object(verts, faces, mat, normals)
    bpy.context.scene.collection.objects.link(ob)
    mod = ob.modifiers.new('d', 'DECIMATE')
    mod.ratio = min(1.0, ratio)
    if weights is None:
        mod.use_symmetry, mod.symmetry_axis = True, 'X'
    else:
        group = ob.vertex_groups.new(name='g')
        group.add(np.flatnonzero(weights).tolist(), 1.0, 'REPLACE')
        mod.vertex_group, mod.vertex_group_factor = 'g', 1000
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(ob.evaluated_get(dg), preserve_all_data_layers=True, depsgraph=dg)
    ob.modifiers.clear()
    ob.data = me
    bpy.context.scene.collection.objects.unlink(ob)
    # Collapsing can throw a corner outside the body.
    co = np.empty(len(me.vertices) * 3, 'f4')
    me.vertices.foreach_get('co', co)
    me.vertices.foreach_set('co', np.clip(co.reshape(-1, 3), verts.min(0), verts.max(0)).ravel())
    return ob


def decimate(objects, triangles):
    """One object with about that many triangles, for far away."""
    source = weld(objects)
    ob = collapse(*source, triangles / len(source[1]))
    restore_normals(ob.data, *source)
    return ob


def restore_normals(me, verts, faces, mat, normals):
    """Collapsing loses the smooth normals; read them back from the nearest place on the full model, per material."""
    index = np.empty(len(me.polygons), 'i4')
    me.polygons.foreach_get('material_index', index)
    flat = np.linalg.norm(normals, axis=2) < 0.3
    normals = normals.copy()
    geometric = np.cross(verts[faces[:, 1]] - verts[faces[:, 0]], verts[faces[:, 2]] - verts[faces[:, 0]])
    geometric /= np.maximum(np.linalg.norm(geometric, axis=1, keepdims=True), 1e-9)
    normals[flat] = np.repeat(geometric[:, None], 3, axis=1)[flat]
    out = np.zeros((len(me.loops), 3), 'f4')
    points = [Vector(v) for v in verts.tolist()]
    for m in np.unique(index):
        pick = np.flatnonzero(mat == m)
        if len(pick) == 0:
            continue
        tree = BVHTree.FromPolygons(points, faces[pick].tolist(), all_triangles=True)
        for p in np.flatnonzero(index == m):
            poly = me.polygons[int(p)]
            for loop in poly.loop_indices:
                # Slightly inside the triangle, so that a corner on a crease takes the normal of its own side.
                at = me.vertices[me.loops[loop].vertex_index].co.lerp(poly.center, 0.12)
                co, _, i, _ = tree.find_nearest(at)
                a, b, c = (points[k] for k in faces[pick[i]])
                w = np.array(barycentric(co, a, b, c))
                n = w @ normals[pick[i]]
                if n @ np.array(poly.normal) > 0.2 * np.linalg.norm(n):
                    out[loop] = n
    me.attributes['n0'].data.foreach_set('vector', out.ravel())


def barycentric(p, a, b, c):
    v0, v1, v2 = b - a, c - a, p - a
    d00, d01, d11, d20, d21 = v0.dot(v0), v0.dot(v1), v1.dot(v1), v2.dot(v0), v2.dot(v1)
    k = d00 * d11 - d01 * d01
    if abs(k) < 1e-14:
        return 1.0, 0.0, 0.0
    v, w = (d11 * d20 - d01 * d21) / k, (d00 * d21 - d01 * d20) / k
    return 1 - v - w, v, w


def dissolve(objects, angle=1.5):
    """
    Merges triangles that lie in one plane: the subdivision grid on flats, floors and walls of cuts. Not on paint: large
    panels would be cut into slivers from seam to seam, which drag the dark of the seams across the door.
    """
    paint = {MAT['paint'], MAT['police_white']} if 'police_white' in MAT else {MAT['paint']}
    out = []
    for ob in objects:
        if len(ob.data.polygons) == 0:
            continue
        bm = bmesh.new()
        bm.from_mesh(ob.data)
        plain = lambda faces: all(f.material_index not in paint for f in faces)
        verts = [v for v in bm.verts if plain(v.link_faces)]
        edges = [e for e in bm.edges if plain(e.link_faces)]
        bmesh.ops.dissolve_limit(bm, angle_limit=math.radians(angle), use_dissolve_boundaries=False, verts=verts, edges=edges, delimit={'MATERIAL', 'SHARP'})
        bmesh.ops.triangulate(bm, faces=bm.faces[:], quad_method='BEAUTY', ngon_method='BEAUTY')
        bm.to_mesh(ob.data)
        bm.free()
        out.append(ob)
    return out


# The seams keep at least this share of their triangles, whatever the budget says.
SEAM_SHARE = 0.70


def triangles(objects):
    return sum(len(p.vertices) - 2 for ob in objects for p in ob.data.polygons)


def fit(objects, budget, name=''):
    """
    One object of about `budget` triangles, or more where that would show.
    """
    before = triangles(objects)
    source = weld(dissolve(objects))
    verts, faces, mat, _ = source
    normal = np.cross(verts[faces[:, 1]] - verts[faces[:, 0]], verts[faces[:, 2]] - verts[faces[:, 0]])
    normal /= np.maximum(np.linalg.norm(normal, axis=1, keepdims=True), 1e-12)
    ends = np.sort(np.concatenate([faces[:, [0, 1]], faces[:, [1, 2]], faces[:, [2, 0]]]), axis=1)
    edges, where, uses = np.unique(ends, axis=0, return_inverse=True, return_counts=True)
    order = np.argsort(where.reshape(-1), kind='stable')
    start = np.concatenate([[0], np.cumsum(uses)[:-1]])
    a = order[start] % len(faces)
    b = order[start + np.minimum(uses, 2) - 1] % len(faces)
    hold = (uses != 2) | (mat[a] != mat[b]) | ((normal[a] * normal[b]).sum(1) < 0.94)
    fixed = np.zeros(len(verts), bool)
    fixed[edges[hold].ravel()] = True
    seams = int(fixed[faces].any(axis=1).sum())
    # First the insides of smooth areas, but never below half: a roof needs its curve in the silhouette.
    first = max(budget, seams + (len(faces) - seams) // 2)
    ob = collapse(*source, first / len(faces), ~fixed)
    # Then points along the seams, those on straight stretches first because they cost nothing. Lamps and the thin chrome strips stay as they are.
    left = len(ob.data.polygons)
    if left > budget:
        middle = weld([ob])
        ends = np.unique(np.round(verts[fixed], 4), axis=0)
        seam = np.isin(rows(middle[0]), rows(ends))
        lamps = np.isin(middle[2], [i for i, c in enumerate(PALETTE.values()) if c[4] in (TAIL, BRAKE, AMBER, WHITE) or i == MAT['chrome']])
        seam[middle[1][lamps].ravel()] = False
        ob = collapse(*middle, max(budget, SEAM_SHARE * left) / len(middle[1]), seam)
    restore_normals(ob.data, *source)
    print(f'   {name}: {before} -> {len(faces)} flat areas merged -> {left} smooth areas thinned -> {len(ob.data.polygons)} seams thinned (budget {budget})', flush=True)
    return ob


def rows(points):
    """Points as comparable values, to the tenth of a millimetre."""
    p = np.ascontiguousarray(np.round(points * 1e4).astype('i8'))
    return p.view([('', 'i8')] * 3).ravel()


def finish(objects, reach=1.1, ground=True, bake=True):
    """Indexed arrays with occlusion, and the light that the lamps throw on the body, per vertex."""
    pos, nor, mat = flatten(objects)
    data = np.concatenate([np.round(pos, 4), np.round(nor, 2), mat[:, None]], axis=1).astype('f4')
    _, first, index = np.unique(data, axis=0, return_index=True, return_inverse=True)
    index = index.reshape(-1)
    pos, nor, mat = pos[first], nor[first], mat[first]
    ao, glow, extra = np.ones(len(pos)), np.zeros(len(pos)), np.zeros(len(pos))
    if bake:
        kind = np.array([c[4] for c in PALETTE.values()])[mat[index[::3]]]
        lamps = np.isin(kind, (TAIL, BRAKE))
        wide, close, light = bake_vertices(pos, nor, index, lamps, reach, ground)
        # Large flat box panels have too few vertices for wide occlusion.
        ao = np.where(np.isin(mat, (MAT['panel'], MAT['ink'], MAT['decal'])), np.maximum(close, 0.8), wide)
        glow = np.sqrt(np.clip(light / 4, 0, 1))
    # The number plate needs no lamp glow; the shader finds its texture coordinates there.
    plate = mat == MAT['plate']
    if plate.any():
        low, high = pos[plate].min(0), pos[plate].max(0)
        glow[plate], _, extra[plate] = ((pos[plate] - low) / np.maximum(high - low, 1e-6)).T
    return {'pos': pos, 'nor': nor, 'mat': mat, 'ao': ao, 'glow': glow, 'extra': extra, 'index': index}
