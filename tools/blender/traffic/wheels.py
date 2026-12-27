"""Wheels: tyre, rim and hub, one mesh per design, centred on the axle.

The axle is the X axis and the outer face looks towards +X, so the game spins a wheel about X.
Brake discs and calipers do not turn; they belong to the body (see Vehicle.brakes).
"""
import math

import bmesh
from mathutils import Matrix

from kit import Parts, boolean, finish, join, prism, to_object

# name: tyre radius, tyre width, rim radius (all metres)
DESIGNS = {
    'coupe': (0.340, 0.245, 0.248),
    'sedan': (0.340, 0.235, 0.236),
    'suv': (0.375, 0.255, 0.258),
    'van': (0.355, 0.225, 0.208),
    'heavy': (0.480, 0.280, 0.290),
    'dual': (0.480, 0.580, 0.290),
}
AXLE = Matrix.Rotation(math.pi / 2, 4, 'Y')


def spun(d, profile, mat, seg):
    """`profile` = [(radius, distance along the axle)]."""
    d.lathe(profile, (0, 0, 0), mat, seg, rot=AXLE)


def tyre(d, r, w, rim, seg, middle=0.0, detail=True):
    """Inner bead, bulging sidewall, rounded shoulder, grooved tread, and back down the outside."""
    h = w / 2
    tall = r - rim
    side = [(rim, 0.86), (rim + tall * 0.10, 0.95), (rim + tall * 0.40, 1.0), (rim + tall * 0.72, 0.965), (r - tall * 0.09, 0.88)]
    if detail:
        side[3:3] = [(rim + tall * 0.56, 0.995), (rim + tall * 0.575, 1.012), (rim + tall * 0.64, 1.005), (rim + tall * 0.655, 0.982)]
    left = [(q, middle - a * h) for q, a in side]
    right = [(q, middle + a * h) for q, a in reversed(side)]
    tread = []
    if detail:
        depth = 0.008 if r < 0.42 else 0.013
        for centre in (-0.48, -0.16, 0.16, 0.48):
            crown = r - 0.004 * abs(centre)
            tread += [(crown, middle + (centre - 0.045) * h), (crown - depth, middle + (centre - 0.03) * h),
                      (crown - depth, middle + (centre + 0.03) * h), (crown, middle + (centre + 0.045) * h)]
        tread = [(r - 0.004, middle - 0.74 * h), *tread, (r - 0.004, middle + 0.74 * h)]
    else:
        tread = [(r, middle - 0.6 * h), (r, middle + 0.6 * h)]
    spun(d, left + tread + right, 'tyre', seg)
    if detail and r > 0.342:
        # Shoulder blocks: short bars across the edge of the tread.
        count = 44
        for i in range(count):
            a = math.tau * i / count
            for s in (-1, 1):
                d.box((h * 0.20, 0.010, 0.012), (0, 0, 0), 'tyre_dark', rot=Matrix.Rotation(a, 4, 'X') @ Matrix.Translation((middle + s * h * 0.80, 0, r - 0.0072)))


def barrel(d, rim, w, seg, mat, dish=0.0, back=True):
    """Lip and inside of the rim, closed by a dark plate at the back."""
    h = w / 2
    lip = h * 0.88
    spun(d, [(rim * 1.03, lip * 0.97), (rim * 1.025, lip), (rim * 0.955, lip), (rim * 0.93, lip - 0.012), (rim * 0.90, lip - 0.045 - dish), (rim * 0.88, -h * 0.7)], mat, seg)
    if back:
        spun(d, [(rim * 0.88, -h * 0.7), (0, -h * 0.7)], 'gap', seg)


def spokes(d, count, stations, mat, twist=0.0, phase=0.0):
    """Lofted arms. stations = [(radius, half width, face position on the axle, thickness, sideways shift)]."""
    ring = lambda q, half, face, thick, shift: [
        (face, shift - half * 0.62, q), (face, shift + half * 0.62, q), (face - thick * 0.35, shift + half, q),
        (face - thick, shift + half * 0.8, q), (face - thick, shift - half * 0.8, q), (face - thick * 0.35, shift - half, q)]
    verts, faces = [], []
    for s in stations:
        verts += ring(*s)
    for k in range(len(stations) - 1):
        for i in range(6):
            j = (i + 1) % 6
            faces.append([k * 6 + i, k * 6 + j, k * 6 + 6 + j, k * 6 + 6 + i])
    for n in range(count):
        d.add(verts, faces, mat, Matrix.Rotation(phase + math.tau * n / count, 4, 'X') @ Matrix.Rotation(twist, 4, 'X'))


def nuts(d, count, circle, face, size, mat, height=0.02):
    for i in range(count):
        a = math.tau * (i + 0.5) / count
        d.lathe([(size, 0), (size, height * 0.8), (size * 0.6, height), (0, height)], (face, math.cos(a) * circle, math.sin(a) * circle), mat, 6, rot=AXLE)


def alloy(name, r, w, rim):
    d = Parts()
    h = w / 2
    seg = 44
    tyre(d, r, w, rim, seg)
    face = h * 0.62
    if name == 'coupe':
        # Five pairs of slim spokes on a dark barrel.
        barrel(d, rim, w, seg, 'rim_dark')
        for side in (-1, 1):
            spokes(d, 5, [(rim * 0.16, 0.017, face, 0.034, side * 0.018), (rim * 0.40, 0.012, face - 0.004, 0.030, side * 0.026),
                          (rim * 0.72, 0.010, face + 0.012, 0.026, side * 0.044), (rim * 0.95, 0.014, h * 0.84, 0.022, side * 0.060)], 'rim_dark')
    elif name == 'sedan':
        # Ten turbine blades, machined face.
        barrel(d, rim, w, seg, 'rim')
        spokes(d, 10, [(rim * 0.20, 0.014, face + 0.006, 0.030, 0), (rim * 0.45, 0.014, face + 0.006, 0.028, 0.006),
                       (rim * 0.72, 0.017, face + 0.014, 0.024, 0.016), (rim * 0.95, 0.024, h * 0.84, 0.020, 0.028)], 'rim')
    else:
        # Six broad spokes with a relief down the middle.
        barrel(d, rim, w, seg, 'rim')
        spokes(d, 6, [(rim * 0.18, 0.034, face, 0.040, 0), (rim * 0.45, 0.027, face, 0.036, 0), (rim * 0.75, 0.032, face + 0.012, 0.030, 0), (rim * 0.96, 0.050, h * 0.84, 0.024, 0)], 'rim')
        spokes(d, 6, [(rim * 0.36, 0.008, face + 0.002, 0.006, 0), (rim * 0.62, 0.012, face + 0.008, 0.006, 0), (rim * 0.86, 0.020, h * 0.77, 0.006, 0)], 'rim_dark')
    hub = 'rim_dark' if name == 'coupe' else 'rim'
    spun(d, [(rim * 0.30, face - 0.030), (rim * 0.29, face - 0.004), (rim * 0.25, face + 0.004), (rim * 0.13, face + 0.004), (rim * 0.12, face - 0.004)], hub, 24)
    spun(d, [(rim * 0.12, face - 0.004), (rim * 0.115, face + 0.008), (rim * 0.10, face + 0.011), (0, face + 0.012)], 'gloss', 16)
    nuts(d, 5, rim * 0.195, face - 0.006, 0.010, 'metal', 0.012)
    return [d.object()]


def merged(ob):
    """Closes the seam of a ring, which a boolean needs."""
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    bm.to_mesh(ob.data)
    bm.free()
    return ob


def steel(r, w, rim, holes, hole, circle, dish, mat, heavy):
    """Pressed steel disc with punched holes. `dish` is how far the disc sits behind the lip."""
    h = w / 2
    seg = 44
    lip = h * 0.88
    centre = lip - dish
    solid = Parts()
    # A closed ring: front face, then back.
    thick = 0.012
    front = [(rim * 0.90, centre - 0.030), (rim * 0.82, centre - 0.008), (rim * 0.68, centre), (rim * 0.52, centre - 0.004), (rim * 0.44, centre - 0.026), (rim * 0.12, centre - 0.026)]
    behind = [(q, a - thick) for q, a in reversed(front)]
    spun(solid, [*behind, *front, behind[0]], mat, seg)
    disc = merged(solid.object())
    punches = []
    for i in range(holes):
        a = math.tau * i / holes
        at = (math.cos(a) * circle, math.sin(a) * circle)
        punches.append(prism('x', [(at[0] + hole * math.cos(math.tau * k / 12), at[1] + hole * math.sin(math.tau * k / 12)) for k in range(12)], centre - 0.1, centre + 0.1))
    boolean(disc, to_object(*join(punches), 'gap'), 'DIFFERENCE')
    d = Parts()
    barrel(d, rim, w, seg, mat, dish * 0.7)
    face = centre - 0.026
    if heavy:
        # Hub drum with an end cap and ten wheel nuts.
        spun(d, [(rim * 0.24, face - 0.01), (rim * 0.235, face + 0.075), (rim * 0.20, face + 0.095), (rim * 0.10, face + 0.10), (0, face + 0.10)], 'metal', 20)
        nuts(d, 10, rim * 0.36, face - 0.002, 0.015, 'metal', 0.034)
        spun(d, [(rim * 0.42, face), (rim * 0.42, face + 0.006), (rim * 0.30, face + 0.006)], 'metal', 24)
    else:
        spun(d, [(rim * 0.40, face - 0.004), (rim * 0.38, face + 0.026), (rim * 0.30, face + 0.034), (0, face + 0.036)], 'plastic', 24)
        nuts(d, 5, rim * 0.44, face + 0.004, 0.010, 'metal', 0.014)
    return [disc, d.object()]


def design(name):
    r, w, rim = DESIGNS[name]
    if name in ('coupe', 'sedan', 'suv'):
        return alloy(name, r, w, rim)
    d = Parts()
    if name == 'van':
        tyre(d, r, w, rim, 40)
        return [d.object(), *steel(r, w, rim, 10, 0.017, rim * 0.68, 0.030, 'rim_steel', False)]
    if name == 'heavy':
        # Front: the disc stands almost flush with the lip.
        tyre(d, r, w, rim, 44)
        return [d.object(), *steel(r, w, rim, 10, 0.027, rim * 0.70, 0.035, 'rim_steel', True)]
    # Twin tyres: the outer rim is a deep bowl.
    single = w * 0.465
    for s in (-1, 1):
        tyre(d, r, single, rim, 40, s * (w - single) / 2, detail=s > 0)
    return [d.object(), *steel(r, w, rim, 10, 0.027, rim * 0.70, 0.16, 'rim_steel', True)]


def far_wheel(d, at, name, w, r, lod, side):
    """Baked into the lower levels of detail. `d` is in road space."""
    _, _, rim = DESIGNS[name]
    rim *= r / DESIGNS[name][0]
    h = w / 2
    turn = AXLE if side > 0 else Matrix.Rotation(-math.pi / 2, 4, 'Y')
    seg = 18 if lod == 1 else 10
    if lod == 2:
        d.lathe([(r * 0.9, -h), (r, -h * 0.7), (r, h * 0.7), (r * 0.9, h), (rim, h * 0.9)], at, 'tyre', seg, rot=turn)
        d.lathe([(rim, h * 0.9), (0, h * 0.4)], at, 'rim_dark' if name == 'coupe' else 'rim_steel', seg, rot=turn)
        return
    d.lathe([(rim, -h * 0.9), (r * 0.93, -h), (r, -h * 0.72), (r, h * 0.72), (r * 0.93, h), (rim, h * 0.9)], at, 'tyre', seg, rot=turn)
    steelwork = name in ('van', 'heavy', 'dual')
    mat = 'rim_steel' if steelwork else 'rim_dark' if name == 'coupe' else 'rim'
    deep = h * 0.45 if name == 'dual' else h * 0.12
    d.lathe([(rim, h * 0.9), (rim * 0.93, h * 0.86), (rim * 0.88, h * 0.5 - deep)], at, mat, seg, rot=turn)
    d.lathe([(rim * 0.88, h * 0.5 - deep), (0, h * 0.5 - deep)], at, mat if steelwork else 'gap', seg, rot=turn)
    if not steelwork:
        count = {'coupe': 10, 'sedan': 10, 'suv': 6}[name]
        for n in range(count):
            a = math.tau * n / count
            m = Matrix.Translation(at) @ Matrix.Rotation(a, 4, 'X')
            wide = 0.05 if name == 'suv' else 0.028
            x = side * h * 0.70
            quad = [(x, -wide * 0.6, 0), (x, wide * 0.6, 0), (x, wide / 2, rim * 0.95), (x, -wide / 2, rim * 0.95)]
            d.add(quad, [[0, 1, 2, 3] if side > 0 else [3, 2, 1, 0]], mat, m)


def build():
    out = {}
    for name in DESIGNS:
        out[f'wheel_{name}'] = finish(design(name), 0.25, ground=False)
        print(f'== wheel_{name}: {len(out[f"wheel_{name}"]["index"]) // 3} tris', flush=True)
    return out
