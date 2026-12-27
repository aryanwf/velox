"""Roadside props. Plain Python. The front of everything faces -Y here, which is +Z in the file."""
import numpy as np

import glb
from solids import SNOW, Shape, lin, rot

ORANGE, BLACK, WHITE = lin(236, 92, 22), lin(24, 25, 28), lin(224, 226, 228)
TIMBER, TIMBER_DARK, STEEL, RUBBER = lin(132, 104, 76), lin(94, 74, 56), lin(140, 146, 152), lin(30, 30, 33)
YELLOW, RED, BLUE = lin(242, 184, 24), lin(196, 32, 28), lin(28, 66, 122)
STRAW, TARP = lin(196, 164, 92), lin(44, 78, 74)
EVENT = 'SKARNVIK'  # invented


def pole():
    s = Shape()
    bands = [(-0.5, 0.45, ORANGE), (0.45, 0.8, BLACK), (0.8, 1.25, ORANGE), (1.25, 1.6, BLACK), (1.6, 2.1, ORANGE)]
    for a, b, colour in bands:
        s.tube([(0, 0, a), (0, 0, b)], 0.034, colour, 8, (False, b > 2), rough=0.45)
    s.tube([(0, 0, 1.88), (0, 0, 1.98)], 0.037, WHITE, 8, (False, False), rough=0.25)
    s.ball((0, 0, 2.11), (0.05, 0.05, 0.045), SNOW, 1, rough=0.6, snow=1)
    return s


def fence():
    s, rng = Shape(), np.random.default_rng(3)
    for k, x in enumerate((-2 + 0.06, -0.66, 0.66)):
        s.tube([(x, 0, -0.5), (x + rng.uniform(-0.02, 0.02), rng.uniform(-0.02, 0.02), 1.22)], 0.062, TIMBER_DARK, 6, (False, True), rough=0.9)
        s.cap((x, 0, 1.21), (0.17, 0.17, 0.09), seed=k, nx=2, ny=2)
    for z in (0.42, 0.98):
        sag = rng.uniform(-0.03, 0.03, 2)
        s.tube([(-2.0, -0.08, z + 0.0), (0, -0.09, z + sag[0]), (2.0, -0.08, z)], np.array([[0.028, 0.055]] * 3), TIMBER, 5, rough=0.88, across=(0, 1, 0))
        for k, (x, w) in enumerate(((-1.25, 1.1), (0.2, 1.3), (1.4, 0.9))):
            s.cap((x, -0.085, z + 0.045), (w, 0.085, 0.055), seed=k + int(z * 100), nx=5, ny=2)
    s.tube([(-1.95, -0.05, 0.40), (0.62, -0.05, 0.95)], np.array([[0.02, 0.045]] * 2), TIMBER, 4, rough=0.9, across=(0, 1, 0))
    return s


def mesh_barrier():
    """Plastic net as real bands: 14 lines across, holes between them, so it needs no texture."""
    s, rng = Shape(), np.random.default_rng(4)
    for x in (-1.97, 0.0):
        s.tube([(x, 0.03, -0.5), (x, 0.03, 1.2)], 0.02, STEEL, 5, (False, True), rough=0.4)
    n = 9
    x = np.linspace(-2, 2, n)
    push = -0.05 * np.abs(np.sin(np.linspace(0, 2 * np.pi, n))) + rng.normal(0, 0.008, n)
    push[[0, -1]] = 0
    sag = -0.035 * np.abs(np.sin(np.linspace(0, 2 * np.pi, n)))
    for k, z in enumerate(np.linspace(0.12, 1.1, 8)):
        w = 0.05 if k in (0, 7) else 0.026
        lean = push * np.sin(np.pi * (0.15 + 0.7 * z / 1.1))
        p = np.concatenate([np.stack([x, lean, z + sag * z - w / 2], 1), np.stack([x, lean, z + sag * z + w / 2], 1)])
        i = np.arange(n - 1)
        tri = np.concatenate([np.stack([i, i + 1, i + 1 + n], 1), np.stack([i, i + 1 + n, i + n], 1)])
        s.add(p, np.concatenate([tri, tri[:, ::-1]]), ORANGE, rough=0.5, wind=0.35, nor=np.tile([0, -0.85, 0.5], (2 * n, 1)))
    for k in range(33):
        at = -1.94 + k * 0.121
        lean = np.interp(at, x, push)
        top = 1.1 + np.interp(at, x, sag) * 1.1
        s.quad([(at - 0.009, lean * 0.5, 0.12), (at + 0.009, lean * 0.5, 0.12), (at + 0.009, lean * 0.8, top), (at - 0.009, lean * 0.8, top)], ORANGE * 0.9, both=True, rough=0.5, wind=0.35)
    return s


def flag(s, base, height, colour, size=(0.62, 0.42), seed=0):
    x, y, z = base
    s.tube([(x, y, z), (x, y, z + height)], 0.014, WHITE * 0.8, 5, (False, True), rough=0.4)
    n = 5
    t = np.linspace(0, 1, n)
    wave = 0.07 * np.sin(t * 5 + seed) * t
    rows = [np.stack([x + t * size[0], y + wave, z + height - 0.03 - row * size[1] - 0.12 * t ** 2], 1) for row in (1, 0)]
    i = np.arange(n - 1)
    tri = np.concatenate([np.stack([i, i + 1, i + 1 + n], 1), np.stack([i, i + 1 + n, i + n], 1)])
    first = s.count
    s.add(np.concatenate(rows), np.concatenate([tri, tri[:, ::-1]]), colour, rough=0.8)
    s.mask[-1][:, 3] = np.tile(t, 2)
    return first


def marshal_post():
    s = Shape()
    legs = [(-1.35, -0.95), (1.35, -0.95), (-1.35, 0.95), (1.35, 0.95)]
    for x, y in legs:
        s.tube([(x, y, -0.3), (x, y, 2.1 if y < 0 else 1.95)], 0.028, STEEL, 5, (False, False), rough=0.4)
    # Tent roof with a ridge, back and side sheets.
    a, b, c, d = (-1.5, -1.1, 2.1), (1.5, -1.1, 2.1), (1.5, 1.1, 1.95), (-1.5, 1.1, 1.95)
    r0, r1 = (-1.5, -0.1, 2.62), (1.5, -0.1, 2.62)
    for q in ((a, b, r1, r0), (c, d, r0, r1)):
        s.quad(q, YELLOW, both=True, rough=0.65)
    s.add([a, r0, d], [(0, 1, 2), (2, 1, 0)], YELLOW * 0.9, rough=0.65)
    s.add([b, c, r1], [(0, 1, 2), (2, 1, 0)], YELLOW * 0.9, rough=0.65)
    s.quad([(-1.36, 0.97, 0.05), (1.36, 0.97, 0.05), (1.36, 0.97, 1.96), (-1.36, 0.97, 1.96)], TARP, both=True, rough=0.7)
    s.quad([(-1.37, 0.97, 0.05), (-1.37, -0.4, 0.05), (-1.37, -0.4, 2.02), (-1.37, 0.97, 1.96)], TARP * 0.9, both=True, rough=0.7)
    s.box((0, -1.12, 2.0), (3.0, 0.02, 0.24), WHITE, rough=0.6)
    s.text('MARSHAL', (0, -1.135, 2.0), 0.18, BLACK)
    # Snow on the roof, thicker towards the eaves.
    for y0, y1, z0, z1, seed in ((-0.98, -0.12, 2.17, 2.63, 1), (0.98, -0.08, 2.02, 2.63, 2)):
        rng = np.random.default_rng(seed)
        n = 7
        x = np.linspace(-1.42, 1.42, n)
        rows = []
        for f in (0.0, 0.12, 0.6, 1.0):
            lift = 0.0 if f == 0 else 0.10 * rng.uniform(0.6, 1.3, n)
            lift = lift * np.where((np.arange(n) % (n - 1)) == 0, 0.0, 1)
            rows.append(np.stack([x, np.full(n, y0 + (y1 - y0) * f) + (rng.uniform(-0.09, 0.09, n) if f == 0 else 0), z0 + (z1 - z0) * f + lift], 1))
        i, j = (g.ravel() for g in np.mgrid[0:3, 0:n - 1])
        k = i * n + j
        tri = np.concatenate([np.stack([k, k + 1, k + 1 + n], 1), np.stack([k, k + 1 + n, k + n], 1)])
        s.add(np.concatenate(rows), np.concatenate([tri, tri[:, ::-1]]), SNOW, rough=0.6, snow=1)
    s.box((0.1, -0.2, 0.74), (1.5, 0.62, 0.04), TIMBER, rough=0.7)
    for x in (-0.55, 0.75):
        s.box((x, -0.2, 0.36), (0.04, 0.55, 0.72), STEEL, skip='zZ', rough=0.4)
    s.box((0.45, -0.15, 0.86), (0.34, 0.24, 0.2), BLUE, skip='z', rough=0.6)
    s.box((-0.3, -0.2, 0.775), (0.22, 0.3, 0.03), WHITE, skip='z', rough=0.8)
    s.tube([(0.02, -0.25, 0.76), (0.02, -0.25, 1.02)], 0.045, RED, 7, (False, True), rough=0.4)
    s.box((-0.75, 0.55, 0.25), (0.5, 0.4, 0.5), ORANGE * 0.8, skip='z', rough=0.6)
    s.tube([(1.1, 0.6, 0), (1.1, 0.6, 0.5)], 0.075, RED, 8, (False, True), rough=0.35)
    flag(s, (1.55, -1.05, -0.3), 3.3, YELLOW)
    return s


def arrow(severity, left):
    """One, two or three chevrons: easy, medium and sharp bend."""
    s = Shape()
    width = 0.55 + 0.5 * severity
    height = 0.75
    z = 1.15
    back = (YELLOW, ORANGE, RED)[severity - 1]
    front = BLACK if severity < 3 else WHITE
    for x in (-width * 0.36, width * 0.36):
        s.box((x, 0.045, z / 2 - 0.15), (0.06, 0.05, z + 0.55), TIMBER_DARK, skip='z', rough=0.85)
    s.box((0, 0, z), (width, 0.03, height), back, rough=0.5)
    way = -1 if left else 1
    for k in range(severity):
        x = (k - (severity - 1) / 2) * 0.5
        w, h, t = 0.15, 0.27, 0.15
        tip = lambda y, off: np.array([x + way * (w - off), -0.0175, z + y])
        tail = lambda y, off: np.array([x - way * (w + off), -0.0175, z + y])
        for up in (1, -1):
            q = [tail(up * h, 0.0) + [way * -0.02, 0, 0], tail(up * h, 0.0) + [way * t, 0, 0], tip(0, -0.02) + [way * 0.02, 0, 0], tip(0, t)]
            s.quad(q if (up * way) < 0 else q[::-1], front, rough=0.5)
    s.cap((0, 0.0, z + height / 2 - 0.005), (width * 0.97, 0.10, 0.075), seed=severity + 5 * left, nx=4 + severity, ny=2)
    return s


def arch(words):
    """Inflatable arch: 12 m between the legs, 5.5 m free height."""
    s = Shape()
    thick, inner, clear = 0.62, 6.0, 5.55
    x, top = inner + thick, clear + thick
    path = [(-x, 0), (-x, 1.6), (-x, 3.2), (-x, 4.75), (-x + 0.12, 5.55), (-x + 0.62, top + 0.02), (-x + 1.6, top)]
    path += [(-2.6, top), (0, top)]
    path = path + [(-a, b) for a, b in path[-2::-1]]
    p = np.array([(a, 0, b) for a, b in path])
    sides = 10
    d = np.gradient(p, axis=0)
    d /= np.linalg.norm(d, axis=1, keepdims=True)
    a = (np.arange(sides) + 0.5) / sides * 2 * np.pi
    out = np.stack([d[:, 2], np.zeros(len(p)), -d[:, 0]], 1)
    ring = p[:, None] + out[:, None] * (np.cos(a)[None, :, None] * thick) + np.array([0, 1, 0]) * (np.sin(a)[None, :, None] * thick)
    k = np.arange(sides)
    for i in range(len(p) - 1):
        colour = BLUE if abs((p[i] + p[i + 1])[0]) / 2 < 5.2 else (WHITE if i % 2 else ORANGE)
        q = np.concatenate([ring[i], ring[i + 1]])
        m = (k + 1) % sides
        tri = np.concatenate([np.stack([k, m, m + sides], 1), np.stack([k, m + sides, k + sides], 1)])
        s.add(q, tri, colour, rough=0.42)
    for side in (-1, 1):
        s.box((side * (x + 0.26), 0, 0.12), (1.7, 1.7, 0.5), BLACK, skip='z', taper=0.85, rough=0.6)
        s.cap((side * (x + 0.3), -0.72, 0.36), (1.3, 0.3, 0.12), seed=3 + side, nx=3)
        for y in (-1, 1):
            s.tube([(side * (x + 0.3), y * 0.4, 4.9), (side * (x + 2.0), y * 2.2, 0)], 0.012, WHITE, 3, (False, False), rough=0.7)
    for face in (-1, 1):
        s.box((0, face * 0.66, top), (8.2, 0.05, 1.0), WHITE, rough=0.5)
        s.text(words, (0, face * 0.70, top), 0.86, BLACK, right=(-face, 0, 0), rough=0.5)
        for side in (-1, 1):
            s.text(EVENT[:4], (side * x, face * 0.66, 2.87), 0.29, BLUE, right=(-face, 0, 0), rough=0.5)
            s.text(EVENT[4:], (side * x, face * 0.66, 2.49), 0.29, BLUE, right=(-face, 0, 0), rough=0.5)
        # A backing plate for the lettering on the round leg.
        for side in (-1, 1):
            s.box((side * x, face * 0.63, 2.68), (1.02, 0.05, 1.05), WHITE, rough=0.5)
    s.cap((0, 0, top + thick - 0.05), (8.4, 0.7, 0.14), seed=8, nx=10, ny=2)
    return s


def tyres():
    s, rng = Shape(), np.random.default_rng(12)
    n = 10
    a = np.arange(n) / n * 2 * np.pi
    profile = [(0.20, 0.02), (0.29, 0.0), (0.33, 0.05), (0.33, 0.16), (0.29, 0.21), (0.20, 0.19)]
    for level in range(4):
        x, y = rng.uniform(-0.03, 0.03, 2)
        colour = WHITE * 0.8 if level == 2 else RUBBER
        ring = np.array([[(x + r * np.cos(t), y + r * np.sin(t), z + level * 0.212) for t in a + level] for r, z in profile]).reshape(-1, 3)
        k, m = np.arange(n), (np.arange(n) + 1) % n
        tri = np.concatenate([np.concatenate([np.stack([i * n + k, i * n + m, i * n + n + m], 1), np.stack([i * n + k, i * n + n + m, i * n + n + k], 1)]) for i in range(5)])
        s.add(ring, tri, colour, rough=0.85)
    top = 4 * 0.212
    s.ball((0, 0, top - 0.05), (0.30, 0.30, 0.13), SNOW, 1, rough=0.6, snow=1)
    s.tube([(0, 0, 0.02), (0, 0, top - 0.1)], 0.2, BLACK, 8, (False, True), rough=0.9)
    return s


def bale():
    s, rng = Shape(), np.random.default_rng(13)
    nx, ny, nz = 5, 3, 3
    size = np.array([1.1, 0.5, 0.45])
    for axis, sign in ((0, 1), (0, -1), (1, 1), (1, -1), (2, 1)):
        u, v = [k for k in range(3) if k != axis]
        cu, cv = (nx, ny, nz)[u], (nx, ny, nz)[v]
        g = np.array([[i / cu, j / cv] for i in range(cu + 1) for j in range(cv + 1)])
        p = np.zeros((len(g), 3))
        p[:, u], p[:, v], p[:, axis] = g[:, 0] - 0.5, g[:, 1] - 0.5, sign * 0.5
        # The same corner always moves the same way, so the faces stay joined.
        wob = np.sin(p @ np.array([[31, 17, 23], [13, 37, 19], [29, 11, 41]]).T * 3) * 0.013
        pos = p * size * (1 - 0.05 * (np.abs(p) > 0.49).sum(1, keepdims=True)) + wob + [0, 0, size[2] / 2]
        tri = []
        for i in range(cu):
            for j in range(cv):
                c = i * (cv + 1) + j
                tri += [(c, c + cv + 1, c + cv + 2), (c, c + cv + 2, c + 1)]
        tri = np.array(tri)
        if (sign > 0) == (axis == 1):
            tri = tri[:, ::-1]
        s.add(pos, tri, STRAW * rng.uniform(0.72, 1.15, (len(pos), 1)), rough=0.95)
    for x in (-0.28, 0.28):
        s.box((x, 0, size[2] / 2 + 0.003), (0.018, size[1] * 0.93, size[2] * 0.945), lin(200, 70, 40), skip='zxX', rough=0.6)
    s.cap((0, 0, size[2] * 0.955), (1.02, 0.45, 0.10), seed=14, nx=6, ny=3)
    for k in range(14):  # loose stalks
        a = rng.uniform(0, 6.28)
        q = np.array([np.cos(a) * 0.52, np.sin(a) * 0.24, rng.uniform(0.03, 0.4)])
        d = np.array([np.cos(a) * 0.12, np.sin(a) * 0.12, rng.uniform(-0.08, 0.06)])
        s.quad([q, q + d, q + d + [0, 0, 0.008], q + [0, 0, 0.012]], STRAW * 1.1, both=True, rough=0.9)
    return s


def tape():
    """Course tape on two stakes, 4 m; the next section starts where this one ends."""
    s = Shape()
    for x in (-2.0, 0.0):
        s.box((x, 0, 0.35), (0.035, 0.035, 1.7), TIMBER, skip='z', rough=0.85)
        s.cap((x, 0, 1.195), (0.06, 0.06, 0.03), seed=int(x + 3), nx=2, ny=2)
    for start in (-2.0, 0.0):
        n = 11
        t = np.linspace(0, 1, n)
        z = 1.0 - 0.10 * 4 * t * (1 - t)
        twist = 0.012 * np.sin(t * 9 + start)
        for i in range(n - 1):
            colour = RED if i % 2 else WHITE
            p = [(start + 2 * t[i], twist[i] - 0.02, z[i] - 0.035), (start + 2 * t[i + 1], twist[i + 1] - 0.02, z[i + 1] - 0.035),
                 (start + 2 * t[i + 1], -twist[i + 1] - 0.02, z[i + 1] + 0.035), (start + 2 * t[i], -twist[i] - 0.02, z[i] + 0.035)]
            s.quad(p, colour, both=True, rough=0.4)
            w = 4 * t * (1 - t)
            s.mask[-1][:, 3] = [w[i], w[i + 1], w[i + 1], w[i]]
    return s


def hut():
    s = Shape()
    wall, trim = lin(120, 42, 34), lin(214, 210, 200)
    s.box((0, 0, 0.08), (2.7, 2.1, 0.36), TIMBER_DARK, skip='z', rough=0.9)
    s.box((0, 0, 1.3), (2.5, 1.9, 2.1), wall, skip='zZ', rough=0.85)
    for k in range(1, 8):  # shadow lines between the boards
        z = 0.26 + k * 0.262
        s.box((0, 0, z), (2.515, 1.915, 0.018), wall * 0.35, skip='zZ', rough=0.95)
    for x in (-1.25, 1.25):
        for y in (-0.95, 0.95):
            s.box((x, y, 1.3), (0.1, 0.1, 2.12), trim, skip='zZ', rough=0.8)
    ridge, eave, over = 2.95, 2.25, 0.25
    for side in (-1, 1):
        s.add([(side * 1.25, -0.95, 2.35), (side * 1.25, 0.95, 2.35), (side * 1.25, 0, ridge - 0.05)], [(0, 1, 2) if side > 0 else (2, 1, 0)], wall * 0.9, rough=0.85)
        e, r = np.array([0, side * 1.25, eave]), np.array([0, 0, ridge])
        q = [e + [-1.25 - over, 0, 0], e + [1.25 + over, 0, 0], r + [1.25 + over, 0, 0], r + [-1.25 - over, 0, 0]]
        s.quad(q if side < 0 else q[::-1], TIMBER_DARK, both=True, rough=0.9)
        rng, n = np.random.default_rng(20 + side), 8
        x = np.linspace(-1.5, 1.5, n)
        rows = []
        for f, lift in ((-0.05, 0.0), (0.0, 0.17), (0.5, 0.2), (1.0, 0.17)):
            p = np.tile(e + (r - e) * f, (n, 1))
            p[:, 0] = x
            p[:, 2] += lift * rng.uniform(0.8, 1.15, n) if f < 1 else lift
            p[[0, -1], 2] -= lift * 0.7
            rows.append(p)
        i, j = (g.ravel() for g in np.mgrid[0:3, 0:n - 1])
        k = i * n + j
        tri = np.concatenate([np.stack([k, k + 1, k + 1 + n], 1), np.stack([k, k + 1 + n, k + n], 1)])
        s.add(np.concatenate(rows), np.concatenate([tri, tri[:, ::-1]]), SNOW, rough=0.6, snow=1)
    # Hatch with a counter, a door, a sign, a clock and a chimney.
    s.box((-0.35, -0.965, 1.5), (1.3, 0.04, 0.8), trim, rough=0.8)
    s.box((-0.35, -0.985, 1.5), (1.14, 0.02, 0.64), lin(28, 30, 36), rough=0.15)
    s.box((-0.35, -1.1, 1.08), (1.4, 0.3, 0.05), TIMBER, rough=0.8)
    s.cap((-0.35, -1.12, 1.105), (1.3, 0.24, 0.05), seed=22, nx=5)
    s.box((0.8, -0.965, 1.2), (0.62, 0.04, 1.75), lin(70, 84, 88), rough=0.7)
    s.box((1.02, -1.0, 1.15), (0.04, 0.05, 0.12), STEEL, rough=0.3)
    s.box((-0.35, -0.99, 2.03), (1.3, 0.05, 0.26), WHITE, rough=0.6)
    s.text('TIMING', (-0.35, -1.02, 2.03), 0.19, BLACK, rough=0.6)
    s.tube([(0.7, 0.45, 2.5), (0.7, 0.45, 3.25)], 0.08, STEEL * 0.5, 7, (False, True), rough=0.5)
    s.ball((0.7, 0.45, 3.26), (0.12, 0.12, 0.06), SNOW, 1, rough=0.6, snow=1)
    s.tube([(-1.2, 0.8, 2.2), (-1.2, 0.8, 4.2)], 0.014, STEEL, 4, (False, True), rough=0.4)
    s.box((1.29, 0.2, 1.5), (0.03, 0.6, 0.6), trim, rough=0.8)
    s.box((1.31, 0.2, 1.5), (0.02, 0.48, 0.48), lin(30, 34, 42), rough=0.15)
    return s


def snowmobile():
    """The nose is at -Y, like the front of everything else."""
    s = Shape()
    body, dark = ORANGE, lin(34, 36, 40)
    # Hull lofted from sections (y, half width, bottom, top), nose first.
    sections = [(-1.32, 0.10, 0.36, 0.46), (-1.15, 0.30, 0.30, 0.62), (-0.80, 0.42, 0.28, 0.82), (-0.42, 0.40, 0.28, 0.93), (-0.12, 0.26, 0.34, 0.80), (0.1, 0.22, 0.38, 0.68)]
    rings = []
    for y, w, lo, hi in sections:
        m = (lo + hi) / 2
        rings.append([(-w * 0.75, y, lo), (w * 0.75, y, lo), (w, y, m), (w * 0.62, y, hi - 0.03), (0, y, hi), (-w * 0.62, y, hi - 0.03), (-w, y, m)])
    p = np.array(rings).reshape(-1, 3)
    n = 7
    k, m = np.arange(n), (np.arange(n) + 1) % n
    for i in range(len(sections) - 1):
        q = p[i * n:(i + 2) * n]
        tri = np.concatenate([np.stack([k, m + n, m], 1), np.stack([k, k + n, m + n], 1)])
        lower = (k == 0) | (k == 1) | (k == 6)
        both = np.concatenate([lower, lower])
        s.add(q, tri[~both], body, rough=0.32)
        s.add(q, tri[both], dark, rough=0.5)
    s.add(p[:n], [(0, i, i + 1) for i in range(1, n - 1)], body, rough=0.32)
    s.add(p[-n:], [(0, i + 1, i) for i in range(1, n - 1)], dark, rough=0.5)
    # Seat, tunnel, track.
    s.tube([(0, -0.05, 0.70), (0, 0.25, 0.72), (0, 0.85, 0.74), (0, 1.22, 0.80)], np.array([[0.15, 0.09], [0.19, 0.11], [0.19, 0.12], [0.15, 0.09]]), dark, 8, rough=0.75, across=(1, 0, 0))
    s.box((0, 0.65, 0.50), (0.44, 1.5, 0.22), STEEL * 0.6, rough=0.4)
    s.box((0, 1.42, 0.42), (0.42, 0.05, 0.32), dark, turn=rot(x=-20), rough=0.7)
    loop = [(-0.25, 0.30), (0.0, 0.08), (0.35, 0.02), (1.1, 0.02), (1.34, 0.12), (1.36, 0.30), (1.15, 0.42), (0.0, 0.42)]
    for i in range(len(loop)):
        (y0, z0), (y1, z1) = loop[i], loop[(i + 1) % len(loop)]
        s.quad([(-0.2, y0, z0), (0.2, y0, z0), (0.2, y1, z1), (-0.2, y1, z1)], RUBBER, both=True, rough=0.9)
    for side in (-1, 1):
        s.add([(side * 0.2, y, z) for y, z in loop], [(0, i, i + 1) if side > 0 else (0, i + 1, i) for i in range(1, 7)], RUBBER * 0.8, rough=0.9)
        s.box((side * 0.36, 0.35, 0.36), (0.22, 1.0, 0.03), dark, rough=0.7)
        # Skis with curled tips.
        ski = [(side * 0.47, -1.62, 0.24), (side * 0.47, -1.48, 0.09), (side * 0.47, -1.25, 0.03), (side * 0.47, -0.45, 0.03)]
        s.tube(ski, np.array([[0.05, 0.012], [0.07, 0.014], [0.075, 0.016], [0.07, 0.014]]), dark, 4, rough=0.5, across=(1, 0, 0))
        s.tube([(side * 0.30, -0.80, 0.42), (side * 0.47, -0.92, 0.05)], 0.028, STEEL, 5, (False, False), rough=0.35)
        s.box((side * 0.2, -1.235, 0.52), (0.16, 0.05, 0.07), lin(250, 244, 220), turn=rot(x=35, z=side * 18), rough=0.15)
        s.tube([(0, -0.28, 0.98), (side * 0.36, -0.12, 1.02)], 0.018, dark, 5, rough=0.5)
        s.tube([(side * 0.25, -0.18, 1.01), (side * 0.38, -0.11, 1.022)], 0.026, RUBBER, 5, rough=0.8)
    s.tube([(0, -0.40, 0.85), (0, -0.28, 0.99)], 0.04, dark, 5, (False, True), rough=0.6)
    # Low screen.
    s.add([(-0.30, -0.62, 0.86), (0.30, -0.62, 0.86), (0.24, -0.44, 1.14), (-0.24, -0.44, 1.14), (0, -0.72, 0.88), (0, -0.52, 1.17)],
          [(0, 4, 5), (0, 5, 3), (4, 1, 2), (4, 2, 5), (5, 4, 0), (3, 5, 0), (2, 1, 4), (5, 2, 4)], lin(40, 46, 54), rough=0.12)
    s.text('17', (0.0, -0.82, 0.845), 0.2, WHITE, up=(0, 0.95, 0.3), rough=0.4)
    s.cap((0, 0.62, 0.84), (0.30, 0.95, 0.075), seed=31, nx=2, ny=5)
    s.cap((0, 1.25, 0.62), (0.4, 0.28, 0.07), seed=32, nx=3, ny=2)
    return s


def main():
    props = {
        'marker_pole': pole(), 'fence': fence(), 'mesh_barrier': mesh_barrier(), 'marshal_post': marshal_post(),
        **{f'arrow_{"left" if left else "right"}_{n}': arrow(n, left) for left in (True, False) for n in (1, 2, 3)},
        'arch_start': arch('START'), 'arch_finish': arch('FINISH'), 'tyre_stack': tyres(), 'straw_bale': bale(),
        'course_tape': tape(), 'timing_hut': hut(), 'snowmobile': snowmobile(),
    }
    meshes = {k: glb.weld(s.finish()) for k, s in props.items()}
    for k, m in meshes.items():
        print(f'{k}: {len(m["tri"])} triangles, size {np.ptp(m["pos"], axis=0).round(2)}', flush=True)
    glb.write('roadside.glb', meshes)


if __name__ == '__main__':
    main()
