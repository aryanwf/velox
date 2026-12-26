"""Three small aircraft for the sky slot, centred on the origin. Seen from below and behind at 40 m or more."""
import math

from common import above, back, both, nose, sides
from kit import Parts, Shell, curve, drop_faces, finish, loft, prism, rect, rounded, symmetric


def hull(stations, lines, rear, front, bounds, creases):
    return Shell(*loft(stations, lines, rear, front, creases=creases, level=1, bounds=bounds))


def lines_of(length, w, z0, z1, belly=0.72, roof=0.6, nose_w=0.6, nose_top=0.45, tail_top=0.8):
    """A generic tapered hull; heights are fractions between z0 and z1."""
    h = z1 - z0
    a, b = -length / 2, length / 2
    row = lambda fx, fz, tail=1.0: [(a, w * fx * 0.92, z0 + h * fz * tail), (a * 0.4, w * fx, z0 + h * fz), (b * 0.3, w * fx * 0.97, z0 + h * fz), (b, w * fx * nose_w, z0 + h * (0.12 + fz * nose_top))]
    return [
        ('floor0', row(0, 0)), ('floor1', row(belly * 0.5, 0)), ('floorE', row(belly, 0.02)), ('low', row(0.95, 0.22)),
        ('mid', row(1.0, 0.45)), ('belt', row(0.94, 0.62, tail_top + 0.1)), ('rail', row(roof, 0.93, tail_top)),
        ('roof1', row(roof * 0.5, 0.99, tail_top)), ('roof0', row(0, 1.0, tail_top)),
    ]


def duct(d, x, y, z, r, mirror=True):
    """Ducted fan with a glowing throat on the underside."""
    d.lathe([(r * 0.80, 0.12), (r * 0.94, 0.17), (r, 0.10), (r * 0.97, -0.14), (r * 0.86, -0.16), (r * 0.80, 0.12)], (x, y, z), 'plastic', 14, mirror=mirror)
    d.lathe([(0, 0.02), (r * 0.8, 0.02)], (x, y, z), 'under', 14, mirror=mirror)
    d.lathe([(r * 0.8, 0.0), (0, 0.0)], (x, y, z), 'under', 14, mirror=mirror)
    d.lathe([(r * 0.86, -0.155), (r * 0.70, -0.10)], (x, y, z), 'pod', 14, mirror=mirror)


def shuttle():
    """Sleek commuter with four ducts on stub wings."""
    s = hull([-2.2, -2.05, -1.5, -0.7, 0.2, 1.0, 1.7, 2.1, 2.2], lines_of(4.4, 0.85, -0.55, 0.6),
             lambda x, z: 0.08 - 0.35 * abs(x) ** 2, lambda x, z: 0.1 - 0.5 * abs(x) ** 2, ((-0.85, -2.2, -0.55), (0.85, 2.2, 0.6)), {'mid': 0.6, 'floorE': 0.5})
    s.carve([prism('x', rounded([(1.75, 0.08), (0.9, 0.42), (-1.0, 0.48), (-1.5, 0.25), (-0.6, 0.10)], 0.05), a, b) for a, b in ((0.3, 9), (-9, -0.3))], 0.02, 'glass', 'rubber')
    s.carve([back(rounded(symmetric([(0.70, 0.02), (0.70, 0.30)]), 0.05), -1.4)], 0.05, 'gloss', 'gloss')
    s.slab([back(symmetric([(0.64, 0.17), (0.64, 0.24)]), -1.4)], 0.0, 0.05, 'tail')
    for o in both(rect(0.50, 0.06, 0.62, 0.17)):
        s.slab([back(o, -1.4)], 0.004, 0.05, 'tail')
    d = Parts()
    for y in (-1.35, 1.2):
        d.box((0.62, 0.34, 0.09), (0.95, y, -0.12), 'paint', 0.03, mirror=True)
        duct(d, 1.42, y, -0.12, 0.42)
    d.box((0.05, 0.8, 0.42), (0.55, -1.75, 0.62), 'paint', 0.02, mirror=True, rot=(0.35, 0.25, 0))
    d.box((0.30, 0.10, 0.05), (0, 0.2, -0.56), 'white')
    return s, d


def hauler():
    """Blunt cargo lifter with a slung container."""
    s = hull([-2.6, -2.5, -1.8, -0.6, 0.6, 1.6, 2.4, 2.6], lines_of(5.2, 1.0, -0.2, 0.95, belly=0.9, roof=0.8, nose_w=0.8, nose_top=0.75, tail_top=1.0),
             lambda x, z: 0.03, lambda x, z: 0.05 - 0.2 * abs(x) ** 3, ((-1.0, -2.6, -0.2), (1.0, 2.6, 0.95)), {'mid': 0.5, 'floorE': 0.7, 'rail': 0.4})
    s.carve([nose(rounded(symmetric([(0.66, 0.36), (0.60, 0.68)]), 0.05), 1.6)], 0.02, 'glass', 'rubber')
    s.carve([back(rounded(symmetric([(0.86, 0.62), (0.80, 0.86)]), 0.03), -2.0)], 0.04, 'gloss', 'gloss')
    s.slab([back(symmetric([(0.80, 0.73), (0.80, 0.81)]), -2.0)], 0.0, 0.04, 'tail')
    d = Parts()
    d.box((1.7, 3.5, 0.85), (0, -0.4, -0.72), 'panel_dark', 0.05)
    for y in (-1.9, -1.2, -0.5, 0.2, 0.9):
        d.box((1.76, 0.07, 0.88), (0, y, -0.72), 'metal', 0.01)
    for y in (-1.7, 1.5):
        d.box((0.7, 0.5, 0.16), (1.1, y, 0.35), 'paint', 0.05, mirror=True)
        duct(d, 1.62, y, 0.35, 0.55)
    d.box((0.10, 0.03, 0.10), (0.78, -2.16, -0.42), 'amber', mirror=True)
    return s, d


def patrol():
    """Narrow two-seater with a pair of tilted tail nacelles."""
    s = hull([-1.9, -1.8, -1.2, -0.4, 0.4, 1.1, 1.7, 1.9], lines_of(3.8, 0.7, -0.4, 0.62, belly=0.6, roof=0.5, nose_w=0.45, nose_top=0.35, tail_top=0.6),
             lambda x, z: 0.05 - 0.3 * abs(x) ** 2, lambda x, z: 0.1 - 0.5 * abs(x) ** 2, ((-0.7, -1.9, -0.4), (0.7, 1.9, 0.62)), {'mid': 0.6})
    s.carve([above(rounded(symmetric([(0.30, -0.8), (0.42, 0.2), (0.22, 1.2)]), 0.1), 0.1)], 0.02, 'glass', 'rubber')
    d = Parts()
    d.box((2.5, 0.55, 0.08), (0, -1.0, 0.10), 'paint', 0.03, taper=(1, 0.7))
    for sign in (1, -1):
        d.lathe([(0, -0.85), (0.20, -0.85), (0.29, -0.60), (0.30, 0.45), (0.22, 0.75), (0.18, 0.72), (0, 0.55)], (sign * 1.22, -1.0, 0.10), 'paint', 14, rot=(-math.pi / 2, 0, 0))
        d.lathe([(0.17, -0.862), (0.10, -0.862)], (sign * 1.22, -1.0, 0.10), 'pod', 14, rot=(-math.pi / 2, 0, 0))
        d.box((0.06, 0.7, 0.55), (sign * 1.22, -1.35, 0.58), 'paint', 0.02, rot=(0.4, 0, 0), taper=(1, 0.55))
    d.box((2.3, 0.05, 0.085), (0, -1.30, 0.16), 'tail')
    for sign in (1, -1):
        d.box((0.10, 0.05, 0.20), (sign * 0.86, -1.30, 0.07), 'tail')
    return s, d


def build():
    out = {}
    for i, make in enumerate((shuttle, hauler, patrol)):
        s, d = make()
        s.flush()
        out[f'flyer_{i}'] = finish([drop_faces(p) for p in s.parts] + [d.object()], 0.8, ground=False)
        print(f'== flyer_{i} {make.__name__}: {len(out[f"flyer_{i}"]["index"]) // 3} tris', flush=True)
    return out
