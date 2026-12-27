"""What gives the Frozen Lake Stage its own face: timber, cream, teal and mustard. Plain Python. The front faces -Y."""
import numpy as np

from fronds import unit
from solids import SNOW, Shape, lin, rot

LOG, LOG_DARK, LOG_CUT = lin(96, 72, 52), lin(58, 45, 36), lin(176, 142, 100)
CREAM, TEAL, MUSTARD, INK = lin(232, 224, 204), lin(18, 112, 118), lin(224, 166, 38), lin(26, 32, 38)
STONE, GLASS, IRON = lin(104, 104, 108), lin(34, 46, 56), lin(62, 66, 72)
BARK, FLECK, FROST = lin(222, 218, 208), lin(52, 48, 46), lin(206, 214, 224)
GLOW = lin(255, 214, 120)


def log(s, a, b, r, rgb=LOG, sides=7, **mask):
    s.tube([a, b], r, rgb, sides, rough=0.9, **mask)


def roof(s, half, eave, ridge, length, rgb=LOG_DARK, seed=0, thick=0.2, from_=0.12):
    """Two slopes with the ridge along Y, and snow on both."""
    for side in (-1, 1):
        e, r = np.array([side * half, 0, eave]), np.array([0, 0, ridge])
        q = [e + [0, -length / 2, 0], e + [0, length / 2, 0], r + [0, length / 2, 0], r + [0, -length / 2, 0]]
        s.quad(q if side > 0 else q[::-1], rgb, both=True, rough=0.9)
        rng, n = np.random.default_rng(seed + side), 7
        y = np.linspace(-length / 2 + 0.04, length / 2 - 0.04, n)
        out = unit(np.array([side * (ridge - eave), 0, half]))
        rows = []
        for f, lift in ((from_, 0.0), (from_ + 0.04, 0.8), (0.6, 1.0), (1.0, 0.8)):
            p = np.tile(e + (r - e) * f, (n, 1)) + out * (lift * thick * rng.uniform(0.75, 1.15, (n, 1)) + 0.01)
            p[:, 1] = y
            p[[0, -1]] -= out * lift * thick * 0.6
            rows.append(p)
        i, j = (g.ravel() for g in np.mgrid[0:3, 0:n - 1])
        k = i * n + j
        tri = np.concatenate([np.stack([k, k + 1, k + 1 + n], 1), np.stack([k, k + 1 + n, k + n], 1)])
        s.add(np.concatenate(rows), np.concatenate([tri, tri[:, ::-1]]), SNOW, rough=0.6, snow=1)


def join(s, other, at):
    s.add(np.concatenate(other.pos) + at, np.concatenate(other.tri), np.concatenate(other.rgb), nor=np.concatenate(other.nor))
    s.mask[-1] = np.concatenate(other.mask)


def gate(word):
    """Two log towers and a trestle beam over the road: 12.4 m between the towers, 5.6 m free height."""
    s = Shape()
    for side in (-1, 1):
        for dx in (-0.65, 0.65):
            for dy in (-0.65, 0.65):
                log(s, (side * 7.1 + dx * 1.25, dy * 1.25, -0.4), (side * 7.1 + dx * 0.8, dy * 0.8, 7.5), 0.13)
        for z in (1.2, 3.4, 5.5):
            f = 1.25 - 0.45 * z / 7.5
            for dy in (-1, 1):
                log(s, (side * 7.1 - 0.95 * f, dy * 0.65 * f, z), (side * 7.1 + 0.95 * f, dy * 0.65 * f, z), 0.075, LOG_DARK, 5)
                log(s, (side * 7.1 - 0.7 * f, dy * 0.68 * f, z), (side * 7.1 + 0.6 * f, dy * 0.62 * f, z + 1.9), 0.055, LOG_DARK, 4)
        # A small roof on each tower.
        cover = Shape()
        roof(cover, 1.15, 7.45, 8.45, 2.5, seed=5 + side)
        join(s, cover, (side * 7.1, 0, 0))
        s.cap((side * 7.1, -1.05, 0), (2.4, 0.9, 0.3), seed=side + 9)
    for y in (-0.45, 0.45):
        for z in (5.78, 7.1):
            log(s, (-6.7, y, z), (6.7, y, z), 0.13, LOG, 7)
        for i in range(8):
            x = -5.6 + i * 1.6
            up = i % 2 == 0
            log(s, (x - 0.8, y, 5.78 if up else 7.1), (x + 0.8, y, 7.1 if up else 5.78), 0.06, LOG_DARK, 4)
    s.cap((0, 0, 7.2), (12.6, 1.1, 0.2), seed=3, nx=14, ny=2)
    for face in (-1, 1):
        right = (-face, 0, 0)
        s.box((0, face * 0.62, 6.44), (6.2, 0.07, 1.16), TEAL, rough=0.55)
        for z in (5.9, 6.98):
            s.box((0, face * 0.64, z), (6.3, 0.07, 0.07), MUSTARD, rough=0.5)
        s.text(word, (0, face * 0.665, 6.56), 0.72, CREAM, right=right, rough=0.5)
        s.text('FROZEN LAKE STAGE', (0, face * 0.665, 6.08), 0.24, CREAM, right=right, rough=0.5)
        for x in (-5.2, -3.9, 3.9, 5.2):  # lanterns
            s.tube([(x, face * 0.5, 5.7), (x, face * 0.62, 5.95)], 0.012, IRON, 3, rough=0.4)
            s.box((x, face * 0.6, 6.25), (0.24, 0.24, 0.34), GLOW, rough=0.4)
            s.box((x, face * 0.6, 6.46), (0.32, 0.32, 0.07), IRON, taper=0.4, rough=0.4)
    return s


def stand():
    """Three timber steps for spectators, 6 m wide, with a line of cloth pennants behind. People stand at 0.4, 0.85, 1.3 m."""
    s, rng = Shape(), np.random.default_rng(41)
    for i in range(3):
        y, z = -0.8 + i * 0.85, 0.4 + i * 0.45
        s.box((0, y, z - 0.05), (6.0, 0.8, 0.1), LOG_CUT, skip='', rough=0.9)
        for x in (-2.8, -0.95, 0.95, 2.8):
            s.box((x, y, (z - 0.1) / 2 - 0.15), (0.12, 0.12, z + 0.2), LOG_DARK, skip='zZ', rough=0.9)
        s.cap((rng.uniform(-1.2, 1.2), y + 0.2, z), (3.0, 0.4, 0.06), seed=50 + i, nx=5)
    for x in (-3.0, 0, 3.0):
        log(s, (x, 1.45, -0.3), (x, 1.45, 3.0), 0.06, LOG, 5)
    for x in (-3.0, 0.0):
        n = 9
        t = np.linspace(0, 1, n)
        z = 2.92 - 0.3 * 4 * t * (1 - t)
        s.tube([(x + 3 * a, 1.45, b) for a, b in zip(t, z)], 0.008, INK, 3, rough=0.8)
        for k in range(n - 1):
            c = (TEAL, MUSTARD, CREAM)[k % 3]
            a, b = np.array([x + 3 * t[k] + 0.03, 1.44, z[k]]), np.array([x + 3 * t[k + 1] - 0.03, 1.44, z[k + 1]])
            s.add([a, b, (a + b) / 2 - [0, 0, 0.32]], [(0, 2, 1), (0, 1, 2)], c, rough=0.8)
            s.mask[-1][:, 3] = [0, 0, 1]
    s.box((0, 1.4, 1.75), (6.0, 0.05, 0.14), LOG, rough=0.9)
    return s


def fire_basket():
    s = Shape()
    for a in np.arange(6) / 6 * 2 * np.pi:
        c, d = np.cos(a), np.sin(a)
        s.tube([(0.2 * c, 0.2 * d, -0.1), (0.22 * c, 0.22 * d, 0.5), (0.34 * c, 0.34 * d, 1.0)], 0.014, IRON, 3, rough=0.6)
    for z, r in ((0.5, 0.22), (0.75, 0.28), (1.0, 0.34)):
        a = np.linspace(0, 2 * np.pi, 9)
        s.tube(np.stack([r * np.cos(a), r * np.sin(a), np.full(9, z)], 1), 0.012, IRON, 3, (False, False), rough=0.6)
    rng = np.random.default_rng(8)
    for k in range(6):
        a = rng.uniform(0, 6.28)
        log(s, (0.16 * np.cos(a), 0.16 * np.sin(a), 0.55), (-0.18 * np.cos(a), -0.18 * np.sin(a), 0.98), 0.045, LOG_DARK, 5)
    s.ball((0, 0, 0.78), (0.2, 0.2, 0.16), GLOW, 1, rough=0.9)
    for k in range(5):
        a = k * 1.26
        p = np.array([0.1 * np.cos(a), 0.1 * np.sin(a), 0.85])
        s.add([p + [0.07, 0, 0], p - [0.07, 0, 0], p + [0, 0, 0.45 + 0.12 * (k % 2)]], [(0, 1, 2), (2, 1, 0)], (GLOW, lin(255, 140, 40))[k % 2], rough=0.9)
        s.mask[-1][:, 3] = [0, 0, 1]
    return s


def rope_rail():
    """Four metres of birch posts with two ropes and strips of cloth."""
    s = Shape()
    for x in (-2.0, 0.0):
        birch_log(s, (x, 0, -0.4), (x, 0, 1.12), 0.05, 6)
        s.cap((x, 0, 1.12), (0.13, 0.13, 0.06), seed=int(x) + 4, nx=2, ny=2)
        for z in (0.55, 1.0):
            t = np.linspace(0, 1, 6)
            s.tube(np.stack([x + 2 * t, np.full(6, -0.05), z - 0.09 * 4 * t * (1 - t)], 1), 0.014, LOG_CUT, 3, (False, False), rough=0.95)
        for k, f in enumerate((0.25, 0.5, 0.75)):
            z = 1.0 - 0.09 * 4 * f * (1 - f)
            s.quad([(x + 2 * f - 0.05, -0.06, z), (x + 2 * f - 0.05, -0.06, z - 0.3), (x + 2 * f + 0.05, -0.06, z - 0.3), (x + 2 * f + 0.05, -0.06, z)], (TEAL, CREAM, MUSTARD)[k], both=True, rough=0.8)
            s.mask[-1][:, 3] = [0, 1, 1, 0]
    return s


def birch_log(s, a, b, r, sides=6):
    """A birch pole with dark flecks."""
    a, b = np.asarray(a, 'f8'), np.asarray(b, 'f8')
    n = 7
    t = np.array([0, 0.28, 0.30, 0.34, 0.62, 0.64, 1.0])
    rgb = np.array([BARK, BARK, FLECK, BARK, BARK, FLECK * 1.4, BARK])[:n]
    s.tube(a + (b - a) * t[:, None], np.full(n, r), rgb, sides, (False, True), rough=0.85)


def marker_post():
    """Course marker: a birch pole cut at a slant, a teal band and a mustard plate."""
    s = Shape()
    birch_log(s, (0, 0, -0.5), (0.03, 0, 1.75), 0.055, 7)
    s.tube([(0.02, 0, 1.18), (0.025, 0, 1.42)], 0.062, TEAL, 8, (False, False), rough=0.4)
    s.box((0.02, -0.07, 1.58), (0.2, 0.02, 0.2), MUSTARD, turn=rot(y=45), rough=0.3)
    s.box((0.02, 0.07, 1.58), (0.2, 0.02, 0.2), MUSTARD, turn=rot(y=45), rough=0.3)
    s.ball((0.03, 0, 1.79), (0.08, 0.08, 0.06), SNOW, 1, rough=0.6, snow=1)
    return s


def lodge(word='TIMING'):
    """An A-frame of dark timber, its roof down to the ground."""
    s = Shape()
    half, top, length = 2.0, 4.3, 4.4
    for y, turned in ((-length / 2 + 0.35, 1), (length / 2 - 0.35, -1)):
        s.add([(-half * 0.93, y, 0.05), (half * 0.93, y, 0.05), (0, y, top - 0.15)], [(0, 1, 2) if turned > 0 else (2, 1, 0)], LOG, rough=0.9)
        for k in range(1, 8):
            z = 0.05 + k * 0.5
            w = half * 0.93 * (1 - z / top)
            s.box((0, y - turned * 0.012, z), (2 * w, 0.02, 0.025), LOG_DARK, rough=0.95)
    roof(s, half + 0.12, -0.1, top, length, seed=60, thick=0.24, from_=0.16)
    y = -length / 2 + 0.33
    s.box((0.55, y, 1.0), (0.82, 0.06, 1.9), MUSTARD, rough=0.6)
    s.box((0.86, y - 0.05, 0.98), (0.05, 0.05, 0.16), IRON, rough=0.3)
    s.box((-0.5, y, 1.35), (0.95, 0.06, 0.8), CREAM, rough=0.7)
    s.box((-0.5, y - 0.025, 1.35), (0.8, 0.04, 0.65), GLOW * 0.7, rough=0.2)
    s.box((-0.5, y - 0.05, 1.35), (0.04, 0.03, 0.66), CREAM, rough=0.7)
    s.box((0, y - 0.02, 2.5), (1.35, 0.05, 0.32), TEAL, rough=0.6)
    s.text(word, (0, y - 0.05, 2.5), 0.2, CREAM, rough=0.6)
    s.box((0, y - 0.55, 0.06), (2.6, 1.0, 0.14), LOG_CUT, skip='z', rough=0.9)
    s.tube([(0.9, 1.0, 2.2), (0.9, 1.0, 4.4)], 0.1, IRON, 7, rough=0.5)
    s.ball((0.9, 1.0, 4.42), (0.15, 0.15, 0.07), SNOW, 1, rough=0.6, snow=1)
    return s


def log_stack():
    """Cut timber, stacked beside the road between posts."""
    s, rng = Shape(), np.random.default_rng(77)
    for row in range(4):
        for k in range(6 - row):
            y = (k - (5 - row) / 2) * 0.44
            z, r = 0.2 + row * 0.38, rng.uniform(0.18, 0.225)
            a, b = rng.uniform(-0.12, 0.12, 2)
            s.tube([(-2 + a, y, z), (2 + b, y, z)], r, LOG if (k + row) % 3 else LOG_DARK * 1.2, 7, (False, False), rough=0.95)
            for x, d in ((-2 + a, -1), (2 + b, 1)):
                w = (np.arange(7) + 0.5) / 7 * 2 * np.pi
                p = np.stack([np.full(7, x), y + r * np.cos(w), z + r * np.sin(w)], 1)
                s.add(p, [(0, i, i + 1) if d > 0 else (0, i + 1, i) for i in range(1, 6)], LOG_CUT, rough=0.95)
    for x in (-1.6, 1.6):
        for y in (-1.42, 1.42):
            log(s, (x, y, -0.3), (x, y * 0.93, 1.5), 0.06, LOG_DARK, 5)
    s.cap((0, 0, 1.5), (3.9, 1.5, 0.22), seed=78, nx=7, ny=4)
    s.cap((0, -1.05, 0.72), (3.7, 0.4, 0.1), seed=79, nx=6, ny=2)
    return s


def birch(seed, height, level):
    """A bare birch with frost on its twigs. Level 1 is the far version."""
    s, rng = Shape(), np.random.default_rng(seed)
    n = 8 if level == 0 else 5
    t = np.linspace(0, 1, n)
    lean = rng.uniform(-0.5, 0.5, 2)
    bow = rng.uniform(-0.3, 0.3, 2)
    trunk = np.stack([lean[0] * t + bow[0] * np.sin(t * 3.1), lean[1] * t + bow[1] * np.sin(t * 3.1), t * (height + 0.5) - 0.5], 1)
    rgb = np.array([FLECK if (k % 3 == 1 and level == 0) else BARK for k in range(n)])
    s.tube(trunk, 0.17 * (1 - t) ** 0.8 + 0.02, rgb, 6 if level == 0 else 4, (False, False), rough=0.85)
    for k in range(16):
        f = 0.28 + 0.68 * (k + rng.uniform(0, 0.8)) / 16
        base = np.array([np.interp(f, t, trunk[:, c]) for c in range(3)])
        a = k * 2.4 + rng.uniform(-0.4, 0.4)
        reach = height * 0.24 * (1.25 - f) * rng.uniform(0.8, 1.2)
        d = np.array([np.cos(a), np.sin(a), 0])
        # Up first, then the ends hang a little.
        p = np.stack([base, base + d * reach * 0.45 + [0, 0, reach * 0.62], base + d * reach + [0, 0, reach * 0.72]])
        s.tube(p, np.array([0.042, 0.028, 0.013]) * (1 if level == 0 else 1.8), np.array([BARK * 0.6, BARK * 0.7, FROST]), 3, (False, False), rough=0.9, wind=0.15)
        if level:
            continue
        for j in range(4):
            q = p[1] + (p[2] - p[1]) * rng.uniform(0, 1)
            e = d * rng.uniform(0.2, 0.5) + rng.uniform(-0.45, 0.45, 3) * [1, 1, 0.3] + [0, 0, -0.25]
            s.tube([q, q + e * reach * 0.62], np.array([0.016, 0.008]), FROST, 3, (False, False), rough=0.9, wind=0.4)
    return s


# Zones of the landmark, told to its shader in the first mask channel: painted wall, boarded wall, lit window.
WALL, SIDING, PANE = 1.0, 0.75, 0.5


def window(s, at, size, out, frame=CREAM, cross=True):
    """A lit pane in a frame with a sill. `out` is the direction it looks, in degrees from -Y, clockwise from above."""
    turn = rot(z=out)
    place = lambda x, y, z: np.asarray(at) + turn @ np.array([x, y, z])
    w, h = size
    s.box(place(0, 0, 0), (w, 0.10, h), GLOW, turn=turn, skip='zZY', rough=0.15, recolour=PANE)
    b = 0.11
    for x in (-(w + b) / 2, (w + b) / 2):
        s.box(place(x, -0.05, 0), (b, 0.16, h + 2 * b), frame, turn=turn, skip='Y', rough=0.7)
    for z in (-(h + b) / 2, (h + b) / 2):
        s.box(place(0, -0.05, z), (w + 2 * b, 0.16 if z > 0 else 0.26, b), frame, turn=turn, skip='Y', rough=0.7)
    s.box(place(0, -0.10, -(h / 2 + b) + b + 0.03), (w + 0.15, 0.2, 0.07), SNOW, turn=turn, skip='zY', taper=0.8, rough=0.6, snow=1)
    if cross:
        s.box(place(0, -0.065, 0), (0.05, 0.04, h), frame, turn=turn, skip='zZY', rough=0.7)
        s.box(place(0, -0.065, h * 0.08), (w, 0.04, 0.05), frame, turn=turn, skip='xXY', rough=0.7)


def lighthouse():
    """The landmark: a tower with a painted spiral on a skerry, and the keeper's house. 25 m to the top.

    The spiral, the weather on the paint, the boards of the house and the light in the windows come from the shader
    in src/world/snow/landmark.ts, so they are sharp at every distance."""
    s, rng = Shape(), np.random.default_rng(90)
    # Skerry: a low, broken ring of rock under snow.
    n = 14
    a = np.arange(n) / n * 2 * np.pi
    outer = np.stack([np.cos(a) * rng.uniform(8.2, 10.4, n) * 1.25, np.sin(a) * rng.uniform(7.2, 9.4, n), np.full(n, -0.4)], 1)
    mid = np.stack([np.cos(a) * 8.0 * 1.2, np.sin(a) * 7.0, rng.uniform(0.9, 1.7, n)], 1)
    top = np.stack([np.cos(a) * 5.4 * 1.2, np.sin(a) * 4.8, np.full(n, 2.0)], 1)
    k, m = np.arange(n), (np.arange(n) + 1) % n
    ring = np.concatenate([np.stack([k, m, m + n], 1), np.stack([k, m + n, k + n], 1)])
    s.add(np.concatenate([outer, mid]), ring, STONE * 0.8, rough=0.95)
    s.add(np.concatenate([mid, top]), ring, SNOW, rough=0.6, snow=1)
    s.add(top, [(0, i, i + 1) for i in range(1, n - 1)], SNOW, rough=0.6, snow=1)
    # Tower: round, with few rings, because its sides are straight.
    s.tube([(0, 0, 1.6), (0, 0, 2.9), (0, 0, 3.15)], np.array([2.72, 2.6, 2.34]), STONE, 24, (False, True), rough=0.95)
    s.tube([(0, 0, 3.0), (0, 0, 8.2), (0, 0, 13.4), (0, 0, 18.0)], np.array([2.28, 1.99, 1.72, 1.48]), CREAM, 24, (False, False), rough=0.75, recolour=WALL)
    s.tube([(0, 0, 17.9), (0, 0, 18.15), (0, 0, 18.5)], np.array([1.5, 1.66, 1.8]), CREAM, 24, (False, False), rough=0.75)
    radius = lambda z: np.interp(z, [3.0, 8.2, 13.4, 18.0], [2.28, 1.99, 1.72, 1.48])
    for z, turn in ((6.6, -20), (10.4, 38), (14.2, -28), (8.6, 150), (12.6, 205)):
        d = rot(z=turn) @ np.array([0, -1.0, 0])
        window(s, (d[0] * (radius(z) - 0.02), d[1] * (radius(z) - 0.02), z), (0.5, 0.95), turn, cross=False)
    # Door of the tower, with a step and a small roof.
    s.box((0, -2.38, 3.75), (0.95, 0.24, 1.9), MUSTARD * 0.8, skip='Y', rough=0.6)
    for x in (-0.56, 0.56):
        s.box((x, -2.42, 3.8), (0.14, 0.3, 2.1), CREAM, skip='Y', rough=0.7)
    s.box((0, -2.6, 4.9), (1.6, 0.75, 0.12), LOG_DARK, skip='Y', rough=0.9)
    s.cap((0, -2.62, 4.96), (1.55, 0.7, 0.14), seed=88, nx=3)
    s.box((0, -2.95, 2.6), (1.5, 1.0, 0.5), STONE, skip='zY', rough=0.95)
    # Gallery and lantern.
    s.tube([(0, 0, 18.5), (0, 0, 18.85)], np.array([1.8, 2.25]), IRON, 20, rough=0.6)
    s.cap((0, 0, 18.86), (3.6, 3.6, 0.1), seed=91, nx=4, ny=4)
    for j in range(12):
        c, d = np.cos(j / 12 * 6.283) * 2.15, np.sin(j / 12 * 6.283) * 2.15
        s.tube([(c, d, 18.85), (c, d, 19.85)], 0.03, IRON, 3, rough=0.5)
    w = np.linspace(0, 2 * np.pi, 17)
    for zz in (19.35, 19.85):
        s.tube(np.stack([2.15 * np.cos(w), 2.15 * np.sin(w), np.full(17, zz)], 1), 0.03, IRON, 3, (False, False), rough=0.5)
    s.tube([(0, 0, 18.8), (0, 0, 19.3)], 1.17, CREAM, 12, (False, False), rough=0.6)
    s.tube([(0, 0, 19.3), (0, 0, 21.4)], 1.13, GLOW, 12, (False, False), rough=0.12, recolour=PANE)
    for j in range(12):
        c, d = np.cos((j + 0.5) / 12 * 6.283) * 1.15, np.sin((j + 0.5) / 12 * 6.283) * 1.15
        s.tube([(c, d, 19.2), (c, d, 21.4)], 0.045, IRON, 3, (False, False), rough=0.5)
    s.tube([(0, 0, 21.4), (0, 0, 21.9), (0, 0, 22.7), (0, 0, 23.1)], np.array([1.5, 1.25, 0.6, 0.12]), TEAL * 0.8, 12, rough=0.5)
    s.ball((0.1, 0.1, 22.35), (1.0, 1.0, 0.45), SNOW, 1, rough=0.6, snow=1)
    s.tube([(0, 0, 23), (0, 0, 25)], 0.03, IRON, 4, rough=0.4)
    # The keeper's house: boarded, on a stone footing, with a porch towards the ice.
    h = Shape()
    h.box((0, 0, 0.0), (3.75, 6.15, 0.7), STONE * 0.9, skip='zZ', rough=0.95)
    h.box((0, 0, 1.5), (3.6, 6.0, 2.4), CREAM, skip='zZ', rough=0.85, recolour=SIDING)
    for y, d in ((-3.0, 1), (3.0, -1)):
        h.add([(-1.8, y, 2.6), (1.8, y, 2.6), (0, y, 4.0)], [(0, 1, 2) if d > 0 else (2, 1, 0)], CREAM, rough=0.85, recolour=SIDING)
    for x in (-1.8, 1.8):
        for y in (-3.0, 3.0):
            h.box((x, y, 1.45), (0.2, 0.2, 2.5), TEAL * 0.8, skip='zZ', rough=0.7)
    roof(h, 2.25, 2.4, 4.12, 6.7, seed=95)
    for y in (-3.33, 3.33):  # barge boards along the gables
        for side in (-1, 1):
            h.tube([(side * 2.22, y, 2.42), (0, y, 4.14)], np.array([[0.05, 0.13]] * 2), TEAL * 0.8, 4, rough=0.7, across=(0, 1, 0))
    for y in (-1.7, 1.7):
        window(h, (1.8, y, 1.65), (0.8, 0.95), 90, TEAL * 0.8)
        window(h, (-1.8, y, 1.65), (0.8, 0.95), -90, TEAL * 0.8)
    window(h, (-0.95, -3.0, 1.6), (0.7, 0.95), 0, TEAL * 0.8)
    window(h, (0, -3.0, 3.1), (0.5, 0.5), 0, TEAL * 0.8, cross=False)
    # Door with a frame, a pane, a handle, a step and a porch roof.
    h.box((0.72, -3.02, 1.3), (0.9, 0.1, 1.95), MUSTARD * 0.8, skip='Y', rough=0.6)
    for x in (0.72 - 0.52, 0.72 + 0.52):
        h.box((x, -3.05, 1.33), (0.13, 0.18, 2.12), TEAL * 0.8, skip='Y', rough=0.7)
    h.box((0.72, -3.08, 1.85), (0.5, 0.03, 0.45), GLOW, skip='Y', rough=0.15, recolour=PANE)
    h.box((1.05, -3.12, 1.25), (0.05, 0.07, 0.16), IRON, rough=0.3)
    h.box((0.72, -3.55, 2.55), (1.5, 1.15, 0.08), LOG_DARK, turn=rot(x=9), rough=0.9)
    h.cap((0.72, -3.55, 2.62), (1.45, 1.05, 0.13), seed=97, nx=3, ny=2)
    for x in (0.08, 1.36):
        h.tube([(x, -4.02, 0.2), (x, -4.02, 2.5)], 0.055, LOG, 5, (False, False), rough=0.9)
    h.box((0.72, -3.5, 0.12), (1.5, 1.1, 0.24), STONE, skip='zY', rough=0.95)
    h.box((0.6, 1.5, 4.0), (0.62, 0.62, 1.5), STONE, skip='z', rough=0.95)
    h.cap((0.6, 1.5, 4.75), (0.6, 0.6, 0.14), seed=98, nx=2)
    join(s, h, (6.0, 0.5, 1.8))
    return s


def jetty():
    """Fourteen metres of planks on posts, standing in the ice. Runs along Y."""
    s, rng = Shape(), np.random.default_rng(101)
    for k in range(20):
        s.box((rng.uniform(-0.05, 0.05), -6.8 + k * 0.72, 1.0), (2.2, 0.62, 0.08), LOG_CUT * rng.uniform(0.6, 0.95), rough=0.95)
    for y in np.linspace(-6.6, 6.6, 6):
        for x in (-0.95, 0.95):
            log(s, (x, y, -0.3), (x, y, 1.75 if x > 0 else 1.0), 0.11, LOG_DARK, 6)
    s.cap((-0.2, 1.0, 1.04), (1.5, 10.5, 0.14), seed=102, nx=3, ny=12)
    for y in (-6.6, -1.3):  # life rings
        w = np.linspace(0, 2 * np.pi, 11)
        s.tube(np.stack([np.full(11, 1.1), y + 0.3 * np.cos(w), 1.35 + 0.3 * np.sin(w)], 1), 0.06, MUSTARD, 5, (False, False), rough=0.6)
    return s


def boat(colour, seed):
    """A small fishing boat, frozen in. 8 m, bow at -Y, leaning a little."""
    s = Shape()
    # y, half width at the deck, at the waterline, height of the deck
    sections = np.array([(-4.1, 0.06, 0.03, 1.75), (-3.3, 0.72, 0.38, 1.5), (-2.0, 1.22, 0.86, 1.25), (0.0, 1.42, 1.12, 1.1), (2.2, 1.34, 1.0, 1.1), (3.7, 1.05, 0.78, 1.25)])
    for side in (-1, 1):
        for (y0, w0, b0, h0), (y1, w1, b1, h1) in zip(sections[:-1], sections[1:]):
            low = [(side * b0, y0, -0.25), (side * b1, y1, -0.25), (side * (w1 * 0.4 + b1 * 0.6), y1, h1 * 0.55), (side * (w0 * 0.4 + b0 * 0.6), y0, h0 * 0.55)]
            high = [low[3], low[2], (side * w1, y1, h1), (side * w0, y0, h0)]
            for q, c in ((low, colour), (high, CREAM)):
                s.quad(q if side > 0 else q[::-1], c, rough=0.6)
    deck = [(-w, y, h - 0.16) for y, w, _, h in sections] + [(w, y, h - 0.16) for y, w, _, h in sections]
    n = len(sections)
    tri = [t for i in range(n - 1) for t in ((i, i + n, i + n + 1), (i, i + n + 1, i + 1))]
    s.add(deck, tri, SNOW, rough=0.6, snow=1)
    y, w, b, h = sections[-1]
    s.quad([(-b, y, -0.25), (-w, y, h), (w, y, h), (b, y, -0.25)], colour * 0.9, both=True, rough=0.6)
    s.box((0, 1.3, 1.95), (1.5, 1.9, 1.9), CREAM, skip='z', rough=0.7)
    s.box((0, 0.36, 2.35), (1.2, 0.06, 0.6), GLASS, rough=0.1)
    for x in (-0.76, 0.76):
        s.box((x, 1.2, 2.35), (0.04, 1.2, 0.55), GLASS, rough=0.1)
    s.box((0, 1.3, 2.94), (1.8, 2.2, 0.1), LOG_DARK, rough=0.8)
    s.cap((0, 1.3, 2.99), (1.75, 2.1, 0.2), seed=seed, nx=4, ny=4)
    s.tube([(0, -0.9, 0.9), (0, -0.9, 5.6)], 0.06, LOG, 6, rough=0.8)
    s.tube([(0, -0.9, 1.9), (0, 0.1, 4.2)], 0.035, LOG, 5, rough=0.8)
    for y_ in (-4.0, 3.6):
        s.tube([(0, -0.9, 5.5), (0, y_, 1.7 if y_ < 0 else 1.3)], 0.01, INK, 3, (False, False), rough=0.8)
    s.cap((0, -2.3, 1.05), (1.5, 1.6, 0.25), seed=seed + 1, nx=4, ny=4)
    turn = rot(y=5 if seed % 2 else -7, x=-2)
    s.pos = [p @ turn.T for p in s.pos]
    return s


def models():
    return {
        'gate_start': gate('START'), 'gate_finish': gate('FINISH'), 'stand': stand(), 'fire_basket': fire_basket(), 'rope_rail': rope_rail(),
        'marker_post': marker_post(), 'lodge': lodge(), 'log_stack': log_stack(), 'lighthouse': lighthouse(), 'jetty': jetty(),
        'boat_a': boat(TEAL, 3), 'boat_b': boat(MUSTARD * 0.85, 6),
        'birch_a_0': birch(1, 11.5, 0), 'birch_a_1': birch(1, 11.5, 1), 'birch_b_0': birch(2, 8.5, 0), 'birch_b_1': birch(2, 8.5, 1),
    }
