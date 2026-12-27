"""A car body as one lofted skin: stations along the car, columns from the centre line out and down to the sill."""
import math

import bmesh

import carlib as c

TAU = math.tau


class Shell:
    """zs: stations from nose to tail. cols: per column the x and y at each station. bow: how far the ends curve back at x = .9."""

    def __init__(self, zs, cols, bow, edge=4, power=2):
        self.zs, self.cols, self.bow, self.edge, self.power = zs, cols, bow, edge, power

    def rows(self):
        return [[(xs[i], ys[i], z + self.bow.get(i, 0) * (xs[i] / .9) ** self.power) for xs, ys in self.cols] for i, z in enumerate(self.zs)]

    def end_z(self, end, x):
        """Where the front (-1) or rear (1) edge is at a distance from the centre line."""
        i = 0 if end < 0 else len(self.zs) - 1
        return self.zs[i] + self.bow.get(i, 0) * (abs(x) / .9) ** self.power

    def at(self, table, z):
        zs = self.zs
        for k in range(len(zs) - 1):
            if z <= zs[k + 1]:
                t = max(0, (z - zs[k]) / (zs[k + 1] - zs[k]))
                return table[k] + (table[k + 1] - table[k]) * t
        return table[-1]

    def side_x(self, y, z):
        """Half width at a height, from the shoulder down."""
        line = [(self.at(ys, z), self.at(xs, z)) for xs, ys in self.cols[self.edge:]]
        for (y0, x0), (y1, x1) in zip(line, line[1:]):
            if y >= y1:
                return x0 + (x1 - x0) * min(1, max(0, (y0 - y) / (y0 - y1)))
        return line[-1][1]

    def end_height(self, end, x):
        """Height of the upper edge at the first or last station."""
        k = 0 if end < 0 else -1
        line = [(xs[k], ys[k]) for xs, ys in self.cols[:self.edge + 2]]
        x = abs(x)
        for (x0, y0), (x1, y1) in zip(line, line[1:]):
            if x <= x1:
                return y0 + (y1 - y0) * (x - x0) / (x1 - x0)
        return line[-1][1]


def follow(name, points, section, side, zone, part="body"):
    """A thin section swept along points (y, z, x, up_y, up_z): lips that follow the body. section: (up, outwards)."""
    bm = bmesh.new()
    rings = [[bm.verts.new(c.G(side * (x + out), y + up * uy, z + up * uz)) for up, out in section] for y, z, x, uy, uz in points]
    for p, q in zip(rings, rings[1:]):
        for m in range(len(section) - 1):
            bm.faces.new((p[m], p[m + 1], q[m + 1], q[m]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    c.flip_to(bm, (side, 0, 0))
    return c.new_object(name, bm, zone, part)
