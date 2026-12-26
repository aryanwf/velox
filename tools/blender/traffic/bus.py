"""City bus with a lit interior. Light signature: four round lamps stacked on each side, under an amber route sign."""
import math

from common import Vehicle, above, back, back_line, both, nose, nose_line, side_line, sides
from kit import curve, loft, prism, rect, ribbon, rounded, symmetric

STATIONS = [-5.5, -5.38, -5.0, -4.2, -3.0, -1.5, 0.0, 1.5, 3.0, 4.2, 4.9, 5.3, 5.5]


def rear_shape(x, z):
    profile = curve([(0.5, -0.04), (0.62, 0.02), (0.9, 0.02), (1.3, 0.0), (2.4, -0.05), (3.2, -0.16)], z)
    return profile - 0.14 * (abs(x) / 1.27) ** 4


def front_shape(x, z):
    profile = curve([(0.5, -0.06), (0.62, 0.02), (1.1, 0.0), (1.8, -0.04), (2.8, -0.20), (3.2, -0.30)], z)
    return profile - 0.26 * (abs(x) / 1.27) ** 3.4


def flat(x, z):
    return [(-5.5, x, z), (5.5, x, z)]


LINES = [
    ('floor0', flat(0, 0.40)), ('floor1', flat(0.6, 0.40)), ('floorE', flat(1.15, 0.41)), ('sill', flat(1.24, 0.52)),
    ('low', flat(1.275, 0.95)), ('belt', flat(1.275, 1.42)), ('upper', flat(1.265, 2.2)), ('head', flat(1.245, 2.85)),
    ('rail', flat(1.13, 3.18)), ('roof1', flat(0.62, 3.29)), ('roof0', flat(0, 3.30)),
]
# Window bays (y0, y1) between the front door and the tail.
BAYS = [(-4.95, -3.62), (-3.54, -2.21), (-2.13, -0.80), (-0.72, 0.61), (0.69, 2.02), (2.10, 3.43)]


def build(spec, lod):
    v = Vehicle(spec, lod)
    d, near = v.d, v.near
    low, high = v.bounds
    s = v.shell(*loft(STATIONS, LINES, rear_shape, front_shape, creases={'floorE': 0.6, 'belt': 0.5, 'sill': 0.4}, ring_creases={0: 0.3, 12: 0.2},
                      level=v.level, bounds=(low, (high[0], high[1], 3.24))))
    # Continuous dark glazing band with the panes cut into it.
    s.carve(sides(rounded([(-5.05, 1.44), (4.98, 1.44), (4.90, 2.74), (-5.05, 2.74)], 0.09), 0.8), 0.003, 'gloss')
    if near:
        s.hollow(0.06, prism('x', [(-5.30, 0.72), (5.20, 0.72), (5.20, 4), (-5.30, 4)], -3, 3), 'bus_wall')
    panes = []
    for y0, y1 in BAYS:
        panes += sides(rounded([(y0, 1.50), (y1, 1.50), (y1, 2.68), (y0, 2.68)], 0.06, 3), 0.8)
    v.window(s, panes, lit=True)
    # Driver's window and the passenger doors, both sides.
    v.window(s, sides(rounded([(4.36, 1.62), (4.84, 1.62), (4.78, 2.68), (4.36, 2.68)], 0.05, 3), 0.8), lit=True)
    leaves = [(3.55, 3.89), (3.93, 4.27)]
    s.carve(sides(rounded([(3.49, 0.50), (4.31, 0.50), (4.31, 2.80), (3.49, 2.80)], 0.04), 0.8), 0.022, 'gloss', 'rubber')
    door_panes = []
    for y0, y1 in leaves:
        door_panes += sides(rounded([(y0, 0.72), (y1, 0.72), (y1, 2.68), (y0, 2.68)], 0.04, 3), 0.8)
    v.window(s, door_panes, lit=True, depth=0.028)
    # Windscreen with the destination sign above it; rear window likewise.
    s.carve([nose(rounded(symmetric([(1.10, 1.28), (1.14, 1.45), (1.06, 3.02)]), 0.12), 4.2)], 0.003, 'gloss')
    v.window(s, [nose(rounded(symmetric([(1.04, 1.36), (1.08, 1.50), (1.01, 2.62)]), 0.09), 4.2)])
    s.carve([back(rounded(symmetric([(1.02, 1.62), (1.06, 1.74), (1.0, 3.02)]), 0.10), -4.2)], 0.003, 'gloss')
    v.window(s, [back(rounded(symmetric([(0.94, 1.72), (0.97, 1.80), (0.94, 2.56)]), 0.08), -4.2)], lit=True)
    for side, sign, text_rot in ((back, -1, (math.pi / 2, 0, 0)), (nose, 1, (math.pi / 2, 0, math.pi))):
        depth = 4.2 * sign
        s.carve([side(rounded(symmetric([(0.62, 2.68), (0.62, 2.93)]), 0.03), depth)], 0.03, 'gap', 'gap')
        co, _ = s.hit('y', 0, 2.8, sign)
        if near:
            d.text('42  HARBOUR' if sign > 0 else '42', 0.20, (0, co.y - sign * 0.012, 2.80), 'amber', text_rot, 0.02)
        else:
            d.box((0.30 if sign < 0 else 0.95, 0.01, 0.13), (0, co.y - sign * 0.012, 2.80), 'amber')

    # ----- interior -----
    if near:
        d.box((2.36, 10.3, 0.04), (0, 0, 0.76), 'bus_floor')
        for y in (-4.5, -3.55, -2.6, -1.65, -0.7, 0.25, 1.2, 2.15):
            for x in (0.86, 0.42):
                d.box((0.40, 0.40, 0.09), (x, y + 0.2, 1.18), 'bus_seat', 0.03, mirror=True)
                d.box((0.40, 0.08, 0.66), (x, y - 0.03, 1.50), 'bus_seat', 0.035, mirror=True, rot=(0.14, 0, 0))
        for y in (-3.8, -1.9, 0.0, 1.9, 3.2):
            d.tube([(0.22, y, 0.78), (0.22, y, 3.05)], 0.018, 'bus_pole', 6, mirror=True)
        d.tube([(0.22, -4.6, 2.72), (0.22, 3.3, 2.72)], 0.016, 'bus_pole', 6, mirror=True)
        d.box((0.16, 9.4, 0.03), (0.62, -0.3, 3.085), 'cabin_light', mirror=True)
        # A few passengers and the driver.
        for x, y in ((0.86, -3.55), (-0.42, -1.65), (0.86, 0.25), (-0.86, 1.2), (-0.86, -2.6)):
            d.ball((0.18, 0.20, 0.25), (x, y + 0.09, 1.98), 'bus_skin', 10)
            d.ball((0.20, 0.20, 0.20), (x, y + 0.05, 2.03), 'bus_coat', 10)
            d.box((0.42, 0.24, 0.50), (x, y + 0.10, 1.56), 'bus_coat', 0.08, 2, taper=(0.75, 0.8))
        v.seat(-0.62, 4.20, 1.05)
        v.driver(-0.62, 4.32, 1.12)
        v.dashboard(5.0, 1.36, 1.05, -0.62)
        d.box((0.9, 0.04, 1.9), (-0.72, 4.02, 1.75), 'bus_wall')

    # ----- skirt, wells, seams -----
    s.slab(sides(rounded([(-5.3, 1.20), (5.1, 1.20), (5.1, 1.235), (-5.3, 1.235)], 0.01), 0.8), -0.012, 0.01, 'plastic')
    s.cut([prism('x', rounded([(-4.47, 0.2), (-3.53, 0.2), (-3.58, 0.98), (-4.42, 0.98)], [0, 0, 0.24, 0.24], 5), a, b) for a, b in ((0.6, 9), (-9, -0.6))])
    # The front pods sit under the entrance, so their wells are lower.
    s.cut([prism('x', rounded([(3.53, 0.2), (4.47, 0.2), (4.42, 0.70), (3.58, 0.70)], [0, 0, 0.12, 0.12], 4), a, b) for a, b in ((0.6, 9), (-9, -0.6))])
    lip = rounded([(-4.495, 0.44), (-4.445, 1.005), (-3.555, 1.005), (-3.505, 0.44)], [0, 0.25, 0.25, 0], 5)
    s.slab([ribbon('x', lip, 0.05, 0.8, 9), ribbon('x', lip, 0.05, -9, -0.8)], -0.012, 0.012, 'plastic')
    if near:
        for y in (-3.30, -2.05, -0.80, 0.45, 1.70, 2.95):
            s.carve(side_line([(y, 0.3), (y, 1.19)], 0.007, 0.8), 0.016)
        s.carve(side_line([(-5.6, 2.80), (5.6, 2.80)], 0.008, 0.8), 0.014)
        for y0, y1 in ((-3.18, -2.17), (-1.93, -0.92)):
            s.carve(sides(rounded([(y0, 0.58), (y1, 0.58), (y1, 1.10), (y0, 1.10)], 0.02), 0.8), 0.008, 'paint')
            for k in range(6):
                s.carve(sides(rect(y0 + 0.10, 0.65 + k * 0.066, y1 - 0.10, 0.675 + k * 0.066), 0.8), 0.022, 'gap', 'plastic') if y0 < -3 else None
        for i in range(9):
            y = -4.6 + i * 1.15
            s.slab(sides(rect(y - 0.05, 1.14, y + 0.05, 1.165), 0.8), -0.004, 0.01, 'amber')
        for sign in (1, -1):
            for text, y, z, size in (('METROLINE', -1.35, 2.98, 0.17), ('42', 2.75, 2.98, 0.19)):
                co, _ = s.hit('x', y, z, sign)
                d.text(text, size, (co.x + sign * 0.006, y, z), 'decal', (math.pi / 2 - 0.12, 0, sign * math.pi / 2))
    else:
        for i in range(5):
            y = -4.6 + i * 2.3
            s.slab(sides(rect(y - 0.05, 1.14, y + 0.05, 1.165), 0.8), -0.004, 0.01, 'amber')

    # ----- tail -----
    lamps = [(1.05, 0.86), (1.05, 1.08), (1.05, 1.30), (1.05, 1.52)]
    for o in both(rounded([(0.93, 0.74), (1.17, 0.74), (1.17, 1.64), (0.93, 1.64)], 0.08)):
        s.carve([back(o, -4.6)], 0.03, 'gloss', 'gloss')
    seg = 16 if near else 8
    ring = lambda x, z, r: [(x + r * math.cos(math.tau * i / seg), z + r * math.sin(math.tau * i / seg)) for i in range(seg)]
    for k, (x, z) in enumerate(lamps):
        for sign in (1, -1):
            c = sign * x
            s.slab([back(ring(c, z, 0.082), -4.6)], -0.004, 0.03, 'lamp_red')
            s.slab([ribbon('y', ring(c, z, 0.066), 0.020, -9, -4.6, True)], -0.010, 0.02, 'amber' if k == 3 else 'tail')
            if k in (1, 2):
                s.slab([back(ring(c, z, 0.040), -4.6)], -0.012, 0.02, 'brake')
    s.slab([back(symmetric([(0.30, 2.99), (0.30, 3.015)]), -4.2)], -0.006, 0.01, 'brake')
    # Engine door with louvres, bumper, plate.
    if near:
        s.carve([back_line(rounded(symmetric([(0.86, 0.72), (0.86, 1.56)]), 0.05), 0.010, -4.6, True)], 0.02)
        for k in range(9):
            z = 1.02 + k * 0.052
            s.carve([back(rounded([(-0.74, z), (0.74, z), (0.74, z + 0.026), (-0.74, z + 0.026)], 0.008, 2), -4.6)], 0.03, 'gap', 'plastic')
        for x in (-0.6, 0.6):
            co, _ = s.hit('y', x, 0.95, -1)
            d.box((0.10, 0.02, 0.035), (x, co.y - 0.006, 0.95), 'plastic', 0.006, mirror=False)
        co, _ = s.hit('y', -0.62, 1.635, -1)
        d.text('KEEP BACK 20 M', 0.045, (-0.62, co.y - 0.004, 1.60), 'decal')
    else:
        s.carve([back(rounded(symmetric([(0.74, 1.02), (0.74, 1.47)]), 0.02), -4.6)], 0.02, 'gap', 'plastic')
    v.plate(s, 0.84, 'MT 4207')
    s.carve([back(rounded(symmetric([(1.4, 0.38), (1.4, 0.655)]), 0.01), -4.6)], 0.003, 'plastic', 'plastic')
    s.slab([back(rounded(symmetric([(1.10, 0.50), (1.10, 0.645)]), 0.02), -4.6)], -0.03, 0.01, 'plastic')
    for o in both(rect(0.84, 0.54, 1.04, 0.575)):
        s.slab([back(o, -4.6)], -0.033, 0.0, 'reflector')

    # ----- nose -----
    for o in both(rounded([(0.70, 0.80), (1.10, 0.84), (1.10, 1.02), (0.74, 0.98)], 0.04)):
        s.carve([nose(o, 4.6)], 0.035, 'gloss', 'gloss')
    for o in both([(0.76, 0.90), (1.08, 0.93), (1.08, 0.955), (0.76, 0.925)]):
        s.slab([nose(o, 4.6)], 0.01, 0.03, 'white')
    s.carve([nose(rounded(symmetric([(1.4, 0.38), (1.4, 0.64)]), 0.01), 4.6)], 0.003, 'plastic', 'plastic')
    s.carve([nose(rounded(symmetric([(0.55, 0.68), (0.58, 0.80)]), 0.02), 4.6)], 0.03, 'gap', 'plastic')
    v.wiper(s, (-0.75, 1.42), (-0.10, 1.95), 'y')
    v.wiper(s, (0.75, 1.42), (0.10, 1.95), 'y')
    for sign in (1, -1):
        d.tube([(sign * 1.05, 5.10, 2.85), (sign * 1.24, 5.34, 2.72), (sign * 1.27, 5.40, 2.50)], 0.022, 'plastic', 6)
        d.box((0.17, 0.10, 0.36), (sign * 1.24, 5.39, 2.30), 'plastic', 0.03 if near else 0, 2)

    # ----- roof: climate units under rounded cowls, hatches -----
    for y, length in ((-3.2, 2.4), (1.6, 2.0)):
        d.box((1.65, length, 0.27), (0, y, 3.355), 'panel', 0.07 if near else 0.03, 3 if near else 1, taper=(0.9, 0.95))
        if near:
            for k in (-1, 1):
                d.lathe([(0.27, 0), (0.27, 0.012), (0.24, 0.012), (0.23, -0.004), (0, -0.004)], (0, y + k * length * 0.24, 3.485), 'plastic', 18)
            for k in range(12):
                d.box((0.012, 0.05, 0.12), (0.83, y - length * 0.4 + k * length * 0.073, 3.33), 'gap', mirror=True, rot=(0, -0.30, 0))
    if near:
        d.box((0.7, 0.7, 0.05), (0, -0.55, 3.25), 'plastic', 0.02, 2)
        d.box((0.7, 0.7, 0.05), (0, 3.45, 3.25), 'plastic', 0.02, 2)
    v.hover_pods(0.38, 0.33, 0.24)
    return v
