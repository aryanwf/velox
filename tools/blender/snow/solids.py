"""
Small modelling kit for the props: boxes, tubes, sheets and block letters with vertex colours. Z up, metres.

_MASK per vertex: R takes the instance colour, G roughness, B snow, A moves in the wind.
"""
import numpy as np

from fronds import icosphere, lin, unit  # noqa: F401  (re-exported)

SNOW = lin(232, 237, 244)


def rot(x=0.0, y=0.0, z=0.0):
    """Degrees, applied in the order X, Y, Z."""
    x, y, z = np.radians([x, y, z])
    a = np.array([[1, 0, 0], [0, np.cos(x), -np.sin(x)], [0, np.sin(x), np.cos(x)]])
    b = np.array([[np.cos(y), 0, np.sin(y)], [0, 1, 0], [-np.sin(y), 0, np.cos(y)]])
    c = np.array([[np.cos(z), -np.sin(z), 0], [np.sin(z), np.cos(z), 0], [0, 0, 1]])
    return c @ b @ a


# Letters as strokes on a 4 x 6 grid.
LETTERS = {
    'A': [(0, 0, 0, 4.5), (0, 4.5, 1.2, 6), (1.2, 6, 2.8, 6), (2.8, 6, 4, 4.5), (4, 4.5, 4, 0), (0, 2.6, 4, 2.6)],
    'D': [(0, 0, 0, 6), (0, 6, 2.6, 6), (2.6, 6, 4, 4.6), (4, 4.6, 4, 1.4), (4, 1.4, 2.6, 0), (2.6, 0, 0, 0)],
    'E': [(4, 6, 0, 6), (0, 6, 0, 0), (0, 0, 4, 0), (0, 3.1, 3.2, 3.1)],
    'F': [(4, 6, 0, 6), (0, 6, 0, 0), (0, 3.1, 3.2, 3.1)],
    'G': [(4, 6, 0, 6), (0, 6, 0, 0), (0, 0, 4, 0), (4, 0, 4, 2.8), (4, 2.8, 2.2, 2.8)],
    'H': [(0, 0, 0, 6), (4, 0, 4, 6), (0, 3, 4, 3)],
    'I': [(2, 0, 2, 6)],
    'K': [(0, 0, 0, 6), (4, 6, 0, 2.6), (1.4, 3.6, 4, 0)],
    'L': [(0, 6, 0, 0), (0, 0, 4, 0)],
    'M': [(0, 0, 0, 6), (0, 6, 2, 3), (2, 3, 4, 6), (4, 6, 4, 0)],
    'N': [(0, 0, 0, 6), (0, 6, 4, 0), (4, 0, 4, 6)],
    'O': [(0, 0, 0, 6), (0, 6, 4, 6), (4, 6, 4, 0), (4, 0, 0, 0)],
    'R': [(0, 0, 0, 6), (0, 6, 4, 6), (4, 6, 4, 3), (4, 3, 0, 3), (1.8, 3, 4, 0)],
    'S': [(4, 6, 0, 6), (0, 6, 0, 3), (0, 3, 4, 3), (4, 3, 4, 0), (4, 0, 0, 0)],
    'T': [(0, 6, 4, 6), (2, 6, 2, 0)],
    'V': [(0, 6, 2, 0), (2, 0, 4, 6)],
    'Y': [(0, 6, 2, 3), (4, 6, 2, 3), (2, 3, 2, 0)],
    'Z': [(0, 6, 4, 6), (4, 6, 0, 0), (0, 0, 4, 0)],
    '1': [(2, 0, 2, 6), (2, 6, 1, 5)],
    '7': [(0, 6, 4, 6), (4, 6, 1.4, 0)],
}


class Shape:
    def __init__(self):
        self.pos, self.tri, self.rgb, self.mask, self.nor, self.count = [], [], [], [], [], 0

    def add(self, pos, tri, rgb, rough=0.7, recolour=0.0, snow=0.0, wind=0.0, nor=None):
        n = len(pos)
        self.pos.append(np.asarray(pos, 'f8'))
        self.tri.append(np.asarray(tri, 'i8') + self.count)
        self.rgb.append(np.broadcast_to(rgb, (n, 3)).astype('f8'))
        mask = np.zeros((n, 4))
        mask[:, 0], mask[:, 1], mask[:, 2], mask[:, 3] = recolour, rough, snow, wind
        self.mask.append(mask)
        self.nor.append(np.full((n, 3), np.nan) if nor is None else np.asarray(nor, 'f8'))
        self.count += n

    def box(self, centre, size, rgb, turn=None, skip='', taper=1.0, **mask):
        """skip: faces to leave out, of 'x X y Y z Z' (lower case is the negative side). taper: size of the top."""
        s = np.asarray(size) / 2
        c = np.array([[x, y, z] for z in (-1, 1) for y in (-1, 1) for x in (-1, 1)], 'f8')
        c[4:, :2] *= taper
        c = c * s
        if turn is not None:
            c = c @ np.asarray(turn).T
        faces = {'z': (0, 2, 3, 1), 'Z': (4, 5, 7, 6), 'y': (0, 1, 5, 4), 'Y': (3, 2, 6, 7), 'x': (2, 0, 4, 6), 'X': (1, 3, 7, 5)}
        pos, tri = [], []
        for key, f in faces.items():
            if key in skip:
                continue
            n = len(pos)
            pos += [c[i] for i in f]
            tri += [(n, n + 1, n + 2), (n, n + 2, n + 3)]
        self.add(np.array(pos) + centre, tri, rgb, **mask)

    def tube(self, points, radii, rgb, sides=6, ends=(True, True), flat=1.0, across=None, **mask):
        """A tube along points. radii: one number, one per point, or (n, 2) for ellipses. rgb may be per point."""
        p = np.asarray(points, 'f8')
        n = len(p)
        r = np.asarray(radii, 'f8')
        r = np.broadcast_to(r[..., None] if r.ndim == 1 else r, (n, 2)) if r.ndim else np.full((n, 2), float(r))
        d = unit(np.gradient(p, axis=0)) if n > 2 else np.tile(unit(p[1] - p[0]), (2, 1))
        ref = np.asarray(across, 'f8') if across is not None else np.where(np.abs(d[:1, 2:]) > 0.8, [[1.0, 0, 0]], [[0, 0, 1.0]])[0]
        s = unit(ref - d * (d @ ref)[:, None])
        if across is None:  # carry the frame along, so that a sharp bend does not twist the tube
            s = s.copy()
            for i in range(1, n):
                s[i] = unit(s[i - 1] - d[i] * (d[i] @ s[i - 1]))
        u = np.cross(d, s)
        a = (np.arange(sides) + 0.5) / sides * 2 * np.pi
        ring = p[:, None] + s[:, None] * (np.cos(a)[None, :, None] * r[:, :1, None]) + u[:, None] * (np.sin(a)[None, :, None] * r[:, 1:, None]) * flat
        pos = ring.reshape(-1, 3)
        k = np.arange(sides)
        tri = []
        for i in range(n - 1):
            x, y = i * sides + k, i * sides + (k + 1) % sides
            tri += [np.stack([x, y, y + sides], 1), np.stack([x, y + sides, x + sides], 1)]
        fan = np.stack([np.zeros(sides - 2, int), np.arange(1, sides - 1), np.arange(2, sides)], 1)
        if ends[0]:
            tri.append(fan[:, ::-1])
        if ends[1]:
            tri.append(fan + (n - 1) * sides)
        rgb = np.asarray(rgb, 'f8')
        if rgb.ndim == 2:
            rgb = np.repeat(rgb, sides, 0)
        self.add(pos, np.concatenate(tri), rgb, **mask)

    def ball(self, centre, size, rgb, level=1, turn=None, **mask):
        v, t = icosphere(level)
        v = v * np.asarray(size)
        if turn is not None:
            v = v @ np.asarray(turn).T
        self.add(v + centre, t, rgb, **mask)

    def quad(self, corners, rgb, both=False, **mask):
        """Counter-clockwise from the front."""
        self.add(corners, [(0, 1, 2), (0, 2, 3)] + ([(2, 1, 0), (3, 2, 0)] if both else []), rgb, **mask)

    def text(self, words, centre, height, rgb, right=(1, 0, 0), up=(0, 0, 1), stroke=1.0, **mask):
        """Block letters as thin flat bars, just in front of a board."""
        right, up = np.asarray(right, 'f8'), np.asarray(up, 'f8')
        unit_ = height / 7
        width = sum(3.2 if c == ' ' else (3.0 if c == 'I' else 5.9) for c in words) - 1.2
        x = -width / 2
        for c in words:
            if c == ' ':
                x += 3.2
                continue
            shift = -1.1 if c == 'I' else 0
            for x0, y0, x1, y1 in LETTERS[c]:
                a, b = np.array([x + 0.5 + shift + x0, y0 - 3.0]), np.array([x + 0.5 + shift + x1, y1 - 3.0])
                d = unit(b - a)
                q = np.array([-d[1], d[0]]) * stroke / 2
                a, b = a - d * stroke / 2, b + d * stroke / 2
                self.quad([centre + (right * e[0] + up * e[1]) * unit_ for e in (a - q, b - q, b + q, a + q)], rgb, **mask)
            x += 3.0 if c == 'I' else 5.9

    def cap(self, centre, size, rgb=SNOW, turn=0.0, seed=0, nx=3, ny=2, thick=None):
        """A lumpy layer of snow on a flat top: size is x, y, height."""
        rng = np.random.default_rng(seed)
        x, y = np.linspace(-1, 1, nx + 1), np.linspace(-1, 1, ny + 1)
        g = np.array([[a, b] for a in x for b in y])
        edge = np.minimum(1 - np.abs(g[:, 0]), 1 - np.abs(g[:, 1]))
        h = np.where(edge > 1e-6, size[2] * rng.uniform(0.75, 1.15, len(g)), 0)
        wob = np.where(edge[:, None] > 1e-6, rng.uniform(-0.12, 0.12, g.shape), rng.uniform(-0.05, 0.03, g.shape))
        top = np.concatenate([(g * (1 + 0) + wob) * [size[0] / 2, size[1] / 2], h[:, None]], 1)
        top = top @ rot(z=turn).T
        c = ny + 1
        tri = []
        for i in range(nx):
            for j in range(ny):
                a = i * c + j
                tri += [(a, a + c, a + c + 1), (a, a + c + 1, a + 1)]
        self.add(top + centre, tri, rgb, rough=0.6, snow=1.0)

    def finish(self, crease=42, occlusion=True):
        """Normals smooth up to `crease` degrees; darker towards the ground and under overhangs."""
        pos, tri, rgb, mask, given = np.concatenate(self.pos), np.concatenate(self.tri), np.concatenate(self.rgb), np.concatenate(self.mask), np.concatenate(self.nor)
        a, b, c = pos[tri[:, 0]], pos[tri[:, 1]], pos[tri[:, 2]]
        face = np.cross(b - a, c - a)
        keep = np.linalg.norm(face, axis=1) > 1e-10
        tri, face = tri[keep], face[keep]
        flat = unit(face)
        _, where = np.unique(np.round(pos * 5000).astype('i8'), axis=0, return_inverse=True)
        where = where.ravel()
        corner = where[tri]
        order = np.argsort(corner.ravel(), kind='stable')
        owner = order // 3
        starts = np.searchsorted(corner.ravel()[order], np.arange(where.max() + 2))
        limit = np.cos(np.radians(crease))
        nor = np.empty((len(tri), 3, 3))
        for f in range(len(tri)):
            for k in range(3):
                w = corner[f, k]
                near = owner[starts[w]:starts[w + 1]]
                near = near[flat[near] @ flat[f] > limit]
                nor[f, k] = face[near].sum(0)
        nor = unit(nor.reshape(-1, 3))
        index = tri.ravel()
        known = ~np.isnan(given[index, 0])
        nor[known] = given[index][known]
        out = {'pos': pos[index], 'nor': nor, 'rgb': rgb[index].copy(), 'mask': mask[index], 'tri': np.arange(len(index)).reshape(-1, 3)}
        if occlusion:
            shade = (0.72 + 0.28 * np.clip(out['pos'][:, 2] / 0.5, 0, 1)) * (0.80 + 0.20 * np.clip(nor[:, 2] + 0.6, 0, 1))
            out['rgb'] *= np.where(out['mask'][:, 2] > 0.5, 1, shade)[:, None]
        return out
