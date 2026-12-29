"""The muscle coupe: long hood, short deck, wide sails beside a sloping rear window.
blender --background --factory-startup --python tools/blender/muscle.py -- [--views chase,front34] [--export]
"""
import math
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

import bmesh  # noqa: E402

import carlib as c  # noqa: E402
import road  # noqa: E402
from carlib import box, cage, lathe, panel, prism, strip, tube  # noqa: E402

TAU = math.tau
# Keep in step with PLAYER_SPECS.muscle in src/core/vehicleSpecs.ts.
FRONT = dict(z=-1.45, x=.81, r=.345, w=.255)
REAR = dict(z=1.35, x=.81, r=.355, w=.305)
ARCHES = ((.355, FRONT["z"], .388), (.365, REAR["z"], .398))
FLOOR_Y = .21
# The brightest metal there is: the same zone as the glass of the mirrors.
CHROME = "mirror"


# ---------- body: one skin with a kick over the rear wheels ----------

Z = [-2.36, -2.26, -1.95, -1.45, -1.00, -.70, -.20, .46, .80, 1.08, 1.35, 1.70, 2.12, 2.34]
COLS = [
    ([0] * 14,
     [.835, .868, .905, .935, .950, .955, .955, .960, .965, .970, .970, .968, .962, .952]),
    ([.28, .30, .31, .32, .32, .32, .32, .32, .32, .32, .32, .32, .31, .30],
     [.834, .866, .902, .930, .944, .949, .949, .954, .960, .966, .967, .965, .959, .949]),
    ([.60, .62, .64, .655, .66, .665, .665, .665, .665, .665, .665, .655, .64, .63],
     [.830, .860, .890, .912, .920, .923, .923, .929, .938, .947, .950, .950, .946, .938]),
    ([.74, .765, .785, .795, .790, .780, .775, .785, .800, .815, .820, .810, .780, .765],
     [.829, .864, .904, .925, .923, .915, .911, .922, .946, .967, .972, .966, .954, .944]),
    ([.83, .860, .895, .910, .900, .885, .875, .890, .915, .935, .940, .930, .895, .870],
     [.800, .830, .868, .886, .881, .872, .868, .882, .912, .934, .938, .930, .916, .904]),
    ([.857, .893, .934, .953, .948, .940, .937, .944, .961, .974, .977, .966, .928, .902],
     [.735, .755, .785, .795, .785, .772, .768, .785, .822, .846, .850, .842, .828, .820]),
    ([.863, .897, .940, .957, .938, .925, .920, .930, .957, .971, .973, .962, .930, .906],
     [.560, .560, .570, .580, .560, .545, .540, .550, .570, .590, .600, .610, .620, .630]),
    ([.850, .880, .918, .942, .918, .906, .901, .909, .935, .950, .952, .938, .908, .885],
     [.400, .385, .370, .370, .345, .335, .330, .335, .350, .360, .370, .390, .420, .440]),
    ([.80, .840, .885, .910, .900, .890, .885, .888, .900, .912, .915, .900, .870, .850],
     [.300, .270, .230, .200, .185, .180, .180, .180, .190, .200, .220, .270, .330, .370]),
]


def nose_z(x):
    return -2.36 + .09 * (abs(x) / .9) ** 2


def tail_z(x):
    return 2.34 - .07 * (abs(x) / .9) ** 2


def at_z(table, z):
    for k in range(len(Z) - 1):
        if z <= Z[k + 1]:
            t = max(0, (z - Z[k]) / (Z[k + 1] - Z[k]))
            return table[k] + (table[k + 1] - table[k]) * t
    return table[-1]


def end_height(end, x):
    """Height of the upper edge of the body at its first or last station."""
    k = 0 if end < 0 else -1
    line = [(xs[k], ys[k]) for xs, ys in COLS[:6]]
    for (x0, y0), (x1, y1) in zip(line, line[1:]):
        if x <= x1:
            return y0 + (y1 - y0) * (x - x0) / (x1 - x0)
    return line[-1][1]


def body_x(y, z):
    """Half width of the body at a height, from its edge line down."""
    line = [(at_z(ys, z), at_z(xs, z)) for xs, ys in COLS[4:]]
    for (y0, x0), (y1, x1) in zip(line, line[1:]):
        if y >= y1:
            return x0 + (x1 - x0) * min(1, max(0, (y0 - y) / (y0 - y1)))
    return line[-1][1]


def body_rows():
    bow = {0: .09, 1: .065, 2: .02, 12: -.02, 13: -.07}
    return [[(xs[i], ys[i], z + bow.get(i, 0) * (xs[i] / .9) ** 2) for xs, ys in COLS] for i, z in enumerate(Z)]


def body_ids(i, j):
    if 5 <= i <= 10 and j <= 1:
        return None  # cabin
    if j <= 1:
        return "nosecap" if i == 0 else "hood" if i <= 4 else "decklid"
    if i <= 4:
        return "fender"
    return "door" if i <= 6 else "quarter"


def build_body():
    panels, whole = cage(
        body_rows(), body_ids,
        crease_cols={2: .5, 3: .55, 4: .15, 5: .95, 6: .1, 7: .55, 8: 1},
        crease_rows={1: .25, 12: .3}, level=3)
    panels["hood"].normal_update()
    inside_out = sum(f.normal.z for f in panels["hood"].faces) < 0
    if inside_out:
        bmesh.ops.reverse_faces(whole, faces=whole.faces)
    bmesh.ops.delete(whole, geom=[f for f in whole.faces if abs(f.calc_center_median().x) < .70 and -.72 < -f.calc_center_median().y < 1.72], context="FACES")
    road.cut_arches(whole, ARCHES, flare=.008)
    whole.normal_update()
    for v in whole.verts:
        v.co -= v.normal * .015
    skin = c.new_object("skin", whole, "trim")
    dec = skin.modifiers.new("dec", "DECIMATE")
    dec.ratio = .14
    c.apply_modifiers(skin)

    solid = {}
    for name, bm in panels.items():
        if inside_out:
            bmesh.ops.reverse_faces(bm, faces=bm.faces)
        if name in ("hood", "nosecap", "decklid"):
            solid[name] = panel(name, bm, "primary", part="hood_stock" if name == "hood" else "body", gap=.0028)
            continue
        road.cut_arches(bm, ARCHES, flare=.008)
        left, right = c.split_sides(bm)
        solid[name + "_L"] = panel(name + "_L", left, "primary", thick=.022, dents=.0008, seed=1)
        solid[name + "_R"] = panel(name + "_R", right, "primary", thick=.022, dents=.0008, seed=2)
    for side in (-1, 1):
        for y, z, r in ARCHES:
            road.arch_liner(f"liner{side}{z}", side, y, z, r - .004, .50, .925)
            # Bright lip that follows the body round the arch.
            points = []
            for k in range(41):
                a = 1.28 + (TAU - 2.56) * k / 40
                py, pz = y - (r - .002) * math.cos(a), z + (r - .002) * math.sin(a)
                points.append((py, pz, body_x(py, pz) + .004, -math.cos(a), math.sin(a)))
            bm = bmesh.new()
            rings = [[bm.verts.new(c.G(side * (px + out), py + up * ny, pz + up * nz)) for up, out in ((-.004, -.016), (-.004, .004), (.001, .007), (.009, .006), (.011, -.004))] for py, pz, px, ny, nz in points]
            for p, q in zip(rings, rings[1:]):
                for m in range(4):
                    bm.faces.new((p[m], p[m + 1], q[m + 1], q[m]))
            bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
            c.flip_to(bm, (side, 0, 0))
            c.new_object(f"archlip{side}{z}", bm, CHROME)
    return solid


# ---------- cabin: no pillar between door glass and quarter glass ----------

ROOF = [(-.67, .945), (-.60, .962), (-.03, 1.280), (.06, 1.306), (.34, 1.328), (.68, 1.322), (.82, 1.300), (1.55, 1.004), (1.76, .945)]


def roof_y(z):
    for (z0, y0), (z1, y1) in zip(ROOF, ROOF[1:]):
        if z <= z1:
            return y0 + (y1 - y0) * max(0, (z - z0) / (z1 - z0))
    return ROOF[-1][1]


def build_cabin():
    x2 = [.690, .682, .566, .558, .556, .556, .562, .620, .640]
    x3 = [.756, .754, .748, .748, .748, .750, .752, .742, .735]
    base = [.918, .916, .912, .912, .918, .930, .944, .962, .940]
    drop = [.012, .016, .034, .038, .040, .040, .036, .022, .010]
    rows = []
    for i, (z, y) in enumerate(ROOF):
        wrap = .10 if i < 2 else .05 if i < 4 else 0
        x1 = x2[i] - .052
        rows.append([(0, y, z), (x1 * .55, y - drop[i] * .12, z + wrap * .22), (x1, y - drop[i] * .5, z + wrap * .8), (x2[i], y - drop[i], z + wrap), (x3[i], base[i] + .012, z + wrap), (x3[i] + .014, base[i] - .022, z + wrap)])

    def ids(i, j):
        if i == 1 and j <= 1:
            return "windscreen"
        if i == 6 and j <= 1:
            return "rearglass"
        if j == 3 and i in (1, 2, 3):
            return "doorglass"
        if j == 3 and i == 4:
            return "sideglass"
        if 2 <= i <= 5 and j <= 1:
            return "roof"
        return "frame"

    panels, _ = cage(rows, ids, crease_cols={2: .5, 3: .72, 4: .8}, crease_rows={1: .9, 2: .7, 3: .3, 5: .6, 6: .75, 7: .9, 8: .9}, level=3)
    panels["roof"].normal_update()
    inside_out = sum(f.normal.z for f in panels["roof"].faces) < 0
    for name, bm in panels.items():
        if inside_out:
            bmesh.ops.reverse_faces(bm, faces=bm.faces)
        if name in ("frame", "roof"):
            if name == "roof":
                lining = bm.copy()
                for v in lining.verts:
                    v.co.z -= .028
                bmesh.ops.reverse_faces(lining, faces=lining.faces)
                c.new_object("lining", lining, "interior")
            panel(name, bm, "primary", gap=.0008, thick=.026)
        else:
            bmesh.ops.inset_region(bm, faces=bm.faces[:], thickness=.002, use_boundary=True)
            bm.normal_update()
            for v in bm.verts:
                v.co -= v.normal * .006
            c.new_object(name, bm, "glass", part="glass")

    # Bright trim: drip rail over the side glass and a line along its foot.
    for side in (-1, 1):
        strip(f"drip{side}", [(side * (x2[i] + .004), ROOF[i][1] - drop[i] + .001, ROOF[i][0] + (.05 if i < 4 else 0)) for i in (2, 3, 4, 5, 6)], (0, 1, 0), .010, CHROME, depth=.008, depth_dir=(side, 0, 0))
        strip(f"belt{side}", [(side * (x + .008), y + .004, z) for x, y, z in ((.756, .918, -.52), (.750, .914, -.10), (.750, .920, .30), (.752, .936, .70))], (0, 1, 0), .012, CHROME, depth=.008, depth_dir=(side, 0, 0))
    for x0, x1 in ((-.52, -.02), (.04, .54)):
        pts = [(x0 + (x1 - x0) * t, roof_y(-.585 + .11 * t) + .010 - .012 * abs(x0 + (x1 - x0) * t), -.585 + .11 * t + .08 * ((x0 + (x1 - x0) * t) / .63) ** 2) for t in (0, .33, .66, 1)]
        tube(f"wiper{x0}", pts, .0045, CHROME, sides=6)
    # Cowl grille in front of the glass.
    for k in range(26):
        x = -.50 + k * .04
        box(f"cowl{k}", (.012, .004, .050), (x, .9545 - .010 * (x / .6) ** 2, -.735), "rubber", edge=0)
    # Shelf under the rear window, and the back seat.
    box("shelf", (1.30, .02, .66), (0, .905, 1.33), "interior", edge=.004)
    box("benchback", (1.16, .42, .14), (0, .72, .93), "leather", rot=(.25, 0, 0), edge=.05, segments=4)
    box("bench", (1.16, .14, .34), (0, .50, .76), "leather", edge=.05, segments=4)


# ---------- nose and tail share the way they are made ----------

def recessed(name, end, low, spans, xs, depth):
    """A painted panel across the end of the car with one wide, deep opening. spans: shares of its height."""
    grid = []
    for i, (t, dz) in enumerate(spans):
        row = []
        for j, x in enumerate(xs):
            y = low + t * (end_height(end, x) - low)
            z = nose_z(x) if end < 0 else tail_z(x)
            deep = depth if i in (3, 4) and j <= 4 else dz
            row.append((x, y, z - end * deep))
        grid.append(row)
    panels, _ = cage(grid, lambda i, j: "bed" if 2 <= i <= 4 and j <= 4 else "face",
                     crease_rows={1: .5, 2: .92, 3: .92, 4: .92, 5: .92, 6: .5}, crease_cols={4: .92, 5: .92}, level=2)
    for key, zone in (("face", "primary"), ("bed", "trim")):
        c.flip_to(panels[key], (0, 0, end))
        panel(name + key, panels[key], zone, gap=.0006, thick=.02, edge=.002)


def wrapped_bar(name, path, y, section, zone, part):
    """A bar that runs across the car and round its corners. path: (x, z) from the middle; section: (outwards, up)."""
    rows = []
    for k, (x, z) in enumerate(path):
        (xa, za), (xb, zb) = path[max(0, k - 1)], path[min(len(path) - 1, k + 1)]
        dx, dz = xb - xa, zb - za
        n = math.hypot(dx, dz)
        end = -1 if path[0][1] < 0 else 1
        out = (0, end) if k == 0 else (abs(dz) / n, end * dx / n)
        rows.append([(x + out[0] * o, y + u, z + out[1] * o) for o, u in section])
    panels, _ = cage(rows, lambda i, j: "bar", crease_cols={0: 1, len(section) - 1: 1}, level=2)
    bm = panels["bar"]
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    c.flip_to(bm, (0, 0, -1 if path[0][1] < 0 else 1))
    panel(name, bm, zone, part, gap=0, thick=.006, edge=.002)


BUMPER = ((-.060, .052), (-.012, .054), (-.001, .036), (.003, .004), (-.004, -.030), (-.022, -.050), (-.060, -.052))


def build_front(part):
    recessed("nose", -1, .540, ((1, 0), (.95, -.006), (.885, -.004), (.87, 0), (.13, 0), (.115, -.004), (.04, -.006), (0, .01)), (0, .25, .50, .70, .782, .788, .853), .105)
    # Fine horizontal bars, a heavier one in the middle, lamps at both ends of the same opening.
    for k in range(9):
        heavy = k == 4
        strip(f"grille{k}", [(x, .600 + k * .0225, nose_z(x) + (.036 if heavy else .058)) for x in (-.545, -.27, 0, .27, .545)], (0, 1, 0), .012 if heavy else .005, CHROME if heavy else "metal", depth=.024, depth_dir=(0, 0, 1))
    for x in (-.36, -.18, 0, .18, .36):
        box(f"grillepost{x}", (.005, .205, .012), (x, .690, nose_z(x) + .082), "metal", edge=0)
    for y in (.5775, .8015):
        strip(f"grilleframe{y}", [(x, y if y < .7 else y - .010 * (abs(x) / .78) ** 4, nose_z(x) - .001) for x in (-.775, -.5, -.25, 0, .25, .5, .775)], (0, 1, 0), .007, CHROME, depth=.010, depth_dir=(0, 0, 1))
    for side in (-1, 1):
        at = (side * .672, .690, nose_z(.672) + .030)
        lathe(f"lampbowl{side}", [(.103, .055), (.104, -.004), (.099, -.012), (.090, -.008), (.087, .004), (.087, .020)], at, CHROME, axis="z", segments=48)
        lathe(f"lamplens{side}", [(.088, .008), (.082, -.004), (.060, -.014), (.030, -.019), (0, -.020)], at, "head", axis="z", segments=40)
        for k in range(5):
            x = (k - 2) * .032
            box(f"lampline{side}{k}", (.0025, 2 * math.sqrt(.080 ** 2 - x * x), .003), (at[0] + x, at[1], at[2] - .019 + 2.2 * x * x), CHROME, edge=0)
    wrapped_bar("bumper", ((0, -2.420), (.35, -2.416), (.62, -2.400), (.80, -2.366), (.885, -2.305), (.922, -2.205), (.938, -2.06)), .490, BUMPER, CHROME, part)
    for side in (-1, 1):
        box(f"guard{side}", (.050, .150, .050), (side * .36, .490, -2.412), "rubber", part, edge=.016, segments=3)
    # Painted valance with a slot, indicators in it, and a black chin.
    grid = [[(x, y, nose_z(x) + dz) for x in (0, .28, .50, *(q * (body_x(y, -2.36) - .004) for q in (.80, .94, 1)))] for y, dz in ((.450, .030), (.430, -.004), (.385, -.012), (.300, .004), (.262, .030), (.250, .070))]
    panels, _ = cage(grid, lambda i, j: None if i == 2 and j <= 1 else "valance", crease_rows={1: .5, 2: .85, 3: .85, 4: .5}, crease_cols={2: .85}, level=2)
    c.flip_to(panels["valance"], (0, 0, -1))
    panel("valance", panels["valance"], "primary", part, gap=0, thick=.03)
    box("radiator", (1.06, .13, .02), (0, .345, -2.24), "rubber", part, edge=0)
    for k in range(5):
        box(f"slotbar{k}", (.98, .004, .012), (0, .308 + k * .018, -2.325), "metal", part, edge=0)
    for side in (-1, 1):
        box(f"park{side}", (.140, .046, .016), (side * .635, .345, nose_z(.635) - .006), "amber", part, rot=(0, side * -.12, 0), edge=.012, segments=3)
    wrapped_bar("chin", ((0, -2.335), (.40, -2.325), (.70, -2.290), (.84, -2.215), (.885, -2.06)), .222, ((-.05, .036), (.004, .034), (.022, -.014), (.018, -.020), (-.05, -.010)), "trim", part)


def build_tail(part):
    recessed("tail", 1, .640, ((1, .02), (.96, -.004), (.86, -.002), (.845, 0), (.13, 0), (.115, -.002), (.04, -.004), (0, .02)), (0, .25, .50, .70, .800, .806, .893), .045)
    for side in (-1, 1):
        # One upright lamp in each corner, leaning outwards, in a bright frame.
        turn = side * .13
        x, y = side * .655, .782
        z = tail_z(.655) - .022

        def leaning(w, h, lean):
            return [(side * (dx + lean * dy / h), dy) for dx, dy in ((-w, -h), (w, -h), (w, h), (-w, h))]
        prism(f"lampframe{side}", leaning(.106, .082, .030), .022, (x, y, z), CHROME, rot=(0, turn, 0), edge=.005)
        prism(f"lamp{side}", leaning(.097, .073, .027), .026, (x, y, z + .004), "tail", rot=(0, turn, 0), edge=.004)
        # An amber field at the foot, and two fine bars that divide the red above it.
        prism(f"lampamber{side}", [(side * (dx + .027 * dy / .073), dy) for dx, dy in ((-.092, -.069), (.092, -.069), (.092, -.036), (-.092, -.036))], .029, (x, y, z + .004), "amber", rot=(0, turn, 0), edge=.003)
        for dy in (-.031, .020):
            prism(f"lampline{side}{dy}", [(side * (dx + .027 * yy / .073), yy) for dx, yy in ((-.096, dy - .0025), (.096, dy - .0025), (.096, dy + .0025), (-.096, dy + .0025))], .032, (x, y, z + .004), CHROME, rot=(0, turn, 0), edge=0)
        box(f"reverse{side}", (.110, .040, .014), (side * .66, .500, tail_z(.66) + .012), "reverse", part, rot=(0, side * .10, 0), edge=.008)
    # Between them a dark panel with fine ribs.
    for k in range(5):
        strip(f"midrib{k}", [(x, .726 + k * .028, tail_z(x) - .034) for x in (-.52, -.26, 0, .26, .52)], (0, 1, 0), .004, CHROME if k == 2 else "metal", depth=.008, depth_dir=(0, 0, 1))
    wrapped_bar("rearbumper", ((0, 2.420), (.40, 2.416), (.68, 2.396), (.84, 2.360), (.918, 2.295), (.950, 2.18), (.960, 2.00)), .590, BUMPER, CHROME, part)
    for side in (-1, 1):
        box(f"rearguard{side}", (.050, .150, .050), (side * .40, .590, 2.410), "rubber", part, edge=.016, segments=3)
    grid = [[(x, y, tail_z(x) + dz) for x in (0, .25, .50, *(q * (body_x(y, 2.34) - .004) for q in (.80, .94, 1)))] for y, dz in ((.560, -.03), (.540, .002), (.470, .008), (.400, -.006), (.375, -.03), (.365, -.08))]
    panels, _ = cage(grid, lambda i, j: "valance", crease_rows={1: .5, 4: .6}, level=2)
    c.flip_to(panels["valance"], (0, 0, 1))
    panel("rearvalance", panels["valance"], "primary", part, gap=0, thick=.03)
    box("numberboard", (.320, .160, .006), (0, .455, tail_z(0) + .016), "plate", part, edge=.002)
    for side in (-1, 1):
        road.tailpipe(f"pipe{side}", side * .50, .318, 2.395, .038, part, zone=CHROME)
        tube(f"pipein{side}", [(side * .50, .318, 2.20), (side * .50, .30, 1.90), (side * .56, .27, 1.75)], .030, "rust", part, sides=10)
    box("tank", (.78, .16, .52), (0, .36, 1.98), "metal", edge=.03)


def build_deck_lip(part):
    """A low lip that grows out of the deck."""
    rows = []
    for x in (0, .30, .56, .73, .80):
        y = min(end_height(1, x), .948) - .004
        h = .060 if x < .7 else .052 if x < .8 else .016
        z = tail_z(x)
        rows.append([(x, y - .002, z - .300), (x, y + h * .28, z - .170), (x, y + h * .80, z - .050), (x, y + h, z + .006), (x, y + h * .92, z + .012), (x, y - .012, z - .012)])
    panels, _ = cage(rows, lambda i, j: "lip", crease_rows={4: 1}, crease_cols={3: .8, 4: .8, 0: 1, 5: 1}, level=2)
    c.flip_to(panels["lip"], (0, 1, 0))
    panel("decklip", panels["lip"], "primary", part, gap=0, thick=.012, edge=.003)


# ---------- hood, sides, underbody ----------

def build_details(solid):
    hood = solid["hood"]

    def on_hood(x, z):
        hit = c.surface_hit(hood, x, z)
        return hit[0].z if hit else at_z(COLS[0][1], z)

    def on_side(side, n, y, z):
        """Where the panel really is: subdivision rounds it away from the table."""
        name = ("fender", "door", "quarter")[n] + ("_L" if side < 0 else "_R")
        hit = c.surface_hit(solid[name], 0, z, down=(-side, 0, 0), start=(side * 1.4, y, 0))
        return abs(hit[0].x) if hit else body_x(y, z)
    # Scoop with an open mouth.
    rows = []
    for z, w, h in ((-1.500, .235, .058), (-1.455, .250, .068), (-1.20, .250, .062), (-.96, .235, .034), (-.82, .215, .002)):
        y = on_hood(0, z)
        edge_y = on_hood(w, z)
        rows.append([(0, y + h, z), (w * .55, y + h * .985, z), (w * .86, y + h * .90, z), (w * .97, edge_y + h * .45, z), (w * 1.06, edge_y - .004, z)])
    panels, _ = cage(rows, lambda i, j: "scoop", crease_cols={2: .45, 3: .2}, crease_rows={0: 1}, level=2)
    c.flip_to(panels["scoop"], (0, 1, 0))
    panel("scoop", panels["scoop"], "primary", "hood_stock", gap=0, thick=.012)
    box("scoopmouth", (.42, .050, .006), (0, on_hood(0, -1.47) + .024, -1.470), "rubber", "hood_stock", edge=0)
    box("scoopbar", (.43, .005, .012), (0, on_hood(0, -1.49) + .028, -1.490), CHROME, "hood_stock", edge=0)
    for side in (-1, 1):
        for z in (-2.16,):
            y = on_hood(side * .44, z)
            lathe(f"pin{side}", [(.020, -.004), (.020, .003), (.009, .005), (.006, .016), (0, .017)], (side * .44, y, z), CHROME, "hood_stock", segments=18)
        # Mirror: a round chrome shell on a short foot.
        at = (side * .930, 1.000, -.420)
        lathe(f"mirror{side}", [(0, -.075), (.030, -.068), (.050, -.040), (.060, -.004), (.060, .012), (.055, .014), (.053, .008)], at, CHROME, axis="z", segments=32)
        lathe(f"mirrorface{side}", [(.054, .009), (0, .010)], at, "mirror", axis="z", segments=28)
        tube(f"mirrorfoot{side}", [(side * .820, .905, -.400), (side * .850, .940, -.405), (side * .895, .972, -.425)], .013, CHROME, sides=10)
        # Handle: a bright bar over a shallow dish.
        box(f"handledish{side}", (.004, .030, .150), (side * .923, .812, .30), "rubber", rot=(0, 0, side * .25), edge=.001, segments=1)
        box(f"handle{side}", (.018, .014, .160), (side * .935, .816, .30), CHROME, edge=.006, segments=3)
        # Shoulder line from the front wing to the tail lamp: a pressed ridge with a fine stripe under it, cut at the door.
        for n, (z0, z1) in enumerate(((-2.18, -.703), (-.697, .457), (.463, 2.20))):
            line = [z0 + (z1 - z0) * k / 14 for k in range(15)]
            for dy, wide, deep, zone in ((.004, .013, .0065, "primary"), (-.012, .006, .0035, "accent")):
                strip(f"shoulder{side}{n}{zone}", [(side * (on_side(side, n, at_z(COLS[5][1], z) + dy, z) - .002), at_z(COLS[5][1], z) + dy, z) for z in line], (0, 1, 0), wide, zone, depth=deep, depth_dir=(side, 0, 0))
        # Three slots behind the front wheel.
        for k in range(3):
            box(f"slot{side}{k}", (.012, .080, .016), (side * .9395, .640, -.940 + k * .040), "rubber", rot=(.35, 0, 0), edge=.004)
            box(f"slotedge{side}{k}", (.014, .082, .004), (side * .9405, .640, -.929 + k * .040), CHROME, rot=(.35, 0, 0), edge=0)
        box(f"markF{side}", (.010, .034, .100), (side * .921, .655, -2.10), "amber", rot=(0, side * -.16, 0), edge=.004)
        box(f"markR{side}", (.010, .034, .100), (side * .947, .715, 2.05), "tail", rot=(0, side * .16, 0), edge=.004)
        strip(f"rocker{side}", [(side * x, y, z) for x, y, z in ((.902, .200, -1.04), (.891, .194, -.6), (.887, .193, 0), (.891, .195, .5), (.901, .207, .93))], (0, 1, 0), .030, CHROME, part="sideSkirts_stock", depth=.010, depth_dir=(side, 0, 0))
        rows = [[(side * x, y, z) for x, y in ((.885, .190), (.880, .160), (.840, .140), (.60, .140))] for z in (-1.04, -.4, .3, .94)]
        panels, _ = cage(rows, lambda i, j: "sill", crease_cols={1: .6, 2: .6}, level=1, mirror=False)
        c.flip_to(panels["sill"], (side, -.6, 0))
        panel(f"sill{side}", panels["sill"], "trim", "sideSkirts_stock", gap=0, thick=.01)
        for a in (FRONT, REAR):
            box(f"inner{side}{a['z']}", (.03, .52, .78), (side * .495, .46, a["z"]), "rubber", edge=0)
        tube(f"exhaust{side}", [(side * .24, .20, -.7), (side * .30, .18, .2), (side * .40, .19, .8), (side * .50, .24, 1.02)], .030, "rust", sides=10)
        lathe(f"muffler{side}", [(0, -.20), (.070, -.19), (.080, -.16), (.080, .16), (.070, .19), (0, .20)], (side * .34, .185, .45), "metal", axis="z", segments=22)
        for k in range(3):
            strip(f"leaf{side}{k}", [(side * .47, .215 + k * .010 + .10 * t * t, 1.35 + t * (.52 - k * .10)) for t in (-1, -.5, 0, .5, 1)], (1, 0, 0), .055, "metal", depth=.008, depth_dir=(0, 1, 0))
    box("floor", (1.56, .03, 1.95), (0, .165, 0), "trim", edge=.008)
    box("floorF", (.98, .30, 1.30), (0, .42, -1.42), "rubber", edge=.02)
    box("floorR", (.98, .20, .70), (0, .52, 1.40), "rubber", edge=.02)
    box("crossmember", (1.00, .07, .12), (0, .215, -1.45), "metal", edge=.012)
    box("sump", (.34, .10, .50), (0, .205, -1.12), "metal", edge=.03)
    tube("propshaft", [(0, .205, -.8), (0, .24, 1.25)], .038, "metal", sides=12, smooth_curve=False)
    lathe("rearaxle", [(0, -.12), (.085, -.11), (.125, -.01), (.110, .07), (.050, .13), (0, .135)], (0, .335, 1.35), "metal", axis="z", segments=24)
    tube("axletube", [(-.66, .355, 1.35), (.66, .355, 1.35)], .038, "metal", sides=12, smooth_curve=False)
    tube("aerial", [(.700, .905, -1.02), (.702, 1.25, -.97), (.705, 1.62, -.89)], .0022, CHROME, sides=6)
    lathe("aerialfoot", [(.014, -.01), (.013, .006), (.006, .018), (0, .02)], (.700, .912, -1.02), CHROME, segments=14)


def build():
    c.reset()
    solid = build_body()
    build_cabin()
    road.cockpit(driver_x=-.36, dash_z=-.20, dash_y=.915, seat_z=.40, floor_y=FLOOR_Y, half_width=.69, back_z=1.03)
    road.steering_wheel((-.36, .890, -.035), -.34)
    # The game moves this one forward to the windscreen: src/vehicles/insideMirror.ts.
    road.mirror_inside(1.205, .005)
    build_front("frontBumper_stock")
    build_tail("rearBumper_stock")
    build_deck_lip("spoiler_stock")
    build_details(solid)
    road.wheel_set((FRONT["r"], FRONT["w"], .212, .158), (REAR["r"], REAR["w"], .212, .150), stock="classic")
    c.link_all()
    c.report()


def export():
    out = os.path.abspath(os.path.join(HERE, "../../src/vehicles/assets"))
    c.paint_decals(os.path.join(HERE, "../../src/vehicles/muscleDecals.json"))
    c.export_car("muscle", out)


if __name__ == "__main__":
    c.main(build, export, "muscle", wheels={"F": FRONT, "R": REAR})
