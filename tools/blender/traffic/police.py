"""Patrol saloon of the invented City Warden service: wide fastback with a push bar and a roof light bar.
Light signature: two thin stacked lines on each side, closed by an upright blade at the corner."""
import math

from common import Vehicle, above, back, back_line, both, move_arches, nose, nose_line, side_line, sides, top_line
from kit import curve, prism, rect, ribbon, rounded, symmetric

STATIONS = [-2.52, -2.36, -2.1, -1.75, -1.35, -0.95, -0.5, 0.0, 0.32, 0.70, 1.08, 1.34, 1.75, 2.05, 2.28, 2.42]
# Light bar: centre along the body, and the roof height it stands on, both in model space.
BAR_Y, BAR_Z = -0.28, 1.535


def rear_shape(x, z):
    profile = curve([(0.38, -0.16), (0.52, 0.0), (0.68, 0.02), (0.80, 0.0), (0.86, -0.04), (1.00, -0.02), (1.10, 0.05)], z)
    return profile - 0.15 * (abs(x) / 1.0) ** 3.4


def front_shape(x, z):
    profile = curve([(0.32, -0.04), (0.46, 0.02), (0.64, 0.0), (0.78, -0.04), (0.88, -0.10)], z)
    return profile - 0.24 * (abs(x) / 1.0) ** 3


LINES = [
    ('floor0', [(-2.52, 0, 0.44), (-1.85, 0, 0.30), (1.9, 0, 0.30), (2.42, 0, 0.35)]),
    ('floor1', [(-2.52, 0.45, 0.44), (-1.85, 0.5, 0.30), (1.9, 0.5, 0.30), (2.42, 0.44, 0.35)]),
    ('floorE', [(-2.52, 0.82, 0.44), (-1.85, 0.87, 0.31), (0, 0.85, 0.31), (1.8, 0.87, 0.31), (2.42, 0.80, 0.35)]),
    ('sill', [(-2.52, 0.90, 0.52), (-1.75, 0.98, 0.43), (-0.7, 0.955, 0.41), (0.7, 0.945, 0.41), (1.75, 0.975, 0.43), (2.42, 0.88, 0.43)]),
    ('low', [(-2.52, 0.93, 0.66), (-1.75, 1.0, 0.63), (-0.7, 0.895, 0.58), (0.7, 0.885, 0.565), (1.75, 0.99, 0.61), (2.42, 0.90, 0.55)]),
    ('mid', [(-2.52, 0.93, 0.83), (-1.75, 1.01, 0.82), (-0.6, 0.95, 0.80), (0.6, 0.945, 0.775), (1.75, 1.0, 0.76), (2.42, 0.90, 0.69)]),
    ('shoulder', [(-2.52, 0.92, 1.00), (-1.70, 0.995, 0.995), (-0.6, 0.945, 0.955), (0.6, 0.935, 0.915), (1.75, 0.97, 0.895), (2.42, 0.84, 0.79)]),
    ('belt', [(-2.52, 0.85, 1.09), (-1.7, 0.875, 1.095), (-0.5, 0.855, 1.055), (0.6, 0.84, 1.015), (1.15, 0.84, 0.985), (1.75, 0.82, 0.945), (2.42, 0.72, 0.83)]),
    ('rail', [(-2.52, 0.75, 1.125), (-2.1, 0.73, 1.155), (-1.75, 0.70, 1.235), (-1.35, 0.665, 1.375), (-0.95, 0.64, 1.465), (-0.5, 0.625, 1.505), (0.0, 0.625, 1.49), (0.32, 0.64, 1.41), (0.70, 0.71, 1.20), (1.08, 0.765, 1.035), (1.34, 0.70, 0.99), (1.75, 0.66, 0.96), (2.42, 0.56, 0.845)]),
    ('roof1', [(-2.52, 0.38, 1.14), (-2.1, 0.37, 1.17), (-1.75, 0.36, 1.265), (-1.35, 0.34, 1.42), (-0.95, 0.33, 1.51), (-0.5, 0.32, 1.55), (0.0, 0.32, 1.535), (0.32, 0.33, 1.46), (0.70, 0.37, 1.255), (1.08, 0.40, 1.07), (1.34, 0.37, 1.02), (1.75, 0.34, 0.985), (2.42, 0.29, 0.855)]),
    ('roof0', [(-2.52, 0, 1.14), (-2.1, 0, 1.17), (-1.75, 0, 1.275), (-1.35, 0, 1.43), (-0.95, 0, 1.52), (-0.5, 0, 1.56), (0.0, 0, 1.545), (0.32, 0, 1.475), (0.70, 0, 1.27), (1.08, 0, 1.085), (1.34, 0, 1.025), (1.75, 0, 0.985), (2.42, 0, 0.855)]),
]

# The bulges sit over the wheels.
LINES = move_arches(LINES, {1.75: 1.55, -1.75: -1.5, -1.70: -1.5, 1.8: 1.55})


def light_bar(v):
    """Black tray on two feet; four red cells on the left, four blue on the right, a camera pod between."""
    d, near = v.d, v.near
    soft = 0.012 if near else 0
    d.box((1.28, 0.30, 0.035), (0, BAR_Y, BAR_Z + 0.045), 'plastic', soft, 2, taper=(0.98, 0.9))
    d.box((0.10, 0.20, 0.05), (0.48, BAR_Y, BAR_Z + 0.015), 'plastic', soft, mirror=True)
    d.box((1.26, 0.24, 0.016), (0, BAR_Y, BAR_Z + 0.142), 'gloss', 0.006 if near else 0, taper=(0.97, 0.85))
    d.box((0.16, 0.26, 0.085), (0, BAR_Y, BAR_Z + 0.10), 'gloss', soft, 2)
    for sign, mat in ((-1, 'siren_red'), (1, 'siren_blue')):
        if near:
            for k in range(4):
                d.box((0.118, 0.245, 0.072), (sign * (0.152 + k * 0.128), BAR_Y, BAR_Z + 0.099), mat, 0.010, 2)
                d.box((0.008, 0.25, 0.078), (sign * (0.088 + k * 0.128), BAR_Y, BAR_Z + 0.099), 'plastic')
        else:
            d.box((0.52, 0.245, 0.074), (sign * 0.35, BAR_Y, BAR_Z + 0.099), mat)
    if near:
        d.lathe([(0.022, 0), (0.022, 0.01), (0.014, 0.012), (0, 0.004)], (0, BAR_Y - 0.13, BAR_Z + 0.105), 'glass', 14, rot=(math.pi / 2, 0, 0))


def push_bar(v):
    """Steel hoop in front of the grille with rubber uprights."""
    d, near = v.d, v.near
    seg = 8 if near else 4
    y = 2.485
    hoop = [(-0.52, y - 0.10, 0.50), (-0.52, y, 0.56), (-0.50, y, 0.82), (-0.42, y - 0.01, 0.90), (0.42, y - 0.01, 0.90), (0.50, y, 0.82), (0.52, y, 0.56), (0.52, y - 0.10, 0.50)]
    d.tube(hoop, 0.026, 'plastic', seg)
    d.tube([(-0.51, y, 0.68), (0.51, y, 0.68)], 0.020, 'plastic', seg)
    for x in (0.20,):
        d.box((0.055, 0.035, 0.40), (x, y + 0.005, 0.70), 'plastic', 0.012 if near else 0, 2, mirror=True)
        d.box((0.040, 0.016, 0.34), (x, y + 0.028, 0.70), 'rubber', 0.005 if near else 0, mirror=True)
        d.box((0.045, 0.30, 0.05), (x, y - 0.15, 0.56), 'under', mirror=True)


def build(spec, lod):
    v = Vehicle(spec, lod)
    s = v.body(STATIONS, LINES, rear_shape, front_shape,
                      creases={'shoulder': 0.8, 'belt': [(-2.52, 0.6), (-1.4, 0.4), (0.8, 0.3), (1.2, 0.6)], 'sill': 0.55, 'floorE': 0.6,
                               'low': [(-1.4, 0.2), (-1.0, 0.65), (1.0, 0.65), (1.4, 0.2)], 'rail': [(-2.52, 0.2), (-1.0, 0.3), (0.2, 0.3), (0.9, 0.1)]},
                      ring_creases={2: 0.3, 11: 0.2}, bounds=((-1.0, -2.55, 0.30), (1.0, 2.42, 1.55)))
    # ----- livery: white doors and roof on dark paint, with a chequered band along the flank -----
    s.carve(sides(rounded([(0.91, 0.46), (0.95, 0.80), (0.90, 1.00), (-1.26, 1.075), (-1.33, 0.96), (-1.10, 0.70), (-1.03, 0.46)], 0.05), 0.6), 0.0015, 'police_white', 'police_white')
    s.carve([above(rounded(symmetric([(0.60, -1.00), (0.60, 0.12)]), 0.08), 1.3)], 0.0015, 'police_white', 'police_white')
    # ----- glass house -----
    outer = rounded([(0.92, 1.035), (0.80, 1.14), (0.36, 1.375), (0.0, 1.455), (-0.5, 1.47), (-1.0, 1.425), (-1.45, 1.30), (-1.78, 1.13), (-0.5, 1.085)], [0.02, 0.2, 0.3, 0.3, 0.5, 0.5, 0.3, 0.03, 0.5], 4)
    s.carve(sides(outer, 0.42), 0.003, 'gloss')
    if v.near:
        s.hollow(0.05, prism('x', [(-1.85, 0.66), (1.02, 0.66), (1.02, 1.9), (-1.85, 1.9)], -3, 3))
    front_pane = rounded([(0.80, 1.07), (0.36, 1.345), (0.0, 1.425), (-0.24, 1.435), (-0.29, 1.105)], [0.02, 0.25, 0.3, 0.03, 0.03], 3)
    rear_pane = rounded([(-0.37, 1.108), (-0.34, 1.438), (-0.7, 1.43), (-1.05, 1.385), (-1.20, 1.335), (-1.24, 1.13)], [0.03, 0.03, 0.3, 0.2, 0.03, 0.03], 3)
    quarter = rounded([(-1.29, 1.135), (-1.27, 1.31), (-1.45, 1.25), (-1.62, 1.145)], 0.025, 3)
    v.window(s, sides(front_pane, 0.42) + sides(rear_pane, 0.42) + sides(quarter, 0.42))
    v.window(s, [above(rounded(symmetric([(0.63, -1.98), (0.655, -1.90), (0.575, -1.14), (0.53, -1.07)]), 0.05))])
    v.window(s, [above(rounded(symmetric([(0.54, 0.22), (0.58, 0.30), (0.715, 0.93), (0.65, 1.02), (0.3, 1.09)]), 0.05))])
    # ----- wells and seams -----
    v.arches(s, lip='plastic', lip_width=0.035)
    if v.near:
        front_door = rounded([(0.90, 1.03), (0.97, 0.85), (0.93, 0.47), (-0.31, 0.47), (-0.33, 1.09)], [0, 0.2, 0.08, 0.05, 0], 4)
        rear_door = rounded([(-0.33, 0.47), (-1.04, 0.47), (-1.08, 0.68), (-1.32, 0.93), (-1.28, 1.12)], [0, 0.06, 0.15, 0.12, 0], 4)
        s.carve(side_line(front_door, inner=0.5), 0.02)
        s.carve(side_line(rear_door, inner=0.5), 0.02)
        s.carve([back_line(rounded([(-0.76, 1.5), (-0.80, 0.80), (0.80, 0.80), (0.76, 1.5)], [0, 0.05, 0.05, 0]), depth=-2.15)], 0.02)
        s.carve([top_line(rounded([(-0.68, 2.05), (-0.77, 1.13), (0.77, 1.13), (0.68, 2.05)], [0, 0.06, 0.06, 0]), z=0.7)], 0.018)
        s.carve([nose_line([(-1.2, 0.77), (1.2, 0.77)], depth=2.0)], 0.018)
        s.carve([ribbon('x', rect(-1.80, 0.985, -1.64, 1.045, 0.025), 0.006, 0.5, 9, True)], 0.012)
        for k in range(9):
            y = 0.80 - k * 0.20
            for row in (0, 1):
                a = y - (0.10 if row else 0.0)
                s.slab(sides(rect(a - 0.10, 0.60 + row * 0.055, a, 0.655 + row * 0.055), 0.6), -0.0025, 0.01, 'police_blue')
    else:
        s.slab(sides(rect(-1.00, 0.62, 0.80, 0.69), 0.6), -0.0025, 0.01, 'police_blue')
    s.slab(sides(rounded([(-1.07, 0.33), (1.12, 0.33), (1.10, 0.40), (-1.06, 0.41)], 0.02), 0.4), -0.02, 0.02, 'plastic')
    v.handle(s, -0.14, 0.90, 0.2, 'plastic')
    v.handle(s, -1.08, 0.92, 0.2, 'plastic')

    # ----- tail -----
    s.slab([above(rounded(symmetric([(0.80, -2.62), (0.78, -2.36)]), 0.03), 0.9)], -0.022, 0.02, 'gloss')
    for o in both(rounded([(0.42, 0.875), (1.02, 0.875), (1.02, 1.035), (0.46, 1.025)], 0.02)):
        s.carve([back(o, -1.95)], 0.036, 'gloss', 'gloss')
        v.cover(s, [back(o, -1.95)])
    for z, mat in ((0.905, 'tail'), (0.985, 'tail'), (0.945, 'brake')):
        for o in both(rect(0.48, z, 0.90, z + (0.018 if mat == 'tail' else 0.022))):
            s.slab([back(o, -1.95)], 0.012, 0.034, mat)
    for o in both(rect(0.915, 0.895, 0.965, 1.015)):
        s.slab([back(o, -1.95)], 0.010, 0.034, 'brake')
    s.slab([above(rect(-0.2, -1.165, 0.2, -1.145), 1.2)], 0.001, 0.01, 'brake')
    v.plate(s, 0.64)
    s.carve([back(rounded(symmetric([(0.78, 0.30), (0.84, 0.52), (0.42, 0.54), (0.38, 0.52)]), 0.02), -1.95)], 0.024, 'plastic', 'plastic')
    for o in both(rect(0.68, 0.60, 0.88, 0.618)):
        s.slab([back(o, -1.95)], -0.002, 0.01, 'reflector')
    if v.near:
        for x in (-0.45, -0.15, 0.15, 0.45):
            s.slab([back(rect(x - 0.008, 0.32, x + 0.008, 0.50), -2.0)], -0.004, 0.08, 'gloss')
        co, _ = s.hit('y', 0, 0.955, -1)
        v.d.text('CITY WARDEN', 0.085, (0, co.y - 0.010, 0.945), 'decal')
        for sign in (1, -1):
            turn = (math.pi / 2, 0, sign * math.pi / 2)
            for text, y, z, size in (('WARDEN', 0.28, 0.80, 0.17), ('17', -0.72, 0.80, 0.20)):
                co, _ = s.hit('x', y, z, sign)
                v.d.text(text, size, (co.x + sign * 0.007, y, z), 'ink', turn, 0.02)
        v.d.text('17', 0.50, (0, -0.72, s.hit('z', 0, -0.72)[0].z + 0.012), 'ink', (0, 0, 0), 0.02)

    # ----- nose -----
    for o in both(rounded([(0.56, 0.715), (0.93, 0.745), (0.95, 0.805), (0.58, 0.785)], 0.012)):
        s.carve([nose(o, 1.8)], 0.03, 'gloss', 'gloss')
        v.cover(s, [nose(o, 1.8)])
    for o in both([(0.60, 0.765), (0.92, 0.783), (0.92, 0.793), (0.60, 0.775)]):
        s.slab([nose(o, 1.8)], 0.01, 0.028, 'white')
    s.carve([nose(rounded(symmetric([(0.66, 0.41), (0.72, 0.52), (0.50, 0.70)]), 0.03), 2.0)], 0.05, 'gap', 'plastic')
    if v.near:
        for z in (0.46, 0.52, 0.58, 0.64):
            s.slab([nose(rect(-0.66, z, 0.66, z + 0.012), 2.0)], 0.012, 0.045, 'plastic')
        v.wiper(s, (-0.52, 1.00), (0.12, 0.74))
        v.wiper(s, (0.10, 1.05), (0.60, 0.76))
        for x, y in ((0.42, -1.05), (-0.42, -1.05)):
            v.d.tube([(x, y, 1.46), (x, y - 0.10, 1.80)], 0.004, 'rubber', 4)
    light_bar(v)
    push_bar(v)
    v.mirror(s, 0.70, 1.05, (0.19, 0.10, 0.12), 0.075, 'gloss')
    v.cabin(-0.12, 0.56, 0.38, None)
    if v.near:
        v.dashboard(0.80, 0.92, 0.72)
        # Partition behind the front seats.
        v.d.box((1.10, 0.02, 0.42), (0, -0.52, 1.15), 'cabin')
    v.brakes('caliper')
    v.underbody(((0.62, 0.29),), 0.044)
    return v
