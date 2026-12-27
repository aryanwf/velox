"""
Spruce fronds as real geometry: stems, side twigs, every needle, and snow clumps on top.

A frond lies in the XY plane: stem from x = 0 along +X, +Z is the sky side. Metres.
Geometry is a dict of arrays: pos, nor, col (linear albedo), mat (occlusion factor, roughness, snow), tri.
Needles are about twice life size, so that they are still 2 pixels wide in the atlas.
"""
import numpy as np


def lin(r, g, b):
    c = np.array([r, g, b], 'f8') / 255
    return np.where(c < 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


NEEDLE_OLD, NEEDLE, NEEDLE_TIP = lin(44, 53, 43), lin(61, 73, 57), lin(92, 104, 78)
WOOD = lin(84, 68, 56)
SNOW, SNOW_THIN = lin(236, 240, 246), lin(205, 214, 226)


def join(parts):
    out = {k: np.concatenate([p[k] for p in parts]) for k in ('pos', 'nor', 'col', 'mat')}
    offset, tris = 0, []
    for p in parts:
        tris.append(p['tri'] + offset)
        offset += len(p['pos'])
    out['tri'] = np.concatenate(tris)
    return out


def unit(v):
    return v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-9)


def noise(rng, x, y, scale):
    """Smooth value noise at points x, y."""
    grid = rng.random((64, 64))
    x, y = x / scale + 31.3, y / scale + 17.7
    i, j = np.floor(x).astype(int), np.floor(y).astype(int)
    u, v = x - i, y - j
    u, v = u * u * (3 - 2 * u), v * v * (3 - 2 * v)
    g = lambda a, b: grid[a % 64, b % 64]
    return (g(i, j) * (1 - u) + g(i + 1, j) * u) * (1 - v) + (g(i, j + 1) * (1 - u) + g(i + 1, j + 1) * u) * v


def twig(start, heading, length, bend, rise, n=8):
    """A curved line: heading in the plane (radians), bend = change of heading, rise = z per metre."""
    t = np.linspace(0, 1, n)
    a = heading + bend * t
    step = np.stack([np.cos(a), np.sin(a), np.full(n, rise)], 1) * (length / (n - 1))
    pos = np.asarray(start) + np.concatenate([np.zeros((1, 3)), np.cumsum(step[:-1], 0)])
    return pos


def sample(line, s):
    """Positions and directions at fractions s of a line."""
    at = np.clip(s, 0, 1) * (len(line) - 1)
    i = np.minimum(at.astype(int), len(line) - 2)
    f = (at - i)[:, None]
    return line[i] * (1 - f) + line[i + 1] * f, unit(line[i + 1] - line[i])


def skeleton(rng, length, width, twigs, angle=(62, 38), base=0.07, keep=1.0, one_side=False, sub=0.42, cut=1.0, peak=0.3):
    """Returns [(line, radius, order)]. width: reach of the longest side twig."""
    stem = twig((0, 0, 0), rng.normal(0, 0.02), length * cut * 0.965, rng.normal(0, 0.05), 0.0, 14)
    lines = [(stem, 0.013 * (length / 2.5) ** 0.5, 0)]
    for k in range(twigs):
        s = base + (0.985 - base) * (k + rng.uniform(-0.35, 0.35)) / twigs
        if s < base or s > cut * 0.99:
            continue
        for side in ((-1,) if one_side else (-1, 1)):
            if rng.random() > keep:
                continue
            at, d = sample(stem, np.array([min(1, s / cut + rng.uniform(-0.01, 0.01))]))
            shape = min(1, (s - base * 0.4) / peak) ** 0.7 * (1 - max(0, (s - peak) / (1.0 - peak)) ** 1.35 * 0.86)
            reach = width * shape * rng.uniform(0.72, 1.12)
            if rng.random() < 0.08:
                reach *= 0.5
            a = np.radians(np.interp(s, (0, 1), angle) + rng.normal(0, 5)) * side
            head = np.arctan2(d[0, 1], d[0, 0]) + a
            line = twig(at[0], head, reach / np.sin(abs(a)) * 0.95, -side * rng.uniform(0.15, 0.5), rng.normal(0, 0.05), 9)
            lines.append((line, 0.0055, 1))
            count = int(reach * sub * 26)
            for q in range(count):
                u = 0.12 + 0.8 * (q + rng.random()) / max(count, 1)
                p, e = sample(line, np.array([u]))
                turn = np.radians(rng.uniform(35, 58)) * (1 if q % 2 else -1)
                ln = reach * sub * (1.05 - u) * rng.uniform(0.5, 1.1) + 0.05
                lines.append((twig(p[0], np.arctan2(e[0, 1], e[0, 0]) + turn, ln, -np.sign(turn) * 0.3, rng.normal(0.02, 0.09), 5), 0.003, 2))
    return lines


def needles(rng, lines, per_metre=430, size=0.05, thick=0.0052):
    pos, nor, col, tri = [], [], [], []
    total = 0
    for line, _, order in lines:
        length = np.linalg.norm(np.diff(line, axis=0), axis=1).sum()
        n = int(length * per_metre * (0.75 if order == 0 else 1))
        if n < 4:
            continue
        s = rng.random(n) ** 0.92
        if order == 0:
            s = 0.1 + 0.9 * s
        p, d = sample(line, s)
        side = unit(np.cross(d, [0, 0, 1]))
        up = np.cross(side, d)
        phi = rng.uniform(-0.35, np.pi + 0.35, n)  # mostly sideways and up; the underside is hidden
        out = side * np.cos(phi)[:, None] + up * np.sin(phi)[:, None]
        lean = np.radians(rng.normal(50, 9, n)) * (1 - 0.45 * s)
        way = unit(d * np.cos(lean)[:, None] + out * np.sin(lean)[:, None])
        ln = size * rng.uniform(0.7, 1.15, n) * (1 - 0.25 * s)
        across = unit(np.cross(way, out + rng.normal(0, 0.4, (n, 3))))
        w = across * (thick * rng.uniform(0.8, 1.2, n))[:, None] / 2
        tip = p + way * ln[:, None]
        mid = p + way * (ln * 0.55)[:, None]
        v = np.stack([p - w * 0.8, p + w * 0.8, mid + w, tip, mid - w], 1).reshape(-1, 3)
        # Soft normals: away from the twig, and always towards the sky side.
        m = unit(out * 0.75 + np.array([0, 0, 0.75]) + across * rng.uniform(-0.35, 0.35, (n, 1)))
        m[:, 2] = np.abs(m[:, 2])
        fresh = np.clip((s - 0.45) * 1.6 + rng.normal(0, 0.16, n) + (0.12 if order == 2 else 0), 0, 1)[:, None]
        c = np.where(fresh < 0.4, NEEDLE_OLD + (NEEDLE - NEEDLE_OLD) * fresh / 0.4, NEEDLE + (NEEDLE_TIP - NEEDLE) * (fresh - 0.4) / 0.6)
        c = c * rng.uniform(0.75, 1.25, (n, 1))
        pos.append(v)
        nor.append(np.repeat(m, 5, 0))
        shade = np.tile([0.72, 0.72, 1.0, 1.15, 1.0], n)[:, None]
        col.append(np.repeat(c, 5, 0) * shade)
        base = np.arange(n)[:, None] * 5 + total
        tri.append(np.concatenate([base + [0, 1, 2], base + [0, 2, 4], base + [4, 2, 3]]))
        total += n * 5
    pos = np.concatenate(pos)
    return {'pos': pos, 'nor': np.concatenate(nor), 'col': np.concatenate(col), 'mat': np.tile([1.0, 0.72, 0.0], (len(pos), 1)), 'tri': np.concatenate(tri)}


def wood(lines):
    parts = []
    for line, radius, order in lines:
        n = len(line)
        d = unit(np.gradient(line, axis=0))
        side = unit(np.cross(d, [0, 0, 1]))
        up = np.cross(side, d)
        r = radius * np.linspace(1, 0.3, n)[:, None]
        ring = [np.pi, np.pi * 0.67, np.pi * 0.33, 0]
        pos = np.concatenate([line + (side * np.cos(a) + up * np.sin(a)) * r for a in ring])
        nor = np.concatenate([unit(side * np.cos(a) + up * (np.sin(a) + 0.2)) for a in ring])
        i = np.arange(n - 1)
        tri = np.concatenate([np.concatenate([np.stack([i + k * n, i + 1 + k * n, i + (k + 1) * n], 1), np.stack([i + 1 + k * n, i + 1 + (k + 1) * n, i + (k + 1) * n], 1)]) for k in range(3)])
        parts.append({'pos': pos, 'nor': nor, 'col': np.tile(WOOD, (len(pos), 1)), 'mat': np.tile([1.0, 0.9, 0.0], (len(pos), 1)), 'tri': tri})
    return join(parts)


def icosphere(level):
    g = (1 + 5 ** 0.5) / 2
    v = unit(np.array([[-1, g, 0], [1, g, 0], [-1, -g, 0], [1, -g, 0], [0, -1, g], [0, 1, g], [0, -1, -g], [0, 1, -g], [g, 0, -1], [g, 0, 1], [-g, 0, -1], [-g, 0, 1]], 'f8'))
    t = np.array([[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8],
                  [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]])
    for _ in range(level):
        n = len(v)
        edges = np.sort(np.concatenate([t[:, [0, 1]], t[:, [1, 2]], t[:, [2, 0]]]), 1)
        pairs, inverse = np.unique(edges, axis=0, return_inverse=True)
        v = np.concatenate([v, unit(v[pairs].mean(1))])
        a, b, c = (inverse.reshape(3, -1) + n)
        t = np.concatenate([np.stack([t[:, 0], a, c], 1), np.stack([t[:, 1], b, a], 1), np.stack([t[:, 2], c, b], 1), np.stack([a, b, c], 1)])
    return v, t


def snow(rng, lines, amount, clump=0.13, size=0.0165):
    """
    Clumps where a noise field allows them, so that they break up across twigs instead of outlining each one.
    amount: share of the twigs that carries snow, 0 to 1.
    """
    ball, faces = icosphere(1)  # small grains that merge into clumps
    seed_a, seed_b = rng.integers(1 << 30, size=2)
    at, along, radius = [], [], []
    for line, _, order in lines:
        length = np.linalg.norm(np.diff(line, axis=0), axis=1).sum()
        n = int(length / 0.0062)
        if n < 2:
            continue
        s = rng.random(n)
        p, d = sample(line, s)
        field = 0.65 * noise(np.random.default_rng(seed_a), p[:, 0], p[:, 1], clump) + 0.35 * noise(np.random.default_rng(seed_b), p[:, 0], p[:, 1], clump * 0.3)
        limit = 1 - amount + 0.22 * (rng.random(n) - 0.5) + (0 if order < 2 else 0.05)
        push = np.clip((field - (0.2 + 0.6 * limit)) / 0.13, 0, 1)
        ok = push > 0.02
        at.append(p[ok] + rng.normal(0, 1, (ok.sum(), 3)) * [0.011, 0.011, 0.004])
        along.append(d[ok])
        radius.append((size * (0.45 + 0.75 * push[ok]) * rng.uniform(0.55, 1.25, ok.sum())) * (1.25 if order == 0 else 1 if order == 1 else 0.85))
    at, along, radius = np.concatenate(at), np.concatenate(along), np.concatenate(radius)
    m = len(at)
    side = unit(np.cross(along, [0, 0, 1]))
    wob = 1 + rng.normal(0, 0.13, (m, len(ball)))
    b = ball[None] * wob[..., None]
    stretch = rng.uniform(0.9, 1.5, m)
    pos = at[:, None] + (along[:, None] * b[..., :1] * stretch[:, None, None] + side[:, None] * b[..., 1:2] * 0.85 + np.array([0, 0, 1]) * b[..., 2:3] * 0.8) * radius[:, None, None]
    pos[..., 2] += (radius * 0.5 + 0.008)[:, None]
    nor = unit(along[:, None] * ball[None, :, :1] * 0.7 + side[:, None] * ball[None, :, 1:2] + np.array([0, 0, 1]) * (np.abs(ball[None, :, 2:3]) + 0.35))
    thin = np.clip((radius / size - 0.35) / 0.6, 0, 1)[:, None, None]
    col = (SNOW_THIN + (SNOW - SNOW_THIN) * thin) * rng.uniform(0.82, 1.0, (m, 1, 1)) * np.ones(pos.shape)
    tri = (faces[None] + (np.arange(m) * len(ball))[:, None, None]).reshape(-1, 3)
    count = m * len(ball)
    return {'pos': pos.reshape(-1, 3), 'nor': nor.reshape(-1, 3), 'col': col.reshape(-1, 3), 'mat': np.tile([1.0, 0.55, 1.0], (count, 1)), 'tri': tri}


def frond(seed, length, width, twigs, amount, density=430, fit=None, **shape):
    """fit: half the width the frond has to stay within."""
    rng = np.random.default_rng(seed)
    lines = skeleton(rng, length, width, twigs, **shape)
    if fit:
        far = max(np.abs(line[:, 1]).max() for line, _, _ in lines)
        for line, _, _ in lines:
            line[:, 1] *= min(1, (fit - 0.05) / far)
            line[:, 0] = np.minimum(line[:, 0], length - 0.05)
    parts = [wood(lines), needles(rng, lines, density)]
    if amount > 0:
        parts.append(snow(rng, lines, amount))
    return join(parts)


def curve(start, azimuth, length, pitch, droop, lift, n=24):
    """
    The line a branch follows, in tree space (Z up): starts at `pitch` radians above level,
    bends down by `droop`, and turns up again by `lift` in the last third.
    """
    t = np.linspace(0, 1, n)
    a = pitch - droop * np.sin(np.minimum(t / 0.75, 1) * np.pi / 2) + lift * np.clip((t - 0.6) / 0.4, 0, 1) ** 1.5
    step = length / (n - 1)
    r = np.concatenate([[0], np.cumsum(np.cos(a[:-1]) * step)])
    z = np.concatenate([[0], np.cumsum(np.sin(a[:-1]) * step)])
    out = np.array([np.cos(azimuth), np.sin(azimuth), 0])
    pos = np.asarray(start) + out * r[:, None] + np.array([0, 0, 1]) * z[:, None]
    normal = np.stack([-np.sin(a) * out[0], -np.sin(a) * out[1], np.cos(a)], 1)
    return pos, normal, np.array([-out[1], out[0], 0])


def fold(along, across, up, line, normal, side, roll=0.0, tent=0.5):
    """Puts frond coordinates (0..1 along, metres across and up) on a branch line. The sides hang by `tent` radians."""
    at = np.clip(along, 0, 1) * (len(line) - 1)
    i = np.minimum(at.astype(int), len(line) - 2)
    f = (at - i)[:, None]
    p = line[i] * (1 - f) + line[i + 1] * f
    n = unit(normal[i] * (1 - f) + normal[i + 1] * f)
    a = tent * np.sign(across)
    s = side * np.cos(roll) + n * np.sin(roll)
    m = n * np.cos(roll) - side * np.sin(roll)
    out = s * np.cos(a)[:, None] - m * (np.sin(np.abs(a)) * np.sign(across))[:, None]
    face = m * np.cos(a)[:, None] + s * np.sin(a)[:, None]
    return p + out * across[:, None] + face * up[:, None], s, m, face
