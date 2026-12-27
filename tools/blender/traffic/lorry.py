"""Tractor of the articulated lorry: tall sleeper cab, side skirts, fifth wheel. It stands at the front end of the 16 m that
lorry and trailer take up together. PIVOT is the kingpin; the export makes it the origin (see SPECS in build.py)."""
import math

from common import Vehicle, above, both, nose, nose_line, side_line, sides
from freight import mudguard
from kit import curve, prism, rect, rounded, symmetric

PIVOT = 3.15
STATIONS = [5.55, 5.66, 6.05, 6.55, 7.05, 7.42, 7.70, 7.88, 8.0]


def front(x, z):
    profile = curve([(0.36, -0.05), (0.52, 0.02), (1.1, 0.02), (1.8, 0.0), (2.5, -0.10), (3.0, -0.24), (3.6, -0.55)], z)
    return profile - 0.17 * (abs(x) / 1.25) ** 3.4


def flat(x0, x1, z0, z1=None):
    return [(5.55, x0, z0), (7.4, x0, z0), (8.0, x1, z0 if z1 is None else z1)]


LINES = [
    ('floor0', flat(0, 0, 0.40, 0.32)), ('floor1', flat(0.55, 0.52, 0.40, 0.32)), ('floorE', flat(1.12, 1.06, 0.40, 0.32)),
    ('sill', flat(1.22, 1.17, 0.52, 0.45)), ('low', flat(1.245, 1.20, 1.00)), ('mid', flat(1.25, 1.205, 1.42)),
    ('belt', flat(1.24, 1.195, 1.82, 1.78)), ('upper', flat(1.215, 1.165, 2.60, 2.55)), ('head', flat(1.175, 1.115, 3.20, 3.12)),
    ('rail', flat(1.08, 1.00, 3.50, 3.36)), ('roof1', flat(0.58, 0.52, 3.62, 3.46)), ('roof0', flat(0, 0, 3.64, 3.48)),
]


def build(spec, lod):
    v = Vehicle(spec, lod)
    d, near = v.d, v.near
    fine = 0.012 if near else 0
    s = v.body(STATIONS, LINES, lambda x, z: 0.0, front,
               creases={'floorE': 0.6, 'sill': 0.5, 'mid': 0.55, 'rail': 0.2}, ring_creases={0: 0.75}, bounds=((-1.25, 5.55, 0.32), (1.25, 8.0, 3.64)))
    # ----- glass -----
    if near:
        s.hollow(0.06, prism('x', [(5.68, 1.25), (7.78, 1.25), (7.78, 3.9), (5.68, 3.9)], -3, 3))
    s.carve(sides(rounded([(6.22, 1.80), (6.22, 2.82), (7.22, 2.82), (7.52, 2.40), (7.66, 1.74)], 0.07), 0.7), 0.003, 'gloss')
    v.window(s, sides(rounded([(6.28, 1.85), (6.28, 2.76), (7.18, 2.76), (7.45, 2.38), (7.58, 1.80)], 0.06), 0.7))
    s.carve([nose(rounded(symmetric([(1.07, 1.72), (1.09, 1.92), (0.99, 2.92), (0.5, 2.98)]), 0.09), 7.0)], 0.003, 'gloss')
    v.window(s, [nose(rounded(symmetric([(1.01, 1.80), (1.03, 1.95), (0.935, 2.80), (0.5, 2.85)]), 0.08), 7.0)])
    # Roof lamp panel above the screen, and the visor under it.
    s.carve([nose(rounded(symmetric([(0.78, 3.10), (0.72, 3.27)]), 0.03), 6.6)], 0.012, 'gloss')
    d.box((1.95, 0.24, 0.035), (0, 7.72, 3.03), 'gloss', fine, 2, rot=(-0.25, 0, 0))
    # ----- seams, steps, wells -----
    v.arches(s, 0.06, 0.62, lip='plastic', lip_width=0.08, axles=v.axles[:1])
    if near:
        s.carve(side_line(rounded([(6.08, 1.26), (6.08, 2.92), (7.24, 2.92), (7.72, 2.20), (7.72, 1.26)], 0.09), 0.009, 0.7, True), 0.022)
        s.carve([nose_line(rounded([(-1.02, 1.62), (-1.02, 0.86), (1.02, 0.86), (1.02, 1.62)], 0.06), 0.009, 7.0, True)], 0.02)
        for x in (-0.55, 0.0, 0.55):
            co, _ = s.hit('y', x, 3.18, 1)
            d.box((0.16, 0.03, 0.05), (x, co.y - 0.004, 3.18), 'amber')
    for z in (0.52, 0.86):
        s.carve(sides(rounded([(7.24, z), (7.62, z), (7.62, z + 0.24), (7.24, z + 0.24)], 0.03), 0.7), 0.10, 'plastic', 'plastic')
    v.handle(s, 6.24, 1.46, 0.22, 'plastic', 0.036)
    # ----- nose -----
    s.carve([nose(rounded(symmetric([(0.74, 0.90), (0.86, 1.08), (0.86, 1.52), (0.70, 1.60)]), 0.05), 7.0)], 0.05, 'gap', 'gloss')
    for z in ([0.98 + 0.105 * k for k in range(6)] if near else [1.05, 1.35]):
        s.slab([nose(rect(-0.84, z, 0.84, z + 0.052), 7.0)], 0.006, 0.045, 'plastic')
    for o in both(rounded([(0.72, 0.50), (1.10, 0.52), (1.12, 0.74), (0.76, 0.70)], 0.03)):
        s.carve([nose(o, 7.0)], 0.04, 'gloss', 'gloss')
        v.cover(s, [nose(o, 7.0)])
    for o in both([(0.80, 0.665), (1.09, 0.70), (1.09, 0.72), (0.80, 0.685)]):
        s.slab([nose(o, 7.0)], 0.01, 0.035, 'white')
    s.carve([nose(rounded(symmetric([(0.58, 0.46), (0.62, 0.70)]), 0.03), 7.0)], 0.05, 'gap', 'plastic')
    if near:
        co, _ = s.hit('y', 0, 1.68, 1)
        d.text('ORRIN', 0.13, (0, co.y + 0.012, 1.665), 'chrome', (math.pi / 2, 0, math.pi))
        v.wiper(s, (-0.80, 1.78), (-0.02, 1.86), 'y')
        v.wiper(s, (0.10, 1.78), (0.86, 1.86), 'y')
        v.seat(0.55, 6.32, 1.42, mirror=True)
        v.driver(-0.55, 6.46, 1.50)
        v.dashboard(7.42, 1.78, 1.02, -0.55)
        d.box((2.0, 0.5, 0.12), (0, 5.95, 1.75), 'seat', 0.03)
    v.mirror(s, 7.52, 2.05, (0.20, 0.14, 0.50), 0.14, 'plastic')
    # ----- roof fairing up to the trailer -----
    d.box((2.1, 1.05, 0.42), (0, 6.15, 3.79), 'paint', 0.09 if near else 0.05, 3 if near else 1, taper=(0.92, 0.55))
    for sign in (1, -1):
        d.box((0.05, 0.42, 2.5), (sign * 1.19, 5.36, 2.25), 'paint', 0.02 if near else 0)

    # ----- frame, skirts, fifth wheel (model and road heights are the same here) -----
    g = v.r
    g.box((0.09, 4.0, 0.26), (0.40, 3.70, 0.90), 'under', fine, mirror=True)
    for y in (1.85, 2.4, 4.2, 5.2):
        g.box((0.78, 0.10, 0.18), (0, y, 0.90), 'under')
    g.box((0.42, 1.75, 0.66), (1.02, 4.52, 0.70), 'paint', 0.05 if near else 0, 2, mirror=True)
    g.box((0.44, 1.60, 0.02), (1.02, 4.52, 1.045), 'alu', mirror=True)
    g.box((1.6, 1.3, 0.03), (0, 4.60, 1.06), 'alu')
    g.lathe([(0, 0.0), (0.46, 0.0), (0.46, 0.045), (0, 0.05)], (0, PIVOT, 1.10), 'metal', 20 if near else 10)
    g.box((0.30, 0.40, 0.045), (0.17, PIVOT - 0.52, 1.10), 'metal', mirror=True, rot=(0.16, 0, 0))
    g.box((0.8, 0.5, 0.10), (0, PIVOT, 1.05), 'under')
    mudguard(g, 2.85, 0.56, 0.58, 0.54, 0.62, 1.24, near)
    for sign in (1, -1):
        g.box((0.60, 0.014, 0.42), (sign * 0.93, 2.20, 0.42), 'rubber')
    g.box((2.2, 0.08, 0.14), (0, 1.78, 0.86), 'plastic', fine)
    g.box((0.32, 0.02, 0.10), (0.88, 1.732, 0.86), 'tail', mirror=True)
    g.box((0.12, 0.02, 0.10), (0.62, 1.732, 0.86), 'brake', mirror=True)
    # Drive line, axles, stack of the exhaust behind the cab.
    g.tube([(0, 5.4, 0.66), (0, 3.05, 0.54)], 0.06, 'under', 7)
    g.lathe([(0, -0.24), (0.15, -0.22), (0.25, -0.06), (0.25, 0.06), (0.15, 0.22), (0, 0.24)], (0, 2.85, 0.50), 'under', 12, rot=(math.pi / 2, 0, 0))
    g.box((1.5, 0.15, 0.15), (0, 2.85, 0.50), 'under')
    g.box((1.7, 0.10, 0.10), (0, 6.55, 0.44), 'under')
    if near:
        # Air and power lines hanging between cab and trailer.
        for k, mat in enumerate(('reflector', 'warn', 'rubber')):
            x = -0.18 + k * 0.18
            g.tube([(x, 5.52, 1.75), (x + 0.03, 5.25, 1.45), (x, 4.90, 1.40), (x - 0.03, 4.62, 1.62)], 0.014, mat, 5)
    return v
