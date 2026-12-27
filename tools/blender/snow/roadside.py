"""Roadside props. Plain Python. The front of everything faces -Y here, which is +Z in the file."""
import numpy as np

import glb
import identity
from solids import SNOW, Shape, lin, rot

TEAL, INK, CREAM = lin(18, 112, 118), lin(26, 32, 38), lin(232, 224, 204)
TIMBER, TIMBER_DARK, STEEL, RUBBER = lin(132, 104, 76), lin(94, 74, 56), lin(140, 146, 152), lin(30, 30, 33)
MUSTARD, SLATE = lin(224, 166, 38), lin(40, 62, 80)
STRAW, TARP = lin(196, 164, 92), lin(44, 78, 74)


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


def flag(s, base, height, colour, size=(0.62, 0.42), seed=0):
    x, y, z = base
    s.tube([(x, y, z), (x, y, z + height)], 0.014, CREAM * 0.8, 5, (False, True), rough=0.4)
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
        s.quad(q, MUSTARD, both=True, rough=0.65)
    s.add([a, r0, d], [(0, 1, 2), (2, 1, 0)], MUSTARD * 0.9, rough=0.65)
    s.add([b, c, r1], [(0, 1, 2), (2, 1, 0)], MUSTARD * 0.9, rough=0.65)
    s.quad([(-1.36, 0.97, 0.05), (1.36, 0.97, 0.05), (1.36, 0.97, 1.96), (-1.36, 0.97, 1.96)], TARP, both=True, rough=0.7)
    s.quad([(-1.37, 0.97, 0.05), (-1.37, -0.4, 0.05), (-1.37, -0.4, 2.02), (-1.37, 0.97, 1.96)], TARP * 0.9, both=True, rough=0.7)
    s.box((0, -1.12, 2.0), (3.0, 0.02, 0.24), CREAM, rough=0.6)
    s.text('MARSHAL', (0, -1.135, 2.0), 0.18, INK)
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
    s.box((0.45, -0.15, 0.86), (0.34, 0.24, 0.2), SLATE, skip='z', rough=0.6)
    s.box((-0.3, -0.2, 0.775), (0.22, 0.3, 0.03), CREAM, skip='z', rough=0.8)
    s.tube([(0.02, -0.25, 0.76), (0.02, -0.25, 1.02)], 0.045, TEAL, 7, (False, True), rough=0.4)
    s.box((-0.75, 0.55, 0.25), (0.5, 0.4, 0.5), TEAL * 0.8, skip='z', rough=0.6)
    s.tube([(1.1, 0.6, 0), (1.1, 0.6, 0.5)], 0.075, TEAL, 8, (False, True), rough=0.35)
    flag(s, (1.55, -1.05, -0.3), 3.3, MUSTARD)
    return s


def arrow(severity, left):
    """One, two or three chevrons: easy, medium and sharp bend."""
    s = Shape()
    width = 0.55 + 0.5 * severity
    height = 0.75
    z = 1.15
    # The same bright board for all, because it has to be read in the shade as well; the frame tells how sharp.
    back, front = MUSTARD, INK
    if severity > 1:
        s.box((0, 0.025, z), (width + 0.2, 0.025, height + 0.2), TEAL if severity == 2 else CREAM, rough=0.5)
        if severity == 3:
            s.box((0, 0.04, z), (width + 0.34, 0.02, height + 0.34), INK, rough=0.5)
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
            colour = TEAL if i % 2 else CREAM
            p = [(start + 2 * t[i], twist[i] - 0.02, z[i] - 0.035), (start + 2 * t[i + 1], twist[i + 1] - 0.02, z[i + 1] - 0.035),
                 (start + 2 * t[i + 1], -twist[i + 1] - 0.02, z[i + 1] + 0.035), (start + 2 * t[i], -twist[i] - 0.02, z[i] + 0.035)]
            s.quad(p, colour, both=True, rough=0.4)
            w = 4 * t * (1 - t)
            s.mask[-1][:, 3] = [w[i], w[i + 1], w[i + 1], w[i]]
    return s


def snowmobile():
    """The nose is at -Y, like the front of everything else."""
    s = Shape()
    body, dark = TEAL, lin(34, 36, 40)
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
    s.text('17', (0.0, -0.82, 0.845), 0.2, CREAM, up=(0, 0.95, 0.3), rough=0.4)
    s.cap((0, 0.62, 0.84), (0.30, 0.95, 0.075), seed=31, nx=2, ny=5)
    s.cap((0, 1.25, 0.62), (0.4, 0.28, 0.07), seed=32, nx=3, ny=2)
    return s


def main():
    props = {
        'fence': fence(), 'marshal_post': marshal_post(), 'straw_bale': bale(), 'course_tape': tape(), 'snowmobile': snowmobile(),
        **{f'arrow_{"left" if left else "right"}_{n}': arrow(n, left) for left in (True, False) for n in (1, 2, 3)},
        **identity.models(),
    }
    meshes = {k: glb.weld(s.finish()) for k, s in props.items()}
    for k, m in meshes.items():
        print(f'{k}: {len(m["tri"])} triangles, size {np.ptp(m["pos"], axis=0).round(2)}', flush=True)
    glb.write('roadside.glb', meshes)


if __name__ == '__main__':
    main()
