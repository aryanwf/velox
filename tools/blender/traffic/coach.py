"""High-deck touring coach. Light signature: a tall L on each side, upright at the corner with a foot pointing inwards."""
import math

from common import Vehicle, above, back, back_line, both, nose, nose_line, side_line, sides
from kit import curve, prism, rect, rounded, symmetric

STATIONS = [-6.0, -5.70, -5.30, -4.6, -3.2, -1.6, 0.0, 1.6, 2.9, 3.9, 4.6, 5.3, 6.0]


def rear_shape(x, z):
    profile = curve([(0.4, -0.10), (0.56, 0.02), (0.9, 0.02), (1.5, 0.0), (2.6, -0.08), (3.5, -0.34)], z)
    return profile - 0.16 * (abs(x) / 1.27) ** 4


def front_shape(x, z):
    profile = curve([(0.4, -0.08), (0.56, 0.02), (1.1, 0.0), (1.7, -0.10), (2.6, -0.42), (3.5, -0.95)], z)
    return profile - 0.30 * (abs(x) / 1.27) ** 3.2


def flat(x, z):
    return [(-6.0, x, z), (6.0, x, z)]


LINES = [
    ('floor0', flat(0, 0.30)), ('floor1', flat(0.6, 0.30)), ('floorE', flat(1.14, 0.31)), ('sill', flat(1.24, 0.42)),
    ('low', flat(1.275, 0.90)), ('belt', flat(1.275, 1.62)), ('upper', flat(1.255, 2.45)), ('head', flat(1.215, 3.12)),
    ('rail', flat(1.08, 3.47)), ('roof1', flat(0.6, 3.57)), ('roof0', flat(0, 3.58)),
]
BAYS = [(-5.10, -3.72), (-3.64, -2.02), (-1.94, -0.32), (-0.24, 1.38), (1.46, 3.08), (3.16, 4.40)]


def build(spec, lod):
    v = Vehicle(spec, lod)
    d, near = v.d, v.near
    s = v.body(STATIONS, LINES, rear_shape, front_shape, boxy=True, creases={'floorE': 0.6, 'belt': 0.45, 'sill': 0.4},
               ring_creases={0: 0.3, 12: 0.2}, bounds=((-1.275, -6.0, 0.30), (1.275, 6.0, 3.58)))
    # ----- glass: one dark band that sweeps down to the windscreen -----
    s.carve(sides(rounded([(-5.30, 1.72), (4.62, 1.72), (5.02, 1.40), (5.34, 1.40), (4.98, 2.70), (4.55, 3.14), (-5.18, 3.14)], [0.1, 0.4, 0.2, 0.05, 0.4, 0.3, 0.15], 4), 0.8), 0.003, 'gloss')
    if near:
        s.hollow(0.06, prism('x', [(-5.70, 1.30), (4.55, 1.30), (4.75, 0.95), (5.55, 0.95), (5.0, 4.2), (-5.70, 4.2)], -3, 3), 'bus_wall')
    panes = []
    for y0, y1 in BAYS:
        panes += sides(rounded([(y0, 1.80), (y1, 1.80), (y1, 3.06), (y0, 3.06)], 0.05, 3), 0.8)
    v.window(s, panes, lit=True)
    v.window(s, sides(rounded([(4.70, 1.78), (5.14, 1.50), (5.20, 1.52), (4.92, 2.62), (4.70, 2.80)], 0.03, 3), 0.8), lit=True)
    s.carve([nose(rounded(symmetric([(1.10, 1.24), (1.14, 1.42), (1.02, 3.20)]), 0.14), 4.4)], 0.003, 'gloss')
    v.window(s, [nose(rounded(symmetric([(1.03, 1.34), (1.06, 1.48), (0.965, 2.84)]), 0.10), 4.4)])
    s.carve([back(rounded(symmetric([(1.00, 1.96), (0.94, 3.18)]), 0.16), -4.6)], 0.003, 'gloss')
    v.window(s, [back(rounded(symmetric([(0.88, 2.16), (0.83, 2.98)]), 0.12), -4.6)], lit=True)
    co, _ = s.hit('y', 0, 2.98, 1)
    if near:
        d.text('AIRPORT  EXPRESS', 0.15, (0, co.y + 0.02, 2.98), 'amber', (math.pi / 2 - 0.45, 0, math.pi), 0.02)

    # ----- interior: rows of high seats, reading lights -----
    if near:
        d.box((2.36, 9.9, 0.04), (0, -0.6, 1.34), 'bus_floor')
        for k in range(9):
            y = -4.9 + k * 0.95
            for x in (0.88, 0.44):
                d.box((0.41, 0.42, 0.10), (x, y + 0.22, 1.74), 'bus_seat', 0.03, mirror=True)
                d.box((0.41, 0.10, 0.82), (x, y - 0.03, 2.12), 'bus_seat', 0.035, mirror=True, rot=(0.20, 0, 0))
        d.box((0.14, 9.0, 0.025), (0.42, -0.6, 3.36), 'cabin_light', mirror=True)
        d.box((0.42, 9.2, 0.10), (0.92, -0.6, 3.20), 'bus_wall', mirror=True)
        for x, y in ((0.88, -3.0), (-0.88, -1.1), (0.44, -0.15), (-0.44, 1.75), (0.88, 1.75), (-0.88, -4.9)):
            d.ball((0.18, 0.20, 0.25), (x, y + 0.12, 2.56), 'bus_skin', 8)
            d.ball((0.20, 0.20, 0.20), (x, y + 0.08, 2.61), 'bus_coat', 8)
            d.box((0.42, 0.24, 0.50), (x, y + 0.14, 2.14), 'bus_coat', 0.08, taper=(0.75, 0.8))
        v.seat(-0.62, 4.62, 1.02)
        v.driver(-0.62, 4.74, 1.09)
        v.dashboard(5.30, 1.28, 1.0, -0.62)

    # ----- wells, luggage hold, door on the kerb side -----
    v.arches(s, 0.06, 0.70, lip='plastic', lip_width=0.05)
    if near:
        for y0, y1 in ((-2.18, -0.86), (-0.80, 0.82), (0.88, 2.60)):
            s.carve(side_line(rounded([(y0, 0.48), (y1, 0.48), (y1, 1.44), (y0, 1.44)], 0.05), 0.008, 0.8, True), 0.018)
            s.slab(sides(rect((y0 + y1) / 2 - 0.10, 0.58, (y0 + y1) / 2 + 0.10, 0.615), 0.8), -0.008, 0.01, 'plastic')
        s.carve(side_line(rounded([(-5.35, 0.60), (-3.62, 0.60), (-3.62, 1.44), (-5.35, 1.44)], 0.05), 0.008, 0.8, True), 0.018)
        for k in range(5):
            s.carve(sides(rounded([(-5.20, 0.72 + k * 0.11), (-3.80, 0.72 + k * 0.11), (-3.80, 0.77 + k * 0.11), (-5.20, 0.77 + k * 0.11)], 0.01), 0.8), 0.022, 'gap', 'plastic')
        s.carve(side_line([(-6.2, 3.16), (6.2, 3.16)], 0.008, 0.8), 0.014)
    door = rounded([(4.08, 0.44), (4.92, 0.44), (4.92, 1.66), (4.70, 1.74), (4.08, 1.74)], 0.05)
    s.carve([prism('x', door, 0.8, 9)], 0.014, 'gloss', 'rubber')
    v.window(s, [prism('x', rounded([(4.16, 0.62), (4.84, 0.62), (4.84, 1.60), (4.16, 1.60)], 0.05), 0.8, 9)], lit=True, depth=0.020)
    for i in range(8):
        y = -5.2 + i * 1.42
        s.slab(sides(rect(y - 0.05, 1.54, y + 0.05, 1.565), 0.8), -0.004, 0.01, 'amber')
    # Three slanting bands across the luggage doors.
    for k in range(3):
        y = -2.10 + k * 0.42
        s.slab(sides([(y, 0.34), (y + 0.22, 0.34), (y + 0.96, 1.60), (y + 0.74, 1.60)], 0.8), -0.003, 0.01, 'decal')
    if near:
        for sign in (1, -1):
            co, _ = s.hit('x', 1.75, 3.27, sign)
            d.text('AURELIA  TOURS', 0.15, (co.x + sign * 0.022, 1.75, 3.255), 'decal', (math.pi / 2 - 0.42, 0, sign * math.pi / 2))

    # ----- tail -----
    for o in both(rounded([(0.86, 0.72), (1.20, 0.72), (1.20, 1.86), (1.02, 1.86), (1.02, 0.98), (0.86, 0.98)], 0.04)):
        s.carve([back(o, -5.2)], 0.034, 'gloss', 'gloss')
        v.cover(s, [back(o, -5.2)])
    for sign in (1, -1):
        side = [(1.075, 0.86), (1.135, 0.86), (1.135, 1.80), (1.075, 1.80)]
        s.slab([back([(sign * a, b) for a, b in side][::sign], -5.2)], 0.012, 0.032, 'tail')
        foot = [(0.90, 0.86), (1.055, 0.86), (1.055, 0.92), (0.90, 0.92)]
        s.slab([back([(sign * a, b) for a, b in foot][::sign], -5.2)], 0.012, 0.032, 'tail')
        stop = [(0.90, 0.765), (1.135, 0.765), (1.135, 0.835), (0.90, 0.835)]
        s.slab([back([(sign * a, b) for a, b in stop][::sign], -5.2)], 0.014, 0.032, 'brake')
    s.slab([back(symmetric([(0.32, 3.24), (0.32, 3.265)]), -4.6)], -0.006, 0.01, 'brake')
    if near:
        s.carve([back_line(rounded(symmetric([(0.80, 0.70), (0.80, 1.84)]), 0.06), 0.010, -5.2, True)], 0.02)
        for k in range(8):
            z = 1.18 + k * 0.068
            s.carve([back(rounded([(-0.66, z), (0.66, z), (0.66, z + 0.034), (-0.66, z + 0.034)], 0.008), -5.2)], 0.03, 'gap', 'plastic')
    else:
        s.carve([back(rounded(symmetric([(0.66, 1.18), (0.66, 1.70)]), 0.02), -5.2)], 0.02, 'gap', 'plastic')
    v.plate(s, 0.90)
    s.carve([back(rounded(symmetric([(1.4, 0.2), (1.4, 0.61)]), 0.01), -5.2)], 0.003, 'plastic', 'plastic')
    for o in both(rect(0.86, 0.50, 1.08, 0.53)):
        s.slab([back(o, -5.2)], -0.003, 0.02, 'reflector')

    # ----- nose -----
    for o in both(rounded([(0.66, 0.72), (1.12, 0.80), (1.14, 1.04), (0.74, 0.92)], 0.05)):
        s.carve([nose(o, 5.0)], 0.035, 'gloss', 'gloss')
        v.cover(s, [nose(o, 5.0)])
    for o in both([(0.76, 0.86), (1.10, 0.955), (1.10, 0.98), (0.76, 0.885)]):
        s.slab([nose(o, 5.0)], 0.01, 0.03, 'white')
    s.carve([nose(rounded(symmetric([(0.56, 0.46), (0.60, 0.62)]), 0.03), 5.0)], 0.04, 'gap', 'plastic')
    s.carve([nose_line([(-1.3, 1.16), (1.3, 1.16)], 0.008, 5.0)], 0.016)
    v.wiper(s, (-0.80, 1.36), (-0.08, 1.98), 'y')
    v.wiper(s, (0.80, 1.36), (0.08, 1.98), 'y')
    # Mirrors on long arms from the roof.
    for sign in (1, -1):
        d.tube([(sign * 1.00, 5.02, 3.16), (sign * 1.14, 5.52, 3.10), (sign * 1.22, 5.78, 2.82)], 0.024, 'plastic', 6)
        d.box((0.19, 0.11, 0.46), (sign * 1.20, 5.78, 2.56), 'plastic', 0.03 if near else 0, 2)
    # ----- roof and underside -----
    d.box((1.75, 2.6, 0.13), (0, -2.6, 3.625), 'paint', 0.05 if near else 0, 2, taper=(0.9, 0.92))
    if near:
        for y in (-3.2, -2.0):
            d.lathe([(0.30, 0), (0.30, 0.014), (0.26, 0.014), (0.25, 0.0), (0, 0.0)], (0, y, 3.69), 'plastic', 16)
        d.box((0.7, 0.7, 0.05), (0, 1.6, 3.60), 'plastic', 0.02)
    g = v.r
    g.box((1.45, 0.18, 0.20), (0, -2.90, 0.42), 'under', 0.04 if near else 0)
    g.box((1.7, 0.12, 0.12), (0, 3.30, 0.45), 'under')
    g.box((1.2, 1.7, 0.24), (0, -4.7, 0.34), 'under', 0.04 if near else 0)
    g.lathe([(0.055, -0.3), (0.055, 0.0), (0.046, 0.0), (0.044, -0.12), (0, -0.12)], (-0.74, -5.90, 0.38), 'metal', 12, rot=(math.pi / 2, 0, 0))
    for sign in (1, -1):
        g.box((0.52, 0.014, 0.36), (sign * 0.95, -3.55, 0.36), 'rubber')
    return v
