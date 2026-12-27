"""The rally hatch: a compact three-door with four driven wheels, rounded blisters over them and a short, upright tail.
blender --background --factory-startup --python tools/blender/hatch.py -- [--views chase,front34] [--export]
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
from shell import Shell, follow  # noqa: E402

TAU = math.tau
# Keep in step with PLAYER_SPECS.hatch in src/core/vehicleSpecs.ts.
FRONT = dict(z=-1.22, x=.80, r=.32, w=.225)
REAR = dict(z=1.24, x=.80, r=.32, w=.225)
ARCHES = ((.332, FRONT["z"], .362), (.332, REAR["z"], .362))
FLOOR_Y = .25
CHROME = "mirror"


# ---------- body ----------

SHELL = Shell(
    [-1.98, -1.88, -1.62, -1.22, -.92, -.68, -.16, .42, .86, 1.06, 1.24, 1.50, 1.78, 1.92],
    [
        ([0] * 14,
         [.770, .802, .848, .888, .914, .930, .938, .946, .956, .966, .976, .987, .990, .982]),
        ([.25, .27, .29, .30, .30, .30, .30, .30, .30, .30, .30, .30, .29, .29],
         [.768, .799, .844, .883, .908, .923, .931, .939, .950, .961, .971, .983, .986, .978]),
        ([.54, .58, .62, .645, .655, .660, .660, .660, .660, .660, .655, .645, .630, .620],
         [.759, .789, .833, .870, .893, .905, .911, .919, .932, .944, .955, .968, .972, .965]),
        ([.655, .705, .742, .765, .768, .764, .762, .764, .775, .784, .785, .774, .752, .735],
         [.746, .780, .828, .866, .881, .885, .889, .900, .917, .931, .943, .954, .955, .949]),
        ([.730, .788, .834, .855, .848, .838, .834, .838, .853, .864, .867, .854, .824, .798],
         [.700, .737, .788, .827, .838, .837, .841, .853, .872, .886, .896, .904, .903, .896]),
        ([.766, .824, .870, .889, .879, .867, .863, .868, .885, .898, .902, .888, .855, .827],
         [.628, .654, .692, .723, .735, .741, .749, .763, .787, .803, .813, .821, .820, .815]),
        ([.782, .838, .876, .889, .868, .850, .845, .851, .878, .893, .898, .886, .857, .832],
         [.470, .470, .474, .480, .474, .467, .467, .472, .485, .495, .501, .510, .532, .552]),
        ([.772, .828, .862, .874, .856, .840, .835, .840, .864, .878, .884, .872, .841, .815],
         [.340, .330, .322, .318, .308, .302, .300, .302, .308, .316, .324, .338, .366, .386]),
        ([.740, .795, .832, .845, .829, .816, .811, .815, .838, .850, .854, .838, .801, .774],
         [.235, .222, .208, .200, .195, .192, .192, .192, .196, .202, .210, .232, .270, .290]),
    ],
    {0: .20, 1: .13, 2: .04, 12: -.04, 13: -.09})


def deck_y(x, z):
    """Height of the upper surface of the body beside the cabin."""
    line = [(SHELL.at(xs, z), SHELL.at(ys, z)) for xs, ys in SHELL.cols[:5]]
    for (x0, y0), (x1, y1) in zip(line, line[1:]):
        if x <= x1:
            return y0 + (y1 - y0) * (x - x0) / (x1 - x0)
    return line[-1][1]


def body_ids(i, j):
    if 5 <= i <= 11 and j <= 1:
        return None  # cabin
    if j <= 1:
        return "hood" if i <= 4 else "deck"
    if i <= 1 and j >= 4:
        return "cornerF"
    if i >= 12 and j >= 5:
        return "cornerR"
    if i <= 4:
        return "fender"
    return "door" if i <= 6 else "quarter"


def build_body():
    panels, whole = cage(
        SHELL.rows(), body_ids,
        crease_cols={2: .45, 3: .35, 4: .15, 5: .80, 6: .1, 7: .6, 8: 1}, crease_rows={12: .3}, level=3)
    panels["hood"].normal_update()
    inside_out = sum(f.normal.z for f in panels["hood"].faces) < 0
    if inside_out:
        bmesh.ops.reverse_faces(whole, faces=whole.faces)
    bmesh.ops.delete(whole, geom=[f for f in whole.faces if abs(f.calc_center_median().x) < .69 and -.70 < -f.calc_center_median().y < 1.82], context="FACES")
    # Thinned out, the inner skin would show beside the hood in the tight curve of the front corners.
    bmesh.ops.delete(whole, geom=[f for f in whole.faces if -f.calc_center_median().y < -1.60 and f.calc_center_median().z > .66], context="FACES")
    road.cut_arches(whole, ARCHES, flare=.034)
    whole.normal_update()
    for v in whole.verts:
        v.co -= v.normal * .015
    skin = c.new_object("skin", whole, "trim")
    dec = skin.modifiers.new("dec", "DECIMATE")
    dec.ratio = .16
    c.apply_modifiers(skin)

    solid = {}
    for name, bm in panels.items():
        if inside_out:
            bmesh.ops.reverse_faces(bm, faces=bm.faces)
        if name in ("hood", "deck"):
            solid[name] = panel(name, bm, "primary", part="hood_stock" if name == "hood" else "body", gap=.0025)
            continue
        road.cut_arches(bm, ARCHES, flare=.034)
        left, right = c.split_sides(bm)
        solid[name + "_L"] = panel(name + "_L", left, "primary", thick=.022, dents=.0008, seed=1)
        solid[name + "_R"] = panel(name + "_R", right, "primary", thick=.022, dents=.0008, seed=2)
    for side in (-1, 1):
        for y, z, r in ARCHES:
            road.arch_liner(f"liner{side}{z}", side, y, z, r + .002, .50, .86)
            # Thin rubber edge that keeps stones off the paint.
            points = []
            for k in range(45):
                a = 1.20 + (TAU - 2.40) * k / 44
                py, pz = y - r * math.cos(a), z + r * math.sin(a)
                points.append((py, pz, SHELL.side_x(py, pz) + .030, -math.cos(a), math.sin(a)))
            follow(f"archedge{side}{z}", points, ((-.004, -.05), (-.005, .003), (.002, .007), (.011, .004), (.013, -.010)), side, "rubber")
    return solid


# ---------- cabin ----------

ROOF = [(-.74, .935), (-.68, .958), (-.13, 1.348), (-.04, 1.380), (.42, 1.413), (1.06, 1.414), (1.36, 1.399), (1.50, 1.380), (1.79, 1.015), (1.87, .990)]


def roof_y(z):
    for (z0, y0), (z1, y1) in zip(ROOF, ROOF[1:]):
        if z <= z1:
            return y0 + (y1 - y0) * max(0, (z - z0) / (z1 - z0))
    return ROOF[-1][1]


def build_cabin():
    x2 = [.662, .656, .564, .559, .557, .557, .553, .549, .618, .630]
    x3 = [.736, .734, .728, .726, .726, .730, .732, .730, .716, .704]
    drop = [.012, .016, .032, .036, .040, .042, .040, .036, .018, .008]
    rows = []
    for i, (z, y) in enumerate(ROOF):
        wrap = .10 if i < 2 else .05 if i < 4 else -.03 if i > 6 else 0
        x1 = x2[i] - .050
        base = deck_y(x3[i], z + wrap) - .010
        rows.append([(0, y, z), (x1 * .55, y - drop[i] * .12, z + wrap * .22), (x1, y - drop[i] * .5, z + wrap * .8), (x2[i], y - drop[i], z + wrap), (x3[i], base + .012, z + wrap), (x3[i] + .014, base - .022, z + wrap)])

    def ids(i, j):
        if i == 1 and j <= 1:
            return "windscreen"
        if i == 7 and j <= 1:
            return "rearglass"
        if j == 3 and i in (1, 2, 3):
            return "doorglass"
        if j == 3 and i == 4:
            return "sideglass"
        if 2 <= i <= 6 and j <= 1:
            return "roof"
        return "frame"

    panels, _ = cage(rows, ids, crease_cols={2: .5, 3: .75, 4: .8}, crease_rows={1: .9, 2: .6, 3: .3, 4: .5, 5: .55, 6: .3, 7: .85, 8: .9}, level=3)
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

    for side in (-1, 1):
        # Black pillar behind the door, seals along the glass, a rain gutter.
        strip(f"pillar{side}", [(side * .729, deck_y(.727, .42) + .006, .42), (side * .560, 1.370, .42)], (0, 0, 1), .070, "trim", depth=.006, depth_dir=(side, .35, 0))
        strip(f"seal{side}", [(side * (x + .008), deck_y(x, z) + .005, z) for x, z in ((.735, -.52), (.728, -.10), (.727, .42), (.730, .74), (.731, 1.02))], (0, 1, 0), .012, "trim", depth=.007, depth_dir=(side, 0, 0))
        strip(f"gutter{side}", [(side * (x2[i] + .004), ROOF[i][1] - drop[i] + .002, ROOF[i][0] + (.05 if i < 4 else 0)) for i in (2, 3, 4, 5, 6)], (1, 0, 0), .010, "trim", depth=.006, depth_dir=(0, 1, 0))
        # Roll cage.
        tube(f"cagehoop{side}", [(side * .50, FLOOR_Y, .80), (side * .53, .95, .78), (side * .47, 1.330, .74), (0, 1.366, .74)], .019, "metal", sides=10)
        tube(f"cagefront{side}", [(side * .47, 1.330, .74), (side * .49, 1.330, .10), (side * .56, 1.00, -.46), (side * .58, .60, -.60)], .017, "metal", sides=10)
        tube(f"cagerear{side}", [(side * .47, 1.315, .74), (side * .50, .86, 1.52)], .017, "metal", sides=10, smooth_curve=False)
        tube(f"cagedoor{side}", [(side * .58, .42, -.48), (side * .55, .72, .76)], .015, "metal", sides=8, smooth_curve=False)
    tube("cagecross", [(-.48, .45, .80), (.46, 1.305, .75)], .017, "metal", sides=10, smooth_curve=False)
    for x0, x1 in ((-.50, -.02), (.02, .50)):
        pts = [(x0 + (x1 - x0) * t, roof_y(-.665 + .10 * t) + .011 - .010 * abs(x0 + (x1 - x0) * t), -.665 + .10 * t + .08 * ((x0 + (x1 - x0) * t) / .62) ** 2) for t in (0, .33, .66, 1)]
        tube(f"wiper{x0}", pts, .005, "rubber", sides=6)
    # One wiper rests along the foot of the plain rear pane.
    tube("rearwiper", [(x, roof_y(1.755) + .013 - .010 * (x / .5) ** 2, 1.757 - .02 * (x / .5) ** 2) for x in (.02, .20, .38)], .005, "rubber", sides=6)
    lathe("rearwiperhub", [(0, .016), (.012, .015), (.016, .004), (.016, -.008)], (0, roof_y(1.80) + .004, 1.800), "trim", segments=18)
    strip("scuttle", [(x, .941 - .018 * (x / .6) ** 2, -.735 + .075 * (x / .62) ** 2) for x in (-.60, -.40, -.2, 0, .2, .40, .60)], (0, .2, 1), .050, "rubber", depth=.008, depth_dir=(0, 1, 0))
    # A short blade aerial at the back of the roof, off the centre line.
    box("aerial", (.012, .055, .085), (-.30, roof_y(1.22) + .010, 1.22), "trim", rot=(.25, 0, 0), edge=.005, segments=3, taper=(.6, .45))


def capsule(name, w, h, depth, at, zone, part="body", rot=(0, 0, 0), radius=None, edge=.003):
    """A plate with rounded corners, half circles at the ends unless `radius` says less."""
    r = min(w, h) / 2 if radius is None else radius
    outline = []
    for cx, cy, a0 in ((w / 2 - r, h / 2 - r, 0), (-w / 2 + r, h / 2 - r, .25), (-w / 2 + r, -h / 2 + r, .5), (w / 2 - r, -h / 2 + r, .75)):
        for k in range(8):
            a = (a0 + k / 28) * TAU
            p = (cx + r * math.cos(a), cy + r * math.sin(a))
            if not outline or math.dist(p, outline[-1]) > 1e-4:
                outline.append(p)
    return prism(name, outline, depth, at, zone, part, rot=rot, edge=edge)


# ---------- ends: one bowed face each, with openings for lamps and air ----------

def face(end, rows, shares, wide, keep):
    """Grid across the end of the car. rows: (height at the centre, outwards). Above `keep` it follows the upper edge of the body."""
    top = SHELL.end_height(end, 0)
    z_end = SHELL.zs[0 if end < 0 else -1]
    grid = []
    for y, out in rows:
        row = []
        for share in shares:
            reach = wide if y > keep else SHELL.side_x(y, z_end) - .001
            x = share * reach
            here = y if y <= keep else keep + (y - keep) * (SHELL.end_height(end, x) - keep) / (top - keep)
            row.append((x, here, SHELL.end_z(end, x) + end * out * (1 - share ** 5)))
        grid.append(row)
    return grid


def build_front(part):
    rows = ((.770, 0), (.752, .010), (.702, .020), (.612, .032), (.588, .046), (.500, .058), (.465, .057), (.318, .052), (.278, .044), (.225, .008))
    grid = face(-1, rows, (0, .30, .52, .72, .90, 1), .766, .588)

    def ids(i, j):
        if i in (1, 2) and 2 <= j <= 3:
            return None  # lamps
        if i == 2 and j <= 1:
            return None  # slim slot in a closed nose
        if i == 6 and j <= 1:
            return None  # intake
        if i == 6 and j == 3:
            return None  # air for the brakes
        if i >= 8:
            return "lip"
        return "shell"
    panels, _ = cage(grid, ids, crease_rows={1: .6, 2: .8, 3: .8, 4: .3, 6: .85, 7: .85, 8: .8}, crease_cols={2: .8, 3: .4, 4: .7}, level=2)
    for key, zone in (("shell", "primary"), ("lip", "trim")):
        c.flip_to(panels[key], (0, 0, -1))
        panel("nose" + key, panels[key], zone, part, gap=.0006, thick=.018, edge=.002)
    nose = lambda x: SHELL.end_z(-1, x)  # noqa: E731
    box("slotbed", (.84, .10, .02), (0, .657, nose(0) + .060), "rubber", part, edge=0)
    strip("slotbar", [(x, .657, nose(x) - .012) for x in (-.38, -.2, 0, .2, .38)], (0, 1, 0), .010, "trim", part, depth=.040, depth_dir=(0, 0, 1))
    box("cooler", (.84, .17, .03), (0, .392, nose(0) + .020), "metal", part, edge=0)
    for k in range(29):
        box(f"fin{k}", (.004, .15, .012), (-.406 + k * .029, .392, nose(0) + .002), "steel", part, edge=0)
    for k in range(2):
        strip(f"intakebar{k}", [(x, .366 + k * .050, nose(x) - .036) for x in (-.39, -.2, 0, .2, .39)], (0, 1, 0), .007, "trim", part, depth=.022, depth_dir=(0, 0, 1))
    for side in (-1, 1):
        turn = side * -.22
        # A round projector and a square running light side by side, behind the opening.
        box(f"lampbed{side}", (.34, .175, .02), (side * .548, .682, nose(.548) + .050), "rubber", rot=(0, turn, 0), edge=0)
        at = (side * .478, .682, nose(.478) + .010)
        lathe(f"bowl{side}", [(.062, .040), (.061, -.002), (.055, -.008), (.050, .002), (.050, .012)], at, CHROME, axis="z", segments=40)
        lathe(f"lens{side}", [(.051, .004), (.043, -.008), (.023, -.015), (0, -.017)], at, "head", axis="z", segments=36)
        capsule(f"squareframe{side}", .118, .106, .016, (side * .616, .682, nose(.616) + .014), CHROME, rot=(0, turn, 0), radius=.026)
        capsule(f"square{side}", .094, .082, .020, (side * .616, .682, nose(.616) + .006), "head", rot=(0, turn, 0), radius=.020)
        capsule(f"blinker{side}", .084, .024, .012, (side * .640, .545, nose(.640) - .044), "amber", part, rot=(0, side * -.40, 0), edge=.002)
        box(f"ductbed{side}", (.16, .16, .02), (side * .620, .392, nose(.620) + .016), "rubber", part, rot=(0, turn, 0), edge=0)
        box(f"ductfin{side}", (.13, .008, .05), (side * .620, .392, nose(.620) - .018), "trim", part, rot=(0, turn, 0), edge=.002, segments=1)
        # Folding hooks, bare steel.
        box(f"hook{side}", (.014, .030, .070), (side * .30, .255, nose(.30) - .040), "steel", part, edge=.006, segments=3)
    rows = [[(x, y, z) for x in (0, .25, .50, .62)] for y, z in ((.246, -1.900), (.206, -1.78), (.192, -1.40), (.196, -1.02))]
    panels, _ = cage(rows, lambda i, j: "skid", crease_rows={1: .5}, level=2)
    c.flip_to(panels["skid"], (0, -1, 0))
    panel("skid", panels["skid"], "steel", part, gap=0, thick=.010)
    # Four lamps in one rounded housing on the edge of the hood.
    capsule("podshell", 1.000, .170, .055, (0, .862, -1.945), "trim", part, edge=.010)
    capsule("podback", .960, .120, .050, (0, .858, -1.900), "trim", part, edge=.020)
    box("podfoot", (.52, .05, .07), (0, .795, -1.900), "trim", part, edge=.010)
    for k, x in enumerate((-.372, -.124, .124, .372)):
        at = (x, .862, -1.976)
        lathe(f"podring{k}", [(.082, .020), (.082, -.006), (.076, -.012), (.071, -.004), (.071, .010)], at, CHROME, part, axis="z", segments=40)
        lathe(f"podlens{k}", [(.072, .002), (.050, -.008), (0, -.013)], at, "head", part, axis="z", segments=36)


def build_tail(part):
    rows = ((.982, 0), (.968, .010), (.884, .016), (.694, .022), (.668, .045), (.592, .092), (.458, .100), (.418, .086), (.305, .058), (.280, .008))
    grid = face(1, rows, (0, .30, .50, .73, .93, 1), .831, .680)

    def ids(i, j):
        if i == 2 and 2 <= j <= 3:
            return None  # lamps
        if i >= 7:
            return "lower"
        return "lid" if i <= 2 else "shell"
    panels, _ = cage(grid, ids, crease_rows={1: .7, 2: .8, 3: .8, 4: .5, 6: .5, 7: .85}, crease_cols={2: .8, 4: .8}, level=2)
    for key, zone, where in (("lid", "primary", "body"), ("shell", "primary", part), ("lower", "trim", part)):
        c.flip_to(panels[key], (0, 0, 1))
        panel("tail" + key, panels[key], zone, where, gap=.0012, thick=.018, edge=.002)
    tail = lambda x: SHELL.end_z(1, x)  # noqa: E731
    for side in (-1, 1):
        turn = side * .13
        box(f"lampbed{side}", (.385, .200, .02), (side * .590, .789, tail(.590) - .018), "rubber", rot=(0, turn, 0), edge=0)
        # Two capsules, one above the other: red on top with a dark core, amber and white below.
        capsule(f"red{side}", .300, .080, .026, (side * .592, .834, tail(.592) + .003), "tail", rot=(0, turn, 0))
        capsule(f"redcore{side}", .204, .026, .010, (side * .592, .834, tail(.592) + .014), "rubber", rot=(0, turn, 0), edge=.002)
        capsule(f"amber{side}", .142, .060, .024, (side * .670, .748, tail(.670) + .002), "amber", rot=(0, turn, 0))
        capsule(f"white{side}", .142, .060, .024, (side * .514, .748, tail(.514) + .002), "reverse", rot=(0, turn, 0))
        capsule(f"reflector{side}", .110, .024, .010, (side * .610, .500, tail(.61) + .080), "tail", part, rot=(0, turn, 0), edge=.002)
        box(f"valancefin{side}", (.008, .100, .18), (side * .16, .300, 1.92), "trim", part, edge=.002, segments=1, taper=(1, .75))
    # The number plate sits in the bumper; the lid stays plain but for its grip.
    box("plateframe", (.390, .122, .010), (0, .528, tail(0) + .092), "trim", part, edge=.006)
    box("plate", (.360, .096, .006), (0, .528, tail(0) + .100), "plate", part, edge=.002)
    box("grip", (.150, .024, .020), (0, .902, tail(0) + .020), "trim", edge=.010, segments=4)
    road.tailpipe("pipe", .36, .335, 2.035, .045, part)
    tube("pipein", [(.36, .335, 1.86), (.35, .31, 1.68), (.32, .26, 1.50)], .030, "rust", part, sides=10)
    box("hook", (.014, .034, .060), (-.36, .300, 1.980), "steel", part, edge=.006, segments=3)


def build_wing(part):
    """A low lip that carries the roof line on over the rear window."""
    span = .548
    section = ((-.004, 0), (.004, .010), (.016, .070), (.032, .140), (.048, .190), (.044, .196), (.030, .190), (.010, .120), (-.012, .040), (-.004, 0))
    rows = []
    for k in range(8):
        t = k / 7
        end = max(0, (t - .72) / .28) ** 2
        y0 = roof_y(1.452) - .036 * t ** 2.5
        rows.append([(span * t, y0 + dy * (1 - .75 * end), 1.452 + dz * (1 - .55 * end)) for dy, dz in section])
    panels, _ = cage(rows, lambda i, j: "lip", crease_cols={0: 1, 4: .9, 5: .9, 9: 1}, level=2)
    bm = panels["lip"]
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    bmesh.ops.holes_fill(bm, edges=[e for e in bm.edges if e.is_boundary], sides=0)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    c.new_object("lip", bm, "primary", part)
    strip("lipedge", [(x, roof_y(1.452) + .046 - .036 * (abs(x) / span) ** 2.5, 1.648) for x in (-.40, -.2, 0, .2, .40)], (0, 1, 0), .008, "trim", part, depth=.006)


# ---------- sides, flaps, underbody ----------

def build_flaps():
    """Mud flaps hang from the origin, so the game can swing them. Fitted behind each wheel."""
    for end, w, drop in (("F", .20, .20), ("R", .24, .26)):
        rows = [[(x, -drop * t, .012 * t * t) for x in (-w / 2, -w / 6, w / 6, w / 2)] for t in (0, .35, .7, 1)]
        panels, _ = cage(rows, lambda i, j: "flap", level=1, mirror=False)
        c.flip_to(panels["flap"], (0, 0, 1))
        panel("flap" + end, panels["flap"], "secondary", f"flap_{end}", gap=0, thick=.005, edge=.001)
        box("flapclamp" + end, (w * 1.04, .018, .012), (0, -.004, .004), "metal", f"flap_{end}", edge=.002, segments=1)


def build_details(solid):
    hood = solid["hood"]

    def on_hood(x, z):
        hit = c.surface_hit(hood, x, z)
        return hit[0].z if hit else SHELL.at(SHELL.cols[0][1], z)
    # One wide outlet for the hot air of the radiator, with blades across it.
    rows = [[(x, on_hood(x, z) + .0015, z + .010 * (x / .25) ** 2) for x in (0, .08, .16, .225, .250)] for z in (-1.530, -1.46, -1.38, -1.30, -1.262)]
    panels, _ = cage(rows, lambda i, j: "bed", level=1)
    c.flip_to(panels["bed"], (0, 1, 0))
    c.new_object("outletbed", panels["bed"], "rubber", "hood_stock")
    for k in range(5):
        z = -1.500 + k * .052
        rows = [[(x, on_hood(x, z + dz) + up, z + dz + .010 * (x / .25) ** 2) for x in (0, .08, .16, .225, .240)] for dz, up in ((-.016, .013), (.004, .010), (.020, .003))]
        panels, _ = cage(rows, lambda i, j: "blade", level=1)
        c.flip_to(panels["blade"], (0, 1, 0))
        panel(f"outlet{k}", panels["blade"], "trim", "hood_stock", gap=0, thick=.004, edge=.001)
    for side in (-1, 1):
        for z in (-1.84, -.80):
            lathe(f"pin{side}{z}", [(.017, -.004), (.017, .004), (.008, .006), (.006, .015), (0, .016)], (side * .47, on_hood(side * .47, z), z), "steel", "hood_stock", segments=14)
        # Mirror: a rounded cap on a short arm.
        at = (side * .868, .985, -.475)
        rows = [[(at[0] + side * dx * s, at[1] + dy * s, at[2] + dz) for dx, dy in ((-.082, 0), (-.070, .044), (0, .056), (.072, .044), (.084, 0), (.070, -.040), (0, -.048), (-.070, -.040), (-.082, 0))] for dz, s in ((-.080, .30), (-.066, .72), (-.020, 1), (.032, 1.02), (.042, .96))]
        panels, _ = cage(rows, lambda i, j: "cap", level=2, crease_rows={3: .5, 4: 1}, mirror=False)
        bm = panels["cap"]
        bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
        bmesh.ops.holes_fill(bm, edges=[e for e in bm.edges if e.is_boundary], sides=0)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        c.new_object(f"mirror{side}", bm, "trim")
        box(f"mirrorface{side}", (.138, .078, .004), (at[0], at[1] + .003, at[2] + .044), CHROME, rot=(0, side * -.10, 0), edge=.001, segments=1)
        box(f"mirrorarm{side}", (.09, .028, .05), (side * .775, .938, -.465), "trim", edge=.010, segments=3)
        y, z = .826, .24
        x = SHELL.side_x(y, z)
        box(f"handlebed{side}", (.004, .040, .150), (side * (x + .001), y, z), "rubber", rot=(0, 0, side * .30), edge=.001, segments=1)
        box(f"handle{side}", (.020, .022, .165), (side * (x + .014), y + .004, z), "trim", rot=(0, 0, side * .30), edge=.007, segments=3)
        # Gravel guard along the sill, and a black skirt.
        rows = [[(side * (SHELL.side_x(.30, z) + a), y, z) for a, y in ((-.016, .345), (.016, .325), (.034, .258), (.028, .178), (-.10, .165))] for z in (-.82, -.4, 0, .4, .84)]
        panels, _ = cage(rows, lambda i, j: "sill", crease_cols={1: .7, 2: .5, 3: .8}, level=2, mirror=False)
        c.flip_to(panels["sill"], (side, .3, 0))
        panel(f"sill{side}", panels["sill"], "trim", "sideSkirts_stock", gap=0, thick=.01)
        box(f"repeater{side}", (.010, .024, .064), (side * (SHELL.side_x(.70, -.80) + .001), .700, -.80), "amber", edge=.008, segments=4)
        for k in range(3):
            y = .600 - k * .036
            box(f"wingvent{side}{k}", (.012, .014, .080 - k * .012), (side * (SHELL.side_x(y, -.80) + .001), y, -.800 + k * .010), "rubber", edge=.005, segments=3)
        for a in (FRONT, REAR):
            box(f"inner{side}{a['z']}", (.03, .50, .74), (side * .485, .44, a["z"]), "rubber", edge=0)
    box("floor", (1.42, .03, 1.75), (0, .185, 0), "trim", edge=.008)
    box("floorF", (.96, .16, 1.10), (0, .30, -1.34), "rubber", edge=.02)
    box("floorR", (.96, .16, 1.10), (0, .32, 1.34), "rubber", edge=.02)
    box("shelf", (1.24, .02, .40), (0, .930, 1.50), "interior", edge=.004)
    tube("propshaft", [(0, .195, -.9), (0, .195, 1.0)], .035, "metal", sides=12, smooth_curve=False)
    lathe("rearaxle", [(0, -.10), (.075, -.09), (.095, 0), (.075, .09), (0, .10)], (0, .30, 1.24), "metal", axis="z", segments=20)
    tube("exhaust", [(.22, .19, -.6), (.24, .185, .4), (.32, .24, 1.1), (.34, .29, 1.55)], .028, "rust", sides=10)


def build():
    c.reset()
    solid = build_body()
    build_cabin()
    road.cockpit(driver_x=-.33, dash_z=-.30, dash_y=.925, seat_z=.38, floor_y=FLOOR_Y, half_width=.62, back_z=1.02)
    road.steering_wheel((-.33, .895, -.135), -.32)
    road.mirror_inside(1.265, -.06)
    build_front("frontBumper_stock")
    build_tail("rearBumper_stock")
    build_wing("spoiler_stock")
    build_flaps()
    build_details(solid)
    road.wheel_set((FRONT["r"], FRONT["w"], .205, .150), (REAR["r"], REAR["w"], .205, .145))
    c.link_all()
    c.report()


def export():
    out = os.path.abspath(os.path.join(HERE, "../../src/vehicles/assets"))
    c.paint_decals(os.path.join(HERE, "../../src/vehicles/hatchDecals.json"))
    c.export_car("hatch", out)


if __name__ == "__main__":
    c.main(build, export, "hatch", wheels={"F": FRONT, "R": REAR})
