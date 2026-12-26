"""Pieces that several vehicles share. Lengths in metres, Blender axes (see kit.py)."""
import math

import numpy as np
from mathutils import Matrix, Vector

from kit import Parts, Shell, drop_faces, prism, rect, ribbon, rounded, thin_panels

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


class Vehicle:
    def __init__(self, spec, lod):
        self.name, self.length, self.width, self.height, self.floor = (spec[k] for k in ('name', 'length', 'width', 'height', 'hover'))
        self.pods = spec['pods']
        self.lod = lod
        self.near = lod == 0
        self.level = 2 if self.near else 1
        self.d = Parts()
        self.shells, self.glass = [], []

    @property
    def bounds(self):
        return ((-self.width / 2, -self.length / 2, self.floor), (self.width / 2, self.length / 2, self.height))

    def shell(self, verts, faces, sharp=(), mat='paint'):
        s = Shell(verts, faces, sharp, mat)
        self.shells.append(s)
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

    def objects(self):
        for s in self.shells:
            s.flush()
        out = [drop_faces(p) for s in self.shells for p in s.parts]
        if self.near:
            out = [thin_panels(out)]
        if self.d.faces:
            out.append(self.d.object())
        return out

    # ---------- hover gear ----------

    def arches(self, shell, half, top, deep=0.5, lip=None, lip_width=0.035, radius=0.24, below=0.05):
        """Pod wells: rounded openings in the flanks, open downwards."""
        for y in sorted({p[1] for p in self.pods}):
            base = self.floor - below
            w = half
            outline = rounded([(y - w, base), (y + w, base), (y + w * 0.93, top), (y - w * 0.93, top)], [0, 0, radius, radius], 5 if self.near else 3)
            inner = self.width / 2 - deep
            if lip:
                path = rounded([(y - w - lip_width / 2, base), (y - w * 0.93 - lip_width / 2, top + lip_width / 2), (y + w * 0.93 + lip_width / 2, top + lip_width / 2), (y + w + lip_width / 2, base)],
                               [0, radius, radius, 0], 5 if self.near else 3)
                shell.slab([ribbon('x', path, lip_width, inner, FAR), ribbon('x', path, lip_width, -FAR, -inner)], -0.010, 0.012, lip)
            shell.cut([prism('x', outline, inner, FAR), prism('x', outline, -FAR, -inner)])

    def hover_pods(self, radius, height=0.24, bottom=0.17):
        """Finned turbine drums with a dashed light ring on the lower rim."""
        limit = self.width / 2 - 0.012
        seg = 20 if self.near else 14
        for px, py, _ in self.pods:
            if px < 0:
                continue
            x = min(px, limit - radius)
            z0, z1 = bottom, bottom + height
            r = radius
            at = (x, py, 0)
            if self.lod == 2:
                self.d.lathe([(0, z0), (r, z0 + 0.03), (r, z1), (0, z1)], at, 'under', 10, mirror=True)
                self.d.lathe([(r * 0.99, z0 + 0.0), (r * 1.01, z0 + 0.035)], at, 'pod', 10, mirror=True)
                continue
            if self.lod == 1:
                self.d.lathe([(r * 0.62, z1 + 0.05), (r, z1), (r, z1 - 0.05), (r * 0.88, z1 - 0.07), (r * 0.88, z0 + 0.07), (r, z0 + 0.055), (r * 0.95, z0), (0, z0 + 0.02)], at, 'under', 12, mirror=True)
            # Housing: top cap, waisted drum, lower rim that carries the lights.
            else:
                self.d.lathe([(0, z1 + 0.10), (r * 0.45, z1 + 0.10), (r * 0.62, z1), (r, z1 - 0.01), (r, z1 - 0.055),
                            (r * 0.88, z1 - 0.07), (r * 0.88, z0 + 0.075), (r, z0 + 0.06), (r, z0 + 0.02), (r * 0.95, z0), (r * 0.80, z0),
                            (r * 0.74, z0 + 0.045), (0, z0 + 0.05)], at, 'metal' if self.near else 'under', seg, mirror=True)
            # Yoke: two arms from the well down to the hub.
            for sy in (-1, 1):
                self.d.box((r * 0.5, 0.07, 0.05), (x - r * 0.30, py + sy * r * 0.52, z1 + 0.055), 'plastic', 0.012 if self.near else 0, rot=(sy * -0.5, 0, 0), mirror=True)
            fins = 22 if self.near else 0
            for i in range(fins):
                a = math.tau * (i + 0.5) / fins
                self.d.box((0.012, r * 0.13, height - 0.12), (x + math.cos(a) * r * 0.94, py + math.sin(a) * r * 0.94, (z0 + z1) / 2 + 0.003), 'plastic',
                           rot=(0, 0, a + math.pi / 2), mirror=True)
            dashes = 16
            for i in range(dashes):
                a0 = math.tau * i / dashes
                self.d.lathe([(r * 1.004, z0 + 0.024), (r * 1.012, z0 + 0.04), (r * 1.004, z0 + 0.056)], at, 'pod', 2 if self.near else 1, mirror=True,
                             start=a0, sweep=math.tau / dashes * 0.62)
            self.d.lathe([(r * 0.76, z0 + 0.012), (r * 0.70, z0 + 0.012)], at, 'pod', seg, mirror=True)
            if self.near:
                for i in range(9):
                    a = math.tau * i / 9
                    self.d.box((r * 0.5, 0.03, 0.006), (x + math.cos(a) * r * 0.48, py + math.sin(a) * r * 0.48, z0 + 0.03), 'alu', rot=(0.5, 0, a), mirror=True)

    # ---------- fittings ----------

    def plate(self, shell, z, text, y_axis=-1, width=0.46, height=0.115, x=0.0):
        """Recessed number plate with its lamps."""
        o = rect(x - width / 2 - 0.045, z - height / 2 - 0.03, x + width / 2 + 0.045, z + height / 2 + 0.04, 0.03)
        solid = back(o) if y_axis < 0 else nose(o)
        shell.carve([solid], 0.028, 'plastic', 'plastic')
        co, _ = shell.hit('y', x, z, y_axis)
        y = co.y - y_axis * 0.018
        self.d.box((width, 0.008, height), (x, y, z), 'plate', 0.003 if self.near else 0)
        if self.near:
            rot = (math.pi / 2, 0, 0) if y_axis < 0 else (math.pi / 2, 0, math.pi)
            self.d.text(text, height * 0.86, (x, y + y_axis * 0.006, z - 0.006), 'ink', rot)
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
