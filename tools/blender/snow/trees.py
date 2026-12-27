"""
Builds the conifers from the branch atlas: plain Python with numpy, no Blender needed.

COLOR_0: R ambient occlusion, G wind sway, B random phase per branch, A distance along the branch (0 at the trunk).
"""
import numpy as np

import glb
from fronds import curve, fold, unit
from layout import BARK, BARK_METRES, SIZE, metres, rect

SPECS = {
    # crown: height of the lowest branches; reach: radius there; taper: < 1 is fuller, > 1 more spiky
    'spruce_tall': dict(seed=3, height=24.0, crown=0.7, reach=2.95, taper=0.74, step=0.42, ring=7, trunk=0.27, droop=(48, 26), pitch=(4, 30)),
    'spruce_mid': dict(seed=8, height=17.0, crown=0.5, reach=2.5, taper=0.76, step=0.35, ring=7, trunk=0.20, droop=(46, 26), pitch=(6, 32)),
    'spruce_slim': dict(seed=15, height=20.0, crown=1.0, reach=1.6, taper=0.55, step=0.36, ring=6, trunk=0.19, droop=(58, 34), pitch=(-4, 22), gaps=0.12),
    'fir_wide': dict(seed=21, height=13.0, crown=0.35, reach=3.1, taper=0.78, step=0.31, ring=8, trunk=0.20, droop=(34, 16), pitch=(8, 34)),
    'young': dict(seed=34, height=5.0, crown=0.15, reach=1.3, taper=0.80, step=0.17, ring=7, trunk=0.06, droop=(36, 14), pitch=(12, 40)),
}


class Mesh:
    def __init__(self):
        self.parts, self.count = [], 0

    def add(self, pos, nor, uv, color, tri):
        self.parts.append((pos, nor, uv, color, np.asarray(tri) + self.count))
        self.count += len(pos)

    def done(self):
        pos, nor, uv, color, tri = (np.concatenate(x) for x in zip(*self.parts))
        return {'pos': pos, 'nor': nor, 'uv': uv, 'color': color, 'tri': tri}


def grid(rows, columns):
    """Triangles of a grid; rows run along the branch, columns across it."""
    i, j = (a.ravel() for a in np.mgrid[0:rows - 1, 0:columns - 1])
    a, b, c, d = i * columns + j, (i + 1) * columns + j, (i + 1) * columns + j + 1, i * columns + j + 1
    return np.concatenate([np.stack([a, b, c], 1), np.stack([a, c, d], 1)])


def smooth(x):
    x = np.clip(x, 0, 1)
    return x * x * (3 - 2 * x)


class Tree:
    def __init__(self, name, spec):
        self.name, self.spec = name, spec
        self.rng = np.random.default_rng(spec['seed'])
        self.height = spec['height']
        rng = self.rng
        # The trunk leans and wanders a little.
        self.lean = rng.normal(0, 0.006, 2)
        self.wave = rng.uniform(0, 6.28, 2)
        self.branches = self.grow()

    def axis(self, z):
        z = np.asarray(z, 'f8')
        t = np.clip(z / self.height, 0, 1)
        x = self.lean[0] * z + 0.10 * t * np.sin(t * 5 + self.wave[0])
        y = self.lean[1] * z + 0.10 * t * np.sin(t * 6 + self.wave[1])
        return np.stack([x, y, z], -1)

    def reach(self, z):
        s = self.spec
        t = np.clip((np.asarray(z) - s['crown']) / (self.height - s['crown']), 0, 1)
        return s['reach'] * (1 - t) ** s['taper'] * (0.80 + 0.20 * np.minimum(t / 0.10, 1)) + 0.10

    def trunk_radius(self, z):
        t = np.clip(np.asarray(z) / self.height, 0, 1)
        return self.spec['trunk'] * ((1 - t) ** 0.85 * 0.96 + 0.04) * (1 + 0.45 * np.exp(-np.maximum(z, 0) / (self.spec['trunk'] * 1.4)))

    def grow(self):
        """Every branch of the full tree. Lower levels of detail take a part of this list."""
        s, rng, out = self.spec, self.rng, []
        z, turn = s['crown'], rng.uniform(0, 6.28)
        while z < self.height * 0.955:
            t = (z - s['crown']) / (self.height - s['crown'])
            radius = float(self.reach(z))
            ring = max(4, round(s['ring'] * (1 - 0.30 * t)))
            for k in range(ring):
                if rng.random() < s.get('gaps', 0.05):
                    continue
                h = z + rng.uniform(-0.5, 0.5) * s['step']
                length = radius * rng.uniform(0.74, 1.16) * (1.12 - 0.05 * t)
                if rng.random() < 0.07:
                    length *= 0.6
                pitch = np.radians(np.interp(t, (0, 1), s['pitch']) + rng.normal(0, 6))
                droop = np.radians(np.interp(t, (0, 1), s['droop']) + rng.normal(0, 7))
                out.append(dict(
                    z=max(h, 0.12), azimuth=turn + (k + rng.uniform(-0.28, 0.28)) / ring * 2 * np.pi, length=length, t=t,
                    pitch=pitch, droop=droop, lift=np.radians(rng.uniform(6, 26)), roll=rng.normal(0, 0.24 + 0.12 * t), tent=rng.uniform(0.38, 0.72) + 0.2 * t,
                    phase=rng.random(), pick=rng.random(), flip=rng.random() < 0.5, width=rng.uniform(0.9, 1.12), rank=rng.random(), curtain=rng.random()))
            turn += 2.4
            z += s['step'] * rng.uniform(0.85, 1.15) * (1 - 0.35 * t)
        return out

    def shade(self, pos, along, phase):
        """Vertex colour for points of a branch."""
        z = np.clip(pos[:, 2], 0, self.height)
        centre = self.axis(z)
        r = np.hypot(pos[:, 0] - centre[:, 0], pos[:, 1] - centre[:, 1])
        t = z / self.height
        out = smooth(r / (self.reach(z) * 0.95))
        ao = (0.34 + 0.66 * out) * (0.74 + 0.26 * smooth(t * 1.6))
        ao = ao + (1 - ao) * smooth((t - 0.72) / 0.28) * 0.6
        sway = np.clip(0.55 * t ** 1.4 + 0.45 * along ** 1.3, 0, 1)
        return np.stack([ao, sway, np.full(len(pos), phase), along], 1)

    def soft_normal(self, pos, face):
        """Outwards from the trunk, with a little of the card itself."""
        centre = self.axis(np.clip(pos[:, 2], 0, self.height))
        radial = unit((pos - centre) * [1, 1, 0])
        return unit(radial * 0.85 + [0, 0, 0.42] + face * 0.40)

    def card(self, mesh, b, segments, columns, widen=1.0, longer=1.0):
        L = b['length'] * longer
        if L > 2.0:
            cell = 'snowed' if b['pick'] < 0.28 else 'long_a' if b['pick'] < 0.64 else 'broken' if b['pick'] < 0.76 else 'long_b'
        elif L > 1.05:
            cell = 'long_b' if b['pick'] < 0.25 else 'short_a' if b['pick'] < 0.55 else 'short_b' if b['pick'] < 0.8 else 'broken' if b['pick'] < 0.88 else 'snowed'
        else:
            cell = 'short_a' if b['pick'] < 0.35 else 'sprig' if b['pick'] < 0.6 else 'short_b'
        cl, cw = metres(cell)
        width = L * cw / cl * b['width'] * widen * (1.0 if L > 1.2 else 1.1)
        start = self.axis(b['z'])
        line, normal, side = curve(start, b['azimuth'], L, b['pitch'], b['droop'], b['lift'])
        low = line[:, 2].min()
        if low < 0.08:  # lies on the snow instead of going through it
            line[:, 2] += np.linspace(0, 1, len(line)) ** 0.7 * (0.08 - low)
            line[:, 2] = np.maximum(line[:, 2], 0.05)
        along = np.linspace(0, 1, segments + 1) ** 0.9
        across = np.linspace(-1, 1, columns)
        a, c = np.repeat(along, columns), np.tile(across, segments + 1)
        pos, _, _, face = fold(a, c * width / 2, np.zeros(len(a)), line, normal, side, b['roll'], b['tent'])
        if columns == 2:
            face = np.repeat(face.reshape(-1, 2, 3).mean(1), 2, 0)
        u0, v0, u1, v1 = rect(cell)
        flip = -1 if b['flip'] else 1
        uv = np.stack([u0 + (u1 - u0) * a, (v0 + v1) / 2 - flip * c * (v1 - v0) / 2], 1)
        mesh.add(pos, self.soft_normal(pos, face), uv, self.shade(pos, a, b['phase']), grid(segments + 1, columns))
        return line

    def curtain(self, mesh, b, line, segments):
        """Twigs that hang under the branch: they fill the view from the side."""
        u0, v0, u1, v1 = rect('curtain')
        along = np.linspace(0.12, 0.97, segments + 1)
        drop = b['length'] * 0.27 * (0.8 + 0.5 * b['curtain'])
        at = np.stack([np.interp(along * (len(line) - 1), np.arange(len(line)), line[:, k]) for k in range(3)], 1)
        out = np.array([-np.sin(b['azimuth']), np.cos(b['azimuth']), 0])
        swing = out * drop * (0.35 if b['flip'] else -0.35)
        low = at + swing - [0, 0, drop]
        low[:, 2] = np.maximum(low[:, 2], 0.03)
        pos = np.stack([low, at + [0, 0, 0.02]], 1).reshape(-1, 3)
        a = np.repeat(along, 2)
        shift = (b['curtain'] - 0.5) * 0.12
        u = u0 + (u1 - u0) * np.clip(a + shift, 0, 1)
        uv = np.stack([u, np.tile([v1, v0], segments + 1)], 1)
        color = self.shade(pos, a, b['phase'])
        color[::2, 0] *= 0.8
        mesh.add(pos, self.soft_normal(pos, np.tile(out * (1 if b['flip'] else -1), (len(pos), 1))), uv, color, grid(segments + 1, 2))

    def leader(self, mesh, fins, segments):
        """The top: a thin shoot with short twigs, as fins around the axis."""
        u0, v0, u1, v1 = rect('top')
        length = min(1.7, self.height * 0.085 + 0.15)
        width = length * (v1 - v0) / (u1 - u0) * 0.80
        for k in range(fins):
            angle = k / fins * np.pi + 0.4
            out = np.array([np.cos(angle), np.sin(angle), 0])
            bend = np.array([-out[1], out[0], 0])
            along, across = np.linspace(0, 1, segments + 1), np.array([-1, 0, 1])
            a, c = np.repeat(along, 3), np.tile(across, segments + 1)
            pos = self.axis(self.height - length * (1 - a)) + out * (c * width / 2)[:, None] + bend * (np.abs(c) * width * 0.16)[:, None]
            pos[:, 2] -= np.abs(c) * width * 0.12
            uv = np.stack([u0 + (u1 - u0) * a, (v0 + v1) / 2 - c * (v1 - v0) / 2], 1)
            color = self.shade(pos, a * 0.4, 0.5)
            color[:, 0] = np.maximum(color[:, 0], 0.8)
            nor = unit(out * c[:, None] + [0, 0, 0.6] + bend * 0.2)
            mesh.add(pos, nor, uv, color, grid(segments + 1, 3))

    def trunk(self, mesh, sides, rings, top=1.0, radius=None):
        z = np.concatenate([[-0.5], np.linspace(0, 1, rings) ** 1.15 * self.height * top])
        if rings < 4:
            z = np.array([-0.5, self.height * top])
        k = np.arange(sides + 1)
        a = k / sides * 2 * np.pi
        centre = self.axis(z)
        r = (radius or self.trunk_radius)(z)
        ring = np.stack([np.cos(a), np.sin(a), 0 * a], 1)
        pos = (centre[:, None] + ring[None] * r[:, None, None]).reshape(-1, 3)
        x, _, w, _ = BARK
        u = (x + 4 + (w - 8) * (0.5 - 0.5 * np.cos(a))) / SIZE
        uv = np.stack([np.tile(u, len(z)), np.repeat(-z / BARK_METRES, sides + 1)], 1)
        t = np.clip(pos[:, 2] / self.height, 0, 1)
        inside = 0.42 + 0.58 * smooth((t - 0.45) / 0.5) if self.name != 'snag' else np.full(len(pos), 0.95)
        color = np.stack([inside, 0.55 * t ** 1.4, np.zeros(len(pos)), np.zeros(len(pos))], 1)
        tri = grid(len(z), sides + 1)[:, ::-1]
        mesh.add(pos, np.tile(ring, (len(z), 1)), uv, color, tri)

    def level(self, lod):
        mesh = Mesh()
        if lod == 0:
            self.trunk(mesh, 9, 13)
            for b in self.branches:
                L = b['length']
                line = self.card(mesh, b, 4 if L > 1.6 else 3 if L > 0.8 else 2, 3)
                if L > 0.55 and b['curtain'] < 0.72:
                    self.curtain(mesh, b, line, 3 if L > 1.6 else 2)
            self.leader(mesh, 3, 3)
        elif lod == 1:
            self.trunk(mesh, 5, 6)
            budget = 1200 - 60 - 24
            keep = min(1, budget / (len(self.branches) * 9.5))
            grow = keep ** -0.42
            for b in self.branches:
                if b['rank'] > keep:
                    continue
                line = self.card(mesh, b, 2, 3, grow, 1.02)
                if b['length'] > 0.6 and b['curtain'] < 0.45:
                    self.curtain(mesh, b, line, 1)
            self.leader(mesh, 2, 2)
        else:
            self.tiers(mesh)
        return glb.weld(mesh.done())

    def tiers(self, mesh):
        """About 200 triangles: slices of a whole tree seen from the side, each bent around the trunk."""
        self.trunk(mesh, 3, 2)
        rng = np.random.default_rng(self.spec['seed'] + 1)
        z, top, slices = self.spec['crown'] * 0.3, self.height, []
        smallest = self.height / 19
        while z < top - smallest * 1.2:
            r = float(self.reach(z + 0.2))
            tall = max(r * 2 / 2.42 * 1.15, smallest * 1.5)
            slices.append((z, r, tall))
            z += max(tall * 0.62, smallest)
        for n, (z, r, tall) in enumerate(slices):
            for k in range(3):
                angle = (k + rng.uniform(-0.15, 0.15)) / 3 * np.pi + n * 0.55
                out = np.array([np.cos(angle), np.sin(angle), 0])
                bend = np.array([-out[1], out[0], 0]) * (0.24 if (n + k) % 2 else -0.24)
                cell = 'tier_a' if (n + k) % 2 else 'tier_b'
                u0, v0, u1, v1 = rect(cell)
                c = np.tile([-1.0, 0.0, 1.0], 2)
                up = np.repeat([0.0, 1.0], 3)
                h = z + rng.uniform(-0.08, 0.08) * tall
                pos = self.axis(np.maximum(h + up * tall, 0)) + out * (c * r * 1.06)[:, None] + bend * (np.abs(c) * r)[:, None]
                nor = unit(out * c[:, None] * 0.9 + [0, 0, 0.55])
                color = self.shade(pos, np.abs(c), rng.random())
                # One card stands for the inside and the outside of the crown.
                color[:, 0] = np.maximum(color[:, 0], 0.62 + 0.2 * np.abs(c))
                uv = np.stack([(u0 + u1) / 2 + c * (u1 - u0) / 2, v1 + (v0 - v1) * up], 1)
                mesh.add(pos, nor, uv, color, np.array([[0, 1, 4], [0, 4, 3], [1, 2, 5], [1, 5, 4]]))
        self.leader(mesh, 2, 1)


class Snag(Tree):
    """A dead spruce: broken off, grey, with bare drooping stubs."""

    def __init__(self):
        super().__init__('snag', dict(seed=55, height=11.0, crown=1.6, reach=1.5, taper=0.55, step=0.42, ring=4, trunk=0.19, droop=(30, 20), pitch=(-6, 6), gaps=0.35))

    def trunk_radius(self, z):
        t = np.clip(np.asarray(z) / self.height, 0, 1)
        return self.spec['trunk'] * (1 - 0.62 * t) * (1 + 0.5 * np.exp(-np.maximum(z, 0) / 0.25))

    def limb(self, mesh, line, radius, sides, steps, phase):
        at = np.linspace(0, 1, steps + 1)
        p = np.stack([np.interp(at * (len(line) - 1), np.arange(len(line)), line[:, k]) for k in range(3)], 1)
        d = unit(np.gradient(p, axis=0))
        s = unit(np.cross(d, [0, 0, 1]))
        up = np.cross(s, d)
        a = np.arange(sides + 1) / sides * 2 * np.pi
        ring = s[:, None] * np.cos(a)[None, :, None] + up[:, None] * np.sin(a)[None, :, None]
        r = radius * (1 - 0.85 * at)
        pos = (p[:, None] + ring * r[:, None, None]).reshape(-1, 3)
        u = (4 + (BARK[2] - 8) * (0.12 + 0.5 * (0.5 + 0.5 * np.sin(np.tile(a, steps + 1))))) / SIZE
        uv = np.stack([u, np.repeat(at, sides + 1) * 0.2 + phase], 1)
        t = np.clip(pos[:, 2] / self.height, 0, 1)
        along = np.repeat(at, sides + 1)
        color = np.stack([0.75 + 0.25 * along, np.clip(0.55 * t ** 1.4 + 0.3 * along, 0, 1), np.full(len(pos), phase), along], 1)
        mesh.add(pos, ring.reshape(-1, 3), uv, color, grid(steps + 1, sides + 1))

    def level(self, lod):
        mesh = Mesh()
        self.trunk(mesh, (9, 6, 3)[lod], (12, 6, 4)[lod], 0.96)
        # Splinters where the top broke off.
        tip = self.axis(self.height * 0.955)
        r = float(self.trunk_radius(self.height))
        for k in range((5, 3, 1)[lod]):
            a = k * 1.3
            base = tip + np.array([np.cos(a), np.sin(a), 0]) * r * 0.55
            line = base + np.linspace(0, 1, 8)[:, None] * np.array([np.cos(a) * 0.05, np.sin(a) * 0.05, 0.25 + 0.4 * ((k * 0.37) % 1)])
            self.limb(mesh, line, r * 0.55, 3, 1, 0.1 * k)
        keep = (1, 0.65, 0.35)[lod]
        rng = np.random.default_rng(6)
        for b in self.branches:
            forks = rng.uniform(0.35, 0.8, 3), rng.choice([-1, 1], 3), rng.uniform(0.25, 0.5, 3)
            if b['rank'] > keep:
                continue
            line, _, _ = curve(self.axis(b['z']), b['azimuth'], b['length'] * b['width'], b['pitch'], b['droop'], b['lift'])
            thick = 0.018 + 0.012 * b['length']
            self.limb(mesh, line, thick * (1, 1.15, 1.5)[lod], 3 if lod < 2 else 2, (4, 2, 1)[lod], b['phase'])
            for f, turn, ln in zip(*forks):
                if lod > 1 or (lod == 1 and ln < 0.4):
                    continue
                p = line[int(f * (len(line) - 1))]
                sub, _, _ = curve(p, b['azimuth'] + turn * 0.8, b['length'] * ln, -0.2, 0.5, 0.1)
                self.limb(mesh, sub, thick * 0.5, 3, 2 if lod == 0 else 1, b['phase'])
        return glb.weld(mesh.done())


def main():
    meshes = {}
    for name, spec in [*SPECS.items(), ('snag', None)]:
        tree = Snag() if name == 'snag' else Tree(name, spec)
        line = f'{name}: {len(tree.branches)} branches,'
        for lod in range(3):
            m = meshes[f'{name}_{lod}'] = tree.level(lod)
            line += f' LOD{lod} {len(m["tri"])} triangles {len(m["pos"])} vertices,'
        r = np.hypot(meshes[f'{name}_0']['pos'][:, 0], meshes[f'{name}_0']['pos'][:, 1]).max()
        print(line, f'radius {r:.2f} m', flush=True)
    glb.write('trees.glb', meshes)


if __name__ == '__main__':
    main()
