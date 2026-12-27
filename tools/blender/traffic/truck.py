"""Box truck: rounded cab, corrugated cargo box, chassis. Light signature from the art bible: a thin red line up both
rear posts, a bar at the top, lamp blocks at the feet and a dotted line along the lower side."""
import math

from common import Vehicle, above, both, nose, nose_line, side_line, sides
from kit import curve, loft, prism, rect, ribbon, rounded, symmetric

CAB = [2.22, 2.30, 2.55, 2.9, 3.3, 3.55, 3.75, 3.95, 4.12, 4.25]
BOX_REAR, BOX_FRONT, BOX_LOW, BOX_TOP, BOX_HALF = -4.17, 2.06, 1.14, 3.6, 1.25


def cab_front(x, z):
    profile = curve([(0.44, -0.06), (0.60, 0.02), (1.0, 0.02), (1.42, -0.02), (2.0, -0.18), (2.6, -0.40), (2.78, -0.50)], z)
    return profile - 0.20 * (abs(x) / 1.2) ** 3.2


CAB_LINES = [
    ('floor0', [(2.2, 0, 0.45), (4.25, 0, 0.45)]),
    ('floor1', [(2.2, 0.55, 0.45), (4.25, 0.52, 0.45)]),
    ('floorE', [(2.2, 1.08, 0.45), (4.25, 1.02, 0.45)]),
    ('sill', [(2.2, 1.17, 0.56), (4.25, 1.12, 0.56)]),
    ('low', [(2.2, 1.20, 0.95), (4.25, 1.15, 0.95)]),
    ('mid', [(2.2, 1.20, 1.30), (4.25, 1.15, 1.28)]),
    ('belt', [(2.2, 1.18, 1.52), (4.25, 1.13, 1.46)]),
    ('upper', [(2.2, 1.13, 2.12), (4.25, 1.08, 2.02)]),
    ('rail', [(2.2, 1.03, 2.68), (3.3, 1.02, 2.68), (4.25, 0.96, 2.58)]),
    ('roof1', [(2.2, 0.55, 2.80), (3.3, 0.55, 2.80), (4.25, 0.50, 2.68)]),
    ('roof0', [(2.2, 0, 2.82), (3.3, 0, 2.82), (4.25, 0, 2.70)]),
]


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


def build(spec, lod):
    v = Vehicle(spec, lod)
    d, near = v.d, v.near
    fine = 0.012 if near else 0

    # ---------- cab ----------
    s = v.shell(*loft(CAB, CAB_LINES, lambda x, z: 0.0, cab_front, creases={'floorE': 0.6, 'mid': 0.55, 'sill': 0.55, 'rail': 0.2},
                      ring_creases={0: 0.75}, level=v.level, bounds=((-1.2, 2.2, 0.45), (1.2, 4.25, 2.82))))
    if near:
        s.hollow(0.06, prism('x', [(2.32, 1.0), (4.02, 1.0), (4.02, 3.0), (2.32, 3.0)], -3, 3))
    s.carve(sides(rounded([(2.72, 1.50), (2.72, 2.42), (3.52, 2.42), (3.80, 1.98), (3.92, 1.44)], 0.07), 0.7), 0.003, 'gloss')
    v.window(s, sides(rounded([(2.78, 1.55), (2.78, 2.36), (3.48, 2.36), (3.73, 1.96), (3.84, 1.50)], 0.06), 0.7))
    s.carve([nose(rounded(symmetric([(1.02, 1.42), (1.04, 1.60), (0.93, 2.42), (0.5, 2.48)]), 0.08), 3.4)], 0.003, 'gloss')
    v.window(s, [nose(rounded(symmetric([(0.97, 1.50), (0.985, 1.62), (0.885, 2.36), (0.5, 2.42)]), 0.07), 3.4)])
    v.arches(s, 0.06, 0.62, lip='plastic', lip_width=0.07, axles=v.axles[:1])
    if near:
        s.carve(side_line(rounded([(2.46, 1.26), (2.46, 2.50), (3.56, 2.50), (3.98, 1.80), (3.98, 1.26)], 0.09), 0.008, 0.7, True), 0.022)
        s.carve([nose_line(rounded([(-0.98, 1.36), (-0.98, 0.98), (0.98, 0.98), (0.98, 1.36)], 0.05), 0.008, 3.5, True)], 0.02)
    v.handle(s, 2.66, 1.38, 0.2, 'plastic', 0.036)
    for o in both(rounded([(0.66, 0.66), (1.04, 0.66), (1.06, 0.86), (0.70, 0.84)], 0.03)):
        s.carve([nose(o, 3.4)], 0.04, 'gloss', 'gloss')
    for o in both(rect(0.72, 0.70, 1.02, 0.722)):
        s.slab([nose(o, 3.4)], 0.01, 0.035, 'white')
    s.carve([nose(rounded(symmetric([(0.56, 0.62), (0.60, 0.90)]), 0.03), 3.6)], 0.05, 'gap', 'plastic')
    if near:
        for z in (0.68, 0.75, 0.82):
            s.slab([nose(rect(-0.57, z, 0.57, z + 0.025), 3.6)], 0.008, 0.045, 'plastic')
        v.wiper(s, (-0.72, 1.50), (0.02, 1.56), 'y')
        v.wiper(s, (0.12, 1.50), (0.82, 1.56), 'y')
        v.seat(0.52, 2.72, 1.10, mirror=True)
        v.driver(-0.52, 2.86, 1.18)
        v.dashboard(3.72, 1.42, 1.0, -0.52)
    v.mirror(s, 3.90, 1.75, (0.18, 0.13, 0.42), 0.13, 'plastic')
    # Wind deflector on the cab roof, up to the box.
    d.box((1.9, 0.95, 0.62), (0, 2.72, 3.03), 'paint', 0.10 if near else 0.05, 3 if near else 1, taper=(0.86, 0.45))

    # ---------- cargo box ----------
    y0, y1, z0, z1, h = BOX_REAR, BOX_FRONT, BOX_LOW, BOX_TOP, BOX_HALF
    corrugation(v, h - 0.012, y0 + 0.10, y1 - 0.09, z0 + 0.13, z1 - 0.10, 0.22 if near else 0.45, 0.028, 'panel')
    d.box((2 * h - 0.02, y1 - y0, 0.02), (0, (y0 + y1) / 2, z1 - 0.02), 'panel')
    d.box((2 * h - 0.10, y1 - y0 - 0.05, 0.10), (0, (y0 + y1) / 2, z0 + 0.05), 'under')
    d.box((2 * h - 0.02, 0.03, z1 - z0 - 0.02), (0, y1 - 0.02, (z0 + z1) / 2), 'panel')
    for z, t in ((z1 - 0.05, 0.10), (z0 + 0.065, 0.13)):
        d.box((0.05, y1 - y0, t), (h - 0.025, (y0 + y1) / 2, z), 'alu', fine, mirror=True)
        d.box((2 * h, 0.05, t), (0, y1 - 0.025, z), 'alu', fine)
    d.box((0.09, 0.09, z1 - z0), (h - 0.045, y1 - 0.045, (z0 + z1) / 2), 'alu', 0.02 if near else 0, 2, mirror=True)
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
        # Rivets along the rails.
        n = 30
        for i in range(n):
            y = y0 + 0.2 + i * (y1 - y0 - 0.4) / (n - 1)
            for z in (z1 - 0.03, z0 + 0.105):
                d.box((0.008, 0.016, 0.016), (h + 0.002, y, z), 'metal', mirror=True)
        d.text('NORDHAUL', 0.20, (-0.56, y0 + 0.020, dz1 - 0.24), 'ink')
        d.text('24H  /  CITY FREIGHT', 0.062, (-0.56, y0 + 0.020, dz1 - 0.40), 'ink')
        d.text('MAX 7500', 0.05, (0.92, y0 + 0.020, dz0 + 0.12), 'ink')
        for sign in (1, -1):
            d.text('NORDHAUL', 0.62, (sign * (h - 0.004), -1.0, 2.55), 'ink', (math.pi / 2, 0, sign * math.pi / 2))
    # Refrigeration unit above the cab.
    d.box((1.5, 0.30, 0.50), (0, y1 + 0.10, z1 - 0.34), 'panel', 0.04 if near else 0, 2)

    # ---------- lights ----------
    d.box((0.030, 0.014, z1 - z0 - 0.42), (h - 0.05, y0 - 0.005, (z0 + z1) / 2 + 0.06), 'tail', mirror=True)
    d.box((0.050, 0.012, z1 - z0 - 0.38), (h - 0.05, y0 + 0.001, (z0 + z1) / 2 + 0.06), 'gloss', mirror=True)
    d.box((0.80, 0.014, 0.035), (0, y0 - 0.005, z1 - 0.085), 'tail')
    d.box((0.86, 0.012, 0.055), (0, y0 + 0.001, z1 - 0.085), 'gloss')
    dots = 13
    for i in range(dots):
        y = y0 + 0.35 + i * (y1 - y0 - 0.7) / (dots - 1)
        d.box((0.014, 0.075, 0.028), (h + 0.004, y, z0 + 0.05), 'tail', mirror=True)
        if near:
            d.box((0.010, 0.10, 0.05), (h + 0.001, y, z0 + 0.05), 'gloss', mirror=True)
    if near:
        for x in (-0.95, 0.95):
            d.box((0.07, 0.014, 0.024), (x, y0 - 0.004, z1 - 0.04), 'amber')

    # ---------- chassis ----------
    d.box((0.09, 6.3, 0.20), (0.42, -1.0, 0.98), 'under', fine, mirror=True)
    for y in (-3.9, -2.4, -0.9, 0.6, 1.9):
        d.box((0.8, 0.08, 0.14), (0, y, 0.98), 'under')
    d.box((0.7, 2.0, 0.26), (0, 0.9, 0.80), 'under', fine)
    # Tail beam with lamp blocks, plate, and the under-run bar below it.
    beam = y0 + 0.02
    d.box((2 * h - 0.06, 0.12, 0.20), (0, beam + 0.05, 0.86), 'plastic', 0.02 if near else 0, 2)
    d.box((0.46, 0.03, 0.15), (0.94, beam - 0.02, 0.86), 'gloss', 0.01 if near else 0, mirror=True)
    d.box((0.20, 0.014, 0.10), (1.05, beam - 0.036, 0.86), 'brake', mirror=True)
    d.box((0.09, 0.012, 0.10), (0.885, beam - 0.036, 0.86), 'tail', mirror=True)
    d.box((0.07, 0.012, 0.10), (0.785, beam - 0.036, 0.86), 'reflector', mirror=True)
    if near:
        for k in range(3):
            d.box((0.20, 0.006, 0.004), (1.05, beam - 0.044, 0.835 + k * 0.025), 'gloss', mirror=True)
    d.box((0.50, 0.012, 0.115), (0, beam - 0.018, 0.86), 'plate', 0.003 if near else 0)
    d.box((2 * h - 0.16, 0.09, 0.10), (0, beam + 0.10, 0.52), 'metal', 0.015 if near else 0)
    d.box((0.07, 0.07, 0.30), (0.52, beam + 0.14, 0.68), 'under', mirror=True)
    for i in range(8):
        d.box((0.13, 0.006, 0.075), (-1.05 + i * 0.30, beam + 0.052, 0.52), 'warn' if i % 2 else 'reflector')
    # Side guards, tank, battery box.
    for z in (0.58, 0.76):
        d.box((0.03, 2.15, 0.09), (1.17, -0.18, z), 'alu', fine, mirror=True)
    for y in (-1.15, -0.2, 0.8):
        d.box((0.03, 0.05, 0.42), (1.14, y, 0.82), 'under', mirror=True)
    d.lathe([(0, -0.55), (0.27, -0.55), (0.29, -0.52), (0.29, 0.52), (0.27, 0.55), (0, 0.55)], (0.82, 1.45, 0.72), 'alu', 18 if near else 8, rot=(math.pi / 2, 0, 0))
    d.box((0.44, 0.9, 0.42), (-0.90, 1.45, 0.72), 'plastic', 0.03 if near else 0, 2)
    # Rear mudguards and flaps.
    arc, steps = [], 8 if near else 4
    for i in range(steps + 1):
        a = math.pi * (0.04 + 0.92 * i / steps)
        arc.append((-1.95 + math.cos(a) * 0.56, 0.58 + math.sin(a) * 0.52))
    for sign in (1, -1):
        verts, faces = [], []
        for y, z in arc:
            verts += [(sign * 0.62, y, z), (sign * 1.22, y, z)]
        for i in range(len(arc) - 1):
            faces += [[2 * i, 2 * i + 1, 2 * i + 3, 2 * i + 2], [2 * i + 2, 2 * i + 3, 2 * i + 1, 2 * i]]
        d.add(verts, faces, 'plastic')
        d.box((0.56, 0.014, 0.42), (sign * 0.92, -2.60, 0.40), 'rubber')
        if near:
            d.text('NH', 0.14, (sign * 0.92, -2.61, 0.38), 'panel')
    # Behind the rear axle: toolbox, spare wheel cradle.
    d.box((0.42, 0.75, 0.36), (0.92, -3.15, 0.80), 'plastic', 0.03 if near else 0, 2, mirror=True)
    # Drive line and leaf springs, in road space.
    g = v.r
    g.tube([(0, 2.3, 0.62), (0, -1.75, 0.50)], 0.055, 'under', 8 if near else 5)
    g.lathe([(0, -0.24), (0.14, -0.22), (0.24, -0.06), (0.24, 0.06), (0.14, 0.22), (0, 0.24)], (0, -1.95, 0.48), 'under', 14 if near else 7, rot=(math.pi / 2, 0, 0))
    g.box((1.5, 0.15, 0.15), (0, -1.95, 0.48), 'under', 0.03 if near else 0)
    g.box((1.7, 0.10, 0.10), (0, 3.05, 0.44), 'under')
    if near:
        for y0 in (-1.95, 3.05):
            for sign in (1, -1):
                for k in range(3):
                    g.tube([(sign * 0.46, y0 - 0.62 + k * 0.14, 0.72 - k * 0.018), (sign * 0.46, y0, 0.59 - k * 0.018), (sign * 0.46, y0 + 0.62 - k * 0.14, 0.72 - k * 0.018)], 0.020, 'under', 4)
        g.tube([(-0.78, 1.0, 0.52), (-0.78, -0.9, 0.52), (-0.70, -1.05, 0.52)], 0.045, 'metal', 8)
    return v
