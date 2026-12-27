"""Boulders: broken rock with a cap of snow that sinks into the stone at its rim. Plain Python."""
import numpy as np

import glb
from fronds import icosphere, unit
from solids import SNOW, Shape, lin

# size in metres (longest side), proportions, seed, planes that cut the rock
SHAPES = [
    ('boulder_a', 4.0, (1.0, 0.72, 0.62), 4, 15),
    ('boulder_b', 2.6, (1.0, 0.85, 0.50), 9, 13),
    ('boulder_c', 1.8, (1.0, 0.86, 0.70), 17, 12),
    ('boulder_d', 1.1, (1.0, 0.66, 0.55), 26, 11),
    ('boulder_e', 0.6, (1.0, 0.80, 0.60), 31, 10),
]


def geodesic(n):
    """An icosahedron with every face divided into n x n."""
    v, t = icosphere(0)
    points, tris = [], []
    for a, b, c in v[t]:
        start = len(points)
        index = {}
        for i in range(n + 1):
            for j in range(n + 1 - i):
                index[i, j] = start + len(index)
                points.append(a + (b - a) * i / n + (c - a) * j / n)
        for i in range(n):
            for j in range(n - i):
                tris.append((index[i, j], index[i + 1, j], index[i, j + 1]))
                if i + j < n - 1:
                    tris.append((index[i + 1, j], index[i + 1, j + 1], index[i, j + 1]))
    points = unit(np.array(points))
    _, first, inverse = np.unique(np.round(points * 1e5).astype(int), axis=0, return_index=True, return_inverse=True)
    return points[first], inverse.ravel()[np.array(tris)]


class Rock:
    def __init__(self, size, shape, seed, planes):
        rng = np.random.default_rng(seed)
        self.size, self.shape = size, np.array(shape)
        self.normals = unit(rng.normal(0, 1, (planes, 3)))
        self.depth = rng.uniform(0.62, 0.95, planes)
        self.waves = [(unit(rng.normal(0, 1, 3)) * f, rng.uniform(0, 6.28), g) for f, g in ((2.2, 0.07), (3.7, 0.05), (6.1, 0.035), (9.5, 0.022), (15, 0.012)) for _ in range(3)]

    def noise(self, d):
        return sum(np.sin(d @ k + p) * g for k, p, g in self.waves)

    def surface(self, d):
        facing = np.maximum(d @ self.normals.T, 1e-3)
        reach = np.minimum((self.depth / facing).min(1), 1.05)
        p = d * (reach * (1 + self.noise(d)))[:, None] * self.shape * self.size / 2.1
        p[:, 2] += self.shape[2] * self.size / 2.1 * 0.45  # about a quarter is below the ground
        return p


def normals(p, t):
    n = np.zeros_like(p)
    face = np.cross(p[t[:, 1]] - p[t[:, 0]], p[t[:, 2]] - p[t[:, 0]])
    for k in range(3):
        np.add.at(n, t[:, k], face)
    return unit(n)


def boulder(size, shape, seed, planes, fine, snow_fine):
    rock, out = Rock(size, shape, seed, planes), Shape()
    d, t = geodesic(fine)
    p = rock.surface(d)
    n = normals(p, t)
    keep = p[t][:, :, 2].max(1) > -0.12 * size * shape[2]
    light, dark = lin(104, 104, 107), lin(52, 53, 58)
    tone = np.clip(0.45 + rock.noise(d * 2.3 + 1.7) * 3.2 + 0.25 * n[:, 2], 0, 1)[:, None]
    shade = np.clip(0.45 + 0.75 * np.clip(p[:, 2:] / (0.35 * size), 0, 1), 0, 1)
    out.add(p, t[keep], (dark + (light - dark) * tone) * shade, rough=0.88)

    d, t = geodesic(snow_fine)
    p = rock.surface(d)
    n = normals(p, t)
    q = np.clip((n[:, 2] + rock.noise(d * 1.7) * 1.6 - 0.50) / 0.30, 0, 1)
    q = q * q * (3 - 2 * q)
    keep = q[t].max(1) > 0
    thick = 0.085 * size ** 0.75
    cap = p + [0, 0, 1] * (q * thick * (1 + rock.noise(d * 3) * 1.5))[:, None] - n * ((1 - q) * 0.035 * size)[:, None]
    out.add(cap, t[keep], SNOW, rough=0.6, snow=1.0)
    return out.finish(50, occlusion=False)


def main():
    meshes = {}
    for name, size, shape, seed, planes in SHAPES:
        for lod, (fine, snow_fine) in enumerate(((6, 5), (2, 3))):
            m = meshes[f'{name}_{lod}'] = glb.weld(boulder(size, shape, seed, planes, fine, snow_fine))
        a, b = meshes[f'{name}_0'], meshes[f'{name}_1']
        print(f'{name}: {len(a["tri"])} / {len(b["tri"])} triangles, size {np.ptp(a["pos"], axis=0).round(2)}, top {a["pos"][:, 2].max():.2f} m', flush=True)
    glb.write('boulders.glb', meshes)


if __name__ == '__main__':
    main()
