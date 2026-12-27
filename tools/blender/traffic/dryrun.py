"""
Runs the vehicle scripts without Blender, to catch typing errors and misplaced parts before a build.

  python tools/blender/traffic/dryrun.py [names] [--draw]

Booleans, subdivision and baking are left out: bodies stay raw cages, and seams and windows are only checked for a
sensible outline. --draw writes line drawings (side, rear, top) to shots/dryrun/. It says nothing about how a model looks.
"""
import math
import os
import sys
import types
from unittest.mock import MagicMock

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.dont_write_bytecode = True


class Vector:
    def __init__(self, v):
        self.v = np.array(list(v), float)

    x, y, z = (property(lambda self, i=i: float(self.v[i]), lambda self, value, i=i: self.v.__setitem__(i, value)) for i in range(3))

    def __iter__(self):
        return iter(self.v.tolist())

    def __add__(self, other):
        return Vector(self.v + other.v)

    def __sub__(self, other):
        return Vector(self.v - other.v)

    def __mul__(self, k):
        return Vector(self.v * k)

    def cross(self, other):
        return Vector(np.cross(self.v, other.v))

    def dot(self, other):
        return float(self.v @ other.v)

    def normalized(self):
        return Vector(self.v / (np.linalg.norm(self.v) or 1))


class Matrix:
    def __init__(self, m):
        self.m = np.array(m, float)

    @staticmethod
    def Translation(v):
        m = np.eye(4)
        m[:3, 3] = list(v)
        return Matrix(m)

    @staticmethod
    def Rotation(angle, _, axis):
        c, s = math.cos(angle), math.sin(angle)
        m = np.eye(4)
        i, j = {'X': (1, 2), 'Y': (2, 0), 'Z': (0, 1)}[axis]
        m[i, i] = m[j, j] = c
        m[j, i], m[i, j] = s, -s
        return Matrix(m)

    @staticmethod
    def Scale(factor, _, axis):
        a = np.array(axis, float)
        m = np.eye(4)
        m[:3, :3] += (factor - 1) * np.outer(a, a)
        return Matrix(m)

    def __matmul__(self, other):
        if isinstance(other, Matrix):
            return Matrix(self.m @ other.m)
        return Vector((self.m @ np.array([*other, 1.0]))[:3])


mathutils = types.ModuleType('mathutils')
mathutils.Vector, mathutils.Matrix = Vector, Matrix
tree = types.ModuleType('mathutils.bvhtree')
tree.BVHTree = MagicMock()
sys.modules.update({'mathutils': mathutils, 'mathutils.bvhtree': tree, 'bpy': MagicMock(), 'bmesh': MagicMock()})

import common  # noqa: E402
import kit  # noqa: E402
import wheels  # noqa: E402


class Mesh:
    def __init__(self, verts, faces, mats):
        self.verts, self.faces, self.mats = np.array([list(v) for v in verts], float).reshape(-1, 3), faces, mats
        for name in [mats] if isinstance(mats, str) else []:
            kit.MAT[name]

    def transform(self, matrix):
        self.verts = np.array([list(matrix @ v) for v in self.verts]).reshape(-1, 3)


class Item:
    def __init__(self, verts, faces, mats):
        self.data = Mesh(verts, faces, mats)


class Shell:
    """Keeps the raw cage and the outlines cut into it."""

    def __init__(self, verts, faces, sharp=(), mat='paint'):
        self.verts, self.faces = np.asarray(verts, float), faces
        self.obj = Item(verts, faces, mat)
        self.parts, self.cuts, self.coarse = [self.obj], [], None

    def note(self, solids, *materials):
        for name in materials:
            kit.MAT[name]
        for verts, _ in solids:
            v = np.asarray(verts, float)
            assert np.isfinite(v).all(), 'outline with NaN'
            self.cuts.append(v)

    def carve(self, solids, depth, floor='gap', wall='gap'):
        self.note(solids, floor, wall)

    def cut(self, solids, wall='under'):
        self.note(solids, wall)

    def hollow(self, thickness, box, mat='cabin'):
        self.note([box], mat)

    def slab(self, solids, outer, inner, mat):
        assert outer < inner, f'slab inside out: {outer} {inner}'
        self.note(solids, mat)

    def skin(self, solids, depth, mat):
        self.note(solids, mat)
        self.parts.append(Item([], [], mat))
        return self.parts[-1]

    def flush(self):
        pass

    def hit(self, axis, u, v, side=1):
        """Against the cage, so a few centimetres off the real surface."""
        iu, iv, iw = kit.AXES[axis]
        best = None
        for f in self.faces:
            for k in range(1, len(f) - 1):
                p = self.verts[[f[0], f[k], f[k + 1]]]
                a, b, c = p[:, [iu, iv]]
                d = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])
                if abs(d) < 1e-12:
                    continue
                s = ((u - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (v - a[1])) / d
                t = ((b[0] - a[0]) * (v - a[1]) - (u - a[0]) * (b[1] - a[1])) / d
                if s < -1e-9 or t < -1e-9 or s + t > 1 + 1e-9:
                    continue
                w = float(p[0, iw] + s * (p[1, iw] - p[0, iw]) + t * (p[2, iw] - p[0, iw]))
                if best is None or w * side > best * side:
                    best = w
        if best is None:
            raise ValueError(f'nothing at {axis} {u} {v}')
        normal = [0.0, 0.0, 0.0]
        normal[iw] = float(side)
        return Vector(kit._place(axis, (u, v), best)), Vector(normal)


def box(self, size, at, mat, bevel=0.0, seg=1, rot=None, mirror=False, taper=None):
    tx, ty = taper or (1, 1)
    verts = [(sx * size[0] / 2 * (tx if sz > 0 else 1), sy * size[1] / 2 * (ty if sz > 0 else 1), sz * size[2] / 2) for sz in (-1, 1) for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
    self.add(verts, [[3, 2, 1, 0], [4, 5, 6, 7], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]], mat, kit._matrix(at, rot), mirror)


def text(self, string, size, at, mat, rot=(math.pi / 2, 0, 0), bold=0.012):
    w = 0.32 * size * len(string)
    self.add([(-w, -size / 2, 0), (w, -size / 2, 0), (w, size / 2, 0), (-w, size / 2, 0)], [[0, 1, 2, 3]], mat, kit._matrix(at, rot))


def fake_subdivide(verts, faces, crease, level):
    return np.asarray(verts, float), faces, set()


kit._outward = lambda verts, faces: ([tuple(v) for v in verts], [list(f) for f in faces])
kit.subdivide = fake_subdivide
kit.Parts.box, kit.Parts.text = box, text
kit.Parts.ball = lambda self, size, at, mat, seg=12, mirror=False, rot=None: box(self, size, at, mat, rot=rot, mirror=mirror)
kit.Parts.object = lambda self: Item(self.verts, self.faces, list(self.mats))


def checked_loft(stations, lines, rear, front, *args, real=kit.loft, **options):
    """A sloping end moves its stations towards the middle. Where one overtakes the next the body folds, and booleans fail.
    A few centimetres survive, because subdivision smooths them away: truck and van have such places."""
    count = len(stations)
    for name, keys in lines:
        def moved(k):
            x, z = (kit.curve([(key[0], key[i]) for key in keys], stations[k]) for i in (1, 2))
            ends = ((k, rear, -1), (count - 1 - k, front, 1))
            return stations[k] + sum(sign * (1.0, 0.55, 0.12)[far] * shape(x, z) for far, shape, sign in ends if far < 3)
        for k in range(count - 1):
            if moved(k + 1) - moved(k) < -0.02:
                print(f'   FOLDED at {name}, stations {stations[k]} and {stations[k + 1]}: {moved(k + 1) - moved(k):.3f}')
    return real(stations, lines, rear, front, *args, **options)


for module in (kit, common):
    module.loft = checked_loft
    module.Shell = Shell
    module.drop_faces = lambda ob, material='DEL': ob
    module.fit = lambda objects, budget, name='': objects[0]
    module.triangles = lambda objects: sum(len(f) - 2 for ob in objects for f in ob.data.faces)


def draw(path, vehicle, objects, spec):
    from PIL import Image, ImageDraw
    scale, pad = 1500 / (spec['length'] + 0.6), 24
    half, tall = spec['length'] / 2 + 0.3, spec['height'] + 0.4
    height = int(tall * scale)
    img = Image.new('RGB', (1500 + int(3.4 * scale) + pad, height * 2 + pad), 'white')
    pen = ImageDraw.Draw(img)
    middle = 1500 + pad + 1.7 * scale
    views = {
        'side': lambda v: ((v[1] + half) * scale, height - v[2] * scale - 6),
        'rear': lambda v: (middle + v[0] * scale, height - v[2] * scale - 6),
        'top': lambda v: ((v[1] + half) * scale, height + pad + (1.7 - v[0]) * scale),
    }
    for name, at in views.items():
        for ob, colour in objects:
            v = ob.data.verts
            for f in ob.data.faces:
                if name == 'rear' and v[f][:, 1].mean() > -spec['length'] * 0.3:
                    continue
                pen.line([at(v[i]) for i in [*f, f[0]]], fill=colour)
    for s in vehicle.shells:
        for v in s.cuts:
            low = np.abs(v[:, 0]).min() if len(v) else 0
            kind = 'side' if np.ptp(v[:, 0]) > 5 or low > 0.2 and np.abs(v[:, 0]).max() > 5 else 'rear' if v[:, 1].min() < -8.9 else 'top' if v[:, 2].max() > 8.9 else None
            if kind:
                half_ = v[:len(v) // 2] - np.array([0, vehicle.origin, 0])
                # Outlines are in model space; the rest of the drawing stands on its wheels.
                half_[:, 2] = vehicle.clearance + (half_[:, 2] - vehicle.floor) * vehicle.stretch
                pen.line([views[kind](p) for p in [*half_, half_[0]]], fill='#e08020')
    for x in (0, 1500):
        pen.line([(x, height - 6), (x + 1500, height - 6)], fill='black')
    os.makedirs(os.path.dirname(path), exist_ok=True)
    img.save(path)


def main():
    import importlib
    sys.argv = [sys.argv[0], *[a for a in sys.argv[1:]]]
    source = open(os.path.join(HERE, 'build.py'), encoding='utf8').read()
    space = {}
    start = source.index('# Sizes, axles and tyres')
    exec(source[start:source.index('\ndef main()')], space)  # noqa: S102  SPECS without starting a build
    specs = space['SPECS']
    names = [a for a in sys.argv[1:] if a in specs] or list(specs)
    for name in wheels.DESIGNS:
        print(f'wheel {name}: {kit.triangles(wheels.design(name))} tris')
    for name in names:
        module = importlib.import_module(name)
        for lod in (0, 1, 2):
            spec = dict(specs[name], name=name)
            vehicle = module.build(spec, lod)
            objects, rolling = vehicle.objects()
            body = [(ob, '#3a6ea5') for ob in objects[:len(vehicle.shells)]]
            small = [(ob, '#444444') for ob in objects[len(vehicle.shells):]] + [(ob, '#b03030') for ob in rolling]
            every = np.concatenate([ob.data.verts for ob, _ in body + small if len(ob.data.verts)])
            low, high = every.min(0), every.max(0)
            limit = np.array([spec['width'] / 2 + 0.22, spec['length'] / 2 + 0.12, spec['height'] + 0.25])
            wide = np.maximum(np.abs(low), np.abs(high)) > limit
            note = f'  LARGER THAN ITS SPEC on {"".join(a for a, w in zip("xyz", wide) if w)}' if wide.any() else ''
            if low[2] < -0.001:
                note += f'  BELOW THE ROAD by {-low[2]:.3f}'
            print(f'{name} lod{lod}: small parts {kit.triangles([ob for ob, _ in small])} tris, {sum(len(s.cuts) for s in vehicle.shells)} cuts, {low.round(2)} {high.round(2)}{note}')
        if '--draw' in sys.argv:
            vehicle = module.build(dict(specs[name], name=name), 0)
            objects, _ = vehicle.objects()
            wheel = kit.Parts()
            for y, track, r, w, design in vehicle.axles:
                for side in (-1, 1):
                    wheels.far_wheel(wheel, (side * track / 2, y - vehicle.origin, r), design, w, r, 1, side)
            path = os.path.join(HERE, '..', '..', '..', 'shots', 'dryrun', f'{name}.png')
            draw(os.path.abspath(path), vehicle, [(ob, '#3a6ea5' if i < len(vehicle.shells) else '#888888') for i, ob in enumerate(objects)] + [(wheel.object(), '#b03030')], specs[name])


main()
