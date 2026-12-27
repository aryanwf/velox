"""Curtain-sided semi-trailer. The origin is on the road under the kingpin, so the game turns it about that point.
Light signature: a low red strip on each side with three round lamps, small red markers at the top corners."""
import math

from common import Vehicle
from freight import rear_doors

NOSE, TAIL, LOW, TOP, HALF = 1.35, -11.10, 1.14, 4.0, 1.275


def curtain(d, x, y0, y1, z0, z1, pitch, sag):
    """Tarpaulin that bellies out a little between its straps."""
    count = round((y1 - y0) / pitch)
    step = (y1 - y0) / count
    pts = []
    for i in range(count):
        pts += [(y0 + step * i, 0.0), (y0 + step * (i + 0.5), sag * (1 if i % 2 else 0.6))]
    pts.append((y1, 0.0))
    verts, faces = [], []
    for y, out in pts:
        # Four heights: tight at the rail and at the buckles, loose between.
        for z, share in ((z0, 0.0), (z0 + 0.35, 0.9), (z1 - 0.6, 1.0), (z1, 0.0)):
            verts.append((x + out * share, y, z))
    for i in range(len(pts) - 1):
        for k in range(3):
            a = 4 * i + k
            faces.append([a, a + 4, a + 5, a + 1])
    d.add(verts, faces, 'curtain', None, True)
    return [y0 + step * i for i in range(count + 1)]


def build(spec, lod):
    v = Vehicle(spec, lod)
    d, near = v.d, v.near
    fine = 0.012 if near else 0
    middle, length = (NOSE + TAIL) / 2, NOSE - TAIL
    # ----- box -----
    d.box((2 * HALF - 0.02, length, 0.03), (0, middle, TOP - 0.02), 'panel')
    d.box((2 * HALF - 0.08, length - 0.04, 0.12), (0, middle, LOW + 0.05), 'under')
    d.box((2 * HALF, 0.05, TOP - LOW), (0, NOSE - 0.025, (LOW + TOP) / 2), 'panel', 0.02 if near else 0)
    for z, t in ((TOP - 0.07, 0.14), (LOW + 0.07, 0.15)):
        d.box((0.05, length, t), (HALF - 0.025, middle, z), 'alu', fine, mirror=True)
    d.box((0.08, 0.10, TOP - LOW), (HALF - 0.04, NOSE - 0.05, (LOW + TOP) / 2), 'alu', 0.02 if near else 0, mirror=True)
    straps = curtain(d, HALF - 0.012, TAIL + 0.14, NOSE - 0.12, LOW + 0.13, TOP - 0.12, 0.62 if near else 1.24, 0.028)
    if near:
        for y in straps[1:-1]:
            d.box((0.008, 0.045, 0.62), (HALF + 0.012, y, LOW + 0.36), 'plastic', mirror=True)
            d.box((0.022, 0.060, 0.10), (HALF + 0.016, y, LOW + 0.16), 'metal', mirror=True)
        for sign in (1, -1):
            turn = (math.pi / 2, 0, sign * math.pi / 2)
            d.text('NORDHAUL', 1.05, (sign * (HALF + 0.034), -4.6, 2.75), 'decal', turn)
            d.text('LONG DISTANCE', 0.24, (sign * (HALF + 0.034), -4.6, 2.02), 'decal', turn)
    rear_doors(d, TAIL, LOW, TOP, HALF, near)
    if near:
        d.text('NORDHAUL', 0.20, (-0.56, TAIL + 0.018, TOP - 0.48), 'ink')
    # Side markers, amber along the rail.
    for i in range(7):
        d.box((0.014, 0.09, 0.03), (HALF + 0.004, NOSE - 0.9 - i * 1.78, LOW + 0.05), 'amber', mirror=True)

    # ----- tail -----
    g = v.r
    g.box((2 * HALF - 0.04, 0.14, 0.24), (0, TAIL + 0.05, 0.98), 'plastic', 0.02 if near else 0)
    g.box((0.62, 0.03, 0.18), (0.90, TAIL - 0.025, 0.98), 'gloss', 0.01 if near else 0, mirror=True)
    g.box((0.58, 0.014, 0.022), (0.90, TAIL - 0.045, 1.045), 'tail', mirror=True)
    seg = 12 if near else 6
    for k, mat in enumerate(('brake', 'tail', 'brake')):
        x = 1.10 - k * 0.19
        g.lathe([(0.058, 0.0), (0.050, 0.014), (0, 0.016)], (x, TAIL - 0.038, 0.955), mat, seg, rot=(math.pi / 2, 0, 0), mirror=True)
        if near:
            g.lathe([(0.068, 0.0), (0.068, 0.010), (0.058, 0.010)], (x, TAIL - 0.038, 0.955), 'chrome', seg, rot=(math.pi / 2, 0, 0), mirror=True)
    d.box((0.10, 0.02, 0.035), (HALF - 0.09, TAIL - 0.008, TOP - 0.05), 'tail', mirror=True)
    g.box((0.50, 0.012, 0.115), (0, TAIL - 0.030, 0.98), 'plate')
    # Red and yellow board that marks a long vehicle.
    for sign in (1, -1):
        g.box((0.62, 0.008, 0.14), (sign * 0.80, TAIL - 0.004, 0.70), 'warn')
        if near:
            for k in range(2):
                g.box((0.62, 0.004, 0.022), (sign * 0.80, TAIL - 0.010, 0.645 + k * 0.11), 'reflector')
    g.box((2.30, 0.10, 0.12), (0, TAIL + 0.10, 0.50), 'metal', 0.015 if near else 0)
    g.box((0.08, 0.08, 0.42), (0.55, TAIL + 0.14, 0.70), 'under', mirror=True)

    # ----- frame and running gear -----
    g.box((0.10, 9.6, 0.24), (0.50, -5.8, 0.98), 'under', fine, mirror=True)
    for y in (-2.2, -3.6, -5.0, -10.2):
        g.box((1.0, 0.09, 0.16), (0, y, 0.98), 'under')
    g.lathe([(0.045, -0.10), (0.045, 0.06), (0, 0.06)], (0, 0, 1.12), 'metal', 8)
    g.box((1.6, 1.9, 0.05), (0, 0.2, 1.13), 'under')
    for y, track, r, w, _ in v.axles:
        g.box((track - w, 0.13, 0.13), (0, y, r), 'under')
        g.box((0.10, 0.55, 0.10), (0.50, y + 0.30, r + 0.14), 'under', mirror=True, rot=(0.35, 0, 0))
        if near:
            g.lathe([(0.12, 0), (0.12, 0.22), (0, 0.22)], (0.50, y - 0.22, 0.62), 'rubber', 10, mirror=True)
    g.box((0.44, 3.85, 0.025), (1.03, -7.9, 1.085), 'plastic', mirror=True)
    for y in (-7.25, -8.55):
        g.box((0.42, 0.012, 0.30), (1.03, y, 0.92), 'rubber', mirror=True)
    g.box((0.44, 0.014, 0.50), (1.03, -9.86, 0.62), 'rubber', mirror=True)
    # Landing legs, side guards, pallet box, spare wheel.
    g.box((0.12, 0.12, 0.72), (0.72, -1.35, 0.76), 'metal', fine, mirror=True)
    g.box((0.26, 0.24, 0.03), (0.72, -1.35, 0.40), 'metal', mirror=True)
    for z in (0.62, 0.86):
        g.box((0.03, 3.9, 0.10), (1.20, -3.85, z), 'alu', fine, mirror=True)
    for y in (-2.1, -3.8, -5.5):
        g.box((0.03, 0.06, 0.50), (1.17, y, 0.86), 'under', mirror=True)
    g.box((0.55, 1.2, 0.48), (-0.84, -4.6, 0.76), 'plastic', 0.03 if near else 0)
    return v
