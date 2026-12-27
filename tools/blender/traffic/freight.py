"""Pieces that box truck and articulated lorry share."""
import math


def corrugation(v, x, y0, y1, z0, z1, pitch, depth, mat):
    """Pressed trapezoid ribs as one folded sheet, standing in the (y, z) plane."""
    count = max(1, round((y1 - y0) / pitch))
    step = (y1 - y0) / count
    pts = []
    for i in range(count):
        a = y0 + i * step
        pts += [(a, 0), (a + step * 0.36, 0), (a + step * 0.46, depth), (a + step * 0.86, depth), (a + step * 0.96, 0)]
    pts.append((y1, 0))
    verts, faces = [], []
    for y, d in pts:
        verts += [(x - d, y, z0), (x - d, y, z1)]
    for i in range(len(pts) - 1):
        faces.append([2 * i, 2 * i + 2, 2 * i + 3, 2 * i + 1])
    v.d.add(verts, faces, mat, None, True)


def rear_doors(d, y0, z0, z1, h, near):
    """Back of a cargo box at y0: portal frame, two doors, hinges and locking bars. `h` is half the width."""
    fine = 0.012 if near else 0
    # Rear portal frame.
    d.box((0.13, 0.12, z1 - z0), (h - 0.065, y0 + 0.06, (z0 + z1) / 2), 'alu', 0.014 if near else 0, mirror=True)
    d.box((2 * h - 0.2, 0.12, 0.17), (0, y0 + 0.06, z1 - 0.085), 'alu', fine)
    d.box((2 * h - 0.2, 0.12, 0.14), (0, y0 + 0.06, z0 + 0.07), 'alu', fine)
    # Doors: two leaves with a rubber seal, recessed panels, hinges and two locking bars each.
    dz0, dz1 = z0 + 0.15, z1 - 0.18
    mid, tall = (dz0 + dz1) / 2, dz1 - dz0
    d.box((2 * h - 0.25, 0.04, tall + 0.02), (0, y0 + 0.075, mid), 'rubber')
    d.box((h - 0.15, 0.04, tall - 0.02), ((h - 0.14) / 2 + 0.006, y0 + 0.045, mid), 'panel', 0.012 if near else 0, mirror=True)
    if near:
        for z, t in ((dz0 + tall * 0.17, tall * 0.26), (dz0 + tall * 0.50, tall * 0.30), (dz0 + tall * 0.83, tall * 0.26)):
            d.box((h - 0.33, 0.014, t), ((h - 0.14) / 2 + 0.006, y0 + 0.028, z), 'panel', 0.0069, mirror=True)
    for x in (0.28, 0.80):
        d.tube([(x, y0 + 0.004, z0 + 0.05), (x, y0 + 0.004, z1 - 0.08)], 0.017, 'metal', 8 if near else 4, mirror=True)
        if near:
            for z in (z0 + 0.07, z1 - 0.10):
                d.box((0.09, 0.05, 0.07), (x, y0 + 0.0, z), 'metal', 0.01, mirror=True)
            for z in (dz0 + 0.42, mid + 0.22, dz1 - 0.32):
                d.box((0.075, 0.035, 0.045), (x, y0 + 0.012, z), 'metal', 0.008, mirror=True)
            d.box((0.30, 0.016, 0.03), (x - 0.10, y0 - 0.018, dz0 + 0.62 + (0.09 if x > 0.5 else 0)), 'metal', 0.006, mirror=True, rot=(0, 0.06, 0))
            d.box((0.05, 0.03, 0.07), (x - 0.22, y0 - 0.004, dz0 + 0.62 + (0.09 if x > 0.5 else 0)), 'metal', 0.006, mirror=True)
    if near:
        for i in range(4):
            z = dz0 + 0.22 + i * (tall - 0.44) / 3
            d.box((0.15, 0.022, 0.06), (h - 0.17, y0 + 0.016, z), 'metal', 0.006, mirror=True)
            d.tube([(h - 0.125, y0 - 0.004, z - 0.05), (h - 0.125, y0 - 0.004, z + 0.05)], 0.014, 'metal', 6, mirror=True)


def mudguard(d, y, z, reach, tall, x0, x1, near, mat='plastic'):
    """Arched sheet over a wheel, seen from both sides."""
    steps = 8 if near else 4
    for sign in (1, -1):
        verts, faces = [], []
        for i in range(steps + 1):
            a = math.pi * (0.04 + 0.92 * i / steps)
            for x in (x0, x1):
                verts.append((sign * x, y + math.cos(a) * reach, z + math.sin(a) * tall))
        for i in range(steps):
            quad = [2 * i, 2 * i + 1, 2 * i + 3, 2 * i + 2]
            faces += [quad, quad[::-1]]
        d.add(verts, faces, mat)
