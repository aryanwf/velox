"""Pieces that several vehicles share. Lengths in metres, Blender axes (see kit.py)."""
import math

import numpy as np
from mathutils import Matrix, Vector

from wheels import DESIGNS, far_wheel
from kit import Parts, Shell, drop_faces, fit, loft, prism, rect, ribbon, rounded, triangles

FAR = 9.0


def sides(axis_outline, inner=0.25):
    """The same (y, z) outline cut into both flanks."""
    return [prism('x', axis_outline, inner, FAR), prism('x', axis_outline, -FAR, -inner)]


def side_line(path, width=0.007, inner=0.25, closed=False):
    return [ribbon('x', path, width, inner, FAR, closed), ribbon('x', path, width, -FAR, -inner, closed)]


def back(outline, depth=-0.6):
    return prism('y', outline, -FAR, depth)


def nose(outline, depth=0.6):
    return prism('y', outline, depth, FAR)


def above(outline, z=0.7):
    return prism('z', outline, z, FAR)


def back_line(path, width=0.007, depth=-0.6, closed=False):
    return ribbon('y', path, width, -FAR, depth, closed)


def nose_line(path, width=0.007, depth=0.6, closed=False):
    return ribbon('y', path, width, depth, FAR, closed)


def top_line(path, width=0.007, z=0.7, closed=False):
    return ribbon('z', path, width, z, FAR, closed)


def both(points):
    """Left and right copies of an (x, z) or (x, y) outline."""
    return [points, [(-u, v) for u, v in reversed(points)]]


def move_arches(lines, moves):
    """Slides the bulges over the wheels along the body: {old y: new y}. The glass house and bonnet lines stay."""
    low = ('sill', 'low', 'mid', 'shoulder')
    return [(name, [(moves.get(k[0], k[0]) if name in low else k[0], *k[1:]) for k in keys]) for name, keys in lines]


GLASS_TRIANGLES = 800


class Vehicle:
    """
    Bodies are drawn in model space, in which floor and roof have the round numbers of `model`. objects() lowers them
    onto the wheels. Everything that belongs to the road goes into `self.r`, in real heights.
    """
    def __init__(self, spec, lod):
        self.name, self.length, self.width = spec['name'], spec['length'], spec['width']
        self.floor, self.height = spec['model']
        self.clearance, self.top = spec['clearance'], spec['height']
        self.stretch = (self.top - self.clearance) / (self.height - self.floor)
        # Front and rear axle: (y, track, tyre radius, tyre width, wheel design).
        self.axles = spec['axles']
        # Triangles of the near model without its wheels.
        self.budget = spec.get('budget', 11000)
        # Where the origin of the model lies along the body, for a tractor that turns with its trailer.
        self.origin = spec.get('origin', 0.0)
        self.lod = lod
        self.near = lod == 0
        self.level = 2 if self.near else 1
        self.d, self.r = Parts(), Parts()
        self.shells, self.glass = [], []

    @property
    def bounds(self):
        return ((-self.width / 2, -self.length / 2, self.floor), (self.width / 2, self.length / 2, self.height))

    def shell(self, verts, faces, sharp=(), mat='paint'):
        s = Shell(verts, faces, sharp, mat)
        self.shells.append(s)
        return s

    def body(self, stations, lines, rear, front, boxy=False, **shape):
        """The main shell. A boxy one gets by with half the grid; its smooth normals still come from the round cage."""
        s = self.shell(*loft(stations, lines, rear, front, level=1 if boxy else self.level, **shape))
        if self.near and not boxy:
            s.coarse = Shell(*loft(stations, lines, rear, front, level=1, **shape))
        return s

    def window(self, shell, solids, lit=False, depth=0.007):
        """See-through glass in a hollow body up close, one opaque dark pane further away."""
        if self.near:
            shell.carve(solids, 0.12, 'DEL', 'rubber')
            pane = shell.skin(solids, depth, 'glass')
            shell.parts.remove(pane)
            self.glass.append(pane)
        else:
            shell.carve(solids, depth, 'glass_lit' if lit else 'glass', 'rubber')

    def cover(self, shell, solids, depth=0.003):
        """Clear lens over a lamp."""
        if self.near:
            pane = shell.skin(solids, depth, 'clear')
            shell.parts.remove(pane)
            self.glass.append(pane)

    def model(self, z):
        """Model height of a height above the road."""
        return self.floor + (z - self.clearance) / self.stretch

    def objects(self):
        """(body, wheels baked into the lower levels of detail)"""
        for s in self.shells:
            s.flush()
        out = [drop_faces(p) for s in self.shells for p in s.parts]
        small = [self.d.object()] if self.d.faces else []
        if self.near:
            loose = triangles(small) + (triangles([self.r.object()]) if self.r.faces else 0)
            if self.glass:
                self.glass = [fit(self.glass, GLASS_TRIANGLES, 'glass')]
            if out:
                out = [fit(out, max(4000, self.budget - GLASS_TRIANGLES - loose), 'body')]
            print(f'   small parts: {loose} tris', flush=True)
        out += small
        lower = Matrix.Translation((0, 0, self.clearance)) @ Matrix.Scale(self.stretch, 4, (0, 0, 1)) @ Matrix.Translation((0, 0, -self.floor))
        for ob in out + self.glass:
            ob.data.transform(lower)
        if self.r.faces:
            out.append(self.r.object())
        wheels = Parts()
        if not self.near:
            for y, track, r, w, name in self.axles:
                for side in (-1, 1):
                    far_wheel(wheels, (side * track / 2, y, r), name, w, r, self.lod, side)
        rolling = [wheels.object()] if wheels.faces else []
        if self.origin:
            for ob in out + self.glass + rolling:
                ob.data.transform(Matrix.Translation((0, -self.origin, 0)))
        return out, rolling

    # ---------- running gear ----------

    def arches(self, shell, gap=0.045, deep=0.5, lip=None, lip_width=0.03, axles=None):
        """Round wheel openings with a lip and an inner liner, so that nobody looks into the cabin through them."""
        for y, track, r, w, _ in axles or self.axles:
            big = r + gap
            seg = 18 if self.near else 9
            inner = self.width / 2 - deep
            arc = lambda q: [(y + math.cos(a) * q, self.model(r + math.sin(a) * q)) for a in np.linspace(-0.55, math.pi + 0.55, seg + 1)]
            down = self.floor - 0.3
            outline = [(y + big, down), *arc(big), (y - big, down)]
            if lip:
                path = [p for p in arc(big + lip_width / 2) if p[1] > self.floor - 0.01]
                shell.slab([ribbon('x', path, lip_width, inner, FAR), ribbon('x', path, lip_width, -FAR, -inner)], -0.010, 0.012, lip)
            shell.cut([prism('x', outline, inner, FAR), prism('x', outline, -FAR, -inner)])
            co, _ = shell.hit('x', y, self.model(r + big) + 0.02, 1)
            x0, x1 = inner - 0.004, co.x - 0.035
            rim = [p for p in arc(big + 0.003) if p[1] > self.floor - 0.02]
            verts = [(x, a, b) for a, b in rim for x in (x0, x1)]
            faces = []
            for i in range(len(rim) - 1):
                quad = [2 * i, 2 * i + 1, 2 * i + 3, 2 * i + 2]
                faces += [quad, quad[::-1]]
            wall = [2 * i for i in range(len(rim))]
            self.d.add(verts, [*faces, wall, wall[::-1]], 'under', None, True)

    def brakes(self, caliper='metal', drums=False):
        """Discs and calipers stand still, so they are part of the body."""
        if not self.near:
            return
        for k, (y, track, r, w, name) in enumerate(self.axles):
            rim = DESIGNS[name][2]
            x = track / 2 + w * 0.02
            if drums:
                continue
            q = rim * (0.78 if k == 0 else 0.72)
            self.r.lathe([(q, -0.012), (q, 0.012), (q * 0.55, 0.012), (q * 0.52, 0.004)], (x, y, r), 'brake_disc', 28, rot=(0, math.pi / 2, 0), mirror=True)
            back = -0.80 if k == 0 else 0.80
            for a in (-0.22, 0.22):
                t = math.pi / 2 + back * 1.5 + a
                self.r.box((0.050, q * 0.48, q * 0.30), (x + 0.004, y + math.cos(t) * q * 0.86, r + math.sin(t) * q * 0.86), caliper, 0.006, 1, rot=(t - math.pi / 2, 0, 0), mirror=True)

    def underbody(self, exhaust=((0.55, 0.26),), pipe=0.036, beam=True, tips='chrome'):
        """Silencer, pipes with hollow tips, rear axle and suspension arms, in road space."""
        d = self.r
        seg = 16 if self.near else 8
        tail = -self.length / 2
        y, track, r, w, _ = self.axles[1]
        low = self.clearance + 0.05
        d.box((track - w - 0.05, 0.10, 0.09), (0, y, r - 0.03), 'under', 0.02 if self.near else 0)
        if self.near:
            d.box((0.26, 0.30, 0.20), (0, y, r - 0.02), 'under', 0.05, 2)
            for sign in (1, -1):
                d.tube([(sign * (track / 2 - w / 2 - 0.02), y, r), (sign * 0.25, y + 0.45, low + 0.04)], 0.028, 'under', 6)
                d.tube([(sign * (track / 2 - w / 2 - 0.05), y, r), (sign * (track / 2 - w / 2 - 0.10), y, r + 0.30)], 0.035, 'under', 8)
        for x, z in exhaust:
            both_sides = x != 0
            d.box((0.42, 0.26, 0.15), (x * 0.75, tail + 0.42, z + 0.01), 'metal', 0.05 if self.near else 0, 2, mirror=both_sides)
            d.lathe([(pipe, -0.20), (pipe, 0.0), (pipe * 0.84, 0.0), (pipe * 0.80, -0.10), (0, -0.10)], (x, tail + 0.17, z), tips, seg, rot=(math.pi / 2, 0, 0), mirror=both_sides)

    # ---------- fittings ----------

    def plate(self, shell, z, y_axis=-1, width=0.46, height=0.115, x=0.0):
        """Recessed number plate with its lamps. The shader writes the number."""
        o = rect(x - width / 2 - 0.045, z - height / 2 - 0.03, x + width / 2 + 0.045, z + height / 2 + 0.04, 0.03)
        solid = back(o) if y_axis < 0 else nose(o)
        shell.carve([solid], 0.028, 'plastic', 'plastic')
        co, _ = shell.hit('y', x, z, y_axis)
        y = co.y - y_axis * 0.018
        self.d.box((width, 0.008, height), (x, y, z), 'plate', 0.003 if self.near else 0)
        if self.near:
            for sx in (-0.13, 0.13):
                self.d.box((0.05, 0.012, 0.010), (x + sx, y + y_axis * 0.012, z + height / 2 + 0.024), 'white')

    def handle(self, shell, y, z, length=0.2, mat='paint', height=0.026):
        """Grip standing proud of a scooped pocket."""
        if not self.near:
            shell.slab(sides(rect(y - length / 2, z - height / 2, y + length / 2, z + height / 2), 0.4), -0.004, 0.01, 'gap')
            return
        shell.carve(sides(rounded([(y - length / 2 - 0.012, z - 0.034), (y + length / 2 + 0.012, z - 0.034), (y + length / 2 + 0.012, z + 0.03), (y - length / 2 - 0.012, z + 0.03)], 0.025), 0.4), 0.016, 'plastic', 'plastic')
        shell.slab(sides(rect(y - length / 2, z - height / 2, y + length / 2, z + height / 2, 0.012), 0.4), -0.014, 0.001, mat)

    def mirror(self, shell, y, z, size=(0.17, 0.10, 0.12), reach=0.10, mat='paint'):
        """Door mirror: shell on a thin foot, glass facing back."""
        co, _ = shell.hit('x', y, z, 1)
        x = co.x + reach
        self.d.box((size[0], size[1], size[2]), (x, y, z + 0.055), mat, 0.03 if self.near else 0.02, 3 if self.near else 1, rot=(0.12, 0, -0.10), mirror=True, taper=(0.92, 0.8))
        self.d.box((size[0] * 0.86, 0.006, size[2] * 0.74), (x, y - size[1] / 2 - 0.002, z + 0.053), 'chrome', rot=(0.12, 0, -0.10), mirror=True)
        self.d.box((reach + 0.03, 0.06, 0.022), (co.x + reach / 2 - 0.02, y + 0.01, z - 0.002), 'plastic', 0.006 if self.near else 0, mirror=True, rot=(0, -0.2, 0))
        if self.near:
            self.d.box((0.006, 0.055, 0.012), (x + size[0] / 2, y + 0.02, z + 0.055), 'amber', mirror=True)

    def seat(self, x, y, z, mat='seat', mirror=False, width=0.46):
        lean = Matrix.Translation((x, y, z)) @ Matrix.Rotation(0.32, 4, 'X')
        for size, at, bevel in (((width, 0.13, 0.60), (0, 0, 0.36), 0.05), ((width * 0.55, 0.09, 0.17), (0, 0.0, 0.79), 0.035)):
            self.d.box(size, (0, 0, 0), mat, bevel, 2, rot=lean @ Matrix.Translation(at), mirror=mirror, taper=(0.86, 1))
        self.d.box((width, 0.48, 0.14), (x, y + 0.24, z + 0.05), mat, 0.04, 1, mirror=mirror)

    def driver(self, x, y, z):
        self.d.ball((0.17, 0.20, 0.24), (x, y + 0.02, z + 0.74), 'skin', 12)
        self.d.ball((0.185, 0.20, 0.20), (x, y - 0.005, z + 0.79), 'coat', 12)
        self.d.box((0.44, 0.22, 0.46), (x, y + 0.05, z + 0.36), 'coat', 0.09, 2, taper=(0.72, 0.8))
        for s in (-1, 1):
            self.d.tube([(x + s * 0.2, y + 0.05, z + 0.5), (x + s * 0.24, y + 0.22, z + 0.3), (x + s * 0.12, y + 0.48, z + 0.38)], 0.045, 'coat', 6)

    def dashboard(self, y, z, half, wheel_x=-0.36):
        self.d.box((half * 2, 0.34, 0.2), (0, y, z), 'cabin', 0.05, 2)
        self.d.box((0.26, 0.012, 0.13), (0, y - 0.20, z + 0.07), 'gloss', 0.004)
        ring = [(wheel_x + math.cos(a) * 0.18, y - 0.30 + math.sin(a) * 0.05, z + 0.06 + math.sin(a) * 0.17) for a in np.linspace(0, math.tau, 17)]
        self.d.tube(ring, 0.014, 'rubber', 5, caps=False)

    def wiper(self, shell, foot, tip, axis='z', side=1):
        """Arm and blade lying on the glass between two projected points."""
        if not self.near:
            return
        a, na = shell.hit(axis, *foot, side)
        b, nb = shell.hit(axis, *tip, side)
        path = []
        for t in np.linspace(0, 1, 5):
            u = [foot[i] + (tip[i] - foot[i]) * float(t) for i in (0, 1)]
            p, n = shell.hit(axis, *u, side)
            path.append(p + n * 0.012)
        self.d.tube(path, 0.006, 'rubber', 4)

    def cabin(self, front_y, z, x=0.37, rear_y=None, people=True, mat='seat', width=0.46):
        """Front seats, driver, dashboard and an optional rear bench."""
        if not self.near:
            return
        self.seat(x, front_y, z, mat, mirror=True, width=width)
        if people:
            self.driver(-x, front_y + 0.14, z + 0.06)
        if rear_y is not None:
            self.d.box((x * 2 + width, 0.14, 0.5), (0, rear_y, z + 0.33), mat, 0.05, 2, rot=(0.35, 0, 0))
            for s in (-1, 1):
                self.d.box((0.24, 0.08, 0.13), (s * x, rear_y - 0.12, z + 0.66), mat, 0.03, 2, rot=(0.35, 0, 0))


def dashes(u0, u1, v0, v1, count, gap=0.35):
    """A row of small rectangles between u0 and u1."""
    step = (u1 - u0) / count
    return [rect(u0 + step * (i + gap / 2), v0, u0 + step * (i + 1 - gap / 2), v1) for i in range(count)]
